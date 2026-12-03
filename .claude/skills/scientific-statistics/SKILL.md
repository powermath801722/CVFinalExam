---
name: scientific-statistics
description: Descriptive stats, CIs, Welch/Mann-Whitney, effect sizes, Holm, SuperPlots. Use when summaries, CIs, group comparisons.
---

# scientific-statistics

**Shared by:** morphology-expert, validation-expert, statistics-expert

## When to use
Summaries, CIs, group comparisons.

## Procedure
1. Decide the experimental unit (biological replicate).
2. Summarise cells per replicate (median), then compare replicates.
3. Report n (replicates and cells), effect size with 95% CI, then p.
4. Holm-adjust multiple features; label exploratory analyses.

## Mathematical definitions
Welch t, Welch–Satterthwaite df, Cohen's d/Hedges' g, Mann–Whitney U, bootstrap percentile CI (docs/22).

## Scientific considerations
Pseudoreplication inflates significance (Lazic 2010).

## Implementation standards
`js/stats.js` pure, seeded bootstrap.

## Common mistakes
SEM error bars unlabelled; t-test on 3000 cells.

## Verification
tests/stats compares to tabulated t quantiles and hand-computed examples.

## Sources
docs/10; Cumming 2007; Lord 2020

## Examples
knowledge/statistics-expert/examples/
