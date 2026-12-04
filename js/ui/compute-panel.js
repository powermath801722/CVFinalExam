// js/ui/compute-panel.js — "How this page computes" (masterclass slides 3, 4, 5; D21).
// JavaScript (control, DOM) <-> WebAssembly / OpenCV.js (compute, in a Web Worker) <-> IndexedDB (storage), plus LIVE numbers
// measured on this device: startup (fetch + compile + init, first ready), per-job copy/transfer ms, per-step compute ms,
// Wasm heap and storage used. Nothing here is a benchmark of another computer; missing values read "n/a".
// Markup follows docs/notes/edge-lab-classes.md section 2. Safe DOM only (no innerHTML).
import * as db from '../db.js';
import { h, fmt, uid } from './dom.js';

const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const firstFinite = (...vs) => { for (const v of vs) { const n = finite(v); if (n !== null) return n; } return null; };
const ms = v => (v === null ? null : v < 10 ? v.toFixed(2) : v < 1000 ? v.toFixed(1) : String(Math.round(v)));

const names = v => (Array.isArray(v) ? v.map(String) : []);
const count = v => (Array.isArray(v) ? v.length : finite(v) !== null ? v : null);

/** Slide 6: "selected OpenCV functions, build-dependent". info.api = {checked, available, missing, opencv} (worker init, Forge). */
function apiDisclosure(info) {
  const api = info && info.api;
  if (!api) return h('p', { class: 'how__note', 'data-testid': 'how-api', text: 'OpenCV.js functions this app uses: not reported yet (the engine is still starting, or this build does not report it).' });
  if (!(count(api.checked) > 0)) return h('p', { class: 'how__note', 'data-testid': 'how-api', text: 'OpenCV.js functions this app uses: not reported yet.' });
  const checked = names(api.checked), avail = names(api.available), miss = names(api.missing);
  const nChecked = count(api.checked) ?? avail.length + miss.length, nMiss = count(api.missing) ?? 0, nAvail = count(api.available) ?? nChecked - nMiss;
  const list = checked.length ? checked : [...avail, ...miss];
  const missSet = new Set(miss);
  return h('div', { class: 'stack stack--sm', 'data-testid': 'how-api' },
    h('details', { class: 'disclosure', dataset: { checked: String(nChecked), available: String(nAvail), missing: String(nMiss) } },
      h('summary', { text: `OpenCV.js functions this app uses: ${nAvail} of ${nChecked} verified in this build (${api.opencv || info.opencv || '?'})` }),
      list.length ? h('ul', { class: 'list-plain', 'aria-label': 'OpenCV.js functions used' }, list.map(n => h('li', null, h('code', { text: n }), missSet.has(n) ? ' — missing in this build' : ''))) : h('p', { class: 'text-small', text: 'The engine reported counts only, not names.' }),
      h('p', { class: 'text-small', text: 'OpenCV.js exposes only selected functions and which ones depends on the build; the engine checks each one this app calls when it starts.' })),
    nMiss > 0 ? h('p', { class: 'callout callout--warning', role: 'alert', 'data-testid': 'how-api-missing', text: `${nMiss} function${nMiss === 1 ? ' is' : 's are'} missing in this build${miss.length ? `: ${miss.join(', ')}` : ''}. Features that use ${nMiss === 1 ? 'it' : 'them'} will fail.` }) : null,
    h('p', { class: 'text-small' }, h('a', { href: '#/learn/edges', text: 'Learn: how edges and the OpenCV.js pipeline work' })));
}

export const STEP_LABELS = { read: 'cv.imread', cvtColor: 'cv.cvtColor', blur: 'cv.GaussianBlur', canny: 'cv.Canny', show: 'cv.imshow' };

/**
 * Record the cost of the most recent worker job on ctx.metrics (read by every compute panel).
 * Transfer = main->worker post + worker->main result copy as measured by the client (VisionClient, D21 slide 5).
 */
export function recordJob(ctx, kind, result) {
  if (!result) return;
  const vc = ctx.vc || {};
  const transferMs = firstFinite(result.transferMs, result.timings && result.timings.transferMs, result.timings && result.timings.transfer,
    vc.lastJob && vc.lastJob.transferMs, vc.lastTransferMs);
  ctx.metrics = { last: { kind, at: new Date().toISOString(), timings: result.timings ? { ...result.timings } : null, transferMs, width: result.width, height: result.height } };
}

function metric(key, label, value, unit, note) {
  const na = value === null || value === undefined;
  return h('div', { class: `how__metric${na ? ' is-na' : ''}`, dataset: { metric: key } },
    h('dt', { class: 'how__metric-label', text: label }),
    h('dd', { class: 'how__metric-value' }, h('output', { dataset: { metric: key }, text: na ? 'n/a' : String(value) }), na ? null : h('span', { class: 'how__metric-unit', text: unit }),
      note ? h('span', { class: 'visually-hidden', text: ` ${note}` }) : null));
}

function layer(mod, chip, role, desc) {
  return h('div', { class: `how__layer how__layer--${mod}` }, h('span', { class: 'how__chip', text: chip }), h('h3', { class: 'how__role', text: role }), h('p', { class: 'how__desc', text: desc }));
}
const link = text => h('div', { class: 'how__link', 'aria-hidden': 'true' }, h('span', { class: 'how__link-arrow', text: '↔' }), h('span', { class: 'how__link-text', text }));

