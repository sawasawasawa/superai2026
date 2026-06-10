/**
 * SCOUT-CORE (plain module, not a Lambda handler).
 *
 * Builds a structured person dossier using Exa:
 *   - LinkedIn URL path: POST /contents to pull profile text + summary,
 *     then a light POST /search for recent news/posts.
 *   - Name-only path: POST /search with category:'people'; if one clear
 *     winner emerges return a dossier, otherwise return a candidates list
 *     so the caller can ask the user to disambiguate.
 *
 * Designed for PUBLIC professional information only.
 * Never throws to the caller; all Exa failures return a low-confidence dossier.
 *
 * Imported by:
 *   - scout.js (Lambda handler)
 *   - prep.js  (conversation prep agent, added in a later chunk)
 */

const EXA_CONTENTS_URL = 'https://api.exa.ai/contents';
const EXA_SEARCH_URL = 'https://api.exa.ai/search';
const FETCH_TIMEOUT_MS = 12000;

/**
 * @param {{ person: { name?: string, linkedin?: string, hints?: string }, exaKey: string }}
 * @returns {Promise<{ dossier?: object, candidates?: object[] }>}
 */
async function scout({ person, exaKey }) {
  if (!person || (!person.name && !person.linkedin)) {
    return { dossier: emptyDossier('no person info provided') };
  }
  if (!exaKey) {
    return { dossier: emptyDossier('no Exa key available') };
  }

  try {
    if (person.linkedin) {
      return await scoutByLinkedIn(person, exaKey);
    }
    return await scoutByName(person, exaKey);
  } catch (e) {
    console.error('scout unexpected error', e && e.message);
    return { dossier: emptyDossier('unexpected error during scout') };
  }
}

// --- LinkedIn path ---

async function scoutByLinkedIn(person, exaKey) {
  let contentsResult = null;
  try {
    contentsResult = await exaPost(EXA_CONTENTS_URL, {
      urls: [person.linkedin],
      text: { maxCharacters: 2000 },
      summary: true,
    }, exaKey);
  } catch (e) {
    console.warn('scout /contents failed', e && e.message);
  }

  const item = contentsResult && contentsResult.results && contentsResult.results[0];

  // Light recency search alongside the LinkedIn contents.
  let recentItems = [];
  if (person.name || (item && item.title)) {
    const searchName = person.name || (item && item.title) || '';
    if (searchName) {
      try {
        const recency = await exaPost(EXA_SEARCH_URL, {
          query: searchName + ' news announcement',
          type: 'fast',
          category: 'people',
          numResults: 3,
          contents: { summary: true, highlights: true },
        }, exaKey);
        recentItems = (recency && recency.results) || [];
      } catch (e) {
        console.warn('scout recency search failed', e && e.message);
      }
    }
  }

  if (!item && recentItems.length === 0) {
    return { dossier: emptyDossier('limited public info') };
  }

  return { dossier: buildDossier(item, recentItems) };
}

// --- Name search path ---

async function scoutByName(person, exaKey) {
  const query = [person.name, person.hints].filter(Boolean).join(' ');
  let searchResult = null;
  try {
    searchResult = await exaPost(EXA_SEARCH_URL, {
      query,
      type: 'fast',
      category: 'people',
      numResults: 5,
      contents: { summary: true, highlights: true },
    }, exaKey);
  } catch (e) {
    console.warn('scout /search failed', e && e.message);
    return { dossier: emptyDossier('limited public info') };
  }

  const results = (searchResult && searchResult.results) || [];
  if (results.length === 0) {
    return { dossier: emptyDossier('limited public info') };
  }

  // One strong match: only one result, OR the top result is clearly ahead.
  if (results.length === 1 || isTopResultClear(results)) {
    return { dossier: buildDossier(results[0], results.slice(1)) };
  }

  // Multiple plausible matches: return candidate list for disambiguation.
  const candidates = results.map((r, i) => ({
    id: r.url || String(i),
    title: r.title || '',
    company: extractCompany(r),
    location: extractLocation(r),
    url: r.url || '',
    image: r.image || (r.favicon || ''),       // profile photo if Exa returned one
    snippet: (firstHighlight(r) || r.summary || '').slice(0, 280),
  }));
  return { candidates };
}

