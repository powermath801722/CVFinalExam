// benchmarks/run-validation.mjs — Verity (validation-expert). docs/23 Part A steps 3–5.
//
// Runs every FROZEN configuration (benchmarks/configs.json) on every image of one split of the SYNTHETIC validation set
// (tests/fixtures/generate.py --validation → benchmarks/data/, gitignored) through the same js/vision/pipeline.js the Web
// Worker uses, scores each prediction with js/validation.js evaluate(), and writes one canonical (sorted-key) JSON file.
//
//   node benchmarks/run-validation.mjs                       # test split (seeds 11–13) → benchmarks/results/validation-<pipelineVersion>.json
//   node benchmarks/run-validation.mjs --split tuning --out /tmp/x.json   # tuning split (seeds 21–23)
//   Options: --manifest PATH  --split test|tuning  --seeds 11,12  --conditions baseline,dense  --configs otsu+dtws,otsu+cc
//            --pipeline PATH (a patched copy, for variant studies on the TUNING split only; see benchmarks/tuning-variants.mjs)
//            --pipeline-desc TEXT (with --pipeline: repo-relative description stored as `pipelineFile` instead of the
//            temp path, so committed results carry no scratch paths)  --label TEXT
//            --no-alpha-sweep  --bootstrap B (default 10000)  --bootstrap-seed S (default 20261203)  --out PATH  --quiet
//
// Determinism: no timestamps, no timings and no unseeded randomness in the output; the same inputs + build give a
// byte-identical file (resultsSha256 is printed). Pre-declared rules (benchmarks/configs.json modalityNote): the
// brightfield-like condition is run as-is AND with invert:true (variant id suffix "+inv"). α sweep (exploratory
// sensitivity, not used to choose anything): every watershed config × α ∈ {0.3, 0.4, 0.5} on touching, touching-mild, dense.
//
// Research/education tool: every number produced here is [measured, synthetic] and does not transfer to real microscopy.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, VERSION as VALIDATION_VERSION } from '../js/validation.js';
import { canonicalJSON, configHash } from '../js/provenance.js';
import { bootstrapCI, mean as sMean, sd as sSd, median as sMedian } from '../js/stats.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
export const SCHEMA = 'msrl-validation-results/1';
export const METRICS = ['objF1', 'dsb', 'dice', 'iou', 'objPrecision', 'objRecall', 'boundaryF1', 'merges', 'splits', 'countError', 'absRelCountError', 'areaRelErrMedian'];
const ALPHAS = [0.3, 0.4, 0.5];
const SWEEP_CONDITIONS = ['touching', 'touching-mild', 'dense'];

// ---------------------------------------------------------------- args
function parseArgs(argv) {
  const a = { split: 'test', alphaSweep: true, bootstrap: 10000, bootstrapSeed: 20261203, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { const x = argv[++i]; if (x === undefined) throw new Error(`missing value for ${k}`); return x; };
    if (k === '--manifest') a.manifest = v(); else if (k === '--split') a.split = v();
    else if (k === '--seeds') a.seeds = v().split(',').map(Number); else if (k === '--conditions') a.conditions = v().split(',');
    else if (k === '--configs') a.configs = v().split(','); else if (k === '--pipeline') a.pipeline = v();
    else if (k === '--pipeline-desc') a.pipelineDesc = v();
    else if (k === '--label') a.label = v(); else if (k === '--no-alpha-sweep') a.alphaSweep = false;
    else if (k === '--bootstrap') a.bootstrap = Number(v()); else if (k === '--bootstrap-seed') a.bootstrapSeed = Number(v());
    else if (k === '--out') a.out = v(); else if (k === '--quiet') a.quiet = true;
    else throw new Error(`unknown option ${k}`);
  }
  if (!['test', 'tuning'].includes(a.split)) throw new Error('--split must be test or tuning');
  if (a.pipeline && a.split === 'test') throw new Error('--pipeline (variant) runs are allowed on the tuning split only');
  if (a.pipelineDesc && !a.pipeline) throw new Error('--pipeline-desc needs --pipeline');
  return a;
}

// ---------------------------------------------------------------- I/O
const sha256 = buf => createHash('sha256').update(buf).digest('hex');

