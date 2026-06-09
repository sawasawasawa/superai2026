const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const MAX = 5000; // safety cap

// GET /browse?userId=optional -> ALL recordings (paginated), optionally filtered by author.
// Returns a LIGHT projection only: the list view needs ids, KB status, and the precomputed
// analysis fields (summary, topics, words, preview). We deliberately do NOT return the full
// `text`/`liveText` (KBs per row) or the heavy analysis sub-objects (claims/exa/verdict),
// so the page loads fast even with thousands of rows.
const PROJECTION = 'userId, ts, #t, #s, #d, #a.summary, #a.topics, #a.words, #a.preview';
const NAMES = { '#t': 'type', '#s': 'shared', '#a': 'analysis', '#d': 'durationMs' };

exports.handler = async (event) => {
  const userId = event.queryStringParameters && event.queryStringParameters.userId;
  let items = [];
  let ExclusiveStartKey;
  do {
    const cmd = userId
      ? new QueryCommand({
          TableName: process.env.EVENTS_TABLE,
          KeyConditionExpression: 'userId = :u',
          ExpressionAttributeValues: { ':u': String(userId) },
          ProjectionExpression: PROJECTION,
          ExpressionAttributeNames: NAMES,
          ExclusiveStartKey,
        })
      : new ScanCommand({
          TableName: process.env.EVENTS_TABLE,
          ProjectionExpression: PROJECTION,
          ExpressionAttributeNames: NAMES,
          ExclusiveStartKey,
        });
    const r = await ddb.send(cmd);
    items.push(...(r.Items || []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey && items.length < MAX);

  items.sort((a, b) => b.ts - a.ts);
  return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(items) };
};
