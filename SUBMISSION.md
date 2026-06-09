# Mise — SuperAI NEXT submission package (working backward from the deadline)

> **Clock:** hacking began ~12pm Tue 9 Jun · **SUBMIT by 11:59pm Wed 10 Jun** (~36h solo). Demos/judging Thu 11 Jun.

---

## ⬛ THE END STATE — what exists at 11:59pm Wed (this is the target)

Four things, three of which are the literal required deliverables:

| # | Deliverable | What it is for Mise |
|---|---|---|
| 1 | **Public GitHub repo** | `mise-postcall` — Bun/TS fleet + eval-gate + Vercel UI, Python call-surface reusing call-copilot. README leads with the embedded demo + the **Agentic Architecture Disclosure**. |
| 2 | **Live project link** | Vercel-hosted **handback review UI** showing a completed run on the Laurent call: the 4 deltas, the 3 DRAFT artifacts, the gate verdict **including a REJECTED attempt + its reason**, then the PASSED version, one-click Approve → richer-prep panel. A "Replay this run" button re-fires the loop in-browser. |
| 3 | **Slides (.ppt/.keynote on Google Drive)** | 12 slides, dark/terminal aesthetic, the **90s screen-recording embedded directly** (no YouTube link). Hero slide = the gate rejection. Stands alone as a silent reel. |
| 4 | **Agentic Architecture Disclosure** (mandatory) | The 6 required answers — written, in the README + on slide 11. *This is the most-judged text.* |

**Prize targets:** Top 5 (deployed on AWS+Vercel) · Best use of Exa (the Forager's one cited call) · Best use of Stripe (the Closer's real DRAFT deposit link).

**The one thing that, if missing, makes it all theater:** the eval-gate **visibly rejecting a real piece of slop** (a hallucinated commitment / a fabricated $25K price when the brain says $18K) on the Laurent transcript, then passing a clean draft — plus a **transcript-grounded before/after number**. Build that 10% first; it makes the other 90% credible.

---

