// js/ui/view-quant.js — #/quant/:projectId replicate-aware group comparison (docs/ux-flows.md §11, decision D8).
// Unit of analysis = biological replicate. Objects are summarised per replicate first (js/stats.js compareGroups);
// inference is REFUSED when either group has fewer than 2 biological replicates. Statistics exclude segmentation uncertainty.
import * as db from '../db.js';
import { compareGroups, replicateSummary, holm } from '../stats.js';
import { h, fmt, userText, cleanText, download, safeFileName, dateStamp, toCSV, short8 } from './dom.js';
import { pageHeader, emptyState, linkButton, actionButton, isSynthetic, syntheticBadge } from './common.js';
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
  // latest analysis per image (analyses are sorted by created ascending)
  const latest = new Map(); for (const a of analyses) if (imgById.has(a.imageId) && Array.isArray(a.objects)) latest.set(a.imageId, a);
  const used = images.filter(i => latest.has(i.id));
  const groups = [...new Set(used.map(i => String(i.metadata.group ?? '')).filter(g => !NOGROUP.has(g)))].sort();
  if (!used.length) {
    host.append(emptyState({ title: 'No analyzed images', text: 'Analyze at least one image first. Each image needs a group and a biological replicate id in its metadata.', actions: [linkButton('Go to project', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] }));
    return { title: `Quantify — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: name, href: `#/project/${project.id}` }, { label: 'Quantify' }] };
  }
  if (groups.length < 2) {
    host.append(emptyState({ title: 'At least two groups are needed', text: `Found ${groups.length} assigned group${groups.length === 1 ? '' : 's'} among ${used.length} analyzed image${used.length === 1 ? '' : 's'}. Assign a group (for example Control and Treated) in each image’s metadata.`, actions: [linkButton('Edit metadata in project', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] }));
    return { title: `Quantify — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: name, href: `#/project/${project.id}` }, { label: 'Quantify' }] };
  }
  const hasUm = i => { const o = latest.get(i.id).objects; return !o.length || Number.isFinite(o[0].areaUm2); };
  const allCal = used.every(i => i.metadata.umPerPixel > 0 && hasUm(i)), anyCal = used.some(i => i.metadata.umPerPixel > 0), um = allCal;
  const synthetic = used.some(isSynthetic);

  const fId = 'q-feat', aId = 'q-ga', bId = 'q-gb', sId = 'q-sum';
  const featSel = h('select', { class: 'select', id: fId }, FEATURES.map(f => h('option', { value: f[0], text: `${f[2]} (${um ? f[4] : f[3]})` })));
  const gaSel = h('select', { class: 'select', id: aId }, groups.map(g => h('option', { value: g, text: g })));
  const gbSel = h('select', { class: 'select', id: bId }, groups.map(g => h('option', { value: g, text: g })));
  gbSel.value = groups[1];
  const sumSel = h('select', { class: 'select', id: sId }, [h('option', { value: 'median', text: 'Median (robust)' }), h('option', { value: 'mean', text: 'Mean' })]);
  const field = (id, label, ctl) => h('div', { class: 'field' }, h('label', { class: 'field__label', for: id, text: label }), ctl);
  const out = h('div', { class: 'stack', 'aria-live': 'polite' });
  const allBtn = actionButton('Compare all features (Holm-adjusted, exploratory)', () => compareAll());
  const csvBtn = actionButton('Export replicate summaries (CSV)', () => exportCsv());
  let last = null;

  const rowsFor = key => {
    const rows = [];
    for (const img of used) {
      const m = img.metadata, a = latest.get(img.id), grp = String(m.group ?? '');
      if (NOGROUP.has(grp)) continue;
      const k = (um && FEATURES.find(f => f[0] === key)) ? FEATURES.find(f => f[0] === key)[1] : key;
      for (const o of a.objects) {
        const v = o ? o[k] : undefined; // no px fallback when µm is requested: an analysis run before calibration has no µm fields
        rows.push({ group: grp, bioReplicate: m.bioReplicate === '' || m.bioReplicate == null ? null : String(m.bioReplicate), imageId: img.id, batch: m.batch === '' ? null : m.batch, configHash: a.configHash, value: v });
      }
    }
    return rows;
  };
  const featLabel = key => { const f = FEATURES.find(x => x[0] === key); return { label: f[2], unit: um ? f[4] : f[3] }; };

  function compute(key, A, B, summary) { return compareGroups(rowsFor(key), { valueKey: 'value', groupA: A, groupB: B, summary }); }

  function render() {
    const key = featSel.value, A = gaSel.value, B = gbSel.value, summary = sumSel.value;
    if (A === B) { out.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: 'Choose two different groups to compare.' })); last = null; return; }
    const r = compute(key, A, B, summary), fl = featLabel(key);
    last = { r, key, A, B, summary };
    const nodes = [];
    nodes.push(h('p', { class: 'text-small', text: `Comparing ${fl.label} (${fl.unit}): ${A} n = ${r.nA} biological replicate${r.nA === 1 ? '' : 's'} (${fmt.int(r.cellsA)} objects) vs ${B} n = ${r.nB} biological replicate${r.nB === 1 ? '' : 's'} (${fmt.int(r.cellsB)} objects). Replicate ${summary}s are the unit of analysis; objects are shown for context only.` }));
    if (anyCal && !allCal) nodes.push(h('p', { class: 'callout callout--warning', text: 'Some images have no calibration, so all values are in pixels. Calibrate every image to compare in µm.' }));
    if (synthetic) nodes.push(h('p', { class: 'text-small' }, syntheticBadge(), ' This project includes synthetic images; results do not describe real microscopy.'));
    const refused = r.nA < 2 || r.nB < 2;
    if (refused) {
      nodes.push(h('div', { class: 'callout callout--warning', role: 'alert' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
        h('div', { class: 'callout__body' }, h('div', { class: 'callout__title', text: 'Statistical inference not available' }),
          h('p', { text: `Inference needs at least 2 biological replicates in each group (found ${r.nA} and ${r.nB}). Objects within one image are not independent replicates, so a p-value from them would be pseudoreplication. Descriptive summaries are shown below.` }),
          h('p', { class: 'text-small', text: 'Add more biological replicates, or make sure each image has a replicate id in its metadata.' }))));
    } else {
      const ci = r.diffCI ? `[${fmt.f(r.diffCI[0], 3)}, ${fmt.f(r.diffCI[1], 3)}]` : 'not computable';
      const stat = h('dl', { class: 'qc-list', 'aria-label': 'Test results' });
      const add = (k2, v) => stat.append(h('dt', { text: k2 }), h('dd', { class: 'tabular', text: v }));
      add(`Difference of replicate means (${A} − ${B}), ${fl.unit}`, Number.isFinite(r.diff) ? fmt.f(r.diff, 3) : '—');
      add('95% CI of the difference (Welch)', ci);
      add('Welch t-test', r.welch && Number.isFinite(r.welch.p) ? `t = ${fmt.f(r.welch.t, 2)}, df = ${fmt.f(r.welch.df, 1)}, ${fmt.p(r.welch.p)}` : 'not computable');
      add(`Mann–Whitney U (${r.mannWhitney ? r.mannWhitney.method : 'none'})`, r.mannWhitney && Number.isFinite(r.mannWhitney.p) ? `U = ${fmt.f(r.mannWhitney.U, 1)}, ${fmt.p(r.mannWhitney.p)}` : 'not computable');
      add('Effect size (Hedges g)', r.hedges && Number.isFinite(r.hedges.g) ? fmt.f(r.hedges.g, 2) : 'not computable');
      nodes.push(h('h3', { class: 'card__title', text: 'Results (single pre-chosen comparison)' }), stat);
    }
    for (const w of r.warnings) nodes.push(h('p', { class: 'callout callout--info text-small', text: `Note: ${w}.` }));
    const toGroup = (gname, reps) => ({ name: gname, replicates: reps.map(x => ({ id: x.replicate, value: x.value, objects: rowsFor(key).filter(y => y.group === gname && (y.bioReplicate ?? `image:${y.imageId}`) === x.replicate).map(y => y.value).filter(Number.isFinite) })) });
    nodes.push(superPlot({ groups: [toGroup(A, r.replicatesA), toGroup(B, r.replicatesB)], feature: fl.label, unit: fl.unit, summary, title: `SuperPlot: ${fl.label} (${fl.unit}) by group` }));
    nodes.push(dataTable({ caption: 'Replicate summaries', label: 'Replicate summaries', sortKey: 'group', columns: [
      { key: 'group', label: 'Group', fmt: v => userText(v, 30) }, { key: 'replicate', label: 'Biological replicate', fmt: (v, row) => h('span', null, userText(v, 30), row.imputed ? ' (imputed: image)' : '') },
      { key: 'nCells', label: 'Objects', num: true, fmt: v => fmt.int(v) }, { key: 'value', label: `${summary === 'mean' ? 'Mean' : 'Median'} (${fl.unit})`, num: true, fmt: v => fmt.f(v, 3) }],
      rows: [...r.replicatesA, ...r.replicatesB] }).el);
    out.replaceChildren(...nodes);
    ctx.status.announce(refused ? 'Inference not available: fewer than 2 biological replicates in a group.' : 'Comparison updated.');
  }

  function compareAll() {
    const A = gaSel.value, B = gbSel.value, summary = sumSel.value;
    if (A === B) return;
    const res = FEATURES.map(f => ({ f, r: compute(f[0], A, B, summary) }));
    if (res.some(x => x.r.nA < 2 || x.r.nB < 2)) { out.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: 'Inference is not available: each group needs at least 2 biological replicates.' })); return; }
    const adj = holm(res.map(x => (x.r.welch ? x.r.welch.p : NaN)));
    const rows = res.map((x, i) => ({ feature: x.f[2], unit: um ? x.f[4] : x.f[3], diff: x.r.diff, g: x.r.hedges ? x.r.hedges.g : NaN, p: x.r.welch ? x.r.welch.p : NaN, padj: adj[i] }));
    out.replaceChildren(
      h('p', { class: 'callout callout--info', text: 'Exploratory: eight features were compared, so p-values are Holm-adjusted across features. Treat these as hypothesis-generating, not confirmatory.' }),
      dataTable({ caption: `All features: ${A} vs ${B} (Welch, Holm-adjusted)`, label: 'All features', sortKey: 'padj', columns: [
        { key: 'feature', label: 'Feature' }, { key: 'unit', label: 'Unit' }, { key: 'diff', label: `Difference (${A} − ${B})`, num: true, fmt: v => fmt.f(v, 3) },
        { key: 'g', label: 'Hedges g', num: true, fmt: v => fmt.f(v, 2) }, { key: 'p', label: 'Welch p (unadjusted)', num: true, fmt: v => fmt.pval(v) }, { key: 'padj', label: 'Holm-adjusted p', num: true, fmt: v => fmt.pval(v) }], rows }).el);
    ctx.status.announce('Comparison of all features computed, Holm-adjusted.');
  }

  function exportCsv() {
    if (!last) return;
    const { r, key } = last, fl = featLabel(key);
    const rows = [...r.replicatesA, ...r.replicatesB].map(x => [x.group, x.replicate, x.imputed ? 'yes' : 'no', x.nCells, x.value, fl.label, fl.unit, project.name, short8(latest.size ? [...latest.values()][0].configHash : '')]);
    download(new Blob([toCSV(['group', 'bio_replicate', 'replicate_imputed_from_image', 'n_objects', 'replicate_summary', 'feature', 'unit', 'project', 'config_hash8'], rows)], { type: 'text/csv' }), `${safeFileName(project.name)}-replicates-${dateStamp()}.csv`);
  }

  for (const s of [featSel, gaSel, gbSel, sumSel]) s.addEventListener('change', render);
  host.append(
    h('div', { class: 'card stack' }, h('div', { class: 'form-grid' }, field(fId, 'Feature', featSel), field(aId, 'Group A', gaSel), field(bId, 'Group B', gbSel), field(sId, 'Replicate summary', sumSel)),
      h('div', { class: 'cluster' }, allBtn, csvBtn)),
    h('p', { class: 'text-caption text-secondary', text: `Using the latest analysis of each of ${used.length} image${used.length === 1 ? '' : 's'}${used.length < images.length ? ` (${images.length - used.length} not analyzed yet)` : ''}. Statistics exclude segmentation uncertainty. Research and education only.` }),
    out);
  render();
  return { title: `Quantify — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: name, href: `#/project/${project.id}` }, { label: 'Quantify' }] };
}
