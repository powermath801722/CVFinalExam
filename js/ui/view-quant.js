// js/ui/view-quant.js — #/quant/:projectId replicate-aware group comparison (docs/ux-flows.md §11, decision D8).
// Unit of analysis = biological replicate. Objects are summarised per replicate first (js/stats.js compareGroups);
// inference is REFUSED when either group has fewer than 2 biological replicates. Statistics exclude segmentation uncertainty.
import * as db from '../db.js';
import { compareGroups, replicateSummary, holm } from '../stats.js';
import { h, fmt, userText, cleanText, download, safeFileName, dateStamp, toCSV, short8, copyText, uid } from './dom.js';
import { pageHeader, emptyState, linkButton, actionButton, gatedButton, isSynthetic, syntheticBadge } from './common.js';
import { dataTable } from './tables.js';
import { superPlot } from './charts.js';
import { mountPicker } from './picker.js';

const FEATURES = [
  ['area', 'areaUm2', 'Area', 'px²', 'µm²'], ['perimeter', 'perimeterUm', 'Perimeter', 'px', 'µm'], ['eqDiameter', 'eqDiameterUm', 'Equivalent diameter', 'px', 'µm'],
  ['circularity', 'circularity', 'Circularity', 'unitless', 'unitless'], ['aspectRatio', 'aspectRatio', 'Aspect ratio', 'unitless', 'unitless'],
  ['solidity', 'solidity', 'Solidity', 'unitless', 'unitless'], ['eccentricity', 'eccentricity', 'Eccentricity', 'unitless', 'unitless'],
  ['meanIntensity', 'meanIntensity', 'Mean intensity', 'grey level 0–255', 'grey level 0–255'],
];
const NOGROUP = new Set(['', 'unassigned']);

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'quant', root, false);
  const project = await db.getProject(route.id).catch(() => null);
  if (!project) return mountPicker(ctx, 'quant', root, true);
  ctx.setCurrentProject(project.id);
  const name = cleanText(project.name, 60);
  const images = await db.listImages(project.id);
  const analyses = await db.listAnalyses({ projectId: project.id });
  const ph = pageHeader(`Quantify — ${project.name}`, { subtitle: 'Group comparison with the biological replicate as the unit of analysis. Objects are not cells, and statistics exclude segmentation uncertainty.', actions: [linkButton('Project', `#/project/${encodeURIComponent(project.id)}`)] });
  ph.h1.setAttribute('dir', 'auto');
  const host = h('div', { class: 'stack' });
  root.append(ph.el, host);

  const imgById = new Map(images.map(i => [i.id, i]));
  // Analysis set: latest saved analysis per image (default) or, optionally, only analyses made with one configuration.
  const analysed = analyses.filter(a => imgById.has(a.imageId) && Array.isArray(a.objects));
  const cfgHashes = [...new Set(analysed.map(a => a.configHash))];
  let setChoice = 'latest', latest = new Map();
  const buildLatest = () => { latest = new Map(); for (const a of analysed) if (setChoice === 'latest' || a.configHash === setChoice) latest.set(a.imageId, a); };
  buildLatest();
  const crumbs = [{ label: 'Projects', href: '#/' }, { label: name, href: `#/project/${project.id}` }, { label: 'Quantify' }];
  if (!latest.size) {
    host.append(emptyState({ title: 'No saved analyses in this project yet', text: 'Analyze and save images first. Each image needs a group and a biological replicate id in its metadata.', actions: [linkButton('Go to project', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] }));
    return { title: `Quantify — ${name}`, crumbs };
  }
  const groupsAll = [...new Set(images.filter(i => latest.has(i.id)).map(i => String(i.metadata.group ?? '')).filter(g => !NOGROUP.has(g)))].sort();
  if (!groupsAll.length) {
    host.append(emptyState({ title: 'No groups assigned', text: 'Assign a group to each image in the project metadata to compare groups.', actions: [linkButton('Edit metadata', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] }));
    return { title: `Quantify — ${name}`, crumbs };
  }
  if (groupsAll.length < 2) {
    host.append(emptyState({ title: 'At least two groups are needed', text: `Only one group (“${cleanText(groupsAll[0], 40)}”) found. Assign at least two groups to compare.`, actions: [linkButton('Edit metadata', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] }));
    return { title: `Quantify — ${name}`, crumbs };
  }
  const usedNow = () => images.filter(i => latest.has(i.id));
  const hasUm = i => { const o = latest.get(i.id).objects; return !o.length || Number.isFinite(o[0].areaUm2); };
  const calState = () => { const u = usedNow(); return { all: u.every(i => i.metadata.umPerPixel > 0 && hasUm(i)), any: u.some(i => i.metadata.umPerPixel > 0), synthetic: u.some(isSynthetic) }; };
  let um = calState().all;

  const fId = uid('q-feat'), aId = uid('q-ga'), bId = uid('q-gb'), sId = uid('q-sum');
  const featSel = h('select', { class: 'select', id: fId });
  const fillFeat = () => { const keep = featSel.value; featSel.replaceChildren(...FEATURES.map(f => h('option', { value: f[0], text: `${f[2]} (${um ? f[4] : f[3]})` }))); if (keep) featSel.value = keep; };
  fillFeat();
  const gaSel = h('select', { class: 'select', id: aId }, groupsAll.map(g => h('option', { value: g, text: g })));
  const gbSel = h('select', { class: 'select', id: bId }, groupsAll.map(g => h('option', { value: g, text: g })));
  gbSel.value = groupsAll[1];
  const sumSel = h('select', { class: 'select', id: sId }, [h('option', { value: 'median', text: 'Median per replicate (default)' }), h('option', { value: 'mean', text: 'Mean per replicate' })]);
  const field = (id, label, ctl) => h('div', { class: 'field' }, h('label', { class: 'field__label', for: id, text: label }), ctl);
  const setName = uid('q-set');
  const setRadios = h('fieldset', { class: 'field' }, h('legend', { class: 'field__label', text: 'Analysis set' }),
    h('div', { class: 'cluster' }, [['latest', 'Latest saved analysis per image'], ...cfgHashes.map(c => [c, `Analyses with config ${short8(c)}`])].map(([v, label]) => {
      const id = uid('q-set-r');
      return h('span', { class: 'check' }, h('input', { type: 'radio', name: setName, id, value: v, checked: v === 'latest', on: { change: ev => { setChoice = ev.target.value; buildLatest(); um = calState().all; fillFeat(); renderOverview(); out.replaceChildren(); last = null; csvBtn.disabled = true; } } }), h('label', { for: id, text: label }));
    })));
  if (cfgHashes.length < 2) setRadios.hidden = true;

  const overview = h('div', { class: 'stack' });
  const out = h('div', { class: 'stack', 'aria-live': 'polite' });
  let last = null;

  const rowsFor = key => {
    const rows = [];
    for (const img of usedNow()) {
      const m = img.metadata, a = latest.get(img.id), grp = String(m.group ?? '');
      if (NOGROUP.has(grp)) continue;
      const f = FEATURES.find(x => x[0] === key), k = um ? f[1] : key;
      for (const o of a.objects) rows.push({ group: grp, bioReplicate: m.bioReplicate === '' || m.bioReplicate == null ? null : String(m.bioReplicate), imageId: img.id, batch: m.batch === '' || m.batch == null ? null : String(m.batch), configHash: a.configHash, value: o ? o[k] : undefined });
    }
    return rows;
  };
  const featLabel = key => { const f = FEATURES.find(x => x[0] === key); return { label: f[2], unit: um ? f[4] : f[3] }; };
  const compute = (key, A, B, summary) => compareGroups(rowsFor(key), { valueKey: 'value', groupA: A, groupB: B, summary });
  const sumWord = () => (sumSel.value === 'mean' ? 'mean' : 'median');
  const repKey = (g, r, imageId) => `${g}\u0000${r ?? `image:${imageId}`}`;

  // ---- confounding checklist (docs/11); the configuration box is locked when the app verified a single configHash.
  const CHECKS = ['All groups were imaged with identical settings', 'Replicates are independent', 'Groups are balanced across batches', 'The analysis configuration was identical for all images', 'Analysis was blinded'];
  const checkEls = CHECKS.map(label => { const id = uid('q-chk'); return { label, id, el: h('input', { type: 'checkbox', id }) }; });
  const checklist = h('fieldset', { class: 'card stack stack--sm' }, h('legend', { class: 'card__title', text: 'Confounding checklist' }),
    h('p', { class: 'text-small text-secondary', text: 'Unchecked items do not block the comparison; they are listed as “Not confirmed” in the exported summary.' }),
    ...checkEls.map(c => h('span', { class: 'check' }, c.el, h('label', { for: c.id, text: c.label }))));
  const cfgBanner = h('p', { class: 'callout callout--warning', role: 'status', hidden: true, text: 'Mixed configurations: images were analysed with more than one configuration, so results are not comparable. Choose one analysis set above.' });
  const syncConfigCheck = () => {
    const hashes = new Set(usedNow().filter(i => !NOGROUP.has(String(i.metadata.group ?? ''))).map(i => latest.get(i.id).configHash));
    const single = hashes.size === 1, el = checkEls[3].el;
    el.checked = single || el.checked; el.disabled = single; cfgBanner.hidden = single;
  };
  const notConfirmed = () => checkEls.filter(c => !c.el.checked).map(c => c.label);

  function renderOverview() {
    const cal = calState();
    const key = featSel.value, A = gaSel.value, B = gbSel.value, summary = sumSel.value, fl = featLabel(key);
    syncConfigCheck();
    const nodes = [];
    if (cal.any && !cal.all) nodes.push(h('p', { class: 'callout callout--warning', text: 'Some images have no calibration, so all values are in pixels. Calibrate every image to compare in µm.' }));
    if (cal.synthetic) nodes.push(h('p', { class: 'text-small' }, syntheticBadge(), ' This project includes synthetic images; results do not describe real microscopy.'));
    nodes.push(h('h2', { class: 'card__title', text: 'Data overview' }));
    if (A === B) { nodes.push(h('p', { class: 'callout callout--warning', role: 'alert', text: 'Choose two different groups to compare.' })); overview.replaceChildren(...nodes); compareGate.refresh(); return; }
    const r = compute(key, A, B, summary), rows = rowsFor(key);
    nodes.push(h('p', { class: 'text-small', text: `${A}: n = ${r.nA} biological replicate${r.nA === 1 ? '' : 's'} (${fmt.int(r.cellsA)} objects)` }), h('p', { class: 'text-small', text: `${B}: n = ${r.nB} biological replicate${r.nB === 1 ? '' : 's'} (${fmt.int(r.cellsB)} objects)` }));
    const meta = new Map();
    for (const row of rows) { const k = repKey(row.group, row.bioReplicate, row.imageId); if (!meta.has(k)) meta.set(k, { imgs: new Set(), batches: new Set() }); meta.get(k).imgs.add(row.imageId); if (row.batch) meta.get(k).batches.add(row.batch); }
    const tRows = [...r.replicatesA, ...r.replicatesB].map(x => { const m = meta.get(`${x.group}\u0000${x.replicate}`) || { imgs: new Set(), batches: new Set() }; return { group: x.group, replicate: x.replicate, imputed: x.imputed, nCells: x.nCells, value: x.value, images: m.imgs.size, batch: [...m.batches].join(', ') }; });
    nodes.push(dataTable({ caption: 'Each row is one biological replicate; objects are pooled within it.', label: 'Replicate table', sortKey: 'group', columns: [
      { key: 'group', label: 'Group', fmt: v => userText(v, 30) }, { key: 'replicate', label: 'Biological replicate', fmt: (v, row) => h('span', null, userText(v, 30), row.imputed ? ' (imputed: image)' : '') },
      { key: 'nCells', label: 'Objects', num: true, fmt: v => fmt.int(v) }, { key: 'value', label: `${summary === 'mean' ? 'Mean' : 'Median'} ${fl.label.toLowerCase()} (${fl.unit})`, num: true, fmt: v => fmt.f(v, 3) },
      { key: 'images', label: 'Images', num: true, fmt: v => fmt.int(v) }, { key: 'batch', label: 'Batch', fmt: v => userText(v, 30) }], rows: tRows }).el);
    const toGroup = (gname, reps) => ({ name: gname, replicates: reps.map(x => ({ id: x.replicate, value: x.value, objects: rows.filter(y => y.group === gname && (y.bioReplicate ?? `image:${y.imageId}`) === x.replicate).map(y => y.value).filter(Number.isFinite) })) });
    nodes.push(superPlot({ groups: [toGroup(A, r.replicatesA), toGroup(B, r.replicatesB)], feature: fl.label, unit: fl.unit, summary, title: `SuperPlot: ${fl.label} (${fl.unit}) by group` }));
    const blocked = blockReason(r, A, B);
    if (blocked) nodes.push(h('div', { class: 'callout callout--warning', role: 'status' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('div', { class: 'callout__body' }, h('div', { class: 'callout__title', text: 'Group comparison not available' }), h('p', { text: blocked }), h('a', { href: '#/learn/statistics', text: 'Learn about replicates' }))));
    else if (Math.min(r.nA, r.nB) === 2) nodes.push(h('p', { class: 'callout callout--info', text: `With n = 2 replicates per group, statistical power is very low. Report the effect size and CI; treat p-values as exploratory.` }));
    nodes.push(checklist, cfgBanner);
    syncConfigCheck();
    overview.replaceChildren(...nodes);
    compareGate.refresh();
  }
  function blockReason(r, A, B) {
    if (A === B) return 'Choose two different groups to compare.';
    const bad = r.nA < 2 ? [A, r.nA] : r.nB < 2 ? [B, r.nB] : null;
    return bad ? `Group comparison needs at least 2 biological replicates per group. “${cleanText(bad[0], 40)}” has ${bad[1]}. Objects from one replicate are not independent samples (pseudoreplication).` : '';
  }

  const compareGate = gatedButton('Compare groups', { reason: () => (gaSel.value === gbSel.value ? 'Choose two different groups to compare.' : blockReason(compute(featSel.value, gaSel.value, gbSel.value, sumSel.value), gaSel.value, gbSel.value)), run: () => compareNow() });
  const allBtn = actionButton('Compare all features (Holm-adjusted, exploratory)', () => compareAll());
  const csvBtn = actionButton('Export CSV', () => exportCsv()); csvBtn.disabled = true;
  const copyBtn = actionButton('Copy summary', async () => { if (last) { const ok = await copyText(summaryText()); ctx.status.announce(ok ? 'Summary copied.' : 'Could not copy.'); } });
  copyBtn.disabled = true;

  // Difference of the GROUP MEANS of the per-replicate summaries (stats.js compareGroups); the Welch CI is for this quantity.
  const diffLabel = (summary, A, B) => `Difference of group means of replicate ${summary === 'mean' ? 'means' : 'medians'} (${A} − ${B})`;
  // Smallest two-sided exact Mann–Whitney p for these n: 2 / C(n1+n2, n1). Returns null when it can reach 0.05.
  function mwFloor(n1, n2) {
    let c = 1; const k = Math.min(n1, n2), N = n1 + n2;
    for (let i = 1; i <= k; i++) c = c * (N - k + i) / i;
    c = Math.round(c);
    const p = 2 / c;
    return p > 0.05 ? { p, text: `With ${n1} vs ${n2} replicates the smallest possible exact Mann–Whitney p is ${Number(p.toPrecision(2))} (2/C(${N},${n1}) = 2/${c}), so it cannot reach 0.05.` } : null;
  }

  function summaryText() {
    const { r, key, A, B, summary } = last, fl = featLabel(key), sw = summary === 'mean' ? 'means' : 'medians';
    const lines = [`Project: ${project.name}`, `Feature: ${fl.label} (${fl.unit}); replicate ${sw}`, `${A}: n = ${r.nA} biological replicates (${r.cellsA} objects)`, `${B}: n = ${r.nB} biological replicates (${r.cellsB} objects)`,
      `${diffLabel(summary, A, B)}: ${fmt.f(r.diff, 3)} ${fl.unit}${r.diffCI ? ` [95% CI ${fmt.f(r.diffCI[0], 3)}, ${fmt.f(r.diffCI[1], 3)}]` : ''}`];
    if (r.hedges && Number.isFinite(r.hedges.g)) lines.push(`Hedges g = ${fmt.f(r.hedges.g, 2)}`);
    if (r.welch && Number.isFinite(r.welch.p)) lines.push(`Welch t-test: t = ${fmt.f(r.welch.t, 2)}, df = ${fmt.f(r.welch.df, 1)}, ${fmt.p(r.welch.p)}`);
    if (r.mannWhitney && Number.isFinite(r.mannWhitney.p)) lines.push(`Mann–Whitney U = ${fmt.f(r.mannWhitney.U, 1)}, ${fmt.p(r.mannWhitney.p)}`);
    const fl2 = mwFloor(r.nA, r.nB); if (fl2) lines.push(fl2.text);
    lines.push('These intervals do not include segmentation uncertainty. Exploratory.');
    const nc = notConfirmed(); if (nc.length) lines.push(`Not confirmed: ${nc.join('; ')}`);
    return lines.join('\n');
  }

  function compareNow() {
    const key = featSel.value, A = gaSel.value, B = gbSel.value, summary = sumSel.value;
    const r = compute(key, A, B, summary), fl = featLabel(key), sw = summary === 'mean' ? 'means' : 'medians';
    last = { r, key, A, B, summary };
    const stat = h('dl', { class: 'qc-list', 'aria-label': 'Test results' });
    const add = (k2, v) => stat.append(h('dt', { text: k2 }), h('dd', { class: 'tabular', text: v }));
    const ci = r.diffCI ? ` [95% CI ${fmt.f(r.diffCI[0], 3)}, ${fmt.f(r.diffCI[1], 3)}]` : ' (CI not computable)';
    add(`${diffLabel(summary, A, B)}, ${fl.unit}`, `${Number.isFinite(r.diff) ? fmt.f(r.diff, 3) : '—'}${ci}`);
    add('Effect size: Hedges g', r.hedges && Number.isFinite(r.hedges.g) ? fmt.f(r.hedges.g, 2) : 'not computable');
    add('Welch t-test', r.welch && Number.isFinite(r.welch.p) ? `t = ${fmt.f(r.welch.t, 2)}, df = ${fmt.f(r.welch.df, 1)}, ${fmt.p(r.welch.p)}` : 'not computable');
    add(`Mann–Whitney U (${r.mannWhitney ? r.mannWhitney.method : 'none'})`, r.mannWhitney && Number.isFinite(r.mannWhitney.p) ? `U = ${fmt.f(r.mannWhitney.U, 1)}, ${fmt.p(r.mannWhitney.p)}` : 'not computable');
    const nodes = [h('h2', { class: 'card__title', text: 'Exploratory comparison — choose your feature and groups before looking at results' }), stat,
      h('p', { class: 'text-small', text: `n = ${r.nA} vs ${r.nB} biological replicates (${fmt.int(r.cellsA)} vs ${fmt.int(r.cellsB)} objects)` })];
    const floor = mwFloor(r.nA, r.nB); if (floor) nodes.push(h('p', { class: 'callout callout--info text-small', text: floor.text }));
    for (const w of r.warnings) nodes.push(h('p', { class: 'callout callout--info text-small', text: `Note: ${w}.` }));
    nodes.push(h('p', { class: 'text-small text-secondary', text: 'These intervals do not include segmentation uncertainty.' }));
    const nc = notConfirmed(); if (nc.length) nodes.push(h('p', { class: 'text-small', text: `Not confirmed in the checklist: ${nc.join('; ')}.` }));
    out.replaceChildren(...nodes);
    csvBtn.disabled = false; copyBtn.disabled = false;
    ctx.status.announce('Comparison computed.');
  }

  function compareAll() {
    const A = gaSel.value, B = gbSel.value, summary = sumSel.value;
    if (A === B) { out.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: 'Choose two different groups to compare.' })); return; }
    const res = FEATURES.map(f => ({ f, r: compute(f[0], A, B, summary) }));
    const why = blockReason(res[0].r, A, B);
    if (why) { out.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: why }), h('a', { href: '#/learn/statistics', text: 'Learn about replicates' })); return; }
    const adj = holm(res.map(x => (x.r.welch ? x.r.welch.p : NaN)));
    const rows = res.map((x, i) => ({ feature: x.f[2], unit: um ? x.f[4] : x.f[3], diff: x.r.diff, lo: x.r.diffCI ? x.r.diffCI[0] : NaN, hi: x.r.diffCI ? x.r.diffCI[1] : NaN, g: x.r.hedges ? x.r.hedges.g : NaN, p: x.r.welch ? x.r.welch.p : NaN, padj: adj[i] }));
    const warns = [...new Set(res.flatMap(x => x.r.warnings))];
    const nc = notConfirmed();
    out.replaceChildren(
      h('p', { class: 'callout callout--info', text: `Exploratory: p-values adjusted by Holm–Bonferroni across ${FEATURES.length} tests. Treat these as hypothesis-generating, not confirmatory.` }),
      dataTable({ caption: `All features: ${A} vs ${B} (Welch, Holm-adjusted)`, label: 'All features', sortKey: 'padj', columns: [
        { key: 'feature', label: 'Feature' }, { key: 'unit', label: 'Unit' }, { key: 'diff', label: diffLabel(summary, A, B), num: true, fmt: v => fmt.f(v, 3) }, { key: 'lo', label: '95% CI lower', num: true, fmt: v => fmt.f(v, 3) }, { key: 'hi', label: '95% CI upper', num: true, fmt: v => fmt.f(v, 3) },
        { key: 'g', label: 'Hedges g', num: true, fmt: v => fmt.f(v, 2) }, { key: 'p', label: 'Welch p (unadjusted)', num: true, fmt: v => fmt.pval(v) }, { key: 'padj', label: 'Holm-adjusted p', num: true, fmt: v => fmt.pval(v) }], rows }).el,
      ...(mwFloor(res[0].r.nA, res[0].r.nB) ? [h('p', { class: 'callout callout--info text-small', text: mwFloor(res[0].r.nA, res[0].r.nB).text })] : []),
      ...warns.map(w => h('p', { class: 'callout callout--info text-small', text: `Note: ${w}.` })),
      h('p', { class: 'text-small text-secondary', text: 'These intervals do not include segmentation uncertainty.' }),
      ...(nc.length ? [h('p', { class: 'text-small', text: `Not confirmed in the checklist: ${nc.join('; ')}.` })] : []));
    ctx.status.announce('Comparison of all features computed, Holm-adjusted.');
  }

  function exportCsv() {
    if (!last) return;
    const { r, key } = last, fl = featLabel(key), nc = notConfirmed().join('; ');
    const rows = [...r.replicatesA, ...r.replicatesB].map(x => [x.group, x.replicate, x.imputed ? 'yes' : 'no', x.nCells, x.value, fl.label, fl.unit, project.name, nc]);
    download(new Blob([toCSV(['group', 'bio_replicate', 'replicate_imputed_from_image', 'n_objects', 'replicate_summary', 'feature', 'unit', 'project', 'not_confirmed'], rows)], { type: 'text/csv' }), `${safeFileName(project.name)}-replicates-${dateStamp()}.csv`);
  }

  const invalidate = () => { out.replaceChildren(); last = null; csvBtn.disabled = true; copyBtn.disabled = true; renderOverview(); };
  for (const sel of [featSel, gaSel, gbSel, sumSel]) sel.addEventListener('change', invalidate);
  const used0 = usedNow();
  host.append(
    h('div', { class: 'card stack' }, h('div', { class: 'form-grid' }, field(fId, 'Feature', featSel), field(aId, 'Group A', gaSel), field(bId, 'Group B', gbSel), field(sId, 'Replicate summary', sumSel)), setRadios,
      h('div', { class: 'cluster' }, compareGate.btn, allBtn, csvBtn, copyBtn), compareGate.note),
    h('p', { class: 'text-caption text-secondary', text: `Using ${used0.length} analysed image${used0.length === 1 ? '' : 's'}${used0.length < images.length ? ` (${images.length - used0.length} not analysed or outside this analysis set)` : ''}. Statistics exclude segmentation uncertainty. Research and education only.` }),
    overview, out);
  renderOverview();
  return { title: `Quantify — ${name}`, crumbs };
}
