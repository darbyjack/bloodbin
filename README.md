# Paste

A small, unlisted plain-text paste service for Cloudflare Workers. Blood owns the routes,
validation, compile-checked page markup and storage decisions; Artery 0.1.0 supplies typed routes
and the Workers host. CSS and a small DOM adapter are static assets. Editing uses a native
`textarea`, so mobile selection, copy, keyboard input and scrolling stay browser-native.

## Local setup

Use Blood **0.0.23**, Node.js 24 or newer, Clang 16 or newer, and `wasm-ld` on `PATH`.
Install Blood from the matching [v0.0.23 release](https://github.com/anomalyco/blood/releases/tag/v0.0.23),
then run:

```sh
npm ci
blood --version              # blood 0.0.23
npm test                     # native Blood / Artery tests
npm run test:integration     # real local workerd + D1
npm run dev                  # http://localhost:8787
```

The local Worker and D1 state stay on the machine. `npm run build` produces the WASM Worker.
The D1 table is initialized by the app on its first API request.

## Deploy later

Create a D1 database in the Cloudflare account, put its ID in `wrangler.jsonc`, then run
`npm run deploy`. That command builds the Blood app and invokes `wrangler deploy`; it is not
needed for local development.

Pastes are permanent and readable by anyone with the link. Keys use 128 bits from Web Crypto;
D1's primary key and `INSERT OR IGNORE` prevent overwrites if a collision occurs. The service
accepts plain UTF-8 text up to 256 KiB, with a 1,024-paste total cap (256 MiB of content at most).
The Worker wrapper counts streamed request chunks before Artery buffers them, including uploads
without `Content-Length`; concurrent over-limit streams are rejected at the same 256 KiB bound.
Cloudflare's HTTP ingress may reject a malformed `Content-Length` before the Worker runs; the
application cap applies to requests that reach its counted stream reader.
It has no listing route. Raw responses use `text/plain`,
`nosniff`, and a sandbox CSP. The UI renders saved text with `textContent`.

The official Blood `ui.web` package is not used for this editor. Its README describes a
`ui.App` surface rendered through canvas layers plus an accessibility projection and input/edit
bridge; the browser host creates two canvas overlays, and its editor bridge maps DOM editing into
the surface protocol. That would replace the native full-document text area with a canvas-backed
surface and add a separate WASM UI host to this already-hosted Artery Worker. Artery's compile-time
`Template` derive does fit the page structure, so the complete document shell and controls are
now authored in Blood, with only CSS and DOM event/state wiring in browser JavaScript.

For a public deployment, add a Cloudflare rate limiting rule for `POST /documents` at the edge
and set a threshold that fits the intended audience. This app does not store request content in
logs. If no Cloudflare zone is in front of the Worker, add an abuse control at the platform edge
before opening the service broadly.

Artery 0.1.0 documents Blood 0.0.19. This app builds and passes its four native tests and local
Workerd+D1 integration suite with Blood 0.0.23 and artery-workers 0.1.0. Both projects are pre-alpha.
