// js/ui/view-project.js — #/project/:id image library, metadata inspector, import (docs/ux-flows.md §6.2).
import * as db from '../db.js';
import { h, fmt, userText, cleanText, uid, plural } from './dom.js';
import { pageHeader, emptyState, actionButton, linkButton, loadingBlock, errorBlock, isSynthetic, syntheticBadge, makeDeferrer } from './common.js';
import { openDialog } from './dialogs.js';
import { menuButton } from './menu.js';
import { importFiles, thumbCanvas } from './images.js';
import { addSamples, exportToFile } from './actions.js';
import { exportDialog, deleteDialog, renameDialog } from './view-projects.js';

const MODALITY = ['Fluorescence', 'Brightfield', 'Phase contrast', 'DIC', 'Other'];
const POLARITY = ['Bright objects on dark', 'Dark objects on bright'];
const CAL_SRC = ['Stage micrometer', 'Microscope metadata', 'Manufacturer nominal', 'Other'];
const FIELD_SEL = ['Random', 'Systematic', 'Operator-chosen', 'Unknown'];

export async function mount(ctx, route, root) {
  const project = await db.getProject(route.id).catch(() => null);
  if (!project) {
    root.append(h('h1', { class: 'page-header__title', tabindex: '-1', text: 'Project not found' }),
      h('p', { text: 'That project is not in this browser’s archive. It may have been deleted, or the link came from another browser.' }), linkButton('Go to Projects', '#/', 'btn btn--primary'));
    return { title: 'Project not found', crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Not found' }] };
  }
  ctx.setCurrentProject(project.id);
  const name = cleanText(project.name, 60);
  let images = [], analysesBy = new Map(), blind = !!(await db.getSetting(`blind.${project.id}`, false));
  const selected = new Set(), hidden = new Set();
  let view = 'grid', filterGroup = '', filterRep = '', sortBy = 'date';
  const dispose = [];

  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: 'image/png,image/jpeg', multiple: true, tabindex: '-1', 'aria-hidden': 'true' });
  // Own-photo input: phone cameras deliver JPEG; the same importFiles() checks (PNG/JPEG, size, SHA-256) apply.
  const photoInput = h('input', { type: 'file', class: 'visually-hidden', accept: 'image/*', capture: 'environment', tabindex: '-1', 'aria-hidden': 'true', 'data-testid': 'photo-input' });
  const importBtn = actionButton('Import images…', () => fileInput.click(), 'btn btn--primary');
  const photoBtn = actionButton('Take a photo', () => photoInput.click(), 'btn', { 'data-testid': 'take-photo' });
  const sampleBtn = actionButton('Add samples', addSamplesHandler);
  const exportBtn = actionButton('Export project…', () => exportDialog(ctx, project, exportBtn));
  const blindId = uid('blind');
  const blindSw = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: blindId, checked: blind, on: { change: async () => { blind = blindSw.checked; await db.setSetting(`blind.${project.id}`, blind); ctx.status.announce(blind ? 'Blind mode on. Group information is hidden.' : 'Blind mode off.'); renderAll(); } } });
  const more = menuButton({ label: `More actions for ${name}`, items: [
    { label: 'Rename…', onSelect: op => renameDialog(ctx, project, op, async () => { const p = await db.getProject(project.id); if (p) { project.name = p.name; ph.h1.textContent = p.name; } }) },
    { label: 'Delete project…', onSelect: op => deleteDialog(ctx, project, op, null, { onDone: msg => { ctx.navigate('#/'); setTimeout(() => ctx.status.announce(msg), 50); } }) },
  ] });
  const ph = pageHeader(project.name, {
    subtitle: project.description || null,
    actions: [importBtn, photoBtn, sampleBtn, exportBtn, linkButton('Quantify', `#/quant/${encodeURIComponent(project.id)}`), linkButton('Quality', `#/qc/${encodeURIComponent(project.id)}`),
      h('span', { class: 'switch-field cluster' }, h('label', { class: 'field__label', for: blindId, text: 'Blind mode' }), blindSw), more.el],
  });
  ph.h1.setAttribute('dir', 'auto');
  const blindChip = h('span', { class: 'badge badge--info', hidden: true, text: 'Blind mode on' });
  ph.el.firstChild.append(blindChip);
  const deferrer = makeDeferrer(ctx);
  const undoHost = h('div', { class: 'stack stack--sm' });

  // ------------------------------------------------------------------ import
  const queue = h('ul', { class: 'list', 'aria-label': 'Import queue', hidden: true });
  const summary = h('p', { class: 'text-small', role: 'status' });
  const drop = h('div', { class: 'dropzone', role: 'button', tabindex: 0, 'aria-label': 'Drop 8-bit PNG or JPEG images here, or choose files' },
    h('strong', { text: 'Drop 8-bit PNG or JPEG images here, or choose files' }), h('span', { class: 'text-small', text: 'Files stay in this browser. Originals are never modified.' }));
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fileInput.click(); } });
  drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('is-dragover'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-dragover'));
  drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('is-dragover'); runImport([...ev.dataTransfer.files]); });
  fileInput.addEventListener('change', () => { const f = [...fileInput.files]; fileInput.value = ''; runImport(f); });
  photoInput.addEventListener('change', () => { const f = [...photoInput.files]; photoInput.value = ''; runImport(f); });

  async function runImport(files) {
    if (!files.length) return;
    queue.hidden = false; queue.replaceChildren();
    const rowFor = new Map();
    const set = (n, t) => {
      let li = rowFor.get(n);
      if (!li) { li = h('li', { class: 'list__item' }, h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(n, 60)), h('div', { class: 'list__meta', text: '' }))); rowFor.set(n, li); queue.append(li); }
      li.querySelector('.list__meta').textContent = t;
    };
    const last = images[images.length - 1];
    const carry = last ? { group: last.metadata.group, batch: last.metadata.batch, umPerPixel: last.metadata.umPerPixel, calibrationSource: last.metadata.calibrationSource } : {};
    try {
      const r = await importFiles(files, project.id, carry, set);
      const text = `Imported ${r.imported.length} of ${files.length} images.`;
      summary.textContent = text; ctx.status.announce(text);
      for (const f of r.failed) if (f.error && !['UnsupportedImageError', 'DecodeError'].includes(f.error.name)) ctx.status.failFrom(f.error, { name: f.name, verb: 'save' });
      if (r.imported.length) ctx.markHasData();
      await load(); ctx.refreshStorage();
    } catch (e) { ctx.status.failFrom(e, { verb: 'save' }); }
  }
  async function addSamplesHandler() {
    summary.textContent = 'Importing samples… 0 of 10';
    sampleBtn.setAttribute('aria-busy', 'true');
    try {
      const added = await addSamples(project.id, (i, n) => { summary.textContent = `Importing samples… ${i} of ${n}`; });
      const text = added.length ? `Sample images added: ${added.length} synthetic images with exact ground-truth masks.` : 'The samples are already in this project.';
      summary.textContent = text; ctx.status.announce(text);
      if (added.length) ctx.markHasData();
      await load(); ctx.refreshStorage();
    } catch (e) { summary.textContent = ''; ctx.status.failFrom(e, { verb: 'save' }); }
    sampleBtn.removeAttribute('aria-busy');
  }

  // ------------------------------------------------------------------ toolbar
  const gSel = h('select', { class: 'select', id: 'f-group', on: { change: () => { filterGroup = gSel.value; renderList(); } } });
  const rSel = h('select', { class: 'select', id: 'f-rep', on: { change: () => { filterRep = rSel.value; renderList(); } } });
  const sSel = h('select', { class: 'select', id: 'f-sort', on: { change: () => { sortBy = sSel.value; renderList(); } } },
    [['date', 'Date imported'], ['name', 'Name'], ['group', 'Group']].map(([v, t]) => h('option', { value: v, text: t })));
  const viewGroup = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Layout' });
  const vb = ['grid', 'list'].map(v => h('button', { type: 'button', class: 'segmented__item', role: 'radio', 'aria-checked': String(v === view), text: v === 'grid' ? 'Grid' : 'List', on: { click: () => { view = v; vb.forEach((b, i) => b.setAttribute('aria-checked', String(['grid', 'list'][i] === v))); renderList(); } } }));
  viewGroup.append(...vb);
  const selAll = h('input', { type: 'checkbox', id: 'sel-all', on: { change: () => { visible().forEach(i => (selAll.checked ? selected.add(i.id) : selected.delete(i.id))); renderList(); renderInspector(); } } });
  const toolbar = h('div', { class: 'cluster cluster--between' },
    h('div', { class: 'cluster' },
      h('span', { class: 'check' }, selAll, h('label', { for: 'sel-all', text: 'Select all' })),
      h('span', { class: 'field cluster', 'data-group': '1' }, h('label', { class: 'field__label', for: 'f-group', text: 'Group' }), gSel),
      h('span', { class: 'field cluster' }, h('label', { class: 'field__label', for: 'f-rep', text: 'Replicate' }), rSel),
      h('span', { class: 'field cluster' }, h('label', { class: 'field__label', for: 'f-sort', text: 'Sort' }), sSel)),
    viewGroup);

  const listHeading = h('h2', { class: 'card__title', tabindex: '-1', text: 'Images' });
  const listHost = h('div', { class: 'stack' });
  const inspector = h('section', { class: 'card', 'aria-labelledby': 'meta-h' });

  const visible = () => {
    let l = images.filter(i => !hidden.has(i.id));
    if (!blind && filterGroup) l = l.filter(i => i.metadata.group === filterGroup);
    if (filterRep) l = l.filter(i => (i.metadata.bioReplicate || '') === filterRep);
    const key = sortBy === 'name' ? i => i.name.toLowerCase() : sortBy === 'group' ? i => String(i.metadata.group).toLowerCase() : i => i.created;
    return l.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  };

  async function load() {
    try {
      images = await db.listImages(project.id);
      analysesBy = new Map();
      for (const a of await db.listAnalyses({ projectId: project.id })) analysesBy.set(a.imageId, (analysesBy.get(a.imageId) || 0) + 1);
    } catch (e) { listHost.replaceChildren(errorBlock('images', e, load, ctx)); return; }
    for (const id of [...selected]) if (!images.some(i => i.id === id)) selected.delete(id);
    renderAll();
  }
  function renderAll() {
    blindChip.hidden = !blind;
    const groups = [...new Set(images.map(i => i.metadata.group))].sort(), reps = [...new Set(images.map(i => i.metadata.bioReplicate || '').filter(Boolean))].sort();
    gSel.replaceChildren(h('option', { value: '', text: 'All groups' }), ...groups.map(g => h('option', { value: g, text: cleanText(g, 40) })));
    gSel.value = groups.includes(filterGroup) ? filterGroup : (filterGroup = '');
    rSel.replaceChildren(h('option', { value: '', text: 'All replicates' }), ...reps.map(g => h('option', { value: g, text: cleanText(g, 40) })));
    rSel.value = reps.includes(filterRep) ? filterRep : (filterRep = '');
    toolbar.querySelector('[data-group]').hidden = blind;
    renderList(); renderInspector();
  }

  function imageItem(img) {
    const label = `${cleanText(img.name, 60)}, ${img.metadata.modality && img.metadata.modality !== 'unspecified' ? img.metadata.modality : 'modality not set'}`;
    const cb = h('input', { type: 'checkbox', checked: selected.has(img.id), 'aria-label': `Select ${cleanText(img.name, 60)} for metadata editing`, on: { change: () => { cb.checked ? selected.add(img.id) : selected.delete(img.id); renderInspector(); } } });
    const thumbHost = h('span', { class: 'thumb-host' });
    thumbCanvas(img.blob, label).then(c => thumbHost.replaceChildren(c));
    const k = analysesBy.get(img.id) || 0;
    const chips = h('div', { class: 'cluster' },
      !blind && img.metadata.group !== 'unassigned' ? h('span', { class: 'badge badge--info' }, 'Group: ', userText(img.metadata.group, 20)) : null,
      img.metadata.bioReplicate ? h('span', { class: 'badge' }, 'Replicate: ', userText(img.metadata.bioReplicate, 20)) : null,
      isSynthetic(img) ? syntheticBadge() : null,
      img.metadata.umPerPixel ? h('span', { class: 'badge badge--calibrated' }, `✓ ${img.metadata.umPerPixel} µm/px`) : null);
    const open = h('a', { class: 'list__title', href: `#/analyze/${encodeURIComponent(img.id)}` }, userText(img.name, 60));
    const menu = menuButton({ label: `More actions for ${cleanText(img.name, 60)}`, items: [
      { label: 'Analyze', onSelect: () => ctx.navigate(`#/analyze/${img.id}`) },
      { label: 'Compare', onSelect: () => ctx.navigate(`#/compare/${img.id}`) },
      { label: 'Validate', onSelect: () => ctx.navigate(`#/validate/${img.id}`) },
      { label: 'Edit metadata', onSelect: () => { selected.clear(); selected.add(img.id); renderList(); renderInspector(true); } },
      { label: 'Delete…', onSelect: op => deleteImage(img, op) },
    ] });
    return h('li', { class: `card ${view === 'grid' ? 'image-card' : 'image-row'}`, dataset: { imageId: img.id } },
      h('div', { class: 'cluster' }, h('span', { class: 'check' }, cb), thumbHost, h('div', { class: 'list__main' }, open,
        h('div', { class: 'list__meta tabular', text: `${img.width} × ${img.height} px · ${k} analys${k === 1 ? 'is' : 'es'}` }), chips), menu.el));
  }
  function renderList() {
    const l = visible();
    selAll.checked = l.length > 0 && l.every(i => selected.has(i.id));
    if (!images.length) {
      listHost.replaceChildren(emptyState({ icon: '▦', title: 'No images in this project', text: 'Import 8-bit PNG or JPEG images, or add the synthetic samples.', actions: [actionButton('Import images…', () => fileInput.click(), 'btn btn--primary'), actionButton('Add samples', addSamplesHandler)] }));
      return;
    }
    const ul = h('ul', { class: view === 'grid' ? 'grid grid--auto image-list' : 'stack stack--sm image-list', 'aria-label': 'Images' }, l.map(imageItem));
    listHost.replaceChildren(ul);
    ctx.setImageCount && ctx.setImageCount(images.length);
  }

  async function deleteImage(img, opener) {
    const deps = { a: 0, n: 0, v: 0 };
    try { deps.a = (await db.listAnalyses({ imageId: img.id })).length; deps.n = (await db.listAnnotations(img.id)).length; deps.v = (await db.listValidations({ imageId: img.id })).length; } catch (e) { ctx.status.failFrom(e, { verb: 'read' }); return; }
    const nm = cleanText(img.name, 50);
    // Originals are never deleted without an explicit confirmation (no deferred "undo" deletion): confirm dialog, with Export first.
    const line = h('p', { class: 'text-small', role: 'status' });
    const dep = deps.a + deps.n + deps.v > 0 ? ` This also deletes ${plural(deps.a, 'analysis', 'analyses')}, ${plural(deps.n, 'annotation')} and ${plural(deps.v, 'validation')} of this image.` : '';
    const api = openDialog({ title: `Delete “${nm}”?`, destructive: true, opener,
      body: h('div', { class: 'stack' }, h('p', { text: `This permanently deletes the original image “${nm}” from this browser.${dep} This cannot be undone.` }),
        h('p', { text: 'Export the project first if you may need this image again.' }), line),
      buttons: [
        { label: 'Export first', value: 'export', onClick: async () => {
          line.textContent = 'Export started. You can delete after it finishes.';
          try { const r = await exportToFile(project.id, project.name); line.textContent = r.text; } catch (e) { line.textContent = ''; ctx.status.failFrom(e, { verb: 'read' }); }
          return false;
        } },
        { label: 'Cancel', value: null, autofocus: true },
        { label: 'Delete Image', kind: 'destructive', value: 'del', onClick: async () => { try { await db.deleteImage(img.id); } catch (e) { ctx.status.failFrom(e, { verb: 'delete' }); return false; } return undefined; } }],
      onClose: v => { if (v === 'del') { ctx.status.announce(`Image “${nm}” deleted.`); selected.delete(img.id); load().then(() => listHeading.focus()); ctx.refreshStorage(); } } });
    return api;
  }

  // ------------------------------------------------------------------ metadata inspector
  function renderInspector(focusFirst) {
    const sel = images.filter(i => selected.has(i.id));
    if (!sel.length) {
      inspector.replaceChildren(h('div', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'meta-h', text: 'Image metadata' })),
        h('div', { class: 'card__body' }, h('p', { class: 'text-secondary', text: 'Select one or more images (checkbox) to edit their metadata. This is the source of truth for replicates and calibration.' })));
      return;
    }
    const dirty = new Set();
    const value = k => { const vs = sel.map(i => i.metadata[k]); return vs.every(v => v === vs[0]) ? vs[0] : undefined; };
    const fields = [];
    function field(key, label, type, opts = {}) {
      const id = uid('m'), hid = uid('mh'), eid = uid('me'), v = value(key);
      const mixed = v === undefined && sel.length > 1;
      let ctl;
      const common = { id, 'aria-describedby': hid, on: { input: () => dirty.add(key), change: () => dirty.add(key) } };
      if (type === 'select') {
        ctl = h('select', { class: 'select', ...common }, h('option', { value: '', text: mixed ? 'Mixed' : '— not set —' }), ...opts.options.map(o => h('option', { value: o, text: o })));
        ctl.value = v === undefined || (v !== '' && !opts.options.includes(v)) ? '' : v;
        if (v && !opts.options.includes(v) && v !== 'unspecified' && v !== 'unknown' && v !== 'none') ctl.append(h('option', { value: v, text: cleanText(v, 40), selected: true }));
      } else if (type === 'textarea') {
        ctl = h('textarea', { class: 'textarea', maxlength: 4000, placeholder: mixed ? 'Mixed' : null, ...common }); ctl.value = v ?? '';
      } else {
        ctl = h('input', { class: 'input', type: type === 'number' ? 'number' : type, step: type === 'number' ? 'any' : null, min: type === 'number' ? '0' : null, placeholder: mixed ? 'Mixed' : null, autocomplete: 'off', ...common });
        ctl.value = v === undefined || v === null || v === 'unassigned' ? '' : String(v);
      }
      const err = h('p', { class: 'field__error', id: eid, hidden: true });
      const wrap = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id, text: label }), ctl, h('p', { class: 'field__hint', id: hid, text: opts.hint || '' }), err);
      fields.push({ key, ctl, err, type, wrap });
      return wrap;
    }
    const form = h('form', { class: 'stack', novalidate: true },
      field('modality', 'Modality', 'select', { options: MODALITY }),
      field('polarity', 'Polarity', 'select', { options: POLARITY, hint: 'Whether the objects are brighter or darker than the background. Dark objects on a bright background need Invert in Analyze.' }),
      field('channelNote', 'Channel / stain note', 'text'),
      field('objective', 'Objective', 'text'),
      field('na', 'NA', 'number', { hint: 'Numerical aperture (optional).' }),
      field('umPerPixel', 'Pixel size (µm/px)', 'number', { hint: 'Greater than 0. Leave empty if not calibrated: lengths are then reported in px.' }),
      field('calibrationSource', 'Calibration source', 'select', { options: CAL_SRC }),
      blind ? null : field('group', 'Group', 'text', { hint: 'Experimental group, e.g. Control or Treated.' }),
      field('bioReplicate', 'Biological replicate', 'text', { hint: 'The independent experimental unit (e.g. a culture or animal on a separate day). Statistics use this as n. Defaults to the image itself.' }),
      field('techReplicate', 'Technical replicate', 'text'),
      field('batch', 'Batch', 'text'),
      field('fieldSelection', 'Field selection', 'select', { options: FIELD_SEL }),
      field('acquired', 'Acquired (date)', 'date'),
      field('notes', 'Notes', 'textarea'));
    const msg = h('p', { class: 'text-small', role: 'status' });
    const save = h('button', { type: 'submit', class: 'btn btn--primary', text: 'Save metadata' });
    form.append(h('div', { class: 'cluster' }, save), msg);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const patch = {}; let firstBad = null;
      for (const f of fields) {
        f.err.hidden = true; f.ctl.removeAttribute('aria-invalid');
        if (!dirty.has(f.key)) continue;
        let v = f.ctl.value;
        if (f.key === 'umPerPixel' || f.key === 'na') {
          if (v.trim() === '') v = null; else { v = Number(v); if (!(Number.isFinite(v) && v > 0)) { f.err.textContent = `${f.key === 'na' ? 'NA' : 'Pixel size'} must be a number greater than 0.`; f.err.hidden = false; f.ctl.setAttribute('aria-invalid', 'true'); firstBad = firstBad || f.ctl; continue; } }
        } else if (f.key === 'group') v = v.trim() || 'unassigned';
        else if (f.type === 'select' && v === '' && ['modality', 'polarity', 'calibrationSource'].includes(f.key)) v = { modality: 'unspecified', polarity: 'unknown', calibrationSource: 'none' }[f.key];
        patch[f.key] = v;
      }
      if (firstBad) { firstBad.focus(); return; }
      if ('umPerPixel' in patch && patch.umPerPixel && !('calibrationSource' in patch) && sel.some(i => i.metadata.calibrationSource === 'none')) { /* source optional */ }
      if (!Object.keys(patch).length) { msg.textContent = 'No changes to save.'; return; }
      try {
        for (const i of sel) await db.updateImageMetadata(i.id, patch);
        const t = `Metadata saved for ${sel.length} image${sel.length === 1 ? '' : 's'}.`;
        msg.textContent = t; ctx.status.announce(t);
        const keep = new Set(selected); await load(); keep.forEach(id => selected.add(id)); renderList(); renderInspector(true);
        const m2 = inspector.querySelector('[role=status]'); if (m2) m2.textContent = t;
      } catch (e) { ctx.status.failFrom(e, { verb: 'save' }); }
    });
    inspector.replaceChildren(h('div', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'meta-h', text: `Image metadata — ${sel.length} selected` })), h('div', { class: 'card__body' }, form));
    if (focusFirst) { const f = form.querySelector('input,select,textarea'); if (f) f.focus(); }
    // deep link: #meta:<imageId>:<field>
    return fields;
  }

  root.append(ph.el, fileInput, photoInput, undoHost,
    h('div', { class: 'grid grid--sidebar project-layout' },
      h('div', { class: 'stack' }, drop, queue, summary, h('div', { class: 'card' }, h('div', { class: 'card__header' }, listHeading), h('div', { class: 'card__body stack' }, toolbar, listHost))),
      inspector));
  await load();
  const m = /^meta:([^:]+):?(.*)$/.exec(route.anchor || '');
  if (m && images.some(i => i.id === m[1])) {
    selected.clear(); selected.add(m[1]); renderList(); renderInspector();
    const num = inspector.querySelectorAll('input[type=number]')[1]; if (num && m[2] === 'umPerPixel') num.focus();
  }
  return { title: `Project — ${name}`, crumbs: [{ label: 'Projects', href: '#/' }, { label: name }], dispose() { deferrer.commit(); dispose.forEach(f => f()); }, leave: () => deferrer.commit() };
}
