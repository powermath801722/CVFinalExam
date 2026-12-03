# Review — D15 amendment 2 memory pre-flight + morphometry formulas (Iris, opencv-expert)

Audit H1 (docs/audit-report.md §5.1): matrix-mandated independent review. Reviewer: Iris (opencv-expert). Date 2026-12-03.
Scope: (1) Forge's pre-flight `js/worker-client.js` `LIMITS` / `estimateFootprint` / `preflight`, its mirror in
`workers/vision.worker.js`, the method of `benchmarks/mem-peak.mjs` and `docs/performance-report.md` §5; (2) the formulas in
`docs/07-cellular-morphometry.md` and `docs/22-mathematical-reference.md` against `js/vision/pipeline.js` 1.1.0.
Files reviewed as they were on disk during this session (other agents were editing docs/22 and moving the vendor path to
`vendor/opencv-4.12.0/` (D19) at the same time; line numbers refer to the current files).

Environment for every number below: Node v22.23.5, vendored OpenCV.js 4.12.0 (`vendor/opencv-4.12.0/opencv.js`,
`DYNAMICTOP_PTR=1754704` and `"maximum":1073741824/WASM_PAGE_SIZE` confirmed by grep), the VM in performance-report §1.
All images are **synthetic** and all numbers are **[measured, synthetic]**. Probe scripts are throw-away
(scratchpad `memprobe.mjs` = the `mem-peak.mjs` method with an arbitrary JSON config and adversarial images; `formcheck.mjs`;
`apicheck.mjs`); they are not committed.

## Verdict

| Part | Verdict |
|---|---|
| (1) Pre-flight model, mirror, method | **ACCEPT with required wording corrections.** No BLOCKING finding. The model covers every full-frame Mat the pipeline allocates; the hard margin to the 1024 MiB ceiling is real (≥ 153 MiB in every case I could construct). The stated guarantee "every accepted job peaks ≤ 858 MiB" is **false** for adversarial content (N1) and must be reworded. |
| (1b) performance-report §5.1 stage attribution | **Correct.** Audit L7 is a misreading: the report's names are the correctly de-shifted keys (N4). |
| (2) Formulas docs/07 + docs/22 vs pipeline | **ACCEPT.** Every implemented formula matches the code exactly (independent recomputation, max relative error 0). Five NON-BLOCKING documentation precision issues (F1–F5). |

## Part 1 — memory pre-flight

### 1.1 Reproduction of the report

| Command | Result (this session) | Report |
|---|---|---|
| `node benchmarks/mem-peak.mjs default 1024 1024 4096` | peak 52.78 MiB, est 61.0 | §5.1 52.78 |
| `node benchmarks/mem-peak.mjs default 4096 4096 4096` | peak 759.01 MiB, est 856.0, 13.4 s | §5.1 759.01 |
| `node benchmarks/mem-peak.mjs memWorstT 4154 4154 4096` | peak 793.3 MiB, est 858.3, 18.2 s | §5.3 793.3 |
| `memprobe.mjs <memWorstT+invert+close> 4155 4155 4096` | pre-flight REFUSED (est > 900 MB); 4154² accepted | §5.3 boundary 4154² |

Reproduced to 0.01 MiB. The sbrk high-water method is sound for this build: `dlmalloc` never trims, so on a fresh module the
break after the job is the job's peak, including transient internal OpenCV buffers that are freed before the stage ends
(these are invisible to Mat accounting but visible to the break). One case per process is required and is enforced by
`benchmarks/mem-peak.mjs:9`.

### 1.2 Walk of every full-frame allocation (pipeline 1.1.0)

All Mats registered in `analyze`'s scope live until `finally` (`js/vision/pipeline.js:806`), so stage growths add up;
sub-scopes (`contourShape`, `objectContrastNU`, `computeQC`) free their Mats at their own `finally`. B = bytes per pixel.

