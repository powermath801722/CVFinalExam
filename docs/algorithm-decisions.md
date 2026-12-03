# Algorithm decisions — preprocessing, segmentation, instance separation, Method Advisor

**Owner:** Lumen (microscopy & segmentation). **Reviewers:** Verity (validation), Iris (OpenCV).
**Status:** v1.1 (after the pipeline.js peer review: decisions D11–D18 in docs/decision-log.md; advisor 1.2.0). v1.0 was written before any validation run. Every performance statement below is either cited, measured
(command given) or labelled as a hypothesis. **No accuracy figure for our pipelines exists yet**; those come from
`docs/validation-report.md` (Verity), run with the frozen configs in `benchmarks/configs.json`.

Evidence labels: **[E]** peer-reviewed / consensus · **[D]** official documentation · **[R]** engineering
recommendation · **[H]** hypothesis · **[U]** uncertain. Bracketed numbers such as [1] refer to entries in
[19-literature-review.md](19-literature-review.md). All measured numbers in this document are on **synthetic** images.

---

## 1. Scope and the central caveat

* No segmentation method fits all images or modalities [E] (Meijering 2012 [12]; Caicedo et al. 2019 [16]). The app
  therefore offers ten explicit, comparable classical pipelines and a rule-based **Method Advisor** that proposes a
  *suggested starting point*, never a verdict on suitability.
* A count or a mask is an **algorithm hypothesis** until compared with a reference (docs/09, docs/23). Morphology
  describes a mask, not a biological state (docs/07).
* Design target: **2-D, 8-bit, single-channel images of nuclei or round cells, ideally fluorescence**, in pixel units
  unless the user supplies a calibration with a source.

## 2. Modality coverage, polarity and calibration rules

| Modality | Physical meaning of intensity | Coverage by the 10 pipelines | Advisor behaviour |
|---|---|---|---|
| Widefield / confocal fluorescence (nuclear stain) | ∝ fluorophore amount within the linear range [E] (Waters 2009 [27]) | **Primary target.** Thresholding is physically meaningful | Default pipeline; confidence at most *medium* |
| Brightfield (dark objects on bright) | Absorption/scattering; weak for unstained cells [E] (docs/01) | Partial: needs **inversion** + background correction; Otsu/global alone ✘ (docs/21 B) | `invert: true` when polarity is dark-on-bright, or modality is brightfield and polarity unknown |
| Phase contrast | Optical path → intensity, with **halos** [E] | **Not covered reliably.** Thresholds produce rings | Explicit "generally unsuitable" message, adaptive + hole fill as a weak start, confidence *low* |
| DIC | **Gradient** of optical path (shaded relief) [E] | **Not covered.** Thresholding is inappropriate without reconstruction | Explicit warning, confidence *low* |
| Colour-stained histology (H&E, IHC) | Absorbance of several dyes | Out of design scope; luminance mixes stains | Warning, confidence *low* |
| Unknown | — | Assumes bright-on-dark | States the assumption, confidence *low* |

Rules [R] (from docs/01, docs/02 and the `microscopy-image-analysis` skill):
1. **Polarity before anything else.** All five threshold methods segment *bright* objects. Dark-on-bright images are
   inverted (`255 − I`, `cv.bitwise_not`) first; the choice is stored in the config.
2. **Channel.** For RGB-encoded fluorescence, the single channel carrying the stain is preferred to luminance
   (`Y = 0.299R + 0.587G + 0.114B` mixes channels; docs/02 §3). The advisor sets `channel` only when metadata names one.
3. **Calibration.** Results are in px / px². The advisor copies `umPerPixel` into the config **only if a
   `calibrationSource` is recorded**; otherwise it says why it did not.
4. **Intensity features** are always measured on the unprocessed analysis channel; preprocessing feeds the mask only
   (docs/04; Cromey 2010 [30]).
5. **JPEG** input is unsuitable for intensity work [E] (docs/02 §5, Cromey 2010 [30]); a warning is shown at import (R16).

## 3. Preprocessing: order, defaults and ranges

Order (docs/04) [R]: `channel → invert? → background → denoise → CLAHE → threshold → morphology → instances`.
The **same** configuration must be applied to every image that is compared (Cromey 2010 [30]; Rossner & Yamada 2004 [31]).

| Parameter | Default | Suggested range | Justification |
|---|---|---|---|
| `background.method` | `tophat` | `none` · `tophat` · `gaussianDivide` | Uneven illumination biases thresholds and intensities (Smith 2015 CIDRE [35]; Peng 2017 BaSiC [34]) [E]. Single-image top-hat approximates rolling-ball subtraction (Sternberg 1983 [7]) [E]; set-based methods (BaSiC/CIDRE) are better but need many images → future work |
| `background.radius` | 25 px | 3–200 px; **> largest object radius**, ≈ 2× expected radius | A white top-hat `I − open(I, B_r)` removes any bright structure the disk of radius *r* fits inside (opening deletes objects narrower than 2r, docs/22) [E]. 25 px keeps nuclei up to ≈ 40 px diameter with margin [R]. Too large → background estimate too smooth; too small → nuclei eroded/hollowed |
| *implementation* | octagon (D13) | — | See §3.1: the top-hat uses an octagonal structuring element of radius r (alternating 3×3 cross / 3×3 square, r erosions then r dilations), not an exact ellipse |
| `denoise.method` | `gaussian` | `none` · `gaussian` · `median` · `bilateral` | Gaussian suits read/shot-noise mixtures; median suits impulse noise; bilateral preserves edges but is slow (Tomasi & Manduchi 1998 [8]) [E] (docs/03 §4) |
| `denoise.sigma` | 1.0 | 0.5–2 (advisor uses 1.5 for noisy images) | σ ≈ 1–2 px reduces speckle objects (docs/04) [R]; **σ comparable to the gap between nuclei merges them** [E] (docs/04 "When it hurts") |
| `denoise.ksize` (median) | 3 | 3, 5, 7 | Median removes structures smaller than k/2 (docs/03) [E] |
| `clahe.enabled` | false | — | CLAHE (Zuiderveld 1994 [5]; Pizer 1987 [6]) can raise separability but creates tile seams and **invalidates intensities**; off by default so a frozen comparison is not confounded [R] |
| `clahe.clipLimit` / `tiles` | 2.0 / 8 | 1–4 / 4–16 | Conventional values (docs/04, `image-preprocessing` skill) [R] |

