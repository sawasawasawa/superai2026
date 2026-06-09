# BUAYA — UI Design Handoff (Second Brain)

> Handoff for designing the BUAYA UI in Claude Design. The product is a wearable
> "second brain" for real conversations. This doc is organized around the **three screens**
> the app needs. Grounded in the deployed code (infra/ + web/) and the team's own demo-planning
> recording (BuayaEvents, 2026-06-09 10:37).

## What it is (context for the designer)

You clip on a mic (the 3D-printed crocodile pendant holding a DJI Mic Mini), talk to someone,
and BUAYA transcribes the conversation live, then organizes it into who you met, what matters,
the follow-up to send, and a satirical courtroom **verdict** on the talk. The operator is a
founder working a conference floor (SuperAI) who wants the machine to handle the memory and the
follow-through so they can close deals. "Buaya" = a slippery, watch-everything crocodile — the
mascot and the joke.

**Demo context that shapes every screen:** the demo is *performed live on stage* — two people
talk in front of a giant screen showing the app working in real time. So screens must be
**legible from across a room**, the AI should **animate in as visible "thinking"** (cards
popping as it extracts each piece), and the verdict should **land as a dramatic beat**. Assume
a presentation/stage mode is needed in addition to the normal laptop layout.

---

## The three screens

A simple top-level nav across: **① Assistant · ② Prep & Research · ③ Knowledgebase.**

```
①  ASSISTANT            ②  PREP & RESEARCH         ③  KNOWLEDGEBASE
   (during/after talk)     (before the talk)          (after, browse everything)
   record + live brain     who am I meeting,           the team's transcripts
                           research + goals + script
```

---

### ① Conversation Assistant — the main screen

**Purpose:** the live capture + second-brain-at-work screen. This is the hero and the stage-demo
screen. You record a conversation and watch the system transcribe and organize it in real time,
ending in a verdict and a ready-to-send follow-up.

**Layout, top to bottom:**
1. **Identity + record control** — "recording as: {userId}"; a big **Record / Stop** button;
   status pill: `idle · ● recording · reconnecting… · stopped · syncing N`.
2. **Live transcript** — captions stream in word-by-word. Unconfirmed words are muted
   (`partial`), confirmed words are full ink (`final`). Auto-scrolls. This is the largest
   element while recording.
3. **Second brain at work** — as the talk progresses, analysis cards animate in (this is the
   "boxes appearing" the team wants the audience to see):
   - **Summary** (≤2 sentences)
   - **Topics** (3–6 tag chips)
   - **People** — name chips; the first named person gets an **Exa research card** (title, company,
     url, snippet) — make this a hero element, not a footnote
   - **Claims** — checkable factual claims pulled from the talk
4. **Verdict — the signature beat** — a courtroom stamp/card: `GUILTY` or `NO_CASE`, a
   `confidence` 0–1 dial, `evidence` bullets, and a one-line in-character **gotcha line**.
5. **Conversation details** (appears after Stop) — tag **people involved** (add/remove chips)
   and a **follow-up email draft** (textarea, "Insert template", "Open in email app"), with Save.

**Live → analyzed state (must be visible):** a recording starts with only live captions and no
analysis. Seconds–minutes later the row **upgrades in place** — the rough transcript is replaced
by a clean, speaker-labeled (`spk_N:`) version and the analysis + verdict attach. Design an
explicit **"analyzing… → analyzed"** transition; never show a verdict before the pass finishes.

**Data this screen renders:** `liveText`, `text`, `status`, `durationMs`, `people[]`, `emailDraft`,
`analysis.{summary, topics[], claims[], people[], exa[]{title,url,text}}`,
`verdict.{verdict, confidence, evidence[], gotchaLine}`.

---

### ② Conversation Prep & Research — pre-meeting screen

> **Note:** this screen is being built right now in a separate worktree by another Claude session.
> Treat this as intent + the data it will likely surface; coordinate the exact components with that
> build. Design the shell so it slots beside ① and ③.

**Purpose:** the *before-the-conversation* counterpart to ①. You pick who you're about to meet and
the system preps you: researches the person and their company, clarifies your goals, and hands you
talking points so you "walk in already knowing what they're doing." Straight from the demo
recording: *"I want to come to this meeting already prepared… who are the right people to talk to…
and these are my three goals when I meet them."*

**Likely regions:**
1. **Target** — who/what you're meeting (a person or company name input).
2. **Research** — Exa-powered dossier on the person/company: what they do, recent activity, links.
   Same person-card visual language as ①'s Exa card for consistency.
3. **Your goals / ideal outcome** — a short editable list (e.g. sign a deal, get a referral, set a
   follow-up call).
4. **Prepared script / talking points** — generated angle + questions for the meeting.
5. **Hand-off to ①** — a "start recording with this context" action so the prep flows into the live
   assistant.

**Design direction:** calmer than ①, reads like a briefing card / one-pager. Reuse ①'s person-card
and chip components so prep and live capture feel like one product.

---

### ③ Knowledgebase — browse the team's conversations

**Purpose:** the shared memory. Everyone's recordings in one place to browse and search. **Today
this is just the transcripts list; more views get added later** — design the list to be the first
tab of a space that will grow.

**What exists now:**
1. **Browse list** — author filter (All / buaya / megan / stephane / kuan) + a topic-chip filter.
   Each session is a card:
   - meta line: `{userId} · datetime · duration · word count · in-KB / removed badge`
   - **summary** block (`analysis.summary`) or a "…pending…" state
   - **topic chips** (clickable to filter)
   - first-sentence **preview** (`analysis.preview`)
   - actions: **View full transcript** · **Add to / Remove from KB** (own recordings only)
2. **Full transcript expand** — fetches the full row, renders the diarized `spk_N:` transcript, with
   an **editable speaker-name map** (spk_0 → "Megan") and a save.
3. **Search** — one box, substring search across everyone's shared transcripts; hit cards show
   `{userId} · datetime` + the matched text.

**Data this screen renders:** browse projection (`userId, ts, type, shared, durationMs,
analysis.{summary,topics,words,preview}`); full event (`text`, diarized turns, `speakers` map);
search hits (`userId, ts, text`).

**Later (placeholder, design for growth):** people view, timeline, verdict gallery, follow-up tracker.

---

## Cross-cutting

**Tone / aesthetic.** Warm-paper brutalism meets satirical courthouse. Current palette in code:
parchment `#F5E6D3`, ink `#2D2D2D`, deep purple `#4A148C`, go-green `#00796B`, verdict-red `#B00020`.
UI copy is dry and utilitarian; the courtroom drama is concentrated in the verdict reveal and the
gotcha line. The croc is playful, the surveillance angle is winked at, never sinister.

**Honesty guardrails (keep out of UI copy).** It does not learn or self-improve. The Step Functions
"courtroom" (Watcher/Prosecutor/Judge) Lambdas are stubs — the real analysis + Exa + verdict run in
one Lambda (`AnalyzeFn`); don't imply a fully autonomous multi-agent pipeline. Stripe (a future
"lie-tax / Bailiff" charge on a GUILTY verdict) is a reserved secret, not wired — you may *gesture* at
a "pay the fine" affordance on the verdict card, but it does not function.
