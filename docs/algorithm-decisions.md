# Algorithm decisions — preprocessing, segmentation, instance separation, Method Advisor

**Owner:** Lumen (microscopy & segmentation). **Reviewers:** Verity (validation), Iris (OpenCV).
**Status:** v1.0, written before any validation run. Every performance statement below is either cited, measured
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
| `denoise.method` | `gaussian` | `none` · `gaussian` · `median` · `bilateral` | Gaussian suits read/shot-noise mixtures; median suits impulse noise; bilateral preserves edges but is slow (Tomasi & Manduchi 1998 [8]) [E] (docs/03 §4) |
| `denoise.sigma` | 1.0 | 0.5–2 (advisor uses 1.5 for noisy images) | σ ≈ 1–2 px reduces speckle objects (docs/04) [R]; **σ comparable to the gap between nuclei merges them** [E] (docs/04 "When it hurts") |
| `denoise.ksize` (median) | 3 | 3, 5, 7 | Median removes structures smaller than k/2 (docs/03) [E] |
| `clahe.enabled` | false | — | CLAHE (Zuiderveld 1994 [5]; Pizer 1987 [6]) can raise separability but creates tile seams and **invalidates intensities**; off by default so a frozen comparison is not confounded [R] |
| `clahe.clipLimit` / `tiles` | 2.0 / 8 | 1–4 / 4–16 | Conventional values (docs/04, `image-preprocessing` skill) [R] |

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
| **DT-watershed** | markers = `D > α·max D` on smoothed L2 distance; watershed on −D | `alpha` 0.4 (0.2–0.7); `smoothSigma` 1.0 (0–3) | Round/convex touching nuclei with visible necks | **Over-splits** elongated or irregular cells (several DT maxima); **under-splits** pairs with wide necks; a single global α cannot serve very different object sizes in one image | Malpica 1997 [4]; Vincent & Soille 1991 [2]; Meyer 1994 [3]; Borgefors 1986 [10] [E] |

### 4.3 Touching-cell separation design [R]
1. Distance transform `cv.distanceTransform(bin, DIST_L2, 5)` (Borgefors [10]), Gaussian-smoothed with σ = `smoothSigma`
   to suppress spurious maxima from boundary noise (Meyer [3]: over-segmentation comes from spurious minima/maxima).
2. Sure foreground `D > α·max(D)`; markers = its connected components; sure background = dilated mask; the band
   between them is "unknown" and is flooded by `cv.watershed` (Vincent & Soille [2]).
3. **α = 0.4** default: a marker survives if the object's local thickness exceeds 40% of the largest object's. Lower α →
   fewer splits (merges persist); higher α → small nuclei lose their marker entirely and vanish, large ones over-split [R].
   The global-α limitation (docs/06) is a known weakness; the local-maxima/h-maxima alternative stays a candidate to be
   compared in the validation report, not a default.
4. Expected behaviour, to be **measured** by Verity's touching-pair sweep (docs/06 Tests): split success should rise
   with overlap depth (neck narrowing) and fall for elongated shapes [H].
5. Border-touching objects are flagged (`touchesBorder`), not deleted by default (`removeBorder: false`), because their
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
* Otsu rather than Triangle by default because typical nuclear fields are not extremely sparse, and Triangle
  shrinks/omits objects on dense images (docs/05 sensitivity table) [R]. The advisor switches to Triangle when the
  measured foreground fraction is < 5%.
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
| B1 | `foregroundFraction < 0.05` (null → rule skipped, said so) | `threshold: triangle` | [R] docs/08, docs/21 B; Otsu failure measured (§8) |
| C1 | `backgroundCV > 0.15` | top-hat, radius ≈ `expectedDiameterPx` (= 2 × expected radius) or 25 | [R] docs/21 B; threshold value [H], see §8 |
| C2 | C1 **and** `foregroundFraction > 0.35` **and** not noisy | `background: none`, adaptive Gaussian (block odd ≥ 2d+1 or 51, C −5) | [H] dense fields leave the top-hat no background to open onto; docs/21 B marks adaptive ✘ under high noise, hence the noise guard |
| D1 | `noiseSigma > 8` grey levels | Gaussian σ 1.5; extra merge caution if expected diameter < 10 px | [R] docs/04, docs/21 B; threshold [H], see §8 |
| E1 | `laplacianVar < median − 3·MAD` of the project (`metadata.focusReference = {median, mad}`, computed by the UI from the project's images) | blur warning, confidence low | [R] docs/08 (relative focus within a set) |
| E2 | no project reference | **no blur verdict**; reason quotes the value and asks for project context | [measured] §8: single-image rules did not separate blurred from sharp images |
| F1 | `pctSaturated > 0.5` (percent) | saturation warning; config unchanged | [R] docs/08; North 2006 [29] |
| G1 | `umPerPixel` with `calibrationSource` | copy calibration; without source → not applied, reason given | [R] docs/01 §3 |
| G2 | `metadata.channel` ∈ {luminance, red, green, blue, max} | set `channel`; fluorescence without it → tip about single channel | [R] docs/02 §3 |

Focus measures are content- and noise-dependent and no universal threshold exists [E] (Pertuz 2013 [32];
Pech-Pacheco 2000 [33]); E1 is worded as "possible blur", never as rejection. Unit tests: `node --test tests/advisor.test.mjs`
(21 tests, at least one per rule plus boundaries, purity and wording).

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
3. `backgroundCV` is offset- and noise-sensitive (§8 b, finding 3). Proposal for Iris [H]: an offset-invariant
   non-uniformity measure, e.g. SD of the smoothed background estimate divided by (p99 − median) of the channel, or the
   CV of a smoothed *foreground envelope* (closing) to see multiplicative shading of the objects; then re-calibrate C1
   on the tuning set only.
4. Local-maxima (h-maxima-like) markers vs global α on mixed-size images (docs/06).
5. A focus measure that is robust to noise (e.g. Laplacian variance after light denoising, or relative Tenengrad) so that
   rule E1 can detect σ 3 blur (§8 b, finding 2).