### 3.1 Top-hat implementation: octagon decomposition (D13) [measured, synthetic]

An exact elliptical structuring element of radius 25 costs O(r²) per pixel and made the top-hat ≈ 90% of the run time at
2048². Since pipeline 1.1.0 (D13, D14) the opening is computed as r erosions alternating a 3×3 cross and a 3×3 square,
then r dilations in mirrored order. This yields an **octagonal** structuring element: exact radius r on the axes, between
square and diamond on the diagonals, a standard polygonal approximation of a disc (Gonzalez & Woods [47], ch. 9) [E].
Cost is O(r) per pixel. It is applied at every radius so results do not change character at a size cut-off.

Measured in Node v22.23.5 with the vendored OpenCV.js 4.12.0, swapping only the top-hat call
(`node tests/adversarial/lumen/p3_tophat.mjs acc|time`). Timing: 2048² tile of the synthetic dense demo image
(1440 nuclei), otsu+dtws, minimum of 2 runs after a warm-up run. Accuracy: 9 synthetic demo images × 10 frozen configs = 90 runs, against the exact ellipse.

| Method | Background stage (ms) | Total (ms) | Σ\|Δcount\| vs exact | Area error vs exact, mean / p95 (%) | Verdict |
|---|---|---|---|---|---|
| Exact ellipse r 25 (pipeline 1.0.0) | 5518 | 6158 | 0 | 0 / 0 | reference; too slow |
| **Octagon r 25 (pipeline 1.1.0)** | **396** | 971 | **1** | **0.11 / 0.45** | **adopted** |
| Iterated ellipse r 5 × 5 | 1261 | 1824 | 0 | 0.04 / 0.20 | acceptable, 3× slower than octagon |
| Opening on a ½-size copy, upsampled | 688 | 1412 | 65 | 2.33 / 10.7 | rejected |
| Opening on a ¼-size copy, upsampled | 34 | 597 | 471 | 3.25 / 17.4 | rejected |
| Radius cap | — | — | — | — | rejected without measurement: breaks "r > largest object radius" (§3 table) and hollows large nuclei [R] |

**Limitation: the top-hat is a no-op on noisy images with zero-clipped pixels** [measured, synthetic]. The opening is a
minimum filter followed by a maximum filter. Where a radius-r neighbourhood contains a pixel at 0, the background
estimate becomes 0 and the top-hat returns the input unchanged. More generally, on noisy data the opening tracks the
**lower noise envelope** rather than the background level. On tuning seeds 21–23 (generator conditions photons 50 and 15,
falloff 0 or 0.6; 1.3–23% of pixels at 0), `tophat` gave results identical to `none` for otsu+dtws.
Estimating the opening on a Gaussian σ 2 copy (and subtracting it from the unsmoothed image) restored the correction:

| Condition (synthetic, mean of seeds 21–23, otsu+dtws, pipeline 1.1.0) | % pixels at 0 | none | tophat | tophat with σ 2 smoothed estimate |
|---|---|---|---|---|
| falloff 0.6, photons 50 | 2.39 | 0.988 / 0.914 / 0.976 | 0.988 / 0.914 / 0.976 | 1.000 / 0.940 / 0.978 |
| falloff 0.6, photons 15 | 23.22 | 1.000 / 0.889 / 0.967 | 1.000 / 0.889 / 0.967 | 1.000 / 0.884 / 0.965 |
| falloff 0, photons 50 | 1.32 | 1.000 / 1.000 / 0.989 | 1.000 / 1.000 / 0.989 | 1.000 / 0.998 / 0.989 |
| falloff 0.6, photons 200 | 0.00 | 1.000 / 0.933 / 0.978 | 1.000 / 0.945 / 0.980 | 1.000 / 0.953 / 0.981 |
| falloff 0, photons 200 | 0.00 | 1.000 / 1.000 / 0.991 | 1.000 / 1.000 / 0.991 | 1.000 / 1.000 / 0.991 |

(cells = object F1 / DSB score / Dice; `node tests/adversarial/lumen/nu/thnoise.mjs`, see §8 d for the data recipe)

The segmentation cost on this generator is small, because objects are high-contrast and Otsu tolerates 60% falloff.
The finding matters for the *meaning* of the step: under noise the "background correction" silently does nothing.
Decided (D18, Iris implements): estimate the opening on a lightly smoothed copy, with a pipeline version bump and a validation
run. The QC warning "Possible clipping at zero" (> 0.5% of pixels at 0)
already flags the images concerned.

## 4. The ten pipelines

Ten pipelines = {Global, Otsu, Triangle, Adaptive-mean, Adaptive-Gaussian} × {connected components (CC),
distance-transform watershed (DT-WS)} (docs/05 "Implementation in the app"; docs/21 D). Shared steps after the
threshold: opening (radius 1, elliptical element), hole filling (flood fill from the border), minimum area 20 px.

### 4.1 Foreground (semantic) methods

| Method | Rule | Parameters (default; range) | Works when | Fails when | Evidence |
|---|---|---|---|---|---|
| **Global** | `I > T` | `value` 100 (0–255) | Fixed acquisition, flat background, user knows T | Illumination varies; T does not transfer between images or sessions | Gonzalez & Woods [47] [E] |
| **Otsu** | `T* = argmax ω0ω1(μ0 − μ1)²` | none | Bimodal histogram, foreground ≳ 5–10% of pixels | **Sparse foreground**: measured T = 32 on 2 synthetic nuclei → 27 831 fg px vs ≈ 402 true (thresholds the noise); unimodal histograms | Otsu 1979 [1] [E]; measurement §8 |
| **Triangle** | T at max distance from the line peak → histogram tail | none | Skewed histogram with a dominant background peak (sparse objects): same image T = 69 → 441 fg px | Dense foreground (background no longer the dominant peak) → T too high, objects shrink | OpenCV `THRESH_TRIANGLE` [D] (docs/05 §3). *The original Zack et al. paper is not in our verified list [U]; cite OpenCV docs only* |
| **Adaptive mean** | `I(x) > mean_W(x) − C` | `blockSize` 51 (odd, 3–301, **> object diameter**); `C` −5 (−30…30) | Uneven illumination without background correction | Window smaller than objects → **hollow masks**; flat noisy regions pass with C ≈ 0; large uniform objects | docs/05 §4; Sauvola 2000 [11] (motivation) [E]/[R] |
| **Adaptive Gaussian** | same with Gaussian-weighted mean | as above | as above, slightly smoother boundaries | as above; poor under high noise (docs/21 B ✘) | docs/05 §4 [D]/[R] |

