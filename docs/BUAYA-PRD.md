# BUAYA — Team PRD & State

Working codename: **BUAYA** (the crocodile mascot is a placeholder; the voice persona is TBD, pick any character). Event: **NEXT Hackathon 2026**, Marina Bay Sands, Singapore, June 9-11 (36h). This doc is the single source of truth for what we're building and why.

---

## 1. TL;DR

BUAYA is **conversation intelligence on two co-equal pillars**, one substrate, one agent team:

- **Pillar 1 — Relationship memory / conference wingman:** it remembers every conversation and everyone you meet, runs **Exa OSINT** on the people you talk to, and drafts a **personalized, researched follow-up email**. (Useful, Exa-heavy, demoable on the judges themselves at the venue.)
- **Pillar 2 — Accountability / keeps everyone honest:** the multi-agent **courtroom** catches contradictions, in your own words (Personal mode) or across your team's (Team mode). (The agentic-depth showpiece and the viral hook.)

One pitch: *"BUAYA remembers everything you say and everyone you meet, then it briefs you, follows up for you, and keeps the whole team honest."* The contradiction catch is the wow; the agents are what get scored.

Theme of the hackathon is **"build anything, but make it agentic"**, judging is purely agentic depth. So our north star: **the orchestration is the grade; the persona/gag is the wrapper.**

---

## 2. What we're building

- **Two equal modes, one engine:**
  - **Personal:** check a new claim against *your own* past claims.
  - **Team:** pool claims in a shared `space` and check *across people*, catching when the group's stories don't line up.
- **Tone: accountability.** The system *flags a disagreement and shows the record*, it does not "accuse." (Serious product framing; the playful snitch tone is optional.)
- **Capture:**
  - **Native iPhone app = the real always-on capture** (iOS restricts background mic in a browser, so a PWA only works in the foreground / for a quick demo).
  - **Pendant = a Product-track design deliverable** (form factor + concept + render, optional non-functional prop). Working firmware is a stretch only.
  - **Each member records on their own app**, so attribution is free (no room-mic diarization needed).
  - **Diarization** (Transcribe `ShowSpeakerLabel`) separates the owner (`spk_0`, the device account) from others (`spk_1/2…`); the user tags "who was I with" to bind `spk_N` to a person. Best for 2-5 speakers; labels are anonymous and per-session.

---

## 3. Hackathon context & strategy

| Item | Detail |
|---|---|
| Theme | "Build anything, but make it agentic." Judging = agentic depth only. |
| Judging dims | 1 Agent overview, 2 Autonomy/decision-making, 3 Actions/tool-use, 4 Orchestration, 5 Human-in-the-loop, 6 Failure handling, 7 Demo/presentation. Mandatory **Agentic Architecture Disclosure** answering dims 1-6 in the submission. |
| Deadline | Submit by **11:59pm, 10 June** (GitHub public repo + live URL + .ppt/.keynote). |
| Stage rules | Top 5 demo to 10,000 people on the WEKA stage. **Live demos PROHIBITED**, embed a screen recording in the slides. Slides lock at submission. |
| Top 5 requirement | Real, deployed, working app on **AWS + Vercel**. |
| Prizes stack | One project can sweep Top 5 + Best use of Exa + Best use of Stripe. |

**Sponsors:**
- **AWS** (title): the credits + the whole backend spine. Deploy here.
- **Vercel** (track): frontend deploy + v0 + AI Gateway ($1.5k v0 credits).
- **Exa** (track): Best use of Exa, $100 credits. **We are going big on Exa.**
- **Stripe** (payment): optional "lie-tax", not building now (skipping forgoes that prize).
- **Razer** (hardware): gift bags to Top 5 only, no prize track. The pendant is a design story, not a build.

**Strategy:** lead the pitch with the orchestration (what scores), land on the persona + the wall (what the room remembers). Don't let the gag bury the architecture.

---

## 4. The agentic architecture (the courtroom)

A multi-agent system over a **shared memory blackboard**. Two coupled loops on one substrate (a fast detector loop + a slower consolidation loop).

One agent team over the shared memory blackboard serves both pillars:

