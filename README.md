# Assistant SLM frontend

This is the independent portfolio copy of the frontend from `ridhisha-tyagi/assistant-slm` at commit `476f6f0`. It has its own files and Git history. Continued SLM development happens in the original repository. Changes can be brought into this portfolio copy explicitly when desired.

A responsive portfolio prototype for the standalone assistant. Built with HTML, CSS and browser JavaScript. The tiny Node server serves the frontend locally.

## Run locally

From this folder, run `node server.mjs`, then open http://127.0.0.1:4173.
Alternatively, run `npm run dev`. No dependency installation is needed.

Run `npm run check` to check JavaScript syntax. The frontend can also be served by any static host using this folder as the document root. Google Fonts provides DM Sans and Instrument Serif, with local fallback fonts when offline.

## Try the experience

- Select a capability and use either suggested prompt.
- Continue the supplied follow-up to explore a short conversation.
- Choose concise or detailed style before sending an example.
- Type a custom message. Requests outside the authored examples explain the demo's scope.
- Use Enter to send and Shift+Enter for a new line.
- Download a plain-text transcript or start a fresh conversation.
- Open Project notebook, expand a milestone, and inspect evaluation criteria.

Responses are authored examples selected by local rules. Live inference and fine-tuning remain future work. No user text is sent to a model service. Conversations persist across reloads in this tab's session storage. New conversation clears the stored conversation. No authentication or account setup is needed.

## Implementation

`index.html` defines the page and accessible controls. `styles.css` defines responsive layouts and motion preferences. `app.js` owns demo scenarios, conversation state, sample responses, navigation and transcript export. `server.mjs` serves an explicit allowlist of static files on loopback.

Replace the sample-response function with an asynchronous inference client when a model service is ready. Keep the browser free of provider credentials. Model latency, grounding and safety will require their own evaluation after that integration.
