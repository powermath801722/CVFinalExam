// js/stats.js — replicate-aware statistics for MicroScope Research Lab (Quinn).
// Pure ES module, no dependencies, no DOM, no I/O. Contract: docs/architecture.md §5. Formulas: docs/22.
//
// Scientific rules enforced here (docs/10, docs/11):
//  * The experimental unit is the BIOLOGICAL REPLICATE, never the cell (Lazic 2010; Lord et al. 2020).
//    compareGroups() summarises cells per replicate first and tests only those summaries.
//  * Effect size with 95% CI is reported alongside the p-value (Cumming, Fidler & Vaux 2007).
//  * Segmentation uncertainty is NOT propagated into any interval computed here (docs/10 §6).
//
// Conventions: sample variance/SD use n−1; quantile() is linear interpolation (Hyndman–Fan type 7);
// non-finite values (NaN, ±Infinity, null, undefined) are ignored by every descriptive function.

// ---------------------------------------------------------------- helpers
/** Single numeric-coercion rule used everywhere: finite numbers, or non-empty numeric strings. Booleans, '', null,
 *  undefined, objects and non-finite values → NaN (i.e. "missing"). */
export function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && v.trim() !== '') { const x = Number(v); return Number.isFinite(x) ? x : NaN; }
  return NaN;
}
const finite = arr => {
  const out = [];
  if (!arr) return out;
  for (const v of arr) { const x = toNum(v); if (!Number.isNaN(x)) out.push(x); }
  return out;
};
const sorted = a => [...a].sort((x, y) => x - y);

// ---------------------------------------------------------------- descriptive
export function mean(arr) { const a = finite(arr); if (!a.length) return NaN; let s = 0; for (const x of a) s += x; return s / a.length; }

export function variance(arr) {
  const a = finite(arr); const n = a.length; if (n < 2) return NaN;
  const m = mean(a); let s = 0; for (const x of a) s += (x - m) ** 2; return s / (n - 1);
}
export const sd = arr => Math.sqrt(variance(arr));
export function sem(arr) { const n = finite(arr).length; return n < 2 ? NaN : sd(arr) / Math.sqrt(n); }

/** Linear-interpolation quantile (type 7), q in [0,1]. */
export function quantile(arr, q) {
  const s = sorted(finite(arr)); if (!s.length || !(q >= 0 && q <= 1)) return NaN;
  const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.min(lo + 1, s.length - 1);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}
export const median = arr => quantile(arr, 0.5);
export const iqr = arr => quantile(arr, 0.75) - quantile(arr, 0.25);
/** Raw median absolute deviation. Pass scale = 1.4826 for a robust σ estimate under normality (docs/22). */
export function mad(arr, scale = 1) { const a = finite(arr); if (!a.length) return NaN; const m = median(a); return scale * median(a.map(x => Math.abs(x - m))); }

/** Descriptive summary. ci95 = mean ± t(0.975, n−1)·SEM; null when n < 2. */
export function describe(arr) {
  const a = finite(arr), n = a.length;
  if (!n) return { n: 0, mean: NaN, median: NaN, sd: NaN, sem: NaN, min: NaN, max: NaN, q1: NaN, q3: NaN, iqr: NaN, mad: NaN, ci95: null };
  const s = sorted(a), m = mean(a), q1 = quantile(a, 0.25), q3 = quantile(a, 0.75);
  const sdv = n > 1 ? sd(a) : NaN, se = n > 1 ? sdv / Math.sqrt(n) : NaN;
  let ci95 = null;
  if (n > 1) { const h = tinv(0.975, n - 1) * se; ci95 = [m - h, m + h]; }
  return { n, mean: m, median: quantile(a, 0.5), sd: sdv, sem: se, min: s[0], max: s[n - 1], q1, q3, iqr: q3 - q1, mad: mad(a), ci95 };
}

// ---------------------------------------------------------------- distributions
const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
/** log Γ(z), Lanczos approximation (Numerical Recipes gammln form), z > 0. */
export function lgamma(z) { let y = z, t = z + 5.5; t -= (z + 0.5) * Math.log(t); let s = 1.000000000190015; for (const c of LG) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / z); }

