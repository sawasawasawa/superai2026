// Relevnt product app. Five features over the handoff design system (buaya.css):
//  1 Profile (GET/PUT /me)  2 Prep (POST /prep + resolve + checklist, live Exa)
//  3 Live copilot (WS bind/copilot)  4 Wall / knowledgebase (GET /browse,/search)
//  5 Follow-up draft (no backend yet: built + flagged, local stub).
// Vanilla DOM, no framework. Recorder app (index.html) is untouched and reused for capture.

import { Ic, tabBar, appBar, honesty } from './icons.js';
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
  root.innerHTML = s ? s.html() : `<div class="screen"><div class="body">unknown screen</div></div>`;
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

// =====================================================================
// SCREEN 1 - PROFILE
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
    return `<div class="screen">${safeTop}${appBar('You', { id: state.userId })}
      <div class="body"><div class="analyzing" style="color:var(--ink-3)"><span class="spin"></span> loading your profile...</div></div>${tabBar('you')}</div>`;
  }
  if (state.profileMode === 'saved') {
    return `<div class="screen">${safeTop}
      <div class="body"><div class="confirm-stage">
        <div class="confirm-badge"><svg width="40" height="40" viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 6" stroke="var(--green)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
        <div><div class="confirm-h">You're all set${d.name ? ', ' + esc(d.name) : ''}.</div>
          <p class="hint" style="max-width:270px;margin:10px auto 0">Relevnt will use your context to tailor briefings and follow-ups. Edit any time from <b style="color:var(--ink-2)">You</b>.</p></div>
        <div class="chips" style="justify-content:center;max-width:280px">${d.defaultGoals.slice(0, 3).map((g) => `<span class="chip chip--goal-on">${esc(g)}</span>`).join('') || '<span class="chip chip--add">Add goals later</span>'}</div>
      </div>
      <button class="btn btn--primary btn--block" style="margin-bottom:14px" data-action="profileToPrep">${Ic.mic({ w: 18, h: 18 })} Start your first conversation</button>
      ${honesty('research')}</div></div>`;
  }
  const firstRun = state.profileMode === 'firstrun';
  const goals = d.defaultGoals.map((g, i) => `<span class="chip chip--goal-on" data-action="rmGoal" data-i="${i}">${esc(g)} &times;</span>`).join('');
  const links = d.links.map((l, i) => `<div class="link-row" data-action="rmLink" data-i="${i}">${Ic.link({})} ${esc(l)} <span class="x">&times;</span></div>`).join('');
  const pending = (!firstRun && Array.isArray(state.proposals)) ? state.proposals : [];
  const proposalsSection = pending.length ? `
      <div style="margin-top:4px">
        <div class="row between"><div class="kicker" style="margin-bottom:9px">SUGGESTED FROM YOUR CONVERSATIONS</div><span class="optional">you approve</span></div>
        ${pending.map((p) => `<div class="card" style="padding:12px 14px;margin-bottom:8px">
          <div class="summary" style="font-size:14.5px;margin:0 0 3px">${esc(p.text)}</div>
          ${p.rationale ? `<div class="hint" style="margin:0 0 8px">${esc(p.rationale)}</div>` : ''}
          <div class="row" style="gap:8px">
            <button class="btn btn--sm btn--primary" data-action="applyProposal" data-id="${esc(p.id)}">Add to my context</button>
            <button class="btn btn--sm btn--ghost" data-action="rejectProposal" data-id="${esc(p.id)}">Dismiss</button>
          </div>
        </div>`).join('')}
      </div>` : '';
  return `<div class="screen">${safeTop}
    ${firstRun ? '' : appBar('You', { id: state.userId, right: '<button class="btn btn--sm" data-action="saveProfile">Done</button>' })}
    <div class="body body--scroll" style="padding-top:${firstRun ? '10px' : '0'}">
      ${firstRun ? `<div class="ob-head">
        <div class="ob-logo">relevnt</div>
        <div class="ob-sub">Tell relevnt about you</div>
        <p class="ob-hint">A 30-second setup, all optional. The more it knows, the smarter every briefing, nudge, and follow-up gets.</p>
      </div>` : ''}
      ${state.profileError ? flag(esc(state.profileError) + ' You can still fill this in; saving needs the API.') : ''}
      <div class="field" style="margin-top:4px"><div class="field-label">Name</div>
        <input id="pf-name" class="input" placeholder="e.g. Kuan" value="${esc(d.name)}"/></div>
      <div class="row" style="gap:10px">
        <div class="field grow"><div class="field-label">Role</div><input id="pf-role" class="input" placeholder="Founder" value="${esc(d.role)}"/></div>
        <div class="field grow"><div class="field-label">Company</div><input id="pf-company" class="input" placeholder="Add" value="${esc(d.company)}"/></div>
      </div>
      <div class="field"><div class="field-label">Short bio</div>
        <textarea id="pf-bio" class="input input--area input--multi" placeholder="A line about you">${esc(d.bio)}</textarea></div>
      <div class="field"><div class="row between"><div class="field-label">How &amp; why will you use Relevnt?</div><span class="optional">standing intent</span></div>
        <textarea id="pf-usageContext" class="input input--area input--multi" placeholder="e.g. Networking and sponsor partnerships at a hackathon. Help me remember who I meet and follow up well.">${esc(d.usageContext)}</textarea>
        <div class="field-hint">This personalizes everything Relevnt does for you.</div></div>
      ${proposalsSection}
      <div><div class="kicker" style="margin-bottom:9px">DEFAULT GOALS</div>
        <div class="chips">${goals}
          <span class="chip chip--add" data-action="addGoal">${Ic.plus({})} Add a goal</span></div></div>
      <div><div class="kicker" style="margin-bottom:9px">LINKS</div>
        <div style="display:flex;flex-direction:column;gap:8px">${links}
          <div class="link-row" style="color:var(--ink-3);border-style:dashed" data-action="addLink">${Ic.plus({})} Add a link</div></div></div>
      <div class="row" style="gap:10px;margin-top:6px">
        <button class="btn btn--primary grow" data-action="saveProfile">Save${firstRun ? ' &amp; continue' : ''} ${Ic.arrow({})}</button>
        ${firstRun ? '<button class="btn btn--ghost" data-action="goPrep">Skip</button>' : ''}</div>
      ${honesty('research', 'margin-top:2px')}
    </div>${firstRun ? '' : tabBar('you')}</div>`;
}

