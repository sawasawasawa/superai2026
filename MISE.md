# Mise — the post-call back-office closed loop

> *Mise en place* — in a kitchen, everything is prepped before service, and every plate is inspected at "the pass" before it leaves. Mise does the back-office after a call, and an eval-gate inspects every artifact before it reaches you.

**One-liner:** When a sales/advisory call hangs up, Mise runs the back-office for you — a bounded agent fleet writes the CRM, captures a before/after number, drafts the follow-up + proposal + invoice, an eval-gate kills the slop, you approve in one click, and every run makes the next call's prep richer.

**Positioning:** *"The work starts when the call ends."* Cluely whispers in your ear **during** the call (crowded, creepy, low-trust). Mise touches **nothing** live — the hang-up event fires the loop, every output passes a quality gate before a human sees it, and it gets richer per call via the company-brain. Not-Cluely on all three axes.

---

## The agent fleet
`CALL_ENDED event` → **Maître-D** (orchestrator, loads the company-brain) → **4 PARALLEL extractors** → **Closer** (sequential) → **Inspector** (eval-gate) → **human handback** → **Archivist** (brain write).

| Agent | Model | Job | Parallel? |
|---|---|---|---|
| **Maître-D** | Sonnet/Bedrock | Receives event, loads prior brain record, plans + dispatches, joins results, routes to gate then handback | orchestrator |
| **Scribe** | Haiku | Transcript → clean CRM/record delta (stage, status, next-action) | ‖ parallel |
| **Surveyor** | Haiku | **Forces a before/after number** out of every engagement (the gap-closer); hard-flags "NO BASELINE" | ‖ parallel |
| **Quartermaster** | Haiku | Extracts every commitment (owner + due date), closes prior open ones | ‖ parallel |
| **Forager** | Haiku + Exa | Enriches named entities from the call via live web, cited | ‖ parallel |
| **Closer** | Sonnet | Drafts follow-up + 1-page SOW + (if CLOSE stage) Stripe deposit link — all DRAFT | sequential (needs all 4) |
| **Inspector** | Bedrock judge | **The eval-gate.** Grades drafts; PASS → handback, FAIL → bounce to Closer (max 2 retries) | sequential |
| **Archivist** | Haiku | After approval, commits deltas to the company-brain, append-only, deduped | sequential |

Only the 4 extractors fan out (genuinely independent). Everything downstream is dependent → chained, not fanned (the failure mode Anthropic flagged: multi-agent loses on dependent work, ~15× tokens).

