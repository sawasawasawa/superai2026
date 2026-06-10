# Claude design prompt: BUAYA Conversation Copilot screens

Paste everything inside the fence below into Claude (Artifacts works best). It is self-contained.

---

You are a senior product designer and front-end engineer. Build a single, self-contained, interactive prototype (one React file using Tailwind CSS; lucide-react icons are fine) for a mobile-first app called BUAYA. Use realistic inline MOCK data only. Do not call any backend. Make every screen and every state reachable through a small in-prototype switcher (a top bar with screen tabs plus a "state" dropdown), so a reviewer can click through everything. Render inside a phone-sized frame (about 390px wide) centered on the page; the "Wall" screen may expand to a desktop width.

## What BUAYA is

BUAYA is conversation intelligence built on two pillars driven by one engine:
1. Relationship memory / conference wingman: it researches the people you meet (public professional info via the Exa search API) and drafts a researched follow-up email.
2. Accountability: it catches contradictions across a team's recorded conversations.

The lifecycle is Prep, then Live, then Follow-up, then Memory. You are designing the human surface for that loop.

## Tone and aesthetic

- Mobile-first. This runs on a phone in someone's pocket during a real conversation.
- Calm by default, speaks up only when it matters. The Live screen must be glanceable so the user never takes their eyes off the human for long. Big targets, minimal text, high legibility at arm's length, one-thumb reach, readable in a dim noisy room.
- Accountability, not accusation. When it flags a disagreement, it shows the record; it never "accuses."
- Consent-forward. Research is public professional info, framed as "a briefing on someone you are meeting." Recording is consented and always shows a clear "listening" indicator.

Brand palette (inferred from the existing recorder; treat as the baseline, you may refine):
- Background: warm cream, approximately #F3E6D5.
- Primary action (record, confirm): teal, approximately #00786B.
- Secondary accent (links, status, secondary buttons): deep purple, approximately #4C1D95.
- Text: near-black slate, approximately #1F2430.
- Generous rounded corners (about 12 to 16px), soft borders, plenty of whitespace, a clean system font.

## Two levels of context (important to the design)

- Standing context: the Profile / "about me" screen. Who you are plus how and why you use BUAYA in general. Set once, edit anytime. Personalizes everything.
- Per-conversation context: the Prep screen. Who you are about to talk to plus your intent for this specific conversation.

## Screens to build (all five)

### 1. Onboarding / Profile ("About me")
Purpose: first-run capture plus always editable; the standing context.
Fields (all optional, low friction, skippable): name, role, company, short bio, a free-text field labeled "How and why will you use BUAYA?" (the standing intent, for example "I am fundraising and networking at conferences"), default goals (chips), links.
States: first-run (empty and inviting), filled / editing, saved confirmation.
Make it feel like a 30 second setup, not a form wall, and make clear this makes everything smarter. Reachable later from a settings entry.
Data contract:
- GET profile returns: { userId, name, role, company, bio, usageContext, defaultGoals: string[], links: string[], notes }
- Save sends: { userId, name, role, company, bio, usageContext, defaultGoals[], links[], notes }
- usageContext is the "how and why" free-text field.

### 2. Conversation Prep
Purpose: research a person and set intent, then get a briefing plus a checklist before a conversation.
Inputs: person name, LinkedIn URL (optional), free "other context / hints", your intent for this conversation, optional template chips (networking, sales, recruiting, fundraising, interview).
This is a flow with these states:
1. Input form.
2. Searching (a brief lookup spinner, about 1 to 3 seconds).
3. Disambiguation: when multiple people match, show 2 to 5 candidate cards, each showing distinguishing facts (name, title, company, location, a short snippet) so the user can tap the right one. Design these cards carefully; they are the core disambiguation moment. Tapping a card resolves the person.
4. Briefing ready: a short briefing (a few sentences about the person plus the angle for this meeting) and an editable checklist of 3 to 7 items (add, edit, remove, reorder, toggle done).
Data contracts:
- Start prep sends: { userId, person: { name, linkedin?, hints? }, intent, template? }
  - returns either { sessionId, dossier, briefing, checklist } for a single strong match,
  - or { sessionId, candidates: Candidate[] } when ambiguous.
