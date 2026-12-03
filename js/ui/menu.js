// js/ui/menu.js — menu button (WAI-ARIA APG): Enter/Space/ArrowDown opens, arrows move, Home/End, Esc closes and returns focus.
import { h, uid } from './dom.js';

export function menuButton({ label, text = '⋯', items }) {
  const id = uid('menu');
  const btn = h('button', { type: 'button', class: 'btn btn--ghost btn--sm btn--icon', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': label, text });
  const menu = h('div', { class: 'popover glass menu', role: 'menu', id, hidden: true, 'aria-label': label });
  const mis = items.map(it => h('button', { type: 'button', role: 'menuitem', class: 'btn btn--ghost btn--sm btn--block menu__item', tabindex: '-1', text: it.label, on: { click: () => { close(true); it.onSelect(btn); } } }));
  menu.append(...mis);
  const host = h('span', { class: 'menu-host' }, btn, menu);
  function open(focusIdx = 0) {
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    mis[focusIdx >= 0 ? focusIdx : mis.length - 1].focus();
    setTimeout(() => document.addEventListener('click', outside, true), 0);
  }
  function close(refocus) {
    menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside, true);
    if (refocus) btn.focus();
  }
  function outside(ev) { if (!host.contains(ev.target)) close(false); }
  btn.addEventListener('click', () => (menu.hidden ? open(0) : close(true)));
  btn.addEventListener('keydown', ev => { if (ev.key === 'ArrowDown') { ev.preventDefault(); open(0); } else if (ev.key === 'ArrowUp') { ev.preventDefault(); open(-1); } });
  menu.addEventListener('keydown', ev => {
    const i = mis.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); mis[(i + 1) % mis.length].focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); mis[(i - 1 + mis.length) % mis.length].focus(); }
    else if (ev.key === 'Home') { ev.preventDefault(); mis[0].focus(); }
    else if (ev.key === 'End') { ev.preventDefault(); mis[mis.length - 1].focus(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(true); }
    else if (ev.key === 'Tab') close(false);
  });
  return { el: host, button: btn, close };
}
