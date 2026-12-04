# Validation report — pipeline 1.1.0, re-confirmed unchanged in 1.2.0 (SYNTHETIC data only)

**Owner:** Verity (validation-expert). **Protocol:** docs/23 Part A. **Status:** frozen test-set run of pipeline 1.1.0 as
shipped (D11–D18, decision log), configurations frozen in `benchmarks/configs.json` before any test image was generated;
**re-confirmed unchanged in pipeline 1.2.0** (1.2.0 adds the Edge Lab, D22, and does not change segmentation): every one of the
420 runs and 135 α-sweep runs is identical (§1.1). All numbers below therefore hold for 1.1.0 and 1.2.0.
**Every number in this report is [measured, synthetic]**: it describes how the frozen pipelines behave on simplified
SIMCEP-style images (Lehmussola et al. 2007 [E], docs/19 [36]) produced by `tests/fixtures/generate.py`. It is evidence about
the algorithms in the simulator's world, **not** about real microscopy and **not** about biology. Research/education tool,
not a diagnostic device.

## 1. What was run (reproduce exactly)

| item | value |
|---|---|
| data | `python3 tests/fixtures/generate.py --validation` → `benchmarks/data/` (gitignored); `--check benchmarks/data/MANIFEST.json` → *checked 156 files, 0 problems* |
| generator | v1.0.0, Python 3.13.18, numpy 2.5.3, opencv-python 5.1.0 (recorded in the manifest) |
| test split | seeds 11, 12, 13 × 13 conditions = 39 images, 512 × 512, 8-bit grey (jpeg-artifact: JPEG q60) |
| tuning split | seeds 21, 22, 23 × 13 conditions (used only in §2) |
| pipelines | 10 frozen configs (5 thresholds × {CC, DT-watershed}); brightfield-like additionally with `invert: true` (`+inv`, pre-declared in configs.json) |
| command | `node benchmarks/run-validation.mjs` (≈ 90 s, 420 runs + 135 α-sweep runs) |
| output | `benchmarks/results/validation-1.1.0.json`, file SHA-256 `0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c`; 1.2.0: `benchmarks/results/validation-1.2.0.json` (§1.1) |
| determinism | second run to another path: byte-identical (same SHA-256); `tests/validation-run.test.mjs` checks this on a subset |
| environment | Node v22.23.5, linux x64, OpenCV.js 4.12.0 (vendored, single-threaded Wasm), `js/vision/pipeline.js` 1.1.0 (SHA-256 `0194ac9f…3ec1`) and 1.2.0 (§1.1), `js/validation.js` 1.0.0 |
| config hashes | each `configSha256` recomputed with `js/provenance.js` (canonical JSON → SHA-256) and checked before running |
| JPEG decoding | Node and the vendored OpenCV.js have no JPEG decoder (imgcodecs disabled); `jpeg-artifact` is decoded with python3 cv2 5.1.0 `IMREAD_GRAYSCALE`. Browsers decode with their own libjpeg: pixels may differ slightly [U] |
| tables | `node benchmarks/validation-tables.mjs` (pure formatting of the results file; §5 below is its verbatim output) |

Metrics (`js/validation.js`; docs/09, docs/22; Maier-Hein 2024 [E], docs/19 [22]): pixel Dice/IoU; object TP/FP/FN with
strict IoU > 0.5 one-to-one matching → objF1; DSB score = mean over τ ∈ {0.50, …, 0.95} of TP/(TP+FP+FN) (Caicedo 2019 [E],
docs/19 [16]); merges/splits (≥ 50 % area rule); count error = predicted − true; median relative area error of matched
objects; boundary F1 @ 2 px is stored per image but not tabulated. Summaries are macro means over images. SD is the sample SD
across the 3 seeds in per-condition cells; in the overall (n = 39) rows it is the SD across all 39 images, dominated by
between-condition differences, and is not a sampling SD. Bootstrap (seed 20261203, B = 10 000, percentile, mean over images):
in per-condition cells (n = 3) it equals [min, max] of the 3 seeds and is labelled a range, not a CI; for the overall rows two
95% CIs are given, one treating the 39 images as exchangeable across conditions (stored in the results file) and one
stratified by condition (computed by `benchmarks/validation-tables.mjs` from the same per-image rows).

### 1.1 Re-confirmation in pipeline 1.2.0

Pipeline 1.2.0 adds `edgeDetect` (Edge Lab, D22) and leaves `analyze()` unchanged. Re-run on 2026-12-04 (Node v22.23.5, linux
x64, OpenCV.js 4.12.0 from `vendor/opencv-4.12.0/`): `node benchmarks/run-validation.mjs --quiet --out <tmp>/val-1.2.0-rerun.json`
(420 runs + 135 α-sweep runs). Field-by-field comparison of the 24 top-level fields [measured, synthetic]:

| field | re-run vs committed 1.1.0 file | re-run vs 1.2.0 file as first committed (`db2dc96`) |
|---|---|---|
| `perImage` (420 rows: labels hash, objF1, DSB, Dice, counts, …) | 420 / 420 rows identical | 420 / 420 identical |
| `alphaSweepPerImage` (135 rows) | 135 / 135 identical | 135 / 135 identical |
| `summary`, `overall`, `alphaSweep` | identical | identical |
| `images`, `configs`, `configsSha256`, `manifestSha256`, `generator`, `validationSha256`, `environment`, `bootstrap`, `rules` | identical | identical |
| `pipelineVersion` | 1.1.0 → 1.2.0 | identical |
| `pipelineSha256` | differs (expected) | differs: the first 1.2.0 file recorded `1cb2e900…768b`, but `pipeline.js` was edited afterwards (step thumbnails, then the OpenCV function list and comments), so that hash was stale (audit N3) |

**Regenerated file.** `benchmarks/results/validation-1.2.0.json` was rewritten from the re-run. `js/vision/pipeline.js` changed
again *while* this check was running: `6913df6f…be6c` (thumbnails) → `57411070…09fe` → `3fb552db…ab06` (edits by other
experts: OpenCV function list, Edge Lab comments; committed in `7475999` and `7db1ae9`). Runs at `6913df6f` (test split) and `3fb552db` (test split), and the
tuning split at `57411070`, gave the same metrics in every row. The committed file was written from `pipeline.js` as committed in `7db1ae9`:
(superseded) `3fb552db…ab06`. **Refreshed by Atlas (handoff row 140) after Iris's best-effort thumbnails (Forge review E2/E4): `pipelineSha256` = `21a3b75336509ba28226d015e97a2692d2b142167e5edf4be0a90c246e2b65b9`; file SHA-256 `2c42c82f5ce7c1c16abd5e471e01557559fe34b239ab42062f371f6abe67e21b`; resultsSha256 `1523e11d…`. Every metric identical; only `pipelineSha256` changed.** Any later edit to `pipeline.js` makes that hash stale
again. Fix: re-run the command above with `--out benchmarks/results/validation-1.2.0.json` and check that only
`pipelineSha256` changed. `tests/validation-run.test.mjs` prints a NOTE when the hashes differ.

