// benchmarks/tuning-variants.mjs — Verity (validation-expert). Reproduces tuning phase 1 (docs/validation-report.md §2)
// from the repository alone (audit M12).
//
// Phase 1 is a 2 × 2 factorial on the TUNING split (seeds 21–23): D18 (top-hat opening estimated on a Gaussian σ2 copy)
// on/off × D13 preprocessing octagon pattern 'alternate'/'regular'. Each variant is js/vision/pipeline.js with at most two
// exact one-line substitutions (below). This script derives the variant files into os.tmpdir() — never into the repo, and
// no app file is edited — and checks their SHA-256 against the hashes recorded in
// benchmarks/results/tuning-phase1/tuning_{A,B,C,D}.json (`pipelineSha256`).
//
//   node benchmarks/tuning-variants.mjs                 # derive A–D, print paths + SHA-256, check against the recorded hashes
//   node benchmarks/tuning-variants.mjs --run           # … then run each variant on the tuning split (≈ 4 × 80 s) into
//                                                       #     <tmpdir>/msrl-tuning-variants/results/ and compare byte-for-byte
//                                                       #     with the committed tuning_X.json
//   Options: --variants A,C  --out-dir DIR (results; default <tmpdir>/msrl-tuning-variants/results)
//            --base phase1|working (default phase1)  --allow-drift
//
// Base file. Phase 1 ran on pipeline 1.1.0 (SHA-256 BASE_SHA256), which is js/vision/pipeline.js at commit BASE_COMMIT.
// The working-tree file has changed since (1.2.0 adds the Edge Lab, D22; segmentation unchanged). By default the base is
// therefore read from git (`git show BASE_COMMIT:js/vision/pipeline.js`; needs the history, not a shallow clone), so the
// recorded hashes and the committed results reproduce byte-for-byte. `--base working` derives the variants from the current
// working-tree file instead; its hashes then differ from the recorded ones and the script stops (exit 1) unless
// --allow-drift is given (with --run, the outputs differ at least in pipelineSha256/pipelineVersion).
//
// Needs benchmarks/data/ (python3 tests/fixtures/generate.py --validation). Variant runs are refused on the test split by
// run-validation.mjs.
//
// Research/education tool: every number produced is [measured, synthetic] and does not transfer to real microscopy.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASE_FILE = 'js/vision/pipeline.js';
export const RESULTS_DIR = 'benchmarks/results/tuning-phase1';
/** Last commit whose js/vision/pipeline.js is the phase-1 base (unchanged from there until 268e145 changed it). */
export const BASE_COMMIT = 'b47b27daf8ae669e2c7a764152c2eed65807e548';
/** SHA-256 of js/vision/pipeline.js (1.1.0) when phase 1 was run; equals tuning_A.json pipelineSha256. */
export const BASE_SHA256 = '0194ac9ff1d0a5be383dc0b08a7c3f248f66eb008fb97f1918d4ebe707803ec1';

const D18_OFF = {
  old: '    cv.GaussianBlur(src, bg, new cv.Size(0, 0), TOPHAT_EST_SIGMA, TOPHAT_EST_SIGMA, cv.BORDER_REFLECT);\n',
  new: '    src.copyTo(bg);   // VARIANT: D18 OFF\n',
};
const OCTAGON_REGULAR = {
  old: "    octagonOpenInPlace(cv, bg, r, 'alternate', kc, kr);\n",
  new: "    octagonOpenInPlace(cv, bg, r, 'regular', kc, kr);\n",
};

/** Variants: exact substitutions (each `old` must occur exactly once in the base file) and the recorded SHA-256. */
export const VARIANTS = {
  A: { desc: 'D18 on, alternate; shipped, unpatched copy', subs: [], sha256: BASE_SHA256 },
  B: { desc: 'D18 off, alternate', subs: [D18_OFF], sha256: '8f5c3c2a5589f7e3e2788b6b93f49c55aebf983eabc6b144ee02ec868176cff8' },
  C: { desc: 'D18 on, regular', subs: [OCTAGON_REGULAR], sha256: 'eb03c00dd96708129eab169edeaa7db8aef4254e94447820715af01d15cd9614' },
  D: { desc: 'D18 off, regular', subs: [D18_OFF, OCTAGON_REGULAR], sha256: '2f33f00c8a2aed283dc680b24070e90b6f8be0351da9288bfa5fb317ed78f564' },
};

/** Text written to the results' `pipelineFile` field (repo-relative description instead of a temp path). */
export const pipelineDesc = id => `${BASE_FILE} via benchmarks/tuning-variants.mjs variant ${id} (${VARIANTS[id].desc})`;

