const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// GET /event?userId=&ts= -> the FULL single row (text, analysis, speakers, ...).
// The browse list is a light projection (no transcripts), so this is what the UI calls
// when you click into one recording to read the whole thing.
exports.handler = async (event) => {
  const q = (event && event.queryStringParameters) || {};
  if (!q.userId || !q.ts) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId and ts required' }) };
  }
  const r = await ddb.send(new GetCommand({
    TableName: process.env.EVENTS_TABLE,
    Key: { userId: String(q.userId), ts: Number(q.ts) },
  }));
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(r.Item || null) };
};