**Regression test.** `node --test tests/validation-run.test.mjs` regenerates seed 11 × {baseline, touching} into a temp dir,
runs otsu+dtws and otsu+cc, and compares every row with `benchmarks/results/validation-<pipelineVersion>.json` (now 1.2.0).
The comparison covers label hash, objF1, DSB, Dice, IoU, merges, splits and counts. It is keyed on `pipelineVersion`, not on
`pipelineSha256`, so an additive edit cannot silently disable it, as the earlier hash-keyed check would have done. The test
asserts that the file exists and that no row was skipped. Output: `# compared 4 rows with benchmarks/results/validation-1.2.0.json`,
`ok 1`, `# skipped 0`.

## 2. Tuning-set decisions (seeds 21–23; test seeds not touched)

Two open questions from the 1.1.0 review: (a) D18 (top-hat opening estimated on a Gaussian σ2 copy) on or off; (b) D13
preprocessing octagon pattern `alternate` (shipped) or `regular`. 2 × 2 factorial, created by patching copies of
`js/vision/pipeline.js` (no app file edited): **A** = shipped (D18 on, alternate); **B** = D18 off (`src.copyTo(bg)` instead of
`GaussianBlur`), alternate; **C** = D18 on, regular; **D** = D18 off, regular. Results: `benchmarks/results/tuning-phase1/`
(`tuning_{A,B,C,D}.json` + `PREREGISTRATION.md`).

**Recipe (reproduce from the repo).** `benchmarks/tuning-variants.mjs` holds the variants as exact line substitutions on
`js/vision/pipeline.js` (B: the `cv.GaussianBlur(src, bg, …TOPHAT_EST_SIGMA…)` line → `src.copyTo(bg);`; C: `octagonOpenInPlace(cv,
bg, r, 'alternate', kc, kr)` → `'regular'`; D: both; A: none), writes them to `os.tmpdir()/msrl-tuning-variants/pipeline_X.cjs`
and checks each SHA-256 against the `pipelineSha256` recorded in `tuning_X.json` (base `0194ac9f…3ec1`, B `8f5c3c2a…cff8`,
C `eb03c00d…9614`, D `2f33f00c…f564`). **Base file:** phase 1 ran on pipeline 1.1.0, which is `js/vision/pipeline.js` at commit
`b47b27daf8ae669e2c7a764152c2eed65807e548`. The file is unchanged from there until `268e145` and differs in 1.2.0. The script
therefore reads the base from git by default (`git show b47b27d:js/vision/pipeline.js`; needs full history, not a shallow
clone). With that base, the recorded hashes and the committed files reproduce byte-for-byte. `--base working` derives the
variants from the working-tree file instead. The same substitutions still apply exactly once, but the hashes differ, so the
script stops unless `--allow-drift` is given. Measured 2026-12-04: with `--base working --allow-drift --run` (working tree
`57411070…`, pipeline 1.2.0), all four outputs differ from the committed files **only** in `pipelineVersion` and
`pipelineSha256`. Every metric is identical, so the phase-1 decision also holds for 1.2.0 [measured, synthetic, tuning].

| step | command |
|---|---|
| data | `python3 tests/fixtures/generate.py --validation` (tuning seeds 21–23 are in `benchmarks/data/`) |
| derive + check hashes | `node benchmarks/tuning-variants.mjs` |
| run + compare | `node benchmarks/tuning-variants.mjs --run` (≈ 4 min; 2026-12-04: A–D byte-identical, exit 0), which calls, per variant, `node benchmarks/run-validation.mjs --split tuning --pipeline <tmp copy> --pipeline-desc "<repo-relative description>" --label variant-X --no-alpha-sweep --bootstrap 2000 --out <tmp>/tuning_X.json` and compares the output byte-for-byte with the committed file |

`--pipeline` is refused on the test split (default split), so a variant can never be scored on test seeds.
`--pipeline-desc` stores a repo-relative description in `pipelineFile` instead of the temp path (audit M12). The committed files
originally carried scratch paths in `pipelineFile`; that field was rewritten, and a full re-run (Node v22.23.5, linux x64,
OpenCV.js 4.12.0) reproduced every other field exactly before and byte-for-byte after the rewrite [measured, synthetic].

**Decision rule, recorded as written before any variant was run** (pre-registration file SHA-256 `f4cbba80…9bc39`): primary endpoint =
mean objF1 of the default config otsu+dtws over the 39 tuning images (brightfield-like scored with `+inv`); highest wins;
|ΔobjF1| < 0.005 is a tie → break by mean DSB; |ΔDSB| < 0.005 as well → keep the shipped setting.

*Provenance of the rule* [U]: `PREREGISTRATION.md` carries an in-file time of 20:22:58Z, but it was committed together with the
four results files (`b52ebd2`, 2026-12-03 20:35:29Z), so the claim that it was written before any variant was run rests on the
author's own record and cannot be verified independently. Future studies: commit the pre-registration alone before running.
*Tie margin* [R]: 0.005 was chosen as a practical-equivalence margin, about the effect of one of the 39 images changing its
objF1 by 0.2 (0.2 / 39 ≈ 0.005); it was not derived from a power or variance calculation.

| variant | objF1 mean ± SD (n = 39) | DSB | Dice | merges/img | splits/img | count error/img | mean objF1 of all 10 configs |
|---|---|---|---|---|---|---|---|
| A shipped (D18 on, alternate) | 0.9814 ± 0.052 | 0.9333 ± 0.115 | 0.985 ± 0.010 | 0.62 ± 1.65 | 0 | −0.85 ± 2.25 | 0.901 |
| B D18 off, alternate | 0.9829 ± 0.047 | 0.9352 ± 0.112 | 0.984 ± 0.010 | 0.59 ± 1.60 | 0 | −0.79 ± 2.11 | 0.906 |
| C D18 on, regular | 0.9814 ± 0.052 | 0.9334 ± 0.115 | 0.985 ± 0.010 | 0.62 ± 1.65 | 0 | −0.85 ± 2.25 | 0.901 |
| D D18 off, regular | 0.9814 ± 0.052 | 0.9331 ± 0.116 | 0.984 ± 0.010 | 0.62 ± 1.65 | 0 | −0.85 ± 2.25 | 0.906 |

**Outcome by the rule: tie on objF1 (B − A = +0.0015) and on DSB (+0.0019) → keep D18 on and `alternate`** [measured,
synthetic, tuning]. For the default config the four variants differ on exactly one image (touching_s22: B 34 objects,
objF1 0.865 vs A 32, 0.806); `regular` vs `alternate` changed no objF1 or count at all (ΔDSB ≤ 0.0003). Pre-registered
safety note (a condition where the chosen cell lowers otsu+dtws objF1 by > 0.05 vs A): none, trivially, because the chosen
cell is A itself.

Not decisive under the rule, but material for the non-default configs (per-condition objF1 means, n = 3 each):

