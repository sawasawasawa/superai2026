const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient, ConverseCommand, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const br = new BedrockRuntimeClient({});
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';
const FALLBACK = process.env.FALLBACK_MODEL_ID || 'us.amazon.nova-lite-v1:0';
const EMBED_MODEL = process.env.EMBED_MODEL_ID || 'amazon.titan-embed-text-v2:0';

// Maintenance Lambda. Modes:
//   default          -> tag rows: analysis.{summary, topics, words, preview, model}
//   {mode:"diarize"} -> LLM speaker split -> diarizedText (spk_N)
//   {mode:"probe", models:[...], tries:N} -> reliability test of model ids (success count)
// Bedrock calls RETRY on transient denies and fall back to Nova so a feature never hard-fails.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = ['AccessDeniedException', 'ThrottlingException', 'ServiceUnavailableException', 'ModelNotReadyException', 'ModelTimeoutException', 'InternalServerException'];

async function callModel(modelId, prompt, maxTokens) {
  const r = await br.send(new ConverseCommand({
    modelId,
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: maxTokens || 300, temperature: 0.2 },
  }));
  return (r.output.message.content || []).map((c) => c.text || '').join('').trim();
}

// Primary model with retries (the us.* cross-region profile lands on a different region each
// try, so a retry usually escapes a region that is mid-subscription), then Nova as a backstop.
async function converse(prompt, maxTokens) {
  let lastErr;
  for (let i = 0; i < 6; i++) {
    try { return { text: await callModel(MODEL, prompt, maxTokens), model: MODEL }; }
    catch (e) { lastErr = e; if (!RETRYABLE.includes(e && e.name)) throw e; await sleep(500 * (i + 1)); }
  }
  console.warn('primary model exhausted, falling back to', FALLBACK, lastErr && lastErr.name);
  return { text: await callModel(FALLBACK, prompt, maxTokens), model: FALLBACK };
}

function parseLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}
const wordCount = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
function firstSentence(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const m = s.match(/^.*?[.!?](\s|$)/);
  const out = (m ? m[0] : s).trim();
  return out.length > 200 ? out.slice(0, 200) + '...' : out;
}

