# Architecture and module contracts (authoritative for Step 9)

Owner: Atlas. Every expert implements **exactly** these interfaces so modules integrate without rework. Changes require a
decision-log entry.

## File layout
```
index.html                    SPA shell (no inline scripts; CSP script-src 'self')
css/app.css                   Sable — tokens (light/dark), glass panels, components
js/app.js                     Juno — bootstrap, router, global state, status pill
js/router.js                  Juno — hash router
js/ui/*.js                    Juno (+Scribe for pages.js) — views and widgets
js/ui/charts.js               Juno — SVG histogram, box/SuperPlot, scatter, bar
js/ui/pages.js                Scribe — in-app science/limitations/resources pages (data → DOM, no innerHTML)
js/vision/pipeline.js         Iris — UMD (classic script in worker via importScripts, require() in Node)
workers/vision.worker.js      Forge — classic worker
js/worker-client.js           Forge — ESM client
js/db.js                      Ledger — ESM IndexedDB layer
js/labels.js                  Ledger — label image <-> RGBA/PNG codec (ESM)
js/provenance.js              Ledger — canonicalJSON, sha256Hex (ESM)
js/stats.js                   Quinn — ESM, pure
js/validation.js              Verity — ESM, pure
js/advisor.js                 Lumen — ESM, pure Method Advisor
samples/synthetic/*.png       Verity — images + *_labels.png ground truth, MANIFEST.json
tests/*.test.mjs              each owner; run all: node tests/run.mjs
tests/e2e/*.mjs               Probe — Playwright
benchmarks/*.mjs              Forge + Probe + Verity
tools/serve.mjs               Harbor — static server applying netlify.toml headers
netlify.toml                  Harbor
```

