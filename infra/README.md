# Relevnt infra (AWS CDK, TypeScript)

Core-first, deploys end to end with **stubbed agent logic** so the whole pipeline is live on day 1.
Layer the real intelligence (memory, Bedrock, Exa, Transcribe) into the Lambda stubs after.

## What's in this stack (all stable `aws-cdk-lib` constructs)

```
Web / wall  --WebSocket-->  live transcript tick in during a conversation
Browser stop()  --(WAV)-->  S3  -->  TranscribeBatchFn  -->  EventBridge  -->  AnalyzeFn (clean + enrich)
DynamoDB: connectionId -> userId   |   Secrets: Exa / Stripe   |   IAM: bedrock:Invoke*
```

The post-call analysis runs in a single Lambda, `AnalyzeFn`.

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
aws secretsmanager put-secret-value --secret-id buaya/exa-api-key --secret-string 'EXA_KEY'
```

The stack outputs `WebSocketUrl` (`wss://...`). Connect the web client / wall there to stream the
live transcript during a conversation.

## Where the real logic lives

The post-call analysis is one Lambda: `lambda/analyze.js` (`AnalyzeFn`) cleans the batch transcript,
enriches it, and runs an Exa people search. The live transcript path runs over the WebSocket; the
higher-accuracy async pass runs over S3 -> `TranscribeBatchFn` -> EventBridge -> `AnalyzeFn`
(see `ARCHITECTURE.md`).

## Layered next (not in core, see the architecture diagram)

- **Memory blackboard:** `aws-cdk-lib/aws-bedrockagentcore` `Memory` + S3 Vectors
  (`@cdklabs/generative-ai-cdk-constructs`). Fallback if a new construct fights you: a DynamoDB
  events table + direct S3 Vectors SDK calls (no construct dependency).
- **Transcribe streaming:** no CDK resource. Grant `transcribe:StartStreamTranscription` to the
  client's role and stream from the iPhone app via a presigned URL.
- **Optional Stripe (reserved):** a paid action wired after `AnalyzeFn` lands, reading
  `buaya/stripe-api-key`. Skipping it forgoes the "Best use of Stripe" prize track.

## Tracks

- **Infra (Mateusz):** this repo.
- **App (Kuan):** iPhone capture app + Vercel wall; connect to `WebSocketUrl`.
- **Product (Megan + Stephane):** pendant design + the .keynote demo (record the live transcribe +
  analysis flow) + the agentic-architecture disclosure.
