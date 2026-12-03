---
name: microscopy-image-analysis
description: Modalities, optics, calibration, artifacts, what an image can and cannot show. Use when choosing how to treat an image: modality, polarity, channel, calibration.
---

# microscopy-image-analysis

**Shared by:** microscopy-segmentation-expert

## When to use
Choosing how to treat an image: modality, polarity, channel, calibration.

## Procedure
1. Identify modality (fluorescence, brightfield, phase) and polarity (bright-on-dark or dark-on-bright).
2. Choose analysis channel (single fluorescence channel beats luminance).
3. Check histogram for saturation / under-exposure (QC).
4. Calibration: px unless µm/px with a source is supplied.
5. Record all of the above as metadata.

## Mathematical definitions
Rayleigh d = 0.61λ/NA; Nyquist pixel ≤ d/2.

## Scientific considerations
2-D images are projections/sections; JPEG is unsuitable for intensity work.

## Implementation standards
Never compare raw intensities across differently acquired images.

## Common mistakes
Thresholding phase-contrast halos; luminance on multi-channel fluorescence.

## Verification
Metadata present for every image used in a comparison.

## Sources
docs/01, docs/02; Waters 2009; North 2006

## Examples
docs/01 tables
