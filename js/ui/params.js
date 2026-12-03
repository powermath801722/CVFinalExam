// js/ui/params.js — parameters panel with progressive disclosure (docs/ux-flows.md §7): Basic = preset + 3 sliders + key
// parameter; Advanced = every pipeline parameter grouped by fieldset. P.normalizeConfig is authoritative: its message is shown
// inline. Sliders have a paired number field; numeric limits come from PARAM_SCHEMA with UI limits [R] as in §7.
import { h, uid } from './dom.js';
import { P, presetList, presetById, presetConfig, matchPreset, clone, getPath, setPath, DEFAULT_PRESET } from './presets.js';

const UI = {
  'denoise.sigma': { min: 0, max: 5, step: 0.1 }, 'morphology.minArea': { min: 0, max: 5000, step: 1 },
  'threshold.value': { min: 0, max: 255, step: 1 }, 'threshold.blockSize': { min: 3, max: 255, step: 2 },
  'instance.alpha': { min: 0.05, max: 0.95, step: 0.05 }, 'morphology.openRadius': { min: 0, max: 10, step: 1 },
  'morphology.closeRadius': { min: 0, max: 10, step: 1 }, 'background.radius': { min: 1, max: 200, step: 1 },
  'clahe.clipLimit': { min: 0.5, max: 10, step: 0.5 }, 'clahe.tiles': { min: 2, max: 16, step: 1 },
  'threshold.C': { min: -50, max: 50, step: 1 }, 'instance.smoothSigma': { min: 0, max: 5, step: 0.1 },
};

/**
 * createParams({ config, presetId, umPerPixel, scale, onChange(config, presetId), editMetadata() })
 * Returns { el, getConfig, getPresetId, setConfig(cfg, presetId), setSuggested(presetId), setScale(s), focusHeading(), validate() }
 */
