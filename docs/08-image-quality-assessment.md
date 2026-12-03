# 08 — Image quality assessment

**Sources:** Pertuz, Puig & Garcia 2013 (focus measure comparison); Pech-Pacheco et al. 2000 (variance of Laplacian);
Waters 2009; Bray et al. / CellProfiler MeasureImageQuality module documentation
https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html .

## Indicators implemented

| Indicator | Formula | Meaning | Caveat |
|---|---|---|---|
| Focus: variance of Laplacian | `Var(∇²I)` (3×3 Laplacian) | Higher = sharper | Depends on content and noise; compare only within a dataset |
| Focus: Tenengrad | `mean(Gx² + Gy²)` (Sobel) | Gradient energy | Same caveat |
| Brightness | mean, median of channel | Exposure | — |
| Contrast (RMS) | SD of channel | Spread of intensities | Content dependent |
| Michelson contrast | `(p99 − p1)/(p99 + p1)` | Robust range | — |
| Saturation | % pixels at 255 (and at 0) | Clipping | > 0.5% at 255 → warning |
| Dynamic range used | `(p99.9 − p0.1)/255` | Bit depth usage | Low → under-exposed |
| Noise σ̂ | `1.4826 · MAD(I − median3(I))` | Noise level | Includes fine texture |
| Contrast-to-noise proxy | `(μ_fg − μ_bg)/σ_bg` after segmentation | Separability | Requires a mask; circular reasoning risk |
| Background uniformity | coefficient of variation of a heavily blurred background estimate | Illumination evenness | — |
| Foreground fraction | % pixels in mask | Otsu suitability | < 5% → suggest Triangle |

## Warnings, not verdicts
Thresholds for warnings (e.g. Laplacian variance below the dataset's 10th percentile) are **heuristics**. They are
shown as "possible issue", with the measured value, never as "image rejected". There is no universally validated
single quality score for microscopy images **[E]** (Pertuz 2013 shows focus-measure ranking depends on content and noise).

## Relative focus within a set
Because absolute focus values are content dependent, the app ranks images **within a project** and flags those
below `median − 3·MAD` of the project as outliers.

## Tests
Gaussian-blur a sharp synthetic image with σ = 0…4 → focus measures must decrease monotonically (unit test).
Add Poisson noise at decreasing photon counts → σ̂ must increase monotonically.