| Agent | Pillar | Decides (autonomy) | Tools |
|---|---|---|---|
| **Listener** | both | what's a meaningful utterance/claim; who said it | Transcribe + diarization → claims into KB |
| **Profiler** | 1 wingman | who is this person; what matters about them | **Exa OSINT** (people/company/news/papers) → dossier |
| **Researcher** | 1 wingman | which topics/claims from the chat to look up | **Exa** `/answer` + livecrawl |
| **Scribe** | 1 wingman | what the follow-up email should say | compose (Claude) + citations |
| **Checker** (Watcher/Prosecutor/Judge) | 2 honest | what's worth prosecuting; is it false; verdict + tone | memory recall + **Exa** fact-check + Claude |
| **Bailiff** (optional) | 2 | the sentence (warn / fine / waive) | Stripe (optional) |

**Disclosure highlights:** Orchestration = blackboard, agents coordinate via shared memory, not hardcoded calls. Human-in-the-loop = dispute/appeal re-opens a case. Failure handling = **"fails open if the verdict is late"** (drop it rather than fire stale) + confidence thresholds to avoid false accusations.

**Real-time path:** cascade Transcribe → Claude → voice (ElevenLabs), ~1.5-2.5s. A two-tier LLM (Haiku gate → Sonnet judge) keeps it fast and cheap. (Nova Sonic speech-to-speech is the alternative if the persona converses; not in Singapore region, call from Tokyo.)

---

## 5. The key technical insight (read this)

**Contradiction detection is NOT vector similarity.** Embeddings retrieve same-*topic* passages; a contradiction is the same topic with the *opposite* claim. So we build a **structured claim/assertion store** on top of transcripts:

```
Claim = { space_id, speaker_id, subject, predicate, object, time, confidence, status }
```

- **Vector index (S3 Vectors) = recall** ("what did I say about X").
- **Claim table (DynamoDB) = truth** ("does this conflict with what was said before").
- Retrieval is **hybrid**: vector + metadata/time filters + keyword. Hot working memory (detector) vs cold KB (recall). Facts have temporal validity (`status: asserted | superseded | disputed`) so changed facts don't trigger false catches.

**The hard problems we accept:** cross-person entity resolution (A's "deadline" = B's "due date"), consent/permissions (explicit opt-in space), and "whose truth wins" (Judge weighs confidence/recency/authority + Exa, or just flags for humans).

---

## 6. Tech stack (verified, June 2026)

| Layer | Choice |
|---|---|
| Capture/transport | Native iPhone app → **Transcribe Streaming over WebSocket** (no Kinesis). Diarization via `ShowSpeakerLabel`. |
| ASR | **Amazon Transcribe** (en-IN base; no en-SG; 2-5 speaker diarization). Deepgram Nova-3 is a cheaper alt, but we stay AWS for the title sponsor. |
| LLM | **Claude on Bedrock** (Haiku gate + Sonnet judge; Opus available; APAC/Global CRIS; prompt caching). |
| Memory / KB | **S3 Vectors** (cheap, no idle floor) + **Titan embeddings** + **AgentCore Memory** (short/long term) + **DynamoDB** claim table. |
| Voice out | **ElevenLabs** (expressive persona) / Nova Sonic (real-time S2S, Tokyo) / Polly (en-SG fallback). |
| Realtime push | **API Gateway WebSocket** + DynamoDB connection IDs. |
| Agent framework | **Vercel AI SDK** as the inner loop (`generateObject` + `tool()` + `stopWhen`) via `@ai-sdk/amazon-bedrock`, ideally routed through **Vercel AI Gateway** (fallback + observability + spends Vercel credits). AWS (Step Functions / AgentCore) for outer orchestration + memory. The AI SDK is NOT used on the audio path. |
| Frontend | **Vercel** (the wall + dispute UI + recorder), built with v0. |

**Cost reality:** VAD is mandatory (16h/day raw audio ≈ $691/user/mo on Transcribe → ≈ $138 with VAD). Demo cost is negligible.

### Going big on Exa (4 levels)
1. **Verdict (core):** `/answer` with `outputSchema {verdict, confidence, reasoning}` + citations, streamed.
2. **Real-time:** `/search type:instant|fast` + `/contents maxAgeHours:0` (livecrawl) + `category:news` + date filters.
3. **Corroboration:** `findSimilarAndContents` on the top source (show "N sources agree, 1 disagrees").
4. **Differentiators:** the hosted **Exa MCP server** as autonomous agent tools; **Websets + Monitors** for proactive "the world now contradicts what you said"; `deep-reasoning` for escalated/disputed claims. $100 credits is ample (~10k+ verifications).

---

## 7. The three tracks (who does what)

> Work order: **Product answers the open questions first** (their calls set the target), then App builds the client, then Infra builds the agents.

