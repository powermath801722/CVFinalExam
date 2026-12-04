# Performance report — pipeline 1.1.0 (Forge)

Scope: run time, Wasm memory, main-thread responsiveness, leaks, watchdog and size limits of the analysis engine
(`js/vision/pipeline.js` 1.1.0 on the vendored OpenCV.js 4.12.0 SINGLE_FILE Wasm build, in Node and in the Chromium Web Worker
behind `js/worker-client.js`). All images are **synthetic**; all numbers are **[measured, synthetic]** on the machine in §1 unless
another label is given. Numbers describe the engine, not biology.

Reviewers: opencv-expert (Iris), qa-engineer (Probe). Each table names the command that reproduces it.

## 1. Environment

| Item | Value |
|---|---|
| Machine | Cloud VM, `Intel(R) Xeon(R) Processor @ 2.10GHz`, 4 cores, 15.7 GB RAM, no swap; Linux 6.18.44-fc-v1157 x64 |
| Node | v22.23.5 |
| Browser | Chromium 158.0.8127.36 (Playwright 1.63.0, headless) |
| OpenCV.js | 4.12.0, SINGLE_FILE (Wasm embedded), single-threaded, no SIMD flags checked; `WebAssembly.Memory` initial 128 MiB, **maximum 1024 MiB** (`"maximum":1073741824/WASM_PAGE_SIZE` in `vendor/opencv-4.12.0/opencv.js`); growth steps 128 → 256 → 512 → 1024 MiB |
| Pipeline | 1.1.0 (D11 markers, D12 Meyer flood, D13 octagon top-hat, D17 M9, D18 smoothed opening) |
| Date | 2026-12-03 |

The VM is shared and its CPU label changed between earlier bench runs (2.30 GHz) and today (2.10 GHz), so absolute times differ
by up to ~25 % between sessions (§3). Compare within one table, not across days.

## 2. Method

* **Images** [synthetic]: `benchmarks/bench.mjs` generator (soft-edged discs r 8–16 px on a jittered 50-px grid, linear background
  slope, triangular noise, seed 42). `benchmarks/bench-worker.mjs` uses the same generator and seed, so Node and Chromium analyse
  identical pixels. Memory runs also use uniform noise and a dense sinusoidal texture (`IMG=noise|dense`).
* **Timing**: 1 warm-up run per case (not timed), then the **median of 5** runs. Node: wall clock of `P.analyze()`. Chromium:
  *round trip* = `client.analyze()` promise (ImageBitmap copy, transfer, OffscreenCanvas decode in the worker, pipeline, result
  transfer); *worker* = pipeline `timings.total` reported from inside the worker. Per-stage times are the pipeline's own
  `timings`. Heavy cases (§6) run once.
* **Memory**: the Wasm heap length (`HEAPU8.length`) only grows in coarse steps, so the true peak is read as the **sbrk
  high-water mark** `HEAPU32[DYNAMICTOP_PTR>>2]` (DYNAMICTOP_PTR = 1754704 in this build). The build's dlmalloc never trims
  (measured: malloc 300 MB → free → break unchanged), so the break after one job on a **fresh module** is that job's peak
  requirement. One case per process: `node benchmarks/mem-peak.mjs <config> <W> <H> <maxSide>`.
* **Leaks**: Mat accounting (a Proxy over `cv` tracks every embind object the pipeline receives; all must be deleted), not heap
  length, which is too coarse (decision N7).

## 3. Run time

### 3.1 Node — `node benchmarks/bench.mjs` (default config, maxSide 2048 unless stated)

```
MicroScope bench — SYNTHETIC images — Node v22.23.5, Intel(R) Xeon(R) Processor @ 2.10GHz ×4, OpenCV 4.12.0, pipeline 1.1.0
median of 5 runs after 1 warm-up run per case

512² default         analysed 512x512    count    81 (synthetic 81)  total    138.8 ms  heap 128 MB
1024² default        analysed 1024x1024  count   338 (synthetic 338)  total    525.8 ms  heap 128 MB
2048² default        analysed 2048x2048  count  1417 (synthetic 1417)  total   2018.2 ms  heap 256 MB
4096² default        analysed 2048x2048  count  5683 (synthetic 5683)  total   2247.7 ms  heap 512 MB
4096² maxSide=4096   analysed 4096x4096  count  5683 (synthetic 5683)  total   8147.4 ms  heap 1024 MB

Per-stage median ms:
case                     decode    channel background    denoise      clahe  threshold morphology   instance    measure         qc    preview      total
512² default                  0        0.6       41.5        4.9          0          1        5.3       12.8          8         63        0.9      138.6
1024² default                 0        2.3      178.3       18.3          0        3.3         20       54.6       16.6        196        6.4      525.4
2048² default                 0        8.7      682.9       70.7          0       13.4       85.8      225.7       75.7      810.3         23     2018.1
4096² default                 0       38.8      718.7       72.4          0       13.2       84.8      272.1      159.2      844.4       18.4     2247.6
4096² maxSide=4096            0       32.9     2753.8      296.4          0       51.6      343.9     1053.5      306.4     3251.3       83.2     8147.3

Leak check (20× analyze+qualityMetrics at 1024², Mat accounting): 56500 objects tracked, 0 live → PASS (heap info: 1024 → 1024 MB)
Consistency check PASS: warm-up and timed runs gave identical counts
```
Result file: `benchmarks/results/node-bench.json`. Counts equal the number of synthetic discs at every size.

