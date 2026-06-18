const { TranscribeClient, GetTranscriptionJobCommand } = require('@aws-sdk/client-transcribe');
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { BedrockRuntimeClient, ConverseCommand, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, PutCommand } = require('@aws-sdk/lib-dynamodb');

const tx = new TranscribeClient({});
const s3 = new S3Client({});
const sm = new SecretsManagerClient({});
const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';
const EMBED_MODEL = process.env.EMBED_MODEL_ID || 'amazon.titan-embed-text-v2:0';
const FALLBACK = process.env.FALLBACK_MODEL_ID || 'us.amazon.nova-lite-v1:0';
const KNOWN_SPEAKERS = (process.env.KNOWN_SPEAKERS || 'Mateusz,Megan,Stephane,Kuan').split(',').map((s) => s.trim()).filter(Boolean);

// Infer real first names for spk_N labels from in-conversation cues only (no guessing).
async function deriveNames(diarizedText, ownerHint) {
  const raw = await converse(
    'A diarized transcript with labels spk_0, spk_1, etc. follows. Using ONLY explicit cues ' +
    '(self-introductions, address-by-name, "thanks X", sign-offs), infer each label\'s real ' +
    'first name. People who MAY be present (do NOT assume any are): ' + KNOWN_SPEAKERS.join(', ') +
    '. ' + (ownerHint || '') + ' Return ONLY minified JSON mapping label to name. OMIT any label ' +
    'without clear evidence. Never guess.\n\n' + String(diarizedText).slice(0, 9000), 300);
  const j = parseJsonLoose(raw) || {};
  const out = {};
  for (const k of Object.keys(j)) { if (/^spk_\d+$/.test(k) && j[k]) out[k] = String(j[k]).trim().slice(0, 40); }
  return out;
}

