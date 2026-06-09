# Conversation Copilot — Design Spec

Prepare for, and be guided through, a conversation. Completes BUAYA's lifecycle:
**Prep → Live → Follow-up → Memory/Accountability**, reusing the existing stack.

Status: design approved (brainstorm). This spec precedes the implementation plan.

---

## 1. Overview

Three new/reused agents plus a per-user profile:

- **Scout** (prep): find the person via Exa, smart disambiguation, return a structured **dossier**. (= the Profiler, task #26.)
- **Briefer** (prep): fuse `dossier + intent (+ template) + the "me" profile + prior KB context` → a **briefing** + an editable **checklist**.
- **Copilot** (live, the hero): a fast loop over the live transcript that auto-checks checklist items and surfaces direction-reactive guiding questions.
- **"Me" store**: a per-user profile (structured core + freeform notes) that personalizes all of the above and the follow-up.

Calm-by-default UX that speaks up the moment the conversation turns.

## 2. Data model (additions)

```
UserProfile {
  userId, name, role, company, bio,
  defaultGoals: string[], links: string[],
  notes: string,                 // freeform
  enrichedFacts: string[]        // later: auto-derived from own conversations
}

PrepSession {
  id, userId,
  person: { name?, linkedin?, hints? },
  intent: string, template?: 'networking'|'sales'|'recruiting'|'fundraising'|'interview',
  dossier: Dossier,              // reuse the Profiler Dossier schema
  briefing: string,
  checklist: ChecklistItem[]
}
ChecklistItem { id, text, status: 'open'|'done'|'skipped', evidence?: string }
```
Storage: `UserProfile` + `PrepSession` in DynamoDB (per-user partition). The "me" profile may also surface as `space_id = me` in the KB for retrieval. Per-user isolation; edit/delete on the profile.

## 3. Endpoints

```
GET  /me                                   -> UserProfile
PUT  /me { ...fields }                      -> UserProfile

POST /prep { person?, intent, template? }
     -> { sessionId, briefing, checklist[], dossier }            // single strong match
     -> { sessionId, candidates: Candidate[] }                   // ambiguous -> user picks
POST /prep/{id}/resolve-person { candidateId }
     -> { dossier, briefing, checklist[] }
PATCH /prep/{id}/checklist { items[] }       -> checklist[]       // user edits

Live (over the existing API Gateway WebSocket):
  in:  transcript segments (already streaming)
  out: { checklistUpdates: [{id,status,evidence}], direction, suggestions: string[1..3], nudge?: {text, reason} }
```

## 4. The live Copilot algorithm (the heart)

- **Trigger:** on each finalized transcript segment (≈ every 1-2s), debounced.
- **Context (prompt-cached, stable across the session):** briefing + checklist + intent + "me" profile + dossier highlights. Caching makes each tick cheap and low-latency.
- **Model:** Claude **Haiku** on Bedrock for the per-tick loop; Sonnet only for the one-time briefing generation.
- **Output (structured, generateObject):**
  `{ checkedItems[], direction: string, suggestedQuestions: string[1..3], nudge?: {text, reason} }`
- **Auto-check:** flip checklist items to `done` (with `evidence` = the quote that satisfied it); user can override/edit.
- **Direction tracker:** each tick labels where the conversation is heading. On a detected **shift** (or drift from intent / a clear opening), recompute immediately and emit a **highlighted `nudge`**. Steady state = quiet glanceable suggestions; nudges are the timely "speak up."
- **Latency target:** ~1-3s utterance→panel update. **Cost control:** Haiku + prompt cache + debounce; only emit a nudge when confidence/importance crosses a threshold (avoid nagging).
- **Push:** results go to the live panel over the existing WebSocket.

## 5. Disambiguation flow (Scout)

1. LinkedIn URL given → Exa `/contents` on it + a light `/search` for recency → dossier. Done.
2. Else Exa `/search` (`category: people`/company, `type: fast`) with name + hints.
   - One strong match → auto-select, build dossier.
   - Multiple plausible → return `candidates[]` with distinguishing facts (title, company, location, link) → user picks → `resolve-person` → dossier.
3. Public professional info only; low confidence → say so rather than guess.

## 6. UX (live panel)

Recorder UI / phone. Three zones: a "now → heading" line (direction), the auto-checking checklist (editable), and 1-3 live suggested questions. A `nudge` briefly highlights when the conversation turns. Non-intrusive by default.

## 7. Reuse vs new

- **Reuse:** Transcribe streaming, Claude on Bedrock (Haiku/Sonnet + prompt cache), Exa (Scout/Profiler), KB (prior context), API Gateway WebSocket push, Vercel UI, the follow-up agent downstream.
- **New:** `UserProfile` store + `/me`; the prep endpoints + disambiguation UI; the Briefer (briefing + checklist generator); the live Copilot loop + panel.

## 8. Acceptance criteria (demo-ready)

- Enter name (±LinkedIn) + intent → get a correct dossier (disambiguating when needed) + a briefing + a 3-7 item checklist I can edit.
- During a live conversation: checklist items auto-check with evidence; suggested questions update; when the topic turns, a timely nudge appears within a few seconds.
- A per-user "me" profile exists, is editable, and visibly shapes the briefing + suggestions.
- Flows into the existing follow-up email + KB ingest.

## 9. Open / deferred / risks

- **Auto-enrich "me" from own conversations** → later.
- **Live reliability** is the main risk (all-in on live); mitigate with debounce + Haiku + prompt cache, and demo via a recorded conversation (live demos are banned on stage) while keeping the deployed path real for judges.
- **Consent/OSINT framing:** public professional info, presented as prep. Recording consented.
- **Latency under load** (multiple concurrent ticks) → cap tick rate; coalesce segments.