| Stage | Wasm Mats (size) | B/px | Measured key in `growthByStageMiB` |
|---|---|---|---|
| channel | RGBA Mat `matFromImageData` (:207) 4 B + grey 1 B, **original size**; + INTER_AREA output 1 B analysis size (:225) when downsampled | 5 orig (+1 an.) | `background` = 5 |
| invert (optional, :284) | 1 B (booked under the channel key, because `mark('background')` follows it) | +1 | `background` = 6 with invert |
| background top-hat (:282 → `tophatOctagon`) | σ2 copy 1 B + result 1 B (erode/dilate in place) | 2 | `denoise` = 2 |
| background gaussianDivide (:288-294) | f 32F, bg 32F, one 32F, den 32F, q 32F (5 × 4 B) + 8U out | 21 (+19 vs top-hat) | `denoise` = 21 |
| denoise / CLAHE | 1 B each (+ freed internal border copies) | 1 + 1 | `clahe`, `threshold` |
| threshold | 1 B (+ freed adaptive mean) | 1 | `morphology` = 1 |
| morphology | open 1 B, close 1 B (:360, optional), deep copy if neither, pad 1 B (:345), labels 32S 4 B, stats 20 B and centroids 16 B **per component** (:363) | 6–8 + 36 B/component | `instance` = 6–8 |
| watershed (Wasm) | dist 32F 4 B (:392), smoothed 32F 4 B, seed 1 B, markers 32S 4 B | 13 | `measure` = 13 |
| watershed (JS heap, not Wasm) | `bd` 1, `isSeed` 1, `relief8` 1, `out` Int32 4 (:390-416), 256 bucket arrays (≈ one element per mask pixel, :420), `cc` Int32 4 from morphology | — | not in sbrk |
| measure | per-object `contourShape` Mats sized to the bbox, freed per object | transient | `qc` = 0 (synthetic); 1.5 for one object covering 64 % of the frame |
| QC | Laplacian 32F 4, Sobel gx/gy 32F 4 + 4, median 1 (:672…); M9 sub-scope: copy 1, T 1, smoothed 1, Otsu mask 1 (+1 invert, :623) | 17 (18 invert) | `preview` = 16–17 |
| preview | `processed` Uint8ClampedArray 4 B/px — JS heap | — | `done` = 0 |

Conclusion: the per-pixel model `8 MiB + 5·W·H + (48 [+22])·w·h` (`js/worker-client.js:42-45`,
`workers/vision.worker.js:195-204`) names every full-frame Wasm allocation, including M9's own top-hat (QC row) and the
gaussianDivide temporaries. The watershed arrays, `cc`, `labels`, `processed`, the caller's RGBA and the worker's
OffscreenCanvas/ImageData copies are JS heap and are correctly outside the Wasm budget; the report already labels them
"Not budgeted [U]" (`docs/performance-report.md:213`).

### 1.3 Configurations and content not in the measured set (my probes)

| Case (`memprobe.mjs`, Node) | Peak | Estimate | c = (peak − 6.77 MiB − 5·W·H)/(w·h) |
|---|---|---|---|
| memWorstT at 1024² | 53.78 | 61.0 | 42.0 |
| memWorstT **+ invert + closeRadius 1**, 1024² | 56.78 | 61.0 | 45.0 |
| same, **4154² @4096 (accepted boundary)** | **825.10** | 858.3 | 46.0 |
| memWorstG + invert + close, 1024² | 75.78 | 83.0 | 64.0 |
| same, **3447² @4096 gaussianDivide (accepted boundary)** | **800.01** | 857.9 | 65.0 |
| one giant disc (64 % of the frame), invert + close, 1024² | 55.79 | 61.0 | 44.0 |
| uniform noise, global T 200, openRadius 0, minArea 0, watershed, 1024² (73 677 objects) | 54.31 | 61.0 | 42.5 |
| **dots** (isolated pixel every 2nd row/column → N/4 components), openRadius 0, minArea 0, watershed, 512² | 20.27 | 21.3 | **49.0** |
| dots, 2048² | **222.79** | **220.0** | 49.0 |
| dots, **4096² @4096 (accepted, est 897.6 MB)** | **870.82**, 4 194 304 objects, 90.0 s | **856.0** | 49.0 |

### 1.4 Findings — Part 1

**N1 — NON-BLOCKING (required wording fix; owner Forge).** The guarantee "every accepted job peaks ≤ 858 MiB"
(`js/worker-client.js:25`, `workers/vision.worker.js:18`, `docs/performance-report.md:182-184`) does not hold for adversarial
content: the dots image at 4096² is accepted (estimate 856.0 MiB) and peaks at **870.82 MiB**. Cause: connected-component
stats + centroids cost 36 B per component (`pipeline.js:363`), i.e. up to 9 B/px when components are 1-px and 8-isolated
(≤ N/4), which the content-independent coefficient 48 does not cover (measured c = 49.0). The **hard** margin still holds
(1024 − 870.8 = 153 MiB). Fix: state "every *measured* accepted case peaks ≤ 858 MiB; adversarial content with ~N/4 isolated
components reaches c = 49 B/px (871 MiB at 4096²), still ≥ 150 MiB below the ceiling". Optional: raise the coefficient to 50,
which costs ≈ 32 MiB of accepted size at 4096².

