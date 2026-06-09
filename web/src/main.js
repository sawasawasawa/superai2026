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

async function loadBrowse() {
  const a = document.getElementById("author").value;
  const box = document.getElementById("browse");
  box.textContent = "loading...";
  try {
    const res = await fetch(`${API}/browse` + (a ? `?userId=${encodeURIComponent(a)}` : ""));
    const items = (await res.json()).filter((i) => {
      const t = i.type || "transcript";
      return t !== "cleaned" && t !== "fragment"; // hide derived/superseded rows
    });
    const groups = groupByUserAndGap(items);
    if (!groups.length) { box.textContent = "no recordings"; return; }
    box.innerHTML = groups.map(renderGroup).join("");
    box.querySelectorAll("button[data-tss]").forEach((b) =>
      b.addEventListener("click", () => toggleGroup(JSON.parse(b.dataset.tss), b.dataset.shared !== "true")),
    );
  } catch (e) {
    box.textContent = "error: " + (e.message || e);
  }
}

// Concatenate each author's clips that are within GAP_MS of each other into one session.
function groupByUserAndGap(items) {
  const byUser = {};
  for (const it of items) (byUser[it.userId] ||= []).push(it);
  const groups = [];
  for (const uid of Object.keys(byUser)) {
    const evs = byUser[uid].sort((x, y) => x.ts - y.ts);
    let cur = null;
    for (const e of evs) {
      if (!cur || e.ts - cur.end > GAP_MS) {
        cur = { userId: uid, start: e.ts, end: e.ts, texts: [e.text || ""], tss: [e.ts], anyShared: e.shared !== false };
        groups.push(cur);
      } else {
        cur.end = e.ts;
        cur.texts.push(e.text || "");
        cur.tss.push(e.ts);
        cur.anyShared = cur.anyShared || e.shared !== false;
      }
    }
  }
  return groups.sort((a, b) => b.start - a.start);
}

function renderGroup(g) {
  const mine = g.userId === userId;
  const when = new Date(g.start).toLocaleString();
  const dur = Math.max(0, Math.round((g.end - g.start) / 1000));
  const text = g.texts.join(" ").replace(/\s+/g, " ").trim();
  const badge = g.anyShared ? '<span class="in">&#9679; in KB</span>' : '<span class="out">&#9675; removed</span>';
  const btn = mine
    ? `<button data-tss='${JSON.stringify(g.tss)}' data-shared="${g.anyShared}">${g.anyShared ? "Remove from KB" : "Add to KB"}</button>`
    : "";
  return `<div class="rec"><div class="meta">${escapeHtml(g.userId)} &middot; ${when} &middot; ${g.tss.length} clip(s) / ${dur}s &nbsp; ${badge}</div><div>${escapeHtml(text)}</div>${btn}</div>`;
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

// After a session ends, run the raw transcript through Claude on Bedrock to clean up
// loud-conference noise, and show + store the cleaned version.
async function cleanSession(text) {
  const box = document.getElementById("cleaned");
  if (!API || !text || text.trim().length < 10) return;
  box.textContent = "cleaning up (loud-room filter)...";
  try {
    const r = await fetch(`${API}/clean`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, text }),
    });
    const j = await r.json();
    box.textContent = j.text || "clean failed: " + (j.message || j.error || r.status);
  } catch (e) {
    box.textContent = "clean error: " + (e.message || e);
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

// Live loud-room cleanup of the running session (upserts one cleaned row, updates the box).
async function cleanLive() {
  const box = document.getElementById("cleaned");
  if (!API || finalText.trim().length < 10) return;
  try {
    const r = await fetch(`${API}/clean`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, ts: sessionTs + 1, text: finalText }),
    });
    const j = await r.json();
    if (j.text) box.textContent = j.text;
  } catch (e) { /* keep last cleaned text */ }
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

let sessionTs = 0, syncTimer = null, cleanTimer = null;
async function start() {
  if (!window.BUAYA_CREDS?.accessKeyId) { setStatus("missing creds: see public/config.js"); return; }
  running = true;
  recBtn.textContent = "Stop";
  recBtn.classList.add("recording");
  finalText = "";
  sessionPcm = []; // fresh audio buffer for this recording
  sessionTs = Date.now(); // stable id => one upserted row for this whole recording (and the S3 key)
  document.getElementById("cleaned").textContent = "(cleaned version updates ~every minute)";
  try { await setupAudio(); }
  catch { running = false; recBtn.textContent = "Record"; recBtn.classList.remove("recording"); setStatus("mic blocked: allow microphone (HTTPS/localhost)"); return; }
  requestWakeLock();
  superviseLoop();
  syncTimer = setInterval(postSession, 20000);   // persist full session every 20s
  cleanTimer = setInterval(cleanLive, 60000);     // live cleanup every 60s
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
  clearInterval(syncTimer); clearInterval(cleanTimer);
  postSession();      // final full-session sync
  cleanLive();        // final cleanup pass
  uploadRecording();  // upload the WAV -> async batch transcribe + analysis upgrades this row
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
loadBrowse(); // show recordings on load
flushOutbox(); // drain anything left from a previous session on load
