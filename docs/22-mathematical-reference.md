# 22 — Mathematical reference

## Filtering
* Gaussian: `G_σ(x,y) = (1/2πσ²) exp(−(x²+y²)/2σ²)`. With `ksize = Size(0, 0)` (every `GaussianBlur` call in
  `js/vision/pipeline.js`) OpenCV derives the kernel from σ and the **input depth**: ≈ `6σ+1` (rounded, odd) for 8-bit input,
  ≈ `8σ+1` for 32F input. Measured [measured, synthetic] (OpenCV.js 4.12.0, Node; `Size(0,0)` output compared bit-for-bit with
  explicit odd sizes on a random 256×64 image): 8U σ = 1/2/5 → identical to ksize 7/13/31 (smallest identical size; larger
  sizes can also match because 8-bit rounding zeroes the tails), 32F σ = 1/2/5 → identical only to ksize 9/17/41. In the
  pipeline the 32F case applies to the gaussianDivide background (σ = radius) and the watershed smoothing of the distance map;
  every other Gaussian runs on 8-bit data.
* Laplacian: `∇²I = ∂²I/∂x² + ∂²I/∂y²`; 3×3 kernel `[[0,1,0],[1,−4,1],[0,1,0]]`.
* Bilateral: `I'(p) = (1/W) Σ_q G_σs(‖p−q‖) G_σr(|I_p − I_q|) I_q`.

## Edge detection: Gaussian blur + Canny (Edge Lab, `edgeDetect`, D22)

