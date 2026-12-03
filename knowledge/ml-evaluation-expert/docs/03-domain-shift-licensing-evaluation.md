# Domain shift, model licensing and a fair ML-vs-classical evaluation
**Sources:** [E] Caicedo 2019 [doi:10.1038/s41592-019-0612-7](https://doi.org/10.1038/s41592-019-0612-7) ; [E] Hollandi 2020 (nucleAIzer) [doi:10.1016/j.cels.2020.04.003](https://doi.org/10.1016/j.cels.2020.04.003) ;
[E] Maier-Hein 2024 (Metrics Reloaded) doi:10.1038/s41592-023-02151-z ; [E] Lazic 2010 doi:10.1186/1471-2202-11-5 ;
[D] SPDX licence list https://spdx.org/licenses/ ; [D] Choose a License (appendix of licences) https://choosealicense.com/appendix/ ;
docs/20-dataset-catalog.md, docs/23-validation-protocol.md.

## Domain shift [E → R]
* A model's accuracy is a property of (model, data distribution). Change modality, magnification, stain, cell line, microscope,
  bit depth, compression or SNR and accuracy can drop sharply; DSB 2018 showed large per-image-type variation and nucleAIzer
  (Hollandi 2020) used style transfer precisely to adapt to new image types.
* Our 8-bit pipeline adds its own shift: models trained on 16-bit or differently normalised data may see different inputs.
* **Protocol [R]:** report performance **per modality/condition**, never only pooled; include at least one image set the model
  was not trained or tuned on; check whether the model's published training data overlap the test images (leakage).

## Licensing [D → R]
* Three separate licences matter: (1) inference/runtime code (e.g. ORT Web), (2) model architecture code, (3) **trained weights**,
  which may carry terms from their training data. A permissive code licence does not license the weights.
* Record SPDX identifiers where they exist; if the weights' terms are unclear, treat as **not redistributable** and do not vendor.
* The app is static: anything we vendor is redistributed to every visitor → redistribution rights are mandatory, not optional.

## Fair comparison design [R, grounded in E]
1. **Same images, same reference masks**, same matching rule (IoU strictly > 0.5, one-to-one; decision D3) for both methods.
2. **Best classical, not default classical:** tune the classical pipeline on a *training* split with the same effort/budget the ML
   side got (e.g. a grid over threshold method × α × preprocessing); evaluate both on the held-out split once.
3. **Metric fit to the task** (Metrics Reloaded): counting/morphometry → object-level F1/AP plus merge/split counts; pixel Dice alone
   hides merges.
4. **Unit of analysis:** per-image metric; paired bootstrap over images (example 02). If images cluster within experiments,
   resample experiments (Lazic 2010).
5. **Pre-register δ** (minimum meaningful improvement) and the decision rule before looking at test results.
6. Report runtime and peak memory beside accuracy — an accurate model that does not fit the 1 GB budget fails the gate.
7. Label synthetic data as synthetic; synthetic-only wins do not justify shipping a model (domain shift again).

> Updated in Step 11 (audit M11), 2026-12-03: the matching rule is IoU strictly > 0.5 (decision-log D3: `>=` double-matched a merged blob); this file said ≥ 0.5.
