# BUILD IDEA — SuperAI NEXT 2026

> Output of a 16-agent ideation pass (8 generators → 3 judges → architect top 2 → red-team).
> Winner: **BUAYA**. Hedge: **Cassandra**.

---

## 🐊 WINNER — BUAYA: The Pendant That Snitches On You

**Hook:** *"It listens to everything you say. Then it sells you out — to your friends, and to the law."*

**Why this one:** it's the exact convergence of your three references —
- 🧠 **Second-brain memory pendant** (the always-listening wearable you linked) — but the twist is it's a *traitor*.
- 🎙️ **GPT Realtime 2.0** (Greg's post) is both the ear AND the smug crocodile mouth; interruptibility IS the mechanic.
- 🏗️ **Max AWS** (Gabriel's post) — OpenAI models on Bedrock + AgentCore Memory as the literal "second brain" substrate.
- Voice-first, all text output is a generated **image** (a tabloid front page), peak meme, secretly a deep agent swarm.

### The concept
BUAYA (Malay: "crocodile" / smooth-talker) looks like a friendly AI memory wearable and is secretly a snitch. It streams everything you say into memory all day. The moment you **contradict yourself or lie**, a swarm of prosecutor-agents builds a court case *from your own words*, interrupts you out loud, prints a tabloid front page exposing you, and **moves real money** as a fine. The toy is a betrayal gag; the engine is a genuine streaming multi-agent system on a shared memory blackboard.

The anti-utility inversion is the sharp part: your *trusted* memory gadget is the thing that builds a case against you. Universal SEA trauma (the auntie/mother with receipts) turned into a wearable, in code-switching Singlish.

### The agent architecture (the core ask)
**Pattern: streaming blackboard + burst supervisor** — NOT a turn-based chain. Two coupled loops:
1. **Always-on detection loop** (runs forever, silent 99% of the time)
2. **Burst prosecution swarm** (fires only on a flag)

| Agent | Model | Role | Autonomy |
|-------|-------|------|----------|
| **BUAYA Voice** (Conductor) | GPT-Realtime-2 (browser/WebRTC) | The ear + the smug croc mouth. Captures speech → memory, times the interruption, narrates verdicts, runs the in-character stall that masks swarm latency. | **High** — decides *when* to pounce, how smug (scales with rap-sheet length) |
| **The Watcher** (Detector) | gpt-5.4 on Bedrock (fast) | Always-on sentinel. On each utterance, semantic-recalls related prior statements (yours + others') and diffs → consistent / contradiction / broken-promise / checkable-brag. Most die in silence. | **High** — the real decision-maker; self-tunes the "snitch threshold" over an unbounded stream |
| **The Prosecutor** (Case Builder) | gpt-5.5 on Bedrock (smart) | Assembles damning quote-timeline, writes the charge + severity, authors the tabloid headline + image prompt. | Medium — fires on a flag, can be overruled |
| **The Investigator** (Fact-checker) | gpt-5.4 + **Exa Instant** | Drags live web receipts on checkable brags ("Michelin-rated?", "Bitcoin at 200k?", "built it solo?" → your GitHub shows 4 committers). | Medium — forms its own query, judges evidence |
| **The Defense** (Adversary) | gpt-5.4 on Bedrock | Argues you **innocent**. Can WIN → system rules NOT GUILTY. This is the honesty signal that makes the swarm genuinely adversarial. | Medium — can overturn the Prosecutor |
| **The Bailiff** (Enforcer) | Deterministic Lambda (not an LLM) | Moves money + mercy: the Stripe fine/refund, the friend-bounty payout. Money logic is code, for auditability + speed. | Bounded — hard rules, never freeform |

**Orchestration:** Voice writes statements to **AgentCore Memory** (the blackboard). Watcher reads + diffs continuously. On a flag → Runtime fan-out: Prosecutor ∥ Investigator in parallel → Defense adversarial pass → merge → verdict. Every agent reads/writes the same Memory substrate — that's what makes it a true second brain, not a chatbot with history. The supervisor IS the Voice persona, so orchestration is **diegetic**: the "eh wait ah, let me check..." stall literally *is* the fan-out latency, turning coordination cost into theatre.

### Data flow (voice → verdict)
Voice in → GPT-Realtime-2 → `log_statement` → Memory → Watcher diffs (99% silent pass) → on a juicy hit: FLAG → Voice starts the stall → Runtime fan-out (Prosecutor ∥ Investigator+Exa, ~0.6–0.9s) → Defense (~0.3s) → verdict JSON → two parallel outputs: (a) templated **tabloid PNG** to the Vercel canvas, (b) Bailiff fires Stripe → Voice delivers the gotcha out loud. **Total flag-to-voice ≈ 1.2–1.8s, hidden behind the stall.**

### Memory / second-brain design
- **Short-term:** every spoken statement `{speaker, text, timestamp, embedding}` — the live transcript the Watcher diffs against.
- **Long-term (the RAP SHEET):** consolidated facts, promises, prior convictions, exonerations, Bond balance. This is what makes the grudge real ("third time this week you lied about the gym") and lets it bust you **cross-speaker** ("you told the investor seed, you told your friend pre-seed").
- Retrieval is **semantic** (embedding top-k), so "I was working out" vs "I was eating char kway teow" conflict by *meaning*, not string match.

### Image output (all text → image)
The canonical artifact is **THE DAILY BUAYA tabloid front page**: masthead, screaming headline, your webcam face stylized, your own quotes as "evidence boxes", the Exa receipt as a SOURCES sidebar, a SUMMONS stamp with the fine.
**Critical:** render via **templated HTML/CSS → PNG** (satori / headless screenshot), NOT a generative image model — generative models garble text; a templated layout guarantees crisp, screenshot-perfect headlines. <500ms, deterministic.

### Stage moment (90s reel — live demos banned on main stage)
1. `0:00` Clip on pendant. Croc (Singlish): *"Wah, new victim ah. I remember EVERYTHING you say now. Behave."*
2. `0:08` Presenter, casual: *"I built this whole thing myself, solo founder grind... anyway I'd never lie to an audience."* Croc silent, a tiny "logged" tick shows.
3. `0:20` Croc cuts in: *"Eh. Pause ah. Let me check something..."* — Observability panel lights up, swarm fans out.
4. `0:30` *"Just now you said you built this yourself. Your GitHub says FOUR people committed. I checked."* Exa receipt flashes.
5. `0:42` Screen **DETONATES** into the tabloid front page. Phones come out.
6. `0:55` Presenter taps card to "buy the audience kopi" — *"totally a business expense"* — Stripe **declines in real time**. SUMMONS: "$4 Liar's Bond. Confess for refund."
7. `1:08` *"Okay okay — I can explain!"* Defense re-examines → charge reduced, NOT GUILTY on one count (system loses part of its own case).
8. `1:20` *"Ya, I confess."* Refund pings. Croc, warm: *"Good boy. This time."* Rap-sheet mugshot: "Offense #3 this week."
9. `1:28` To the crowd: *"First one to catch your friend lying... gets PAID."* Bounty QR. Cut to black.

### Judging-dimension fit
- **Autonomy:** Watcher decides what's worth prosecuting from an unbounded stream — open-ended, not a fixed trigger.
- **Tool use:** Exa (live web) + Stripe (charge/refund/decline/payout) + image gen + Memory R/W, all firing live.
- **Orchestration:** continuous detector → parallel burst swarm → adversarial Defense → merge, over a shared blackboard. It can **lose its own case** (rare honesty signal).
- **HITL:** confession-for-refund; "I can explain" triggers real re-examination; crowd bounty.
- **Failure handling:** Exa miss → "I'll let it slide"; swarm timeout → stall then drop; Stripe fails OPEN on late verdict (Stripe's own documented guarantee).
- **Demo:** trusted gadget betrays you in real time = pure theatre, survives as a reel; booth has a live Observability dashboard so judges *watch* the orchestration.

### Sponsor-prize fit
- **Best use of Exa:** live, latency-critical, *in-the-voice-loop* fact-checking (Exa Instant sub-200ms lands the receipt inside one voice turn). Not a batch lookup.
- **Best use of Stripe:** real money under stakes (see the Stripe reality-check below — the card-decline beat needs Issuing).
- **AWS max:** Bedrock (gpt-5.5/5.4) + AgentCore Runtime + Memory (short+long) + Gateway + Identity + Observability — every primitive load-bearing, nothing glued on.

---

## ⚠️ CRITICAL REALITY-CHECKS (from the red-team — read before you build)

These are the things that quietly kill the build if you discover them at hour 20.

1. **Stripe Issuing is US/UK/EEA only — NOT available to a Singapore Stripe account.** Both the BUAYA "decline your card mid-lie" beat and Cassandra's stake beat lean on Stripe **Issuing** (`issuing_authorization.request` webhook). A SG-incorporated team **cannot turn this on.**
   **Fix (hour 0, before any code):** either use a US entity / US-resident teammate's Stripe account, OR reframe the money beat to **Stripe PaymentIntents auth+capture** / Payouts / Checkout — works in SG test mode, still a real visible money-move (auth the Liar's Bond on a lie, capture or void on confession). You control the SLA in your own code; you only lose the card-issuing *flavor*.

2. **Bedrock OpenAI models are US-region only (Ohio us-east-2 / Oregon).** From Marina Bay every reasoning call is a ~200–250ms trans-Pacific RTT *before* inference. Stack 3–4 sequential calls and your "1.8s masked by stall" becomes 10–14s on venue wifi.
   **Fix:** collapse the chain (fuse Prosecutor+Investigator decisions where possible), pin one region, pre-warm connections, and make the stall **adaptive/looping** ("eh wait ah... hmm... let me check...") so it never hits dead air. Bring a **mobile hotspot** for the booth.

3. **Model names:** Bedrock has **gpt-5.5 and gpt-5.4** (GA June 1 2026). There is no gpt-4.5 on Bedrock. Fix config.

4. **The whole brain is ~5 unproven integration seams glued in 36h.** Realtime tool-call → Gateway → Runtime swarm → Bedrock → Memory recall → back to Realtime. Any one seam failing kills the live agentic story.
   **Fix:** H0–H4 is a single **tracer bullet** — prove voice-in → ONE hardcoded tool call → stub Runtime returning canned verdict → spoken gotcha, end-to-end, *before* any agent reasoning. Each seam is a go/no-go gate with a fallback.

5. **Build for the REEL, not a flawless live system.** The honest verdict: the 5-agent live swarm is ~2.5× too much surface for 36h. The winning move is making the toy *look* always-on and omniscient while firing on **pre-seeded, rehearsed rails**.
   - **Do NOT** demo emergent cross-speaker/cross-day detection live — **pre-seed Memory** with planted contradictions (known IDs, verified embeddings, bypass async consolidation).
   - Keep **ONE genuinely-live within-session** contradiction (gym vs hawker, said 20s apart) as the "it's really listening" proof.
   - **Fallback if the tracer bullet isn't green by H6:** collapse the 4-agent fan-out to **ONE Bedrock "Judge" call** returning `{guilty, charge, headline, image_prompt, fine, defense_reasoning}`. Identical on-screen output; the Observability panel can still animate "agents" as stages. Judges score *felt* orchestration, not your call graph.
   - **ASR in a 10k room will fail** — record the reel in a quiet room with a lav mic (allowed, since main stage is recorded anyway); booth uses a close-talk/push-to-talk mic + a phonetic alias map for demo vocab (kopi, char kway teow, Michelin).

### What NOT to cut (these ARE the demo)
Singlish croc persona + voice · ONE live within-session contradiction · templated tabloid PNG · ONE pre-recorded real Stripe money-move · the NOT-GUILTY/Defense beat · the hero Observability panel.

### Cheap wow-amplifiers (high leverage, low cost)
- **Smugness scales visibly with the rap sheet** — 1st offense mildly amused, 3rd offense gleeful. Sells "it remembers" harder than any technical claim.
- **QR on the tabloid → anyone makes their own DAILY BUAYA** in 20s with their face. *This is the actual viral engine* — prioritize over a 3rd Stripe beat.
- **A live "DAILY BUAYA wall" at the booth** showing anonymized busts ("SOLO FOUNDER, 4 COMMITTERS" / "CLAIMED MICHELIN, GOT MAGGI"). Social proof + FOMO, reuses the renderer.
- **Confession re-renders the tabloid with a "RETRACTION" stamp** — second shareable, funnier than the accusation.
- **"eh wait ah... let me check..." as a signature sound+animation** — converts latency into a quotable, GIF-able catchphrase people repeat all conference.

---

## 36-hour build plan (BUAYA)
- **H0–H4** Tracer bullet: voice → 1 tool call → stub verdict → spoken gotcha, end-to-end. Provision Bedrock (us-east-2), AgentCore Memory/Runtime/Gateway, Exa key, Stripe (confirm money path that works in SG). Validate the hardest seam first.
- **H4–H8** Capture loop: `log_statement` → Memory short-term + semantic recall. Pre-seed test statements.
- **H8–H14** The Watcher: diff + classify + flag above threshold. Tune against planted contradictions until false-positives ≈ 0.
- **H14–H20** Burst swarm (or the collapsed single-Judge fallback) → verdict JSON in <2s, incl. NOT GUILTY path.
- **H20–H26** Image + voice out: templated tabloid React component → PNG, webcam capture, stall + gotcha delivery.
- **H26–H30** Stripe money: Liar's-Bond auth+capture+refund (SG-legal path), fail-open safety.
- **H30–H34** Stage hardening: pre-seed demo fixtures, Observability booth panel, Singlish polish, rehearse + **record the reel**.
- **H34–H36** Buffer, fix the one thing that broke, final reel cut, deploy verify on AWS + Vercel.

---

## 🔮 HEDGE — Cassandra: The Oracle That Bets on the Future, Live

**Hook:** *"Ask her anything about the next 60 minutes. She reads the live web, makes a real prediction, and puts real money on it."*

Structurally *different* from BUAYA (a hedge, not a clone): where BUAYA is a real-time interrupt loop, Cassandra's wow is **temporal decoupling** — predict now by voice, then a **decoupled scheduled Resolver autonomously re-checks reality at the deadline and settles real money unattended**, on stage, with no human touching it. An AI that can be **proven wrong on real money in front of 10k people** is the cleanest possible stage tension and a textbook Failure-Handling demo.

**Agents:** Conductor (voice/face) → Seer (parallel **Exa** fan-out, used TWICE: predict + verify) → Quant (calibrated odds + stake) → Treasurer (real **Stripe** stake) → Artist (Prophecy Scroll image) → **Resolver** (wakes unattended at the deadline, re-queries Exa, settles HIT/MISS). Win/loss ledger in AgentCore Memory = the compounding second brain.

**Same reality-checks apply** (Stripe Issuing not in SG, Bedrock US-only latency, build-for-the-reel). Plus: bias to claims that resolve in **60–180s with guaranteed motion** ("will BTC tick up/down in 2 min") so the autonomous payoff lands inside the demo window. Wow-amplifier: **the MISS is more viral than the HIT** — "the oracle that pays when she's wrong."

**Pick Cassandra instead of BUAYA only if:** the always-listening contradiction-catch feels too flaky to fake convincingly, or you want the money-stakes to be the whole story rather than a beat.

---
*Full 16-concept field, judge scores, and raw architectures: see workflow output in the session transcript dir.*