/** Minimal PNG decoder (8-bit, non-interlaced) — same algorithm as tests/validation.test.mjs. */
export function decodePng(buf) {
  let off = 8, w = 0, h = 0, ctype = 0, depth = 0, interlace = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12]; }
    if (type === 'IDAT') idat.push(d);
    off += 12 + len;
  }
  if (depth !== 8 || interlace !== 0) throw new Error('only 8-bit non-interlaced PNG supported');
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype], raw = inflateSync(Buffer.concat(idat)), stride = w * ch, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[y * stride + x - ch] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= ch && y ? out[(y - 1) * stride + x - ch] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, ch, ctype, data: out };
}

/** JPEG has no decoder in Node or in the vendored OpenCV.js (imgcodecs disabled). Decode with the generator's own
 *  dependency (python3 + cv2, IMREAD_GRAYSCALE). Browsers use their own libjpeg build: decoded pixels may differ slightly. */
let jpegDecoderInfo = null;
function decodeJpegGrey(file, w, h) {
  const code = 'import sys,cv2;sys.stdout.buffer.write(cv2.imread(sys.argv[1],cv2.IMREAD_GRAYSCALE).tobytes())';
  const r = spawnSync('python3', ['-I', '-c', code, file], { maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`JPEG decode failed (python3 + cv2 needed): ${r.stderr}`);
  if (r.stdout.length !== w * h) throw new Error(`JPEG decode size ${r.stdout.length} != ${w * h}`);
  if (!jpegDecoderInfo) {
    const v = spawnSync('python3', ['-I', '-c', 'import cv2;print(cv2.__version__)']);
    jpegDecoderInfo = `python3 cv2 ${String(v.stdout).trim()} imread(IMREAD_GRAYSCALE)`;
  }
  return { w, h, ch: 1, data: new Uint8Array(r.stdout) };
}

function toImageData(img) {
  const n = img.w * img.h, d = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    if (img.ch <= 2) d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = img.data[i * img.ch];
    else { d[4 * i] = img.data[i * img.ch]; d[4 * i + 1] = img.data[i * img.ch + 1]; d[4 * i + 2] = img.data[i * img.ch + 2]; }
    d[4 * i + 3] = 255;
  }
  return { data: d, width: img.w, height: img.h };
}

function decodeLabels(buf) {
  const p = decodePng(buf);
  if (p.ctype !== 6) throw new Error('labels must be RGBA');
  const ids = new Int32Array(p.w * p.h);
  for (let i = 0; i < ids.length; i++) ids[i] = p.data[4 * i] | (p.data[4 * i + 1] << 8) | (p.data[4 * i + 2] << 16);
  return { ids, w: p.w, h: p.h };
}

// ---------------------------------------------------------------- metrics
/** Median relative area error |A_pred − A_ref| / A_ref over matched (IoU > 0.5) pairs (docs/23 step 4); null if none. */
function areaRelErrMedian(pred, ref, matched) {
  if (!matched.length) return null;
  const pa = new Map(), ra = new Map();
  for (let i = 0; i < pred.length; i++) { if (pred[i] > 0) pa.set(pred[i], (pa.get(pred[i]) || 0) + 1); if (ref[i] > 0) ra.set(ref[i], (ra.get(ref[i]) || 0) + 1); }
  return sMedian(matched.map(m => Math.abs(pa.get(m.p) - ra.get(m.r)) / ra.get(m.r)));
}
const r6 = x => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

function summarise(rows, B, seed) {
  const out = { n: rows.length };
  for (const k of METRICS) {
    const xs = rows.map(r => r[k]).filter(x => typeof x === 'number' && Number.isFinite(x));
    const ci = xs.length >= 2 ? bootstrapCI(xs, sMean, B, seed) : null;
    out[k] = { mean: r6(xs.length ? sMean(xs) : null), sd: r6(xs.length >= 2 ? sSd(xs) : null), n: xs.length,
      ci95: ci ? [r6(ci[0]), r6(ci[1])] : null, min: r6(xs.length ? Math.min(...xs) : null), max: r6(xs.length ? Math.max(...xs) : null) };
  }
  return out;
}