// EventBridge: "Transcribe Job State Change". On COMPLETED we fetch the batch transcript, clean +
// analyze it (enrichment + an optional Exa people-search), then UPGRADE the
// original BuayaEvents row IN PLACE: text -> batch transcript, liveText preserved, analysis attached,
// status -> "analyzed". The live and async transcripts are matched by (userId, sessionTs).
exports.handler = async (event) => {
  let userId; let sessionTs; let transcript;

  if (event && event.lean && event.transcriptKey && event.userId && event.ts) {
    // Lean STT path: transcribe-batch.js already transcribed (Groq Whisper) and stored plain text;
    // it invokes us directly with the pointer. No Transcribe job, no EventBridge. Whisper text has
    // no spk_N labels, so the speaker-name derivation below simply skips (it is gated on spk_N).
    userId = String(event.userId);
    sessionTs = Number(event.ts);
    const obj = await s3.send(new GetObjectCommand({ Bucket: process.env.RECORDINGS_BUCKET, Key: String(event.transcriptKey) }));
    const data = JSON.parse(await obj.Body.transformToString());
    transcript = String((data && data.text) || '').trim();
    if (!transcript || transcript.length < 5) { console.warn('empty lean transcript', userId, sessionTs); return; }
  } else {
    const detail = (event && event.detail) || {};
    const jobName = detail.TranscriptionJobName;
    const status = detail.TranscriptionJobStatus;
    if (!jobName) { console.warn('no TranscriptionJobName in event'); return; }
    if (status !== 'COMPLETED') { console.warn('job not completed', jobName, status); return; }

    let job;
    try {
      job = (await tx.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }))).TranscriptionJob;
    } catch (e) {
      console.error('GetTranscriptionJob failed', e && e.message);
      return;
    }
    const uri = job && job.Transcript && job.Transcript.TranscriptFileUri;
    if (!uri) { console.warn('no transcript uri for', jobName); return; }

    const { bucket, key } = parseS3Uri(uri); // key: transcripts/{userId}/{sessionTs}.json
    const km = key.match(/transcripts\/(.+)\/(\d+)\.json$/);
    if (!km) { console.warn('cannot parse output key', key); return; }
    userId = decodeURIComponent(km[1]);
    sessionTs = Number(km[2]);

    const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const data = JSON.parse(await obj.Body.transformToString());
    transcript = diarize((data && data.results) || {});
    if (!transcript || transcript.length < 5) { console.warn('empty batch transcript', userId, sessionTs); return; }
  }

  // 1) Enrichment + clean (one Claude call, strict JSON out). Wrapped so a Bedrock failure
  // STILL stores the diarized batch transcript (diarization is decoupled from the LLM).
  let enrich = {};
  try {
    enrich = parseJsonLoose(await converse(
      'You are processing a speech-to-text transcript from a LOUD conference (cross-talk, ASR ' +
      'artifacts, filler words). Return ONLY minified JSON with keys: clean (a faithful de-noised ' +
      'transcript that PRESERVES any "spk_N:" speaker labels; do NOT summarize), summary (<=2 ' +
      'sentences), topics (3 to 6 short lowercase tags), claims (array of checkable factual ' +
      'claims), people (array of distinct person names mentioned). Transcript:\n\n' + transcript, 2500)) || {};
  } catch (e) { console.error('enrich failed; storing raw diarized transcript', e && e.name, e && e.message); }
  const cleanText = (enrich.clean && String(enrich.clean).trim()) || transcript;

  // 2) Optional Exa people-search on the first named person (best-effort; secret may be empty).
  let exaKey = '';
  try { exaKey = await readSecret(process.env.EXA_SECRET_ARN); } catch {}
  const firstPerson = Array.isArray(enrich.people) ? enrich.people[0] : null;
  const exaContext = firstPerson && exaKey ? await exaPeopleSearch(firstPerson, exaKey) : null;

  // 3) Upgrade the original row in place; preserve the live transcript.
  let existing = {};
  try {
    existing = (await ddb.send(new GetCommand({ TableName: process.env.EVENTS_TABLE, Key: { userId, ts: sessionTs } }))).Item || {};
  } catch {}
  const liveText = existing.liveText || existing.text || '';

  // Postprocessing: derive speaker names from context (acoustic voiceprint matching, when
  // enrolled, can override these later). Best-effort; merges over any existing/manual names.
  let speakers = existing.speakers || {};
  try {
    if (/spk_\d+\s*:/.test(cleanText)) {
      const ownerHint = userId === 'buaya' ? 'The recording owner is Mateusz (userId buaya); often but NOT always a speaker.' : '';
      speakers = { ...speakers, ...(await deriveNames(cleanText, ownerHint)) };
    }
  } catch (e) { console.error('name derive failed', e && e.name); }

  // Titan embedding (best-effort: a failure here never blocks writing the transcript row).
  let embedding;
  try {
    const embedSrc = [enrich.summary || '', (enrich.topics || []).join(' '), cleanText].join(' ').slice(0, 8000);
    embedding = await embed(embedSrc);
  } catch (e) { console.error('embed failed (non-fatal)', e && e.name); }

  const item = {
    ...existing,
    userId,
    ts: sessionTs,
    speakers,
    type: existing.type || 'transcript',
    shared: existing.shared !== false,
    liveText,
    text: cleanText,
    source: 'batch',
    status: 'analyzed',
    audioKey: `recordings/${userId}/${sessionTs}.wav`,
    analysis: {
      summary: enrich.summary || '',
      topics: Array.isArray(enrich.topics) ? enrich.topics.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6) : [],
      words: String(cleanText || '').trim().split(/\s+/).filter(Boolean).length,
      preview: ((String(cleanText || '').replace(/\s+/g, ' ').trim().match(/^.*?[.!?](\s|$)/) || [''])[0] || String(cleanText || '').slice(0, 200)).trim().slice(0, 200),
      claims: Array.isArray(enrich.claims) ? enrich.claims : [],
      people: Array.isArray(enrich.people) ? enrich.people : [],
      exa: exaContext || undefined,
    },
    analyzedAt: Date.now(),
    embedding,
    embedModel: embedding ? EMBED_MODEL : undefined,
    embeddedAt: embedding ? Date.now() : undefined,
  };
  await ddb.send(new PutCommand({ TableName: process.env.EVENTS_TABLE, Item: item }));
  console.log('upgraded row', userId, sessionTs);

  // 4) Kick the knowledgebase curator (best-effort, async): consolidate this conversation and
  // propose durable personal-context updates for human review. Never blocks or fails the analyze pass.
  if (process.env.CURATOR_FN) {
    try {
      const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
      await new LambdaClient({}).send(new InvokeCommand({
        FunctionName: process.env.CURATOR_FN,
        InvocationType: 'Event',
        Payload: Buffer.from(JSON.stringify({ userId, ts: sessionTs })),
      }));
    } catch (e) { console.warn('curator invoke failed (non-fatal)', e && e.message); }
  }

  return { ok: true };
};

