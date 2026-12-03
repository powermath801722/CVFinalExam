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
P.VERSION            // '1.0.0'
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
  objects: [{ id, area, perimeter, eqDiameter, circularity, aspectRatio, eccentricity, solidity, extent,
              cx, cy, orientation, bbox:[x,y,w,h], meanIntensity, integratedIntensity, touchesBorder, small }],
              // lengths/areas in ORIGINAL pixel units (× scale, × scale²); if umPerPixel set, also areaUm2, perimeterUm, eqDiameterUm
  qc: QC, processed: Uint8ClampedArray /* RGBA preview of preprocessed channel, width*height*4 */,
  timings: { [stage]: ms }, opencv: '4.12.0', pipelineVersion }
```
QC: `{ meanIntensity, medianIntensity, rmsContrast, michelson, pctSaturated, pctZero, dynamicRange, laplacianVar, tenengrad,
noiseSigma, backgroundCV, foregroundFraction|null, cnr|null, warnings: [string] }`.
Rules: every Mat deleted in `finally`; intensity features on the unprocessed analysis channel; deterministic; no DOM.

## 2. Worker protocol — `workers/vision.worker.js`
```
→ {id, type:'init'}                                   ← {id, type:'ready', opencv, pipelineVersion, heap}
→ {id, type:'analyze', bitmap: ImageBitmap | imageData, config}   (bitmap transferred)
                                                      ← {id, type:'progress', stage, pct}
                                                      ← {id, type:'result', result, heap}   (labels.buffer, processed.buffer transferred)
→ {id, type:'qc', bitmap|imageData, config}           ← {id, type:'result', result: QC, heap}
→ {id, type:'memory'}                                 ← {id, type:'result', result: {heap}}
any failure                                           ← {id, type:'error', message, stage}
```
Every request gets exactly one `result` or `error`.

## 3. Worker client — `js/worker-client.js` (ESM)
```js
export class VisionClient {
  constructor({ url = 'workers/vision.worker.js', timeoutMs = 60000, initTimeoutMs = 45000, onState = () => {} })
  state   // 'idle'|'loading'|'ready'|'processing'|'cancelled'|'error'|'recovering'
  info    // { opencv, pipelineVersion, heap }
  init() -> Promise<info>
  analyze(source /* ImageBitmap|ImageData|Blob */, config, { onProgress } = {}) -> Promise<Result>
  qc(source, config) -> Promise<QC>
  cancel()            // terminate + respawn; rejects in-flight with Error('cancelled')
  restart()           // same as cancel but reason 'restart'
  dispose()
}
```

## 4. Persistence — `js/db.js`, `js/labels.js`, `js/provenance.js` (ESM)
```js
// provenance.js
export function canonicalJSON(value) -> string      // sorted keys, no whitespace
export async function sha256Hex(blobOrBufferOrString) -> string
// labels.js
export function labelsToRGBA(labels, width, height) -> Uint8ClampedArray   // id in R,G,B (24-bit), A=255
export function rgbaToLabels(rgba, width, height) -> Int32Array            // also accepts binary masks (any non-zero, non-white-encoded → connected later by caller)
export async function labelsToPngBlob(labels, width, height) -> Blob
export async function pngBlobToLabels(blob) -> { labels, width, height }   // decodes our encoding; for plain binary/grey masks returns unique grey values as ids
export function resampleLabelsNearest(labels, w, h, nw, nh) -> Int32Array
// db.js — database 'microscope-lab', version 2 (stores per docs/16)
export const DB_NAME, DB_VERSION
export async function openDB({ onBlocked, onVersionChange } = {})
export async function createProject({ name, description }) ; listProjects() ; getProject(id) ; updateProject(id, patch) ; deleteProject(id)
export async function addImage({ projectId, blob, name, width, height, metadata }) -> image record (sha256 computed; original immutable)
export async function listImages(projectId) ; getImage(id) ; updateImageMetadata(id, metadataPatch) ; deleteImage(id)
export async function saveAnalysis(rec) -> rec with id   // rec: { imageId, projectId, config, configHash, labelsBlob, count, objects, qc, threshold, scale, width, height, timings, versions, outputHash, note }
export async function listAnalyses({ imageId, projectId }) ; getAnalysis(id) ; deleteAnalysis(id)
export async function saveAnnotation({ imageId, projectId, labelsBlob, width, height, source, annotator, note }) ; listAnnotations(imageId) ; deleteAnnotation(id)
export async function saveValidation({ imageId, projectId, analysisId, annotationId, metrics }) ; listValidations({ projectId, imageId })
export async function logHistory(action, entity, entityId, detail) ; listHistory(limit = 200)
export async function getSetting(key, fallback) ; setSetting(key, value)
export async function exportProject(projectId) -> Blob (application/json, '.msrl.json' package, all Blobs base64, hashes)
export async function importProject(blobOrText) -> newProjectId   // verifies schema + sha256 of every original, throws on mismatch
export async function verifyArchive() -> { ok, checked, problems: [] }
export async function storageInfo() -> { usage, quota, persisted }
export async function requestPersistence() -> boolean
export async function resetDatabase() -> 'deleted' | throws Error('blocked')
```
Image metadata: `{ modality, polarity, channelNote, objective, na, umPerPixel, calibrationSource, group, bioReplicate, techReplicate, batch, fieldSelection, acquired, notes }`.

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
`#/learn/:slug` science pages (about, science, microscopy, processing, segmentation, morphometry, validation, statistics, reproducibility, limitations) ·
`#/resources` all links · `#/troubleshooting`.
Global status pill states: Loading · Initialising OpenCV · Ready · Processing (stage %) · Completed · Cancelled · Error · Storage warning · Recovering.