Note on `C`: OpenCV computes `T = mean − C`; **C = −5 means a pixel must exceed its local mean by 5 grey levels**, which
suppresses flat background regions after top-hat [R].

### 4.2 Instance methods

| Method | Rule | Parameters | Works when | Fails when | Evidence |
|---|---|---|---|---|---|
| **CC** (8-connected) | label connected foreground | connectivity 8 | Well-separated objects; exact and O(N) | **Touching objects merge** → systematic under-count, inflated area (a bias, not noise) | Malpica 1997 [4] [E]; docs/06 |
| **DT-watershed** | markers = `D ≥ α·max D` (global max, with per-component rescue, D11) on smoothed L2 distance; in-mask priority flood on −D (D12) | `alpha` 0.4 (0.2–0.7); `smoothSigma` 1.0 (0–3) | Round/convex touching nuclei with visible necks | **Over-splits** elongated or irregular cells (several DT maxima); **under-splits** pairs with wide necks; a single global α cannot serve very different object sizes in one image | Malpica 1997 [4]; Vincent & Soille 1991 [2]; Meyer 1994 [3]; Borgefors 1986 [10] [E] |

### 4.3 Touching-cell separation design [R] (revised in pipeline 1.1.0: D11, D12)
1. Distance transform `cv.distanceTransform(bin, DIST_L2, 5)` (Borgefors [10]), Gaussian-smoothed with σ = `smoothSigma`
   to suppress spurious maxima from boundary noise (Meyer [3]: over-segmentation comes from spurious minima/maxima).
2. **Markers (D11).** Seeds = `D_s ≥ α·max(D_s)`, with the maximum taken over the **whole image** (the frozen α semantics: a
   marker survives if the local thickness exceeds α times that of the thickest object). A connected component of the mask
   that receives **no** seed under this rule then gets seeds `D_s ≥ α·max_component(D_s)` (**rescue**). Markers are the
   connected components of the seed image.
   * Why not the global max alone: it **silently deletes** small objects whose thickness is below α·max. They receive no
     marker, are flooded by background, and no merge or warning is reported. On a mixed-size synthetic image
     (isolated discs r 4 and r 18; touching pairs r 4, 10, 18; `node tests/adversarial/lumen/p5_mixed.mjs`), the global rule kept
     14 of 38 objects at α 0.4 and deleted all 6 isolated small nuclei. At α 0.7 it also deleted all 8 medium-pair nuclei. Rescue kept every object.
   * Why not the per-component max alone (pipeline 1.0.0, Iris): it lowers the effective α for every merged blob,
     because the blob's own max is ≤ the image max. Measured on the synthetic touching demo image (40 nuclei; count / object F1):
     otsu+dtws 29 / 0.725 (per-component) vs 36 / 0.921 (global); triangle+dtws 21 / 0.393 vs 31 / 0.732; adaptive-mean+dtws
     30 / 0.743 vs 36 / 0.921. Rescue equals the global rule on this image.
   * Lesson: the global α rule also acts as a **hidden size filter**. Its apparently better scores on very-noisy images
     (adaptive thresholds: 283 → 40 objects) come from deleting marker-less noise specks, not from better separation. Specks
     are the job of `minArea` and the threshold, not of the separation step.
3. **Flood (D12).** A hierarchical-queue (priority) flood on the 8-bit relief `255 − D_s·255/max(D_s)`, **restricted to the
   mask**: FIFO within a level, label assigned when a pixel is queued, no background marker and no dam lines (Vincent &
   Soille [2]; Meyer [3]). It replaces `cv.watershed` because OpenCV's implementation gave **asymmetric partitions** on
   this relief. A perfectly symmetric pair of r 18 discs was split 842 / 446 px before post-processing (final 1323 / 614;
   truth ≈ 968 each), and the background marker captured ≈ 22% of the mask pixels (`node tests/adversarial/lumen/p8.mjs`).
   The likely cause is that OpenCV orders its flood by the colour difference between neighbours rather than by grey level [H]:
   not verified in the OpenCV source. The in-mask flood split the same pair 979 / 958. On the touching demo image the
   DSB score of adaptive-gaussian+dtws rose from 0.740 to 0.914, and that of global+dtws from 0.612 to 0.714.
   Combined effect of D11 + D12 over 50 runs (all demo images except un-inverted brightfield, 5 watershed pipelines; synthetic,
   one image per condition): mean object F1 0.9136 → 0.9312, mean DSB 0.706 → 0.732. Verity is to confirm this on the tuning seeds
   before the frozen test run.
   (The 1.0.0 BFS re-assignment of dam/background-captured pixels was correct *given* `cv.watershed`. Without it, mean DSB over the
   55 watershed runs on the demo images (pipeline 1.0.0) fell from 0.642 to 0.406, because every object lost its 1-px outer ring. The in-mask flood makes it unnecessary.)
4. **α = 0.4** default. Lower α → fewer splits (merges persist); higher α → more splits, and elongated objects over-split.
   With the rescue, a higher α no longer deletes small nuclei. The single global α still cannot serve very different
   object sizes in one image; local-maxima/h-maxima markers remain a candidate (open question 4).
5. **Known limitation: small or shallow-necked pairs are not split** [measured, synthetic]. In the mixed-size image,
   touching pairs of r 4 and r 10 discs were not split at either α tried (0.4, 0.7); r 18 pairs split at α 0.7 but not at 0.4. Gaussian
   denoising (σ 1) followed by thresholding rounds the concave neck, so the mask's neck is wider than the geometric one. A
   symmetric r 18 pair with a geometric neck/peak ratio of 0.558 (computed on the ideal binary mask) was **not** split at
   α 0.6 by the full pipeline, only at α 0.7 (`node tests/adversarial/lumen/p7_pair.mjs`). Under-counting of small touching
   nuclei is therefore expected and must be stated with every count on dense small-nucleus images.