## 1. Vision pipeline — `js/vision/pipeline.js` (UMD)
```js
// Node: const P = require('./js/vision/pipeline.js');  Worker: importScripts('../js/vision/pipeline.js'); self.MSRLPipeline
P.VERSION            // '1.1.0' (D14; 1.0.0 → 1.1.0 changed watershed and top-hat outputs, see D11–D13)
P.DEFAULT_CONFIG     // see config below
P.METHODS            // { threshold: ['global','otsu','triangle','adaptiveMean','adaptiveGaussian'], instance: ['cc','watershed'], ... }
P.normalizeConfig(partial) -> full config (fills defaults, clamps/validates; throws Error with message on invalid)
P.analyze(cv, imageData, config, onProgress?) -> Result     // imageData = {data: Uint8ClampedArray RGBA, width, height}
P.qualityMetrics(cv, imageData, config) -> QC              // whole-image QC without segmentation
```
Config:
```js
{ channel: 'luminance'|'red'|'green'|'blue'|'max', invert: false, maxSide: 2048,
  background: { method: 'none'|'tophat'|'gaussianDivide', radius: 25 },
  denoise:    { method: 'none'|'gaussian'|'median'|'bilateral', sigma: 1.0, ksize: 3 },
  clahe:      { enabled: false, clipLimit: 2.0, tiles: 8 },
  threshold:  { method: 'otsu', value: 128, blockSize: 51, C: -5 },
  morphology: { openRadius: 1, closeRadius: 0, fillHoles: true, minArea: 20, removeBorder: false },
  instance:   { method: 'watershed', alpha: 0.4, smoothSigma: 1.0 },
  calibration:{ umPerPixel: null } }
```
Result:
```js
{ width, height,            // analysis resolution (after maxSide downsampling)
  scale,                    // original px per analysis px (1 if not downsampled)
  labels: Int32Array,       // width*height, 0 = background, 1..count
  count, threshold,         // threshold value actually used (global/otsu/triangle) or null
  objects: [{ id, area, perimeter, eqDiameter, circularity, majorAxis, minorAxis, aspectRatio, eccentricity, solidity, extent,
              cx, cy, orientation, bbox:[x,y,w,h], meanIntensity, integratedIntensity, touchesBorder, small }],
              // lengths/areas in ORIGINAL pixel units (× scale, × scale²); if umPerPixel set, also areaUm2, perimeterUm,
              // eqDiameterUm, majorAxisUm, minorAxisUm. majorAxis/minorAxis = 4√λ1, 4√λ2 of the pixel moment covariance
              // (+1/12 convention) (D9). solidity = pixelArea / rasterised convex-hull pixels, ≤ 1 (D10).
  qc: QC, processed: Uint8ClampedArray /* RGBA preview of preprocessed channel, width*height*4 */,
  timings: { [stage]: ms }, opencv: '4.12.0', pipelineVersion }
```
QC: `{ meanIntensity, medianIntensity, rmsContrast, michelson, pctSaturated, pctZero, dynamicRange, laplacianVar, tenengrad,
noiseSigma, backgroundCV, nonUniformity|null, nonUniformityF|null, nonUniformityTiles, foregroundFraction|null, cnr|null,
warnings: [string] }`.
`nonUniformity` (D17, M9, docs/algorithm-decisions.md §8d): object-contrast non-uniformity in [0, 1] = 1 − min/max of a
quadratic surface fitted to the p90 top-hat contrast of 8×8 tiles (≥ 30 provisional-mask px each); `nonUniformityF` = F statistic
of quadratic vs constant; `nonUniformityTiles` = qualifying tiles; both values null when < 16 tiles qualify or the fit is
degenerate (not assessable). M9's own top-hat uses an unsmoothed opening with a 'regular' octagon (round(r(√2−1)) of the
r 3×3 steps are squares, spread evenly; diagonal reach ≈ r/√2 like a disc), not the D13/D18 preprocessing top-hat: the alternating
octagon gave max |ΔNU| 0.0211 (σ2-smoothed: 0.0370) vs the ellipse reference, the regular octagon 0.0097 (gate ≤ 0.02). Normative spec + conformance gate: docs/algorithm-decisions.md §8d, m9_conformance.mjs. Warning "Possible uneven illumination of the objects …" only when NU > 0.35 and F > 5. `backgroundCV` is a
diagnostic only (offset-dependent, K2): it no longer produces a warning and must not be presented as illumination evenness.
Rules: every Mat deleted in `finally`; intensity features on the unprocessed analysis channel; deterministic; no DOM.
Parameter limits (pipeline 1.1.0; `P.PARAM_SCHEMA` gives `[min, max, kind]`, out-of-range values are clamped): `maxSide` 64–4096
(D15); `background.radius` 1–250 (N8: octagon top-hat r=250 measured 4.7 s, gaussianDivide r=250 17.0 s at 2048² in Node);
`denoise.ksize` odd 3–31, but ≤ 21 for `bilateral` (N8: d=31, σ=1 measured 37.5 s); `threshold.C` integer −255…255 (N3).
Spatial parameters are in analysis pixels (after downsampling).
Algorithms (1.1.0): `tophat` = I − opening with an octagonal SE of radius r (alternating 3×3 cross/square, D13), the
opening estimated on a Gaussian σ2 copy and subtracted from the unsmoothed channel (D18);
`watershed` = markers D_s ≥ α·globalMax plus per-component rescue for components without a marker (D11), then an in-mask
hierarchical-queue (Meyer) flood on the quantised −D relief: labels partition the mask exactly, no dams, no background
marker (D12). minArea is applied again to the final instances; smaller fragments are deleted, not merged.

## 2. Worker protocol — `workers/vision.worker.js`
```
→ {id, type:'init'}                                   ← {id, type:'ready', opencv, pipelineVersion, heap}
→ {id, type:'analyze', bitmap: ImageBitmap | imageData, config}   (bitmap transferred)
                                                      ← {id, type:'progress', stage, pct}
                                                      ← {id, type:'result', result, heap}   (labels.buffer, processed.buffer transferred)
→ {id, type:'qc', bitmap|imageData, config}           ← {id, type:'result', result: QC, heap}
→ {id, type:'memory'}                                 ← {id, type:'result', result: {heap, poisoned}, heap}
any failure                                           ← {id, type:'error', message, stage, heap, fatal?: true, code?}
```
Every request gets exactly one `result`/`ready` or `error`. Requests run serially.
* `imageData` = `{data: Uint8ClampedArray|Uint8Array, width, height}` with positive safe-integer dims and `data.length = w·h·4`.
* Order per image request: `normalizeConfig` (stage `config`) → input checks (`decode`) → **pre-flight** (`preflight`, D15) →
  ImageBitmap → OffscreenCanvas → ImageData → pipeline. No Wasm call happens before pre-flight passes.
