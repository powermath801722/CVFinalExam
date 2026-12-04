# VisionClient API notes (Forge; updated for D15 / Probe review B1, B2, N1–N9)

Contract summary: `docs/architecture.md` §2–3. Code: `js/worker-client.js`, `workers/vision.worker.js`.
Tests: `node tests/worker.browser.mjs` (Chromium, D2 CSP); adversarial probes in `tests/adversarial/probe-worker*.mjs`.

```js
import { VisionClient, preflight, LIMITS } from './js/worker-client.js';
const vc = new VisionClient({ url: 'workers/vision.worker.js', timeoutMs: 60000, initTimeoutMs: 45000,
                              timeoutPerMegapixelMs: 10000, onState: (state, detail) => {} });
await vc.init();                     // -> info {opencv:'4.12.0', pipelineVersion, heap, heapHigh, heapWarning}
const res = await vc.analyze(source, config, { onProgress: ({stage, pct}) => {}, transfer: false });
const qc  = await vc.qc(source, config);
const { heap, poisoned } = await vc.memory();
vc.cancel(); vc.restart(); vc.dispose();
```

## Sources
* ImageBitmap, ImageData, Blob, or plain `{data, width, height}`.
* Plain objects (N4): `data` must be a `Uint8ClampedArray` or `Uint8Array` of length `width·height·4`; `width`/`height` positive safe
  integers. Anything else rejects immediately with reason `'input'`, stage `'decode'`.
* Blob/ImageData are decoded with `createImageBitmap(src, {premultiplyAlpha:'none', colorSpaceConversion:'none'})`.
* **Snapshot at enqueue (N1):** the copy (`createImageBitmap` for bitmaps/ImageData/Blob; `new Uint8ClampedArray(data)` for plain
  objects) starts synchronously inside `analyze()`/`qc()`. The caller may reuse, mutate or close its source right after the call.
  Queued jobs therefore hold their own copy (memory cost = one image per queued job).
* `{transfer: true}` moves the caller's ImageBitmap (or the plain object's whole `data.buffer`) instead of copying it; the caller's
  object is then detached.

## Pre-flight size refusal (B2, D15)
Runs in the client at enqueue (Blob: after decode, before posting) and again in the worker before any Wasm call.
* `width·height·4 > 768 MiB` → refused.
* `8 MiB + 5·W·H + k·w·h > 900 MB` → refused, with `k = 48` B per analysis px, or `k = 70` when `background.method` is
  `'gaussianDivide'` (W×H original; w×h analysis size after `maxSide`, clamped to 64…4096 as in the pipeline). The `5·W·H` term
  covers the RGBA + grey copies the pipeline holds at original size until the job ends.
* Coefficients (D15 amendment 2, K8) come from the measured sbrk high-water mark of pipeline 1.1.0, fresh module per case, in Node
  and Chromium [measured, synthetic]: 42–46 B/analysis px (top-hat r ≤ 250, bilateral 21, median, CLAHE, adaptive, invert, close, watershed),
  ≈ 63–65 with gaussianDivide, 5.00 B/original px (exact, no margin), 6.8 MiB static. Typical and worst-config accepted jobs
  peak ≤ 858 MiB; pathological content with millions of 1-px objects exceeds the estimate (K16: 870.8 MiB at 4096²) and relies on
  the ≥ 153 MiB hard headroom; this build's
  `WebAssembly.Memory` maximum is fixed at 1024 MiB. Largest accepted squares and the evidence: `docs/performance-report.md` §5.
* Rejection: `Error` with `name 'ImageTooLargeError'`, `reason 'too-large'`, `code 'too-large'`, `stage 'preflight'` and a readable
  message. The worker is not restarted; the next job runs normally. `preflight(w, h, maxSide, config?)` and
  `estimateFootprint(W, H, w, h, config?)` are exported for UI pre-checks; without `config` the default (top-hat) coefficient is
  used, but jobs are always checked with their own config.

## States (`onState(state, detail)`)
| Situation | Sequence |
|---|---|
| init | `loading → ready` |
| job | `processing` (repeated with `{stage, pct}` on each progress message) `→ ready` (`detail.heapWarning` when high) |
| job error (bad config, too-large, decoded OpenCV error) | `error {message, stage} → ready` (worker kept) |
| **fatal** (B1) | `error {message, stage, fatal:true} → recovering → ready` (worker terminated and respawned) |
| `cancel()` | `cancelled → recovering → ready` (hold "Cancelled" in the UI briefly) |
| `restart()` | `recovering → ready` |
| watchdog | `processing → recovering {reason:'timeout'} → ready` |
| crash / messageerror / script load error | `error` (worker discarded; the next call respawns) |
| `dispose()` | `idle`; every later call rejects `'disposed'` |

