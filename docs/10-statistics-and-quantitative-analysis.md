# 10 — Statistics and quantitative analysis

**Sources:** Cumming, Fidler & Vaux 2007 (JCB, error bars); Lord et al. 2020 (SuperPlots, JCB); Lazic 2010 (pseudoreplication);
NIST/SEMATECH e-Handbook of Statistical Methods https://www.itl.nist.gov/div898/handbook/ . See 19.

## 1. Descriptive statistics (implemented, `js/stats.js`)
* n, mean, median, SD (sample, n−1), SEM = SD/√n, IQR, min/max, MAD.
* 95% CI of the mean: `x̄ ± t_{0.975, n−1} · SEM` (t quantiles from an exact inverse via bisection on the
  regularised incomplete beta function — unit-tested against tabulated values).
* Bootstrap 95% CI of the median (percentile bootstrap, 2000 resamples, seeded PRNG for reproducibility).

## 2. Distributions and outliers
Histograms with Freedman–Diaconis bin width `2·IQR·n^(−1/3)`. Outliers flagged (not removed) by Tukey fences
`Q1 − 1.5·IQR`, `Q3 + 1.5·IQR`. Removing outliers changes results → only by explicit user action, recorded in provenance.

## 3. The unit of analysis — pseudoreplication [E]
Cells from one well/specimen are **not independent biological replicates**. Treating 3 000 cells from 3 dishes as
n = 3 000 inflates significance enormously (Lazic 2010; Lord 2020). The app:
1. Requires a **biological replicate** id on every image (defaults to the image itself) and an optional technical
   replicate id.
2. Computes **per-replicate summaries** (median per replicate), then the group comparison on those summaries.
3. Shows a **SuperPlot**: all cells as faint points coloured by replicate, replicate summaries (medians by default, means if
   chosen) as large markers, and the mean of those replicate summaries with its 95% CI (`js/ui/charts.js` `superPlot`).
4. Displays "n = 3 biological replicates (2,714 objects)" — never just the cell count.

## 4. Group comparison
| Situation | Method (implemented) | Assumptions |
|---|---|---|
| 2 groups, replicate means | Welch's t-test | Approx. normal replicate means; unequal variances OK |
| 2 groups, robust | Mann–Whitney U (exact for small n, normal approx. otherwise) | Exchangeability; tests distribution shift |
| Effect size | Cohen's d (pooled), Hedges' g correction; difference of means with 95% CI | — |
| > 2 groups | Not implemented → **future work** (ANOVA / mixed models); documented | — |

With n = 3 replicates per group, power is low; the app shows the effect size with CI first and the p-value second
(Cumming 2007).

## 5. Multiple comparisons
When the user compares many features at once, p-values are adjusted with **Holm–Bonferroni** and the number of tests
is displayed. Exploratory analyses are labelled "exploratory".

## 6. Uncertainty reporting rules [R]
* Always state n and what n counts.
* Error bars labelled (SD vs. SEM vs. 95% CI).
* No "significant" without the test, n, effect size and CI.
* Segmentation uncertainty is **not** included in these CIs — stated as a limitation (25).

## Implementation notes (Step 9, Quinn)
* Mann–Whitney p is **exact** (full enumeration of mid-rank splits, ties handled) when C(N, n₁) ≤ 200 000 (e.g. 9 vs 9); normal approximation otherwise (review N4).
* With 3 vs 3 replicates the smallest attainable exact Mann–Whitney p is **0.1** — the test cannot reach 0.05 at that size
  (two-sided, no ties: p_min = 2/C(n₁+n₂, n₁) = 2/20). The Quantify view states this next to the Mann–Whitney result (`js/ui/view-quant.js`,
  "with 3 vs 3 replicates the smallest possible exact Mann–Whitney p is 0.1").
* Rows must carry `configHash` so mixed analysis configurations are detected; complete group/batch confounding is flagged.
* Bootstrap CIs are not shown for replicate-level n ≤ 5 (they collapse to the range) and are never computed on pooled cells (Euler review N7).