6. Expected behaviour, to be **measured** by Verity's touching-pair sweep (docs/06 Tests): split success should rise
   with overlap depth (neck narrowing) and fall for elongated shapes [H].
7. Border-touching objects are flagged (`touchesBorder`), not deleted by default (`removeBorder: false`), because their
   presence matters for counting while their size is biased low (docs/07).

### 4.4 Morphology defaults
| Parameter | Default | Range | Justification |
|---|---|---|---|
| `openRadius` | 1 | 0–5 | Removes 1–2 px specks (opening deletes structures narrower than 2r) without touching r ≥ 5 nuclei [E] (docs/22) |
| `closeRadius` | 0 | 0–5 | Closing bridges gaps **and merges neighbours** → off by default [R] |
| `fillHoles` | true | — | Nuclei are simply connected; holes come from texture/nucleoli or adaptive thresholds [R] |
| `minArea` | 20 px | 0–10 000 | Below ≈ 20–50 px² shape descriptors are unreliable (docs/07 grid bias) and specks dominate [R]; set relative to expected size when known |

## 5. Default pipeline and why

**Top-hat (r 25) → Gaussian σ 1 → Otsu → open 1 / fill holes / min area 20 → DT-watershed α 0.4** (docs/21 D).

* It is the only **classical** column of the docs/21 B matrix that is ✔ or ✔✔ in **every** row (sparse, dense/touching, uneven
  illumination, high noise, brightfield after inversion, very sparse): top-hat removes the illumination failure of Otsu,
  σ 1 handles moderate noise, watershed addresses the dominant classical failure (merges, Caicedo et al. 2019 [17]).
* Otsu rather than Triangle by default [measured, synthetic]: after the top-hat the background peak sits near 0 and Triangle
  places T on its tail (T ≈ 17–19 on every fluorescence demo image), which dilates masks (Dice ≈ 0.83–0.84 vs 0.99 for
  Otsu) and merges blurred neighbours (blurred demo image, triangle+cc object F1 0.33). Otsu did not fail at any sparsity tried
  (§8 c). The advisor's former switch to Triangle for foreground < 5% (rule B1) was removed in advisor 1.2.0 (D16).
* It is a **robust prior, not an optimum** [R]. Which pipeline is best per condition is an empirical question answered
  by the validation report; if another pipeline wins clearly on the baseline condition, the default is revisited via a
  decision-log entry — never by tuning on the test set.

## 6. Frozen benchmark configurations (Verity's input)

`benchmarks/configs.json` holds the ten full configs (contract §1) frozen **before any test image exists**
(docs/23 Part A step 2). Shared: luminance channel, no inversion, maxSide 2048, top-hat r 25, Gaussian σ 1, no CLAHE,
open 1, close 0, fill holes, minArea 20, no border removal; global value 100; adaptive blockSize 51, C −5; watershed
α 0.4, σ 1. Only `threshold.method × instance.method` varies. Each entry carries the SHA-256 of its canonical JSON.

Honest limitation: these values are **a-priori defaults, not tuned on the docs/23 tuning set** [R]. The brightfield-like
condition is pre-declared to be run both as-is and with `invert: true` (variant suffix `+inv`).

## 7. Method Advisor rules (`js/advisor.js`)

`advise(qc, metadata) → { config, reasons, confidence }`. Starts from the §5 default and applies the docs/21 B matrix.
Each fired rule adds a plain-language reason quoting the **measured value**; the first reason always says it is a
*suggested starting point*. Confidence is never higher than *medium*.

