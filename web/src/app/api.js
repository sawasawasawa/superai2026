// Relevnt product app API client. REST over window.BUAYA_API, live copilot over
// window.BUAYA_WS. Everything degrades gracefully: when the API base is unset or a
// route 404s, callers catch ApiError and show a "backend pending" flag in the UI.

const API = () => (typeof window !== 'undefined' ? window.BUAYA_API : '') || '';
const WS = () => (typeof window !== 'undefined' ? window.BUAYA_WS : '') || '';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // 0 = not configured / network, else HTTP status
  }
}

export function apiConfigured() {
  return !!API();
}
export function wsConfigured() {
  return !!WS();
}

async function request(method, path, body) {
  const base = API();
  if (!base) throw new ApiError('BUAYA_API not configured', 0);
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(`network error: ${e.message}`, 0);
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch {}
    throw new ApiError(`HTTP ${res.status} ${path} ${detail}`, res.status);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

// ---- Profile (Feature 1) ----
export const getMe = (userId) => request('GET', `/me?userId=${encodeURIComponent(userId)}`);
export const putMe = (profile) => request('PUT', '/me', profile);
// Curator proposals (human-in-the-loop personal-context updates from your conversations)
export const getProposals = (userId) => request('GET', `/context?userId=${encodeURIComponent(userId)}`);
export const resolveProposal = (userId, id, action, value) => request('POST', '/context/resolve', { userId, id, action, value });

// ---- Prep (Feature 2) ----
export const startPrep = (payload) => request('POST', '/prep', payload);
export const resolvePerson = (sessionId, candidateId) =>
  request('POST', `/prep/${encodeURIComponent(sessionId)}/resolve-person`, { candidateId });
export const patchChecklist = (sessionId, items) =>
  request('PATCH', `/prep/${encodeURIComponent(sessionId)}/checklist`, { items });

// ---- Wall / Knowledgebase (Feature 4) ----
export const browse = (opts = {}) => {
  const qs = new URLSearchParams();
  if (opts.userId) qs.set('userId', opts.userId);
  if (opts.include) qs.set('include', opts.include);
  const s = qs.toString();
  return request('GET', `/browse${s ? `?${s}` : ''}`);
};
export const search = (q) => request('GET', `/search?q=${encodeURIComponent(q)}`);
// Meaning-based search: Titan-embedded query, kNN over the shared knowledgebase.
export const semanticSearch = (q, k = 20) => request('GET', `/semantic?q=${encodeURIComponent(q)}&k=${k}`);

// ---- Ask your conversations (RAG, grounded + cited) ----
export const ask = (q, userId) => request('POST', '/ask', { q, userId });

// ---- Follow-up (Feature 5) ----
export const followUp = (payload) => request('POST', '/follow-up', payload);

// ---- Events (create/upsert a knowledgebase row, e.g. on stop-recording) ----
export const putEvent = (payload) => request('POST', '/events', payload);

// ---- Full single conversation (diarized transcript + analysis) ----
export const getEvent = (userId, ts) => request('GET', `/event?userId=${encodeURIComponent(userId)}&ts=${encodeURIComponent(ts)}`);

// ---- Live copilot (Feature 3) ----
// Returns a controller { bind, tick, close } or null if WS is not configured.
export function openCopilot(sessionId, handlers = {}) {
  const url = WS();
  if (!url) return null;
  const ws = new WebSocket(url);
  let bound = false;
  const queue = [];
  ws.onopen = () => {
    if (sessionId) ws.send(JSON.stringify({ action: 'bind', sessionId }));
    bound = true;
    while (queue.length) ws.send(queue.shift());
    handlers.onOpen && handlers.onOpen();
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg && (msg.type === 'copilot' || msg.checklistUpdates || msg.direction || msg.suggestions)) {
      handlers.onTick && handlers.onTick(msg);
    }
  };
  ws.onerror = (e) => handlers.onError && handlers.onError(e);
  ws.onclose = () => handlers.onClose && handlers.onClose();
  const sendRaw = (obj) => {
    const s = JSON.stringify(obj);
    if (bound && ws.readyState === WebSocket.OPEN) ws.send(s);
    else queue.push(s);
  };
  return {
    tick: (recentWindow) => sendRaw({ action: 'copilot', recentWindow }),
    close: () => { try { ws.close(); } catch {} },
    raw: ws,
  };
}
