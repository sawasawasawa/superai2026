// Live mic -> Amazon Transcribe streaming -> on-screen transcript + per-user shared KB.
// Hardened for reliability: auto-reconnect on any drop, durable retry outbox (never lose a
// final line), screen wake-lock, and restart-on-foreground. Bundled with Vite (browser SDK).
import {
  TranscribeStreamingClient,
  StartStreamTranscriptionCommand,
} from "@aws-sdk/client-transcribe-streaming";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const REGION = "us-west-2";
const SAMPLE_RATE = 16000;
const LANGUAGE = "en-US"; // swap to en-IN / en-AU for stronger SG-accent handling
const API = window.BUAYA_API;
const BUCKET = window.BUAYA_BUCKET; // S3 recordings bucket (stack output RecordingsBucket)

const recBtn = document.getElementById("rec");
const statusEl = document.getElementById("status");
const outEl = document.getElementById("out");
const setStatus = (s) => (statusEl.textContent = s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- who is recording (auth middleware sets a buaya_user cookie) ---
function getUser() {
  const m = document.cookie.match(/(?:^|;\s*)buaya_user=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
const userId = getUser() || "anon";

// --- durable sync: queue finals in localStorage, retry until they land (lose nothing) ---
const OUTBOX = "buaya_outbox";
const loadOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX) || "[]"); } catch { return []; } };
const saveOutbox = (q) => { try { localStorage.setItem(OUTBOX, JSON.stringify(q)); } catch {} };
let flushing = false;
async function flushOutbox() {
  if (flushing || !API) return;
  flushing = true;
  let q = loadOutbox();
  while (q.length) {
    try {
      const r = await fetch(`${API}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(q[0]),
      });
      if (!r.ok) throw new Error("http " + r.status);
      q.shift();
      saveOutbox(q);
    } catch (e) {
      console.error("sync deferred, will retry:", e);
      break; // keep the rest queued; periodic timer / online event retries
    }
  }
  flushing = false;
  updatePending(q.length);
}
function postEvent(text) {
  if (!text) return;
  const q = loadOutbox();
  q.push({ userId, type: "transcript", text });
  saveOutbox(q);
  updatePending(q.length);
  flushOutbox();
}
function updatePending(n) {
  const tag = n > 0 ? `  (syncing ${n})` : "";
  if (running) setStatus(currentStatus + tag);
}

// --- search the shared knowledgebase ---
function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}
async function runSearch() {
  const q = document.getElementById("q").value.trim();
  const box = document.getElementById("results");
  box.textContent = "searching...";
  try {
    const res = await fetch(`${API}/search?q=` + encodeURIComponent(q));
    const items = await res.json();
    box.innerHTML = items.length
      ? items.map((i) =>
          `<div class="hit"><div class="meta">${escapeHtml(i.userId)} &middot; ${new Date(i.ts).toLocaleString()}</div>${escapeHtml(i.text)}</div>`,
        ).join("")
      : '<div class="hit">no matches</div>';
  } catch (e) {
    box.textContent = "search error: " + (e.message || e);
  }
}

// --- browse recordings, grouped per author by time gap (>5 min = separate session) ---
const GAP_MS = 5 * 60 * 1000;

let allGroups = [];      // last loaded, grouped sessions
let activeTopic = null;  // current topic filter (null = all)

async function loadBrowse() {
  const a = document.getElementById("author").value;
  const box = document.getElementById("browse");
  box.textContent = "loading...";
  try {
    // /browse returns a LIGHT projection (no full transcripts): ids, shared, and
    // analysis.{summary, topics, words, preview}. Keeps this fast even with thousands of rows.
    const res = await fetch(`${API}/browse` + (a ? `?userId=${encodeURIComponent(a)}` : ""));
    const items = (await res.json()).filter((i) => {
      const t = i.type || "transcript";
      return t !== "cleaned" && t !== "fragment"; // hide derived/superseded rows
    });
    allGroups = groupByUserAndGap(items);
    renderTopicFilter();
    renderBrowse();
  } catch (e) {
    box.textContent = "error: " + (e.message || e);
  }
}

// Concatenate each author's clips that are within GAP_MS of each other into one session,
// summing word counts and unioning topics across the clips.
function groupByUserAndGap(items) {
  const byUser = {};
  for (const it of items) (byUser[it.userId] ||= []).push(it);
  const groups = [];
  for (const uid of Object.keys(byUser)) {
    const evs = byUser[uid].sort((x, y) => x.ts - y.ts);
    let cur = null;
    for (const e of evs) {
      const a = e.analysis || {};
      const summary = a.summary || "";
      const preview = a.preview || "";
      const topics = Array.isArray(a.topics) ? a.topics : [];
      const words = Number(a.words) || 0;
      const durationMs = Number(e.durationMs) || 0;
      if (!cur || e.ts - cur.end > GAP_MS) {
        cur = { userId: uid, start: e.ts, end: e.ts, tss: [e.ts], anyShared: e.shared !== false,
                summary, preview, topics: [...topics], words, durationMs };
        groups.push(cur);
      } else {
        cur.end = e.ts;
        cur.tss.push(e.ts);
        cur.anyShared = cur.anyShared || e.shared !== false;
        cur.words += words;
        cur.durationMs += durationMs;
        if (!cur.summary && summary) cur.summary = summary;
        if (!cur.preview && preview) cur.preview = preview;
        for (const t of topics) if (!cur.topics.includes(t)) cur.topics.push(t);
      }
    }
  }
  return groups.sort((a, b) => b.start - a.start);
}

function fmtDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m >= 1 ? `${m}m ${s}s` : `${Math.max(1, s)}s`;
}
// Prefer the REAL recording length (durationMs, sent by the recorder on stop). Only older rows
// that predate duration capture fall back to a word-count estimate (~130 wpm), marked with "~".
function lengthLabel(g) {
  const words = g.words || 0;
  if (g.durationMs) return `${fmtDuration(g.durationMs / 1000)} &middot; ${words} words`;
  if (words) return `~${fmtDuration((words / 130) * 60)} &middot; ${words} words`;
  return "";
}

// All topics across the loaded groups, most frequent first.
function topicCounts() {
  const m = new Map();
  for (const g of allGroups) for (const t of g.topics || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function renderTopicFilter() {
  const box = document.getElementById("topicFilter");
  if (!box) return;
  const counts = topicCounts().slice(0, 24);
  if (!counts.length) { box.innerHTML = ""; return; }
  const chip = (label, topic, active) =>
    `<span class="tag filter${active ? " active" : ""}" data-filter="${topic === null ? "" : escapeHtml(topic)}">${escapeHtml(label)}</span>`;
  box.innerHTML =
    chip("All", null, activeTopic === null) +
    counts.map(([t, n]) => chip(`${t} (${n})`, t, activeTopic === t)).join("");
  box.querySelectorAll(".tag.filter").forEach((el) =>
    el.addEventListener("click", () => { activeTopic = el.dataset.filter || null; renderTopicFilter(); renderBrowse(); }),
  );
}

function renderBrowse() {
  const box = document.getElementById("browse");
  const groups = activeTopic ? allGroups.filter((g) => (g.topics || []).includes(activeTopic)) : allGroups;
  if (!groups.length) { box.textContent = activeTopic ? "no recordings tagged “" + activeTopic + "”" : "no recordings"; return; }
  box.innerHTML = groups.map(renderGroup).join("");
  box.querySelectorAll(".kbbtn").forEach((b) =>
    b.addEventListener("click", () => toggleGroup(JSON.parse(b.dataset.tss), b.dataset.shared !== "true")),
  );
  box.querySelectorAll(".viewbtn").forEach((b) =>
    b.addEventListener("click", () => toggleExpand(b)),
  );
  box.querySelectorAll(".rec .tag[data-topic]").forEach((el) =>
    el.addEventListener("click", () => { activeTopic = el.dataset.topic; renderTopicFilter(); renderBrowse(); }),
  );
}

// --- click into a recording: fetch the full row, diarize, allow naming speakers ---

// Fetch the full transcript (+ saved speaker names) for a session's clip timestamps.
async function fetchFull(uid, tss) {
  const parts = [];
  let speakers = {};
  for (const ts of tss) {
    try {
      const r = await fetch(`${API}/event?userId=${encodeURIComponent(uid)}&ts=${ts}`);
      const row = await r.json();
      if (row) {
        // prefer a diarized version (acoustic spk_N from Transcribe, or the LLM best-effort)
        const t = row.diarizedText || row.text;
        if (t) parts.push(t);
        if (row.speakers && !Object.keys(speakers).length) speakers = row.speakers;
      }
    } catch (e) { /* skip this clip */ }
  }
  return { text: parts.join("\n\n"), speakers };
}

// Parse Amazon Transcribe diarized text ("spk_0: ... spk_1: ...") into speaker turns.
// Falls back to a single block when there are no speaker labels (e.g. stream-only rows).
function parseDiarized(text) {
  const s = String(text || "").trim();
  if (!s) return { speakers: [], turns: [] };
  if (!/spk_\d+\s*:/.test(s)) return { speakers: [], turns: [{ speaker: null, text: s }] };
  const parts = s.split(/\s*(spk_\d+)\s*:\s*/); // [pre, spk, txt, spk, txt, ...]
  const turns = [];
  for (let i = 1; i < parts.length; i += 2) {
    const txt = (parts[i + 1] || "").trim();
    if (txt) turns.push({ speaker: parts[i], text: txt });
  }
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  return { speakers, turns };
}

// Render the full transcript, applying a label->name map (names optional).
function renderTranscript(parsed, names) {
  if (!parsed.turns.length) return `<div class="full">(empty transcript)</div>`;
  if (!parsed.speakers.length) return `<div class="full">${escapeHtml(parsed.turns[0].text)}</div>`;
  return `<div class="full">` + parsed.turns.map((t) => {
    const who = (names && names[t.speaker]) || t.speaker;
    return `<div class="turn"><span class="spk">${escapeHtml(who)}</span> ${escapeHtml(t.text)}</div>`;
  }).join("") + `</div>`;
}

// Editor to assign a human name to each detected speaker label.
function speakerEditor(speakers, names) {
  if (!speakers.length) return "";
  const rows = speakers.map((spk) =>
    `<div class="spkrow"><span class="spk">${escapeHtml(spk)}</span>` +
    `<input class="spkname" data-spk="${escapeHtml(spk)}" value="${escapeHtml((names && names[spk]) || "")}" placeholder="name"/></div>`,
  ).join("");
  return `<div class="spkedit"><div class="dlabel">Speaker names</div>${rows}<button class="savespk">Save names</button></div>`;
}

function renderExpansion(exp, uid, ts, parsed, names) {
  exp.innerHTML = speakerEditor(parsed.speakers, names) + renderTranscript(parsed, names);
  const save = exp.querySelector(".savespk");
  if (save) save.addEventListener("click", async () => {
    const next = {};
    exp.querySelectorAll(".spkname").forEach((i) => { if (i.value.trim()) next[i.dataset.spk] = i.value.trim(); });
    save.textContent = "saving...";
    try {
      await fetch(`${API}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: uid, ts: Number(ts), speakers: next }),
      });
      renderExpansion(exp, uid, ts, parsed, next); // re-render with names applied
    } catch (e) { save.textContent = "save failed, retry"; }
  });
}

