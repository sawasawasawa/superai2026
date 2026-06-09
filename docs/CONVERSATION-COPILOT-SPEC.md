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
  profileSnapshot: UserProfile,  // copied from BuayaUsers at prep time so the live Copilot needs no users-table read
  briefing: string,
  checklist: ChecklistItem[]
}
ChecklistItem { id, text, status: 'open'|'done'|'skipped', evidence?: string }
```
Storage: `UserProfile` + `PrepSession` in DynamoDB (per-user partition); the Briefer reads the profile directly and injects it into its prompt. (A `space_id = me` KB view is deferred, not needed for the demo.) Per-user isolation; edit/delete on the profile.

## 3. Endpoints

```
GET  /me                                   -> UserProfile
PUT  /me { ...fields }                      -> UserProfile

POST /prep { userId, person?, intent, template? }   // userId from the request/auth
     -> { sessionId, briefing, checklist[], dossier }            // single strong match
     -> { sessionId, candidates: Candidate[] }                   // ambiguous -> user picks
POST /prep/{id}/resolve-person { candidateId }
     -> { dossier, briefing, checklist[] }
PATCH /prep/{id}/checklist { items[] }       -> checklist[]       // user edits

Live (over the existing API Gateway WebSocket):
  bind: client sends { action:'bind', sessionId } right after connect (the WS route
        selection key is `$request.body.action`); backend stores connectionId -> sessionId
        in the existing connections table, so each Copilot tick loads that PrepSession's
        briefing + checklist.
  in:   transcript segments (already streaming)
  out:  { checklistUpdates:[{id,status,evidence}], direction, directionChanged:boolean,
          suggestions:string[1..3], nudge?:{text,reason} }      // canonical wire format (matches §4)
```

## 4. The live Copilot algorithm (the heart)

- **Trigger:** on each finalized transcript segment, debounced **500ms** after the last segment, with a **min tick interval of ~2s** (coalesce rapid segments).
- **Context split:** the **stable** context, briefing + intent + "me" profile + dossier highlights (`summary` + `talkingPoints`), is **prompt-cached** for cheap, fast ticks. The **checklist** is small and mutable, so it is passed **fresh each tick** (NOT part of the cached prefix); edits via `PATCH /prep/{id}/checklist` therefore take effect on the next tick with no cache busting.
- **Model:** Claude **Haiku** on Bedrock for the per-tick loop; Sonnet only for the one-time briefing generation.
- **Output (canonical wire format, structured generateObject, matches §3):**
  `{ checklistUpdates:[{id,status,evidence}], direction, directionChanged:boolean, suggestions:string[1..3], nudge?:{text,reason} }`
- **Auto-check:** items flip to `done` with `evidence` = the quote that satisfied them (sent as `checklistUpdates`); user can override/edit.
- **Direction tracker:** `direction` (a short heading label) is emitted **every tick** so the UI shows a persistent "now → heading" line. `directionChanged:true` marks a shift; on a shift, drift from intent, or a clear opening, the tick also emits a **`nudge`** (the timely "speak up"). Steady state = quiet glanceable suggestions.
- **Latency target:** ~1-3s utterance→panel update. **Cost control:** Haiku + prompt cache + debounce; emit a `nudge` only when importance crosses a threshold (default heuristic: at most ~1 nudge / 30s, and only on a direction shift, a clear opening, or a checklist item still open past the conversation midpoint). Avoid nagging.
- **Push:** results go to the live panel over the existing WebSocket (see the bind step in §3).

## 5. Disambiguation flow (Scout)

1. LinkedIn URL given → Exa `/contents` on it + a light `/search` for recency → dossier. Done.
2. Else Exa `/search` (`category: people`/company, `type: fast`) with name + hints.
   - One **strong match** (a single high-confidence result, or top-1 with a clear gap over top-2) → auto-select, build dossier.
   - Multiple plausible → return `candidates[]` with distinguishing facts (title, company, location, link) → user picks → `resolve-person` → dossier.
3. Public professional info only; low confidence → say so rather than guess.

## 6. UX (live panel)

Recorder UI / phone. Three zones: a "now → heading" line (driven by `direction`), the auto-checking checklist (editable), and 1-3 live suggested questions. A `nudge` highlights when the conversation turns (on `directionChanged` / when `nudge` is present) and **auto-dismisses after ~8s, or on tap**. Non-intrusive by default.

## 7. Reuse vs new

- **Reuse:** Transcribe streaming, Claude on Bedrock (Haiku/Sonnet + prompt cache), Exa (Scout/Profiler), KB (prior context), API Gateway WebSocket push, Vercel UI, the follow-up agent downstream.
- **New:** `UserProfile` store + `/me`; the prep endpoints + disambiguation UI; the Briefer (briefing + checklist generator); the live Copilot loop + panel.

## 8. Acceptance criteria (demo-ready)

- Enter name (±LinkedIn) + intent → get a correct dossier (disambiguating when needed) + a briefing + a 3-7 item checklist I can edit.
- During a live conversation: checklist items auto-check with evidence; suggested questions update; when the topic turns, a timely nudge appears within a few seconds.
- A per-user "me" profile exists, is editable, and visibly shapes the briefing + suggestions.
- On session end, the `PrepSession` (transcript + final checklist) is handed to the existing follow-up agent + KB ingest, the `sessionId` is passed downstream.

## 9. Open / deferred / risks

- **Auto-enrich "me" from own conversations** → later.
- **Live reliability** is the main risk (all-in on live); mitigate with debounce + Haiku + prompt cache, and demo via a recorded conversation (live demos are banned on stage) while keeping the deployed path real for judges.
- **Consent/OSINT framing:** public professional info, presented as prep. Recording consented.
- **Latency under load** (multiple concurrent ticks) → cap tick rate; coalesce segments.
