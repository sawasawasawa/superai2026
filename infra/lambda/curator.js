const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
const { randomUUID } = require('crypto');
const { converse } = require('./bedrock-converse');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const br = new BedrockRuntimeClient({});
const MODEL = process.env.MODEL_ID || 'us.amazon.nova-pro-v1:0';

function parseJsonLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

const peopleNames = (a) => (Array.isArray(a.people) ? a.people : [])
  .map((p) => (typeof p === 'string' ? p : (p && p.name) || '')).filter(Boolean);
const claimList = (a) => (Array.isArray(a.claims) ? a.claims : [])
  .map((c) => (typeof c === 'string' ? c : (c && c.text) || '')).filter(Boolean);

/**
 * CuratorFn: the knowledgebase self-improvement loop. Invoked async by analyze.js with
 * { userId, ts } right after a conversation is analyzed. Two jobs at different trust levels:
 *   (1) AUTONOMOUS knowledgebase tidy: write a crisp consolidated takeaway onto the event.
 *   (2) HUMAN-IN-THE-LOOP: propose durable updates to the user's standing personal context
 *       (usageContext). Proposals are PENDING only; the user's context is NEVER changed here.
 *       Approval happens via POST /context/resolve (context.js).
 */
exports.handler = async (event) => {
  const userId = String((event && (event.userId || (event.detail && event.detail.userId))) || '');
  const ts = Number((event && (event.ts || (event.detail && event.detail.ts))) || 0);
  if (!userId || !ts) { console.warn('curator: missing userId/ts', JSON.stringify(event || {}).slice(0, 200)); return { ok: false }; }

  const [evRes, userRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: process.env.EVENTS_TABLE, Key: { userId, ts } })),
    ddb.send(new GetCommand({ TableName: process.env.USERS_TABLE, Key: { userId } })),
  ]);
  const ev = evRes.Item;
  if (!ev || !ev.analysis) { console.warn('curator: no analyzed event', userId, ts); return { ok: false }; }
  const user = userRes.Item || {};
  const a = ev.analysis || {};

  const profileCtx = [
    user.name ? `Name: ${user.name}` : '',
    [user.role, user.company].filter(Boolean).length ? `Role: ${[user.role, user.company].filter(Boolean).join(', ')}` : '',
    `Standing personal context (usageContext): ${user.usageContext ? user.usageContext : '(none yet)'}`,
  ].filter(Boolean).join('\n');

  const convoCtx = [
    a.summary ? `Summary: ${a.summary}` : '',
    peopleNames(a).length ? `People: ${peopleNames(a).join(', ')}` : '',
    Array.isArray(a.topics) && a.topics.length ? `Topics: ${a.topics.join(', ')}` : '',
    claimList(a).length ? `Claims: ${claimList(a).slice(0, 8).join('; ')}` : '',
    `Transcript excerpt: ${String(ev.text || '').slice(0, 3000)}`,
  ].filter(Boolean).join('\n');

  const prompt =
    'You maintain a professional second-brain for the user below. Given ONE new conversation, do two things.\n' +
    '1) consolidated: a crisp 1 to 2 sentence takeaway of this conversation for the knowledgebase.\n' +
    "2) proposals: 0 to 3 DURABLE updates to the user's STANDING personal context (usageContext) that this " +
    'conversation justifies (a new relationship, an ongoing goal, a stated preference, a commitment). Propose ONLY ' +
    'well-supported, lasting facts, never transient details; an empty list is correct when nothing durable changed. ' +
    'Each proposal: text (the standing fact to remember, written in the first person, one sentence), rationale (one ' +
    'sentence on why, referencing the conversation), confidence (0..1).\n' +
    'Use commas and periods, never dashes. Return ONLY minified JSON: ' +
    '{"consolidated": string, "proposals": [{"text": string, "rationale": string, "confidence": number}]}.\n\n' +
    'USER:\n' + profileCtx + '\n\nNEW CONVERSATION:\n' + convoCtx;

  let out = {};
  try {
    const { response } = await converse(
      br,
      { messages: [{ role: 'user', content: [{ text: prompt }] }], inferenceConfig: { maxTokens: 900, temperature: 0.2 } },
      MODEL,
    );
    const raw = (response.output.message.content || []).map((c) => c.text || '').join('').trim();
    out = parseJsonLoose(raw) || {};
  } catch (e) { console.error('curator: bedrock failed', e && e.name, e && e.message); return { ok: false }; }

  // (1) Autonomous knowledgebase tidy: store the consolidated takeaway on the event (best-effort).
  if (out.consolidated) {
    try {
      await ddb.send(new UpdateCommand({
        TableName: process.env.EVENTS_TABLE,
        Key: { userId, ts },
        UpdateExpression: 'SET #a.#c = :c',
        ExpressionAttributeNames: { '#a': 'analysis', '#c': 'consolidated' },
        ExpressionAttributeValues: { ':c': String(out.consolidated).slice(0, 400) },
      }));
    } catch (e) { console.warn('curator: consolidated write failed', e && e.message); }
  }

  // (2) HUMAN-IN-THE-LOOP: append PENDING proposals to the user row. Nothing is applied here.
  const proposals = (Array.isArray(out.proposals) ? out.proposals : [])
    .filter((p) => p && p.text)
    .slice(0, 3)
    .map((p) => ({
      id: randomUUID(),
      text: String(p.text).slice(0, 300),
      rationale: String(p.rationale || '').slice(0, 300),
      confidence: typeof p.confidence === 'number' ? p.confidence : 0.5,
      sourceTs: ts,
      status: 'pending',
      createdAt: Date.now(),
    }));

  if (proposals.length) {
    try {
      await ddb.send(new UpdateCommand({
        TableName: process.env.USERS_TABLE,
        Key: { userId },
        UpdateExpression: 'SET contextProposals = list_append(if_not_exists(contextProposals, :empty), :new)',
        ExpressionAttributeValues: { ':empty': [], ':new': proposals },
      }));
    } catch (e) { console.warn('curator: proposals write failed', e && e.message); }
  }

  console.log('curator', userId, ts, 'consolidated:', !!out.consolidated, 'proposals:', proposals.length);
  return { ok: true, proposals: proposals.length };
};
