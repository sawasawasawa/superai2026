# P0 Hero Slice — Researched follow-up + Exa OSINT

The thin end-to-end slice that *is* the demo for Pillar 1 (conference wingman). Build this first; everything else decorates it.

## Flow

```
recording -> transcript (+ participants[])           [exists: recorder + Transcribe]
  -> POST /spaces/{space_id}/followup { transcript, person? }
       1. Listener: claims -> KB (reuse ingest)        [#19]
       2. Profiler:  Exa OSINT on `person`  -> dossier  [#26]
       3. Researcher: Exa on topics/claims  -> facts    [#21]
       4. Scribe:    compose email (Claude)  -> draft    [#20]
  -> { emailDraft, dossier, citations[] }
  -> web UI: editable draft + dossier card + source links + Send/Copy   [#23]
```

## Endpoints (lock these contracts first)

```
POST /spaces/{space_id}/ingest
  body:  { transcript: string, participants: [{ speakerLabel, personId?, name? }] }
  reply: { claimsAdded: number }

POST /spaces/{space_id}/followup
  body:  { transcript: string, person?: { name, hints? } }
  reply: { emailDraft: string, dossier: Dossier, citations: Citation[] }
```

## Agents

### Profiler (Exa OSINT) — #26
Input: a person's name (+ optional hints: company, what they do, from the transcript).
Tooling: Exa. Use `category:"people"` / company / news, `type:"fast"`, and `/contents maxAgeHours:0` for recent items. (Websets is the upgrade for a richer dossier; `/search`+`/answer` is enough for P0.)
Output (structured, `generateObject`):
```ts
Dossier = {
  name: string,
  role?: string, company?: string,
  summary: string,            // 2-3 sentences, who they are
  recent?: string[],          // recent posts / news / talks
  talkingPoints?: string[],   // hooks for the follow-up
  sources: Citation[]
}
```
Guardrail: public professional info only; if confidence is low, return `summary: "limited public info"` rather than guessing.

### Scribe (compose) — #20
Input: transcript + dossier + researched facts.
Does: extract action items / commitments / open questions from the chat, then write a warm, specific follow-up email that (a) references what was actually discussed, (b) answers an open question with an Exa-sourced fact/link, (c) proposes a concrete next step.
Output: `{ subject, body, citations[] }`. Editable in the UI.

### Researcher — #21 (can be folded into Scribe via tools for P0)
For each open question / claim worth a link, call Exa `/answer` (cited) or `/search`+`/contents`. Expose Exa to the agent as tools (AI SDK `tool()` or the Exa MCP server at `https://mcp.exa.ai/mcp`) so it researches autonomously, that autonomous multi-call tool use is the agentic-depth + Best-use-of-Exa story.

## Implementation notes
- LLM: Claude on Bedrock via the Vercel AI SDK (`@ai-sdk/amazon-bedrock`), `generateObject` for Dossier + email, `tool()` for Exa. Optionally route via Vercel AI Gateway.
- Keys: `EXA_API_KEY` in AWS Secrets Manager (#9), never in the repo.
- Cheap path: Haiku for extraction/Profiler, Sonnet for the final email.
- Demo on yourselves: record a 60-second chat, hit Draft, show the dossier + researched email live (recorded for the stage).

## Consent / framing
Public professional data only (web, company sites, news, profiles, papers). Pitch as "a briefing on someone you just met + your follow-up, drafted for you." Recording is consented. This is the line between superpower and surveillance, say it explicitly in the pitch.