export function createParams({ config, presetId = DEFAULT_PRESET, onChange = () => {}, editMetadata = () => {}, scale = 1 }) {
  let cfg = clone(config), pid = presetId, suggested = null, curScale = scale;
  const refreshers = [];
  const root = h('div', { class: 'stack' });
  const heading = h('h2', { class: 'card__title', id: uid('params-h'), tabindex: '-1', text: 'Parameters' });
  const tooltipEsc = ev => { if (ev.key === 'Escape') for (const b of root.querySelectorAll('.help-btn[aria-expanded="true"]')) { b.click(); b.focus(); ev.stopPropagation(); } };
  root.addEventListener('keydown', tooltipEsc);

  const changed = () => {
    pid = matchPreset(cfg, cfg) || null;
    refreshAll();
    onChange(clone(cfg), pid);
  };
  const refreshAll = () => refreshers.forEach(f => f());

  // ---------------------------------------------------------------- field builders
  function help(text, label) {
    const hid = uid('hint');
    const hint = h('p', { class: 'field__hint', id: hid, hidden: true, text });
    const btn = h('button', { type: 'button', class: 'btn btn--ghost btn--sm btn--icon help-btn', 'aria-expanded': 'false', 'aria-label': `Help: ${label}`, 'aria-controls': hid, text: 'ⓘ',
      on: { click: () => { const open = btn.getAttribute('aria-expanded') !== 'true'; btn.setAttribute('aria-expanded', String(open)); hint.hidden = !open; } } });
    return { btn, hint, hid };
  }

  function numField({ path, label, unit, hint, labelFn, kind }) {
    const ui = UI[path], schema = P().PARAM_SCHEMA[path];
    const id = uid('n'), sid = uid('s'), eid = uid('e');
    const hp = help(hint, label);
    const lab = h('label', { class: 'field__label', for: id });
    const slider = h('input', { type: 'range', class: 'slider', id: sid, min: ui.min, max: ui.max, step: ui.step, 'aria-label': `${label} (slider)`, 'aria-describedby': hp.hid });
    const num = h('input', { type: 'number', class: 'input input--num', id, min: ui.min, max: ui.max, step: ui.step, 'aria-describedby': hp.hid });
    const err = h('p', { class: 'field__error', id: eid, hidden: true });
    const wrap = h('div', { class: 'field' }, h('div', { class: 'slider-field' }, lab, num, slider), h('div', { class: 'cluster' }, hp.btn), hp.hint, err);
    const setErr = (msg, fix) => {
      err.hidden = !msg; err.replaceChildren();
      if (msg) {
        err.append(document.createTextNode(msg));
        if (fix !== undefined) err.append(' ', h('button', { type: 'button', class: 'btn btn--sm', text: `Use ${fix}`, on: { click: () => apply(fix) } }));
      }
      num.setAttribute('aria-invalid', msg ? 'true' : 'false');
      if (msg) num.setAttribute('aria-describedby', `${eid} ${hp.hid}`); else num.setAttribute('aria-describedby', hp.hid);
    };
    function apply(v) {
      if (!Number.isFinite(v)) { setErr('Enter a number.'); return; }
      const odd = (kind || (schema && schema[2])) === 'odd';
      if (odd && Math.round(v) % 2 === 0) { setErr(`${label} must be odd (you entered ${v}).`, Math.round(v) + 1 <= ui.max ? Math.round(v) + 1 : Math.round(v) - 1); return; }
      if (v < ui.min || v > ui.max) { setErr(`${label} must be between ${ui.min} and ${ui.max} (you entered ${v}).`, Math.min(ui.max, Math.max(ui.min, v))); return; }
      setErr('');
      setPath(cfg, path, v);
      // coupled behaviour of the Smoothing slider (§7.1)
      if (path === 'denoise.sigma') { if (v === 0) cfg.denoise.method = 'none'; else if (cfg.denoise.method === 'none') cfg.denoise.method = 'gaussian'; }
      changed();
    }
    slider.addEventListener('input', () => apply(Number(slider.value)));
    num.addEventListener('change', () => apply(num.value === '' ? NaN : Number(num.value)));
    refreshers.push(() => {
      const v = getPath(cfg, path);
      if (document.activeElement !== num && num.getAttribute('aria-invalid') !== 'true') num.value = String(v);
      slider.value = String(v);
      lab.textContent = labelFn ? labelFn() : `${label}${unit ? ` (${unit})` : ''}`;
    });
    return { el: wrap, inputs: [slider, num], path };
  }

  function selectField({ path, label, options, hint, num }) {
    const id = uid('sel'), hp = help(hint || `${label}.`, label);
    const sel = h('select', { class: 'select', id, 'aria-describedby': hp.hid }, options.map(([v, t]) => h('option', { value: String(v), text: t })));
    sel.addEventListener('change', () => { setPath(cfg, path, num ? Number(sel.value) : sel.value); changed(); });
    refreshers.push(() => { sel.value = String(getPath(cfg, path)); });
    return { el: h('div', { class: 'field' }, h('div', { class: 'field__row' }, h('label', { class: 'field__label', for: id, text: label }), hp.btn), sel, hp.hint), inputs: [sel], path };
  }

  function switchField({ path, label, hint }) {
    const id = uid('sw'), hp = help(hint || label, label);
    const cb = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id, 'aria-describedby': hp.hid });
    cb.addEventListener('change', () => { setPath(cfg, path, cb.checked); changed(); });
    refreshers.push(() => { cb.checked = !!getPath(cfg, path); });
    return { el: h('div', { class: 'field' }, h('div', { class: 'switch-field' }, h('label', { class: 'field__label', for: id, text: label }), h('span', { class: 'cluster' }, hp.btn, cb)), hp.hint), inputs: [cb], path };
  }

  // ---------------------------------------------------------------- Basic
  const presetId$ = uid('preset');
  const presetSel = h('select', { class: 'select', id: presetId$, 'aria-describedby': 'preset-desc preset-mod' });
  const customOpt = h('option', { value: '__custom', text: 'Custom', disabled: true, hidden: true });
  presetSel.append(...presetList().map(p => h('option', { value: p.id, text: p.label })), customOpt);
  const presetDesc = h('p', { class: 'field__hint', id: 'preset-desc' });
  const presetMod = h('p', { class: 'field__hint', id: 'preset-mod' });
  const resetBtn = h('button', { type: 'button', class: 'btn btn--sm', text: 'Reset to preset', on: { click: () => { const base = pid || lastPreset; const keepCal = cfg.calibration.umPerPixel; cfg = presetConfig(base, { umPerPixel: keepCal }); lastPreset = base; changed(); } } });
  let lastPreset = presetId;
  presetSel.addEventListener('change', () => {
    if (presetSel.value === '__custom') return;
    const keep = cfg.calibration.umPerPixel, keepSide = cfg.maxSide, keepInvert = cfg.invert, keepChannel = cfg.channel;
    cfg = presetConfig(presetSel.value, { umPerPixel: keep, maxSide: keepSide }); cfg.invert = keepInvert; cfg.channel = keepChannel;
    lastPreset = presetSel.value;
    changed();
  });
  refreshers.push(() => {
    const cur = matchPreset(cfg, cfg);
    if (cur) lastPreset = cur;
    const base = presetById(cur || lastPreset) || presetById(DEFAULT_PRESET);
    const modified = !cur;
    customOpt.hidden = !modified; customOpt.disabled = !modified;
    presetSel.value = modified ? '__custom' : cur;
    // option suffix for the Advisor suggestion (text, not only an icon)
    for (const o of presetSel.options) {
      const p = presetById(o.value);
      if (p) o.textContent = p.label + (suggested === p.id ? ' — suggested' : '');
    }
    presetDesc.textContent = base.description;
    presetMod.textContent = modified ? `Modified from “${base.short}”.` : '';
    resetBtn.hidden = !modified;
  });

  const minAreaLabel = () => (curScale > 1 ? 'Minimum object area (analysis px²)' : 'Minimum object area (px²)');
  const smooth = numField({ path: 'denoise.sigma', label: 'Smoothing (σ)', unit: 'px', hint: 'Reduces noise before thresholding. Too much merges nearby objects.' });
  const kernel = selectField({ path: 'denoise.ksize', label: 'Smoothing kernel (px)', num: true, options: [3, 5, 7, 9, 11].map(k => [k, `${k} px`]), hint: 'Median filter window. Odd sizes only.' });
  const minArea = numField({ path: 'morphology.minArea', label: 'Minimum object area', labelFn: minAreaLabel, hint: 'Objects smaller than this are removed. Measured in px² of the analysed image (after any downsampling).' });
  const keyHost = h('div', { class: 'stack' });
  const keyDefs = {
    threshold: () => numField({ path: 'threshold.value', label: 'Threshold value', unit: 'grey level 0–255', hint: 'Pixels brighter than this (after preprocessing) become foreground.' }),
    blockSize: () => numField({ path: 'threshold.blockSize', label: 'Neighbourhood size', unit: 'px, odd', hint: 'Window used to compute the local threshold. Must be odd.' }),
    alpha: () => numField({ path: 'instance.alpha', label: 'Separation strength (α)', hint: 'Fraction of the maximum distance used to seed the watershed. Higher splits more.' }),
    open: () => numField({ path: 'morphology.openRadius', label: 'Clean-up radius (opening)', unit: 'px', hint: 'Morphological opening radius; removes thin bridges and specks.' }),
  };
  let keyKind = null, keyField = null;
  const smoothHost = h('div', { class: 'stack' });
  refreshers.push(() => {
    const m = cfg.threshold.method, inst = cfg.instance.method;
    const kind = m === 'global' ? 'threshold' : (m === 'adaptiveMean' || m === 'adaptiveGaussian') ? 'blockSize' : inst === 'watershed' ? 'alpha' : 'open';
    if (kind !== keyKind) { keyKind = kind; keyField = keyDefs[kind](); keyHost.replaceChildren(keyField.el); refreshAll(); }
    const wantKernel = cfg.denoise.method === 'median';
    const first = smoothHost.firstChild, want = (wantKernel ? kernel : smooth).el;
    if (first !== want) smoothHost.replaceChildren(want);
    if (inst === 'watershed' && (m === 'otsu' || m === 'triangle')) { /* threshold read-out set via setThresholdUsed */ }
  });
  const thrNote = h('p', { class: 'field__hint', 'aria-live': 'off' });

  const basic = h('div', { class: 'stack' },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: presetId$, text: 'Method preset' }), presetSel, presetDesc, presetMod,
      h('div', { class: 'cluster' }, resetBtn)),
    smoothHost, minArea.el, keyHost, thrNote);

  // ---------------------------------------------------------------- Advanced
  const unused = (path, c) => {
    const m = c.threshold.method, d = c.denoise.method;
    switch (path) {
      case 'threshold.value': return m !== 'global';
      case 'threshold.blockSize': case 'threshold.C': return !(m === 'adaptiveMean' || m === 'adaptiveGaussian');
      case 'instance.alpha': case 'instance.smoothSigma': return c.instance.method !== 'watershed';
      case 'clahe.clipLimit': case 'clahe.tiles': return !c.clahe.enabled;
      case 'denoise.sigma': return !(d === 'gaussian' || d === 'bilateral');
      case 'denoise.ksize': return !(d === 'median' || d === 'bilateral');
      case 'background.radius': return c.background.method === 'none';
      default: return false;
    }
  };
  const ADV = [
    ['Input', [
      () => selectField({ path: 'channel', label: 'Analysis channel', options: P().METHODS.channel.map(v => [v, { luminance: 'Luminance', red: 'Red', green: 'Green', blue: 'Blue', max: 'Maximum of RGB' }[v]]) }),
      () => switchField({ path: 'invert', label: 'Invert (dark objects on bright background)', hint: 'Turn on when objects are darker than the background; every threshold here segments bright objects.' }),
      () => selectField({ path: 'maxSide', label: 'Resolution (longest side)', num: true, options: [[1024, '1024 px'], [2048, '2048 px (default)'], [4096, '4096 px — full resolution, slower, more memory']], hint: 'Larger images are downsampled to this longest side before analysis. Measurements are reported in original-image px.' })]],
    ['Background', [
      () => selectField({ path: 'background.method', label: 'Background correction', options: P().METHODS.background.map(v => [v, { none: 'None', tophat: 'Top-hat (subtract)', gaussianDivide: 'Gaussian divide' }[v]]) }),
      () => numField({ path: 'background.radius', label: 'Background radius', unit: 'px', hint: 'Should exceed the radius of the largest object, otherwise objects are removed.' })]],
    ['Smoothing', [
      () => selectField({ path: 'denoise.method', label: 'Smoothing method', options: P().METHODS.denoise.map(v => [v, { none: 'None', gaussian: 'Gaussian', median: 'Median', bilateral: 'Bilateral' }[v]]) }),
      () => numField({ path: 'denoise.sigma', label: 'Sigma', unit: 'px', hint: 'Gaussian standard deviation.' }),
      () => selectField({ path: 'denoise.ksize', label: 'Kernel size (px)', num: true, options: [3, 5, 7, 9, 11].map(k => [k, `${k} px`]), hint: 'Odd sizes only, so an even value cannot be entered.' })]],
    ['Contrast', [
      () => switchField({ path: 'clahe.enabled', label: 'CLAHE (contrast-limited adaptive histogram equalisation)', hint: 'Used for segmentation only; intensity measurements always use the unprocessed channel.' }),
      () => numField({ path: 'clahe.clipLimit', label: 'Clip limit', hint: 'Higher values amplify local contrast (and noise) more.' }),
      () => numField({ path: 'clahe.tiles', label: 'Tiles per side', hint: 'Grid size of the local histograms.' })]],
    ['Threshold', [
      () => selectField({ path: 'threshold.method', label: 'Threshold method', options: P().METHODS.threshold.map(v => [v, { global: 'Global', otsu: 'Otsu', triangle: 'Triangle', adaptiveMean: 'Adaptive mean', adaptiveGaussian: 'Adaptive Gaussian' }[v]]) }),
      () => numField({ path: 'threshold.value', label: 'Threshold value', unit: 'grey level', hint: 'Used by the global method only.' }),
      () => numField({ path: 'threshold.blockSize', label: 'Neighbourhood size', unit: 'px, odd', hint: 'Used by the adaptive methods only. Must be odd.' }),
      () => numField({ path: 'threshold.C', label: 'Offset (C)', unit: 'grey level', hint: 'Constant subtracted from the local mean (adaptive methods).' })]],
    ['Mask clean-up', [
      () => numField({ path: 'morphology.openRadius', label: 'Opening radius', unit: 'px', hint: 'Removes thin bridges and specks.' }),
      () => numField({ path: 'morphology.closeRadius', label: 'Closing radius', unit: 'px', hint: 'Closes small gaps inside objects.' }),
      () => switchField({ path: 'morphology.fillHoles', label: 'Fill holes', hint: 'Fill enclosed background holes inside objects.' }),
      () => numField({ path: 'morphology.minArea', label: 'Minimum object area', labelFn: minAreaLabel, hint: 'In px² of the analysed image.' }),
      () => switchField({ path: 'morphology.removeBorder', label: 'Remove objects touching the border', hint: 'Objects cut by the image edge are excluded.' })]],
    ['Separation', [
      () => selectField({ path: 'instance.method', label: 'Instance method', options: [['cc', 'Connected components'], ['watershed', 'Watershed (distance transform)']] }),
      () => numField({ path: 'instance.alpha', label: 'Separation strength (α)', hint: 'Watershed seed threshold as a fraction of the maximum distance.' }),
      () => numField({ path: 'instance.smoothSigma', label: 'Distance-map smoothing', unit: 'px', hint: 'Gaussian smoothing of the distance map before seeding.' })]],
  ];
  const advBody = h('div', { class: 'disclosure__body' });
  for (const [legend, makers] of ADV) {
    const legendEl = h('legend', { text: legend });
    const fs = h('fieldset', { class: 'fieldset stack stack--sm' }, legendEl);
    const note = h('p', { class: 'field__hint', hidden: true });
    const fields = makers.map(m => m());
    fs.append(...fields.map(f => f.el), note);
    advBody.append(fs);
    refreshers.push(() => {
      let anyUnused = false, allUnused = true;
      for (const f of fields) {
        const u = unused(f.path, cfg);
        for (const i of f.inputs) i.disabled = u;
        f.el.classList.toggle('is-unused', u);
        if (u) anyUnused = true; else allUnused = false;
      }
      legendEl.textContent = allUnused && fields.length ? `${legend} (not used by this preset)` : legend;
      note.hidden = !anyUnused; note.textContent = anyUnused ? 'Greyed-out controls are not used by the current settings.' : '';
    });
  }
  const calId = uid('cal');
  const calLine = h('p', { class: 'field__hint', id: calId });
  advBody.append(h('div', { class: 'fieldset stack stack--sm' }, h('strong', { text: 'Calibration' }), calLine,
    h('button', { type: 'button', class: 'btn btn--sm', text: 'Edit in metadata', on: { click: () => editMetadata() } })));
  refreshers.push(() => {
    const u = cfg.calibration.umPerPixel;
    calLine.textContent = u ? `Pixel size ${u} µm/px (read-only here; taken from image metadata).` : 'Pixel size: not calibrated (read-only here; set it in image metadata).';
  });
  const advanced = h('details', { class: 'disclosure', id: 'adv-params' }, h('summary', { text: 'Advanced parameters' }), advBody);
  advanced.addEventListener('toggle', () => { try { sessionStorage.setItem('msrl.adv', advanced.open ? '1' : '0'); } catch { /* storage unavailable */ } });
  try { advanced.open = sessionStorage.getItem('msrl.adv') === '1'; } catch { /* storage unavailable */ }

  root.append(heading, basic, advanced);
  refreshAll(); refreshAll();

  return {
    el: root, heading,
    getConfig: () => clone(cfg), getPresetId: () => pid,
    setConfig(c, p) { cfg = clone(c); lastPreset = p || matchPreset(cfg, cfg) || lastPreset; refreshAll(); refreshAll(); },
    setSuggested(id) { suggested = id; refreshAll(); },
    setScale(s) { curScale = s; refreshAll(); },
    setThresholdNote(text) { thrNote.textContent = text || ''; },
    focusHeading() { heading.focus(); },
    openAdvanced(focusId) { advanced.open = true; const el = focusId ? advBody.querySelector(focusId) : null; if (el) el.focus(); },
    /** Validate the whole config with the authoritative normalizeConfig; returns { ok, config, message }. */
    validate() { try { return { ok: true, config: P().normalizeConfig(cfg) }; } catch (e) { return { ok: false, message: e.message }; } },
  };
}
