# Review — Rework: worker edges RPC + step transfer, client startup/transfer, service worker (Iris, opencv-expert)

Audit N7 (docs/final-audit.md §3): matrix-mandated independent review of Forge's rework deliverables. Reviewer: Iris
(opencv-expert). Date 2026-12-04. **Read-only review**: I changed none of the reviewed files.
Scope: `workers/vision.worker.js` (edges path, step transfer, `apiCheck`, startup measurement), `js/worker-client.js`
(`edges()`, `info.startup`, per-job `transfer` cost, watchdog/cancel/recovery as they touch edges), `sw.js`, `js/sw-register.js`.
Files as on disk during this session (Forge and Juno were editing in parallel; line numbers refer to that state).

Environment for the measured items: Chromium 158.0.8127.36 (Playwright), Node v22.23.5, vendored OpenCV.js 4.12.0. Images
synthetic. Evidence labels: [measured] = a command I ran this session; [code] = established by reading the code path, with the
exact trigger stated; [R] = recommendation.

## Verdict

| Part | Verdict |
|---|---|
| Worker edges path + step transfer | **ACCEPT.** No Mat is allocated in the worker (all Mats live in `edgeDetect`, which has 0 live in Chromium, `tests/edges.browser.mjs` W4d). Buffers are transferred correctly, a view sharing a buffer or the Wasm heap is copied first, and the input bitmap is closed on every path. Three NON-BLOCKING items (W1–W3). |
| Client `edges()`, startup, transfer cost | **ACCEPT.** Same queue, watchdog, cancel and fatal semantics as `analyze`. The cost fields are defined against one shared clock. Two NON-BLOCKING items (C1, C2). |
| `sw.js` + `js/sw-register.js` | **ACCEPT after B1** (one BLOCKING item, two-line fix), plus NON-BLOCKING S1–S4. The cache-first logic, atomic install, offline navigation fallback and opt-in update flow are correct. |
| Release state | `node tools/check-sw.mjs` currently **FAILS** (`ASSET_DIGEST 328898be21b01025 != f8920c15e1124f1f`) [measured]. This is expected while precached files are being edited, including my `js/vision/pipeline.js` change today. `--fix` must run as the last step before release (Forge's documented rule, architecture §7.5). |

## BLOCKING

**B1 — A failed update install can delete the cache the active service worker is serving from (`sw.js` install handler).** [code]
- The cache name is `CACHE = 'msrl-' + RELEASE + '+' + ASSET_DIGEST`, and `ASSET_DIGEST` deliberately excludes `sw.js` itself (tools/check-sw.mjs:59–61).
- Any edit to `sw.js` *logic* without a `RELEASE` bump therefore makes browsers install a new worker whose `CACHE` has the **same name** as the active one.
- That install writes into the live cache in place. Harmless, because the assets are identical by digest.
- But if any precache fetch fails (a flaky connection during the background update), the `catch` runs `await caches.delete(CACHE)`. That deletes the **active** worker's cache.
- The old worker stays in control, but every `cacheFirst` / `navigate` lookup now misses. Offline reopen (masterclass slides 2, 9, 10) is broken until the user is online again.
- The comment "never leave a half-filled cache behind; the previous version keeps control" is true only when the names differ.

Fix [R], either of:
- (a) In install: `const existed = await caches.has(CACHE);` before filling, and in the `catch` delete only `if (!existed)`.
- (b) Make the name change whenever `sw.js` changes, e.g. include a `SW_REVISION` constant (or a hash of `sw.js` minus its own digest line) in `CACHE`, and have check-sw enforce it.

(a) is the smaller change. Suggested regression test for Probe: install v1 → edit only a comment in `sw.js` → make one precache URL 500 → trigger the update → go offline → reload: the app must still load.

## NON-BLOCKING

### Worker (`workers/vision.worker.js`)
- **W1 — the preview ImageBitmap can leak on one error path.** `runEdges` creates `preview = out.transferToImageBitmap()` *before* it builds `steps`. If that loop throws (`d.slice()` failing under memory pressure), the exception reaches `handle().catch`. `closeSource(msg)` closes only the *input* bitmap, so `preview` is never closed. Only `post()` failures close it. GC reclaims it eventually. [R] Build `steps` first, or wrap from `transferToImageBitmap` to `post` in one `try { … } catch { preview.close(); throw }`.
- **W2 — the {data,width,height} edges input is no longer byte-exact for semi-transparent pixels.**
  - Measured in a Chromium dedicated worker (putImageData → getImageData on an OffscreenCanvas, random RGB, 256×64):
    - alpha 255: 0 bytes differ;
    - alpha 128: 24,347 bytes differ, max |Δ| 1;
    - alpha 10: 47,043 bytes differ, max |Δ| 13 (canvas premultiplication).
  - `toCanvas` (needed so `cv.imread` reads a canvas, slide 7) introduces this for {data} inputs. `analyze` uses the data directly.
  - For bitmap/Blob inputs both paths already go through `drawImage` → `getImageData`, so they are equally affected.
  - `COLOR_RGBA2GRAY` ignores alpha but uses the altered RGB.
  
  Opaque images, which covers all bundled samples, are exact. [R] One line in docs/13 / the Edge Lab limitations: "semi-transparent pixels are premultiplied by the browser canvas before `cv.imread`".
- **W3 — the edges pre-flight reuses the analyze memory model** (`preflight(..., 'none')`: 48 B per analysis pixel plus 5 B per original pixel). `edgeDetect` peaks far lower: RGBA + grey + blur + edges ≈ 4 + 1 + 1 + 1 B per pixel at full resolution, before any downscale, plus thumbnails. So the guard is conservative (safe) but may refuse images the Edge Lab could process. The comment says so ("conservative for edges"). [R] Acceptable; revisit only if users hit it.
- **Correct, checked:**
  - `edges.buffer` and each `steps[k].data.buffer` are transferred, and a buffer that is shared or is the heap is `slice()`d first. The `indexOf` check prevents listing one buffer twice, which would be a `DataCloneError`.
  - The input canvas is zeroed after use.
  - `previewVia` honestly reports `cv.imshow` vs `putImageData`.
  - The out-canvas size check detects a non-drawing `edgeDetect` and falls back without Wasm.
  - `plainOpts` strips non-cloneables.
  - `apiCheck` consumes `MSRLPipeline.OPENCV_FUNCTIONS_USED`, added today, 43 names. My `tests/opencv-api.test.mjs` asserts each one exists, plus static and dynamic completeness. Minor: `Size`, `Point` and `Scalar` are plain JS constructors in this build, so `kinds` labels them `function`, not `class`. That is accurate, but the UI should not call them "Embind classes".

### Client (`js/worker-client.js`)
- **C1 — `edges` sends the options twice** (`msg.config` and `msg.opts` are the same object), so they are structured-cloned twice. They are tiny; cosmetic only. If a caller ever passes `outCanvas` in `opts` from the main thread, `postMessage` throws `DataCloneError`. That is handled (job rejected with reason `post`, transfer closed), but a clearer message would help. [R] Strip `outCanvas` client-side, or document that the worker owns the output canvas.
- **C2 — Timing definitions.**
  - `transferMs = toWorkerMs + toMainMs` uses `performance.timeOrigin + now()` on both threads. That is a valid shared clock [D MDN, as cited], but `toMainMs` also includes main-thread queueing (the comment says so).
  - `info.startup.workerBootMs` is "worker time origin → first script line" and does not include the time between `new Worker()` and the worker's time origin. `clientInitMs` covers that from the page's side.
  - Both are honestly documented. [R] In the slide-5 UI, label `transferMs` as "copy + delivery (+ queueing)", not as pure copy cost.
- **Correct, checked:** the payload snapshot starts synchronously. `closeTransfer` closes snapshot bitmaps on abort and post failure. The watchdog kills and coalesces recovery, so a late result cannot arrive from a terminated worker. Fatal errors poison and respawn. The edges watchdog scales with `maxSideOf(opts)` like analyze. The resolved `preview` is documented as owned by the caller.

### Service worker (`sw.js`, `js/sw-register.js`)
- **S1 — Version skew across tabs after an update.**
  - `applyUpdate` arms `location.reload()` on `controllerchange` only in the tab where the user clicked Reload.
  - On activate, the new worker deletes the old cache and `clients.claim()`s every tab.
  - A second tab keeps its already-loaded old modules but now lazily `import()`s views (`js/app.js:20–29`) and respawns `workers/vision.worker.js` + `pipeline.js` (after cancel/fatal) from the **new** cache.
  - Result: mixed versions of client, worker and pipeline.
  
  [R] In `registerServiceWorker`, listen for `controllerchange` in every tab. When the change was not initiated locally, show "The app was updated in another tab — Reload" (or reload when idle).
- **S2 — Runtime cache-first for non-precached same-origin files.** Responses are stored in the versioned cache and dropped on the next version. This is correct, but a file that is not precached and changes *within* a version (only possible if a deploy skips `check-sw --fix`) is served stale until the next version. Mitigated by the check-sw rule. No change needed.
- **S3 — Precache fetches use `cache: 'reload'`** for app files and `'default'` for `/vendor/` (immutable, D19), and reuse an older cache's vendor entry to avoid a 10.9 MB re-download. Correct. Note that the reuse matches by URL only, so it relies on the D19 rule that a vendor path is never reused for different bytes. Keep that rule documented.
- **S4 — `navigate()` stores successful navigations with `ignoreSearch` matching.** Hash routes never reach the server, so this is fine. The offline fallback chain `index.html` → `./` → 503 text is correct. Registration uses `updateViaCache: 'none'`, and `/sw.js` is excluded from the fetch handler and served `max-age=0, must-revalidate` [measured, check-sw output].
- **Correct, checked:**
  - No `skipWaiting()` on install, so an update never swaps code under a running analysis.
  - Activate deletes only `msrl-*` caches.
  - Third-party and non-GET requests and Range requests are ignored.
  - Redirected responses are cleaned before caching (Chromium navigation rule).
  - `getVersion` has a timeout.
  - `onReady` waits for `controllerchange` on the first install.

## Outside scope, for Juno (seen while tracing the preview's lifetime)
`js/ui/view-edges.js:451` reads `if (res.preview !== main) closeIf(res.preview); else closeIf(res.preview);`. Both branches close the preview right after painting. If `main` (the preview) is later reused, e.g. to encode `edgesBlob` for Save, or for a repaint on resize or theme change, it will already be closed (`width` 0). I did not trace whether it is reused; Juno should confirm.

## Commands run (this session)
- `node tools/check-sw.mjs` → `73 precached URLs served 200`; `FAIL ASSET_DIGEST … run --fix`; `/sw.js … max-age=0, must-revalidate`.
- `node tests/edges.browser.mjs` → 15/15, including worker Mat accounting 0 live and the ImageBitmap preview 96×80.
- Canvas round-trip probe (scratch script, Chromium dedicated worker), results in W2.