* Pre-flight refuses (`code:'too-large'`, not fatal) when `W·H·4 > 768 MiB` or `8 MiB + 5·W·H + k·w·h > 900 MB`
  (W×H original, w×h analysis size after `maxSide`; k = 48 B, or 70 B with `gaussianDivide`; D15 amendment 2, measured
  peak ≤ 43.4 / 63.4 B per analysis px — docs/performance-report.md §5).
* `code`: `'too-large' | 'oom' | 'wasm-exception' | 'runtime' | 'poisoned' | 'internal'`. `fatal:true` for an undecodable numeric
  throw, `WebAssembly.RuntimeError`, abort, "null function", out-of-bounds, or an OpenCV out-of-memory message. After a fatal error
  the worker is poisoned: later requests get a fatal error without touching Wasm (`memory` reports `poisoned:true`).
* `cv.exceptionFromPtr` is never called (crashes the renderer on garbage pointers, D15); a bounds-checked reader decodes
  `cv::Exception::msg`. OOM messages end with "— try a smaller maxSide or downscale the image".

## 3. Worker client — `js/worker-client.js` (ESM)
```js
export const LIMITS        // { maxRgbaBytes, maxFootprintBytes, bytesPerAnalysisPx, bytesPerOriginalPx, defaultMaxSide, maxMaxSide, heapWarnBytes }
export function preflight(width, height, maxSide) -> { aw, ah, analysisPixels }   // throws Error{reason:'too-large'}
export class VisionClient {
  constructor({ url = 'workers/vision.worker.js', timeoutMs = 60000, initTimeoutMs = 45000, timeoutPerMegapixelMs = 10000, onState = () => {} })
  state   // 'idle'|'loading'|'ready'|'processing'|'cancelled'|'error'|'recovering'
  info    // { opencv, pipelineVersion, heap, heapHigh, heapWarning }
  init() -> Promise<info>
  analyze(source /* ImageBitmap|ImageData|Blob|{data,width,height} */, config, { onProgress, transfer = false } = {}) -> Promise<Result>
  qc(source, config, { transfer = false } = {}) -> Promise<QC>
  memory() -> Promise<{heap, poisoned}>
  cancel()            // terminate + respawn; rejects running + queued with Error('cancelled')
  restart()           // same as cancel but message/reason 'restart'
  dispose()
}
```
* Rejection `.reason`: `'cancel' | 'restart' | 'timeout' | 'fatal' | 'too-large' | 'worker' | 'crash' | 'input' | 'init-failed' |
  'init-timeout' | 'dispose'` (+ `.stage`, `.code`). On `'fatal'` the client terminates and respawns the worker
  (`error → recovering → ready`); the next job runs on a fresh Wasm module.
* Pre-flight runs in the client at enqueue time (Blob: after decode) and again in the worker.
* The source is snapshotted at enqueue time (bitmap copy / data copy), so the caller may reuse, mutate or close it.
* Watchdog per job = `max(timeoutMs, timeoutPerMegapixelMs × analysis megapixels)`; `timeoutPerMegapixelMs: 0` disables scaling.
* Recovery is coalesced: any burst of synchronous cancel/restart/fatal events spawns at most one worker.
* `info.heap` is updated from every reply (results and errors). Above 768 MB, `info.heapHigh = true` and `info.heapWarning`
  suggests `restart()` (the Wasm heap never shrinks). Full semantics: `docs/notes/worker-client-api.md`.

