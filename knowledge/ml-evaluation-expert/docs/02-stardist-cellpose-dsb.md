# StarDist, Cellpose and the 2018 Data Science Bowl — what the evidence says
**Sources:** [E] Schmidt U, Weigert M, Broaddus C, Myers G. MICCAI 2018:265–273, [doi:10.1007/978-3-030-00934-2_30](https://doi.org/10.1007/978-3-030-00934-2_30) — https://doi.org/10.1007/978-3-030-00934-2_30 ;
[E] Stringer C, Wang T, Michaelos M, Pachitariu M. Nat Methods 2021;18:100–106, doi:10.1038/s41592-020-01018-x — https://doi.org/10.1038/s41592-020-01018-x ;
[E] Caicedo JC et al. Nat Methods 2019;16:1247–1253, doi:10.1038/s41592-019-0612-7 — https://doi.org/10.1038/s41592-019-0612-7 ;
[E] Caicedo 2019 Cytometry A doi:10.1002/cyto.a.23863 ; [E] Ronneberger 2015 doi:10.1007/978-3-319-24574-4_28 (all verified in docs/19, docs/19b).

## StarDist (Schmidt et al. 2018) [E]
* Predicts, per pixel, an object probability and the distances to the object boundary along a fixed set of radial rays →
  each object is a **star-convex polygon**; non-maximum suppression over candidate polygons yields instances.
* Fits round/oval **nuclei** well, including crowded ones that classical thresholding merges; by construction it cannot represent
  strongly non-star-convex shapes (e.g. elongated, branched or U-shaped cells).
* Relevance: compact U-Net-style network; the natural first candidate for nuclei in the browser (docs/21 §C).

## Cellpose (Stringer et al. 2021) [E]
* A **generalist** model: predicts spatial gradient ("flow") fields plus a cell probability; pixels are routed along the flows to
  sink points that define instances. Trained on a diverse set of images (cells and nuclei, multiple modalities).
* Handles non-convex cell shapes better than star-convex models; post-processing (flow-following) is iterative and must be
  re-implemented in JS for a browser port — a validation risk in itself.

## DSB 2018 (Caicedo et al. 2019, Nat Methods) [E]
* Nucleus segmentation challenge across many imaging experiments (fluorescence, brightfield, histology). Top entries were deep
  learning; performance varied strongly by image type, and the stage-2 test set contained image types unseen in training.
* Metric: mean average precision over IoU thresholds 0.5–0.95 (object matching) — the metric docs/23 implements.
* Companion study (Caicedo 2019, Cytometry A): on fluorescence nuclei, DL reduced merge errors relative to classical CellProfiler pipelines.

## What we may and may not conclude [R]
* ✔ "Published deep models generalise better across modalities than classical pipelines on the DSB benchmark" [E].
* ✘ "Model X will be more accurate on *your* images" — not without held-out validation on comparable data (doc 03).
* ✘ Any accuracy figure for StarDist/Cellpose *in this app* — none has been measured here. Paper numbers were obtained with
  native runtimes, their own pre/post-processing and their own test sets.
