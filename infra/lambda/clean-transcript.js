const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0';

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
    const r = await sendWithRetry(new ConverseCommand({
      modelId: MODEL,
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 2000, temperature: 0.2 },
    }));
    cleaned = (r.output.message.content || []).map((c) => c.text || '').join('').trim();
  } catch (e) {
    // surface the real reason (e.g. model access not enabled) so we can diagnose
    return { statusCode: 502, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'bedrock', name: e.name, message: (e.message || '').slice(0, 300) }) };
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
