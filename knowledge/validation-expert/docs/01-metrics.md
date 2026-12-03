# Segmentation validation metrics
**Sources:** [E] Maier-Hein et al. 2024 Nat Methods doi:10.1038/s41592-023-02151-z ; [E] Dice 1945 doi:10.2307/1932409 ; [E] Jaccard 1912 doi:10.1111/j.1469-8137.1912.tb05611.x ;
[E] Caicedo et al. 2019 Nat Methods doi:10.1038/s41592-019-0612-7 (DSB metric) ; repo docs/09, 22, 23.
* Pixel: Dice, IoU, precision, recall. Object: IoU-matched (τ=0.5 unique) TP/FP/FN → F1; DSB score mean AP over τ∈{0.5..0.95}.
* Metrics Reloaded pitfalls: Dice ignores object count errors; small objects make IoU unstable; always report the reference's own uncertainty.
* Efficient IoU matrix: one pass over pixels accumulating co-occurrence counts (pred id, ref id) + per-label areas → O(N).

## Lesson from running examples/metrics.mjs
A first version matched at IoU **≥** 0.5. A prediction that merges two equal reference discs has IoU = 0.5 with *each* of them, so
it was counted as 2 TPs and FP became −1. Matching must use IoU **> 0.5** (strict) to keep the uniqueness guarantee. Recorded as a
regression test in tests/validation.
Measured illustration: merged + missed case gives **pixel Dice 0.94 but object F1 0.00** — why counting tasks need object metrics (Maier-Hein 2024).
