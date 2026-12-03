// tests/advisor.test.mjs — Method Advisor rules (Lumen). Run: node --test tests/advisor.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as advisorModule from '../js/advisor.js';
import { advise, THRESHOLDS, DEFAULTS, classifyModality, classifyPolarity, ADVISOR_VERSION } from '../js/advisor.js';

// A "clean" fluorescence QC record that triggers no rule.
const CLEAN = Object.freeze({
  meanIntensity: 40, medianIntensity: 20, rmsContrast: 50, michelson: 0.9, pctSaturated: 0.1, pctZero: 0.2,
  dynamicRange: 0.8, laplacianVar: 7700, tenengrad: 5000, noiseSigma: 4.5, nonUniformity: 0.14, nonUniformityF: 1,
  foregroundFraction: 0.12, cnr: 10, warnings: [],
});
const FLUO = Object.freeze({ modality: 'widefield fluorescence', polarity: 'bright-on-dark' });
const qc = (patch) => ({ ...CLEAN, ...patch });
const has = (reasons, re) => reasons.some((r) => re.test(r));

test('default (clean fluorescence) = docs/21 D pipeline, medium confidence, suggestion wording', () => {
  const out = advise(CLEAN, FLUO);
  assert.equal(out.confidence, 'medium');
  assert.deepEqual(out.config, {
    invert: false,
    background: { method: 'tophat', radius: 25 },
    denoise: { method: 'gaussian', sigma: 1.0 },
    clahe: { enabled: false },
    threshold: { method: 'otsu' },
    morphology: { openRadius: 1, fillHoles: true },
    instance: { method: 'watershed', alpha: 0.4, smoothSigma: 1.0 },
  });
  assert.match(out.reasons[0], /suggested starting point/);
  // suggestion note + default description + fluorescence channel tip + "focus not assessed" note; no rule fired
  assert.equal(out.reasons.length, 4, out.reasons.join('\n'));
  assert.match(out.reasons[2], /single channel that carries the nuclear stain/);
  assert.match(out.reasons[3], /Focus not assessed/);
});

test('never claims suitability and never returns high confidence', () => {
  const inputs = [[CLEAN, FLUO], [qc({ foregroundFraction: 0.01 }), FLUO], [{}, {}], [null, undefined],
    [qc({ nonUniformity: 0.6, nonUniformityF: 20, noiseSigma: 20 }), { modality: 'phase contrast' }]];
  for (const [q, m] of inputs) {
    const out = advise(q, m);
    assert.ok(['low', 'medium'].includes(out.confidence));
    assert.match(out.reasons[0], /suggested starting point, not a statement that the pipeline is suitable/);
    for (const r of out.reasons.slice(1)) assert.doesNotMatch(r, /\bis suitable\b|\brecommended for this image\b/i);
  }
});

test('pure: inputs are not mutated and output is deterministic', () => {
  const q = qc({ foregroundFraction: 0.5, nonUniformity: 0.5, nonUniformityF: 12 });
  const m = { ...FLUO, expectedDiameterPx: 14 };
  const qCopy = JSON.stringify(q), mCopy = JSON.stringify(m);
  const a = advise(q, m), b = advise(q, m);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(q), qCopy);
  assert.equal(JSON.stringify(m), mCopy);
});

test('polarity dark-on-bright → invert', () => {
  const out = advise(CLEAN, { modality: 'fluorescence', polarity: 'dark-on-bright' });
  assert.equal(out.config.invert, true);
  assert.ok(has(out.reasons, /dark objects on a bright background → invert/));
});

test('brightfield with unknown polarity → invert; brightfield bright-on-dark → no invert', () => {
  const a = advise(CLEAN, { modality: 'Brightfield' });
  assert.equal(a.config.invert, true);
  assert.ok(has(a.reasons, /brightfield and polarity was not recorded → invert/));
  const b = advise(CLEAN, { modality: 'brightfield', polarity: 'bright on dark' });
  assert.equal(b.config.invert, false);
});

test('phase contrast → unsuitable warning, low confidence, adaptive + fill; no triangle/top-hat override', () => {
  const out = advise(qc({ foregroundFraction: 0.5, nonUniformity: 0.6, nonUniformityF: 20 }), { modality: 'Phase contrast', expectedDiameterPx: 20 });
  assert.equal(out.confidence, 'low');
  assert.ok(has(out.reasons, /generally unsuitable/));
  assert.equal(out.config.threshold.method, 'adaptiveGaussian');
  assert.equal(out.config.threshold.blockSize, 41); // odd ≥ 2·20+1
  assert.equal(out.config.morphology.fillHoles, true);
  assert.ok(!has(out.reasons, /Possible uneven illumination/));   // C1/C2 suppressed for phase/DIC
});