* **D18 hurts the fixed-threshold configs.** global+cc / global+dtws on brightfield-like `+inv`: 0.000 with D18 vs 0.992 /
  0.988 without; uneven-illumination 0.818 / 0.800 vs 0.933 / 0.929. Mechanism [H]: the opening of the smoothed copy lies
  higher than the opening of the noisy channel, so top-hat amplitudes shrink and fall below the absolute threshold 100
  (with D18, 5–9 objects detected of 40 on brightfield `+inv`).
* **D18 helps the adaptive configs.** adaptive-mean+dtws / adaptive-gaussian+dtws on very-noisy: 0.421 / 0.430 with D18 vs
  0.245 / 0.215 without (both still over-segment: +106 to +292 objects); brightfield `+inv` 1.000 / 1.000 vs 0.652 / 0.797.
* Earlier single-image observations were **not reproduced** on the tuning seeds for otsu+dtws: uneven-illumination objF1 is
  1.000 with and without D18 (DSB 0.953 vs 0.945); touching objF1 0.815 (D18) vs 0.834 (no D18), the same direction as the
  touching_s1 observation but within seed-to-seed SD (0.031–0.040).

## 3. Headline results (test split, pipeline 1.1.0 as shipped; identical in 1.2.0)

* **docs/23 acceptance (baseline condition): met.** Best pipeline objF1 1.000 and count error 0 (|error| ≤ 5 % required) —
  otsu+cc and otsu+dtws tie at objF1 1.000, DSB 1.000 on all 3 seeds. DSB = 1 means every matched IoU > 0.95; on
  baseline_s11 the minimum matched IoU is 0.959 (median 0.979). This ceiling reflects how easy the simulator's baseline is.
* **Default otsu+dtws over all 39 images:** objF1 0.985 ± 0.050 (SD across all 39 images) [95% CI 0.967, 0.998 treating
  images as exchangeable across conditions; 0.974, 0.994 stratified by condition], DSB 0.937 ± 0.112, Dice 0.985 ± 0.010,
  0.6 merges and 0 splits per image, count error −0.7 ± 2.2 per image (brightfield-like scored with `+inv`). Run as-is on
  brightfield-like it fails completely there (objF1 0.000), giving an all-image mean of 0.908 ± 0.270.
* **Default per condition:** objF1 1.000 on 11 of 13 conditions; touching 0.864 ± 0.132 (DSB 0.704 ± 0.226, 4.0 merges,
  count −5.7 of 40) and touching-mild 0.938 ± 0.042 (DSB 0.772 ± 0.086). Blur lowers DSB (blurred 0.841 ± 0.020) without
  changing objF1: boundaries are displaced, objects are still found.
* **Pixel Dice does not rank the methods for counting:** on touching, otsu+cc and otsu+dtws have the same Dice 0.987 but
  objF1 0.413 vs 0.864 (§5) — the Maier-Hein 2024 [E] point, reproduced.

## 4. Analysis

**CC vs DT-watershed** (paired by image, §5). Watershed never reduces the 39-image mean objF1: Δ objF1 (dtws − CC) over all 39
images is +0.054 to +0.063 for every threshold method, driven entirely by touching (+0.19 to +0.58) and touching-mild
(+0.04 to +0.24); on dense, Δ = 0 except triangle (+0.13). Per condition, the only decrease is global on
uneven-illumination (0.910 → 0.901, Δ −0.009). Splits stay 0 for every Otsu/Triangle/adaptive config — at α = 0.4
the separation fails by under-splitting (merges), not over-splitting.

**α sweep** (exploratory, on the test split, therefore **not** a basis for changing α). For every watershed config objF1 on
touching is non-decreasing in α ∈ {0.3, 0.4, 0.5} (otsu+dtws 0.559 → 0.864 → 0.952; count error −18.7 → −5.7 → −1.7),
no splits appear at 0.5 on these conditions, and dense is unaffected (except triangle). A change of the frozen α would need a
tuning-set study with an over-splitting condition (elongated/irregular nuclei, which the generator does not yet produce) and a
fresh test set, because these test seeds have now been seen.

**Threshold methods.** Otsu (CC or dtws) ranks first (objF1, then DSB) on 10 of 13 conditions and reaches objF1 1.000 on 11. Triangle under-segments boundaries throughout
(overall DSB 0.35 / 0.39 for CC / dtws, median relative area error ≈ 0.41 on dense/touching) and collapses on blurred (objF1 0.11–0.12).
Adaptive mean/gaussian (block 51, C −5) explode on very-noisy (+106 / +111 objects, objF1 ≈ 0.43) but adaptive-gaussian+dtws
is the only config that separates all touching nuclei (objF1 1.000 on touching and touching-mild). Global 100 fails on
brightfield `+inv` (objF1 0.000, see the D18 interaction in §2) and loses DSB on blurred (0.478).

### Failure modes (with example images)

| failure | where (test images) | evidence |
|---|---|---|
| merged touching nuclei (under-split) | touching_s11 (otsu+dtws 29/40, 7 merges, objF1 0.725), touching_s13, touching-mild_s13 | §5 worst-images table |
| brightfield polarity not inverted | brightfield-like_s11–s13, every config as-is: objF1 0.000 | §5 brightfield table |
| fixed threshold × D18 amplitude loss | brightfield-like_s11–s13 global+cc+inv / global+dtws+inv: objF1 0.000 | §5; §2 tuning |
| noise → fragments with adaptive thresholds | very-noisy_s11–s13 adaptive-*: +106 to +111 objects | §5 very-noisy table |
| boundary displacement under blur | blurred_s11–s13: objF1 1.000 but DSB 0.82–0.86 (otsu); Triangle objF1 ≈ 0.1 | §5 blurred table |
| uneven illumination with fixed threshold | uneven-illumination_s11–s13 global+*: objF1 0.90–0.91 | §5 |

## Limitations (read before quoting any number)

1. **Synthetic only.** Simplified SIMCEP-style images: perturbed ellipses, quadratic shading, Poisson + Gaussian noise. Exact
   labels exist only because the simulator defines them; the label boundary coincides with the rendered intensity edge, which
   makes the boundary metrics (DSB, Dice) optimistic. Real annotations have inter-observer error (Coelho 2009 [E]).
2. **n = 3 seeds per condition.** SDs are from 3 values; the bootstrap over 3 values has at most 10 distinct resamples and
   equals [min, max] in all 280 objF1/DSB cells of §5, so it is shown as a range — reported because docs/23 asks for it, not
   a valid 95 % interval (the statistics review simulated ≈ 74 % coverage). The 39-image overall CIs come in two forms: the
   stored one treats the images as exchangeable across conditions (resamples can drop a condition); the stratified one holds
   this condition mix fixed but, with 3 images per stratum, is likely too narrow. Neither transfers to another condition mix.
3. **Results do not transfer.** No real microscopy image was evaluated; the BBBC039 protocol (docs/23 step 6) is user-run in
   the app. Calibration is in pixels; these numbers are not biological measurements.
4. **One factor at a time.** Interactions (e.g. touching × noise, illumination × brightfield) are untested.
5. **Seen test set.** The α sweep and failure analysis were done on the test seeds; any change prompted by them must be
   decided on tuning seeds and confirmed on new test seeds.