const sha256 = s => createHash('sha256').update(s).digest('hex');

/** Pure: apply variant `id` to the base source text. Throws if a substitution does not match exactly once. */
export function deriveVariant(baseText, id) {
  const v = VARIANTS[id];
  if (!v) throw new Error(`unknown variant ${id}`);
  let text = baseText;
  for (const s of v.subs) {
    const n = text.split(s.old).length - 1;
    if (n !== 1) throw new Error(`variant ${id}: substitution target found ${n} times (expected 1): ${JSON.stringify(s.old.trim())}`);
    text = text.replace(s.old, () => s.new);
  }
  return text;
}

/** Writes variant files to `dir` as pipeline_<id>.cjs (CommonJS: the pipeline is a UMD module loaded with require()). */
/** Base source text: 'phase1' = the file at BASE_COMMIT (from git), 'working' = the working-tree file. */
export function readBase(which = 'phase1') {
  if (which === 'working') return readFileSync(path.join(ROOT, BASE_FILE), 'utf8');
  if (which !== 'phase1') throw new Error('--base must be phase1 or working');
  return execFileSync('git', ['-C', ROOT, 'show', `${BASE_COMMIT}:${BASE_FILE}`], { encoding: 'utf8', maxBuffer: 64 << 20 });
}

export function writeVariants(ids, dir = path.join(tmpdir(), 'msrl-tuning-variants'), which = 'phase1') {
  const base = readBase(which);
  mkdirSync(dir, { recursive: true });
  return ids.map(id => {
    const text = deriveVariant(base, id), file = path.join(dir, `pipeline_${id}.cjs`);
    writeFileSync(file, text);
    const h = sha256(text);
    return { id, file, sha256: h, expected: VARIANTS[id].sha256, match: h === VARIANTS[id].sha256 };
  });
}

async function main(argv) {
  const a = { ids: Object.keys(VARIANTS), run: false, allowDrift: false, base: 'phase1', outDir: path.join(tmpdir(), 'msrl-tuning-variants', 'results') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--variants') a.ids = argv[++i].split(','); else if (k === '--run') a.run = true;
    else if (k === '--base') a.base = argv[++i];
    else if (k === '--allow-drift') a.allowDrift = true; else if (k === '--out-dir') a.outDir = path.resolve(argv[++i]);
    else throw new Error(`unknown option ${k}`);
  }
  const baseSha = sha256(readBase(a.base));
  const src = a.base === 'phase1' ? `${BASE_FILE} @ ${BASE_COMMIT.slice(0, 7)}` : `${BASE_FILE} (working tree)`;
  console.log(`${src} SHA-256 ${baseSha} ${baseSha === BASE_SHA256 ? '(= phase-1 base)' : '(DIFFERS from phase-1 base ' + BASE_SHA256 + ')'}`);
  const made = writeVariants(a.ids, undefined, a.base);
  for (const m of made) console.log(`${m.id}  ${m.file}  ${m.sha256}  ${m.match ? 'matches recorded' : 'DIFFERS from recorded ' + m.expected}`);
  if (made.some(m => !m.match) && !a.allowDrift) { console.error('hash drift: the committed phase-1 results describe an older pipeline.js (use --allow-drift to run anyway)'); return 1; }
  if (!a.run) return 0;

  const { run } = await import('./run-validation.mjs');
  mkdirSync(a.outDir, { recursive: true });
  let differ = 0;
  for (const m of made) {
    const out = path.join(a.outDir, `tuning_${m.id}.json`);
    // Exactly the phase-1 arguments (bootstrap B = 2000, no α sweep, label variant-X; see tuning_X.json `bootstrap`, `label`).
    await run(['--split', 'tuning', '--pipeline', m.file, '--pipeline-desc', pipelineDesc(m.id), '--label', `variant-${m.id}`,
      '--no-alpha-sweep', '--bootstrap', '2000', '--quiet', '--out', out]);
    const committed = path.join(ROOT, RESULTS_DIR, `tuning_${m.id}.json`);
    const same = existsSync(committed) && readFileSync(committed, 'utf8') === readFileSync(out, 'utf8');
    if (!same) differ++;
    console.log(`${m.id}: ${same ? 'byte-identical to' : 'DIFFERS from'} ${RESULTS_DIR}/tuning_${m.id}.json`);
  }
  return differ ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => process.exit(code), e => { console.error(e.stack || e); process.exit(1); });
}
