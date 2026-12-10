// js/ui/view-edges.js — #/edges[/:imageId] "Edge Lab" (masterclass slides 2, 6, 7, 8, 9, 10; D22, D23).
// cv.imread -> cv.cvtColor -> cv.GaussianBlur -> cv.Canny -> cv.imshow, run in the OpenCV.js Web Worker (VisionClient.edges).
// Choose an image (a project image or a quick-picked file, which is added to the project "Edge Lab" so originals are preserved),
// move the thresholds (debounced live re-run), save an experiment to IndexedDB, reopen it, compare two side by side.
// All DOM is built with createElement/textContent (never innerHTML). Markup/classes: docs/notes/edge-lab-classes.md.
import * as db from '../db.js';
import { sha256Hex } from '../provenance.js';
import { h, fmt, userText, cleanText, uid, debounce, short8, cssVar, plural } from './dom.js';
import { pageHeader, emptyState, actionButton, linkButton, errorBlock, isSynthetic, syntheticBadge } from './common.js';
import { thumbCanvas, importFiles } from './images.js';
import { createSampleProject } from './actions.js';
import { confirmDialog } from './dialogs.js';
import { computePanel, recordJob } from './compute-panel.js';

export const EDGE_PROJECT = 'Edge Lab';
export const DEFAULTS = Object.freeze({ low: 50, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: false });
const MAX_SIDE = 2048;
const EXTRA_TIMINGS = [['resize', 'Resize (INTER_AREA)'], ['thumbnails', 'Step thumbnails']];   // counted in Total (slide 5: the listed parts add up)
const STEPS = [
  { key: 'read', fn: 'cv.imread', desc: 'read pixels into a Mat' },
  { key: 'cvtColor', fn: 'cv.cvtColor', desc: 'RGBA to grayscale' },
  { key: 'blur', fn: 'cv.GaussianBlur', desc: 'smooth noise first' },
  { key: 'canny', fn: 'cv.Canny', desc: 'gradient, low/high thresholds' },
  { key: 'show', fn: 'cv.imshow', desc: 'draw the Mat on a canvas' },
];
// "Question these edges" checklist: docs/edge-lab-science.md section 2.4 (Lumen), [R] teaching recommendation. [lead, text]
export const QUESTION_THE_EDGES = [
  ['Is this an edge of the object, or of the light?', 'Shadows, halos, reflections, uneven illumination and dust all make edges.'],
  ['Does the line close?', 'An open curve is not an outline. Count how many objects are fully enclosed.'],
  ['Where two objects touch, is there a line between them?', 'Often there is not. Edges do not count cells.'],
  ['Did you find the plateau?', 'Raise high until the edge fraction stops falling quickly. Edges on the steep part are mostly noise.'],
  ['What did blur remove?', 'Compare blur 3 and blur 7. Fine detail and noise go away together.'],
  ['Would a different setting tell a different story?', 'If one small change in thresholds changes your conclusion, the conclusion came from the threshold.'],
  ['Is the image compressed or resized?', 'JPEG makes 8 × 8 block edges. Downscaling (the scale shown) smooths edges.'],
  ['Are you comparing like with like?', 'Compare edge fractions only between images with the same settings, size/scale and acquisition. The edge fraction is a property of image + settings, not of the specimen.'],
];
export const PRESETS = [
  { id: 'default', label: 'Default', low: 50, high: 150, blurKsize: 5, hint: 'blur 5, 50/150' },
  { id: 'noisy', label: 'Noisy microscopy', low: 50, high: 150, blurKsize: 7, hint: 'blur 7, 50/150' },
];

const hasExperiments = () => typeof db.saveExperiment === 'function' && typeof db.listExperiments === 'function';
const finite = v => typeof v === 'number' && Number.isFinite(v);
const msText = v => (finite(v) ? `${v < 10 ? v.toFixed(2) : v < 1000 ? v.toFixed(1) : Math.round(v)} ms` : '—');
const pctText = f => (finite(f) ? `${(f * 100).toFixed(f < 0.1 ? 2 : 1)} %` : '—');
const canvasBlob = c => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('could not encode the PNG'))), 'image/png'));

// ------------------------------------------------------------------------------------------------------------ drawing helpers
/** 0/255 mask (or grey) array -> full-size canvas. */
function canvasFromGrey(data, width, height) {
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const id = new ImageData(width, height), n = width * height;
  if (data.length === n) { for (let i = 0, j = 0; i < n; i++, j += 4) { const v = data[i]; id.data[j] = v; id.data[j + 1] = v; id.data[j + 2] = v; id.data[j + 3] = 255; } }
  else if (data.length === n * 4) id.data.set(data);
  else throw new Error('unexpected pixel buffer size');
  c.getContext('2d').putImageData(id, 0, 0);
  return c;
}
/** Accepts ImageBitmap | canvas | {data,width,height}. Returns something drawImage understands, plus its size. */
function drawable(src) {
  if (!src) return null;
  if (src.data && src.width && src.height) return { img: canvasFromGrey(src.data, src.width, src.height), w: src.width, h: src.height };
  if (src.width && src.height) return { img: src, w: src.width, h: src.height };
  return null;
}
function paint(canvas, src, label, max = 160) {
  const d = drawable(src);
  const g = canvas.getContext('2d');
  if (!d) {   // not returned by the engine: say so on the canvas and in the accessible name (never a made-up picture)
    canvas.width = 160; canvas.height = 120; g.clearRect(0, 0, 160, 120);
    g.fillStyle = cssVar('--on-canvas', '#999'); g.font = '12px sans-serif'; g.textAlign = 'center'; g.fillText('thumbnail unavailable', 80, 64);
    canvas.setAttribute('aria-label', `${label}: thumbnail unavailable`); return false;
  }
  const k = Math.min(1, max / Math.max(d.w, d.h));
  canvas.width = Math.max(1, Math.round(d.w * k)); canvas.height = Math.max(1, Math.round(d.h * k));
  g.imageSmoothingEnabled = true; g.drawImage(d.img, 0, 0, canvas.width, canvas.height);
  canvas.setAttribute('aria-label', label); return true;
}
async function paintBlob(canvas, blob, label, max = 160) {
  try { const bmp = await createImageBitmap(blob); paint(canvas, bmp, label, max); bmp.close(); } catch { paint(canvas, null, label); }
}
/** D26: experiments keep a bounded PNG preview of the processed input (longer side <= 512 px), never a copy of the original. */
export const PREVIEW_SIDE = 512;
export async function inputPreviewBlob(blob, maxSide = PREVIEW_SIDE) {
  const bmp = await createImageBitmap(blob);
  try {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
    return await canvasBlob(c);
  } finally { bmp.close(); }
}
const closeIf = o => { try { if (o && typeof o.close === 'function') o.close(); } catch { /* already closed */ } };

