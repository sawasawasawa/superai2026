/**
 * PREP Lambda handler.
 *
 * Handles three HTTP routes for the conversation prep flow:
 *
 *   POST /prep
 *     Body: { userId, person?, intent, template? }
 *     -> Reads user profile, runs Scout, runs Briefer (if unambiguous person),
 *        persists a PrepSession, returns { sessionId, ...result }.
 *     -> If Scout returns candidates (ambiguous name): returns { sessionId, candidates }
 *        with session status 'needs-person'.
 *
 *   POST /prep/{id}/resolve-person
 *     Body: { candidateId }
 *     -> Loads PrepSession, enriches the chosen candidate via Scout, runs Briefer,
 *        updates session, returns { dossier, briefing, checklist }.
 *
 *   PATCH /prep/{id}/checklist
 *     Body: { items: [{ id, text, status }] }
 *     -> Overwrites the session's checklist field, returns the checklist.
 */

const { randomUUID } = require('crypto');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { scout } = require('./scout-core');
const { brief } = require('./briefer-core');

// --- Module-scope clients (created once per cold start) ---
const sm = new SecretsManagerClient({});
const bedrock = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// Cache the Exa key across warm invocations (same pattern as scout.js).
let cachedExaKey = null;

async function getExaKey() {
  if (cachedExaKey) return cachedExaKey;
  const arn = process.env.EXA_SECRET_ARN;
  if (!arn) return '';
  try {
    const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
    cachedExaKey = (r.SecretString || '').trim();
    return cachedExaKey;
  } catch (e) {
    console.error('prep: failed to read Exa secret', e && e.message);
    return '';
  }
}

// --- Helpers ---

const HEADERS = { 'content-type': 'application/json' };
const ok = (body) => ({ statusCode: 200, headers: HEADERS, body: JSON.stringify(body) });
const err = (code, msg, message) => ({ statusCode: code, headers: HEADERS, body: JSON.stringify(message ? { error: msg, message } : { error: msg }) });

function parseBody(event) {
  try { return event.body ? JSON.parse(event.body) : {}; } catch { return {}; }
}