- Candidate: { id, title, company, location, url, snippet }  (id is the candidate URL).
- Resolve a chosen candidate sends: { candidateId }  and returns { dossier, briefing, checklist }.
- Edit the checklist sends: { items: [{ id, text, status }] } and returns the checklist.
- Dossier shape: { name, role, company, summary, recent: string[], talkingPoints: string[], sources: [{ title, url }] }. Show the dossier as a clean "person brief" card and show sources as tappable links (these are the Exa receipts).
- ChecklistItem: { id, text, status: 'open' | 'done', evidence? }.

### 3. Live Copilot panel (this is the hero screen)
Purpose: during the live conversation, glanceable guidance that reacts to where the talk is going.
Three zones plus a nudge:
- "Now to heading" line: a single current direction label at the top.
- Checklist: items auto-check as they are covered; show a subtle check plus, on tap or hover, the evidence quote that satisfied the item; the user can also manually toggle items.
- Suggestions: 1 to 3 short guiding questions, quietly updating.
- Nudge: a highlighted card that appears only when the conversation turns; it auto-dismisses after about 8 seconds or on tap. The nudge is the only element allowed to grab attention, and gently.
States: idle / listening, steady (calm), nudge (a brief highlight), ended. Always show a clear "listening" recording indicator.
Live data (over a WebSocket, mock it in the prototype):
- On connect the client sends { action: 'bind', sessionId }.
- Each tick the client sends { action: 'copilot', recentWindow } (the rolling transcript text).
- Each tick the server returns { checklistUpdates: [{ id, status, evidence }], direction, directionChanged: boolean, suggestions: string[1..3], nudge?: { text, reason } }.
In the prototype, simulate ticks on a timer so the reviewer can watch a checklist item auto-check, the heading change, suggestions update, and a nudge appear then auto-dismiss.

### 4. Follow-up (after the conversation)
Purpose: a researched follow-up email plus a dossier recap.
Elements: an editable email draft (subject plus body), a dossier / person card, source links (the Exa citations), and Send and Copy actions.
States: generating (researching), draft ready (editable), sent or copied.
Data contract: the follow-up returns { emailDraft: string (subject plus body), dossier: Dossier, citations: [{ title, url }] }. The draft should read as warm and specific: it references what was actually discussed, answers an open question with a sourced fact or link, and proposes a concrete next step.

### 5. The Wall (people you met / shared truth) [secondary, lower priority]
Purpose: the overview and shareable surface. A feed of "people you met" (dossier cards plus follow-up status), and for the accountability pillar, a section of flagged team disagreements shown as the record (who said what, with the two conflicting quotes side by side), framed neutrally, never as an accusation. Works on a wider desktop layout too.

## Cross-cutting requirements

- Every screen needs empty, loading, and error states. Exa and the model can be slow or return little, so design the "limited info" case gracefully (the dossier may legitimately be sparse; show "limited public info" rather than fake detail).
- Accessibility: the Live panel must be readable at a glance, in a dim noisy room, one-thumb.
- Show recording consent and a clear listening indicator during Live.
- Include a small, honest footer or "about" note that states: research uses public professional information only, recording is consented, and the guidance is AI-generated and may be imperfect. This honesty line is part of the product, keep it visible but unobtrusive.

## Mock data to use

Use this worked example so the prototype feels real: the user is "Kuan," a solo founder, usageContext "networking and sponsor partnerships at a hackathon." The person being researched is "Will Bryk, Co-Founder and CEO of Exa" (an AI search company; recent $250M Series C led by Andreessen Horowitz; serves thousands of companies and hundreds of thousands of developers). Intent: "Pitch BUAYA as a flagship Exa use case and explore an API-credit partnership." Provide a dossier with a 2 to 3 sentence summary, 2 to 3 recent items, 3 to 4 talking points, and 2 to 4 sources with titles and URLs. Provide a 5 item prep checklist. For Prep disambiguation, include 3 to 5 candidate cards (the real Will Bryk plus a few same-name decoys with different companies and locations). For Live, script a short sequence of ticks. For Follow-up, write a warm researched email draft with 2 to 3 citations.

## Deliverable checklist (confirm all before finishing)

- One self-contained React file, Tailwind styled, no backend calls, inline mock data.
- An in-prototype switcher for all five screens and a way to reach every state (including disambiguation, the sparse-dossier case, the Live nudge, and error states).
- Mobile frame about 390px; the Wall may go wider.
- The exact data shapes above reflected in the mock objects and the rendered fields.
- The brand palette and the calm-glanceable, consent-forward tone applied throughout.
- The honesty / consent line present.

Do not use em dashes or en dashes anywhere in the UI copy; use commas, periods, colons, or parentheses instead.