// ------------------------------------------------------------------------------------------------------------ shared blocks
function checklistCallout() {
  return h('aside', { class: 'callout callout--info edge-callout', 'data-testid': 'edges-callout' },
    h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
    h('div', { class: 'callout__title', text: 'Edges are clues, not understanding' }),
    h('div', { class: 'callout__body stack stack--sm' },
      h('p', { text: 'These lines mark where brightness changes fast at the chosen blur and thresholds, not where objects or cells end.' }),
      h('p', { class: 'text-small', 'data-testid': 'edges-limits', text: 'Edges change with blur, thresholds, image size and compression. Touching objects often have no edge between them. Not a segmentation and not a measurement of the specimen.' }),
      h('details', { class: 'disclosure', 'data-testid': 'edges-checklist' }, h('summary', { text: 'Question these edges' }),
        h('ol', { class: 'list-plain', 'aria-label': 'Question these edges' }, QUESTION_THE_EDGES.map(([lead, text]) => h('li', null, h('strong', { text: lead }), ` ${text}`)))),
      h('p', { class: 'text-small' }, 'Read more: ', h('a', { href: '#/learn/edges', text: 'Science notes: Edges' }), '. Research and education only, not a diagnostic tool. Analysis is 8-bit and in pixels (not calibrated).')));
}