async function toggleExpand(btn) {
  const exp = btn.parentElement.nextElementSibling; // the .exp div after .recactions
  if (exp.style.display === "block") { exp.style.display = "none"; btn.textContent = "View full transcript"; return; }
  exp.style.display = "block";
  btn.textContent = "Hide transcript";
  if (exp.dataset.loaded) return;
  exp.innerHTML = "loading...";
  const uid = btn.dataset.uid;
  const tss = JSON.parse(btn.dataset.tss);
  const { text, speakers } = await fetchFull(uid, tss);
  renderExpansion(exp, uid, tss[0], parseDiarized(text), speakers || {});
  exp.dataset.loaded = "1";
}

// Compact card: name, hour, length (est) + word count, summary, topic tags, first sentence.
// The full transcript is intentionally NOT loaded here.
function renderGroup(g) {
  const mine = g.userId === userId;
  const when = new Date(g.start).toLocaleString();
  const badge = g.anyShared ? '<span class="in">&#9679; in KB</span>' : '<span class="out">&#9675; removed</span>';
  const len = lengthLabel(g);
  const summary = g.summary ? `<div class="summary"><b>Summary:</b> ${escapeHtml(g.summary)}</div>` : "";
  const topics = g.topics && g.topics.length
    ? `<div class="topics">${g.topics.map((t) => `<span class="tag" data-topic="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join("")}</div>`
    : "";
  const preview = g.preview ? `<div class="first">${escapeHtml(g.preview)}</div>` : "";
  const kbBtn = mine
    ? `<button class="kbbtn" data-tss='${JSON.stringify(g.tss)}' data-shared="${g.anyShared}">${g.anyShared ? "Remove from KB" : "Add to KB"}</button>`
    : "";
  const viewBtn = `<button class="viewbtn" data-uid="${escapeHtml(g.userId)}" data-tss='${JSON.stringify(g.tss)}'>View full transcript</button>`;
  return `<div class="rec"><div class="meta">${escapeHtml(g.userId)} &middot; ${when}${len ? " &middot; " + len : ""} &nbsp; ${badge}</div>${summary}${topics}${preview}<div class="recactions">${viewBtn}${kbBtn}</div><div class="exp" style="display:none"></div></div>`;
}

