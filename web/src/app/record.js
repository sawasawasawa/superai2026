// Conversation recorder for the product app's center Record button (data collection).
// Does BOTH, like the proven recorder (web/src/main.js):
//   1. streams the mic to Amazon Transcribe Streaming for a LIVE transcript (onTranscript)
//   2. accumulates 16 kHz mono PCM and, on stop, encodes a WAV the caller uploads to
//      s3://BUAYA_BUCKET/recordings/{userId}/{ts}.wav -> transcribe-batch -> analyze -> Wall.
// Both the live transcript and the upload need window.BUAYA_CREDS. Without creds it still
// records a WAV (no live transcript), and the caller flags that upload is unavailable.

import { TranscribeStreamingClient, StartStreamTranscriptionCommand } from '@aws-sdk/client-transcribe-streaming';

const SAMPLE_RATE = 16000;
const REGION = 'us-west-2';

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
function encodeWav(chunks, sampleRate) {
  let dataLen = 0;
  for (const c of chunks) dataLen += c.length;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + dataLen, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeStr(36, 'data'); view.setUint32(40, dataLen, true);
  let off = 44;
  for (const c of chunks) { new Uint8Array(buf, off, c.length).set(c); off += c.length; }
  return buf;
}

// Starts capture. onTranscript(rollingText) fires as the live transcript grows (if creds present).
// Throws if the mic is unavailable. Returns { transcribing, stop() }.
export async function startRecording({ onTranscript } = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no microphone API');
  const creds = (typeof window !== 'undefined' && window.BUAYA_CREDS) || null;
  const hasCreds = !!(creds && creds.accessKeyId);
  // Lean STT mode (window.BUAYA_LIVE_STT): 'webspeech' = free on-device captions (no audio leaves
  // the device while talking: no live Transcribe cost, far less radio = battery). 'aws' = the
  // original Transcribe stream. 'off' = no live captions. The stored truth is the batch pass
  // either way; captions are UX. Default stays 'aws' so behavior is unchanged until flipped.
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const sttMode = (typeof window !== 'undefined' && window.BUAYA_LIVE_STT) || 'aws';
  const useWebSpeech = sttMode === 'webspeech' && !!SR && !!onTranscript;
  const useAws = sttMode === 'aws' && hasCreds && !!onTranscript;

  const media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(media);
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const wavChunks = [];          // every PCM frame, for the WAV upload
  const queue = [];              // PCM frames pending for the Transcribe stream
  let resolveNext = null, stopped = false;
  const startedAt = new Date().getTime();

  node.onaudioprocess = (e) => {
    if (stopped) return;
    const pcm = pcmEncode(downsample(e.inputBuffer.getChannelData(0), ctx.sampleRate, SAMPLE_RATE));
    wavChunks.push(pcm);
    if (useAws) {
      // pass RAW pcm on both paths; audioStream() wraps it once (the queue path also stores raw)
      if (resolveNext) { resolveNext({ value: pcm, done: false }); resolveNext = null; }
      else queue.push(pcm);
    }
  };
  source.connect(node);
  node.connect(ctx.destination);

  async function* audioStream() {
    while (!stopped) {
      let chunk;
      if (queue.length) chunk = queue.shift();
      else { const r = await new Promise((res) => { resolveNext = res; }); chunk = r.value; }
      if (!chunk || stopped) break;
      yield { AudioEvent: { AudioChunk: chunk } };
    }
  }

  let finals = '';
  let recognition = null;
  if (useWebSpeech) {
    // Free on-device live captions (Web Speech API). Auto-restarts on the engine's idle stops.
    recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognition.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const txt = ev.results[i][0] ? ev.results[i][0].transcript : '';
        if (ev.results[i].isFinal) finals = (finals + ' ' + txt).trim();
        else interim += txt;
      }
      onTranscript((finals + ' ' + interim).trim());
    };
    recognition.onend = () => { if (!stopped) { try { recognition.start(); } catch {} } };
    try { recognition.start(); } catch (e) { console.warn('webspeech start failed', e && e.message); }
  }
  if (useAws) {
    const client = new TranscribeStreamingClient({ region: REGION, credentials: creds });
    (async () => {
      try {
        const resp = await client.send(new StartStreamTranscriptionCommand({
          LanguageCode: 'en-US', MediaEncoding: 'pcm', MediaSampleRateHertz: SAMPLE_RATE, AudioStream: audioStream(),
        }));
        for await (const ev of resp.TranscriptResultStream) {
          if (stopped) break;
          const results = ev.TranscriptEvent?.Transcript?.Results || [];
          for (const r of results) {
            const txt = r.Alternatives?.[0]?.Transcript || '';
            if (!txt) continue;
            const rolling = r.IsPartial ? (finals + ' ' + txt) : (finals = (finals + ' ' + txt).trim());
            onTranscript(rolling.trim());
          }
        }
      } catch (e) {
        console.error('record transcribe error', e && e.message);
      }
    })();
  }

  return {
    transcribing: useAws || useWebSpeech,
    stop() {
      stopped = true;
      if (recognition) { try { recognition.stop(); } catch {} recognition = null; }
      if (resolveNext) { resolveNext({ value: null, done: true }); resolveNext = null; }
      try { node.disconnect(); source.disconnect(); } catch {}
      try { media.getTracks().forEach((t) => t.stop()); } catch {}
      try { ctx.close(); } catch {}
      return { wav: new Uint8Array(encodeWav(wavChunks, SAMPLE_RATE)), durationMs: new Date().getTime() - startedAt, transcript: finals.trim() };
    },
  };
}
