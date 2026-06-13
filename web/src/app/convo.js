// convo.js: Diarized transcript detail screen, in the design-language markup
// (cards + tline rows from relevnt.css).
// Renders a single recorded conversation with speaker turns, analysis, and metadata.

import { tabBar, phHead } from './icons.js';
import { getEvent } from './api.js';

// ---- Helpers ----

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function fmtTime(ms) {
  const totalSec = Math.round((ms || 0) / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function dayStr(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString();
}

// Map recorder userId to display name.
const TEAM = { buaya: 'Mateusz', megan: 'Megan', stephane: 'Stephane', kuan: 'Kuan' };

function recorderName(userId) {
  return TEAM[String(userId || '').toLowerCase()] || userId || 'Unknown';
}

// Parse diarized transcript text into ordered turns.
// Returns null when no spk_N: markers are found (flat transcript).
function parseTurns(text) {
  if (!text || !(/spk_\d+\s*:/.test(text))) return null;

  const parts = text.split(/(?=spk_\d+\s*:)/).filter(Boolean);
  const turns = [];
  for (const part of parts) {
    const m = part.match(/^(spk_\d+)\s*:\s*([\s\S]*)$/);
    if (!m) continue;
    const body = m[2].trim();
    if (!body) continue;
    turns.push({ label: m[1], text: body });
  }
  return turns.length ? turns : null;
}

// Build a display-name resolver and a first-seen order map.
// Returns a function: (label) => displayName
function makeNameResolver(turns, speakers) {
  const order = {};
  let counter = 0;
  for (const t of turns) {
    if (!(t.label in order)) {
      order[t.label] = counter++;
    }
  }
  return function resolveLabel(label) {
    const mapped = speakers && speakers[label];
    if (mapped && mapped.trim()) return mapped.trim();
    const idx = order[label] ?? 0;
    return `Speaker ${idx + 1}`;
  };
}

// ---- Screen HTML builder ----

export function convoHtml(convo) {
  const head = phHead({ kick: 'wall · conversation', title: recorderName(convo.userId), back: 'wall' });

  let body;

  if (convo.phase === 'error') {
    body = `<div class="ph-body">
      <div class="card"><div class="msg">Could not load this conversation. <b>${esc(convo.error || 'Unknown error.')}</b></div></div>
      <div class="cand-none" data-nav="wall">Back to the Wall</div>
    </div>`;
  } else if (convo.phase !== 'ready' || !convo.ev) {
    body = `<div class="ph-body">
      <div class="analyzing"><span class="spin"></span> loading transcript...</div>
    </div>`;
  } else {
    body = `<div class="ph-body">${transcriptContent(convo.ev, convo.userId)}</div>`;
  }

  return `<div class="screen ph-app"><div class="safe-top"></div>${head}${body}${tabBar('wall')}</div>`;
}

// The transcript content (summary card + diarized thread), without the .ph-body wrapper, so it can
// be reused both as the full screen and inside the source-chip popover on the Wall.
export function transcriptContent(ev, userId) {
  const analysis = ev.analysis || {};
  const speakers = ev.speakers || {};
  const durationMs = ev.durationMs || 0;
  const text = ev.text || ev.liveText || '';

  // Header card: recorder + date + duration, summary, people + topic chips.
  const topicChips = Array.isArray(analysis.topics) && analysis.topics.length
    ? `<div class="tchips">${analysis.topics.map((t) => `<span class="tchip">${esc(t)}</span>`).join('')}</div>`
    : '';
  const peopleChips = Array.isArray(analysis.people) && analysis.people.length
    ? `<div class="pchips">${analysis.people.map((p) => `<span class="pchip">${esc(typeof p === 'string' ? p : (p.name || String(p)))}</span>`).join('')}</div>`
    : '';

  const headCard = `<div class="card">
    <div class="convo-top"><span class="convo-rec">${esc(recorderName(userId))}</span><span class="convo-date">${esc(dayStr(ev.ts))} · ${esc(fmtTime(durationMs))}</span></div>
    ${analysis.summary ? `<div class="convo-sum">${esc(analysis.summary)}</div>` : ''}
    ${peopleChips}${topicChips}
  </div>`;

  // Courtroom verdict (analyze.js output). Only renders when the backend supplies a verdict object;
  // absent on conversations that have not been adjudicated, so nothing shows for those.
  const verdictBlock = verdictCard(analysis.verdict);

  // Transcript card: diarized speaker turns as tline rows (alternate speakers get the accent).
  let lines;
  const turns = parseTurns(text);

  if (!turns) {
    // Flat transcript (no speaker markers).
    lines = `<div class="tline">${esc(text) || '<span class="dim">no transcript text</span>'}</div>`;
  } else {
    const resolve = makeNameResolver(turns, speakers);
    const seenOrder = {};
    let seenCount = 0;
    for (const t of turns) {
      if (!(t.label in seenOrder)) seenOrder[t.label] = seenCount++;
    }
    lines = turns.map((t) => {
      const me = seenOrder[t.label] % 2 === 0 ? '' : ' me';
      return `<div class="tline"><span class="sp${me}">${esc(resolve(t.label))}:</span> ${esc(t.text)}</div>`;
    }).join('');
  }

  const thread = `<div class="card">
    <div class="card-h"><span>transcript</span><span class="muted">diarized</span></div>
    ${lines}
  </div>`;

  return `${headCard}${verdictBlock}${thread}`;
}

// Courtroom verdict card (design verdict block). Tolerant of analyze.js output shapes:
// { caseName?, openCase (bool or question), evidence[], verdict, confidence, gotchaLine|gotcha }.
// Returns '' when there is no verdict so it never shows an empty shell.
export function verdictCard(v) {
  if (!v || typeof v !== 'object') return '';
  const open = (typeof v.openCase === 'string' && v.openCase) || v.case || v.question || '';
  const call = v.verdict || v.call || '';
  const hasCase = v.openCase === true || open;
  if (!hasCase && !call) return '';
  if (call === 'NO_CASE' && !open) return '';
  const ev = Array.isArray(v.evidence) ? v.evidence : [];
  const caseName = String(v.caseName || v.title || 'courtroom verdict').toUpperCase();
  const conf = (typeof v.confidence === 'number') ? v.confidence.toFixed(2) : (v.confidence || '');
  const unquote = (s) => String(s).replace(/^["“‘']+|["”’']+$/g, '');
  const gotcha = v.gotchaLine || v.gotcha || '';
  const callText = call === 'GUILTY' ? 'Guilty - the claim does not hold up.' : call;
  const evHtml = ev.map((e) => `<div class="ev-line">&ldquo;${esc(unquote(e))}&rdquo;</div>`).join('');
  return `<div class="verdict">
    <div class="verdict-h"><span class="gavel">&#9878;</span> ${esc(caseName)}</div>
    ${open ? `<div class="verdict-case">${esc(open)}</div>` : ''}
    ${evHtml ? `<div class="verdict-ev">${evHtml}</div>` : ''}
    ${(callText || conf) ? `<div class="verdict-row">
      ${callText ? `<span class="verdict-call">${esc(callText)}</span>` : '<span></span>'}
      ${conf ? `<span class="verdict-conf">confidence ${esc(String(conf))}</span>` : ''}
    </div>` : ''}
    ${gotcha ? `<div class="verdict-gotcha">&ldquo;${esc(unquote(gotcha))}&rdquo;</div>` : ''}
  </div>`;
}

// ---- Async mount (fetch + re-render) ----

export async function mountConvo(convo, render) {
  if (convo.phase === 'ready' || convo._loading) return;
  convo._loading = true;
  try {
    const ev = await getEvent(convo.userId, convo.ts);
    convo.ev = ev;
    convo.phase = ev ? 'ready' : 'error';
    if (!ev) convo.error = 'Not found.';
  } catch (e) {
    convo.phase = 'error';
    convo.error = (e && e.message) ? e.message : 'load failed';
  } finally {
    convo._loading = false;
  }
  render();
}