function betacf(a, b, x) {
  const TINY = 1e-300; let c = 1, d = 1 - (a + b) * x / (a + 1); if (Math.abs(d) < TINY) d = TINY; d = 1 / d; let h = d;
  for (let m = 1; m < 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY; d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-16) break;
  }
  return h;
}
/** Regularised incomplete beta I_x(a, b). */
export function ibeta(x, a, b) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
/** Student-t CDF P(T ≤ t) with df > 0 (df may be non-integer, e.g. Welch). */
export function tcdf(t, df) {
  if (!(df > 0) || Number.isNaN(t)) return NaN;
  if (t === Infinity) return 1; if (t === -Infinity) return 0;
  if (t === 0) return 0.5;
  const t2 = t * t;
  // Lower tail P(T ≤ −|t|). For |t| < 1, x = df/(df+t²) is close to 1, so use the complementary form for accuracy.
  const p = t2 >= 1 ? 0.5 * ibeta(df / (df + t2), df / 2, 0.5) : 0.5 * (1 - ibeta(t2 / (df + t2), 0.5, df / 2));
  return t >= 0 ? 1 - p : p;
}
/** Student-t quantile: t such that tcdf(t, df) = p, by bisection (exact to ~1e-12 within ±1e6). */
export function tinv(p, df) {
  if (!(p > 0 && p < 1) || !(df > 0)) return NaN;
  if (p === 0.5) return 0;
  let lo = -1e6, hi = 1e6;
  for (let i = 0; i < 300 && hi - lo > 1e-13 * Math.max(1, Math.abs(lo)); i++) { const mid = (lo + hi) / 2; if (tcdf(mid, df) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
function erfc(x) { const t = 1 / (1 + 0.5 * Math.abs(x)); const y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? y : 2 - y; }
/** Standard normal CDF via erfc (Numerical Recipes Chebyshev form, fractional error < 1.2e-7), so far tails do not
 *  underflow to 0 through cancellation. */
export const phi = z => 0.5 * erfc(-z / Math.SQRT2);

// ---------------------------------------------------------------- tests and effect sizes
/** Welch's unequal-variance t-test, two-sided. Returns NaNs when a group has n < 2 or both variances are 0. */
export function welch(aIn, bIn) {
  const a = finite(aIn), b = finite(bIn), n1 = a.length, n2 = b.length;
  const nan = { t: NaN, df: NaN, p: NaN, se: NaN, diff: n1 && n2 ? mean(a) - mean(b) : NaN };
  if (n1 < 2 || n2 < 2) return nan;
  const va = variance(a) / n1, vb = variance(b) / n2, se = Math.sqrt(va + vb);
  if (!(se > 0)) return nan;
  const diff = mean(a) - mean(b), t = diff / se;
  const df = (va + vb) ** 2 / (va ** 2 / (n1 - 1) + vb ** 2 / (n2 - 1));
  return { t, df, p: Math.min(1, 2 * tcdf(-Math.abs(t), df)), se, diff };
}

/** Mid-ranks of the pooled sample. Returns { ranks2 (doubled, integer), tieTerm Σ(k³−k) }. */
function midRanks2(vals) {
  const idx = vals.map((v, i) => i).sort((i, j) => vals[i] - vals[j]);
  const r2 = new Array(vals.length); let tie = 0;
  for (let i = 0; i < idx.length;) {
    let j = i; while (j + 1 < idx.length && vals[idx[j + 1]] === vals[idx[i]]) j++;
    const k = j - i + 1; tie += k ** 3 - k;
    for (let q = i; q <= j; q++) r2[idx[q]] = i + j + 2; // 2 × ((i+j)/2 + 1)
    i = j + 1;
  }
  return { r2, tie };
}

/** Exact Mann–Whitney is used whenever the number of splits C(n₁+n₂, n₁) is at most this. */
export const MW_EXACT_MAX_SPLITS = 200000;
function binom(n, k) { k = Math.min(k, n - k); let c = 1; for (let i = 1; i <= k; i++) c = c * (n - k + i) / i; return Math.round(c); }

/**
 * Mann–Whitney U (Wilcoxon rank-sum), two-sided. U is U₁ for sample a (U₁ = R₁ − n₁(n₁+1)/2).
 * Exact permutation p (full enumeration of all C(n₁+n₂, n₁) splits of the pooled mid-ranks, so ties are handled
 * conditionally) when C(n₁+n₂, n₁) ≤ MW_EXACT_MAX_SPLITS (200 000); otherwise normal approximation with tie
 * correction, no continuity correction.
 * p = P(|U − n₁n₂/2| ≥ |U_obs − n₁n₂/2|).
 */
export function mannWhitney(aIn, bIn) {
  const a = finite(aIn), b = finite(bIn), n1 = a.length, n2 = b.length;
  if (!n1 || !n2) return { U: NaN, z: NaN, p: NaN, method: 'none' };
  const N = n1 + n2, { r2, tie } = midRanks2([...a, ...b]);
  let R1x2 = 0; for (let i = 0; i < n1; i++) R1x2 += r2[i];
  const U = R1x2 / 2 - n1 * (n1 + 1) / 2, mu = n1 * n2 / 2;
  const varU = n1 * n2 / 12 * ((N + 1) - tie / (N * (N - 1)));
  const z = varU > 0 ? (U - mu) / Math.sqrt(varU) : 0;
  if (binom(N, n1) <= MW_EXACT_MAX_SPLITS) {
    // Work in doubled rank sums (integers) so the comparison is exact.
    const obsDev2 = Math.abs(R1x2 - n1 * (N + 1)); // = 2·|R₁ − E[R₁]| = 2·|U − μ|
    let extreme = 0, total = 0;
    const rec = (start, left, sum) => {
      if (left === 0) { total++; if (Math.abs(sum - n1 * (N + 1)) >= obsDev2) extreme++; return; }
      for (let i = start; i <= N - left; i++) rec(i + 1, left - 1, sum + r2[i]);
    };
    rec(0, n1, 0);
    return { U, z, p: extreme / total, method: 'exact' };
  }
  return { U, z, p: varU > 0 ? Math.min(1, 2 * phi(-Math.abs(z))) : 1, method: 'normal' };
}

/** Cohen's d (pooled SD) and Hedges' g = d·(1 − 3/(4(n₁+n₂)−9)). NaN when n₁ or n₂ < 2 or pooled SD = 0. */
export function hedgesG(aIn, bIn) {
  const a = finite(aIn), b = finite(bIn), n1 = a.length, n2 = b.length;
  if (n1 < 2 || n2 < 2) return { d: NaN, g: NaN };
  const sp = Math.sqrt(((n1 - 1) * variance(a) + (n2 - 1) * variance(b)) / (n1 + n2 - 2));
  if (!(sp > 0)) return { d: NaN, g: NaN };
  const d = (mean(a) - mean(b)) / sp;
  return { d, g: d * (1 - 3 / (4 * (n1 + n2) - 9)) };
}

/** Holm step-down adjusted p-values, returned in input order. Non-finite entries stay NaN and are not counted in m. */
export function holm(ps) {
  const adj = ps.map(() => NaN);
  const o = ps.map((p, i) => [p, i]).filter(([p]) => Number.isFinite(p)).sort((x, y) => x[0] - y[0]);
  const m = o.length; let run = 0;
  o.forEach(([p, i], k) => { run = Math.max(run, Math.min(1, (m - k) * p)); adj[i] = run; });
  return adj;
}

// ---------------------------------------------------------------- resampling
/** Seeded 32-bit PRNG (mulberry32). Returns a function producing floats in [0, 1). */
export function mulberry32(seed) {
  let s = seed | 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** Percentile bootstrap 95% CI of stat(arr). Deterministic for a given seed. null when n < 2. */
export function bootstrapCI(arr, stat = median, B = 2000, seed = 1) {
  const a = finite(arr), n = a.length; if (n < 2) return null;
  const r = mulberry32(seed), out = new Array(B), s = new Array(n);
  for (let i = 0; i < B; i++) { for (let j = 0; j < n; j++) s[j] = a[Math.floor(r() * n)]; out[i] = stat(s); }
  return [quantile(out, 0.025), quantile(out, 0.975)];
}

// ---------------------------------------------------------------- distributions / outliers
/**
 * Freedman–Diaconis histogram bins: width = 2·IQR·n^(−1/3). Falls back to Sturges (⌈log₂n⌉+1 bins) when IQR = 0,
 * and to one unit-wide bin when all values are equal. Bin count capped at maxBins (default 200).
 * Returns { width, edges, method }; edges has bins+1 entries covering [min, max].
 */
export function fdBins(arr, maxBins = 200) {
  const a = finite(arr), n = a.length;
  if (!n) return { width: NaN, edges: [], method: 'empty' };
  let lo = Infinity, hi = -Infinity; for (const x of a) { if (x < lo) lo = x; if (x > hi) hi = x; }
  if (hi === lo) return { width: 1, edges: [lo - 0.5, lo + 0.5], method: 'constant' };
  let width = 2 * iqr(a) * Math.cbrt(1 / n), method = 'freedman-diaconis';
  if (!(width > 0)) { width = (hi - lo) / (Math.ceil(Math.log2(n)) + 1); method = 'sturges'; }
  let bins = Math.max(1, Math.ceil((hi - lo) / width));
  if (bins > maxBins) { bins = maxBins; width = (hi - lo) / bins; method += '-capped'; }
  const edges = Array.from({ length: bins + 1 }, (_, i) => lo + i * width);
  if (edges[bins] < hi) edges[bins] = hi;
  return { width, edges, method };
}
/** Indices (into the original array) outside Tukey fences [Q1 − k·IQR, Q3 + k·IQR]. Flags only — never removes. */
export function tukeyOutliers(arr, k = 1.5) {
  const q1 = quantile(arr, 0.25), q3 = quantile(arr, 0.75), w = k * (q3 - q1), lo = q1 - w, hi = q3 + w, out = [];
  if (!Number.isFinite(q1)) return out;
  (arr || []).forEach((v, i) => { const x = toNum(v); if (!Number.isNaN(x) && (x < lo || x > hi)) out.push(i); });
  return out;
}

// ---------------------------------------------------------------- replicate-aware layer
const missingId = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
export const MSG_MISSING_REPLICATE = 'replicate ids missing: each image treated as its own replicate';
export const MSG_SHARED_REPLICATE = 'replicate ids shared across groups: paired design not modelled';

/**
 * Collapse cell-level rows to one value per (group, biological replicate).
 * rows: [{ [groupKey], [replicateKey], [imageKey], [valueKey]: number, ... }]
 * Rows without a replicate id fall back to their image id (replicate = 'image:<id>', imputed = true), i.e. each image
 * is treated as its own replicate. Rows with neither fall into replicate 'unidentified' (imputed = true).
 * Non-finite values are skipped; replicates with no finite values are omitted.
 * summary: 'median' (default) | 'mean' | function(values) -> number.
 * Returns [{ group, replicate, value, nCells, imputed }] sorted by group then replicate.
 */
export function replicateSummary(rows, { valueKey, groupKey = 'group', replicateKey = 'bioReplicate', imageKey = 'imageId', summary = 'median' } = {}) {
  if (!valueKey) throw new Error('replicateSummary: valueKey is required');
  const fn = typeof summary === 'function' ? summary : summary === 'mean' ? mean : summary === 'median' ? median : null;
  if (!fn) throw new Error(`replicateSummary: unknown summary "${summary}"`);
  const buckets = new Map();
  for (const r of rows || []) {
    const v = toNum(r?.[valueKey]); if (Number.isNaN(v)) continue;
    const group = r[groupKey]; if (missingId(group)) continue;
    let rep = r[replicateKey], imputed = false;
    if (missingId(rep)) { imputed = true; rep = missingId(r[imageKey]) ? 'unidentified' : `image:${r[imageKey]}`; }
    const key = JSON.stringify([String(group), String(rep)]);
    if (!buckets.has(key)) buckets.set(key, { group: String(group), replicate: String(rep), values: [], imputed });
    buckets.get(key).values.push(v);
  }
  return [...buckets.values()]
    .map(b => ({ group: b.group, replicate: b.replicate, value: fn(b.values), nCells: b.values.length, imputed: b.imputed }))
    .sort((x, y) => x.group < y.group ? -1 : x.group > y.group ? 1 : x.replicate < y.replicate ? -1 : x.replicate > y.replicate ? 1 : 0);
}

/**
 * Two-group comparison with the BIOLOGICAL REPLICATE as the unit of analysis.
 * Cells are first summarised per replicate (replicateSummary); every test below uses only those summaries.
 * Cell counts are reported for context only and never enter a test.
 * opts: { valueKey, groupA, groupB, groupKey, replicateKey, imageKey, summary, configKey='configHash', batchKey='batch' }
 * diff = meanA − meanB of replicate summaries; diffCI = diff ± t(0.975, Welch df)·SE (null when not computable).
 */
export function compareGroups(rows, opts = {}) {
  const { valueKey, groupA, groupB, groupKey = 'group', replicateKey = 'bioReplicate', imageKey = 'imageId', summary = 'median', configKey = 'configHash', batchKey = 'batch' } = opts;
  if (!valueKey) throw new Error('compareGroups: valueKey is required');
  if (missingId(groupA) || missingId(groupB)) throw new Error('compareGroups: groupA and groupB are required');
  const A = String(groupA), B = String(groupB);
  const inScope = (rows || []).filter(r => r && (String(r[groupKey]) === A || String(r[groupKey]) === B));
  const reps = replicateSummary(inScope, { valueKey, groupKey, replicateKey, imageKey, summary });
  const repsA = reps.filter(r => r.group === A), repsB = reps.filter(r => r.group === B);
  const a = repsA.map(r => r.value), b = repsB.map(r => r.value);
  const nA = a.length, nB = b.length;
  const cellsA = repsA.reduce((s, r) => s + r.nCells, 0), cellsB = repsB.reduce((s, r) => s + r.nCells, 0);
  const warnings = [];

  if (!nA || !nB) warnings.push(`no measurable data for group "${!nA ? A : B}"`);
  if (repsA.some(r => r.imputed) || repsB.some(r => r.imputed)) warnings.push(MSG_MISSING_REPLICATE);
  const single = (nA === 1 || nB === 1);
  if (single) warnings.push('single biological replicate in a group: descriptive only, no inference');
  else if ((nA && nA < 3) || (nB && nB < 3)) warnings.push(`fewer than 3 biological replicates per group (nA = ${nA}, nB = ${nB}): very low power, interpret effect size and CI, not p`);

  const idsA = new Set(repsA.filter(r => !r.imputed).map(r => r.replicate));
  if (repsB.some(r => !r.imputed && idsA.has(r.replicate))) warnings.push(MSG_SHARED_REPLICATE);
  // Analysis-configuration identity (docs/11: one config per comparison).
  const cfg = new Set(inScope.map(r => r[configKey]).filter(v => !missingId(v)).map(String));
  if (cfg.size > 1) warnings.push(`images were analysed with ${cfg.size} different configurations: results not comparable`);
  else if (cfg.size === 0) warnings.push('analysis configuration not recorded on rows: identical configuration cannot be verified here');
  // Batch confounding: every batch contains only one group while both groups are present.
  const batchGroups = new Map();
  for (const r of inScope) { const bt = r[batchKey]; if (missingId(bt)) continue; const k = String(bt); if (!batchGroups.has(k)) batchGroups.set(k, new Set()); batchGroups.get(k).add(String(r[groupKey])); }
  if (nA && nB && batchGroups.size > 0 && [...batchGroups.values()].every(s => s.size === 1)) warnings.push('group is fully confounded with batch (no batch contains both groups): group effect not separable from batch effect');

  const meanA = mean(a), meanB = mean(b), diff = nA && nB ? meanA - meanB : NaN;
  let w = null, mw = null, hg = null, diffCI = null;
  if (!single && nA && nB) {
    w = welch(a, b);
    if (Number.isFinite(w.df)) { const h = tinv(0.975, w.df) * w.se; diffCI = [diff - h, diff + h]; }
    else warnings.push('zero variance between replicate summaries: Welch test and CI not computable');
    mw = mannWhitney(a, b);
    hg = hedgesG(a, b);
  }
  return {
    unit: 'biological replicate', valueKey, groupA: A, groupB: B, summary: typeof summary === 'function' ? 'custom' : summary,
    nA, nB, cellsA, cellsB, meanA, meanB, diff, diffCI,
    welch: w, mannWhitney: mw, hedges: hg,
    replicatesA: repsA, replicatesB: repsB,
    warnings,
  };
}
