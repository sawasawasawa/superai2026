/**
 * BRIEFER-CORE (plain module, not a Lambda handler).
 *
 * Calls Amazon Bedrock (Converse API) to produce a structured pre-meeting brief
 * and an editable action checklist from a scout dossier.
 *
 * Returns: { briefing: string, checklist: [{ id, text, status: 'open' }] }
 *
 * Designed to receive a pre-created Bedrock client and modelId from the caller
 * (prep.js) so it never reads env vars or creates SDK clients.
 *
 * Imported by: prep.js
 */

const { ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');

const RETRYABLE = [
  'AccessDeniedException',
  'ThrottlingException',
  'ServiceUnavailableException',
  'ModelNotReadyException',
  'ModelTimeoutException',
];

/**
 * @param {{
 *   dossier: object,
 *   intent: string,
 *   template?: 'networking'|'sales'|'recruiting'|'fundraising'|'interview',
 *   profile?: object,
 *   priorEvents?: object[],
 *   bedrock: import('@aws-sdk/client-bedrock-runtime').BedrockRuntimeClient,
 *   modelId: string,
 * }}
 * @returns {Promise<{ briefing: string, checklist: Array<{ id: string, text: string, status: 'open' }> }>}
 */
async function brief({ dossier, intent, template, profile, priorEvents, bedrock, modelId }) {
  const prompt = buildPrompt({ dossier, intent, template, profile, priorEvents });

  let rawText = '';
  try {
    const r = await sendWithRetry(bedrock, new ConverseCommand({
      modelId,
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 1500, temperature: 0.3 },
    }));
    rawText = (r.output.message.content || []).map((c) => c.text || '').join('').trim();
  } catch (e) {
    console.error('briefer-core: Bedrock call failed', e && e.message);
    return fallback(intent);
  }

  return parseModelOutput(rawText, intent);
}

// --- Prompt builder ---

function buildPrompt({ dossier, intent, template, profile, priorEvents }) {
  const d = dossier || {};
  const p = profile || {};

  const templateGuidance = template ? TEMPLATE_GUIDANCE[template] || '' : '';

  const dossierSection = [
    d.name ? `Name: ${d.name}` : '',
    d.role ? `Role: ${d.role}` : '',
    d.company ? `Company: ${d.company}` : '',
    d.summary ? `Summary: ${d.summary}` : '',
    d.recent && d.recent.length ? `Recent activity: ${d.recent.join('; ')}` : '',
    d.talkingPoints && d.talkingPoints.length ? `Talking points: ${d.talkingPoints.join('; ')}` : '',
  ].filter(Boolean).join('\n');

  const profileSection = [
    p.name ? `Your name: ${p.name}` : '',
    p.role ? `Your role: ${p.role}` : '',
    p.company ? `Your company: ${p.company}` : '',
    p.bio ? `Your bio: ${p.bio}` : '',
    p.defaultGoals ? `Your default goals: ${JSON.stringify(p.defaultGoals)}` : '',
  ].filter(Boolean).join('\n');

  const priorSection = priorEvents && priorEvents.length
    ? `Prior interactions:\n${priorEvents.slice(0, 3).map((e) => `- ${e.text || JSON.stringify(e)}`).join('\n')}`
    : '';

  return [
    'You are a professional relationship advisor preparing someone for an upcoming meeting.',
    '',
    'PERSON DOSSIER:',
    dossierSection || '(limited public information available)',
    '',
    profileSection ? `YOUR PROFILE:\n${profileSection}` : '',
    priorSection ? `\n${priorSection}` : '',
    '',
    `MEETING INTENT: ${intent || 'general networking'}`,
    templateGuidance ? `\nCONTEXT TYPE: ${templateGuidance}` : '',
    '',
    'Produce a short, sharp pre-meeting brief and a practical checklist (3-7 items) tailored to the intent.',
    '',
    'IMPORTANT: Reply ONLY with valid JSON in this exact shape (no markdown, no prose outside the JSON):',
    '{',
    '  "briefing": "<2-4 sentence brief: who this person is, what matters, and the key angle for this meeting>",',
    '  "checklist": [',
    '    { "id": "c1", "text": "<specific action or talking point>", "status": "open" },',
    '    ...',
    '  ]',
    '}',
  ].filter((line) => line !== null).join('\n');
}

const TEMPLATE_GUIDANCE = {
  networking: 'Building a professional relationship; focus on mutual value and genuine connection.',
  sales: 'Selling a product or service; focus on their pain points and your value proposition.',
  recruiting: 'Recruiting this person; focus on their motivations, career goals, and fit.',
  fundraising: 'Raising funds; focus on their investment thesis, portfolio, and decision criteria.',
  interview: 'Job interview (you or them); focus on relevant experience, culture fit, and key questions.',
};

// --- Output parser ---

function parseModelOutput(rawText, intent) {
  // Strip markdown code fences if the model wrapped the JSON.
  let cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed.briefing !== 'string' || !Array.isArray(parsed.checklist)) {
      throw new Error('unexpected shape');
    }
    // Normalize checklist items: ensure id and status fields are present.
    const checklist = parsed.checklist.slice(0, 7).map((item, i) => ({
      id: String(item.id || `c${i + 1}`),
      text: String(item.text || ''),
      status: 'open',
    })).filter((item) => item.text.length > 0);

    if (checklist.length === 0) throw new Error('empty checklist');

    return { briefing: parsed.briefing, checklist };
  } catch (e) {
    console.warn('briefer-core: JSON parse failed, using fallback. Raw:', rawText.slice(0, 200));
    return fallback(intent);
  }
}

// --- Fallback for when parsing or Bedrock call fails ---

function fallback(intent) {
  const base = [
    { id: 'c1', text: 'Review their LinkedIn profile before the meeting', status: 'open' },
    { id: 'c2', text: 'Prepare a clear one-sentence summary of your ask or offer', status: 'open' },
    { id: 'c3', text: 'Think of two questions to ask them', status: 'open' },
  ];
  return {
    briefing: `Limited public information available. Prepare by researching them directly. Intent: ${intent || 'general meeting'}.`,
    checklist: base,
  };
}

// --- Retry helper (same pattern as clean-transcript.js) ---

async function sendWithRetry(client, cmd, tries = 5) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await client.send(cmd); }
    catch (e) {
      lastErr = e;
      if (!RETRYABLE.includes(e && e.name)) throw e;
      await new Promise((res) => setTimeout(res, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

module.exports = { brief };
