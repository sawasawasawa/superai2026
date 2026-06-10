// mise-data.jsx — the demo script for relevnt (faithful to the real backend/web app).
// One ordered list of FRAMES drives both the phone (screen ①) and the engine (screen ②).
// Truth baseline: infra/ (CDK) + web/app.html. No invented features.
// Real flow (8 beats): Profile → Prep(Scout) → Briefing(Briefer) → Live(Copilot ticks)
//   → Stop/batch(Transcribe+Analyze) → Verdict(courtroom) → Follow-up(draft) → Ask the wall(RAG).

/* ───────────────────────── cast & content ───────────────────────── */

// The seller / user — an honest demo persona (you, building relevnt).
const ME = {
  name: "Megan Cho",
  role: "Founder · relevnt",
  goal: "Find 3 design partners — teams losing deals to slow follow-up.",
};

// Prep target. Common name → real Exa disambiguation (the backend's Scout step).
const PREP = {
  query: "Marcus Lee",
  company: "Tradewind",
  intent: "Design partner — does relevnt fit their sales team?",
  candidates: [
    { id: "c1", initials: "ML", name: "Marcus Lee", sub: "Head of RevOps · Tradewind", match: true,
      why: "name + company + “sales tooling” all hit" },
    { id: "c2", initials: "ML", name: "Marcus Lee", sub: "Product designer · freelance", match: false },
    { id: "c3", initials: "ML", name: "Marcus T. Lee", sub: "PhD candidate · robotics", match: false },
  ],
  // Briefer (Claude Opus 4.6) output: dossier + YOUR ANGLE + checklist tied to intent + profile.
  dossier: [
    { k: "who", v: "Head of RevOps at <b>Tradewind</b> — owns the sales-tooling budget. Scaled SDRs 4→18 last year." },
    { k: "pain", v: "Post-meeting follow-up is manual; reps lose deals to slow follow-through." },
    { k: "signs off", v: "Marcus for tooling; anything over budget routes to their <b>COO</b>." },
  ],
  angle: "Lead with the grounded follow-up draft — his reps lose deals to slow follow-up. Skip the “second brain” framing; he’s allergic to hype.",
  source: "Exa · 2 cited spans",
};

// The 4 checklist goals (Briefer-generated from intent + profile).
const CHECKLIST = [
  "Their follow-up process today",
  "Who signs off on new tools",
  "Budget timing — this quarter?",
  "Offer a 2-week pilot",
];

// Recorded conversation, revealed progressively across the live frames.
const TRANSCRIPT = [
  { who: "Marcus", t: "Hey — Marcus, I run RevOps at Tradewind." },
  { who: "Marcus", t: "Honestly our follow-up is a mess. Reps take notes, half never get sent." },
  { who: "Megan", t: "How do you handle it today?" },
  { who: "Marcus", t: "Spreadsheets and good intentions. We lose deals to slow follow-up." },
  { who: "Megan", t: "If a tool fixed that, who’d sign off?" },
  { who: "Marcus", t: "Me, mostly — but anything over budget goes to our COO." },
  { who: "Marcus", t: "We’d definitely look at something like this next quarter." },
];

// The courtroom verdict (analyze.js output: openCase / evidence / verdict / confidence / gotchaLine).
const VERDICT = {
  openCase: "Did Tradewind commit to a pilot?",
  evidence: [
    "“We’d definitely look at something like this next quarter.”",
    "“…anything over budget goes to our COO.”",
  ],
  verdict: "Soft interest — not a commitment. Sign-off is gated on the COO.",
  confidence: 0.86,
  gotcha: "“Definitely … next quarter” is the most-broken promise in sales. Get the COO in the room.",
};

// /follow-up draft (Opus). Subject/body + citations. Nothing sends — copy / open in email.
const FOLLOWUP = {
  to: "Marcus Lee · marcus@tradewind.co",
  subject: "relevnt × Tradewind — a 2-week pilot",
  body: "Hi Marcus — great meeting you. You said follow-up is costing Tradewind deals — reps take notes that <b>never get sent</b>. relevnt drafts the grounded follow-up the moment a call ends, so nothing slips. Since spend over budget routes to your <b>COO</b>, I’ve kept this to a no-cost 2-week pilot — happy to loop them in.\n\n— Megan",
  cites: ["“half never get sent”", "“over budget goes to our COO”"],
};

