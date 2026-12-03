# Phase 1 pre-registration (Verity) — written BEFORE any variant was run on tuning seeds 21-23
Variants (2x2 factorial, everything else = shipped pipeline 1.1.0):
  A = D18 ON  + octagon 'alternate'   (shipped)
  B = D18 OFF + octagon 'alternate'   (opening on unsmoothed channel)
  C = D18 ON  + octagon 'regular'
  D = D18 OFF + octagon 'regular'
Data: tuning seeds 21,22,23 x 13 conditions = 39 images. Test seeds 11-13 are not read.
Configs: 10 frozen configs (benchmarks/configs.json) on every image; brightfield-like additionally with invert:true (+inv).
Primary endpoint: macro mean objF1 (IoU>0.5) of the DEFAULT config otsu+dtws over the 39 tuning images, where the
  brightfield-like images use the +inv variant (the app's Advisor rule A1 inverts brightfield; as-is is reported too).
Decision rule:
  1. Choose the variant cell with highest primary endpoint.
  2. A difference |dObjF1| < 0.005 between best and a competitor is a TIE; break ties by mean DSB (same images/config).
  3. If |dDSB| < 0.005 as well, keep the shipped setting (A) for that factor (no change without evidence).
  Factor answers: (a) D18 keep/drop and (b) alternate/regular follow from the chosen cell.
Reported but NOT decisive: per-condition means, all-10-config grand mean, Dice, merges/splits, count error.
Safety note (reported, not overriding): any condition where the chosen cell lowers otsu+dtws mean objF1 by > 0.05 vs A.
2026-12-03T20:22:58Z
