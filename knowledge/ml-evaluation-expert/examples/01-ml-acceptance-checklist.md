# Example 01 — acceptance checklist for adding an optional local ML segmenter
**Sources:** [D] ONNX Runtime Web https://onnxruntime.ai/docs/tutorials/web/ ; [E] Caicedo 2019 doi:10.1038/s41592-019-0612-7 ;
[E] Maier-Hein 2024 doi:10.1038/s41592-023-02151-z ; [D] SPDX licence list https://spdx.org/licenses/ ; docs/21 §C, docs/23.

Use: copy this table into the proposal (docs/algorithm-decisions.md ML section). **Every row needs evidence** (file, command
output, measurement). One FAIL in a *gate* row = reject. Reviewers: Verity (validation), Forge (memory/worker).

| # | Gate | Criterion | Evidence required | Status |
|---|---|---|---|---|
| 1 | Licence (code) | Inference code + ORT Web licences permit redistribution in a static site (SPDX id recorded) | LICENSE files copied to `vendor/<lib>/` | ☐ |
| 2 | Licence (weights) | **Model weights** licence checked separately from the code licence; training-data terms do not forbid redistribution | URL + quoted licence text + date checked | ☐ |
| 3 | Provenance | Exact model file SHA-256, source URL, version/tag, conversion script + versions (e.g. TF/PyTorch → ONNX opset) | `vendor/models/<name>/PROVENANCE.md` | ☐ |
| 4 | Size | Model + ORT Web runtime download budget agreed (target ≤ 50 MB total extra, cached `immutable`) | `ls -l` + gzip size | ☐ |
| 5 | Memory | Peak worker memory **< 1 GB** at the largest supported image (e.g. 2048²) incl. OpenCV heap | Heap/`performance.memory` or DevTools trace, 3 runs | ☐ |
| 6 | Offline / privacy | Works with network disabled after first load; no remote inference, no telemetry, no API key | Playwright run with `context.setOffline(true)` | ☐ |
| 7 | Runtime | Runs in the existing worker with the `wasm` (CPU) execution provider; GPU EPs optional, never required | Worker log of EP + timing | ☐ |
| 8 | CSP | Works under the deployed CSP split (D2): page `script-src 'self'` (no eval); the worker response alone carries `'wasm-unsafe-eval' 'unsafe-eval'`; anything more needs a decision-log entry | Console free of CSP errors on a Deploy Preview | ☐ |
| 9 | Held-out validation | Evaluated on images **not used in training**, from ≥ 1 modality the model was not tuned on; reference masks with stated provenance | Dataset list + licences (docs/20) | ☐ |
| 10 | Comparator | Compared with the **best tuned classical pipeline** on the same images (not the default one) | Per-image metric table | ☐ |
| 11 | Effect size | Paired bootstrap 95% CI of mean per-image F1@0.5 (and DSB-style AP) difference; **lower bound > pre-registered δ** (e.g. 0.02) | Output of example 02-style script, seed recorded | ☐ |
| 12 | Failure modes | Merges/splits, small objects, domain-shifted images inspected and reported; per-modality breakdown | Overlays + counts | ☐ |
| 13 | Independence | Classical path unchanged and still default; ML is opt-in and labelled "experimental, not validated for your images" | UI screenshot + unit tests still pass | ☐ |
| 14 | Reproducibility | Model id + hash stored in each analysis record; re-run reproduces masks bit-for-bit (CPU EP) | Re-run hash comparison | ☐ |

**Decision rule [R]:** accept only if gates 1–3, 5, 6, 9–11 and 13 pass. A model that is merely "better on average" with a CI
touching δ is *not* accepted; the classical path remains the default. Current status (docs/21 §C): no candidate has passed
rows 2, 5 or 9 inside this project → **no ML in the core**.

> Updated in Step 11 (audit M11), 2026-12-03: item 8 previously cited a single `'wasm-unsafe-eval'` policy; deployed policy is the page/worker split of decision-log D2 (see `netlify.toml`).
