# Decision log

| # | Date | Decision | Evidence | Trade-off | Decided by |
|---|---|---|---|---|---|
| D1 | Step 4 | Use the SINGLE_FILE OpenCV.js 4.12.0 build (Wasm embedded), vendored | Build string; measured: embedded Wasm 7,985,650 B; gzip 3.51 MB vs 2.53 MB split (+39%), brotli 2.55 vs 1.87 MB (+36%) | Larger transfer vs. no MIME/streaming config, single pinned file | Atlas (Forge, Harbor input) |
| D2 | Step 7 | CSP: strict page policy; worker response gets `'wasm-unsafe-eval' 'unsafe-eval'` | Chromium test: `'wasm-unsafe-eval'` alone → `EvalError` (Embind `new Function`); worker-scoped `'unsafe-eval'` → ready 4.12.0 | `unsafe-eval` confined to a same-origin worker that never evaluates user input | Atlas (Harbor measured; overrides docs/17 v1) |
| D3 | Step 7 | Object matching uses IoU **> 0.5** (strict) | Example run: `>=` double-matched a merged blob (FP = −1) | none | Atlas (Verity) |
| D4 | Step 4 | No ML model in core | docs/21 C; no verified licensed browser-tested model in sandbox | Lower accuracy on diverse modalities | Atlas (Nova, Verity) |
| D5 | Step 9 | `evaluate(pred, ref, {width, height, tolerance})` — 3rd argument added; additive result fields (pixTP/FP/FN, empty) and exports (aggregate, boundaryF1) | Boundary F1 needs geometry; inferring a square from array length would be silently wrong | Contract §5 amended | Atlas (Verity proposal) |
| D6 | Step 9 | Seeds: demo 1, test 11–13, tuning 21–23 | Demo images are viewed during development, so kept out of both splits | — | Atlas (Verity) |
| D7 | Step 9 | Routes without an id (`#/analyze/`, `#/compare/`, `#/validate/`, `#/quant/`) render an image/project picker | UX spec §6 (Wren): no dead-end views | Contract §6 amended | Atlas (Wren proposal) |
| D8 | Step 9 | Group comparison requires ≥ 2 biological replicates per group for inference; 1 replicate = descriptive only | stats.js behaviour (Quinn) + UX §8 (Wren) agree | Small studies cannot be "tested" in-app | Atlas |

## D9 — Major/minor axis lengths added to object output (additive)
- Context: Euler review N7 — contract had `aspectRatio` only.
- Decision: add `majorAxis = 4√λ1·scale`, `minorAxis = 4√λ2·scale` (moment ellipse, 1/12 convention) and `majorAxisUm`/`minorAxisUm` when calibrated. Additive; no field removed.
- Owner: Iris (code), Euler (docs/tests). Date: Step 9.
- Evidence [measured, synthetic]: 60×30 ellipse at 30° → majorAxis 121.15, minorAxis 60.92, ratio = aspectRatio (tests/morphometry.test.mjs test 9).

## D10 — Solidity is pixel-based
- Context: Euler B1 — polygon/polygon solidity gives 0.98 for a ring and 0.0016 for a 1-px L.
- Decision: `solidity = pixelArea / rasterisedHullPixels`, clamped ≤ 1 (docs/07 definition).
- Evidence [measured, synthetic]: after the change ring 0.734, 1-px L 0.145, 6-px L 0.592 (tests/morphometry.test.mjs tests 10–11, 18/18 pass; row 42).
- Owner: Iris (code), Euler (definition, tests). Date: Step 9.

