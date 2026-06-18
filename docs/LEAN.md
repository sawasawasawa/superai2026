# Relevnt Lean: near-zero cost, local-first, battery-aware

Branch `feat/lean-rebuild`. Goal: the same product (record, Exa prep, follow-ups,
knowledgebase) at roughly 1/30th the cost, preferring on-device and free-tier
engines, and burning as little battery as possible. The deployed product is
untouched until this branch is deliberately rolled out.

## The keystone decision

**Stop streaming audio off the device.** Continuous radio is both the dominant
battery drain and the dominant cost (live Amazon Transcribe at $1.44/hr). Live
captions become on-device (free); the accurate transcript has always been the
post-call batch pass anyway. Record locally, upload once on stop.

## What changed on this branch

| Layer | Before | After |
|---|---|---|
| Live captions | Amazon Transcribe stream, $1.44/hr + constant radio | Web Speech API on-device, $0 (flag `BUAYA_LIVE_STT='webspeech'`) |
| Batch transcript | Amazon Transcribe batch, $1.44/hr | Groq Whisper large-v3-turbo, $0.04/hr (AWS fallback on size/error/no-key) |
| Live agent ticks | Opus 4.7 every 6s, always on | Haiku 4.5, opt-in toggle, 45s cadence, 120-char min delta |
| /ask answers | Opus 4.7 via Gateway | Haiku 4.5 via Gateway |
| Prep brief | Opus 4.6 (Bedrock) | Nova Pro |
| Follow-up draft | Opus 4.6 | Nova Pro (low volume; quality holds) |
| Copilot WS ticks | Opus 4.6 | Nova Lite |
| Exa prep + follow-up | unchanged | unchanged (the product's edge; ~$0.02/prep) |

Estimated heavy-user month (44h recorded): **~$250-450 before, ~$3-10 after.**
With the Groq free tier and light usage the floor is effectively the AWS
free tier (~$0-3).

## Operating it

- `aws secretsmanager put-secret-value --secret-id buaya/groq-api-key --secret-string '<key>'`
  flips batch STT to Groq. Empty secret = AWS Transcribe, exactly as before.
- `window.BUAYA_LIVE_STT = 'webspeech'` in `config.js` flips live captions on-device.
- The live agent panel has a per-device on/off toggle (localStorage `relevnt_live_agent`), default off.
- Caveat: Web Speech is on-device on Safari/iOS; Chrome routes it through Google's
  recognizer (still free). Whisper text has no speaker labels; the AWS fallback
  keeps diarization when it matters.

## The native app (next phase, decision pending)

Battery and cost both point the same way: native on-device speech.

- **Recommended: Expo (React Native).** `expo-speech-recognition` wraps Apple's
  SFSpeechRecognizer (hardware-accelerated, on-device, free) and Android's
  SpeechRecognizer; `expo-av` records compressed m4a (~0.5MB/min, so an hour
  fits Groq's upload cap); upload on stop to the same S3 path (the `.m4a`
  trigger is already wired); the same HTTP API serves prep/follow-up/wall.
  One codebase, both stores, fastest to ship.
- Alternative: Swift-only iOS app. Best battery and polish, slowest to build,
  iOS only.
- Alternative: PWA. Zero new code beyond a manifest + service worker; uses the
  webspeech flag above; installable from Safari/Chrome but no true background
  recording on iOS, which is the dealbreaker for a pocket recorder.

Battery budget per hour of recording, roughly: streaming WAV over WS/HTTPS
drains radio constantly; on-device SFSpeechRecognizer + one m4a upload at the
end is a single short radio burst. The lean client should also drop the 1s UI
clock repaints when backgrounded (native handles this for free).

## Free/local LLM options (when even Haiku/Nova is too much)

- Groq free tier (Llama 3.3 70B class) behind the same Gateway-style adapter.
- Gemini Flash free tier for analyze/curator (structured JSON).
- Ollama on a Mac for fully local dev (point the Gateway URL at it); not
  reachable from a phone in the field, so cloud free tiers remain the mobile path.