**N2 — NON-BLOCKING (wording; owner Forge).** "c ≤ 43.4 B/px" (`docs/performance-report.md:175`, `js/worker-client.js:31`,
`workers/vision.worker.js:43`) is contradicted by the report's own boundary peaks once 5·W·H is subtracted:
4154²@4096 → 44.0, 11749²@2048 → 44.3, 12971²@1024 → 44.2, 4096² heavy → 43.0 (python on the §5.3 numbers). With invert +
closeRadius (not in `mem-peak.mjs` CFG) c = 46.0. All are < 48, so the estimate holds for these, but the stated maximum is
wrong and the "≈ 10 % margin" is ≈ 4 % for the analysis term.

**N3 — NON-BLOCKING (wording; owner Forge).** The original-size coefficient 5 has **zero** margin (it is an exact allocation
count: RGBA 4 + grey 1). At large originals with small maxSide this term dominates, so the estimate-to-peak gap shrinks to
5.1 MiB (12971²@1024: 853.2 vs 858.3 MiB). Safety there rests entirely on the 166 MiB hard headroom, which is real
(deterministic allocation, 0.4 % allocator variation measured noise vs synthetic). Say so instead of "each coefficient is ≈ 10 %
above the measured maximum" (`docs/performance-report.md:182`).

**N4 — Audit L7 is a false positive; NON-BLOCKING clarity fix (owner Forge).** `mem-peak.mjs:49` records the break at the
*start* of each stage, so key s holds the growth of the stage before s (documented at `mem-peak.mjs:7`). Re-run at 4096²
default, keys in B/px: background 5, denoise 2, clahe 1, threshold 0, morphology 1, instance 8, measure 13, qc 0, preview 17.
De-shifted: channel 5, background 2, denoise 1, clahe 0, threshold 1, morphology 8, watershed 13, measure 0, QC 17 — exactly
the report's "Where it goes" line (`docs/performance-report.md:152-154`). The report's attribution is right; add one sentence
stating the key-to-stage shift, and note that the optional invert Mat is booked under "channel". At 1024² QC shows 16 B/px
(allocator reuse of a freed hole), so "17.0" is the 4096² value.

**N5 — NON-BLOCKING (owner Forge).** Add `invert: true` and `closeRadius > 0` to the memory-worst configs in
`benchmarks/mem-peak.mjs` (+3 B/px measured; 825.1 vs 793.3 MiB at 4154²; 800.0 vs 766.2 MiB at 3447² gaussianDivide).

**N6 — NON-BLOCKING [H] (JS heap; owners Forge + Iris).** Not measured: JS-heap use of the dots case in Chromium (4.2 M
objects × ~25 fields in `result.objects`, plus ≈ 15–23 B/px of typed arrays and bucket arrays). Node completed it with
`--max-old-space-size=8192`; the worker's limit was not tested. A cap on object count (e.g. refuse or skip shape descriptors
above 1e6 objects) belongs in the pipeline (my file) and is recommended for a later version.

**N7 — Recommendation, NON-BLOCKING (owner Iris, my pipeline).** The original-size RGBA and grey Mats stay alive for the whole
job although only the analysis channel is used after `extractChannel`. Freeing them right after the resize would make the
peak ≈ max(5·W·H, c·w·h) instead of the sum (≈ 640 MiB less at 12971²@1024). It changes no output, but the pre-flight model
would need recalibration, so it is not done in this review.

**Mirror check (pass).** `js/worker-client.js:27-64` and `workers/vision.worker.js:40-46,195-204` use identical constants
(900·10⁶, 8 MiB, 48, 22, 5, 768 MiB) and the same analysis-size formula as `extractChannel` (`pipeline.js:221-224`:
`round(W·maxSide/max(W,H))`). The worker checks the **normalised** `cfg.maxSide` (`vision.worker.js:257-259`), the client
clamps the same way (`worker-client.js:372-375`). The `'qc'` request is checked with the larger `analyze` estimate
(conservative).

## Part 2 — morphometry / morphology formulas

Independent recomputation (`formcheck.mjs`): rotated ellipse, ring (fillHoles off), L-shape and rectangle, each at scale 1 and
scale 2 (maxSide downsampling), with `umPerPixel 0.5`. From the returned label image I recomputed area, eqDiameter, major/minor
axis (1/12 convention), aspect ratio, eccentricity, orientation, extent, centroid (pixel-centre rescale), circularity
(from the returned perimeter), areaUm2, majorAxisUm. **Max relative error over all fields and shapes: 0** (bit-identical).
Orientation of an ellipse drawn at 0.6 rad (34.38°) = 34.44°, positive from +x toward +y (y down) as documented.
`node --test tests/morphometry.test.mjs`: **18/18 pass** (1.6 s).

