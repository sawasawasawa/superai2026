const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const br = new BedrockRuntimeClient({});
const MODEL = process.env.MODEL_ID || 'us.amazon.nova-lite-v1:0';

// One-shot maintenance tagger: for transcript rows missing tags, write
// analysis.{summary, topics[], words, preview} so /browse can stay light (no full text).
// Bedrock runs HERE (the participant CLI role is denied Bedrock; this Lambda role is granted).
// Idempotent: a row is processed only if it has no analysis.topics yet. Invoke with {} (live),
// or { dry:true } / { limit:N } to preview.
const needsTagging = (it) => {
  const type = it.type || 'transcript';
  if (type === 'cleaned' || type === 'fragment') return false;
  if (!it.text || String(it.text).trim().length < 20) return false;
  return !(it.analysis && Array.isArray(it.analysis.topics));
};

const wordCount = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
function firstSentence(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const m = s.match(/^.*?[.!?](\s|$)/);
  const out = (m ? m[0] : s).trim();
  return out.length > 200 ? out.slice(0, 200) + '...' : out;
}
function parseLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

async function tag(text) {
  const prompt =
    'You label a conversation transcript. Return ONLY minified JSON with keys: ' +
    'summary (<=2 neutral sentences) and topics (3 to 6 short lowercase tag strings, ' +
    '1 to 2 words each, e.g. "payments", "aws", "hiring"). TRANSCRIPT:\n' + String(text).slice(0, 6000);
  const r = await br.send(new ConverseCommand({
    modelId: MODEL,
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: 300, temperature: 0.2 },
  }));
  const raw = (r.output.message.content || []).map((c) => c.text || '').join('').trim();
  const j = parseLoose(raw) || {};
  const summary = (j.summary && String(j.summary).trim()) || '';
  const topics = Array.isArray(j.topics)
    ? j.topics.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6)
    : [];
  return { summary, topics };
}

exports.handler = async (event = {}) => {
  const dry = !!event.dry;
  const limit = event.limit ? Number(event.limit) : Infinity;

  const items = [];
  let ExclusiveStartKey;
  do {
    const r = await ddb.send(new ScanCommand({ TableName: process.env.EVENTS_TABLE, ExclusiveStartKey }));
    items.push(...(r.Items || []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);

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

  const result = { scanned: items.length, needed: todo.length, done, failed, dry, samples };
  console.log(JSON.stringify(result));
  return result;
};
