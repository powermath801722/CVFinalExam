// js/ui/evaluate.js — decode stored reference masks and score a prediction with js/validation.js (resampling when sizes differ).
import { pngBlobToLabels, resampleLabelsNearest } from '../labels.js';
import { evaluate } from '../validation.js';

export async function loadReference(annotation) {
  const r = await pngBlobToLabels(annotation.labelsBlob, { mode: 'rgb24' }); // stored annotations are always in our 24-bit encoding
  return { labels: r.labels, width: r.width, height: r.height };
}

/** Score `result` ({labels,width,height}) against ref ({labels,width,height}); the reference is resampled (nearest) to the analysis size. */
export function evaluateResult(result, ref) {
  let refLabels = ref.labels, note = '';
  if (ref.width !== result.width || ref.height !== result.height) {
    refLabels = resampleLabelsNearest(ref.labels, ref.width, ref.height, result.width, result.height);
    note = `Reference (${ref.width} × ${ref.height} px) resampled to the analysis size (${result.width} × ${result.height} px) by nearest neighbour.`;
  }
  return { metrics: evaluate(result.labels, refLabels, { width: result.width, height: result.height }), note };
}

export const refLabel = a => (a.source === 'synthetic-ground-truth' ? 'Synthetic ground truth (exact by construction)' : `Annotation #${String(a.id).slice(0, 8)}${a.annotator ? ' by ' + a.annotator : ''}`);
