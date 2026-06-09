/**
 * PROSECUTOR (stub).
 *
 * Real version: gather evidence and score confidence.
 *  - recall contradicting past statements from the memory blackboard (S3 Vectors / AgentCore Memory)
 *  - call Exa to fact-check world-falsifiable claims against the live web
 *  - optionally a Claude call to weigh the evidence
 * Reads EXA_SECRET_ARN from the environment (Secrets Manager).
 * Stub: return canned evidence + a fixed confidence.
 */
exports.handler = async (event) => {
  return {
    ...event,
    evidence: 'STUB: a prior statement on the blackboard contradicts this claim',
    confidence: 0.86,
  };
};