test('DIC → inappropriate warning, low confidence', () => {
  const out = advise(CLEAN, { modality: 'DIC' });
  assert.equal(out.confidence, 'low');
  assert.ok(has(out.reasons, /DIC: intensity encodes the gradient/));
  assert.ok(has(out.reasons, /thresholding is inappropriate/));
});

test('unknown / unrecognised modality → low confidence with assumption stated', () => {
  const a = advise(CLEAN, {});
  assert.equal(a.confidence, 'low');
  assert.ok(has(a.reasons, /Modality not recorded/));
  const b = advise(CLEAN, { modality: 'electron microscopy' });
  assert.equal(b.confidence, 'low');
  assert.ok(has(b.reasons, /not one the advisor recognises/));
});

test('D16: rule B1 removed — sparse foreground keeps Otsu and adds no sparse reason; version 1.2.0', () => {
  assert.equal(ADVISOR_VERSION, '1.2.0');
  assert.equal(advisorModule.sparseThresholdRule, undefined);
  assert.equal(THRESHOLDS.sparseForegroundFraction, undefined);
  for (const ff of [0.001, 0.009, 0.04, null]) {
    const out = advise(qc({ foregroundFraction: ff }), FLUO);
    assert.equal(out.config.threshold.method, 'otsu', String(ff));
    assert.ok(!has(out.reasons, /Triangle|Foreground fraction/), out.reasons.join('\n'));
    assert.deepEqual(out.config, advise(CLEAN, FLUO).config);
  }
});

test('C1 (D17): nonUniformity > 0.35 and F > 5 → warning only, quoting both values; config unchanged', () => {
  const out = advise(qc({ nonUniformity: 0.42, nonUniformityF: 7.3 }), FLUO);
  assert.ok(has(out.reasons, /Possible uneven illumination of the objects: the fitted object-contrast surface varies by 42% \(> 35%; fit F 7\.3 > 5\)/));
  assert.ok(has(out.reasons, /intensities therefore depend on position/));
  assert.deepEqual(out.config, advise(CLEAN, FLUO).config);
  assert.equal(out.confidence, 'medium');
});

test('C1 boundaries: NU exactly 0.35 or F exactly 5 → no warning', () => {
  assert.ok(!has(advise(qc({ nonUniformity: THRESHOLDS.nonUniformity, nonUniformityF: 50 }), FLUO).reasons, /Possible uneven/));
  assert.ok(!has(advise(qc({ nonUniformity: 0.9, nonUniformityF: THRESHOLDS.nonUniformityF }), FLUO).reasons, /Possible uneven/));
  assert.ok(has(advise(qc({ nonUniformity: 0.3501, nonUniformityF: 5.01 }), FLUO).reasons, /Possible uneven/));
});

test('C1 defensive: null, missing, NaN or non-numeric M9 fields → no warning, no throw', () => {
  const cases = [{ nonUniformity: null, nonUniformityF: 20 }, { nonUniformity: 0.6, nonUniformityF: null },
    { nonUniformity: undefined, nonUniformityF: undefined }, { nonUniformity: NaN, nonUniformityF: 20 },
    { nonUniformity: '0.6', nonUniformityF: '20' }, { nonUniformity: 0.6, nonUniformityF: Infinity }];
  for (const c of cases) {
    const out = advise(qc(c), FLUO);
    assert.ok(!has(out.reasons, /Possible uneven/), JSON.stringify(c));
    assert.deepEqual(out.config, advise(CLEAN, FLUO).config);
  }
  const { nonUniformity, nonUniformityF, ...noFields } = CLEAN;
  assert.ok(!has(advise(noFields, FLUO).reasons, /Possible uneven/));
});

test('legacy backgroundCV is ignored (D17: offset-dependent, never fired on the tuning set)', () => {
  const out = advise(qc({ backgroundCV: 0.9 }), FLUO);
  assert.ok(!has(out.reasons, /Background coefficient|backgroundCV|Possible uneven/));
  assert.deepEqual(out.config, advise(CLEAN, FLUO).config);
});

test('C2 [H]: C1 fired + foreground > 0.35 + not noisy → adaptive Gaussian, no top-hat (block from expected diameter)', () => {
  const out = advise(qc({ nonUniformity: 0.5, nonUniformityF: 12, foregroundFraction: 0.5 }), { ...FLUO, expectedDiameterPx: 30 });
  assert.equal(out.config.background.method, 'none');
  assert.deepEqual(out.config.threshold, { method: 'adaptiveGaussian', blockSize: 61, C: DEFAULTS.adaptiveC });
  assert.ok(has(out.reasons, /foreground also covers 50% .* adaptive Gaussian threshold \(block 61 px, C -5\) without top-hat, as an untested hypothesis/));
  assert.ok(has(out.reasons, /Possible uneven illumination/));
});

