# Review — Edge Lab pipeline (Iris) and IndexedDB v4 experiments store (Ledger)

Audit N7 (matrix-mandated independent review). Reviewer: Forge (wasm-expert). Date 2026-12-04. **Read-only**: no reviewed file
was changed. Measurement scripts live outside the repository (session scratchpad); every command and its output is quoted below.

Environment: Node v22.23.5; Chromium 158.0.8127.36 (Playwright 1.63.0, headless, **persistent profile** for storage numbers);
vendored OpenCV.js 4.12.0 (SINGLE_FILE); pipeline 1.2.0; Linux VM, Intel Xeon @ 2.10 GHz, 4 cores. All images are **synthetic**
(checkerboard + LCG noise, or LCG-noise PNGs). Labels: [measured] = a command run in this session; [code] = read from the code
path with the exact trigger; [R] = recommendation; [H] = hypothesis; [U] = unverified.

## Verdict

| Part | Verdict |
|---|---|
| `edgeDetect` (js/vision/pipeline.js) | **ACCEPT.** Correct shim scoping, 0 live Mats on success and on every injected failure point, `OPENCV_FUNCTIONS_USED` complete (43/43 present). Five NON-BLOCKING items (E1–E5). |
| Edges pre-flight (workers/vision.worker.js, reuses analyze model) | **ACCEPT as safe.** It over-estimates by 1.3× to 5.7× (measured). Do not relax it until the browser-side (non-Wasm) memory is measured (E3). |
| `experiments` store (js/db.js v4) | **ACCEPT after B1.** Transactions, cascades, integrity and the package-size estimate are correct. **B1 (BLOCKING):** every experiment stores a full copy of the original image, on disk and in every export. Four NON-BLOCKING items (S1–S4). |

## A. Edge Lab pipeline — `MSRLPipeline.edgeDetect`

### Checked and correct
- **`withCanvasShims`** [code]:
  - It installs `HTMLImageElement` / `HTMLCanvasElement` only when they are undefined.
  - It installs them only around the single synchronous `cv.imread` / `cv.imshow` call, and removes them in `finally`. That includes the numeric-exception path, because `finally` runs for any throw.
  - The `Symbol.hasInstance` classes match nothing, or only `OffscreenCanvas`, so no other code sees a fake DOM.
  - On the main thread nothing is installed. With an `OffscreenCanvas` output there, imshow rejects it and the `putImageData` fallback takes over, with a note.
  - Workers are single-threaded, so the shims cannot leak into concurrent code.
  - Measured indirectly: `tests/worker.browser.mjs` E1 shows `io {"read":"cv.imread","show":"cv.imshow"}`, and the preview pixels equal the edges buffer (409600/409600).
- **Mat lifetime, including thumbnails and the dominant-channel check** [measured]:
  - The dominant-channel check reads `src.data` with no allocation in between, so there is no stale heap view.
  - `src` and `gray` are deleted early, and the scope skips deleted objects.
  - `stepThumbnail` deletes its temporaries in its own `finally` and also registers them in the caller's scope.
  - The edges copy is taken after the last allocation of step 4.
  - Error-path accounting: a counting Proxy over `cv`, one injected failure per stage, 600² input, maxSide 300.

    | Failure injected in | Thrown stage | Tracked | Live |
    |---|---|---|---|
    | cvtColor | cvtColor | 3 | **0** |
    | resize (first call = imread thumbnail) | **read** | 2 | **0** |
    | GaussianBlur | blur | 7 | **0** |
    | Canny | canny | 10 | **0** |
    | countNonZero | canny | 10 | **0** |
    | none | — | 10 | **0** |

    Command: `node <scratchpad>/rev/errpath.mjs`. In Chromium, `tests/worker.browser.mjs` E4 shows 10 worker jobs with tracked 110, live 0.
- **`OPENCV_FUNCTIONS_USED`** [measured]:
  - All 43 names are present in the loaded build: `tests/worker.browser.mjs` A1 reports `checked 43/43, missing []`.
  - The negative control A2 does report absent names (`createCLAHE`, `noSuchFunction`).
  - `node --test tests/edges.test.mjs tests/opencv-api.test.mjs` passes 34/34, including Iris's static and dynamic completeness tests.
  - The only `cv.*` call in the worker outside the pipeline is `getBuildInformation`, which is listed.
- **Block-max reduce cost** [measured]:
  - `maxPoolEdges` is separable O(W·H), pure JS, no Mat.
  - Median of 5 after warm-up, function copied verbatim from pipeline.js:

    | Edge map | Thumbnail | Median time | Edge pixels lost |
    |---|---|---|---|
    | 2048² | 160² | 9.2 ms | 0 |
    | 4096² | 160² | 35.8 ms | 0 |
    | 2048×1536 | 160×120 | 13.5 ms | 0 |
    | 3000×2000 | 160×107 | 28.9 ms | 0 |

    "Lost" means a source 255 pixel whose thumbnail cell is not 255. At 2048² this is about 6 % of the edges job (154 ms).