## Rejections (`err.reason`, plus `err.stage`, `err.code`)
| reason | message | when |
|---|---|---|
| `'cancel'` | `cancelled` | `cancel()`: running and queued jobs |
| `'restart'` | `restart` | `restart()`: running and queued jobs |
| `'timeout'` | `timeout: worker restarted` | watchdog (only the stuck job; queued jobs run after recovery) |
| `'fatal'` | e.g. `OpenCV failed with an undecodable exception (pointer 120), most likely out of Wasm memory — try a smaller maxSide or downscale the image. The worker will be restarted.` | undecodable numeric throw, `RuntimeError`, abort, "null function", out-of-bounds, OpenCV OOM (`code` `'wasm-exception' | 'runtime' | 'oom' | 'poisoned'`) |
| `'too-large'` | pre-flight message | see above |
| `'worker'` | worker's message (e.g. `invalid threshold.method …`, stage `config`) | recoverable error inside the worker |
| `'input'` | `Unsupported image source …` / validation message | rejected in the client before anything is sent |
| `'crash'` | `Worker error: …` | uncaught worker error, messageerror |
| `'init-failed'`, `'init-timeout'` | … | initialisation failed (queued jobs are rejected too) |
| `'dispose'` | `disposed` | after `dispose()` |

## Fatal errors and poisoning (B1)
After an undecodable numeric throw, for example an Emscripten allocation failure, the Wasm module can be left inconsistent:
later calls failed with "null function" while the old client still reported `ready`. Now:
* the worker classifies the error as fatal, replies `fatal:true`, and marks itself poisoned. Every later request (except `memory`,
  which reports `poisoned:true`) gets a fatal error without touching Wasm;
* the client rejects with reason `'fatal'`, terminates the worker and respawns it. The next job succeeds on a fresh module (test
  "B1 client fatal …").
* `cv.exceptionFromPtr` is never called by the worker. A bounds-checked reader decodes `cv::Exception::msg`, accepting it only
  if it starts with `OpenCV(`.

## Watchdog (N8)
Per job: `max(timeoutMs, timeoutPerMegapixelMs × analysis megapixels)`. Defaults: 60 s floor and 10 s/MP, so 4096² at full size
gets 167.8 s. The measured 4096² full-size job took 4.5 s in Node with pipeline 1.1.0, a margin of more than 30×.
Set `timeoutPerMegapixelMs: 0` for an exact `timeoutMs`, as in tests that exercise the watchdog with tiny timeouts.
Both values are read when each job is posted.

## Recovery coalescing (N2)
`cancel()`, `restart()` and fatal errors schedule a single re-init in a microtask. Any burst of synchronous calls spawns at most one
worker (test: 40 × `restart()` + 2 × `cancel()` → 1 worker).

## Heap (N6)
`info.heap` (bytes, `cv.HEAPU8.length`) is updated from every reply, errors included. The Wasm heap never shrinks. Above 768 MB,
`info.heapHigh = true` and `info.heapWarning` says to call `restart()` (the UI's "Reset worker"); the warning is also passed as
`detail.heapWarning` on the `ready` state.

## Leak criterion (N7)
`node benchmarks/bench.mjs` and `tests/worker.browser.mjs` use **Mat accounting**: a Proxy over `cv` registers every embind object
the pipeline receives, and all of them must be deleted after each job. Heap length is reported for information only, because it
is too coarse to show small leaks.

## Masterclass additions (D21, D22, D24; docs/architecture.md §7.2, §7.4)
* `edges(source, opts, { onProgress, transfer })` → `{ edges: Uint8Array (w·h, 0/255; buffer transferred), width, height, scale,
  edgeFraction, edgeCount, inputWidth, inputHeight, timings {read, cvtColor, resize, blur, canny, show, total}, opts (normalised),
  notes, io {read, show}, opencv, pipelineVersion, preview: ImageBitmap, previewVia, transferMs, transfer }`.
  The worker draws the input into an OffscreenCanvas, calls `MSRLPipeline.edgeDetect(cv, canvas, {...opts, outCanvas}, onProgress)`
  (cv.imread → cvtColor → GaussianBlur → Canny → cv.imshow into `outCanvas`), then `outCanvas.transferToImageBitmap()` → `preview`.
  **The caller owns `preview` and must `close()` it.** `previewVia` is `'cv.imshow'` normally; `'putImageData (worker fallback)'`
  only if edgeDetect did not draw the canvas. Same pre-flight as analyze (conservative for edges), watchdog, cancel, fatal/poison
  semantics (tests/worker.browser.mjs E1–E6).
* `info.startup` (after `init()`): `workerBootMs, scriptFetchMs, scriptEvalMs, importScriptsMs, wasmCompileInitMs, fetchCompileInitMs,
  pipelineLoadMs, firstReadyMs` (worker clock, ms since worker creation), `opencvTransferSize` (0 = from a cache),
  `opencvFromServiceWorker`, and `clientInitMs` (main thread, `new Worker` → ready). Definitions: docs/performance-report.md §10.
* Per job: `result.transferMs` (analyze, edges) = `toWorkerMs + toMainMs`; `result.transfer = { type, prepareMs, postCallMs,
  toWorkerMs, decodeMs, toMainMs, transferMs, roundTripMs }`; `client.lastJob` holds the same for every job type (qc, memory too).
  These are NOT added to `result.timings` (UIs sum `timings`).
* Service worker: `js/sw-register.js` — `registerServiceWorker({ onUpdate, onOffline, onOnline, onReady, onError })` resolves the
  `ServiceWorkerRegistration` (or null; never rejects); `applyUpdate(reg)`, `checkForUpdate(reg)`, `getVersion()`.
