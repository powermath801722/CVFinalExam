// js/ui/view-morphometry.js — #/morphometry/:imageId per-object measurements, descriptive summary and histograms with units
// (docs/ux-flows.md §9–§10). Descriptive only: objects within one image are not independent replicates.
import * as db from '../db.js';
import { describe } from '../stats.js';
import { h, fmt, cleanText, download, safeFileName, dateStamp, short8 } from './dom.js';
import { pageHeader, syntheticBadge, calibrationBadge, isSynthetic, unitNote, unitOf, actionButton, linkButton, gatedButton, emptyState } from './common.js';
import { createObjectsTable } from './objects-table.js';
import { histogram } from './charts.js';
import { presetConfig, describeConfig, DEFAULT_PRESET, P } from './presets.js';
import { runAnalysis } from './jobs.js';
import { mountPicker } from './picker.js';
import { needsInvert } from './polarity.js';

const FEATURES = (um) => [
  ['area', um ? 'areaUm2' : 'area', 'Area', um ? 'µm²' : 'px²'], ['perimeter', um ? 'perimeterUm' : 'perimeter', 'Perimeter', um ? 'µm' : 'px'],
  ['eqDiameter', um ? 'eqDiameterUm' : 'eqDiameter', 'Equivalent diameter', um ? 'µm' : 'px'], ['circularity', 'circularity', 'Circularity', 'unitless'],
  ['aspectRatio', 'aspectRatio', 'Aspect ratio', 'unitless'], ['solidity', 'solidity', 'Solidity', 'unitless'], ['eccentricity', 'eccentricity', 'Eccentricity', 'unitless'],
  ['meanIntensity', 'meanIntensity', 'Mean intensity', 'grey level 0–255'],
];

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'morphometry', root, false);
  const image = await db.getImage(route.id).catch(() => null);
  if (!image) return mountPicker(ctx, 'morphometry', root, true);
  ctx.setCurrentImage(image);
  const name = cleanText(image.name, 60), st = ctx.status, um = !!image.metadata.umPerPixel;
  const disposers = [];
  let analyses = [], source = null; // source: { label, objects, rec? }
  const feats = FEATURES(um);
  const ph = pageHeader(`Morphometry — ${image.name}`, { subtitle: 'Per-object shape and intensity measurements. Morphology describes shapes in the image, not biology.', badges: [isSynthetic(image) ? syntheticBadge() : null, calibrationBadge(image)], actions: [linkButton('Analyze', `#/analyze/${encodeURIComponent(image.id)}`)] });
  ph.h1.setAttribute('dir', 'auto');
  const table = createObjectsTable({ unit: um ? 'µm' : 'px', unitNote: unitNote(image), synthetic: isSynthetic(image), label: 'Morphometry objects table' });
  const srcSel = h('select', { class: 'select', id: 'mo-src' });
  const featSel = h('select', { class: 'select', id: 'mo-feat' }, feats.map(f => h('option', { value: f[0], text: `${f[2]} (${f[3]})` })));
  const exclId = 'mo-excl';
  const excl = h('input', { type: 'checkbox', id: exclId });
  const chartHost = h('div', { class: 'stack' }), sumHost = h('div', { class: 'stack' }), msg = h('p', { class: 'text-small', role: 'status' });
  const gate = gatedButton('Run default analysis now', { cls: 'btn', reason: () => st.blockReason(), run: runNow });
  const exportBtn = actionButton('Export CSV', () => { if (source) download(new Blob([table.csv()], { type: 'text/csv' }), `${safeFileName(image.name)}-morphometry-${dateStamp()}.csv`); });
  disposers.push(ctx.onStatus(() => gate.refresh()));

  async function loadSources() {
    analyses = (await db.listAnalyses({ imageId: image.id }).catch(() => [])).reverse();
    srcSel.replaceChildren(...(source && !source.rec ? [h('option', { value: 'unsaved', text: source.label })] : []), ...analyses.map(a => h('option', { value: a.id, text: `#${short8(a.id)} · ${fmt.date(a.created)} · ${describeConfig(a.config)} · ${a.count} objects` })));
    if (!source && analyses.length) pick(analyses[0].id);
    else if (source && source.rec) srcSel.value = source.rec.id;
  }
  function pick(id) {
    const a = analyses.find(x => x.id === id);
    if (a) { source = { label: `Analysis #${short8(a.id)}`, objects: a.objects || [], rec: a }; srcSel.value = a.id; }
    update();
  }
  srcSel.addEventListener('change', () => { if (srcSel.value === 'unsaved') return; pick(srcSel.value); });
  featSel.addEventListener('change', update); excl.addEventListener('change', update);

  async function runNow() {
    const cfg = presetConfig(DEFAULT_PRESET, { umPerPixel: image.metadata.umPerPixel || null });
    if (needsInvert(image.metadata)) cfg.invert = true;
    ctx.acknowledge();
    const out = await runAnalysis(ctx, { blob: image.blob, config: P().normalizeConfig(cfg), title: `Analyzing “${name}”`, width: image.width, height: image.height, retry: () => runNow(), imageId: image.id, imageName: image.name });
    if (out.result) {
      source = { label: 'Current run (unsaved)', objects: out.result.objects };
      st.completeJob(`Analysis complete: ${fmt.int(out.result.count)} objects measured in ${fmt.secs(Object.values(out.result.timings || {}).reduce((s, v) => s + (v || 0), 0))} s. Units: ${unitNote(image)}.`);
      await loadSources(); srcSel.value = 'unsaved'; update();
    }
  }

  function update() {
    if (!source) { chartHost.replaceChildren(emptyState({ icon: '◔', title: 'No analysis to measure', text: 'Save an analysis in Analyze, or run the default analysis here.' })); sumHost.replaceChildren(); table.setObjects([]); objSection.hidden = true; return; }
    const all = source.objects;
    const objs = excl.checked ? all.filter(o => !o.touchesBorder && !o.small) : all;
    table.setObjects(objs, um ? 'µm' : 'px', unitNote(image));
    objSection.hidden = objs.length === 0;
    const [, key, label, unit] = feats.find(f => f[0] === featSel.value);
    const vals = objs.map(o => o[key]).filter(Number.isFinite);
    const d = describe(vals);
    msg.textContent = `${source.label}: ${fmt.int(objs.length)} of ${fmt.int(all.length)} objects shown${excl.checked ? ' (border-touching and small objects excluded)' : ''}.`;
    const row = (k, v) => [h('dt', { text: k }), h('dd', { class: 'tabular', text: v })];
    sumHost.replaceChildren(h('h2', { class: 'card__title', text: `${label} (${unit}) — descriptive summary of ${fmt.int(vals.length)} objects` }),
      h('dl', { class: 'qc-list' }, ...row('Mean', fmt.f(d.mean, 3)), ...row('SD', fmt.f(d.sd, 3)), ...row('Median', fmt.f(d.median, 3)), ...row('IQR', `${fmt.f(d.q1, 3)} to ${fmt.f(d.q3, 3)}`), ...row('Min – max', `${fmt.f(d.min, 3)} to ${fmt.f(d.max, 3)}`)),
      ...(featSel.value === 'circularity' ? [h('p', { class: 'text-small', text: 'Circularity can exceed 1 for small objects and on pixel grids. That is a digitisation artefact, not “rounder than a circle”. See Learn › Morphometry.' })] : []),
      h('p', { class: 'text-caption text-secondary', text: 'These are statistics over objects within one image, shown to describe the image. They are not replicate-level statistics and must not be used for group inference (see Quantify).' }));
    chartHost.replaceChildren(histogram(vals, { feature: label, unit, title: `Distribution of ${label.toLowerCase()} — ${fmt.int(vals.length)} objects in one image`, subtitle: `Source: ${source.label}. Units: ${unitNote(image)}.` }));
  }

  const objSection = h('section', { class: 'card' }, h('div', { class: 'card__header' }, h('h2', { class: 'card__title', text: 'Objects' })), h('div', { class: 'card__body' }, table.el));
  root.append(ph.el, h('div', { class: 'stack' },
    h('section', { class: 'card' }, h('div', { class: 'card__body stack' },
      h('div', { class: 'cluster' }, h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'mo-src', text: 'Analysis' }), srcSel), h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'mo-feat', text: 'Feature for the histogram' }), featSel),
        h('span', { class: 'check' }, excl, h('label', { for: exclId, text: 'Exclude objects touching the border or flagged Small' }))),
      h('div', { class: 'cluster' }, gate.btn, exportBtn), gate.note, msg)),
    sumHost, chartHost, objSection));
  await loadSources(); update();
  return { title: `Morphometry — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Project', href: `#/project/${image.projectId}` }, { label: name }, { label: 'Morphometry' }], dispose() { disposers.forEach(f => f()); } };
}