async function toggleGroup(tss, makeShared) {
  try {
    await fetch(`${API}/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, tss: tss.map(Number), shared: makeShared }), // one batched call
    });
    loadBrowse();
  } catch (e) {
    alert("toggle failed: " + (e.message || e));
  }
}

// --- audio encoding ---
function pcmEncode(float32) {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}
function downsample(buffer, inRate, outRate) {
  if (outRate >= inRate) return buffer;
  const ratio = inRate / outRate;
  const outLen = Math.round(buffer.length / ratio);
  const result = new Float32Array(outLen);
  let o = 0, i = 0;
  while (o < outLen) {
    const next = Math.round((o + 1) * ratio);
    let sum = 0, count = 0;
    for (; i < next && i < buffer.length; i++) { sum += buffer[i]; count++; }
    result[o++] = sum / (count || 1);
  }
  return result;
}

// Assemble the captured 16 kHz mono PCM frames into a WAV for S3 (drives the async batch pass).
function encodeWav(chunks, sampleRate) {
  let dataLen = 0;
  for (const c of chunks) dataLen += c.length;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);             // fmt chunk size
  view.setUint16(20, 1, true);              // PCM
  view.setUint16(22, 1, true);              // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate (mono, 16-bit)
  view.setUint16(32, 2, true);              // block align
  view.setUint16(34, 16, true);             // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataLen, true);
  let off = 44;
  for (const c of chunks) { new Uint8Array(buf, off, c.length).set(c); off += c.length; }
  return buf;
}

// Upload recordings/{userId}/{sessionTs}.wav so the backend can run a more accurate batch
// transcription + analysis and upgrade THIS session's row in place. Best-effort; never blocks.
async function uploadRecording() {
  if (!BUCKET || !window.BUAYA_CREDS?.accessKeyId || !sessionPcm.length) return;
  const chunks = sessionPcm;
  sessionPcm = []; // this session is done; free the buffer
  try {
    const body = new Uint8Array(encodeWav(chunks, SAMPLE_RATE));
    const s3 = new S3Client({ region: REGION, credentials: window.BUAYA_CREDS });
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET,
      Key: `recordings/${userId}/${sessionTs}.wav`,
      Body: body,
      ContentType: "audio/wav",
    }));
    console.log("uploaded recording", `${userId}/${sessionTs}.wav`, body.length, "bytes");
  } catch (e) {
    console.error("recording upload failed:", e);
  }
}

// --- shared mic -> per-session audio stream (so we can reconnect without dropping the mic) ---
let running = false;          // user intends to record
let currentStatus = "idle";
let audioContext, source, processor, mediaStream, wakeLock = null;
let pcmQueue = [];
let sessionPcm = [];          // keep every PCM frame of this session to upload as a WAV
let pendingResolve = null;
let sessionGen = 0;           // bump to end the current stream's audio iterable

function emit(chunk) {
  if (pendingResolve) { pendingResolve({ value: { AudioEvent: { AudioChunk: chunk } }, done: false }); pendingResolve = null; }
  else pcmQueue.push(chunk);
}
function makeAudioStream(myGen) {
  return {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (myGen !== sessionGen || !running) return Promise.resolve({ value: undefined, done: true });
          if (pcmQueue.length) return Promise.resolve({ value: { AudioEvent: { AudioChunk: pcmQueue.shift() } }, done: false });
          return new Promise((resolve) => (pendingResolve = resolve));
        },
      };
    },
  };
}

let finalText = "";
function render(results) {
  let partial = "";
  for (const r of results) {
    const text = r.Alternatives?.[0]?.Transcript || "";
    if (r.IsPartial) partial = text;
    else { finalText += (finalText ? " " : "") + text; } // accumulate the full session
  }
  outEl.innerHTML = `<span class="final">${escapeHtml(finalText)}</span>` + (partial ? ` <span class="partial">${escapeHtml(partial)}</span>` : "");
  outEl.scrollTop = outEl.scrollHeight;
}

// Upsert the FULL running session as ONE row (idempotent: a missed tick self-heals next time).
async function postSession() {
  if (!API || !finalText.trim()) return;
  try {
    await fetch(`${API}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, ts: sessionTs, type: "transcript", text: finalText }),
    });
  } catch (e) { console.error("session sync failed (retries next tick)", e); }
}

