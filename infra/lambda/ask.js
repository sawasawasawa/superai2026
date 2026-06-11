const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { BedrockRuntimeClient, InvokeModelCommand, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const br = new BedrockRuntimeClient({});
const sm = new SecretsManagerClient({});
const EMBED_MODEL = process.env.EMBED_MODEL_ID || 'amazon.titan-embed-text-v2:0';
const MODEL = process.env.MODEL_ID || 'us.amazon.nova-pro-v1:0';        // generation pinned to reliable Nova
const FALLBACK = process.env.FALLBACK_MODEL_ID || 'us.amazon.nova-lite-v1:0';
// Vercel AI Gateway: a single provider-agnostic endpoint (OpenAI-compatible) with built-in failover
// + spend observability. When a Gateway key is present, the KB answer is generated through it; if the
// key is absent or the call fails, generation falls back to Bedrock below.
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const GATEWAY_MODEL = process.env.AI_GATEWAY_MODEL || 'anthropic/claude-haiku-4.5';
// The key lives in Secrets Manager (AI_GATEWAY_SECRET_ARN) so it is never a plaintext Lambda env var;
// AI_GATEWAY_API_KEY is kept only as a local/dev fallback. Cached after the first read.
let cachedGatewayKey = null;
async function getGatewayKey() {
  if (cachedGatewayKey !== null) return cachedGatewayKey;
  const arn = process.env.AI_GATEWAY_SECRET_ARN;
  if (arn) {
    try {
      const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
      cachedGatewayKey = (r.SecretString || '').trim();
      return cachedGatewayKey;
    } catch (e) { console.warn('ask: failed to read gateway secret', e && e.message); }
  }
  cachedGatewayKey = (process.env.AI_GATEWAY_API_KEY || '').trim();
  return cachedGatewayKey;
}

// userId -> the teammate's real name (the person who recorded the conversation).
const TEAM = { buaya: 'Mateusz', megan: 'Megan', stephane: 'Stephane', kuan: 'Kuan' };
const TZ_OFFSET_MS = 8 * 3600 * 1000; // Asia/Singapore (the hackathon venue), for "today"/"yesterday".

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

async function embed(text) {
  const r = await sendWithRetry(new InvokeModelCommand({
    modelId: EMBED_MODEL, contentType: 'application/json', accept: 'application/json',
    body: JSON.stringify({ inputText: String(text).slice(0, 8000), dimensions: 512, normalize: true }),
  }));
  return JSON.parse(Buffer.from(r.body).toString()).embedding;
}
// Generation through Vercel AI Gateway (OpenAI-compatible chat completions). Returns the answer text,
// or throws so converse() can fall back to Bedrock.
async function converseViaGateway(prompt, maxTokens, key) {
  const r = await fetch(GATEWAY_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: GATEWAY_MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.1, max_tokens: maxTokens || 900, stream: false }),
  });
  if (!r.ok) throw new Error(`gateway HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return ((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '').trim();
}
async function converse(prompt, maxTokens) {
  // Vercel AI Gateway first (the team's KB answer is generated through the Gateway); Bedrock is the
  // automatic fallback when the key is absent or the Gateway call fails.
  const key = await getGatewayKey();
  if (key) {
    try { const t = await converseViaGateway(prompt, maxTokens, key); if (t) return t; console.warn('gateway returned empty, falling back to bedrock'); }
    catch (e) { console.warn('gateway gen failed, falling back to bedrock', e && e.message); }
  }
  const mk = (m) => new ConverseCommand({ modelId: m, messages: [{ role: 'user', content: [{ text: prompt }] }], inferenceConfig: { maxTokens: maxTokens || 900, temperature: 0.1 } });
  let r; try { r = await sendWithRetry(mk(MODEL)); } catch (e) { console.warn('primary gen failed, falling back', e && e.name); r = await sendWithRetry(mk(FALLBACK)); }
  return (r.output.message.content || []).map((c) => c.text || '').join('').trim();
}
async function sendWithRetry(cmd, tries = 5) {
  const RETRYABLE = ['AccessDeniedException', 'ThrottlingException', 'ServiceUnavailableException', 'ModelNotReadyException', 'ModelTimeoutException'];
  let last; for (let i = 0; i < tries; i++) { try { return await br.send(cmd); } catch (e) { last = e; if (!RETRYABLE.includes(e && e.name)) throw e; await new Promise((res) => setTimeout(res, 600 * (i + 1))); } } throw last;
}
function parseJsonLoose(s) { if (!s) return null; try { return JSON.parse(s); } catch {} const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} } return null; }

// Local (SG) calendar-day start, as epoch ms, for `daysAgo` days back.
function dayStart(daysAgo) {
  const now = Date.now();
  const localMidnight = Math.floor((now + TZ_OFFSET_MS) / 86400000) * 86400000 - TZ_OFFSET_MS;
  return localMidnight - daysAgo * 86400000;
}
// Detect a time window from the question. Returns {from,to,label} or null.
function parseWindow(q) {
  const s = q.toLowerCase();
  if (/\btoday\b|\bthis morning\b|\btonight\b|\bso far today\b/.test(s)) return { from: dayStart(0), to: Date.now(), label: 'today' };
  if (/\byesterday\b/.test(s)) return { from: dayStart(1), to: dayStart(0), label: 'yesterday' };
  if (/\bthis week\b|\bpast week\b|\blast 7 days\b|\bthis past week\b/.test(s)) return { from: Date.now() - 7 * 86400000, to: Date.now(), label: 'this week' };
  if (/\brecent|recently|lately|past few days|these days|last few days\b/.test(s)) return { from: Date.now() - 3 * 86400000, to: Date.now(), label: 'recently' };
  return null;
}
// Relational/aggregate questions (who/what/team) need broad coverage + structured context, not one
// semantic hit.
function isAggregate(q) {
  return /\bwho\b|\bwhat did|\bwhat were|\btalk(ed|ing)?\b|\bspoke\b|\bspeak\b|\bmet\b|\bmeet|\bteammates?\b|\bteam\b|\beveryone\b|\bsummar|\bcatch me up\b|\brecap\b|\bwhat happened\b|\bdiscuss/.test(q.toLowerCase());
}

const dayStr = (ts) => new Date(Number(ts)).toISOString().slice(0, 10);
const recorder = (r) => TEAM[r.userId] || r.userId;
function withWhom(r) {
  const names = new Set();
  const a = r.analysis || {};
  (Array.isArray(a.people) ? a.people : []).forEach((p) => p && names.add(String(p).trim()));
  if (r.speakers) Object.values(r.speakers).forEach((n) => n && names.add(String(n).trim()));
  names.delete(recorder(r)); // "with" = the others, not the recorder
  return [...names].filter(Boolean).slice(0, 8).join(', ');
}
const topicsOf = (r) => { const t = (r.analysis && r.analysis.topics) || []; return Array.isArray(t) ? t.slice(0, 6).join(', ') : ''; };
const summaryOf = (r) => (r.analysis && r.analysis.summary) || String(r.text || '').slice(0, 200);

// POST /ask { q, userId? } -> grounded, cited answer over the team's shared knowledgebase.
// Relational/temporal questions ("who did my teammates talk with today, and what about") are
// time-windowed and given per-teammate structured context; specific questions use semantic kNN.
exports.handler = async (event) => {
  let body = {}; try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const q = String(body.q || '').trim();
  if (!q) return resp(400, { error: 'q required' });

  const win = parseWindow(q);
  const agg = isAggregate(q);

  const res = await ddb.send(new ScanCommand({ TableName: process.env.EVENTS_TABLE, Limit: 1000 }));
  const rows = (res.Items || []).filter((r) => r.shared !== false && r.analysis);

  // pick candidates by mode
  let hits; let mode; let widened = false;
  if (win) {
    let inWin = rows.filter((r) => Number(r.ts) >= win.from && Number(r.ts) <= win.to);
    // Demo data ages: if nothing falls in the asked window but the KB has conversations, widen to the
    // most recent instead of dead-ending. The footer says so, so the answer stays honest.
    if (!inWin.length && rows.length) { inWin = rows; widened = true; }
    if (agg) { hits = inWin.sort((a, b) => b.ts - a.ts).slice(0, 25); mode = widened ? 'recent-aggregate' : 'window-aggregate'; }
    else {
      const qv = await embed(q);
      hits = inWin.filter((r) => Array.isArray(r.embedding)).map((r) => ({ s: dot(qv, r.embedding), r })).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.r);
      if (!hits.length) hits = inWin.sort((a, b) => b.ts - a.ts).slice(0, 8);
      mode = widened ? 'semantic' : 'window-specific';
    }
  } else if (agg) {
    hits = rows.sort((a, b) => b.ts - a.ts).slice(0, 25); mode = 'recent-aggregate';
  } else {
    const qv = await embed(q);
    hits = rows.filter((r) => Array.isArray(r.embedding)).map((r) => ({ s: dot(qv, r.embedding), r })).sort((a, b) => b.s - a.s).slice(0, 6).map((x) => x.r);
    mode = 'semantic';
  }

  if (!hits.length) {
    // Only reached when the KB is genuinely empty (widening above already covered the empty-window case).
    return resp(200, { answer: 'I do not have any conversations in the knowledgebase yet.', grounded: true, mode, sources: [], footer: 'Answered from 0 conversations.' });
  }

  // structured, per-row context the model can aggregate over
  const detailed = mode === 'window-specific' || mode === 'semantic';
  const ctx = hits.map((r) => {
    const base = `[ts=${r.ts}] ${dayStr(r.ts)} | recorded by ${recorder(r)} | with: ${withWhom(r) || 'unknown'} | topics: ${topicsOf(r) || 'n/a'} | summary: ${summaryOf(r)}`;
    return detailed ? `${base}\nexcerpt: ${String(r.text || '').slice(0, 900)}` : base;
  }).join('\n\n');

  const guide = agg
    ? 'This is a relational question about the team. Answer per teammate: name the teammate who recorded it, who they spoke with, and what about. Be specific and concise.'
    : 'Answer the question directly from the excerpts.';

  const prompt =
    "You answer a team member's questions about their team's recorded conversations (a shared " +
    'knowledgebase). Each EXCERPT gives: the source ts, the date, which teammate recorded it, who ' +
    'they spoke with, the topics, and a summary. Use ONLY these excerpts. ' + guide + ' Every factual ' +
    'statement MUST cite its source as [ts=NUMBER]. If the excerpts do not cover the question, say so ' +
    'plainly. Do NOT use outside knowledge. Each claim is ONE self-contained statement with its ' +
    'citation. Return ONLY minified JSON: {"claims": [{"text": string, "ts": [number]}]}.' +
    '\n\nQUESTION: ' + q + '\n\nEXCERPTS:\n' + ctx;

  // grounding gate: keep only claims citing a retrieved ts.
  const allowed = new Set(hits.map((h) => Number(h.ts)));
  const gate = (raw) => {
    const parsed = parseJsonLoose(raw) || { claims: [] };
    const claims = Array.isArray(parsed.claims) ? parsed.claims : [];
    const kept = claims.filter((c) => Array.isArray(c.ts) && c.ts.some((t) => allowed.has(Number(t))));
    return { kept, total: claims.length };
  };

  // Nova occasionally returns malformed or non-citing JSON, emptying the gate. Retry once, then fall
  // back to a deterministic answer built from the structured rows already retrieved (every line cites
  // a ts), so a relevant question never comes back empty.
  let g = gate(await converse(prompt, 2500));
  if (!g.kept.length) g = gate(await converse(prompt, 2500));

  let answer; let dropped = g.total - g.kept.length; let salvaged = false;
  if (g.kept.length) {
    answer = g.kept.map((c) => c.text).join(' ');
  } else if (agg) {
    answer = hits.map((r) => `${recorder(r)} talked with ${withWhom(r) || 'others'} about ${topicsOf(r) || summaryOf(r)} [ts=${r.ts}].`).join(' ');
    salvaged = true; dropped = 0;
  } else {
    answer = `The closest match I have is: ${summaryOf(hits[0])} [ts=${hits[0].ts}].`;
    salvaged = true; dropped = 0;
  }

  const sources = hits.map((r) => ({ userId: r.userId, ts: r.ts, who: recorder(r), with: withWhom(r), day: dayStr(r.ts), preview: summaryOf(r).slice(0, 140) }));
  const scope = (win && !widened) ? ` from ${win.label}` : (widened ? ` (none from ${win.label}; showing the most recent)` : '');
  const footer = `Answered from ${hits.length} conversation${hits.length === 1 ? '' : 's'}${scope}` + (dropped ? `. ${dropped} uncited statement${dropped === 1 ? '' : 's'} removed` : '') + '.';
  return resp(200, { answer, grounded: true, mode, widened, salvaged, sources, footer });
};

const resp = (code, obj) => ({ statusCode: code, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