/**
 * computePanel(ctx, { headingLevel }) -> { el, refresh(), dispose() }
 * Re-reads startup, heap, last job and storage on every refresh() and whenever the engine status changes.
 */
export function computePanel(ctx, { level = 2, id = uid('how-h') } = {}) {
  const Hn = `h${level}`;
  const metricsHost = h('dl', { class: 'how__metrics', 'data-testid': 'how-metrics' });
  const apiHost = h('div');
  const stepsHost = h('p', { class: 'how__note', 'data-testid': 'how-steps' });
  const el = h('section', { class: 'how card', 'aria-labelledby': id, 'data-testid': 'how-panel' },
    h('header', { class: 'card__header' }, h(Hn, { class: 'card__title', id, text: 'How this page computes' }), h('span', { class: 'badge badge--info', text: 'Measured on this device' })),
    h('div', { class: 'how__layers' },
      layer('js', 'JavaScript', 'Control', 'Logic, events and the UI. The DOM stays on this side; it is never compiled to WebAssembly. JavaScript orchestrates the other two.'),
      link('inputs / results'),
      layer('wasm', 'WebAssembly (OpenCV.js)', 'Compute', 'OpenCV is C++ compiled to .wasm and loaded in a Web Worker. It receives pixels and returns edges, labels and timings. JavaScript + Wasm, not JavaScript vs Wasm.'),
      link('Blobs / records'),
      layer('idb', 'IndexedDB', 'Storage', 'Originals, edge PNGs and experiments live here as objects and Blobs, same-origin, asynchronous. A page refresh survives; it is not a permanent backup, so export.')),
    metricsHost, stepsHost, apiHost,
    h('p', { class: 'how__note', text: 'Measured in this browser on this device; it varies from run to run and says nothing about other computers or images. Startup and copy/transfer costs are counted separately from compute, because they are part of the real pipeline cost. Measure the pipeline, not the slogan.' }));

  let alive = true, seq = 0;
  async function refresh() {
    const my = ++seq;
    const info = (ctx.vc && ctx.vc.info) || {};
    const st = info.startup || {};
    const last = ctx.metrics && ctx.metrics.last;
    let storage = null;
    try { storage = await db.storageInfo(); } catch { /* estimate unsupported */ }
    if (!alive || my !== seq) return;
    const heapMB = finite(info.heap) !== null ? (info.heap / 1048576).toFixed(0) : null;
    const items = [
      metric('startup-fetch', 'Startup: script fetch', ms(firstFinite(st.scriptFetchMs)), 'ms', 'downloading or reading opencv.js'),
      metric('startup-wasm', 'Startup: Wasm compile + init', ms(firstFinite(st.wasmCompileInitMs, st.fetchCompileInitMs)), 'ms', 'compiling the WebAssembly module and initialising OpenCV'),
      metric('startup-ready', 'Startup: first ready', ms(firstFinite(st.firstReadyMs)), 'ms', 'from worker creation to the first ready state'),
      metric('transfer', last ? `Last job: transfer (${last.kind})` : 'Last job: transfer', ms(last ? finite(last.transferMs) : null), 'ms', 'copying pixels to the worker and results back'),
      metric('compute', last ? `Last job: compute (${last.kind})` : 'Last job: compute', ms(last && last.timings && finite(last.timings.total) !== null ? last.timings.total - (finite(last.timings.thumbnails) || 0) : null), 'ms', 'total minus step thumbnails (thumbnails are display only and listed below)'),
      metric('heap', 'Wasm heap', heapMB, 'MB', 'linear memory of the engine; it cannot shrink while the engine runs'),
      metric('storage', 'Storage used', storage && finite(storage.usage) !== null ? (storage.usage / 1048576).toFixed(storage.usage < 10485760 ? 2 : 1) : null, 'MB', 'origin storage reported by the browser (IndexedDB and caches)'),
    ];
    metricsHost.replaceChildren(...items);
    apiHost.replaceChildren(apiDisclosure(info));
    const t = last && last.timings;
    const keys = t ? Object.keys(STEP_LABELS).filter(k => finite(t[k]) !== null) : [];
    const thumbNote = t && finite(t.thumbnails) !== null ? ` Step thumbnails (display only, not in compute): ${ms(t.thumbnails)} ms; total including them ${ms(t.total)} ms.` : '';
    const srcNote = st.opencvFromServiceWorker === true ? ' OpenCV.js came from the service-worker cache.' : st.opencvFromServiceWorker === false ? ' OpenCV.js came from the network or HTTP cache.' : '';
    stepsHost.textContent = (keys.length
      ? `Per-step compute (${last.kind}, ${last.width || '?'} x ${last.height || '?'} px): ${keys.map(k => `${STEP_LABELS[k]} ${ms(t[k])} ms`).join(' · ')}.`
      : (last && t ? `Per-step compute (${last.kind}): ${Object.entries(t).filter(([k, v]) => k !== 'total' && finite(v) !== null).map(([k, v]) => `${k} ${ms(v)} ms`).join(' · ') || 'not reported'}.` : 'Per-step compute: n/a until a job has run (open the Edge Lab and run the five steps).')) + thumbNote + srcNote;
  }
  refresh();
  const off = ctx.onStatus ? ctx.onStatus(() => refresh()) : () => {};
  return { el, refresh, dispose() { alive = false; off(); } };
}
