/**
 * SCOUT Lambda handler.
 *
 * Reads the Exa API key from Secrets Manager (ARN in EXA_SECRET_ARN env var),
 * caches it across warm invocations, delegates all logic to scout-core.js.
 *
 * Invoked directly (aws lambda invoke or Step Functions); no HTTP route.
 *
 * Event shape (both direct payload and HTTP body are supported):
 *   { person: { name?, linkedin?, hints? } }
 *
 * Response shape:
 *   { dossier: { name, role, company, summary, recent, talkingPoints, sources } }
 *   OR
 *   { candidates: [{ id, title, company, location, url, snippet }] }
 */

const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { scout } = require('./scout-core');

const sm = new SecretsManagerClient({});

// Cache the key across warm invocations to avoid a Secrets Manager call per request.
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
    console.error('scout: failed to read Exa secret', e && e.message);
    return '';
  }
}

exports.handler = async (event) => {
  // Support both direct invocation payload and HTTP API body string.
  let parsed = event || {};
  if (typeof parsed.body === 'string') {
    try { parsed = JSON.parse(parsed.body); } catch (e) { console.warn('scout: body parse failed', e); }
  }

  const person = parsed.person || {};
  const exaKey = await getExaKey();
  const result = await scout({ person, exaKey });
  return result;
};