async function requestWakeLock() {
  try { if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen"); } catch {}
}
function releaseWakeLock() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

async function setupAudio() {
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  await audioContext.resume();
  source = audioContext.createMediaStreamSource(mediaStream);
  processor = audioContext.createScriptProcessor(4096, 1, 1);
  source.connect(processor);
  processor.connect(audioContext.destination);
  processor.onaudioprocess = (e) => {
    if (!running) return;
    const pcm = pcmEncode(downsample(e.inputBuffer.getChannelData(0), audioContext.sampleRate, SAMPLE_RATE));
    sessionPcm.push(pcm); // keep a copy to upload as a WAV for the higher-accuracy async pass
    emit(pcm);
  };
}
function teardownAudio() {
  try { processor && processor.disconnect(); } catch {}
  try { source && source.disconnect(); } catch {}
  try { mediaStream && mediaStream.getTracks().forEach((t) => t.stop()); } catch {}
  try { audioContext && audioContext.close(); } catch {}
  audioContext = source = processor = mediaStream = null;
  pcmQueue = [];
}

// Supervisor: keeps a Transcribe stream alive; reconnects on ANY end/error while recording.
async function superviseLoop() {
  while (running) {
    sessionGen++;
    const myGen = sessionGen;
    const client = new TranscribeStreamingClient({ region: REGION, credentials: window.BUAYA_CREDS });
    try {
      currentStatus = "● recording";
      setStatus(currentStatus);
      const resp = await client.send(new StartStreamTranscriptionCommand({
        LanguageCode: LANGUAGE,
        MediaSampleRateHertz: SAMPLE_RATE,
        MediaEncoding: "pcm",
        AudioStream: makeAudioStream(myGen),
      }));
      for await (const event of resp.TranscriptResultStream) {
        if (!running || myGen !== sessionGen) break;
        if (event.TranscriptEvent) render(event.TranscriptEvent.Transcript?.Results || []);
      }
    } catch (err) {
      console.error("stream ended/error:", err);
    }
    if (running) { currentStatus = "reconnecting..."; setStatus(currentStatus); await sleep(800); }
  }
  currentStatus = "stopped";
  setStatus("stopped");
}

let sessionTs = 0, syncTimer = null;
let lastSessionTs = 0;       // the session the details panel is currently attached to
let detailPeople = [];       // names entered for that session
async function start() {
  if (!window.BUAYA_CREDS?.accessKeyId) { setStatus("missing creds: see public/config.js"); return; }
  running = true;
  recBtn.textContent = "Stop";
  recBtn.classList.add("recording");
  finalText = "";
  sessionPcm = []; // fresh audio buffer for this recording
  sessionTs = Date.now(); // stable id => one upserted row for this whole recording (and the S3 key)
  try { await setupAudio(); }
  catch { running = false; recBtn.textContent = "Record"; recBtn.classList.remove("recording"); setStatus("mic blocked: allow microphone (HTTPS/localhost)"); return; }
  requestWakeLock();
  superviseLoop();
  syncTimer = setInterval(postSession, 20000);   // persist full session every 20s
}
function stop() {
  running = false;
  sessionGen++;
  if (pendingResolve) { pendingResolve({ value: undefined, done: true }); pendingResolve = null; }
  releaseWakeLock();
  teardownAudio();
  recBtn.textContent = "Record";
  recBtn.classList.remove("recording");
  currentStatus = "stopped";
  setStatus("stopped");
  clearInterval(syncTimer);
  postSession();      // final full-session sync (Put) -- runs before the user can save details
  uploadRecording();  // upload the WAV -> async batch transcribe + analysis upgrades this row
  postDuration(sessionTs, Date.now() - sessionTs); // store the REAL recording length
  lastSessionTs = sessionTs; // attach the details panel to the session that just ended
  showDetails();      // capture people + a follow-up email draft for this recording
}

// Persist the real recording length (ms) onto this session's row (merge, never clobbers).
async function postDuration(ts, durationMs) {
  if (!API || !ts || durationMs <= 0) return;
  try {
    await fetch(`${API}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, ts, durationMs }),
    });
  } catch (e) { /* non-fatal; length just falls back to the estimate */ }
}

// --- conversation details: people involved + a follow-up email draft ---
// Attaches to the same BuayaEvents row as the audio (ts = sessionTs). The backend put-event
// MERGES these fields (UpdateCommand), so they coexist with the transcript + async analysis.
function setDetailsStatus(s) { const el = document.getElementById("detailsStatus"); if (el) el.textContent = s; }

function renderPeople() {
  const box = document.getElementById("people");
  if (!box) return;
  box.innerHTML = detailPeople
    .map((p, i) => `<span class="chip" data-i="${i}">${escapeHtml(p)}<span class="x">  x</span></span>`)
    .join("");
  box.querySelectorAll(".chip").forEach((el) =>
    el.addEventListener("click", () => { detailPeople.splice(Number(el.dataset.i), 1); renderPeople(); }),
  );
}

function addPerson() {
  const inp = document.getElementById("personInput");
  const n = (inp.value || "").trim();
  if (n && !detailPeople.some((p) => p.toLowerCase() === n.toLowerCase())) detailPeople.push(n);
  inp.value = "";
  renderPeople();
}

function insertTemplate() {
  const greeting = detailPeople.length ? "Hi " + detailPeople.join(", ") + "," : "Hi,";
  document.getElementById("emailDraft").value =
    greeting + "\n\nThanks for the conversation today. To follow up on what we discussed:\n\n- \n- \n\nBest,\n";
}

function openInMail() {
  const draft = document.getElementById("emailDraft").value || "";
  window.location.href = "mailto:?subject=" + encodeURIComponent("Follow-up") + "&body=" + encodeURIComponent(draft);
}

function showDetails() {
  detailPeople = [];
  const draft = document.getElementById("emailDraft"); if (draft) draft.value = "";
  const inp = document.getElementById("personInput"); if (inp) inp.value = "";
  setDetailsStatus("");
  renderPeople();
  const forEl = document.getElementById("detailsFor");
  if (forEl) forEl.textContent = "for your recording at " + new Date(lastSessionTs).toLocaleTimeString();
  const panel = document.getElementById("details");
  if (panel) panel.style.display = "block";
}

async function saveDetails() {
  if (!API) { setDetailsStatus("not configured (set window.BUAYA_API)"); return; }
  if (!lastSessionTs) { setDetailsStatus("record a clip first, then save details"); return; }
  const emailDraft = document.getElementById("emailDraft").value || "";
  const people = detailPeople.slice();
  if (!people.length && !emailDraft.trim()) { setDetailsStatus("nothing to save"); return; }
  setDetailsStatus("saving...");
  try {
    const r = await fetch(`${API}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, ts: lastSessionTs, type: "transcript", people, emailDraft }),
    });
    if (!r.ok) throw new Error("http " + r.status);
    setDetailsStatus("saved ✓");
    loadBrowse(); // refresh the list so the row reflects the latest
  } catch (e) {
    setDetailsStatus("save failed: " + (e.message || e));
  }
}