// --- helpers ---

// Amazon Titan Text Embeddings V2. Reliable (Amazon model, not Marketplace). Best-effort.
async function embed(text) {
  const body = JSON.stringify({ inputText: String(text).slice(0, 8000), dimensions: 512, normalize: true });
  const r = await sendWithRetry(new InvokeModelCommand({
    modelId: EMBED_MODEL, contentType: 'application/json', accept: 'application/json', body,
  }));
  const out = JSON.parse(Buffer.from(r.body).toString());
  return out.embedding; // number[512]
}

async function converse(prompt, maxTokens) {
  const mk = (modelId) => new ConverseCommand({
    modelId,
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: maxTokens || 1500, temperature: 0.2 },
  });
  let r;
  try { r = await sendWithRetry(mk(MODEL)); }
  catch (e) { console.warn('primary model failed, falling back to', FALLBACK, e && e.name); r = await sendWithRetry(mk(FALLBACK)); }
  return (r.output.message.content || []).map((c) => c.text || '').join('').trim();
}

// The us.* cross-region inference profile intermittently returns AccessDenied ("subscription
// still being processed") when a request routes to a region this account can't reach. Those
// failures are transient (~1 in 5), so retry a few times before giving up.
async function sendWithRetry(cmd, tries = 5) {
  const RETRYABLE = ['AccessDeniedException', 'ThrottlingException', 'ServiceUnavailableException', 'ModelNotReadyException', 'ModelTimeoutException'];
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await br.send(cmd); }
    catch (e) {
      lastErr = e;
      if (!RETRYABLE.includes(e && e.name)) throw e;
      await new Promise((res) => setTimeout(res, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

function parseJsonLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

async function readSecret(arn) {
  if (!arn) return '';
  const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
  return (r.SecretString || '').trim();
}

async function exaPeopleSearch(name, apiKey) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ query: name, category: 'people', numResults: 3, contents: { text: { maxCharacters: 500 } } }),
      signal: ctrl.signal,
    });
    if (!r.ok) { console.warn('exa http', r.status); return null; }
    const j = await r.json();
    return (j.results || []).map((x) => ({ title: x.title, url: x.url, text: (x.text || '').slice(0, 500) }));
  } catch (e) {
    console.warn('exa failed', e && e.message);
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Build a speaker-attributed transcript ("spk_0: ...") from Transcribe output; falls back to the
// flat transcript when speaker labels are absent.
function diarize(results) {
  const items = results.items || [];
  const segs = (results.speaker_labels && results.speaker_labels.segments) || [];
  const flat = (results.transcripts && results.transcripts[0] && results.transcripts[0].transcript) || '';
  if (!segs.length) return flat;
  const spk = {};
  for (const s of segs) for (const it of (s.items || [])) spk[it.start_time] = s.speaker_label;
  let out = '';
  let cur = null;
  for (const it of items) {
    const content = it.alternatives && it.alternatives[0] && it.alternatives[0].content;
    if (!content) continue;
    if (it.type === 'punctuation') { out += content; continue; }
    const who = spk[it.start_time];
    if (who && who !== cur) { out += (out ? '\n' : '') + who + ': '; cur = who; }
    else { out += ' '; }
    out += content;
  }
  return out.trim() || flat;
}

function parseS3Uri(uri) {
  if (uri.startsWith('s3://')) {
    const rest = uri.slice(5);
    const i = rest.indexOf('/');
    return { bucket: rest.slice(0, i), key: rest.slice(i + 1) };
  }
  const u = new URL(uri);
  const host = u.hostname;
  // Path-style (Transcribe with OutputBucketName): https://s3.<region>.amazonaws.com/<bucket>/<key>
  if (/^s3[.-]/.test(host)) {
    const p = u.pathname.replace(/^\//, '');
    const i = p.indexOf('/');
    return { bucket: p.slice(0, i), key: decodeURIComponent(p.slice(i + 1)) };
  }
  // Virtual-hosted: https://<bucket>.s3.<region>.amazonaws.com/<key>
  return { bucket: host.split('.')[0], key: decodeURIComponent(u.pathname.replace(/^\//, '')) };
}
