// benchmarks/how-it-works-figures.mjs — Verity (validation-expert).
//
// Builds the data and figures behind the in-app "How it works" page (course rubric: score on a >=20-image test set with
// known answers + two images where the app fails, and why). Reproducible, no randomness, no timestamps.
//
//   python3 tests/fixtures/generate.py --validation     # only if benchmarks/data/ is absent (gitignored)
//   node benchmarks/how-it-works-figures.mjs            # -> samples/how-it-works/{summary.json, *.png}
//   Options: --results PATH (default benchmarks/results/validation-1.2.0.json)  --out DIR  --no-figures
//
// 1. summary.json: computed from the per-image rows of the committed validation results for the FROZEN DEFAULT pipeline
//    (benchmarks/configs.json isDefault: otsu+dtws). Brightfield-like is scored with the pre-declared "+inv" variant as in
//    docs/validation-report.md, and the as-is (no Invert) numbers are reported too.
// 2. Figures: the failure / success images are re-analysed with js/vision/pipeline.js analyze() and the frozen default
//    config in the vendored OpenCV.js (Node), the predicted label hash is checked against the results file (so the figure
//    shows exactly the scored prediction), and outlines are drawn per object. PNG is written as 8-bit indexed colour.
//
// Every number here is [measured, synthetic]: simplified SIMCEP-style images with exact masks; does not transfer to real
// microscopy. Research/education tool, not a diagnostic device.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from './run-validation.mjs';
import { evaluate } from '../js/validation.js';
import { configHash } from '../js/provenance.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const r4 = x => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 1e4) / 1e4);
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

function parseArgs(argv) {
  const a = { results: 'benchmarks/results/validation-1.2.0.json', out: 'samples/how-it-works', figures: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--results') a.results = argv[++i]; else if (k === '--out') a.out = argv[++i];
    else if (k === '--no-figures') a.figures = false; else throw new Error(`unknown option ${k}`);
  }
  return a;
}

// ---------------------------------------------------------------- summary
function metricsOf(rows) {
  const ce = rows.map(r => r.countError);
  const tp = rows.reduce((s, r) => s + r.objTP, 0), fp = rows.reduce((s, r) => s + r.objFP, 0), fn = rows.reduce((s, r) => s + r.objFN, 0);
  return {
    metrics: {
      objF1: { mean: r4(mean(rows.map(r => r.objF1))), sd: r4(sd(rows.map(r => r.objF1))) },
      dice: { mean: r4(mean(rows.map(r => r.dice))) },
      countError: { mean: r4(mean(ce)), sd: r4(sd(ce)), meanAbs: r4(mean(ce.map(Math.abs))) },
      absRelCountError: { mean: r4(mean(rows.map(r => r.absRelCountError))) },
      exactCountImages: rows.filter(r => r.countError === 0).length,
      merges: rows.reduce((s, r) => s + r.merges, 0),
      splits: rows.reduce((s, r) => s + r.splits, 0),
    },
    confusion: { tp, fp, fn, objectsInTruth: rows.reduce((s, r) => s + r.countRef, 0), objectsFound: rows.reduce((s, r) => s + r.countPred, 0),
      microF1: r4((2 * tp) / (2 * tp + fp + fn)) },
  };
}