// --- Dossier builder ---

function buildDossier(primary, supplementary) {
  if (!primary) return emptyDossier('limited public info');

  const allHighlights = [
    ...flatHighlights(primary),
    ...supplementary.flatMap(flatHighlights),
  ];

  const role = extractRole(primary);
  const company = extractCompany(primary);

  // Derive talking points from highlights (deduplicated, capped at 5).
  const talkingPoints = dedup(allHighlights).slice(0, 5);

  // Recent items from supplementary sources.
  const recent = supplementary
    .map((r) => r.title || r.url || '')
    .filter(Boolean)
    .slice(0, 4);

  const sources = [primary, ...supplementary]
    .filter((r) => r && r.url)
    .map((r) => ({ title: r.title || r.url, url: r.url }))
    .slice(0, 6);

  const summary = (primary.summary || '').trim() || 'limited public info';

  return {
    name: primary.title || '',
    role: role || '',
    company: company || '',
    summary,
    recent,
    talkingPoints,
    sources,
  };
}

function emptyDossier(reason) {
  return {
    name: '',
    role: '',
    company: '',
    summary: reason || 'limited public info',
    recent: [],
    talkingPoints: [],
    sources: [],
  };
}

// --- Signal-strength heuristic ---

// Returns true when the top result is clearly stronger than the second.
// Simple proxy: the top result has both a summary and at least one highlight,
// while no other result has a summary.
function isTopResultClear(results) {
  if (!results || results.length < 2) return true;
  const top = results[0];
  const rest = results.slice(1);
  const topHasSummary = Boolean(top.summary && top.summary.trim());
  const topHasHighlights = flatHighlights(top).length > 0;
  const anyOtherHasSummary = rest.some((r) => r.summary && r.summary.trim());
  return topHasSummary && topHasHighlights && !anyOtherHasSummary;
}

// --- Field extractors ---

function extractRole(result) {
  if (!result) return '';
  // Try to pull a job title from summary or highlights via common patterns.
  const text = (result.summary || '') + ' ' + flatHighlights(result).join(' ');
  const m = text.match(/\b(CEO|CTO|CFO|COO|VP|Director|Head of|Founder|Co-founder|Partner|Manager|Engineer|Analyst|Advisor)[^,.;(]{0,60}/i);
  return m ? m[0].trim() : '';
}

function extractCompany(result) {
  if (!result) return '';
  const text = (result.summary || '') + ' ' + flatHighlights(result).join(' ');
  const m = text.match(/\bat\s+([A-Z][A-Za-z0-9 &.]+?)(?:\s*[,.()]|\s+(?:in|and|where|from|on)\b|$)/);
  return m ? m[1].trim().replace(/[,.]$/, '') : '';
}

function extractLocation(result) {
  if (!result) return '';
  const text = (result.summary || '') + ' ' + flatHighlights(result).join(' ');
  const m = text.match(/\b(?:based in|located in|from)\s+([A-Z][A-Za-z ,]{1,40})/i);
  return m ? m[1].trim().replace(/[,.]$/, '') : '';
}

function flatHighlights(result) {
  if (!result || !result.highlights) return [];
  if (Array.isArray(result.highlights)) return result.highlights.filter(Boolean);
  return [];
}

function firstHighlight(result) {
  const h = flatHighlights(result);
  return h.length > 0 ? h[0] : '';
}

function dedup(arr) {
  const seen = new Set();
  return arr.filter((s) => {
    const k = s.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// --- Exa HTTP helper ---

async function exaPost(url, body, apiKey) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new Error(`Exa ${res.status}: ${msg.slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

module.exports = { scout };
