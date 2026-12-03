# Known issues (living document)

| # | Issue | Evidence | Owner | Status |
|---|---|---|---|---|
| K1 | Single-image blur detection unreliable: Laplacian variance ≈ equal for blurred σ3 (600) and sharp baseline (671); JPEG sharp 208 | Lumen, tuning seeds 21–23 (synthetic) | Lumen/Iris | Mitigated: only project-relative outlier rule (median − 3·MAD) |
| K2 | `backgroundCV` depends on camera offset/noise; 0.15 rule never fires on 60% falloff data (0.087) | Lumen, synthetic | Iris | Open — offset-invariant non-uniformity metric proposed (algorithm-decisions §11.3) |
| K3 | Top-hat corrects additive background only; multiplicative shading needs gaussianDivide/adaptive | docs/04, Lumen | Lumen | Documented |
| K4 | IndexedDB layer tested in Chromium only | Ledger | Ledger | Open (Firefox/Safari untested) |
| K5 | External links not checked live (sandbox proxy blocks most doc hosts) | Scribe | Scribe | Open — run a link check from a networked machine |
| K6 | Export/import limited to ≈ 400 MB per project (single JSON string, V8 cap) | Probe N1, measured 500 MB → RangeError | Ledger | Open — pre-flight check being added; chunked export future work |
