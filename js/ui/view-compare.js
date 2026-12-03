// js/ui/view-compare.js — #/compare/:imageId: run all 10 pipelines on one image, side-by-side overlays + metrics (docs/ux-flows.md §6.4).
import * as db from '../db.js';
import { h, fmt, userText, cleanText } from './dom.js';
import { pageHeader, syntheticBadge, calibrationBadge, isSynthetic, unitNote, actionButton, linkButton, gatedButton, emptyState } from './common.js';
import { blobToCanvas } from './images.js';
import { composeThumb } from './overlay.js';
import { presetList, presetConfig, P } from './presets.js';
import { runAnalysis } from './jobs.js';
import { dataTable } from './tables.js';
import { openDialog } from './dialogs.js';
import { loadReference, evaluateResult, refLabel } from './evaluate.js';
import { mountPicker } from './picker.js';
import { needsInvert } from './polarity.js';
import { noticeHost } from './status.js';

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'compare', root, false);
  const image = await db.getImage(route.id).catch(() => null);
  if (!image) return mountPicker(ctx, 'compare', root, true);
  ctx.setCurrentImage(image);
  const name = cleanText(image.name, 60), um = image.metadata.umPerPixel || null, st = ctx.status;
  const darkOnBright = needsInvert(image.metadata);
  const anns = await db.listAnnotations(image.id).catch(() => []);
  let refAnn = anns.find(a => a.source === 'synthetic-ground-truth') || anns[anns.length - 1] || null;
  let refData = null, baseCanvas = null, running = false, cancelled = false;
  const entries = new Map(); // id -> { state, pct, result, thumb, metrics, ms, error }
  const presets = presetList();
  const disposers = [];

  const notes = noticeHost();
  if (!um) notes.set('uncal', { tone: 'info', title: 'Not calibrated', text: 'Not calibrated: lengths are in px and areas in px². Add the pixel size in the image metadata to report µm.', actions: [{ label: 'Edit metadata', onClick: () => ctx.navigate(`#/project/${image.projectId}#meta:${image.id}:umPerPixel`) }] });

  const cancelBtn = actionButton('Cancel', () => { cancelled = true; ctx.cancelJob(); }, 'btn');
  cancelBtn.hidden = true;
  const gate = gatedButton('Run all 10 pipelines', { reason: () => st.blockReason(), run: () => runAll() });
  const ph = pageHeader(`Compare pipelines — ${image.name}`, { badges: [isSynthetic(image) ? syntheticBadge() : null, calibrationBadge(image)], actions: [gate.btn, cancelBtn, linkButton('Analyze', `#/analyze/${encodeURIComponent(image.id)}`)] });
  ph.h1.setAttribute('dir', 'auto');
  const gateNote = h('div', null, gate.note);
  disposers.push(ctx.onStatus(() => { gate.refresh(); cancelBtn.hidden = !running; }));

  // reference selector
  const refSel = h('select', { class: 'select', id: 'cmp-ref' }, h('option', { value: '', text: 'None' }), ...anns.map(a => h('option', { value: a.id, text: refLabel(a) })));
  refSel.value = refAnn ? refAnn.id : '';
  const refNote = h('p', { class: 'text-small', role: 'status' });
  refSel.addEventListener('change', async () => { refAnn = anns.find(a => a.id === refSel.value) || null; await loadRef(); recomputeMetrics(); render(); });
  async function loadRef() { refData = null; if (!refAnn) return; try { refData = await loadReference(refAnn); } catch (e) { refNote.textContent = `Could not read this reference mask: ${e.message}`; } }
  const refBar = h('div', { class: 'field cluster' }, h('label', { class: 'field__label', for: 'cmp-ref', text: 'Reference mask:' }), refSel,
    refAnn && refAnn.source === 'synthetic-ground-truth' ? syntheticBadge() : null);

  const queueHost = h('div'), resultsHost = h('div', { class: 'stack' });
  const msgHost = h('div', { class: 'stack stack--sm' });

  function stateText(e) {
    if (!e) return 'Queued';
    if (e.state === 'running') return `Running ${Number.isFinite(e.pct) ? Math.round(e.pct) + '%' : '…'}`;
    if (e.state === 'done') return 'Done'; if (e.state === 'failed') return `Failed: ${e.error}`; if (e.state === 'cancelled') return 'Cancelled';
    return 'Queued';
  }
  function renderQueue() {
    if (!entries.size) { queueHost.replaceChildren(); return; }
    queueHost.replaceChildren(h('ul', { class: 'list', 'aria-label': 'Pipeline queue' }, presets.map(p => h('li', { class: 'list__item' },
      h('div', { class: 'list__main' }, h('div', { class: 'list__title', text: p.short })), h('div', { class: 'list__meta tabular', text: stateText(entries.get(p.id)) })))));
  }

  function recomputeMetrics() {
    for (const e of entries.values()) { e.metrics = null; if (e.result && refData) { try { e.metrics = evaluateResult(e.result, refData).metrics; } catch (er) { e.metrics = null; } } }
  }

  function render() {
    const done = [...entries.entries()].filter(([, e]) => e.state === 'done');
    if (!done.length) {
      resultsHost.replaceChildren(entries.size ? h('p', { class: 'text-secondary', text: 'No pipeline has finished yet.' }) : emptyState({ icon: '▤', title: 'No comparison yet', text: 'Run all 10 pipelines on this image to compare counts and overlays. This takes about as long as 10 single analyses.' }));
      return;
    }
    const hasRef = !!refData;
    let bestId = null;
    let noMatch = false;
    if (hasRef) { let best = 0; for (const [id, e] of done) if (e.metrics && e.metrics.objF1 > best) { best = e.metrics.objF1; bestId = id; } noMatch = bestId === null && done.some(([, e]) => e.metrics); }
    const cards = h('ul', { class: 'viewer-grid', 'aria-label': 'Pipeline results' }, presets.filter(p => entries.get(p.id) && entries.get(p.id).state === 'done').map(p => {
      const e = entries.get(p.id), m = e.metrics;
      const canvasEl = e.thumb; canvasEl.setAttribute('role', 'img'); canvasEl.setAttribute('aria-label', `${p.short}: ${e.result.count} objects`); canvasEl.classList.add('compare-thumb');
      return h('li', { class: 'card' },
        h('div', { class: 'card__body stack stack--sm' }, canvasEl,
          h('h3', { class: 'card__title', text: p.short }),
          h('p', { class: 'text-small tabular', text: `${fmt.int(e.result.count)} objects · ${fmt.secs(e.ms)} s` }),
          isSynthetic(image) ? h('div', { class: 'cluster' }, syntheticBadge()) : null,
          m ? h('p', { class: 'text-small tabular', text: `Dice ${fmt.fixed(m.dice)} · Object F1 ${fmt.fixed(m.objF1)} · count error ${m.countError > 0 ? '+' : ''}${m.countError}` }) : null,
          bestId === p.id ? h('span', { class: 'badge badge--success' }, h('span', { 'aria-hidden': 'true', text: '★ ' }), 'Highest F1 on this image') : null,
          h('div', { class: 'cluster' },
            actionButton('Open in Analyze', () => { ctx.handoff = { imageId: image.id, presetId: p.id }; ctx.navigate(`#/analyze/${image.id}`); }, 'btn btn--sm'),
            actionButton('Enlarge', btn => enlarge(p, e, btn.currentTarget || btn.target), 'btn btn--sm'))));
    }));
    const rows = presets.filter(p => entries.get(p.id) && entries.get(p.id).state === 'done').map(p => {
      const e = entries.get(p.id), m = e.metrics;
      return { id: p.id, name: p.short, count: e.result.count, countError: m ? m.countError : null, dice: m ? m.dice : null, objF1: m ? m.objF1 : null, dsb: m ? m.dsb : null, merges: m ? m.merges : null, splits: m ? m.splits : null, ms: e.ms };
    });
    const colTitle = hasRef ? null : 'Needs a reference mask';
    const mf = d => (v => (v === null || v === undefined ? '—' : fmt.fixed(v, d)));
    const table = dataTable({
      caption: 'Pipeline comparison (one image)', label: 'Pipeline comparison', sortKey: hasRef && !noMatch ? 'objF1' : 'count', dir: hasRef && !noMatch ? -1 : 1,
      columns: [
        { key: 'name', label: 'Pipeline' }, { key: 'count', label: 'Objects', num: true, fmt: v => fmt.int(v) },
        { key: 'countError', label: hasRef ? 'Count error' : 'Count error (needs a reference mask)', num: true, title: colTitle, fmt: v => (v === null ? '—' : (v > 0 ? '+' : '') + v) },
        { key: 'dice', label: 'Dice', num: true, fmt: mf(3), title: colTitle }, { key: 'objF1', label: 'Object F1 (IoU > 0.5)', num: true, fmt: mf(3), title: colTitle },
        { key: 'dsb', label: 'DSB score', num: true, fmt: mf(3), title: colTitle }, { key: 'merges', label: 'Merges', num: true, title: colTitle, fmt: v => (v === null ? '—' : String(v)) },
        { key: 'splits', label: 'Splits', num: true, title: colTitle, fmt: v => (v === null ? '—' : String(v)) }, { key: 'ms', label: 'Time (s)', num: true, fmt: v => fmt.secs(v) },
      ], rows,
    });
    resultsHost.replaceChildren(
      hasRef ? (noMatch ? h('p', { class: 'callout callout--warning', role: 'status', text: 'No pipeline matched the reference (object F1 is 0 for every pipeline). Check that the reference belongs to this image and that polarity is set correctly in the image metadata.' }) : h('p', { class: 'text-small', text: 'Ranked by object F1 on this one image. One image is not a validation — see Validate and docs/23.' }))
        : h('div', { class: 'callout callout--info' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('div', { class: 'callout__body' }, h('p', { text: 'No reference mask for this image. Counts can be compared, but accuracy cannot. Import or draw a reference in Validate.' }), linkButton('Go to Validate', `#/validate/${encodeURIComponent(image.id)}`, 'btn btn--sm'))),
      h('p', { class: 'text-small text-secondary', text: `Counts are algorithm counts. Units: ${unitNote(image)}.${darkOnBright ? ' Polarity is dark-on-bright, so Invert was applied to all ten pipelines.' : ''}${isSynthetic(image) ? ' Reference and image are SYNTHETIC; results do not show real-data accuracy.' : ''}` }),
      cards, table.el);
  }

  function enlarge(p, e, opener) {
    const big = composeThumb(baseCanvas, e.result.labels, e.result.width, e.result.height, 1200);
    big.setAttribute('role', 'img'); big.setAttribute('aria-label', `${p.short} overlay, ${e.result.count} objects`); big.classList.add('compare-big');
    openDialog({ title: `${p.short} — ${fmt.int(e.result.count)} objects`, wide: true, opener, body: big, buttons: [{ label: 'Close', kind: 'primary', value: 'close' }] });
  }

  async function runAll() {
    if (running) return;
    const why = st.blockReason(); if (why) return;
    running = true; cancelled = false; cancelBtn.hidden = false; ctx.acknowledge();
    entries.clear(); presets.forEach(p => entries.set(p.id, { state: 'queued' })); renderQueue(); render();
    if (!baseCanvas) baseCanvas = (await blobToCanvas(image.blob)).canvas;
    let ok = 0, failed = 0, i = 0;
    for (const p of presets) {
      i++;
      if (cancelled) { entries.get(p.id).state = 'cancelled'; continue; }
      const cfg = presetConfig(p.id, { umPerPixel: um }); if (darkOnBright) cfg.invert = true;
      const norm = P().normalizeConfig(cfg);
      const e = entries.get(p.id); e.state = 'running'; e.pct = null; renderQueue();
      const t0 = performance.now();
      const out = await runAnalysis(ctx, { blob: image.blob, config: norm, title: `Comparing pipelines on “${name}” (${i} of 10: ${p.short})`, width: image.width, height: image.height, retry: () => runAll() });
      if (out.result) {
        e.state = 'done'; e.result = out.result; e.ms = performance.now() - t0; ok++;
        e.thumb = composeThumb(baseCanvas, out.result.labels, out.result.width, out.result.height, 240);
        if (refData) { try { e.metrics = evaluateResult(out.result, refData).metrics; } catch { e.metrics = null; } }
        const hp = ctx.vc.info && ctx.vc.info.heap; void hp;
      } else if (out.cancelled) { e.state = 'cancelled'; cancelled = true; } else { e.state = 'failed'; e.error = (out.error && out.error.message) || 'error'; failed++; }
      renderQueue(); render();
    }
    for (const p of presets) if (entries.get(p.id).state === 'queued') entries.get(p.id).state = 'cancelled';
    running = false; cancelBtn.hidden = true; renderQueue(); render();
    if (!cancelled) st.completeJob(`Comparison complete: ${ok} of 10 pipelines finished${failed ? `, ${failed} failed` : ''}.`); else st.endJobSilently();
    gate.refresh();
  }
  ctx.runAgain = () => runAll();

  root.append(ph.el, notes.el, gateNote, h('div', { class: 'stack' }, h('section', { class: 'card', 'aria-labelledby': 'cmp-ref-h' },
    h('div', { class: 'card__body stack stack--sm' }, h('h2', { class: 'card__title', id: 'cmp-ref-h', text: 'Reference' }), refBar, refNote)), msgHost, queueHost, h('section', { 'aria-labelledby': 'cmp-res-h', class: 'stack' }, h('h2', { class: 'card__title', id: 'cmp-res-h', text: 'Results' }), resultsHost)));
  await loadRef(); render();
  const onKey = ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); gate.btn.click(); } };
  document.addEventListener('keydown', onKey); disposers.push(() => document.removeEventListener('keydown', onKey));
  return { title: `Compare — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Project', href: `#/project/${image.projectId}` }, { label: name }, { label: 'Compare' }], dispose() { disposers.forEach(f => f()); ctx.runAgain = null; } };
}