## What it reuses (≈70% wiring, not a rewrite)
- **call-copilot** (Python): audiotee→whisper→transcript, `load_prep()` as the brain-injection point, `merge_intel()` as the Archivist's dedup, and `copilot.py:280` KeyboardInterrupt as the literal hang-up hook (swap `print` → `emit CALL_ENDED`).
- **llm-wiki / agency-product-0/customers/<slug>/** (STATUS.md + CONTEXT.md + promises): the company-brain write target, untouched in shape.
- **claude-evals**: the eval-gate *pattern* (golden set + layered graders + ship-bar). ⚠️ see brutal truth #2.

---

## ⚠️ THE BRUTAL TRUTHS (read these before you build anything)
The red-team verified these on your disk. They're the reason to trust the rest.

1. **The hang-up trigger does not exist yet.** `copilot.py` is `while True` + `Ctrl+C`. The single most load-bearing piece of the whole archetype — the event that fires the fleet — is currently a keyboard interrupt. You're not "building on" a closed loop; you're adding the loop. **Build a real terminal event first** (GPT Realtime session-end / WebRTC disconnect → webhook). Never demo a manual button as "the hang-up event."

2. **claude-evals grades tax docs, not post-call artifacts.** Its golden set is IR8A/GST/NOA labels; its graders are closed-set classification. Post-call output is open-set generation — a regex grader **cannot** catch a hallucinated commitment. You reuse the *architecture*, not the graders. Saying "I'll reuse my eval harness" is 60% honest; be precise or a judge catches it.

3. **You don't have the call volume.** ~3–5 real transcripts, **one** repeat customer (GP/Laurent). A "company-brain that gets richer each call" is data-starved: you can demo N=2 for one relationship, you cannot *run* this as daily agency infra. **This is a job-artifact + hackathon entry, not yet daily infrastructure.** Sell it as *"here's the loop, proven on a real engagement, here's the mechanism that makes it compound"* — never *"this runs my agency."*

4. **This architecture is a trap for your exact meta-pattern.** It has a LOT of satisfying 90% plumbing (orchestrator, fan-out, durable execution, AgentCore) and a tiny, unglamorous, ego-exposing 10% that is the *entire point*: the grounding grader that actually rejects slop, a golden set with known-bad cases, and the before/after metric. You can spend 30 hours on the plumbing and arrive at hour 35 with no golden set and no measured number — **another 90%-done non-proof.** The surface area itself is the trap.

5. **Compounding has a downside the upside-story ignores.** The Archivist writing a hallucinated "fact" into the brain poisons *every future call's* prep. The defense — and the line that turns your biggest weakness into your most credible beat: **"context only gets richer if it gets righter"** — a grounding gate on every brain-write.

## THE ONE THING TO GET RIGHT
**The grounding gate + the before/after number — built FIRST, in the first 8 hours, before any plumbing.**
- A grader that checks: *is every claim / commitment / number / date in this draft traceable to a span in the transcript?* Seed the golden set with 2–3 **known-bad** outputs (a hallucinated commitment, an unsupported brain-fact) the gate **must** reject.
- On stage and in the portfolio, **show the gate REJECTING a bad run**, then passing a good one. A gate that only ever passes is theater; a visible rejection is your proof of life — and the single most anti-Cluely thing you can show (Cluely has no quality gate).
- Then **one** measured before/after: your manual after-call work (time-to-follow-up, commitments captured, lag) vs. the loop's. That rejection + that number is the exact ego-exposing 10% you habitually skip.

---

## Smallest version this week (no live voice, no AWS, no Stripe)
Replay-mode loop, end-to-end on one real client:
1. `emit_call_ended()` at `copilot.py:280` → writes `CALL_ENDED{slug=gp, transcript_path, intel_log}`.
2. One Bun/TS orchestrator: watch for the event → 4 parallel extractors (Bedrock Haiku or even `claude -p`) → Closer sequential → drafts to `customers/gp/drafts/`.
3. Wire claude-evals as the gate with a **6-example post-call golden set (incl. known-bad)** + the grounding grader.
4. Handback = a one-screen review markdown; "approve" = you commit it.
5. Archivist appends to `gp/STATUS.md` + `CONTEXT.md` via `merge_intel` dedup.
6. Run it against `live-recording-laurent-2026-03-31.wav`.

That alone proves the whole loop (event → fleet → gate → handback → brain write) and produces a real before/after number for the GP engagement. GPT Realtime + AgentCore + Stripe are the **hackathon upgrade pass**, not the core proof.

## 36-hour cut-line discipline
If time runs short: drop GPT Realtime (replay the .wav), drop Stripe (show draft-invoice as text), cut to **3 specialists** (drafter + commitment-extractor + brain-writer; fold the metric into the brain-writer). **Never** drop the eval-gate, the known-bad golden set, the visible on-stage rejection, or the metric. Those four ARE the differentiation.

## Hackathon stage beat (90s)
End a 60s mock call on stage (GPT Realtime) → **hang up** → fleet fans out live on a feed → **eval-gate REJECTS one slop draft on screen**, bounces, retries, PASSES → handback card → tap Approve → punchline: *"next call with this client opens already knowing the $4,800 baseline, the open consent question, and the Friday commitment. Richer every run."* The dark screen during the call + the visible rejection = obviously-agentic, obviously-not-Cluely.
**Genuine sponsor fit:** AWS Bedrock + **AgentCore Memory IS the company-brain** (headline prize to target — a real reference app, not a logo-slap); GPT Realtime runs the call + fires the trigger; Stripe mints the real deposit link (maps to your actual SOW kickoff-invoice step); Exa = one enrichment specialist, used sparingly.

## First customer: Genomic Prediction (Laurent Tellier)
Not close. It's your only active engagement, you already have a recorded call, you already hand-maintain their longitudinal brain (the 10KB STATUS.md *is* this product done by hand, with multi-day lag), and the deal is stalled on bandwidth/decision-friction — exactly what an after-call loop dissolves. **The play: don't pitch GP a new product — run Mise on the GP relationship itself, then show Laurent the output as the wedge that unsticks the deal.** It de-risks his build (proof in hand, not a spec) and demonstrates the PHI-careful, eval-gated, provable posture he said he cares about. Second-best if GP stays cold: your aitax.sg tax-advisor clients (regulated intake + forced before/after + the eval-gate ships day-one for that vertical).

## Closes which gaps
- **Closure-to-proof (your #1):** Surveyor makes a before/after number a *required* output; the gate hard-fails without it. The proof you habitually skip is produced automatically and can't be silently dropped.
- **Evals gap:** claude-evals stops being a tax-doc demo and becomes a live quality gate on real client artifacts — *"I gate my agents' outputs in production"* beats *"I built an eval harness."*
- **Triple purpose:** genuinely useful (your real post-call drudge work), a provable FDE/job artifact (event-driven + durable + eval-gated + before/after metric = the exact Anthropic-Support/OpenAI-FDE skill set), and a clean SuperAI NEXT entry.
