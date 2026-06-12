# Relevnt mobile (Expo)

The lean pocket recorder (see `../docs/LEAN.md`): record a conversation as compressed
m4a, show free on-device captions while talking, upload once on stop via a presigned
URL, and let the existing pipeline (S3 -> transcribe-batch -> analyze -> knowledgebase)
do the rest. No audio streams off the device, no AWS credentials on the device.

## Run it

`expo-speech-recognition` is a native module, so this needs a development build,
not Expo Go:

```bash
cd mobile && pnpm install
pnpm exec expo run:ios       # or: expo run:android (device or simulator)
```

Config lives in `app.json` under `expo.extra`: `apiUrl` (the deployed HTTP API)
and `defaultUserId`. Backend requirements (both on the `feat/lean-rebuild` stack):
the `POST /upload-url` route and the `.m4a` S3 trigger.

## Honest status

- Typechecked and scaffolded; **not yet run on a device** (needs Xcode/Android toolchain).
- Captions are best-effort: on some Android devices the system recognizer takes the
  mic exclusively and captions will not show while recording; the recording itself
  never depends on them, and the stored transcript always comes from the batch pass.
- Background recording is enabled on iOS (`UIBackgroundModes: audio`), so pocket
  recording works with the screen off.
- No login yet: `defaultUserId` identifies the recorder (same trust model as the
  web app's cookie).