## 4. Persistence — `js/db.js`, `js/labels.js`, `js/provenance.js` (ESM)
```js
// provenance.js
export function canonicalJSON(value) -> string      // sorted keys, no whitespace; JSON.stringify semantics for primitives, sparse holes -> null
                                                    // THROWS TypeError for Map/Set/Blob/ArrayBuffer/DataView/RegExp/Error/boxed primitives/class instances and cycles/BigInt,
                                                    // RangeError deeper than MAX_CANONICAL_DEPTH (256). Date -> ISO string (toJSON), typed arrays -> number arrays.
export async function sha256Hex(blobOrBufferOrString) -> string
// labels.js
export function labelsToRGBA(labels, width, height) -> Uint8ClampedArray   // id in R,G,B (24-bit), A=255
export function rgbaToLabels(rgba, width, height) -> Int32Array            // also accepts binary masks (any non-zero, non-white-encoded -> connected later by caller)
export async function labelsToPngBlob(labels, width, height) -> Blob       // RangeError above MAX_PNG_PIXELS (2^27)
export async function pngBlobToLabels(blob, { mode }) -> { labels, width, height, mode: 'rgb24'|'grey', colorType, bitDepth, interlaced, ids? }
export async function pngBytesToLabels(bytes, { mode }) ; parsePng(bytes)  // same decoder on a Uint8Array (Node-testable)
export function resampleLabelsNearest(labels, w, h, nw, nh) -> Int32Array
// db.js — database 'microscope-lab', version 4 (stores per docs/16; v3 adds history.byProject; v4 adds `experiments`)
export const DB_NAME, DB_VERSION, LIMITS                                   // LIMITS: maxPackageBytes (400 MiB), maxStringChars, maxNameChars, maxRecords, maxHistory, maxDepth
export async function openDB({ onBlocked, onVersionChange } = {})
export async function createProject({ name, description }) ; listProjects() ; getProject(id) ; updateProject(id, patch) ; deleteProject(id)
export async function addImage({ projectId, blob, name, width, height, metadata }) -> image record (sha256 computed; original immutable)
export async function listImages(projectId) ; getImage(id) ; updateImageMetadata(id, metadataPatch) ; deleteImage(id)
export async function saveAnalysis(rec) -> rec with id   // rec: { imageId, config (REQUIRED plain object), labelsBlob, count, objects, qc, threshold, scale, width, height, timings, versions, outputHash, note }
                                                         // configHash/labelsSha256/id/projectId/created are ALWAYS derived/assigned here (caller values ignored);
                                                         // labelsBlob + outputHash -> IntegrityError unless outputHash == sha256(decoded Int32 labels)
export async function listAnalyses({ imageId, projectId }) ; getAnalysis(id) ; deleteAnalysis(id)   // a PRESENT filter key must be a non-empty string (TypeError)
export async function saveAnnotation({ imageId, projectId, labelsBlob, width, height, source, annotator, note }) ; listAnnotations(imageId) ; deleteAnnotation(id)
export async function saveValidation({ imageId, projectId, analysisId, annotationId, metrics }) ; listValidations({ projectId, imageId })   // referenced analysis/annotation must exist, same image; metrics: known keys only (METRIC_NUMBER_KEYS), finite numbers or null
export async function saveExperiment(rec) -> rec with id   // Edge Lab (§7.3, D23). rec: { imageId, imageBlob, edgesBlob (PNG), thresholds {low, high, blurKsize, blurSigma, L2gradient}, edgeFraction, timings, pipelineVersion, opencv };
                                                         // projectId (from the image), id, createdAt (ISO, strictly increasing per page), imageSha256, edgesSha256 are ALWAYS assigned/computed here;
                                                         // experiment + history entry in ONE transaction; TypeError/RangeError on invalid fields, NotFoundError for an unknown image
export async function listExperiments({ projectId, imageId }) ; getExperiment(id) ; deleteExperiment(id)   // list = newest first via the byCreatedAt index; present filter keys must be non-empty strings
export async function logHistory(action, entity, entityId, detail) ; listHistory(limit = 200)
export async function getSetting(key, fallback) ; setSetting(key, value)   // setSetting(key, undefined) DELETES the key
export async function exportProject(projectId) -> Blob (application/json, '.msrl.json' package, all Blobs base64, hashes)
                                                         // pre-flight size estimate -> ExportTooLargeError { estimatedBytes, limitBytes, blobBytes } above LIMITS.maxPackageBytes;
                                                         // re-verifies everything import verifies (IntegrityError names the record)
export async function importProject(blobOrText) -> newProjectId   // ImportTooLargeError above the limit; ImportError ("import: ...") otherwise.
                                                         // Verifies: schema + record shape, no duplicate ids, per-kind references, sha256 of every original and labels blob,
                                                         // configHash re-derived from config for EVERY analysis, outputHash re-derived from the decoded labels where present;
                                                         // strips own __proto__/constructor/prototype keys; nothing is written if any check fails.
                                                         // Package schemaVersion 4 (accepts 1–4); experiments: SHA-256 of BOTH blobs, edges must be a PNG, field ranges, per-kind id map.
export async function verifyArchive() -> { ok, checked, details, problems: [] }   // hashes + configHash + outputHash + config presence + both blobs of every experiment
export async function storageInfo() -> { usage, quota, persisted }
export async function requestPersistence() -> boolean
export async function resetDatabase() -> 'deleted' | throws Error('blocked')
```
Image metadata: `{ modality, polarity, channelNote, objective, na, umPerPixel, calibrationSource, group, bioReplicate, techReplicate, batch, fieldSelection, acquired, notes }`.
Write validation: names are non-empty after trimming (stored trimmed); `width`/`height` positive integers or null; `metadata.umPerPixel` and `metadata.na` finite and > 0 or null; metadata string fields must be strings.
PNG label import (`labels.js`): 16-bit grey -> 16-bit ids; indexed -> palette index; 8-bit RGB(A) -> grey mask or 24-bit ids; RGBA/grey+alpha with alpha 1..254 and 16-bit RGB(A) -> `UnsupportedPngError`; corrupt files -> `InvalidPngError`.

