// Live mic capture for the copilot. Streams the microphone to Amazon Transcribe
// Streaming and emits a growing rolling transcript via onTranscript(text).
// Lazy-imported only when the user taps "Use mic" so the main bundle stays light.
// Needs window.BUAYA_CREDS (the same temp creds the recorder uses). Without them,
// start() throws and the Live screen falls back to the synthetic harness.

import { TranscribeStreamingClient, StartStreamTranscriptionCommand } from '@aws-sdk/client-transcribe-streaming';

const TARGET_RATE = 16000;

function pcm16(float32) {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
function downsample(buffer, inRate, outRate) {
  if (outRate >= inRate) return buffer;
  const ratio = inRate / outRate;
  const outLen = Math.round(buffer.length / ratio);
  const out = new Float32Array(outLen);
  let oi = 0, ii = 0;
  while (oi < outLen) {
    const next = Math.round((oi + 1) * ratio);
    let sum = 0, cnt = 0;
    for (; ii < next && ii < buffer.length; ii++) { sum += buffer[ii]; cnt++; }
    out[oi++] = cnt ? sum / cnt : 0;
  }
  return out;
}

// Returns a controller { stop() }. Throws if mic or creds are unavailable.
export async function startMicCapture({ onTranscript, region }) {
  const creds = (typeof window !== 'undefined' && window.BUAYA_CREDS) || null;
  if (!creds || !creds.accessKeyId) throw new Error('no creds (window.BUAYA_CREDS)');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no microphone API');

  const media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(media);
  const node = ctx.createScriptProcessor(4096, 1, 1);

  // Bounded queue of PCM chunks pulled by the async audio iterator.
  const queue = [];
  let resolveNext = null;
  let stopped = false;
  node.onaudioprocess = (e) => {
    if (stopped) return;
    const input = e.inputBuffer.getChannelData(0);
    const ds = downsample(input, ctx.sampleRate, TARGET_RATE);
    const chunk = pcm16(ds);
    if (resolveNext) { resolveNext({ value: chunk, done: false }); resolveNext = null; }
    else queue.push(chunk);
  };
  source.connect(node);
  node.connect(ctx.destination);

  async function* audioStream() {
    while (!stopped) {
      let chunk;
      if (queue.length) chunk = queue.shift();
      else chunk = (await new Promise((r) => { resolveNext = r; })).value;
      if (!chunk || stopped) break;
      yield { AudioEvent: { AudioChunk: new Uint8Array(chunk.buffer) } };
    }
  }

  const client = new TranscribeStreamingClient({
    region: region || 'us-west-2',
    credentials: { accessKeyId: creds.accessKeyId, secretAccessKey: creds.secretAccessKey, sessionToken: creds.sessionToken },
  });

  let finals = '';
  (async () => {
    try {
      const resp = await client.send(new StartStreamTranscriptionCommand({
        LanguageCode: 'en-US', MediaEncoding: 'pcm', MediaSampleRateHertz: TARGET_RATE, AudioStream: audioStream(),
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
      console.error('transcribe stream error', e && e.message);
      onTranscript(finals.trim(), e);
    }
  })();

  return {
    stop() {
      stopped = true;
      if (resolveNext) { resolveNext({ value: null, done: true }); resolveNext = null; }
      try { node.disconnect(); source.disconnect(); } catch {}
      try { media.getTracks().forEach((t) => t.stop()); } catch {}
      try { ctx.close(); } catch {}
    },
  };
}