### NON-BLOCKING
- **E1 — Thumbnails are 30–40 % of `timings.total`, and that total is what the Edge Lab shows as "compute".**
  - Measured (`node <scratchpad>/rev/edge-peak.mjs W H maxSide`, fresh module per case, Node):

    | Input, maxSide | thumbnails / total | Total without thumbnails |
    |---|---|---|
    | 2048², 2048 | 49.9 / 153.6 ms | — |
    | 4096², 4096 | 184.9 / 597.9 ms | 431.5 ms |
    | 8192², 2048 | 378.1 / 945.4 ms | 642.9 ms |
    | 11749², 2048 | 817.7 / 2045.2 ms | — |

  - The dominant cost is the two **full-resolution** INTER_AREA thumbnails, taken before the maxSide downscale. INTER_AREA → 160² on a synthetic constant Mat, median of 3:

    | Source | RGBA | Grey |
    |---|---|---|
    | 2048² | 15.2 ms | 5.6 ms |
    | 4096² | 59.0 ms | 24.9 ms |
    | 8192² | 223.6 ms | 103.0 ms |

  - [R] For slide 5 honesty, show `total − thumbnails` as the five-step compute time and label thumbnails separately (Juno). Optionally take the `cvtColor` thumbnail from the downscaled grey Mat when maxSide applies. The thumbnail must still come from a real intermediate Mat, as row 116 requires.
- **E2 — A thumbnail failure fails the whole job and is labelled with the previous stage.**
  - The imread thumbnail runs while `stage === 'read'`: an injected `resize` failure surfaced as stage `read` (table above).
  - [R] Set `stage = 'thumbnails'` around `thumb()` / `thumbEdges()`. Optionally catch non-fatal thumbnail errors, return `steps: null` with a note, and keep the edge map. A numeric/OOM exception must still propagate (fatal handling).
- **E3 — The edges pre-flight reuses the analyze model and is conservative.** It sits in the worker: `8 MiB + 5·W·H + 48·w·h ≤ 900 MB`.
  - Measured edges peak (sbrk high-water, fresh module, Node):

    | Input → analysed | Peak MiB | Pre-flight estimate MiB | Over-estimate |
    |---|---|---|---|
    | 2048² → 2048² | 42.8 | 220.0 | 5.1× |
    | 4096² → 4096² | 150.8 | 856.0 | 5.7× |
    | 4096² → 2048² | 86.8 | 280.0 | 3.2× |
    | 8192² → 2048² | 326.8 | 520.0 | 1.6× |
    | 11749² → 2048² (largest accepted) | 665.0 | 858.2 | 1.3× |

  - The peak fits `6.8 MiB + 5·W·H` when downscaled, and `≈ 9·W·H` at full resolution (RGBA 4 + grey 1 + blur 1 + edges 1 + Canny scratch).
  - `8 MiB + 5·W·H + 5·w·h` bounds every measured case.
  - Consequence: Edge Lab refuses, for example, 4155² at maxSide 4096. The real peak there would be about 155 MiB.
  - [R] Keep the current rule for now. The binding limit for large edges inputs is probably **outside** the Wasm heap: the worker's input OffscreenCanvas (4·W·H), `cv.imread`'s `getImageData` copy (4·W·H JS), and the main-thread bitmap snapshot. None of these is in this model, and Chromium was not measured at 11749² for edges [U]. Measure in Chromium (e.g. `tests/worker.browser.mjs` K8 style) before adopting an edges-specific coefficient.
- **E4 — `maxPoolEdges` recomputes block bounds per row.** A non-integer ratio is about 2× slower per pixel: 3000×2000 took 28.9 ms against 35.8 ms for 4096², which has 2.8× more pixels. [R] Precompute the column ranges once. This is minor.
- **E5 — Vendor `cv.imshow` is not exception-safe** [code, vendor]. It allocates `img = new cv.Mat` and deletes it only at the end, so a throw in `putImageData` leaks one RGBA Mat of w×h. This cannot be fixed in the pipeline without wrapping imshow. A worker fatal/restart reclaims it. Document only.

## B. IndexedDB v4 — `experiments` store (js/db.js)

### Checked and correct
- **Transactions** [code + measured]:
  - `saveExperiment` does all non-IDB awaits (PNG signature, SHA-256 of both blobs) **before** opening the transaction.
  - The image lookup, the history row and the experiment row share one `readwrite` transaction, with history first.
  - Measured: an experiment for a missing image threw `NotFoundError` and **0** history rows were added. A `projectId` that does not own the image is rejected ("image … does not belong to project …").
  - `deleteExperiment` is one transaction, delete + history.
