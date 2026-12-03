// tests/stats.test.mjs — unit tests for js/stats.js (node --test tests/stats.test.mjs).
// All datasets below are SYNTHETIC and hand-constructed; expected values are from printed t tables or hand computation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/stats.js';

const close = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg ?? ''} got ${got}, expected ${want} ± ${tol}`);

test('t quantiles match printed two-sided t tables', () => {
  // Standard Student-t table values t_{0.975, df} and t_{0.95, 10} (3 decimals).
  for (const [df, want] of [[1, 12.706], [2, 4.303], [5, 2.571], [10, 2.228], [30, 2.042], [120, 1.980]]) close(S.tinv(0.975, df), want, 6e-4, `t(0.975, ${df})`);
  close(S.tinv(0.95, 10), 1.812, 6e-4, 't(0.95, 10)');
  close(S.tinv(0.025, 10), -2.228, 6e-4, 'lower tail symmetric');
  close(S.tcdf(S.tinv(0.975, 7.3), 7.3), 0.975, 1e-10, 'tinv inverts tcdf (non-integer df)');
  assert.ok(Number.isNaN(S.tinv(0.975, 0)) && Number.isNaN(S.tinv(1, 5)));
});

test('tcdf agrees with independent numerical integration of the t density', () => {
  const pdf = (x, v) => Math.exp(S.lgamma((v + 1) / 2) - S.lgamma(v / 2)) / Math.sqrt(v * Math.PI) * (1 + x * x / v) ** (-(v + 1) / 2);
  for (const [t, v] of [[1.8974, 5.882], [0.5, 3], [2.5, 12.4]]) {
    const n = 20000, h = t / n; let s = pdf(0, v) + pdf(t, v);
    for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * pdf(i * h, v);
    close(S.tcdf(t, v), 0.5 + s * h / 3, 1e-8, `tcdf(${t}, ${v})`);
  }
  close(S.phi(1.96), 0.975, 1e-4, 'phi(1.96)');
});

test('describe: hand-computed values; ci95 null for n < 2', () => {
  const d = S.describe([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(d.n, 8); assert.equal(d.mean, 5); assert.equal(d.median, 4.5); assert.equal(d.min, 2); assert.equal(d.max, 9);
  close(d.sd, Math.sqrt(32 / 7), 1e-12, 'sd'); close(d.sem, Math.sqrt(32 / 7) / Math.sqrt(8), 1e-12, 'sem');
  assert.equal(d.q1, 4); assert.equal(d.q3, 5.5); assert.equal(d.iqr, 1.5); assert.equal(d.mad, 0.5); // |x − 4.5| = 2.5,0.5,0.5,0.5,0.5,0.5,2.5,4.5 → median 0.5
  const h = 2.364624 * Math.sqrt(32 / 7) / Math.sqrt(8); // t_{0.975,7} = 2.365 (table), 2.364624 to 6 d.p.
  close(d.ci95[0], 5 - h, 1e-4, 'ci lo'); close(d.ci95[1], 5 + h, 1e-4, 'ci hi');
  assert.equal(S.describe([3]).ci95, null); assert.ok(Number.isNaN(S.describe([3]).sd));
  assert.equal(S.describe([]).n, 0); assert.equal(S.describe([1, NaN, null, 3]).n, 2, 'non-finite ignored');
  close(S.mad([1, 2, 3, 4, 100], 1.4826), 1.4826, 1e-12, 'scaled MAD');
  assert.equal(S.describe([1, '', false, true, '3', {}, ' ']).n, 2, 'only numbers and numeric strings count');
});

test('Welch t-test: hand-computed case', () => {
  // a = 1..5 (mean 3, s² 2.5), b = 2,4,..,10 (mean 6, s² 10): SE² = 0.5 + 2 = 2.5, t = −3/√2.5, df = 6.25/1.0625.
  const w = S.welch([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
  close(w.t, -3 / Math.sqrt(2.5), 1e-12, 't'); close(w.df, 6.25 / 1.0625, 1e-12, 'df');
  close(w.p, 2 * S.tcdf(-3 / Math.sqrt(2.5), 6.25 / 1.0625), 1e-14, 'p two-sided');
  // |t| = 1.897 lies between table t_{0.90,5}=1.476/t_{0.95,6}=1.943 and below t_{0.95,5}=2.015 → 0.10 < p < 0.20.
  assert.ok(w.p > 0.10 && w.p < 0.20, `got ${w.p}`);
  assert.ok(Number.isNaN(S.welch([1], [2, 3]).p), 'n<2 gives NaN');
  assert.ok(Number.isNaN(S.welch([1, 1], [2, 2]).t), 'zero variance gives NaN');
});

test('Hedges g: hand-computed case', () => {
  const h = S.hedgesG([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]); // s_p = √((4·2.5+4·10)/8) = 2.5, d = −1.2, g = d·(1−3/31)
  close(h.d, -1.2, 1e-12, 'd'); close(h.g, -1.2 * 28 / 31, 1e-12, 'g');
});

test('Mann–Whitney: exact small-sample p by enumeration', () => {
  const m = S.mannWhitney([1, 2, 3], [4, 5, 6]);
  assert.equal(m.U, 0); assert.equal(m.method, 'exact'); close(m.p, 0.1, 1e-15, '2/20'); // C(6,3)=20, two extreme splits
  close(S.mannWhitney([1, 2, 3, 4], [5, 6, 7, 8]).p, 2 / 70, 1e-15, '2/C(8,4)');
  assert.equal(S.mannWhitney([4, 5, 6], [1, 2, 3]).U, 9);
  // One swap: a=[1,2,4], b=[3,5,6] → U=1; splits with U ∈ {0,1,8,9}: 1+1+1+1 = 4/20.
  close(S.mannWhitney([1, 2, 4], [3, 5, 6]).p, 0.2, 1e-15, 'U=1');
  // Identical samples → p = 1. Ties enumerated over mid-ranks.
  close(S.mannWhitney([1, 2, 3], [1, 2, 3]).p, 1, 1e-15, 'identical');
  const tied = S.mannWhitney([1, 1, 2], [2, 3, 3]); // ranks 1.5,1.5,3.5 | 3.5,5.5,5.5 → U = 0.5
  assert.equal(tied.U, 0.5); assert.ok(tied.p > 0 && tied.p <= 1 && tied.method === 'exact');
  // Exact tied cases (Euler, hand-enumerated): conditional permutation distribution over mid-ranks.
  close(tied.p, 0.2, 1e-15, 'tied p'); // [1,1,2] vs [2,3,3]
  const tied2 = S.mannWhitney([1, 2, 2, 2], [2, 2, 3]);
  assert.equal(tied2.method, 'exact'); close(tied2.p, 4 / 7, 1e-15, 'tied2 p');
  // n = 20 per group: C(40,20) > 200 000 → normal approximation; complete separation z = (0 − 200)/√(400·41/12).
  const big = S.mannWhitney(Array.from({ length: 20 }, (_, i) => i), Array.from({ length: 20 }, (_, i) => 100 + i));
  assert.equal(big.method, 'normal'); close(big.z, -200 / Math.sqrt(400 * 41 / 12), 1e-12, 'z'); close(big.p, 2 * S.phi(-Math.abs(big.z)), 1e-25, 'p');
});

test('N4: exact Mann–Whitney whenever C(N, n1) ≤ 200 000 (unbalanced groups)', () => {
  const m = S.mannWhitney([1, 2, 3], [4, 5, 6, 7, 8, 9, 10, 11, 12]); // C(12,3) = 220
  assert.equal(m.method, 'exact'); close(m.p, 2 / 220, 1e-15, '2/220');
  const nine = S.mannWhitney([1, 2, 3, 4, 5, 6, 7, 8, 9], [11, 12, 13, 14, 15, 16, 17, 18, 19]); // C(18,9) = 48 620
  assert.equal(nine.method, 'exact'); close(nine.p, 2 / 48620, 1e-15, '2/48620');
});

test('N3: far-tail p-values do not round to 0', () => {
  const w = S.welch([1, 1.1, 0.9, 1.05], [100, 100.1, 99.9, 100.05]);
  assert.ok(w.p > 0 && w.p < 1e-8, `welch p = ${w.p}`);
  const z = S.mannWhitney(Array.from({ length: 60 }, (_, i) => i), Array.from({ length: 60 }, (_, i) => 1000 + i));
  assert.equal(z.method, 'normal'); assert.ok(z.p > 0 && z.p < 1e-15, `MW p = ${z.p}`);
  assert.ok(S.phi(-10) > 0 && S.phi(-10) < 1e-22, 'phi lower tail');
});

test('N5: t CDF/quantile accurate near the centre', () => {
  assert.equal(S.tcdf(0, 5), 0.5); assert.equal(S.tinv(0.5, 5), 0);
  close(S.tcdf(1, 1), 0.75, 1e-14, 'Cauchy F(1) = 3/4');
  close(S.tcdf(0.1, 1), 0.5 + Math.atan(0.1) / Math.PI, 1e-14, 'Cauchy F(0.1)');
  close(S.tcdf(-0.3, 2), 0.5 - 0.3 / (2 * Math.sqrt(2 + 0.09)), 1e-14, 'df=2 closed form');
});

test('Holm step-down adjustment', () => {
  assert.deepEqual(S.holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
  assert.deepEqual(S.holm([0.5, 0.6]), [1, 1]);
  const withNaN = S.holm([0.01, NaN, 0.02]);
  assert.ok(Number.isNaN(withNaN[1])); close(withNaN[0], 0.02, 1e-15); close(withNaN[2], 0.02, 1e-15);
});

test('bootstrap CI and mulberry32 are deterministic for a seed', () => {
  const x = Array.from({ length: 20 }, (_, i) => i + 1);
  const c1 = S.bootstrapCI(x), c2 = S.bootstrapCI(x, S.median, 2000, 1);
  assert.deepEqual(c1, c2);
  const y = x.map(v => Math.sqrt(v) * 1.37); // continuous values so different seeds give different percentile CIs
  assert.deepEqual(S.bootstrapCI(y, S.mean, 500, 7), S.bootstrapCI(y, S.mean, 500, 7));
  assert.notDeepEqual(S.bootstrapCI(y, S.mean, 500, 7), S.bootstrapCI(y, S.mean, 500, 8));
  assert.ok(c1[0] < 10.5 && c1[1] > 10.5 && c1[0] >= 1 && c1[1] <= 20);
  const r1 = S.mulberry32(42), r2 = S.mulberry32(42);
  for (let i = 0; i < 100; i++) { const v = r1(); assert.equal(v, r2()); assert.ok(v >= 0 && v < 1); }
  assert.equal(S.bootstrapCI([5]), null);
});

test('fdBins and tukeyOutliers', () => {
  const x = Array.from({ length: 1000 }, (_, i) => i);
  const fd = S.fdBins(x); // IQR = 499.5, width = 2·499.5·1000^(−1/3) = 99.9
  close(fd.width, 99.9, 1e-9, 'FD width'); assert.equal(fd.method, 'freedman-diaconis');
  assert.equal(fd.edges[0], 0); assert.ok(fd.edges.at(-1) >= 999); assert.equal(fd.edges.length, 11);
  assert.equal(S.fdBins([3, 3, 3]).method, 'constant');
  assert.equal(S.fdBins([1, 1, 1, 1, 1, 1, 1, 9]).method, 'sturges');
  assert.deepEqual(S.tukeyOutliers([1, 2, 3, 4, 5, 6, 7, 8, 100]), [8]); // Q1=3, Q3=7, fences −3, 13
  assert.deepEqual(S.tukeyOutliers([1, NaN, 2, 3]), []);
  // N2: null / undefined / '' / booleans are missing, not 0.
  assert.deepEqual(S.tukeyOutliers([10, 11, 12, 13, null]), []);
  assert.deepEqual(S.tukeyOutliers([10, 11, 12, 13, undefined, '', false]), []);
});

// ---- replicate-aware layer: SYNTHETIC labelled dataset -----------------------------------------------------------
// ctrl: replicates C1..C3 with cell areas whose medians are 10, 12, 11 ; drug: D1..D3 with medians 15, 17, 16.
const cells = (group, rep, vals, extra = {}) => vals.map((area, i) => ({ group, bioReplicate: rep, imageId: `${rep}-img`, cellId: i, area, configHash: 'cfgX', ...extra }));
const DATA = [
  ...cells('ctrl', 'C1', [9, 10, 11], { batch: 'd1' }), ...cells('ctrl', 'C2', [11, 12, 13, 50], { batch: 'd2' }), ...cells('ctrl', 'C3', [10, 11, 12], { batch: 'd3' }),
  ...cells('drug', 'D1', [14, 15, 16], { batch: 'd1' }), ...cells('drug', 'D2', [16, 17, 18], { batch: 'd2' }), ...cells('drug', 'D3', [15, 16, 17, 0], { batch: 'd3' }),
];

test('replicateSummary groups by group + bioReplicate (median default, mean option)', () => {
  const s = S.replicateSummary(DATA, { valueKey: 'area' });
  assert.deepEqual(s.map(r => [r.group, r.replicate, r.value, r.nCells]), [
    ['ctrl', 'C1', 10, 3], ['ctrl', 'C2', 12.5, 4], ['ctrl', 'C3', 11, 3],
    ['drug', 'D1', 15, 3], ['drug', 'D2', 17, 3], ['drug', 'D3', 15.5, 4],
  ]);
  const m = S.replicateSummary(DATA, { valueKey: 'area', summary: 'mean' });
  assert.equal(m.find(r => r.replicate === 'C2').value, 21.5);
  // Same replicate label in two groups stays two replicates.
  const same = S.replicateSummary([{ group: 'a', bioReplicate: 'R1', v: 1 }, { group: 'b', bioReplicate: 'R1', v: 2 }], { valueKey: 'v' });
  assert.equal(same.length, 2);
  assert.throws(() => S.replicateSummary(DATA, {}));
  // N1: '' and false are missing values, not 0.
  const n1 = S.replicateSummary([10, '', 12, false, null, undefined, 'x'].map(v => ({ group: 'g', bioReplicate: 'R', v })), { valueKey: 'v' });
  assert.equal(n1.length, 1); assert.equal(n1[0].nCells, 2); assert.equal(n1[0].value, 11);
});

test('compareGroups uses replicate summaries (unit = biological replicate)', () => {
  const r = S.compareGroups(DATA, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  assert.equal(r.unit, 'biological replicate');
  assert.equal(r.nA, 3); assert.equal(r.nB, 3); assert.equal(r.cellsA, 10); assert.equal(r.cellsB, 10);
  const a = [15, 17, 15.5], b = [10, 12.5, 11];
  close(r.meanA, S.mean(a), 1e-12); close(r.meanB, S.mean(b), 1e-12); close(r.diff, S.mean(a) - S.mean(b), 1e-12);
  assert.deepEqual(r.welch, S.welch(a, b)); assert.deepEqual(r.mannWhitney, S.mannWhitney(a, b)); assert.deepEqual(r.hedges, S.hedgesG(a, b));
  const h = S.tinv(0.975, r.welch.df) * r.welch.se;
  close(r.diffCI[0], r.diff - h, 1e-12); close(r.diffCI[1], r.diff + h, 1e-12);
  assert.ok(r.diffCI[0] > 0, 'synthetic effect excludes 0');
  close(r.mannWhitney.p, 0.1, 1e-15, 'exact MW at n=3 vs 3 complete separation');
  assert.deepEqual(r.warnings, [], `no warnings expected, got ${r.warnings}`);
});

test('pseudoreplication guard: cell-level n never enters the test', () => {
  // Duplicate every cell 200× → cell counts explode; replicate medians, n and every test statistic must be unchanged.
  const inflated = DATA.flatMap(c => Array.from({ length: 200 }, () => ({ ...c })));
  const base = S.compareGroups(DATA, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  const big = S.compareGroups(inflated, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  assert.equal(big.nA, 3); assert.equal(big.nB, 3); assert.equal(big.cellsA, 2000);
  assert.deepEqual(big.welch, base.welch); assert.deepEqual(big.mannWhitney, base.mannWhitney); assert.deepEqual(big.diffCI, base.diffCI);
  assert.ok(big.welch.df <= big.nA + big.nB - 2, 'Welch df bounded by replicate n');
  // A cell-level Welch test would have df in the thousands — confirm we are not doing that.
  const cellLevel = S.welch(inflated.filter(c => c.group === 'drug').map(c => c.area), inflated.filter(c => c.group === 'ctrl').map(c => c.area));
  assert.ok(cellLevel.df > 1000 && big.welch.df < 5);
});

test('compareGroups warnings', () => {
  const two = DATA.filter(c => c.bioReplicate !== 'C3');
  assert.ok(S.compareGroups(two, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' }).warnings.some(w => w.includes('fewer than 3')));

  const one = DATA.filter(c => c.group === 'drug' || c.bioReplicate === 'C1');
  const r1 = S.compareGroups(one, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  assert.ok(r1.warnings.some(w => w.includes('descriptive only'))); assert.equal(r1.welch, null); assert.equal(r1.diffCI, null); assert.equal(r1.nB, 1);

  const noRep = DATA.map(c => (c.group === 'ctrl' ? { ...c, bioReplicate: '' } : c));
  const r2 = S.compareGroups(noRep, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  assert.ok(r2.warnings.includes(S.MSG_MISSING_REPLICATE)); assert.equal(r2.nB, 3, 'each image (C1-img..C3-img) becomes a replicate');

  const mixedCfg = DATA.map((c, i) => (i === 0 ? { ...c, configHash: 'cfgY' } : c));
  assert.ok(S.compareGroups(mixedCfg, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' }).warnings.some(w => w.includes('different configurations')));
  const noCfg = DATA.map(({ configHash, ...c }) => c);
  assert.ok(S.compareGroups(noCfg, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' }).warnings.some(w => w.includes('configuration not recorded')));

  const confounded = DATA.map(c => ({ ...c, batch: c.group === 'ctrl' ? 'day1' : 'day2' }));
  assert.ok(S.compareGroups(confounded, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' }).warnings.some(w => w.includes('confounded with batch')));

  // N6: same replicate id in both groups → paired design warning.
  const paired = DATA.map(c => ({ ...c, bioReplicate: c.bioReplicate.replace(/^[CD]/, 'R') }));
  const rp = S.compareGroups(paired, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' });
  assert.ok(rp.warnings.includes(S.MSG_SHARED_REPLICATE)); assert.equal(rp.nA, 3); assert.equal(rp.nB, 3);
  assert.ok(!S.compareGroups(DATA, { valueKey: 'area', groupA: 'drug', groupB: 'ctrl' }).warnings.includes(S.MSG_SHARED_REPLICATE));

  const empty = S.compareGroups(DATA, { valueKey: 'area', groupA: 'drug', groupB: 'nope' });
  assert.equal(empty.nB, 0); assert.ok(empty.warnings.some(w => w.includes('no measurable data')));
});
