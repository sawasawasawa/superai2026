// Live Conversation Agent (thin slice) — the real-time tier.
//
// Why this runs on Vercel and not AWS: it is the interactive, latency-critical part of BUAYA.
// The durable work (batch diarization, analysis, embeddings, RAG) stays on AWS Bedrock in
// us-west-2 where ~200ms trans-Pacific latency is fine. This loop has to react while people
// are still talking, so it runs at the Vercel edge near the venue and uses a globally-fast
// provider (Groq) through the Vercel AI SDK. The AI SDK also gives us a typed, schema-checked
// object out of the box (generateObject + zod) and keeps the model key server-side.
//
// Contract:  POST { delta: string, topics: [{name, status}] }
//   -> { topics: [{name, status:'open'|'done'}], suggestion: string|null, rationale: string }
// It is fail-soft: any provider error returns the prior topic state with a null suggestion, so
// the caller's UI never breaks.

import { groq } from '@ai-sdk/groq';
import { generateObject } from 'ai';
import { z } from 'zod';

export const config = { runtime: 'edge' };

const Schema = z.object({
  topics: z
    .array(
      z.object({
        name: z.string().describe('short topic label, 2 to 5 words'),
        status: z
          .enum(['open', 'done'])
          .describe('done when the group reached a decision, assigned an action, or clearly moved on; otherwise open'),
      }),
    )
    .describe('the running list of discussion topics with their state'),
  suggestion: z
    .string()
    .nullable()
    .describe('the single next topic worth raising (an expected-but-missing or dropped thread), or null if the conversation is flowing and nothing is needed'),
  rationale: z.string().describe('one short sentence: why this suggestion, or why none'),
});

const MODEL = process.env.LIVE_AGENT_MODEL || 'llama-3.3-70b-versatile';

const SYSTEM =
  'You are a live conversation copilot listening to a meeting in real time. ' +
  'You receive the current list of discussion topics (with done/open status) and a NEW slice of transcript since the last update. ' +
  'Update the topic list: mark a topic done when the group reached a decision, assigned an action, or clearly moved on; keep it open otherwise; add any genuinely new topic that just came up. ' +
  'Then decide the single most useful NEXT topic to raise: an expected-but-missing point, or a thread that was opened and dropped. ' +
  'If the conversation is flowing well and nothing is needed, return null for the suggestion. ' +
  'Be conservative: only suggest when there is a real gap, and keep every topic name short.';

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

  try {
    const { object } = await generateObject({
      model: groq(MODEL),
      schema: Schema,
      system: SYSTEM,
      prompt:
        'CURRENT TOPICS (JSON):\n' +
        JSON.stringify(topics) +
        '\n\nNEW TRANSCRIPT SINCE LAST UPDATE:\n' +
        delta,
      temperature: 0.2,
      maxTokens: 500,
    });
    return json(object);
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
