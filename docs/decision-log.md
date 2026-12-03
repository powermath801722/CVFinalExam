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

## D10 — Solidity is pixel-based
- Context: Euler B1 — polygon/polygon solidity gives 0.98 for a ring and 0.0016 for a 1-px L.
- Decision: `solidity = pixelArea / rasterisedHullPixels`, clamped ≤ 1 (docs/07 definition).

## D11 — Watershed markers: global-α with per-component rescue
- Context: Lumen review B1. Per-component max (Iris) under-splits touching nuclei (touching_s1 otsu+dtws 29/objF1 0.725 vs 36/0.921 global); plain global max silently deletes small isolated nuclei (mixed-size synthetic).
- Decision: markers = D ≥ α·globalMax; components with no marker get D ≥ α·compMax. Preserves frozen α semantics (algorithm-decisions §4.3) without deleting small objects.
- Evidence [E, synthetic demo seed 1, n=1 per condition]: 50-run mean objF1 0.9136 → 0.9312 (with D12). To be confirmed by Verity on tuning seeds 21–23 before the frozen test run.

## D12 — Watershed flood: in-mask hierarchical-queue (Meyer) flood replaces cv.watershed
- Context: Lumen B2. cv.watershed on −D relief gives asymmetric partitions (symmetric pair 842 vs 446 px; background marker captures ~22% of mask pixels).
- Decision: implement a hierarchical-queue flood on the quantised relief restricted to the mask (FIFO within level, label at push; Vincent & Soille 1991; Meyer 1994). No background marker, no BFS redistribution.
- Evidence [E, synthetic]: symmetric pair 979/958; touching_s1 adaptive-gaussian+dtws DSB 0.740 → 0.914.

## D13 — Top-hat via octagon decomposition
- Context: exact ellipse r25 top-hat ≈ 90% of runtime (5.5 s at 2048²).
- Decision: replace with alternating 3×3 cross/rect erosions/dilations r times (octagonal SE). Rejected: downsampled background (Σ|Δcount| 471 over 90 runs, area p95 17%); radius cap (breaks r > object-radius rule).
- Evidence [E, synthetic, 90 runs]: background stage 5518 → 396 ms; Σ|Δcount| 1; area error mean 0.11%, p95 0.45%.

## D14 — pipelineVersion 1.1.0
- D11–D13 change outputs; pipelineVersion bumps to 1.1.0. Frozen configs keep their configSha256 (parameters unchanged); results are keyed by (configSha256, pipelineVersion).

## D15 — Memory guard-rails
- Context: Probe worker review B1/B2 — undecodable numeric throw after OOM poisons the module; a single ~1 GiB allocation (16384² RGBA) or `cv.exceptionFromPtr(garbage)` crashes the whole renderer.
- Decision: (a) never call `cv.exceptionFromPtr`; only the bounds-checked manual decoder; (b) pre-flight refusal in worker *and* client before any Wasm call when `w*h*4 > 768 MiB` or estimated analysis footprint (`maxSide²·22 B`) > 900 MB; (c) `PARAM_SCHEMA.maxSide` max 4096; (d) fatal errors (undecodable numeric throw, RuntimeError, abort, "null function") → worker flagged fatal, client rejects with reason 'fatal' and restarts; (e) watchdog `timeoutMs` scales with pixel count.
