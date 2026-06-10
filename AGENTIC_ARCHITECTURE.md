# Agentic Architecture Disclosure

This is the mandatory disclosure for the SuperAI NEXT 2026 hackathon. It answers, explicitly, the judging dimensions 1 to 6. Everything below is grounded in deployed code in `infra/lambda/` and `web/src/app/`. Where something is scaffolding rather than live, we say so.

Product: **Relevnt**, a wearable second brain for real conversations. See [README.md](./README.md) for the product overview and [infra/ARCHITECTURE.md](./infra/ARCHITECTURE.md) for the full AWS topology.

---

## 1. Agent Overview: what agents did you build, and why?

Relevnt is a small fleet of single purpose agents, one per stage of the conversation loop. Each has a clear job, its own tools, and its own success condition.

| Agent | Purpose | Lives in |
|-------|---------|----------|
| **Scout** | Research a person before you meet them. Given a name or LinkedIn URL, build a structured dossier (role, company, summary, recent activity, talking points). If the name is ambiguous, return a ranked candidate list instead of guessing. | `scout.js`, `scout-core.js` |
| **Briefer** | Turn a dossier plus your stated intent into a one page pre meeting brief and an editable action checklist. | `briefer-core.js` |
| **Prep orchestrator** | Run the prep flow end to end: read your profile, call Scout, branch on ambiguity, call Briefer, persist a prep session. | `prep.js` |
| **Live Copilot** | During the conversation, keep you on goal. Each tick reads the rolling transcript and decides whether to auto check a completed checklist item, name where the talk is heading, and (only occasionally) surface one guiding nudge. | `copilot.js` |
| **AnalyzeFn** | After the conversation, do the heavy understanding: pull the speaker labelled batch transcript, infer real names for each speaker from in conversation cues, extract a summary, topics, people, and claims, enrich the people with Exa, embed the transcript for recall, and render a verdict. | `analyze.js` |
| **Ask (RAG)** | The second brain query agent. Answer a natural language question over the whole team's conversations, grounded in retrieved transcripts and cited. | `ask.js` |
| **Semantic search** | Vector recall: embed the query and return the nearest conversations. | `semantic-search.js` |

Why a fleet rather than one big agent: each conversation stage has a different goal, a different tool set, and a different latency and reliability budget. Splitting them keeps each agent's prompt and decision space small, which is what makes their behavior verifiable.

## 2. Autonomy and Decision-Making: how does each agent decide what to do next?

- **Scout** chooses its retrieval path from the input shape. A LinkedIn URL takes the `/contents` path (pull profile text, then a light news search). A bare name takes the `/search` people path; it then decides between two outcomes: if one candidate clearly wins, return a dossier; if not, return a candidate list and defer the choice to the human. This "disambiguate rather than hallucinate" branch is the core autonomous decision.
- **Prep orchestrator** branches on Scout's result: an unambiguous person flows straight to Briefer; an ambiguous one sets the session status to `needs-person` and waits for a human pick before continuing.
- **Live Copilot** decides, every tick, whether to stay silent. Most ticks produce no nudge. It only surfaces a nudge when the conversation has drifted from the prepared goals, and it auto checks checklist items it judges satisfied. The default is restraint, because a copilot that talks constantly is noise.
- **AnalyzeFn** infers speaker names using only explicit in conversation cues (self introductions, address by name, sign offs) and is instructed not to guess when cues are absent. It decides verdict state (`openCase` or not) from the content.
- **Ask (RAG)** makes the most decisions. It detects a time window from the question ("today", "this week", "recently"), classifies the question as relational/aggregate ("who did my teammates talk to") versus specific, and routes accordingly: aggregate questions get broad recency coverage with structured per conversation context; specific questions get semantic kNN retrieval. It then runs a grounding gate over the model's output and decides whether to widen, retry, or salvage (see dimension 6).

## 3. Actions and Tool Use: what can the agents do, and what do they touch?

