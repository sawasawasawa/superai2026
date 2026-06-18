// Live Conversation Agent (thin slice): the real-time tier.
//
// Why this runs on Vercel and not AWS: it is the interactive, latency-critical part of Relevnt.
// The durable work (batch diarization, analysis, embeddings, RAG) stays on AWS Bedrock in
// us-west-2 where ~200ms trans-Pacific latency is fine. This loop has to react while people are
// still talking, so it runs at the Vercel edge near the venue and routes generation through the
// Vercel AI Gateway: one provider-agnostic key, no direct provider key required. This is the same
// gateway the RAG endpoint (infra/lambda/ask.js) uses, so no standalone provider key is ever
// needed in this codebase: the Vercel AI Gateway holds the provider credentials.
//
// Contract:  POST { delta: string, topics: [{name, status}] }
//   -> { topics: [{name, status:'open'|'done'}], suggestion: string|null, rationale: string }
// It is fail-soft: a missing gateway key or any error returns the prior topic state with a null
// suggestion, so the caller's UI never breaks.

import { z } from 'zod';

export const config = { runtime: 'edge' };

const Schema = z.object({
  topics: z
    .array(
      z.object({
        name: z.string(),
        status: z.enum(['open', 'done']),
      }),
    ),
  suggestion: z.string().nullable(),
  rationale: z.string(),
});

// Vercel AI Gateway (provider-agnostic, OpenAI-compatible). Set AI_GATEWAY_API_KEY in the Vercel
// project env. LIVE_AGENT_MODEL picks the gateway model id (creator/model); the default is a Claude
// model through the gateway. Override it with any model the gateway lists (a faster one suits this
// real-time tier). Only the gateway key is needed.
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const GATEWAY_KEY = process.env.AI_GATEWAY_API_KEY || '';
// Lean: this is the highest-frequency model path in the app; Haiku-class keeps it near-free.
const MODEL = process.env.LIVE_AGENT_MODEL || 'anthropic/claude-haiku-4.5';

const SYSTEM =
  'You are a live conversation copilot listening to a meeting in real time. ' +
  'You receive the current list of discussion topics (with done/open status) and a NEW slice of transcript since the last update. ' +
  'Update the topic list: mark a topic done when the group reached a decision, assigned an action, or clearly moved on; keep it open otherwise; add any genuinely new topic that just came up. ' +
  'Then decide the single most useful NEXT topic to raise: an expected-but-missing point, or a thread that was opened and dropped. ' +
  'If the conversation is flowing well and nothing is needed, return null for the suggestion. ' +
  'Be conservative: only suggest when there is a real gap, and keep every topic name short.';

const OUTPUT_SPEC =
  '\n\nReturn ONLY a minified JSON object, no prose, of the exact shape: ' +
  '{"topics":[{"name":string,"status":"open"|"done"}],"suggestion":string|null,"rationale":string}.';

// Tolerant JSON extraction (mirrors ask.js): the model may wrap the object in stray text.
function parseLoose(s: string): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    /* fall through */
  }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(s.slice(a, b + 1));
    } catch {
      /* give up */
    }
  }
  return null;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    /* empty body -> treated as no delta below */
  }
  const delta = String(body?.delta || '').slice(0, 4000);
  const topics = Array.isArray(body?.topics) ? body.topics.slice(0, 40) : [];

  // Nothing new said: echo state back cheaply, no model call.
  if (!delta.trim()) return json({ topics, suggestion: null, rationale: 'no new speech' });

  // Fail-soft: with no gateway key configured, echo state rather than erroring.
  if (!GATEWAY_KEY) return json({ topics, suggestion: null, rationale: 'live agent not configured' });

  try {
    const r = await fetch(GATEWAY_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${GATEWAY_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: SYSTEM },
          {
            role: 'user',
            content:
              'CURRENT TOPICS (JSON):\n' +
              JSON.stringify(topics) +
              '\n\nNEW TRANSCRIPT SINCE LAST UPDATE:\n' +
              delta +
              OUTPUT_SPEC,
          },
        ],
        temperature: 0.2,
        max_tokens: 500,
        response_format: { type: 'json_object' },
      }),
    });
    if (!r.ok) throw new Error(`gateway HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const data: any = await r.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const parsed = Schema.safeParse(parseLoose(content));
    if (!parsed.success) throw new Error('model output failed schema');
    return json(parsed.data);
  } catch (e: any) {
    // Fail-soft: keep the conversation going, never surface a hard error to the UI.
    return json({ topics, suggestion: null, rationale: 'live agent unavailable', error: String(e?.message || e) });
  }
}

function json(obj: unknown, status = 200): Response {
  return cors(
    new Response(JSON.stringify(obj), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
}

function cors(res: Response): Response {
  res.headers.set('access-control-allow-origin', '*');
  res.headers.set('access-control-allow-methods', 'POST, OPTIONS');
  res.headers.set('access-control-allow-headers', 'content-type');
  return res;
}
