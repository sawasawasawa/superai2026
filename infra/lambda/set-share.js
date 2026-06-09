const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, UpdateCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// POST /share { userId, ts | tss:[...], shared } -> include/exclude one or many recordings
// from the common KB. Accepts a batch (tss) so toggling a whole grouped session is one call.
exports.handler = async (event) => {
  let b = {};
  try { b = event.body ? JSON.parse(event.body) : {}; } catch {}
  const tss = Array.isArray(b.tss) ? b.tss : (b.ts !== undefined ? [b.ts] : []);
  if (!b.userId || !tss.length) {
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'userId and ts/tss required' }) };
  }
  const shared = b.shared !== false;
  for (const ts of tss) {
    await ddb.send(new UpdateCommand({
      TableName: process.env.EVENTS_TABLE,
      Key: { userId: String(b.userId), ts: Number(ts) },
      UpdateExpression: 'SET #sh = :s',
      ExpressionAttributeNames: { '#sh': 'shared' },
      ExpressionAttributeValues: { ':s': shared },
    }));
  }
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: b.userId, count: tss.length, shared }) };
};