// =====================================================================
// SCREEN 2 - PREP
// =====================================================================
function prepHtml() {
  const p = state.prep;
  if (p.phase === 'searching') {
    return `<div class="screen">${safeTop}${appBar(state.prepInput.name || 'Researching', { kick: 'Prep · searching', back: true, id: state.userId })}
      <div class="body" style="padding-top:0"><div class="search-stage">
        <div class="search-orbit"><div class="spark-core">${Ic.spark({ w: 22, h: 22, style: 'fill:#fff' })}</div></div>
        <div><div class="search-cap">Researching ${esc(state.prepInput.name || 'this person')}...</div>
          <p class="hint" style="max-width:250px;margin:8px auto 0">Searching public professional sources via Exa.</p></div>
        <div class="search-steps">
          <div class="search-step is-done"><span class="step-tick">${Ic.check({})}</span> Matched LinkedIn &amp; web profiles</div>
          <div class="search-step is-now"><span class="step-tick"><span class="spin" style="width:9px;height:9px"></span></span> Reading recent activity</div>
          <div class="search-step"><span class="step-tick"></span> Drafting your briefing</div>
        </div></div>${honesty('research')}</div>${tabBar('prep')}</div>`;
  }
  if (p.phase === 'disambig') {
    const cards = (p.candidates || []).map((c, i) => `
      <div class="cand${i === 0 ? ' cand--best' : ''}" data-action="openCand" data-i="${i}">
        ${candAvatar(c, i === 0)}
        <div class="grow" style="min-width:0">
          <div class="cand-name">${esc(c.title || c.name || 'Result')}${i === 0 ? '<span class="cand-badge">best match</span>' : ''}</div>
          ${c.company ? `<div class="cand-role">${esc(c.company)}</div>` : ''}
          <div class="cand-meta">${c.location ? `<span>${esc(c.location)}</span><span class="dotsep"></span>` : ''}${Ic.link({})}<span>${esc(prettyUrl(c.url))}</span></div>
          <div class="cand-snip">${esc(cleanSnip(c.snippet))}</div>
        </div><span class="cand-pick">${Ic.chevron({})}</span></div>`).join('');
    const popover = (p.preview != null && p.candidates && p.candidates[p.preview]) ? candPopover(p.candidates[p.preview], p.preview) : '';
    const nMatch = (p.candidates || []).length;
    return `<div class="screen">${safeTop}${appBar('Which one?', { kick: `Prep · ${nMatch} match${nMatch === 1 ? '' : 'es'}`, back: true, id: state.userId })}
      <div class="body body--scroll" style="padding-top:0">
        <p class="cand-intro"><b>${(p.candidates || []).length} people</b> match "${esc(state.prepInput.name)}." Tap one to preview.</p>
        <div class="cands">${cards}</div>
        <div class="cand-none" data-action="goPrepInput">None of these, search again or add details</div>
        <div class="foot">you confirm the identity &middot; relevnt never auto-guesses</div>
      </div>${popover}${tabBar('prep')}</div>`;
  }
  if (p.phase === 'briefing') {
    const d = p.dossier || {};
    // SOURCES: clickable links, deduped by url. (RECENT removed: the people-search backend
    // returns profile-title variants of the name there, which are redundant and not clickable.)
    const seenUrl = new Set();
    const srcList = (d.sources || []).filter((s) => s && s.url && !seenUrl.has(s.url) && seenUrl.add(s.url));
    const href = (u) => (/^https?:\/\//.test(u) ? u : 'https://' + u);
    const sources = srcList.map((s) => `<a class="cite-link" href="${esc(href(s.url))}" target="_blank" rel="noopener" style="padding:0;border:none;text-decoration:none">${Ic.link({})} ${esc(prettyUrl(s.url) || s.title)}</a>`).join('');
    const items = p.checklist.map((it, i) => `
      <div class="cl-item${it.status === 'done' ? ' is-done' : ''}">
        <div class="cl-box${it.status === 'done' ? ' cl-box--done' : ''}" data-action="toggleItem" data-i="${i}">${it.status === 'done' ? Ic.check({ w: 13, h: 13 }) : ''}</div>
        <div class="cl-main" data-action="toggleItem" data-i="${i}"><div class="cl-text">${esc(it.text)}</div></div>
        <button class="cl-rm" data-action="removeItem" data-i="${i}" aria-label="Remove item">&times;</button></div>`).join('');
    return `<div class="screen">${safeTop}${appBar(esc(d.name || state.prepInput.name || 'Briefing'), { kick: 'Prep · meeting in', back: true, right: '<div class="pill pill--done"><span class="dot"></span>ready</div>' })}
      <div class="body body--scroll" style="padding-top:0">
        <div class="exa">
          <div class="exa-top" data-action="toggleDossier" style="cursor:pointer">
            ${p.personImage
              ? `<img class="cand-photo" src="${esc(p.personImage)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"/><div class="exa-avatar" style="display:none">${esc((d.name || 'W').trim()[0])}</div>`
              : `<div class="exa-avatar">${esc((d.name || 'W').trim()[0])}</div>`}
            <div class="grow" style="min-width:0">
              <div class="exa-name">${esc(d.name || state.prepInput.name)}</div>
              <div class="exa-role">${esc([d.role, d.company].filter(Boolean).join(' . ')) || 'public professional info'}</div>
            </div>
            <span class="cand-pick" style="transform:${p.dossierOpen ? 'rotate(90deg)' : 'none'};transition:transform .15s">${Ic.chevron({})}</span>
          </div>
          ${p.dossierOpen ? `
          <div class="exa-snippet">${esc(d.summary || 'No summary returned.')}</div>
          ${sources ? `<div class="exa-foot" style="flex-wrap:wrap;gap:10px"><span class="exa-src">${Ic.spark({ style: 'fill:var(--ac)' })} sources</span>${sources}</div>` : ''}` : ''}
        </div>
        ${p.briefing ? `<div class="card angle">
          <div class="card-head"><span class="kicker">YOUR ANGLE</span><span class="tag blue">Briefer · Opus</span></div>
          <div class="summary">${esc(p.briefing)}</div></div>` : ''}
        <div><div class="row between" style="margin-bottom:4px"><span class="kicker">PREP CHECKLIST</span><span class="kicker">${p.checklist.length} ITEMS</span></div>
          <div class="checklist">${items}
            <div class="cl-add" data-action="addItem">${Ic.plus({})} Add a checklist item</div></div></div>
        <button class="btn btn--primary btn--block" style="margin-top:2px" data-action="startLive">${Ic.mic({ w: 18, h: 18 })} Start the meeting</button>
        ${honesty('research', 'margin-bottom:4px')}</div>${tabBar('prep')}</div>`;
  }
  if (p.phase === 'error') {
    return `<div class="screen">${safeTop}${appBar('Prep', { id: state.userId })}
      <div class="body" style="padding-top:0"><div class="error-stage">
        <div class="error-badge" style="color:var(--red)">${Ic.alert({})}</div>
        <div><div class="error-h">Could not reach research</div>
          <p class="hint" style="max-width:260px;margin:9px auto 0">${esc(p.error || 'The lookup failed.')} Your inputs are saved. Try again, or start the conversation and research later.</p></div>
        <div class="row" style="gap:10px"><button class="btn btn--primary" data-action="submitPrep">${Ic.retry({})} Try again</button>
          <button class="btn btn--ghost" data-action="startLive">${Ic.mic({ w: 16, h: 16 })} Start without</button></div>
      </div>${honesty('research')}</div>${tabBar('prep')}</div>`;
  }
  // input form (default)
  const pi = state.prepInput;
  const tpl = ['Networking', 'Sales', 'Recruiting', 'Fundraising', 'Interview'];
  const chips = tpl.map((t) => `<span class="chip${pi.template === t.toLowerCase() ? ' chip--goal-on' : ''}" data-action="pickTpl" data-t="${t.toLowerCase()}">${t}</span>`).join('');
  return `<div class="screen">${safeTop}${appBar('Who are you meeting?', { kick: 'Prep', id: state.userId })}
    <div class="body body--scroll" style="padding-top:0">
      <p class="hint" style="margin-top:-2px">Relevnt pulls a deep briefing via Exa so you walk in ready.</p>
      ${!api.apiConfigured() ? flag('<b>Backend not configured.</b> Set BUAYA_API in config.js to run the live Exa research. The flow still renders.') : ''}
      <div class="field"><div class="field-label">Person's name</div>
        <div class="input" style="padding:0">${Ic.search({ style: 'color:var(--ink-3);margin:0 0 0 13px' })}<input id="qp-name" class="input" style="background:transparent;border:none;padding:13px 14px 13px 8px" placeholder="Will Bryk" value="${esc(pi.name)}"/></div></div>
      <div class="field"><div class="row between"><div class="field-label">LinkedIn URL</div><span class="optional">optional</span></div>
        <input id="qp-linkedin" class="input" placeholder="linkedin.com/in/..." value="${esc(pi.linkedin)}"/></div>
      <div class="field"><div class="row between"><div class="field-label">Other context / hints</div><span class="optional">optional</span></div>
        <textarea id="qp-hints" class="input input--area input--multi" placeholder="e.g. CEO of Exa, the AI search company. Meeting at the sponsor lounge.">${esc(pi.hints)}</textarea></div>
      <div class="field"><div class="field-label">Your intent for this conversation</div>
        <textarea id="qp-intent" class="input input--area input--multi" placeholder="e.g. Pitch Relevnt as a flagship Exa use case and explore an API-credit partnership.">${esc(pi.intent)}</textarea></div>
      <div><div class="kicker" style="margin-bottom:9px">TEMPLATE</div><div class="chips">${chips}</div></div>
      <button class="btn btn--primary btn--block" style="margin-top:4px" data-action="submitPrep">${Ic.search({})} Research them</button>
      ${honesty('research', 'margin-bottom:4px')}</div>${tabBar('prep')}</div>`;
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
function candAvatar(c, best) {
  const ini = `<div class="cand-avatar"${c.image ? ' style="display:none"' : ''}>${esc(initialOf(c))}</div>`;
  if (c.image) {
    // show the photo; if it fails to load, reveal the initial avatar that follows it
    return `<img class="cand-photo" src="${esc(c.image)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"/>${ini}`;
  }
  return ini;
}
function candPopover(c, i) {
  const photo = c.image
    ? `<img class="cand-photo" style="width:56px;height:56px" src="${esc(c.image)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"/><div class="cand-avatar" style="width:56px;height:56px;border-radius:16px;font-size:23px;display:none">${esc(initialOf(c))}</div>`
    : `<div class="cand-avatar" style="width:56px;height:56px;border-radius:16px;font-size:23px">${esc(initialOf(c))}</div>`;
  return `<div class="sheet">
    <div class="sheet-scrim" data-action="closeCand"></div>
    <div class="sheet-card">
      <div class="row" style="gap:13px;align-items:center">
        ${photo}
        <div class="grow" style="min-width:0">
          <div class="exa-name">${esc(c.title || 'Result')}</div>
          ${c.company ? `<div class="exa-role">${esc(c.company)}</div>` : ''}
          ${c.location ? `<div class="cand-meta"><span>${esc(c.location)}</span></div>` : ''}
        </div>
      </div>
      ${c.url ? `<a class="exa-url" href="https://${esc(prettyUrl(c.url))}" target="_blank" rel="noopener" style="margin-top:10px;display:inline-flex">${Ic.link({})} ${esc(prettyUrl(c.url))}</a>` : ''}
      <div class="exa-snippet" style="padding:12px 0 4px;max-height:38vh;overflow-y:auto">${esc(cleanSnip(c.snippet)) || 'No additional detail.'}</div>
      <div class="row" style="gap:10px;margin-top:8px">
        <button class="btn btn--primary grow" data-action="confirmCand" data-i="${i}">${Ic.check({})} This is them</button>
        <button class="btn btn--ghost" data-action="closeCand">Back</button>
      </div>
    </div></div>`;
}

// =====================================================================
// SCREEN 3 - LIVE COPILOT (fed by the real mic; ticks come from the deployed WS)
// =====================================================================
function liveHtml() {
  const l = state.live;
  const checklist = state.prep.checklist || [];
  const listening = (label, steady) => `<div class="listening${steady ? ' listening--steady' : ''}"><div class="wave"><i></i><i></i><i></i><i></i><i></i></div><span class="lab">${label}</span><span class="clock live-clock">${fmtTime(l.time)}</span></div>`;
  // deck-style live header: REC pill + person name + mono timer
  const personName = (state.prep.dossier && state.prep.dossier.name) || state.prepInput.name || 'Conversation';
  const recHead = (mic) => `<div class="live-rec-head">
    <div class="rec-pill${mic ? ' is-on' : ''}"><i></i>${mic ? 'REC' : 'PAUSED'}</div>
    <div class="live-name">${esc(personName)}</div>
    <div class="live-clock">${fmtTime(l.time)}</div>
  </div>`;
  const heading = (val, changed, from) => `<div class="heading-now"><div class="heading-lab">${Ic.spark({ w: 11, h: 11, style: 'fill:var(--ink-3)' })} now talking about</div>
    <div class="heading-val">${changed ? `<span class="turn">${Ic.arrow({ w: 18, h: 18 })}</span>` : ''}${esc(val || 'Getting started')}</div>
    ${changed && from ? `<span class="heading-change">${Ic.spark({ w: 9, h: 9, style: 'fill:var(--purple)' })} shifted from "${esc(from)}"</span>` : ''}</div>`;
  const items = (live) => checklist.map((it) => `<div class="cl-item${it.status === 'done' ? ' is-done' : ''}">
    <div class="cl-box${it.status === 'done' ? ' cl-box--done' : ''}">${it.status === 'done' ? Ic.check({ w: 13, h: 13 }) : ''}</div>
    <div class="cl-main"><div class="cl-text">${esc(it.text)}</div>${it.status === 'done' && it.evidence ? `<div class="cl-evidence">"${esc(it.evidence)}"</div>` : ''}</div></div>`).join('');
  const suggs = (l.suggestions || []).map((q) => `<div class="sugg"><span class="q">Q.</span><span>${esc(q)}</span></div>`).join('');
  const doneCount = checklist.filter((i) => i.status === 'done').length;

  if (l.phase === 'ended') {
    return `<div class="screen">${safeTop}<div class="body copilot" style="padding-top:8px">
      <div class="row between"><div class="session">Conversation . ${fmtTime(l.time)} . <b>${esc(state.prep.dossier?.name || state.prepInput.name || 'this conversation')}</b></div><div class="pill pill--done"><span class="dot"></span>ended</div></div>
      <div class="card"><div class="card-head"><span class="kicker">HOW IT WENT</span></div>
        <div class="summary">You covered ${doneCount} of ${checklist.length || 0} goals. Wrap up and send a researched follow-up while it's fresh.</div></div>
      <div><div class="row between" style="margin-bottom:2px"><span class="kicker">CHECKLIST</span><span class="kicker" style="color:var(--green)">${doneCount} / ${checklist.length || 0} DONE</span></div>
        <div class="checklist cl--live">${items(true)}</div></div>
      <button class="btn btn--primary btn--block" style="margin-top:auto" data-action="goFollowup">${Ic.doc({ w: 18, h: 18 })} Draft the follow-up</button>
      ${honesty('recording')}</div>${tabBar('live')}</div>`;
  }
  if (l.phase === 'idle') {
    const noPrep = !checklist.length;
    return `<div class="screen">${safeTop}<div class="body copilot" style="padding-top:8px">
      ${listening(l.mic ? 'listening (mic)' : 'ready', !!l.mic)}
      ${heading(l.mic ? 'Listening...' : 'Ready when you are')}
      ${noPrep ? `<div class="card" style="padding:15px 16px"><p class="hint" style="margin:0">No prep checklist yet. <b data-action="goPrep" style="color:var(--green);cursor:pointer">Prepare a conversation</b> first and Relevnt tracks it live, or just start listening.</p></div>` : ''}
      ${checklist.length ? `<div style="margin-top:6px"><div class="kicker" style="margin-bottom:2px">YOUR CHECKLIST</div><div class="checklist cl--live" style="opacity:.6">${items(true)}</div></div>` : ''}
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:10px">
        <button class="btn btn--primary btn--block" data-action="${l.mic ? 'stopMic' : 'useMic'}">${Ic.mic({ w: 18, h: 18 })} ${l.mic ? 'Stop listening' : 'Start listening'}</button>
        <button class="btn btn--stop btn--block" data-action="endLive">End conversation</button>
      </div></div>${tabBar('live')}</div>`;
  }
  // steady / nudge - calm, fixed-height sections; only the checklist scrolls.
  // Guidance slot shows the nudge when it matters, otherwise at most two questions.
  const nudgeCard = l.nudge ? `<div class="nudge"><div class="nudge-top">${Ic.spark({ w: 14, h: 14, style: 'fill:var(--purple)' })}<span class="nudge-tag">now's the moment</span></div>
    <div class="nudge-text">${esc(l.nudge.text)}</div><div class="nudge-reason">${Ic.arrow({ w: 13, h: 13 })} ${esc(l.nudge.reason || '')}</div><div class="nudge-timer"></div></div>` : '';
  const suggCards = (l.suggestions || []).slice(0, 2).map((q) => `<div class="sugg"><span class="q">›</span><span>${esc(q)}</span></div>`).join('');
  const guide = l.nudge
    ? nudgeCard
    : `<div class="card sugg-card"><div class="card-head"><span class="kicker">SUGGESTED</span><span class="muted" style="font-size:10.5px;font-weight:700;letter-spacing:.5px">COPILOT</span></div>
        <div class="suggs">${suggCards || '<p class="hint" style="margin:0">Listening. A guiding question will appear here when it helps.</p>'}</div></div>`;
  const transCard = l.transcript ? `<div class="card transcript-live">
      <div class="card-head"><span class="kicker">TRANSCRIPT</span><span class="live-dot">live</span></div>
      <div class="tl-body">${esc(l.transcript)}</div>
    </div>` : '';
  return `<div class="screen">${safeTop}<div class="body copilot copilot--fixed">
    ${recHead(!!l.mic)}
    <div class="live-head">${heading(l.direction, l.directionChanged, l.directionFrom)}</div>
    <div class="live-guide">${guide}</div>
    <div class="live-list">
      <div class="row between" style="margin-bottom:4px"><span class="kicker">CHECKLIST</span><span class="kicker">${doneCount} / ${checklist.length}</span></div>
      <div class="checklist cl--live live-list-scroll">${items(true)}</div>
    </div>
    ${transCard}
    <div class="pip"><i></i>listening - in-app, nothing pushed</div>
    <div class="row live-actions" style="gap:10px">
      <button class="btn btn--ghost grow" data-action="${l.mic ? 'stopMic' : 'useMic'}">${Ic.mic({ w: 16, h: 16 })} ${l.mic ? 'Stop' : 'Mic'}</button>
      <button class="btn btn--stop grow" data-action="endLive">End</button></div>
    </div>${tabBar('live')}</div>`;
}
function fmtTime(s) { const m = Math.floor(s / 60); const r = s % 60; return `${m}:${String(r).padStart(2, '0')}`; }
function startClock() {
  stopClock();
  state.live.clockTimer = setInterval(() => { state.live.time += 1; $$('.live-clock').forEach((c) => { c.textContent = fmtTime(state.live.time); }); }, 1000);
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
// SCREEN 4 - WALL (postprocess / knowledgebase view)
// =====================================================================
// People-name + topic chips, small date, no avatar; the whole card opens the diarized transcript.
function metCard(m) {
  const people = m.people.map((p) => `<span class="chip chip--person">${esc(p)}</span>`).join('');
  const topics = m.topics.map((t) => `<span class="chip chip--topic">${esc(t)}</span>`).join('');
  // deck Wall: person chips on one row, topic chips on the next.
  const tags = (people || topics)
    ? `${people ? `<div class="met-tags pchips">${people}</div>` : ''}${topics ? `<div class="met-tags tchips">${topics}</div>` : ''}`
    : '';
  // deck Verdict: when the backend adjudicated this conversation, the courtroom card rides under the
  // card (purely additive; renders nothing when there is no verdict).
  const verdict = verdictCard(m.verdict);
  return `<div class="met met--card" data-action="openConvo" data-user="${esc(m.userId)}" data-ts="${m.ts}">
    <div class="met-top"><span class="met-rec">${esc(m.recorder)}</span><span class="met-date">${esc(fmtDate(m.ts))}</span></div>
    ${m.summary ? `<div class="met-sum">${esc(m.summary)}</div>` : ''}${tags}${verdict ? `<div style="margin-top:11px">${verdict}</div>` : ''}</div>`;
}

// One message in the ask-the-knowledgebase chat: a question, a grounded answer (sources + scope
// footer), a pending placeholder, or an error.
function chatBubble(t) {
  if (t.role === 'user') return `<div class="msg msg--user"><div class="bubble bubble--user">${esc(t.text)}</div></div>`;
  if (t.pending) return `<div class="msg msg--ai"><div class="bubble bubble--ai"><span class="dots"><i></i><i></i><i></i></span></div></div>`;
  if (t.role === 'error') return `<div class="msg msg--ai"><div class="bubble bubble--err">${Ic.alert({ w: 13, h: 13 })} ${esc(t.text)}</div></div>`;
  const src = (t.sources || []).slice(0, 6).map((s) => `<span class="src-chip" data-action="peekConvo" data-user="${esc(s.userId || '')}" data-ts="${s.ts || ''}">${esc(s.who || s.userId || 'source')}${s.day ? ' . ' + esc(s.day) : ''}</span>`).join('');
  // strip inline [ts=NUMBER] citation markers; grounding is shown by the source chips below.
  const answerText = String(t.text || '').replace(/\s*\[ts=\d+\]/g, '');
  return `<div class="msg msg--ai"><div class="bubble bubble--ai">${esc(answerText)}</div>${src ? `<div class="src-row">${src}</div>` : ''}${t.footer ? `<div class="bubble-foot">${Ic.spark({ w: 10, h: 10, style: 'fill:var(--ink-3)' })} ${esc(t.footer)}</div>` : ''}</div>`;
}

// The transcript popover (a sheet) shown when a source chip in the chat is tapped.
function convoPeekSheet(peek) {
  let inner;
  if (peek.phase === 'error') inner = `<p class="hint" style="margin:0">Could not load this conversation. ${esc(peek.error || '')}</p>`;
  else if (peek.phase !== 'ready' || !peek.ev) inner = '<div class="analyzing" style="color:var(--ink-3)"><span class="spin"></span> loading transcript...</div>';
  else inner = transcriptContent(peek.ev, peek.userId);
  return `<div class="sheet">
    <div class="sheet-scrim" data-action="closePeek"></div>
    <div class="sheet-card">
      <div class="row between" style="margin-bottom:10px"><div class="kicker">CONVERSATION</div><button class="btn btn--sm btn--ghost" data-action="closePeek">Close</button></div>
      ${inner}
    </div></div>`;
}

function wallHtml() {
  const w = state.wall || { phase: 'loading', people: [], error: '' };
  const c = state.chat;
  if (w.phase === 'loading') {
    return `<div class="screen">${safeTop}${appBar('Wall', { id: state.userId })}<div class="body"><div class="analyzing" style="color:var(--ink-3)"><span class="spin"></span> loading conversations...</div></div>${tabBar('wall')}</div>`;
  }
  const mets = (w.people || []);
  const peek = state.convoPeek ? convoPeekSheet(state.convoPeek) : '';
  const askBox = `<div class="ask-row">
      <input id="wl-q" class="input ask-input" placeholder="Ask your team's knowledgebase..." autocomplete="off"/>
      <button class="btn btn--primary ask-send" data-action="wallAsk" aria-label="Ask">${Ic.arrow({ w: 18, h: 18 })}</button>
    </div>`;

  // CHAT-FIRST: the thread fills the screen, the cards collapse into a drawer, and the composer sits
  // at the bottom (standard chat layout).
  if (c.active) {
    const thread = c.turns.map(chatBubble).join('') || '<div class="hint" style="padding:10px 2px">Ask anything about what the team has discussed.</div>';
    const open = c.cardsExpanded;
    return `<div class="screen">${safeTop}${appBar('Wall', { kick: 'Ask', id: state.userId, right: `<button class="btn btn--sm btn--ghost" data-action="clearChat">${Ic.plus({ w: 12, h: 12 })} New</button>` })}
      <div class="body wall--chat" style="padding-top:0">
        <div class="chat-thread">${thread}</div>
        <div class="chat-cards${open ? ' is-open' : ''}">
          <button class="chat-cards-toggle" data-action="toggleCards">${Ic.kb({ w: 14, h: 14 })} ${mets.length} conversation${mets.length === 1 ? '' : 's'}<span class="cc-chev">${Ic.chevron({ w: 13, h: 13, style: open ? 'transform:rotate(90deg)' : '' })}</span></button>
          ${open ? `<div class="chat-cards-list">${mets.map(metCard).join('') || '<div class="hint" style="padding:8px 2px">No conversations yet.</div>'}</div>` : ''}
        </div>
        <div class="ask-row ask-row--bottom">
          <input id="wl-q" class="input ask-input" placeholder="Ask a follow-up..." autocomplete="off"/>
          <button class="btn btn--primary ask-send" data-action="wallAsk" aria-label="Ask">${Ic.arrow({ w: 18, h: 18 })}</button>
        </div>
      </div>${peek}${tabBar('wall')}</div>`;
  }

  // BROWSE: ask box on top, then the redesigned conversation cards.
  const cards = mets.length ? mets.map(metCard).join('') : '<div class="card" style="padding:14px 15px"><p class="hint" style="margin:0">No conversations in the knowledgebase yet. Record one in the recorder; it auto-transcribes and analyzes into the team KB.</p></div>';
  return `<div class="screen">${safeTop}${appBar('Wall', { kick: 'Shared truth', id: state.userId })}
    <div class="body body--scroll" style="padding-top:0">
      ${askBox}
      ${w.error ? flag(esc(w.error)) : ''}
      <div class="row between"><div class="kicker">CONVERSATIONS</div><button class="btn btn--sm btn--ghost" data-action="loadWall">${Ic.retry({ w: 13, h: 13 })} Refresh</button></div>
      ${cards}
    </div>${peek}${tabBar('wall')}</div>`;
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
// SCREEN 5 - FOLLOW-UP (no backend yet: built + flagged, local stub)
// =====================================================================
function followupHtml() {
  const f = state.followup || (state.followup = { phase: 'idle', copied: false });
  const d = f.dossier || state.prep.dossier || {};
  if (f.phase === 'loading') {
    return `<div class="screen">${safeTop}${appBar('Drafting', { kick: 'Follow-up · draft', id: state.userId })}
      <div class="body" style="padding-top:0"><div class="search-stage">
        <div class="search-orbit"><div class="spark-core">${Ic.spark({ w: 22, h: 22, style: 'fill:#fff' })}</div></div>
        <div><div class="search-cap">Drafting your follow-up...</div><p class="hint" style="max-width:250px;margin:8px auto 0">Researching and writing from your conversation.</p></div>
      </div>${honesty('followup')}</div>${tabBar('live')}</div>`;
  }
  const subject = f.subject != null ? f.subject : 'Following up: Relevnt as an Exa-powered use case';
  const body = f.body != null ? f.body : stubDraft();
  const cites = (d.sources || f.citations || []).map((s, i) => {
    const url = s.url ? (/^https?:\/\//.test(s.url) ? s.url : 'https://' + s.url) : '';
    const attrs = url ? `href="${esc(url)}" target="_blank" rel="noopener"` : '';
    return `<a class="cite-link" ${attrs} style="text-decoration:none"><span class="cite-num">${i + 1}</span><span class="grow">${esc(s.title || prettyUrl(s.url))}</span>${Ic.link({})}</a>`;
  }).join('');
  const banner = f.live ? '' : flag('<b>Showing a local stub draft.</b> The /follow-up endpoint is built; once the stack is deployed and BUAYA_API is set, this generates a researched draft from the conversation + Exa.');
  return `<div class="screen">${safeTop}${appBar(esc(d.name || 'Follow-up'), { kick: 'Follow-up · draft', back: true, id: state.userId })}
    <div class="body body--scroll" style="padding-top:0">
      ${banner}
      ${d.name ? `<div class="exa"><div class="exa-top"><div class="exa-avatar">${esc((d.name || 'W').trim()[0])}</div>
        <div class="grow"><div class="exa-name">${esc(d.name)}</div><div class="exa-role">${esc([d.role, d.company].filter(Boolean).join(' . '))}</div></div></div></div>` : ''}
      <div class="field"><div class="field-label">To</div><input class="input" value="${esc((d.name || 'them').toLowerCase().replace(/\s+/g, '.'))}@example.com"/></div>
      <div class="field"><div class="field-label">Subject</div><input id="fu-subject" class="input" value="${esc(subject)}"/></div>
      <div class="field"><div class="field-label">Body</div><textarea id="fu-body" class="input input--area input--multi" style="min-height:200px">${esc(body)}</textarea></div>
      ${cites ? `<div class="card cites"><div class="card-head"><span class="kicker">GROUNDED IN THE CALL</span><span class="tag green">cited</span></div>${cites}</div>` : ''}
      <div class="row" style="gap:10px"><button class="btn btn--primary grow" data-action="copyDraft">${Ic.copy({})} ${f.copied ? 'Copied' : 'Copy'}</button>
        <button class="btn btn--ghost" data-action="openMail">${Ic.send({})} Open in email</button></div>
      <div class="foot">drafted by Opus &middot; <b>nothing sends</b> - you copy it or open your mail app</div>
      ${honesty('followup', 'margin-bottom:4px')}</div>${tabBar('live')}</div>`;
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
    state.followup = { phase: 'ready', live: false, subject: 'Following up: Relevnt as an Exa-powered use case', body: stubDraft(), dossier: state.prep.dossier, citations: (state.prep.dossier && state.prep.dossier.sources) || [], copied: false };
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
    state.prep = { phase: 'searching', sessionId: null, candidates: null, dossier: null, briefing: '', checklist: [], error: '', preview: null, personImage: '', dossierOpen: false };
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
  toggleDossier: () => { state.prep.dossierOpen = !state.prep.dossierOpen; render(); },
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
          const el = $('#rec-transcript'); if (el) el.textContent = text;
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
    const subj = ($('#fu-subject') || {}).value || ''; const body = ($('#fu-body') || {}).value || '';
    window.location.href = `mailto:?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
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
  state.prep.dossierOpen = true; // deck shows the dossier summary by default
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

// =====================================================================
// SCREEN 0 - RECORD (the core: data collection). Center button in the tab bar.
// =====================================================================
function canUploadRecording() {
  return !!(typeof window !== 'undefined' && window.BUAYA_BUCKET) && !!(window.BUAYA_CREDS && window.BUAYA_CREDS.accessKeyId);
}
function recordHtml() {
  const r = state.record;
  const header = appBar('Record', { id: state.userId });
  let inner;
  if (r.phase === 'error') {
    inner = `<div class="error-stage"><div class="error-badge" style="color:var(--red)">${Ic.alert({})}</div>
      <div><div class="error-h">Could not start recording</div><p class="hint" style="max-width:270px;margin:9px auto 0">${esc(r.error || '')} Allow microphone access and try again.</p></div>
      <button class="btn btn--primary" data-action="startRec">${Ic.mic({ w: 16, h: 16 })} Try again</button></div>`;
  } else if (r.phase === 'uploading') {
    inner = `<div class="search-stage"><div class="search-orbit"><div class="spark-core">${Ic.spark({ w: 22, h: 22, style: 'fill:#fff' })}</div></div>
      <div><div class="search-cap">Saving your recording...</div><p class="hint" style="max-width:250px;margin:8px auto 0">Uploading, then transcription and analysis run automatically.</p></div></div>`;
  } else if (r.phase === 'done') {
    const dur = fmtTime(Math.round((r.durationMs || 0) / 1000));
    inner = `<div class="confirm-stage"><div class="confirm-badge"><svg width="40" height="40" viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 6" stroke="var(--green)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      <div><div class="confirm-h">${r.key ? 'Saved to the knowledgebase' : 'Recorded ' + dur}</div>
        <p class="hint" style="max-width:280px;margin:10px auto 0">${r.key
          ? 'Transcribing and analyzing now. It will appear on the Wall in about a minute.'
          : 'Not uploaded. Add BUAYA_BUCKET and temp BUAYA_CREDS to config.js to save recordings into the team knowledgebase.'}</p></div>
      <div class="row" style="gap:10px"><button class="btn btn--primary" data-action="goWall">${Ic.kb({ w: 16, h: 16 })} See the Wall</button>
        <button class="btn btn--ghost" data-action="startRec">${Ic.mic({ w: 16, h: 16 })} Record another</button></div></div>`;
  } else {
    // starting / recording
    const starting = r.phase === 'starting';
    const tHtml = r.transcript
      ? esc(r.transcript)
      : `<span style="color:var(--ink-3)">${canUploadRecording() ? 'Listening...' : 'Live transcript needs temp creds in config.js'}</span>`;
    inner = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding-top:14px">
        <div class="rec-dot${starting ? '' : ' is-live'}">${Ic.mic({ w: 44, h: 44 })}</div>
        <div class="confirm-h" id="rec-timer" style="font-variant-numeric:tabular-nums">${starting ? 'starting...' : fmtTime(r.time)}</div>
      </div>
      ${canUploadRecording() ? '' : flag('No upload target yet. Add temp <b>BUAYA_CREDS</b> to config.js to save into the knowledgebase and see the live transcript. Recording still runs.')}
      <div class="kicker" style="margin-top:8px">LIVE TRANSCRIPT</div>
      <div id="rec-transcript" class="card" style="padding:13px 15px;font-size:14px;line-height:1.5;min-height:120px">${tHtml}</div>
      <button class="btn btn--stop btn--block" data-action="stopRec" style="margin-top:14px"${starting ? ' disabled' : ''}>Stop and save</button>`;
  }
  return `<div class="screen">${safeTop}${header}<div class="body" style="padding-top:0">${inner}</div>${tabBar('record', r.phase === 'recording')}</div>`;
}

// ---------- screen registry ----------
const SCREENS = {
  record: { html: recordHtml, mount: () => { if (state.record.phase === 'idle') ACTIONS.startRec(); } },
  you: { html: profileHtml, mount: () => { if (state.profileMode === 'loading') loadProfile(); loadProposals(); } },
  prep: { html: prepHtml },
  live: { html: liveHtml },
  wall: { html: wallHtml, mount: () => { if (!state.wall) loadWall(); } },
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
    error: '', preview: null, dossierOpen: true,
  };
  // optional: preview a specific prep phase (query-gated, for screenshots/the reel only)
  const ph = params.get('phase');
  if (ph === 'disambig' || ph === 'searching' || ph === 'input') state.prep.phase = ph;
  // optional: preview the live steady state (query-gated, for screenshots/the reel only)
  if (params.get('live') === 'steady') {
    state.live.transcript = "So Relevnt listens and remembers everyone you meet. I'm solo, and it runs entirely on your search API. We'd love to explore API credits for hackathon builders.";
    state.prep.checklist[0].status = 'done'; state.prep.checklist[0].evidence = 'So Relevnt listens and remembers everyone you meet.';
    state.prep.checklist[1].status = 'done'; state.prep.checklist[1].evidence = "I'm solo, and Relevnt runs entirely on your search API.";
    state.live.phase = 'steady'; state.live.mic = true; state.live.time = 342;
    state.live.direction = 'Partnerships'; state.live.directionChanged = true; state.live.directionFrom = "Exa's product and vision";
    state.live.suggestions = ['Ask directly about API credits for hackathon builders.', 'Propose a concrete next step before you part.'];
    state.live.nudge = { text: 'He just brought up dev-rel, ask about API credits for hackathon builders.', reason: 'the talk turned to partnerships' };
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
