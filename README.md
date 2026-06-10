# Relevnt

**A wearable second brain for real conversations.**

Clip on a mic, talk to someone, and Relevnt does the remembering and the follow-through for you. Before a meeting it researches the person and preps you. During, a live copilot keeps you on goal. After, it re-transcribes with speaker labels, extracts who you met and what mattered, drafts the follow-up, delivers a playful courtroom verdict on the talk, and files everything into a shared team knowledgebase that you can simply chat with.

Built for the **SuperAI NEXT 2026** hackathon (36h agentic AI, Marina Bay Sands). The theme is "build anything, but make it agentic", so this README leads with the agents. The full mandatory disclosure is in **[AGENTIC_ARCHITECTURE.md](./AGENTIC_ARCHITECTURE.md)**.

> Codename note: the AWS stack and a few internal identifiers keep the original `buaya` slug (CloudFormation stack `BuayaStack`, tables `BuayaEvents` / `BuayaUsers`, secret paths `buaya/*`, frontend config globals `window.BUAYA_*`). Those are live deployed resource names and config contracts; renaming them would mean rebuilding running infrastructure, so they stay as is. The product is **Relevnt**.

---

## Live demo and judge access

| What | Where |
|------|-------|
| **Live app (the product)** | https://web-puce-three-13.vercel.app/app.html |
| **Live recorder (raw streaming transcribe)** | https://web-puce-three-13.vercel.app/ |
| **Source repo** | https://github.com/sawasawasawa/superai2026 |
| **Backend** | AWS `BuayaStack`, region `us-west-2` (API Gateway v2 WebSocket + HTTP, Lambda, DynamoDB, S3, Transcribe, Bedrock) |
| **Frontend** | Vite single page app, deployed on Vercel |
| **Agentic Architecture Disclosure** | [AGENTIC_ARCHITECTURE.md](./AGENTIC_ARCHITECTURE.md) (judging dimensions 1 to 6) |
| **Product and UX design** | [docs/DESIGN.md](./docs/DESIGN.md) |
| **Backend architecture** | [infra/ARCHITECTURE.md](./infra/ARCHITECTURE.md) |

**Access:** the live app is gated by HTTP Basic Auth for the team. Demo credentials are provided in the DoraHacks submission notes. The source repository is public, so judges can review all code, infrastructure, and architecture without credentials.

---

## The problem

Real conversations are where work actually happens, and they evaporate the moment they end. You forget who you met, what you promised, and what you meant to ask. You walk into the next meeting cold. The follow-up email you meant to send never gets written. The useful thing your teammate learned in their conversation never reaches you.

Relevnt closes that loop. It treats every conversation as a first class object: prepared for, captured, understood, acted on, and remembered, with agents doing the work at each stage.

## How it works: the conversation loop

```mermaid
flowchart LR
  classDef agent fill:#f3e9ff,stroke:#4A148C,color:#2a0a4a,stroke-width:2px;
  classDef human fill:#e6f5ef,stroke:#00796B,color:#053b30,stroke-width:2px;
  classDef store fill:#fff7e6,stroke:#8a6d3b,color:#4a3b1a,stroke-width:2px;

  H1([Pick who you are meeting]):::human
  Scout[Scout agent<br/>Exa person research]:::agent
  Brief[Briefer agent<br/>brief + checklist]:::agent
  H2([Have the conversation]):::human
  Live[Live Copilot<br/>real-time nudges]:::agent
  Analyze[AnalyzeFn<br/>transcribe + extract + verdict]:::agent
  H3([Review, edit, send follow-up]):::human
  KB[(Team knowledgebase<br/>DynamoDB + embeddings)]:::store
  Ask[Ask agent<br/>grounded RAG]:::agent
  H4([Chat with your memory]):::human

  H1 --> Scout --> Brief --> H2
  H2 --> Live --> H2
  H2 --> Analyze --> H3
  Analyze --> KB
  H4 --> Ask --> KB
  Ask --> H4
```

The product surfaces this loop as **three screens**:

1. **Prep and Research** (before the talk). You name who you are about to meet. The **Scout** agent researches the person and their company with Exa, disambiguating when the name is ambiguous, and the **Briefer** agent turns the dossier into a one page brief plus an editable goal checklist.
2. **Assistant** (during and right after). You hit record. Amazon Transcribe streams the words back live. A **Live Copilot** watches the rolling transcript and surfaces occasional, single, on-goal nudges over a WebSocket. On stop, the audio is uploaded and the row is upgraded in place by a higher accuracy batch pass with speaker labels, then enriched into a summary, topics, people, a follow-up draft, and a verdict.
3. **Knowledgebase / Wall** (after, the shared memory). Everyone's conversations in one place. Instead of keyword search you **chat with the knowledgebase**: the **Ask** agent retrieves the relevant conversations and answers with citations and an honesty footer, so every claim is grounded in a real transcript.

## The agents (at a glance)

