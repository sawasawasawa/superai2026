const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const json = (statusCode, obj) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(obj),
});

// POST /events
//   transcript form: { userId, type, text }              -> upsert one row per session (Put, unchanged)
//   metadata form:   { userId, ts, people, emailDraft }  -> MERGE onto the same (userId, ts) row
//
// The mobile app uses the metadata form right after a recording to attach who was in the
// conversation + a follow-up email draft. We MERGE with UpdateCommand (not Put) so we never
// clobber the live transcript or the async analysis. analyze.js upgrades the same row in
// place and preserves these extra top-level fields via its `...existing` spread.
exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  if (!body.userId) return json(400, { error: 'userId required' });

  const userId = String(body.userId);
  const ts = body.ts ? Number(body.ts) : Date.now(); // stable ts => one row per session

  const hasMeta = body.people !== undefined || body.emailDraft !== undefined
    || body.durationMs !== undefined || body.speakers !== undefined;
  if (hasMeta) {
    const sets = [];
    const names = {};
    const values = {};
    if (body.people !== undefined) {
      sets.push('#people = :people');
      names['#people'] = 'people';
      values[':people'] = (Array.isArray(body.people) ? body.people : []).map(String);
    }
    if (body.emailDraft !== undefined) {
      sets.push('#emailDraft = :emailDraft');
      names['#emailDraft'] = 'emailDraft';
      values[':emailDraft'] = String(body.emailDraft || '');
    }
    if (body.durationMs !== undefined) {
      // Real recording length, sent by the client on stop (not estimated).
      sets.push('#durationMs = :durationMs');
      names['#durationMs'] = 'durationMs';
      values[':durationMs'] = Number(body.durationMs) || 0;
    }
    if (body.speakers !== undefined) {
      // Map of diarization label -> human name, e.g. { spk_0: "Megan", spk_1: "Stephane" }.
      const sp = {};
      if (body.speakers && typeof body.speakers === 'object') {
        for (const k of Object.keys(body.speakers)) sp[String(k)] = String(body.speakers[k] || '');
      }
      sets.push('#speakers = :speakers');
      names['#speakers'] = 'speakers';
      values[':speakers'] = sp;
    }
    // Seed row defaults only if the row does not exist yet (so a later transcript/analysis
    // write is not overridden, and an analysis-first ordering is not stomped).
    sets.push('#type = if_not_exists(#type, :type)');
    names['#type'] = 'type';
    values[':type'] = body.type || 'transcript';
    sets.push('#shared = if_not_exists(#shared, :shared)');
    names['#shared'] = 'shared';
    values[':shared'] = body.shared !== false;

    await ddb.send(new UpdateCommand({
      TableName: process.env.EVENTS_TABLE,
      Key: { userId, ts },
      UpdateExpression: 'SET ' + sets.join(', '),
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    }));
    return json(200, { userId, ts, people: values[':people'], emailDraft: values[':emailDraft'] });
  }

  // Original transcript path (web client): full upsert of one row per session.
  const item = {
    userId,
    ts,
    type: body.type || 'transcript',
    text: String(body.text || ''),
    shared: body.shared !== false, // default: goes to the common knowledgebase
  };
  await ddb.send(new PutCommand({ TableName: process.env.EVENTS_TABLE, Item: item }));
  return json(200, item);
};