// ---------------------------------------------------------------- main
export async function run(argv = []) {
  const a = parseArgs(argv);
  const log = (...m) => { if (!a.quiet) console.log(...m); };
  const manifestPath = path.resolve(a.manifest || path.join(ROOT, 'benchmarks/data/MANIFEST.json'));
  const manifestBuf = readFileSync(manifestPath), man = JSON.parse(manifestBuf);
  const dataDir = path.join(path.dirname(manifestPath), man.directory);
  const configsBuf = readFileSync(path.join(ROOT, 'benchmarks/configs.json')), frozen = JSON.parse(configsBuf);
  const pipelinePath = path.resolve(a.pipeline || path.join(ROOT, 'js/vision/pipeline.js'));
  const P = require(pipelinePath);
  const cv = await require(path.join(ROOT, 'knowledge/_shared/load-opencv.cjs'))();

  // Frozen configs: recompute configSha256 (js/provenance.js) and refuse to run on mismatch.
  let pipes = frozen.pipelines;
  if (a.configs) { pipes = a.configs.map(id => { const p = frozen.pipelines.find(x => x.id === id); if (!p) throw new Error(`unknown config ${id}`); return p; }); }
  for (const p of pipes) {
    const h = await configHash(p.config);
    if (h !== p.configSha256) throw new Error(`configSha256 mismatch for ${p.id}: file ${p.configSha256}, recomputed ${h}`);
  }

  const seeds = a.seeds || man.seeds[a.split];
  const images = man.images.filter(e => e.split === a.split && seeds.includes(e.seed) && (!a.conditions || a.conditions.includes(e.condition)))
    .sort((x, y) => x.condition.localeCompare(y.condition) || x.seed - y.seed);
  if (!images.length) throw new Error(`no ${a.split} images for seeds ${seeds} in ${manifestPath}`);
  for (const e of images) if (!man.seeds[a.split].includes(e.seed)) throw new Error(`seed ${e.seed} is not a ${a.split} seed`);

  const perImage = [], sweep = [];
  let done = 0;
  for (const e of images) {
    const imgBuf = readFileSync(path.join(dataDir, e.file)), labBuf = readFileSync(path.join(dataDir, e.labels));
    const imgSha = sha256(imgBuf), labSha = sha256(labBuf);
    if (imgSha !== e.sha256 || labSha !== e.labels_sha256) throw new Error(`hash mismatch for ${e.file} — regenerate the data`);
    const img = e.file.endsWith('.png') ? decodePng(imgBuf) : decodeJpegGrey(path.join(dataDir, e.file), e.width, e.height);
    const imageData = toImageData(img), ref = decodeLabels(labBuf);
    const variants = [{ suffix: '', invert: false }];
    if (e.condition === 'brightfield-like') variants.push({ suffix: '+inv', invert: true });
    const jobs = [];
    for (const p of pipes) for (const v of variants) jobs.push({ p, v, alpha: null });
    if (a.alphaSweep && SWEEP_CONDITIONS.includes(e.condition))
      for (const p of pipes) if (p.config.instance.method === 'watershed') for (const al of ALPHAS) jobs.push({ p, v: variants[0], alpha: al });
    for (const { p, v, alpha } of jobs) {
      const cfg = JSON.parse(JSON.stringify(p.config));
      if (v.invert) cfg.invert = true;
      if (alpha !== null) cfg.instance.alpha = alpha;
      const res = P.analyze(cv, imageData, cfg);
      if (res.labels.length !== ref.ids.length || res.scale !== 1) throw new Error(`label geometry mismatch on ${e.file}`);
      const pred = Int32Array.from(res.labels);
      const m = evaluate(pred, ref.ids, { width: e.width, height: e.height });
      const row = {
        image: e.file, condition: e.condition, seed: e.seed, configId: p.id + v.suffix, baseConfigId: p.id,
        configSha256: p.configSha256, invert: v.invert, alpha: alpha === null ? cfg.instance.alpha : alpha,
        predLabelSha256: sha256(Buffer.from(pred.buffer)),
        objF1: r6(m.objF1), dsb: r6(m.dsb), dice: r6(m.dice), iou: r6(m.iou), objPrecision: r6(m.objPrecision), objRecall: r6(m.objRecall),
        boundaryF1: r6(m.boundaryF1), merges: m.merges, splits: m.splits, countPred: m.countPred, countRef: m.countRef,
        countError: m.countError, absRelCountError: r6(m.countRef ? Math.abs(m.countError) / m.countRef : null),
        objTP: m.objTP, objFP: m.objFP, objFN: m.objFN, areaRelErrMedian: r6(areaRelErrMedian(pred, ref.ids, m.matched)),
      };
      (alpha === null ? perImage : sweep).push(row);
    }
    log(`${String(++done).padStart(3)}/${images.length} ${e.file}`);
  }

  // Summaries: per config × condition, per config overall (macro over images; brightfield-like as-is uses its own id).
  const group = (rows, keyFn) => { const g = new Map(); for (const r of rows) { const k = keyFn(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return g; };
  const summary = {};
  for (const [k, rows] of group(perImage, r => `${r.configId}|${r.condition}`)) {
    const [cid, cond] = k.split('|'); (summary[cid] ||= {})[cond] = summarise(rows, a.bootstrap, a.bootstrapSeed);
  }
  // overall: each base config over all conditions; brightfield-like counted with the +inv variant ("appropriate polarity")
  // and, separately, as-is. Both keys present.
  const overall = {};
  for (const p of pipes) {
    const asIs = perImage.filter(r => r.configId === p.id);
    const withInv = perImage.filter(r => (r.condition === 'brightfield-like' ? r.configId === p.id + '+inv' : r.configId === p.id));
    overall[p.id] = { brightfieldAsIs: summarise(asIs, a.bootstrap, a.bootstrapSeed), brightfieldInverted: summarise(withInv, a.bootstrap, a.bootstrapSeed) };
  }
  const alphaSweep = {};
  for (const [k, rows] of group(sweep, r => `${r.configId}|${r.condition}|${r.alpha}`)) {
    const [cid, cond, al] = k.split('|'); ((alphaSweep[cid] ||= {})[cond] ||= {})[al] = summarise(rows, a.bootstrap, a.bootstrapSeed);
  }

  const results = {
    schema: SCHEMA, split: a.split, seeds, label: a.label || null, synthetic: true,
    evidence: '[measured, synthetic] — simplified SIMCEP-style images; results do not transfer to real microscopy.',
    pipelineVersion: P.VERSION, pipelineFile: a.pipelineDesc || path.relative(ROOT, pipelinePath) || pipelinePath,
    pipelineSha256: sha256(readFileSync(pipelinePath)),
    validationVersion: VALIDATION_VERSION, validationSha256: sha256(readFileSync(path.join(ROOT, 'js/validation.js'))),
    configsSha256: sha256(configsBuf), manifestSha256: sha256(manifestBuf), generator: man.generator,
    configs: pipes.map(p => ({ id: p.id, configSha256: p.configSha256, isDefault: !!p.isDefault })),
    images: images.map(e => ({ file: e.file, condition: e.condition, seed: e.seed, sha256: e.sha256, labelsSha256: e.labels_sha256, nObjects: e.n_objects })),
    environment: { node: process.version, platform: process.platform, arch: process.arch, opencv: cvVersion(cv), jpegDecoder: jpegDecoderInfo },
    bootstrap: { method: 'percentile, mean of per-image values, resampling images within a cell (js/stats.js bootstrapCI)', B: a.bootstrap, seed: a.bootstrapSeed },
    rules: { matching: 'IoU > 0.5 strict (js/validation.js)', brightfield: 'run as-is and +inv (pre-declared in benchmarks/configs.json)',
      alphaSweep: a.alphaSweep ? { alphas: ALPHAS, conditions: SWEEP_CONDITIONS, configs: 'all watershed configs', status: 'exploratory sensitivity; not used to choose' } : null },
    perImage, summary, overall, alphaSweep: a.alphaSweep ? alphaSweep : null, alphaSweepPerImage: a.alphaSweep ? sweep : null,
  };
  const text = canonicalJSON(results);
  const resultsSha256 = sha256(text);
  const out = path.resolve(a.out || path.join(ROOT, `benchmarks/results/validation-${P.VERSION}${a.split === 'test' ? '' : '-' + a.split}.json`));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text + '\n');
  console.log(`wrote ${path.relative(ROOT, out) || out}  (${perImage.length} runs + ${sweep.length} α-sweep runs)  resultsSha256 ${resultsSha256}`);
  return { out, resultsSha256, results };
}

function cvVersion(cv) {
  const m = /Version control:\s*(\S+)/.exec(cv.getBuildInformation ? cv.getBuildInformation() : '');
  return m ? m[1] : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(() => process.exit(0), e => { console.error(e.stack || e); process.exit(1); });
}
