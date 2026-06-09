# Event-Driven Closed-Loop Agents — Research Report

> Deep-research pass (111 agents, 28 sources fetched, 25 claims adversarially verified, 7 killed). Confidence-tagged. The question: where are event-driven closed loops genuinely useful — on a second-brain/voice substrate — vs. hype, for a solo builder / hackathon.

## The single most important finding (read this first)
The strong, verified evidence is for **three things**: (1) real-world **event triggers** firing the loop, (2) **durable orchestration** (event-sourced execution that survives failure), and (3) the **orchestrator→specialist→subagent topology**. The romantic part — *"a closed loop that gets measurably better every run because an eval-gate feeds performance back"* — is **thin and largely undocumented in production.** The research could not verify a named company running an eval-gate that demonstrably stops slop AND improves run-over-run. So: **design for the proven parts (trigger + orchestration + memory), treat "it learns every run" as aspiration, not a feature you can claim.**

## Proven archetypes (these win hackathons AND map to real business value)
All four cluster in the same place — bounded, high-value, parallelizable back-office/GTM work:
- **Back-office document processing** — *Province* (AWS hackathon 2nd place): Bedrock + Claude multi-agent pipeline extracts data, explains calcs, auto-fills IRS Form 1040. [HIGH] This is your tax-platform wheelhouse.
- **Sales/RevOps SDR** — *SalesShortcut* won the **GRAND PRIZE** of the Google ADK Hackathon (10,400+ participants): automated lead-gen → research → proposal → outreach. [HIGH]
- **Support ticket triage→resolve→verify** — the canonical trigger pattern ("ticket created → orchestrate long-running process with durable state"). [HIGH]
- **Compliance/monitoring** — *DORA Gatekeeper* (IBM watsonx): watch a data source (vendor contracts) → analyze → flag. [HIGH] *(Note: its "autonomous enforcement in <30s" claim was REFUTED — the topology is real, the autonomy claim is not.)*

Source: cloud.google.com ADK results; aws-agent-hackathon.devpost.com; lablab.ai; skywork.ai.

## The architecture that makes them work
- **Orchestrator→specialist→subagent.** Anthropic measured a **90.2% lift** over a single agent on research tasks. [HIGH] **But heavily caveated:** ~80% of that is just raw token spend (~15x more tokens than chat), and Anthropic says it performs **poorly for tasks needing shared context or tight dependencies** (most coding, most linear workflows). ~40% of multi-agent pilots fail when misapplied to dependent work. → Use the fleet only for **parallelizable, breadth-first** work.
- **Durable execution (event sourcing).** Temporal/Step Functions persist each step as an immutable event so completed LLM calls aren't re-run, the workflow resumes after failure, and retries (incl. LLM rate-limits) are auto-managed. [HIGH] This is what makes a long loop production-grade vs. a fragile script. (AWS APN + Temporal docs.)
- **Event trigger.** The loop is fired by an event, not a human. Strongest concrete primitive: **Microsoft Copilot Studio / Dynamics 365 emit an "End of conversation" event** (`Conversation.EndReason = CUSTOMER_HANGUP`) at every call's end — a deterministic trigger for a post-call loop. [HIGH] (Microsoft, Apr 2026.)

## Where the second-brain / company-brain memory is the UNLOCK (not decoration)
Only where **cross-event / longitudinal context is the bottleneck.** Clearest proof: clinical AI scribes — feeding longitudinal patient history **more than doubled note completeness (40.4 → 82.9)** vs. ambient voice capture alone. The structural lesson: **a voice/ambient interface without a memory substrate is structurally insufficient** for any task where history matters. [MEDIUM — vendor-funded (Navina), non-peer-reviewed; direction solid, magnitude suspect.]
→ Your llm-wiki / company-brain is the **moat**, but only for use cases where "what happened before" changes the answer. Memory vendor landscape for agents: Letta, Zep, Mem0, LangMem (agentmarketcap.ai). "Company brain as a competitive moat" thesis: falconer.com, colrows.com.

