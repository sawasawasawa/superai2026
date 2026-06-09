const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

exports.handler = async (event) => {
  const connectionId = event && event.requestContext && event.requestContext.connectionId;
  await ddb.send(
    new PutCommand({
      TableName: process.env.TABLE_NAME,
      Item: { connectionId, connectedAt: Date.now() },
    }),
  );
  return { statusCode: 200, body: 'connected' };
};
