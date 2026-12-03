# Contrast math: WCAG relative luminance, contrast ratio, and translucent surfaces
**Sources:** [D] WCAG 2.2 glossary "relative luminance" and "contrast ratio" https://www.w3.org/TR/WCAG22/#dfn-relative-luminance ;
[D] Understanding SC 1.4.3 Contrast (Minimum) https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html ; [D] Understanding SC 1.4.11
https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html ; [D] WCAG WG wiki on the threshold erratum https://www.w3.org/WAI/GL/wiki/Relative_luminance ;
[D] Compositing and Blending Level 1 (simple alpha compositing) https://www.w3.org/TR/compositing-1/ .

## Formula ([D] WCAG 2.2)
For an sRGB colour with 8-bit channels R8, G8, B8:
```
C_sRGB = C8 / 255
C_lin  = C_sRGB / 12.92                      if C_sRGB <= 0.04045
       = ((C_sRGB + 0.055) / 1.055) ^ 2.4    otherwise
L = 0.2126 R_lin + 0.7152 G_lin + 0.0722 B_lin
contrast = (L1 + 0.05) / (L2 + 0.05),   L1 = lighter, L2 = darker      → range 1:1 … 21:1
```
* WCAG 2.0/2.1 printed the threshold as 0.03928; WCAG 2.2 uses 0.04045 (the sRGB standard value). For 8-bit inputs no value
  falls between the two thresholds, so results are identical ([D] WG wiki; easy to verify: 10/255 = 0.0392, 11/255 = 0.0431).
* Thresholds (AA): normal text 4.5:1; large text (≥ 18 pt ≈ 24 CSS px, or ≥ 14 pt ≈ 18.66 CSS px bold) 3:1; UI component
  boundaries, focus indicators and meaningful graphics 3:1 (SC 1.4.11). AAA text is 7:1.
* Do **not** round up: 4.47:1 fails 4.5:1.
* Anchor values: black/white = 21:1; `#767676` on white ≈ 4.54:1 (the lightest neutral grey that passes on white).

## Translucent surfaces ([R], using [D] simple alpha compositing)
A glass panel with tint colour T and alpha a over backdrop B shows approximately `C = a·T + (1−a)·B` per channel (simple
source-over in the gamma-encoded sRGB values, which is how browsers blend by default). Blur only *averages* the backdrop, so the
worst cases are the extreme backdrops **pure black and pure white**. Therefore:
* Check every text token against `composite(tint, alpha, #000)` **and** `composite(tint, alpha, #fff)`; the panel's alpha is the
  smallest value for which both pass. This is what `examples/03-contrast-check.mjs` does.
* Light glass (white tint) over black: C = 255·a. Dark text on it needs a high a. Dark glass over white: same problem mirrored.
  This is why HIG's *clear* glass needs a dimming layer over bright media, and why we keep text only on *regular* (high-alpha) glass.
* The solid fallback (`prefers-reduced-transparency`, no `backdrop-filter`) must pass on its own.

## Limits of WCAG 2 contrast ([R])
* The ratio is not perceptually uniform (dark-mode pairs can pass yet feel weak; some light pairs fail yet read well). HIG mentions
  APCA as an alternative measure; WCAG 2.2 AA remains our normative gate — APCA may be reported as additional information only.

## Measured with `examples/03-contrast-check.mjs` (node v22.23.5, 2026-12-03)
* Anchors reproduce the spec: black/white 21.00:1, `#767676`/white 4.54:1.
* Apple-like grey `#8e8e93` as a border on `#f5f5f7` gives **2.99:1 — fails SC 1.4.11** (we use `#7c7c80`, 3.82:1). Small
  differences matter; always compute.
* White glass needs alpha ≥ 0.82 for `--accent` text to stay ≥ 4.5:1 over a black backdrop; dark glass needs ≥ 0.85 over white.
  Thin "clear"-style glass (alpha ≈ 0.3–0.5) cannot carry text over arbitrary microscopy images.
* Okabe–Ito overlay colours (`examples/02-overlay-palette.mjs`): 5 of 7 are < 3:1 against white (yellow 1.32:1), so overlay
  strokes need a contrasting halo on brightfield images.
