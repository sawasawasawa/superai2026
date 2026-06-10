const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// GET /me?userId=<id>  -> returns the profile item, or {} if not found.
exports.handler = async (event) => {
  const userId = event.queryStringParameters && event.queryStringParameters.userId;
  if (!userId) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId required' }) };
  }

  const result = await ddb.send(new GetCommand({
    TableName: process.env.USERS_TABLE,
    Key: { userId },
  }));

  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(result.Item || {}) };
};