**Version note (doc-fix pass).** [D] The OpenCV reference pages in the Sources line below (4.13.0 tree, opened 2026-12-04) describe the Canny and GaussianBlur behaviour used here, including the hysteresis between the low and high thresholds (docs/19b entry D12 records the 4.x alias). [measured, synthetic] The vendored 4.12.0 build was measured directly: `tests/edges.test.mjs` asserts `opencv` = 4.12.0 and `pipelineVersion` = 1.2.0 (line 186), and its tests check edge counts, threshold monotonicity and blur behaviour on synthetic images (lines 86 to 167). The numbers in this section come from that build.
Sources: [D] OpenCV 4.13.0 reference, `cv::Canny` (https://docs.opencv.org/4.13.0/dd/d1a/group__imgproc__feature.html) and
`cv::GaussianBlur` / `cv::getGaussianKernel` / `cv::Sobel` (https://docs.opencv.org/4.13.0/d4/d86/group__imgproc__filter.html),
both opened 2026-12-04; [E] Gonzalez & Woods [47] (textbook treatment of gradient operators and the Canny detector).
[E] Canny J. A computational approach to edge detection. IEEE Trans Pattern Anal Mach Intell. 1986;PAMI-8(6):679–698. DOI 10.1109/TPAMI.1986.4767851 — <https://doi.org/10.1109/TPAMI.1986.4767851> (docs/19 [51]; Crossref and IEEE Xplore checked 2026-12-04; abstract read, paper body not read). The OpenCV tutorial [D] (docs/19b D12) cites the same paper. Pipeline: `I (RGBA) → Y = 0.299R + 0.587G + 0.114B → [INTER_AREA
downscale to maxSide] → G_σ * Y → Canny(low, high, aperture 3, L1|L2)`. All numbers below are [measured, synthetic] in OpenCV.js
4.12.0 unless marked otherwise (`node --test tests/edges.test.mjs`, docs/13 "Edge Lab").

1. **Gaussian smoothing.** `S = G_σ * Y`, with the separable kernel `G_i = α·exp(−(i − (k−1)/2)² / 2σ²)`, `i = 0…k−1`, α
   normalising `Σ G_i = 1` [D]. The Edge Lab passes an explicit odd `k = blurKsize` (1–31). For `blurSigma = 0` the docs say
   OpenCV derives `σ = 0.3·((k − 1)/2 − 1) + 0.8` [D] (k = 3 → 0.8, k = 5 → 1.1, k = 7 → 1.4, k = 9 → 1.7). **This build does
   not use that formula for small kernels.** Measured [measured, OpenCV.js 4.12.0, Node v22.23.5; impulse response of
   `GaussianBlur(Size(k,1), 0, 0)` on a 32F row, and 8U comparison on a 256² pseudo-random image; script
   `node --test tests/opencv-api.test.mjs`, test "GaussianBlur σ = 0 uses fixed kernel tables"]:

   | k | σ = 0 kernel actually used (32F) | formula kernel (σ from k) | 8-bit result, σ = 0 vs explicit formula σ |
   |---|---|---|---|
   | 3 | `[1, 2, 1]/4` = 0.25 0.5 0.25 | 0.239 0.522 0.239 (σ 0.8) | max \|Δ\| 6 grey levels, 83.7 % of pixels differ |
   | 5 | `[1, 4, 6, 4, 1]/16` | 0.0708 0.2445 0.3695 … (σ 1.1) | max \|Δ\| 4, 60.0 % differ |
   | 7 | `[2, 7, 14, 18, 14, 7, 2]/64` | 0.0290 0.1038 0.2232 0.2880 … (σ 1.4) | max \|Δ\| 3, 49.4 % differ |
   | 9 | `[4, 13, 30, 51, 60, 51, 30, 13, 4]/256` (32F) | max \|Δw\| 0.002 (σ 1.7) | **identical** (0 pixels differ) |
   | 11 | formula (max \|Δw\| 5·10⁻⁹, σ 2.0) | — | — |

   So for the Edge Lab default (k = 5, σ = 0) the blur is the **binomial** `[1,4,6,4,1]/16` filter (σ_eff = 1.0, the binomial
   variance n/4 with n = 4) rather than a σ = 1.1 Gaussian. The difference is small (≤ 4 grey levels on pure noise) but real, and
   it is why `blurSigma = 0` and an explicit σ do not give identical results for k ≤ 7. [U] Why k = 9 is a table in 32F but matches
   the formula in 8U was not investigated. A 1×1 kernel is the identity (measured bit-exact for σ = 0, 3, 10), so `blurKsize 1`
   means "no blur". Smoothing lowers noise variance before differentiation (measured: noisy discs, noise SD ≈ 20, 5554 edge
   pixels at k = 1 → 592 at k = 5) but also lowers and widens the gradient of real steps and can merge nearby edges.
   `docs/edge-lab-science.md` §1.4 discloses the same deviation.
2. **Gradient (Sobel, 3×3).** `Gx = K_x * S`, `Gy = K_y * S` with `K_x = [[−1,0,1],[−2,0,2],[−1,0,1]]`, `K_y = K_xᵀ` [D]; the
   Sobel kernel is itself a smoothing (1-2-1) × difference filter [D]. Scale [derived]: an ideal step of height h gives
   `|Gx| = (1+2+1)·h = 4h` at the pixels beside it, i.e. up to 1020 for a 0→255 step. That is why the thresholds range 0–500 and
   are in **Sobel-response units, not grey levels**.
3. **Magnitude.** `L2gradient = false` (default): `M = |Gx| + |Gy|`; `true`: `M = √(Gx² + Gy²)` [D]. Since
   `M_L2 ≤ M_L1 ≤ √2·M_L2` [derived], the same thresholds are slightly stricter with L2 on diagonal edges and identical on
   axis-aligned ones. Measured: a 30×30 square gives the same 116-px ring with both; a noisy disc gives 216 vs 216 pixels with
   10 placed differently.
4. **Non-maximum suppression.** Direction `θ = atan2(Gy, Gx)` is quantised to 0°, 45°, 90° or 135°. A pixel survives only if
   `M` is not smaller than its two neighbours along θ, which thins ridges to about 1 px [E, 47]. Measured consequence: the ring of
   the square lies on the lower-coordinate pixel of each step pair (x = 29 outside / x = 59 inside for a square spanning x 30–59),
   i.e. a ½-px offset. [H] It comes from asymmetric tie-breaking (strict > on one side, ≥ on the other) between the two equal
   responses at an ideal step; this was not verified in the OpenCV source.
5. **Hysteresis (double threshold).** `low ≤ high` after normalisation. Strong pixels: `M` above `high`; candidates: `M` above `low`. The
   output is every candidate pixel connected (8-neighbourhood, through candidates) to a strong pixel. The docs [D] state that the
   smaller threshold links and the larger seeds, and measured `Canny(…, 150, 50)` ≡ `Canny(…, 50, 150)`. Strictness [measured]:
   a constant image yields 0 edges even with low = high = 0, so a pixel with `M = 0` is never a candidate. [U] Equality handling
   at `M = low` or `M = high` exactly was not probed.
6. **Monotonicity** [derived, tested]. Raising `high` shrinks the seed set and raising `low` shrinks the candidate set. The
   result (candidate components that contain a seed) can therefore only lose pixels, so the edge count is non-increasing in both
   thresholds. Tested on a synthetic graded-contrast image for L1 and L2 (e.g. low 20: high 20 → 500 gives 5142 → 438 pixels).
7. **Downscaling first.** INTER_AREA averages each source block (anti-aliasing) before the blur, so kernel size and thresholds act
   on the downscaled image. In input pixels this is **equivalent to blurring the original with σ × scale** and then downscaling
   (`scale` = input px per edge-map px, reported with every run). Measured [measured, synthetic, Node v22.23.5; 1024×768 discs,
   maxSide 512 → scale 2, default k 5 / σ 0, reference = GaussianBlur(original, σ_ref·2) → INTER_AREA → Canny 50/150]: 99.55–99.76 %
   pixel-identical and ≥ 99.9 % of pipeline edge pixels within 1 px of the reference, for noise SD 5 and 40 and σ_ref = 1.0 (the
   binomial k-5 table, item 1) or 1.1. So "blur 5" on a 4032-px photo analysed at 2048 px means σ ≈ 2 input px, not 1. The
   reverse order (blur, then downscale) gives different edges on noisy images (Lumen, docs/reviews/lumen-edge-lab.md: 5× more edge
   pixels at noise SD 40, scale 2). The order is pinned by the unit test "NB7: order pinned" in `tests/edges.test.mjs` (bit-exact
   equality with resize → blur → Canny, and a difference from blur → resize). Edge counts and `edgeFraction = #edge / (w·h)` are
   only comparable between runs with the same `maxSide` (hence `scale`), blur and thresholds.
8. **Threshold range.** The sliders allow 0–500 (`EDGE_SCHEMA`), but with L1 and aperture 3 a 0 → 255 step reaches |Gx| = 1020 and
   a diagonal step up to |Gx| + |Gy| = 2040 [derived, item 2]. **Edges stronger than 500 always remain**, whatever `high` is.
   This is acceptable for teaching; it is stated here and should be stated next to the slider range.
9. **σ truncated by small kernels (`blurSigma`, API only; the UI sends 0).** σ is not clamped, but a k×k kernel only holds
   ±(k−1)/2 px. When (k−1)/2 < 1.5σ, `normalizeEdgeOptions` adds a note: the kernel is a truncated Gaussian that behaves more
   like a k×k box (measured: k 3, σ 10 → weights within 0.002 of 1/3 each, test "NB8"), and it suggests k ≥ 2⌈3σ⌉+1. With
   k = 1 the σ is ignored (identity) and a note says so.

**Interpretation.** An edge pixel marks a local intensity gradient above a threshold: a clue, not an object boundary. Illumination,
focus, noise, staining and blur all change `M`, and `edgeFraction` is a property of the image plus the parameters, not of the
biology ("Edges are clues, not understanding", masterclass slide 6).

## Histograms
* Equalisation `T(k) = round((L−1) Σ_{j≤k} p_j)`.
* CLAHE clip: excess above `β = clip · (tile pixels / L)` redistributed uniformly.

## Thresholds
* Otsu `σ_B²(T) = ω0(T) ω1(T) [μ0(T) − μ1(T)]²`.
* Adaptive `T(x) = Σ w(u) I(x+u) − C` over window W.
* Sauvola `T = m [1 + k (s/R − 1)]`, R = 128.

## Morphology (set A, structuring element B)
* Erosion `A ⊖ B = {z | B_z ⊆ A}`; dilation `A ⊕ B = {z | (B̂)_z ∩ A ≠ ∅}`.
* Opening `A ∘ B = (A ⊖ B) ⊕ B`; closing `A • B = (A ⊕ B) ⊖ B`.
* White top-hat `I − (I ∘ B)`.
  **Implemented** (preprocessing, `tophatOctagon` in `js/vision/pipeline.js`): `T = max(0, I − (G_2 * I) ∘ B_oct(r))`, i.e. three
  deviations from the textbook form: (i) B is an **octagon** of radius r built from r alternating 3×3 cross / 3×3 square
  erosions followed by the mirrored dilations, O(N·r) instead of O(N·r²) for an exact disc (D13; area change vs the exact
  ellipse mean 0.11 %, p95 0.45 % [measured, synthetic, Lumen]); (ii) the opening is estimated on a **Gaussian σ = 2 copy**
  `G_2 * I` and subtracted from the unsmoothed I (D18; keeps a background estimate on noisy, zero-clipped images, K11);
  (iii) the subtraction saturates at 0 (8-bit `cv.subtract`). The M9 QC top-hat (D17) uses no σ2 smoothing and a
  'regular' octagon (≈ round(r(√2−1)) square steps spread among crosses), closer to a disc on the diagonals.

## Distance transform
`D(p) = min_{q ∈ background} ‖p − q‖₂`. The pipeline calls `cv.distanceTransform(bin, dist, DIST_L2, 5)`
(`js/vision/pipeline.js`): mask 5 is a 5×5 **chamfer approximation** of this Euclidean distance (Borgefors 1986), not the exact
value; `DIST_MASK_PRECISE` gives the exact Euclidean distance. Measured [measured, synthetic] (single background pixel at the centre
of a 101×101 image, OpenCV.js 4.12.0, Node): at offset (10, 10) mask 5 gives 13.9999 vs exact 14.1421, at (7, 2) 7.3938 vs 7.2801;
max absolute error over the image (distances up to ≈ 71 px) **0.979 px** for mask 5, 0 for `DIST_MASK_PRECISE`.

## Moments
`m_pq = Σ x^p y^q I(x,y)`; centroid `(x̄,ȳ) = (m10/m00, m01/m00)`; central `μ_pq = Σ (x−x̄)^p (y−ȳ)^q I`.
General (intensity-weighted) definition; for shape descriptors I = 1 inside the label (binary mask, see "Implemented definitions").
Normalised covariance `C = [[c20, c11],[c11, c02]]` with `c20 = μ20/μ00`, `c11 = μ11/μ00`, `c02 = μ02/μ00`;
eigenvalues `λ1,2 = (c20+c02)/2 ± √(((c20−c02)/2)² + c11²)`, λ1 ≥ λ2. (The symbols a, b are reserved for the moment-ellipse
semi-axes `a = 2√λ1`, `b = 2√λ2`, as in docs/07 §"Moment ellipse".)

## Shape descriptors
Equivalent diameter `√(4A/π)`; circularity `4πA/P²`; solidity `A/A_hull`; extent `A/(w h)`;
aspect ratio `√(λ1/λ2)`; eccentricity `√(1 − λ2/λ1)`; major/minor axis `4√λ1`, `4√λ2` (D9).

Implemented definitions (js/vision/pipeline.js):
* `A` = pixel count of the label; `A_hull` = pixel count of the convex hull of the outer contour, rasterised with
  `fillConvexPoly` (D10). Both are pixel counts, so solidity ≤ 1 and holes lower it.
* `P` = `arcLength` of the **outer** 8-connected contour through boundary-pixel centres (`RETR_EXTERNAL`,
  `CHAIN_APPROX_NONE`). Holes add nothing. P = 0 for a 1-px object, and then circularity = `null`.
* Moments: binary pixel-centre sums; the unit-square pixel extent adds `1/12` to the **normalised** moments,
  `c20 = μ20/μ00 + 1/12`, `c02 = μ02/μ00 + 1/12`, `c11 = μ11/μ00` (equivalently μ20 += μ00/12; code: `sxx/A − x̄² + 1/12`).
  Hence λ2 ≥ 1/12. Orientation `θ = ½ atan2(2c11, c20 − c02)` (the 1/12 terms cancel in the difference) in degrees, in
  (−90°, 90°], measured from +x toward +y with y down; numerically arbitrary when aspect ratio ≈ 1.
* Units: with s = µm/px and analysis-to-original scale f, areas × (f·s)², lengths × f·s, centroid
  `(c + ½)·f − ½` (pixel-centre convention), bbox `[x0·f, y0·f, w·f, h·f]` (pixel-edge convention).
  Integrated intensity = Σ I × f² (INTER_AREA keeps the block mean).

## Morphometry: measured grid biases
All values were measured on **synthetic** shapes [measured, synthetic] with the vendored OpenCV.js 4.12.0 in Node,
config: no background, no denoise, global threshold, no morphology, minArea 0, `cc`. They are pinned in
`tests/morphometry.test.mjs`. "Gauss disc" means pixel (x, y) is inside iff (x−cx)² + (y−cy)² ≤ r². Such discs are identical
to `cv.circle` output for integer centres.

**Discs** (integer centre, then centre at +½ px)

| r | A/πr² | P/2πr | circularity | circ. (½-px centre) | solidity (D10) |
|---|---|---|---|---|---|
| 3 | 1.026 | 1.025 | 0.977 | 1.290 | 0.829 |
| 5 | 1.031 | 1.0495 | 0.936 | **1.025** | 0.910 |
| 8 | 0.980 | 1.040 | 0.906 | **1.020** | — |
| 10 | 1.009 | 1.0495 | 0.916 | 0.961 | 0.941 |
| 20 | 1.000 | 1.0495 | 0.908 | 0.937 | 0.969 |
| 40–50 | 1.000 | 1.0495 | 0.907–0.908 | 0.919 (r=40) | 0.988 (r=50) |

**Axis-aligned squares** n×n (true circularity π/4 = 0.785; P = 4(n−1) exactly)

| n | 5 | 10 | 20 | 50 | 100 |
|---|---|---|---|---|---|
| circularity | 1.227 | 0.970 | 0.870 | 0.818 | 0.801 |

A 40-px square rotated by 0°/15°/30°/45° gives P/160 − 1 = 0 / +5.4 % / +5.7 % / −1.0 % and circularity 0.825/0.714/0.714/0.814.
The alternative `4π·A_polygon/P²` is exact for squares (0.785 at every n) but low for discs (0.763 at r = 5, 0.891 at r = 50).
Neither form is unbiased. We keep the pixel-area form, which is also the CellProfiler-style one, and document its bias [R].

**Ellipse** `cv.ellipse` axes 60×30 (effective rendered semi-axes ≈ 60.5×30.5 → AR 1.984, e 0.8645; D9 majorAxis 121.15, minorAxis 60.92 at 30°):
AR 1.977–1.989, e 0.863–0.864, orientation within 0.08° of the drawing angle at 0°, 30°, 45°, 60°, 89°, 90°, 120° (→ −60°),
−30°, 135° (→ −45°). Centroid error ≤ 0.04 px. A 26-px line gives AR = 26 exactly (1/12 term).

**Holes / thin shapes** (solidity: before D10 polygon/polygon → after D10 pixel/hull-raster)
ring R=30, r=15 with fillHoles off: 0.980 → 0.734 (continuum 0.75). Area 2112 (filled 2821), P/2πR = 1.0495 in both
cases, circularity 0.678 (filled 0.906). 1-px-wide L (A = 51): 0.0016 → 0.145. 6-px-wide L (A = 276): 0.531 → 0.592 (continuum ≈ 0.58).

**Downsampling** (Gauss disc r = 40, intensity 200, 600×400; threshold 99 so the masks are comparable)

| maxSide | scale | area (full 5025) | perimeter (full 263.8) | circularity (full 0.908) | integrated intensity / full |
|---|---|---|---|---|---|
| 300 | 2 | 5088 | 259.3 | 0.951 | 0.995 |
| 200 | 3 | 5049 | 256.8 | 0.962 | 0.983 |
| 150 | 4 | 5056 | 252.5 | 0.997 | 0.980 |

Centroid error ≤ 0.27 px. bbox is quantised to multiples of the scale. Non-square downsampling uses a single scale:
3001×1001 → 2048×683 gives x-scale 1.46533 and y-scale 1.46559 (0.02 %, negligible).

**Morphology operations** (ellipse SE, `getStructuringElement(MORPH_ELLIPSE, 2r+1)`; the r = 1 SE is the 3×3 cross)
* Opening with radius r removes bars ≤ 2r px wide and keeps bars 2r+1 px wide (r = 1, 2, 3). It removes 1-px specks and
  keeps an r = 8 disc (197 → ≥ 195 px).
* Closing with radius 2 bridges gaps ≤ 4 px but not 5.
* Hole filling uses a 4-connected flood fill from a padded border, which is the consistent dual of 8-connected
  foreground. It also fills background enclosed by a cluster of touching objects [R].
* minArea runs per component before watershed and per instance after it. An instance below minArea is deleted, not merged.
  Measured (pipeline 1.1.0): mask 1508 px split 1265/243, minArea 244 → 243 px unlabelled. removeBorder runs once, per instance.

**Consequences [R].** Compare circularity and solidity only between objects of similar size and at the same analysis
scale. Treat circularity > 1 as a digitisation artefact below about 200 px². Shape thresholds such as "round" must be
calibrated on discs of the expected size. Area is accurate to ±2 % only from r ≥ 10 px.

## Validation
Dice `2|P∩G|/(|P|+|G|)`; IoU `|P∩G|/|P∪G|`; `Dice = 2J/(1+J)`; precision `TP/(TP+FP)`; recall `TP/(TP+FN)`;
F1 `2PR/(P+R)`; DSB AP(τ) `TP/(TP+FP+FN)`, score = mean over τ ∈ {0.50,…,0.95}.
Uniqueness: if IoU(g,p) > 0.5 and IoU(g,p') > 0.5 then |p∩p'| > 0 — impossible for disjoint p, p' ⇒ unique matching.

## Statistics
Mean `x̄`, sample SD `s = √(Σ(x−x̄)²/(n−1))`, SEM `s/√n`; CI `x̄ ± t_{1−α/2,n−1} s/√n`.
Welch `t = (x̄1−x̄2)/√(s1²/n1 + s2²/n2)`, df (Welch–Satterthwaite) `(s1²/n1+s2²/n2)² / [(s1²/n1)²/(n1−1) + (s2²/n2)²/(n2−1)]`.
Cohen's d `(x̄1−x̄2)/s_p`, `s_p = √(((n1−1)s1²+(n2−1)s2²)/(n1+n2−2))`; Hedges' g `d·(1 − 3/(4(n1+n2)−9))`.
Mann–Whitney `U1 = R1 − n1(n1+1)/2`, R1 = sum of the mid-ranks of sample 1 in the pooled sample (N = n1+n2); two-sided
`p = P(|U − n1n2/2| ≥ |U_obs − n1n2/2|)`.
* **Exact** when `C(N, n1) ≤ 200 000` (`MW_EXACT_MAX_SPLITS`): full enumeration of all `C(N, n1)` assignments of the observed
  mid-ranks to sample 1 (permutation distribution conditional on the ties). Without ties the smallest attainable p is
  `2/C(N, n1)` (0.1 at 3 vs 3).
* Otherwise **normal approximation with tie correction**, no continuity correction:
  `z = (U − n1n2/2)/√Var(U)`, `Var(U) = (n1n2/12)·[(N+1) − Σ_k (t_k³ − t_k)/(N(N−1))]`, t_k = size of the k-th tie group;
  `p = 2Φ(−|z|)`. Without ties this reduces to `n1n2(N+1)/12`.
Holm (step-down): sort the m finite p-values ascending `p_(1) ≤ … ≤ p_(m)`; adjusted
`p̃_(i) = max_{j ≤ i} min(1, (m − j + 1)·p_(j))`, returned in input order (non-finite p stay NaN and are not counted in m).
Rejecting where `p̃_(i) ≤ α` is equivalent to the rule "reject while `p_(i) ≤ α/(m−i+1)`".
Two-group comparison interval (`compareGroups`, unit = biological replicate): `Δ = x̄_A − x̄_B` of the replicate summaries,
`Δ ± t_{0.975, ν}·√(s_A²/n_A + s_B²/n_B)` with ν = the Welch–Satterthwaite df above (non-integer ν allowed).
Percentile bootstrap (`bootstrapCI`): draw B resamples of size n with replacement using the seeded PRNG mulberry32(seed),
compute the statistic on each, and report the type-7 (linear-interpolation) quantiles at 0.025 and 0.975 of the B values.
Defaults B = 2000, statistic = median, seed = 1; deterministic for a given seed. With n = 3 the interval equals [min, max]
for practically every sample (P(resample all equal to the minimum) = 1/27 > 0.025), so it is not a 95 % interval.
Freedman–Diaconis bin width `2·IQR·n^(−1/3)`. Robust σ `1.4826·MAD`.
Clark–Evans `R = r̄_obs / (0.5/√ρ)`.