6. **Platform.** Determinism holds for this build/platform (Node v22.23.5, OpenCV.js 4.12.0 Wasm); jpeg-artifact pixels depend
   on the JPEG decoder (§1).

## 5. Tables (generated)

<!-- generated by: node benchmarks/validation-tables.mjs benchmarks/results/validation-1.1.0.json -->
Source: `benchmarks/results/validation-1.1.0.json` — split test, seeds 11, 12, 13, pipelineVersion 1.1.0, OpenCV 4.12.0, Node v22.23.5. All values [measured, synthetic].

### Overall per configuration (macro over all images of the split)

Brightfield-like images scored with the `+inv` variant (pre-declared appropriate polarity); the last column repeats objF1 with brightfield-like run as-is. SD here is over all 39 images and is dominated by between-condition differences; it is not a seed-to-seed (sampling) SD. Two bootstrap 95% CIs of the mean (B = 10000, seed 20261203): **[CI, exchangeable]** (stored in the results file) resamples the 39 images freely, i.e. treats them as exchangeable across conditions; **[CI, stratified]** resamples within each condition and so holds this condition mix fixed; with only 3 images per condition it inherits the plug-in variance factor (n − 1)/n = 2/3 and is likely too narrow. Neither describes performance on another condition mix.

| config | n | objF1 mean ± SD [95% CI, exchangeable] | objF1 [95% CI, stratified] | DSB [95% CI, exchangeable] | Dice | merges / img | splits / img | count error / img | objF1 (brightfield as-is) |
|---|---|---|---|---|---|---|---|---|---|
| global+cc | 39 | 0.848 ± 0.304 [0.748, 0.935] | [0.836, 0.859] | 0.629 ± 0.289 [0.537, 0.715] | 0.867 ± 0.248 | 1.3 ± 3.2 | 0.1 ± 0.4 | -5.4 ± 10.6 | 0.848 ± 0.304 |
| global+dtws | 39 | 0.909 ± 0.268 [0.813, 0.984] | [0.904, 0.914] | 0.701 ± 0.241 [0.622, 0.770] | 0.867 ± 0.248 | 0.3 ± 0.8 | 0.2 ± 0.6 | -3.0 ± 8.8 | 0.909 ± 0.268 |
| otsu+cc | 39 | 0.931 ± 0.171 [0.873, 0.978] | [0.918, 0.942] | 0.864 ± 0.256 [0.778, 0.936] | 0.985 ± 0.010 | 1.5 ± 3.2 | 0.0 ± 0.0 | -2.8 ± 6.8 | 0.854 ± 0.302 |
| otsu+dtws (default) | 39 | 0.985 ± 0.050 [0.967, 0.998] | [0.974, 0.994] | 0.937 ± 0.112 [0.898, 0.968] | 0.985 ± 0.010 | 0.6 ± 1.5 | 0.0 ± 0.0 | -0.7 ± 2.2 | 0.908 ± 0.270 |
| triangle+cc | 39 | 0.790 ± 0.289 [0.696, 0.875] | [0.780, 0.801] | 0.349 ± 0.190 [0.289, 0.407] | 0.825 ± 0.062 | 3.4 ± 3.3 | 0.0 ± 0.0 | -4.9 ± 6.7 | 0.714 ± 0.352 |
| triangle+dtws | 39 | 0.853 ± 0.280 [0.760, 0.934] | [0.841, 0.864] | 0.390 ± 0.192 [0.330, 0.449] | 0.825 ± 0.062 | 1.7 ± 3.1 | 0.0 ± 0.0 | -2.8 ± 5.6 | 0.776 ± 0.358 |
| adaptive-mean+cc | 39 | 0.873 ± 0.236 [0.795, 0.941] | [0.863, 0.883] | 0.593 ± 0.234 [0.518, 0.662] | 0.915 ± 0.033 | 1.5 ± 3.2 | 0.0 ± 0.0 | 5.4 ± 30.3 | 0.797 ± 0.329 |
| adaptive-mean+dtws | 39 | 0.928 ± 0.163 [0.874, 0.974] | [0.919, 0.938] | 0.641 ± 0.175 [0.584, 0.692] | 0.915 ± 0.033 | 0.9 ± 2.2 | 0.0 ± 0.0 | 7.2 ± 29.1 | 0.851 ± 0.297 |
| adaptive-gaussian+cc | 39 | 0.893 ± 0.216 [0.821, 0.955] | [0.881, 0.902] | 0.780 ± 0.278 [0.689, 0.861] | 0.966 ± 0.024 | 1.4 ± 3.4 | 0.0 ± 0.0 | 6.2 ± 31.2 | 0.817 ± 0.321 |
| adaptive-gaussian+dtws | 39 | 0.955 ± 0.156 [0.896, 0.999] | [0.953, 0.956] | 0.872 ± 0.190 [0.807, 0.925] | 0.966 ± 0.024 | 0.0 ± 0.0 | 0.0 ± 0.0 | 8.6 ± 29.9 | 0.878 ± 0.301 |

### Per configuration × condition

Each cell: mean ± SD over the seeds (n = 3 images) and, in brackets, the seeded percentile bootstrap stored in the results file. With n = 3 that bootstrap has at most 10 distinct resamples and **equals [min, max] of the 3 seeds** in 280 of 280 objF1/DSB cells here, so the brackets are a range, **not** a 95% confidence interval (a simulation by the statistics reviewer found ≈ 74% coverage) — shown because the protocol asks for it.

#### baseline

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.848 ± 0.012 [0.836, 0.859] | 0.957 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.077 ± 0.013 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.848 ± 0.012 [0.836, 0.859] | 0.957 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.077 ± 0.013 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 1.000 ± 0.000 [1.000, 1.000] | 0.991 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.005 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 1.000 ± 0.000 [1.000, 1.000] | 0.991 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.005 |
| triangle+cc | 0.936 ± 0.022 [0.923, 0.962] | 0.393 ± 0.021 [0.377, 0.417] | 0.830 ± 0.002 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.418 ± 0.005 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.446 ± 0.005 [0.440, 0.451] | 0.830 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.418 ± 0.006 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.744 ± 0.013 [0.731, 0.758] | 0.924 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.166 ± 0.002 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.744 ± 0.013 [0.731, 0.758] | 0.924 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.166 ± 0.002 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.940 ± 0.005 [0.936, 0.945] | 0.977 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.046 ± 0.001 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.940 ± 0.005 [0.936, 0.945] | 0.977 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.046 ± 0.001 |

