// js/advisor.js — Method Advisor (Lumen). ESM, pure, no DOM, no OpenCV.
//
// advise(qc, metadata) -> { config: partialConfig, reasons: [string], confidence: 'low'|'medium' }
//
// Implements the docs/21 §B decision matrix as explicit, inspectable rules over measured QC values
// (docs/08) and user-supplied image metadata (docs/architecture.md §4). The output is ALWAYS a
// "suggested starting point": it never asserts that a pipeline is suitable for an image, and it never
// returns confidence 'high'. Rationale, thresholds and their evidence labels: docs/algorithm-decisions.md §7.
//
// Units assumed for QC fields (docs/architecture.md §1, docs/08):
//   foregroundFraction  0..1 fraction of pixels in the mask, or null when no mask exists yet
//   backgroundCV        0..1 coefficient of variation of a heavily smoothed background estimate
//   noiseSigma          grey levels (8-bit), 1.4826·MAD(I − median3(I))
//   laplacianVar        grey levels², variance of the 3×3 Laplacian of the analysis channel
//   pctSaturated        PERCENT (0..100) of pixels at 255

export const ADVISOR_VERSION = '1.0.0';

// Rule thresholds. Evidence labels: see docs/algorithm-decisions.md §7.
export const THRESHOLDS = Object.freeze({
  sparseForegroundFraction: 0.05,   // [R] docs/08, docs/21 B; Otsu failure measured on synthetic (knowledge example 02)
  backgroundCV: 0.15,               // [R]/[H] docs/21 B; synthetic calibration in docs/algorithm-decisions.md §7
  denseForegroundFraction: 0.35,    // [H] above this, top-hat's opening rarely reaches true background between objects
  noiseSigma: 8,                    // [R]/[H] grey levels; synthetic calibration in docs/algorithm-decisions.md §7
  pctSaturated: 0.5,                // [R] docs/08 (percent)
  focusMadK: 3,                     // [R] docs/08: project median − 3·MAD
  laplacianNoiseGain: 20,           // [E] variance gain of the 4-neighbour Laplacian on white noise (1+1+1+1+16)
  focusNoiseRatio: 2.5,             // [H] laplacianVar / (gain·σ²) below this → possible defocus (or a nearly empty field)
  focusAbsoluteFallback: 100,       // [H] only when no noise estimate and no project reference exist
});

export const DEFAULTS = Object.freeze({
  tophatRadius: 25,       // px, docs/21 D default
  gaussianSigma: 1.0,     // docs/21 D default
  noisyGaussianSigma: 1.5,
  adaptiveBlockSize: 51,  // odd, > object diameter (docs/05 §4)
  adaptiveC: -5,
  alpha: 0.4,             // docs/06 default
});

const SUGGESTION_NOTE =
  'This is a suggested starting point, not a statement that the pipeline is suitable for this image. ' +
  'Check the overlay and, where possible, validate against reference masks (Validation Lab).';

function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
function fmt(v, digits = 2) { return isNum(v) ? Number(v.toFixed(digits)).toString() : String(v); }
function pct(v) { return `${fmt(v * 100, 1)}%`; }
function oddAtLeast(n) { const k = Math.max(3, Math.ceil(n)); return k % 2 === 1 ? k : k + 1; }

/** Normalise free-text modality metadata into a small closed set. */
export function classifyModality(modality) {
  if (typeof modality !== 'string' || modality.trim() === '') return 'unknown';
  const m = modality.toLowerCase();
  if (/\bdic\b|differential interference|nomarski/.test(m)) return 'dic';
  if (/phase/.test(m)) return 'phase';
  if (/fluor|confocal|widefield|wide-field|epi|dapi|hoechst|gfp|spinning/.test(m)) return 'fluorescence';
  if (/bright\s*-?\s*field|transmitted|brightfield/.test(m)) return 'brightfield';
  if (/h&e|h\s*and\s*e|histo|ihc|stain/.test(m)) return 'stained';
  return 'other';
}