### 3.2 Chromium worker — `node benchmarks/bench-worker.mjs`

Two runs the same afternoon (A: first run; B: committed `benchmarks/results/worker-bench.json`; during the 2048² case of B two
short Node jobs ran concurrently, so B's 2048² is slightly inflated). Median ms of 5 (heavy cases: 1 run).

| Case (analysis size) | Count | Round trip A | Worker A | Round trip B | Worker B | Overhead (B) | Heap after | Peak (sbrk) |
|---|---|---|---|---|---|---|---|---|
| 512² default (512²) | 81 | 137.8 | 134.1 | 139.9 | 136.8 | 3.1 | 128 MiB | 18.3 MiB |
| 1024² default (1024²) | 338 | 570.2 | 561.1 | 526.7 | 516.3 | 10.4 | 128 MiB | 52.8 MiB |
| 2048² default (2048²) | 1417 | 2101.1 | 2063.2 | 2437.2 | 2392.6 | 44.6 | 256 MiB | 194.8 MiB |
| 4096² default (2048²) | 5683 | 2390.2 | 2235.4 | 2889.8 | 2718.0 | 171.8 | 512 MiB | 259.0 MiB |
| 4096² maxSide 4096 (4096²) | 5683 | 9025.9 | 8865.6 | 10123.3 | 9950.4 | 172.9 | 1024 MiB | 759.0 MiB |
| 4096² heavy top-hat¹ (4096²) | 5683 | 64227.8 | 64078.7 | 66345.7 | 66191.5 | 154.2 | 1024 MiB | 775.0 MiB |
| 3447² heavy gaussianDivide² (3447²) | 4018 | 60167.2 | 60050.7 | 58379.8 | 58256.6 | 123.2 | 1024 MiB | 766.2 MiB |

¹ top-hat r = 250, bilateral ksize 21 σ 1, CLAHE 2/8×8, adaptiveGaussian blockSize 255, watershed.
² same with gaussianDivide r = 250; 3447² is the largest full-resolution gaussianDivide input pre-flight accepts (§5).

Worker overhead (round trip − pipeline) is 3–173 ms: ImageBitmap copy + OffscreenCanvas decode + transfers; 0.2–2.2 % of the
round trip, 5.9 % for the 4096² original analysed at 2048² (the 64 MiB bitmap is copied and decoded at full size). The Chromium
worker is 2–22 % slower than Node on the same pixels; the counts are identical to Node's.

Per-stage, worker side, run B (ms):
```
case                             decode    channel background    denoise      clahe  threshold morphology   instance    measure         qc    preview      total
512² default                          0        0.5       40.5        4.9          0        0.7        5.1         15        6.9       55.5        1.5      136.8
1024² default                         0          2      158.2         19        0.1        2.6         23       61.3       27.2      218.2        5.7      516.3
2048² default                         0       11.3      666.5         75        0.1       11.3         98      361.4      123.5      932.2       48.6     2392.6
4096² default                         0       46.5      908.7       77.8        0.1       13.1      101.3      286.3      213.9      910.9       22.8       2718
4096² maxSide=4096                    0       35.4     3165.8      354.2        0.1       46.9      348.3     1483.1      416.2     4002.5       84.6     9950.4
4096² heavy top-hat                 0.1       49.2    22283.6    11521.6      142.2     6502.5      341.6       1359      376.5    23520.4       94.7    66191.5
3447² heavy gaussianDivide          0.1       30.2      31368       7663       96.4     2976.6      258.7      781.7      221.3    14799.5         61    58256.6
```
With the default config, `background` (octagon top-hat on the σ2 copy, D13/D18) and `qc` (M9 with its own regular-octagon
top-hat, D17) take ≈ 70 % of the time. In the heavy cases, the r = 250 openings dominate (background and QC both scale with r).

### 3.3 Before/after D13 (exact ellipse top-hat → octagon decomposition), 2048² default, Node

From the committed history of `benchmarks/results/node-bench.json` (`git show <commit>:benchmarks/results/node-bench.json`) and
the hand-off log:

| Source | Pipeline | 2048² total | background stage | 4096² maxSide 4096 total | CPU label |
|---|---|---|---|---|---|
| handoff-log row 32 (Iris) | 1.0.0, exact ellipse r25 | "≈ 7 s" | — | — | — |
| commit 2980919 (handoff row 34, Forge) | 1.0.0 | 6717.1 ms | 6064.0 ms | 26988.1 ms | 2.30 GHz |
| commit fa814ce (row 43, K7 fix) | 1.0.0 | **6615.1 ms** | 6033.1 ms | 25828.5 ms | 2.30 GHz |
| commit 06fd12c (row 55, D13 octagon, before D18) | 1.1.0 WIP | **1016.0 ms** | 406.4 ms | 4496.5 ms | 2.30 GHz |
| commit a94b654 (row 65 era, D13 + D18 σ2 opening) | 1.1.0 | 1602.4 ms | 516.2 ms | 7213.6 ms | 2.30 GHz |
| this report (§3.1) | 1.1.0 final | 2018.2 ms | 682.9 ms | 8147.4 ms | 2.10 GHz |

D13 cut the 2048² run from 6.6 s to 1.0 s (6.5×; background stage 6033 → 406 ms). The later 1.1.0 changes (D18 Gaussian σ2 copy
before the opening; D17 M9 QC top-hat) added back ≈ 0.6 s [H: attribution by commit order, not profiled]. `js/vision/pipeline.js`
has no commits after a94b654, so the remaining 1602 → 2018 ms difference is host variance (CPU label 2.30 → 2.10 GHz). Row 65 records "Bench 2048² 1.6 s" for the accepted 1.1.0. Lumen's controlled comparison (decision-log D13, 90
runs): background stage 5518 → 396 ms, Σ|Δcount| 1, area error mean 0.11 %, p95 0.45 % [measured, synthetic, Lumen].