#### blurred

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.478 ± 0.015 [0.461, 0.488] | 0.857 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.240 ± 0.026 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.478 ± 0.015 [0.461, 0.488] | 0.857 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.240 ± 0.026 |
| otsu+cc | 0.945 ± 0.020 [0.923, 0.962] | 0.747 ± 0.042 [0.716, 0.795] | 0.953 ± 0.002 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.098 ± 0.016 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.841 ± 0.020 [0.818, 0.858] | 0.953 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.098 ± 0.016 |
| triangle+cc | 0.109 ± 0.053 [0.056, 0.162] | 0.006 ± 0.003 [0.003, 0.009] | 0.647 ± 0.002 | 6.0 ± 1.0 | 0.0 ± 0.0 | -6.7 ± 1.2 | 0.952 ± 0.011 |
| triangle+dtws | 0.122 ± 0.063 [0.055, 0.179] | 0.007 ± 0.004 [0.003, 0.010] | 0.647 ± 0.002 | 4.0 ± 2.0 | 0.0 ± 0.0 | -4.3 ± 2.5 | 0.954 ± 0.011 |
| adaptive-mean+cc | 0.936 ± 0.022 [0.923, 0.962] | 0.381 ± 0.015 [0.367, 0.397] | 0.833 ± 0.004 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.413 ± 0.010 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.438 ± 0.012 [0.429, 0.451] | 0.833 ± 0.004 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.405 ± 0.011 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.763 ± 0.008 [0.754, 0.771] | 0.931 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.142 ± 0.001 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.763 ± 0.008 [0.754, 0.771] | 0.931 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.142 ± 0.001 |

#### blurred-mild

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.729 ± 0.008 [0.719, 0.736] | 0.927 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.131 ± 0.020 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.729 ± 0.008 [0.719, 0.736] | 0.927 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.131 ± 0.020 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.972 ± 0.010 [0.960, 0.978] | 0.981 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.030 ± 0.009 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.972 ± 0.010 [0.960, 0.978] | 0.981 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.030 ± 0.009 |
| triangle+cc | 0.855 ± 0.063 [0.800, 0.923] | 0.185 ± 0.026 [0.158, 0.210] | 0.758 ± 0.002 | 3.7 ± 1.5 | 0.0 ± 0.0 | -3.7 ± 1.5 | 0.652 ± 0.016 |
| triangle+dtws | 0.936 ± 0.022 [0.923, 0.962] | 0.214 ± 0.015 [0.201, 0.230] | 0.758 ± 0.002 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.655 ± 0.012 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.618 ± 0.010 [0.611, 0.630] | 0.891 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.253 ± 0.006 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.618 ± 0.010 [0.611, 0.630] | 0.891 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.253 ± 0.006 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.861 ± 0.007 [0.854, 0.869] | 0.958 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.088 ± 0.001 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.861 ± 0.007 [0.854, 0.869] | 0.958 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.088 ± 0.001 |

#### brightfield-like

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | -40.0 ± 0.0 | — ± — |
| global+cc+inv | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.029 ± 0.018 | 0.0 ± 0.0 | 1.0 ± 1.0 | -33.3 ± 3.1 | — ± — |
| global+dtws | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | -40.0 ± 0.0 | — ± — |
| global+dtws+inv | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.028 ± 0.017 | 0.0 ± 0.0 | 1.7 ± 1.5 | -32.7 ± 3.5 | — ± — |
| otsu+cc | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.008 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | -17.7 ± 6.8 | — ± — |
| otsu+cc+inv | 1.000 ± 0.000 [1.000, 1.000] | 0.997 ± 0.003 [0.995, 1.000] | 0.988 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.002 |
| otsu+dtws | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.008 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | -15.0 ± 6.9 | — ± — |
| otsu+dtws+inv | 1.000 ± 0.000 [1.000, 1.000] | 0.997 ± 0.003 [0.995, 1.000] | 0.988 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.002 |
| triangle+cc | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.043 ± 0.005 | 0.0 ± 0.0 | 0.0 ± 0.0 | -15.0 ± 6.0 | — ± — |
| triangle+cc+inv | 0.987 ± 0.022 [0.962, 1.000] | 0.646 ± 0.033 [0.608, 0.667] | 0.899 ± 0.001 | 0.3 ± 0.6 | 0.0 ± 0.0 | -0.3 ± 0.6 | 0.224 ± 0.004 |
| triangle+dtws | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.043 ± 0.005 | 0.0 ± 0.0 | 0.0 ± 0.0 | -12.7 ± 8.0 | — ± — |
| triangle+dtws+inv | 1.000 ± 0.000 [1.000, 1.000] | 0.663 ± 0.005 [0.657, 0.667] | 0.899 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.223 ± 0.003 |
| adaptive-mean+cc | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.017 ± 0.004 | 0.0 ± 0.0 | 0.0 ± 0.0 | -12.3 ± 5.1 | — ± — |
| adaptive-mean+cc+inv | 0.996 ± 0.007 [0.988, 1.000] | 0.788 ± 0.014 [0.773, 0.802] | 0.938 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.3 ± 0.6 | 0.135 ± 0.005 |
| adaptive-mean+dtws | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.017 ± 0.004 | 0.0 ± 0.0 | 0.0 ± 0.0 | -7.3 ± 7.1 | — ± — |
| adaptive-mean+dtws+inv | 0.996 ± 0.007 [0.988, 1.000] | 0.788 ± 0.014 [0.773, 0.802] | 0.938 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.3 ± 0.6 | 0.135 ± 0.005 |
| adaptive-gaussian+cc | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.009 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | -5.3 ± 6.0 | — ± — |
| adaptive-gaussian+cc+inv | 0.992 ± 0.007 [0.988, 1.000] | 0.982 ± 0.011 [0.976, 0.995] | 0.986 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.7 ± 0.6 | 0.020 ± 0.003 |
| adaptive-gaussian+dtws | 0.000 ± 0.000 [0.000, 0.000] | 0.000 ± 0.000 [0.000, 0.000] | 0.009 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 2.3 ± 7.1 | — ± — |
| adaptive-gaussian+dtws+inv | 0.992 ± 0.007 [0.988, 1.000] | 0.982 ± 0.011 [0.976, 0.995] | 0.986 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.7 ± 0.6 | 0.020 ± 0.003 |

#### dense

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.846 ± 0.007 [0.838, 0.850] | 0.956 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.082 ± 0.007 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.846 ± 0.007 [0.838, 0.850] | 0.956 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.082 ± 0.007 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.999 ± 0.001 [0.998, 1.000] | 0.991 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.002 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.999 ± 0.001 [0.998, 1.000] | 0.991 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.002 |
| triangle+cc | 0.866 ± 0.039 [0.824, 0.902] | 0.343 ± 0.025 [0.316, 0.366] | 0.831 ± 0.001 | 7.3 ± 2.5 | 0.0 ± 0.0 | -8.3 ± 1.5 | 0.412 ± 0.004 |
| triangle+dtws | 0.994 ± 0.010 [0.983, 1.000] | 0.443 ± 0.008 [0.434, 0.448] | 0.831 ± 0.001 | 0.3 ± 0.6 | 0.0 ± 0.0 | -0.3 ± 0.6 | 0.410 ± 0.001 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.774 ± 0.011 [0.765, 0.786] | 0.934 ± 0.004 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.142 ± 0.008 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.774 ± 0.011 [0.765, 0.786] | 0.934 ± 0.004 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.142 ± 0.008 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.953 ± 0.012 [0.940, 0.963] | 0.979 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.040 ± 0.004 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.953 ± 0.012 [0.940, 0.963] | 0.979 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.040 ± 0.004 |

