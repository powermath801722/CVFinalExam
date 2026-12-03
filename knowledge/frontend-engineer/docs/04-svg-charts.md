# Honest, accessible SVG charts without a library
**Sources:** [D] MDN SVG https://developer.mozilla.org/en-US/docs/Web/SVG ; [D] MDN SVG `<title>` https://developer.mozilla.org/en-US/docs/Web/SVG/Element/title ;
[D] MDN `viewBox` https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/viewBox ; [E] Freedman D, Diaconis P. On the histogram as a
density estimator: L2 theory. Z. Wahrscheinlichkeitstheorie verw. Gebiete 1981;57:453–476 https://doi.org/10.1007/BF01025868 ;
[E] Lord SJ et al. SuperPlots. J Cell Biol 2020;219(6):e202001064 https://doi.org/10.1083/jcb.202001064 ; [D] HIG Charting data
https://developer.apple.com/design/human-interface-guidelines/charting-data .

## Why SVG ([R])
* Vector, resolution-independent, DOM-inspectable, stylable by CSS tokens (light/dark), exportable as a file. Chart sizes in this
  app (≤ a few thousand marks) are well within SVG comfort; switch to canvas only for > ~10⁴ marks.
* `viewBox="0 0 W H"` + CSS `width: 100%` gives responsive scaling; keep stroke widths readable with `vector-effect: non-scaling-stroke`.

## Accessibility ([D] MDN/HIG, applied [R])
* `<svg role="img" aria-labelledby="t d">` with `<title id="t">` (short name) and `<desc id="d">` (what it shows, n, units).
* Provide the numbers as a real `<table>` (toggle "Show data") — screen readers and copy/paste both need it.
* Do not encode meaning by colour only; label series directly; tokens give ≥ 3:1 for bars against the background.

## Histogram binning: Freedman–Diaconis ([E] Freedman & Diaconis 1981)
* Bin width `h = 2 · IQR · n^(−1/3)`; number of bins `k = ceil((max − min) / h)`. Robust to outliers because it uses the IQR.
* Edge cases ([R]): IQR = 0 (many ties, e.g. integer areas of tiny objects) → fall back to Sturges `ceil(log2 n) + 1`; n < 2 →
  one bin; cap k (e.g. ≤ 200) so a single extreme value can't produce thousands of empty bins.
* Quantiles: we use linear interpolation between order statistics (`(n−1)·p`, "type 7"); document the choice — different
  definitions change IQR slightly.
* The last bin is closed on the right so `max` is counted. Show bin width and n in the chart description.
* Implementation and Node test: `examples/01-svg-histogram.mjs`, `examples/01-svg-histogram.test.mjs`.

## Honesty rules ([R], with scientific-visualization skill)
* Bar/histogram y-axes start at zero. Units on every axis label ("Area (px²)" unless calibrated).
* Per-object distributions pooled across images are not replicates — for group comparisons use SuperPlots (per-object points
  coloured by replicate, replicate means overlaid) [E] Lord 2020.
* Never smooth (KDE) without saying so and stating the bandwidth.
