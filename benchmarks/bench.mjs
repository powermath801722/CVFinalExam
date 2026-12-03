// MicroScope Research Lab — Node benchmark of js/vision/pipeline.js on the vendored OpenCV.js (Wasm) build. Owner: Forge.
// Run:  node benchmarks/bench.mjs [--runs 5] [--sizes 512,1024,2048,4096] [--leak 20]
// Data: SYNTHETIC images (soft-edged bright discs on a sloped background + deterministic noise), generated here.
// Output: table on stdout + benchmarks/results/node-bench.json.
// Note: Node runs the same Wasm as the browser worker but without postMessage/decode overheads; browser numbers are measured
// separately by tests/worker.browser.mjs.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const RUNS = +arg('runs', 5);
const SIZES = String(arg('sizes', '512,1024,2048,4096')).split(',').map(Number);
const LEAK_REPEATS = +arg('leak', 20);
const MB = 2 ** 20;

async function loadOpenCV() {
  let cv = require(path.join(ROOT, 'vendor/opencv-4.12.0/opencv.js'));
  if (cv instanceof Promise) cv = await cv;
  else if (typeof cv.Mat !== 'function') await new Promise((r) => { if (typeof cv.then === 'function') cv.then(() => r()); else cv.onRuntimeInitialized = r; });
  if (typeof cv.then === 'function') delete cv.then; // thenable gotcha (knowledge/opencv-expert/docs/01)
  return cv;
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Synthetic fluorescence-like image: nuclei radius 8–16 px, ~1 per 50×50 px cell of a jittered grid, background slope, noise.
function synthImage(n, seed = 42) {
  const rnd = mulberry32(seed);
  const g = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[y * n + x] = 20 + 30 * (x / n) + 10 * (y / n);
  const step = 50; let nuclei = 0;
  for (let gy = step / 2; gy < n; gy += step) for (let gx = step / 2; gx < n; gx += step) {
    if (rnd() < 0.15) continue;
    const cx = gx + (rnd() - 0.5) * 16, cy = gy + (rnd() - 0.5) * 16, r = 8 + rnd() * 8, amp = 120 + rnd() * 80;
    nuclei++;
    const x0 = Math.max(0, Math.floor(cx - r - 2)), x1 = Math.min(n - 1, Math.ceil(cx + r + 2));
    const y0 = Math.max(0, Math.floor(cy - r - 2)), y1 = Math.min(n - 1, Math.ceil(cy + r + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy); const w = Math.min(1, Math.max(0, r + 1 - d)); // 1-px soft edge
      if (w > 0) g[y * n + x] += amp * w;
    }
  }
  const data = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) { const v = g[i] + (rnd() + rnd() + rnd() - 1.5) * 8; data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v; data[4 * i + 3] = 255; }
  return { imageData: { data, width: n, height: n }, nuclei };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const cv = await loadOpenCV();
const P = require(path.join(ROOT, 'js/vision/pipeline.js'));
const opencv = (/Version control:\s+(\S+)/.exec(cv.getBuildInformation()) || [])[1] || 'unknown';
const env = {
  node: process.version, platform: `${os.platform()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length,
  totalMemGB: +(os.totalmem() / 2 ** 30).toFixed(1), opencv, pipelineVersion: P.VERSION, date: new Date().toISOString(),
};
const baseConfig = P.normalizeConfig ? P.normalizeConfig({}) : P.DEFAULT_CONFIG;

const cases = SIZES.map((n) => ({ n, label: `${n}² default`, config: baseConfig }));
if (SIZES.includes(4096)) cases.push({ n: 4096, label: '4096² maxSide=4096', config: { ...baseConfig, maxSide: 4096 } });

const rows = [];
console.log(`MicroScope bench — SYNTHETIC images — Node ${env.node}, ${env.cpu} ×${env.cores}, OpenCV ${opencv}, pipeline ${env.pipelineVersion}`);
console.log(`median of ${RUNS} runs after 1 warm-up run per case\n`);
for (const c of cases) {
  const { imageData, nuclei } = synthImage(c.n);
  const heapAtStart = cv.HEAPU8.length;
  const res0 = P.analyze(cv, imageData, c.config); // warm-up (not timed); its count must equal the timed runs' count
  const heapAfterWarmup = cv.HEAPU8.length;
  const totals = [], stageRuns = {};
  let last = res0;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    last = P.analyze(cv, imageData, c.config);
    totals.push(performance.now() - t0);
    for (const [k, v] of Object.entries(last.timings || {})) (stageRuns[k] ||= []).push(v);
  }
  const stages = Object.fromEntries(Object.entries(stageRuns).map(([k, v]) => [k, +median(v).toFixed(1)]));
  const row = {
    case: c.label, size: c.n, analysisSize: `${last.width}x${last.height}`, scale: last.scale, maxSide: c.config.maxSide,
    syntheticNuclei: nuclei, count: last.count, warmupCount: res0.count, heapGrewDuringWarmup: heapAtStart !== heapAfterWarmup,
    consistent: res0.count === last.count, totalMsMedian: +median(totals).toFixed(1), totalMsRuns: totals.map((x) => +x.toFixed(1)),
    stagesMsMedian: stages, heapMB: +(cv.HEAPU8.length / MB).toFixed(1),
  };
  rows.push(row);
  console.log(`${row.case.padEnd(20)} analysed ${row.analysisSize.padEnd(10)} count ${String(row.count).padStart(5)} (synthetic ${nuclei})  total ${String(row.totalMsMedian).padStart(8)} ms  heap ${row.heapMB} MB` +
    (row.consistent ? '' : `  INCONSISTENT: warm-up count ${res0.count}${row.heapGrewDuringWarmup ? ' (heap grew during warm-up)' : ''}`));
}

// Leak check (N7): Mat accounting, not heap length. The heap length is too coarse (an injected 1 MB/run leak did not change
// it over 20 runs at 1024², tests/vision.test.mjs). A Proxy over cv tracks every embind object the pipeline receives
// (constructors of Mat/MatVector/CLAHE, return values of cv functions, clone(), MatVector.get()); all must be deleted.
function countingCv(real) {
  const tracked = [], seen = new Set();
  const reg = (v) => {
    if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !seen.has(v)) {
      seen.add(v); tracked.push(v);
      for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); }
    }
    return v;
  };
  const proxy = new Proxy(real, { get(o, k) {
    const v = o[k];
    if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => reg(new T(...a)) });
    if (/^[A-Z]/.test(k)) return v;
    return (...a) => reg(v.apply(o, a));
  } });
  return { cv: proxy, tracked, live: () => tracked.filter((m) => !m.isDeleted()).length };
}
const { imageData: leakImg } = synthImage(1024, 7);
for (let i = 0; i < 2; i++) P.analyze(cv, leakImg, baseConfig);
const heapBefore = cv.HEAPU8.length;
const acct = countingCv(cv);
for (let i = 0; i < LEAK_REPEATS; i++) { P.analyze(acct.cv, leakImg, baseConfig); P.qualityMetrics(acct.cv, leakImg, baseConfig); }
const heapAfter = cv.HEAPU8.length;
const leak = { size: 1024, repeats: LEAK_REPEATS, criterion: 'live OpenCV objects after analyze+qualityMetrics = 0 (Mat accounting)', trackedObjects: acct.tracked.length,
  liveObjects: acct.live(), pass: acct.tracked.length > 0 && acct.live() === 0,
  heapBeforeMB: +(heapBefore / MB).toFixed(1), heapAfterMB: +(heapAfter / MB).toFixed(1), heapGrowthBytes: heapAfter - heapBefore /* info only */ };

// Per-stage table
const stageNames = [...new Set(rows.flatMap((r) => Object.keys(r.stagesMsMedian)))];
console.log('\nPer-stage median ms:');
console.log(['case'.padEnd(20), ...stageNames.map((s) => s.slice(0, 10).padStart(10))].join(' '));
for (const r of rows) console.log([r.case.padEnd(20), ...stageNames.map((s) => String(r.stagesMsMedian[s] ?? '-').padStart(10))].join(' '));
console.log(`\nLeak check (${LEAK_REPEATS}× analyze+qualityMetrics at 1024², Mat accounting): ${leak.trackedObjects} objects tracked, ${leak.liveObjects} live → ${leak.pass ? 'PASS' : 'FAIL'} (heap info: ${leak.heapBeforeMB} → ${leak.heapAfterMB} MB)`);

const out = { consistencyPass: !rows.some((r) => !r.consistent), note: 'SYNTHETIC images generated by benchmarks/bench.mjs; Node, not browser. Totals are wall-clock P.analyze() in ms.', command: 'node benchmarks/bench.mjs ' + args.join(' '), env, runs: RUNS, rows, leak };
fs.mkdirSync(path.join(ROOT, 'benchmarks/results'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'benchmarks/results/node-bench.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote benchmarks/results/node-bench.json');
const inconsistent = rows.filter((r) => !r.consistent);
if (inconsistent.length) console.log(`Consistency check FAIL: ${inconsistent.map((r) => r.case).join(', ')} gave a different count on the first (heap-growing) run`);
else console.log('Consistency check PASS: warm-up and timed runs gave identical counts');
process.exitCode = leak.pass && !inconsistent.length ? 0 : 1;
