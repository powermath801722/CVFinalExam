// Example 02 — paired percentile-bootstrap 95% CI for the difference in mean per-image F1 (method A − method B).
// ALL NUMBERS BELOW ARE SYNTHETIC (hand-written for illustration). They are NOT results of any method on any dataset.
//
// Method [E/R]: the IMAGE is the resampling unit; both methods were scored on the SAME images, so we resample image
// indices and recompute mean(F1_A[i] − F1_B[i]) (paired bootstrap). Percentile interval = 2.5th and 97.5th
// percentiles of B bootstrap replicates (Efron & Tibshirani 1993, textbook; not in docs/19 — treat as standard practice).
// If images are nested in experiments/plates, resample the experiments instead (cluster bootstrap; see docs/10, Lazic 2010).
//
// Run: node 02-bootstrap-f1-diff.mjs
function mulberry32(seed) {                       // small, well-known 32-bit PRNG; deterministic given the seed
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
function quantile(sorted, p) {                    // linear interpolation between order statistics (type 7)
  const h = (sorted.length - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

/** Paired percentile bootstrap of mean(a[i] − b[i]). */
export function pairedBootstrapCI(a, b, { B = 10000, seed = 12345, alpha = 0.05 } = {}) {
  if (a.length !== b.length || a.length < 2) throw new Error('need paired arrays of equal length ≥ 2');
  const d = a.map((x, i) => x - b[i]); const n = d.length; const rnd = mulberry32(seed);
  const reps = new Float64Array(B);
  for (let r = 0; r < B; r++) { let s = 0; for (let k = 0; k < n; k++) s += d[Math.floor(rnd() * n)]; reps[r] = s / n; }
  reps.sort();
  return { n, observed: mean(d), lo: quantile(reps, alpha / 2), hi: quantile(reps, 1 - alpha / 2), B, seed };
}

// --- SYNTHETIC per-image F1 at IoU 0.5 for 20 images (illustrative values only) ---
const F1_ML        = [0.91, 0.88, 0.93, 0.85, 0.90, 0.79, 0.94, 0.87, 0.92, 0.83, 0.89, 0.90, 0.86, 0.95, 0.81, 0.88, 0.92, 0.84, 0.90, 0.87];
const F1_CLASSICAL = [0.89, 0.80, 0.92, 0.78, 0.88, 0.70, 0.93, 0.85, 0.90, 0.74, 0.86, 0.91, 0.80, 0.94, 0.72, 0.87, 0.90, 0.79, 0.89, 0.85];
// A second synthetic case where the methods are practically equivalent (difference straddles 0).
const F1_TIE_A = [0.80, 0.85, 0.78, 0.90, 0.82, 0.88, 0.76, 0.84, 0.86, 0.81];
const F1_TIE_B = [0.82, 0.83, 0.80, 0.88, 0.83, 0.87, 0.78, 0.82, 0.87, 0.80];

const fmt = r => `n=${r.n} images, mean ΔF1 = ${r.observed.toFixed(4)}, 95% CI [${r.lo.toFixed(4)}, ${r.hi.toFixed(4)}] (B=${r.B}, seed=${r.seed})`;
console.log('SYNTHETIC DATA — illustration of the procedure only.');
console.log('Case 1 (ML − classical):', fmt(pairedBootstrapCI(F1_ML, F1_CLASSICAL)));
console.log('Case 2 (near-tie)      :', fmt(pairedBootstrapCI(F1_TIE_A, F1_TIE_B)));
const r1 = pairedBootstrapCI(F1_ML, F1_CLASSICAL), r1b = pairedBootstrapCI(F1_ML, F1_CLASSICAL);
console.log('Reproducible with same seed:', r1.lo === r1b.lo && r1.hi === r1b.hi);
const other = [1, 2, 3].map(s => pairedBootstrapCI(F1_ML, F1_CLASSICAL, { seed: s }));
console.log('Monte-Carlo spread over seeds 1..3 (lo, hi):', other.map(r => `[${r.lo.toFixed(4)}, ${r.hi.toFixed(4)}]`).join(' '));
// Acceptance rule from 01-ml-acceptance-checklist.md: ML must beat the best classical pipeline by a pre-registered
// margin δ (here 0.02) with the WHOLE CI above δ — not merely a CI excluding 0.
const delta = 0.02;
for (const [name, r] of [['Case 1', r1], ['Case 2', pairedBootstrapCI(F1_TIE_A, F1_TIE_B)]])
  console.log(`${name}: CI lower bound ${r.lo.toFixed(4)} ${r.lo > delta ? '>' : '≤'} δ=${delta} → ${r.lo > delta ? 'meets' : 'does NOT meet'} the superiority criterion`);
