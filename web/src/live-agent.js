// Live Conversation Agent — client (thin slice).
//
// Deliberately PARASITIC: it reads the transcript the recorder already renders into #out and
// draws its own panel. It does not import, call, or modify main.js, so it cannot break the
// recording path. Everything here is wrapped so a failed fetch is a silent no-op.
//
// On a cadence it sends only the NEW final text since the last tick (a delta, not the whole
// transcript) plus the current topic state to /api/live-agent, then renders the returned
// topic/done list and the suggested next topic.

const ENDPOINT = window.LIVE_AGENT_URL || "/api/live-agent";
const TICK_MS = 6000; // how often we check for new speech
const MIN_DELTA_CHARS = 40; // skip ticks with little new content (cost + latency)

let lastLen = 0;
let topics = []; // [{ name, status: 'open' | 'done' }]
let inFlight = false;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
}

function ensurePanel() {
  let el = document.getElementById("liveAgent");
  if (el) return el;
  el = document.createElement("div");
  el.id = "liveAgent";
  el.style.cssText =
    "background:#fff;border:1.5px solid var(--ink,#111);border-radius:12px;padding:12px;margin:10px 0";
  el.innerHTML =
    '<div style="font-weight:700;margin-bottom:6px">&#129517; Live agenda ' +
    '<span style="font-weight:400;opacity:.6;font-size:12px">(AI, beta)</span></div>' +
    '<div id="laTopics" class="sub">listening&hellip;</div>' +
    '<div id="laSuggest" style="margin-top:6px"></div>';
  const out = document.getElementById("out");
  if (out && out.parentNode) out.parentNode.insertBefore(el, out.nextSibling);
  else document.body.appendChild(el);
  return el;
}

function render(suggestion, rationale) {
  ensurePanel();
  const t = document.getElementById("laTopics");
  if (t) {
    t.innerHTML = topics.length
      ? topics
          .map((x) => `${x.status === "done" ? "✅" : "⭕"} ${escapeHtml(x.name)}`)
          .join("<br>")
      : "listening&hellip;";
  }
  const s = document.getElementById("laSuggest");
  if (s) {
    s.innerHTML = suggestion
      ? `<b>Suggested next:</b> ${escapeHtml(suggestion)}` +
        (rationale ? `<div class="sub">${escapeHtml(rationale)}</div>` : "")
      : `<span class="sub">${escapeHtml(rationale || "on track")}</span>`;
  }
}

async function tick() {
  if (inFlight) return;
  const full = (document.querySelector("#out .final")?.textContent || "").trim();
  if (full.length - lastLen < MIN_DELTA_CHARS) return;
  const delta = full.slice(lastLen);
  inFlight = true;
  try {
    const r = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ delta, topics }),
    });
    if (!r.ok) return;
    const out = await r.json();
    if (Array.isArray(out.topics)) topics = out.topics.slice(0, 40);
    lastLen = full.length; // only advance the watermark on a successful update
    render(out.suggestion, out.rationale);
  } catch (_) {
    // fail silent: the recorder must keep working even if the live agent is down
  } finally {
    inFlight = false;
  }
}

ensurePanel();
setInterval(tick, TICK_MS);
