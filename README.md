# Aide — SLM frontend prototype

This is the independent portfolio prototype for **Aide**, a bounded small language model assistant (`Qwen3-0.6B` planned baseline). Built with zero-dependency HTML, CSS, and browser JavaScript.

## Run locally

From this folder, run `node server.mjs` (or `npm run dev`), then open `http://127.0.0.1:3000`. No dependency installation is needed.

Run `npm run check` to verify JavaScript syntax, or `npm run build` to run syntax checks and package the static site into `dist/`.

## Deploy to Cloudflare

Aide compiles to static files (`index.html`, `styles.css`, `app.js`, `_headers`) in `dist/` and requires no Node.js runtime in production.

### Option 1: Cloudflare Workers (Git or CLI)

`wrangler.jsonc` is preconfigured for Cloudflare Workers with Static Assets (`./dist`):

- **Build command**: `npm run build`
- **Deploy command**: `npx wrangler deploy`

### Option 2: Cloudflare Pages (Git integration)

- **Framework preset**: `None`
- **Build command**: `npm run build`
- **Build output directory**: `dist`

## Try the experience

- Explore **Overview** and launch **Workspace** to test Aide's interactive walkthrough across **SLM & scope**, **Method & plan**, and **Grounding & UX**.
- Reply to follow-up clarifications directly in chat or switch between recent conversation threads saved per browser tab (`sessionStorage`).
- Open **Settings & preferences** (`⚙`) or click **Inspect ↗** on any assistant message to switch light/dark mode, adjust response style, edit grounding context, or compare grounded targets against untuned `0.6B` baseline risks.

Responses are authored portfolio examples. Model training (`Qwen3-0.6B` + LoRA) and live inference remain planned milestones.
