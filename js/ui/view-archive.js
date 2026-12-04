// js/ui/view-archive.js — #/archive storage, export/import (.msrl.json), integrity verification, audit trail, reset.
// IndexedDB is evictable: export is the only durable copy. Reset needs a typed RESET confirmation.
import * as db from '../db.js';
import { h, fmt, userText, cleanText, short8, uid, mount as mountNodes, plural } from './dom.js';
import { pageHeader, emptyState, actionButton, linkButton, loadingBlock, errorBlock } from './common.js';
import { dataTable } from './tables.js';
import { openDialog } from './dialogs.js';
import { importFromFile, exportToFile } from './actions.js';
import { reproduce } from './jobs.js';
import { exportDialog } from './view-projects.js';
import { TROUBLESHOOTING_URL, mb } from './recovery.js';
import { computePanel } from './compute-panel.js';

export async function mount(ctx, route, root) {
  const st = ctx.status, disposers = [];
  const ph = pageHeader('Archive', { subtitle: 'Back up, restore and verify what is stored in this browser. Nothing is uploaded.' });
  const histHost = h('section', { class: 'card stack', id: 'history', 'aria-labelledby': 'ar-hist-h' });
  const storageHost = h('section', { class: 'card stack', id: 'storage', 'aria-labelledby': 'ar-storage-h' });
  const exportHost = h('section', { class: 'card stack', id: 'export', 'aria-labelledby': 'ar-export-h' });
  const verifyHost = h('section', { class: 'card stack', id: 'verify', 'aria-labelledby': 'ar-verify-h' });
  const offlineHost = h('section', { class: 'card stack', id: 'offline', 'aria-labelledby': 'ar-offline-h', 'data-testid': 'offline-readiness' });
  const recoveryHost = h('section', { class: 'card stack', id: 'recovery', 'aria-labelledby': 'ar-rec-h' });
  const resetHost = h('section', { class: 'card stack', id: 'reset', 'aria-labelledby': 'ar-reset-h' });
  const msg = h('p', { class: 'text-small', role: 'status' });
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: '.json,application/json', tabindex: '-1', 'aria-hidden': 'true', id: uid('imp') });
  const heading = (id, text) => h('h2', { class: 'card__title', id, tabindex: '-1', text });
  root.append(ph.el, fileInput, msg, histHost, exportHost, verifyHost, storageHost, offlineHost, recoveryHost, resetHost);

  // ----- storage
  async function loadStorage() {
    let info; try { info = await db.storageInfo(); } catch (e) { storageHost.replaceChildren(heading('ar-storage-h', 'Storage'), errorBlock('storage information', e, loadStorage, ctx)); return; }
    const pctTxt = info.fraction != null ? `${fmt.f(info.fraction * 100, 1)}% of the browser’s allowance` : 'usage not reported by this browser';
    const bar = info.fraction != null ? h('progress', { class: 'progress', max: '100', value: String(Math.round(info.fraction * 100)), 'aria-label': 'Storage used' }) : null;
    const persistBtn = info.persisted ? null : actionButton('Request persistent storage', async () => {
      const ok = await db.requestPersistence();
      msg.textContent = ok ? 'Persistent storage granted.' : 'The browser did not grant persistent storage. Export your projects regularly.';
      st.announce(msg.textContent); loadStorage(); ctx.refreshStorage();
    });
    mountNodes(storageHost, heading('ar-storage-h', 'Storage'),
      h('p', { class: 'text-small', text: `Used ${info.usage != null ? fmt.bytes(info.usage) : '—'} of ${info.quota != null ? fmt.bytes(info.quota) : '—'} (${pctTxt}).` }), bar,
      h('p', { class: 'text-small', text: info.persisted ? 'Persistent storage is granted. This makes automatic clearing less likely, but export regularly anyway.' : 'Storage is best-effort: the browser can evict this data under storage pressure or when site data is cleared. Export your projects.' }),
      info.warning ? h('p', { class: 'callout callout--warning', role: 'status', text: 'Storage is more than 80% full. Export and then delete projects you no longer need.' }) : null, persistBtn);
  }

  // ----- export / import
  async function loadExport() {
    let projects; try { projects = await db.listProjects(); } catch (e) { exportHost.replaceChildren(heading('ar-export-h', 'Export and import'), errorBlock('projects', e, loadExport, ctx)); return; }
    const expCounts = new Map();
    if (typeof db.listExperiments === 'function') for (const p of projects) { try { const n = (await db.listExperiments({ projectId: p.id })).length; if (n) expCounts.set(p.id, n); } catch { /* shown without count */ } }
    const list = projects.length ? h('ul', { class: 'list', 'aria-label': 'Projects to export' }, projects.map(p => h('li', { class: 'list__item' },
      h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(p.name, 60)), h('div', { class: 'list__meta', text: `Created ${fmt.date(p.created)}${expCounts.has(p.id) ? ` · ${plural(expCounts.get(p.id), 'Edge Lab experiment')} included in the export` : ''}` })),
      actionButton('Export…', ev => exportDialog(ctx, p, ev.currentTarget, { onDone: () => loadHistory() }), 'btn btn--sm', { 'aria-label': `Export project ${cleanText(p.name, 40)}` })))) : h('p', { class: 'text-secondary', text: 'No projects in this browser yet.' });
    exportHost.replaceChildren(heading('ar-export-h', 'Export and import'),
      h('p', { class: 'text-small', text: 'An export is one .msrl.json file holding originals, analyses, masks, validations, Edge Lab experiments (input copy, edge PNG, thresholds, timings) and the audit trail, with SHA-256 hashes that are checked again on import. Packages also contain image metadata and notes: remove identifying information before sharing.' }),
      list, h('div', { class: 'cluster' }, actionButton('Import a project file…', () => fileInput.click())));
  }
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0]; fileInput.value = '';
    if (!f) return;
    msg.textContent = 'Verifying originals…';
    try { const r = await importFromFile(f); msg.textContent = r.text; st.announce(r.text); ctx.markHasData(); ctx.refreshStorage(); await Promise.all([loadExport(), loadHistory(), loadStorage()]); }
    catch (e) { msg.textContent = ''; st.failFrom(e, { verb: 'import' }); }
  });

  // ----- verify
  const verifyOut = h('div', { class: 'stack', 'aria-live': 'polite' });
  const verifyBtn = actionButton('Verify archive', async ev => {
    const b = ev.currentTarget; b.setAttribute('aria-busy', 'true'); verifyOut.replaceChildren(h('p', { class: 'text-secondary', text: 'Re-hashing stored images and masks…' }));
    try {
      const r = await db.verifyArchive();
      if (r.ok) { verifyOut.replaceChildren(h('p', { class: 'callout callout--success', role: 'status', text: `All ${fmt.int(r.checked)} checked items match their recorded SHA-256 hashes (${r.details.images} images, ${r.details.analyses} analyses, ${r.details.annotations} masks).` })); st.announce('Archive verified: no problems found.'); }
      else {
        verifyOut.replaceChildren(h('p', { class: 'callout callout--warning', role: 'alert', text: `${r.problems.length} problem${r.problems.length === 1 ? '' : 's'} found among ${fmt.int(r.checked)} checked items. Export what you can and re-import originals if available.` }),
          dataTable({ caption: 'Integrity problems', label: 'Integrity problems', columns: [{ key: 'entity', label: 'Kind' }, { key: 'id', label: 'Record', fmt: v => short8(String(v)) }, { key: 'message', label: 'Problem' }], rows: r.problems }).el);
        st.announce(`Archive verification found ${r.problems.length} problems.`);
      }
      loadHistory();
    } catch (e) { verifyOut.replaceChildren(); st.failFrom(e, { verb: 'read' }); } finally { b.removeAttribute('aria-busy'); }
  });
  verifyHost.append(heading('ar-verify-h', 'Verify archive'), h('p', { class: 'text-small', text: 'Re-computes the SHA-256 of every stored original and mask and re-checks analysis hashes. Originals are never modified.' }), h('div', { class: 'cluster' }, verifyBtn), verifyOut);

  // ----- history (filter by action; Reproduce / Open per analysis)
  let histFilter = 'all';
  const histBody = h('div', { class: 'stack' }), histMsg = h('p', { class: 'text-small', role: 'status' });
  const filterId = uid('hist-f');
  const filterSel = h('select', { class: 'select', id: filterId }, h('option', { value: 'all', text: 'All actions' }));
  filterSel.addEventListener('change', () => { histFilter = filterSel.value; renderHistory(); });
  let histRows = [];
  async function loadHistory() {
    try { histRows = await db.listHistory(200); } catch (e) { histHost.replaceChildren(heading('ar-hist-h', 'History'), errorBlock('history', e, loadHistory, ctx)); return; }
    const actions = [...new Set(histRows.map(r => r.action))].sort();
    filterSel.replaceChildren(h('option', { value: 'all', text: 'All actions' }), ...actions.map(a => h('option', { value: a, text: a })));
    if (!actions.includes(histFilter)) histFilter = 'all';
    filterSel.value = histFilter;
    renderHistory();
  }
  async function reproduceRow(row, btn) {
    btn.setAttribute('aria-busy', 'true');
    try {
      const rec = await db.getAnalysis(row.entityId).catch(() => null);
      const img = rec && await db.getImage(rec.imageId).catch(() => null);
      if (!rec || !img) { histMsg.textContent = 'This analysis or its image no longer exists, so it cannot be reproduced.'; return; }
      if (st.blockReason()) { histMsg.textContent = st.blockReason(); return; }
      ctx.acknowledge();
      const r = await reproduce(ctx, rec, img);
      histMsg.textContent = r && r.text ? r.text : 'Cancelled.';
      if (!r || !r.text) st.endJobSilently();
    } finally { btn.removeAttribute('aria-busy'); }
  }
  function renderHistory() {
    const rows = histRows.filter(r => histFilter === 'all' || r.action === histFilter);
    const table = rows.length ? dataTable({ caption: 'Recent actions', label: 'History', columns: [
      { key: 'ts', label: 'Time', fmt: v => fmt.date(v) }, { key: 'action', label: 'Action', fmt: v => userText(v, 20) }, { key: 'entity', label: 'Item', fmt: v => userText(v, 20) },
      { key: 'entityId', label: 'Details', fmt: (v, r) => (v ? short8(String(v)) : '—') },
      { key: 'act', label: 'Analysis', sort: () => null, fmt: (v, r) => (r.entity === 'analysis' && r.action === 'analyse' && r.entityId ? h('span', { class: 'cluster' },
        r.detail && r.detail.imageId ? h('a', { class: 'btn btn--sm', href: `#/analyze/${encodeURIComponent(r.detail.imageId)}`, 'aria-label': `Open analysis ${short8(r.entityId)} in Analyze`, text: 'Open' }) : null,
        h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Reproduce analysis ${short8(r.entityId)}`, text: 'Reproduce', on: { click: ev => reproduceRow(r, ev.currentTarget) } })) : '—') }], rows }).el
      : h('p', { class: 'text-secondary', text: histFilter === 'all' ? 'No activity recorded yet. Imports, analyses, edits, exports and deletions will appear here.' : 'No recorded activity for this action.' });
    mountNodes(histHost, heading('ar-hist-h', 'History'), h('p', { class: 'text-small', text: `The ${plural(rows.length, 'most recent action')} shown (append-only, stored with the projects).` }),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: filterId, text: 'Filter by action' }), filterSel), table, histMsg);
  }

  // ----- recovery (docs/troubleshooting.md)
  const recMsg = h('p', { class: 'text-small', role: 'status' });
  const clearOut = h('p', { class: 'text-small', role: 'status', 'data-testid': 'clear-resources-result' });
  function renderRecovery() {
    const busy = st.busy, lr = ctx.lastRestart, job = ctx.interruptedJob();
    const cancelBtn = h('button', { type: 'button', class: 'btn', 'aria-disabled': busy ? 'false' : 'true', text: 'Cancel current job', on: { click: () => { if (!st.busy) { recMsg.textContent = 'No job is running.'; return; } ctx.cancelJob(); recMsg.textContent = 'Cancelling. The engine restarts; saved data is unchanged.'; } } });
    const restartBtn = h('button', { type: 'button', class: 'btn', text: 'Restart image engine', on: { click: async () => { recMsg.textContent = 'Restarting the image engine…'; await ctx.restartEngine(); recMsg.textContent = 'Image engine restarted.'; renderRecovery(); } } });
    const clearBtn = h('button', { type: 'button', class: 'btn', 'aria-disabled': busy ? 'true' : 'false', text: 'Clear temporary processing resources', on: { click: async ev => {
      if (st.busy) { recMsg.textContent = 'An analysis is running. Cancel it first.'; return; }
      const b = ev.currentTarget; b.setAttribute('aria-busy', 'true'); recMsg.textContent = 'Clearing temporary resources and restarting the image engine…';
      try {
        const r = await ctx.clearResources();
        if (!r.ok) { recMsg.textContent = r.reason || 'Could not clear resources.'; clearOut.textContent = ''; }
        else {
          recMsg.textContent = 'Temporary resources cleared and the image engine restarted. Saved projects, images, annotations and analyses were not touched.';
          clearOut.textContent = `Engine memory (Wasm heap): ${mb(r.before)} before, ${mb(r.after)} after. ${plural(r.released, 'cached item')} released in this page.`;
          st.announce(recMsg.textContent);
        }
      } finally { b.removeAttribute('aria-busy'); renderRecovery(); }
    } } });
    const heap = ctx.vc && ctx.vc.info && ctx.vc.info.heap;
    const interrupted = job ? h('div', { class: 'callout callout--warning', role: 'group', 'aria-label': 'Interrupted analysis', 'data-testid': 'interrupted-job' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
      h('div', { class: 'callout__body stack stack--sm' }, h('div', { class: 'callout__title', text: 'Analysis interrupted' }),
        h('p', { text: `An analysis of “${cleanText(job.imageName || 'an image', 60)}” was interrupted (started ${fmt.date(job.startedAt)}). Nothing was saved from it.` }),
        h('div', { class: 'cluster' }, actionButton('Re-run', () => ctx.rerunInterrupted(), 'btn btn--sm btn--primary'), actionButton('Discard', () => { ctx.discardInterrupted(); renderRecovery(); }, 'btn btn--sm')))) : null;
    mountNodes(recoveryHost, heading('ar-rec-h', 'Recovery'),
      h('p', { class: 'text-small', text: 'If an analysis hangs or the engine misbehaves, cancel it, restart the engine, or clear temporary processing resources. Your stored images, annotations and analyses are never deleted by these actions.' }),
      interrupted,
      h('div', { class: 'cluster' }, cancelBtn, restartBtn, clearBtn), busy ? null : h('p', { class: 'field__hint', text: 'No job is running.' }),
      h('p', { class: 'text-small', text: `Engine memory (Wasm heap): ${Number.isFinite(heap) ? mb(heap) : 'not reported yet'}. It cannot shrink while the engine runs; restarting the engine releases it.` }), clearOut,
      h('p', { class: 'text-small', text: lr ? `Last engine restart: ${fmt.date(lr.time)} (${lr.reason}).` : 'Last engine restart: none in this session.' }), recMsg,
      h('p', { class: 'text-small' }, 'More help: ', h('a', { href: TROUBLESHOOTING_URL, target: '_blank', rel: 'noopener noreferrer', text: 'Troubleshooting guide (opens in a new tab)' }), ' · ', h('a', { href: '#/troubleshooting', text: 'Troubleshooting in the app' })), how.el);
  }
  disposers.push(ctx.onStatus(() => renderRecovery()));
  const how = computePanel(ctx, { level: 3, id: 'ar-how-h' }); disposers.push(() => how.dispose());

  // ----- offline readiness (slides 2, 9, 10; D24)
  const offMsg = h('p', { class: 'text-small', role: 'status' });
  async function loadOffline() {
    let r; try { r = await ctx.offline.readiness(); } catch (e) { offlineHost.replaceChildren(heading('ar-offline-h', 'Offline readiness'), errorBlock('offline readiness', e, loadOffline, ctx)); return; }
    const yn = (b, y, n) => (b ? y : n);
    const swLine = !r.supported ? 'Service workers are not available in this browser or context (they need https or localhost), so the app cannot be reopened offline here.'
      : r.active ? `Service worker: active${r.controlled ? ' and controlling this page' : ' (it will control the page after the next reload)'}. Scope ${r.scope || '—'}.`
      : r.registered ? `Service worker: registered but not active yet (${r.installing ? 'installing' : r.waiting ? 'update waiting' : 'waiting'}). Reload once it has finished.`
      : `Service worker: not registered${r.registerError ? ` (${cleanText(r.registerError, 140)})` : ''}.`;
    const cacheLine = !r.cacheApi ? 'The Cache API is not available here.' : r.caches.length ? `Cache: ${plural(r.files, 'file')} cached in ${r.caches.map(c => c.name).join(', ')}. App version ${r.appVersion || r.version || 'unknown'}${r.precache ? `; ${r.precache} files are on the precache list` : ''}.` : 'Cache: empty. Visit the app once while online so the code can be cached.';
    const ready = r.active && r.files > 0 && r.assets.every(a => a.cached);
    mountNodes(offlineHost, heading('ar-offline-h', 'Offline readiness'),
      h('p', { class: 'text-small', text: 'Initial delivery may be online. Offline needs cached dependencies: the page, scripts, the worker and the OpenCV.js WebAssembly build are kept by a service worker (Cache API, cache first). Your projects and experiments are in IndexedDB and need no network.' }),
      h('p', { class: `callout ${ready ? 'callout--success' : 'callout--warning'}`, role: 'status', 'data-testid': 'offline-verdict', text: ready ? 'Ready: this app can be reopened offline from the cached copy.' : 'Not ready yet: see the lines below. A first online visit and one reload are normally enough.' }),
      h('ul', { class: 'list-plain' }, h('li', { 'data-testid': 'offline-sw', text: swLine }), h('li', { 'data-testid': 'offline-cache', text: cacheLine }),
        h('li', { text: `Connection now: ${yn(r.online, 'online', 'offline (working from the cached copy)')}.` })),
      r.assets.length ? dataTable({ caption: 'Key files in the cache', label: 'Cached key files', columns: [{ key: 'path', label: 'File' }, { key: 'cached', label: 'In cache', fmt: v => (v ? 'Yes' : 'No') }], rows: r.assets }).el : null,
      r.waiting ? h('div', { class: 'stack stack--sm', 'data-testid': 'offline-update' }, h('p', { class: 'text-small', text: 'An update is waiting. Reload applies it; unsaved settings on a page such as the Edge Lab are lost.' }), actionButton('Reload to update', () => ctx.offline.applyUpdate(), 'btn btn--primary')) : null,
      h('div', { class: 'cluster' }, actionButton('Check again', async () => { offMsg.textContent = 'Checking…'; await loadOffline(); offMsg.textContent = 'Checked.'; })), offMsg);
  }
  disposers.push(ctx.offline.onChange(() => { loadOffline(); }));

  // ----- reset (docs/ux-flows.md §8.4)
  const resetNote = h('p', { class: 'text-small', role: 'status' });
  mountNodes(resetHost, heading('ar-reset-h', 'Danger zone'), h('p', { class: 'text-small', text: 'Deletes every project, image, analysis, annotation and setting stored by this app in this browser.' }),
    h('div', { class: 'cluster' }, actionButton('Reset database…', ev => resetDialog(ev.currentTarget), 'btn btn--destructive')), resetNote);
  async function resetDialog(opener) {
    let counts;
    try { const ps = await db.listProjects(); let i = 0, a = 0; for (const p of ps) { i += (await db.listImages(p.id)).length; a += (await db.listAnalyses({ projectId: p.id })).length; } counts = { p: ps.length, i, a, ps }; }
    catch (e) { st.failFrom(e, { verb: 'read' }); return; }
    const inputId = uid('reset'), descId = uid('reset-d'), hintId = uid('reset-h');
    const input = h('input', { type: 'text', class: 'input', id: inputId, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': hintId });
    const err = h('p', { class: 'field__error', role: 'alert', hidden: true });
    const line = h('p', { class: 'text-small', role: 'status' });
    const hint = h('p', { class: 'field__hint', id: hintId, text: 'Type RESET to enable this button.' });
    let destroyed = false;
    const api = openDialog({
      title: 'Reset database?', destructive: true, opener, describedBy: descId,
      body: h('div', { class: 'stack' },
        h('p', { id: descId, text: `This permanently deletes ${plural(counts.p, 'project')}, ${plural(counts.i, 'image')} and ${plural(counts.a, 'analysis', 'analyses')} stored in this browser. Files you exported are not affected.` }),
        h('p', { text: 'Export all projects first if you may need them.' }), line,
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: inputId, text: 'Type RESET to confirm' }), input, hint), err),
      buttons: [
        { label: 'Export all projects', value: 'export', onClick: async () => {
          if (!counts.ps.length) { line.textContent = 'There are no projects to export.'; return false; }
          line.textContent = 'Exporting…';
          try { for (const p of counts.ps) await exportToFile(p.id, p.name); line.textContent = `Exported ${plural(counts.ps.length, 'project')}. Check your downloads folder before deleting.`; } catch (e) { line.textContent = ''; st.failFrom(e, { verb: 'read' }); }
          return false;
        } },
        { label: 'Cancel', value: null, autofocus: true },
        { label: 'Delete Everything', kind: 'destructive', value: 'reset', disabled: true, describedBy: hintId, onClick: async () => {
          if (input.value !== 'RESET') return false;
          try { await db.resetDatabase(); destroyed = true; } catch (e) {
            err.hidden = false;
            err.textContent = e && e.message === 'blocked' ? 'Reset is waiting for other tabs of MicroScope Research Lab to close. Close them, then select Delete Everything again.' : `Reset failed: ${e && e.message ? e.message : e}`;
            return false;
          }
          return undefined;
        } }],
      onClose: v => {
        if (v === 'reset' && destroyed) {
          try { localStorage.removeItem('msrl.hadData'); } catch { /* storage unavailable */ }
          st.announce('All local data deleted. The app has been restored to its initial state.');
          location.hash = '#/'; location.reload();
        } else if (v !== 'export') { resetNote.textContent = 'Reset cancelled. Nothing was deleted.'; st.announce('Reset cancelled. Nothing was deleted.'); }
      },
    });
    const del = api.button('reset');
    // Exact, case-sensitive match, no trimming: the button stays disabled until the field equals RESET.
    input.addEventListener('input', () => { del.disabled = input.value !== 'RESET'; hint.hidden = input.value === 'RESET'; });
    return api;
  }

  renderRecovery();
  await Promise.all([loadStorage(), loadExport(), loadHistory(), loadOffline()]);
  return { title: 'Archive', crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Archive' }], dispose() { disposers.forEach(f => f()); } };
}
