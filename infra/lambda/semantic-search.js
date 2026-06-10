const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const br = new BedrockRuntimeClient({});
// Amazon Titan Text Embeddings V2 (reliable Amazon model, no Marketplace subscription issues)
const EMBED_MODEL = process.env.EMBED_MODEL_ID || 'amazon.titan-embed-text-v2:0';

// Vectors are normalized at embed time, so cosine similarity == dot product. Fast enough for
// hackathon volume (hundreds of rows). Roadmap upgrade: swap this retrieve step for S3 Vectors
// QueryVectors once the buaya-vectors index is provisioned (see docs/20260610_semantic-rag-grounding-plan.md 1c).
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

async function embed(text) {
  const body = JSON.stringify({ inputText: String(text).slice(0, 8000), dimensions: 512, normalize: true });
  const r = await br.send(new InvokeModelCommand({
    modelId: EMBED_MODEL,
    contentType: 'application/json',
    accept: 'application/json',
    body,
  }));
  return JSON.parse(Buffer.from(r.body).toString()).embedding;
}

// GET /semantic?q=...&k=20 -> semantic kNN over the shared knowledgebase.
// Returns the same JSON array shape as search-events.js so the web client barely changes.
// On missing q returns 400. k is capped at 100.
exports.handler = async (event) => {
  const qp = event.queryStringParameters || {};
  const q = (qp.q || '').trim();
  const k = Math.min(Number(qp.k) || 20, 100);

  if (!q) {
    return {
      statusCode: 400,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'q required' }),
    };
  }

  const qv = await embed(q);
  const res = await ddb.send(new ScanCommand({ TableName: process.env.EVENTS_TABLE, Limit: 1000 }));

  const scored = (res.Items || [])
    .filter((i) => i.shared !== false && Array.isArray(i.embedding) && i.embedding.length === qv.length)
    .map((i) => ({ score: dot(qv, i.embedding), item: i }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ score, item }) => {
      // Strip the embedding vector from the response (keeps payload small, same as browse-events)
      const { embedding: _omit, ...rest } = item;
      return { ...rest, _score: Number(score.toFixed(4)) };
    });

  return {
    statusCode: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(scored),
  };
};