## 5. Pure science modules (ESM)
```js
// stats.js
mean, median, sd, variance, sem, quantile, iqr, mad, describe(arr) -> {n, mean, median, sd, sem, min, max, q1, q3, iqr, ci95:[lo,hi]}
tcdf, tinv, welch(a,b) -> {t, df, p}, mannWhitney(a,b) -> {U, z, p}, hedgesG(a,b) -> {d, g}, holm(ps) -> adjusted
bootstrapCI(arr, stat, B=2000, seed=1) -> [lo,hi], mulberry32(seed), fdBins(arr) -> {width, edges}
tukeyOutliers(arr) -> indices
replicateSummary(rows, { valueKey, groupKey='group', replicateKey='bioReplicate', summary='median' }) -> [{group, replicate, value, nCells}]
compareGroups(rows, { valueKey, groupA, groupB, ... }) -> { unit:'biological replicate', nA, nB, cellsA, cellsB, meanA, meanB, diff, diffCI, welch, mannWhitney, hedges, warnings: [] }
// validation.js
evaluate(predLabels, refLabels, { width, height, tolerance = 2 } = {}) ->   // geometry needed for boundaryF1 (null without it) (D5)
//   { dice, iou, precision, recall, objTP, objFP, objFN, objPrecision, objRecall, objF1, dsb, merges, splits, countPred, countRef, countError, boundaryF1, matched: [{p, r, iou}] }
binaryToInstances(binaryOrGrey, width, height, { mode: 'binary'|'byValue' } = {}) -> Int32Array; aggregate(results) -> macro/micro summary   // 8-connected labelling in pure JS (for imported binary masks)
// advisor.js
advise(qc, metadata) -> { config: partialConfig, reasons: [string], confidence: 'low'|'medium' }   // suggestion only
```

## 6. UI routes (Juno; flows by Wren, visuals by Sable)
`#/` dashboard (projects, storage meter, worker status) · `#/project/:id` image library + metadata + import/samples ·
`#/analyze/:imageId` workspace (parameters with progressive disclosure, before/after, overlay, object table, QC, save, reproduce) ·
`#/compare/:imageId` run all 10 pipelines, side-by-side overlays + metrics vs reference if present ·
`#/quant/:projectId` replicate-aware statistics, histogram, SuperPlot, group comparison, confounding checklist ·
`#/validate/:imageId` annotation canvas (brush/erase/object id, keyboard map), reference-mask import, metrics ·
`#/archive` history, reproduce, export/import, verify, storage, recovery (reset worker, cancel, reset DB with export-first) ·
`#/learn/:slug` science pages (about, browser-computer, science, microscopy, processing, edges, segmentation, morphometry, validation, statistics, reproducibility, limitations; 12 pages, PAGE_ORDER in js/ui/pages.js) ·
`#/resources` all links · `#/troubleshooting`.
Global status pill states: Loading · Initialising OpenCV · Ready · Processing (stage %) · Completed · Cancelled · Error · Storage warning · Recovering.

## 7. Masterclass alignment additions (D21–D24)

