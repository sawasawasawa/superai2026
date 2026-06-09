const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';
const FALLBACK = process.env.FALLBACK_MODEL_ID || 'us.amazon.nova-lite-v1:0';

async function cleanWith(modelId, prompt) {
  const r = await sendWithRetry(new ConverseCommand({
    modelId, messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens: 2000, temperature: 0.2 },
  }));
  return (r.output.message.content || []).map((c) => c.text || '').join('').trim();
}

// POST /clean { userId, text } -> Claude on Bedrock cleans a noisy conference transcript,
// stores the result as a `cleaned` event, returns it.
exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const text = String(body.text || '').slice(0, 20000);
  if (!body.userId || !text) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId and text required' }) };
  }

  const prompt =
    'You are cleaning a raw speech-to-text transcript recorded in a LOUD conference ' +
    '(cross-talk, background chatter, filler words, and ASR artifacts like repeated "I I I"). ' +
    'Produce a clean, readable transcript of the main speaker(s): drop the noise, filler and ' +
    'garbled artifacts, fix obvious mis-transcriptions, and keep the meaning and intent. ' +
    'Do NOT summarize - keep it a faithful cleaned transcript. Output ONLY the cleaned transcript.\n\nRAW:\n' +
    text;

  let cleaned = '';
  try {
    cleaned = await cleanWith(MODEL, prompt);
  } catch (e) {
    // Primary (Opus) is in a denied window. Fall back to Nova so /clean never hard-fails.
    console.warn('primary clean model failed, falling back to', FALLBACK, e && e.name);
    try {
      cleaned = await cleanWith(FALLBACK, prompt);
    } catch (e2) {
      return { statusCode: 502, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'bedrock', name: e2.name, message: (e2.message || '').slice(0, 300) }) };
    }
  }

  const item = { userId: String(body.userId), ts: body.ts ? Number(body.ts) : Date.now(), type: 'cleaned', text: cleaned };
  await ddb.send(new PutCommand({ TableName: process.env.EVENTS_TABLE, Item: item }));
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(item) };
};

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