| Formula | docs | code | Match |
|---|---|---|---|
| Area = pixel count × f² (× s² for µm) | 07:12, 22:47 | `pipeline.js:495,516` | yes |
| Perimeter = arcLength of largest outer contour, RETR_EXTERNAL, CHAIN_APPROX_NONE, × f | 07:13, 22:43 | `:549`, `:496` | yes |
| Eq. diameter √(4A/π) × f | 07:14 | `:497` | yes |
| Circularity 4πA/P², null when P = 0 | 07:15, 22:44 | `:498` | yes |
| Moments: pixel-centre sums, +1/12 on the normalised c20, c02 | 07:29, 22:45 | `:485` | yes (see F1) |
| λ1,2 = (c20+c02)/2 ± √(((c20−c02)/2)² + c11²); λ2 ≥ 1/12 | 22:31-33 | `:486-487` | yes |
| Axes 4√λ1, 4√λ2 × f (D9); AR √(λ1/λ2); ecc √(1−λ2/λ1) | 07:16-18, 22:38 | `:500-503` | yes |
| Orientation ½ atan2(2μ11, μ20−μ02), (−90°, 90°] | 07:22,32, 22:46 | `:488,508` | yes |
| Solidity = A / pixel count of fillConvexPoly(convexHull(all outer-contour points)), clamp ≤ 1 (D10) | 07:19, 22:41 | `:549-559` | yes |
| Extent A/(w·h) | 07:20 | `:505` | yes |
| Centroid (c + ½)·f − ½; bbox [x0·f, y0·f, w·f, h·f]; integrated Σ I·f² | 22:47-49 | `:506-511` | yes |
| Ellipse SE r = 1 is the 3×3 cross | 22:90 (approx.) | `apicheck.mjs`: `[0,1,0,1,1,1,0,1,0]` | yes |
| DT: DIST_L2 mask 5 is a chamfer approximation | 22:23-27 (edited today by another agent) | `:392` | yes — my probe agrees: (1,1) 1.4000, (2,1) 2.1969, (5,5) 7.0000 vs exact 1.4142 / 2.2361 / 7.0711; DIST_MASK_PRECISE exact |

### Findings — Part 2 (all NON-BLOCKING, documentation precision)

**F1 (owner Euler / Scribe).** docs/22:45 writes `μ20 += 1/12`, but docs/22:31-33 now define μ as un-normalised and c = μ/μ00.
The code adds 1/12 to the **normalised** moment (`pipeline.js:485`: `sxx/A − cx² + 1/12`), i.e. `c20 += 1/12`
(≡ μ20 += μ00/12). docs/07:29 has the same ambiguity. Change the notation to c20/c02.

**F2 (owner Euler).** docs/07:12, 20, 21, 24 "Implementation" column is stale: area, extent, centroid and border flag are
not taken from `CC_STAT_*`, `cv.moments` or `centroids` but from the label pixel sums and bbox in `measure`
(`pipeline.js:476-481`); watershed labels have no CC stats.

**F3 (owner Euler).** The `small` flag is `A < 30` **analysis** pixels (`pipeline.js:69,513`); after downsampling this is 30·f²
original px, while `area` is reported in original px. docs/07:58-60 does not say so.

**F4 (owner Iris / Scribe).** docs/22:4 "kernel size ≈ 2⌈3σ⌉+1" holds for 8-bit input only. On 32F input (gaussianDivide
background `pipeline.js:290`, watershed smoothing of the distance map) OpenCV uses ≈ 8σ+1: measured support 41 px for σ = 5 on
a 32F impulse (`apicheck.mjs`). [U: 8U width not confirmed by the impulse probe because 8-bit rounding truncates tails;
measured support 27.] docs/22:20 gives the textbook top-hat `I − (I ∘ B)`; the implemented one (`pipeline.js:248-260`) uses
an octagon SE (D13), estimates the opening on a Gaussian σ2 copy (D18) and subtracts with saturation; add a one-line
"implemented" note with D13/D18.

**F5 (owner Euler).** Orientation is numerically arbitrary for near-isotropic objects (AR ≈ 1): the same ring gave 0.00° at
scale 1 and −45.00° at scale 2 (`formcheck.mjs`). Add "orientation is undefined when AR ≈ 1" to docs/07:22/32.

## Summary of severities

BLOCKING: none. NON-BLOCKING: N1 (false universal bound — wording required), N2, N3, N4 (L7 false positive), N5, N6 [H],
N7 (recommendation), F1–F5.
