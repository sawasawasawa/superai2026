---
task: Brief BUAYA product description from repo + DB conversations for UI design
slug: 20260609-192825_product-description-for-ui
effort: Standard
phase: complete
progress: 11/11
mode: algorithm
started: 2026-06-09 19:28:25
updated: 2026-06-09 19:33:10
---

## Context

Kuan needs a brief, accurate product description of BUAYA so he can design the UI
with Claude Design. The description must be grounded in two sources: (1) the actual
deployed system in this repo (infra/ CDK stack, web/ recorder, ARCHITECTURE.md, the
hackathon constraint docs) and (2) the latest conversations stored in the DynamoDB
BuayaEvents table that concern the presentation and demo (Kuan has been recording
planning talk; those transcripts/analysis describe what the demo should show).

BUAYA is the deployed software entry: a satirical "constant surveillance courtroom"
that records real conversations, transcribes them live (Amazon Transcribe streaming
in-browser), re-transcribes async for quality (Transcribe batch + diarization),
post-processes with Claude on Bedrock (clean, tag, summarize, extract claims/people,
optional Exa people-search), and renders an in-character courtroom VERDICT. Note the
repo's planning prose discusses a "Mise" pivot, but the built+deployed artifact is
BUAYA; the description is about the real system.

This is a synthesis deliverable, not code. Output: one tight product-description doc
optimized for handing to a UI design tool (what it is, who it's for, the screens/flows,
the data each screen shows, the tone, the demo story). Brief is explicitly requested.

### Risks

- DB may have few/no rows explicitly about "presentation and demo"; must scan and judge relevance.
- Repo planning docs (Mise vs BUAYA) can mislead; ground on deployed infra/web, not superseded prose.
- Over-long output defeats "brief"; over-engineered process (many agents) is disfavored.
- Honesty constraints from RESEARCH/CRITERIA: do not claim "it learns every run" or live-only features.

## Criteria

- [x] ISC-1: Description states what BUAYA is in <=3 sentences
- [x] ISC-2: Target user / demo audience identified
- [x] ISC-3: Core loop (record -> transcribe -> analyze -> verdict) described
- [x] ISC-4: Each primary screen enumerated with its purpose
- [x] ISC-5: Data shown per screen listed (fields the UI renders)
- [x] ISC-6: Live vs async transcript distinction reflected in UI states
- [x] ISC-7: Courtroom verdict UI element specified (verdict, confidence, gotcha line)
- [x] ISC-8: Latest DB conversations scanned for presentation/demo content
- [x] ISC-9: Demo-narrative cues from DB folded into the description
- [x] ISC-10: Tone/aesthetic direction stated (satirical courtroom)
- [x] ISC-A1: No false capability claims (no "learns every run", no live-demo)

## Verification

- ISC-1..3,10,A1: PRODUCT_DESCRIPTION.md "What it is", "core loop", "Tone", "Honesty guardrails".
- ISC-4,5,6,7: "Screens & data" table + "Live vs async states" + "Verdict" row (verdict/confidence/evidence/gotchaLine).
- ISC-8: scanned 1003 BuayaEvents rows; 61 keyword hits, 25 strong demo/present hits.
- ISC-9: demo story folded from the buaya 2026-06-09 10:37 analyzed row (stage performance, big screen, second-brain boxes, Exa sponsor pitch).
- Capability check: Explore agent invoked via Task (product-surface synthesis); DB scan via Bash (CloudFormation + DynamoDB). Both real tool calls.

## Decisions

## Verification
