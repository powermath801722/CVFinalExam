# 07 — Cellular morphometry and feature extraction

**Sources:** Gonzalez & Woods ch. 11; Hu 1962 (moments); OpenCV contour features
https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html and properties
https://docs.opencv.org/4.x/da/dc1/tutorial_js_contour_properties.html ; CellProfiler MeasureObjectSizeShape documentation
https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html ; Carpenter et al. 2006.

## Definitions (per object, units px or µm with calibration s µm/px)

| Feature | Definition | Range | Implementation |
|---|---|---|---|
| Area A | pixel count of label (×s²) | > 0 | `stats[CC_STAT_AREA]` or count of label |
| Perimeter P | length of outer contour polygon (×s) | > 0 | `cv.arcLength(contour, true)` |
| Equivalent diameter | `√(4A/π)` | > 0 | derived |
| Circularity (form factor) | `4πA / P²` | (0, 1] ideally; >1 possible for tiny objects due to perimeter underestimation | derived |
| Aspect ratio | major / minor axis from second moments | ≥ 1 | moments |
| Eccentricity | `√(1 − (b/a)²)` from moment ellipse | [0, 1) | moments |
| Solidity | `A / area(convex hull)` | (0, 1] | `cv.convexHull` + `cv.contourArea` |
| Extent | `A / (w·h)` of bounding box | (0, 1] | `CC_STAT_WIDTH/HEIGHT` |
| Centroid | `(m10/m00, m01/m00)` | — | `cv.moments` or `centroids` |
| Orientation | `½ atan2(2μ11, μ20 − μ02)` | (−90°, 90°] | moments |
| Mean / integrated intensity | mean / sum of original channel within label | — | on **unprocessed** analysis channel |
| Touches border | bbox touches image edge | bool | stats; excluded from size statistics by default |

### Moment ellipse
Central moments `μpq`; normalised covariance `[μ20 μ11; μ11 μ02]/μ00`. Eigenvalues λ1 ≥ λ2 give semi-axes
`a = 2√λ1`, `b = 2√λ2` (an ellipse with the same second moments). Aspect ratio `a/b`, eccentricity `√(1 − λ2/λ1)`.

## Known biases [E]
* **Perimeter on a grid:** polygon perimeter of a digitised disc overestimates (staircase) or underestimates
  (chain approximation) the true perimeter; with `CHAIN_APPROX_NONE` a digital circle's 8-connected boundary length
  is biased. Circularity of small objects (< ~50 px²) is therefore unreliable; the app flags objects below a
  minimum area. Tests in `tests/morphometry` measure the bias on rendered discs of known radius.
* **Area of a digitised disc** converges to πr² quickly (error < 1% for r ≥ 10 px in our tests).
* **Border objects** are truncated — their size is biased low.

## Spatial features
* Object density = count / analysed area (per px² or mm²).
* Nearest-neighbour distance (centroid to centroid), Clark–Evans ratio `R = mean(NND) / (0.5/√ρ)` (R≈1 random,
  <1 clustered, >1 dispersed) — edge effects bias R; reported as descriptive only **[R]**.

## Interpretation limits
Morphology is a **description of a mask**, not a biological identity. "Low circularity" may be a segmentation
error, a mitotic figure, a dying cell or an imaging artifact. The app never labels objects with biological
states.
