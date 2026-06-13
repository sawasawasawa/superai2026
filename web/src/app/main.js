// Relevnt product app. Five features rendered in the design-language screens
// (relevnt.css, ported from the design mockup):
//  1 Profile (GET/PUT /me)  2 Prep (POST /prep + resolve + checklist, live Exa)
//  3 Live copilot (WS bind/copilot)  4 Wall / knowledgebase (GET /browse, POST /ask)
//  5 Follow-up draft (POST /follow-up, copy / mailto only - nothing sends).
// Vanilla DOM, no framework. Recorder app (index.html) is untouched and reused for capture.

import { Ic, tabBar, phHead, honesty } from './icons.js';
import * as api from './api.js';
import { convoHtml, mountConvo, transcriptContent, verdictCard } from './convo.js';

const root = document.getElementById('root');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (sel) => root.querySelector(sel);
const $$ = (sel) => Array.from(root.querySelectorAll(sel));

// userId -> teammate name (the person who recorded the conversation), for the Wall + cards.
const TEAM = { buaya: 'Mateusz', megan: 'Megan', stephane: 'Stephane', kuan: 'Kuan' };
const recorderName = (uid) => TEAM[uid] || uid || 'someone';
const fmtDate = (ts) => { try { return new Date(Number(ts)).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
const scrollThread = () => requestAnimationFrame(() => { const t = $('.chat-thread'); if (t) t.scrollTop = t.scrollHeight; });

const state = {
  userId: (typeof localStorage !== 'undefined' && localStorage.getItem('buaya_userId')) || 'kuan',
  screen: 'prep',
  profile: null,        // last loaded/saved profile
  profileDraft: null,   // working copy while editing
  profileMode: 'loading', // loading | firstrun | filled | saved
  prepInput: { name: '', linkedin: '', hints: '', intent: '', template: '' },
  prep: { phase: 'input', sessionId: null, candidates: null, dossier: null, briefing: '', checklist: [], error: '' },
  live: { phase: 'idle', ctrl: null, direction: '', suggestions: [], nudgeTimer: null, time: 0, clockTimer: null, transcript: '' },
  record: { phase: 'idle', ctrl: null, time: 0, clock: null, ts: 0, error: '', key: '', durationMs: 0, transcript: '' },
  chat: { active: false, turns: [], pending: false, cardsExpanded: false }, // Wall: ask-the-KB RAG chat
  convo: null, // Wall: diarized transcript detail screen state
  convoPeek: null, // Wall: source-chip transcript popover (sheet)
};

// ---------- shell / router ----------
function go(screen) {
  state.screen = screen;
  render();
}
function render() {
  const s = SCREENS[state.screen];
  root.innerHTML = s ? s.html() : `<div class="screen ph-app"><div class="ph-body">unknown screen</div></div>`;
  if (s && s.mount) s.mount();
}

// one delegated click handler for tab nav + data-action buttons
root.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    const target = nav.getAttribute('data-nav');
    if (target === 'record') {
      // center Record button: start a fresh recording (or just show it if already recording)
      if (state.record.phase === 'recording' || state.record.phase === 'starting') go('record');
      else ACTIONS.startRec();
      return;
    }
    // leaving while recording: stop and save so nothing is lost (upload runs in the background)
    if (state.record.phase === 'recording') ACTIONS.stopRec();
    go(target);
    return;
  }
  const act = e.target.closest('[data-action]');
  if (act) {
    const fn = ACTIONS[act.getAttribute('data-action')];
    if (fn) fn(act, e);
  }
});

// Enter in the Wall ask box submits the question (single-line input).
root.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'wl-q') {
    e.preventDefault();
    if (ACTIONS.wallAsk) ACTIONS.wallAsk();
  }
});

// ---------- shared bits ----------
const safeTop = '<div class="safe-top"></div>';
const flag = (html) => `<div class="flagbar">${Ic.alert({ w: 14, h: 14 })}<span>${html}</span></div>`;
const screenWrap = (inner) => `<div class="screen ph-app">${safeTop}${inner}</div>`;

// =====================================================================
// SCREEN 1 - PROFILE (You . PUT /me)
// =====================================================================
async function loadProfile() {
  if (state._profileLoading) return; // dedupe the boot + mount race
  state._profileLoading = true;
  state.profileMode = 'loading';
  if (state.screen === 'you') render();
  try {
    const p = await api.getMe(state.userId);
    state.profile = p || {};
    state.profileDraft = normProfile(p || {});
    state.profileMode = (p && p.name) ? 'filled' : 'firstrun';
    state.profileError = ''; // a successful load clears any prior error
  } catch (err) {
    state.profile = {};
    state.profileDraft = normProfile({});
    state.profileMode = 'firstrun';
    state.profileError = err.status ? `Could not load profile (${err.status}).` : (api.apiConfigured() ? 'Could not reach the API.' : 'Backend not configured.');
  } finally {
    state._profileLoading = false;
  }
  if (state.screen === 'you') render();
}
// Curator proposals: pending personal-context updates the user can approve or dismiss (HITL).
async function loadProposals() {
  try {
    const r = await api.getProposals(state.userId);
    state.proposals = (r && Array.isArray(r.proposals)) ? r.proposals : [];
  } catch { state.proposals = []; }
  if (state.screen === 'you') render();
}
async function resolveProposal(id, action) {
  captureProfileInputs(); // preserve any unsaved profile edits across the re-render
  const prev = Array.isArray(state.proposals) ? state.proposals : [];
  state.proposals = prev.filter((p) => p.id !== id); // optimistic
  render();
  try {
    const r = await api.resolveProposal(state.userId, id, action);
    if (r && Array.isArray(r.proposals)) state.proposals = r.proposals;
    if (r && r.usageContext !== undefined) {
      if (state.profile) state.profile.usageContext = r.usageContext;
      if (state.profileDraft) state.profileDraft.usageContext = r.usageContext;
    }
  } catch (e) { state.proposals = prev; } // restore on failure
  render();
}
function normProfile(p) {
  return {
    userId: state.userId,
    name: p.name || '', role: p.role || '', company: p.company || '', bio: p.bio || '',
    usageContext: p.usageContext || '',
    defaultGoals: Array.isArray(p.defaultGoals) ? p.defaultGoals.slice() : [],
    links: Array.isArray(p.links) ? p.links.slice() : [],
    notes: p.notes || '',
  };
}
function captureProfileInputs() {
  if (!state.profileDraft) return;
  const d = state.profileDraft;
  const v = (sel) => { const el = $(sel); return el ? el.value : undefined; };
  ['name', 'role', 'company', 'bio', 'usageContext'].forEach((k) => {
    const val = v(`#pf-${k}`); if (val !== undefined) d[k] = val;
  });
}
function profileHtml() {
  const d = state.profileDraft || normProfile({});
  if (state.profileMode === 'loading') {
    return screenWrap(`${phHead({ kick: 'You', title: 'Profile' })}
      <div class="ph-body"><div class="analyzing"><span class="spin"></span> loading your profile...</div></div>${tabBar('you')}`);
  }
  if (state.profileMode === 'saved') {
    return screenWrap(`
      <div class="ph-body center sent">
        <div class="ob-logo">relevnt</div>
        <div class="sent-check"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="24"/><path d="M20 31l7 7 14-15"/></svg></div>
        <div class="sent-t">You're all set${d.name ? ', ' + esc(d.name) : ''}.</div>
        <div class="sent-s">Your profile feeds every prep, live cue, and follow-up.</div>
        <div class="ob-card">
          <div class="ob-fields" style="border-top:none;margin-top:0;padding-top:0">
            ${d.role ? `<div class="ob-field"><span>role</span> ${esc([d.role, d.company].filter(Boolean).join(' · '))}</div>` : ''}
            ${d.usageContext ? `<div class="ob-field"><span>goal</span> ${esc(d.usageContext)}</div>` : ''}
            ${d.defaultGoals.length ? `<div class="ob-field"><span>goals</span> ${d.defaultGoals.slice(0, 3).map(esc).join(' · ')}</div>` : ''}
          </div>
        </div>
      </div>
      <div class="ph-foot-area">
        <button class="cta tap" data-action="profileToPrep">Find someone to prep</button>
      </div>${tabBar('you')}`);
  }
  const firstRun = state.profileMode === 'firstrun';
  // Curator proposals (HITL): suggested personal-context updates mined from your conversations.
  const pending = (!firstRun && Array.isArray(state.proposals)) ? state.proposals : [];
  const proposalsSection = pending.length ? `
      <div class="card angle">
        <div class="card-h"><span>suggested from your conversations</span><span class="tag blue">you approve</span></div>
        ${pending.map((p) => `<div style="padding:4px 0 10px">
          <div class="msg">${esc(p.text)}</div>
          ${p.rationale ? `<div class="foot" style="text-align:left;padding:4px 0 8px">${esc(p.rationale)}</div>` : ''}
          <div class="approve-row" style="margin-top:6px">
            <button class="cta sm" data-action="applyProposal" data-id="${esc(p.id)}">Add to my context</button>
            <button class="cta ghost sm" data-action="rejectProposal" data-id="${esc(p.id)}">Dismiss</button>
          </div>
        </div>`).join('')}
      </div>` : '';
  const goals = d.defaultGoals.map((g, i) => `<span class="chip on" data-action="rmGoal" data-i="${i}">${esc(g)} &times;</span>`).join('');
  const links = d.links.map((l, i) => `<span class="chip" data-action="rmLink" data-i="${i}">${Ic.link({})} ${esc(l)} &times;</span>`).join('');
  const head = firstRun
    ? `<div style="text-align:center;padding:18px 20px 6px">
        <div class="ob-logo">relevnt</div>
        <div class="ob-sub">Tell relevnt about you</div>
        <div class="ob-hint" style="margin:8px auto 0">A 30-second setup. Your profile feeds every prep, live cue, and follow-up.</div>
      </div>`
    : phHead({ kick: 'You', title: d.name || 'Profile', meta: `<span data-action="saveProfile" style="color:var(--ac);cursor:pointer;font-weight:700">done</span>` });
  return screenWrap(`${head}
    <div class="ph-body">
      ${state.profileError ? flag(esc(state.profileError) + ' You can still fill this in; saving needs the API.') : ''}
      <div class="field"><label>Name</label>
        <input id="pf-name" class="field-in" placeholder="e.g. Kuan" value="${esc(d.name)}"/></div>
      <div class="row" style="gap:10px;align-items:flex-start">
        <div class="field grow"><label>Role</label><input id="pf-role" class="field-in" placeholder="Founder" value="${esc(d.role)}"/></div>
        <div class="field grow"><label>Company</label><input id="pf-company" class="field-in" placeholder="Add" value="${esc(d.company)}"/></div>
      </div>
      <div class="field"><label>Short bio</label>
        <textarea id="pf-bio" class="field-in" placeholder="A line about you">${esc(d.bio)}</textarea></div>
      <div class="field"><div class="row between"><label>How &amp; why will you use relevnt?</label><span class="optional">standing intent</span></div>
        <textarea id="pf-usageContext" class="field-in tall" placeholder="e.g. Networking and sponsor partnerships at a hackathon. Help me remember who I meet and follow up well.">${esc(d.usageContext)}</textarea></div>
      ${proposalsSection}
      <div class="field"><label>Default goals</label>
        <div class="chips">${goals}<span class="chip" data-action="addGoal">${Ic.plus({})} Add a goal</span></div></div>
      <div class="field"><label>Links</label>
        <div class="chips">${links}<span class="chip" data-action="addLink">${Ic.plus({})} Add a link</span></div></div>
    </div>
    <div class="ph-foot-area">
      <button class="cta${firstRun ? ' tap' : ''}" data-action="saveProfile">Save${firstRun ? ' &amp; continue' : ''}</button>
      ${firstRun ? '<button class="cta ghost" data-action="goPrep">Skip for now</button>' : ''}
      <div class="foot">your profile is fed into Prep, Copilot &amp; Follow-up prompts</div>
    </div>${firstRun ? '' : tabBar('you')}`);
}

