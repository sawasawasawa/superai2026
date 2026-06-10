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

// The Wall's "people you met" + "shared truth" needs a bit more: who was named and the
// courtroom verdict (the record). Opt in with ?include=analysis so the default list stays light.
const PROJECTION_FULL = PROJECTION + ', #a.people, #a.verdict, #a.claims';

exports.handler = async (event) => {
  const userId = event.queryStringParameters && event.queryStringParameters.userId;
  const full = event.queryStringParameters && event.queryStringParameters.include === 'analysis';
  const projection = full ? PROJECTION_FULL : PROJECTION;
  let items = [];
  let ExclusiveStartKey;
  do {
    const cmd = userId
      ? new QueryCommand({
          TableName: process.env.EVENTS_TABLE,
          KeyConditionExpression: 'userId = :u',
          ExpressionAttributeValues: { ':u': String(userId) },
          ProjectionExpression: projection,
          ExpressionAttributeNames: NAMES,
          ExclusiveStartKey,
        })
      : new ScanCommand({
          TableName: process.env.EVENTS_TABLE,
          ProjectionExpression: projection,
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
