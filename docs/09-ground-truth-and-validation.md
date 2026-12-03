# 09 — Scientific ground truth and segmentation validation

**Sources:** Maier-Hein et al. 2024 (*Metrics Reloaded*, Nature Methods); Dice 1945; Jaccard 1912; Caicedo et al. 2019
(DSB 2018 metric); Coelho et al. 2009 (hand-segmented nuclei + annotator comparison); Ljosa et al. 2012 (BBBC);
Maška et al. 2014 / Cell Tracking Challenge. See 19.

## 1. What "ground truth" means here
In microscopy there is rarely true ground truth — only **reference annotations** made by people (or synthetic images
whose truth is known by construction). Two annotators disagree, especially on boundaries and on touching objects
(Coelho 2009 reports inter-observer differences of the same order as algorithm differences on boundaries).
**Consequence:** a Dice of 0.92 vs. one annotator is meaningful only relative to inter-annotator agreement.

| Reference type | Truth quality | Available here |
|---|---|---|
| Synthetic, known by construction | Exact (for the simulator's world) | **Yes** — `samples/synthetic/*` with masks |
| Expert manual annotation | Variable; boundary noise | User-supplied via Annotation Lab or mask import |
| Consensus of several annotators | Better | Not available offline; documented |
| Public annotated datasets (BBBC038/039) | Curated | Recommended download (20), not bundled |

## 2. Pixel-level metrics (binary masks P = prediction, G = reference)
```
TP = |P∩G|, FP = |P \ G|, FN = |G \ P|
Dice  = 2|P∩G| / (|P| + |G|)  = 2TP / (2TP + FP + FN)
IoU   = |P∩G| / |P∪G|         = TP / (TP + FP + FN)          Dice = 2 IoU / (1 + IoU)
Precision = TP/(TP+FP)   Recall = TP/(TP+FN)   F1 = Dice (pixel-wise)
```
Edge cases: both empty → define Dice = 1 (reported explicitly), one empty → 0.

## 3. Object-level metrics
1. Compute IoU matrix between every reference object g and predicted object p (only overlapping pairs).
2. Match pairs with IoU **>** τ (strict; τ = 0.5 guarantees a unique one-to-one matching, because two objects cannot both
   have IoU > 0.5 with the same object).
3. TP = matched pairs, FP = unmatched predictions, FN = unmatched references.
4. Object precision, recall, F1; **DSB 2018 score**: mean over τ ∈ {0.5, 0.55, …, 0.95} of TP/(TP+FP+FN) (Caicedo 2019).
5. Error types: **merges** (one prediction covers ≥ 2 references with ≥ 50% of each reference's area) and
   **splits** (one reference covered by ≥ 2 predictions) — reported separately because they have different causes.

## 4. Boundary accuracy
Pixel Dice is dominated by large object interiors. Boundary F1 (tolerance d px) or Hausdorff distance (HD95) captures
contour quality. Implemented: **boundary F1 at d = 2 px**. Metrics Reloaded recommends choosing metrics from the task
— for counting tasks, object-level F1 matters more than pixel Dice.

## 5. Dataset- vs image-level evaluation
* **Micro** averaging: pool TP/FP/FN over all images (big images dominate).
* **Macro** averaging: compute per image, then mean ± SD (and 95% CI) across images.
The validation report gives both, with *n images* stated.

## 6. Validation protocol summary (full version in 23)
1. Fix the algorithm configuration **before** looking at test results (no tuning on the test set).
2. Tune on a separate set of synthetic images (different random seeds).
3. Report per-condition metrics (density, noise, illumination, touching fraction).
4. Report failure cases with images.
5. State what the result does **not** show (e.g., no real-cell validation in the offline bundle).