| Tool / environment | Used by | For |
|--------------------|---------|-----|
| **Exa API** (`/search` people, `/contents`) | Scout, AnalyzeFn | Real-time public research on people and companies |
| **Amazon Transcribe** (streaming + batch with speaker labels) | Web client (streaming), `transcribe-batch.js`, AnalyzeFn | Live captions during the talk; high accuracy diarized transcript after |
| **Amazon Bedrock** (Claude for analysis/verdict, Titan Text Embeddings V2, Nova Pro/Lite for RAG generation) | Briefer, Live Copilot, AnalyzeFn, Ask, Semantic | Reasoning, embeddings, grounded generation |
| **Amazon S3** | Web client, `transcribe-batch.js`, AnalyzeFn | Raw session audio and batch transcript JSON |
| **Amazon DynamoDB** (`BuayaEvents`, `BuayaUsers`, `BuayaPrep`, `Connections`) | every API and agent Lambda | The shared blackboard: conversations, profiles, prep sessions, embeddings |
| **API Gateway v2 WebSocket** | Live Copilot, push | Real-time tick in and nudge out during a conversation |
| **API Gateway v2 HTTP** | the web app | REST surface: `/prep`, `/me`, `/browse`, `/event`, `/ask`, `/semantic`, `/follow-up`, and more |
| **Amazon EventBridge** | the async pipeline | Fire AnalyzeFn when a Transcribe batch job completes |
| **AWS Secrets Manager** | Scout, AnalyzeFn | Exa, ElevenLabs (reserved), Stripe (reserved) keys |

## 4. Orchestration: how do the agents coordinate?

Coordination is event driven through a shared DynamoDB blackboard plus two real triggers, rather than agents calling each other directly.

- **Prep is an in process pipeline.** `prep.js` calls Scout, branches on the result, calls Briefer, and writes a `BuayaPrep` session. The web client binds that session to the live conversation.
- **The post-call pipeline is event driven.** On stop, the browser uploads the WAV to S3. The S3 `ObjectCreated` event triggers `transcribe-batch.js`, which starts a Transcribe job. When that job completes, EventBridge fires `AnalyzeFn`, which upgrades the same `BuayaEvents` row in place (keyed by `sessionTs`, the single join key across the audio, the live row, the batch output, and the analysis). No polling, no orchestrator holding state.
- **A Step Functions state machine** (`CourtroomSM`: Watcher to Choice to Prosecutor to Judge to Push) is provisioned as the live verdict orchestration and as the visual for this disclosure. **Honest scope:** the real analysis and verdict run in `AnalyzeFn`; the Step Functions agents are scaffolding, not the production path. We call this out rather than imply a fully autonomous courtroom.
- **The knowledgebase is the long term coordination layer.** Every agent reads from and writes to the same conversation store, so one teammate's captured conversation is immediately available to another teammate's Ask query.

## 5. Human-in-the-Loop: where does a human intervene?

Relevnt is deliberately human gated at every consequential step. The agents do the work; the human stays in control of what leaves the system.

- **Disambiguation.** When Scout is unsure who you mean, the human picks the right person from a candidate list before any briefing is generated.
- **Goals and checklist.** The prep checklist is editable; the human sets and adjusts the goals the Live Copilot then tracks.
- **Speaker names.** The inferred `spk_N` to real name mapping is reviewable and editable.
- **The follow-up.** The drafted follow-up is never sent automatically. The human reviews, edits the people involved, edits the draft, and chooses to send.
- **What enters the shared memory.** Each conversation has a `shared` flag; the human decides what goes into the team knowledgebase.
- **The Ask answer is advisory.** It is a grounded, cited answer the human reads, with the sources one tap away to verify.

## 6. Failure Handling: how does it recover?

Failure handling is the most engineered part of the system, because the demo data is a day old and Bedrock access is intermittent in the sandbox.

- **Model fallback everywhere.** Generation tries the primary Bedrock model and falls back (for example Claude to Nova Lite, Nova Pro to Nova Lite) on access or availability errors, with bounded exponential backoff retries on retryable error classes.
- **Scout never throws.** Every Exa failure returns a low confidence dossier rather than an exception, so the prep flow always completes.
- **The RAG grounding gate.** The Ask agent parses the model's JSON, then keeps only claims that cite a `ts` that was actually retrieved. Uncited statements are dropped and counted in the honesty footer.
- **Widen on an empty window.** If a time scoped question ("what happened today") matches no rows because the data is older than the asked window, the agent widens to the most recent conversations and says so in the footer, instead of dead ending with "no conversations".
- **Salvage on an empty gate.** If the gated answer comes back empty (malformed or non citing model output), it retries once, then falls back to a deterministic answer built directly from the retrieved structured rows, so a relevant question never returns empty.
- **Graceful degradation.** When the WebSocket or credentials are not configured, the live panel runs in a clearly flagged stub mode rather than erroring; the rest of the app keeps working.

---

## What is genuinely autonomous vs. assisted

To keep this honest: the strongest autonomy is in **Scout** (path selection and disambiguation), **Live Copilot** (the silence-by-default nudge decision), and **Ask** (window detection, retrieval routing, and the grounding gate with its widen/salvage recovery). The post-call analysis is a single powerful agent step rather than a multi-agent negotiation. The Step Functions courtroom and the Stripe/ElevenLabs beats are scaffolded, not live. The human approves every outbound action.
