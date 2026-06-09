# BUAYA — UI Design Handoff

For the design session. The backend (profile, prep, live Copilot) is built; this maps every screen to what data it has and how it should feel. Specs: `docs/CONVERSATION-COPILOT-SPEC.md`, `docs/HERO-SLICE-SPEC.md`, `docs/BUAYA-PRD.md`.

## Product in one line
Conversation intelligence on two pillars, one engine: **(1) relationship memory / conference wingman** (it researches the people you meet via Exa and drafts researched follow-ups) and **(2) accountability** (it catches contradictions across a team). Lifecycle: **Prep → Live → Follow-up → Memory.**

## Tone / aesthetic intent
- **Mobile-first.** This runs on a phone in your pocket during real conversations.
- **Calm by default, speaks up when it matters.** The live screen must be *glanceable*, never pull your eyes off the human. A nudge appears only when the conversation turns.
- **Accountability, not accusation.** When it flags a disagreement, it shows the record, it does not "accuse."
- **Consent-forward.** Research is public professional info, framed as "a briefing on someone you're meeting." Recording is consented. Make that legible, not creepy.

## Two levels of context (important)
- **Standing context** — the Profile/"about me" screen (below). Who you are + **how & why you use BUAYA in general.** Set once, edit anytime. Personalizes everything.
- **Per-conversation context** — the Prep screen. Who you're about to talk to + your intent for *this* conversation.

---

## Screens to design

### 1. Onboarding / Profile ("About me")
**Purpose:** first-run capture + always editable. The standing context.
**Fields** (all optional, low-friction, skippable): name, role, company, short bio, **"How & why will you use BUAYA?"** (free text, the standing intent, e.g. "I'm fundraising and networking at conferences"), default goals (chips), links.
**States:** first-run (empty, inviting) · filled/edit · saved confirmation.
**Data:** `GET /me?userId=` → profile; `PUT /me { userId, name, role, company, bio, usageContext, defaultGoals[], links[], notes }`. (`usageContext` = the how/why field.)
**UX:** must feel like a 30-second setup, not a form wall. Clear that this makes everything smarter. Editable from a settings entry later.

### 2. Conversation Prep
**Purpose:** research a person + set intent → get a briefing + checklist before a conversation.
**Inputs:** person name, LinkedIn URL (optional), free "other context", **your intent for this conversation**, optional **template** chips (networking / sales / recruiting / fundraising / interview).
**States (this is a flow):**
1. *Input* form.
2. *Searching* (Exa lookup spinner, ~1-3s).
3. **Disambiguation** — if multiple matches: 2-5 **candidate cards** showing distinguishing facts (name, title, company, location, a snippet) → user taps the right one. (Design these cards carefully, they're the disambiguation UX.)
4. *Briefing ready* — a short **briefing** (a few sentences about the person + talking points) and an **editable checklist** (3-7 items; add / edit / remove / reorder).
**Data:** `POST /prep { userId, person{name,linkedin?,hints?}, intent, template? }` → either `{ sessionId, dossier, briefing, checklist }` or `{ sessionId, candidates[] }`. `POST /prep/{id}/resolve-person { candidateId }` (candidateId = the chosen candidate's URL). `PATCH /prep/{id}/checklist { items }` for edits. Keep `sessionId`, the live screen needs it.
**Dossier card shape:** `{ name, role, company, summary, recent[], talkingPoints[], sources[{title,url}] }` — design a clean "person brief" card; show sources as links (the Exa receipts).

### 3. Live Copilot panel (the hero)
**Purpose:** during the conversation, glanceable guidance.
**Three zones:**
- **"Now → heading"** line — the current `direction` label.
- **Checklist** — items auto-check as covered (show a subtle check + the `evidence` quote on tap/hover); user can manually toggle.
- **Suggestions** — 1-3 live guiding questions, quietly updating.
- **Nudge** — a highlighted card that appears only when the conversation turns (`directionChanged` / `nudge` present); **auto-dismisses after ~8s or on tap.**
**States:** idle/listening · steady (calm) · nudge (a brief highlight) · ended.
**Data (WebSocket):** client connects, sends `{ action:'bind', sessionId }`; then per tick sends `{ action:'copilot', recentWindow }`; receives `{ checklistUpdates:[{id,status,evidence}], direction, directionChanged, suggestions:[..3], nudge?:{text,reason} }`.
**UX (critical):** designed to be glanced at, not read. Big targets, minimal text, high legibility at arm's length, one-thumb. A nudge is the only thing that should grab attention, and gently.

### 4. Follow-up (after the conversation)
**Purpose:** a researched follow-up email + a dossier recap.
**Elements:** editable email draft (subject + body), a dossier/person card, **source links** (Exa citations), Send / Copy.
**States:** generating (researching via Exa) · draft ready (editable) · sent/copied.
**Data:** the follow-up agent (see `HERO-SLICE-SPEC.md`): `→ { emailDraft, dossier, citations[] }`.

### 5. The wall (people-you-met / shared-truth) — secondary
**Purpose:** the viral / overview surface. A feed of "people you met" (dossier cards + follow-up status) and, for the accountability pillar, flagged team disagreements. Lower priority than 1-4.

---

## Cross-cutting
- **Every screen needs empty / loading / error states.** Exa and the model can be slow or return little, design "limited info" gracefully (the dossier may legitimately be sparse).
- **Mobile-first, but the wall + prep also work on desktop** (the demo wall is on a big screen).
- **Accessibility:** the live panel must be readable in a glance, in a noisy, dim conference room.
- **Recording consent + a clear "listening" indicator** during live.

## Open question for the designer to resolve
- Is the live Copilot a full screen, a slide-over panel, or a persistent strip above the live transcript? (Recommend: a calm panel that coexists with the transcript; the designer should explore.)
