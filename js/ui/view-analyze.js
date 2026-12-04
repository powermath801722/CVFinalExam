// js/ui/view-analyze.js — #/analyze/:imageId workspace (docs/ux-flows.md §6.3, journeys J2/J3): preset + parameters, Method
// Advisor suggestion, run/cancel via the status pill, image stage with overlay, objects table, QC, provenance, history.
import * as db from '../db.js';
import { advise } from '../advisor.js';
import { canonicalJSON, sha256Hex } from '../provenance.js';
import { h, fmt, userText, cleanText, short8, download, safeFileName, dateStamp, copyText } from './dom.js';
import { pageHeader, calibrationBadge, syntheticBadge, isSynthetic, unitNote, unitOf, actionButton, linkButton, gatedButton, makeDeferrer, errorBlock } from './common.js';
import { createParams } from './params.js';
import { createViewer } from './viewer.js';
import { createObjectsTable } from './objects-table.js';
import { makeTabs } from './tabs.js';
import { qcList, qcWarnings } from './qc-panel.js';
import { blobToCanvas } from './images.js';
import { presetConfig, presetById, presetList, matchPreset, describeConfig, clone, DEFAULT_PRESET, P } from './presets.js';
import { runAnalysis, saveResult, loadAnalysisLabels, reproduce } from './jobs.js';
import { mountPicker } from './picker.js';
import { needsInvert } from './polarity.js';
import { noticeHost } from './status.js';

const totalMs = t => (t && Number.isFinite(t.total) ? t.total : Object.values(t || {}).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0));

