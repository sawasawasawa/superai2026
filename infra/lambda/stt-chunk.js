const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const sm = new SecretsManagerClient({});
const json = (code, obj) => ({ statusCode: code, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });

// POST /stt-chunk { audio: base64, ext?: 'wav'|'m4a'|..., prompt?: string } -> { text }
//
// The live tier of the rolling transcription (docs/LEAN.md): the phone sends short audio
// chunks (~5s) for near-real-time captions and a larger overlapping window (~30s) whose
// result overwrites the chunk seams. Groq whisper-large-v3-turbo transcribes seconds of
// audio in well under a second, so captions trail speech by roughly the chunk length.
// `prompt` carries the previously confirmed text: Whisper conditions on it, which keeps
// names and sentence boundaries consistent across windows. The full-file batch pass on
// stop remains the stored truth; this endpoint is display-only.
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_STT_MODEL = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';
const MAX_BYTES = 6 * 1024 * 1024; // ~30s of 16k mono WAV is ~1MB; 6MB is generous headroom

const MIME = { wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac' };

let cachedKey = null;
async function getKey() {
  if (cachedKey !== null) return cachedKey;
  const arn = process.env.GROQ_SECRET_ARN;
  if (arn) {
    try {
      const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
      cachedKey = (r.SecretString || '').trim();
      return cachedKey;
    } catch (e) { console.warn('stt-chunk: groq secret read failed', e && e.message); }
  }
  cachedKey = '';
  return cachedKey;
}

exports.handler = async (event) => {
  const key = await getKey();
  if (!key) return json(503, { error: 'live transcription not configured (set buaya/groq-api-key)' });

  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const ext = String(body.ext || 'wav').toLowerCase();
  if (!MIME[ext]) return json(400, { error: `ext must be one of ${Object.keys(MIME).join(', ')}` });
  let buf;
  try { buf = Buffer.from(String(body.audio || ''), 'base64'); } catch { buf = null; }
  if (!buf || buf.length < 100) return json(400, { error: 'audio (base64) required' });
  if (buf.length > MAX_BYTES) return json(413, { error: `chunk too large (${buf.length} bytes, max ${MAX_BYTES})` });

  const form = new FormData();
  form.append('file', new Blob([buf], { type: MIME[ext] }), `chunk.${ext}`);
  form.append('model', GROQ_STT_MODEL);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const prompt = String(body.prompt || '').slice(-800); // Whisper conditions on the tail of the prior text
  if (prompt) form.append('prompt', prompt);

  try {
    const r = await fetch(GROQ_URL, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form });
    if (!r.ok) return json(502, { error: `groq HTTP ${r.status}: ${(await r.text()).slice(0, 200)}` });
    const out = await r.json();
    return json(200, { text: String((out && out.text) || '').trim() });
  } catch (e) {
    return json(502, { error: `groq call failed: ${String(e && e.message).slice(0, 200)}` });
  }
};
