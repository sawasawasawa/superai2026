# Relevnt live transcribe (browser, Vite-bundled)

Hit record, talk, watch Amazon Transcribe stream the words back. No backend: the browser
streams mic audio straight to Transcribe. The AWS SDK is bundled with Vite so it uses its
BROWSER runtime (a raw CDN import gave the Node build and crashed with "Qo is not a function").

## 0. Instant gut-check (zero code, on your Mac)

AWS Console -> Amazon Transcribe -> Real-time transcription -> Start streaming -> allow mic -> talk.

## 1. Creds

```bash
cp config.example.js public/config.js
```
Paste your temp creds (accessKeyId / secretAccessKey / sessionToken) into `public/config.js`. Region us-west-2.
`public/config.js` is gitignored - never commit it (the hackathon repo is public).

## 2. Run locally (Mac, localhost, no HTTPS needed)

```bash
npm install
npm run dev        # http://localhost:5173 -> Record -> talk
```

## 3. Deploy + expose (HTTPS, needed for phone mic)

```bash
vercel deploy --prod          # Vercel runs `vite build`, serves dist/, runs the auth middleware
```
Live: https://web-puce-three-13.vercel.app  (login: buaya / <BUAYA_PASSWORD>)
Open it on your phone, enter the password, hit Record.

## Auth gate

HTTP Basic Auth via `middleware.ts` (@vercel/edge), password from the `BUAYA_PASSWORD` env var,
fail-closed if unset. Change it:
```bash
vercel env rm BUAYA_PASSWORD production && vercel env add BUAYA_PASSWORD production   # then redeploy
```

## Notes

- Language is `en-US` in src/main.js; switch to `en-IN` / `en-AU` for stronger SG-accent handling.
- Temp creds expire in a few hours. When the stream starts 403-ing: update `public/config.js`
  and `vercel deploy --prod`. Clean upgrade: a Cognito unauth pool (short-lived creds, no secrets
  in the client).
- This page only shows the stream. To also STORE audio + feed the analysis and knowledgebase, tee
  the PCM to the deployed WebSocket / S3, which drives the async transcribe and analyze pipeline.
