# 07 — Cellular morphometry and feature extraction

**Sources:** Gonzalez & Woods ch. 11; Hu 1962 (moments); OpenCV contour features
https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html and properties
https://docs.opencv.org/4.x/da/dc1/tutorial_js_contour_properties.html ; CellProfiler MeasureObjectSizeShape documentation
https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html ; Carpenter et al. 2006.

## Definitions (per object, units px or µm with calibration s µm/px)

Implementation (js/vision/pipeline.js `measure`, pipeline 1.1.0): one raster pass over the final label image accumulates,
per label, the pixel count, Σx, Σy, Σx², Σy², Σxy, Σintensity and the bbox. Contours are used only for the perimeter and
the convex hull. No `CC_STAT_*` and no `cv.moments` are used. f = analysis-to-original scale (`result.scale`). Because of f,
the `small` threshold and all morphology parameters are in **analysis** pixels, while reported areas and lengths are in
original pixels.

| Feature | Definition | Range | Implementation |
|---|---|---|---|
| Area A | pixel count of label (×f²·s²) | > 0 | one raster pass over the final label image: count of pixels with that id |
| Perimeter P | length of the **outer** contour polygon through boundary-pixel centres, 8-connected (×f·s); holes add nothing | ≥ 0 (0 for a 1-px object) | label copied into a zero-padded bbox mask; `cv.findContours(RETR_EXTERNAL, CHAIN_APPROX_NONE)`; largest contour by polygon area; `cv.arcLength(contour, true)` |
| Equivalent diameter | `√(4A/π)` | > 0 | derived from the pixel count |
| Circularity (form factor) | `4πA / P²` (A = pixel count, P as above) | ideally (0, 1]; measured > 1 up to ≈ 200 px²; `null` when P = 0 | derived |
| Aspect ratio | major / minor axis from second moments, `√(λ1/λ2)` | ≥ 1 | pixel sums Σx, Σy, Σx², Σy², Σxy (+ 1/12); no `cv.moments` |
| Major / minor axis | `4√λ1`, `4√λ2` (full lengths of the moment ellipse, ×f·s) — D9 | > 0 | same pixel sums (+ 1/12) |
| Eccentricity | `√(1 − (b/a)²)` from moment ellipse | [0, 1) | same pixel sums (+ 1/12) |
| Solidity | `A / (pixels of the rasterised convex hull)`, both pixel counts, clamped ≤ 1 — D10 | (0, 1] | `cv.convexHull` of the perimeter contour → `cv.fillConvexPoly` into the bbox mask → pixel count |
| Extent | `A / (w·h)` of bounding box | (0, 1] | bbox = min/max x, y of the label's pixels (same raster pass); w = x1 − x0 + 1 |
| Centroid | `(m10/m00, m01/m00)` of the pixel set | — | `Σx/A, Σy/A` from the raster pass; reported as `(c + ½)·f − ½` in original pixels |
| Orientation | `½ atan2(2μ11, μ20 − μ02)` | (−90°, 90°]; **undefined when AR ≈ 1** (see below) | same pixel sums; −90 mapped to 90 |
| Mean / integrated intensity | mean / sum of the analysis channel within the label; integrated × f² | — | on the **unprocessed** analysis channel (selected channel, downsampled, not inverted or corrected), same raster pass |
| Touches border | bbox touches image edge | bool | from the bbox; **not** excluded by default — the Morphometry view has an opt-in "exclude border-touching and small objects" checkbox; `removeBorder` drops them at segmentation |
| Small | fewer than **30 analysis pixels** (`SMALL_AREA_PX`, counted *before* × f² scaling) | bool | flag only; shape descriptors of these objects are unreliable |

### Moment ellipse
Central moments `μpq`; normalised covariance `[μ20 μ11; μ11 μ02]/μ00`. Eigenvalues λ1 ≥ λ2 give semi-axes
`a = 2√λ1`, `b = 2√λ2` (an ellipse with the same second moments). Aspect ratio `a/b`, eccentricity `√(1 − λ2/λ1)`.
**Pixel convention (implemented):** moments are sums over pixel centres plus `1/12` on μ20 and μ02 (each pixel is a unit
square, variance 1/12 per axis). A 1-px object therefore has AR 1 and eccentricity 0 instead of being undefined, and a
26-px straight line has AR exactly 26. Tools that leave out the 1/12 term report larger AR for very thin objects
[U: CellProfiler/scikit-image convention not re-verified this session]. Orientation is in degrees, in (−90°, 90°],
measured from +x toward +y with y pointing down (image coordinates).
**Orientation is arbitrary for near-isotropic objects.** When λ1 ≈ λ2 (AR ≈ 1), `atan2(2μ11, μ20 − μ02)` takes two
near-zero arguments, and grid noise sets the angle. Measured [measured, synthetic; Iris preflight review]: the same ring gave
orientation 0° at scale 1 and −45° at scale 2. Integer-centred digital discs give exactly 0° only because μ11 = 0 and
μ20 = μ02 by symmetry. **Ignore orientation when AR < ~1.1** [R: engineering threshold, not derived; exclude these objects
from orientation histograms or statistics, or report them separately].