| # | Trigger (QC / metadata) | Action | Label |
|---|---|---|---|
| A1 | `polarity` dark-on-bright, or modality brightfield with unknown polarity | `invert: true` | [R] docs/01 |
| A2 | modality phase | warn "generally unsuitable"; adaptive Gaussian (block odd ≥ 2d+1 or 51) + hole fill; confidence low; sparse/background rules suppressed | [E] halos (docs/01) → [R] |
| A3 | modality DIC | warn "thresholding inappropriate"; confidence low | [E] (docs/01) |
| A4 | modality unknown / unrecognised / colour-stained | state assumption; confidence low | [R] |
| ~~B1~~ | — | **Removed (D16, advisor 1.2.0).** No measured case in this pipeline where Triangle beat Otsu on sparse images (§8 c). Otsu is kept at every foreground fraction | [measured, synthetic] §8 a, c |
| C1 (v1.2) | QC `nonUniformity > 0.35` **and** `nonUniformityF > 5` (M9, §8 d); either null/missing/non-finite → no warning | **Warning only**, config unchanged: intensities depend on position; flat-field correction is outside the app | [measured, synthetic] D17, §8 d. `backgroundCV` is no longer read |
| C2 | C1 fired **and** `foregroundFraction > 0.35` **and** not noisy (σ̂ ≤ 8) | `background: none`, adaptive Gaussian (block odd ≥ 2d+1 or 51, C −5); reason says "untested hypothesis" | [H] dense fields leave the top-hat no background to open onto; docs/21 B marks adaptive ✘ under high noise, hence the noise guard. Not validated |
| D1 | `noiseSigma > 8` grey levels | Gaussian σ 1.5; extra merge caution if expected diameter < 10 px | [R] docs/04, docs/21 B; threshold [H], see §8 |
| E1 | `laplacianVar < median − 3·MAD` of the project (`metadata.focusReference = {median, mad}`, computed by the UI from the project's images) | blur warning, confidence low | [R] docs/08 (relative focus within a set) |
| E2 | no project reference | **no blur verdict**; reason quotes the value and asks for project context | [measured] §8: single-image rules did not separate blurred from sharp images |
| F1 | `pctSaturated > 0.5` (percent) | saturation warning; config unchanged | [R] docs/08; North 2006 [29] |
| G1 | `umPerPixel` with `calibrationSource` | copy calibration; without source → not applied, reason given | [R] docs/01 §3 |
| G2 | `metadata.channel` ∈ {luminance, red, green, blue, max} | set `channel`; fluorescence without it → tip about single channel | [R] docs/02 §3 |

Focus measures are content- and noise-dependent and no universal threshold exists [E] (Pertuz 2013 [32];
Pech-Pacheco 2000 [33]); E1 is worded as "possible blur", never as rejection. Unit tests: `node --test tests/advisor.test.mjs`
(22 tests in advisor 1.2.0, at least one per rule plus boundaries, null handling, purity and wording).

## 8. Measurements behind the thresholds (synthetic)

**(a) Otsu vs Triangle on sparse foreground** — re-run this session:
`node knowledge/microscopy-segmentation-expert/examples/02-otsu-vs-triangle-sparse.js` (Node v22.23.5, vendored OpenCV.js 4.12.0):
```
2 nuclei: Otsu T=32 fg px=27831 | Triangle T=69 fg px=441 | true fg px≈402
40 nuclei: Otsu T=74 fg px=6629 | Triangle T=168 fg px=6629 | true fg px≈8042
```
**(b) Shipped QC estimators on the docs/23 tuning set** (synthetic; `tests/fixtures/generate.py --seeds 21,22,23
--split tuning --size 512`, all 13 conditions, written to a scratch directory, **tuning seeds only — no test seed was
generated or viewed**). QC = `P.qualityMetrics(cv, imageData, { invert: brightfield })` from `js/vision/pipeline.js`
with vendored OpenCV.js 4.12.0, Node v22.23.5; foreground fraction from the ground-truth labels; mean of 3 seeds.
Advisor column = `advise(qc + true FG fraction, {modality, polarity})`, identical for all 3 seeds in every condition.

| Condition | lapVar | lapVar/(20σ̂²) | σ̂ | bgCV | FG frac | % sat | Advisor: threshold / background / σ |
|---|---|---|---|---|---|---|---|
| baseline | 671 | 1.70 | 4.45 | 0.001 | 0.063 | 0.01 | otsu / tophat / 1 |
| dense (n 90) | 1025 | 2.59 | 4.45 | 0.002 | 0.144 | 0.02 | otsu / tophat / 1 |
| sparse (n 15) | 508 | 1.28 | 4.45 | 0.004 | 0.024 | 0.00 | **triangle** / tophat / 1 |
| noisy (photons 50) | 3357 | 1.56 | 10.38 | 0.022 | 0.063 | 0.09 | otsu / tophat / **1.5** |
| very-noisy (photons 15) | 15213 | 1.54 | 22.24 | 0.039 | 0.063 | 0.56 | otsu / tophat / **1.5** (+ saturation warning) |
| uneven-illumination-mild (30%) | 607 | 1.53 | 4.45 | 0.044 | 0.063 | 0.00 | otsu / tophat / 1 |
| uneven-illumination (60%) | 546 | 3.10 | 2.97 | 0.087 | 0.063 | 0.00 | otsu / tophat / 1 |
| touching-mild / touching | 670 / 675 | 1.69 / 1.71 | 4.45 | 0.004 / 0.003 | 0.063 | ≤ 0.01 | otsu / tophat / 1 |
| blurred-mild (σ 1.5) / blurred (σ 3) | 610 / 600 | 1.54 / 1.52 | 4.45 | 0.002 / 0.007 | 0.063 | 0.00 | otsu / tophat / 1 |
| brightfield-like (inverted for QC) | 3402 | 1.58 | 10.38 | 0.003 | 0.063 | 0.00 | otsu / tophat / 1.5, `invert` |
| jpeg-artifact (q 60) | 208 | 4.74 | 1.48 | 0.021 | 0.063 | 0.00 | otsu / tophat / 1 |

Findings [measured on synthetic data; interpretation H]:
1. **Sparse → Triangle and noise → σ 1.5 fire where intended**; σ̂ > 8 separates photons 200 (4.45) from photons 50/15.
2. **Blur is not detectable from one image with these estimators.** Absolute Laplacian variance is dominated by noise
   (blurred 600 vs baseline 671; sharp JPEG 208), and the noise-normalised ratio is ≈ 1.5–1.7 for sharp *and* blurred
   images (large objects, PSF σ 0.8 already in the baseline). An earlier draft rule (ratio < 2.5) would have warned on
   almost every image and was **removed**. Only the project-relative rule E1 remains; even it will see only a ~10% drop
   for σ 3 blur under this noise level, so blur detection is weak in noise-dominated images.
3. **`backgroundCV > 0.15` does not fire on this generator even at 60% falloff (0.087).** With a camera offset of 8 grey
   levels and a dim background, the absolute background variation is small relative to the background mean although
   the *objects* lose up to 60% of their intensity towards the corners. On the example-01 generator (no offset, 256²)
   the same estimator gave 0.114 on a **flat** image and 2.0 on a very noisy one. The CV is therefore offset- and
   noise-sensitive. The threshold 0.15 is kept as specified (docs/21), but the rule is effectively inactive on the
   protocol data; see open question 3. Note also that top-hat corrects **additive** background only; multiplicative
   shading of the objects themselves is corrected only by `gaussianDivide` or tolerated by adaptive thresholds.
4. **Foreground fraction:** the baseline (0.063) is close to the 5% Triangle boundary; dense 0.144, sparse 0.024.

Reproduce: generate the tuning seeds with the command above into a scratch directory, convert each PNG to RGBA
`imageData`, and call `qualityMetrics` and `advise` as stated. The driver script was a scratch file, not committed [U].
Measurement (a) is reproducible from the repository as is.

**(c) Otsu vs Triangle on sparse images through the real pipeline** (review follow-up N2) [measured, synthetic].
Data: tuning seeds 21–23 only, generated with the unmodified repository generator plus extra conditions (recipe in
`tests/adversarial/lumen/nu/gen_nu.py`; images are written to a scratch directory, not the repository). Pipeline 1.1.0, default config except
`background.method` and `threshold.method`; `node tests/adversarial/lumen/nu/sparse.mjs` and `sparse2.mjs`. Cells: object F1 / DSB / Dice (threshold T), mean of 3 seeds.

| Nuclei (true FG %) | background | Otsu | Triangle |
|---|---|---|---|
| 1 (0.17%) | none | 1.000 / 1.000 / 0.994 (T 99) | 1.000 / 0.467 / 0.830 (T 30) |
| 1 (0.17%) | tophat | 1.000 / 1.000 / 0.994 (T 86) | 1.000 / 0.467 / 0.833 (T 18) |
| 5 (0.80%) | none | 1.000 / 1.000 / 0.991 (T 93) | 1.000 / 0.459 / 0.830 (T 30) |
| 15 (2.42%) | none | 1.000 / 1.000 / 0.991 (T 96) | 1.000 / 0.437 / 0.830 (T 30) |
| 15 (2.42%) | tophat | 1.000 / 1.000 / 0.991 (T 84) | 1.000 / 0.458 / 0.836 (T 19) |
| 2, photons 15 | none / tophat | 1.000 / 0.956 (DSB) | 1.000 / 0.711 (DSB) |
| example 02 image (2 discs, 0.6%) | none / tophat | 1.000 / 1.000 (T 93) | 1.000 / 0.533 (T 44) |

(n 2, 3, 8 and photons 50 gave the same pattern: Otsu DSB ≥ 0.993 and Triangle ≤ 0.533 at photons ≥ 50.)

Finding: the Otsu failure in (a) occurs on the **raw, un-denoised** example-02 image, whose background noise is wide
(sum of uniforms, SD ≈ 15). Through the pipeline (Gaussian σ 1, with or without top-hat), the same image is segmented
correctly by Otsu (T 93), while Triangle enlarges every object. Otsu's sparse-foreground failure is real [E] (docs/05),
but in this pipeline it needs both very sparse objects and a background noise distribution wide relative to the
object/background gap after denoising. That did not occur on any synthetic condition tried. Consequence: rule B1 is gated
on `background: none` in advisor 1.1.0 and **removed** in advisor 1.2.0 (D16).

**(d) An offset-invariant illumination non-uniformity measure** (review follow-up N1 / open question 3) [measured, synthetic].
*Problem.* The shipped `backgroundCV` = SD/mean of a smoothed opening. The mean includes the camera offset, so the value
depends on offset. On demo image uneven-illumination: 0.090 at the original offset, 0.044 at +20 grey levels,
0.022 at +60, and 0.092 at 0.5 × gain (`node tests/adversarial/lumen/p4_qc.mjs`). The generator's illumination is
**multiplicative**: at 60% falloff the objects lose ≈ 45% of their intensity from centre to corners (mean object intensity 169.5 →
93.4 on that image), while the dim background changes by only a few grey levels.

*Ground truth.* For generator falloff f the true non-uniformity of the shading field is 1 − min/max = f.
*Data.* Tuning seeds 21–23 only (no test seed generated or viewed). Falloff f ∈ {0, 0.15, 0.30, 0.45, 0.60} × 9 nuisance
variants × 3 seeds = 135 images: base; offset 40 (vs 8); gain 120 (vs 200); photons 50 and 15; 15 and 90 nuclei (vs 40);
extra blur σ 3; background level 0.20 (vs 0.08). Recipe: `tests/adversarial/lumen/nu/gen_nu.py` + `decode_nu.py`, then
`node tests/adversarial/lumen/nu/nu2.mjs` (Node v22.23.5, OpenCV.js 4.12.0). It was run twice, from two scratch directories, with identical output.

*Candidates.*
* **M0** shipped `backgroundCV`: offset-dependent. At f 0.6: 0.087 (offset 8) vs 0.032 (offset 40); maximum over all
  135 images 0.112, so it **never reached 0.15**. Not usable.
* **M1** spread of the smoothed opening (p95 − p5) / (p99 − p50): 0.000 on every photons 50 / 15 image (the opening
  follows the zero-clipped noise floor, §3.1); ≤ 0.087 elsewhere. Not usable.
* **M2 / M9: object-contrast surface** (proposed). (i) Top-hat T = I − open(I, r) with r = `background.radius`: the
  additive offset cancels. (ii) Gaussian σ 1 and Otsu on T give a provisional object mask (no segmentation needed).
  (iii) 8 × 8 tiles; for each tile with ≥ 30 mask pixels take the p90 of T over mask pixels (M9; M2 uses the median).
  (iv) Least-squares quadratic surface in normalised (x, y) through the tile values, plus an F statistic of
  quadratic vs constant. (v) NU = 1 − min/max of the fitted surface over the image (gain cancels). Null when fewer than 16 tiles qualify.

*Results for M9* (mean [min–max] over 3 seeds; F = mean F statistic):

| Variant | f 0 | f 0.15 | f 0.30 | f 0.45 | f 0.60 |
|---|---|---|---|---|---|
| base | 0.14 [0.14–0.15] F 1 | 0.19 F 2 | 0.30 [0.29–0.30] F 4 | 0.42 F 7 | 0.55 [0.54–0.56] F 13 |
| offset 40 | 0.14 [0.14–0.14] F 1 | 0.18 F 2 | 0.30 [0.29–0.30] F 4 | 0.42 F 7 | 0.55 [0.54–0.56] F 13 |
| gain 120 | 0.15 [0.14–0.15] F 1 | 0.19 F 2 | 0.30 [0.30–0.30] F 4 | 0.42 F 7 | 0.55 [0.54–0.56] F 13 |
| photons 50 | 0.12 F 1 | 0.17 F 2 | 0.28 F 5 | 0.39 F 8 | 0.51 F 13 |
| photons 15 | 0.08 F 1 | 0.12 F 1 | 0.25 F 4 | 0.36 F 8 | 0.45 F 14 |
| 15 nuclei | **0.31 [0.24–0.35]** F 3 | 0.33 F 3 | 0.40 F 5 | 0.50 F 7 | 0.62 F 11 |
| 90 nuclei | 0.13 [0.09–0.19] F 1 | 0.21 F 4 | 0.34 F 11 | 0.46 F 24 | 0.57 F 40 |
| blur σ 3 | 0.15 F 1 | 0.20 F 1 | 0.30 F 3 | 0.42 F 6 | 0.54 F 8 |
| background 0.20 | 0.13 F 1 | 0.18 F 2 | 0.29 F 4 | 0.42 F 8 | 0.55 F 14 |

Decision rule "possible uneven illumination of objects" = NU > 0.35 **and** F > 5. Over the 27 images per falloff level:
false alarms at f 0: **0 / 27**; detections at f 0.15: 1 / 27, f 0.30: 2 / 27, f 0.45: **24 / 27**, f 0.60: **26 / 27**
(NU > 0.30 and F > 5: 0 / 27, 1, 4, 25, 26). Without the F gate, NU alone gave 1–2 false alarms, all from 15-nuclei images.
Using M2 (tile median) instead of p90 reads low under blur (f 0.6 → 0.46): the global Otsu cut truncates dim tiles.

*Interpretation* [measured on synthetic data; transfer to real data H]:
1. M9 is **exactly offset- and gain-invariant** (base, offset 40 and gain 120 agree to two decimals) and nearly unbiased
   for f ≥ 0.3 with ≥ 40 nuclei. The floor at f 0 (≈ 0.14) comes from the generator's per-nucleus brightness spread
   (0.75–1.0). It rises with few objects (0.31 at 15 nuclei), hence the F gate.
2. It reliably detects **≈ 45% or more** shading of the objects, not 30%. It needs objects (≥ 16 tiles with signal) and
   returns null otherwise ("not assessable").
3. Favourable bias: the generator's shading is exactly quadratic and radial, which the quadratic surface fits perfectly. Real
   nuclei vary more in brightness (e.g. DNA content differs about 2× between G1 and G2) [H], which raises the floor. The
   thresholds must therefore be re-checked on any real reference set before they are trusted.
4. Practical meaning: with the default top-hat, segmentation was **not** harmed by 60% falloff on this generator
   (uneven demo image, otsu+dtws object F1 1.000). The consequence that matters is **intensity bias**: mean and
   integrated intensity are measured on the raw channel and depend on position. Neither top-hat nor adaptive thresholding
   corrects them; that needs flat-field correction (e.g. BaSiC [34], CIDRE [35]), outside the app.

*Decision* (D17; owner Lumen, implementation Iris): replace `backgroundCV` with M9 in `qualityMetrics` and the QC warnings.
Advisor 1.2.0 already reads the new fields defensively (§7, C1/C2): a null, missing or non-finite value means no warning.
If M9 is ever withdrawn, remove C1/C2 rather than restoring `backgroundCV`.

#### M9 algorithm specification (normative for `qualityMetrics`, D17)

Reference implementation: `m9Reference()` in `tests/adversarial/lumen/nu/m9_conformance.mjs`. It reproduces the
`nu2.mjs` measurement above **bit-identically** on all 135 tuning images: max |ΔNU| = 0, max |ΔF| = 0. Command, from the scratch
directory prepared by `gen_nu.py` + `decode_nu.py`: `M9_DUMP=ref.json node tests/adversarial/lumen/nu/m9_conformance.mjs`,
then compare with `nu_rows.json` from `nu2.mjs`. The steps below are what that function does. Where the 512² measurement
did not exercise a case, the step says so.

**Input.** `raw`: the unprocessed analysis channel (8UC1, after channel selection and `maxSide` downsampling; no denoising,
CLAHE or background correction), W × H. Polarity: objects must be **bright**, so if `config.invert` is true, apply
`bitwise_not` to a copy first. Inverted brightfield was **not** part of the measurement [U]. `r` = `config.background.radius`
(analysis px); the measurement used r = 25 on 512² images with nuclei of diameter ≤ 30 px.

1. **Object contrast.** `op = open(raw, ellipse r)` via `cv.morphologyEx(MORPH_OPEN)` with
   `getStructuringElement(MORPH_ELLIPSE, (2r+1, 2r+1))`, default border. `T = saturating raw − op` (`cv.subtract`, 8U).
   The additive offset cancels here.
2. **Provisional mask.** `S = GaussianBlur(T, ksize (0,0), σx = σy = 1, BORDER_REFLECT)`;
   `M = threshold(S, 0, 255, THRESH_BINARY | THRESH_OTSU)`, i.e. mask = S > Otsu(S). No opening, hole filling or minimum area.
3. **Tiles.** G = 8 per axis, 64 tiles. Tile (tx, ty), tx, ty ∈ 0..7, covers
   x ∈ [⌊tx·W/8⌋, ⌊(tx+1)·W/8⌋), y ∈ [⌊ty·H/8⌋, ⌊(ty+1)·H/8⌋). At 512² these are 64 × 64 tiles. The floor rule for other
   sizes is the generalisation, untested at other sizes [U]. In each tile collect the **unsmoothed** T values of the pixels
   with M ≠ 0. A tile qualifies if it has **≥ 30** such pixels. Its value `y` is the 90th percentile by the rank rule
   `sorted ascending, element at index ⌊0.9·(n − 1)⌋` (no interpolation). Its coordinates are the normalised tile centre
   `u = 2·(tx + 0.5)/8 − 1`, `v = 2·(ty + 0.5)/8 − 1`, both in [−0.875, 0.875].
4. **Minimum support.** If fewer than **16** tiles qualify → `nonUniformity = null`, `nonUniformityF = null` (not
   assessable). In the measurement the minimum was exactly 16 tiles (15-nuclei images), so this rule was never triggered.
   It is a guard for sparser images.
5. **Quadratic surface.** Design row `f(u, v) = [1, u, v, u², u·v, v²]` (6 columns), unweighted ordinary least squares
   over the n qualifying tiles: solve the normal equations `(FᵀF) c = Fᵀy` by Gaussian elimination with partial pivoting
   in float64. If a pivot has |value| < 1e-12, return null/null. Fitted value `ŷ(u, v) = Σ c_k f_k(u, v)`.
6. **F statistic** (quadratic surface vs a constant): `ȳ = mean(y)`, `SS_T = Σ(y − ȳ)²`, `SS_R = Σ(y − ŷ)²`,
   `F = ((SS_T − SS_R)/5) / (SS_R / max(1, n − 6))`, with 5 = number of non-constant terms. If `SS_R = 0`, return null/null.
   (`nu2.mjs` returned +∞ here; null keeps the value JSON- and IndexedDB-safe. The case never occurred.) F is used as a
   **heuristic** gate: tile values are spatially correlated, so it is not a valid p-value [R].
7. **Non-uniformity.** Evaluate ŷ on the 33 × 33 grid `u, v ∈ {−1 + i/16 : i = 0..32}`. This slightly extrapolates beyond
   the outermost tile centres (±0.875) to the image edges. Let mn, mx be its min and max. If mx ≤ 0 → null/null; otherwise
   `nonUniformity = 1 − max(mn, 0)/mx` (in [0, 1]; gain cancels) and `nonUniformityF = F`.
8. **Warning and advisor threshold.** Fire if and only if `nonUniformity > 0.35` **and** `nonUniformityF > 5` (strict).
   Warning text (QC; "possible", never a verdict): *"Possible uneven illumination of the objects: fitted object-contrast
   surface varies by NU% (F f); mean and integrated intensities depend on position. Segmentation may still be fine;
   flat-field correction is outside this app."* Recommended extra QC field: `nonUniformityTiles` (the n of step 4).
9. **Hygiene.** Every Mat is deleted in `finally`. Copy `T` and `M` into JS arrays before any later allocation (heap-growth rule).
   The result is deterministic.

**Implementation latitude and acceptance.** The specification above is the measured one. Iris may substitute (a) the D13 octagon
for the exact ellipse in step 1, needed for speed: an exact r 25 opening costs ≈ 5.5 s at 2048²; and/or (b) the D18
smoothed opening, which likely helps zero-clipped noisy images. Either substitution is accepted only if
`node tests/adversarial/lumen/nu/m9_conformance.mjs` (same scratch data) prints **`CONFORMANCE: PASS`**:
no null mismatches and max |ΔNU| ≤ 0.02 against the reference on all 135 images. Separately, the rule counts must stay within one image per
level of the reference (f 0: 0/27 false alarms; f 0.45: ≥ 23/27; f 0.6: ≥ 25/27). Any substitution and its measured
numbers go into the decision log.

## 9. Synthetic generator specification (requirements for `tests/fixtures/generate.py`)

Verity's generator (SIMCEP-style, Lehmussola 2007 [36]; a simplified re-implementation, not SIMCEP itself) already
implements the scientific requirements below; this section states them so reviewers can check it against them.
1. **Exact instance ground truth**, non-overlapping labels, saved losslessly; objects are perturbed ellipses with
   semi-axes 10–15 / 8–12 px at 512² (so diameter ≤ 30 px: top-hat r 25 and adaptive block 51 both exceed it — the
   frozen configs are valid for this object size by construction).
2. **Degradation order** (docs/03 §5): object signal (with per-object brightness and texture) → PSF/blur → multiplicative
   illumination field → Poisson shot noise → Gaussian read noise → offset, 8-bit quantisation and clipping.
3. **Brightfield-like** condition = absorbing dark nuclei on a bright background, recorded with
   `polarity: dark-on-bright` so that rule A1 and the `+inv` benchmark variant apply.
4. **One factor at a time** from a baseline (docs/23 Part A §1), paired layouts across conditions (same geometry per seed),
   **disjoint tuning (21–23) and test (11–13) seeds**; demo seed 1 is excluded from both.
5. Every file in a manifest with parameters, seed, versions and SHA-256; all outputs labelled **SYNTHETIC**.

Known limits [R]: no out-of-focus objects, no cytoplasm, no debris, Gaussian PSF only; results on it are an **upper
bound** for real data.

## 10. Machine-learning decision

**Decision [R] (D4, docs/21 C): no ML model in the core.** Summary of Nova's knowledge
(`knowledge/ml-evaluation-expert/`):
* Deep models generalise better across modalities than classical pipelines on DSB 2018 [E] (Caicedo et al. 2019 [16]);
  on fluorescence nuclei DL reduced merge errors vs CellProfiler pipelines [E] (Caicedo et al. 2019 [17]). StarDist
  (Schmidt 2018 [19]) fits round nuclei but cannot represent non-star-convex shapes; Cellpose (Stringer 2021 [18])
  handles non-convex cells but needs iterative flow-following post-processing re-implemented in JS.
* Browser cost [D/U]: ONNX Runtime Web with the Wasm (CPU) execution provider; single-threaded because we set no COOP/COEP;
  extra download (ORT Web ≈ 10 MB + model 5–25 MB, **estimates not measured here**); CSP needs re-testing; memory must fit
  the < 1 GB worker budget.
* Licensing: code, architecture and **trained weights** are licensed separately; unclear weight terms = not redistributable.
* No candidate has passed the acceptance gates (weights licence, memory, held-out validation) inside this project.
  Acceptance criteria: docs/23 (object F1 on BBBC039 better than the **best tuned** classical pipeline by ≥ 0.03 with
  non-overlapping bootstrap CIs) and the 14-row checklist in `knowledge/ml-evaluation-expert/examples/01-ml-acceptance-checklist.md`.
* Consequence for users: phase-contrast, DIC and stained histology remain poorly served; the advisor says so explicitly.

## 11. Open questions / to be measured
1. Best pipeline per docs/23 condition and whether the default survives (Verity).
2. Split success vs overlap for α ∈ {0.3, 0.4, 0.5} (touching-pair sweep).
3. **Status (v1.2):** decided (D17). `backgroundCV` is replaced by M9 (`nonUniformity`, `nonUniformityF`; spec in §8 d).
   Advisor 1.2.0 reads the new fields defensively. Remaining: Iris's implementation must pass the conformance script,
   and the thresholds must be re-checked on real data (the generator's quadratic shading favours the fit).
4. Local-maxima (h-maxima-like) markers vs global α with rescue (D11) on mixed-size images (docs/06); small touching
   pairs (r ≈ 4 px) are not split by either rule tried (§4.3 item 5).
5. A focus measure that is robust to noise (e.g. Laplacian variance after light denoising, or relative Tenengrad) so that
   rule E1 can detect σ 3 blur (§8 b, finding 2).
6. Top-hat on noisy, zero-clipped images is a no-op (§3.1). Decided (D18): estimate the opening on a smoothed copy
   (Iris implements; validation run pending).
7. Advisor rule B1 (sparse → Triangle): **removed** (D16, advisor 1.2.0). Revisit only if a condition is found where Otsu
   fails after the pipeline's denoising.