## D11 — Watershed markers: global-α with per-component rescue
- Context: Lumen review B1. Per-component max (Iris) under-splits touching nuclei (touching_s1 otsu+dtws 29/objF1 0.725 vs 36/0.921 global); plain global max silently deletes small isolated nuclei (mixed-size synthetic).
- Decision: markers = D ≥ α·globalMax; components with no marker get D ≥ α·compMax. Preserves frozen α semantics (algorithm-decisions §4.3) without deleting small objects.
- Evidence [measured, synthetic demo seed 1, n=1 per condition]: 50-run mean objF1 0.9136 → 0.9312 (with D12). To be confirmed by Verity on tuning seeds 21–23 before the frozen test run.
- Closed (handoff row 68): shipped in 1.1.0 and validated on the frozen test set — default otsu+dtws objF1 0.985 ± 0.050 (39 images) [measured, synthetic]. Owner: Iris (code), Lumen (design).

## D12 — Watershed flood: in-mask hierarchical-queue (Meyer) flood replaces cv.watershed
- Context: Lumen B2. cv.watershed on −D relief gives asymmetric partitions (symmetric pair 842 vs 446 px; background marker captures ~22% of mask pixels).
- Decision: implement a hierarchical-queue flood on the quantised relief restricted to the mask (FIFO within level, label at push; Vincent & Soille 1991; Meyer 1994). No background marker, no BFS redistribution.
- Evidence [measured, synthetic]: symmetric pair 979/958; touching_s1 adaptive-gaussian+dtws DSB 0.740 → 0.914.
- Owner: Iris (code), Lumen (design). Regression tests: tests/vision.test.mjs symmetric-pair and mixed-size tests.

## D13 — Top-hat via octagon decomposition
- Context: exact ellipse r25 top-hat ≈ 90% of runtime (5.5 s at 2048²).
- Decision: replace with alternating 3×3 cross/rect erosions/dilations r times (octagonal SE). Rejected: downsampled background (Σ|Δcount| 471 over 90 runs, area p95 17%); radius cap (breaks r > object-radius rule).
- Evidence [measured, synthetic, 90 runs]: background stage 5518 → 396 ms; Σ|Δcount| 1; area error mean 0.11%, p95 0.45%. Verity's pre-registered tuning run: 'alternate' vs 'regular' octagon changed no objF1 (row 68).
- Owner: Iris (code), Lumen (decision).

## D14 — pipelineVersion 1.1.0
- D11–D13 (and later D17/D18) change outputs; pipelineVersion bumps to 1.1.0. Frozen configs keep their configSha256 (parameters unchanged); results are keyed by (configSha256, pipelineVersion).
- Evidence [measured]: Lumen confirmed all 10 frozen configs normalise unchanged with matching SHA-256 (row 44); benchmarks/results/validation-1.1.0.json records pipelineVersion 1.1.0.
- Owner: Atlas (versioning), Iris (code).

## D15 — Memory guard-rails
- Context: Probe worker review B1/B2 — undecodable numeric throw after OOM poisons the module; a single ~1 GiB allocation (16384² RGBA) or `cv.exceptionFromPtr(garbage)` crashes the whole renderer.
- Decision: (a) never call `cv.exceptionFromPtr`; only the bounds-checked manual decoder; (b) pre-flight refusal in worker *and* client before any Wasm call when `w*h*4 > 768 MiB` or estimated analysis footprint > 900 MB (original `maxSide²·22 B` estimate superseded by amendments 1–2 below); (c) `PARAM_SCHEMA.maxSide` max 4096; (d) fatal errors (undecodable numeric throw, RuntimeError, abort, "null function") → worker flagged fatal, client rejects with reason 'fatal' and restarts; (e) watchdog `timeoutMs` scales with pixel count.
- Evidence [measured, Chromium 158]: 16384² RGBA crashed the renderer and pointer-120 OOM poisoned the module before the fix (tests/adversarial/probe-worker3.mjs huge/oom, row 47); after: refused at pre-flight, fatal → restart, next job OK (worker.browser 23/23 → 30/30, rows 55, 73; Probe retest row 70).
- Owner: Forge (worker/client), Iris (decoder, maxSide). Reviewers: Probe.