// /ask — grounded RAG over the team's shared KB (Nova Pro + grounding gate + sources).
const ASK = {
  q: "Which teams this week said follow-up is losing them deals?",
  answer: "Two: <b>Tradewind</b> (Marcus Lee) and <b>Beacon Freight</b> (Dana Park). Both tied slow follow-up directly to lost revenue.",
  sources: ["Marcus Lee · Tradewind", "Dana Park · Beacon Freight"],
  footer: "Answered from 7 conversations · every claim cites a source. 1 uncited claim was dropped.",
};

/* ───────────────────────── engine graph (real lambdas/services) ───────────────────────── */

const GW = 760, GH = 236;
const NODES = {
  me:       { x: 44,  y: 120, c: "blue",    b: "PROFILE",    a: "PUT /me" },
  scout:    { x: 142, y: 52,  c: "teal",    b: "SCOUT",      a: "Exa search" },
  briefer:  { x: 142, y: 184, c: "amber",   b: "BRIEFER",    a: "via Gateway" },
  copilot:  { x: 264, y: 120, c: "violet",  b: "COPILOT",    a: "WS · live" },
  stt:      { x: 374, y: 52,  c: "teal",    b: "TRANSCRIBE", a: "AWS · diarize" },
  analyze:  { x: 470, y: 120, c: "amber",   b: "ANALYZE",    a: "enrich" },
  court:    { x: 582, y: 52,  c: "red",     b: "COURTROOM",  a: "verdict" },
  embed:    { x: 582, y: 184, c: "blue",    b: "EMBED",      a: "Titan v2" },
  kb:       { x: 470, y: 214, c: "magenta", b: "KB",         a: "the wall" },
  followup: { x: 664, y: 120, c: "amber",   b: "FOLLOW-UP",  a: "via Gateway" },
  ask:      { x: 712, y: 184, c: "blue",    b: "ASK",        a: "Nova · Gateway" },
  gateway:  { x: 380, y: 226, c: "amber",   b: "AI GATEWAY", a: "Vercel" },
  live2:    { x: 264, y: 16,  c: "violet",  b: "LIVE-AGENT", a: "Vercel edge" },
};
const ROLE = { violet: "#9d8cff", teal: "#37d9a8", amber: "#f0b24a", red: "#ff6b6b", blue: "#5b9dff", magenta: "#e08ce0" };
const EDGES = [
  ["me", "scout"], ["me", "briefer"], ["scout", "briefer"],
  ["briefer", "copilot"],
  ["copilot", "stt", { dash: 1 }],
  ["stt", "analyze"],
  ["analyze", "court"], ["analyze", "embed"], ["analyze", "kb"],
  ["court", "kb", { curve: 1 }], ["embed", "kb", { curve: 1 }],
  ["kb", "followup"], ["kb", "ask"],
  ["copilot", "live2", { dash: 1 }],
  ["briefer", "gateway", { curve: 1 }], ["ask", "gateway", { curve: 1 }], ["copilot", "gateway", { dash: 1 }],
];

// log line helper: [role, text]
const L = (role, t) => ({ role, t });

/* ───────────────────────── the frames ─────────────────────────
   Each frame = a full snapshot. The phone reads `screen` + its props;
   the engine reads `active` (lit nodes), `log` (new lines), and an
   optional `read` readout card. */