async function scanAll() {
  const items = [];
  let ExclusiveStartKey;
  do {
    const r = await ddb.send(new ScanCommand({ TableName: process.env.EVENTS_TABLE, ExclusiveStartKey }));
    items.push(...(r.Items || []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

const isTranscript = (it) => {
  const type = it.type || 'transcript';
  return type !== 'cleaned' && type !== 'fragment' && it.text && String(it.text).trim().length >= 20;
};

async function tag(text) {
  const { text: raw, model } = await converse(
    'You label a conversation transcript. Return ONLY minified JSON with keys: ' +
    'summary (<=2 neutral sentences) and topics (3 to 6 short lowercase tags, 1 to 2 words). ' +
    'TRANSCRIPT:\n' + String(text).slice(0, 6000), 400);
  const j = parseLoose(raw) || {};
  const summary = (j.summary && String(j.summary).trim()) || '';
  const topics = Array.isArray(j.topics) ? j.topics.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6) : [];
  return { summary, topics, model };
}

async function diarize(text) {
  const { text: out } = await converse(
    'Below is a raw conference conversation transcript with NO speaker labels. Split it into ' +
    'speaker turns by inserting "spk_0:", "spk_1:", etc. at each speaker change. Use the fewest ' +
    'speakers that fit. Do NOT change, add, or remove words. Each turn on its own line starting ' +
    'with its speaker label. Output ONLY the labelled transcript.\n\nTRANSCRIPT:\n' + String(text).slice(0, 9000), 5000);
  return out;
}

// Postprocessing: infer real first names for spk_N labels from in-conversation cues only.
// KNOWN_SPEAKERS are candidates (the team), NOT assumptions; any may be absent (edge case:
// the recorder, Mateusz, may not be speaking at all), so unnamed labels are left as spk_N.
const KNOWN_SPEAKERS = (process.env.KNOWN_SPEAKERS || 'Mateusz,Megan,Stephane,Kuan').split(',').map((s) => s.trim()).filter(Boolean);
async function deriveNames(diarizedText, ownerHint) {
  const { text: raw } = await converse(
    'A diarized transcript with labels spk_0, spk_1, etc. follows. Using ONLY explicit cues in ' +
    'the conversation (self-introductions, people addressing each other by name, "thanks X", ' +
    'sign-offs), infer each speaker label\'s real first name. People who MAY be present (do NOT ' +
    'assume any of them are): ' + KNOWN_SPEAKERS.join(', ') + '. ' + (ownerHint || '') +
    ' Return ONLY minified JSON mapping label to name, e.g. {"spk_0":"Megan"}. OMIT any label ' +
    'you cannot name from clear evidence. Never guess.\n\n' + String(diarizedText).slice(0, 9000), 300);
  const j = parseLoose(raw) || {};
  const out = {};
  for (const k of Object.keys(j)) { if (/^spk_\d+$/.test(k) && j[k]) out[k] = String(j[k]).trim().slice(0, 40); }
  return out;
}

// Amazon Titan Text Embeddings V2. 512-dim normalized. Reliable Amazon model.
async function embed(text) {
  const body = JSON.stringify({ inputText: String(text).slice(0, 8000), dimensions: 512, normalize: true });
  const r = await br.send(new InvokeModelCommand({
    modelId: EMBED_MODEL, contentType: 'application/json', accept: 'application/json', body,
  }));
  return JSON.parse(Buffer.from(r.body).toString()).embedding; // number[512]
}

exports.handler = async (event = {}) => {
  const dry = !!event.dry;
  const limit = event.limit ? Number(event.limit) : Infinity;

  // --- probe mode: measure reliability of candidate model ids ---
  if (event.mode === 'probe') {
    const models = event.models || [MODEL, FALLBACK];
    const tries = event.tries ? Number(event.tries) : 5;
    const results = {};
    for (const m of models) {
      let ok = 0; const errs = {};
      for (let i = 0; i < tries; i++) {
        try { await callModel(m, 'Reply with the single word OK.', 10); ok++; }
        catch (e) { errs[e && e.name] = (errs[e && e.name] || 0) + 1; }
      }
      results[m] = { ok, of: tries, errs };
    }
    console.log(JSON.stringify(results));
    return { mode: 'probe', results };
  }

  const items = await scanAll();

  // --- diarize mode ---
  if (event.mode === 'diarize') {
    const force = !!event.force;
    const todo = items.filter((it) => isTranscript(it) && String(it.text).trim().length >= 40 &&
      !/spk_\d+\s*:/.test(it.text) && (force || !it.diarizedText));
    const samples = []; let done = 0, failed = 0;
    for (const it of todo) {
      if (done >= limit) break;
      try {
        const diarizedText = await diarize(it.text);
        const speakers = [...new Set((diarizedText.match(/spk_\d+/g) || []))];
        if (!diarizedText || speakers.length < 1) { failed++; continue; }
        if (!dry) {
          await ddb.send(new UpdateCommand({
            TableName: process.env.EVENTS_TABLE, Key: { userId: it.userId, ts: Number(it.ts) },
            UpdateExpression: 'SET #dt = :dt', ExpressionAttributeNames: { '#dt': 'diarizedText' }, ExpressionAttributeValues: { ':dt': diarizedText },
          }));
        }
        if (samples.length < 4) samples.push({ userId: it.userId, ts: it.ts, speakers });
        done++;
      } catch (e) { failed++; console.error('diarize failed', it.userId, it.ts, e && e.name, e && e.message); }
    }
    const result = { mode: 'diarize', scanned: items.length, needed: todo.length, done, failed, dry, samples };
    console.log(JSON.stringify(result));
    return result;
  }

  // --- names mode: derive speaker names from context for diarized rows ---
  if (event.mode === 'names') {
    const force = !!event.force;
    const ownerName = { buaya: 'Mateusz' }; // userId -> real name of the device owner
    const todo = items.filter((it) => {
      const dt = it.diarizedText || (/spk_\d+\s*:/.test(it.text || '') ? it.text : '');
      return dt && (force || !(it.speakers && Object.keys(it.speakers).length));
    });
    const samples = []; let done = 0, failed = 0;
    for (const it of todo) {
      if (done >= limit) break;
      try {
        const dt = it.diarizedText || it.text;
        const hint = ownerName[it.userId]
          ? `The person who made this recording is ${ownerName[it.userId]} (userId ${it.userId}); they are OFTEN but NOT always one of the speakers, so only label a speaker as ${ownerName[it.userId]} if the conversation makes it clear.`
          : '';
        const names = await deriveNames(dt, hint);
        if (Object.keys(names).length && !dry) {
          await ddb.send(new UpdateCommand({
            TableName: process.env.EVENTS_TABLE, Key: { userId: it.userId, ts: Number(it.ts) },
            UpdateExpression: 'SET #s = :s', ExpressionAttributeNames: { '#s': 'speakers' },
            ExpressionAttributeValues: { ':s': { ...(it.speakers || {}), ...names } },
          }));
        }
        if (samples.length < 6) samples.push({ userId: it.userId, ts: it.ts, names });
        done++;
      } catch (e) { failed++; console.error('names failed', it.userId, it.ts, e && e.name); }
    }
    const result = { mode: 'names', scanned: items.length, needed: todo.length, done, failed, dry, samples };
    console.log(JSON.stringify(result));
    return result;
  }

  // --- embed mode: compute Titan embeddings for rows that have analysis but no embedding ---
  if (event.mode === 'embed') {
    const force = !!event.force;
    const todo = items.filter((it) =>
      isTranscript(it) && it.analysis && (force || !it.embedding));
    let done = 0, failed = 0;
    for (const it of todo) {
      if (done >= limit) break;
      try {
        const summary = (it.analysis && it.analysis.summary) || '';
        const topics = Array.isArray(it.analysis && it.analysis.topics) ? it.analysis.topics.join(' ') : '';
        const embedSrc = [summary, topics, String(it.text || '')].join(' ').slice(0, 8000);
        const vec = await embed(embedSrc);
        if (!dry) {
          await ddb.send(new UpdateCommand({
            TableName: process.env.EVENTS_TABLE,
            Key: { userId: it.userId, ts: Number(it.ts) },
            UpdateExpression: 'SET embedding = :e, embedModel = :m, embeddedAt = :t',
            ExpressionAttributeValues: { ':e': vec, ':m': EMBED_MODEL, ':t': Date.now() },
          }));
        }
        done++;
      } catch (e) { failed++; console.error('embed failed', it.userId, it.ts, e && e.name); }
    }
    const result = { mode: 'embed', scanned: items.length, needed: todo.length, done, failed, dry };
    console.log(JSON.stringify(result));
    return result;
  }

  // --- tag mode (summary/topics). force re-tags rows that already have topics. ---
  const force = !!event.force;
  const wantModel = event.onlyModel; // re-tag only rows NOT already summarized by this model
  const todo = items.filter((it) => isTranscript(it) && (force
    ? !(it.analysis && it.analysis.model === wantModel && wantModel)
    : !(it.analysis && Array.isArray(it.analysis.topics))));
  const samples = []; let done = 0, failed = 0;
  for (const it of todo) {
    if (done >= limit) break;
    try {
      const { summary, topics, model } = await tag(it.text);
      // During an Opus upgrade (onlyModel set), never downgrade a row to the fallback model.
      if (wantModel && model !== wantModel) { failed++; continue; }
      const words = wordCount(it.text);
      const preview = firstSentence(it.text);
      if (!dry) {
        const merged = { ...(it.analysis || {}), summary: summary || (it.analysis && it.analysis.summary) || '', topics, words, preview, model };
        await ddb.send(new UpdateCommand({
          TableName: process.env.EVENTS_TABLE, Key: { userId: it.userId, ts: Number(it.ts) },
          UpdateExpression: 'SET #a = :a', ExpressionAttributeNames: { '#a': 'analysis' }, ExpressionAttributeValues: { ':a': merged },
        }));
      }
      if (samples.length < 8) samples.push({ userId: it.userId, ts: it.ts, model, topics, summary: summary.slice(0, 80) });
      done++;
    } catch (e) { failed++; console.error('tag failed', it.userId, it.ts, e && e.name, e && e.message); }
  }
  const result = { mode: 'tag', scanned: items.length, needed: todo.length, done, failed, dry, samples };
  console.log(JSON.stringify(result));
  return result;
};
