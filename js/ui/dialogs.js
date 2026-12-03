// js/ui/dialogs.js — native <dialog> + showModal() helper (docs/ux-flows.md §8.6): title states the task, focus goes to the
// first field or to Cancel for destructive dialogs, Tab stays inside (native), Esc closes, focus returns to the opener.
import { h, uid } from './dom.js';

/**
 * openDialog({ title, body, buttons, destructive, wide, opener, initialFocus, onClose })
 *   buttons: [{ label, kind: 'primary'|'secondary'|'destructive'|'ghost', value, autofocus, disabled, describedBy, onClick(ev, api) }]
 *            onClick may return false to keep the dialog open.
 * Returns { el, result: Promise<value|null>, close(value), button(value) } — result resolves null for Esc / cancel.
 */
export function openDialog({ title, body, buttons = [], destructive = false, wide = false, opener = document.activeElement, initialFocus, onClose, describedBy }) {
  const titleId = uid('dlg-title');
  const dlg = h('dialog', { class: `dialog${wide ? ' dialog--wide' : ''}${destructive ? ' dialog--destructive' : ''}`, 'aria-labelledby': titleId, 'aria-describedby': describedBy });
  const btnEls = new Map();
  let settle;
  const result = new Promise(r => { settle = r; });
  let value = null;
  const api = {
    el: dlg, result,
    close(v = null) { value = v; if (dlg.open) dlg.close(); else dlg.dispatchEvent(new Event('close')); },
    button: v => btnEls.get(v),
  };
  const foot = h('div', { class: 'dialog__footer' });
  for (const b of buttons) {
    const cls = { primary: 'btn btn--primary', destructive: 'btn btn--destructive', ghost: 'btn btn--ghost', secondary: 'btn' }[b.kind || 'secondary'];
    const el = h('button', {
      type: 'button', class: cls, text: b.label, autofocus: b.autofocus ? true : null, disabled: !!b.disabled, 'aria-describedby': b.describedBy,
      on: {
        click: async ev => {
          if (b.onClick) { const keep = await b.onClick(ev, api); if (keep === false) return; }
          api.close(b.value === undefined ? b.label : b.value);
        },
      },
    });
    btnEls.set(b.value === undefined ? b.label : b.value, el);
    foot.append(el);
  }
  dlg.append(
    h('div', { class: 'dialog__header' }, h('h2', { class: 'dialog__title', id: titleId, text: title })),
    h('div', { class: 'dialog__body' }, body),
    foot,
  );
  dlg.addEventListener('close', () => {
    try { onClose && onClose(value); } catch (e) { console.error(e); }
    dlg.remove();
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    settle(value);
  }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  // focus: destructive → the autofocus (Cancel) button; else the first field, else the first button
  const target = (initialFocus && (typeof initialFocus === 'function' ? initialFocus() : initialFocus))
    || (destructive ? dlg.querySelector('button[autofocus]') : dlg.querySelector('input:not([type=hidden]), select, textarea'))
    || dlg.querySelector('button[autofocus]') || dlg.querySelector('button');
  if (target) target.focus();
  return api;
}

export async function confirmDialog({ title, text, confirmLabel, cancelLabel = 'Cancel', destructive = false, opener }) {
  const bodyId = uid('dlg-body');
  const api = openDialog({
    title, destructive, opener, describedBy: bodyId,
    body: h('p', { id: bodyId, text }),
    buttons: [
      { label: cancelLabel, kind: 'secondary', value: false, autofocus: true },
      { label: confirmLabel, kind: destructive ? 'destructive' : 'primary', value: true },
    ],
  });
  return (await api.result) === true;
}
