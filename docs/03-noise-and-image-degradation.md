# 03 — Microscopy noise and image degradation

**Sources:** Waters 2009 (JCB); Gonzalez & Woods ch. 5; Lehmussola et al. 2007 (SIMCEP); Pertuz et al. 2013; see 19.

## 1. Noise models

| Noise | Model | Origin | Behaviour |
|---|---|---|---|
| Shot (Poisson) | `N ~ Poisson(λ)`, variance = mean | Photon counting | Dominates at low light; SNR = √N **[E]** |
| Read / Gaussian | `N ~ 𝒩(0, σ²)` | Sensor electronics | Signal-independent |
| Dark current | Poisson in time | Thermal electrons | Grows with exposure and temperature |
| Salt-and-pepper | Random pixels at 0/255 | Hot/dead pixels, transmission errors | Median filter removes it well |
| Quantisation | Uniform, variance Δ²/12 | ADC | Negligible at ≥ 8 bits except for very dim images |

Combined: `σ_total² = S + σ_read² + D·t` (in electrons). **SNR = S / σ_total.**
Practical consequence: doubling exposure improves SNR only by √2 in the shot-noise limit **[E]**.

## 2. Degradations that are not noise

* **Background fluorescence / autofluorescence:** additive offset that varies slowly in space.
* **Uneven illumination:** multiplicative field `I = F · O + B` (flat-field F, dark/background B). Correction
  `O ≈ (I − B) / F` when calibration images exist; otherwise estimate B by large-scale morphology (04).
* **Defocus blur:** convolution with a widened PSF; reduces high-frequency energy (detectable by variance of Laplacian).
* **Motion blur:** directional PSF; rare for fixed specimens.
* **Saturation:** non-linear clipping — information above the ceiling is unrecoverable.
* **JPEG compression:** 8×8 block artifacts, ringing near edges.

## 3. Estimating noise in a single image [R]

* **MAD of the Laplacian / high-pass residual:** σ̂ ≈ 1.4826 · median(|r − median(r)|) where r is the residual after a
  3×3 median or Gaussian — robust to edges (a widely used robust-statistics estimator).
* **Background patch statistics:** after segmentation, mean and SD of background pixels; SNR ≈ (μ_fg − μ_bg) / σ_bg.
  This is the definition used in the app's Quality Laboratory, labelled **"contrast-to-noise proxy"** because the
  background SD contains structure as well as noise.

## 4. Denoising trade-offs

| Filter | Removes | Preserves | Cost / risk |
|---|---|---|---|
| Gaussian σ | Gaussian noise | Nothing specifically; blurs edges | Shrinks small objects, merges close nuclei |
| Median k | Salt-and-pepper, shot spikes | Edges better than Gaussian | Removes structures smaller than k/2; corners rounded |
| Bilateral | Gaussian noise in flat regions | Strong edges | Slow at large d; staircase artifacts |
| Non-local means | Most noise | Texture | **Not available** in the verified OpenCV.js build |

**Key risk [E]:** every denoiser is a low-pass bias; measurements of size and intensity change. The app records
the filter and parameters with every result, and the validation protocol (23) measures their effect on Dice.

## 5. Synthetic degradation for testing [R]

The test generator (`tests/fixtures/generate.py`) renders elliptical nuclei with known masks and then applies,
in this order: illumination field → Poisson noise at chosen photon level → Gaussian read noise → optional blur
→ 8-bit quantisation and clipping. Because the ground truth is known exactly, each degradation's effect on
segmentation accuracy can be measured (SIMCEP follows the same idea, Lehmussola et al. 2007).

## Open questions
* How well does the MAD estimator track true σ on our synthetic images? Measured in `docs/validation-report.md`.
