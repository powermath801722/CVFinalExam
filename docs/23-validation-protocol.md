# 23 — Validation protocol and performance-testing protocol

## Part A — Scientific validation protocol
**Goal:** estimate how accurately each pipeline segments and counts nuclei under controlled conditions, and document where it fails.

1. **Data.** Synthetic generator (`tests/fixtures/generate.py`, seeded). Conditions (factorial, one factor at a time from
   a baseline): density {sparse 15, medium 40, dense 90 nuclei}; noise {photons 200, 50, 15}; illumination falloff {0, 30%, 60%};
   touching fraction (cluster probability) {0, 0.3, 0.6}; blur σ {0, 1.5, 3}; brightfield-like inverted modality. 3 seeds per
   condition (test set) + separate seeds for tuning (tuning set).
2. **Freeze configurations** for the 10 pipelines using the tuning set only; record config hashes.
3. **Run** every pipeline on every test image (Node + vendored opencv.js: `benchmarks/run-validation.mjs`; the same
   `js/vision/pipeline.js` module the worker uses).
4. **Metrics:** pixel Dice, IoU; object precision/recall/F1 @ IoU 0.5; DSB AP score; count error (pred − true); merges,
   splits; morphometry error (median relative area error of matched objects).
5. **Report** macro mean ± SD across seeds per condition; best pipeline per condition; failure images.
6. **Real data (user-run):** BBBC039 test split, same frozen configs — protocol in the app's Validation Lab.
7. **Morphometry unit validation:** rendered discs/ellipses/squares of known geometry; tolerance: area ±2% for r ≥ 10 px,
   equivalent diameter ±2%, circularity of a disc ≥ 0.85 (grid bias documented), aspect ratio of 2:1 ellipse within ±5%.
8. **Statistics validation:** `js/stats.js` compared with values computed by Python/SciPy-free reference formulas and
   textbook tables (t quantiles), tolerance 1e-6 relative.
9. **Reproducibility:** analysing the same image + config twice must give identical label hashes.

**Acceptance (synthetic, baseline condition):** best pipeline object F1 ≥ 0.90 and |count error| ≤ 5%. If not met, the
report states so — no tuning on the test set.

**ML acceptance criteria (if ever added):** licence documented; runs offline in Chrome; peak memory < 1 GB; on BBBC039
test split object F1 better than best classical by ≥ 0.03 with non-overlapping bootstrap CIs.

## Part B — Performance-testing protocol
1. Sizes: 512², 1024², 2048², 4096² synthetic (medium density).
2. Measure per stage (worker `performance.now()`), total time, Wasm heap after job, heap after 20 repeated jobs (leak check:
   growth after warm-up must be 0 MB).
3. Node harness (`benchmarks/bench.mjs`) for repeatable numbers + Playwright Chrome run for in-browser numbers and main-thread
   max frame gap during processing (< 100 ms).
4. Report median of 5 runs, hardware and browser version.