// If the tab was backgrounded (mic suspended) and comes back, resume + force a clean reconnect.
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && running) {
    try { if (audioContext && audioContext.state === "suspended") await audioContext.resume(); } catch {}
    requestWakeLock();
    sessionGen++; // end any stale stream so the supervisor reconnects immediately
    if (pendingResolve) { pendingResolve({ value: undefined, done: true }); pendingResolve = null; }
    flushOutbox();
  }
});
window.addEventListener("online", flushOutbox);
setInterval(flushOutbox, 5000);

recBtn.addEventListener("click", () => (running ? stop() : start()));

// Warn before accidentally closing / navigating away while recording.
window.addEventListener("beforeunload", (e) => {
  if (running) { e.preventDefault(); e.returnValue = "Recording in progress - leave anyway?"; }
});

// identity + search wiring
document.getElementById("who").textContent = "recording as: " + (getUser() || "(open via the gated URL)");
document.getElementById("searchBtn").addEventListener("click", runSearch);
document.getElementById("q").addEventListener("keydown", (e) => { if (e.key === "Enter") runSearch(); });
document.getElementById("loadBtn").addEventListener("click", loadBrowse);
document.getElementById("author").addEventListener("change", loadBrowse);

// conversation details wiring (people + follow-up email draft)
document.getElementById("addPerson").addEventListener("click", addPerson);
document.getElementById("personInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addPerson(); });
document.getElementById("tpl").addEventListener("click", insertTemplate);
document.getElementById("mailBtn").addEventListener("click", openInMail);
document.getElementById("saveDetails").addEventListener("click", saveDetails);

loadBrowse(); // show recordings on load
flushOutbox(); // drain anything left from a previous session on load
