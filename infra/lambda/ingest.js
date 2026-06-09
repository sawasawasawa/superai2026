const { SFNClient, StartExecutionCommand } = require('@aws-sdk/client-sfn');

const sfn = new SFNClient({});

/**
 * WebSocket default route. Client sends {"transcript":"...", "userId":"..."}.
 * Starts one courtroom execution per transcript chunk, carrying the connectionId
 * so the Push step can deliver the verdict back to this exact client.
 */
exports.handler = async (event) => {
  const connectionId = event && event.requestContext && event.requestContext.connectionId;
  let body = {};
  try {
    body = event.body ? JSON.parse(event.body) : {};
  } catch (e) {
    body = {};
  }
  const input = JSON.stringify({
    transcript: body.transcript || '',
    userId: body.userId || 'demo',
    connectionId,
  });
  await sfn.send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN, input }));
  return { statusCode: 200, body: 'accepted' };
};