#### jpeg-artifact

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.853 ± 0.002 [0.852, 0.855] | 0.957 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.075 ± 0.011 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.853 ± 0.002 [0.852, 0.855] | 0.957 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.075 ± 0.011 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 1.000 ± 0.000 [1.000, 1.000] | 0.991 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.015 ± 0.004 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 1.000 ± 0.000 [1.000, 1.000] | 0.991 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.015 ± 0.004 |
| triangle+cc | 0.936 ± 0.022 [0.923, 0.962] | 0.388 ± 0.016 [0.377, 0.407] | 0.829 ± 0.001 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.419 ± 0.004 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.440 ± 0.002 [0.438, 0.443] | 0.829 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.418 ± 0.003 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.738 ± 0.009 [0.728, 0.747] | 0.922 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.172 ± 0.003 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.738 ± 0.009 [0.728, 0.747] | 0.922 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.172 ± 0.003 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.936 ± 0.003 [0.933, 0.938] | 0.975 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.050 ± 0.002 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.936 ± 0.003 [0.933, 0.938] | 0.975 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.050 ± 0.002 |

#### noisy

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.872 ± 0.005 [0.866, 0.876] | 0.961 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.069 ± 0.011 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.872 ± 0.005 [0.866, 0.876] | 0.961 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.069 ± 0.011 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.998 ± 0.003 [0.995, 1.000] | 0.990 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.015 ± 0.004 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.998 ± 0.003 [0.995, 1.000] | 0.990 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.015 ± 0.004 |
| triangle+cc | 0.962 ± 0.000 [0.962, 0.962] | 0.479 ± 0.005 [0.473, 0.481] | 0.852 ± 0.001 | 1.0 ± 0.0 | 0.0 ± 0.0 | -1.0 ± 0.0 | 0.352 ± 0.006 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.516 ± 0.004 [0.511, 0.519] | 0.852 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.351 ± 0.007 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.747 ± 0.007 [0.740, 0.755] | 0.926 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.165 ± 0.003 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.747 ± 0.007 [0.740, 0.755] | 0.926 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.165 ± 0.003 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.946 ± 0.005 [0.940, 0.951] | 0.977 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.046 ± 0.002 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.946 ± 0.005 [0.940, 0.951] | 0.977 ± 0.000 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.046 ± 0.002 |

#### sparse

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.861 ± 0.028 [0.835, 0.891] | 0.958 ± 0.007 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.072 ± 0.025 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.861 ± 0.028 [0.835, 0.891] | 0.958 ± 0.007 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.072 ± 0.025 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.996 ± 0.007 [0.988, 1.000] | 0.991 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.005 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.996 ± 0.007 [0.988, 1.000] | 0.991 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.014 ± 0.005 |
| triangle+cc | 0.966 ± 0.060 [0.897, 1.000] | 0.412 ± 0.054 [0.351, 0.450] | 0.829 ± 0.006 | 0.3 ± 0.6 | 0.0 ± 0.0 | -0.3 ± 0.6 | 0.411 ± 0.020 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.439 ± 0.010 [0.430, 0.450] | 0.829 ± 0.006 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.411 ± 0.020 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.734 ± 0.016 [0.715, 0.743] | 0.920 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.172 ± 0.013 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.734 ± 0.016 [0.715, 0.743] | 0.920 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.172 ± 0.013 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.939 ± 0.010 [0.930, 0.950] | 0.976 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.049 ± 0.004 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.939 ± 0.010 [0.930, 0.950] | 0.976 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.049 ± 0.004 |

#### touching

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 0.399 ± 0.146 [0.231, 0.492] | 0.149 ± 0.047 [0.096, 0.185] | 0.960 ± 0.002 | 9.7 ± 2.5 | 0.0 ± 0.0 | -22.7 ± 4.7 | 0.098 ± 0.040 |
| global+dtws | 0.957 ± 0.037 [0.935, 1.000] | 0.752 ± 0.087 [0.684, 0.850] | 0.960 ± 0.002 | 1.7 ± 1.5 | 0.0 ± 0.0 | -2.0 ± 1.7 | 0.071 ± 0.006 |
| otsu+cc | 0.413 ± 0.159 [0.231, 0.525] | 0.162 ± 0.047 [0.109, 0.196] | 0.987 ± 0.002 | 9.7 ± 2.5 | 0.0 ± 0.0 | -23.0 ± 4.6 | 0.020 ± 0.007 |
| otsu+dtws | 0.864 ± 0.132 [0.725, 0.987] | 0.704 ± 0.226 [0.475, 0.927] | 0.987 ± 0.002 | 4.0 ± 3.0 | 0.0 ± 0.0 | -5.7 ± 5.0 | 0.017 ± 0.004 |
| triangle+cc | 0.243 ± 0.075 [0.157, 0.295] | 0.064 ± 0.023 [0.038, 0.080] | 0.849 ± 0.003 | 9.7 ± 2.5 | 0.0 ± 0.0 | -23.3 ± 5.1 | 0.415 ± 0.015 |
| triangle+dtws | 0.432 ± 0.128 [0.295, 0.548] | 0.133 ± 0.052 [0.080, 0.184] | 0.849 ± 0.003 | 8.3 ± 3.5 | 0.0 ± 0.0 | -18.3 ± 0.6 | 0.391 ± 0.015 |
| adaptive-mean+cc | 0.320 ± 0.111 [0.192, 0.393] | 0.120 ± 0.036 [0.078, 0.144] | 0.952 ± 0.004 | 9.7 ± 2.5 | 0.0 ± 0.0 | -22.7 ± 4.7 | 0.181 ± 0.012 |
| adaptive-mean+dtws | 0.787 ± 0.119 [0.704, 0.923] | 0.513 ± 0.178 [0.379, 0.715] | 0.952 ± 0.004 | 6.0 ± 3.6 | 0.0 ± 0.0 | -6.7 ± 4.0 | 0.093 ± 0.016 |
| adaptive-gaussian+cc | 0.421 ± 0.145 [0.255, 0.516] | 0.174 ± 0.035 [0.135, 0.201] | 0.971 ± 0.005 | 10.7 ± 2.5 | 0.0 ± 0.0 | -20.7 ± 3.8 | 0.063 ± 0.018 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.913 ± 0.025 [0.884, 0.933] | 0.971 ± 0.005 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.027 ± 0.009 |

