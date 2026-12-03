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
