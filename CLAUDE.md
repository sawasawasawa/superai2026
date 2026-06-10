# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working in this repository.

## What this repo is

**Relevnt**, a wearable second brain for real conversations, built for the SuperAI NEXT 2026 hackathon (36h agentic AI, Marina Bay Sands). It is a working, deployed product, not a planning repo. Start with [README.md](./README.md), then [AGENTIC_ARCHITECTURE.md](./AGENTIC_ARCHITECTURE.md) and [infra/ARCHITECTURE.md](./infra/ARCHITECTURE.md).

The conversation loop: **Prep** (Scout researches the person via Exa, Briefer drafts a brief + checklist) to **Assistant** (record, live transcribe, Live Copilot nudges, then a post-call analyze + verdict) to **Knowledgebase** (a shared store you chat with via grounded RAG).

## Codename: the product is Relevnt, the AWS stack stays `buaya`

The product was prototyped under the codename `buaya` (crocodile). User-facing names are **Relevnt**. The AWS layer keeps the original slug on purpose, because those are live deployed identifiers and renaming them would rebuild running infrastructure. **Do not rename these:**

- CloudFormation stack `BuayaStack`; constructs `BuayaWs`, `BuayaHttp`, `BuayaUsers`, `BuayaEvents`, `BuayaPrep`.
- Files `infra/lib/buaya-stack.ts`, `infra/bin/buaya.ts`, and the `infra/cdk.json` path to them.
- Secret paths `buaya/exa-api-key`, `buaya/elevenlabs-api-key`, `buaya/stripe-api-key`.
- Frontend config globals `window.BUAYA_API` / `BUAYA_WS` / `BUAYA_BUCKET` / `BUAYA_CREDS` / `BUAYA_USERS` (the contract with the deployed `config.js`), the `buaya_user` cookie, the `buaya_outbox` key, and the `userId: 'buaya'` data key (this is Mateusz's recorder id, tied to existing DynamoDB rows).
- The `web/public/buaya.css` filename and the diagram/asset filenames under `docs/`.

Everything a human reads (titles, UI copy, prose, diagram labels) is Relevnt.

## Structure

- `web/` Vite single page app, deployed on Vercel. `index.html` is the raw streaming recorder; `app.html` is the Relevnt product (3 screens + Wall chat). App code is in `web/src/app/` (`main.js`, `convo.js`, `api.js`, `capture.js`, `record.js`, `icons.js`). `middleware.ts` is HTTP Basic Auth via Vercel Edge.
- `infra/` AWS CDK (TypeScript). The whole stack is `lib/buaya-stack.ts`; all handlers (agents + API + the async transcribe/analyze pipeline) are in `lambda/`.
- `docs/` the design doc and architecture diagrams.
- `buaya_case/` the parametric 3D printable pendant case (the physical prop).

## Build and run

Frontend:
```bash
cd web && npm install
cp config.example.js public/config.js   # temp creds + HttpApiUrl; gitignored, never commit
npm run dev                             # http://localhost:5173/app.html
npm run build                           # vite build (must pass before shipping)
```

Backend (AWS CDK):
```bash
cd infra && npm install
npx cdk deploy --profile superai2026    # account 766819245064, us-west-2
npx cdk deploy --hotswap --profile superai2026   # code-only Lambda changes in seconds
```

Use the `superai2026` AWS profile; the default profile is a different account and fails. Bedrock model access must be enabled once per account in the console. Lambdas are bundled as plain assets (no esbuild), runtime Node 20.

Physical case (CAD venv is `.venv-cad/`, already provisioned with numpy + trimesh):
```bash
./.venv-cad/bin/python buaya_case/croc_case.py   # writes the STL + preview
```
Tune the fit via the constants block at the top of `croc_case.py`. See `buaya_case/README.md`.

## Honesty guardrails (keep claims grounded)

- The Step Functions courtroom (Watcher/Prosecutor/Judge) is orchestration scaffolding; the real analysis and verdict run in one Lambda, `AnalyzeFn`. Do not claim an autonomous multi-agent courtroom.
- Relevnt does not learn or self improve between runs.
- ElevenLabs (spoken verdict) and Stripe (charge on a guilty verdict) are reserved: secret slots and UI affordances exist, the calls are not wired.
- Bedrock Claude is intermittently denied in the sandbox; the RAG path runs on Titan embeddings + Nova generation with model fallbacks throughout.

## Conventions

- No em dashes or en dashes in any output (prose, code, comments, commits).
- Never commit secrets. `web/public/config.js`, `.env`, creds, and `MEMORY/` are gitignored.
