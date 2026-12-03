// js/ui/view-qc.js — #/qc/:projectId image-quality metrics for every image of a project. Wording: "possible issue", never a verdict.
// Focus is not judged in absolute terms (K1): Laplacian variance is ranked within the project and flagged only by the
// project-relative rule median − 3·MAD (needs ≥ 5 images).
import * as db from '../db.js';
import { median, mad } from '../stats.js';
import { h, fmt, userText, cleanText, short8 } from './dom.js';
import { pageHeader, actionButton, linkButton, gatedButton, emptyState, isSynthetic, syntheticBadge } from './common.js';
import { dataTable } from './tables.js';
import { qcWarnings } from './qc-panel.js';
import { presetConfig, DEFAULT_PRESET, P } from './presets.js';
import { mountPicker } from './picker.js';
import { needsInvert } from './polarity.js';

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'qc', root, false);
  const project = await db.getProject(route.id).catch(() => null);
  if (!project) return mountPicker(ctx, 'qc', root, true);
  ctx.setCurrentProject(project.id);
  const st = ctx.status, name = cleanText(project.name, 60), disposers = [];
  const images = await db.listImages(project.id);
  const analyses = await db.listAnalyses({ projectId: project.id });
  const qcOf = new Map(); // imageId -> { qc, source }
  for (const a of analyses) if (a.qc && typeof a.qc === 'object') qcOf.set(a.imageId, { qc: a.qc, source: `analysis #${short8(a.id)}` }); // later analyses overwrite earlier ones (sorted by created)
  for (const [id, v] of ctx.qcCache) if (!qcOf.has(id) || v.fresh) qcOf.set(id, v);
  const ph = pageHeader(`Quality — ${project.name}`, { subtitle: 'Image-quality metrics measured on the unprocessed analysis channel (8-bit). Flags are possible issues from heuristics, not verdicts.', actions: [linkButton('Project', `#/project/${encodeURIComponent(project.id)}`)] });
  ph.h1.setAttribute('dir', 'auto');
  const msg = h('p', { class: 'text-small', role: 'status' });
  const host = h('div', { class: 'stack' });
  const gate = gatedButton('Measure quality of all images', { reason: () => (images.length ? st.blockReason() : 'This project has no images.'), run: measureAll });
  disposers.push(ctx.onStatus(() => gate.refresh()));

  async function measureAll() {
    ctx.acknowledge();
    let i = 0;
    st.startJob({ title: `Checking image quality (${images.length} images)`, config: { background: { method: 'none' }, denoise: { method: 'none' }, clahe: { enabled: false } } });
    for (const img of images) {
      i++; msg.textContent = `Measuring ${i} of ${images.length}…`;
      try {
        const cfg = presetConfig(DEFAULT_PRESET, { umPerPixel: img.metadata.umPerPixel || null });
        if (needsInvert(img.metadata)) cfg.invert = true;
        ctx.vc.timeoutMs = 60000;
        const qc = await ctx.vc.qc(img.blob, P().normalizeConfig(cfg));
        const v = { qc, source: 'measured now', fresh: true };
        qcOf.set(img.id, v); ctx.qcCache.set(img.id, v);
        st.progress({ stage: 'qc', pct: (i / images.length) * 100 });
        render();
      } catch (e) { if (e && (e.reason === 'cancel' || e.reason === 'restart')) { st.endJobSilently(); msg.textContent = 'Cancelled.'; return; } st.failFrom(e, { stage: 'qc', width: img.width, height: img.height, name: img.name }); return; }
    }
    st.completeJob(`Quality metrics measured for ${images.length} images.`);
    msg.textContent = `Measured ${images.length} images.`;
  }

  function render() {
    if (!images.length) { host.replaceChildren(emptyState({ title: 'No images in this project', text: 'Import images first.', actions: [linkButton('Go to project', `#/project/${encodeURIComponent(project.id)}`, 'btn btn--primary')] })); return; }
    const have = images.filter(i => qcOf.has(i.id));
    const laps = have.map(i => qcOf.get(i.id).qc.laplacianVar).filter(Number.isFinite);
    const med = median(laps), m = mad(laps);
    const ranked = [...have].sort((a, b) => qcOf.get(b.id).qc.laplacianVar - qcOf.get(a.id).qc.laplacianVar);
    const rank = new Map(ranked.map((i, k) => [i.id, k + 1]));
    const canRule = laps.length >= 5;
    const rows = images.map(i => {
      const v = qcOf.get(i.id), q = v && v.qc;
      return { id: i.id, name: i.name, img: i, lap: q ? q.laplacianVar : null, rank: q ? rank.get(i.id) : null, noise: q ? q.noiseSigma : null, sat: q ? q.pctSaturated : null, zero: q ? q.pctZero : null, dr: q ? q.dynamicRange : null, nu: q ? (q.nonUniformity ?? null) : null,
        issues: q ? (q.warnings || []).length : null, outlier: q && canRule && Number.isFinite(q.laplacianVar) ? q.laplacianVar < med - 3 * m : null, src: v ? v.source : null };
    });
    const table = dataTable({
      caption: `Quality metrics (${have.length} of ${images.length} images measured)`, label: 'Quality metrics', sortKey: 'name',
      columns: [
        { key: 'name', label: 'Image', fmt: (v, r) => h('span', null, userText(v, 40), isSynthetic(r.img) ? [' ', syntheticBadge()] : null) },
        { key: 'lap', label: 'Laplacian variance (relative)', num: true, fmt: v => fmt.f(v, 1), title: 'Focus measure (Laplacian variance). Higher usually means sharper, but it depends on image content. Compare only within this project.' },
        { key: 'rank', label: `Focus rank (1 = sharpest of ${have.length})`, num: true, fmt: v => (v === null ? '—' : String(v)) },
        { key: 'outlier', label: 'Focus vs project', fmt: v => (v === null ? (canRule ? '—' : 'needs ≥ 5 images') : v ? 'Possible issue: unusually low focus for this project (more than 3 MAD below the median)' : 'Within project range'), sort: r => (r.outlier === null ? null : r.outlier ? 1 : 0) },
        { key: 'noise', label: 'Noise σ (grey levels)', num: true, fmt: v => fmt.f(v, 2) },
        { key: 'sat', label: 'Saturated (% pixels at 255)', num: true, fmt: v => fmt.f(v, 2) }, { key: 'zero', label: 'At zero (% pixels at 0)', num: true, fmt: v => fmt.f(v, 2) },
        { key: 'dr', label: 'Dynamic range used (fraction)', num: true, fmt: v => fmt.fixed(v, 3) }, { key: 'nu', label: 'Object-contrast non-uniformity (0–1)', num: true, fmt: v => (v === null ? '— (not enough objects)' : fmt.fixed(v, 3)), title: 'Null means there were not enough objects to estimate it.' },
        { key: 'issues', label: 'Possible issues (count)', num: true, fmt: v => (v === null ? '—' : String(v)) },
      ], rows,
    });
    const details = have.map(i => h('details', { class: 'disclosure' }, h('summary', null, userText(i.name, 50), ` — ${(qcOf.get(i.id).qc.warnings || []).length} possible issue(s)`), h('div', { class: 'disclosure__body' }, qcWarnings(qcOf.get(i.id).qc), h('p', { class: 'text-caption text-secondary', text: `Source: ${qcOf.get(i.id).source}.` }))));
    host.replaceChildren(
      h('p', { class: 'text-small', text: `Focus (Laplacian variance) depends on image content, so no absolute "blurry" threshold is applied. It is ranked within the project${canRule ? `; project median ${fmt.f(med, 1)}, MAD ${fmt.f(m, 1)}.` : '; the outlier rule needs at least 5 measured images.'} Known issue K1: single-image blur detection is unreliable.` }),
      table.el, h('h2', { class: 'card__title', text: 'Possible issues per image' }), ...details);
  }
  root.append(ph.el, h('div', { class: 'cluster' }, gate.btn, msg), gate.note, host);
  render();
  return { title: `Quality — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: name, href: `#/project/${project.id}` }, { label: 'Quality' }], dispose() { disposers.forEach(f => f()); } };
}