#### touching-mild

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 0.720 ± 0.075 [0.667, 0.806] | 0.392 ± 0.085 [0.323, 0.487] | 0.959 ± 0.004 | 7.7 ± 0.6 | 0.0 ± 0.0 | -11.7 ± 3.2 | 0.087 ± 0.027 |
| global+dtws | 0.961 ± 0.035 [0.921, 0.987] | 0.730 ± 0.074 [0.662, 0.809] | 0.959 ± 0.004 | 2.0 ± 1.0 | 0.0 ± 0.0 | -2.3 ± 1.5 | 0.075 ± 0.025 |
| otsu+cc | 0.749 ± 0.074 [0.697, 0.833] | 0.457 ± 0.084 [0.397, 0.553] | 0.989 ± 0.000 | 7.7 ± 0.6 | 0.0 ± 0.0 | -11.7 ± 3.2 | 0.017 ± 0.004 |
| otsu+dtws | 0.938 ± 0.042 [0.892, 0.974] | 0.772 ± 0.086 [0.698, 0.866] | 0.989 ± 0.000 | 3.3 ± 1.2 | 0.0 ± 0.0 | -4.0 ± 2.0 | 0.016 ± 0.004 |
| triangle+cc | 0.567 ± 0.037 [0.545, 0.609] | 0.185 ± 0.016 [0.172, 0.203] | 0.842 ± 0.004 | 8.0 ± 0.0 | 0.0 ± 0.0 | -13.0 ± 1.7 | 0.408 ± 0.008 |
| triangle+dtws | 0.602 ± 0.080 [0.545, 0.694] | 0.202 ± 0.038 [0.179, 0.246] | 0.842 ± 0.004 | 7.7 ± 0.6 | 0.0 ± 0.0 | -11.7 ± 3.2 | 0.410 ± 0.008 |
| adaptive-mean+cc | 0.671 ± 0.073 [0.606, 0.750] | 0.345 ± 0.075 [0.286, 0.429] | 0.942 ± 0.002 | 7.7 ± 0.6 | 0.0 ± 0.0 | -11.7 ± 3.2 | 0.165 ± 0.011 |
| adaptive-mean+dtws | 0.851 ± 0.061 [0.811, 0.921] | 0.520 ± 0.061 [0.479, 0.591] | 0.942 ± 0.002 | 5.3 ± 1.2 | 0.0 ± 0.0 | -5.7 ± 1.5 | 0.146 ± 0.011 |
| adaptive-gaussian+cc | 0.774 ± 0.052 [0.735, 0.833] | 0.486 ± 0.044 [0.453, 0.536] | 0.977 ± 0.002 | 7.0 ± 0.0 | 0.0 ± 0.0 | -10.3 ± 2.1 | 0.044 ± 0.005 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.941 ± 0.014 [0.931, 0.957] | 0.977 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.031 ± 0.003 |

#### uneven-illumination

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 0.910 ± 0.026 [0.883, 0.935] | 0.541 ± 0.063 [0.469, 0.585] | 0.859 ± 0.021 | 0.0 ± 0.0 | 0.7 ± 0.6 | -2.3 ± 1.2 | 0.161 ± 0.024 |
| global+dtws | 0.901 ± 0.040 [0.857, 0.935] | 0.540 ± 0.065 [0.465, 0.585] | 0.859 ± 0.021 | 0.0 ± 0.0 | 0.7 ± 0.6 | -2.3 ± 1.2 | 0.160 ± 0.022 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.932 ± 0.011 [0.925, 0.944] | 0.980 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.024 ± 0.007 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.932 ± 0.011 [0.925, 0.944] | 0.980 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.024 ± 0.007 |
| triangle+cc | 0.936 ± 0.022 [0.923, 0.962] | 0.397 ± 0.021 [0.380, 0.421] | 0.833 ± 0.003 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.411 ± 0.010 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.452 ± 0.008 [0.443, 0.458] | 0.833 ± 0.003 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.410 ± 0.010 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.756 ± 0.002 [0.754, 0.758] | 0.927 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.163 ± 0.002 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.756 ± 0.002 [0.754, 0.758] | 0.927 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.163 ± 0.002 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.958 ± 0.005 [0.954, 0.963] | 0.980 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.038 ± 0.005 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.958 ± 0.005 [0.954, 0.963] | 0.980 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.038 ± 0.005 |

#### uneven-illumination-mild

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.738 ± 0.035 [0.697, 0.760] | 0.932 ± 0.007 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.132 ± 0.020 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.738 ± 0.035 [0.697, 0.760] | 0.932 ± 0.007 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.132 ± 0.020 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.986 ± 0.004 [0.982, 0.990] | 0.989 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.016 ± 0.005 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.986 ± 0.004 [0.982, 0.990] | 0.989 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.016 ± 0.005 |
| triangle+cc | 0.936 ± 0.022 [0.923, 0.962] | 0.399 ± 0.015 [0.390, 0.417] | 0.833 ± 0.002 | 1.7 ± 0.6 | 0.0 ± 0.0 | -1.7 ± 0.6 | 0.407 ± 0.009 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.454 ± 0.004 [0.451, 0.458] | 0.833 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.405 ± 0.007 |
| adaptive-mean+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.751 ± 0.005 [0.746, 0.755] | 0.925 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.165 ± 0.003 |
| adaptive-mean+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.751 ± 0.005 [0.746, 0.755] | 0.925 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.165 ± 0.003 |
| adaptive-gaussian+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.947 ± 0.006 [0.943, 0.954] | 0.978 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.044 ± 0.002 |
| adaptive-gaussian+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.947 ± 0.006 [0.943, 0.954] | 0.978 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.044 ± 0.002 |

#### very-noisy

| config | objF1 [bootstrap range, n = 3, not a CI] | DSB [bootstrap range, n = 3, not a CI] | Dice | merges | splits | count error | median rel. area error |
|---|---|---|---|---|---|---|---|
| global+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.868 ± 0.009 [0.857, 0.873] | 0.959 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.074 ± 0.009 |
| global+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.868 ± 0.009 [0.857, 0.873] | 0.959 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.074 ± 0.009 |
| otsu+cc | 1.000 ± 0.000 [1.000, 1.000] | 0.979 ± 0.010 [0.970, 0.990] | 0.983 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.016 ± 0.002 |
| otsu+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.979 ± 0.010 [0.970, 0.990] | 0.983 ± 0.001 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.016 ± 0.002 |
| triangle+cc | 0.975 ± 0.022 [0.962, 1.000] | 0.635 ± 0.038 [0.605, 0.678] | 0.899 ± 0.002 | 0.7 ± 0.6 | 0.0 ± 0.0 | -0.7 ± 0.6 | 0.227 ± 0.005 |
| triangle+dtws | 1.000 ± 0.000 [1.000, 1.000] | 0.667 ± 0.012 [0.654, 0.678] | 0.899 ± 0.002 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.0 ± 0.0 | 0.227 ± 0.005 |
| adaptive-mean+cc | 0.431 ± 0.027 [0.406, 0.460] | 0.211 ± 0.015 [0.195, 0.226] | 0.858 ± 0.008 | 0.0 ± 0.0 | 0.0 ± 0.0 | 106.0 ± 11.5 | 0.154 ± 0.005 |
| adaptive-mean+dtws | 0.431 ± 0.027 [0.406, 0.460] | 0.211 ± 0.015 [0.195, 0.226] | 0.858 ± 0.009 | 0.0 ± 0.0 | 0.0 ± 0.0 | 106.0 ± 11.5 | 0.154 ± 0.005 |
| adaptive-gaussian+cc | 0.420 ± 0.017 [0.400, 0.430] | 0.250 ± 0.012 [0.235, 0.257] | 0.898 ± 0.006 | 0.0 ± 0.0 | 0.0 ± 0.0 | 110.7 ± 8.1 | 0.044 ± 0.002 |
| adaptive-gaussian+dtws | 0.420 ± 0.017 [0.400, 0.430] | 0.250 ± 0.012 [0.235, 0.257] | 0.898 ± 0.006 | 0.0 ± 0.0 | 0.0 ± 0.0 | 110.7 ± 8.1 | 0.044 ± 0.002 |

