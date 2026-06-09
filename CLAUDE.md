# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

Working directory for **SuperAI NEXT 2026** — a 36h agentic-AI hackathon at Marina Bay Sands (hack 12pm Tue 9 Jun → submit 11:59pm Wed 10 Jun, demos Thu 11 Jun). Solo entry by Kuan.

It is **mostly planning prose, not a software codebase**. The docs are the source of truth and were produced by multi-agent ideation/red-team/research passes — read them before proposing changes. There are two distinct deliverables tracked here:

1. **Mise** — the *chosen* hackathon software build (no code written yet; spec only).
2. **BUAYA case** (`buaya_case/`) — the *only* actual code: a parametric 3D-printable pendant case. This is the physical prop, separate from the software entry.

## The documents (read in this order)

| File | Role | Read it to know |
|------|------|-----------------|
| `HACKATHON_CRITERIA.md` | Hard constraints | Judging dims, mandatory **Agentic Architecture Disclosure**, deadline, slide rules (.ppt/.keynote only, live demos banned → embed a screen recording), prize tracks (Top 5, Best use of Exa, Best use of Stripe). |
| `MISE.md` | The chosen concept | Post-call back-office closed loop: `CALL_ENDED` event → agent fleet → **eval-gate** → human approve → company-brain write. The "one thing to get right" is the grounding gate + before/after number. |
| `SUBMISSION.md` | The plan of record | Reverse timeline (T-0 backward), end-state deliverables, the mandatory disclosure text, cut-line discipline. **This supersedes the others where they conflict** — it's the assembled spec. |
| `BUILD_IDEA.md` | Superseded prior winner | The BUAYA *software* concept (the snitch pendant) + Cassandra hedge. The pivot to Mise replaced this as the software build; BUAYA survives only as the physical case. Don't build from here without checking it's still current. |
| `RESEARCH_CLOSED_LOOPS.md` | Evidence base | What's provable vs. hype about event-driven closed loops. Constrains honest claims in the disclosure (e.g. "it learns every run" is unverified — don't claim it). |

### Non-negotiables for the software build (from the red-team — do not cut)
The visible **eval-gate rejection** of a slop draft · a golden set with **known-bad cases** · a transcript-grounded **before/after number** · the honesty footer. These four are the differentiation; everything else (AWS deploy, live Stripe, live voice) is droppable under the cut-line.

### Hard reality-checks baked into the plan
- **Stripe Issuing is not available to a SG account** — money beats must use PaymentIntents auth/capture, not card issuing.
- **Bedrock OpenAI models (gpt-5.5 / gpt-5.4) are US-region only** — ~200-250ms trans-Pacific RTT per call; collapse chains, pin region.
- Build for the **recorded reel**, not a flawless live system (live demos are banned anyway).

## BUAYA case (the only code)

Parametric 3D model of a crocodile pendant case for the **DJI Mic Mini transmitter** (26.55 × 26.06 × 15.96 mm). Built with `trimesh` CSG primitives — fully parametric, watertight, single-piece, print-ready. All tunable dimensions are constants at the top of `croc_case.py`.

```bash
# regenerate the STL + preview render (writes BUAYA_DJI_MicMini_Case.stl + BUAYA_preview.png)
./.venv-cad/bin/python buaya_case/croc_case.py

# render a fit cross-section to verify the mic seats correctly
./.venv-cad/bin/python buaya_case/sections.py

# standalone preview render
./.venv-cad/bin/python buaya_case/preview.py
```

The CAD venv is `.venv-cad/` (already provisioned — `numpy` + `trimesh`). Always invoke its interpreter directly as shown; do not rely on an activated shell.

**Tuning the fit** — edit the constants block at the top of `croc_case.py`, then re-run:
- `CLEAR` (0.6) — slide-fit clearance per side; mic too tight/loose.
- `BACK_T` (1.6) — thickness of the thin back panel the mic's clip clamps onto (the latch mechanism). Tune to the clip gap.
- `EYE_X` / `EYE_Z` — move the pupil bores to sit over the real status LEDs.
- `ADD_BAIL` (False) — set True to add a lanyard loop.

See `buaya_case/README.md` for the full fit/print guide.

## Notes

- **No git repo** and **no software code yet** for Mise — if you start the build, the plan-of-record file tree is in `SUBMISSION.md` (`mise-postcall`: Bun/TS fleet + eval-gate + Vercel UI, Python call-surface reusing `call-copilot`).
- Mise reuses existing assets outside this repo: `call-copilot` (Python audio/transcript loop), `agency-product-0/customers/gp/` (the company-brain target + the Laurent test transcript), and `claude-evals` (the eval-gate *pattern* only — its graders are tax-doc classifiers, not reusable for open-set post-call generation).
