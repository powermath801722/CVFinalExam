# Morphometry page notes for Scribe (Euler hand-off)

Wording for the in-app page `#/learn/morphometry`. All numbers come from **synthetic** shapes, were measured by Euler, and are
pinned in `tests/morphometry.test.mjs`. Full tables are in docs/22 §"Morphometry: measured grid biases". Keep the evidence
labels when you adapt the text.

## Required callout (verbatim or near-verbatim)

> **Circularity is comparable only between objects of similar size.** On a pixel grid, a perfect disc does not score 1:
> large digital discs score about 0.91. Small objects can score **above 1 when their area is below about 200 px²**, and an
> object does not have to be flagged "small" for this to happen. Do not read circularity above 1 as "rounder than a circle".
> It is a digitisation artefact. [measured, synthetic]

## Supporting points (short form for the page)

- **Why.** The area counts whole pixels, but the perimeter is traced through pixel centres along an 8-connected outline.
  Small objects therefore get too little perimeter for their area, and slanted edges get too much (+4.95 % on large discs).
  [measured, synthetic]
- **Shape ranking can invert at small sizes.** A 10 × 10 px square scores 0.97, which is rounder than a radius-5 px disc
  (0.94), even though a true square's value is 0.785. [measured, synthetic]
- **The same object can score differently.** The value depends on where the object sits relative to the pixel grid: a
  radius-10 px disc scores 0.92 or 0.96. It also depends on its rotation: a 40 px square scores 0.71–0.83. [measured, synthetic]
- **Downsampling changes shape values.** Areas and lengths are rescaled to original pixels. Shape descriptors are
  re-measured on the coarser grid, though: the same disc scored 0.91 at full resolution and 0.997 at 1/4 resolution.
  Compare shape descriptors only between analyses run at the same scale. [measured, synthetic]
- **Solidity of convex shapes is also below 1 for small objects.** A digital disc scores 0.91 at radius 5 px and 0.99 at
  radius 50 px. [measured, synthetic]
- **Recommendation.** Calibrate any "round" or "irregular" threshold on reference shapes of the expected size. Report
  shape descriptors with the analysis scale. [R]

## Limits (must stay visible)

Shape descriptors describe a **mask**, not a cell. Low circularity can come from a segmentation error, a mitotic figure,
a dying cell or an imaging artefact. The app never assigns biological states. [R]