// =====================================================================
// SCREEN 2 - PREP (form / searching / disambiguation / briefing)
// =====================================================================
function prepHtml() {
  const p = state.prep;
  if (p.phase === 'searching') {
    const steps = ['Searching Exa for the person', 'Pulling cited highlights', 'Scoring best match'];
    return screenWrap(`${phHead({ kick: 'prep', title: state.prepInput.name || 'Researching', back: 'prep' })}
      <div class="ph-body center">
        <div class="prep-load">
          <div class="exa-orb"><i></i><i></i><i></i></div>
          <div class="prep-load-t">Researching ${esc(state.prepInput.name || 'this person')}&hellip;</div>
          <div class="prep-load-s">Exa &middot; neural search on name + company + intent</div>
        </div>
        <div class="steps">
          ${steps.map((s, i) => `<div class="step${i === 0 ? ' on' : ''}"><span class="step-dot"></span>${s}</div>`).join('')}
        </div>
      </div>${tabBar('prep')}`);
  }
  if (p.phase === 'disambig') {
    const cands = (p.candidates || []).map((c, i) => `
      <div class="person cand${i === 0 ? ' best' : ''}" data-action="openCand" data-i="${i}">
        ${candAvatar(c)}
        <div class="pn">
          <b>${esc(c.title || c.name || 'Result')}</b>
          <span>${esc([c.company, c.location].filter(Boolean).join(' · ') || prettyUrl(c.url))}</span>
          ${i === 0 ? `<span class="why">${esc(cleanSnip(c.snippet).slice(0, 110))}</span>` : `<span class="snip">${esc(cleanSnip(c.snippet))}</span>`}
        </div>
        ${i === 0 ? '<span class="best-badge">best match</span>' : '<span class="cand-peek">&#8599;</span>'}
      </div>`).join('');
    const popover = (p.preview != null && p.candidates && p.candidates[p.preview]) ? candPopover(p.candidates[p.preview], p.preview) : '';
    return screenWrap(`${phHead({ kick: `prep · ${(p.candidates || []).length} matches`, title: 'Which one?', back: 'prep' })}
      <div class="ph-body">
        <div class="seg-lbl">Exa found ${(p.candidates || []).length} people named &ldquo;${esc(state.prepInput.name)}&rdquo;</div>
        ${cands}
        <div class="cand-none" data-action="goPrepInput">None of these &mdash; search again or add details</div>
      </div>
      <div class="ph-foot-area">
        <button class="cta tap" data-action="confirmCand" data-i="0">This is them</button>
        <div class="foot">you confirm the identity &middot; relevnt never auto-guesses</div>
      </div>${popover}${tabBar('prep')}`);
  }
  if (p.phase === 'briefing') {
    const d = p.dossier || {};
    // SOURCES: clickable links, deduped by url.
    const seenUrl = new Set();
    const srcList = (d.sources || []).filter((s) => s && s.url && !seenUrl.has(s.url) && seenUrl.add(s.url));
    const href = (u) => (/^https?:\/\//.test(u) ? u : 'https://' + u);
    const sources = srcList.slice(0, 3).map((s) => `<a href="${esc(href(s.url))}" target="_blank" rel="noopener">${esc(prettyUrl(s.url) || s.title)} <span>&#8599;</span></a>`).join(' &middot; ');
    const kvRows = [
      { k: 'who', v: `${esc(d.role || '')}${d.role && d.company ? ' at ' : ''}<b>${esc(d.company || '')}</b>` },
      { k: 'about', v: esc(d.summary || 'No summary returned.') },
      ...(Array.isArray(d.recent) && d.recent.length ? [{ k: 'recent', v: d.recent.slice(0, 2).map(esc).join('<br/>') }] : []),
    ].filter((r) => r.v && r.v !== ' at <b></b>');
    const items = p.checklist.map((it, i) => `
      <div class="chk${it.status === 'done' ? ' on' : ''}">
        <span class="bx" data-action="toggleItem" data-i="${i}">${it.status === 'done' ? '&#10003;' : ''}</span>
        <span class="chk-txt" data-action="toggleItem" data-i="${i}">${esc(it.text)}</span>
        <button class="chk-rm" data-action="removeItem" data-i="${i}" aria-label="Remove item">&times;</button>
      </div>`).join('');
    const photo = p.personImage ? `<img src="${esc(p.personImage)}" alt="" onerror="this.remove()"/>` : esc((d.name || state.prepInput.name || 'W').trim()[0]);
    return screenWrap(`${phHead({ kick: 'prep · briefing', title: d.name || state.prepInput.name, back: 'prep', meta: 'ready' })}
      <div class="ph-body">
        <div class="card">
          <div class="row" style="gap:11px;margin-bottom:4px">
            <div class="av">${photo}</div>
            <div class="pn"><b>${esc(d.name || state.prepInput.name)}</b><span>${esc([d.role, d.company].filter(Boolean).join(' · ')) || 'public professional info'}</span></div>
          </div>
          ${kvRows.map((r) => `<div class="kv"><span class="k2">${r.k}</span><span class="v2">${r.v}</span></div>`).join('')}
        </div>
        ${p.briefing ? `<div class="card angle">
          <div class="card-h"><span>your angle</span><span class="tag blue">Briefer</span></div>
          <div class="msg">${esc(p.briefing)}</div>
        </div>` : ''}
        <div class="card">
          <div class="card-h"><span>checklist &middot; your goals</span><span class="muted">${p.checklist.length}</span></div>
          ${items}
          <div class="chk-add" data-action="addItem">+ Add a checklist item</div>
        </div>
        ${sources ? `<div class="src">Exa &middot; ${sources}</div>` : ''}
      </div>
      <div class="ph-foot-area">
        <button class="cta tap" data-action="startLive">Start the meeting</button>
      </div>${tabBar('prep')}`);
  }
  if (p.phase === 'error') {
    return screenWrap(`${phHead({ kick: 'prep', title: 'Research failed' })}
      <div class="ph-body center">
        <div class="prep-load">
          <div class="exa-orb" style="filter:grayscale(1)"><i></i></div>
          <div class="prep-load-t">Could not reach research</div>
          <div class="prep-load-s">${esc(p.error || 'The lookup failed.')} Your inputs are saved.</div>
        </div>
      </div>
      <div class="ph-foot-area">
        <button class="cta" data-action="submitPrep">Try again</button>
        <button class="cta ghost" data-action="startLive">Start without research</button>
      </div>${tabBar('prep')}`);
  }
  // input form (default)
  const pi = state.prepInput;
  const tpl = ['Networking', 'Sales', 'Recruiting', 'Fundraising', 'Interview'];
  const chips = tpl.map((t) => `<span class="chip${pi.template === t.toLowerCase() ? ' on' : ''}" data-action="pickTpl" data-t="${t.toLowerCase()}">${t}</span>`).join('');
  return screenWrap(`${phHead({ kick: 'Prep', title: 'Who are you meeting?' })}
    <div class="ph-body">
      ${!api.apiConfigured() ? flag('<b>Backend not configured.</b> Set BUAYA_API in config.js to run the live Exa research. The flow still renders.') : ''}
      <div class="field"><label>Name</label>
        <input id="qp-name" class="field-in" placeholder="Will Bryk" value="${esc(pi.name)}"/></div>
      <div class="field"><div class="row between"><label>LinkedIn or company</label><span class="optional">optional</span></div>
        <input id="qp-linkedin" class="field-in" placeholder="linkedin.com/in/... or company" value="${esc(pi.linkedin)}"/></div>
      <div class="field"><div class="row between"><label>Other context / hints</label><span class="optional">optional</span></div>
        <textarea id="qp-hints" class="field-in" placeholder="e.g. CEO of Exa, the AI search company. Meeting at the sponsor lounge.">${esc(pi.hints)}</textarea></div>
      <div class="field"><label>Your intent</label>
        <textarea id="qp-intent" class="field-in tall" placeholder="e.g. Pitch Relevnt as a flagship Exa use case and explore an API-credit partnership.">${esc(pi.intent)}</textarea></div>
      <div class="chips">${chips}</div>
    </div>
    <div class="ph-foot-area">
      <button class="cta tap" data-action="submitPrep">Research them</button>
      <div class="foot">more query context = far better Exa hits</div>
    </div>${tabBar('prep')}`);
}
function capturePrepInputs() {
  const v = (sel) => { const el = $(sel); return el ? el.value : undefined; };
  const map = { name: '#qp-name', linkedin: '#qp-linkedin', hints: '#qp-hints', intent: '#qp-intent' };
  Object.entries(map).forEach(([k, sel]) => { const val = v(sel); if (val !== undefined) state.prepInput[k] = val; });
}
function prettyUrl(u) {
  if (!u) return '';
  return String(u).replace(/^https?:\/\//, '').replace(/\/$/, '');
}
// --- candidate card helpers ---
function initialOf(c) { return ((c.title || c.company || '?').trim()[0] || 'W').toUpperCase(); }
function cleanSnip(s) {
  return String(s || '').replace(/\[\.\.\.\]/g, ' ').replace(/[#*`]+/g, '').replace(/\s+/g, ' ').trim();
}
function candAvatar(c) {
  if (c.image) return `<div class="av"><img src="${esc(c.image)}" alt="" onerror="this.remove()"/></div>`;
  return `<div class="av">${esc(initialOf(c))}</div>`;
}
function candPopover(c, i) {
  const photo = c.image
    ? `<div class="av" style="width:56px;height:56px"><img src="${esc(c.image)}" alt="" onerror="this.remove()"/></div>`
    : `<div class="av" style="width:56px;height:56px;font-size:20px">${esc(initialOf(c))}</div>`;
  return `<div class="sheet">
    <div class="sheet-scrim" data-action="closeCand"></div>
    <div class="sheet-card">
      <div class="row" style="gap:13px">
        ${photo}
        <div class="pn">
          <b style="font-size:16px">${esc(c.title || 'Result')}</b>
          ${c.company ? `<span>${esc(c.company)}</span>` : ''}
          ${c.location ? `<span>${esc(c.location)}</span>` : ''}
        </div>
      </div>
      ${c.url ? `<div class="src" style="text-align:left;padding:0"><a href="https://${esc(prettyUrl(c.url))}" target="_blank" rel="noopener">${esc(prettyUrl(c.url))} <span>&#8599;</span></a></div>` : ''}
      <div class="msg" style="max-height:38vh;overflow-y:auto">${esc(cleanSnip(c.snippet)) || 'No additional detail.'}</div>
      <div class="approve-row">
        <button class="cta sm" data-action="confirmCand" data-i="${i}">This is them</button>
        <button class="cta ghost sm" data-action="closeCand">Back</button>
      </div>
    </div></div>`;
}

// =====================================================================
// SCREEN 3 - LIVE COPILOT (fed by the real mic; ticks come from the deployed WS)
// =====================================================================
function liveHtml() {
  const l = state.live;
  const checklist = state.prep.checklist || [];
  const doneCount = checklist.filter((i) => i.status === 'done').length;
  const personName = state.prep.dossier?.name || state.prepInput.name || 'Live conversation';
  const items = checklist.map((it) => `
    <div class="chk${it.status === 'done' ? ' on' : ''}">
      <span class="bx">${it.status === 'done' ? '&#10003;' : ''}</span>
      <span class="chk-txt">${esc(it.text)}${it.status === 'done' && it.evidence ? `<span class="chk-ev">&ldquo;${esc(it.evidence)}&rdquo;</span>` : ''}</span>
    </div>`).join('');
  const checklistCard = checklist.length ? `
    <div class="card">
      <div class="card-h"><span>checklist</span><span class="muted">${doneCount}/${checklist.length}</span></div>
      ${items}
    </div>` : `
    <div class="card">
      <div class="card-h"><span>checklist</span></div>
      <div class="msg" style="color:#8a909c">No prep checklist yet. <b data-action="goPrep" style="color:var(--ac);cursor:pointer">Prepare a conversation</b> first and relevnt tracks it live, or just start listening.</div>
    </div>`;
  const transcriptCard = `
    <div class="card transcript">
      <div class="card-h tr-h"><span>transcript</span><span class="muted${l.mic ? ' live-dot' : ''}">${l.mic ? 'live' : 'mic off'}</span></div>
      ${l.transcript ? `<div class="tline in">${esc(l.transcript)}</div>` : '<div class="tline dim">listening&hellip;</div>'}
    </div>`;

  if (l.phase === 'ended') {
    return screenWrap(`
      <div class="ph-body center sent">
        <div class="ob-mic small"><div class="ob-mic-dot"></div></div>
        <div class="sent-t">Conversation ended</div>
        <div class="sent-s">${fmtTime(l.time)} with ${esc(personName)}</div>
        <div class="card brain">
          <div class="card-h"><span>this conversation</span><span class="tag green">${doneCount} / ${checklist.length || 0} goals</span></div>
          <div class="brain-row"><span class="bk">next</span><b>draft the follow-up</b> while it's fresh</div>
          <div class="brain-row"><span class="bk">then</span>it lands on the shared Wall</div>
        </div>
      </div>
      <div class="ph-foot-area">
        <button class="cta tap" data-action="goFollowup">Draft the follow-up</button>
        <button class="cta ghost" data-action="goWall">See the Wall</button>
      </div>${tabBar('live')}`);
  }

  const idle = l.phase === 'idle';
  const confirmChip = idle && state.prep.dossier
    ? `<div class="confirm">Confirm: <b>${esc([state.prep.dossier.name, state.prep.dossier.company].filter(Boolean).join(' · '))}</b> &nbsp;&#10003;</div>` : '';
  const direction = !idle && l.direction ? `
    <div class="direction">
      <div class="dir-k">now talking about</div>
      <div class="dir-now">${esc(l.direction)}</div>
      ${l.directionChanged && l.directionFrom ? `<div class="dir-from">shifted from ${esc(l.directionFrom)}</div>` : ''}
    </div>` : '';
  const sugg = !idle && (l.suggestions || []).length && !l.nudge ? `
    <div class="card sugg">
      <div class="card-h"><span>suggested</span><span class="muted">copilot</span></div>
      ${(l.suggestions || []).slice(0, 2).map((s) => `<div class="sug-line">${esc(s)}</div>`).join('')}
    </div>` : '';
  const nudge = l.nudge ? `<div class="nudge in"><span class="nudge-ic">&#9201;</span><span>${esc(l.nudge.text)}${l.nudge.reason ? ` &mdash; ${esc(l.nudge.reason)}` : ''}</span></div>` : '';

  return screenWrap(`
    <div class="live-head">
      <div class="rec-pill${l.mic ? '' : ' idle'}"><i></i>${l.mic ? 'REC' : 'OFF'}</div>
      <div class="live-name">${esc(personName)}</div>
      <div class="live-dur">${fmtTime(l.time)}</div>
    </div>
    <div class="ph-body live-body">
      ${confirmChip}
      ${direction}
      ${sugg}
      ${nudge}
      ${checklistCard}
      ${transcriptCard}
    </div>
    <div class="ph-foot-area">
      ${l.mic
        ? `<div class="pip"><i></i>listening &mdash; in-app, nothing pushed</div>
           <button class="cta ghost" data-action="endLive">End recording</button>`
        : `<button class="cta tap" data-action="useMic">Start listening</button>
           <button class="cta ghost" data-action="endLive">End conversation</button>`}
    </div>${tabBar('live')}`);
}
function fmtTime(s) { const m = Math.floor(s / 60); const r = s % 60; return `${m}:${String(r).padStart(2, '0')}`; }
function startClock() {
  stopClock();
  state.live.clockTimer = setInterval(() => { state.live.time += 1; const c = $('.live-dur'); if (c) c.textContent = fmtTime(state.live.time); }, 1000);
}
function stopClock() { if (state.live.clockTimer) { clearInterval(state.live.clockTimer); state.live.clockTimer = null; } }
function applyTick(t) {
  const l = state.live;
  if (t.direction) { if (t.directionChanged && l.direction && l.direction !== t.direction) l.directionFrom = l.direction; l.direction = t.direction; l.directionChanged = !!t.directionChanged; }
  if (Array.isArray(t.suggestions)) l.suggestions = t.suggestions;
  // checklist updates: match by id (real backend) or idx (demo)
  (t.checklistUpdates || []).forEach((u) => {
    let item;
    if (u.id) item = state.prep.checklist.find((i) => i.id === u.id);
    else if (typeof u.idx === 'number') item = state.prep.checklist[u.idx];
    if (item) { item.status = u.status || 'done'; if (u.evidence) item.evidence = u.evidence; }
  });
  l.nudge = t.nudge || null;
  l.phase = 'steady';
  render();
  if (l.nudge) {
    if (l.nudgeTimer) clearTimeout(l.nudgeTimer);
    l.nudgeTimer = setTimeout(() => { state.live.nudge = null; if (state.screen === 'live') render(); }, 8000);
  }
}
function ensureCopilot() {
  const l = state.live;
  if (l.ctrl || !api.wsConfigured()) return;
  l.ctrl = api.openCopilot(state.prep.sessionId, {
    onTick: (msg) => applyTick(msg),
    onError: () => {},
  });
}

// =====================================================================
// SCREEN 4 - WALL (shared knowledgebase: conversation cards + verdicts + grounded ask)
// =====================================================================
// People-name + topic chips, recorder + date header; the whole card opens the diarized transcript.
function metCard(m) {
  const people = m.people.map((p) => `<span class="pchip">${esc(p)}</span>`).join('');
  const topics = m.topics.map((t) => `<span class="tchip">${esc(t)}</span>`).join('');
  // When the backend adjudicated this conversation, the courtroom verdict rides under the card
  // (purely additive; renders nothing when there is no verdict).
  const verdict = verdictCard(m.verdict);
  return `<div class="card convo" data-action="openConvo" data-user="${esc(m.userId)}" data-ts="${m.ts}">
    <div class="convo-top"><span class="convo-rec">${esc(m.recorder)}</span><span class="convo-date">${esc(fmtDate(m.ts))}</span></div>
    ${m.summary ? `<div class="convo-sum">${esc(m.summary)}</div>` : ''}
    ${people ? `<div class="pchips">${people}</div>` : ''}
    ${topics ? `<div class="tchips">${topics}</div>` : ''}</div>${verdict}`;
}

// One message in the ask-the-knowledgebase chat: a question, a grounded answer (sources + scope
// footer), a pending placeholder, or an error.
function chatBubble(t) {
  if (t.role === 'user') return `<div class="ask-q"><span class="ask-you">you</span>${esc(t.text)}</div>`;
  if (t.pending) return `<div class="ask-a"><span class="dots"><i></i><i></i><i></i></span></div>`;
  if (t.role === 'error') return `<div class="ask-a err"><div class="ask-a-txt">${esc(t.text)}</div></div>`;
  const src = (t.sources || []).slice(0, 6).map((s) => `<span class="srcchip" data-action="peekConvo" data-user="${esc(s.userId || '')}" data-ts="${s.ts || ''}">&#8599; ${esc(s.who || s.userId || 'source')}${s.day ? ' · ' + esc(s.day) : ''}</span>`).join('');
  // strip inline [ts=NUMBER] citation markers; grounding is shown by the source chips below.
  const answerText = String(t.text || '').replace(/\s*\[ts=\d+\]/g, '');
  return `<div class="ask-a"><div class="ask-a-txt">${esc(answerText)}</div>${src ? `<div class="ask-src">${src}</div>` : ''}</div>${t.footer ? `<div class="ask-footer">${esc(t.footer)}</div>` : ''}`;
}

// The transcript popover (a sheet) shown when a source chip in the chat is tapped.
function convoPeekSheet(peek) {
  let inner;
  if (peek.phase === 'error') inner = `<div class="hint">Could not load this conversation. ${esc(peek.error || '')}</div>`;
  else if (peek.phase !== 'ready' || !peek.ev) inner = '<div class="analyzing"><span class="spin"></span> loading transcript...</div>';
  else inner = transcriptContent(peek.ev, peek.userId);
  return `<div class="sheet">
    <div class="sheet-scrim" data-action="closePeek"></div>
    <div class="sheet-card">
      <div class="row between"><div class="ph-kick">conversation</div><span class="chip" data-action="closePeek">Close</span></div>
      ${inner}
    </div></div>`;
}

function wallHtml() {
  const w = state.wall || { phase: 'loading', people: [], error: '' };
  const c = state.chat;
  if (w.phase === 'loading') {
    return screenWrap(`${phHead({ kick: 'Wall · shared truth', title: 'The Wall' })}
      <div class="ph-body"><div class="analyzing"><span class="spin"></span> loading conversations...</div></div>${tabBar('wall')}`);
  }
  const mets = (w.people || []);
  const peek = state.convoPeek ? convoPeekSheet(state.convoPeek) : '';

  // CHAT-FIRST: the thread fills the screen, the cards collapse into a drawer, and the composer sits
  // at the bottom (standard chat layout).
  if (c.active) {
    const thread = c.turns.map(chatBubble).join('') || '<div class="ask-footer">Ask anything about what the team has discussed.</div>';
    const open = c.cardsExpanded;
    return screenWrap(`${phHead({ kick: 'Wall · ask', title: 'Ask the knowledgebase', meta: `<span data-action="clearChat" style="color:var(--ac);cursor:pointer;font-weight:700">+ new</span>` })}
      <div class="ph-body chat-thread">${thread}</div>
      <div class="ph-foot-area">
        <button class="chat-cards-toggle" data-action="toggleCards">${Ic.kb({ w: 14, h: 14 })} ${mets.length} conversation${mets.length === 1 ? '' : 's'}<span class="cc-chev">${Ic.chevron({ w: 13, h: 13, style: open ? 'transform:rotate(90deg)' : '' })}</span></button>
        ${open ? `<div style="max-height:200px;overflow-y:auto;display:flex;flex-direction:column;gap:8px">${mets.map(metCard).join('') || '<div class="hint">No conversations yet.</div>'}</div>` : ''}
        <div class="ask-row">
          <input id="wl-q" class="field-in" placeholder="Ask a follow-up..." autocomplete="off"/>
          <button class="ask-send" data-action="wallAsk" aria-label="Ask">${Ic.arrow({ w: 18, h: 18 })}</button>
        </div>
      </div>${peek}${tabBar('wall')}`);
  }

  // BROWSE: ask box on top, conversation cards, then the shared-truth verdicts.
  const cards = mets.length ? mets.map(metCard).join('') : '<div class="card"><div class="msg" style="color:#8a909c">No conversations in the knowledgebase yet. Tap the mic to record one; it auto-transcribes and analyzes into the team KB.</div></div>';
  return screenWrap(`${phHead({ kick: 'Wall · shared truth', title: 'The Wall', meta: `<span data-action="loadWall" style="cursor:pointer">&#8635; refresh</span>` })}
    <div class="ph-body">
      <div class="ask-row">
        <input id="wl-q" class="field-in" placeholder="Ask your team's knowledgebase..." autocomplete="off"/>
        <button class="ask-send" data-action="wallAsk" aria-label="Ask">${Ic.arrow({ w: 18, h: 18 })}</button>
      </div>
      ${w.error ? flag(esc(w.error)) : ''}
      <div class="seg-lbl">conversations</div>
      ${cards}
    </div>${peek}${tabBar('wall')}`);
}
async function loadWall() {
  state.wall = { phase: 'loading', people: [] };
  if (state.screen === 'wall') render();
  try {
    const data = await api.browse({ include: 'analysis' });
    const rows = Array.isArray(data) ? data : (data.items || data.events || []);
    state.wall = {
      phase: 'ready',
      people: rows.map(rowToMet).filter(Boolean).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60),
    };
  } catch (err) {
    state.wall = { phase: 'ready', people: [], error: err.status ? `Could not load the knowledgebase (${err.status}).` : 'Backend not configured. Set BUAYA_API to load the team KB.' };
  }
  if (state.screen === 'wall') render();
}
function rowToMet(r) {
  if (!r) return null;
  const a = r.analysis || {};
  if (!(a.summary || a.preview)) return null; // cards show analyzed conversations only
  const people = (Array.isArray(a.people) ? a.people : []).map((p) => (typeof p === 'string' ? p : (p && p.name) || '')).filter(Boolean).slice(0, 4);
  return {
    userId: r.userId,
    ts: r.ts || 0,
    recorder: recorderName(r.userId),
    people,
    topics: Array.isArray(a.topics) ? a.topics.slice(0, 4) : [],
    summary: a.summary || a.preview || '',
    verdict: a.verdict || null,
    shared: r.shared,
  };
}

// =====================================================================
// SCREEN 5 - FOLLOW-UP (POST /follow-up; draft only, nothing sends)
// =====================================================================
function followupHtml() {
  const f = state.followup || (state.followup = { phase: 'idle', copied: false });
  const d = f.dossier || state.prep.dossier || {};
  const personName = d.name || state.prepInput.name || 'them';
  if (f.phase === 'loading') {
    return screenWrap(`${phHead({ kick: 'follow-up', title: personName, back: 'live' })}
      <div class="ph-body center">
        <div class="prep-load">
          <div class="exa-orb"><i></i><i></i><i></i></div>
          <div class="prep-load-t">Drafting your follow-up&hellip;</div>
          <div class="prep-load-s">Writing from your conversation + the dossier. Every line cited.</div>
        </div>
      </div>${tabBar('live')}`);
  }
  const subject = f.subject != null ? f.subject : 'Following up on our conversation';
  const body = f.body != null ? f.body : stubDraft();
  const toGuess = `${(personName).toLowerCase().replace(/\s+/g, '.')}@example.com`;
  const cites = (f.citations && f.citations.length ? f.citations : (d.sources || [])).slice(0, 4).map((s) => {
    const label = s.title || prettyUrl(s.url) || (typeof s === 'string' ? s : '');
    const url = s.url ? (/^https?:\/\//.test(s.url) ? s.url : 'https://' + s.url) : '';
    return url ? `<a class="cite-line" href="${esc(url)}" target="_blank" rel="noopener">&#8627; ${esc(label)}</a>` : `<div class="cite-line">&#8627; ${esc(label)}</div>`;
  }).join('');
  const banner = f.live ? '' : flag('<b>Showing a local stub draft.</b> Set BUAYA_API to generate a researched draft from the conversation + Exa.');
  return screenWrap(`${phHead({ kick: 'follow-up · draft', title: personName, back: 'live' })}
    <div class="ph-body">
      ${banner}
      <div class="mailfield"><span class="ml-k">To</span><input id="fu-to" class="ml-v" value="${esc(toGuess)}"/></div>
      <div class="mailfield"><span class="ml-k">Subject</span><input id="fu-subject" class="ml-v" value="${esc(subject)}"/></div>
      <div class="card mailbody">
        <textarea id="fu-body" class="mailtext">${esc(body)}</textarea>
      </div>
      ${cites ? `<div class="card cites">
        <div class="card-h"><span>grounded in the call</span><span class="tag green">cited</span></div>
        ${cites}
      </div>` : ''}
      <div class="foot">drafted for you &middot; <b>nothing sends</b> &mdash; you copy it or open your mail app</div>
    </div>
    <div class="ph-foot-area">
      <div class="approve-row">
        <button class="cta ghost sm" data-action="copyDraft">${f.copied ? 'Copied ✓' : 'Copy'}</button>
        <button class="cta sm" data-action="openMail">Open in email</button>
      </div>
      <button class="cta ghost" data-action="goWall">Ask the wall</button>
    </div>${tabBar('live')}`);
}
async function loadFollowup() {
  state.followup = { phase: 'loading', copied: false };
  if (state.screen === 'followup') render();
  try {
    const pi = state.prepInput;
    const res = await api.followUp({
      userId: state.userId,
      person: { name: pi.name, linkedin: pi.linkedin, hints: pi.hints },
      intent: pi.intent, transcript: state.live.transcript,
      dossier: state.prep.dossier, sessionId: state.prep.sessionId,
    });
    state.followup = { phase: 'ready', live: true, subject: res.subject, body: res.body, dossier: res.dossier || state.prep.dossier, citations: res.citations || [], copied: false };
  } catch (err) {
    state.followup = { phase: 'ready', live: false, subject: 'Following up on our conversation', body: stubDraft(), dossier: state.prep.dossier, citations: (state.prep.dossier && state.prep.dossier.sources) || [], copied: false };
  }
  if (state.screen === 'followup') render();
}
function stubDraft() {
  const d = state.prep.dossier || {};
  const name = (d.name || state.prepInput.name || 'there').split(' ')[0];
  const angle = state.prep.briefing || state.prepInput.intent || 'what we discussed';
  return `Hi ${name},

Great meeting you. Thank you for the time today.

${d.summary ? 'Following our chat about your work (' + d.summary.split('.')[0] + '), ' : ''}I wanted to follow up on ${angle.toLowerCase()}.

A concrete next step: I'd love to set up a short call to go deeper. Are you free later this week?

Best,
${state.profile?.name || 'Kuan'}`;
}

// =====================================================================
// ACTIONS
// =====================================================================
const ACTIONS = {
  // profile
  saveProfile: async () => {
    captureProfileInputs();
    const d = state.profileDraft;
    try {
      const saved = await api.putMe({ userId: state.userId, name: d.name, role: d.role, company: d.company, bio: d.bio, usageContext: d.usageContext, defaultGoals: d.defaultGoals, links: d.links, notes: d.notes });
      state.profile = saved || d;
      state.profileMode = 'saved';
    } catch (err) {
      state.profileError = err.status ? `Save failed (${err.status}).` : 'Save needs BUAYA_API configured.';
      state.profileMode = state.profile && state.profile.name ? 'filled' : 'firstrun';
    }
    render();
  },
  addGoal: () => { captureProfileInputs(); const g = prompt('Add a default goal'); if (g) state.profileDraft.defaultGoals.push(g.trim()); render(); },
  rmGoal: (el) => { captureProfileInputs(); state.profileDraft.defaultGoals.splice(+el.dataset.i, 1); render(); },
  addLink: () => { captureProfileInputs(); const l = prompt('Add a link'); if (l) state.profileDraft.links.push(l.trim()); render(); },
  rmLink: (el) => { captureProfileInputs(); state.profileDraft.links.splice(+el.dataset.i, 1); render(); },
  applyProposal: (el) => resolveProposal(el.dataset.id, 'apply'),
  rejectProposal: (el) => resolveProposal(el.dataset.id, 'reject'),
  profileToPrep: () => go('prep'),
  goPrep: () => go('prep'),
  goPrepInput: () => { state.prep.phase = 'input'; go('prep'); },

  // prep
  pickTpl: (el) => { capturePrepInputs(); state.prepInput.template = state.prepInput.template === el.dataset.t ? '' : el.dataset.t; render(); },
  submitPrep: async () => {
    capturePrepInputs();
    const pi = state.prepInput;
    if (!pi.name && !pi.linkedin && !pi.intent) { alert('Add at least a name, a LinkedIn URL, or your intent.'); return; }
    state.prep = { phase: 'searching', sessionId: null, candidates: null, dossier: null, briefing: '', checklist: [], error: '', preview: null, personImage: '' };
    render();
    try {
      const person = {}; if (pi.name) person.name = pi.name; if (pi.linkedin) person.linkedin = pi.linkedin; if (pi.hints) person.hints = pi.hints;
      // intent is required by the backend; default it so a name-only prep still works (prep is light)
      const intent = pi.intent && pi.intent.trim() ? pi.intent.trim() : 'General introduction: understand who they are, what they are working on, and find common ground.';
      const res = await api.startPrep({ userId: state.userId, person, intent, template: pi.template || undefined });
      state.prep.sessionId = res.sessionId || state.prep.sessionId;
      if (res.candidates && res.candidates.length) { state.prep.candidates = res.candidates; state.prep.phase = 'disambig'; }
      else { applyBriefing(res); }
    } catch (err) {
      state.prep.phase = 'error';
      state.prep.error = err.status === 0 ? 'Backend not reachable.' : `Research failed (HTTP ${err.status}).`;
    }
    render();
  },
  openCand: (el) => { state.prep.preview = +el.dataset.i; render(); },
  closeCand: () => { state.prep.preview = null; render(); },
  confirmCand: (el) => {
    const c = state.prep.candidates[+el.dataset.i];
    state.prep.preview = null;
    resolveCandidate(c);
  },
  toggleItem: async (el) => {
    const i = +el.dataset.i; const it = state.prep.checklist[i];
    it.status = it.status === 'done' ? 'open' : 'done';
    render();
    try { await api.patchChecklist(state.prep.sessionId, state.prep.checklist.map((x) => ({ id: x.id, text: x.text, status: x.status }))); } catch {}
  },
  addItem: async () => {
    const t = prompt('New checklist item'); if (!t) return;
    state.prep.checklist.push({ id: 'c' + Date.now(), text: t.trim(), status: 'open' });
    render();
    try { await api.patchChecklist(state.prep.sessionId, state.prep.checklist.map((x) => ({ id: x.id, text: x.text, status: x.status }))); } catch {}
  },
  removeItem: async (el) => {
    state.prep.checklist.splice(+el.dataset.i, 1);
    render();
    try { await api.patchChecklist(state.prep.sessionId, state.prep.checklist.map((x) => ({ id: x.id, text: x.text, status: x.status }))); } catch {}
  },
  startLive: () => { state.live.phase = 'idle'; state.live.time = 0; state.live.source = null; ensureCopilot(); startClock(); go('live'); },

  // live (the mic feeds the copilot; guidance ticks come from the deployed WebSocket)
  useMic: async () => {
    ensureCopilot();
    try {
      const mod = await import('./capture.js');
      state.live.micCtrl = await mod.startMicCapture({
        region: 'us-west-2',
        onTranscript: (text, err) => {
          if (err) { state.live.mic = false; if (state.screen === 'live') render(); return; }
          state.live.transcript = text;
          const now = new Date().getTime();
          if (!state.live._lastTick || now - state.live._lastTick > 4000) {
            state.live._lastTick = now;
            if (api.wsConfigured() && state.live.ctrl) state.live.ctrl.tick(text);
            else applyTick(localHeuristicTick(text));
          } else if (state.screen === 'live') {
            // keep the live transcript card fresh between ticks
            const tl = $('.card.transcript .tline'); if (tl) { tl.textContent = text; tl.classList.remove('dim'); scrollTranscript(); }
          }
        },
      });
      state.live.mic = true; state.live.source = 'mic'; render();
    } catch (e) {
      state.live.mic = false;
      alert('Could not start the microphone. Allow mic access and make sure temp creds are set in config.js. (' + (e && e.message ? e.message : e) + ')');
      render();
    }
  },
  stopMic: () => { if (state.live.micCtrl) { state.live.micCtrl.stop(); state.live.micCtrl = null; } state.live.mic = false; render(); },
  endLive: () => { stopClock(); if (state.live.micCtrl) { state.live.micCtrl.stop(); state.live.micCtrl = null; state.live.mic = false; } if (state.live.ctrl) { state.live.ctrl.close(); state.live.ctrl = null; } state.live.phase = 'ended'; render(); },
  goFollowup: () => { state.followup = null; go('followup'); },

  // record (data collection) - center button. Clicking starts immediately.
  startRec: async () => {
    if (state.record.phase === 'recording' || state.record.phase === 'starting') return;
    if (state.record.clock) clearInterval(state.record.clock);
    state.record = { phase: 'starting', ctrl: null, time: 0, clock: null, ts: 0, error: '', key: '', durationMs: 0, transcript: '' };
    if (state.screen !== 'record') go('record'); else render();
    try {
      const mod = await import('./record.js');
      state.record.ctrl = await mod.startRecording({
        onTranscript: (text) => {
          state.record.transcript = text;
          const el = $('#rec-transcript'); if (el) { el.textContent = text; el.scrollTop = el.scrollHeight; }
        },
      });
      state.record.ts = new Date().getTime();
      state.record.phase = 'recording';
      state.record.clock = setInterval(() => {
        state.record.time += 1;
        const t = $('#rec-timer'); if (t) t.textContent = fmtTime(state.record.time);
      }, 1000);
      render();
    } catch (e) {
      state.record.phase = 'error';
      state.record.error = e && e.message ? e.message : String(e);
      render();
    }
  },
  stopRec: async () => {
    const r = state.record;
    if (!r.ctrl) return;
    if (r.clock) { clearInterval(r.clock); r.clock = null; }
    const out = r.ctrl.stop(); r.ctrl = null; r.durationMs = out.durationMs; r.transcript = out.transcript || r.transcript;
    // write the row immediately so it shows on the Wall right away (analyze upgrades it after batch transcription)
    api.putEvent({ userId: state.userId, ts: r.ts, type: 'transcript', text: r.transcript || '(transcribing...)', durationMs: r.durationMs }).catch(() => {});
    state.wall = null; // invalidate the Wall cache so the new recording shows next visit
    if (!canUploadRecording() || !out.wav.length) { r.phase = 'done'; r.key = ''; if (state.screen === 'record') render(); return; }
    r.phase = 'uploading'; if (state.screen === 'record') render();
    try {
      const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
      const key = `recordings/${state.userId}/${r.ts}.wav`;
      const s3 = new S3Client({ region: 'us-west-2', credentials: window.BUAYA_CREDS });
      await s3.send(new PutObjectCommand({ Bucket: window.BUAYA_BUCKET, Key: key, Body: out.wav, ContentType: 'audio/wav' }));
      r.key = key; r.phase = 'done';
    } catch (e) {
      r.phase = 'error'; r.error = 'Upload failed: ' + (e && e.message ? e.message : e);
    }
    if (state.screen === 'record') render();
  },
  goWall: () => { state.wall = null; go('wall'); },

  // wall
  loadWall: () => loadWall(),
  // ask the knowledgebase (RAG chat). The thread expands, the conversation cards collapse to a drawer.
  wallAsk: async () => {
    const inp = $('#wl-q');
    const q = ((inp && inp.value) || '').trim();
    if (!q || state.chat.pending) return;
    state.chat.active = true;
    state.chat.turns.push({ role: 'user', text: q });
    state.chat.turns.push({ role: 'assistant', pending: true });
    state.chat.pending = true;
    render();
    scrollThread();
    const FLAKY = 'I do not have that in the knowledgebase.';
    let res; let err;
    try {
      res = await api.ask(q, state.userId);
      // /ask intermittently drops all citations and returns the empty fallback even when sources
      // were retrieved (server salvage not yet deployed). Retry once on that exact string only.
      if (res && String(res.answer || '').trim() === FLAKY) {
        const retry = await api.ask(q, state.userId);
        if (retry) res = retry;
      }
    } catch (e) { err = e; }
    const turn = state.chat.turns[state.chat.turns.length - 1];
    state.chat.pending = false;
    if (err) {
      Object.assign(turn, { role: 'error', pending: false, text: err.status ? `Ask failed (HTTP ${err.status}).` : 'Could not reach the knowledgebase. Check the connection and try again.' });
    } else {
      Object.assign(turn, { role: 'assistant', pending: false, text: String((res && res.answer) || 'No answer returned.'), sources: (res && res.sources) || [], footer: (res && res.footer) || '', mode: res && res.mode });
    }
    render();
    scrollThread();
  },
  clearChat: () => { state.chat = { active: false, turns: [], pending: false, cardsExpanded: false }; render(); },
  toggleCards: () => { state.chat.cardsExpanded = !state.chat.cardsExpanded; render(); },
  openConvo: (el) => { state.convo = { userId: el.dataset.user, ts: Number(el.dataset.ts), phase: 'loading', ev: null, error: '' }; go('convo'); },
  // open a source conversation as a popover (sheet) without leaving the chat
  peekConvo: async (el) => {
    const userId = el.dataset.user; const ts = Number(el.dataset.ts);
    if (!userId || !ts) return;
    state.convoPeek = { userId, ts, phase: 'loading', ev: null, error: '' };
    render();
    try {
      const ev = await api.getEvent(userId, ts);
      if (state.convoPeek && state.convoPeek.ts === ts) { state.convoPeek.ev = ev; state.convoPeek.phase = ev ? 'ready' : 'error'; if (!ev) state.convoPeek.error = 'Not found.'; }
    } catch (e) {
      if (state.convoPeek && state.convoPeek.ts === ts) { state.convoPeek.phase = 'error'; state.convoPeek.error = (e && e.message) || 'load failed'; }
    }
    render();
  },
  closePeek: () => { state.convoPeek = null; render(); },

  // follow-up
  copyDraft: async (el) => {
    const subj = ($('#fu-subject') || {}).value || ''; const body = ($('#fu-body') || {}).value || '';
    try { await navigator.clipboard.writeText(`Subject: ${subj}\n\n${body}`); state.followup.copied = true; render(); } catch { alert('Copy failed; select the text manually.'); }
  },
  openMail: () => {
    const to = ($('#fu-to') || {}).value || ''; const subj = ($('#fu-subject') || {}).value || ''; const body = ($('#fu-body') || {}).value || '';
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
  },
};

async function resolveCandidate(c) {
  state.prep.personImage = (c && c.image) || ''; // carry the photo from the picked candidate
  state.prep.phase = 'searching'; render();
  try {
    const res = await api.resolvePerson(state.prep.sessionId, c.id || c.url || c.name);
    applyBriefing(res);
  } catch (err) {
    state.prep.phase = 'error'; state.prep.error = err.status === 0 ? 'Backend not reachable.' : `Could not resolve (HTTP ${err.status}).`;
  }
  render();
}
function applyBriefing(res) {
  state.prep.phase = 'briefing';
  state.prep.preview = null;
  state.prep.dossier = res.dossier || null;
  state.prep.briefing = res.briefing || '';
  state.prep.checklist = (res.checklist || []).map((c, i) => ({ id: c.id || 'c' + i, text: c.text || String(c), status: c.status || 'open', evidence: c.evidence }));
  if (res.sessionId) state.prep.sessionId = res.sessionId;
}
// when no live backend, infer a tick from the typed transcript (keyword match against checklist)
function localHeuristicTick(text) {
  const lc = text.toLowerCase();
  const updates = [];
  state.prep.checklist.forEach((it, idx) => {
    if (it.status !== 'done') {
      const kw = it.text.toLowerCase().split(/\W+/).filter((w) => w.length > 4).slice(0, 2);
      if (kw.some((k) => lc.includes(k))) updates.push({ idx, evidence: text.slice(0, 90) });
    }
  });
  return { direction: text.split(/[.!?]/)[0].slice(0, 40) || 'the conversation', suggestions: ['Keep steering toward your open checklist items.'], checklistUpdates: updates };
}
function scrollTranscript() {
  const t = $('.card.transcript'); if (t) t.scrollTop = t.scrollHeight;
}

// =====================================================================
// SCREEN 0 - RECORD (the core: data collection). Center button in the tab bar.
// =====================================================================
function canUploadRecording() {
  return !!(typeof window !== 'undefined' && window.BUAYA_BUCKET) && !!(window.BUAYA_CREDS && window.BUAYA_CREDS.accessKeyId);
}
function recordHtml() {
  const r = state.record;
  if (r.phase === 'error') {
    return screenWrap(`${phHead({ kick: 'record', title: 'Could not record' })}
      <div class="ph-body center">
        <div class="prep-load">
          <div class="ob-mic small"><div class="ob-mic-dot">${Ic.mic({ w: 18, h: 18 })}</div></div>
          <div class="prep-load-t">Could not start recording</div>
          <div class="prep-load-s">${esc(r.error || '')} Allow microphone access and try again.</div>
        </div>
      </div>
      <div class="ph-foot-area"><button class="cta" data-action="startRec">Try again</button></div>${tabBar('record')}`);
  }
  if (r.phase === 'uploading') {
    return screenWrap(`
      <div class="ph-body center sent">
        <div class="ob-mic small"><div class="ob-mic-dot"></div></div>
        <div class="sent-t">Saving&hellip;</div>
        <div class="sent-s">Uploading audio &middot; transcribing &middot; diarizing</div>
        <div class="card brain">
          <div class="card-h"><span>this conversation</span></div>
          <div class="brain-row"><span class="bk">to</span><b>the knowledgebase</b></div>
          <div class="brain-row"><span class="bk">next</span>analyze: summary &middot; topics &middot; people &middot; verdict</div>
        </div>
      </div>
      <div class="ph-foot-area"><div class="pip"><i></i>WAV &rarr; S3 &rarr; Transcribe</div></div>${tabBar('record')}`);
  }
  if (r.phase === 'done') {
    const dur = fmtTime(Math.round((r.durationMs || 0) / 1000));
    return screenWrap(`
      <div class="ph-body center sent">
        <div class="sent-check"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="24"/><path d="M20 31l7 7 14-15"/></svg></div>
        <div class="sent-t">${r.key ? 'Saved to the knowledgebase' : 'Recorded ' + dur}</div>
        <div class="sent-s">${r.key
          ? 'Transcribing and analyzing now. It appears on the Wall in about a minute.'
          : 'Not uploaded. Add BUAYA_BUCKET and temp BUAYA_CREDS to config.js to save recordings into the team knowledgebase.'}</div>
        <div class="card brain">
          <div class="card-h"><span>what happens next</span></div>
          <div class="brain-row"><span class="bk">batch</span>Transcribe &middot; diarize &le;4 speakers</div>
          <div class="brain-row"><span class="bk">then</span>analyze: summary &middot; topics &middot; people &middot; verdict</div>
        </div>
      </div>
      <div class="ph-foot-area">
        <button class="cta" data-action="goWall">See the Wall</button>
        <button class="cta ghost" data-action="startRec">Record another</button>
      </div>${tabBar('record')}`);
  }
  // starting / recording
  const starting = r.phase === 'starting';
  const tHtml = r.transcript
    ? esc(r.transcript)
    : `<span style="color:#aab0ba">${canUploadRecording() ? 'Listening&hellip;' : 'Live transcript needs temp creds in config.js'}</span>`;
  return screenWrap(`
    <div class="live-head">
      <div class="rec-pill"><i></i>REC</div>
      <div class="live-name">Recording</div>
      <div class="live-dur" id="rec-timer">${starting ? '0:00' : fmtTime(r.time)}</div>
    </div>
    <div class="ph-body">
      <div style="display:flex;justify-content:center;padding:18px 0 6px">
        <div class="ob-mic rec"><div class="ob-mic-dot">${Ic.mic({ w: 26, h: 26 })}</div></div>
      </div>
      ${canUploadRecording() ? '' : flag('No upload target yet. Add temp <b>BUAYA_CREDS</b> to config.js to save into the knowledgebase and see the live transcript. Recording still runs.')}
      <div class="card" style="flex:1;min-height:120px;overflow:hidden;display:flex;flex-direction:column">
        <div class="card-h"><span>live transcript</span><span class="muted live-dot">live</span></div>
        <div id="rec-transcript" class="tline" style="flex:1;overflow-y:auto">${tHtml}</div>
      </div>
    </div>
    <div class="ph-foot-area">
      <button class="cta stop" data-action="stopRec"${starting ? ' disabled' : ''}>Stop and save</button>
      <div class="pip"><i></i>WAV &rarr; S3 &rarr; Transcribe &middot; in-app, nothing pushed</div>
    </div>${tabBar('record', r.phase === 'recording')}`);
}

// ---------- screen registry ----------
const SCREENS = {
  record: { html: recordHtml, mount: () => { if (state.record.phase === 'idle') ACTIONS.startRec(); } },
  you: { html: profileHtml, mount: () => { if (state.profileMode === 'loading') loadProfile(); if (!state.proposals) loadProposals(); } },
  prep: { html: prepHtml },
  live: { html: liveHtml, mount: scrollTranscript },
  wall: { html: wallHtml, mount: () => { if (!state.wall) loadWall(); else scrollThread(); } },
  convo: { html: () => (state.convo ? convoHtml(state.convo) : wallHtml()), mount: () => { if (state.convo) mountConvo(state.convo, render); } },
  followup: { html: followupHtml, mount: () => { if (!state.followup || state.followup.phase === 'idle') loadFollowup(); } },
};

// ---------- demo seed (gated by ?demo=1; harmless client-only mock for previews/reel) ----------
function seedDemo() {
  state.profile = { userId: state.userId, name: 'Kuan' };
  state.prepInput = { name: 'Will Bryk', linkedin: '', hints: 'CEO of Exa, the AI search company.', intent: 'Pitch Relevnt as a flagship Exa use case and explore an API-credit partnership.', template: 'fundraising' };
  state.prep = {
    phase: 'briefing', sessionId: 'demo-session',
    candidates: [
      { id: 'exa.ai/about', title: 'Will Bryk', company: 'Co-Founder & CEO . Exa', location: 'San Francisco, CA', url: 'exa.ai/about', snippet: 'Building the search engine for AI. Raised a $250M Series C led by a16z.' },
      { id: 'brykortho.com', title: 'Will Bryk', company: 'Orthodontist . Bryk Orthodontics', location: 'Cleveland, OH', url: 'brykortho.com', snippet: 'Board-certified orthodontist, 18 years in practice.' },
      { id: 'harvard.edu', title: 'William Bryk', company: 'PhD Candidate, Astrophysics . Harvard', location: 'Cambridge, MA', url: 'harvard.edu/~wbryk', snippet: 'Researching dark-matter detection and early-universe cosmology.' },
    ],
    dossier: {
      name: 'Will Bryk', role: 'Co-Founder & CEO', company: 'Exa',
      summary: 'CEO of Exa, the search engine built for AI. Just raised a $250M Series C led by Andreessen Horowitz; Exa now serves thousands of companies and hundreds of thousands of developers.',
      recent: ['Announced $250M Series C led by a16z (May 2026).', 'Writing on search engines for AI agents and web-scale embeddings.', 'Crossed hundreds of thousands of developers on the API.'],
      talkingPoints: ['Flagship consumer use case', 'API-credit partnership'],
      sources: [{ title: 'a16z.com/exa', url: 'https://a16z.com/exa' }, { title: 'exa.ai/about', url: 'https://exa.ai/about' }],
    },
    briefing: 'Pitch Relevnt as a flagship, consumer-facing Exa use case, then ask about API credits for hackathon builders.',
    checklist: [
      { id: 'c0', text: 'Open by naming Relevnt in one line', status: 'open' },
      { id: 'c1', text: "Mention I'm a solo founder building on Exa", status: 'open' },
      { id: 'c2', text: 'Pitch Relevnt as a flagship Exa use case', status: 'open' },
      { id: 'c3', text: 'Ask about API-credit / sponsorship partnership', status: 'open' },
      { id: 'c4', text: 'Propose a concrete next step before we part', status: 'open' },
    ],
    error: '', preview: null, personImage: '',
  };
  // optional: preview a specific prep phase (query-gated, for screenshots/the reel only)
  const ph = params.get('phase');
  if (ph === 'disambig' || ph === 'searching' || ph === 'input') state.prep.phase = ph;
  // optional: preview the live steady state (query-gated, for screenshots/the reel only)
  if (params.get('live') === 'steady') {
    state.prep.checklist[0].status = 'done'; state.prep.checklist[0].evidence = 'So Relevnt listens and remembers everyone you meet.';
    state.prep.checklist[1].status = 'done'; state.prep.checklist[1].evidence = "I'm solo, and Relevnt runs entirely on your search API.";
    state.live.phase = 'steady'; state.live.mic = true; state.live.time = 342;
    state.live.direction = 'Partnerships'; state.live.directionChanged = true; state.live.directionFrom = "Exa's product and vision";
    state.live.suggestions = ['Ask directly about API credits for hackathon builders.', 'Propose a concrete next step before you part.'];
    state.live.nudge = { text: 'He just brought up dev-rel, ask about API credits for hackathon builders.', reason: 'the talk turned to partnerships' };
    state.live.transcript = "...so the way we think about it, search for agents is a completely different shape of problem. Agents want structured, grounded context, not ten blue links.";
  }
}

// ---------- boot ----------
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
if (params.get('demo') === '1') {
  seedDemo();
} else {
  state.profileMode = 'loading';
  loadProfile();
}
go(params.get('screen') || 'prep');
