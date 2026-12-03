// js/ui/view-projects.js — #/ Projects dashboard (docs/ux-flows.md §6.1): project cards, storage meter, engine card,
// New / Rename / Export / Delete dialogs, Import project…, Open sample project.
import * as db from '../db.js';
import { h, fmt, userText, cleanText, uid, plural } from './dom.js';
import { pageHeader, emptyState, actionButton, linkButton, loadingBlock, errorBlock, isSynthetic, syntheticBadge } from './common.js';
import { openDialog, discardGate } from './dialogs.js';
import { menuButton } from './menu.js';
import { createSampleProject, exportToFile, importFromFile } from './actions.js';

export async function mount(ctx, route, root) {
  const body = h('div', { 'aria-busy': 'true' }, loadingBlock('projects'));
  const unsub = [];
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: '.json,application/json', tabindex: '-1', 'aria-hidden': 'true', id: uid('imp') });
  const status = h('p', { class: 'text-secondary', role: 'status' });
  const newBtn = actionButton('New project', () => newProjectDialog(ctx, newBtn, load), 'btn btn--primary');
  const impBtn = actionButton('Import project…', () => fileInput.click());
  const ph = pageHeader('Projects', { subtitle: 'Start or resume work. Everything is stored in this browser; nothing is uploaded.', actions: [newBtn, impBtn] });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0]; fileInput.value = '';
    if (!f) return;
    status.textContent = 'Verifying originals…';
    try { const r = await importFromFile(f); status.textContent = r.text; ctx.status.announce(r.text); ctx.markHasData(); await load(); ctx.refreshStorage(); } catch (e) { status.textContent = ''; ctx.status.failFrom(e, { verb: 'import' }); }
  });
  root.append(ph.el, fileInput, status, body);

  async function load() {
    let projects;
    try { projects = await db.listProjects(); } catch (e) { body.replaceChildren(errorBlock('projects', e, load, ctx)); body.removeAttribute('aria-busy'); return; }
    const rows = await Promise.all(projects.map(async p => {
      const imgs = await db.listImages(p.id), an = await db.listAnalyses({ projectId: p.id });
      return { p, imgs, an, synthetic: imgs.length > 0 && imgs.every(isSynthetic) };
    }));
    body.removeAttribute('aria-busy');
    const side = h('div', { class: 'stack' }, storageCard(ctx), engineCard(ctx, unsub));
    if (!rows.length) {
      const opening = h('p', { class: 'text-secondary', role: 'status' });
      const sampleBtn = actionButton('Open sample project', async () => {
        sampleBtn.setAttribute('aria-busy', 'true'); sampleBtn.disabled = true;
        try {
          const r = await createSampleProject((i, n) => { opening.textContent = `Importing samples… ${i} of ${n}`; });
          ctx.markHasData();
          ctx.status.announce(`Sample project created: ${r.images.length} synthetic images with exact ground-truth masks.`);
          ctx.refreshStorage();
          ctx.navigate(`#/project/${r.project.id}`);
        } catch (e) { sampleBtn.disabled = false; sampleBtn.removeAttribute('aria-busy'); opening.textContent = ''; ctx.status.failFrom(e, { verb: 'save' }); }
      }, 'btn btn--primary');
      body.replaceChildren(h('div', { class: 'grid grid--sidebar' },
        h('div', { class: 'stack' }, emptyState({ icon: '▦', title: 'No projects yet', text: 'Create a project for your images, or open the synthetic sample project to explore the app with images that have exact ground truth.', actions: [sampleBtn, actionButton('New project', () => newProjectDialog(ctx, newBtn, load))] }), opening),
        side));
      return;
    }
    const grid = h('div', { class: 'grid grid--auto' }, rows.map(r => projectCard(ctx, r, load)));
    body.replaceChildren(h('div', { class: 'grid grid--sidebar' }, h('div', { class: 'stack' }, h('h2', { class: 'visually-hidden', text: 'Your projects' }), grid), side));
  }
  await load();
  return { title: 'Projects', crumbs: [{ label: 'Projects' }], dispose() { unsub.forEach(f => f()); } };
}

function projectCard(ctx, { p, imgs, an, synthetic }, reload) {
  const name = cleanText(p.name, 80);
  const link = h('a', { class: 'card card--interactive', href: `#/project/${encodeURIComponent(p.id)}`, 'aria-label': `Open project ${name}` },
    h('div', { class: 'card__header' }, h('h3', { class: 'card__title' }, userText(p.name, 60))),
    h('div', { class: 'card__body stack stack--sm' },
      p.description ? h('p', { class: 'text-secondary' }, userText(p.description, 140, 'span')) : null,
      h('p', { class: 'text-small tabular', text: `${imgs.length} image${imgs.length === 1 ? '' : 's'} · ${an.length} analys${an.length === 1 ? 'is' : 'es'}` }),
      h('p', { class: 'text-caption text-secondary', text: `Last modified ${fmt.date(p.updated || p.created)}` }),
      synthetic ? h('div', { class: 'cluster' }, syntheticBadge()) : null));
  const menu = menuButton({
    label: `More actions for ${name}`,
    items: [
      { label: 'Rename…', onSelect: op => renameDialog(ctx, p, op, reload) },
      { label: 'Export…', onSelect: op => exportDialog(ctx, p, op) },
      { label: 'Delete…', onSelect: op => deleteDialog(ctx, p, op, reload) },
    ],
  });
  return h('div', { class: 'card-wrap' }, link, h('div', { class: 'card-menu' }, menu.el));
}

