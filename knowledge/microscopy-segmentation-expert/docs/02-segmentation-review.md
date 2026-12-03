# Segmentation review notes (for algorithm selection)
**Sources:** [E] Meijering 2012 IEEE SPM [doi:10.1109/MSP.2012.2204190](https://doi.org/10.1109/MSP.2012.2204190) ; [E] Caicedo et al. 2019 Nat Methods [doi:10.1038/s41592-019-0612-7](https://doi.org/10.1038/s41592-019-0612-7) ;
[E] Caicedo et al. 2019 Cytometry A doi:10.1002/cyto.a.23863 ; [E] Malpica et al. 1997 Cytometry ; [E] Otsu 1979 doi:10.1109/TSMC.1979.4310076 ; repo docs/05, 06, 21.
* Meijering: decades of methods are recombinations of a few primitives (threshold, edge, region growing, watershed, deformable models); no universal method.
* Caicedo (Cytometry A 2019): on BBBC039, deep models reduced merge errors relative to a CellProfiler classical pipeline; classical remained reasonable on well-separated nuclei.
* DSB 2018: winning solutions were deep ensembles; metric = mean AP over IoU 0.5–0.95.
* Malpica 1997: distance-transform/marker watershed for clustered nuclei — the classical answer to touching nuclei; over-segmentation is the main failure.
* Selection heuristics (Method Advisor 1.2.0) [R]: ~~FG fraction < 5% → Triangle~~ (rule B1 removed, D16); ~~background CV > 0.15~~ replaced by the M9 non-uniformity warning (C1, NU > 0.35 and F > 5, D17); noise σ̂ high → Gaussian σ=1.5; touching → DT-watershed.

## Measured (examples/02, synthetic, noisy background)
| Nuclei | Otsu T → FG px | Triangle T → FG px | True FG px |
|---|---|---|---|
| 2 (sparse) | 32 → 27 831 (**fails: thresholds the noise**) | 69 → 441 | ≈ 402 |
| 40 | 74 → 6 629 | 168 → 6 629 | ≈ 8 042 (rows overlap at image edge, so true is lower) |
Lesson: Otsu's bimodality assumption breaks when foreground is < ~1% of pixels.

> Updated in Step 11 (audit M11), 2026-12-03: Advisor 1.2.0: B1 (sparse → Triangle) was removed by D16 (Otsu ≥ Triangle in every sparse tuning condition, synthetic); C1 now warns on M9 object-contrast non-uniformity instead of background CV (D17; thresholds synthetic-only, K10).