## 4. Main-thread responsiveness

| Command | Load | Result |
|---|---|---|
| `node tests/worker.browser.mjs` (check 6) | one 2048² analysis, 2346 ms | max rAF gap **16.8 ms** over 141 frames |
| `node tests/adversarial/probe-worker3.mjs responsive` | 10 sequential jobs (5 thresholds × cc/watershed), 1024², 5.1 s | max gap **17 ms**, median 16.7 ms, 0 gaps > 50 ms, 0 long tasks |
| same | 10 sequential jobs, 2048², 20.6 s | max gap **17 ms**, median 16.7 ms, 0 gaps > 50 ms, 0 long tasks; caller's ImageBitmap still usable |

Probe output (verbatim): `{"1024":{"jobs":10,"totalS":5.1,"maxGapMs":17,"medianGapMs":16.7,"gapsOver50":0,"gapsOver100":0,"longTasksMs":[],"bitmapStillUsable":true,...},"2048":{"jobs":10,"totalS":20.6,"maxGapMs":17,"medianGapMs":16.7,"gapsOver50":0,"gapsOver100":0,"longTasksMs":[],"bitmapStillUsable":true,...}}`.
All OpenCV work runs in the worker; the main thread only posts and receives transferred buffers. Cancel (terminate + respawn)
rejects within 0.8 ms of `cancel()` during a 4096² job (`worker.browser` check 4).

## 5. Memory (K8 recalibration, D15 amendment 2)

### 5.1 Peak by configuration and size (analysis = original, maxSide 4096; MiB; fresh module; Node)

`node benchmarks/mem-peak.mjs <cfg> <n> <n> 4096`; static break before the job 6.77 MiB.

| Analysis size | default | top-hat r250 | bilateral 21 | CLAHE | heavy top-hat¹ | heavy gaussianDivide² |
|---|---|---|---|---|---|---|
| 512² | 18.27 | 18.27 | 18.27 | 18.52 | 18.52 | 23.27 |
| 1024² | 52.78 | 52.78 | 52.78 | 53.78 | 53.78 | 72.78 |
| 2048² | 194.82 | 194.82 | 194.82 | 198.84 | 198.84 | 274.84 |
| 3072² | 429.91 | 429.91 | 429.91 | 438.91 | 438.91 | 609.91 |
| 4096² | 759.01 | 759.01 | 759.01 | 775.01 | 775.01 | **OOM**: `(-4:Insufficient memory) Failed to allocate 16777216 bytes` at break 1015.01 MiB |
| (peak − 6.77 MiB)/px at the largest size that ran | 47.0 B | 47.0 B | 47.0 B | 48.0 B | 48.0 B | 67.0 B (3072²) |

¹ ² as in §3.2 (bilateral σ 5 here; σ does not change memory). The heavy gaussianDivide 4096² run was **accepted by the old
pre-flight** (5·W·H + 22·w·h = 453 MB < 900 MB) and failed: this is K8.

Where it goes (default, 4096²; growth per stage in B/analysis px): channel (RGBA Mat + grey) 5.0 · top-hat 2.0 · denoise 1.0 ·
threshold 1.0 · morphology (32S labels + stats) 8.0 · watershed (32F distance, smoothed copy, markers) 13.0 · measure 0 ·
QC (M9 top-hat, float buffers) 17.0 = 47.0. gaussianDivide's five 32F temporaries add 21 − 2 = 19–20 B/px over the top-hat. All
Mats live in the analysis scope until `finally`, so the stage growths add up. Reading `growthByStageMiB` in
`benchmarks/mem-peak.mjs` output: the break is sampled when each stage *starts* (`onProgress`), so key *s* holds the growth of the
stage **before** *s* (`background` = channel, `denoise` = background, …, `preview` = QC); the stage names above are already
de-shifted. The optional invert Mat (+1 B/px) is created before `mark('background')` and is therefore booked under **channel**.
QC is 17 B/px at 4096² and 16 B/px at 1024² (allocator reuse of a freed block; Iris N4).

