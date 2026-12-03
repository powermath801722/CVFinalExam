# Testing strategy for Web Workers, Wasm and IndexedDB
**Sources:** [D] MDN Using Web Workers https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers ; [D] MDN `Worker.terminate`
https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate ; [D] MDN Using IndexedDB https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB ;
[D] MDN `IDBOpenDBRequest` blocked event https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event ; [D] MDN `StorageManager.estimate`
https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate ; [D] Playwright BrowserContext https://playwright.dev/docs/api/class-browsercontext ;
[D] Node.js test runner https://nodejs.org/api/test.html .

## Test pyramid for this app ([R])
| Layer | Where | What |
|---|---|---|
| Pure logic | Node (`node:test`) | `js/vision/pipeline.js` with OpenCV.js loaded in Node (`knowledge/_shared/load-opencv.cjs`), stats, validation metrics, router, histogram binning, label overlay |
| Worker protocol | Chromium (Playwright) | RPC request/response ids, progress messages, error serialisation, cancel = terminate + respawn, watchdog |
| Persistence | Chromium, fresh context per test | schema creation, migrations from every old version, Blob round-trip, quota warning path, reset |
| End-to-end | Chromium + `tools/serve.mjs` | import → analyse → save → reload → export; keyboard-only path; dark mode; 320 px reflow |
| Non-functional | Chromium | responsiveness (rAF gaps), memory/leaks (Wasm heap growth over N runs), image-size limits |

## Workers ([D] facts → [R] tests)
* Messages are structured-cloned; transferables (`ArrayBuffer`, `ImageBitmap`) are **detached** in the sender after transfer →
  test that the main thread doesn't reuse a transferred buffer (its `byteLength` becomes 0).
* `terminate()` stops the worker immediately; no `finally` runs inside it → cancel tests must check that the client rejects the
  pending promise, respawns, and that the *next* job succeeds.
* Errors inside the worker arrive as `error` events (uncaught) or as our protocol's error replies — test both, including a
  Wasm out-of-memory (`RangeError`/abort) on an oversized image, asserting a user-readable message and a working restart.
* Watchdog: with fake timers in Node (`mock.timers`) for logic; in Chromium with a worker that deliberately never replies.

## IndexedDB ([D] facts → [R] tests)
* Each Playwright `browser.newContext()` starts with empty storage → isolation without manual cleanup.
* Upgrade blocked: open the DB at v1 in page A, then v2 in page B **in the same context** → B must get `blocked`, A must receive
  `versionchange` and close; the UI must show the "close other tabs" message.
* Migrations: seed a v1 database (raw IDB calls), load the app (v2+), assert data preserved and new stores/indexes exist.
* Transactions auto-commit when no requests are pending at the end of a task → a test that `await`s a non-IDB promise
  (e.g. `crypto.subtle.digest`) mid-transaction must expect `TransactionInactiveError`; the code must hash *before* opening the tx.
* Blobs: store a `Blob`, read back, compare SHA-256 — originals are immutable.
* Quota: `navigator.storage.estimate()` values are browser estimates — test the *warning logic* with injected numbers, not real quota.
* Existing runnable reference: `knowledge/indexeddb-expert/examples/run-in-chromium.mjs`.
