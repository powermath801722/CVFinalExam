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