function getPathId(event) {
  // Survive a direct invoke (no pathParameters) by parsing rawPath as a fallback.
  return event.pathParameters?.id || event.rawPath?.match(/^\/prep\/([^/]+)\//)?.[1] || null;
}

// Determine which route was called.
function route(event) {
  const method = (event.requestContext && event.requestContext.http && event.requestContext.http.method) || event.httpMethod || '';
  const rawPath = event.rawPath || event.path || '';

  if (method === 'POST' && rawPath === '/prep') return 'post-prep';
  if (method === 'POST' && rawPath.match(/^\/prep\/[^/]+\/resolve-person$/)) return 'resolve-person';
  if (method === 'PATCH' && rawPath.match(/^\/prep\/[^/]+\/checklist$/)) return 'patch-checklist';
  return null;
}

// --- Route handlers ---

async function handlePostPrep(event) {
  const body = parseBody(event);
  const { userId, person, intent, template } = body;

  if (!userId || !intent) {
    return err(400, 'userId and intent required');
  }

  // Snapshot the user's profile.
  let profileSnapshot = {};
  try {
    const r = await ddb.send(new GetCommand({ TableName: process.env.USERS_TABLE, Key: { userId: String(userId) } }));
    profileSnapshot = r.Item || {};
  } catch (e) {
    console.warn('prep: could not read user profile', e && e.message);
  }

  const exaKey = await getExaKey();
  const scoutResult = await scout({ person: person || {}, exaKey });

  const sessionId = randomUUID();

  if (scoutResult.candidates) {
    // Ambiguous: persist partial session and ask the caller to resolve.
    const session = {
      id: sessionId,
      userId: String(userId),
      person: person || null,
      intent,
      template: template || null,
      profileSnapshot,
      status: 'needs-person',
      createdAt: Date.now(),
    };
    await ddb.send(new PutCommand({ TableName: process.env.PREP_TABLE, Item: session }));
    return ok({ sessionId, candidates: scoutResult.candidates });
  }

  // Clear dossier: run the briefer.
  const dossier = scoutResult.dossier || {};
  const modelId = process.env.MODEL_ID;

  const briefResult = await brief({ dossier, intent, template, profile: profileSnapshot, bedrock, modelId });

  const session = {
    id: sessionId,
    userId: String(userId),
    person: person || null,
    intent,
    template: template || null,
    dossier,
    profileSnapshot,
    briefing: briefResult.briefing,
    checklist: briefResult.checklist,
    status: 'ready',
    createdAt: Date.now(),
  };
  await ddb.send(new PutCommand({ TableName: process.env.PREP_TABLE, Item: session }));

  return ok({ sessionId, dossier, briefing: briefResult.briefing, checklist: briefResult.checklist });
}

async function handleResolve(event) {
  const sessionId = getPathId(event);
  if (!sessionId) return err(400, 'session id required');

  const body = parseBody(event);
  const { candidateId } = body;
  if (!candidateId) return err(400, 'candidateId required');

  // Load existing session.
  const existing = await ddb.send(new GetCommand({ TableName: process.env.PREP_TABLE, Key: { id: sessionId } }));
  const session = existing.Item;
  if (!session) return err(404, 'session not found');

  const exaKey = await getExaKey();

  // Re-run scout with the chosen candidate (pass as a linkedin URL if the candidateId looks like a URL).
  const enrichedPerson = candidateId.startsWith('http')
    ? { linkedin: candidateId, name: session.person && session.person.name }
    : { name: candidateId };

  const scoutResult = await scout({ person: enrichedPerson, exaKey });

  // A name-only candidateId usually re-triggers disambiguation; don't brief on an empty dossier.
  if (scoutResult.candidates && !scoutResult.dossier) {
    return err(422, 'ambiguous', 'Pass the candidate URL from the candidates list (candidate.id/url) to resolve.');
  }

  const dossier = (scoutResult.dossier) || {};

  const modelId = process.env.MODEL_ID;
  const briefResult = await brief({
    dossier,
    intent: session.intent,
    template: session.template,
    profile: session.profileSnapshot,
    bedrock,
    modelId,
  });

  // Update the session in place.
  await ddb.send(new UpdateCommand({
    TableName: process.env.PREP_TABLE,
    Key: { id: sessionId },
    UpdateExpression: 'SET #dossier = :d, #briefing = :b, #checklist = :c, #status = :s',
    ExpressionAttributeNames: {
      '#dossier': 'dossier',
      '#briefing': 'briefing',
      '#checklist': 'checklist',
      '#status': 'status',
    },
    ExpressionAttributeValues: {
      ':d': dossier,
      ':b': briefResult.briefing,
      ':c': briefResult.checklist,
      ':s': 'ready',
    },
  }));

  return ok({ dossier, briefing: briefResult.briefing, checklist: briefResult.checklist });
}

async function handlePatchChecklist(event) {
  const sessionId = getPathId(event);
  if (!sessionId) return err(400, 'session id required');

  const body = parseBody(event);
  const { items } = body;
  if (!Array.isArray(items)) return err(400, 'items array required');

  // Validate and normalize items.
  const checklist = items.map((item, i) => ({
    id: String(item.id || `c${i + 1}`),
    text: String(item.text || ''),
    status: item.status === 'done' ? 'done' : 'open',
  })).filter((item) => item.text.length > 0);

  await ddb.send(new UpdateCommand({
    TableName: process.env.PREP_TABLE,
    Key: { id: sessionId },
    UpdateExpression: 'SET #checklist = :c',
    ExpressionAttributeNames: { '#checklist': 'checklist' },
    ExpressionAttributeValues: { ':c': checklist },
  }));

  return ok({ checklist });
}

// --- Main handler ---

exports.handler = async (event) => {
  const r = route(event);

  if (r === 'post-prep') return handlePostPrep(event);
  if (r === 'resolve-person') return handleResolve(event);
  if (r === 'patch-checklist') return handlePatchChecklist(event);

  return err(404, 'not found');
};