function storageCard(ctx) {
  const meter = h('meter', { class: 'meter', min: 0, max: 1, value: 0, 'aria-label': 'Storage used' });
  const t1 = h('p', { class: 'text-small', text: 'Reading storage estimate…' });
  const t2 = h('p', { class: 'text-small text-secondary' });
  db.storageInfo().then(s => {
    if (s.fraction != null) { meter.value = s.fraction; t1.textContent = `Using ${fmt.bytes(s.usage)} of ${fmt.bytes(s.quota)} available to this site (${(s.fraction * 100).toFixed(s.fraction < 0.01 ? 2 : 0)}%).`; }
    else t1.textContent = 'This browser does not report a storage estimate.';
    t2.textContent = `Storage mode: ${s.persisted ? 'Persistent' : 'Best-effort (can be cleared by the browser)'}`;
  }).catch(() => { t1.textContent = 'Storage estimate unavailable.'; });
  return h('section', { class: 'card', 'aria-labelledby': 'stor-h' }, h('div', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'stor-h', text: 'Storage' })),
    h('div', { class: 'card__body stack stack--sm' }, meter, t1, t2, linkButton('Manage storage', '#/archive#storage', 'btn btn--sm')));
}

function engineCard(ctx, unsub) {
  const lab = h('p', { class: 'text-small' }), ver = h('p', { class: 'text-small tabular' }), heap = h('p', { class: 'text-small tabular' }), warn = h('div');
  const upd = () => {
    const s = ctx.status, d = s.derive(), i = s.engineInfo || {};
    lab.textContent = `Image engine: ${d.key === 'ready' || d.key === 'storage' ? 'Ready' : d.label}`;
    ver.textContent = i.opencv ? `OpenCV ${i.opencv} · pipeline ${i.pipelineVersion}` : 'OpenCV not loaded yet';
    const hp = ctx.vc && ctx.vc.info && ctx.vc.info.heap;
    heap.textContent = Number.isFinite(hp) ? `Heap ${Math.round(hp / 1048576)} MB` : 'Heap —';
    warn.replaceChildren();
    if (Number.isFinite(hp) && hp > 768 * 1048576) warn.append(h('p', { class: 'text-small text-warning', text: 'High memory use. Restart the engine if analyses slow down.' }), actionButton('Restart engine', () => ctx.restartEngine(), 'btn btn--sm'));
  };
  upd(); unsub.push(ctx.onStatus(upd));
  return h('section', { class: 'card', 'aria-labelledby': 'eng-h' }, h('div', { class: 'card__header' }, h('h2', { class: 'card__title', id: 'eng-h', text: 'Engine' })),
    h('div', { class: 'card__body stack stack--sm' }, lab, ver, heap, warn, actionButton('Restart engine', () => ctx.restartEngine(), 'btn btn--sm')));
}

// ---------------------------------------------------------------------------------------------------- dialogs
export function newProjectDialog(ctx, opener, reload) {
  const nid = uid('pn'), eid = uid('pe'), did = uid('pd');
  const name = h('input', { class: 'input', id: nid, maxlength: 80, autocomplete: 'off', 'aria-describedby': eid, required: true });
  const err = h('p', { class: 'field__error', id: eid, hidden: true, text: 'Enter a project name.' });
  const desc = h('textarea', { class: 'textarea', id: did, maxlength: 2000 });
  const gate = discardGate(() => name.value.trim() !== '' || desc.value.trim() !== '');
  const api = openDialog({
    title: 'New project', opener,
    body: h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', { class: 'field__label', for: nid, text: 'Name (required, 1–80 characters)' }), name, err),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: did, text: 'Description (optional)' }), desc)),
    buttons: [
      { label: 'Cancel', value: null, onClick: gate.onCancel },
      { label: 'Create', kind: 'primary', value: 'create', onClick: async () => {
        const n = name.value.trim();
        if (!n || n.length > 80) { err.hidden = false; name.setAttribute('aria-invalid', 'true'); name.focus(); return false; }
        try { const p = await db.createProject({ name: n, description: desc.value.trim() }); ctx.markHasData(); api.created = p; } catch (e) { ctx.status.failFrom(e, { verb: 'save' }); return true; }
        return undefined;
      } },
    ],
    onClose: v => { if (v === 'create' && api.created) { ctx.status.announce(`Project “${cleanText(api.created.name, 60)}” created.`); ctx.navigate(`#/project/${api.created.id}`); } },
  });
  gate.attach(api);
  return api;
}

