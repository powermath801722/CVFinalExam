---
name: mathematical-morphology
description: Erosion, dilation, opening, closing, top-hat, hole filling, distance transforms. Use when cleaning masks, background estimation, distance transforms, separation.
---

# mathematical-morphology

**Shared by:** opencv-expert, microscopy-segmentation-expert, morphology-expert

## When to use
Cleaning masks, background estimation, distance transforms, separation.

## Procedure
Use elliptical structuring elements for isotropy; opening to remove noise, closing to bridge gaps; top-hat for background; distance transform for markers.

## Mathematical definitions
A⊖B, A⊕B, opening, closing, top-hat (docs/22).

## Scientific considerations
Opening with radius r deletes objects of width < 2r.

## Implementation standards
Radius chosen relative to expected object size (stored).

## Common mistakes
Square kernels producing anisotropy; closing merging neighbours.

## Verification
Unit test: opening removes 1-px specks but keeps r=8 discs.

## Sources
docs/22; Gonzalez & Woods ch. 9

## Examples
knowledge/morphology-expert/examples/