### 7.1 Pipeline — `MSRLPipeline.edgeDetect(cv, input, opts, onProgress?)`
- `input`: an OffscreenCanvas/HTMLCanvasElement (browser: read with `cv.imread`) **or** `{data, width, height}` (Node tests: `cv.matFromImageData`).
- `opts` (normalised + clamped like `normalizeConfig`): `blurKsize` odd 1–31 (default 5; 1 = no blur), `blurSigma` 0–10 (0 = auto), `low` 0–500 (default 50), `high` 0–500 (default 150; must be ≥ low, else swapped with a note), `L2gradient` bool (false), `maxSide` 64–4096 (2048).
- Returns `{edges: Uint8Array (w*h, 0/255), width, height, scale, edgeFraction, timings:{read, cvtColor, blur, canny, show, total} (ms), opts}`; when an output canvas is given, `cv.imshow(outCanvas, edgesMat)` is called. All Mats deleted in `finally`. Progress stages: read, cvtColor, blur, canny, show.
- As implemented (pipeline 1.2.0, Iris): the output canvas is passed as `opts.outCanvas` (not part of the stored `opts`); `timings` also has `resize` (0 when no downscale); extra result fields `edgeCount`, `inputWidth/inputHeight`, `notes` (clamps, swap, downscale, fallbacks), `io` (`{read: 'cv.imread'|'cv.matFromImageData'|'getImageData+cv.matFromImageData', show: 'cv.imshow'|'putImageData'|null}`), `opencv`, `pipelineVersion`; `MSRLPipeline.normalizeEdgeOptions(partial, notes?)`, `EDGE_DEFAULTS`. In a worker `cv.imread`/`cv.imshow` throw ReferenceError as shipped; `edgeDetect` makes them accept OffscreenCanvas with call-scoped global shims (docs/13 "Edge Lab", measured in Chromium by `tests/edges.browser.mjs`).

### 7.2 Worker / client
- Worker message `{type:'edges', id, image, opts}` → `{type:'result', id, result:{edges(buffer transferred), width, height, scale, edgeFraction, timings, preview: ImageBitmap (from the imshow OffscreenCanvas)}}`; pre-flight as for analyze.
- `VisionClient.edges(source, opts, {onProgress})`. Also `VisionClient.info.startup` = `{fetchCompileInitMs, firstReadyMs}` and per-job `transferMs` (main→worker post + worker→main result) for slide 5.

### 7.3 IndexedDB v4 — `experiments` (D23)
- Store `experiments` (keyPath `id`), indexes `byCreatedAt` (`createdAt`), `byImage` (`imageId`), `byProject` (`projectId`); created by the incremental migration `oldVersion < 4` (no existing record is touched).
- Record (D26): `{id, projectId, imageId, imageSha256, imagePreviewSha256, imageBlob, edgesSha256, edgesBlob (PNG), thresholds {low, high, blurKsize, blurSigma, L2gradient}, edgeFraction, timings, createdAt (ISO), pipelineVersion, opencv}`.
- `saveExperiment({imageId, imageBlob (preview), edgesBlob, thresholds, edgeFraction, timings, pipelineVersion?, opencv?, projectId?})` → record. `projectId` is taken from the image (a caller value that disagrees → `TypeError`); `id`, `createdAt`, `imageSha256`, `edgesSha256` are generated here. `imageBlob` is a **PNG preview** of the processed input (longer side ≤ 512 px, ≤ 2 MB; `RangeError`/`TypeError` otherwise), hashed as `imagePreviewSha256`; `imageSha256` is taken from the archived original in `images` (never supplied by the caller), so the original is stored once and each experiment adds only (edges PNG + preview). Legacy v4 records (no `imagePreviewSha256`: full copy in `imageBlob`, `imageSha256` = hash of that copy) still verify, export and import. Validation: `edgesBlob` must carry the PNG signature; thresholds exactly the five keys with `low`/`high` 0–500 and `high ≥ low`, `blurKsize` odd 1–31, `blurSigma` 0–10, `L2gradient` boolean (the normalised values from `edgeDetect`, §7.1); `edgeFraction` 0–1; `timings` finite numbers ≥ 0. Experiment + history entry (`action: 'experiment'`) in one transaction; hashes and PNG check are computed before it opens.
- Optional run-geometry fields (validated when present, stored as `null` when absent; no index, no schema bump): `scale` finite ≥ 1, `maxSide` integer 64–4096, `inputWidth`/`inputHeight` positive integers. When all four are present, `scale` must equal `max(inputWidth, inputHeight) / min(maxSide, max(inputWidth, inputHeight))` within 2 % (the pipeline rounds the resized sides), else `RangeError` on save/import. Exported and imported with the record; packages from before they existed still import.
- `listExperiments({projectId}|{imageId})` newest first: unfiltered via `byCreatedAt` (`prev` cursor), filtered via the `byImage`/`byProject` index then sorted by `createdAt` desc (cost ∝ result); `getExperiment(id)` → record or `null`; `deleteExperiment(id)` → `{deleted: 1}` or `NotFoundError` (confirm in UI).
- `deleteImage` / `deleteProject` cascade to experiments (counts in the returned object and in the history detail).
- Export/import: package `schemaVersion` 4 (import accepts 1–4; a package older than 4 that contains `experiments` is rejected). Each experiment is exported with `image` and `edges` base64 objects; import re-hashes **both** blobs (preview against `imagePreviewSha256`, or the legacy copy against `imageSha256`; edges against `edgesSha256`), checks the preview rules and that a new-format `imageSha256` equals the imported original's SHA-256, requires a PNG for `edges`, re-validates every field, maps `imageId` through the image map and assigns a new id (per-kind map `experimentMap`; imported history entries for experiments are remapped). `verifyArchive()` re-hashes both blobs of every stored experiment; `exportProject` refuses (`IntegrityError`) a project whose stored experiment fails the same checks.