**Product — Megan + Stephane.** Pendant industrial design + the .keynote recorded demo + the Agentic Architecture Disclosure + the pitch. **Decide first:** the persona (name/voice/tone), the one demo moment, the product name, the two scripted lies (one self-contradiction + one world-falsifiable via Exa), the narrative arc, the pendant form, and the consent framing.

**App — Kuan.** Native iPhone capture app (records, streams audio, participant tagging, plays the persona) + the Vercel wall (live feed, dispute/appeal UI). Native iOS (Swift) for reliable background recording.

**Infra — Mateusz.** The AWS spine + the agents (this *is* the score): Transcribe ingest, the memory blackboard (AgentCore Memory + S3 Vectors + DynamoDB claims), Watcher/Prosecutor/Judge/Secretary on Bedrock, Exa tools, WebSocket push.

---

## 8. Roadmap (two pillars) & today's build

Infra foundations are DONE (CDK, WebSocket, CourtroomSM, recorder, transcription, shared KB). Remaining work to the 11:59pm 10 June deadline, prioritized:

**P0 — the hero end-to-end slice (must-have, Pillar 1):**
- conversation → transcript → **Scribe** drafts a follow-up email + **Profiler** runs Exa OSINT on the named person → shown in the web UI with sources.
- Lock these endpoints first (the track sync points):
  - `POST /spaces/{space_id}/ingest { transcript, participants[] } -> { claimsAdded }`
  - `POST /spaces/{space_id}/followup { transcript, person? } -> { emailDraft, dossier, citations[] }`
- Tasks: #19, #20, #21, #23, #26 (Profiler/OSINT).

**P1 — agentic depth + Exa breadth (wins the prizes):**
- Make the agent team explicit/visible (Listener → Profiler/Researcher → Scribe; Checker for Pillar 2). Exa MCP as autonomous tools + Websets for the dossier + livecrawl for recency.
- Add the contradiction/commitment **Checker** over the shared KB (Pillar 2). Tasks: #19, #21, #24.

**P2 — polish / wow:**
- The "people you met" + "shared truth" wall; the recorded .keynote demo; the pendant render; the Agentic Architecture Disclosure written around the agent team. Tasks: #22, #24, #27, Product track.

**Cut / defer:** Stripe lie-tax, sub-2s real-time gotcha (optional flourish), functional pendant, large-scale multi-person contradiction.

**Design deliberately:** OSINT consent framing, public professional info only, pitched as "a smart briefing on someone you just met," recording consented. At this venue that reads as a superpower, not surveillance.

See `docs/HERO-SLICE-SPEC.md` for the P0 agent/endpoint spec.

---

## 9. Status

**Done / deployed:**
- CDK app (TypeScript) deployed to the hackathon temp AWS account (region per the project profile; us-west-2 used for Bedrock, ap-southeast-1 also configured, finalize one).
- API Gateway WebSocket live; **CourtroomSM** Step Functions state machine; end-to-end smoke test passed (Watcher → Prosecutor → Judge → Push, returns GUILTY stub, push fails open).
- Vercel web recorder live (Basic Auth); Transcribe SDK bundled with Vite; loud-room cleanup via Claude; 4 accounts + a shared searchable knowledge base.

**Next:** replace stubs with real logic (Bedrock Judge, Exa Prosecutor, Transcribe wiring), wire AgentCore Memory + S3 Vectors, build the two features above. Bedrock Claude model access is a manual console step.

---

## 10. Key decisions & open questions

**Decided:** two equal modes (Personal + Team); accountability tone; native iPhone app as the real capture; pendant = design deliverable; Bailiff + Stripe optional; go big on Exa; AWS spine + Vercel frontend + AI SDK inner loop; claim-store (not vector-only) for contradictions.

**Open (mostly Product):** the persona/name/tone, the one demo moment, the two scripted lies, cross-person entity resolution scope, consent/permissions model, whose-truth-wins handling, final AWS region.

---

## 11. Artifacts (all in this folder)

- `buaya-architecture.html` — the interactive doc (all diagrams + track tables + sponsor map + modes), with Download SVG/PNG buttons.
- `buaya-architecture.{png,svg,mmd}` — system/data-flow diagram.
- `buaya-tracks.{png,svg,mmd}` — the three-track ownership view.
- `buaya-modes.{png,svg,mmd}` — Personal vs Team (shared space).
- `buaya-gotcha-sequence.{png,svg,mmd}` — one catch, end to end (orchestration firing).
- `BUAYA-PRD.md` — this document.
