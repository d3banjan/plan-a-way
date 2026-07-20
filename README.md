# plan-a-way

Talk (or type) to plan your day. You tell a large language model — using **your own API key** — how to rearrange your schedule in plain language ("move my meeting with Dean after lunch", "block 2–3pm for deep work", "add 15-minute travel buffers around anything not at home"), and it proposes calendar changes you review before anything is applied.

**Live demo: https://d3banjan.github.io/plan-a-way/** — loads with no key; the recorded demo and example prompts run offline.

It runs entirely in your browser. There is no backend and no server.

## Why it's built this way

- **The model never touches a real calendar.** It only edits an in-app *sandbox*. You review every change as a before/after preview and approve it before it applies. A real calendar is only ever written by you, once, via an `.ics` export you download and open yourself.
- **Bring your own key.** No API key of mine ships in the app. Your key stays in the browser — in memory and `sessionStorage` by default, and only in `localStorage` if you explicitly opt in. Nothing is sent anywhere except directly to the model provider you chose.
- **No telemetry, no tracking, no data egress.** Your schedule and your key never leave your machine except for the provider call you initiate.
- **The model emits *operations*, not state.** It returns a small set of five verbs (add / move / delete an event, block time, add a note) as structured JSON. A deterministic client resolves references ("after lunch"), validates times and conflicts, and only then applies them — so a bad model response can't corrupt your plan.

## What's under the hood

- Three providers, bring-your-own-key: Anthropic (Claude), OpenAI, and native Google/Gemini — with account-visible model discovery after you save a key.
- Confirm-before-apply with a ghost-card diff, full undo/redo, and drag-and-drop to move events directly.
- An **evals pane**: golden test journeys plus your own captured corrections, run across models with per-case pass/fail, latency, tokens, and estimated cost — honest per-run results, never a single "accuracy %".
- Voice input (Web Speech) and spoken responses; day and week views; `.ics` export.

## Run it locally

```bash
bun install
bun run dev      # http://127.0.0.1:5173
bun run test     # unit + component tests
bun run build    # production build to dist/
```

Then open Settings, paste an API key for one provider, and start planning. No key needed to explore — the recorded demo and example prompts run fully offline.

## Stack

Vite + Svelte + TypeScript, Vitest for tests, IndexedDB for storage, Web Speech for voice. Deployed as a static site to GitHub Pages.
