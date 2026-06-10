/**
 * FOLLOW-UP Lambda handler (POST /follow-up).
 *
 * Turns a finished conversation into a warm, researched follow-up email draft.
 * Inputs (any subset): the conversation transcript, the user's intent, the person,
 * and/or a dossier already built during prep. If no dossier is supplied we run
 * Scout (Exa) to fetch public professional info + citations, then ask Claude
 * (Bedrock Converse, with the standard model-fallback chain) to draft the email.
 *
 * Mirrors prep.js (Exa secret cache + Bedrock) and copilot.js (strict-JSON parse).
 *
 *   Body: { userId?, person?: {name,linkedin,hints}, intent?, transcript?,
 *           dossier?, sessionId? }
 *   200 : { emailDraft, subject, body, dossier, citations: [{title,url}] }
 */

const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');
const { scout } = require('./scout-core');
const { converse } = require('./bedrock-converse');

const sm = new SecretsManagerClient({});
const br = new BedrockRuntimeClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const MODEL = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';

const HEADERS = { 'content-type': 'application/json' };
const ok = (body) => ({ statusCode: 200, headers: HEADERS, body: JSON.stringify(body) });
const err = (code, msg) => ({ statusCode: code, headers: HEADERS, body: JSON.stringify({ error: msg }) });

let cachedExaKey = null;
async function getExaKey() {
  if (cachedExaKey) return cachedExaKey;
  const arn = process.env.EXA_SECRET_ARN;
  if (!arn) return '';
  try {
    const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
    cachedExaKey = (r.SecretString || '').trim();
    return cachedExaKey;
  } catch (e) {
    console.error('follow-up: failed to read Exa secret', e && e.message);
    return '';
  }
}

exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : (event || {}); } catch {}
  let { userId, person, intent, transcript, dossier, sessionId } = body;

  // If a prep session is referenced, reuse its dossier / intent / person.
  if (sessionId && (!dossier || !intent)) {
    try {
      const r = await ddb.send(new GetCommand({ TableName: process.env.PREP_TABLE, Key: { id: String(sessionId) } }));
      if (r.Item) {
        dossier = dossier || r.Item.dossier;
        intent = intent || r.Item.intent;
        person = person || r.Item.person;
      }
    } catch (e) {
      console.warn('follow-up: prep session lookup failed', e && e.message);
    }
  }

  // Get a dossier (with citations). If one was supplied and has a name, trust it;
  // otherwise research the person via Exa.
  if ((!dossier || !dossier.name) && (person && (person.name || person.linkedin))) {
    const exaKey = await getExaKey();
    const scoutResult = await scout({ person, exaKey });
    if (scoutResult.dossier) dossier = scoutResult.dossier;
    else if (scoutResult.candidates && scoutResult.candidates[0]) {
      const c = scoutResult.candidates[0];
      dossier = { name: c.title || person.name, role: '', company: c.company || '', summary: c.snippet || '', recent: [], talkingPoints: [], sources: c.url ? [{ title: c.title || c.url, url: c.url }] : [] };
    }
  }
  dossier = dossier || { name: (person && person.name) || '', role: '', company: '', summary: '', recent: [], talkingPoints: [], sources: [] };

  const citations = Array.isArray(dossier.sources) ? dossier.sources : [];

  // Draft the email with Bedrock.
  const prompt = buildPrompt({ dossier, intent, transcript });
  let drafted = null;
  try {
    const { response } = await converse(br, {
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 900, temperature: 0.4 },
    }, MODEL);
    const rawText = (response.output.message.content || []).map((c) => c.text || '').join('').trim();
    drafted = parseDraft(rawText);
  } catch (e) {
    console.error('follow-up: bedrock call failed (all models)', e && e.message);
  }

  if (!drafted) {
    // Safe fallback so the endpoint never hard-fails the UI.
    const name = (dossier.name || '').split(' ')[0] || 'there';
    drafted = {
      subject: 'Following up',
      body: `Hi ${name},\n\nGreat speaking with you. I wanted to follow up on ${intent || 'our conversation'} and find a concrete next step. Would you be open to a short call this week?\n\nBest,`,
    };
  }

  const emailDraft = `Subject: ${drafted.subject}\n\n${drafted.body}`;
  return ok({ emailDraft, subject: drafted.subject, body: drafted.body, dossier, citations });
};

function buildPrompt({ dossier, intent, transcript }) {
  const d = dossier || {};
  const ctx = [
    'You are drafting a warm, specific, professional follow-up email on behalf of the user, after a real conversation.',
    '',
    'PERSON (public professional info):',
    d.name ? `Name: ${d.name}` : '',
    [d.role, d.company].filter(Boolean).length ? `Role: ${[d.role, d.company].filter(Boolean).join(', ')}` : '',
    d.summary ? `Summary: ${d.summary}` : '',
    Array.isArray(d.recent) && d.recent.length ? `Recent: ${d.recent.join('; ')}` : '',
    Array.isArray(d.talkingPoints) && d.talkingPoints.length ? `Talking points: ${d.talkingPoints.join('; ')}` : '',
    '',
    intent ? `THE USER'S INTENT FOR THE CONVERSATION: ${intent}` : '',
    '',
    'WHAT WAS ACTUALLY DISCUSSED (transcript, may be partial or empty):',
    (transcript && String(transcript).slice(0, 6000)) || '(no transcript captured; draft from the intent and the person context)',
  ].filter(Boolean).join('\n');

  const firstName = (d.name || '').trim().split(/\s+/)[0] || '';
  const instructions = [
    '',
    'Write the follow-up email. You are the SENDER (the user), writing TO the person above (the recipient).',
    firstName ? `Greet the recipient by their first name: "Hi ${firstName},".` : 'Open with a simple, warm greeting.',
    'It must: reference something specific that was discussed (or, if no transcript, the intent), answer or advance one open thread with a concrete fact or resource, and propose one concrete next step. Warm, concise, no filler.',
    'CRITICAL: never use bracket placeholders of any kind (no [Name], [Recipient\'s Name], [Company], [Your Name], etc.). If you do not know a detail, write around it. End with a simple signoff like "Best," on its own line (do not invent a signature name).',
    'Do not use em dashes or en dashes; use commas, periods, or parentheses.',
    '',
    'Reply with STRICT JSON ONLY (no markdown, no code fences), EXACTLY:',
    '{ "subject": "<short subject line>", "body": "<the email body, plain text, use \\n for line breaks>" }',
  ].filter(Boolean).join('\n');

  return ctx + '\n' + instructions;
}

function parseDraft(rawText) {
  if (!rawText) return null;
  const cleaned = String(rawText).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    const p = JSON.parse(cleaned);
    if (p && typeof p === 'object' && (p.subject || p.body)) {
      return { subject: String(p.subject || 'Following up'), body: String(p.body || '') };
    }
  } catch {
    // Model returned prose instead of JSON: use it as the body.
    if (cleaned.length > 0) return { subject: 'Following up', body: cleaned };
  }
  return null;
}
