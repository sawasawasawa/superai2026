const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');

const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-3-5-haiku-20241022-v1:0';
const TABLE = process.env.EVENTS_TABLE;

// Backfill enrichment for EXISTING conversations: tag + classify + (text-inferred) diarize each
// transcript row via Claude on Bedrock. ADDITIVE: never overwrites `text`; only sets tags, category,
// diarization, speakerCount, enrichedAt. Idempotent (skips already-enriched rows unless {force:true}).
// Diarization here is LLM-inferred from text (these rows have no stored audio); acoustic diarization
// is handled separately for NEW recordings via Transcribe speaker labels.
exports.handler = async (event) => {
  const force = !!(event && event.force);
  let items = [];
  let key;
  do {
    const r = await ddb.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey: key }));
    items.push(...(r.Items || []));
    key = r.LastEvaluatedKey;
  } while (key);

  const targets = items.filter(
    (i) => (i.type || 'transcript') === 'transcript' && String(i.text || '').trim().length > 15,
  );

  const results = [];
  let processed = 0, skipped = 0, failed = 0;
  for (const it of targets) {
    if (!force && it.category && Array.isArray(it.tags)) { skipped++; continue; }
    try {
      const out = await enrich(String(it.text));
      await ddb.send(new UpdateCommand({
        TableName: TABLE,
        Key: { userId: it.userId, ts: it.ts },
        UpdateExpression: 'SET #t = :t, #c = :c, #d = :d, #s = :s, #e = :e',
        ExpressionAttributeNames: { '#t': 'tags', '#c': 'category', '#d': 'diarization', '#s': 'speakerCount', '#e': 'enrichedAt' },
        ExpressionAttributeValues: { ':t': out.tags, ':c': out.category, ':d': out.diarized, ':s': out.speakers, ':e': Date.now() },
      }));
      processed++;
      results.push({ userId: it.userId, ts: it.ts, category: out.category, tags: out.tags, speakers: out.speakers });
    } catch (e) {
      failed++;
      results.push({ userId: it.userId, ts: it.ts, error: e.name || String(e.message || e).slice(0, 80) });
    }
  }
  return { total: targets.length, processed, skipped, failed, results };
};

async function enrich(text) {
  const prompt =
    'You are enriching a recorded real-world conversation transcript (possibly noisy and multi-speaker). ' +
    'Return ONLY minified JSON with keys: tags (array of 3-6 short lowercase topical tags), category ' +
    '(exactly ONE of "business","sales","technical","personal","social","logistics","health","finance","other"), ' +
    'speakers (integer estimate of distinct speakers), diarized (the transcript rewritten as inferred ' +
    'speaker turns formatted as "S1: ...\\nS2: ..."; if a single speaker, prefix everything "S1:"). ' +
    'Transcript:\n\n' + text.slice(0, 12000);
  const r = await sendWithRetry(new ConverseCommand({
    modelId: MODEL,
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: 1800, temperature: 0.2 },
  }));
  const raw = (r.output.message.content || []).map((c) => c.text || '').join('').trim();
  let j;
  try { j = JSON.parse(raw); } catch {
    const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
    j = a >= 0 && b > a ? JSON.parse(raw.slice(a, b + 1)) : {};
  }
  return {
    tags: Array.isArray(j.tags) ? j.tags.slice(0, 6).map(String) : [],
    category: typeof j.category === 'string' && j.category ? j.category : 'other',
    speakers: Number.isInteger(j.speakers) ? j.speakers : (parseInt(j.speakers, 10) || 1),
    diarized: typeof j.diarized === 'string' ? j.diarized : '',
  };
}

// The us.* cross-region profile intermittently 403s ("subscription still being processed") when a
// request routes to a region this account can't reach; those failures are transient, so retry.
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