export function renameDialog(ctx, p, opener, reload) {
  const nid = uid('rn'), eid = uid('re');
  const name = h('input', { class: 'input', id: nid, maxlength: 80, value: p.name, autocomplete: 'off', 'aria-describedby': eid });
  const err = h('p', { class: 'field__error', id: eid, hidden: true, text: 'Enter a project name.' });
  const gate = discardGate(() => name.value !== p.name);
  const api = openDialog({
    title: 'Rename project', opener,
    body: h('div', { class: 'field' }, h('label', { class: 'field__label', for: nid, text: 'Name' }), name, err),
    buttons: [
      { label: 'Cancel', value: null, onClick: gate.onCancel },
      { label: 'Rename', kind: 'primary', value: 'ok', onClick: async () => {
        const n = name.value.trim();
        if (!n || n.length > 80) { err.hidden = false; name.setAttribute('aria-invalid', 'true'); name.focus(); return false; }
        try { await db.updateProject(p.id, { name: n }); } catch (e) { ctx.status.failFrom(e, { verb: 'save' }); }
        return undefined;
      } },
    ],
    onClose: v => { if (v === 'ok') { ctx.status.announce('Project renamed.'); reload(); } },
  });
  gate.attach(api);
}

export function exportDialog(ctx, p, opener, { onDone } = {}) {
  const note = h('p', { class: 'text-small', text: 'Export packages include original images, image metadata and notes (for example dates and names you typed). Remove identifying information before sharing. The file is created on this device; nothing is uploaded.' });
  const result = h('p', { class: 'text-small', role: 'status' });
  openDialog({
    title: `Export “${cleanText(p.name, 50)}”`, opener, body: h('div', { class: 'stack' }, note, result),
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Export', kind: 'primary', value: 'export', onClick: async (ev, api) => {
        const b = ev.currentTarget; b.setAttribute('aria-busy', 'true');
        try { const r = await exportToFile(p.id, p.name); ctx.status.announce(r.text); if (onDone) onDone(r); } catch (e) { b.removeAttribute('aria-busy'); api.close(null); ctx.status.failFrom(e, { verb: 'read' }); return false; }
        return undefined;
      } },
    ],
  });
}

export async function deleteDialog(ctx, p, opener, reload, { onDone } = {}) {
  let c;
  try {
    const imgs = await db.listImages(p.id);
    const [an, ann, val] = [await db.listAnalyses({ projectId: p.id }), 0, 0];
    let annotations = 0; for (const i of imgs) annotations += (await db.listAnnotations(i.id)).length;
    const vals = (await db.listValidations({ projectId: p.id })).length;
    c = { i: imgs.length, a: an.length, n: annotations, v: vals };
  } catch (e) { ctx.status.failFrom(e, { verb: 'read' }); return; }
  const name = cleanText(p.name, 60);
  const line = h('p', { class: 'text-small', role: 'status' });
  const empty = c.i === 0 && c.a === 0 && c.n === 0;
  const buttons = [];
  if (!empty) buttons.push({ label: 'Export first', value: 'export', onClick: async (ev, api) => {
    line.textContent = 'Export started. You can delete after it finishes.';
    try { const r = await exportToFile(p.id, p.name); line.textContent = r.text; } catch (e) { line.textContent = ''; ctx.status.failFrom(e, { verb: 'read' }); }
    return false;
  } });
  buttons.push({ label: 'Cancel', value: null, autofocus: true });
  buttons.push({ label: 'Delete Project', kind: 'destructive', value: 'delete', onClick: async () => {
    try { await db.deleteProject(p.id); } catch (e) { ctx.status.failFrom(e, { verb: 'delete' }); return false; }
    return undefined;
  } });
  const api = openDialog({
    title: `Delete “${name}”?`, destructive: true, opener,
    body: h('div', { class: 'stack' },
      h('p', { text: empty ? 'This project is empty.' : `This permanently deletes ${plural(c.i, 'image')}, ${plural(c.a, 'analysis', 'analyses')}, ${plural(c.n, 'annotation')} and ${plural(c.v, 'validation')} stored in this browser. This cannot be undone.` }),
      empty ? null : h('p', { text: 'Export the project first if you may need it again.' }), line),
    buttons,
    onClose: v => {
      if (v === 'delete') {
        const msg = `Project “${name}” deleted.`;
        ctx.status.announce(msg); ctx.refreshStorage();
        if (onDone) onDone(msg); else { reload(); const h1 = document.querySelector('main h1'); if (h1) h1.focus(); }
      }
    },
  });
  return api;
}
