const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// POST /users  { displayName }  -> creates a lightweight profile.
exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const displayName = String(body.displayName || 'anon').slice(0, 60);
  const item = { userId: randomUUID(), displayName, createdAt: Date.now() };
  await ddb.send(new PutCommand({ TableName: process.env.USERS_TABLE, Item: item }));
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(item) };
};
