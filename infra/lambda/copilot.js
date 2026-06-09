/**
 * COPILOT (WS `copilot` route): the live conversation tick.
 *
 * On each tick the client sends the rolling transcript window. We resolve the
 * bound prep session, ask Claude (Bedrock Converse) to (a) auto-check checklist
 * items now satisfied, (b) name where the conversation is heading, and (c) only
 * occasionally surface a single guiding nudge. The result is pushed straight back
 * over the same WebSocket as { type:'copilot', ...tick }.
 *
 * Mirrors: clean-transcript.js (Converse + retry), push.js (ApiGatewayManagementApi),
 * briefer-core.js (strict-JSON parse + fence strip + safe fallback).
 */

const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');
const { ApiGatewayManagementApiClient, PostToConnectionCommand } = require('@aws-sdk/client-apigatewaymanagementapi');

const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const apigw = new ApiGatewayManagementApiClient({ endpoint: process.env.CALLBACK_URL });
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';

// A tick that is always safe to emit (used when nothing to do or anything fails).
const EMPTY_TICK = { checklistUpdates: [], direction: '', directionChanged: false, suggestions: [] };

exports.handler = async (event) => {
  const connectionId = event && event.requestContext && event.requestContext.connectionId;

  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const recentWindow = String(body.recentWindow || '').slice(0, 8000);

  // 1) connectionId -> sessionId
  let sessionId = '';
  try {
    const r = await ddb.send(new GetCommand({ TableName: process.env.TABLE_NAME, Key: { connectionId } }));
    sessionId = (r.Item && r.Item.sessionId) || '';
  } catch (e) {
    console.error('copilot: connections lookup failed', e && e.message);
  }
  if (!sessionId) return { statusCode: 200 }; // not bound yet: nothing to do

  // 2) sessionId -> prep session (briefing, checklist, intent, profileSnapshot, dossier)
  let session = null;
  try {
    const r = await ddb.send(new GetCommand({ TableName: process.env.PREP_TABLE, Key: { id: sessionId } }));
    session = r.Item || null;
  } catch (e) {
    console.error('copilot: prep lookup failed', e && e.message);
  }
  if (!session) return { statusCode: 200 }; // unknown session: nothing to do

  // 3) Bedrock Converse -> strict-JSON tick
  const prompt = buildPrompt(session, recentWindow);
  let tick = EMPTY_TICK;
  try {
    const r = await sendWithRetry(new ConverseCommand({
      modelId: MODEL,
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 700, temperature: 0.3 },
    }));
    const rawText = (r.output.message.content || []).map((c) => c.text || '').join('').trim();
    tick = parseTick(rawText);
  } catch (e) {
    // Fail open: a bad tick must never break the live loop.
    console.error('copilot: bedrock call failed', e && e.message);
    tick = EMPTY_TICK;
  }

  // 4) Push the tick back over the WebSocket (fail open on a stale/gone connection).
  try {
    await apigw.send(new PostToConnectionCommand({
      ConnectionId: connectionId,
      Data: Buffer.from(JSON.stringify({ type: 'copilot', ...tick })),
    }));
  } catch (e) {
    console.error('copilot: push failed', e && e.message);
  }

  return { statusCode: 200 };
};

// --- Prompt builder: STABLE context (rarely changes) + FRESH state (every tick) ---

function buildPrompt(session, recentWindow) {
  const p = session.profileSnapshot || {};
  const d = session.dossier || {};
  const checklist = Array.isArray(session.checklist) ? session.checklist : [];

  const profileLines = [
    p.name ? `Name: ${p.name}` : '',
    p.role ? `Role: ${p.role}` : '',
    p.defaultGoals ? `Goals: ${typeof p.defaultGoals === 'string' ? p.defaultGoals : JSON.stringify(p.defaultGoals)}` : '',
  ].filter(Boolean).join('\n');

  const stable = [
    'You are a real-time conversation copilot for the user during a live conversation.',
    '',
    'STABLE CONTEXT (background for the whole conversation):',
    session.briefing ? `Briefing: ${session.briefing}` : '',
    session.intent ? `Intent of this conversation: ${session.intent}` : '',
    profileLines ? `Your user:\n${profileLines}` : '',
    d.summary ? `Person summary: ${d.summary}` : '',
    Array.isArray(d.talkingPoints) && d.talkingPoints.length ? `Talking points: ${d.talkingPoints.join('; ')}` : '',
  ].filter(Boolean).join('\n');

  const fresh = [
    'CURRENT CHECKLIST (each item the user wanted to accomplish):',
    JSON.stringify(checklist),
    '',
    'RECENT TRANSCRIPT (rolling window of what was just said):',
    recentWindow || '(no transcript yet)',
  ].join('\n');

  const instructions = [
    'Reply with STRICT JSON ONLY (no markdown, no code fences, no prose outside the JSON), in EXACTLY this shape:',
    '{',
    '  "checklistUpdates": [ { "id": "<checklist item id>", "status": "done", "evidence": "<the quote from the transcript that satisfies it>" } ],',
    '  "direction": "<a short label of where the conversation is heading right now>",',
    '  "directionChanged": <true|false>,',
    '  "suggestions": [ "<1 to 3 short guiding questions or moves the user could make next>" ],',
    '  "nudge": { "text": "<one short prompt to the user>", "reason": "<why now>" }',
    '}',
    '',
    'Rules:',
    '- checklistUpdates: include ONLY items that are NOW satisfied by the recent transcript; set status "done" and put the satisfying quote in evidence. Omit items already done or not yet satisfied.',
    '- direction: ALWAYS emit a short label every tick.',
    '- directionChanged: true only when the heading shifted from the prior trajectory.',
    '- suggestions: 1 to 3 short, direction-reactive guiding questions.',
    '- nudge: include the nudge field ONLY on a direction shift, a clear opening, or a still-open checklist item worth raising now. At most occasionally. Do NOT nag: if nothing is worth nudging, omit the nudge field entirely.',
  ].join('\n');

  return [stable, '', fresh, '', instructions].join('\n');
}

// --- Defensive parser: strip fences, JSON.parse, normalize. NEVER throws. ---

function parseTick(rawText) {
  if (!rawText) return EMPTY_TICK;
  const cleaned = String(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object') return EMPTY_TICK;

    const tick = {
      checklistUpdates: Array.isArray(parsed.checklistUpdates)
        ? parsed.checklistUpdates
            .filter((u) => u && u.id != null)
            .map((u) => ({ id: String(u.id), status: 'done', evidence: String(u.evidence || '') }))
        : [],
      direction: typeof parsed.direction === 'string' ? parsed.direction : '',
      directionChanged: parsed.directionChanged === true,
      suggestions: Array.isArray(parsed.suggestions)
        ? parsed.suggestions.map((s) => String(s)).filter((s) => s.length > 0).slice(0, 3)
        : [],
    };

    // nudge is optional: include only when the model returned a usable one.
    if (parsed.nudge && typeof parsed.nudge === 'object' && parsed.nudge.text) {
      tick.nudge = { text: String(parsed.nudge.text), reason: String(parsed.nudge.reason || '') };
    }

    return tick;
  } catch (e) {
    console.warn('copilot: tick JSON parse failed, returning empty tick. Raw:', String(rawText).slice(0, 200));
    return EMPTY_TICK;
  }
}

// --- Retry helper (same pattern as clean-transcript.js / briefer-core.js) ---

async function sendWithRetry(cmd, tries = 3) {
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
