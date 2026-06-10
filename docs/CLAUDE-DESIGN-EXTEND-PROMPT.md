# Claude Design prompt: extend the existing BUAYA screens

For Claude Design, working inside the existing project that already contains `BUAYA Screens.html`.
Paste everything inside the fence. It assumes the existing screens are visible to you in the project.

---

You are continuing an existing Claude Design project for an app called BUAYA. The project already contains some screens (see BUAYA Screens.html). I like the current visual style. Keep it exactly: the same colors, type, spacing, corner radii, and component look. Do not restyle or redesign the screens that already exist. Your job is to complete the full screen set and add all the required features and states in that same established style, so the result looks like one coherent product.

First, take inventory. List which of the screens and states below already exist in the project and which are missing or incomplete. Then build the missing screens and fill the gaps, reusing the existing components and style. When in doubt, copy the patterns already in BUAYA Screens.html rather than inventing new visual treatments.

## What BUAYA is (context, not styling)

BUAYA is conversation intelligence on two pillars driven by one engine:
1. Relationship memory / conference wingman: it researches the people you meet (public professional info via the Exa search API) and drafts a researched follow-up email.
2. Accountability: it catches contradictions across a team's recorded conversations.

Lifecycle: Prep, then Live, then Follow-up, then Memory. These screens are the human surface of that loop.

## Behavioral design principles (apply within the existing visual style)

- Mobile-first. It runs on a phone during a real conversation.
- Calm by default, speaks up only when it matters. The Live screen must be glanceable, big targets, minimal text, readable at arm's length and in a dim noisy room, one-thumb reach.
- Accountability, not accusation. When it surfaces a disagreement it shows the record; it never accuses.
- Consent-forward. Research is public professional info, framed as "a briefing on someone you are meeting." Recording is consented, with a clear always-visible "listening" indicator.

## Two levels of context

- Standing context: the Profile / "about me" screen. Who you are plus how and why you use BUAYA in general. Set once, edit anytime. Personalizes everything.
- Per-conversation context: the Prep screen. Who you are about to talk to plus your intent for this specific conversation.

## Required screens, features, and the exact data each one shows

For each screen, also produce its key states as separate frames or variants (do not just show the happy path).

### 1. Onboarding / Profile ("About me")
Fields (all optional, low friction, skippable): name, role, company, short bio, a free-text field labeled "How and why will you use BUAYA?" (the standing intent, for example "I am fundraising and networking at conferences"), default goals (chips), links.
States: first-run (empty and inviting), filled / editing, saved confirmation.
Feel: a 30 second setup, not a form wall; make clear it makes everything smarter; reachable later from settings.
Data it reads / writes: { userId, name, role, company, bio, usageContext, defaultGoals: string[], links: string[], notes }. usageContext is the "how and why" free-text field.

### 2. Conversation Prep
Inputs: person name, LinkedIn URL (optional), free "other context / hints", your intent for this conversation, optional template chips (networking, sales, recruiting, fundraising, interview).
States to show (this is a flow):
1. Input form.
2. Searching (a brief lookup state, about 1 to 3 seconds).
3. Disambiguation: when multiple people match, 2 to 5 candidate cards, each with distinguishing facts (name, title, company, location, a short snippet); tapping one selects that person. Design these cards carefully; this is the core disambiguation moment.
4. Briefing ready: a short briefing (a few sentences about the person plus the angle for this meeting) and an editable checklist of 3 to 7 items (add, edit, remove, reorder, toggle done).
5. Limited info: the sparse case where research returned little, shown gracefully ("limited public info") rather than faked.
Data shapes:
- Candidate: { id, title, company, location, url, snippet }  (id is the candidate URL).
- Dossier: { name, role, company, summary, recent: string[], talkingPoints: string[], sources: [{ title, url }] }. Show it as a clean person-brief card; show sources as tappable links (these are the Exa receipts).
- ChecklistItem: { id, text, status: 'open' | 'done', evidence? }.

### 3. Live Copilot panel (the hero screen)
Purpose: during the live conversation, glanceable guidance that reacts to where the talk is going.
Zones:
- A single "now to heading" line at the top (the current direction label).
- The checklist: items auto-check as they are covered; show a subtle check plus, on tap, the evidence quote that satisfied the item; the user can also manually toggle items.
- Suggestions: 1 to 3 short guiding questions, quietly updating.
- Nudge: a highlighted card that appears only when the conversation turns, and auto-dismisses after about 8 seconds or on tap. It is the only element allowed to grab attention, and gently.
States to show: idle / listening, steady (calm), nudge (the brief highlight), ended. Always show the "listening" recording indicator.
Per-tick data the panel renders: { checklistUpdates: [{ id, status, evidence }], direction, directionChanged: boolean, suggestions: string[1..3], nudge?: { text, reason } }.

### 4. Follow-up (after the conversation)
Elements: an editable email draft (subject plus body), a dossier / person card, source links (the Exa citations), and Send and Copy actions.
States: generating (researching), draft ready (editable), sent or copied.
Data: { emailDraft: string (subject plus body), dossier: Dossier, citations: [{ title, url }] }. The draft reads warm and specific: it references what was actually discussed, answers an open question with a sourced fact or link, and proposes a concrete next step.

### 5. The Wall (people you met / shared truth) [secondary]
A feed of "people you met" (dossier cards plus follow-up status), and a section of flagged team disagreements shown as the record (the two conflicting quotes side by side, with who said each), framed neutrally, never as an accusation. Can use a wider layout.

## Cross-cutting

- Every screen needs empty, loading, and error states in the existing style.
- The Live panel must read at a glance in a dim noisy room, one-thumb.
- Keep the recording-consent and "listening" indicator visible during Live.
- Include a small, unobtrusive honesty line: research uses public professional information only, recording is consented, and the guidance is AI-generated and may be imperfect.

## Mock data

Reuse any names or content already in the project. Otherwise use this worked example: the user is "Kuan," a solo founder, usageContext "networking and sponsor partnerships at a hackathon." The researched person is "Will Bryk, Co-Founder and CEO of Exa" (an AI search company; recent $250M Series C led by Andreessen Horowitz; serves thousands of companies and hundreds of thousands of developers). Intent: "Pitch BUAYA as a flagship Exa use case and explore an API-credit partnership." Give the dossier a 2 to 3 sentence summary, 2 to 3 recent items, 3 to 4 talking points, and 2 to 4 sources. Give a 5 item prep checklist. For disambiguation, include the real Will Bryk plus a few same-name decoys with different companies and locations. For Live, script a short sequence of ticks (a checklist item auto-checking, a heading change, suggestions updating, a nudge appearing then dismissing). For Follow-up, write a warm researched email draft with 2 to 3 citations.

## Before you finish, confirm

- Existing screens were kept in their current style; new screens match them.
- All five screens exist, plus the key states (including Prep disambiguation, the limited-info case, and the Live nudge).
- The data fields above are reflected in what each screen renders.
- The consent and honesty line is present.

Do not use em dashes or en dashes anywhere in the UI copy; use commas, periods, colons, or parentheses instead.
