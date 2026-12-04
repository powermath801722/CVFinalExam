# Lumen review probes (Step 9, handoff rows 44, 53)

Historical review probes. Most run from the repo (`node <file>`); `lumen/nu/*` regenerate their data with `gen_nu.py`/`decode_nu.py` (tuning seeds only).
`p2_eval.mjs`, `p3_tophat.mjs`, `p4_qc.mjs`, `p9_nu.mjs` and the second half of `p10.mjs` read `lumen/raw/dense_s1…` decoded demo images that were never committed; set `LUMEN_RAW=<dir>` to a folder of decoded raw images to re-run them. Their results are recorded in docs/algorithm-decisions.md and are superseded by the frozen validation (docs/validation-report.md).
