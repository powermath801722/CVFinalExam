// js/ui/viewer.js — image stage (docs/ux-flows.md §6.3): Original | Processed | Overlay | Labels, before/after split with a
// keyboard-operable slider, overlay opacity, zoom/pan, scale bar (calibrated only), click-to-pick and `n` / `o` / `+` / `-` / `0`
// shortcuts that work only while the stage has focus (WCAG 2.1.4). Layers are canvases; image pixels are never theme-adjusted.
import { h, uid, fmt, cleanText } from './dom.js';
import { drawOutlines, drawLabelFill, drawRGBA, niceLength, palette } from './overlay.js';

const MODES = [['original', 'Original'], ['processed', 'Processed'], ['overlay', 'Overlay'], ['labels', 'Labels']];

export function createViewer({ alt, onPick = () => {}, onNext = () => {}, onToggleOverlay = () => {} }) {
  const st = { mode: 'original', zoom: 1, panX: 0, panY: 0, split: false, opacity: 1, result: null, selected: 0, origW: 0, origH: 0, um: null, cache: {}, pal: null };
  const base = h('canvas', { class: 'viewer__layer viewer__layer--before', 'aria-hidden': 'true' });
  const after = h('canvas', { class: 'viewer__layer viewer__layer--after is-hidden', 'aria-hidden': 'true' });
  const overlay = h('canvas', { class: 'viewer__layer viewer__layer--overlay is-hidden', 'aria-hidden': 'true' });
  const stack = h('div', { class: 'viewer__stack' }, base, after, overlay);
  const splitRange = h('input', { class: 'viewer__split-range', type: 'range', min: 0, max: 100, step: 5, value: 50, 'aria-label': 'Before/after split position (percent)' });
  const divider = h('div', { class: 'viewer__divider', 'aria-hidden': 'true' });
  const empty = h('div', { class: 'viewer__empty', text: 'Loading image…' });
  const helpId = uid('stage-help');
  const stage = h('div', { class: 'viewer__stage', tabindex: 0, role: 'group', 'aria-label': `Image stage for ${cleanText(alt, 60)}`, 'aria-describedby': helpId },
    stack, h('span', { class: 'viewer__tag viewer__tag--before', text: 'Before' }), h('span', { class: 'viewer__tag viewer__tag--after', text: 'After' }), splitRange, divider, empty);
  const help = h('p', { class: 'visually-hidden', id: helpId, text: 'Image stage. While it has focus: O toggles the overlay, plus and minus zoom, 0 fits, arrow keys pan, N and Shift+N select the next or previous object. Tab leaves the stage.' });
  const scaleCap = h('span', { class: 'viewer__scalebar', hidden: true });
  const zoomOut = h('span', { class: 'tabular', text: '100%' });
  const caption = h('figcaption', { class: 'viewer__caption' }, scaleCap, h('span', null, 'Zoom ', zoomOut));
  const figure = h('figure', { class: 'viewer' }, stage, help, caption);

  // ------------------------------------------------------------------ controls (above the stage)
  const radioName = uid('view');
  const modeBtns = new Map();
  const modeGroup = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Image view' });
  for (const [v, label] of MODES) {
    const b = h('button', { type: 'button', class: 'segmented__item', role: 'radio', 'aria-checked': 'false', tabindex: '-1', text: label, dataset: { mode: v }, on: { click: () => setMode(v) } });
    modeBtns.set(v, b); modeGroup.append(b);
  }
  modeGroup.addEventListener('keydown', ev => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(ev.key)) return;
    ev.preventDefault();
    const avail = MODES.map(m => m[0]).filter(m => !modeBtns.get(m).disabled);
    let i = avail.indexOf(st.mode);
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') i = (i + 1) % avail.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') i = (i - 1 + avail.length) % avail.length;
    else if (ev.key === 'Home') i = 0; else i = avail.length - 1;
    setMode(avail[i]); modeBtns.get(avail[i]).focus();
  });
  const splitId = uid('split'), opId = uid('opacity');
  const splitSw = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: splitId, disabled: true });
  splitSw.addEventListener('change', () => { st.split = splitSw.checked; applySplit(); });
  const opacity = h('input', { type: 'range', class: 'slider', id: opId, min: 0, max: 100, step: 5, value: 100, 'aria-label': 'Overlay opacity (percent)' });
  opacity.addEventListener('input', () => { st.opacity = Number(opacity.value) / 100; stage.style.setProperty('--overlay-opacity', String(st.opacity)); });
  const btn = (label, text, fn) => h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': label, text, on: { click: fn } });
  const controls = h('div', { class: 'cluster cluster--between' },
    modeGroup,
    h('div', { class: 'cluster' },
      h('span', { class: 'switch-field' }, h('label', { for: splitId, class: 'field__label', text: 'Compare before/after' }), splitSw),
      h('label', { for: opId, class: 'field__label', text: 'Overlay opacity' }), h('span', { style: null }, opacity),
      btn('Zoom out', '−', () => zoomBy(1 / 1.25)), btn('Fit to window', 'Fit', fit), btn('Zoom in', '+', () => zoomBy(1.25))));
  figure.prepend(controls);

  // ------------------------------------------------------------------ state application
  function applyTransform() {
    stack.style.setProperty('--zoom', String(st.zoom));
    stack.style.setProperty('--pan-x', `${st.panX}px`);
    stack.style.setProperty('--pan-y', `${st.panY}px`);
    zoomOut.textContent = `${Math.round(st.zoom * 100)}%`;
    updateScale();
  }
  function clampPan() {
    if (st.zoom <= 1) { st.panX = 0; st.panY = 0; return; }
    const L = stack.offsetLeft, T = stack.offsetTop;
    const w = stack.offsetWidth * st.zoom, hh = stack.offsetHeight * st.zoom, sw = stage.clientWidth, sh = stage.clientHeight;
    st.panX = w <= sw ? (sw - w) / 2 - L : Math.min(-L, Math.max(sw - w - L, st.panX));
    st.panY = hh <= sh ? (sh - hh) / 2 - T : Math.min(-T, Math.max(sh - hh - T, st.panY));
  }
  function zoomBy(k, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) {
    const z2 = Math.min(16, Math.max(1, st.zoom * k)), r = z2 / st.zoom, L = stack.offsetLeft, T = stack.offsetTop;
    st.panX = cx - L - (cx - L - st.panX) * r; st.panY = cy - T - (cy - T - st.panY) * r; st.zoom = z2;
    clampPan(); applyTransform();
  }
  function fit() { st.zoom = 1; st.panX = 0; st.panY = 0; applyTransform(); }
  function panBy(fx, fy) { st.panX -= fx * stage.clientWidth * 0.1; st.panY -= fy * stage.clientHeight * 0.1; clampPan(); applyTransform(); }
  function centerOn(fx, fy) {
    if (st.zoom <= 1) return;
    st.panX = stage.clientWidth / 2 - stack.offsetLeft - st.zoom * fx * stack.offsetWidth; st.panY = stage.clientHeight / 2 - stack.offsetTop - st.zoom * fy * stack.offsetHeight;
    clampPan(); applyTransform();
  }
  function updateScale() {
    if (!st.um || !st.origW || !stack.offsetWidth) { scaleCap.hidden = true; return; }
    const pxPerOrig = (stack.offsetWidth * st.zoom) / st.origW;     // CSS px per original px
    const um = niceLength(150 / (pxPerOrig * st.um));
    if (!um) { scaleCap.hidden = true; return; }
    scaleCap.hidden = false;
    scaleCap.style.setProperty('--scalebar-px', `${Math.max(4, Math.round(um / st.um * pxPerOrig))}px`);
    scaleCap.textContent = `${um >= 1 ? fmt.f(um, 0) : um} µm`;
    scaleCap.setAttribute('aria-label', `Scale bar: ${um} micrometres`);
  }
  function applySplit() {
    figure.classList.toggle('viewer--split', st.split && st.mode !== 'original');
    stage.style.setProperty('--split', `${splitRange.value}%`);
  }
  splitRange.addEventListener('input', () => stage.style.setProperty('--split', `${splitRange.value}%`));

  function redrawOverlay() {
    const r = st.result; if (!r) return;
    drawOutlines(overlay, r.labels, r.width, r.height, { selectedId: st.selected, pal: st.pal || (st.pal = palette()), cache: st.cache });
  }
  function setMode(m) {
    if (modeBtns.get(m).disabled) return;
    st.mode = m;
    for (const [v, b] of modeBtns) { b.setAttribute('aria-checked', String(v === m)); b.tabIndex = v === m ? 0 : -1; }
    const r = st.result;
    base.classList.remove('is-hidden');
    after.classList.add('is-hidden'); overlay.classList.add('is-hidden');
    if (r && m === 'processed') { drawRGBA(after, r.processed, r.width, r.height); after.classList.remove('is-hidden'); }
    if (r && m === 'labels') { drawLabelFill(after, r.labels, r.width, r.height, st.pal || (st.pal = palette())); after.classList.remove('is-hidden'); }
    if (r && m === 'overlay') { redrawOverlay(); overlay.classList.remove('is-hidden'); }
    splitSw.disabled = m === 'original';
    if (m === 'original') { st.split = false; splitSw.checked = false; }
    applySplit();
    figure.dataset.view = m;
  }
  const canPick = () => st.result && (st.mode === 'overlay' || st.mode === 'labels');
  function labelAt(ev) {
    const r = st.result; if (!r) return 0;
    const rect = stack.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * r.width), y = Math.floor(((ev.clientY - rect.top) / rect.height) * r.height);
    if (x < 0 || y < 0 || x >= r.width || y >= r.height) return 0;
    return r.labels[y * r.width + x];
  }
  // pointer: click = pick; drag = pan when zoomed
  let drag = null;
  stage.addEventListener('pointerdown', ev => { if (ev.target === splitRange) return; drag = { x: ev.clientX, y: ev.clientY, px: st.panX, py: st.panY, moved: false }; });
  stage.addEventListener('pointermove', ev => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved && st.zoom > 1) { st.panX = drag.px + dx; st.panY = drag.py + dy; clampPan(); applyTransform(); }
  });
  stage.addEventListener('pointerup', ev => {
    const d = drag; drag = null;
    if (d && !d.moved && canPick() && ev.target !== splitRange) { const id = labelAt(ev); if (id) onPick(id); }
  });
  stage.addEventListener('wheel', ev => { if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); const r = stage.getBoundingClientRect(); zoomBy(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - r.left, ev.clientY - r.top); } }, { passive: false });
  stage.addEventListener('keydown', ev => {
    if (ev.target !== stage || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key;
    if (k === 'o') { ev.preventDefault(); onToggleOverlay(); }
    else if (k === '+' || k === '=') { ev.preventDefault(); zoomBy(1.25); }
    else if (k === '-' || k === '_') { ev.preventDefault(); zoomBy(1 / 1.25); }
    else if (k === '0') { ev.preventDefault(); fit(); }
    else if (k === 'ArrowLeft') { ev.preventDefault(); panBy(-1, 0); }
    else if (k === 'ArrowRight') { ev.preventDefault(); panBy(1, 0); }
    else if (k === 'ArrowUp') { ev.preventDefault(); panBy(0, -1); }
    else if (k === 'ArrowDown') { ev.preventDefault(); panBy(0, 1); }
    else if (k === 'n' || k === 'N') { ev.preventDefault(); onNext(ev.shiftKey ? -1 : 1); }
  });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { clampPan(); applyTransform(); }) : null;
  if (ro) ro.observe(stage);

  setMode('original');
  for (const b of modeBtns.values()) b.tabIndex = -1; modeBtns.get('original').tabIndex = 0;
  ['processed', 'overlay', 'labels'].forEach(m => { modeBtns.get(m).disabled = true; });

  return {
    el: figure, stage, caption,
    setOriginal(canvas, w, h2, umPerPixel) {
      base.width = canvas.width; base.height = canvas.height;
      base.getContext('2d').drawImage(canvas, 0, 0);
      st.origW = w; st.origH = h2; st.um = umPerPixel || null;
      empty.hidden = true;
      stage.style.setProperty('--overlay-opacity', '1');
      applyTransform();
    },
    setUm(u) { st.um = u || null; updateScale(); },
    setResult(result) {
      st.result = result; st.selected = 0; st.cache = {}; st.pal = palette();
      for (const m of ['processed', 'overlay', 'labels']) modeBtns.get(m).disabled = !result || (m === 'processed' && !result.processed);
      if (result) setMode('overlay'); else setMode('original');
    },
    setStale(on) { figure.classList.toggle('is-stale', !!on); },
    select(id, { center = true, obj } = {}) {
      st.selected = id || 0;
      if (st.result && st.mode === 'overlay') redrawOverlay();
      if (id && center && obj && st.origW) centerOn((obj.cx + 0.5) / st.origW, (obj.cy + 0.5) / st.origH);
    },
    /** Free cached overlay work and the pixel buffers of layers that are not showing; they are redrawn from the result on demand. */
    releaseCaches() {
      st.cache = {};
      if (st.mode !== 'overlay') { overlay.width = 1; overlay.height = 1; }
      if (st.mode !== 'processed' && st.mode !== 'labels') { after.width = 1; after.height = 1; }
    },
    toggleOverlay() { setMode(st.mode === 'overlay' ? 'original' : 'overlay'); },
    getMode: () => st.mode,
    setMode,
    focus() { stage.focus(); },
    fit,
    dispose() { if (ro) ro.disconnect(); },
  };
}
