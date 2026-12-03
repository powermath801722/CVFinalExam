# 11 — Experimental design

**Sources:** Jost & Waters 2019 (JCB, rigorous microscopy experiments); Lazic 2010; Lord et al. 2020; North 2006. See 19.

## Concepts
| Term | Definition | Example | App field |
|---|---|---|---|
| Biological replicate | Independent biological sample (animal, culture passage, patient-derived line on a separate day) | 3 cultures seeded on 3 days | `bioReplicate` |
| Technical replicate | Repeat measurement of the same sample | 5 fields of view from one dish | `techReplicate` |
| Experimental unit | Entity to which a treatment is independently applied | The dish, not the cell | `bioReplicate` |
| Condition / group | Treatment level | control, drug 10 µM | `group` |
| Batch | Things processed together (staining day, imaging session) | Imaging day 2 | `batch` |
| Control | Reference condition | Vehicle-only | `group = control` |

## Bias sources and mitigations [E]
* **Field selection bias:** choosing "nice" fields. → pre-define random or systematic fields; record selection method.
* **Batch effects:** all control imaged day 1, all treated day 2. → balance groups across batches; record `batch`.
* **Acquisition drift:** lamp ageing, focus drift. → identical settings, interleave conditions.
* **Analyst bias:** tuning parameters per group. → **one** analysis configuration applied to all images in a
  comparison; the app enforces this by storing a single `configId` per comparison and warning when images were
  analysed with different configurations.
* **Blinding:** the app can hide group labels in the image library ("blind mode") during annotation.

## Minimal metadata (from Jost & Waters and OME conventions) [R]
modality, objective/NA, pixel size (+source), channel/stain, exposure, date, biological replicate, technical replicate,
group, batch, field-selection method, notes. Implemented in the image metadata form and exported with projects.

## Confounding checklist (shown in the Quantitative Lab before a comparison)
1. Were all groups imaged with identical settings?
2. Are replicates independent?
3. Are groups balanced across batches?
4. Was the analysis configuration identical?
5. Was the analysis blinded?
