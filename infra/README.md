# Relevnt infra (AWS CDK, TypeScript)

Core-first, deploys end to end with **stubbed agent logic** so the whole pipeline is live on day 1.
Layer the real intelligence (memory, Bedrock, Exa, Transcribe) into the Lambda stubs after.

## What's in this stack (all stable `aws-cdk-lib` constructs)

```
iPhone app / wall  --WebSocket-->  Ingest Lambda  --start-->  Step Functions "courtroom"
                                                               Watcher -> Choice -> Prosecutor -> Judge -> Push
Push Lambda  --@connections-->  back to the client (verdict)
DynamoDB: connectionId -> userId   |   Secrets: Exa / ElevenLabs / Stripe   |   IAM: bedrock:Invoke*
```

The Step Functions graph IS the orchestration visual for the agentic-architecture disclosure.

## One-time setup

```bash
cd infra
npm install
npx cdk bootstrap            # once per account+region (uses your AWS creds)
```

**Manual AWS step with no CloudFormation resource:** enable Anthropic Claude model access once
per account (Bedrock console -> Model access, or the `PutUseCaseForModelAccess` API). Everything
else is code.

## Deploy / iterate / tear down

```bash
npx cdk synth                       # render CloudFormation (no creds needed)
npx cdk deploy                      # full deploy
npx cdk deploy --hotswap            # code-only Lambda changes in SECONDS (skips CloudFormation, no rollback risk)
npx cdk destroy                     # clean teardown of the whole stack
```

After deploy, set the secret values:

```bash
aws secretsmanager put-secret-value --secret-id buaya/exa-api-key        --secret-string 'EXA_KEY'
aws secretsmanager put-secret-value --secret-id buaya/elevenlabs-api-key --secret-string 'ELEVENLABS_KEY'
```

The stack outputs `WebSocketUrl` (`wss://...`). Connect the iPhone app / wall there and send
`{"transcript":"I was at the gym this morning"}` on the default route; the verdict comes back on the socket.

## Where to add the real logic (the only files you edit)

| File | Stub today | Make it real |
|------|------------|--------------|
| `lambda/watcher.ts` | opens a case on any text | Claude Haiku gate over transcript + memory recall |
| `lambda/prosecutor.ts` | canned evidence + 0.86 | S3 Vectors / AgentCore Memory recall + Exa fact-check |
| `lambda/judge.ts` | threshold verdict | Claude (Bedrock) verdict + line, then ElevenLabs / Nova Sonic audio |
| `lambda/ingest.ts` | starts the state machine | (usually unchanged) |
| `lambda/push.ts` | posts verdict to socket | (usually unchanged) |

## Layered next (not in core, see the architecture diagram)

- **Memory blackboard:** `aws-cdk-lib/aws-bedrockagentcore` `Memory` + S3 Vectors
  (`@cdklabs/generative-ai-cdk-constructs`). Fallback if a new construct fights you: a DynamoDB
  events table + direct S3 Vectors SDK calls (no construct dependency).
- **Transcribe streaming:** no CDK resource. Grant `transcribe:StartStreamTranscription` to the
  client's role and stream from the iPhone app via a presigned URL.
- **Optional Bailiff -> Stripe lie-tax:** add a Bailiff Lambda after Judge that reads
  `buaya/stripe-api-key` and charges. Skipping it forgoes the "Best use of Stripe" prize track.

## Tracks

- **Infra (Mateusz):** this repo.
- **App (Kuan):** iPhone capture app + Vercel wall; connect to `WebSocketUrl`.
- **Product (Megan + Stephane):** pendant design + the .keynote demo (record the Step Functions
  graph firing) + the agentic-architecture disclosure.