export async function mount(ctx, route, root) {
  if (!route.id) return mountPicker(ctx, 'analyze', root, false);
  const image = await db.getImage(route.id).catch(() => null);
  if (!image) return mountPicker(ctx, 'analyze', root, true);
  ctx.setCurrentImage(image);
  const name = cleanText(image.name, 60);
  const um = image.metadata.umPerPixel || null;
  const synthetic = isSynthetic(image);
  const disposers = [];
  let result = null, resultConfig = null, saved = null, stale = false, suggestion = null, running = false, loadedFromHistory = false;
  const deferrer = makeDeferrer(ctx);

  // ---- initial config (handoff from Compare / Validate, else the default preset)
  let initPreset = DEFAULT_PRESET, initCfg = null;
  if (ctx.handoff && ctx.handoff.imageId === image.id && ctx.handoff.presetId) { initPreset = ctx.handoff.presetId; }
  initCfg = presetConfig(initPreset, { umPerPixel: um });
  // Recovery hand-off ("Re-run" of an interrupted analysis): restore its exact configuration, then run it once the engine is ready.
  let autorun = false;
  if (ctx.handoff && ctx.handoff.imageId === image.id && ctx.handoff.config) {
    try { initCfg = P().normalizeConfig(ctx.handoff.config); initCfg.calibration.umPerPixel = um; initPreset = matchPreset(initCfg, initCfg) || initPreset; autorun = !!ctx.handoff.autorun; } catch { /* invalid stored config: fall back to the preset */ }
  }
  ctx.handoff = null;

  const params = createParams({
    config: initCfg, presetId: initPreset,
    editMetadata: () => ctx.navigate(`#/project/${image.projectId}#meta:${image.id}:umPerPixel`),
    onChange: () => { if (result) { stale = true; renderResultHeader(); } cfgErr.hidden = true; refreshRun(); updatePolarityHint(); params.setThresholdNote(''); },
  });
  const cfgErr = h('p', { class: 'field__error', role: 'alert', hidden: true });

  // ---- header
  const ph = pageHeader(image.name, {
    badges: [synthetic ? syntheticBadge() : null, h('span', { class: 'text-small tabular', text: `${image.width} × ${image.height} px` }), calibrationBadge(image)],
    actions: [linkButton('Compare', `#/compare/${encodeURIComponent(image.id)}`), linkButton('Morphometry', `#/morphometry/${encodeURIComponent(image.id)}`), linkButton('Validate', `#/validate/${encodeURIComponent(image.id)}`), linkButton('Project', `#/project/${encodeURIComponent(image.projectId)}`)],
  });
  ph.h1.setAttribute('dir', 'auto');
  const stepNames = ['Preprocess', 'Segment', 'Separate', 'Measure', 'Review'];
  const stepEls = stepNames.map((s, i) => h('li', null, h('button', { type: 'button', class: 'btn btn--ghost btn--sm', text: s, on: { click: () => scrollTo(i) } })));
  const steps = h('ol', { class: 'steps cluster', 'aria-label': 'Workflow steps' }, stepEls);
  const setStep = i => stepEls.forEach((li, k) => { const b = li.firstChild; if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  setStep(0);

  // ---- banners (view scoped)
  const st = ctx.status;
  const notes = noticeHost();
  if (!um) notes.set('uncal', { tone: 'info', title: 'Not calibrated', text: 'Not calibrated: lengths are in px and areas in px². Add the pixel size in the image metadata to report µm.', actions: [{ label: 'Edit metadata', onClick: () => ctx.navigate(`#/project/${image.projectId}#meta:${image.id}:umPerPixel`) }] });
  const darkOnBright = needsInvert(image.metadata);
  function updatePolarityHint() {
    const cfg = params.getConfig();
    notes.set('polarity', darkOnBright && !cfg.invert ? { tone: 'info', title: 'Polarity', text: 'This image has dark objects on a bright background. Turn on Advanced › Invert.', actions: [{ label: 'Turn on Invert', onClick: () => { const c = params.getConfig(); c.invert = true; params.setConfig(c); updatePolarityHint(); if (result) { stale = true; renderResultHeader(); } } }] } : null);
  }
  updatePolarityHint();

  // ---- stage
  const viewer = createViewer({
    alt: image.name,
    onPick: id => selectObject(id, true),
    onNext: dir => { const id = table.nextId(dir); if (id) selectObject(id, true); },
    onToggleOverlay: () => viewer.toggleOverlay(),
  });
  function selectObject(id, focusRow) {
    table.select(id, { focus: focusRow });
    const obj = result && result.objects.find(o => o.id === id);
    viewer.select(id, { obj });
    if (id) st.announce(`Object ${id} selected${obj ? `: area ${fmt.f(obj.area, 1)} ${unitOf(image) === 'µm' ? 'µm²' : 'px²'}` : ''}.`);
  }

  // ---- results
  const table = createObjectsTable({ unit: unitOf(image), unitNote: unitNote(image), synthetic, onSelect: id => { const obj = result && result.objects.find(o => o.id === id); viewer.select(id, { obj }); } });
  const summary = h('div', { class: 'stack stack--sm', 'aria-live': 'off' });
  const staleBar = h('div', { class: 'callout callout--warning', hidden: true }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
    h('div', { class: 'callout__body cluster' }, h('span', { text: 'Out of date — parameters changed since this result. Run again to update.' }), actionButton('Run again', () => run(), 'btn btn--sm btn--primary')));
  const noResult = h('p', { class: 'text-secondary' });
  const saveMsg = h('p', { class: 'text-small', role: 'status' });
  const exportCsv = actionButton('Export CSV', () => { if (!result) return; download(new Blob([table.csv()], { type: 'text/csv' }), `${safeFileName(image.name)}-objects-${dateStamp()}.csv`); });
  const saveBtn = actionButton('Save to archive', saveResultHandler, 'btn btn--primary');
  const validateBtn = actionButton('Open in Validate', () => { ctx.handoff = { imageId: image.id, result, config: resultConfig, saved }; ctx.navigate(`#/validate/${image.id}`); });
  const actionsRow = h('div', { class: 'cluster', hidden: true }, saveBtn, validateBtn, exportCsv);
  const objPanel = h('div', { class: 'stack stack--sm' }, table.el);
  const qcPanel = h('div', { class: 'stack' });
  const provPanel = h('div', { class: 'stack' });
  const histPanel = h('div', { class: 'stack' });
  const undoHost = h('div', { class: 'stack stack--sm' });
  const tabs = makeTabs([{ id: 'objects', label: 'Objects', panel: objPanel }, { id: 'quality', label: 'Quality', panel: qcPanel }, { id: 'prov', label: 'Provenance', panel: provPanel }, { id: 'history', label: 'History', panel: histPanel }], { label: 'Result sections' });
  const limits = h('p', { class: 'text-small text-secondary' }, `8-bit analysis · ${unitNote(image)} · Morphology describes shapes in the image, not biology. `, h('a', { href: '#/learn/limitations', text: 'Limitations' }));

  function renderResultHeader() {
    staleBar.hidden = !(result && stale);
    viewer.setStale(stale && !!result);
    objPanel.classList.toggle('is-stale', stale && !!result);
    summary.replaceChildren();
    if (!result) {
      noResult.textContent = 'No result yet. Choose a method and select Run analysis.' + (ctx.status.blockReason() === 'Image engine is still starting.' ? ' The image engine is still starting; you can adjust parameters meanwhile.' : '');
      summary.append(noResult); actionsRow.hidden = true; return;
    }
    const thr = result.threshold !== null && result.threshold !== undefined ? `Threshold used: ${fmt.f(result.threshold, 0)} (grey level 0–255)` : 'Threshold: adaptive (per pixel)';
    summary.append(
      h('p', { class: 'metric' }, h('span', { class: 'metric__label', text: 'Objects (algorithm count)' }), h('span', { class: 'metric__value', 'data-testid': 'object-count', text: fmt.int(result.count) })),
      h('p', { class: 'text-small tabular', text: `${thr} · Time: ${fmt.secs(totalMs(result.timings))} s${loadedFromHistory ? ' · loaded from archive' : ''}` }), staleBar);
    actionsRow.hidden = false;
    saveBtn.textContent = saved ? 'Save as new analysis' : 'Save to archive';
    saveBtn.disabled = loadedFromHistory && false;
  }

  function setResult(res, cfg, { fromHistory = false, rec = null } = {}) {
    result = res; resultConfig = cfg; stale = false; loadedFromHistory = fromHistory; saved = rec; saveMsg.textContent = '';
    viewer.setResult(res);
    table.setObjects(res.objects, unitOf(image), unitNote(image));
    qcPanel.replaceChildren(h('h3', { class: 'card__title', text: 'Image quality (possible issues)' }), qcWarnings(res.qc), qcList(res.qc), h('p', { class: 'text-caption text-secondary', text: 'QC thresholds are heuristics, not verdicts. Focus is not judged in absolute terms: rank images within a project (Quality view).' }));
    renderProv(res, cfg);
    setStep(4);
    notes.set('downsample', res.scale > 1 ? { tone: 'info', title: 'Downsampled', text: `Analysed at ${res.width} × ${res.height} px (downsampled by a factor of ${fmt.f(res.scale, 2)} from ${image.width} × ${image.height} px). Measurements are reported in original-image px.`, actions: [{ label: 'Change resolution', onClick: () => { params.openAdvanced('#adv-params select'); const s = document.getElementById('adv-params'); if (s) s.scrollIntoView(); } }] } : null);
    if (cfg.threshold.method === 'otsu' || cfg.threshold.method === 'triangle') params.setThresholdNote(`${cfg.threshold.method === 'otsu' ? 'Otsu' : 'Triangle'} chose ${fmt.f(res.threshold, 0)}.`);
    params.setScale(res.scale || 1);
    renderResultHeader();
    renderHistory();
  }

  async function renderProv(res, cfg) {
    const jsonText = JSON.stringify(cfg, null, 2);
    const cfgHash = await sha256Hex(canonicalJSON(cfg)).catch(() => '—');
    const copyMsg = h('span', { class: 'text-small', role: 'status' });
    provPanel.replaceChildren(
      h('div', { class: 'cluster cluster--between' }, h('h3', { class: 'card__title', text: 'Effective configuration' }), actionButton('Copy config', async () => { copyMsg.textContent = (await copyText(jsonText)) ? 'Config copied.' : 'Could not copy.'; }, 'btn btn--sm'), copyMsg),
      h('pre', { class: 'code-block', tabindex: 0, 'aria-label': 'Effective configuration (read-only JSON)', text: jsonText }),
      h('dl', { class: 'qc-list' },
        h('dt', { text: 'Config hash (SHA-256)' }), h('dd', null, h('code', { class: 'hash', text: cfgHash })),
        h('dt', { text: 'Original SHA-256' }), h('dd', null, h('code', { class: 'hash', text: image.sha256 })),
        h('dt', { text: 'OpenCV' }), h('dd', { text: res.opencv || '—' }), h('dt', { text: 'Pipeline version' }), h('dd', { text: res.pipelineVersion || '—' }),
        h('dt', { text: 'Scale (original px per analysis px)' }), h('dd', { class: 'tabular', text: fmt.f(res.scale || 1, 3) }),
        h('dt', { text: 'Analysis size' }), h('dd', { class: 'tabular', text: `${res.width} × ${res.height} px` }),
        ...Object.entries(res.timings || {}).flatMap(([k, v]) => [h('dt', { text: `Time — ${k}` }), h('dd', { class: 'tabular', text: `${fmt.secs(v)} s` })])));
  }

  // ---- run
  const runGate = gatedButton('Run analysis', { cls: 'btn btn--primary btn--block', reason: () => st.blockReason(), run: () => run() });
  function refreshRun() { runGate.refresh(); }
  disposers.push(ctx.onStatus(() => { refreshRun(); if (!result) renderResultHeader(); }));
  const cancelBtn = actionButton('Cancel', () => { ctx.cancelJob(); runGate.btn.focus(); }, 'btn btn--block');   // Cancel hides itself: focus moves to Run analysis
  cancelBtn.hidden = true;
  disposers.push(ctx.onStatus(() => { cancelBtn.hidden = !st.busy; }));

  async function run(over = {}) {
    if (running) return;
    const why = st.blockReason(); if (why) { st.announce(why); runGate.note.textContent = why; runGate.note.hidden = false; return; }
    if (over.maxSide) { const c = params.getConfig(); c.maxSide = over.maxSide; params.setConfig(c); }
    const c = params.getConfig(); c.calibration.umPerPixel = um;
    const v = (() => { try { return { ok: true, config: P().normalizeConfig(c) }; } catch (e) { return { ok: false, message: e.message }; } })();
    if (!v.ok) { cfgErr.textContent = v.message; cfgErr.hidden = false; params.openAdvanced(); return; }
    cfgErr.hidden = true; running = true; ctx.acknowledge();
    const out = await runAnalysis(ctx, { blob: image.blob, config: v.config, title: `Analyzing “${name}”`, width: image.width, height: image.height, retry: o => run(o), imageId: image.id, imageName: image.name });
    running = false;
    if (out.result) {
      const res = out.result;
      setResult(res, res.config || v.config);
      st.completeJob(`Analysis complete: ${fmt.int(res.count)} objects measured in ${fmt.secs(totalMs(res.timings))} s. Units: ${unitNote(image)}.`);
    }
  }
  ctx.runAgain = () => run();
  ctx.focusParams = () => params.focusHeading();

  async function saveResultHandler() {
    if (!result) return;
    saveBtn.setAttribute('aria-busy', 'true');
    try {
      const rec = await saveResult(ctx, { image, result, config: resultConfig });
      saved = rec;
      const t = `Saved as analysis #${short8(rec.id)} · config ${short8(rec.configHash)} · output ${short8(rec.outputHash)}.${rec.__persistNote ? ' ' + rec.__persistNote : ''}`;
      saveMsg.textContent = t; st.announce(t); renderResultHeader(); renderHistory();
    } catch (e) { st.failFrom(e, { verb: 'save' }, { retry: () => saveResultHandler() }); }
    saveBtn.removeAttribute('aria-busy');
  }

  // ---- history
  async function renderHistory() {
    let list;
    try { list = (await db.listAnalyses({ imageId: image.id })).reverse(); } catch (e) { histPanel.replaceChildren(errorBlock('history', e, renderHistory, ctx)); return; }
    const hidden = renderHistory.hidden || (renderHistory.hidden = new Set());
    list = list.filter(a => !hidden.has(a.id));
    const heading = h('h3', { class: 'card__title', tabindex: '-1', text: 'Saved analyses of this image' });
    if (!list.length) { histPanel.replaceChildren(undoHost, heading, h('p', { class: 'text-secondary', text: 'No saved analyses for this image yet. Run an analysis and select Save to archive.' })); return; }
    const reproMsg = h('p', { class: 'text-small', role: 'status' });
    const ul = h('ul', { class: 'list', 'aria-label': 'Saved analyses' }, list.map(a => {
      const li = h('li', { class: 'list__item', dataset: { id: a.id } },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title tabular', text: `#${short8(a.id)} · ${fmt.date(a.created)} · ${describeConfig(a.config)}` }),
          h('div', { class: 'list__meta tabular', text: `${fmt.int(a.count)} objects · config ${short8(a.configHash)}` })),
        h('div', { class: 'cluster' },
          actionButton('Load', async () => {
            try {
              const l = await loadAnalysisLabels(a);
              const cfg = a.config;
              params.setConfig(cfg, matchPreset(cfg, cfg));
              setResult({ labels: l.labels, width: l.width, height: l.height, scale: a.scale || 1, count: a.count, objects: a.objects || [], qc: a.qc || {}, threshold: a.threshold ?? null, timings: a.timings || {}, processed: null, config: cfg, opencv: a.versions && a.versions.opencv, pipelineVersion: a.versions && a.versions.pipeline }, cfg, { fromHistory: true, rec: a });
              st.announce(`Loaded analysis #${short8(a.id)}.`);
            } catch (e) { st.failFrom(e, { verb: 'read' }); }
          }, 'btn btn--sm'),
          actionButton('Reproduce', async () => {
            const why = st.blockReason(); if (why) { reproMsg.textContent = why; return; }
            const r = await reproduce(ctx, a, image);
            if (r && r.text) reproMsg.textContent = r.text;
          }, 'btn btn--sm'),
          actionButton('Delete', () => deleteAnalysis(a, li), 'btn btn--sm')));
      return li;
    }));
    histPanel.replaceChildren(undoHost, heading, ul, reproMsg);
  }
  async function deleteAnalysis(a, li) {
    const hidden = renderHistory.hidden || (renderHistory.hidden = new Set());
    const sib = li.nextElementSibling || li.previousElementSibling;
    hidden.add(a.id); li.remove();
    const f = sib ? sib.querySelector('button') : histPanel.querySelector('h3'); if (f) f.focus();
    await deferrer.defer({ message: `Analysis #${short8(a.id)} deleted.`, undoLabel: 'Undo Delete Analysis', host: undoHost,
      commit: async () => { await db.deleteAnalysis(a.id); hidden.delete(a.id); if (saved && saved.id === a.id) saved = null; ctx.refreshStorage(); },
      onUndo: () => { hidden.delete(a.id); renderHistory(); const row = histPanel.querySelector(`[data-id="${a.id}"]`); const f = row && row.querySelector('button'); if (f) f.focus(); } });
  }

  // ---- advisor suggestion card
  const suggestHost = h('div', { class: 'stack' });
  function renderSuggestion() {
    suggestHost.replaceChildren();
    if (!suggestion) return;
    const t = suggestion.config.threshold && suggestion.config.threshold.method, i = suggestion.config.instance && suggestion.config.instance.method;
    const pid = `${t}+${i}`, preset = presetById(pid);
    params.setSuggested(preset ? pid : null);
    suggestHost.append(h('div', { class: 'callout callout--info', 'data-testid': 'advisor-card' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
      h('div', { class: 'callout__body stack stack--sm' },
        h('div', { class: 'callout__title', text: `Suggestion (confidence: ${suggestion.confidence}): ${preset ? preset.short : describeConfig(suggestion.config)}` }),
        h('details', { class: 'disclosure disclosure--plain' }, h('summary', { text: 'Reasons' }), h('div', { class: 'disclosure__body' }, h('ul', null, suggestion.reasons.map(r => h('li', { text: r }))))),
        h('p', { class: 'text-small', text: 'This is a starting point, not a validated choice.' }),
        h('div', { class: 'cluster' }, actionButton('Use suggestion', () => {
          const c = params.getConfig();
          for (const [k, v] of Object.entries(suggestion.config)) {
            if (k === '__proto__' || k === 'constructor') continue;
            c[k] = v && typeof v === 'object' ? { ...c[k], ...v } : v;
          }
          params.setConfig(c, matchPreset(c, c));
          if (result) { stale = true; renderResultHeader(); }
          updatePolarityHint(); st.announce('Suggestion applied to the parameters.');
        }, 'btn btn--sm btn--primary')))));
  }
  (async () => {
    try {
      const qc = await ctx.vc.qc(image.blob, presetConfig(DEFAULT_PRESET, { umPerPixel: um }));
      const md = { ...image.metadata, modality: image.metadata.modality === 'unspecified' ? '' : image.metadata.modality, polarity: image.metadata.polarity === 'unknown' ? '' : image.metadata.polarity };
      suggestion = advise(qc, md); renderSuggestion();
    } catch { /* the Advisor is optional; engine errors are shown by the status pill */ }
  })();

  // ---- layout
  function scrollTo(i) {
    const target = [params.heading, params.heading, params.heading, summary, summary][i];
    if (target) { target.scrollIntoView({ block: 'start' }); if (target === params.heading) params.focusHeading(); }
  }
  const paramsCard = h('section', { class: 'card', 'aria-labelledby': params.heading.id }, h('div', { class: 'card__body stack' }, params.el, cfgErr, runGate.btn, runGate.note, cancelBtn,
    actionButton('Reset to preset', () => { const p = params.getPresetId() || DEFAULT_PRESET; params.setConfig(presetConfig(p, { umPerPixel: um }), p); if (result) { stale = true; renderResultHeader(); } }, 'btn btn--sm')));
  const stageCard = h('section', { class: 'card', 'aria-label': 'Image stage' }, h('div', { class: 'card__body' }, viewer.el));
  const resultsCard = h('section', { class: 'card', 'aria-labelledby': 'res-h' }, h('div', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'res-h', text: 'Results' })),
    h('div', { class: 'card__body stack' }, summary, actionsRow, saveMsg, tabs.el, limits));
  root.append(ph.el, notes.el, steps, suggestHost,
    h('div', { class: 'analyze-layout' }, h('div', { class: 'stack' }, paramsCard), stageCard, resultsCard));
  renderResultHeader();

  // image decode (skeleton until done)
  try {
    const { canvas, width, height } = await blobToCanvas(image.blob);
    viewer.setOriginal(canvas, width, height, um);
  } catch (e) {
    st.fail('decode', { name: image.name });
  }

  // Mod+Enter runs the analysis (ignored inside textareas)
  const onKey = ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter' && !(ev.target && ev.target.tagName === 'TEXTAREA')) { ev.preventDefault(); runGate.btn.click(); } };
  document.addEventListener('keydown', onKey); disposers.push(() => document.removeEventListener('keydown', onKey));
  renderHistory();
  // release cached overlay canvases when the user clears temporary processing resources (Archive › Recovery)
  disposers.push(ctx.addReleaser(() => viewer.releaseCaches()));
  if (autorun) { st.announce('Re-running the interrupted analysis with its saved settings.'); ctx.vc.init().then(() => run()).catch(() => { /* engine error is shown by the status pill */ }); }

  return {
    title: `Analyze — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Project', href: `#/project/${image.projectId}` }, { label: name }, { label: 'Analyze' }],
    dispose() { deferrer.commit(); disposers.forEach(f => f()); viewer.dispose(); ctx.runAgain = null; ctx.focusParams = null; },
  };
}