function buildSummary(res, def, figs) {
  const rowsAll = res.perImage.filter(r => r.baseConfigId === def.id && r.alpha === def.config.instance.alpha);
  const isBF = r => r.condition === 'brightfield-like';
  const reported = rowsAll.filter(r => (isBF(r) ? r.invert : !r.invert));
  const asIs = rowsAll.filter(r => !r.invert);
  if (reported.length !== 39 || asIs.length !== 39) throw new Error(`expected 39 rows, got ${reported.length}/${asIs.length}`);
  for (const r of rowsAll) if (r.configSha256 !== def.configSha256) throw new Error(`config hash mismatch in ${r.image}`);
  const conditions = [...new Set(reported.map(r => r.condition))].sort();
  const seeds = [...new Set(reported.map(r => r.seed))].sort((a, b) => a - b);
  const perCondition = conditions.map(c => {
    const rs = reported.filter(r => r.condition === c), o = {
      condition: c, objF1: r4(mean(rs.map(r => r.objF1))), countErrorMean: r4(mean(rs.map(r => r.countError))),
      found: rs.map(r => r.countPred), expected: rs.map(r => r.countRef), exactCountImages: rs.filter(r => r.countError === 0).length,
    };
    if (c === 'brightfield-like') {
      const ra = asIs.filter(r => r.condition === c);
      o.scoredWith = 'Invert on (pre-declared +inv variant)';
      o.asIs = { objF1: r4(mean(ra.map(r => r.objF1))), countErrorMean: r4(mean(ra.map(r => r.countError))), found: ra.map(r => r.countPred) };
    }
    return o;
  });
  const main = metricsOf(reported), bfAsIs = metricsOf(asIs);
  return {
    schema: 'msrl-how-it-works/1',
    synthetic: true,
    evidence: '[measured, synthetic] Simplified SIMCEP-style images with exact masks; results do not transfer to real microscopy. Research/education tool, not a diagnostic device.',
    generatedBy: 'node benchmarks/how-it-works-figures.mjs',
    source: { results: path.relative(ROOT, path.resolve(ROOT, res.__path)), resultsSha256: res.__sha, pipelineVersion: res.pipelineVersion,
      opencv: res.environment.opencv, report: 'docs/validation-report.md' },
    pipeline: { id: def.id, label: 'Default: Otsu threshold + distance-transform watershed', configSha256: def.configSha256,
      frozen: 'benchmarks/configs.json (frozen 2026-12-03, before any test image was generated)' },
    testSet: {
      images: reported.length, conditions: conditions.length, seedsPerCondition: seeds.length, seeds,
      conditionNames: conditions,
      source: 'synthetic, tests/fixtures/generate.py --validation', groundTruth: 'exact instance masks',
    },
    matching: 'A found object counts as correct (TP) when it overlaps one true nucleus with IoU > 0.5 (strict); unmatched found objects are FP, unmatched true nuclei are FN.',
    scoring: 'brightfield-like images scored with Invert on (pre-declared in benchmarks/configs.json), as in docs/validation-report.md',
    metrics: main.metrics,
    confusion: main.confusion,
    brightfieldAsIs: { note: 'Same 39 images, but the 3 brightfield-like images analysed as-is (Invert off).', metrics: bfAsIs.metrics, confusion: bfAsIs.confusion },
    perCondition,
    failures: figs.failures,
    success: figs.success,
  };
}

// ---------------------------------------------------------------- figures
/** Indexed PNG: indices 0..127 = grey (2*i), 128..255 = object colours (golden-angle hues). */
function palette() {
  const p = Buffer.alloc(256 * 3);
  for (let i = 0; i < 128; i++) p[3 * i] = p[3 * i + 1] = p[3 * i + 2] = Math.min(255, 2 * i + 1);
  for (let k = 0; k < 128; k++) {
    const h = (k * 137.508) % 360, s = 0.95, v = 1, c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    p.set([Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)], 3 * (128 + k));
  }
  return p;
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodeIndexedPng(idx, w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3;
  const raw = Buffer.alloc(h * (w + 1));
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; Buffer.from(idx.buffer, idx.byteOffset + y * w, w).copy(raw, y * (w + 1) + 1); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', palette()),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Grey image (dimmed so outlines stand out) + 2-px outline of every labelled object, one colour per object id. */
function overlay(grey, labels, w, h) {
  const idx = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) idx[i] = Math.round(grey[i] * 0.7) >> 1;
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = labels[i]; if (!l) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || labels[i - 1] !== l || labels[i + 1] !== l || labels[i - w] !== l || labels[i + w] !== l) edge[i] = 1;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!edge[i]) continue;
    const c = 128 + ((labels[i] * 1) % 128);
    idx[i] = c;
    for (const j of [i - 1, i - w]) if (j >= 0 && labels[j] === labels[i]) idx[j] = c;   // thicken inward
  }
  return idx;
}

