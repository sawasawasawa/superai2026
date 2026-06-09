# Conversation Copilot Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a before/during conversation copilot to BUAYA: research a person (Exa, with disambiguation), generate an editable briefing + checklist, and run a live transcript-driven copilot that auto-checks items and surfaces direction-reactive guiding questions, plus a per-user "me" profile.

**Architecture:** New plain-JS Lambdas in `infra/lambda/` wired in `infra/lib/buaya-stack.ts`, mirroring the existing handler/table/route patterns. HTTP API for prep + profile; the existing WebSocket API gains `bind` + `copilot` actions for the live loop; reuses Bedrock (Claude Haiku), Exa (Secrets), the `BuayaUsers`/`BuayaEvents`/`Connections` tables, and `push.js`-style `ApiGatewayManagementApi` delivery.

**Tech Stack:** AWS CDK (TS), Node 20 Lambdas (AWS SDK v3 from runtime, global `fetch`), DynamoDB DocumentClient, Amazon Bedrock Converse, Exa REST, API Gateway HTTP + WebSocket, Vercel `web/src/main.js`.

**Spec:** `docs/CONVERSATION-COPILOT-SPEC.md` (approved + reviewed). Reuses the Profiler (#26) for Scout and flows into the follow-up agent (#20).

**Conventions to mirror (read these first):** `infra/lambda/ws-connect.js` (DocumentClient + Connections table), `infra/lambda/push.js` (ApiGatewayManagementApi delivery), `infra/lambda/create-user.js` + `list-events.js` (HTTP CRUD shape), `infra/lambda/clean-transcript.js` (Bedrock Converse call + `MODEL_ID` env), and `infra/lib/buaya-stack.ts` (`makeFn`, `httpApi.addRoutes`, `bedrockInvoke`, secret grants). Model id default: `us.anthropic.claude-3-5-haiku-20241022-v1:0` (fallback `us.amazon.nova-lite-v1:0` if Claude access is still provisioning in the account).

---

## File structure

| File | Responsibility |
|---|---|
| `infra/lambda/me-get.js` (create) | GET the per-user profile from `BuayaUsers` |
| `infra/lambda/me-put.js` (create) | Upsert profile fields on `BuayaUsers` |
| `infra/lambda/scout.js` (create) | Exa person discovery + disambiguation -> dossier or candidates |
| `infra/lambda/briefer.js` (create) | Bedrock: fuse dossier + intent + profile + prior events -> briefing + checklist |
| `infra/lambda/prep.js` (create) | Orchestrate POST /prep + /prep/{id}/resolve-person; persist PrepSession |
| `infra/lambda/copilot.js` (create) | Live tick: load session + transcript window -> Bedrock -> push update |
| `infra/lambda/ws-bind.js` (create) | WS `bind` action: store connectionId -> sessionId |
| `infra/lib/buaya-stack.ts` (modify) | New table `BuayaPrep`; profile fields on `BuayaUsers`; new Lambdas; HTTP routes; WS `bind`/`copilot` routes; Bedrock + Exa grants; CALLBACK_URL + grantManageConnections for copilot |
| `web/src/main.js` (modify) | Prep wizard (person/intent form, candidate cards, briefing+checklist) + live panel (direction, checklist auto-check, suggestions, nudge) |

Contracts are in the spec (§3/§4). Canonical live wire format: `{ checklistUpdates:[{id,status,evidence}], direction, directionChanged, suggestions[], nudge? }`.

---

## Chunk 1: "Me" profile store

`BuayaUsers` already exists (PK `userId`). We store profile fields on the same row.

### Task 1.1: PUT /me handler
**Files:** Create `infra/lambda/me-put.js`; Modify `infra/lib/buaya-stack.ts`.
- [ ] Create `me-put.js` (mirror `create-user.js`): parse `{ userId, name, role, company, bio, defaultGoals, links, notes }` from the body, `UpdateCommand` on `USERS_TABLE` setting the provided fields, return the updated item.
- [ ] In `buaya-stack.ts`: `const mePutFn = makeFn('MePutFn','me-put',{USERS_TABLE: usersTable.tableName}); usersTable.grantWriteData(mePutFn);` then `httpApi.addRoutes({ path:'/me', methods:[HttpMethod.PUT], integration: new HttpLambdaIntegration('MePutInt', mePutFn) });`
- [ ] Verify (after `cdk deploy`): `curl -X PUT $HTTP/me -d '{"userId":"u1","role":"founder","bio":"..."}'` returns the row.
- [ ] Commit: `feat(copilot): PUT /me profile upsert`

### Task 1.2: GET /me handler
**Files:** Create `infra/lambda/me-get.js`; Modify stack.
- [ ] Create `me-get.js` (mirror `list-events.js`): read `userId` from query, `GetCommand` on `USERS_TABLE`, return the profile (or `{}` if none).
- [ ] Stack: `makeFn('MeGetFn','me-get',{USERS_TABLE:usersTable.tableName})`, `usersTable.grantReadData`, route `GET /me`.
- [ ] Verify: `curl "$HTTP/me?userId=u1"` returns the profile written in 1.1.
- [ ] Commit: `feat(copilot): GET /me profile`

---

## Chunk 2: Scout (Exa person discovery + disambiguation)

Reuses the Exa secret already wired for the prosecutor. Node 20 has global `fetch`.

### Task 2.1: Exa client helper + Scout handler
**Files:** Create `infra/lambda/scout.js`; Modify stack.
- [ ] In `scout.js`: read the Exa key from Secrets (`@aws-sdk/client-secrets-manager`, `EXA_SECRET_ARN`), cache it across invocations.
- [ ] Implement discovery:
  - If `person.linkedin` given: `POST https://api.exa.ai/contents` `{ urls:[linkedin], text:true, summary:true }` (+ a light `/search` for recency) -> build dossier.
  - Else `POST https://api.exa.ai/search` `{ query: name + hints, category:'people'|'company', type:'fast', numResults:5, contents:{summary:true,highlights:true} }`.
    - One strong match (single high-confidence, or top-1 with clear gap) -> auto-select -> dossier.
    - Multiple -> return `{ candidates:[{id,title,company,location,url,snippet}] }`.
- [ ] Dossier shape (reuse Profiler #26): `{ name, role, company, summary, recent[], talkingPoints[], sources[] }`. Public professional info only; low confidence -> `summary:'limited public info'`.
- [ ] Stack: `makeFn('ScoutFn','scout',{EXA_SECRET_ARN: exaSecret.secretArn},{timeout: cdk.Duration.seconds(30)}); exaSecret.grantRead(scoutFn);` (no HTTP route yet; called by `prep.js`).
- [ ] Verify: temporary `aws lambda invoke` with a known name (e.g. a public figure) returns a plausible dossier; with an ambiguous name returns candidates.
- [ ] Commit: `feat(copilot): Scout - Exa person discovery + disambiguation`

---

## Chunk 3: Briefer + Prep orchestration

### Task 3.1: BuayaPrep table + Briefer
**Files:** Create `infra/lambda/briefer.js`; Modify stack.
- [ ] Stack: add `const prepTable = new dynamodb.Table(this,'BuayaPrep',{ partitionKey:{ name:'id', type: dynamodb.AttributeType.STRING }, billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, removalPolicy: cdk.RemovalPolicy.DESTROY });` (use the same fully-qualified idioms as the rest of the stack).
- [ ] `briefer.js` (mirror `clean-transcript.js` for the Bedrock Converse call, `MODEL_ID` env): input `{ dossier, intent, template?, profile, priorEvents? }`; prompt Claude to return STRICT JSON `{ briefing: string, checklist: [{id,text,status:'open'}] }` (3-7 items, tailored to intent/template). Parse defensively.
- [ ] Stack: `makeFn('BrieferFn','briefer',{ MODEL_ID:'us.anthropic.claude-sonnet-4-20250514-v1:0' }); brieferFn.addToRolePolicy(bedrockInvoke);` (spec §4: **Sonnet** for the one-time briefing. If Sonnet access is not yet granted in the temp account, fall back to `us.anthropic.claude-3-5-haiku-20241022-v1:0`, then `us.amazon.nova-lite-v1:0`.)
- [ ] Verify: `aws lambda invoke` with a sample dossier+intent returns a briefing + 3-7 checklist items.
- [ ] Commit: `feat(copilot): Briefer + BuayaPrep table`

### Task 3.2: Prep orchestration endpoints
**Files:** Create `infra/lambda/prep.js`; Modify stack.
- [ ] `prep.js`:
  - `POST /prep { userId, person?, intent, template? }` (userId from the request/auth): read the user's profile from `BuayaUsers` and **snapshot it into the PrepSession** (so the live Copilot reads the profile from the session, not `BuayaUsers`, at tick time, no extra grant on the hot path). Invoke Scout (prefer a shared `infra/lambda/scout-core.js` module imported by both `prep.js` and `scout.js` to avoid Lambda-chaining cold-start; `@aws-sdk/client-lambda` `InvokeCommand` is the fallback). Persist the profile snapshot onto the PrepSession (`profileSnapshot`). If candidates -> persist a partial PrepSession (status `needs-person`) and return `{ sessionId, candidates }`. Else invoke Briefer, persist full PrepSession (with the profile snapshot), return `{ sessionId, dossier, briefing, checklist }`.
  - `POST /prep/{id}/resolve-person { candidateId }`: enrich the chosen candidate (Scout), invoke Briefer, update the PrepSession, return `{ dossier, briefing, checklist }`.
  - `PATCH /prep/{id}/checklist { items }`: overwrite the checklist on the PrepSession (user edits).
- [ ] Stack: `makeFn('PrepFn','prep',{ PREP_TABLE: prepTable.tableName, USERS_TABLE: usersTable.tableName, SCOUT_FN: scoutFn.functionName, BRIEFER_FN: brieferFn.functionName },{timeout: cdk.Duration.seconds(60)})`; `prepTable.grantReadWriteData(prepFn); usersTable.grantReadData(prepFn); scoutFn.grantInvoke(prepFn); brieferFn.grantInvoke(prepFn);` routes: `POST /prep`, `POST /prep/{id}/resolve-person`, `PATCH /prep/{id}/checklist`.
- [ ] Verify: `curl -X POST $HTTP/prep -d '{"userId":"u1","person":{"name":"<ambiguous>"},"intent":"..."}'` -> candidates; resolve -> briefing+checklist; a clear name -> briefing+checklist directly.
- [ ] Commit: `feat(copilot): prep orchestration (scout+briefer) + checklist edit`

---

## Chunk 4: Live Copilot (the hero)

The existing WS default route -> `ingestFn` (courtroom) stays. We add two actions: `bind` and `copilot`.

### Task 4.1: WS bind (connection -> session)
**Files:** Create `infra/lambda/ws-bind.js`; Modify stack.
- [ ] `ws-bind.js` (mirror `ws-connect.js`): on `{action:'bind', sessionId}`, `UpdateCommand` the `Connections` row for `connectionId` to set `sessionId`.
- [ ] Stack: `makeFn('WsBindFn','ws-bind',{TABLE_NAME:connections.tableName}); connections.grantWriteData(wsBindFn); wsApi.addRoute('bind',{ integration:new WebSocketLambdaIntegration('BindInt', wsBindFn) });`
- [ ] Verify (`wscat`): connect, send `{"action":"bind","sessionId":"<id>"}`, confirm the Connections row gains `sessionId`.
- [ ] Commit: `feat(copilot): WS bind connection to prep session`

### Task 4.2: Copilot tick
**Files:** Create `infra/lambda/copilot.js`; Modify stack.
- [ ] `copilot.js`:
  - On `{action:'copilot', recentWindow}` (the rolling transcript buffer is the only input; no separate `segment` field): read `connectionId`; `GetCommand` Connections -> `sessionId`; `GetCommand` `BuayaPrep` -> briefing + checklist + intent + the **profile snapshot** + dossier highlights (all stored on the PrepSession at prep time, so no `BuayaUsers` read on the hot path).
  - Build the Bedrock Converse prompt: STABLE context (briefing/intent/profile/dossier `summary`+`talkingPoints`) + the **fresh checklist** + the recent transcript window. Ask for STRICT JSON: `{ checklistUpdates:[{id,status,evidence}], direction, directionChanged, suggestions:[..1-3], nudge?:{text,reason} }`. Use Haiku.
  - Nudge heuristic per spec: at most ~1/30s; only on shift / opening / item open past midpoint.
  - Push the result to the client via `ApiGatewayManagementApi` (mirror `push.js`, `CALLBACK_URL`).
- [ ] Stack: `makeFn('CopilotFn','copilot',{ PREP_TABLE:prepTable.tableName, TABLE_NAME:connections.tableName, MODEL_ID:'us.anthropic.claude-3-5-haiku-20241022-v1:0' }); copilotFn.addToRolePolicy(bedrockInvoke); prepTable.grantReadData(copilotFn); connections.grantReadData(copilotFn);` add `CALLBACK_URL` (same pattern as `pushFn`, after the stage exists) and `wsApi.grantManageConnections(copilotFn);` route: `wsApi.addRoute('copilot',{ integration:new WebSocketLambdaIntegration('CopilotInt', copilotFn) });`
- [ ] Verify (`wscat`): bind a real `sessionId`, send `{"action":"copilot","recentWindow":"...I was hoping to learn about your fund..."}`, receive a pushed message with `direction`, `suggestions`, and (when an item is covered) a `checklistUpdates` entry; force a topic change and confirm `directionChanged:true` + a `nudge`.
- [ ] Commit: `feat(copilot): live copilot tick (auto-check + direction-reactive nudges)`

### Task 4.3: Debounce + min tick (client-side trigger)
- [ ] In `web/src/main.js` (or the copilot caller): send a `copilot` action debounced 500ms after a finalized segment, min ~2s between ticks. (Server stays stateless per tick.)
- [ ] Verify: rapid segments coalesce into <=1 tick / 2s.
- [ ] Commit: `feat(copilot): debounce live ticks`

---

## Chunk 5: Web UI (prep wizard + live panel)

**Files:** Modify `web/src/main.js` (follow its existing fetch/render patterns; `BUAYA_CREDS`/config + the HTTP base + WS already exist there).

### Task 5.1: "Me" profile screen
- [ ] Add a small profile form (name/role/company/bio/goals/links/notes) -> `PUT /me`; load via `GET /me`.
- [ ] Verify: edit + reload persists.
- [ ] Commit: `feat(web): me profile screen`

### Task 5.2: Prep wizard
- [ ] Form: person name + optional LinkedIn + freeform intent + optional template select. Submit -> `POST /prep`.
- [ ] If `candidates` returned: render candidate cards (title/company/location); on pick -> `POST /prep/{id}/resolve-person`.
- [ ] Render the briefing + an editable checklist (add/remove/edit items) -> `PATCH /prep/{id}/checklist`. Keep the `sessionId`.
- [ ] Verify: end-to-end prep produces a briefing + editable checklist.
- [ ] Commit: `feat(web): prep wizard with disambiguation + editable checklist`

### Task 5.3: Live panel
- [ ] On "Start conversation": open the WS (reuse existing), send `{action:'bind', sessionId}`; stream transcript segments and send debounced `{action:'copilot', recentWindow}`.
- [ ] Render three zones: a "now -> heading" line (`direction`); the checklist auto-checking (apply `checklistUpdates`, show `evidence` on hover, allow manual toggle); 1-3 live `suggestions`. On `nudge` (or `directionChanged`), flash a highlighted card that auto-dismisses after ~8s or on tap.
- [ ] On "End": hand the `sessionId` to the existing follow-up path (#20).
- [ ] Verify: a rehearsed conversation auto-checks items and shows a timely nudge within a few seconds of a topic turn.
- [ ] Commit: `feat(web): live copilot panel`

---

## Build order & track split

1. Chunk 1 (me store) and Chunk 2 (Scout) are independent, do in parallel.
2. Chunk 3 (Briefer+Prep) depends on Scout.
3. Chunk 4 (live Copilot) depends on a PrepSession existing (Chunk 3) + the Connections table (exists).
4. Chunk 5 (web) tracks each backend chunk; App can stub responses against the spec contracts until Infra lands.

**Infra (Mateusz):** Chunks 1-4 (handlers + stack). **App (Kuan):** Chunk 5 (+ the debounce in 4.3). Lock the §3 HTTP contracts + the live wire format first so both sides build in parallel.

## Risks / notes
- Bedrock model access: if Claude Haiku is still provisioning in the temp account, fall back to `us.amazon.nova-lite-v1:0` (already used by `summarize-backfill`).
- Live reliability is the main risk (all-in on live): debounce + Haiku + strict-JSON parsing with a safe fallback (skip a tick rather than crash). Demo on a rehearsed conversation (live demos are banned on stage); keep the deployed path real for judges.
- Prompt caching: implement the stable-context/fresh-checklist split (spec §4); if the SDK Converse cache hook isn't wired in time, it still works (just costs a bit more) - do not block on it.
- `web/src/main.js` (~560 lines today) gains the prep wizard + live panel + profile screen (~+300-500 lines). Fine for the hackathon single-file approach; if it gets unwieldy during Chunk 5, spend ~15 min extracting the prep wizard and live panel into separate inline `<script>` modules or HTML sections rather than fighting a 1000-line file. Optional: a `userId` GSI on `BuayaPrep` is not needed for the demo (no list-by-user endpoint); add later only if the follow-up path needs it.
