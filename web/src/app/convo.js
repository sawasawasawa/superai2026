// convo.js: Diarized transcript detail screen.
// Renders a single recorded conversation with speaker turns, analysis, and metadata.

import { Ic, appBar, tabBar } from './icons.js';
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
  const backBtn = appBar('Conversation', {
    right: `<button class="btn btn--sm btn--ghost" data-nav="wall">${Ic.chevron({ w: 14, h: 14 })} Wall</button>`,
  });

  let body;

  if (convo.phase === 'error') {
    body = `<div class="body body--scroll" style="padding-top:0">
      <div class="card" style="padding:14px 15px">
        <p class="hint" style="margin:0">Could not load this conversation. <b>${esc(convo.error || 'Unknown error.')}</b></p>
      </div>
      <button class="btn btn--sm" data-nav="wall" style="margin-top:12px">Back to Wall</button>
    </div>`;
  } else if (convo.phase !== 'ready' || !convo.ev) {
    body = `<div class="body body--scroll" style="padding-top:0">
      <div class="analyzing" style="color:var(--ink-3)"><span class="spin"></span> loading transcript...</div>
    </div>`;
  } else {
    body = `<div class="body body--scroll" style="padding-top:0">${transcriptContent(convo.ev, convo.userId)}</div>`;
  }

  return `<div class="screen"><div class="safe-top"></div>${backBtn}${body}${tabBar('wall')}</div>`;
}

// The transcript content (header + diarized thread), without the .body wrapper, so it can be reused
// both as the full screen and inside the source-chip popover on the Wall.
export function transcriptContent(ev, userId) {
  const analysis = ev.analysis || {};
  const speakers = ev.speakers || {};
  const durationMs = ev.durationMs || 0;
  const text = ev.text || ev.liveText || '';

  // Header block.
  const recorder = esc(recorderName(userId));
  const dateTime = esc(dayStr(ev.ts));
  const duration = esc(fmtTime(durationMs));

  const metaLine = `<div class="cv-meta">${recorder}<span class="dotsep"></span>${dateTime}<span class="dotsep"></span>${duration}</div>`;

  const summaryBlock = analysis.summary
    ? `<div class="summary" style="margin-top:6px">${esc(analysis.summary)}</div>`
    : '';

  const topicChips = Array.isArray(analysis.topics) && analysis.topics.length
    ? `<div class="chips" style="margin-top:10px">${analysis.topics.map((t) => `<span class="chip chip--topic">${esc(t)}</span>`).join('')}</div>`
    : '';

  const peopleChips = Array.isArray(analysis.people) && analysis.people.length
    ? `<div class="kicker" style="margin-top:8px">PEOPLE</div><div class="chips">${analysis.people.map((p) => `<span class="chip chip--person">${esc(typeof p === 'string' ? p : (p.name || String(p)))}</span>`).join('')}</div>`
    : '';

  const cvHead = `<div class="cv-head">${metaLine}${summaryBlock}${topicChips}${peopleChips}</div>`;

  // Courtroom verdict (analyze.js output). Only renders when the backend supplies a verdict object;
  // absent on conversations that have not been adjudicated, so nothing shows for those.
  const verdictBlock = verdictCard(analysis.verdict);

  // Thread block.
  let thread;
  const turns = parseTurns(text);

  if (!turns) {
    // Flat transcript (no speaker markers).
    thread = `<div class="cv-thread"><div class="cv-bubble cv-bubble--flat">${esc(text)}</div></div>`;
  } else {
    const resolve = makeNameResolver(turns, speakers);

    // Build a first-seen index map for parity coloring.
    const seenOrder = {};
    let seenCount = 0;
    for (const t of turns) {
      if (!(t.label in seenOrder)) seenOrder[t.label] = seenCount++;
    }

    const turnHtml = turns.map((t) => {
      const variant = seenOrder[t.label] % 2 === 0 ? 'a' : 'b';
      return `<div class="cv-turn cv-turn--${variant}">
        <div class="cv-spk">${esc(resolve(t.label))}</div>
        <div class="cv-bubble">${esc(t.text)}</div>
      </div>`;
    }).join('');

    thread = `<div class="cv-thread">${turnHtml}</div>`;
  }

  return `${cvHead}${verdictBlock}${thread}`;
}

// Courtroom verdict card (deck Verdict). Mirrors analyze.js output:
// { caseName?, openCase, evidence[], verdict, confidence, gotcha }.
// Returns '' when there is no verdict so it never shows an empty shell.
export function verdictCard(v) {
  if (!v || typeof v !== 'object') return '';
  const open = v.openCase || v.case || v.question || '';
  const call = v.verdict || v.call || '';
  if (!open && !call) return '';
  const ev = Array.isArray(v.evidence) ? v.evidence : [];
  const caseName = (v.caseName || v.title || 'THE PEOPLE v. "NEXT QUARTER"').toUpperCase();
  const conf = (typeof v.confidence === 'number') ? v.confidence.toFixed(2) : (v.confidence || '');
  const evHtml = ev.map((e) => `<div class="ev-line">${esc(String(e).replace(/^[""]|[""]$/g, ''))}</div>`).join('');
  return `<div class="verdict">
    <div class="verdict-h"><span class="gavel">&#9878;</span> ${esc(caseName)}</div>
    ${open ? `<div class="verdict-case">${esc(open)}</div>` : ''}
    ${evHtml ? `<div class="verdict-ev">${evHtml}</div>` : ''}
    ${(call || conf) ? `<div class="verdict-row">
      ${call ? `<span class="verdict-call">${esc(call)}</span>` : '<span></span>'}
      ${conf ? `<span class="verdict-conf">confidence ${esc(String(conf))}</span>` : ''}
    </div>` : ''}
    ${v.gotcha ? `<div class="verdict-gotcha">${esc(String(v.gotcha).replace(/^[""]|[""]$/g, ''))}</div>` : ''}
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
