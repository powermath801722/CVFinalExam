// js/ui/view-validate.js — #/validate/:imageId validate an analysis against a reference mask (docs/ux-flows.md §12).
// Metrics come from js/validation.js (Dice, IoU, object F1 at IoU > 0.5, DSB AP, boundary F1, merges, splits).
// Honest framing: one image is not a validation set; synthetic references say nothing about real-data accuracy.
import * as db from '../db.js';
import { aggregate } from '../validation.js';
import { h, fmt, userText, cleanText, short8 } from './dom.js';
import { pageHeader, syntheticBadge, isSynthetic, calibrationBadge, actionButton, linkButton, gatedButton, emptyState } from './common.js';
import { dataTable } from './tables.js';
import { loadReference, evaluateResult, refLabel } from './evaluate.js';
import { loadAnalysisLabels, runAnalysis, saveResult } from './jobs.js';
import { readReferenceMask, labelsToPngBlob } from './actions.js';
import { presetConfig, describeConfig, DEFAULT_PRESET, P } from './presets.js';
import { composeThumb } from './overlay.js';
import { blobToCanvas } from './images.js';
import { mountPicker } from './picker.js';
import { needsInvert } from './polarity.js';

const METRICS = [
  ['dice', 'Dice (pixel overlap)', 3], ['iou', 'IoU (pixel overlap)', 3], ['objF1', 'Object F1 (IoU > 0.5)', 3], ['objPrecision', 'Object precision', 3], ['objRecall', 'Object recall', 3],
  ['dsb', 'DSB score (mean TP/(TP+FP+FN) over IoU 0.50–0.95)', 3], ['boundaryF1', 'Boundary F1 (2 px tolerance)', 3],
];

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'validate', root, false);
  const image = await db.getImage(route.id).catch(() => null);
  if (!image) return mountPicker(ctx, 'validate', root, true);
  ctx.setCurrentImage(image);
  const st = ctx.status, name = cleanText(image.name, 60), disposers = [];
  let anns = await db.listAnnotations(image.id).catch(() => []);
  const analyses = (await db.listAnalyses({ imageId: image.id }).catch(() => [])).filter(a => a.labelsBlob).reverse();
  let refData = null, predData = null, shown = null, baseCanvas = null;
  // Hand-off from Analyze: its current (possibly unsaved) result can be validated without saving it first.
  const hand = ctx.handoff && ctx.handoff.imageId === image.id && ctx.handoff.result ? ctx.handoff : null; ctx.handoff = null;
  const liveRec = hand && !hand.saved ? { id: 'unsaved', config: hand.config, count: hand.result.count, __live: { labels: hand.result.labels, width: hand.result.width, height: hand.result.height } } : null;
  const ph = pageHeader(`Validate — ${image.name}`, { subtitle: 'Compare an analysis with a reference mask. One image is not a validation set.', badges: [isSynthetic(image) ? syntheticBadge() : null, calibrationBadge(image)], actions: [linkButton('Analyze', `#/analyze/${encodeURIComponent(image.id)}`)] });
  ph.h1.setAttribute('dir', 'auto');
  const msg = h('p', { class: 'text-small', role: 'status' });
  const refSel = h('select', { class: 'select', id: 'val-ref' });
  const predSel = h('select', { class: 'select', id: 'val-pred' });
  const out = h('div', { class: 'stack' });
  const saveBtn = actionButton('Save this validation', () => save(), 'btn');
  saveBtn.hidden = true;
  const fileInput = h('input', { type: 'file', accept: 'image/png,.png', class: 'visually-hidden', id: 'val-file', tabindex: -1, 'aria-label': 'Import a PNG mask' });
  const importBtn = actionButton('Import a PNG mask…', () => fileInput.click());
  const gate = gatedButton('Run default analysis now', { cls: 'btn', reason: () => st.blockReason(), run: () => runNow() });
  disposers.push(ctx.onStatus(() => gate.refresh()));

  function fillSelects(selRef, selPred) {
    refSel.replaceChildren(h('option', { value: '', text: anns.length ? 'Choose a reference…' : 'No reference mask yet' }), ...anns.map(a => h('option', { value: a.id, text: refLabel(a) })));
    predSel.replaceChildren(h('option', { value: '', text: analyses.length || liveRec ? 'Choose an analysis…' : 'No saved analysis yet' }), ...(liveRec ? [h('option', { value: 'unsaved', text: `Current Analyze result (unsaved) · ${liveRec.count} objects` })] : []), ...analyses.map(a => h('option', { value: a.id, text: `#${short8(a.id)} · ${fmt.date(a.created)} · ${describeConfig(a.config)} · ${a.count} objects` })));
    if (selRef !== undefined) refSel.value = selRef || '';
    if (selPred !== undefined) predSel.value = selPred || '';
  }
  const defaultRef = anns.find(a => a.source === 'synthetic-ground-truth') || anns[anns.length - 1] || null;
  fillSelects(defaultRef && defaultRef.id, liveRec ? 'unsaved' : hand && hand.saved ? hand.saved.id : analyses[0] && analyses[0].id);

  async function ensureBase() { if (!baseCanvas) baseCanvas = await blobToCanvas(image.blob); return baseCanvas; }

  async function update() {
    saveBtn.hidden = true; shown = null;
    const ann = anns.find(a => a.id === refSel.value) || null, rec = (predSel.value === 'unsaved' ? liveRec : analyses.find(a => a.id === predSel.value)) || null;
    if (!ann || !rec) { out.replaceChildren(h('p', { class: 'text-secondary', text: !ann && !rec ? 'Choose a reference mask and an analysis to compute metrics.' : !ann ? 'Choose or import a reference mask.' : 'Choose a saved analysis, or run the default analysis.' })); return; }
    try {
      refData = await loadReference(ann);
      predData = rec.__live ? rec.__live : await loadAnalysisLabels(rec);
      const { metrics, note } = evaluateResult(predData, refData);
      shown = { metrics, ann, rec };
      await render(metrics, note, ann, rec);
      saveBtn.hidden = !!rec.__live;
      if (rec.__live) msg.textContent = 'This result is not saved. Save it from Analyze if you want to store the validation.';
      st.announce(`Metrics computed. Dice ${fmt.fixed(metrics.dice)}, object F1 ${fmt.fixed(metrics.objF1)}.`);
    } catch (e) { out.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: `Could not compute metrics: ${e && e.message ? e.message : e}` })); }
  }

  async function render(m, note, ann, rec) {
    const synth = ann.source === 'synthetic-ground-truth' || isSynthetic(image);
    const nodes = [];
    if (synth) nodes.push(h('div', { class: 'callout callout--info' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('div', { class: 'callout__body' }, h('p', null, syntheticBadge(), ' Reference and/or image are SYNTHETIC. Scores on synthetic data do not show accuracy on real microscopy.'))));
    if (note) nodes.push(h('p', { class: 'text-small', text: note }));
    if (m.empty !== 'none') nodes.push(h('p', { class: 'callout callout--warning', role: 'status', text: m.empty === 'both' ? 'Both masks are empty; overlap metrics are 1 by convention.' : m.empty === 'pred' ? 'The analysis found no objects; overlap metrics are 0.' : 'The reference mask is empty; precision and overlap metrics are not meaningful.' }));
    const rows = METRICS.map(([k, label, d]) => ({ metric: label, value: m[k] }));
    rows.push({ metric: 'Objects in analysis', value: m.countPred, int: true }, { metric: 'Objects in reference', value: m.countRef, int: true },
      { metric: 'Count error (analysis − reference)', value: m.countError, int: true, signed: true }, { metric: 'Matched objects (IoU > 0.5)', value: m.objTP, int: true },
      { metric: 'Merges (one object covers ≥ 2 reference objects)', value: m.merges, int: true }, { metric: 'Splits (one reference object split in ≥ 2)', value: m.splits, int: true });
    nodes.push(dataTable({ caption: `Metrics: analysis #${short8(rec.id)} vs ${refLabel(ann)}`, label: 'Validation metrics', columns: [
      { key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value', num: true, fmt: (v, r) => (v === null || v === undefined ? '—' : r.int ? (r.signed && v > 0 ? '+' : '') + v : fmt.fixed(v, 3)) }], rows }).el);
    nodes.push(h('p', { class: 'text-caption text-secondary', text: 'Object matching uses a strict IoU > 0.5. Metrics are measured on 8-bit analysis labels at analysis resolution. Image-level scores can be driven by a few large objects.' }));
    try {
      const base = await ensureBase();
      const c = composeThumb(base, predData.labels, predData.width, predData.height, 560);
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Analysis outlines on the image: ${m.countPred} objects`);
      nodes.push(h('figure', { class: 'chart' }, h('h3', { class: 'chart__title', text: 'Analysis outlines on the original' }), c));
    } catch { /* overlay optional */ }
    out.replaceChildren(...nodes);
  }

  async function save() {
    if (!shown || shown.rec.__live) return;
    try {
      await db.saveValidation({ imageId: image.id, projectId: image.projectId, analysisId: shown.rec.id, annotationId: shown.ann.id, metrics: shown.metrics });
      msg.textContent = 'Validation saved to the archive.'; st.announce('Validation saved.'); loadHistory();
    } catch (e) { st.failFrom(e, { verb: 'save' }); }
  }

  async function runNow() {
    const cfg = presetConfig(DEFAULT_PRESET, { umPerPixel: image.metadata.umPerPixel || null });
    if (needsInvert(image.metadata)) cfg.invert = true;
    ctx.acknowledge();
    const r = await runAnalysis(ctx, { blob: image.blob, config: P().normalizeConfig(cfg), title: `Analyzing “${name}”`, width: image.width, height: image.height, retry: () => runNow(), imageId: image.id, imageName: image.name });
    if (!r.result) { if (r.cancelled) { st.endJobSilently(); msg.textContent = 'Cancelled.'; } return; }
    try {
      const rec = await saveResult(ctx, { image, result: r.result, config: r.result.config || cfg });
      analyses.unshift(rec); fillSelects(refSel.value, rec.id);
      st.completeJob(`Analysis complete: ${r.result.count} objects.`);
      await update();
    } catch (e) { st.endJobSilently(); st.failFrom(e, { verb: 'save' }); }
  }

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files && fileInput.files[0]; fileInput.value = '';
    if (!f) return;
    try {
      const r = await readReferenceMask(f);
      const blob = await labelsToPngBlob(r.labels, r.width, r.height);
      const rec = await db.saveAnnotation({ imageId: image.id, projectId: image.projectId, labelsBlob: blob, width: r.width, height: r.height, source: 'imported', annotator: '', note: `Imported ${cleanText(f.name, 60)}${r.note ? '. ' + r.note : ''}` });
      anns = await db.listAnnotations(image.id); fillSelects(rec.id, predSel.value);
      msg.textContent = `Reference imported. ${r.note || ''}`.trim(); st.announce('Reference mask imported.');
      ctx.refreshStorage(); await update();
    } catch (e) { msg.textContent = ''; st.failFrom(e, { verb: 'import', name: f.name }); }
  });
  refSel.addEventListener('change', update); predSel.addEventListener('change', update);

  const histHost = h('div', { class: 'stack' });
  async function loadHistory() {
    const vals = await db.listValidations({ imageId: image.id }).catch(() => []);
    const projVals = await db.listValidations({ projectId: image.projectId }).catch(() => []);
    const nodes = [h('h2', { class: 'card__title', text: 'Saved validations' })];
    if (!vals.length) nodes.push(h('p', { class: 'text-secondary', text: 'None for this image yet.' }));
    else nodes.push(dataTable({ caption: 'Saved validations for this image', label: 'Saved validations', sortKey: 'created', dir: -1, columns: [
      { key: 'created', label: 'Saved', fmt: v => fmt.date(v) }, { key: 'dice', label: 'Dice', num: true, fmt: v => fmt.fixed(v, 3) }, { key: 'objF1', label: 'Object F1', num: true, fmt: v => fmt.fixed(v, 3) }, { key: 'dsb', label: 'DSB', num: true, fmt: v => fmt.fixed(v, 3) }],
      rows: vals.map(v => ({ created: v.created, dice: v.metrics.dice, objF1: v.metrics.objF1, dsb: v.metrics.dsb })) }).el);
    if (projVals.length >= 2) {
      const ag = aggregate(projVals.map(v => v.metrics));
      const f = x => (x && x.mean !== null ? `${fmt.fixed(x.mean, 3)} ± ${x.sd === null ? 'n/a' : fmt.fixed(x.sd, 3)}` : '—');
      nodes.push(h('p', { class: 'text-small', text: `Project-wide (${ag.nImages} saved validations, average over saved validations, mean ± SD; images saved more than once count more than once): Dice ${f(ag.macro.dice)}; object F1 ${f(ag.macro.objF1)}.` }));
    }
    histHost.replaceChildren(...nodes);
  }

  root.append(ph.el,
    h('div', { class: 'card stack' },
      h('div', { class: 'form-grid' }, h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'val-ref', text: 'Reference mask' }), refSel), h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'val-pred', text: 'Analysis to evaluate' }), predSel)),
      h('div', { class: 'cluster' }, importBtn, fileInput, gate.btn, saveBtn), gate.note,
      h('p', { class: 'text-caption text-secondary', text: 'Import a PNG mask. Reference masks must be PNG: a 24-bit label PNG, a grey-value PNG with one grey value per object, or a binary mask (touching objects are then merged by connected components).' }), msg),
    out, histHost);
  await update(); await loadHistory();
  return { title: `Validate — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Project', href: `#/project/${image.projectId}` }, { label: name, href: `#/analyze/${image.id}` }, { label: 'Validate' }], dispose() { disposers.forEach(f => f()); } };
}
