const { ApiGatewayManagementApiClient, PostToConnectionCommand } = require('@aws-sdk/client-apigatewaymanagementapi');

const client = new ApiGatewayManagementApiClient({ endpoint: process.env.CALLBACK_URL });

/**
 * PUSH: deliver the verdict back to the originating client over the WebSocket.
 * Input is the Judge's output (carries connectionId end-to-end through the state machine).
 */
exports.handler = async (event) => {
  const connectionId = event.connectionId;
  const payload = {
    type: 'verdict',
    verdict: event.verdict,
    gotchaLine: event.gotchaLine,
    confidence: event.confidence,
    claim: event.claim,
  };
  if (connectionId) {
    try {
      await client.send(
        new PostToConnectionCommand({
          ConnectionId: connectionId,
          Data: Buffer.from(JSON.stringify(payload)),
        }),
      );
    } catch (err) {
      // Stale connection or client gone: log and move on (fail open).
      console.error('push failed', err);
    }
  }
  return { ...event, pushed: true };
};