## D16 — Remove Advisor rule B1 (sparse → Triangle)
- Context: Lumen follow-up (a). After gating B1 to `background: none`, it can never fire (C2 proposes `none` only when foreground > 0.35). Tuning seeds 21–23: Otsu ≥ Triangle in every sparse condition (e.g. 15 nuclei, 2.42% fg: DSB 1.000 vs 0.437) [measured, synthetic].
- Decision: remove B1 from js/advisor.js and from in-app text. Owner: Lumen (code), Scribe (pages.js).

## D17 — Replace backgroundCV with M9 object-contrast non-uniformity
- Context: K2 — shipped backgroundCV is offset-dependent and never exceeds 0.112 on 135 tuning images, so the 0.15 warning never fires.
- Decision: implement M9 (top-hat contrast, Otsu provisional mask, p90 per 8×8 tile with ≥ 30 mask px, null if < 16 tiles, quadratic surface + F-test; NU = 1 − min/max). Warning only when NU > 0.35 and F > 5; Advisor C1 becomes a warning, C2 stays [H].
- Evidence [measured, synthetic tuning seeds 21–23, 135 images]: 0/27 false alarms at f = 0; 24/27 detections at f = 0.45, 26/27 at f = 0.6; offset/gain invariant to 2 decimals. Caveat: generator shading exactly quadratic; thresholds must be re-checked on real data (K10).
- Owner: Iris (pipeline.js qualityMetrics), Lumen (advisor C1).

## D18 — Top-hat opening estimated on a Gaussian σ2 copy
- Context: on noisy images with ≥ 1.3% zero-clipped pixels the opening (minimum filter) collapses and top-hat = none.
- Decision: compute the opening on a σ2-smoothed copy, subtract from the unsmoothed channel. Part of pipelineVersion 1.1.0.
- Owner: Iris (code), Lumen (decision).
- Outcome (row 68, pre-registered rule): ON vs OFF is a tie for the default config over 39 tuning images (objF1 0.9814 vs 0.9829); the single-image gain below was not reproduced. Kept as shipped. D18 helps adaptive configs (very-noisy objF1 0.42 vs 0.25) and harms fixed-threshold configs (K14) [measured, synthetic].
- Evidence [measured, synthetic tuning]: falloff 0.6 / photons 50: objF1 0.988 → 1.000, DSB 0.914 → 0.940.

## D15 amendment (Forge) — pre-flight footprint includes original-size copies
- Estimate = `5·W·H` (RGBA + grey at original size) + `22·w·h` (analysis size after maxSide); refuse above 900 MB; RGBA rule `W·H·4 > 768 MiB`. Client clamps maxSide 64–4096. Watchdog = max(timeoutMs, 10 s × analysis MP).
- Evidence [measured, Chromium 158]: 13000² at maxSide 2048 (676 MB RGBA) passed the base rule; tests/worker.browser.mjs B2 footprint check (row 55). Owner: Forge. Reviewer: Probe (row 70).
- Superseded by amendment 2 (coefficients 22 → 48 B/analysis-px; closes K8).

