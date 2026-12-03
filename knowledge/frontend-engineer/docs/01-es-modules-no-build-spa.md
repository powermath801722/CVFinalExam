# Dependency-free ES-module SPA: modules, routing, state
**Sources:** [D] MDN JavaScript modules guide https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules ; [D] MDN `import`
https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import ; [D] MDN dynamic `import()`
https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import ; [D] MDN `Worker()` constructor (type: "module")
https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker ; [D] MDN `hashchange` event https://developer.mozilla.org/en-US/docs/Web/API/Window/hashchange_event .

## Facts about modules ([D] MDN)
* `<script type="module">` is **deferred** by default, runs in strict mode, has its own top-level scope (no globals), and is
  evaluated once per URL however many times it is imported.
* Module scripts are fetched with CORS: opening `index.html` via `file://` fails — always serve over HTTP (`tools/serve.mjs`,
  Netlify). Import specifiers must be relative (`./`, `../`) or absolute URLs; bare specifiers (`'lodash'`) need an import map.
* Imports are **live read-only bindings**; `export default` plus named exports; `import()` returns a promise → lazy-load heavy views.
* Top-level `await` is allowed in modules (blocks evaluation of dependants — use sparingly at app start).
* `new Worker(url, { type: 'module' })` creates a module worker; our OpenCV worker uses a **classic** worker because the vendored
  opencv.js is a UMD script loaded with `importScripts` (not available in module workers).
* The server must send a JavaScript MIME type (`text/javascript`) for `.js`/`.mjs`; strict MIME checking rejects others.

## Project layout rules ([R], consistent with CLAUDE.md)
* No framework, no bundler, no npm runtime deps. Pure logic in modules that run unchanged in Node (tests) and browser.
* One module per view (`js/ui/library.js`, `workspace.js`, …) exporting `mount(root, ctx)` / `unmount()`; views never reach into
  each other — they communicate through a small store (`subscribe`, `getState`, `dispatch`) and the router.
* **Routing:** hash routes (`#/workspace/<imageId>?tab=qc`) because Netlify serves static files without rewrites by default and
  hash changes never hit the server; deep links survive reload (see `examples/03-hash-router.mjs`). Decode route params with
  `decodeURIComponent` inside try/catch; unknown routes render a Not-found view with a link home.
* **State:** in-memory store for UI state; IndexedDB (via `js/db.js`) is the source of truth for data; the worker owns pixel
  processing. Never keep two copies of the same truth without a version check.
* Lazy-load rarely used views with `import('./ui/validation.js')` to keep first load small.
* Long work never on the main thread: pixel loops > ~5 ms per frame go to the worker (Probe measures frame gaps).
