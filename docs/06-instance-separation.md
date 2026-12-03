# 06 — Touching cells and instance separation

**Sources:** Malpica et al. 1997 (Cytometry); Vincent & Soille 1991; Meyer 1994; Borgefors 1986; Schmidt et al. 2018
(StarDist); Caicedo et al. 2019; OpenCV.js watershed tutorial https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html .

## Semantic vs. instance segmentation
* **Semantic:** each pixel → class (nucleus / background). Dice on the binary mask can be 0.95 while counts are wrong.
* **Instance:** each pixel → object id. Required for **counts** and **per-object morphometry**. Evaluated with
  object-level matching (09).

## Why touching nuclei merge
After thresholding, two nuclei sharing even one 8-connected pixel are one component. In dense cultures this
causes systematic **under-counting** and inflated areas — a bias, not random error **[E]** (Malpica 1997).

## Separation strategies

| Strategy | Idea | Strength | Weakness | OpenCV.js |
|---|---|---|---|---|
| Erosion then CC | Shrink until bridges break | Simple | Loses small objects; shape distorted | `cv.erode` |
| Distance-transform peaks | Centres = maxima of D | Works for convex blobs | Elongated cells give multiple peaks | `cv.distanceTransform` |
| Marker-controlled watershed on −D | Flood from peaks | Standard for round nuclei (Malpica 1997) | Over-segmentation if markers noisy | `cv.watershed` (verified present; not called by the app since 1.1.0, D12) |
| Watershed on gradient | Flood intensity edges | Uses intensity boundaries | Needs good markers; noise | `cv.Sobel` + `cv.watershed` |
| Concavity / ellipse fitting | Split at concave points | Interpretable | Fragile; many heuristics | `cv.convexityDefects` (not verified) |
| Star-convex / flow DL | Learned shape priors | State of the art | Model, runtime, validation | Not in OpenCV.js |

## App algorithm (distance-transform watershed) [R]
```
bin   = foreground mask (05), cleaned by opening + hole fill
D     = distanceTransform(bin, L2, 5), smoothed by Gaussian σ = smoothSigma (1.0)
seeds = D_s ≥ α·max(D_s) over the whole image         (α default 0.4; D11)
        + for each mask component with no seed: D_s ≥ α·max over that component (rescue)
markers = connectedComponents(seeds)
labels  = in-mask priority flood on −D_s from the markers (8-bit relief, FIFO within a level);
          every mask pixel takes a marker label; no background marker, no dam lines (D12)
```
A **global** α is crude: large and small nuclei in the same image compete. Alternative tested: local maxima of D
with minimum distance (h-maxima-like) by dilation comparison `D == dilate(D)` & `D > h`. Both are compared in
the validation report.

## Boundary ambiguity
Where two nuclei overlap in projection, the "true" boundary is undefined in 2-D; annotators disagree there too
(09). The app therefore reports object-level metrics at **IoU > 0.5** matching, which tolerates boundary noise.

## Tests
Synthetic pairs of discs with controlled overlap (0–40% of radius) → measure split success rate vs. overlap
(validation report, "touching-pair sweep").