test('C2 not applied when noisy, when foreground ≤ 0.35 or unknown, or when C1 did not fire', () => {
  const base = { nonUniformity: 0.5, nonUniformityF: 12 };
  const noisy = advise(qc({ ...base, foregroundFraction: 0.5, noiseSigma: 12 }), FLUO);
  assert.equal(noisy.config.background.method, 'tophat');
  assert.equal(noisy.config.threshold.method, 'otsu');
  for (const ff of [0.35, 0.1, null]) assert.equal(advise(qc({ ...base, foregroundFraction: ff }), FLUO).config.threshold.method, 'otsu');
  assert.equal(advise(qc({ nonUniformity: 0.2, nonUniformityF: 12, foregroundFraction: 0.5 }), FLUO).config.threshold.method, 'otsu');
});

test('noiseSigma > 8 → Gaussian σ 1.5; small objects add a merge caution', () => {
  const a = advise(qc({ noiseSigma: 19.5 }), FLUO);
  assert.deepEqual(a.config.denoise, { method: 'gaussian', sigma: 1.5 });
  assert.ok(has(a.reasons, /noise σ 19\.5 grey levels exceeds 8/));
  const b = advise(qc({ noiseSigma: 12 }), { ...FLUO, expectedDiameterPx: 8 });
  assert.ok(has(b.reasons, /smoothing can merge close neighbours/));
  assert.equal(advise(qc({ noiseSigma: 8 }), FLUO).config.denoise.sigma, 1.0); // boundary
});

test('blur: project-relative rule (median − 3·MAD) when a focus reference exists', () => {
  const m = { ...FLUO, focusReference: { median: 7000, mad: 500 } };
  const a = advise(qc({ laplacianVar: 5000 }), m); // limit 5500
  assert.ok(has(a.reasons, /Possible blur: Laplacian variance 5000 is below this project's median − 3·MAD \(5500\)/));
  assert.equal(a.confidence, 'low');
  assert.ok(!has(advise(qc({ laplacianVar: 6000 }), m).reasons, /Possible blur/));
});

test('blur: without a project reference → no warning, value reported, confidence unaffected', () => {
  const out = advise(qc({ laplacianVar: 40 }), FLUO);
  assert.ok(!has(out.reasons, /Possible blur/));
  assert.ok(has(out.reasons, /Focus not assessed: Laplacian variance 40 cannot be judged on its own/));
  assert.equal(out.confidence, 'medium');
});

test('pctSaturated > 0.5% → saturation warning with measured value; config unchanged', () => {
  const out = advise(qc({ pctSaturated: 2.17 }), FLUO);
  assert.ok(has(out.reasons, /Saturation: 2\.17% of pixels are at 255 \(> 0\.5%\)/));
  assert.deepEqual(out.config, advise(CLEAN, FLUO).config);
  assert.ok(!has(advise(qc({ pctSaturated: 0.5 }), FLUO).reasons, /Saturation/));
});

test('calibration applied only with a source; channel taken from metadata', () => {
  const a = advise(CLEAN, { ...FLUO, umPerPixel: 0.325, calibrationSource: 'OME-TIFF PhysicalSizeX' });
  assert.deepEqual(a.config.calibration, { umPerPixel: 0.325 });
  const b = advise(CLEAN, { ...FLUO, umPerPixel: 0.325 });
  assert.equal(b.config.calibration, undefined);
  assert.ok(has(b.reasons, /without a source → not applied/));
  assert.equal(advise(CLEAN, { ...FLUO, channel: 'blue' }).config.channel, 'blue');
  assert.equal(advise(CLEAN, { ...FLUO, channel: 'ultraviolet' }).config.channel, undefined);
});

test('every rule-triggered reason quotes a number', () => {
  const out = advise(qc({ foregroundFraction: 0.5, nonUniformity: 0.5, nonUniformityF: 9, noiseSigma: 15, laplacianVar: 100, pctSaturated: 3 }),
    { ...FLUO, focusReference: { median: 700, mad: 50 } });
  const ruleReasons = out.reasons.filter((r) => /→|Possible blur|Possible uneven|Saturation|Focus not assessed/.test(r) && !/^Default pipeline/.test(r));
  assert.ok(ruleReasons.length >= 4, ruleReasons.join('\n'));
  for (const r of ruleReasons) assert.match(r, /\d/);
});

test('classifiers', () => {
  assert.equal(classifyModality('Confocal (DAPI)'), 'fluorescence');
  assert.equal(classifyModality('phase-contrast'), 'phase');
  assert.equal(classifyModality('Nomarski DIC'), 'dic');
  assert.equal(classifyModality('H&E histology'), 'stained');
  assert.equal(classifyModality(''), 'unknown');
  assert.equal(classifyPolarity('dark_on_bright'), 'dark-on-bright');
  assert.equal(classifyPolarity('Bright on dark'), 'bright-on-dark');
  assert.equal(classifyPolarity(undefined), 'unknown');
});
