// js/ui/common.js — shared view pieces: page header, empty/loading/error states, badges, unit notes, deferred (undoable) deletes.
import { h, userText, fmt, uid } from './dom.js';
import { href } from '../router.js';

export const isSynthetic = img => !!(img && img.metadata && (img.metadata.synthetic === true || String(img.metadata.notes || '').startsWith('Synthetic:')));
export const unitOf = img => (img && img.metadata && img.metadata.umPerPixel ? 'µm' : 'px');

export function pageHeader(title, { subtitle, actions, badges } = {}) {
  const h1 = h('h1', { class: 'page-header__title', tabindex: '-1' }, title);
  return {
    h1,
    el: h('div', { class: 'page-header' },
      h('div', null, h1, subtitle ? h('p', { class: 'page-header__subtitle' }, subtitle) : null, badges && badges.length ? h('div', { class: 'cluster' }, badges) : null),
      actions && actions.length ? h('div', { class: 'cluster' }, actions) : null),
  };
}
export const syntheticBadge = () => h('span', { class: 'badge badge--synthetic', title: 'Generated image with exact ground-truth masks. Not real microscopy; results on it do not show real-data accuracy.' }, h('span', { 'aria-hidden': 'true', text: '◆ ' }), 'Synthetic');
export function calibrationBadge(img) {
  const u = img && img.metadata && img.metadata.umPerPixel;
  return u ? h('span', { class: 'badge badge--calibrated' }, h('span', { 'aria-hidden': 'true', text: '✓ ' }), `Calibrated · ${u} µm/px`)
    : h('span', { class: 'badge badge--px' }, 'px – uncalibrated');
}
export const unitNote = img => {
  const m = img && img.metadata;
  return m && m.umPerPixel ? `µm (calibrated: ${m.umPerPixel} µm/px, source: ${m.calibrationSource && m.calibrationSource !== 'none' ? m.calibrationSource : 'not stated'})` : 'px (not calibrated)';
};

export function emptyState({ icon = '○', title, text, actions = [] }) {
  return h('div', { class: 'empty-state' }, h('div', { class: 'empty-state__icon', 'aria-hidden': 'true', text: icon }), h('h2', { class: 'empty-state__title', text: title }),
    text ? h('p', { class: 'empty-state__text', text }) : null, actions.length ? h('div', { class: 'empty-state__actions' }, actions) : null);
}
export const linkButton = (text, hash, cls = 'btn') => h('a', { class: cls, href: hash, text });
export function actionButton(text, onClick, cls = 'btn', attrs = {}) { return h('button', { type: 'button', class: cls, text, on: { click: onClick }, ...attrs }); }

export function loadingBlock(what) {
  return h('div', { class: 'stack', 'aria-busy': 'true' }, h('p', { class: 'text-secondary', text: `Loading ${what}…` }), h('progress', { class: 'progress', 'aria-label': `Loading ${what}` }));
}
export function errorBlock(what, err, retry, ctx) {
  const msg = err && err.message ? err.message : String(err);
  return h('div', { class: 'callout callout--danger', role: 'alert' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
    h('div', { class: 'callout__body' }, h('div', { class: 'callout__title', text: `Could not load ${what}` }), h('p', { text: `${msg}.` }),
      h('div', { class: 'cluster' }, retry ? actionButton('Retry', retry, 'btn btn--sm btn--primary') : null, linkButton('Open Troubleshooting', '#/troubleshooting', 'btn btn--sm'))));
}

/** Reason-bearing disabled button: stays focusable (aria-disabled) and shows the reason inline when activated (§5). */
export function gatedButton(label, { cls = 'btn btn--primary', run, reason, host }) {
  const id = uid('why');
  const note = h('p', { class: 'field__hint', id, hidden: true, 'aria-live': 'polite' });
  const btn = h('button', { type: 'button', class: cls, text: label, 'aria-describedby': id });
  btn.addEventListener('click', () => {
    const r = reason();
    if (r) { note.textContent = r; note.hidden = false; return; }
    note.hidden = true; run();
  });
  const refresh = () => { const r = reason(); btn.setAttribute('aria-disabled', r ? 'true' : 'false'); if (!r) note.hidden = true; else if (!note.hidden) note.textContent = r; };
  refresh();
  return { btn, note, refresh };
}

/** Deferred commit for undoable deletes (§8.1). No timers: commits on leaving the route, on another delete or on pagehide. */
export function makeDeferrer(ctx) {
  let pending = null;
  const commit = async () => {
    const p = pending; pending = null;
    if (!p) return;
    try { await p.commit(); } catch (e) { ctx.status.failFrom(e, { verb: 'delete' }); p.onCommitFail && p.onCommitFail(e); }
  };
  ctx.addPageHide(() => { commit(); });
  return {
    commit,
    /** item: { message, undoLabel, commit(), onUndo(), host } — host receives the inline status line with an Undo button. */
    async defer(item) {
      await commit();
      pending = item;
      ctx.status.announce(`${item.message} ${item.undoLabel}.`);
      const bar = h('div', { class: 'callout callout--info', role: 'group', 'aria-label': 'Undo' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
        h('div', { class: 'callout__body cluster' }, h('span', { text: item.message }),
          h('button', { type: 'button', class: 'btn btn--sm', text: item.undoLabel, on: { click: () => { pending = null; bar.remove(); item.onUndo(); } } })));
      item.host.prepend(bar);
      item.bar = bar;
    },
    hasPending: () => !!pending,
  };
}

export const imageLabel = img => userText(img && img.name, 60);
export const countText = n => `${fmt.int(n)} object${n === 1 ? '' : 's'}`;
export { href };