Content dependence (2048², same configs): uniform noise or dense texture change the peak by ≤ +1.8 MiB (≤ 0.45 B/px), e.g.
default 194.82 (synthetic) / 195.83 (noise, 20598 objects) / 194.97 (dense); 4096² default with noise 762.97 MiB (82757 objects)
vs 759.01. Fast memory-equivalent configs (`memWorstT`/`memWorstG`: median 5 instead of bilateral, r 25; before Iris N5 added
invert + closeRadius 1, which cost +3 B/px) give the same peaks as the heavy ones (793.3 vs 793.3 MiB at 4154²; 766.2 vs 766.16 at 3447²).

### 5.2 Original-size term (originals larger than maxSide; MiB)

| Original → analysis | default | heavy gaussianDivide |
|---|---|---|
| 4096² → 2048² | 258.99 | 338.99 |
| 6144² → 2048² | 359.23 | 439.23 |
| 8192² → 2048² | 499.57 | 579.58 |
| 8192² → 1024² | 370.34 | — |
| 8192×4096 → 4096×2048 | 511.20 | 671.20 |
| 8192² → 4096² | 1015.60 (refused now) | — |
| 11800² → 2048² | 844.30 | — |
| 11000² → 2048² | — | 837.17 |

Fit: peak = 6.77 MiB + **5.00·W·H** + c·w·h (1 B/px of c is the INTER_AREA output when downsampled). Observed c, all below
the coefficient 48: **44.0–46.0** at the accepted boundaries without gaussianDivide (44.0 at 4154²@4096, 44.3 at 11749²@2048,
44.2 at 12971²@1024, 43.0 for 4096² heavy; **46.0** with the worst config invert + closeRadius 1, 825.1 MiB at 4154²), and
≈ 63–65 with gaussianDivide (65.0 with invert + close, 800.0 MiB at 3447²; coefficient 70) [measured, synthetic; Iris review
`docs/reviews/iris-preflight-formulas.md` §1.3]. The analysis-term margin is therefore ≈ 4 % (48 vs 46), not 10 %.
Pathological content (K16, below) reaches c ≈ 49. Persistent-worker fragmentation: an 11-job mixed sequence on one module (13036² @1024, 4096² @4096,
3464² gaussianDivide, 11800² @2048, 4352² heavy top-hat, 11000² gaussianDivide @2048, …) never raised the break above the
largest single-job peak (860.7 MiB after job 2, unchanged through job 11).

### 5.3 New pre-flight (js/worker-client.js `LIMITS`, `estimateFootprint`; mirrored in workers/vision.worker.js)

`estimate = 8 MiB + 5·W·H + 48·w·h (+ 22·w·h if background.method = 'gaussianDivide')`; refuse when > 900 MB; RGBA rule
`W·H·4 > 768 MiB` unchanged. What the estimate covers:

* **Typical and worst-config content** — every measured accepted case, including the memory-worst config (invert + closeRadius +
  CLAHE + adaptive 255 + watershed, ± gaussianDivide), peaks ≤ the estimate ≤ 900 MB = 858 MiB.
* **Margins differ by term.** The analysis term has ≈ 4 % (48 vs 46) and gaussianDivide ≈ 7 % (70 vs 65). The original-size term
  5·W·H has **no margin**: it is an exact allocation count (RGBA 4 + grey 1). Where it dominates (large originals, small maxSide)
  the gap between estimate and peak shrinks to 5.1 MiB (12971²@1024: 853.2 vs 858.3 MiB). Safety there rests on the **hard
  headroom** to the fixed 1024 MiB maximum, not on the estimate (Iris N3).
* **Known pathological content (K16) exceeds the estimate.** Connected-component stats + centroids cost 36 B per component; an
  image of isolated 1-px objects on every 2nd row and column (≈ N/4 components, openRadius 0, minArea 0, watershed) reaches
  c ≈ 49 B/px: 222.77 MiB at 2048² (estimate 220.0) and 870.8 MiB at 4096² with 4,194,304 objects (estimate 856.0 MiB;
  Iris N1) [measured, synthetic; reproduce with `IMG=dots node benchmarks/mem-peak.mjs dotsWs 4096 4096 4096`]. The object count
  is unknown before the job runs, so no pre-flight term can see it. Raising the coefficient to 50 would refuse 4096² at full
  resolution (whose ordinary peak is 759–825 MiB), so it was not done. K16 is protected only by the hard headroom:
  1024 − 870.8 = **153 MiB**. An object-count cap belongs in the pipeline (Iris N6/N7, future work).
* **Hard headroom.** ≥ 153 MiB below the ceiling in every case measured, pathological included [R: covers allocator variation,
  not a rebuilt OpenCV or new full-frame Mats in the pipeline].

Largest accepted inputs (square originals; `node tests/worker.browser.mjs` check "K8 pre-flight boundaries"):

| maxSide | background top-hat / none | background gaussianDivide |
|---|---|---|
| 4096 | **4154²** (≤ 4096² analysed at full resolution) | **3447²** |
| 2048 (default) | **11749²** | **10936²** |
| 1024 | **12971²** | **12792²** |

