const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const HEADERS = { 'content-type': 'application/json' };
const resp = (code, obj) => ({ statusCode: code, headers: HEADERS, body: JSON.stringify(obj) });

// The human-in-the-loop review surface for CuratorFn's personal-context proposals.
//
//   GET  /context?userId=<id>            -> { proposals: pending[], usageContext }
//   POST /context/resolve { userId, id, action: 'apply'|'reject', value? }
//     apply  -> append the (optionally edited `value`) fact to usageContext, mark the proposal applied.
//     reject -> mark the proposal rejected; usageContext is untouched.
//
// HITL gate: the user's standing context (usageContext) is NEVER changed except by an explicit
// apply here. CuratorFn only ever writes PENDING proposals.
exports.handler = async (event) => {
  const method = (event.requestContext && event.requestContext.http && event.requestContext.http.method)
    || event.httpMethod || 'GET';

  if (method === 'GET') {
    const userId = event.queryStringParameters && event.queryStringParameters.userId;
    if (!userId) return resp(400, { error: 'userId required' });
    const u = (await ddb.send(new GetCommand({ TableName: process.env.USERS_TABLE, Key: { userId } }))).Item || {};
    const proposals = (Array.isArray(u.contextProposals) ? u.contextProposals : []).filter((p) => p && p.status === 'pending');
    return resp(200, { proposals, usageContext: u.usageContext || '' });
  }

  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const { userId, id, action } = body;
  const value = body.value;
  if (!userId || !id || (action !== 'apply' && action !== 'reject')) {
    return resp(400, { error: 'userId, id, and action (apply|reject) are required' });
  }

  const u = (await ddb.send(new GetCommand({ TableName: process.env.USERS_TABLE, Key: { userId } }))).Item || {};
  const list = Array.isArray(u.contextProposals) ? u.contextProposals : [];
  const idx = list.findIndex((p) => p && p.id === id);
  if (idx < 0) return resp(404, { error: 'proposal not found' });

  let usageContext = u.usageContext || '';
  if (action === 'apply') {
    const fact = (value && String(value).trim()) || list[idx].text;
    usageContext = usageContext ? `${usageContext}\n- ${fact}` : `- ${fact}`;
    list[idx] = { ...list[idx], status: 'applied', appliedText: fact, resolvedAt: Date.now() };
  } else {
    list[idx] = { ...list[idx], status: 'rejected', resolvedAt: Date.now() };
  }

  await ddb.send(new UpdateCommand({
    TableName: process.env.USERS_TABLE,
    Key: { userId },
    UpdateExpression: 'SET contextProposals = :l, usageContext = :u',
    ExpressionAttributeValues: { ':l': list, ':u': usageContext },
  }));

  return resp(200, { ok: true, usageContext, proposals: list.filter((p) => p && p.status === 'pending') });
};