- **Cascades** [measured]:
  - `deleteImage` and `deleteProject` include `experiments` in their single transaction. `deleteProject` uses both `byProject` and `byImage` keys.
  - Measured: deleting the image returned `experiments: 5`, and `listExperiments` then listed 0.
- **Integrity**:
  - Export, verify and import all run `experimentProblems` (both SHA-256 hashes, PNG signature on `edgesBlob`).
  - Import maps ids, requires the referenced image to be in the package, refuses experiments in packages with `schemaVersion < 4`, and decodes `image.type` through `safeImageType`.
- **Optional geometry fields** (`scale ≥ 1`, `maxSide` 64–4096, `inputWidth/Height`) are range-checked and stored as `null` when absent. Older records stay valid.
- **Package-size estimate** [measured]: with 5 experiments, `estimatedBytes` was 29,036,855 against an actual package of 29,035,664. That is **+1,191 characters (+0.004 %), conservative**. The estimate counts both experiment blobs (`addRec(e,'imageBlob')` + `addBlob(edgesBlob)`).

### BLOCKING
**B1 — Every experiment stores a full copy of the original image, in IndexedDB and in every export.** [measured]
- **Trigger:** `js/ui/view-edges.js:506` passes `imageBlob: image.blob`, the archived original. `saveExperiment` stores it as-is. Chromium does not deduplicate a Blob read from one record and written into another.
- **Measurements** (`node <scratchpad>/rev/storage.mjs`, persistent profile, `navigator.storage.estimate()`):
  - The 3,607,951-byte noise PNG original added 3,611,792 B when imported.
  - Each of 5 experiments then added **3,636,719 B**: original copy + 24,688 B edges PNG + record.
  - Export package: **4,812,074 B** with no experiments, against **29,035,664 B** for the same image with 5 experiments (6.0×).
- **Consequences:**
  - Storage use, and eviction exposure (D-limit "IndexedDB is evictable"), grows by one original per saved experiment.
  - Export hits `LIMITS.maxPackageBytes` (400 MB of JSON characters, about 300 MB of blobs) after roughly `300 MB / original size` experiments, e.g. about 9 experiments on a 30 MB original.
  - The refusal advises "Split the project…", but every experiment belongs to one image, so splitting cannot help. That breaks slide 10's "Storage: export it" for exactly the experiment loop the slides ask for.
- **Fix [R]** (Ledger with Juno), either:
  - (a) When `sha256(imageBlob) === image.sha256`, store `imageBlob: null` + `imageRef: 'original'` and read the original through `imageId`. Export encodes it once (and import restores it). Verification checks the reference instead of a copy. Or:
  - (b) Store only the **processed input**, i.e. the downscaled copy the worker actually analysed (≤ maxSide), as the "reference copy" D23 already allows, and record its geometry.
  - (a) keeps exact provenance at no cost. In both cases, export should deduplicate identical blobs by SHA-256.
  - Regression test: save 5 experiments on one image; per-experiment storage growth and package growth must be about the edges PNG only.

### NON-BLOCKING
- **S1 — The export-too-large message is misleading with experiments.** It reports "originals and labels total 20.8 MB" when 18.2 MB of that were experiment copies. [R] Name the experiment blobs in the message, or fix B1.
- **S2 — `listExperiments({projectId|imageId})` scans every experiment** through `byCreatedAt` and filters in JS [code]. Measured: 37.7 ms to return 5 of 305 stored. [R] Read `byProject` / `byImage` and sort by `createdAt` (still deterministic: `experimentTimestamp` is strictly increasing), so cost is proportional to the result.
- **S3 — Deleted blobs are not reclaimed at once** [measured]. Right after the cascade deleted the image and its 5 experiments (about 21.8 MB of blobs), `storage.estimate().usage` was still 26.7 MB above the pre-test baseline (which includes a second 3.6 MB original that was kept). [H] Chromium removes blob files lazily; [U] when. [R] The Archive storage meter / docs should say usage may stay high briefly after deletes.
- **S4 — Geometry fields are not cross-checked.** `scale`, `maxSide`, `inputWidth/Height` are range-checked individually but not for consistency, e.g. `scale ≈ max(inputW, inputH) / min(maxSide, max(inputW, inputH))`. [R] Add a tolerance check, or document that they are informational.

## Reproduce
```
node --test tests/edges.test.mjs tests/opencv-api.test.mjs                 # 34/34
node tests/worker.browser.mjs                                               # E1–E8, A1–A2 (Chromium)
node <scratchpad>/rev/edge-peak.mjs 11749 11749 2048                        # edges peak vs pre-flight (fresh module per case)
node <scratchpad>/rev/errpath.mjs                                           # error-path Mat accounting
node <scratchpad>/rev/storage.mjs                                           # B1, estimate accuracy, atomicity, cascade, S2, S3
```
The scratchpad scripts are not part of the repository. If B1 is fixed, Ledger/Probe should turn `storage.mjs` into a test in
`tests/db.browser.mjs`.
