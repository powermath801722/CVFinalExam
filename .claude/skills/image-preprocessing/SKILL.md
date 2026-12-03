---
name: image-preprocessing
description: Channel selection, background correction, denoising, CLAHE — and their measurement biases. Use when before segmentation, to correct background, noise and contrast.
---

# image-preprocessing

**Shared by:** opencv-expert, microscopy-segmentation-expert

## When to use
Before segmentation, to correct background, noise and contrast.

## Procedure
Order: channel → invert? → background (top-hat radius > object, or Gaussian division) → denoise (Gaussian σ 1–2 / median 3–5) → CLAHE (clip 2, tiles 8) → segment.
Apply the *same* config to every image compared; store parameters.
App specifics (pipeline 1.1.0): the top-hat uses an octagon decomposition (D13) and its opening is estimated on a Gaussian σ2 copy (D18); a fixed (global) threshold after the top-hat is a manual choice only (K14).

## Mathematical definitions
Top-hat I − open(I,B); Gaussian kernel; CLAHE clip β = clip·N/L.

## Scientific considerations
All filters bias size/intensity; quantify effect via validation.

## Implementation standards
Preprocessed image feeds the mask only; intensity features use the original channel.

## Common mistakes
σ larger than inter-nucleus gap; equalisation before intensity measurement.

## Verification
Validation sweep with/without each step (docs/validation-report.md).

## Sources
docs/04; Zuiderveld 1994; Sternberg 1983

## Examples
knowledge/opencv-expert/examples/02
