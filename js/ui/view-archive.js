// js/ui/view-archive.js — #/archive storage, export/import (.msrl.json), integrity verification, audit trail, reset.
// IndexedDB is evictable: export is the only durable copy. Reset needs a typed RESET confirmation.
import * as db from '../db.js';
import { h, fmt, userText, cleanText, short8, uid } from './dom.js';
import { pageHeader, emptyState, actionButton, linkButton, loadingBlock, errorBlock } from './common.js';
import { dataTable } from './tables.js';
import { openDialog } from './dialogs.js';
import { importFromFile } from './actions.js';
import { exportDialog } from './view-projects.js';

export async function mount(ctx, route, root) {
  const st = ctx.status, disposers = [];
  const ph = pageHeader('Archive', { subtitle: 'Back up, restore and verify what is stored in this browser. Nothing is uploaded.' });
  const storageHost = h('section', { class: 'card stack', 'aria-labelledby': 'ar-storage-h' });
  const exportHost = h('section', { class: 'card stack', 'aria-labelledby': 'ar-export-h' });
  const verifyHost = h('section', { class: 'card stack', 'aria-labelledby': 'ar-verify-h' });
  const histHost = h('section', { class: 'card stack', 'aria-labelledby': 'ar-hist-h' });
  const resetHost = h('section', { class: 'card stack', 'aria-labelledby': 'ar-reset-h' });
  const msg = h('p', { class: 'text-small', role: 'status' });
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: '.json,application/json', tabindex: '-1', 'aria-hidden': 'true', id: uid('imp') });
  const heading = (id, text) => h('h2', { class: 'card__title', id, tabindex: '-1', text });
  root.append(ph.el, fileInput, msg, storageHost, exportHost, verifyHost, histHost, resetHost);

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
    storageHost.replaceChildren(heading('ar-storage-h', 'Storage'),
      h('p', { class: 'text-small', text: `Used ${info.usage != null ? fmt.bytes(info.usage) : '—'} of ${info.quota != null ? fmt.bytes(info.quota) : '—'} (${pctTxt}).` }), bar,
      h('p', { class: 'text-small', text: info.persisted ? 'Persistent storage is granted: the browser should not clear this data automatically.' : 'Storage is best-effort: the browser can evict this data under storage pressure or when site data is cleared. Export your projects.' }),
      info.warning ? h('p', { class: 'callout callout--warning', role: 'status', text: 'Storage is more than 80% full. Export and then delete projects you no longer need.' }) : null, persistBtn);
  }

  // ----- export / import
  async function loadExport() {
    let projects; try { projects = await db.listProjects(); } catch (e) { exportHost.replaceChildren(heading('ar-export-h', 'Export and import'), errorBlock('projects', e, loadExport, ctx)); return; }
    const list = projects.length ? h('ul', { class: 'list', 'aria-label': 'Projects to export' }, projects.map(p => h('li', { class: 'list__item' },
      h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(p.name, 60)), h('div', { class: 'list__meta', text: `Created ${fmt.date(p.created)}` })),
      actionButton('Export…', ev => exportDialog(ctx, p, ev.currentTarget, { onDone: () => loadHistory() }), 'btn btn--sm', { 'aria-label': `Export project ${cleanText(p.name, 40)}` })))) : h('p', { class: 'text-secondary', text: 'No projects in this browser yet.' });
    exportHost.replaceChildren(heading('ar-export-h', 'Export and import'),
      h('p', { class: 'text-small', text: 'An export is one .msrl.json file holding originals, analyses, masks, validations and the audit trail, with SHA-256 hashes that are checked again on import. Packages also contain image metadata and notes: remove identifying information before sharing.' }),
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

  // ----- history
  async function loadHistory() {
    let rows; try { rows = await db.listHistory(100); } catch (e) { histHost.replaceChildren(heading('ar-hist-h', 'Audit trail'), errorBlock('history', e, loadHistory, ctx)); return; }
    histHost.replaceChildren(heading('ar-hist-h', 'Audit trail'), h('p', { class: 'text-small', text: `The ${rows.length} most recent actions (append-only, stored with the projects).` }),
      rows.length ? dataTable({ caption: 'Recent actions', label: 'Audit trail', columns: [
        { key: 'ts', label: 'Time', fmt: v => fmt.date(v) }, { key: 'action', label: 'Action', fmt: v => userText(v, 20) }, { key: 'entity', label: 'Item', fmt: v => userText(v, 20) },
        { key: 'entityId', label: 'Id', fmt: v => (v ? short8(String(v)) : '—') }], rows }).el : h('p', { class: 'text-secondary', text: 'No actions recorded yet.' }));
  }

  // ----- reset
  resetHost.append(heading('ar-reset-h', 'Reset'), h('p', { class: 'text-small', text: 'Deletes the entire local database: every project, image, analysis, mask and validation in this browser. Export first; this cannot be undone.' }),
    h('div', { class: 'cluster' }, actionButton('Reset all local data…', ev => resetDialog(ev.currentTarget), 'btn btn--destructive')));
  function resetDialog(opener) {
    const inputId = uid('reset'), descId = uid('reset-d');
    const input = h('input', { type: 'text', class: 'input', id: inputId, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': descId });
    const err = h('p', { class: 'field__error', role: 'alert' });
    const api = openDialog({
      title: 'Reset all local data?', destructive: true, opener, describedBy: descId,
      body: h('div', { class: 'stack' }, h('p', { id: descId, text: 'This permanently deletes every project, image, analysis, reference mask and validation stored in this browser. Export projects first if you may need them.' }),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: inputId, text: 'Type RESET to confirm' }), input), err),
      buttons: [{ label: 'Cancel', value: null, autofocus: true },
        { label: 'Reset Everything', kind: 'destructive', value: 'reset', onClick: async () => {
          if (input.value.trim() !== 'RESET') { err.textContent = 'Type RESET exactly (capital letters) to confirm.'; input.focus(); return false; }
          try { await db.resetDatabase(); } catch (e) {
            err.textContent = e && e.message === 'blocked' ? 'Another tab of this app is keeping the database open. Close other tabs of this app; the reset will complete once they are closed.' : `Reset failed: ${e && e.message ? e.message : e}`;
            return false;
          }
          return undefined;
        } }],
      onClose: v => {
        if (v !== 'reset') return;
        try { localStorage.removeItem('msrl.hadData'); } catch { /* storage unavailable */ }
        st.announce('All local data deleted. Reloading.');
        location.hash = '#/'; location.reload();
      },
    });
    return api;
  }

  await Promise.all([loadStorage(), loadExport(), loadHistory()]);
  const target = { export: exportHost, storage: storageHost, verify: verifyHost }[route.anchor];
  if (target) target.scrollIntoView({ block: 'start' });
  return { title: 'Archive', crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Archive' }], dispose() { disposers.forEach(f => f()); } };
}