Each next size up is refused. Non-square inputs follow the same formula (e.g. 8192×4096 at maxSide 4096: 579 MB, accepted;
measured 511 MiB default / 671 MiB gaussianDivide). Newly refused compared with the old rule: 8192² at maxSide 4096 (est.
1149 MB; measured peak **1015.6 MiB**, 8.4 MiB below the ceiling — it completed before the change, §5.4) and gaussianDivide
above 3447² at maxSide 4096.

Every boundary case was run to completion [measured, synthetic], peak ≤ estimate. Node columns: memory-worst config without
invert/close (synthetic / noise image). Chromium column: `node tests/worker.browser.mjs` after Iris N5, i.e. **with invert +
closeRadius 1** on the test's checkerboard image (2026-12-04 run); Iris's Node figures with invert + close are 825.1 MiB (4154²)
and 800.0 MiB (3447²).

| Case | Node peak (no invert/close) | Chromium peak, invert + close | Estimate | Estimate − Chromium peak |
|---|---|---|---|---|
| 4154² top-hat @4096 | 793.3 / 795.25 | 841.4 MiB, 16.2 s | 858.3 MiB | 16.9 MiB |
| 3447² gaussianDivide @4096 | 766.2 / 767.54 | 800.2 MiB, 9.4 s | 857.9 MiB | 57.7 MiB |
| 11749² top-hat @2048 | 842.14 / 841.82 | 855.3 MiB, 5.0 s | 858.2 MiB | **2.9 MiB** |
| 10936² gaussianDivide @2048 | 830.18 / 829.92 | 843.1 MiB, 5.0 s | 858.3 MiB | 15.2 MiB |
| 12971² top-hat @1024 | 853.2 / 853.17 | 855.0 MiB, 1.9 s | 858.3 MiB | 3.3 MiB |
| 12792² gaussianDivide @1024 | 850.28 / 850.15 | — | 858.3 MiB | — |

Chromium and Node agree to 0.1 MiB on identical pixels (§3.2 peaks 194.8 / 759.0 / 775.0 / 766.2 vs §5.1). Worst accepted peak
measured with ordinary content: **855.3 MiB** (Chromium, 11749²@2048, worst config), 2.9 MiB under its estimate. At the large-
original boundaries the estimate is nearly exact (the 5·W·H term has no margin, N3); the 168 MiB hard headroom to 1024 MiB is
what protects them. Pathological content (K16): **870.77 MiB** at 4096², above its 856.0 MiB estimate and 153 MiB below the
ceiling (reproduced 2026-12-04, Node, 73.3 s, 4,194,304 objects).

Not budgeted [U]: JavaScript-side memory outside the Wasm heap (the caller's RGBA, the worker's OffscreenCanvas + ImageData copy,
result `labels`/`processed` arrays). The 11749²–12971² cases (552–673 MB RGBA) completed in headless Chromium 158 on a 15.7 GB
host; devices with less RAM are untested.

### 5.4 Probe after the change — `node tests/adversarial/probe-worker3.mjs oom efp huge`

```
Chromium 158.0.8127.36
INFO  efp cv.exceptionFromPtr(-1) directly in worker :: {"r":"WORKER EVAL FAILED: Error: worker.evaluate: Target page, context or browser has ","rendererCrash":false}
INFO  efp cv.exceptionFromPtr(heap-1) directly in worker :: {"r":"WORKER EVAL FAILED: Error: worker.evaluate: Target page, context or browser has ","rendererCrash":false}
INFO  efp cv.exceptionFromPtr(heap-16) directly in worker :: {"r":"WORKER EVAL FAILED: Error: worker.evaluate: Target page, context or browser has ","rendererCrash":false}
INFO  efp cv.exceptionFromPtr(1<<30) directly in worker :: {"r":"WORKER EVAL FAILED: Error: worker.evaluate: Target page, context or browser has ","rendererCrash":false}
INFO  efp errorMessage(<garbage number>) end-to-end (what the worker calls on a numeric throw) :: {"r":"OpenCV failed with an undecodable exception (pointer -1), most likely out of Was","rendererCrash":false}
INFO  oom 8192² maxSide 8192 then follow-up jobs (timeout 300 s) :: {"big":{"ok":false,"reason":"too-large","stage":"preflight","msg":"Estimated Wasm memory for this analysis is 1149 MB (8192×8192, analysed at 4096×4096; limit 900 MB) — try a smaller maxS","s":0},"stateAfterBig":"ready","heapAfterBig":128,"followups":["ok count 18","ok count 18","ok count 18"],"qcFollow":true,"memFollow":true,"statesSeen":"loading>ready>processing>ready>processing>ready>processing>ready>processing>ready>processing>ready","created":1,"afterRestart":"ok count 18","heapAfterRestart":128}
INFO  huge plain {data} 14000x14000 (0.730 GiB RGBA) default config :: {"ok":false,"reason":"too-large","stage":"preflight","msg":"Estimated Wasm memory for this analysis is 1190 MB (14000×14000, analysed at 2048×2048; limit 900 MB) — try a smaller maxSide or downscale t","s":0,"follow":"ok","rendererCrash":false}
INFO  huge plain {data} 16000x16000 (0.954 GiB RGBA) default config :: {"ok":false,"reason":"too-large","stage":"preflight","msg":"Image too large for in-browser analysis: 16000×16000 RGBA = 977 MiB (limit 768 MiB). Downscale the image before importing it.","s":0,"follow":"ok","rendererCrash":false}
INFO  huge plain {data} 16384x16384 (1.000 GiB RGBA) default config :: {"ok":false,"reason":"too-large","stage":"preflight","msg":"Image too large for in-browser analysis: 16384×16384 RGBA = 1024 MiB (limit 768 MiB). Downscale the image before importing it.","s":0,"follow":"ok","rendererCrash":false}

0 pass, 0 fail, 9 info
```
Before the change the `oom` case was accepted and completed at heap 1024 MiB in 11 s (`{"big":{"ok":true,...,"s":11},...,"heapAfterBig":1024}`),
i.e. it ran 8.4 MiB from OOM (Node peak for 8192² → 4096² default: 1015.6 MiB, `node benchmarks/mem-peak.mjs default 8192 8192 4096`). The `efp` lines show the library hazard behind D15(a): calling `cv.exceptionFromPtr` on a garbage
pointer kills the worker target. The output is identical on the pre-change commit b52ebd2 (run in a temporary worktree), and
the worker never calls that function (`worker.browser` check B2).

