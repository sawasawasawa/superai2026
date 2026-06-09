/**
 * WATCHER (stub).
 *
 * Real version: reason over the incoming transcript + the memory blackboard and DECIDE,
 * unprompted, whether this utterance contains a claim worth prosecuting (a checkable claim
 * or a candidate contradiction). This is the autonomy showpiece.
 *
 * TODO:
 *  - read recent context from AgentCore Memory / S3 Vectors
 *  - call a cheap model (Claude Haiku on Bedrock) as the gate
 * Stub: open a case whenever there is any transcript text.
 */
exports.handler = async (event) => {
  const transcript = event.transcript || '';
  const openCase = transcript.trim().length > 0;
  return { ...event, openCase, claim: transcript };
};
