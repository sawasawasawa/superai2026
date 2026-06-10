# Relevnt: product and UX design

The product is a wearable second brain for real conversations. You clip on a mic (a 3D printed crocodile pendant holding a DJI Mic Mini), talk to someone, and Relevnt transcribes the conversation live, then organizes it into who you met, what matters, the follow-up to send, and a courtroom style verdict on the talk. The operator is a founder working a conference floor who wants the machine to handle the memory and the follow through so they can close deals.

The app is organized around a simple three way top level navigation, matching the conversation loop in the [README](../README.md).

```
1  ASSISTANT              2  PREP AND RESEARCH        3  KNOWLEDGEBASE
   (during / after talk)     (before the talk)          (after, browse + chat)
   record + live brain       who am I meeting,           the team's transcripts
                             research + goals + script    + grounded RAG chat
```

---

## 1. Conversation Assistant (the main screen)

The live capture and second-brain-at-work screen. You record a conversation and watch the system transcribe and organize it in real time, ending in a verdict and a ready to send follow-up.

Top to bottom:

1. **Identity and record control.** "recording as: {userId}", a large Record / Stop button, and a status pill (`idle`, `recording`, `reconnecting`, `stopped`, `syncing N`).
2. **Live transcript.** Captions stream in word by word. Unconfirmed words are muted (`partial`), confirmed words are full ink (`final`). Auto scrolls. This is the largest element while recording.
3. **Second brain at work.** As the talk progresses, analysis cards appear: a summary (two sentences or fewer), topic chips, people chips (the first named person gets an Exa research card), and checkable claims.
4. **Verdict.** A courtroom style card: `GUILTY` or `NO_CASE`, a confidence dial, evidence bullets, and a one line in character line. This is the signature beat.
5. **Conversation details** (after stop). Tag the people involved and review a follow-up draft (with "insert template" and "open in email app"), then save.

**Live to analyzed transition.** A recording starts with only live captions and no analysis. Seconds to minutes later the row upgrades in place: the rough transcript is replaced by a clean, speaker labelled (`spk_N`) version and the analysis and verdict attach. The transition from "analyzing" to "analyzed" is explicit; the verdict never shows before the pass finishes.

Data this screen renders: `liveText`, `text`, `status`, `durationMs`, `people[]`, `emailDraft`, `analysis.{summary, topics[], claims[], people[], exa[]}`, `verdict.{verdict, confidence, evidence[], gotchaLine}`.

## 2. Conversation Prep and Research (before the meeting)

You pick who you are about to meet and the system preps you: it researches the person and their company, clarifies your goals, and hands you talking points so you walk in already knowing what they are working on.

Regions:

1. **Target.** Who or what you are meeting (a person or company name, or a LinkedIn URL).
2. **Research.** An Exa powered dossier on the person or company: what they do, recent activity, links. Same person card visual language as the Assistant screen.
3. **Your goals.** A short editable list (sign a deal, get a referral, set a follow-up call).
4. **Prepared script.** Generated angle and questions for the meeting, as an editable checklist.
5. **Hand off to the Assistant.** A "start recording with this context" action so the prep flows into the live assistant, where the Live Copilot tracks the checklist.

If the person's name is ambiguous, the Scout agent returns candidates and the screen asks the human to pick before generating the brief.

## 3. Knowledgebase / Wall (the shared memory)

Everyone's recordings in one place to browse and, more importantly, to ask.

1. **Browse list.** Author filter and topic chip filter. Each conversation is a card: recorder, small date and time, people chips, a concise summary. Cards are clickable and open the full diarized transcript in a clean reading view.
2. **Full transcript.** The diarized `spk_N` transcript rendered as speaker attributed bubbles, with the inferred speaker names resolved.
3. **Chat with the knowledgebase.** Instead of keyword search, you ask a question. The Ask agent retrieves the relevant conversations and answers with citations and an honesty footer. Source chips under the answer are clickable and open the underlying transcript in a popover, so every claim is one tap from its evidence. When a chat starts, the conversation cards collapse to the bottom and the thread takes the screen, with the composer pinned at the bottom like a normal chat interface.

Data this screen renders: the browse projection (`userId, ts, type, shared, durationMs, analysis.{summary, topics, words, preview, people}`); the full event (`text`, diarized turns, `speakers` map); and the Ask response (`answer, grounded, mode, sources[], footer`).

---

## Cross cutting

**Tone and aesthetic.** Warm paper brutalism meets satirical courthouse. Palette: parchment, ink, deep purple, go green, verdict red. UI copy is dry and utilitarian; the courtroom drama is concentrated in the verdict reveal. The croc is playful; the surveillance angle is winked at, never sinister.

**Honesty guardrails (kept out of UI copy).** It does not learn or self improve. The Step Functions courtroom Lambdas are scaffolding; the real analysis, Exa enrichment, and verdict run in one Lambda (`AnalyzeFn`); the UI does not imply a fully autonomous multi-agent pipeline. ElevenLabs (spoken verdict) and Stripe (a charge on a guilty verdict) are reserved: the affordances may be gestured at, but they do not function. See [AGENTIC_ARCHITECTURE.md](../AGENTIC_ARCHITECTURE.md) for the full honest scope.
