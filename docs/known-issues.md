# Known issues (living document)

| # | Issue | Evidence | Owner | Status |
|---|---|---|---|---|
| K1 | Single-image blur detection unreliable: Laplacian variance ≈ equal for blurred σ3 (600) and sharp baseline (671); JPEG sharp 208 | Lumen, tuning seeds 21–23 (synthetic) | Lumen/Iris | Mitigated: only project-relative outlier rule (median − 3·MAD) |
| K2 | `backgroundCV` depends on camera offset/noise; 0.15 rule never fires on 60% falloff data (0.087) | Lumen, synthetic | Iris | Open — offset-invariant non-uniformity metric proposed (algorithm-decisions §11.3) |
| K3 | Top-hat corrects additive background only; multiplicative shading needs gaussianDivide/adaptive | docs/04, Lumen | Lumen | Documented |
| K4 | IndexedDB layer tested in Chromium only | Ledger | Ledger | Open (Firefox/Safari untested) |
| K5 | External links not checked live (sandbox proxy blocks most doc hosts) | Scribe | Scribe | Open — run a link check from a networked machine |
| K6 | Export/import limited to ≈ 400 MiB package (≈ 300 MB originals+labels; V8 string cap) | Probe N1; Ledger measured 500 MB → ExportTooLargeError in 0.27 s | Ledger | Mitigated — clear named error; streaming export future work |
| K7 | Stale typed-array views after Wasm heap growth → count 0 on first large run | Forge, measured 2048²: first 0, second 1467 | Iris | FIXED — views re-read after last allocation; forced-growth regression tests (vision.test.mjs) |
| K8 | Full-resolution 4096² analysis reaches 1024 MB Wasm heap (OOM risk); default maxSide 2048 keeps 256 MB | Forge bench | Forge/Iris | Open — keep maxSide ≤ 2048 default; warn above 768 MB |
| K9 | Small touching pairs (r ≈ 4 px) never split by DT-watershed at any α; neck rounding by blur+threshold | Lumen N4, synthetic | Lumen | Documented limitation |
| K10 | M9 non-uniformity thresholds (NU > 0.35, F > 5) calibrated only on synthetic quadratic shading; real nuclei brightness variation will raise the floor | Lumen (c) | Lumen | Open — re-check on real data |
| K11 | Top-hat inactive on noisy images with zero-clipped pixels (opening collapses) | Lumen | Iris | FIXED — D18 shipped in pipeline 1.1.0 (validated, handoff row 68) |
| K12 | No in-app annotation canvas (J5.4 optional): reference masks must be imported as PNG | Wren review | Atlas | Scoped out — documented limitation |
| K13 | Polarity misread for bright-on-dark images (Validate/Compare/Morphometry/QC inverted) | Wren B1 | Juno | FIXED — js/ui/polarity.js exact matching; E2E validates baseline/touching/sparse (row 67) |
| K14 | Fixed (global) threshold 100 after the top-hat collapses on inverted brightfield (objF1 0.000; 5–9 of 40 nuclei) and loses objects under uneven illumination (0.82) — top-hat amplitudes fall below the absolute threshold | Verity validation, tuning + test sets [measured, synthetic] | Lumen | Documented; global configs are manual choices only — prefer Otsu/adaptive |