## D15 amendment 2 (Forge) — pre-flight recalibrated from measured peak Wasm usage (closes K8)
- Method [measured, synthetic]: sbrk high-water mark `HEAPU32[DYNAMICTOP_PTR>>2]` after one `analyze()` on a fresh OpenCV.js module per case (the vendored build never trims, so this is the job's peak); 512²–4096² analysis, originals up to 13036², configs default, top-hat r=250, bilateral 21, CLAHE, adaptiveGaussian 255, watershed, gaussianDivide r=250 and combinations, synthetic / uniform-noise / dense-texture images. On identical synthetic images Node 22 and the Chromium 158 worker give the same peak to 0.1 MiB (194.8, 759.0, 775.0, 766.2 MiB; `benchmarks/mem-peak.mjs` vs `benchmarks/bench-worker.mjs`).
- Finding: peak = 6.8 MiB + 5.00·W·H + ≤ 43.4·w·h (no gaussianDivide) or ≤ 63.4·w·h (gaussianDivide); content changes it by < 0.3 B/px; no growth from fragmentation over an 11-job mixed sequence. The old 22 B/px under-estimated by ~2×: 4096² gaussianDivide (accepted before) failed with `Insufficient memory` at 1015 MiB. The heap maximum of this build is 1024 MiB (`WebAssembly.Memory` maximum 1073741824), not 2 GiB.
- Decision: estimate = 8 MiB + 5·W·H + 48·w·h, +22·w·h when `background.method = 'gaussianDivide'` (≈ 10 % margin on each coefficient); limit stays 900 MB, so any accepted job peaks ≤ 858 MiB (≥ 166 MiB below the ceiling). Same formula in `js/worker-client.js` (LIMITS, `estimateFootprint`, `preflight(w, h, maxSide, config)`) and `workers/vision.worker.js`.
- Effect: 4096² full-res accepted for every non-gaussianDivide config (est. 898 MB; measured peak 759–795 MiB); gaussianDivide full-res ≤ 3447²; originals ≤ 11749² at maxSide 2048 (≤ 10936² gaussianDivide). Newly refused: 8192² at maxSide 4096 (measured peak 1015.6 MiB; it previously completed 8.4 MiB under the ceiling) and gaussianDivide above 3447² at maxSide 4096.
- Rejected: one worst-case constant (70 B/px for every config) — refuses 4096² full-res default, whose measured peak is 759 MiB; raising the heap maximum — fixed in the vendored build (would need a rebuild, D1).
- Evidence: `node tests/worker.browser.mjs` 30/30 (K8 boundary + 5 Chromium boundary runs); `node tests/adversarial/probe-worker3.mjs oom efp huge`; docs/performance-report.md §5.
- Correction after Iris review (`docs/reviews/iris-preflight-formulas.md`, N1–N5): the observed analysis coefficient is 42–46 B/px (46 with invert + closeRadius), not ≤ 43.4, so the margin is ≈ 4 % (48), ≈ 7 % for gaussianDivide (65 vs 70) and **0 %** for the exact 5·W·H original-size term. Typical and worst-config accepted jobs peak ≤ 858 MiB (Chromium worst 855.3 MiB at 11749²@2048, 2.9 MiB under the estimate). Pathological content (≈ N/4 isolated 1-px objects, 36 B per component) exceeds the estimate: 870.77 MiB vs 856.0 MiB at 4096² (K16). It is protected only by the ≥ 153 MiB hard headroom to the 1024 MiB maximum. Coefficient 50 rejected (would refuse ordinary 4096² full resolution); an object-count cap is pipeline future work (Iris N6/N7). Memory-worst test configs now include invert + closeRadius 1 (N5); `benchmarks/mem-peak.mjs dotsWs` with `IMG=dots` reproduces K16.

## D19 — Versioned vendor path for OpenCV.js before first deploy
- Context: Forge review of deploy config N4 — /vendor/* is cached immutable for a year, but the OpenCV version is not in the path, so a future upgrade could be served stale; nothing checks the file against the SHA256 pin of the unversioned folder (pre-D19 path).
- Decision: move to `vendor/opencv-4.12.0/` before the first deploy (no browser has it cached yet); live checkers verify the SHA-256; worker CSP tightened to `default-src 'none'` + required script-src; drop unused `img-src blob:` from the page CSP only if the download link still works (it uses an `<a href=blob:>` download, which img-src does not govern); worker CSP check exact-match.
- Owner: Harbor (config, checkers), Forge (worker path). Reviewer: Forge, Probe.

## D20 — Border/small exclusion in Morphometry stays opt-in
- Context: Euler (Iris review F-items) asked whether the "exclude border-touching and small objects" checkbox should default to on, since border objects are truncated and biased low.
- Decision: keep it off by default; the default pipeline already offers `removeBorder` at segmentation time, every object row carries `touchesBorder`/`small` flags, and silently dropping objects by default would hide data. docs/07 and the in-app page state this behaviour.
- Owner: Atlas; Juno (UI), Euler (docs). Evidence: js/ui/view-morphometry.js:36,71; docs/07.

## D21 — Match the CAI 2840 masterclass slides in full (owner instruction: "partial does not count")
- Source: docs/notes/masterclass-slides.md (10 slides). Gaps found: no service worker / offline reopen (slides 2, 9, 10), no imread→cvtColor→GaussianBlur→Canny→imshow edge pipeline (slides 6, 7), no `experiments` store with imageBlob/edgesBlob/thresholds/createdAt (slide 8), startup and copy costs not separately measured/shown (slide 5), JS↔Wasm split not shown in the app (slide 4).
- Decision: add the **Edge Lab** module (D22), the `experiments` store (D23), an offline-first service worker (D24), and measured startup/copy costs in report and UI. Step 13 restarts after this.

## D22 — Edge Lab: the five-step Canny pipeline
- In the worker: `cv.imread(OffscreenCanvas)` → `cv.cvtColor(RGBA2GRAY)` → `cv.GaussianBlur(ksize, σ)` → `cv.Canny(low, high, aperture 3, L2gradient)` → `cv.imshow(OffscreenCanvas)`; every Mat deleted in `finally`; per-step timings returned. Thresholds adjustable live; edges presented as clues ("Edges are clues, not understanding").
- Owner: Iris (pipeline), Forge (worker/client), Juno (view), Lumen (science text/defaults), reviewers Lumen, Probe.

## D23 — IndexedDB v4: `experiments` object store
- keyPath `id`; fields `imageId`, `projectId`, `imageBlob` (reference copy of the input, or the original's SHA-256 + blob), `edgesBlob` (PNG), `thresholds` {low, high, blurKsize, blurSigma, L2gradient}, `edgeFraction`, `timings`, `createdAt` (ISO), `pipelineVersion`, `opencv`; indexes `byCreatedAt` (createdAt), `byImage`, `byProject`. Included in export/import (schemaVersion 4). Owner Ledger; reviewer Probe.

## D24 — Offline-first service worker (Cache API, cache first)
- `/sw.js` at the site root precaches the app shell (HTML, CSS, JS modules, worker, pipeline) and the versioned OpenCV.js (Wasm embedded, D1) into a versioned cache; cache-first for same-origin GETs, network fallback; old caches deleted on activate. Updates: the page checks for a new SW and shows "Update available — Reload" (skipWaiting on click), so a redeploy never strands users on stale code. Offline reload and reopen in a new tab must work after the first online visit. `/sw.js` served no-cache. Supersedes the "no service worker" stance of Step 10.
- Owner Forge (SW + registration), Harbor (headers, checkers, docs/17), Juno (UI: offline/update indicators); reviewers Probe, Harbor/Forge cross-review.

## D25 — Two governing requirement sources
- Owner clarification: the project must follow both the initial upgraded prompt (Steps 1, 4–13) and the masterclass slides (docs/notes/masterclass-slides.md). Recorded in CLAUDE.md. Step 13's final audit and acceptance tests check every slide requirement alongside the prompt's A–H criteria.

## D26 — Experiment `imageBlob` is a bounded input preview, not a copy of the original
- Context: Forge review B1 (docs/reviews/forge-edges-and-v4.md) — saving `image.blob` duplicated the archived original per experiment (3.6 MB each on disk; export 4.8 → 29 MB for 5 experiments), so export hit the 400 MB limit after ~9 experiments on a 30 MB original and broke slide 10's "Storage: export it".
- Decision: keep slide 8's `imageBlob` field, but store a PNG preview of the processed input with the longer side ≤ 512 px (`imagePreviewSha256` hashes it); `imageSha256` is the archived original's SHA-256 (provenance link; the original stays in `images`, reopen uses `imageId`). Export therefore carries each original once. Legacy v4 experiments with full copies still import.
- Owner: Ledger (db), Juno (save path). Reviewer: Forge, Probe. Regression: 5 experiments on one image grow storage and the package by about (edges PNG + preview) each.
