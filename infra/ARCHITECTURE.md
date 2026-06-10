# Relevnt — CDK Stack Architecture

Auto-derived from `lib/buaya-stack.ts`, cross-checked against the synthesized
`cdk.out/BuayaStack.template.json`. Region `us-west-2`. Stack id `BuayaStack`.

## AWS services in use

| Service | In the stack | What it does for Relevnt |
|---|---|---|
| **API Gateway v2 — WebSocket** | 1 API (`BuayaWs`), stage `prod`, 3 routes | Transcript in + verdict push back to the client. Routes: `$connect`, `$disconnect`, `$default`. |
| **API Gateway v2 — HTTP** | 1 API (`BuayaHttp`), CORS `*`, 7 routes | Blackboard REST. `POST /users`, `POST /events`, `GET /users/{userId}/events`, `GET /search`, `POST /clean`, `GET /browse`, `POST /share`. |
| **AWS Lambda** | 16 app functions (+2 CDK-managed helpers = 18 total), Node 20 | API handlers + courtroom agents + the async transcribe/analyze pair. |
| **AWS Step Functions** | 1 state machine (`CourtroomSM`), 5 min timeout | The live courtroom: Watcher → Choice(`openCase?`) → Prosecutor → Judge → Push. |
| **Amazon S3** | 1 bucket (`Recordings`), CORS for browser PUT, `DESTROY` + auto-delete | Stores the raw session audio at `recordings/{userId}/{sessionTs}.wav` and the batch transcript JSON under `transcripts/`. |
| **Amazon Transcribe** | streaming (client-side) + **batch** (`StartTranscriptionJob`, IAM only) | Streaming drives the live wall. Batch (speaker labels) is the higher-accuracy async pass. |
| **Amazon EventBridge** | 1 rule (`TranscribeDone`) | Fires `AnalyzeFn` on `Transcribe Job State Change` = COMPLETED/FAILED. |
| **Amazon DynamoDB** | 3 tables, on-demand (`PAY_PER_REQUEST`), `DESTROY` | `Connections`, `BuayaUsers`, `BuayaEvents` (the latter is upgraded in place by `AnalyzeFn`). |
| **AWS Secrets Manager** | 3 secrets (created empty) | `buaya/exa-api-key`, `buaya/elevenlabs-api-key`, `buaya/stripe-api-key` (reserved). |
| **Amazon Bedrock (Claude)** | IAM `bedrock:Invoke*` on 4 roles | Runtime calls from Prosecutor, Judge, Clean, and Analyze. Not a CDK resource. |
| **AWS IAM** | 19 roles, 17 policies | One execution role per Lambda + least-privilege grants (table r/w, secret read, SFN start, WS manage, S3 r/w, transcribe). |

**External (non-AWS) dependencies:** Exa API (now incl. people search), ElevenLabs API (voice), Stripe (reserved).

## Recording + async analysis pipeline

The live stream stays exactly as-is for the realtime wall. On `stop()`, the browser also uploads the
captured WAV, which kicks a higher-accuracy async pass that **upgrades the same transcript row in place**:

```
Browser stop() ──(WAV)──▶ S3 recordings/{userId}/{sessionTs}.wav
   │ live text already at BuayaEvents (userId, sessionTs)     │ ObjectCreated
   ▼                                                          ▼
(live row: text=liveText, status implicit)          TranscribeBatchFn ─▶ Transcribe batch (speaker labels)
                                                              │ job COMPLETED (EventBridge)
                                                              ▼
                                  AnalyzeFn: clean + enrich + Exa people search + courtroom verdict
                                                              │
                                                              ▼  upgrade IN PLACE (same userId, sessionTs)
                                  BuayaEvents row: text=batch, liveText preserved, analysis attached, status="analyzed"
```

`sessionTs` (minted once per recording in the browser) is the single join key across the S3 audio key,
the live transcript row, the batch output key, and the analysis. The upgraded `BuayaEvents` row carries:

| Field | Meaning |
|---|---|
| `text` | Current best transcript (live at first, replaced by the batch transcript after analysis) |
| `liveText` | The original streaming transcript, preserved |
| `source` | `stream` → `batch` |
| `status` | `analyzed` once the async pass lands |
| `audioKey` | `recordings/{userId}/{sessionTs}.wav` |
| `analysis` | `{ summary, claims[], people[], exa?, verdict{openCase, evidence[], verdict, confidence, gotchaLine} }` |
| `analyzedAt` | Timestamp of the async upgrade |

## Lambda inventory

