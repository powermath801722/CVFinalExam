# 04 — Image preprocessing and enhancement

**Sources:** OpenCV docs *Image Processing in OpenCV.js* https://docs.opencv.org/4.x/d2/df0/tutorial_js_table_of_contents_imgproc.html ;
Zuiderveld 1994 (CLAHE); Pizer et al. 1987 (AHE); Sternberg 1983 (rolling ball); Tomasi & Manduchi 1998 (bilateral);
Peng et al. 2017 (BaSiC); Smith et al. 2015 (CIDRE); Cromey 2010 (ethics). Full references in 19.

## Operation catalogue

| Operation | Maths | OpenCV.js call (verified) | Use when | Danger |
|---|---|---|---|---|
| Grayscale / channel | weighted sum or channel pick | `cv.cvtColor(src,dst,cv.COLOR_RGBA2GRAY)`, `cv.split` | Always first | Luminance mixes fluorescence channels |
| Invert | `255 − I` | `cv.bitwise_not` | Brightfield (dark objects) before "bright-object" pipelines | None |
| Gaussian blur | `G_σ(x,y) = exp(−(x²+y²)/2σ²)/(2πσ²)` | `cv.GaussianBlur(src,dst,ksize,σ)` | Gaussian noise before threshold | Merges close objects |
| Median | rank filter | `cv.medianBlur(src,dst,k)` | Impulse noise | Erases small objects |
| Bilateral | spatial × range Gaussian weights | `cv.bilateralFilter(src,dst,d,σc,σs)` (8UC1/8UC3 only) | Edge-preserving smoothing | Slow, needs non-RGBA input |
| Histogram equalisation | `T(k) = (L−1)·CDF(k)` | `cv.equalizeHist` | Display only | Amplifies noise; destroys intensity meaning |
| CLAHE | per-tile equalisation, histogram clipped at `clip·N/L`, bilinear blend | `new cv.CLAHE(clip, new cv.Size(t,t)).apply(src,dst)` — **`cv.createCLAHE` absent** | Uneven contrast before segmentation | Tile seams; not for intensity measurement |
| Background subtraction (morphological top-hat) | `I − open(I, B_r)` (white top-hat) | `cv.morphologyEx(src,dst,cv.MORPH_TOPHAT,kernel)` | Bright objects on uneven background; radius r > largest object | Removes objects wider than kernel |
| Rolling-ball-like background | grey opening with disk ≈ rolling ball (Sternberg 1983) | `cv.morphologyEx(...MORPH_OPEN...)` then `cv.subtract` | Same as top-hat | Same |
| Gaussian background division | `I / G_{σ_large}(I)` · mean | `cv.GaussianBlur` + `cv.divide` | Multiplicative shading (flat-field estimate) | Bright clusters bias the estimate |
| Percentile stretch | linear map p1→0, p99→255 | `cv.calcHist` + `cv.convertScaleAbs` | Display, before threshold | Changes intensities |
| Unsharp mask | `I + a(I − G_σ I)` | `cv.addWeighted` | Display | Halo artifacts, never before measuring |

## When preprocessing helps segmentation [E]/[R]

1. **Uneven illumination** → threshold fails in corners → top-hat or Gaussian-division background correction.
2. **Low contrast clusters** → CLAHE may help Otsu separability [H]; the validation report does not measure this (CLAHE is off in the frozen configurations).
3. **Noise** → light Gaussian (σ ≈ 1–2 px) before threshold reduces speckle objects.

## When it hurts

* Smoothing with σ comparable to the gap between nuclei merges them.
* Equalisation/CLAHE before **intensity** measurement invalidates intensity comparisons. **App rule [R]:** intensity
  features are always computed on the *original analysis channel*, masks may come from the processed image.
* Enhancements must be applied identically to all images being compared (Cromey 2010; Rossner & Yamada 2004).

## Pipeline order used by the app [R]

`channel → (invert) → background correction → denoise → contrast (CLAHE) → segmentation`
Each stage is optional, parameterised, and recorded in the analysis configuration (12).
