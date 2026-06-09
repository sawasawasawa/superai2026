const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const br = new BedrockRuntimeClient({});
const MODEL = process.env.MODEL_ID || 'us.amazon.nova-lite-v1:0';

// Maintenance Lambda with two modes (Bedrock runs here; the participant CLI role is denied it):
//   default  -> tag rows: analysis.{summary, topics, words, preview}
//   {mode:"diarize"} -> add diarizedText: an LLM best-effort speaker split (spk_0:/spk_1:...)
//                       for rows with NO acoustic speaker labels (no audio existed to diarize).
// Both are idempotent. {dry:true}/{limit:N} preview. Diarization is APPROXIMATE: with no audio,
// the model infers turns from conversational cues. Real diarization needs Transcribe on the WAV.

async function converse(prompt, maxTokens) {
  const r = await br.send(new ConverseCommand({
    modelId: MODEL,
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: maxTokens || 300, temperature: 0.2 },
  }));
  return (r.output.message.content || []).map((c) => c.text || '').join('').trim();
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

// --- tag mode (summary / topics / words / preview) ---
const needsTagging = (it) => {
  const type = it.type || 'transcript';
  if (type === 'cleaned' || type === 'fragment') return false;
  if (!it.text || String(it.text).trim().length < 20) return false;
  return !(it.analysis && Array.isArray(it.analysis.topics));
};

async function tag(text) {
  const raw = await converse(
    'You label a conversation transcript. Return ONLY minified JSON with keys: ' +
    'summary (<=2 neutral sentences) and topics (3 to 6 short lowercase tag strings, ' +
    '1 to 2 words each). TRANSCRIPT:\n' + String(text).slice(0, 6000), 300);
  const j = parseLoose(raw) || {};
  const summary = (j.summary && String(j.summary).trim()) || '';
  const topics = Array.isArray(j.topics)
    ? j.topics.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6) : [];
  return { summary, topics };
}

// --- diarize mode (approximate, LLM, no audio) ---
const needsDiarize = (it) => {
  const type = it.type || 'transcript';
  if (type === 'cleaned' || type === 'fragment') return false;
  if (!it.text || String(it.text).trim().length < 40) return false;
  if (/spk_\d+\s*:/.test(it.text)) return false; // already has acoustic labels
  return !it.diarizedText;
};

async function diarize(text) {
  const out = await converse(
    'Below is a raw conference conversation transcript with NO speaker labels. Split it into ' +
    'speaker turns by inserting "spk_0:", "spk_1:", etc. at each speaker change. Use the fewest ' +
    'speakers that fit. Do NOT change, add, or remove words. Each turn on its own line starting ' +
    'with its speaker label. Output ONLY the labelled transcript.\n\nTRANSCRIPT:\n' +
    String(text).slice(0, 9000), 5000);
  return out;
}

exports.handler = async (event = {}) => {
  const dry = !!event.dry;
  const limit = event.limit ? Number(event.limit) : Infinity;
  const items = await scanAll();

  if (event.mode === 'diarize') {
    const todo = items.filter(needsDiarize);
    const samples = [];
    let done = 0, failed = 0;
    for (const it of todo) {
      if (done >= limit) break;
      try {
        const diarizedText = await diarize(it.text);
        const speakers = [...new Set((diarizedText.match(/spk_\d+/g) || []))];
        if (!diarizedText || speakers.length < 1) { failed++; continue; }
        if (!dry) {
          await ddb.send(new UpdateCommand({
            TableName: process.env.EVENTS_TABLE,
            Key: { userId: it.userId, ts: Number(it.ts) },
            UpdateExpression: 'SET #dt = :dt',
            ExpressionAttributeNames: { '#dt': 'diarizedText' },
            ExpressionAttributeValues: { ':dt': diarizedText },
          }));
        }
        if (samples.length < 4) samples.push({ userId: it.userId, ts: it.ts, speakers, preview: diarizedText.slice(0, 280) });
        done++;
      } catch (e) {
        failed++;
        console.error('diarize failed', it.userId, it.ts, e && e.name, e && e.message);
      }
    }
    const result = { mode: 'diarize', scanned: items.length, needed: todo.length, done, failed, dry, samples };
    console.log(JSON.stringify(result));
    return result;
  }

  // default: tag mode
  const todo = items.filter(needsTagging);
  const samples = [];
  let done = 0, failed = 0;
  for (const it of todo) {
    if (done >= limit) break;
    try {
      const { summary, topics } = await tag(it.text);
      const words = wordCount(it.text);
      const preview = firstSentence(it.text);
      if (!dry) {
        const merged = {
          ...(it.analysis || {}),
          summary: summary || (it.analysis && it.analysis.summary) || '',
          topics, words, preview,
        };
        await ddb.send(new UpdateCommand({
          TableName: process.env.EVENTS_TABLE,
          Key: { userId: it.userId, ts: Number(it.ts) },
          UpdateExpression: 'SET #a = :a',
          ExpressionAttributeNames: { '#a': 'analysis' },
          ExpressionAttributeValues: { ':a': merged },
        }));
      }
      if (samples.length < 8) samples.push({ userId: it.userId, ts: it.ts, words, topics, summary });
      done++;
    } catch (e) {
      failed++;
      console.error('tag failed', it.userId, it.ts, e && e.name, e && e.message);
    }
  }
  const result = { mode: 'tag', scanned: items.length, needed: todo.length, done, failed, dry, samples };
  console.log(JSON.stringify(result));
  return result;
};
