/**
 * BEDROCK-CONVERSE: a Converse call with automatic model fallback.
 *
 * The hackathon account's Claude 4.6 access is flaky (the AWS Marketplace
 * subscription is intermittently "still being processed" -> AccessDeniedException),
 * while Amazon Nova is never Marketplace-gated and always works. This helper tries
 * the preferred model first and, on a model-specific failure (access denied / bad id),
 * moves on to the next model in a quality-ordered chain that ends at a guaranteed-
 * available Amazon model. Transient errors (throttle / unavailable) retry the SAME
 * model with backoff instead of switching.
 *
 * Used by: briefer-core.js, copilot.js
 */

const { ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');

// Quality-ordered preference. Preferred (caller's MODEL_ID) is tried first; the chain
// ends at the best Amazon model, which is never Marketplace-gated -> reliable fallback.
const STANDARD_FALLBACKS = [
  'us.anthropic.claude-opus-4-6-v1',
  'us.anthropic.claude-sonnet-4-6',
  'us.amazon.nova-pro-v1:0',   // best non-Marketplace model: the dependable floor
  'us.amazon.nova-lite-v1:0',
];

// Model-specific failures: this model won't work, try the NEXT one (do not retry it).
const SWITCH_MODEL = new Set([
  'AccessDeniedException',
  'ResourceNotFoundException',
  'ValidationException',
]);

// Transient failures: retry the SAME model with backoff.
const RETRY_SAME = new Set([
  'ThrottlingException',
  'ServiceUnavailableException',
  'ModelNotReadyException',
  'ModelTimeoutException',
  'InternalServerException',
]);

// Remember the first model that worked in this process so later calls (esp. the
// latency-sensitive copilot tick) skip the dead Claude ids instead of re-probing them.
let lastGood = null;

function buildChain(preferred) {
  const chain = [preferred, ...STANDARD_FALLBACKS].filter(Boolean);
  if (lastGood) chain.unshift(lastGood); // try the known-good one first
  return [...new Set(chain)];            // de-dupe, preserve order
}

async function sendSameWithRetry(client, cmd, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await client.send(cmd); }
    catch (e) {
      lastErr = e;
      if (!RETRY_SAME.has(e && e.name)) throw e; // not transient -> let caller decide
      await new Promise((res) => setTimeout(res, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

/**
 * Run a Converse request, falling back across models on model-specific failures.
 *
 * @param {import('@aws-sdk/client-bedrock-runtime').BedrockRuntimeClient} client
 * @param {object} params  ConverseCommand input WITHOUT modelId (messages, inferenceConfig, system?, ...).
 * @param {string} preferredModelId  the caller's first-choice model.
 * @returns {Promise<{ response: object, modelId: string }>}
 */
async function converse(client, params, preferredModelId) {
  const chain = buildChain(preferredModelId);
  let lastErr;

  for (const modelId of chain) {
    try {
      const response = await sendSameWithRetry(client, new ConverseCommand({ ...params, modelId }));
      if (lastGood !== modelId) {
        if (modelId !== preferredModelId) console.warn(`bedrock-converse: using fallback model ${modelId} (preferred ${preferredModelId} unavailable)`);
        lastGood = modelId;
      }
      return { response, modelId };
    } catch (e) {
      lastErr = e;
      if (SWITCH_MODEL.has(e && e.name)) {
        console.warn(`bedrock-converse: ${modelId} unavailable (${e.name}); trying next model`);
        if (lastGood === modelId) lastGood = null; // the cached good one went bad
        continue;
      }
      throw e; // unexpected / non-recoverable
    }
  }
  throw lastErr;
}

module.exports = { converse };