## 6. Watchdog scaling

Client watchdog = max(`timeoutMs` 60 s, 10 s × analysis megapixels) (N8); the UI passes `timeoutMs` 90 s, or 180 s when maxSide ≥
4096 (`js/ui/jobs.js`). Slowest UI-legal configurations measured in Chromium (§3.2, run B, and `probe-worker3.mjs tophat`):

| Case | Analysis MP | Default-client watchdog | UI watchdog | Measured | Measured / default watchdog |
|---|---|---|---|---|---|
| 2048² default | 4.19 | 60.0 s | 90 s | 2.4 s | 0.04 |
| 4096² full default | 16.78 | 167.8 s | 180 s | 10.1 s | 0.06 |
| 4096² heavy top-hat (r 250, bilateral 21 σ1, CLAHE, adaptive 255, watershed) | 16.78 | 167.8 s | 180 s | 66.3 s | 0.40 |
| 3447² heavy gaussianDivide r 250 | 11.88 | 118.8 s | 180 s | 58.4 s (A: 60.2 s) | 0.49–0.51 |
| 2048² top-hat r 250 (probe) | 4.19 | 60.0 s | 90 s | 11.3 s | 0.19 |
| 2048² bilateral ksize 31→21, σ 20 (probe) | 4.19 | 60.0 s | 90 s | 5.4 s | 0.09 |
| 2048² median ksize 31 (probe) | 4.19 | 60.0 s | 90 s | 2.3 s | 0.04 |

