# Relevnt: the stack we are using

Relevnt runs as **two tiers joined by the Vercel AI Gateway**:

- **Vercel (frontend + real-time edge)** for the latency-critical, interactive parts: the product app, the recorder, HTTP Basic Auth at the edge, and the **live-agent edge function** that tracks topics and suggests the next one while people are still talking. The browser streams mic audio straight to Amazon Transcribe for live captions.
- **AWS `BuayaStack` (us-west-2)** for the durable agent work: pre-meeting research (Scout + Exa), prep briefs, the live WebSocket copilot, the post-call analyze pipeline, and the grounded RAG knowledgebase. Trans-Pacific latency is fine here because none of it is in the live speech loop.
- **Vercel AI Gateway** is the single provider-agnostic LLM entry point. Both the live-agent edge function and the RAG `AskFn` route generation through it with one key; `AskFn` falls back to Amazon Bedrock if the gateway is unavailable.

`*` = reserved (secret slot exists, not wired): ElevenLabs (spoken verdict), Stripe (charge on a guilty verdict).

```mermaid
%%{init: {"flowchart": {"htmlLabels": true, "curve": "basis"}} }%%
flowchart TB
  classDef client fill:#ffffff,stroke:#222222,color:#111111,stroke-width:1px;
  classDef vercel fill:#ecebff,stroke:#5b4bdb,color:#1e1b4b,stroke-width:1.5px;
  classDef api fill:#e8eefc,stroke:#1a3fb8,color:#0b1f5e;
  classDef fn fill:#f3e9ff,stroke:#4A148C,color:#2a0a4a;
  classDef data fill:#e6f5ef,stroke:#00796B,color:#053b30;
  classDef ext fill:#fdeaea,stroke:#b71c1c,color:#5e0b0b;
  classDef ai fill:#fff4e0,stroke:#b36b00,color:#5e3800;

  user(["User: clip-on mic + browser"]):::client

  subgraph VERCEL["VERCEL: frontend + real-time edge"]
    direction TB
    mw["Edge Middleware<br/>HTTP Basic Auth"]:::vercel
    app["app.html: product app<br/>Prep / Assistant / Knowledgebase"]:::vercel
    rec["index.html: recorder<br/>+ live-agent panel"]:::vercel
    live["/api/live-agent (Edge fn)<br/>real-time topic tracking + next-topic"]:::fn
  end

  gw["Vercel AI Gateway<br/>one provider-agnostic key"]:::ai
  txStream["Amazon Transcribe<br/>streaming, client-side"]:::ext
  exa["Exa API<br/>people / company search"]:::ext

  subgraph AWS["AWS: BuayaStack (us-west-2)"]
    direction TB
    subgraph EDGES["API Gateway v2"]
      ws["WebSocket API<br/>live copilot tick"]:::api
      http["HTTP API<br/>/prep /me /browse /event<br/>/ask /semantic /follow-up ..."]:::api
    end
    subgraph LAM["Lambdas: agents + handlers (Node 20)"]
      scout["Scout<br/>Exa dossier + disambiguation"]:::fn
      prep["Prep + Briefer<br/>dossier to brief + checklist"]:::fn
      copilot["Live Copilot<br/>WS tick nudges"]:::fn
      analyze["AnalyzeFn (post-call)<br/>diarize / extract / verdict / embed"]:::fn
      ask["AskFn (RAG)<br/>retrieve, generate, grounding gate"]:::fn
      sem["SemanticFn<br/>Titan kNN"]:::fn
      batch["TranscribeBatchFn"]:::fn
    end
    subgraph DAT["Data + events"]
      ev[("DynamoDB BuayaEvents<br/>transcript / analysis / embedding")]:::data
      usr[("BuayaUsers")]:::data
      prp[("BuayaPrep")]:::data
      conn[("Connections")]:::data
      s3[("S3: recordings")]:::data
      eb{{"EventBridge<br/>Transcribe job done"}}:::ai
      sfn["Step Functions<br/>CourtroomSM (scaffolding)"]:::ai
    end
    bed["Amazon Bedrock<br/>Titan embed / Nova gen / Claude"]:::ai
    sec["Secrets Manager<br/>Exa / ElevenLabs* / Stripe*"]:::ext
    txBatch["Amazon Transcribe<br/>batch + speaker labels"]:::ext
  end

  user --> mw
  mw --> app
  mw --> rec
  rec -. "mic PCM" .-> txStream
  txStream -. "live captions" .-> rec
  rec -. "transcript delta" .-> live
  live --> gw
  app -- "REST" --> http
  app -. "live tick (WS)" .-> ws
  rec -. "WAV on stop" .-> s3

  http --> scout
  http --> prep
  http --> ask
  http --> sem
  ws --> copilot

  scout --> exa
  scout --> sec
  prep --> bed
  prep --> prp
  copilot --> bed
  copilot --> conn
  ask --> gw
  ask -. "fallback" .-> bed
  ask --> ev
  sem --> bed
  sem --> ev

  s3 -- "ObjectCreated" --> batch
  batch --> txBatch
  txBatch -- "job done" --> eb
  eb --> analyze
  analyze --> bed
  analyze --> exa
  analyze --> ev
```

## Components

| Tier | Component | Role |
|------|-----------|------|
| Vercel | Edge Middleware | HTTP Basic Auth on every route (`BUAYA_USERS`) |
| Vercel | `app.html` / `index.html` | the product app (3 screens) and the streaming recorder |
| Vercel | `/api/live-agent` (Edge fn) | real-time topic tracking + next-topic suggestion via the AI Gateway; fail-soft |
| Gateway | Vercel AI Gateway | one provider-agnostic LLM key for the edge fn and `AskFn` |
| AWS | API Gateway v2 (WS + HTTP) | live copilot socket + the REST surface |
| AWS | Scout | Exa-powered person dossier + disambiguation |
| AWS | Prep + Briefer | dossier to a pre-meeting brief and an editable checklist |
| AWS | Live Copilot | WebSocket tick: auto-check checklist, nudge on drift |
| AWS | AnalyzeFn | post-call diarize, extract, verdict, embed; upgrades the row in place |
| AWS | AskFn / SemanticFn | grounded RAG and kNN over the team knowledgebase |
| AWS | DynamoDB / S3 | conversations + embeddings, profiles, prep sessions, audio |
| AWS | EventBridge / Step Functions | async pipeline trigger; the courtroom graph (scaffolding) |
| AWS | Bedrock | Titan embeddings, Nova generation, Claude analysis |
| AWS | Secrets Manager | Exa key; ElevenLabs and Stripe reserved |

Backend-only detail (CDK resources, IAM, the async upgrade-in-place flow) lives in [../infra/ARCHITECTURE.md](../infra/ARCHITECTURE.md). The agent reasoning, autonomy, and failure-handling write-up is in [../AGENTIC_ARCHITECTURE.md](../AGENTIC_ARCHITECTURE.md).