function sliderField({ id, label, min, max, step, value, hint, fmtOut = v => String(v) }) {
  const hintId = `${id}-hint`;
  const out = h('output', { for: id, id: `${id}-out`, text: fmtOut(value) });
  const input = h('input', { class: 'slider', id, type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-describedby': hintId });
  const el = h('div', { class: 'slider-field edge-control' }, h('label', { class: 'field__label', for: id, text: label }), out, input, h('p', { class: 'field__hint', id: hintId, text: hint }));
  input.addEventListener('input', () => { out.textContent = fmtOut(Number(input.value)); });
  return { el, input, out, set(v) { input.value = String(v); out.textContent = fmtOut(Number(input.value)); }, get: () => Number(input.value) };
}

/** Add a file to the project "Edge Lab" (created on demand). Originals are stored unchanged (SHA-256, immutable). */
export async function quickPick(ctx, file, onNote = () => {}) {
  const projects = await db.listProjects();
  let p = projects.find(x => x.name === EDGE_PROJECT);
  if (!p) p = await db.createProject({ name: EDGE_PROJECT, description: 'Images quick-picked in the Edge Lab. Originals are stored unchanged; edge experiments reference them.' });
  let why = '';
  const r = await importFiles([file], p.id, { notes: 'Quick-picked in Edge Lab' }, (name, s) => { why = s; onNote(`${cleanText(name, 40)}: ${s}`); });
  let rec = r.imported[0];
  if (!rec) {
    if (r.failed.length) throw new Error(why.replace(/^Not imported: /, '') || 'the file could not be imported');
    const sha = await sha256Hex(file);
    rec = (await db.listImages(p.id)).find(i => i.sha256 === sha);   // duplicate: reuse the stored original
    if (!rec) throw new Error('the file could not be matched to a stored image');
  }
  ctx.markHasData(); ctx.refreshStorage();
  return rec;
}

function quickPickControl(ctx, { onNote }) {
  const input = h('input', { type: 'file', class: 'visually-hidden', accept: 'image/png,image/jpeg', tabindex: '-1', 'aria-hidden': 'true', 'data-testid': 'edge-quickpick' });
  const btn = actionButton('Quick-pick a file…', () => input.click(), 'btn');
  const useFile = async (src, button) => {
    const f = src.files[0]; src.value = '';
    if (!f) return;
    button.setAttribute('aria-busy', 'true');
    try { const rec = await quickPick(ctx, f, onNote); onNote(`Added to the project “${EDGE_PROJECT}”. Opening…`); ctx.navigate(`#/edges/${encodeURIComponent(rec.id)}`); }
    catch (e) { onNote(`Could not use this file: ${e && e.message ? e.message : e}`); ctx.status.announce('Could not use this file.'); }
    finally { button.removeAttribute('aria-busy'); }
  };
  input.addEventListener('change', () => useFile(input, btn));
  // Own-photo input (camera on phones; a file chooser elsewhere). Same PNG/JPEG checks via quickPick -> importFiles.
  const photoInput = h('input', { type: 'file', class: 'visually-hidden', accept: 'image/*', capture: 'environment', tabindex: '-1', 'aria-hidden': 'true', 'data-testid': 'edge-photo' });
  const photoBtn = actionButton('Take a photo', () => photoInput.click(), 'btn', { 'data-testid': 'edge-take-photo' });
  photoInput.addEventListener('change', () => useFile(photoInput, photoBtn));
  return { input, btn, photoInput, photoBtn };
}

// ------------------------------------------------------------------------------------------------------------ saved experiments + compare
function experimentsPanel(ctx, { imageId = null, onOpen, onDeleted = () => {}, disposers }) {
  const st = ctx.status, id = uid('exp-h'), cmpId = uid('cmp-h');
  const badge = h('span', { class: 'badge badge--info', 'data-testid': 'exp-count', text: '0' });
  const listHost = h('div'), msg = h('p', { class: 'text-small', role: 'status', 'data-testid': 'exp-msg' });
  const names = new Map();
  let scopeAll = !imageId, picked = [], rows = [], alive = true, focusAfter = null;
  const filterId = uid('exp-f');
  const filter = imageId ? h('div', { class: 'field cluster' }, h('label', { class: 'field__label', for: filterId, text: 'Show' }),
    h('select', { class: 'select', id: filterId, on: { change: ev => { scopeAll = ev.target.value === 'all'; picked = []; closeCompare(false); load(); } } },
      h('option', { value: 'image', text: 'This image' }), h('option', { value: 'all', text: 'All images' }))) : null;
  const cmpBtn = h('button', { type: 'button', class: 'btn btn--primary', text: 'Compare', 'aria-disabled': 'true', 'data-testid': 'exp-compare-btn', on: { click: () => compare() } });
  const cmpHint = h('p', { class: 'field__hint', text: 'Tick two saved experiments to compare them side by side.' });
  const compareEl = h('section', { class: 'exp-compare', 'aria-labelledby': cmpId, hidden: true, 'data-testid': 'exp-compare' });
  const el = h('section', { class: 'card', 'aria-labelledby': id, 'data-testid': 'exp-panel' },
    h('header', { class: 'card__header' }, h('h2', { class: 'card__title', id, tabindex: '-1', text: 'Saved experiments' }), badge),
    h('div', { class: 'card__body stack stack--sm' }, filter, listHost, h('div', { class: 'cluster' }, cmpBtn), cmpHint, msg));

  const imageName = async iid => {
    if (names.has(iid)) return names.get(iid);
    const img = await db.getImage(iid).catch(() => null);
    const n = img ? img.name : '(image removed)'; names.set(iid, n); return n;
  };
  const label = e => `Experiment ${short8(String(e.id))}`;
  const params = e => { const t = e.thresholds || {}; return `low ${t.low} · high ${t.high} · blur ${t.blurKsize} · edges ${pctText(e.edgeFraction)}`; };
  const syncCompare = () => {
    const ok = picked.length === 2;
    cmpBtn.setAttribute('aria-disabled', ok ? 'false' : 'true');
    cmpHint.textContent = ok ? 'Two experiments selected. Press Compare.' : picked.length === 1 ? 'Tick one more experiment to compare.' : 'Tick two saved experiments to compare them side by side.';
  };

  async function load() {
    if (!hasExperiments()) {
      listHost.replaceChildren(h('p', { class: 'exp-empty', text: 'Saving experiments needs the newer browser database (version 4), which is not part of this build yet.' })); badge.textContent = '—'; return;
    }
    try {
      if (!scopeAll && imageId) rows = await db.listExperiments({ imageId });
      else { rows = []; for (const p of await db.listProjects()) rows.push(...(await db.listExperiments({ projectId: p.id }))); }
    } catch (e) { listHost.replaceChildren(errorBlock('saved experiments', e, load, ctx)); return; }
    rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));   // newest first (index byCreatedAt)
    if (!alive) return;
    badge.textContent = String(rows.length);
    picked = picked.filter(pid => rows.some(r => r.id === pid)); syncCompare();
    if (!rows.length) { listHost.replaceChildren(h('p', { class: 'exp-empty', text: 'No saved experiments yet. Run the five steps, then press “Save experiment”.' })); return; }
    const ul = h('ul', { class: 'exp-list', 'aria-label': 'Saved experiments, newest first' });
    for (const e of rows) {
      const cb = h('input', { class: 'exp-item__pick', type: 'checkbox', 'aria-label': `Select ${label(e)} for comparison`, checked: picked.includes(e.id) });
      const thumb = h('canvas', { class: 'exp-item__thumb', width: 64, height: 48, role: 'img', 'aria-label': `${label(e)} edges` });
      const li = h('li', { class: `exp-item${picked.includes(e.id) ? ' is-selected' : ''}`, dataset: { expId: e.id } }, cb, thumb,
        h('div', { class: 'exp-item__main' }, h('div', { class: 'exp-item__title' }, label(e), h('span', { class: 'exp-item__time', text: fmt.date(e.createdAt) })),
          h('div', { class: 'exp-item__meta' }, params(e), ' · ', userText('', 1), h('span', { dataset: { name: e.imageId } }, '…'))),
        h('div', { class: 'exp-item__actions' },
          h('button', { type: 'button', class: 'btn btn--ghost btn--sm', text: 'Open', 'aria-label': `Open ${label(e)}`, on: { click: () => onOpen(e) } }),
          h('button', { type: 'button', class: 'btn btn--ghost btn--sm', text: 'Delete', 'aria-label': `Delete ${label(e)}`, on: { click: ev => del(e, ev.currentTarget) } })));
      cb.addEventListener('change', () => {
        if (cb.checked) { picked.push(e.id); if (picked.length > 2) picked.shift(); } else picked = picked.filter(x => x !== e.id);
        for (const row of ul.querySelectorAll('.exp-item')) { const on = picked.includes(row.dataset.expId); row.classList.toggle('is-selected', on); row.querySelector('.exp-item__pick').checked = on; }
        syncCompare(); closeCompare(false);   // a stale A/B pair is never left on screen (Wren N3)
      });
      if (e.edgesBlob) paintBlob(thumb, e.edgesBlob, `${label(e)} edges`, 64);
      imageName(e.imageId).then(n => { const s = li.querySelector('[data-name]'); if (s) s.replaceChildren(userText(n, 40)); });
      ul.append(li);
    }
    listHost.replaceChildren(ul);
    if (focusAfter !== null) { const fa = focusAfter; focusAfter = null; const items = ul.querySelectorAll('.exp-item'); const t = items[Math.min(fa, items.length - 1)]; (t ? t.querySelector('.exp-item__actions button') : el.querySelector('h2')).focus(); }
  }
  function closeCompare(focus) { if (compareEl.hidden) return; compareEl.hidden = true; compareEl.replaceChildren(); if (focus) cmpBtn.focus(); }

  async function del(e, opener) {
    const ok = await confirmDialog({ title: `Delete ${label(e)}?`, destructive: true, opener, confirmLabel: 'Delete experiment',
      text: 'This removes the saved edge image and the stored copy of the input from this experiment, in this browser. The original image in its project is not touched. Export the project first if you need a backup.' });
    if (!ok) return;
    const at = rows.findIndex(r => r.id === e.id);
    try { await db.deleteExperiment(e.id); picked = picked.filter(x => x !== e.id); closeCompare(false); focusAfter = at < 0 ? 0 : at; onDeleted(); msg.textContent = `Deleted ${label(e)}.`; st.announce(msg.textContent); ctx.refreshStorage(); await load(); }
    catch (er) { st.failFrom(er, { verb: 'delete' }); }
  }

  async function compare() {
    if (picked.length !== 2) { cmpHint.textContent = 'Select exactly two experiments first.'; st.announce(cmpHint.textContent); return; }
    const [a, b] = picked.map(pid => rows.find(r => r.id === pid));
    if (!a || !b) return;
    const pane = async (e, tag) => {
      const t = e.thresholds || {}, tm = e.timings || {};
      const inC = h('canvas', { class: 'exp-compare__canvas', role: 'img', 'aria-label': `${tag}: input preview` }), edC = h('canvas', { class: 'exp-compare__canvas', role: 'img', 'aria-label': `${tag}: Canny edges` });
      if (e.imageBlob) await paintBlob(inC, e.imageBlob, `${tag}: input preview`, 360); if (e.edgesBlob) await paintBlob(edC, e.edgesBlob, `${tag}: Canny edges`, 360);
      const dl = (items, cls = 'exp-compare__params') => h('dl', { class: cls }, items.map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', { text: String(v) }))));
      return h('figure', { class: 'exp-compare__pane', dataset: { pane: tag } },
        h('figcaption', { class: 'exp-compare__label' }, `${tag} · ${label(e)} · `, userText(await imageName(e.imageId), 40), ` · ${fmt.date(e.createdAt)}`),
        h('div', { class: 'exp-compare__stage' }, inC), h('div', { class: 'exp-compare__stage' }, edC),
        dl([['Low', t.low], ['High', t.high], ['Blur kernel', t.blurKsize], ['Blur σ', t.blurSigma === 0 ? 'auto' : t.blurSigma], ['L2 gradient', t.L2gradient ? 'on' : 'off'], ['Edge pixels', pctText(e.edgeFraction)],
          ['Input size', finite(e.inputWidth) ? `${e.inputWidth} × ${e.inputHeight} px` : 'not stored'], ['Downscale', finite(e.scale) ? (e.scale > 1 ? `÷ ${e.scale.toFixed(2)}` : 'none') : 'not stored'], ['maxSide', finite(e.maxSide) ? e.maxSide : 'not stored']]),
        dl([...STEPS.map(s => [s.fn, msText(tm[s.key])]), ...EXTRA_TIMINGS.filter(([k]) => finite(tm[k])).map(([k, l]) => [l, msText(tm[k])]), ['Total', msText(tm.total)]]));
    };
    const [pa, pb] = [await pane(a, 'A'), await pane(b, 'B')];
    const ta = a.thresholds || {}, tb = b.thresholds || {};
    const d = (x, y) => (finite(x) && finite(y) ? (y - x > 0 ? '+' : '') + (y - x) : '—');
    const dEdge = finite(a.edgeFraction) && finite(b.edgeFraction) ? (b.edgeFraction - a.edgeFraction) * 100 : null;
    const same = a.imageId === b.imageId;
    const delta = `Edge pixels differ by ${dEdge === null ? '—' : Math.abs(dEdge).toFixed(2)} percentage points (A ${pctText(a.edgeFraction)}, B ${pctText(b.edgeFraction)}). B minus A: low ${d(ta.low, tb.low)}, high ${d(ta.high, tb.high)}, blur kernel ${d(ta.blurKsize, tb.blurKsize)}. `
      + `${finite(a.scale) && finite(b.scale) && a.scale !== b.scale ? `The downscale differs (A ÷ ${a.scale.toFixed(2)}, B ÷ ${b.scale.toFixed(2)}), so the same blur kernel acts differently on the original pixels. ` : ''}`
      + `${same ? 'Both use the same image, so differences come from the settings.' : 'The experiments use different images, so the difference mixes settings with image content.'} Timings vary from run to run on this device and are not a quality comparison.`;
    compareEl.replaceChildren(h('h2', { class: 'exp-compare__title', id: cmpId, tabindex: '-1', text: 'Compare experiments' }), h('div', { class: 'exp-compare__grid' }, pa, pb), h('p', { class: 'exp-compare__delta', 'data-testid': 'exp-delta', text: delta }),
      h('div', { class: 'cluster' }, h('button', { type: 'button', class: 'btn', text: 'Close comparison', 'data-testid': 'exp-compare-close', on: { click: () => closeCompare(true) } })));
    compareEl.hidden = false;
    compareEl.querySelector('h2').focus({ preventScroll: false });
    st.announce('Comparison ready.');
  }

  load();
  disposers.push(() => { alive = false; });
  const sameSettings = (img, t) => rows.find(r => r.imageId === img && r.thresholds && ['low', 'high', 'blurKsize', 'blurSigma', 'L2gradient'].every(k => r.thresholds[k] === t[k])) || null;
  return { el, compareEl, reload: load, sameSettings, setMessage: t => { msg.textContent = t; } };
}

// ------------------------------------------------------------------------------------------------------------ entry
export async function mount(ctx, route, root) {
  const handoff = ctx.edgesHandoff; ctx.edgesHandoff = null;
  if (!route.id) return mountHome(ctx, root, false);
  let image = await db.getImage(route.id).catch(() => null);
  let detached = false;
  if (!image && handoff && handoff.experiment && handoff.experiment.imageId === route.id && handoff.experiment.imageBlob) {
    const e = handoff.experiment;   // the original was deleted: the experiment's own copy of the input still opens
    image = { id: e.imageId, projectId: e.projectId, name: '(original removed)', blob: e.imageBlob, width: 0, height: 0, metadata: {}, previewOnly: true }; detached = true;
  }
  if (!image) return mountHome(ctx, root, true);
  if (!detached) ctx.setCurrentImage(image);
  return mountLab(ctx, root, image, { detached, experiment: handoff && handoff.experiment && handoff.experiment.imageId === image.id ? handoff.experiment : null });
}

async function mountHome(ctx, root, unknownId) {
  const disposers = [], title = 'Edge Lab';
  const note = h('p', { class: 'text-small', role: 'status', 'data-testid': 'edge-note' });
  const qp = quickPickControl(ctx, { onNote: t => { note.textContent = t; } });
  const ph = pageHeader('Edge Lab', { subtitle: 'Five OpenCV.js steps on your own image, computed in this browser: read, grayscale, blur, Canny, show. Nothing is uploaded.', actions: [qp.btn, qp.photoBtn] });
  root.append(ph.el, qp.input, qp.photoInput);
  if (unknownId) root.append(h('p', { class: 'callout callout--warning', role: 'status' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('span', { class: 'callout__body', text: 'That image is not in this browser’s archive. It may have been deleted, or the link came from another browser.' })));
  root.append(note, checklistCallout());
  const pickHost = h('section', { class: 'card', 'aria-labelledby': 'edge-pick-h' }), picker = h('div', { class: 'card__body stack stack--sm' });
  pickHost.append(h('header', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'edge-pick-h', text: 'Choose an image' })), picker);
  root.append(pickHost);
  let all = [];
  try { for (const p of await db.listProjects()) for (const i of await db.listImages(p.id)) all.push({ img: i, p }); } catch (e) { picker.append(errorBlock('projects', e, () => ctx.reload(), ctx)); }
  all.sort((a, b) => String(b.img.created).localeCompare(String(a.img.created)));
  if (!all.length) {
    const sampleNote = h('p', { class: 'text-secondary', role: 'status' });
    const sample = actionButton('Open sample project', async () => {
      sample.disabled = true;
      try { const r = await createSampleProject((i, n) => { sampleNote.textContent = `Importing samples… ${i} of ${n}`; }); ctx.markHasData(); ctx.navigate(`#/edges/${encodeURIComponent(r.images[0].id)}`); } catch (e) { sample.disabled = false; ctx.status.failFrom(e, { verb: 'save' }); }
    }, 'btn btn--primary');
    picker.append(emptyState({ title: 'No images yet', text: 'Quick-pick a PNG or JPEG file, import images into a project, or open the synthetic sample project.', actions: [linkButton('Go to Projects', '#/'), sample] }), sampleNote);
  } else {
    const ul = h('ul', { class: 'list', 'aria-label': 'Images' });
    for (const { img, p } of all.slice(0, 60)) {
      const th = h('span'); thumbCanvas(img.blob, `${cleanText(img.name, 50)}`).then(c => th.replaceChildren(c));
      ul.append(h('li', null, h('a', { class: 'list__item list__item--link', href: `#/edges/${encodeURIComponent(img.id)}` }, th,
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(img.name, 60)), h('div', { class: 'list__meta' }, userText(p.name, 40), ` · ${img.width} × ${img.height} px`)), isSynthetic(img) ? syntheticBadge() : null)));
    }
    picker.append(ul);
  }
  const exps = experimentsPanel(ctx, { imageId: null, onOpen: e => openElsewhere(ctx, e), disposers });
  root.append(exps.el, exps.compareEl);
  const how = computePanel(ctx); disposers.push(() => how.dispose());
  root.append(how.el);
  return { title, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Edge Lab' }], dispose() { disposers.forEach(f => f()); } };
}