[R] On this host the worst legal job uses half of the default-client watchdog and a third of the UI's. A device ≥ 2× slower
than this VM would hit the default-client watchdog on heavy gaussianDivide at 3447² (the UI's 180 s floor leaves ≈ 3× headroom).
The watchdog test with a 30 ms timeout recovers to `ready` and runs the next job (`worker.browser` check 5).

## 7. Leaks

| Command | Jobs | Tracked OpenCV objects | Live after | Heap |
|---|---|---|---|---|
| `node benchmarks/bench.mjs` | 20 × (analyze + qualityMetrics), 1024² | 56500 | **0** | 1024 → 1024 MB (info) |
| `node tests/worker.browser.mjs` (check 7, in the Chromium worker) | 12 analyze + 10 qc, 1024² | 33668 | **0** | 128 MB at each of 10 samples |
| `benchmarks/mem-peak` sequence (§5.2) | 11 mixed jobs, one module | — | — | break flat at 860.7 MiB after job 2 |

The Wasm heap never shrinks: after one 4096² full-resolution job the worker holds 1024 MiB until it is restarted. The client
sets `info.heapWarning` above 768 MiB; the UI's Reset worker (`restart()`) releases it (probe `oom`: heap after restart 128 MiB).

## 8. Limits in force

| Limit | Value | Where | Why |
|---|---|---|---|
| maxSide | 64–4096 (default 2048) | `PARAM_SCHEMA.maxSide`, client clamp | D15(c) |
| background.radius | 1–250 | `PARAM_SCHEMA` | N8: r 250 at 2048² 11.3 s (top-hat), measured above |
| denoise.ksize | odd 3–31; bilateral clamped to 21 | `PARAM_SCHEMA`, `BILATERAL_KSIZE_MAX` | N8: bilateral d 31 σ 1 37.5 s at 2048² (Iris, Node) |
| RGBA size | W·H·4 ≤ 768 MiB | pre-flight (client + worker) | D15(b) |
| Wasm footprint | 8 MiB + 5·W·H + 48·w·h (+22·w·h gaussianDivide) ≤ 900 MB | pre-flight (client + worker) | D15 amendment 2 |
| Heap warning | > 768 MiB | client `heapWarnBytes` | heap never shrinks |
| Wasm maximum | 1024 MiB | vendored build | fixed at build time (D1) |

## 9. Known issues

* **K7** (stale typed-array views after heap growth) — FIXED, still holding: warm-up and timed counts identical in Node at every
  size, including the heap-growing first runs (§3.1 consistency PASS); fresh Chromium worker, 2048² twice: 1467 / 1467 while the
  heap grew 128 → 256 MB (`worker.browser` check 6b); bench-worker counts identical across warm-up and timed runs.
* **K8** (pre-flight under-estimate, OOM risk) — FIXED by D15 amendment 2 (§5). Residual: full-resolution 4096² still grows the
  heap to its 1024 MiB maximum (peak 759–795 MiB), which is only released by restarting the worker.
* Residual risks [R]: (1) coefficients are specific to pipeline 1.1.0 — any change that adds a full-frame Mat must re-run
  `benchmarks/mem-peak.mjs` at the §5.3 boundaries; (2) JS-side memory and low-RAM devices untested (§5.3); (3) watchdog headroom
  on slow devices (§6); (4) `DYNAMICTOP_PTR` = 1754704 is specific to the vendored build and is used only by benchmarks and tests.

## 10. Startup and copy costs (masterclass slide 5: "Measure the pipeline, not the slogan")

Added for D21 (rework). Pipeline 1.2.0 adds only `edgeDetect`; `analyze`/`qualityMetrics` outputs are unchanged from 1.1.0, so
§3–§9 still apply. Environment as §1 (same VM, Chromium 158.0.8127.36, Playwright 1.63.0 headless), 2026-12-04.

**What is measured, and where it is exposed** [measured, in the app]:

| Quantity | Definition | Exposed as |
|---|---|---|
| `scriptFetchMs` | Resource Timing `responseEnd − startTime` of `vendor/opencv-4.12.0/opencv.js` inside the worker | `VisionClient.info.startup` |
| `scriptEvalMs` | `importScripts(opencv.js)` duration minus its fetch (parse + run the glue, incl. base64 decode of the embedded Wasm; D1) | idem |
| `wasmCompileInitMs` | end of `importScripts(opencv.js)` → OpenCV runtime ready (Wasm compile + instantiate + Embind init) | idem |
| `fetchCompileInitMs` / `firstReadyMs` | start of `importScripts(opencv.js)` → ready / worker creation → ready (worker clock) | idem |
| `clientInitMs` | main thread: `new Worker` → `ready` received | idem |
| `toWorkerMs` | main `postMessage` → worker `onmessage` (structured clone / transfer + delivery) | `result.transfer`, `client.lastJob` |
| `toMainMs` | worker reply stamped just before `postMessage` → main `onmessage` (clone/transfer of the result + delivery) | idem |
| `transferMs` | `toWorkerMs + toMainMs` | `result.transferMs` (analyze, edges), `client.lastJob` (all jobs) |
| `postCallMs`, `decodeMs`, `prepareMs` | main-thread time inside `postMessage`; worker ImageBitmap → canvas/pixels; client snapshot (`createImageBitmap` copy) | `result.transfer` |

Cross-thread values compare `performance.timeOrigin + performance.now()` on both threads (the `Performance.timeOrigin` property; no source for its semantics is recorded in docs/19 or docs/19b, so this is [U]);
inter-thread clock skew is not independently verified [U], but every measured value was ≥ 0 and `transferMs ≤ roundTripMs`
(`tests/worker.browser.mjs` S2).

### 10.1 Startup by delivery mode — `node benchmarks/bench-worker.mjs --startup --runs 5`

Median of 5 fresh workers per mode, ms. Served by `tools/serve.mjs` with the netlify.toml headers (vendor `immutable`, app
`max-age=0, must-revalidate`) over **loopback**. "Requests" = requests for `opencv.js` that reached the server during the 5 runs.

| Mode | Delivery of opencv.js (10,873,079 B) | scriptFetch | scriptEval | wasmCompileInit | firstReady | clientInit | Requests | transferSize |
|---|---|---|---|---|---|---|---|---|
| cold | new context per run, no HTTP cache, no SW | 50.7 | 135.4 | 182.0 | 366.0 | 371.4 | 5 | 10,873,079 |
| http-warm | persistent profile after one load (disk HTTP cache) | 36.6 | 130.9 | 154.3 | 327.0 | 334.8 | 0 | 0 |
| private | incognito-like context after one load (in-memory HTTP cache) | 44.9 | 136.5 | 152.5 | 351.2 | 356.4 | 5 | 10,873,079 |
| sw | page controlled by `/sw.js` (Cache API, cache first) | 40.0 | 125.5 | 155.1 | 321.5 | 325.8 | 0 | 0 (via SW: true) |

Findings:
* [measured] Startup is dominated by **evaluating the 10.9 MB glue (≈ 125–136 ms) and compiling/initialising the Wasm module
  (≈ 150–180 ms)**, ≈ 320–370 ms to the first ready worker on this VM. Neither cost falls with a warm HTTP cache or the service
  worker: every fresh worker re-evaluates and recompiles (no cross-worker compiled-code reuse observed for this SINGLE_FILE
  build). [H] Chromium's Wasm code caching applies to streaming compilation of a separate `.wasm` response, which a
  SINGLE_FILE build never does; not verified here.
* [measured] On loopback the fetch itself is 37–51 ms in every mode, so the cold/warm/SW difference here (≈ 45 ms) is small.
  On a real network the cold mode adds the download of 10,873,079 bytes (serve.mjs sends it uncompressed; Netlify compression
  of this file is [U]): e.g. ≈ 4.3 s at 20 Mbit/s or ≈ 0.9 s at 100 Mbit/s [computed: bytes × 8 / rate, not measured].
  http-warm and sw avoid that download entirely (0 server requests).
* [measured] An incognito-like context (Playwright `newContext()`, private windows) re-downloaded the file for **every** worker
  despite `Cache-Control: immutable` (5/5 requests); a persistent profile did not (0/5). [H] the in-memory HTTP cache does not
  keep a 10.9 MB entry. The service worker's Cache API copy does not depend on this.
* What the service worker buys is therefore **availability** (offline reload/new tab, `tests/offline.browser.mjs` O2–O7) and
  no re-download, not faster compile. Offline, inside the app (concurrent with the app's own worker; `tests/offline.browser.mjs`
  O3, two separate runs, not medians): fetch 58.2 / 44.4, eval 202.7 / 139.0, compile+init 289.8 / 165.4, first ready
  565.8 / 352.2 ms — the spread shows how much a concurrent worker start and VM load move single runs (slide 5: variable performance).

### 10.2 Per-job copy and transfer costs — same command, SW-controlled page, warm worker

Median of 5 after 1 warm-up, ms; **synthetic** images (§2 generator, seed 42); ImageBitmap source with `transfer:false` (the UI
path: the client snapshots the caller's bitmap, then transfers the copy). `compute` = pipeline `timings.total` in the worker.

| Job | prepare | postCall | toWorker | decode | toMain | **transfer** | compute | round trip | transfer / round trip |
|---|---|---|---|---|---|---|---|---|---|
| analyze 512² | 0 | 0.6 | 0.7 | 1.5 | 0.3 | **1.0** | 107.3 | 110.6 | 0.9 % |
| edges 512² | 0 | 0.6 | 0.6 | 0.5 | 0.2 | **0.8** | 6.9 | 8.5 | 9.4 % |
| analyze 1024² | 0 | 2.1 | 2.2 | 5.3 | 0.7 | **2.9** | 435.3 | 443.3 | 0.7 % |
| edges 1024² | 0 | 2.0 | 2.1 | 1.2 | 0.2 | **2.3** | 24.4 | 28.9 | 8.0 % |
| analyze 2048² | 0.6 | 8.5 | 8.6 | 20.6 | 6.3 | **15.4** | 1971.2 | 2004.7 | 0.8 % |
| edges 2048² | 0.1 | 8.6 | 8.9 | 6.0 | 0.4 | **9.9** | 100.9 | 121.1 | 8.2 % |

Findings [measured]:
* For the full analysis, copies are < 1 % of the round trip; for the fast Edge Lab pipeline they are ≈ 8–9 % — copies matter
  when the compute is cheap ("copies + startup cost time", slide 5).
* Posting an ImageBitmap is not free on the main thread: `postCall` 8.5–8.6 ms at 2048² (the `postMessage` call itself), i.e.
  one dropped frame at 60 Hz per job submission; the job itself never blocks the main thread (§4).
* `decode` differs by design: analyze draws the bitmap **and reads the pixels back** (`getImageData`, 20.6 ms at 2048²);
  edges only draws into the OffscreenCanvas and `cv.imread` reads it inside the pipeline (counted in `timings.read`).
* `toMain` for analyze (6.3 ms at 2048²) is larger than for edges (0.4 ms): the labels/processed buffers are transferred, but
  the per-object array (1417 objects) is structured-cloned. `prepare` (`createImageBitmap` copy) resolves in ≤ 0.6 ms [H: the copy is
  deferred or GPU-side; not investigated].
* Raw runs: `benchmarks/results/startup-bench.json`.

## 11. Reproduce

```
node benchmarks/bench.mjs                                   # §3.1, §7  (≈ 1.5 min)
node benchmarks/bench-worker.mjs                            # §3.2, §6  (≈ 6 min; --no-heavy ≈ 1.5 min)
node benchmarks/mem-peak.mjs heavyGdiv 3072 3072 4096       # one §5 cell; IMG=noise|dense for other content
node tests/worker.browser.mjs                               # 38 checks incl. edges RPC, startup/transfer, K8 boundaries (≈ 3 min)
node tests/adversarial/probe-worker3.mjs oom efp huge       # §5.4
node tests/adversarial/probe-worker3.mjs responsive tophat  # §4, §6
node benchmarks/bench-worker.mjs --startup --runs 5        # §10 startup by delivery mode + per-job copy costs (≈ 1 min)
node tests/offline.browser.mjs                              # §10.1 offline startup; D24 offline + update flow (≈ 1 min)
node tools/check-sw.mjs                                     # D24: sw.js PRECACHE + ASSET_DIGEST in sync (--fix rewrites)
```
