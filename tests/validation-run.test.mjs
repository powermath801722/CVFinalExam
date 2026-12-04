// tests/validation-run.test.mjs — Verity. Smoke + schema test for benchmarks/run-validation.mjs on a tiny SYNTHETIC
// subset (1 test seed, 2 conditions, 2 frozen configs), generated into a temp dir so it does not need benchmarks/data/.
// Needs python3 with numpy + cv2 (the generator's dependencies); skipped otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, SCHEMA, METRICS } from '../benchmarks/run-validation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const py = spawnSync('python3', ['-I', '-c', 'import numpy, cv2']);
const skip = py.status !== 0 && 'python3 with numpy + cv2 not available (generator dependency)';

test('run-validation: output schema, provenance fields, determinism (1 seed, 2 configs, synthetic)', { skip, timeout: 120000 }, async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'msrl-val-'));
  try {
    const g = spawnSync('python3', [path.join(ROOT, 'tests/fixtures/generate.py'), '--out', path.join(dir, 'synthetic'),
      '--manifest', path.join(dir, 'MANIFEST.json'), '--seeds', '11', '--conditions', 'baseline,touching', '--split', 'test']);
    assert.equal(g.status, 0, String(g.stderr));
    const args = ['--manifest', path.join(dir, 'MANIFEST.json'), '--configs', 'otsu+dtws,otsu+cc', '--seeds', '11', '--bootstrap', '200', '--quiet'];
    const a = await run([...args, '--out', path.join(dir, 'a.json')]);
    const b = await run([...args, '--out', path.join(dir, 'b.json')]);
    assert.equal(a.resultsSha256, b.resultsSha256, 'same inputs → byte-identical results');
    assert.equal(readFileSync(a.out, 'utf8'), readFileSync(b.out, 'utf8'));

    const R = JSON.parse(readFileSync(a.out, 'utf8'));
    assert.equal(R.schema, SCHEMA); assert.equal(R.split, 'test'); assert.deepEqual(R.seeds, [11]); assert.equal(R.synthetic, true);
    for (const k of ['pipelineVersion', 'pipelineSha256', 'validationVersion', 'configsSha256', 'manifestSha256'])
      assert.equal(typeof R[k], 'string', k);
    assert.match(R.pipelineSha256, /^[0-9a-f]{64}$/);
    assert.equal(R.environment.node, process.version);
    assert.match(R.environment.opencv, /^\d+\.\d+\.\d+$/);
    assert.deepEqual(R.configs.map(c => c.id), ['otsu+dtws', 'otsu+cc']);
    const frozen = JSON.parse(readFileSync(path.join(ROOT, 'benchmarks/configs.json'), 'utf8')).pipelines;
    for (const c of R.configs) assert.equal(c.configSha256, frozen.find(p => p.id === c.id).configSha256);
    assert.equal(R.images.length, 2);
    for (const im of R.images) assert.match(im.sha256, /^[0-9a-f]{64}$/);

    assert.equal(R.perImage.length, 4, '2 images × 2 configs');
    for (const r of R.perImage) {
      for (const k of ['image', 'condition', 'configId', 'configSha256', 'predLabelSha256']) assert.equal(typeof r[k], 'string', k);
      for (const k of ['objF1', 'dsb', 'dice', 'iou']) assert.ok(r[k] >= 0 && r[k] <= 1, `${k} in [0,1]`);
      assert.equal(r.countError, r.countPred - r.countRef);
      assert.equal(r.objTP + r.objFN, r.countRef);
    }
    for (const cid of ['otsu+dtws', 'otsu+cc']) for (const cond of ['baseline', 'touching']) {
      const s = R.summary[cid][cond];
      assert.equal(s.n, 1);
      for (const m of METRICS) assert.ok(m in s, `summary.${m}`);
      assert.equal(s.objF1.sd, null, 'SD undefined for n = 1'); assert.equal(s.objF1.ci95, null, 'no CI for n = 1');
    }
    assert.equal(R.overall['otsu+dtws'].brightfieldInverted.n, 2);
    assert.equal(R.alphaSweepPerImage.length, 3, 'otsu+dtws × α {0.3,0.4,0.5} on touching');
    assert.deepEqual(Object.keys(R.alphaSweep['otsu+dtws'].touching).sort(), ['0.3', '0.4', '0.5']);
    // α = 0.4 in the sweep is the frozen config itself → same labels as the main run
    const main = R.perImage.find(r => r.configId === 'otsu+dtws' && r.condition === 'touching');
    assert.equal(R.alphaSweepPerImage.find(r => r.alpha === 0.4).predLabelSha256, main.predLabelSha256);

    // The committed full-run file for this pipelineVersion must exist, and for every regenerated image that is byte-identical
    // to the committed one, the rows must agree exactly. Keyed on pipelineVersion (the segmentation contract), not on
    // pipelineSha256: an additive edit to pipeline.js (e.g. Edge Lab thumbnails) must not silently disable this check.
    const full = path.join(ROOT, `benchmarks/results/validation-${R.pipelineVersion}.json`);
    assert.ok(existsSync(full), `committed results for pipeline ${R.pipelineVersion} missing: ${path.relative(ROOT, full)}`);
    const F = JSON.parse(readFileSync(full, 'utf8'));
    assert.equal(F.pipelineVersion, R.pipelineVersion);
    let compared = 0;
    for (const r of R.perImage) {
      const img = R.images.find(i => i.file === r.image), fimg = F.images.find(i => i.file === r.image);
      if (!fimg || fimg.sha256 !== img.sha256) continue;   // generator output changed: not comparable
      const fr = F.perImage.find(x => x.image === r.image && x.configId === r.configId);
      for (const k of ['predLabelSha256', 'objF1', 'dsb', 'dice', 'iou', 'merges', 'splits', 'countPred', 'countError'])
        assert.equal(fr[k], r[k], `${r.image} ${r.configId} ${k} reproduces ${path.relative(ROOT, full)}`);
      compared++;
    }
    assert.equal(compared, R.perImage.length, 'every row compared with the committed file (none skipped)');
    t.diagnostic(`compared ${compared} rows with ${path.relative(ROOT, full)}`);
    if (F.pipelineSha256 !== R.pipelineSha256)
      t.diagnostic(`NOTE: ${path.relative(ROOT, full)} pipelineSha256 ${F.pipelineSha256.slice(0, 12)}… is stale (js/vision/pipeline.js is ${R.pipelineSha256.slice(0, 12)}…); rows still match — regenerate the file`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('run-validation refuses a variant pipeline on the test split', async () => {
  await assert.rejects(run(['--pipeline', path.join(ROOT, 'js/vision/pipeline.js'), '--split', 'test']), /tuning split only/);
});

test('run-validation: --pipeline-desc needs --pipeline', async () => {
  await assert.rejects(run(['--split', 'tuning', '--pipeline-desc', 'x']), /needs --pipeline/);
});

test('tuning-variants: phase-1 variants derive from js/vision/pipeline.js by exact substitutions (audit M12)', async t => {
  const { VARIANTS, BASE_SHA256, BASE_COMMIT, deriveVariant, readBase } = await import('../benchmarks/tuning-variants.mjs');
  const { createHash } = await import('node:crypto');
  const sha = s => createHash('sha256').update(s).digest('hex');
  const lines = s => s.split('\n');
  let phase1 = null;
  try { phase1 = readBase('phase1'); } catch (e) { t.diagnostic(`phase-1 base ${BASE_COMMIT.slice(0, 7)} not readable from git (shallow clone?): ${e.message.split('\n')[0]}`); }
  // The substitutions must still apply exactly once to the working-tree file and to the phase-1 base.
  for (const [label, base] of [['working tree', readBase('working')], ['phase-1 base', phase1]]) {
    if (base === null) continue;
    assert.equal(deriveVariant(base, 'A'), base, `${label}: A = shipped, unpatched`);
    for (const [id, nSubs] of [['B', 1], ['C', 1], ['D', 2]]) {
      const a = lines(base), b = lines(deriveVariant(base, id));
      assert.equal(a.length, b.length, `${label} ${id}: line count unchanged`);
      assert.equal(a.filter((l, i) => l !== b[i]).length, nSubs, `${label} ${id}: ${nSubs} line(s) changed`);
    }
  }
  assert.throws(() => deriveVariant('no target here', 'B'), /found 0 times/);
  // From the recorded phase-1 commit, the variant hashes equal those stored in the committed results.
  if (phase1 !== null) {
    assert.equal(sha(phase1), BASE_SHA256, `pipeline.js @ ${BASE_COMMIT.slice(0, 7)} is the phase-1 base`);
    for (const id of Object.keys(VARIANTS)) assert.equal(sha(deriveVariant(phase1, id)), VARIANTS[id].sha256, id);
  }
  for (const id of Object.keys(VARIANTS)) {
    const R = JSON.parse(readFileSync(path.join(ROOT, `benchmarks/results/tuning-phase1/tuning_${id}.json`), 'utf8'));
    assert.equal(R.pipelineSha256, VARIANTS[id].sha256, `tuning_${id}.json pipelineSha256`);
    assert.equal(R.split, 'tuning');
    assert.doesNotMatch(R.pipelineFile, /\/tmp\/|\/home\/|^\.\.\//, `tuning_${id}.json pipelineFile is repo-relative`);
  }
});
