const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, DeleteCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

exports.handler = async (event) => {
  const connectionId = event && event.requestContext && event.requestContext.connectionId;
  await ddb.send(
    new DeleteCommand({
      TableName: process.env.TABLE_NAME,
      Key: { connectionId },
    }),
  );
  return { statusCode: 200, body: 'disconnected' };
};