## Known biases

> **[measured, synthetic]** Every number in this section was measured on **synthetic** rendered shapes by Euler's probes and is pinned in
> `tests/morphometry.test.mjs` (OpenCV.js 4.12.0, Node). Derivations and further tables are in docs/22 §"Morphometry: measured grid biases".

* **Circularity is comparable only between objects of similar size.** Integer-centred digital discs give 0.936 (r = 5),
  0.916 (r = 10), 0.908 (r ≥ 20), not 1. Discs centred on a half pixel give **1.025 (r = 5, A ≈ 80 px)** and 1.020
  (r = 8, A ≈ 208 px), so circularity **can exceed 1 below about 200 px²** even for objects not flagged `small`.
  Axis-aligned squares (true π/4 = 0.785) give 0.970 (10 px), 0.870 (20 px), 0.818 (50 px), 0.801 (100 px), so a
  10-px square ranks *rounder* than an r = 5 disc. A 40-px square rotated by 0°/15°/30°/45° gives 0.825/0.714/0.714/0.814.
  Cause: the area counts whole pixels (edge-based), while the perimeter runs through pixel centres.
* **Solidity of convex digital discs is below 1 and depends on size** (pixel / hull-raster, D10): 0.829 (r = 3), 0.910 (r = 5),
  0.941 (r = 10), 0.969 (r = 20), 0.988 (r = 50). Squares give exactly 1. Holed objects (fillHoles off) and thin shapes
  now report pixel-consistent values: ring 30/15 ≈ 0.734 (continuum 0.75), 1-px L ≈ 0.145, 6-px L ≈ 0.592.
* **Downsampling (maxSide):** areas, lengths and centroids are rescaled to original pixels correctly. Shape is still
  re-digitised: for an r = 40 disc analysed at ×2/×3/×4, area is within +1.3 %, perimeter drops by up to −4.3 %,
  circularity rises from 0.908 to 0.951/0.962/0.997, bbox is quantised to multiples of the scale (±scale px), and
  integrated intensity is up to −2.0 % lower (partial-volume edge pixels). Compare shape descriptors only between
  analyses run at the same scale.
* **minArea runs twice:** once per connected component before watershed, then per watershed instance. An instance
  smaller than minArea is **deleted, not merged** into its neighbour. Measured (pipeline 1.1.0, D11/D12 watershed): two touching discs (mask 1508 px) split 1265/243 px;
  minArea 244 → 1 object and 243 mask pixels left unlabelled. removeBorder runs once, per instance.
* **Perimeter on a grid** [R: general digital-geometry result; magnitudes below are measured, synthetic]**:** polygon perimeter of a digitised disc overestimates (staircase) or underestimates
  (chain approximation) the true perimeter; with `CHAIN_APPROX_NONE` a digital circle's 8-connected boundary length
  is biased. Circularity is therefore size-dependent and should be **compared only between objects of similar size**:
  it is grid-dominated below about 200 px², where values above 1 were measured, and it stays biased above that
  (≈ 0.91 for large discs, 0.80–0.97 for squares). The `small` flag (< 30 analysis px, `SMALL_AREA_PX`) marks only the
  objects too small for any shape descriptor. It does **not** mark the larger range where circularity can still
  exceed 1. Tests in `tests/morphometry.test.mjs` measure the bias on rendered discs of known radius.
* **Area of a digitised disc** converges to πr² quickly (error < 1% for r ≥ 10 px in our tests; r = 8 gives −2.0 %,
  so a ±2 % tolerance only holds for r ≥ 10). Measured perimeter bias on integer-centred discs
  (`CHAIN_APPROX_NONE`): +4.95 % at r = 5, 10, 20 and 50 (the radii tested), +4.0 % at r = 8, +2.5 % at r = 3. Half-pixel-centred
  discs give −0.3 % to +4.3 % (r = 5–40). The bias depends on radius and grid position, so +4.95 % is not a constant.
* **Border objects** are truncated — their size is biased low.

## Spatial features
* Object density = count / analysed area (per px² or mm²).
* Nearest-neighbour distance (centroid to centroid), Clark–Evans ratio `R = mean(NND) / (0.5/√ρ)` (R≈1 random,
  <1 clustered, >1 dispersed) — edge effects bias R; reported as descriptive only **[R]**.

## Interpretation limits
Morphology is a **description of a mask**, not a biological identity. "Low circularity" may be a segmentation
error, a mitotic figure, a dying cell or an imaging artifact. The app never labels objects with biological
states.