### α sweep (watershed marker fraction; exploratory, test split, not used to choose anything)

| config | condition | α = 0.3 objF1 / DSB / count err | α = 0.4 (frozen) | α = 0.5 |
|---|---|---|---|---|
| adaptive-gaussian+dtws | dense | 1.000 ± 0.000 / 0.953 / 0.0 | 1.000 ± 0.000 / 0.953 / 0.0 | 1.000 ± 0.000 / 0.953 / 0.0 |
| adaptive-gaussian+dtws | touching | 0.969 ± 0.042 / 0.826 / -1.7 | 1.000 ± 0.000 / 0.913 / 0.0 | 1.000 ± 0.000 / 0.913 / 0.0 |
| adaptive-gaussian+dtws | touching-mild | 0.974 ± 0.013 / 0.824 / -2.0 | 1.000 ± 0.000 / 0.941 / 0.0 | 1.000 ± 0.000 / 0.941 / 0.0 |
| adaptive-mean+dtws | dense | 1.000 ± 0.000 / 0.774 / 0.0 | 1.000 ± 0.000 / 0.774 / 0.0 | 1.000 ± 0.000 / 0.774 / 0.0 |
| adaptive-mean+dtws | touching | 0.523 ± 0.171 / 0.214 / -16.0 | 0.787 ± 0.119 / 0.513 / -6.7 | 0.952 ± 0.053 / 0.757 / -1.7 |
| adaptive-mean+dtws | touching-mild | 0.717 ± 0.029 / 0.365 / -10.3 | 0.851 ± 0.061 / 0.520 / -5.7 | 0.983 ± 0.030 / 0.776 / -0.7 |
| global+dtws | dense | 1.000 ± 0.000 / 0.846 / 0.0 | 1.000 ± 0.000 / 0.846 / 0.0 | 1.000 ± 0.000 / 0.846 / 0.0 |
| global+dtws | touching | 0.831 ± 0.144 / 0.549 / -7.7 | 0.957 ± 0.037 / 0.752 / -2.0 | 0.983 ± 0.030 / 0.827 / -0.7 |
| global+dtws | touching-mild | 0.863 ± 0.029 / 0.570 / -6.7 | 0.961 ± 0.035 / 0.730 / -2.3 | 0.983 ± 0.030 / 0.824 / -0.7 |
| otsu+dtws | dense | 1.000 ± 0.000 / 0.999 / 0.0 | 1.000 ± 0.000 / 0.999 / 0.0 | 1.000 ± 0.000 / 0.999 / 0.0 |
| otsu+dtws | touching | 0.559 ± 0.144 / 0.242 / -18.7 | 0.864 ± 0.132 / 0.704 / -5.7 | 0.952 ± 0.053 / 0.902 / -1.7 |
| otsu+dtws | touching-mild | 0.798 ± 0.072 / 0.523 / -10.0 | 0.938 ± 0.042 / 0.772 / -4.0 | 0.978 ± 0.037 / 0.943 / -1.0 |
| triangle+dtws | dense | 0.943 ± 0.010 / 0.399 / -3.3 | 0.994 ± 0.010 / 0.443 / -0.3 | 1.000 ± 0.000 / 0.448 / 0.0 |
| triangle+dtws | touching | 0.254 ± 0.055 / 0.067 / -23.0 | 0.432 ± 0.128 / 0.133 / -18.3 | 0.620 ± 0.281 / 0.229 / -12.0 |
| triangle+dtws | touching-mild | 0.602 ± 0.080 / 0.202 / -11.7 | 0.602 ± 0.080 / 0.202 / -11.7 | 0.670 ± 0.096 / 0.237 / -9.7 |

### CC vs distance-transform watershed (paired by image, same threshold method)

Δ = watershed − CC per image, then mean ± SD of Δ over images. Brightfield-like uses `+inv`. n = images.

| threshold | all conditions Δ objF1 (n) | Δ DSB | Δ merges | touching Δ objF1 | touching-mild Δ objF1 | dense Δ objF1 |
|---|---|---|---|---|---|---|
| global | 0.061 ± 0.163 (39) | 0.072 ± 0.181 (39) | -1.051 ± 2.615 (39) | 0.558 ± 0.133 (3) | 0.241 ± 0.063 (3) | 0.000 ± 0.000 (3) |
| otsu | 0.054 ± 0.129 (39) | 0.073 ± 0.168 (39) | -0.897 ± 2.174 (39) | 0.451 ± 0.083 (3) | 0.189 ± 0.056 (3) | 0.000 ± 0.000 (3) |
| triangle | 0.063 ± 0.072 (39) | 0.042 ± 0.036 (39) | -1.667 ± 1.896 (39) | 0.189 ± 0.196 (3) | 0.036 ± 0.045 (3) | 0.129 ± 0.042 (3) |
| adaptive-mean | 0.055 ± 0.137 (39) | 0.048 ± 0.121 (39) | -0.590 ± 1.534 (39) | 0.467 ± 0.135 (3) | 0.180 ± 0.128 (3) | 0.000 ± 0.000 (3) |
| adaptive-gaussian | 0.062 ± 0.167 (39) | 0.092 ± 0.226 (39) | -1.359 ± 3.360 (39) | 0.579 ± 0.145 (3) | 0.226 ± 0.052 (3) | 0.000 ± 0.000 (3) |

### Worst images for the default configuration (otsu+dtws; brightfield-like as `+inv`)

| image | objF1 | DSB | Dice | count pred/ref | merges | splits |
|---|---|---|---|---|---|---|
| touching_s11.png | 0.725 | 0.475 | 0.984 | 29/40 | 7 | 0 |
| touching_s13.png | 0.880 | 0.709 | 0.988 | 35/40 | 4 | 0 |
| touching-mild_s13.png | 0.892 | 0.698 | 0.989 | 34/40 | 4 | 0 |
| touching-mild_s12.png | 0.947 | 0.753 | 0.989 | 36/40 | 4 | 0 |
| touching-mild_s11.png | 0.974 | 0.866 | 0.989 | 38/40 | 2 | 0 |
| touching_s12.png | 0.987 | 0.927 | 0.988 | 39/40 | 1 | 0 |
| blurred_s11.png | 1.000 | 0.818 | 0.951 | 40/40 | 0 | 0 |
| blurred_s13.png | 1.000 | 0.847 | 0.954 | 40/40 | 0 | 0 |