async function makeFigures(res, def, outDir) {
  const manPath = path.join(ROOT, 'benchmarks/data/MANIFEST.json');
  let man;
  try { man = JSON.parse(readFileSync(manPath)); } catch { throw new Error('benchmarks/data missing: run python3 tests/fixtures/generate.py --validation'); }
  const dataDir = path.join(path.dirname(manPath), man.directory);
  const P = require(path.join(ROOT, 'js/vision/pipeline.js'));
  if (P.VERSION !== res.pipelineVersion) throw new Error(`pipeline ${P.VERSION} != results ${res.pipelineVersion}`);
  const cv = await require(path.join(ROOT, 'knowledge/_shared/load-opencv.cjs'))();
  if ((await configHash(def.config)) !== def.configSha256) throw new Error('frozen default config hash mismatch');

  const run = (file, invert) => {
    const e = man.images.find(x => x.file === file);
    const imgBuf = readFileSync(path.join(dataDir, e.file)), labBuf = readFileSync(path.join(dataDir, e.labels));
    if (sha256(imgBuf) !== e.sha256 || sha256(labBuf) !== e.labels_sha256) throw new Error(`hash mismatch for ${file}: regenerate data`);
    const img = decodePng(imgBuf), lab = decodePng(labBuf), n = img.w * img.h;
    const grey = new Uint8Array(n), ref = new Int32Array(n), rgba = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      grey[i] = img.data[i * img.ch]; rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = grey[i]; rgba[4 * i + 3] = 255;
      ref[i] = lab.data[4 * i] | (lab.data[4 * i + 1] << 8) | (lab.data[4 * i + 2] << 16);
    }
    const cfg = JSON.parse(JSON.stringify(def.config)); if (invert) cfg.invert = true;
    const out = P.analyze(cv, { data: rgba, width: img.w, height: img.h }, cfg);
    const pred = Int32Array.from(out.labels);
    const row = res.perImage.find(r => r.image === file && r.configId === def.id + (invert ? '+inv' : '') && r.alpha === def.config.instance.alpha);
    const predSha = sha256(Buffer.from(pred.buffer));
    if (predSha !== row.predLabelSha256) throw new Error(`prediction for ${file} differs from the scored one (${predSha})`);
    const m = evaluate(pred, ref, { width: img.w, height: img.h });
    return { e, img, grey, ref, pred, m, row };
  };
  const write = (name, idx, w, h) => {
    const buf = encodeIndexedPng(idx, w, h), p = path.join(outDir, name);
    writeFileSync(p, buf);
    if (buf.length > 200 * 1024) throw new Error(`${name} is ${buf.length} bytes (> 200 KB)`);
    return { path: path.relative(ROOT, p), bytes: buf.length, sha256: sha256(buf) };
  };
  const figPair = (key, r) => {
    const { w, h } = r.img;
    const a = write(`${key}.png`, overlay(r.grey, r.pred, w, h), w, h);
    const b = write(`${key}-truth.png`, overlay(r.grey, r.ref, w, h), w, h);
    return { image: a.path, truth: b.path, files: [a, b], width: w, height: h };
  };
  const base = (id, r, f, extra) => ({
    id, sourceImage: `benchmarks/data/synthetic/${r.e.file}`, sourceSha256: r.e.sha256, condition: r.e.condition, seed: r.e.seed,
    image: f.image, truth: f.truth, found: r.m.countPred, expected: r.m.countRef, matched: r.m.objTP,
    objF1: r4(r.m.objF1), dice: r4(r.m.dice), merges: r.m.merges, splits: r.m.splits, fp: r.m.objFP, fn: r.m.objFN,
    predLabelSha256: r.row.predLabelSha256, ...extra, files: f.files,
    caption: 'Left: coloured outlines = objects the app found (one colour per object). Right: outlines of the true nuclei (exact synthetic mask). SYNTHETIC image.',
  });

  const t = run('touching_s11.png', false);
  const tf = figPair('failure-touching', t);
  const bf = run('brightfield-like_s11.png', false), bfInv = run('brightfield-like_s11.png', true);
  const bff = figPair('failure-brightfield', bf);
  const s = run('baseline_s11.png', false);
  const sf = figPair('success-baseline', s);
  return {
    failures: [
      base('touching', t, tf, {
        title: 'Touching nuclei get merged',
        why: `In this image ${t.e.n_touching} of the ${t.e.n_objects} nuclei press against a neighbour (generator setting). After thresholding, touching nuclei become one joined white region. ` +
          `The watershed step plants one seed per "core": pixels whose distance to the background is at least alpha (${def.config.instance.alpha}) times the largest such distance in the image. ` +
          `Where two nuclei touch along a broad edge, the waist between them is so wide that their cores join into one seed, so the pair stays one object. Result: ${t.m.merges} merged objects, ` +
          `${t.m.countPred} found instead of ${t.m.countRef} (${t.m.objTP} matched correctly). The pixel mask is still good (Dice ${r4(t.m.dice)}): ` +
          `the problem is counting, not finding nuclear area.`,
        fix: (() => {
          const sw = res.alphaSweep?.[def.id]?.touching, a0 = def.config.instance.alpha;
          const f = al => r4(sw?.[String(al)]?.objF1?.mean);
          return `Treat counts in crowded fields as likely undercounts and check the overlay. In an exploratory sweep of the watershed ` +
            `split setting alpha (not used to choose the frozen default, alpha ${a0}), alpha 0.5 raised mean object F1 on the 3 touching ` +
            `images from ${f(a0)} to ${f(0.5)}; it was not adopted because changing settings after seeing test results would bias the score.`;
        })(),
      }),
      base('brightfield', bf, bff, {
        title: 'Dark nuclei on a bright background (Invert off)',
        why: `This brightfield-like image has dark nuclei on a bright background. The default pipeline assumes fluorescence: bright objects ` +
          `on a dark background. So Otsu thresholding marks the bright background as "object", and the ${bf.m.countPred} objects found are ` +
          `pieces of background between the nuclei; ${bf.m.objTP} of the ${bf.m.countRef} true nuclei are matched (object F1 ${r4(bf.m.objF1)}, Dice ${r4(bf.m.dice)}). ` +
          `The app cannot know the polarity of an image by itself.`,
        fix: `Switch on Invert (dark objects on a bright background). With Invert on, the same image gives ${bfInv.m.countPred} of ${bfInv.m.countRef} found, ` +
          `object F1 ${r4(bfInv.m.objF1)}.`,
        withInvert: { found: bfInv.m.countPred, expected: bfInv.m.countRef, objF1: r4(bfInv.m.objF1), dice: r4(bfInv.m.dice) },
      }),
    ],
    success: [base('baseline', s, sf, { title: 'Well-separated nuclei: counted exactly' })],
  };
}

export async function main(argv = []) {
  const a = parseArgs(argv);
  const resPath = path.resolve(ROOT, a.results), resBuf = readFileSync(resPath), res = JSON.parse(resBuf);
  res.__path = resPath; res.__sha = sha256(resBuf);
  if (!res.synthetic) throw new Error('results are not marked synthetic');
  const frozen = JSON.parse(readFileSync(path.join(ROOT, 'benchmarks/configs.json')));
  const def = frozen.pipelines.find(p => p.isDefault);
  const outDir = path.resolve(ROOT, a.out); mkdirSync(outDir, { recursive: true });
  const figs = a.figures ? await makeFigures(res, def, outDir) : { failures: [], success: [] };
  const summary = buildSummary(res, def, figs);
  const json = JSON.stringify(summary, null, 1) + '\n';
  writeFileSync(path.join(outDir, 'summary.json'), json);
  console.log(`wrote ${path.relative(ROOT, path.join(outDir, 'summary.json'))} (${json.length} bytes)`);
  for (const f of [...figs.failures, ...figs.success].flatMap(x => x.files)) console.log(`wrote ${f.path} (${f.bytes} bytes)`);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message || e); process.exit(1); });
}