## Where realtime voice (GPT Realtime 2) is LOAD-BEARING (not a gimmick)
Voice earns its place only when it's the **trigger** or the **action surface** of the loop — never as "a copilot that suggests a line."
- **Trigger:** inbound **SIP call → `realtime.call.incoming` webhook → fires the loop.** Native MCP + SIP phone support shipped. [HIGH]
- **Action surface:** the agent makes/transfers real phone calls, runs MCP tool-calls. Tool-calling jumped to **66.5% vs 49.7%** (ComplexFuncBench), making voice a reliable tool-calling node. ~250ms latency, single-model audio-in/out preserves nuance. [HIGH, vendor-self-reported] (OpenAI.)
- **Human-in-the-loop handback:** voice as the approval/override step in an otherwise-autonomous loop (livekit.com).

## The dead ends (confirmed) — what NOT to build
- **"Copilot that listens to your call and suggests a line" (Cluely-style).** Crowded, derivative, optimizes the demo axis that's least predictive of real value. [Confirmed dead end — autoapplier.com, thesummitai/medium.]
- **Meme toys (BUAYA).** Demoable, zero durable value.
- **Open loops with loose standards.** Burn insane tokens → slop machine. Closed/bounded is what runs on a normal budget.
- **Hackathon-win ≠ production value.** Stanford-led review of 84 papers: **83% measure technical metrics, only 15% combine technical + human dimensions** — a fundamental disconnect between benchmark success and deployment value. [HIGH] (arxiv 2506.02064.)

## ⚠️ Claims that were REFUTED in verification (do NOT repeat these)
- Klarna "$40M / 2.3M conversations" production payoff — **refuted.**
- EcoLafaek "80 person-hours → 30s, 65% cost cut" — **refuted.**
- DORA Gatekeeper "autonomous enforcement, blocks vendors in <30s without human approval" — **refuted** (only the topology survived).
- "Agentic AI returns <25% of forecasts / 70-80% ROI drop" — **refuted.**
- The specific "LLM-as-judge eval-gate = single 0.0-1.0 call against a 5-criterion rubric" recipe — **refuted** (eval-gating is sound in principle; this exact mechanism isn't source-confirmed).
- Cognition's "don't build multi-agents, they're too fragile" — **also refuted** (so the fleet topology stands, scope-bounded).

## The recommended shape for a solo builder / hackathon (synthesis)
Fuse your three tech bets into the **proven** pattern, not a meme and not a Cluely clone:

> **An event fires (a phone call ends, a document arrives, a CRM status flips) → a bounded fleet (orchestrator → specialists) does the back-office or post-call work → an eval-gate stops slop → it hands back to a human → and every run writes to the company-brain so the next firing is richer.**

The wedge that's defensible *because* you have the memory substrate and most people don't: **move the value from *during* the interaction (crowded "copilot") to *the event after it* (proven "post-call/post-event loop").** Voice handles the conversation; the **hang-up event** fires the closed loop; the **company-brain** makes run N+1 better than run N (this is the one place the "compounding" story is honest — richer context, not magic self-improvement).

Best-fit archetypes for you specifically: **(1)** post-call back-office loop for a professional-services workflow (tax/sales — your domains), **(2)** document-arrival processing loop (your tax-platform wheelhouse, Province-proven), **(3)** inbound-voice-triggered intake-and-route loop.

## Open questions the research couldn't close
- No independent/peer-reviewed proof that memory makes run N+1 measurably beat run N (only that it improves single-run context).
- No named production company with a verified eval-gate-that-stops-slop-and-feeds-back.
- No head-to-head isolating voice's marginal value vs. a text/webhook trigger on the same task.

---
*Sources (28 fetched): OpenAI gpt-realtime; Anthropic multi-agent-research-system; AWS APN Temporal+AgentCore; Microsoft Dynamics post-call triggers; Google ADK hackathon results; AWS AI Agent hackathon; IBM watsonx (lablab.ai); Stanford eval review (arxiv 2506.02064); Confluent event-driven agents; Inngest durable execution; falconer/colrows/nanothoughts company-brain; agentmarketcap memory vendors; fiercehealthcare clinical-scribe study; livekit HITL voice; cognition.ai (refuted); autoapplier/medium Cluely critiques.*