| Function | Handler | Talks to |
|---|---|---|
| `ConnectFn` | `ws-connect` | Connections (write) |
| `DisconnectFn` | `ws-disconnect` | Connections (write) |
| `IngestFn` | `ingest` | Step Functions (StartExecution) |
| `PushFn` | `push` | Connections (read) + WebSocket `@connections` (manage) |
| `WatcherFn` | `watcher` | Step Functions task |
| `ProsecutorFn` | `prosecutor` | Bedrock + Exa secret |
| `JudgeFn` | `judge` | Bedrock + ElevenLabs secret |
| `CreateUserFn` | `create-user` | BuayaUsers (write) |
| `PutEventFn` | `put-event` | BuayaEvents (write) |
| `ListEventsFn` | `list-events` | BuayaEvents (read) |
| `SearchEventsFn` | `search-events` | BuayaEvents (read) |
| `CleanFn` | `clean-transcript` | Bedrock (Claude Haiku 4.5) + BuayaEvents (write) |
| `BrowseFn` | `browse-events` | BuayaEvents (read) |
| `ShareFn` | `set-share` | BuayaEvents (write) |
| `TranscribeBatchFn` | `transcribe-batch` | S3 (read) + Transcribe `StartTranscriptionJob` |
| `AnalyzeFn` | `analyze` | Transcribe `GetTranscriptionJob` + S3 (read) + Bedrock + Exa secret + BuayaEvents (r/w) |

(+2 CDK-managed helper Lambdas: S3 auto-delete and bucket-notifications custom resources.)

## DynamoDB tables

| Table | Partition key | Sort key |
|---|---|---|
| `Connections` | `connectionId` (S) | — |
| `BuayaUsers` | `userId` (S) | — |
| `BuayaEvents` | `userId` (S) | `ts` (N) |

## Diagram

A rendered PNG lives at `~/Downloads/buaya-cdk-architecture.png`. The source below
renders inline on GitHub and in most IDE Markdown previews.

```mermaid
%%{init: {"flowchart": {"htmlLabels": true, "curve": "basis"}} }%%
flowchart TB
  classDef client fill:#ffffff,stroke:#111111,stroke-width:1px,color:#111111;
  classDef api fill:#e8eefc,stroke:#1a3fb8,color:#0b1f5e;
  classDef fn fill:#f3e9ff,stroke:#4A148C,color:#2a0a4a;
  classDef data fill:#e6f5ef,stroke:#00796B,color:#053b30;
  classDef ext fill:#fdeaea,stroke:#b71c1c,color:#5e0b0b;
  classDef sfn fill:#fff4e0,stroke:#b36b00,color:#5e3800;
  classDef store fill:#fff7e6,stroke:#8a6d3b,color:#4a3b1a;

  phone(["iPhone app / Wall"]):::client
  web(["Web frontend (Vite on Vercel)"]):::client
  txStream["Amazon Transcribe (streaming, client-side)"]:::ext

  subgraph WS["API Gateway v2 - WebSocket (BuayaWs / prod)"]
    direction TB
    wsC["$connect"]:::api
    wsD["$disconnect"]:::api
    wsX["$default - transcript in"]:::api
  end

  subgraph HT["API Gateway v2 - HTTP (BuayaHttp, CORS *, 7 routes)"]
    direction TB
    hU["POST /users"]:::api
    hE["POST /events"]:::api
    hL["GET /users/{userId}/events"]:::api
    hS["GET /search"]:::api
    hN["POST /clean"]:::api
    hB["GET /browse"]:::api
    hSh["POST /share"]:::api
  end

  connectFn["ConnectFn"]:::fn
  disconnectFn["DisconnectFn"]:::fn
  ingestFn["IngestFn"]:::fn
  createUserFn["CreateUserFn"]:::fn
  putEventFn["PutEventFn"]:::fn
  listEventsFn["ListEventsFn"]:::fn
  searchFn["SearchEventsFn"]:::fn
  cleanFn["CleanFn"]:::fn
  browseFn["BrowseFn"]:::fn
  shareFn["ShareFn"]:::fn

  subgraph SM["Step Functions - CourtroomSM (5 min timeout)"]
    direction TB
    watcherFn["Watcher (WatcherFn)"]:::fn
    choice{"openCase?"}:::sfn
    prosecutorFn["Prosecutor (ProsecutorFn)"]:::fn
    judgeFn["Judge (JudgeFn)"]:::fn
    pushFn["Push (PushFn)"]:::fn
    nocase(["NoCaseOpened"]):::sfn
    watcherFn --> choice
    choice -- yes --> prosecutorFn --> judgeFn --> pushFn
    choice -- no --> nocase
  end

  subgraph REC["Async re-transcription + analysis (upgrade in place)"]
    direction TB
    s3rec[("S3 recordings/<br/>{user}/{ts}.wav")]:::store
    txBatch["TranscribeBatchFn"]:::fn
    txJob["Amazon Transcribe<br/>(batch + speaker labels)"]:::ext
    eb{{"EventBridge<br/>job COMPLETED"}}:::sfn
    analyzeFn["AnalyzeFn<br/>(clean + verdict)"]:::fn
  end

  subgraph DB["DynamoDB - PAY_PER_REQUEST"]
    direction TB
    tConn[("Connections<br/>PK connectionId")]:::data
    tUsers[("BuayaUsers<br/>PK userId")]:::data
    tEvents[("BuayaEvents<br/>PK userId | SK ts")]:::data
  end

  subgraph SE["Secrets Manager"]
    direction TB
    sExa["buaya/exa-api-key"]:::ext
    sEl["buaya/elevenlabs-api-key"]:::ext
    sSt["buaya/stripe-api-key (reserved)"]:::ext
  end
  bedrock["Amazon Bedrock - Claude"]:::ext
  exa["Exa API (people search)"]:::ext
  eleven["ElevenLabs API"]:::ext

  web -. "mic PCM" .-> txStream -. "live text" .-> web

  phone --> wsC & wsD & wsX
  web --> hU & hE & hL & hS & hN & hB & hSh

  wsC --> connectFn --> tConn
  wsD --> disconnectFn --> tConn
  wsX --> ingestFn -- StartExecution --> watcherFn

  hU --> createUserFn --> tUsers
  hE --> putEventFn --> tEvents
  hL --> listEventsFn --> tEvents
  hS --> searchFn --> tEvents
  hB --> browseFn --> tEvents
  hSh --> shareFn --> tEvents
  hN --> cleanFn --> tEvents
  cleanFn --> bedrock

  prosecutorFn --> bedrock
  prosecutorFn --> sExa --> exa
  judgeFn --> bedrock
  judgeFn --> sEl --> eleven
  pushFn --> tConn
  pushFn -. "verdict over WS" .-> phone

  web -. "stop(): WAV upload" .-> s3rec
  s3rec -- "ObjectCreated" --> txBatch --> txJob
  txJob -. "transcripts/{user}/{ts}.json" .-> s3rec
  txJob -- "job state change" --> eb --> analyzeFn
  analyzeFn --> bedrock
  analyzeFn --> sExa
  analyzeFn -- "upgrade row in place" --> tEvents
```