## 🎬 The demo (the 90s recording — live demos are banned, this IS the demo)
Recorded in **replay mode** off the Laurent `.wav` (no live STT — that's the #1 failure risk). Beats:
`0:00` call hangs up (real `copilot.py:280` Ctrl+C → `CALL_ENDED`) · `0:07` Maître-D loads the brain · `0:13` 4 extractors fan out in parallel · `0:22` Surveyor forces the **$18K ($5K/$13K) before/after number** · `0:30` Closer drafts follow-up + SOW + Stripe link · **`0:37` THE HERO: gate REJECTS a draft that hallucinated "Eric approved" (not in transcript) → bounce → retry → PASS** · `0:50` one-click approve · `0:58` Archivist writes the brain (ungrounded line dropped) · `1:08` next call opens already knowing the baseline + "has Eric aligned?" + the owed SOW.
**Non-negotiable shot:** the rejection (0:37–0:50). If anything gets re-taken, it's that. Use the real `claude-evals` offline-mock numbers (95.7% vs 84.9%, pass^k 90.3%) so they're reproducible. VO recorded separately in a quiet room. Keep a last-good cached mp4 on the desktop as a deadline fallback.

---

## 📋 THE MANDATORY DISCLOSURE (paste into README + slide 11)

- **Agent Overview:** 8 agents — Maître-D (orchestrator, Sonnet) + 4 parallel extractors [Scribe=CRM delta, Surveyor=before/after metric (hard-fails if none), Quartermaster=commitments w/ owner+due, Forager=Exa enrichment], all Haiku · Closer (drafts, Sonnet) · Inspector (the eval-gate, Haiku graders + Sonnet judge) · Archivist (brain writer, Haiku, grounding-gated).
- **Autonomy & Decision-Making:** agents run autonomously up to the gate; full autonomy to *do work* and to *refuse* (hard-fail/drop/decline); **zero** autonomy to ship — that crosses the Inspector gate then a human click.
- **Actions & Tool Use:** typed surface (AgentCore Gateway) scoped per agent — CRM read/write, **Exa** search (Forager only, cited), **Stripe** draft invoice (Closer, DRAFT only), brain read/append (Archivist only). GPT Realtime = call surface + hang-up trigger, zero analysis.
- **Orchestration:** event-sourced; fan out ONLY the 4 genuinely-independent extractors; chain everything dependent (Closer needs all 4 → Inspector needs a draft → human → Archivist). "Multi-agent loses on dependent work, so we don't fake it."
- **Human-in-the-Loop:** exactly one gate, placed *after* the machine eval-gate — the human reviews quality/intent, not correctness drudgery; sends + brain-writes are downstream of the click.
- **Failure Handling:** Surveyor hard-fails w/o a number (won't invent one); Inspector bounces slop with a reason, max 2 retries then escalates; Archivist's grounding gate drops any fact not traceable to the transcript; AgentCore Runtime survives the approval pause.
- **Demo & Presentation:** embedded screen-recording (rules-compliant), built on the provable replay core so it can't fail on stage.
- **Honest scope:** proven on ONE real engagement (GP/Laurent); "the record deepens + the gate holds quality constant → richer-not-noisier," NOT self-improving; built solo in ~36h.

---

## ⏪ THE REVERSE PLAN — backward from 11:59pm Wed to right now

> Ordering rule from the red-team: **the gate + golden-set + before/after number come FIRST** (your ego-exposing 10%, the exact part your meta-pattern skips). Trigger second. Plumbing third. Polish last.

| T-minus | Window | Must be TRUE by the end of this block |
|---|---|---|
| **T-0** | **11:59pm Wed** | **SUBMITTED:** repo public, live link loads, deck (.ppt/.keynote w/ embedded mp4) on Google Drive. |
| T−2h | Wed ~8–10pm | Frozen + dry-run: clone the repo clean, open the live link, play the video *inside* the deck, disclosure present. Upload deck. Buffer. |
| T−6h | Wed ~2–8pm | **Record the 90s video** (replay mode), VO in a quiet room, cut, **embed in the deck**, build the 12 slides. Hero = the rejection. |
| T−12h | Wed ~8am–2pm | **Deploy:** Vercel handback UI live + fleet on AWS (Bedrock + AgentCore Memory). Write README + paste the Disclosure. Live link works. |
| T−18h | overnight → Wed 8am | **Full replay loop end-to-end** on the `.wav`: gate wired in (FAIL→bounce→retry), handback UI, Archivist brain-write (grounding-gated), `before-after.md`. All proof artifacts generated. *(sleep somewhere in here)* |
| T−24h | Tue ~8pm–midnight | **Trigger + spine:** `emit CALL_ENDED` at `copilot.py:280`; Bun orchestrator reads it → fans out 4 extractors (Haiku/`claude -p`) → chains Closer. Event → fleet → drafts works. |
| **NOW → +8h** | **Tue noon–8pm** | **THE ONE THING.** Build `eval/golden/postcall-golden.json` **with known-bad cases** (hallucinated commitment, invented number, fabricated $25K price, off-transcript fact) + the `grounding-grader.ts` + `judge.ts` ship-bar. **Prove the gate visibly rejects a slop draft and passes a clean one on the Laurent transcript** → produces `gate-rejection.log` + `eval-report.md`. This de-risks the entire submission. |

**Fuel that already exists (no need to build):** `live-recording-laurent-2026-03-31.wav`, the GP brain (`agency-product-0/customers/gp/STATUS.md` with the $18K/$5K/Eric facts), `call-copilot` (the `:280` hook + `load_prep()`), and `claude-evals` (the gate pattern).

### Cut-line discipline (if behind at any checkpoint)
**Drop, in this order:** live GPT Realtime call (replay the `.wav`) → live Stripe send (show the DRAFT) → full AWS AgentCore deploy (a Vercel page + replay loop still demos it; AWS is the Top-5 upgrade) → 5 specialists down to 3 (drafter + commitment + brain-writer; fold the metric into the brain-writer).
**NEVER drop:** the visible gate rejection · the golden set with known-bad cases · the before/after number · the honesty footer. Those four ARE the differentiation.

---
*Detail: deck slides, full disclosure, storyboard shot-list, and repo file-tree are in the workflow output; this is the assembled submission spec.*