/** Normalise polarity metadata: 'bright-on-dark' | 'dark-on-bright' | 'unknown'. */
export function classifyPolarity(polarity) {
  if (typeof polarity !== 'string' || polarity.trim() === '') return 'unknown';
  const p = polarity.toLowerCase().replace(/[\s_]+/g, '-');
  if (/^dark-?on-?bright$|^dark-objects|^dark$/.test(p)) return 'dark-on-bright';
  if (/^bright-?on-?dark$|^bright-objects|^bright$/.test(p)) return 'bright-on-dark';
  return 'unknown';
}

/**
 * Suggest a starting pipeline configuration from measured QC and image metadata.
 * Pure: does not mutate its inputs; same inputs → same output.
 * @param {object} qc        QC object (docs/architecture.md §1); missing fields are tolerated.
 * @param {object} metadata  Image metadata (§4) plus optional:
 *                           expectedDiameterPx (number), channel ('red'|'green'|'blue'|'max'|'luminance'),
 *                           focusReference ({ median, mad } of laplacianVar across the project).
 */
export function advise(qc, metadata) {
  const q = qc && typeof qc === 'object' ? qc : {};
  const md = metadata && typeof metadata === 'object' ? metadata : {};
  const reasons = [SUGGESTION_NOTE];
  let low = false;

  const d = isNum(md.expectedDiameterPx) && md.expectedDiameterPx > 0 ? md.expectedDiameterPx : null;
  const tophatRadius = d ? Math.max(3, Math.round(d)) : DEFAULTS.tophatRadius; // ≈ 2 × expected object radius

  // docs/21 D default: top-hat → Gaussian σ1 → Otsu → open/fill → DT-watershed α 0.4.
  const config = {
    invert: false,
    background: { method: 'tophat', radius: tophatRadius },
    denoise: { method: 'gaussian', sigma: DEFAULTS.gaussianSigma },
    clahe: { enabled: false },
    threshold: { method: 'otsu' },
    morphology: { openRadius: 1, fillHoles: true },
    instance: { method: 'watershed', alpha: DEFAULTS.alpha, smoothSigma: 1.0 },
  };
  reasons.push(d
    ? `Default pipeline (top-hat → Gaussian σ 1 → Otsu → opening/hole filling → distance-transform watershed α 0.4); ` +
      `top-hat radius ${tophatRadius} px ≈ 2 × the expected object radius (expected diameter ${fmt(d, 1)} px).`
    : `Default pipeline (top-hat radius ${DEFAULTS.tophatRadius} px → Gaussian σ 1 → Otsu → opening/hole filling → ` +
      `distance-transform watershed α 0.4). No expected object diameter was given; the top-hat radius must exceed ` +
      `the radius of the largest object, otherwise objects are removed.`);

  // ---- 1. Modality and polarity -------------------------------------------------------------------
  const modality = classifyModality(md.modality);
  const polarity = classifyPolarity(md.polarity);
  if (polarity === 'dark-on-bright') {
    config.invert = true;
    reasons.push('Polarity recorded as dark objects on a bright background → invert, because every threshold method here segments bright objects.');
  } else if (modality === 'brightfield' && polarity === 'unknown') {
    config.invert = true;
    reasons.push('Modality is brightfield and polarity was not recorded → invert (objects are usually darker than the background). Check the preview; if objects are bright, turn inversion off.');
  } else if (modality === 'brightfield' && polarity === 'bright-on-dark') {
    reasons.push('Brightfield image recorded as bright objects on a dark background → no inversion.');
  }

  if (modality === 'phase') {
    low = true;
    config.threshold = { method: 'adaptiveGaussian', blockSize: d ? oddAtLeast(2 * d + 1) : DEFAULTS.adaptiveBlockSize, C: DEFAULTS.adaptiveC };
    config.morphology.fillHoles = true;
    reasons.push('Phase contrast: bright halos mean intensity does not increase monotonically with "cell-ness", so global thresholds tend to produce rings. ' +
      'Classical thresholding is generally unsuitable here; an adaptive threshold with hole filling is offered only as a weak starting point. ' +
      'A trained model or manual annotation is likely needed.');
  } else if (modality === 'dic') {
    low = true;
    reasons.push('DIC: intensity encodes the gradient of optical path length (shaded relief), not object presence, so thresholding is inappropriate without reconstruction. ' +
      'The default pipeline is shown only so the result can be inspected; expect poor segmentation.');
  } else if (modality === 'stained') {
    low = true;
    reasons.push('Colour-stained (e.g. H&E) image: these pipelines assume one intensity channel with bright objects; choose the channel that best separates nuclei and expect reduced reliability.');
  } else if (modality === 'unknown') {
    low = true;
    reasons.push('Modality not recorded → assuming fluorescence-like bright objects on a dark background. Record modality and polarity in the image metadata.');
  } else if (modality === 'other') {
    low = true;
    reasons.push(`Modality "${String(md.modality)}" is not one the advisor recognises → assuming bright objects on a dark background.`);
  }

  // Channel choice (docs/02 §3): a single fluorescence channel beats luminance.
  const validChannels = ['luminance', 'red', 'green', 'blue', 'max'];
  if (typeof md.channel === 'string' && validChannels.includes(md.channel)) {
    config.channel = md.channel;
    reasons.push(`Analysis channel set to "${md.channel}" from the image metadata.`);
  } else if (modality === 'fluorescence') {
    reasons.push('Fluorescence: if the image is RGB, analyse the single channel that carries the nuclear stain rather than luminance, which mixes channels.');
  }

  // Calibration (docs/01 §3): only with a stated source.
  if (isNum(md.umPerPixel) && md.umPerPixel > 0) {
    if (typeof md.calibrationSource === 'string' && md.calibrationSource.trim() !== '') {
      config.calibration = { umPerPixel: md.umPerPixel };
      reasons.push(`Calibration ${fmt(md.umPerPixel, 4)} µm/px applied (source: ${md.calibrationSource.trim()}).`);
    } else {
      reasons.push(`A calibration of ${fmt(md.umPerPixel, 4)} µm/px is recorded without a source → not applied; results stay in pixels until a source is given.`);
    }
  }

  // ---- 2. Foreground fraction → threshold method --------------------------------------------------
  const ff = q.foregroundFraction;
  const isPhaseOrDic = modality === 'phase' || modality === 'dic';
  if (!isNum(ff)) {
    reasons.push('Foreground fraction unknown (no mask yet) → the sparse-foreground rule was not evaluated. Run one segmentation and ask again.');
  } else if (ff < THRESHOLDS.sparseForegroundFraction && !isPhaseOrDic) {
    config.threshold = { method: 'triangle' };
    reasons.push(`Foreground fraction ${pct(ff)} is below ${pct(THRESHOLDS.sparseForegroundFraction)} → Triangle threshold. ` +
      'Otsu assumes a two-peaked histogram and tends to threshold the background noise when objects cover few pixels.');
  }

  // ---- 3. Noise → denoising -----------------------------------------------------------------------
  const ns = q.noiseSigma;
  const noisy = isNum(ns) && ns > THRESHOLDS.noiseSigma;
  if (noisy) {
    config.denoise = { method: 'gaussian', sigma: DEFAULTS.noisyGaussianSigma };
    let r = `Estimated noise σ ${fmt(ns, 1)} grey levels exceeds ${THRESHOLDS.noiseSigma} → Gaussian smoothing σ ${DEFAULTS.noisyGaussianSigma}.`;
    if (d && d < 10) r += ` Expected objects are small (${fmt(d, 1)} px); smoothing can merge close neighbours — compare with σ 1.`;
    reasons.push(r);
  }

  // ---- 4. Background unevenness → background correction or adaptive threshold ---------------------
  const bcv = q.backgroundCV;
  if (isNum(bcv) && bcv > THRESHOLDS.backgroundCV && !isPhaseOrDic) {
    const dense = isNum(ff) && ff > THRESHOLDS.denseForegroundFraction;
    if (dense && !noisy) {
      const blockSize = d ? oddAtLeast(2 * d + 1) : DEFAULTS.adaptiveBlockSize;
      config.background = { method: 'none' };
      config.threshold = { method: 'adaptiveGaussian', blockSize, C: DEFAULTS.adaptiveC };
      reasons.push(`Background coefficient of variation ${fmt(bcv, 3)} exceeds ${THRESHOLDS.backgroundCV} (uneven illumination) and the foreground covers ${pct(ff)} of the image → ` +
        `adaptive Gaussian threshold (block ${blockSize} px, C ${DEFAULTS.adaptiveC}). With so much foreground, a top-hat rarely reaches true background between objects. ` +
        'The block must be larger than the largest object or large objects become hollow.');
    } else {
      config.background = { method: 'tophat', radius: tophatRadius };
      let r = `Background coefficient of variation ${fmt(bcv, 3)} exceeds ${THRESHOLDS.backgroundCV} (uneven illumination) → top-hat background correction, radius ${tophatRadius} px` +
        (d ? ` (≈ 2 × expected object radius).` : ' (no expected object diameter given).');
      r += noisy
        ? ' An adaptive threshold is not suggested because the image is also noisy. On dim, noisy backgrounds this ' +
          'CV estimate is inflated by noise, so the value may reflect noise rather than uneven illumination.'
        : ' An adaptive Gaussian threshold (block larger than the largest object) is the alternative to compare.';
      reasons.push(r);
    }
  }

  // ---- 5. Focus / blur warning --------------------------------------------------------------------
  const lv = q.laplacianVar;
  const ref = md.focusReference;
  if (isNum(lv)) {
    if (ref && isNum(ref.median) && isNum(ref.mad)) {
      const limit = ref.median - THRESHOLDS.focusMadK * ref.mad;
      if (lv < limit) {
        low = true;
        reasons.push(`Possible blur: Laplacian variance ${fmt(lv, 1)} is below this project's median − 3·MAD (${fmt(limit, 1)}). ` +
          'Blurred edges bias areas and merge neighbours; consider re-acquiring or excluding the image.');
      }
    } else if (isNum(ns) && ns > 0) {
      const ratio = lv / (THRESHOLDS.laplacianNoiseGain * ns * ns);
      if (ratio < THRESHOLDS.focusNoiseRatio) {
        low = true;
        reasons.push(`Possible blur (or a nearly empty field): Laplacian variance ${fmt(lv, 1)} is only ${fmt(ratio, 2)}× what noise of σ ${fmt(ns, 1)} alone would give. ` +
          'Focus measures depend on content, so compare with other images of the same project before acting.');
      }
    } else if (lv < THRESHOLDS.focusAbsoluteFallback) {
      low = true;
      reasons.push(`Possible blur: Laplacian variance ${fmt(lv, 1)} is very low (< ${THRESHOLDS.focusAbsoluteFallback}). Compare with other images of the same project.`);
    }
  }

  // ---- 6. Saturation warning ----------------------------------------------------------------------
  const sat = q.pctSaturated;
  if (isNum(sat) && sat > THRESHOLDS.pctSaturated) {
    reasons.push(`Saturation: ${fmt(sat, 2)}% of pixels are at 255 (> ${THRESHOLDS.pctSaturated}%). Intensities above the ceiling are unknown, ` +
      'so intensity features are biased low and touching bright objects may merge. Re-acquire with lower exposure if intensity matters.');
  }

  return { config, reasons, confidence: low ? 'low' : 'medium' };
}