### 7.4 Service worker (D24)
- `sw.js` (root, classic script). `CACHE = 'msrl-<APP_VERSION>'`; `PRECACHE` = every file the app needs offline (kept in sync by `tools/check-sw.mjs`, which compares PRECACHE to the asset crawl). install → cache.addAll; activate → delete other `msrl-*` caches + clients.claim(); fetch → same-origin GET cache-first, then network (and put); navigation fallback → cached `index.html`. Registration in `js/app.js` after load; update flow via `registration.waiting` → UI "Update available — Reload" → `postMessage('skipWaiting')` → reload on `controllerchange`.

### 7.5 Route `#/edges[/:imageId]` — Edge Lab
- Choose image (from projects or quick file pick) → live preview of the 5 steps (thumbnails per step) → threshold sliders (low/high, blur) → per-step timings → **Save experiment** → list of saved experiments (createdAt) → **Compare** two side by side (thresholds, edge fraction, images) → export (project export includes experiments). Caption: "Edges are clues, not understanding" with limitations. Works offline.
- **As implemented (Forge, row 113):** `info.startup` = `{workerBootMs, scriptFetchMs, scriptEvalMs, importScriptsMs, wasmCompileInitMs, fetchCompileInitMs, pipelineLoadMs, firstReadyMs, opencvTransferSize, opencvFromServiceWorker}` + client `clientInitMs` (superset of §7.2); per job `result.transferMs` and `result.transfer = {prepareMs, postCallMs, toWorkerMs, decodeMs, toMainMs, transferMs, roundTripMs}`, also `client.lastJob`; edges output canvas is `opts.outCanvas`. Service worker cache name `msrl-<RELEASE>+<ASSET_DIGEST>`; run `node tools/check-sw.mjs --fix` as the last step before every release.
- **Step thumbnails (row 116):** `edgeDetect` returns `steps = {imread, cvtColor, blur, canny}`, each `{data: Uint8ClampedArray RGBA, width, height}` downscaled (INTER_AREA) so the longer side ≤ 160 px, taken from the real intermediate Mats (all thumbnail Mats deleted in `finally`). The worker transfers their buffers in `result.steps`; Edge Lab draws them in the five-step strip (imshow = the preview). As implemented (Iris, pipeline 1.2.0): option `thumbnails` (default `true`; `false` → `steps: null`, for benchmarks); thumbnail time is excluded from the step timings and reported as `timings.thumbnails`; `cvtColor` is thumbnailed from the full-resolution grey (before the `maxSide` downscale), `blur`/`canny` at the analysed resolution; thumbnails are never upscaled. Each thumbnail carries `reduce`: `'area'` for imread/cvtColor/blur. The `canny` thumbnail is a **block-max** of the 0/255 edge map (`reduce: 'max'`, or `'none'` when the map is already ≤ 160 px; Lumen NB6), so a 1-px edge stays visible at full intensity. Label it "edges thickened for display". Results also carry `dominantChannel` ('red'|'green'|'blue'|null) and `channelStats`; a note warns when the dominant channel keeps < 50 % of its contrast in grey (blue 11 %, red 30 %; Lumen NB1). `timings.colorCheck` is the cost of that check (2.8 ms at 4032×3024, Node).