| Agent | Lambda | What it does | Tools |
|-------|--------|--------------|-------|
| **Scout** | `scout.js` + `scout-core.js` | Builds a person dossier; disambiguates ambiguous names into a candidate list | Exa `/search` (people) and `/contents` |
| **Briefer** | `briefer-core.js` (via `prep.js`) | Dossier to structured brief + editable action checklist | Bedrock Converse |
| **Prep orchestrator** | `prep.js` | Sequences profile to Scout to Briefer; persists a prep session; handles human disambiguation | DynamoDB `BuayaPrep` |
| **Live Copilot** | `copilot.js` | Per tick: auto checks satisfied checklist items, names where the talk is heading, occasionally nudges | Bedrock Converse, API Gateway WebSocket |
| **AnalyzeFn** | `analyze.js` | Post call: batch transcript, infer speaker names from in-conversation cues, summary, topics, people, Exa enrichment, verdict, embedding | Transcribe, S3, Bedrock (Claude + Titan), Exa |
| **Ask (RAG)** | `ask.js` | Grounded Q&A over the knowledgebase: time window detection, kNN retrieval, generation, a grounding gate that drops uncited claims, widen and salvage fallbacks | DynamoDB, Bedrock (Titan embeddings + Nova generation) |
| **Semantic search** | `semantic-search.js` | Titan embed + cosine kNN retrieval | DynamoDB, Bedrock Titan |

Full reasoning, autonomy, orchestration, human-in-the-loop, and failure-handling details: **[AGENTIC_ARCHITECTURE.md](./AGENTIC_ARCHITECTURE.md)**.

## Prize tracks

- **Top 5 Overall.** A real, deployed, working app on AWS and Vercel (this repo).
- **Best use of Exa.** Exa is the intelligence behind the Prep flow: the Scout agent uses Exa people search and content retrieval to research a person before you meet them, and `AnalyzeFn` uses Exa to enrich the people it extracts from a conversation.
- **Best use of Stripe.** Reserved and scaffolded (a "pay the fine" beat on a guilty verdict). The secret slot exists in the stack; the charge is not wired. See the honesty notes below.

## Repository layout

```
.
|- README.md                    this file
|- AGENTIC_ARCHITECTURE.md      mandatory disclosure (judging dims 1 to 6)
|- HACKATHON_CRITERIA.md        the rules we built to
|- web/                         Vite single page app (Vercel)
|  |- index.html                raw streaming-transcribe recorder
|  |- app.html                  the Relevnt product app (3 screens + Wall chat)
|  |- src/app/                  main.js, convo.js, api.js, capture.js, record.js, icons.js
|  |- middleware.ts             HTTP Basic Auth (Vercel Edge)
|  \- public/buaya.css          design system
|- infra/                       AWS CDK (TypeScript)
|  |- lib/buaya-stack.ts        the whole stack
|  |- bin/buaya.ts              CDK app entry
|  |- lambda/                   all handlers (agents + API + async pipeline)
|  \- ARCHITECTURE.md           backend architecture, with diagrams
|- docs/                        design doc + architecture diagrams
\- buaya_case/                  the 3D printable pendant case (the physical prop)
```

## Run it locally

### Frontend (web)

```bash
cd web
npm install
cp config.example.js public/config.js     # paste temp AWS creds + the HttpApiUrl, see the file
npm run dev                                # http://localhost:5173/app.html
```

`public/config.js` is gitignored and never committed; it holds the API base URL and short lived demo credentials.

### Backend (infra, AWS CDK)

```bash
cd infra
npm install
npx cdk deploy                             # full deploy (use --profile for the hackathon account)
npx cdk deploy --hotswap                   # code-only Lambda changes in seconds
```

One manual step has no CloudFormation resource: enable the Bedrock models once per account (Bedrock console, Model access). Everything else is code. After deploy, set the three Secrets Manager values (`buaya/exa-api-key`, `buaya/elevenlabs-api-key`, `buaya/stripe-api-key`).

## Honesty notes

We keep the claims grounded (the same discipline the Ask agent enforces on itself):

- The Step Functions "courtroom" graph (Watcher, Prosecutor, Judge) exists in the stack as orchestration scaffolding, but the real post-call analysis and verdict run in a single Lambda, `AnalyzeFn`. We do not claim a fully autonomous multi-agent courtroom produces the verdict.
- Relevnt does not learn or self improve between runs. There is no online training loop.
- ElevenLabs (spoken verdict) and Stripe (a charge on a guilty verdict) are reserved: the secret slots and UI affordances exist, but the calls are not wired.
- Bedrock Claude access is intermittent in the hackathon sandbox, so the RAG path runs on the reliable Amazon native models (Titan embeddings + Nova generation) with model fallbacks throughout.

## The physical prop

`buaya_case/` is a parametric, watertight, single piece 3D printable case (a crocodile pendant) that holds a DJI Mic Mini transmitter (26.55 x 26.06 x 15.96 mm). It is the wearable that makes Relevnt a "clip it on and talk" product rather than a phone on the table. See [buaya_case/README.md](./buaya_case/README.md) for the print and fit guide.
