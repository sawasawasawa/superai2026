const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, UpdateCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// WS `bind` route: associate this connection with a prep session so the Copilot
// tick can resolve { connectionId } -> sessionId. Body: { action:'bind', sessionId }.
exports.handler = async (event) => {
  const connectionId = event && event.requestContext && event.requestContext.connectionId;

  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const sessionId = body.sessionId ? String(body.sessionId) : '';

  if (connectionId && sessionId) {
    await ddb.send(
      new UpdateCommand({
        TableName: process.env.TABLE_NAME,
        Key: { connectionId },
        UpdateExpression: 'SET #sessionId = :s',
        ExpressionAttributeNames: { '#sessionId': 'sessionId' },
        ExpressionAttributeValues: { ':s': sessionId },
      }),
    );
  }

  return { statusCode: 200 };
};