const FRAMES = [
  /* 0 ── PROFILE (You · PUT /me) ──────────────────────────── */
  { ph: "profile", phLabel: "set up · you", screen: "profile", stage: "idle",
    cta: "Hold to record", dur: 2200,
    active: [], log: [L("dim", "// first run — POST /users")] },
  { ph: "profile", phLabel: "set up · you", screen: "profile", stage: "done",
    cta: "Find someone to prep", dur: 2600,
    active: ["me"], log: [L("blue", "PUT /me  ·  role · company · goal · usageContext")],
    read: { c: "blue", k: "Profile → BuayaUsers", lines: [
      { mk: "🎙", cls: "info", t: "your voice → <b>who you are · what you sell · your goal</b>" },
      { mk: "·", t: "this profile is fed into Prep, Copilot & Follow-up prompts" }] } },

  /* 1 ── PREP · the form ─────────────────────────────────── */
  { ph: "prep", phLabel: "phase 1 · prep", screen: "prep", stage: "form",
    cta: "Research them", dur: 2800,
    active: ["me"], log: [L("dim", "intent template: “design partner”")],
    read: { c: "blue", k: "You type who you’re meeting", lines: [
      { mk: "⌨", cls: "info", t: "name + LinkedIn/company + <b>intent</b> — no attendee scrape" },
      { mk: "·", t: "more query context = far better Exa hits" }] } },

  /* PREP · searching (POST /prep → Scout/Exa) */
  { ph: "prep", phLabel: "phase 1 · prep", screen: "prep", stage: "searching", dur: 2600,
    active: ["me", "scout"],
    log: [L("violet", "POST /prep → Scout"), L("teal", 'exa.search "Marcus Lee · Tradewind · sales tooling"')],
    read: { c: "teal", k: "Scout fires Exa", lines: [
      { mk: "🔎", cls: "info", t: "one neural query: <b>name + company + intent</b>" },
      { mk: "·", t: "meaning, not keywords — Exa person search" }] } },

  /* PREP · disambiguation (Scout returns candidates → you resolve) */
  { ph: "prep", phLabel: "phase 1 · prep", screen: "prep", stage: "disambig",
    cta: "This is them", dur: 3400,
    active: ["scout"],
    log: [L("teal", "exa → 3 candidates · best-match scored"), L("dim", "awaiting POST /prep/{id}/resolve-person")],
    read: { c: "teal", k: "Many share a name", lines: [
      { mk: "◎", cls: "info", t: "Exa returns <b>3 people</b> — you tap the right one" },
      { mk: "·", t: "human-in-the-loop: identity never auto-guessed" }] } },

  /* PREP · briefing (resolve-person → Briefer/Opus → BuayaPrep) */
  { ph: "prep", phLabel: "phase 1 · prep", screen: "prep", stage: "briefing",
    cta: "Start the meeting", dur: 3600,
    active: ["scout", "briefer", "gateway"],
    log: [L("amber", "Briefer (Opus 4.6) → brief + 4-item checklist"), L("blue", "→ BuayaPrep session")],
    read: { c: "amber", k: "Briefer drafts the prep", lines: [
      { mk: "✍", cls: "warn", t: "Exa dossier + <b>your profile</b> → brief + YOUR ANGLE" },
      { mk: "·", t: "checklist is tied to your stated intent" }] } },

  /* 2 ── LIVE (WS copilot ticks) ─────────────────────────── */
  { ph: "live", phLabel: "phase 2 · live", screen: "live", rec: true,
    confirm: "Marcus Lee · Tradewind",
    transcript: 1, dir: null, sug: null, nudge: null, chk: [0, 0, 0, 0], dur: 2600,
    active: ["briefer", "copilot", "live2"],
    log: [L("violet", "WS bind(connectionId ↔ sessionId)"), L("teal", "copilot listening…")],
    read: { c: "violet", k: "Copilot binds", lines: [
      { mk: "🔌", cls: "vio", t: "WebSocket <b>bind</b> · this is <b>in-app</b>, not a push" },
      { mk: "·", t: "ticks ~every 4s with the recent transcript window" }] } },

  { ph: "live", phLabel: "phase 2 · live", screen: "live", rec: true,
    transcript: 2, dir: { now: "Their follow-up process" },
    sug: null, nudge: null,
    chk: ["“follow-up is a mess… half never get sent”", 0, 0, 0], dur: 3000,
    active: ["copilot", "live2"],
    log: [L("violet", "copilot ← recentWindow"), L("violet", "→ direction · checklistUpdates[0] ✓")],
    read: { c: "violet", k: "Tick → direction + auto-check", lines: [
      { mk: "🧭", cls: "vio", t: "<b>NOW TALKING ABOUT</b> surfaces from the window" },
      { mk: "☑", cls: "ok", t: "checklist item ticks itself — with the <b>quote</b>" }] } },

  { ph: "live", phLabel: "phase 2 · live", screen: "live", rec: true,
    transcript: 5, dir: { now: "Budget & sign-off", from: "their follow-up process" },
    sug: ["Ask who signs off over budget", "Is there room this quarter?"], nudge: null,
    chk: ["“follow-up is a mess… half never get sent”", "“anything over budget goes to our COO”", 0, 0], dur: 3200,
    active: ["copilot", "live2"],
    log: [L("violet", "directionChanged → “budget & sign-off”"), L("violet", "→ suggestions[2] · checklistUpdates[1] ✓")],
    read: { c: "violet", k: "Direction shifts", lines: [
      { mk: "↪", cls: "vio", t: "<b>shifted from</b> the prior topic — copilot tracks it" },
      { mk: "💬", cls: "info", t: "≤2 suggested questions, never a wall of text" }] } },

  { ph: "live", phLabel: "phase 2 · live", screen: "live", rec: true,
    transcript: 6, dir: { now: "Budget & sign-off", from: "their follow-up process" },
    sug: null, nudge: "You haven’t offered the pilot — he just said “next quarter.”",
    chk: ["“follow-up is a mess… half never get sent”", "“anything over budget goes to our COO”", "“next quarter”", 0], dur: 3400,
    cta: "End recording",
    active: ["copilot", "live2"],
    log: [L("violet", "nudge fired (8s) · checklistUpdates[2] ✓"), L("dim", "3 / 4 goals covered")],
    read: { c: "violet", k: "Nudge — one, timed", lines: [
      { mk: "⏱", cls: "warn", t: "an <b>8-second nudge</b> when you’re missing a goal" },
      { mk: "·", t: "the pilot offer (goal 4) is still open" }] } },

  /* 3 ── STOP → batch (WAV→S3→Transcribe→analyze) ────────── */
  { ph: "post", phLabel: "phase 3 · post", screen: "saving", dur: 3000,
    active: ["copilot", "stt"],
    log: [L("blue", "POST /events + WAV → S3 recordings/…"), L("teal", "Transcribe batch · diarize ≤4 speakers")],
    read: { c: "teal", k: "Saved to the knowledgebase", lines: [
      { mk: "⇪", cls: "info", t: "WAV → S3 → EventBridge → <b>Transcribe</b> (speaker labels)" },
      { mk: "·", t: "you covered <b>3 of 4</b> goals this conversation" }] } },

  { ph: "post", phLabel: "phase 3 · post", screen: "wall", stage: "card", dur: 3200,
    active: ["stt", "analyze", "embed", "kb"],
    log: [L("amber", "analyze.js → clean · summary · topics · claims · people"),
      L("blue", "Titan embed (512-dim) → upgrade BuayaEvents row")],
    read: { c: "amber", k: "Analyze upgrades the row", lines: [
      { mk: "⚙", cls: "warn", t: "one lambda, sequential: enrich → embed → <b>upgrade in place</b>" },
      { mk: "·", t: "now searchable on the shared Wall" }] } },

  /* VERDICT — the hero "checking" beat (courtroom, real confidence) */
  { ph: "post", phLabel: "phase 3 · post", screen: "wall", stage: "verdict", hero: true, dur: 4200,
    active: ["analyze", "court", "kb"],
    log: [L("red", "courtroom: openCase → evidence → verdict"),
      L("red", "verdict confidence 0.86 · gotchaLine attached")],
    read: { c: "red", cls: "bad", k: "⚖ Courtroom verdict", lines: [
      { mk: "§", cls: "vio", t: "<b>opens a case</b> on the claim, cites transcript evidence" },
      { mk: "✗", cls: "bad", t: "“definitely next quarter” ≠ a commitment — sign-off gated on COO" }] } },

  /* 4 ── FOLLOW-UP (POST /follow-up → draft, NOT sent) ────── */
  { ph: "post", phLabel: "phase 3 · post", screen: "followup",
    cta: "Ask the wall", dur: 4000,
    active: ["kb", "followup", "gateway"],
    log: [L("amber", "POST /follow-up (Opus) → subject · body · citations"),
      L("dim", "nothing sent — copy / mailto only")],
    read: { c: "amber", k: "Follow-up · DRAFT only", lines: [
      { mk: "✍", cls: "warn", t: "dossier + transcript → email, <b>every line cited</b>" },
      { mk: "·", t: "<b>nothing sends</b> — you Copy or Open in email" }] } },

  /* 5 ── ASK THE WALL (POST /ask → grounded RAG) ─────────── */
  { ph: "ask", phLabel: "phase 4 · the wall", screen: "ask",
    cta: "Replay", dur: 4400,
    active: ["kb", "ask", "gateway"],
    log: [L("blue", "POST /ask → retrieve (Titan kNN)"),
      L("blue", "Nova Pro → {claims[ts]} · grounding gate drops 1 uncited · sources")],
    read: { c: "blue", k: "Grounded ask over the team", lines: [
      { mk: "🔎", cls: "info", t: "retrieval → answer as cited claims → <b>grounding gate</b>" },
      { mk: "·", t: "uncited claims dropped · answered from <b>7 conversations</b>" }] } },
];

Object.assign(window, {
  ME, PREP, CHECKLIST, TRANSCRIPT, VERDICT, FOLLOWUP, ASK,
  GW, GH, NODES, ROLE, EDGES, FRAMES,
});
