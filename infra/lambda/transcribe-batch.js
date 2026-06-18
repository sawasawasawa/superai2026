const { TranscribeClient, StartTranscriptionJobCommand } = require('@aws-sdk/client-transcribe');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const tx = new TranscribeClient({});
const s3 = new S3Client({});
const lambda = new LambdaClient({});
const sm = new SecretsManagerClient({});

// Lean STT: when a Groq key is set (buaya/groq-api-key), transcribe with Groq Whisper
// (whisper-large-v3-turbo, ~$0.04/hr, ~35x cheaper than Amazon Transcribe) and hand the text
// straight to AnalyzeFn. Whisper-class APIs cap uploads (~25MB), so anything bigger, or any
// Groq failure, falls back to the original Amazon Transcribe batch job (speaker labels intact).
// With no key set this file behaves exactly as before. The native client uploading compressed
// audio (m4a/opus, ~0.5MB/min) keeps even hour-long talks under the cap.
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_STT_MODEL = process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo';
const MAX_GROQ_BYTES = 24 * 1024 * 1024;

let cachedGroqKey = null;
async function getGroqKey() {
  if (cachedGroqKey !== null) return cachedGroqKey;
  const arn = process.env.GROQ_SECRET_ARN;
  if (arn) {
    try {
      const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
      cachedGroqKey = (r.SecretString || '').trim();
      return cachedGroqKey;
    } catch (e) { console.warn('groq secret read failed', e && e.message); }
  }
  cachedGroqKey = '';
  return cachedGroqKey;
}

// Groq path: download the audio, transcribe, persist the text, invoke AnalyzeFn directly.
async function groqTranscribe({ bucket, key, userId, sessionTs, groqKey }) {
  const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const buf = Buffer.from(await obj.Body.transformToByteArray());
  const ext = (key.match(/\.([a-z0-9]+)$/i) || [])[1] || 'wav';

  const form = new FormData();
  form.append('file', new Blob([buf]), `audio.${ext}`);
  form.append('model', GROQ_STT_MODEL);
  form.append('response_format', 'json');
  const r = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${groqKey}` },
    body: form,
  });
  if (!r.ok) throw new Error(`groq HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const out = await r.json();
  const text = String((out && out.text) || '').trim();
  if (text.length < 5) throw new Error('groq returned an empty transcript');

  const transcriptKey = `transcripts/${userId}/${sessionTs}.lean.json`;
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: transcriptKey,
    ContentType: 'application/json',
    Body: JSON.stringify({ text, engine: `groq/${GROQ_STT_MODEL}` }),
  }));
  await lambda.send(new InvokeCommand({
    FunctionName: process.env.ANALYZE_FN,
    InvocationType: 'Event',
    Payload: Buffer.from(JSON.stringify({ lean: true, userId, ts: Number(sessionTs), transcriptKey })),
  }));
  console.log('groq transcribed', key, '->', transcriptKey, `${text.length} chars`);
}

// S3 ObjectCreated on recordings/{userId}/{sessionTs}.wav -> transcribe (Groq first, AWS fallback).
// The Amazon Transcribe output JSON goes to a deterministic key (transcripts/{userId}/{sessionTs}.json)
// so AnalyzeFn can map the result straight back to the original BuayaEvents row.
exports.handler = async (event) => {
  for (const rec of event.Records || []) {
    const bucket = rec.s3.bucket.name;
    const key = decodeURIComponent(String(rec.s3.object.key).replace(/\+/g, ' '));
    const size = Number(rec.s3.object.size || 0);
    const m = key.match(/^recordings\/(.+)\/(\d+)\.(wav|m4a|mp4|ogg|webm|flac)$/);
    if (!m) { console.warn('skip unrecognized key', key); continue; }
    const userId = m[1];
    const sessionTs = m[2];

    const groqKey = await getGroqKey();
    if (groqKey && process.env.ANALYZE_FN && size > 0 && size <= MAX_GROQ_BYTES) {
      try {
        await groqTranscribe({ bucket, key, userId, sessionTs, groqKey });
        continue; // done; no AWS job needed
      } catch (e) {
        console.warn('groq path failed; falling back to Amazon Transcribe', e && e.message);
      }
    }

    const safeUser = userId.replace(/[^0-9a-zA-Z._-]/g, '_');
    const jobName = `buaya-${safeUser}-${sessionTs}-${Date.now()}`; // unique per upload
    const outputKey = `transcripts/${userId}/${sessionTs}.json`;
    try {
      await tx.send(new StartTranscriptionJobCommand({
        TranscriptionJobName: jobName,
        LanguageCode: 'en-US', // match the live stream; swap to en-IN / en-AU for SG accents
        MediaFormat: m[3] === 'wav' ? 'wav' : m[3] === 'flac' ? 'flac' : 'mp4',
        Media: { MediaFileUri: `s3://${bucket}/${key}` },
        OutputBucketName: bucket,
        OutputKey: outputKey,
        Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 4 },
      }));
      console.log('started transcription', jobName, '->', outputKey);
    } catch (e) {
      console.error('StartTranscriptionJob failed', jobName, e && e.name, e && e.message);
    }
  }
  return { ok: true };
};
