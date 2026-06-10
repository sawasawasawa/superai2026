# relevnt: networking co-pilot (demo deck)

An interactive "studio" demo of the product: a phone walking the 8-beat flow (Profile, Prep + Scout, Briefer, Live Copilot, Transcribe + Analyze, courtroom Verdict, Follow-up, Ask the wall) next to a live engine graph of the real lambdas plus the Vercel edge tier lighting up beat by beat.

- Open `relevnt-networking-copilot.html` directly in any browser (self-contained: React, ReactDOM, and Babel are inlined).
- Toggle Interactive / Reel. Navigate with the arrow keys or the transport bar; Reel autoplays.

## Editing the content

Everything is editable JSX in `src/`:

- `src/02-data.jsx` is the demo script and the engine graph: `ME`, `PREP`, `TRANSCRIPT`, `VERDICT`, `FOLLOWUP`, `ASK`, plus `NODES` / `EDGES` / `FRAMES`. This is where most edits go.
- `src/04-screens.jsx` the phone screens, `src/03-engine.jsx` the engine graph component, `src/05-app.jsx` the studio shell, `src/01-tweaks.jsx` the tweaks panel, `src/app.css` the styles.

Rebuild after editing:

    ./build.sh

(needs `curl` + internet to fetch React, ReactDOM, and Babel standalone, which it inlines into the single file).

## What this update changed

Reflects the current deployed stack (mirrors `infra/` + `web/`):

- Adds a **Vercel AI Gateway** node (the provider-agnostic generation entry point that `ask.js` and the live-agent use) and a **LIVE-AGENT** node (the Vercel edge real-time tier, `web/api/live-agent.ts`).
- Refreshes generation labels to "via Gateway" and the engine badge to "Vercel · AWS · Exa · Gateway".

See [../STACK.md](../STACK.md) for the matching architecture diagram.
