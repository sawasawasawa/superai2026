const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// GET /search?q=...  -> keyword search across the SHARED knowledgebase (everyone's events).
// Returns matches with who said it + when. (Scan is fine at hackathon volume; upgrade to
// S3 Vectors semantic search later.)
exports.handler = async (event) => {
  const q = ((event.queryStringParameters && event.queryStringParameters.q) || '').toLowerCase();
  const res = await ddb.send(new ScanCommand({ TableName: process.env.EVENTS_TABLE, Limit: 1000 }));
  let items = res.Items || [];
  items = items.filter((i) => i.shared !== false); // common KB only (author may have removed some)
  if (q) items = items.filter((i) => String(i.text || '').toLowerCase().includes(q));
  items.sort((a, b) => b.ts - a.ts);
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(items.slice(0, 100)),
  };
};
