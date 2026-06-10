const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, UpdateCommand, GetCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// PUT /me  { userId, name, role, company, bio, usageContext, defaultGoals, links, notes }  -> upserts profile fields; returns updated item.
// usageContext = free-text "how & why I use Relevnt in general" (standing context that personalizes prep, live, and follow-ups).
exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}

  const userId = body.userId;
  if (!userId) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId required' }) };
  }

  const fields = ['name', 'role', 'company', 'bio', 'usageContext', 'defaultGoals', 'links', 'notes'];
  const expressionParts = [];
  const attrNames = {};
  const attrValues = {};

  for (const field of fields) {
    if (body[field] !== undefined) {
      expressionParts.push(`#${field} = :${field}`);
      attrNames[`#${field}`] = field;
      attrValues[`:${field}`] = body[field];
    }
  }

  if (expressionParts.length === 0) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'no updatable fields provided' }) };
  }

  await ddb.send(new UpdateCommand({
    TableName: process.env.USERS_TABLE,
    Key: { userId },
    UpdateExpression: `SET ${expressionParts.join(', ')}`,
    ExpressionAttributeNames: attrNames,
    ExpressionAttributeValues: attrValues,
  }));

  const result = await ddb.send(new GetCommand({
    TableName: process.env.USERS_TABLE,
    Key: { userId },
  }));

  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(result.Item || {}) };
};
