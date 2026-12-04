# 05 — Segmentation theory and algorithms

**Sources:** Otsu 1979; Sauvola & Pietikäinen 2000; Suzuki & Abe 1985; Vincent & Soille 1991; Meyer 1994;
Meijering 2012 (review); Caicedo et al. 2019 (DSB 2018); OpenCV.js thresholding tutorial
https://docs.opencv.org/4.x/d7/dd0/tutorial_js_thresholding.html . Full references in 19.

Segmentation = assigning each pixel to foreground/background (**semantic**) or to a specific object
(**instance**). Classical methods dominate in this app because they are transparent, parameter-explicit, and
run in OpenCV.js without models.

## 1. Global threshold
`B(x) = 1 if I(x) > T else 0`. One parameter; fails with uneven illumination. Complexity O(N).

## 2. Otsu's method [E]
Choose T maximising between-class variance of the histogram `p_i`:
```
ω0(T)=Σ_{i≤T} p_i,  ω1=1−ω0,  μ0=Σ_{i≤T} i p_i/ω0,  μ1=Σ_{i>T} i p_i/ω1
σ_B²(T) = ω0 ω1 (μ0 − μ1)²      T* = argmax_T σ_B²(T)
```
Equivalent to minimising within-class variance. O(N + L·L) naïve, O(N + L) with cumulative sums.
Assumes a **bimodal** histogram; fails when foreground is a tiny fraction of pixels (sparse cells) or the
histogram is unimodal. OpenCV.js: `cv.threshold(src,dst,0,255,cv.THRESH_BINARY|cv.THRESH_OTSU)` returns T*.

## 3. Triangle method
Line from histogram peak to farthest non-zero end; T at max perpendicular distance. Good for **sparse**
foreground (skewed histograms). OpenCV.js: `cv.THRESH_TRIANGLE` (constant present in build) **[D]**.

## 4. Adaptive / local thresholding
`T(x) = mean_{W(x)} I − C` (or Gaussian-weighted mean). Handles uneven illumination; parameters: window
size W (should exceed object diameter) and offset C. Fails inside large uniform objects (hollow masks).
OpenCV.js: `cv.adaptiveThreshold(src,dst,255,cv.ADAPTIVE_THRESH_GAUSSIAN_C,cv.THRESH_BINARY,blockSize,C)`.
Sauvola's `T = m·(1 + k(s/R − 1))` adds local SD; implementable with `cv.integral` but not built in **[R]**.

## 5. Morphological post-processing
Opening `(A ⊖ B) ⊕ B` removes specks smaller than B; closing fills small holes and gaps; hole filling by
flood-filling background from the border. `cv.morphologyEx`, `cv.floodFill` (verified).

## 6. Connected components
Label 8- (or 4-) connected foreground regions; `cv.connectedComponentsWithStats(bin, labels, stats, centroids, 8, cv.CV_32S)`
returns area, bounding box, centroid per label in **O(N)**. Touching objects become **one** component — the
central weakness (06).

## 7. Contour-based
Suzuki–Abe border following (`cv.findContours`, `RETR_EXTERNAL`/`RETR_CCOMP`) gives polygon boundaries for
perimeter, convex hull, ellipse fitting. Perimeter on a pixel grid is biased (07).

## 8. Edge-based (Canny)
Gradient magnitude + non-maximum suppression + hysteresis. Good boundaries, but edges rarely close into
regions in microscopy, so it is not used by any segmentation pipeline or QC metric here (focus uses Laplacian variance and Tenengrad). Canny appears only in the **Edge Lab** (D22) as a teaching tool — "edges are clues, not understanding"; measured behaviour in [edge-lab-science.md](edge-lab-science.md) **[R]**.

## 9. Distance transform + watershed (marker-controlled)
Distance transform `D(x) = min_{y∈bg} ‖x − y‖` (`cv.distanceTransform(bin, dist, cv.DIST_L2, 5)`). Its
regional maxima approximate object centres. The app (pipeline 1.1.0) takes as markers the components of
`D_s ≥ α·max(D_s)` over the whole image, with a per-component rescue (decision D11), and floods the foreground mask
from those markers with an in-mask priority flood (Vincent–Soille; Meyer), with no background marker and no dam
lines (decision D12). OpenCV.js `cv.watershed(img8UC3, markers32S)` is **present in the build (verified)** and writes
boundaries as −1, but the app no longer calls it, because its background marker gave asymmetric partitions of
symmetric pairs. See docs/algorithm-decisions.md §4.3.
Failure modes: over-segmentation from noisy maxima (fix: smooth D, raise α, h-maxima), under-segmentation
when necks are wide.

## 10. Machine learning (for comparison; 21)
U-Net (Ronneberger 2015), StarDist (Schmidt 2018), Cellpose (Stringer 2021). Generally higher accuracy on
diverse data (Caicedo 2019), but need models (MB–tens of MB), a runtime (ONNX Runtime Web), validation and
licensing. **Not adopted** in the core pipeline — decision in 21 and `docs/algorithm-decisions.md`.

## Parameter sensitivity summary

| Method | Parameters | Most sensitive to | Typical failure |
|---|---|---|---|
| Global | T | Illumination | Corners lost |
| Otsu | — | Foreground fraction, unimodality | Sparse cells → T too low |
| Triangle | — | Peak shape | Dense images → T too high |
| Adaptive | W, C | W vs. object size | Hollow large objects |
| CC | connectivity | Touching objects | Merges |
| Watershed | marker α, smoothing | Noise, shape | Over/under-split |

## Implementation in the app
The Segmentation Laboratory implements **Global, Otsu, Triangle, Adaptive-mean, Adaptive-Gaussian** foreground
methods, followed by optional morphology, and **Connected-components** or **Distance-transform watershed** instance
methods — 5 × 2 = 10 comparable pipelines, all evaluated in the validation report.