function openElsewhere(ctx, e) { ctx.edgesHandoff = { experiment: e }; ctx.navigate(`#/edges/${encodeURIComponent(e.imageId)}`); }

async function mountLab(ctx, root, image, { detached, experiment }) {
  const st = ctx.status, disposers = [];
  let alive = true, running = false, dirty = false, cur = null, lastPoint = null, announcePrefix = '';
  const params = { ...DEFAULTS };
  const name = cleanText(image.name, 60);

  // ---- header + notes
  const note = h('p', { class: 'text-small', role: 'status', 'data-testid': 'edge-note' });
  const qp = quickPickControl(ctx, { onNote: t => { note.textContent = t; } });
  const ph = pageHeader(`Edge Lab — ${image.name}`, { subtitle: 'cv.imread, cv.cvtColor, cv.GaussianBlur, cv.Canny, cv.imshow: five OpenCV.js steps in a Web Worker. Nothing is uploaded.', badges: [isSynthetic(image) ? syntheticBadge() : null, h('span', { class: 'badge badge--px', text: 'px – uncalibrated' })], actions: [linkButton('Choose another image', '#/edges'), qp.btn, qp.photoBtn] });
  ph.h1.setAttribute('dir', 'auto');

  // ---- pipeline strip
  const total = h('output', { 'data-testid': 'edge-total', text: '—' });
  const stepEls = STEPS.map((s, i) => {
    const canvas = h('canvas', { class: 'pipe__thumb', width: 160, height: 120, role: 'img', 'aria-label': `Step ${i + 1}, ${s.fn}: not computed yet` });
    const time = h('span', { class: 'pipe__time', 'data-testid': `step-ms-${s.key}`, text: '—' });
    const li = h('li', { class: 'pipe__step', dataset: { step: s.key } }, h('span', { class: 'pipe__num', 'aria-hidden': 'true', text: String(i + 1) }), h('div', { class: 'pipe__frame' }, canvas),
      h('code', { class: 'pipe__name' }, ...String(s.fn).split('.').flatMap((part, i, a) => i < a.length - 1 ? [part + '.', h('wbr')] : [part])), h('span', { class: 'pipe__desc', text: s.desc }), time);
    return { s, li, canvas, time, i };
  });
  const setStep = (e, state, text) => { e.li.className = `pipe__step${state ? ` is-${state}` : ''}`; if (state === 'active') e.li.setAttribute('aria-current', 'step'); else e.li.removeAttribute('aria-current'); e.time.textContent = text; };
  const resetSteps = () => { for (const e of stepEls) setStep(e, '', '—'); total.textContent = '—'; };
  const pipeline = h('section', { class: 'card', 'aria-labelledby': 'pipe-h' }, h('header', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'pipe-h', text: 'Pipeline' }), h('span', { class: 'pipe__total' }, 'Total ', total)),
    h('div', { class: 'card__body' }, h('ol', { class: 'pipe', 'aria-label': 'Edge pipeline, 5 steps' }, stepEls.map(e => e.li))));

  // ---- result figure
  const resCanvas = h('canvas', { class: 'edge-result__canvas', role: 'img', 'aria-label': 'Canny edge result: not computed yet', 'data-testid': 'edge-canvas' });
  const stat = (label, testid) => { const v = h('span', { class: 'edge-result__stat-value', 'data-testid': testid, text: '—' }); return { v, el: h('span', { class: 'edge-result__stat' }, h('span', { class: 'edge-result__stat-label', text: label }), v) }; };
  const sFrac = stat('Edge pixels', 'edge-fraction'), sTh = stat('Thresholds', 'edge-thresholds'), sSize = stat('Size', 'edge-size');
  const figure = h('figure', { class: 'edge-result' }, h('div', { class: 'edge-result__stage' }, resCanvas), h('figcaption', { class: 'edge-result__caption' }, sFrac.el, sTh.el, sSize.el));
  const plateau = h('p', { class: 'text-small', 'data-testid': 'edge-plateau', text: 'Find the plateau: raise high until the edge fraction stops falling quickly. Edges on the steep part are mostly noise.' });
  const runState = h('p', { class: 'text-small', 'data-testid': 'edge-state', text: 'Waiting for the image engine…' });   // no live region: one announcement per run goes through the status controller (Wren N1)
  const noteBox = h('p', { class: 'callout callout--warning', hidden: true, 'data-testid': 'edge-notes' });
  const extraMs = h('p', { class: 'text-small tabular', 'data-testid': 'edge-extra-ms' });

  let timer = null, inflight = null;

  // ---- controls
  const sLow = sliderField({ id: 'edge-low', label: 'Low threshold', min: 0, max: 500, step: 1, value: params.low, hint: 'Gradient strength needed to continue an edge. Keep it at about ½ to ⅓ of high (a ratio of 1:2 to 1:3).' });
  const sHigh = sliderField({ id: 'edge-high', label: 'High threshold', min: 0, max: 500, step: 1, value: params.high, hint: 'Gradient strength needed to start an edge. Raise it until the edge fraction stops falling fast. Move high first, then keep low at about ½ to ⅓ of it. Low above high is swapped.' });
  const sBlur = sliderField({ id: 'edge-blur', label: 'Blur kernel (odd, px)', min: 1, max: 31, step: 2, value: params.blurKsize, hint: 'Bigger blur means fewer noise edges and less fine detail. 1 = no blur.' });
  const scaleMarker = h('span', { class: 'edge-scale__marker', role: 'presentation' });
  const scaleHint = h('p', { class: 'edge-scale__hint' });
  const scale = h('div', { class: 'edge-scale', role: 'group', 'aria-label': 'Detail versus noise' }, h('div', { class: 'edge-scale__bar' }, scaleMarker),
    h('div', { class: 'edge-scale__ends' }, h('span', { class: 'edge-scale__end edge-scale__end--start', text: 'Fewer edges, less noise' }), h('span', { class: 'edge-scale__end edge-scale__end--end', text: 'More detail, more noise' })), scaleHint);
  const warn = h('p', { class: 'field__hint', 'data-testid': 'edge-order-note' });
  function syncScale() {
    const mean = (sLow.get() + sHigh.get()) / 2, pos = Math.max(0, Math.min(100, 100 * (1 - mean / 300) - (sBlur.get() - 1) * 0.8));
    scale.style.setProperty('--pos', `${pos.toFixed(0)}%`);
    scaleHint.textContent = `${pos < 34 ? 'High thresholds and/or strong blur: only strong boundaries remain, fine detail is lost.' : pos > 66 ? 'Low thresholds and little blur: much fine detail, but also noise and texture become edges.' : 'A middle setting: moderate detail and noise.'} A rule of thumb from your settings, not a measured quality.`;
  }
  const syncOrder = () => { warn.textContent = sLow.get() > sHigh.get() ? `Note: low (${sLow.get()}) is above high (${sHigh.get()}). The engine treats the smaller value as low.` : ''; };   // on change, not on every input (Wren N9)
  const readParams = () => { params.low = sLow.get(); params.high = sHigh.get(); params.blurKsize = sBlur.get(); };
  for (const s of [sLow, sHigh, sBlur]) { s.input.addEventListener('input', () => { syncScale(); readParams(); clearSaved(); updateSaveGate(); schedule(); }); s.input.addEventListener('change', syncOrder); }
  syncScale();
  const applyPreset = p => { sLow.set(p.low); sHigh.set(p.high); sBlur.set(p.blurKsize); params.blurSigma = 0; params.L2gradient = false; syncScale(); readParams(); lastPoint = null; syncOrder(); clearSaved(); announcePrefix = `Preset ${p.label}, ${p.hint}. `; run(); };
  const presetBar = h('div', { class: 'cluster', role: 'group', 'aria-label': 'Presets' }, PRESETS.map(p => h('button', { type: 'button', class: 'btn btn--sm', text: p.label, title: p.hint, 'data-testid': `preset-${p.id}`, on: { click: () => applyPreset(p) } })));
  const controls = h('fieldset', { class: 'fieldset edge-controls' }, h('legend', { text: 'Thresholds' }), sLow.el, sHigh.el, sBlur.el, warn, scale, presetBar);

  const saveBtn = h('button', { type: 'button', class: 'btn btn--primary', text: 'Save experiment', 'data-testid': 'edge-save', 'aria-describedby': 'edge-save-hint', on: { click: () => save() } });
  const saveHint = h('p', { class: 'field__hint', id: 'edge-save-hint', 'data-testid': 'edge-save-hint' });   // visible reason Save is unavailable (Wren N4)
  const saveWhy = h('p', { class: 'field__hint', id: 'edge-save-why', 'data-testid': 'edge-save-why' });   // result of the last save; announced through the status controller
  function clearSaved() { saveWhy.textContent = ''; }
  const runBtn = actionButton('Run again', () => { readParams(); run(); }, 'btn');
  const actions = h('div', { class: 'cluster edge-actions' }, saveBtn, runBtn);
  function saveReason() {
    if (!hasExperiments()) return 'Saving needs the newer browser database (version 4), which is not part of this build yet.';
    if (detached) return 'The original image is no longer in the archive, so a new experiment cannot be saved from this copy.';
    if (!cur) return 'Run the pipeline first.';
    if (cur.fromSaved) return 'This is a saved experiment shown as stored. Change a threshold to compute a new one.';
    if (running || timer) return 'Computing; the experiment is saved when the run has finished.';
    return '';
  }
  function updateSaveGate() { const r = saveReason(); saveBtn.setAttribute('aria-disabled', r ? 'true' : 'false'); saveBtn.removeAttribute('title'); saveHint.textContent = r; }

  const exps = experimentsPanel(ctx, { imageId: detached ? null : image.id, onOpen: e => (e.imageId === image.id ? applySaved(e) : openElsewhere(ctx, e)), onDeleted: () => clearSaved(), disposers });
  const how = computePanel(ctx); disposers.push(() => how.dispose());

  root.append(ph.el, qp.input, qp.photoInput, note, h('section', { class: 'edge-lab' },
    // Source order = reading order on a phone: result, then the controls that change it, then the explanations (Wren N6).
    h('div', { class: 'edge-lab__main stack' }, runState, figure, noteBox, plateau, controls, actions, saveHint, saveWhy, pipeline, extraMs, checklistCallout()),
    h('div', { class: 'edge-lab__side stack' }, exps.el)), exps.compareEl, how.el);
  updateSaveGate();

  // ---- thumbnail of step 1: what cv.imread reads
  paintBlob(stepEls[0].canvas, image.blob, image.previewOnly ? 'Step 1, cv.imread: input preview (original no longer in the archive)' : `Step 1, cv.imread: input image ${name}`);
  if (image.previewOnly) note.textContent = 'Input preview (original no longer in the archive): the stored preview is at most 512 px, so recomputed edges differ from the original run.';

  // ---- running
  function setThresholdsText(t) { sTh.v.textContent = `low ${t.low} · high ${t.high} · blur ${t.blurKsize}${t.blurSigma ? ` · σ ${t.blurSigma}` : ''}`; }
  // Deterministic scheduling: slider input -> one debounced run; run() never overlaps (a request during a run sets `dirty` and the loop
  // runs once more with the latest sliders); settle() flushes a pending debounce and waits for the loop, so Save always saves the
  // result of the CURRENT slider values. runState[data-run] = pending | running | done | error (used by the e2e tests).
  function schedule() { runState.dataset.run = 'pending'; clearTimeout(timer); timer = setTimeout(() => { timer = null; run(); }, 220); }
  function run() {
    if (!alive) return Promise.resolve();
    if (timer) { clearTimeout(timer); timer = null; }
    runState.dataset.run = 'pending';
    if (inflight) { dirty = true; return inflight; }
    inflight = (async () => {
      running = true; updateSaveGate();
      try { do { dirty = false; readParams(); await runOnce(); } while (dirty && alive); }
      finally { running = false; inflight = null; updateSaveGate(); }
    })();
    return inflight;
  }
  async function settle() { if (timer) run(); while (inflight) await inflight; }
  disposers.push(() => { clearTimeout(timer); timer = null; });

  async function runOnce() {
    if (!alive) return;
    if (typeof ctx.vc.edges !== 'function') {
      runState.textContent = 'This build of the image engine has no edge-detection job yet (VisionClient.edges is missing). The five steps will run here as soon as it is available.'; resetSteps(); runState.dataset.run = 'error'; return;
    }
    runState.dataset.run = 'running';
    const opts = { blurKsize: params.blurKsize, blurSigma: params.blurSigma, low: params.low, high: params.high, L2gradient: params.L2gradient, maxSide: MAX_SIDE };
    for (const e of stepEls) setStep(e, '', '—');
    runState.textContent = 'Computing the five steps in the engine…'; noteBox.hidden = true; extraMs.textContent = '';
    const order = STEPS.map(s => s.key);
    try {
      const res = await ctx.vc.edges(image.blob, opts, { onProgress: p => {
        const k = order.indexOf(p && p.stage); if (k < 0 || !alive) return;
        stepEls.forEach((e, i) => { if (i < k) setStep(e, 'done', '…'); else if (i === k) setStep(e, 'active', 'running…'); });
      } });
      if (!alive) { closeIf(res.preview); return; }
      show(res, opts);
    } catch (e) {
      if (!alive) return;
      if (e && (e.reason === 'cancel' || e.reason === 'restart' || e.reason === 'dispose')) { runState.textContent = 'Cancelled.'; resetSteps(); }
      else {
        const active = stepEls.find(x => x.li.classList.contains('is-active')); if (active) setStep(active, 'error', 'failed');
        runState.dataset.run = 'error';
        runState.textContent = `The edge job failed: ${cleanText(e && e.message ? e.message : String(e), 160)}. Your images and saved experiments are unchanged. Press Run again to retry.`;
        st.failFrom(e, { name: 'Edge Lab', stage: e && e.stage }, { retry: () => run() });
      }
    }
  }

  function show(res, opts) {
    const w = res.width, hh = res.height, t = res.timings || {};
    const used = res.opts || opts;
    const lo = Math.min(used.low, used.high), hi = Math.max(used.low, used.high);   // the engine swaps an inverted pair; store what was computed
    const thresholds = { low: lo, high: hi, blurKsize: used.blurKsize, blurSigma: used.blurSigma ?? 0, L2gradient: !!used.L2gradient };
    // main result: the worker's cv.imshow preview when present, else the edge mask
    const edgesCanvas = canvasFromGrey(res.edges, w, hh);
    const main = res.preview && res.preview.width ? res.preview : edgesCanvas;
    resCanvas.width = main.width; resCanvas.height = main.height; resCanvas.getContext('2d').drawImage(main, 0, 0);
    resCanvas.setAttribute('aria-label', `Canny edge result for ${name}, ${pctText(res.edgeFraction)} edge pixels`);
    // step thumbnails: the engine's own intermediates when it returns them, "n/a" otherwise
    const steps = res.steps || res.stepPreviews || res.thumbs || {};
    paint(stepEls[1].canvas, steps.cvtColor || steps.gray || steps.grey, 'Step 2, cv.cvtColor: grayscale');
    paint(stepEls[2].canvas, steps.blur || steps.blurred || steps.gaussianBlur, 'Step 3, cv.GaussianBlur: blurred');
    if (steps.imread) paint(stepEls[0].canvas, steps.imread, `Step 1, cv.imread: input image ${name}`);   // the engine's own thumbnails (Lumen NB5)
    paint(stepEls[3].canvas, steps.canny || edgesCanvas, steps.canny && steps.canny.reduce === 'max' ? 'Step 4, cv.Canny: edge mask, edges thickened for display' : 'Step 4, cv.Canny: edge mask');
    stepEls[3].li.querySelector('.pipe__desc').textContent = steps.canny && steps.canny.reduce === 'max' ? 'edges thickened for display' : STEPS[3].desc;
    paint(stepEls[4].canvas, main, 'Step 5, cv.imshow: canvas preview');
    for (const k of ['read', 'cvtColor', 'blur', 'canny', 'show']) { const e = stepEls[order(k)]; setStep(e, 'done', msText(t[k])); }
    total.textContent = msText(t.total);
    sFrac.v.textContent = pctText(res.edgeFraction); setThresholdsText(thresholds);
    sSize.v.textContent = `${w} × ${hh} px${res.scale && res.scale > 1 ? ` (downscaled ÷ ${res.scale.toFixed(2)} from ${res.inputWidth || '?'} × ${res.inputHeight || '?'})` : ''}`;   // scale = input px per edge-map px, so > 1 means downscaled
    const sum = ['read', 'cvtColor', 'blur', 'canny', 'show'].reduce((a, k) => a + (finite(t[k]) ? t[k] : 0), 0);
    const compute = finite(t.total) ? t.total - (finite(t.thumbnails) ? t.thumbnails : 0) : null;
    extraMs.textContent = `Compute (Total minus step thumbnails) ${msText(compute)} · step thumbnails ${finite(t.thumbnails) ? msText(t.thumbnails) : 'not measured'} (display only) · Total ${msText(t.total)}. Also inside Total: ${EXTRA_TIMINGS.filter(([k]) => k !== 'thumbnails' && finite(t[k])).map(([k, l]) => `${l.toLowerCase()} ${msText(t[k])}`).join(' · ') || 'nothing else'}. The five steps add up to ${msText(sum)}.`;
    cur = { edges: res.edges, width: w, height: hh, scale: res.scale, maxSide: finite(used.maxSide) ? used.maxSide : MAX_SIDE, inputWidth: res.inputWidth, inputHeight: res.inputHeight, edgeFraction: res.edgeFraction, timings: { ...t }, thresholds, fromSaved: null, transferMs: res.transferMs };
    closeIf(res.preview);   // the bitmap was drawn above and is not used again: Save encodes cur.edges (the 0/255 mask), never the preview
    // [R] plateau hint (rule of thumb, not a statistical test): compare with the previous run at the same blurKsize (only blur is
    // checked, not the low:high ratio); the 15 % "still falling" cut-off is per slider move, so it depends on the step size
    const fr = res.edgeFraction;
    if (lastPoint && lastPoint.blur === thresholds.blurKsize && lastPoint.high !== thresholds.high && lastPoint.frac > 0) {
      const dh = thresholds.high - lastPoint.high, change = Math.round(((fr - lastPoint.frac) / lastPoint.frac) * 100) || 0, drop = -change / 100;
      const head = `high ${dh > 0 ? 'raised' : 'lowered'} ${lastPoint.high} to ${thresholds.high}: edge pixels went from ${pctText(lastPoint.frac)} to ${pctText(fr)} (${change > 0 ? '+' : ''}${change} % change). `;
      plateau.textContent = Math.abs(dh) < Math.max(10, 0.1 * lastPoint.high) ? `${head}Change is too small to judge a plateau; move high further.`
        : head + (dh > 0 ? (drop > 0.15 ? 'Still falling quickly: you are probably on the steep part, where most edges are noise. Keep raising high.' : 'The fall has flattened: this may be the plateau. Check that real boundaries are still there (they can vanish if high is too large).')
          : 'Lowering high adds edges; watch whether they are boundaries or noise.') + ' Rule of thumb [R], not a test.';
    }
    lastPoint = { high: thresholds.high, blur: thresholds.blurKsize, frac: fr };
    recordJob(ctx, 'edges', res); how.refresh();
    const noteList = Array.isArray(res.notes) ? res.notes.map(n => cleanText(n, 240)) : [];
    if (res.dominantChannel && !noteList.some(n => /channel/i.test(n))) noteList.push(`Most signal is in the ${res.dominantChannel} channel; grey conversion weights it low, so edges may be missing.`);
    noteBox.replaceChildren(h('span', { class: 'callout__icon', 'aria-hidden': 'true' }), h('span', { class: 'callout__body', text: `Note: ${noteList.join(' ')}` })); noteBox.hidden = !noteList.length;
    runState.textContent = `Done: ${pctText(res.edgeFraction)} of pixels are edge pixels · ${msText(t.total)} compute${finite(res.transferMs) ? ` · ${msText(res.transferMs)} transfer` : ''}.`;
    if (st.error && ['worker', 'timeout', 'oom', 'init-failed', 'too-large'].includes(st.error.code)) st.clearError();   // an engine error is recovered once a job has succeeded (storage / integrity errors stay)   // a later success clears the recovered error (Wren B1)
    if (!dirty) { st.announce(`${announcePrefix}Edges computed: ${pctText(res.edgeFraction)} edge pixels.${noteList.length ? ` Note: ${noteList[0]}` : ''}`); announcePrefix = ''; }   // one announcement per run (Wren N1)
    runState.dataset.run = 'done'; updateSaveGate();
  }
  const order = k => STEPS.findIndex(s => s.key === k);

  // ---- saving
  async function save() {
    await settle();   // a pending debounce or a running job finishes first: we save what the sliders show
    const why = saveReason();
    if (why) { saveWhy.textContent = why; st.announce(why); return; }
    const dup = exps.sameSettings(image.id, cur.thresholds);
    if (dup) {
      const ok = await confirmDialog({ title: 'Save another copy?', opener: saveBtn, confirmLabel: 'Save another copy', text: `Experiment ${short8(String(dup.id))} already has these settings (low ${cur.thresholds.low}, high ${cur.thresholds.high}, blur ${cur.thresholds.blurKsize}) on this image. Saving again stores an identical copy.` });
      if (!ok) { saveWhy.textContent = 'Not saved: same settings as an existing experiment.'; return; }
    }
    saveBtn.setAttribute('aria-busy', 'true');
    try {
      const edgesBlob = await canvasBlob(canvasFromGrey(cur.edges, cur.width, cur.height));
      const previewBlob = await inputPreviewBlob(image.blob);   // bounded preview (display / provenance); the original stays in `images` and is referenced by imageId
      const info = (ctx.vc && ctx.vc.info) || {};
      const rec = await db.saveExperiment({ projectId: image.projectId, imageId: image.id, imageBlob: previewBlob, edgesBlob, thresholds: cur.thresholds, edgeFraction: cur.edgeFraction, timings: cur.timings,
        pipelineVersion: info.pipelineVersion, opencv: info.opencv,
        ...(finite(cur.scale) && cur.scale >= 1 && Number.isInteger(cur.maxSide) && Number.isInteger(cur.inputWidth) && Number.isInteger(cur.inputHeight)   // db.js cross-checks scale against inputWidth/Height and maxSide: pass all four unchanged from the edges result, or none
          ? { scale: cur.scale, maxSide: cur.maxSide, inputWidth: cur.inputWidth, inputHeight: cur.inputHeight } : {}) });
      const text = `Saved experiment ${short8(String(rec && rec.id !== undefined ? rec.id : rec))} (low ${cur.thresholds.low}, high ${cur.thresholds.high}, blur ${cur.thresholds.blurKsize}) to this browser. Export the project to keep a backup.`;
      saveWhy.textContent = text; st.announce(text); ctx.markHasData(); ctx.refreshStorage();
      await exps.reload();
      saveWhy.dataset.saved = String(rec.id);   // set last: the saved list is already refreshed
    } catch (e) { st.failFrom(e, { verb: 'save' }); }
    finally { saveBtn.removeAttribute('aria-busy'); updateSaveGate(); }
  }

  // ---- reopen a saved experiment (shown as stored; the next threshold change recomputes)
  async function applySaved(e) {
    const t = e.thresholds || {};
    sLow.set(t.low ?? DEFAULTS.low); sHigh.set(t.high ?? DEFAULTS.high); sBlur.set(t.blurKsize ?? DEFAULTS.blurKsize); params.blurSigma = t.blurSigma ?? 0; params.L2gradient = !!t.L2gradient; syncScale(); readParams();
    const tm = e.timings || {};
    for (const s of stepEls) setStep(s, 'done', msText(tm[s.s.key]));
    total.textContent = msText(tm.total); clearSaved(); noteBox.hidden = true; extraMs.textContent = EXTRA_TIMINGS.filter(([k]) => finite(tm[k])).length ? `Also counted in Total: ${EXTRA_TIMINGS.filter(([k]) => finite(tm[k])).map(([k, l]) => `${l.toLowerCase()} ${msText(tm[k])}`).join(' · ')}.` : '';
    try {
      const bmp = await createImageBitmap(e.edgesBlob);
      resCanvas.width = bmp.width; resCanvas.height = bmp.height; resCanvas.getContext('2d').drawImage(bmp, 0, 0);
      paint(stepEls[3].canvas, bmp, 'Step 4, cv.Canny: stored edge mask'); paint(stepEls[4].canvas, bmp, 'Step 5, cv.imshow: stored edge image');
      sSize.v.textContent = `${bmp.width} × ${bmp.height} px`; bmp.close();
    } catch { runState.textContent = 'The stored edge image could not be decoded.'; }
    paint(stepEls[1].canvas, null, 'Step 2, cv.cvtColor: not stored with the experiment'); paint(stepEls[2].canvas, null, 'Step 3, cv.GaussianBlur: not stored with the experiment');
    resCanvas.setAttribute('aria-label', `Saved Canny edge result, experiment ${short8(String(e.id))}`);
    sFrac.v.textContent = pctText(e.edgeFraction); setThresholdsText({ low: t.low, high: t.high, blurKsize: t.blurKsize, blurSigma: t.blurSigma });
    runState.dataset.run = 'saved';
    cur = { fromSaved: e.id, thresholds: t, edgeFraction: e.edgeFraction, timings: tm };
    runState.textContent = `Showing saved experiment ${short8(String(e.id))} from ${fmt.date(e.createdAt)}, as stored (not recomputed). Move a threshold to compute again.`;
    st.announce(`Opened saved experiment ${short8(String(e.id))}.`);   // (single announcement)
    updateSaveGate();
    resCanvas.scrollIntoView({ block: 'nearest' });
  }

  ctx.runAgain = () => { readParams(); run(); };
  ctx.focusParams = () => sLow.input.focus();

  // ---- start: a reopened experiment is shown as stored; otherwise run once with the defaults (live preview)
  if (experiment) await applySaved(experiment);
  else { readParams(); run(); }

  return {
    title: `Edge Lab — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Edge Lab', href: '#/edges' }, { label: name }],
    leave() { alive = false; },
    dispose() { alive = false; disposers.forEach(f => f()); },
  };
}
