# Tests, intervals, effect sizes, multiplicity
**Sources:** [D] NIST/SEMATECH e-Handbook of Statistical Methods https://www.itl.nist.gov/div898/handbook/ (t-tests §1.3.5.3, Mann–Whitney/nonparametric) ; repo docs/22.
* Welch t with Welch–Satterthwaite df; Mann–Whitney U with normal approximation for n > ~20 per group, exact otherwise.
* t quantiles: invert the Student-t CDF (regularised incomplete beta) numerically; check against tables (t₀.₉₇₅,₂ = 4.303, t₀.₉₇₅,₁₀ = 2.228).
* Holm step-down controls family-wise error with more power than Bonferroni.
* Bootstrap percentile CI with a **seeded** PRNG for reproducibility.

## Verified implementation (examples/stats-core.mjs self-test output)
t₀.₉₇₅ for df 2/10/30 = 4.3027/2.2281/2.0423 (tables 4.303/2.228/2.042); Φ(1.96) = 0.9750; Welch t/df on a hand-computed case match;
Holm and Mann–Whitney checks pass. Note: `phi` uses a high-precision erf approximation (Numerical Recipes erfc Chebyshev form, |error| < 1.2e-7).