---

## Semantic search + RAG (AWS-native, deployed)

> Status: DEPLOYED. `SemanticFn` (`GET /semantic`) and `AskFn` (`POST /ask`) are live on the stack.
> They run on the reliable Amazon-native model path (Titan embeddings + Nova generation) because
> Claude on Bedrock is intermittently denied in this sandbox. `AskFn` adds a grounding gate plus
> widen and salvage fallbacks (see [AGENTIC_ARCHITECTURE.md](../AGENTIC_ARCHITECTURE.md), dimension 6).

### Additive changes

| Thing | Add | Purpose |
|---|---|---|
| Data field | `BuayaEvents.embedding` (List<Number>, 512-dim) + `embedModel`, `embeddedAt` | Vector for semantic recall; written by `AnalyzeFn`, backfilled by `SummarizeBackfillFn {mode:"embed"}` |
| Bedrock model | **Amazon Titan Text Embeddings V2** (`amazon.titan-embed-text-v2:0`) | Reliable Amazon embeddings (not Marketplace), 512-dim normalized |
| Bedrock model | **Amazon Nova Pro** generation for RAG (pinned, Nova Lite fallback) | Grounded answer over retrieved excerpts |
| Vector store | **Amazon S3 Vectors** index (cosine, dim 512); fallback = in-Lambda cosine over the DynamoDB `embedding` | kNN retrieval; the cosine fallback needs zero new infra |
| Guardrail | **Amazon Bedrock Guardrails** contextual grounding policy (optional managed; prompt-level gate ships first) | Drop/flag uncited claims, honesty footer |
| Lambda | `SemanticFn` (`semantic-search.js`) | `GET /semantic?q=` Titan-embed + kNN, same row shape as `/search` |
| Lambda | `AskFn` (`ask.js`) | `POST /ask` retrieve top-k then Nova Pro, cited answer + grounding gate |
| HTTP routes | `GET /search` -> 9 routes total: add `GET /semantic`, `POST /ask` | The second-brain query surface |

### Planned data flow

```mermaid
%%{init: {"flowchart": {"htmlLabels": true, "curve": "basis"}} }%%
flowchart LR
  classDef aws fill:#FF9900,stroke:#232F3E,color:#232F3E,stroke-width:2px;
  classDef bed fill:#01A88D,stroke:#063b34,color:#ffffff,stroke-width:2px;
  classDef data fill:#3334B9,stroke:#1b1b6f,color:#ffffff,stroke-width:2px;
  classDef neu fill:#FFD9A0,stroke:#B36B00,color:#5e3800,stroke-width:2px,stroke-dasharray:5 3;
  classDef edge fill:#ffffff,stroke:#232F3E,color:#232F3E,stroke-width:1.5px;

  web2(["Web app (Vercel)"]):::edge
  analyze2["AnalyzeFn (deployed)"]:::neu
  titan["Amazon Bedrock<br/>Titan Text Embeddings V2"]:::bed
  ddb2[("Amazon DynamoDB<br/>BuayaEvents + embedding")]:::data
  s3v["Amazon S3 Vectors<br/>cosine kNN"]:::aws
  sem["SemanticFn<br/>GET /semantic"]:::neu
  ask["AskFn<br/>POST /ask"]:::neu
  nova["Amazon Bedrock<br/>Nova Pro (grounded gen)"]:::bed
  guard["Amazon Bedrock Guardrails<br/>grounding gate"]:::bed

  analyze2 --> titan --> ddb2
  titan --> s3v
  web2 -- "search" --> sem --> s3v
  sem -. "fallback cosine" .-> ddb2
  web2 -- "question" --> ask --> titan
  ask --> s3v
  ask --> nova --> guard --> web2
  sem --> web2
```
