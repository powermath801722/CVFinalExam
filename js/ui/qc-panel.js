// js/ui/qc-panel.js — QC metrics as a definition list with tooltip definitions; warnings shown verbatim as "possible issue"
// items (never verdicts; thresholds are heuristics [R], docs/notes/pipeline-notes.md).
import { h, fmt } from './dom.js';

export const QC_DEFS = [
  ['meanIntensity', 'Mean intensity', 'grey level 0–255', 'Average pixel value of the analysis channel.', v => fmt.f(v, 1)],
  ['medianIntensity', 'Median intensity', 'grey level 0–255', 'Middle pixel value; robust to bright objects.', v => fmt.f(v, 1)],
  ['rmsContrast', 'RMS contrast', 'grey levels', 'Standard deviation of pixel values.', v => fmt.f(v, 2)],
  ['michelson', 'Michelson contrast', '0–1', '(p99 − p1) / (p99 + p1) of the intensity percentiles.', v => fmt.fixed(v, 3)],
  ['pctSaturated', 'Saturated pixels', '% of pixels at 255', 'Pixels at the 8-bit maximum; clipped bright intensities cannot be measured.', v => fmt.f(v, 2)],
  ['pctZero', 'Pixels at zero', '% of pixels at 0', 'Pixels at the 8-bit minimum; may indicate clipped offset.', v => fmt.f(v, 2)],
  ['dynamicRange', 'Dynamic range used', 'fraction of 8-bit range', 'Spread between the 0.1 and 99.9 percentiles divided by 255.', v => fmt.fixed(v, 3)],
  ['laplacianVar', 'Laplacian variance', 'focus measure; relative', 'Variance of the Laplacian response (focus measure; higher is sharper). Depends on image content, so compare only within one project.', v => fmt.f(v, 1)],
  ['tenengrad', 'Tenengrad', 'focus measure; relative', 'Mean squared Sobel gradient magnitude; a second focus measure. Compare only within one project.', v => fmt.f(v, 1)],
  ['noiseSigma', 'Noise estimate (σ)', 'grey levels', 'Robust noise estimate: 1.4826 × median absolute deviation of (image − 3×3 median-filtered image).', v => fmt.f(v, 2)],
  ['backgroundCV', 'Background variation (CV), diagnostic only', 'unitless', 'Relative spread of background brightness. Depends on camera offset and noise; not a reliable uniformity measure on its own, so it never raises a warning.', v => fmt.fixed(v, 3)],
  ['nonUniformity', 'Object-contrast non-uniformity', '0–1', 'Variation of object contrast across the field, from a smooth surface fitted to tile contrasts (0 = uniform). Null means there were not enough objects to estimate it.', v => fmt.fixed(v, 3)],
  ['nonUniformityF', 'Non-uniformity F statistic', 'unitless', 'How much better a quadratic surface explains tile contrast than a constant. Large values with large non-uniformity trigger the uneven-illumination possible issue.', v => fmt.f(v, 1)],
  ['nonUniformityTiles', 'Tiles used for non-uniformity', 'count', 'Number of 8 × 8 tiles with enough object pixels. At least 16 are needed for an estimate.', v => fmt.int(v)],
  ['foregroundFraction', 'Foreground fraction', '% of pixels', 'Share of pixels above an Otsu threshold (null if undefined).', v => fmt.f(v * 100, 1)],
  ['cnr', 'Contrast-to-noise ratio', 'unitless', 'Foreground–background mean difference over background SD; optimistic because it uses the same mask.', v => fmt.f(v, 2)],
];

export function qcList(qc) {
  const dl = h('dl', { class: 'qc-list' });
  for (const [k, label, unit, def, f] of QC_DEFS) {
    const v = qc ? qc[k] : undefined;
    dl.append(h('dt', null, h('span', { class: 'tooltip-term', tabindex: 0, title: def, 'aria-label': `${label}: ${def}` }, label), h('span', { class: 'text-caption text-secondary', text: ` (${unit})` })),
      h('dd', { class: 'tabular', text: v === null || v === undefined ? (k.startsWith('nonUniformity') ? '— (not enough objects to estimate)' : '—') : f(v) }));
  }
  return dl;
}

export function qcWarnings(qc) {
  const w = qc && qc.warnings ? qc.warnings : [];
  if (!w.length) return h('p', { class: 'text-small text-secondary', text: 'No possible issues flagged by the QC heuristics. This is not a guarantee of image quality.' });
  return h('ul', { class: 'stack stack--sm qc-warnings', 'aria-label': 'Possible issues' }, w.map(t => h('li', { class: 'callout callout--warning' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('div', { class: 'callout__body' }, h('div', { class: 'callout__title', text: 'Possible issue' }), h('p', { text: t })))));
}
