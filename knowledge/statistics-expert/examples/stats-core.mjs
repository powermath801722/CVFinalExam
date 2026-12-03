// Example 02 — dependency-free statistics core (also the reference for js/stats.js). Self-test: node stats-core.mjs
export const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
export const variance = a => { const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1); };
export const sd = a => Math.sqrt(variance(a));
export const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y), p = (s.length - 1) * q, lo = Math.floor(p); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (p - lo); };
export const median = a => quantile(a, 0.5);
const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
export function lgamma(z) { let y = z, t = z + 5.5; t -= (z + 0.5) * Math.log(t); let s = 1.000000000190015; for (const c of LG) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / z); }
function betacf(a, b, x) { let c = 1, d = 1 - (a + b) * x / (a + 1); if (Math.abs(d) < 1e-300) d = 1e-300; d = 1 / d; let h = d;
  for (let m = 1; m < 300; m++) { const m2 = 2 * m; let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2)); d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1)); d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-16) break; }
  return h; }
export function ibeta(x, a, b) { if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b; }
export const tcdf = (t, df) => { const p = 0.5 * ibeta(df / (df + t * t), df / 2, 0.5); return t >= 0 ? 1 - p : p; };
export function tinv(p, df) { let lo = -1e3, hi = 1e3; for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; tcdf(mid, df) < p ? lo = mid : hi = mid; } return (lo + hi) / 2; }
export function ci95(a) { const n = a.length, m = mean(a), h = tinv(0.975, n - 1) * sd(a) / Math.sqrt(n); return [m - h, m + h]; }
export function welch(a, b) { const va = variance(a) / a.length, vb = variance(b) / b.length, t = (mean(a) - mean(b)) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)); return { t, df, p: 2 * (1 - tcdf(Math.abs(t), df)) }; }
export function hedgesG(a, b) { const n1 = a.length, n2 = b.length, sp = Math.sqrt(((n1 - 1) * variance(a) + (n2 - 1) * variance(b)) / (n1 + n2 - 2)); const d = (mean(a) - mean(b)) / sp; return { d, g: d * (1 - 3 / (4 * (n1 + n2) - 9)) }; }
function erf(x) { const t = 1 / (1 + 0.5 * Math.abs(x)); const y = 1 - t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? y : -y; }
export const phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
export function mannWhitney(a, b) { const all = [...a.map(v => [v, 0]), ...b.map(v => [v, 1])].sort((x, y) => x[0] - y[0]); const r = new Array(all.length); let tie = 0;
  for (let i = 0; i < all.length;) { let j = i; while (j + 1 < all.length && all[j + 1][0] === all[i][0]) j++; const rk = (i + j) / 2 + 1; const k = j - i + 1; tie += k ** 3 - k; for (let q = i; q <= j; q++) r[q] = rk; i = j + 1; }
  const n1 = a.length, n2 = b.length, R1 = all.reduce((s, x, i) => s + (x[1] === 0 ? r[i] : 0), 0), U = R1 - n1 * (n1 + 1) / 2;
  const N = n1 + n2, sdU = Math.sqrt(n1 * n2 / 12 * ((N + 1) - tie / (N * (N - 1)))), z = (U - n1 * n2 / 2) / sdU; return { U, z, p: 2 * (1 - phi(Math.abs(z))) }; }
export function holm(ps) { const o = ps.map((p, i) => [p, i]).sort((x, y) => x[0] - y[0]), adj = new Array(ps.length); let run = 0;
  o.forEach(([p, i], k) => { run = Math.max(run, Math.min(1, (ps.length - k) * p)); adj[i] = run; }); return adj; }
export const mulberry32 = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export function bootstrapCI(a, stat = median, B = 2000, seed = 1) { const r = mulberry32(seed), out = [];
  for (let i = 0; i < B; i++) { const s = Array.from(a, () => a[Math.floor(r() * a.length)]); out.push(stat(s)); } return [quantile(out, 0.025), quantile(out, 0.975)]; }

if (import.meta.url === `file://${process.argv[1]}`) {
  const ok = (name, got, want, tol = 1e-3) => console.log((Math.abs(got - want) <= tol ? 'PASS' : 'FAIL'), name, got.toFixed(4), 'expected', want);
  ok('t(0.975, df=2)', tinv(0.975, 2), 4.303); ok('t(0.975, df=10)', tinv(0.975, 10), 2.228); ok('t(0.975, df=30)', tinv(0.975, 30), 2.042);
  ok('phi(1.96)', phi(1.96), 0.975, 1e-4);
  // Welch textbook-style check computed by hand: a=[1,2,3,4,5], b=[2,4,6,8,10] → t = -1.897, df ≈ 5.88
  const w = welch([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]); ok('welch t', w.t, -1.8974); ok('welch df', w.df, 5.882);
  ok('holm', holm([0.01, 0.04, 0.03])[1], 0.06, 1e-9);
  const mw = mannWhitney([1, 2, 3], [4, 5, 6]); ok('Mann-Whitney U (complete separation)', mw.U, 0, 0);
  console.log('bootstrap median CI (seed 1) of 1..20:', bootstrapCI(Array.from({ length: 20 }, (_, i) => i + 1)).map(v => v.toFixed(2)).join(' – '));
}
