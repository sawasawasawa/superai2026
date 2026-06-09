const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, QueryCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// GET /users/{userId}/events  -> most recent events for that user (newest first).
exports.handler = async (event) => {
  const userId = event.pathParameters && event.pathParameters.userId;
  if (!userId) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId required' }) };
  }
  const res = await ddb.send(
    new QueryCommand({
      TableName: process.env.EVENTS_TABLE,
      KeyConditionExpression: 'userId = :u',
      ExpressionAttributeValues: { ':u': String(userId) },
      ScanIndexForward: false,
      Limit: 50,
    }),
  );
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(res.Items || []) };
};
