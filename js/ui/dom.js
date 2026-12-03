// js/ui/dom.js — tiny safe DOM helpers (owner: Juno). No HTML parsing anywhere: elements are built with createElement,
// text goes in via textContent / text nodes, listeners via addEventListener. See docs/notes/juno-security-notes.md.

export const SVG_NS = 'http://www.w3.org/2000/svg';
const URL_OK = /^(#|https:\/\/|\.\/|\.\.\/|[a-z0-9_-]+\/)/i;

function applyAttrs(el, attrs) {
  if (!attrs) return el;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k !== 'on' && k.startsWith('on')) throw new Error('attach listeners with addEventListener / attrs.on, not "' + k + '"');
    if (k === 'style') throw new Error('inline style is blocked by CSP: use classes or el.style.setProperty');
    if (k === 'class') el.setAttribute('class', v);   // className is read-only on SVG elements
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'indeterminate') el[k] = v;
    else if (k === 'href' || k === 'src') {
      if (!URL_OK.test(String(v))) continue; // never javascript: / data: URLs from data
      el.setAttribute(k, String(v));
    } else el.setAttribute(k, v === true ? '' : String(v));
  }
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** h('div', {class:'x', 'aria-label': 'y', on:{click}}, 'text', childEl, ...) */
export function h(tag, attrs, ...children) {
  return append(applyAttrs(document.createElement(tag), attrs), children);
}
export function svg(tag, attrs, ...children) {
  return append(applyAttrs(document.createElementNS(SVG_NS, tag), attrs), children);
}
export function clear(node) { node.replaceChildren(); return node; }
export function mount(parent, ...children) { parent.replaceChildren(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false)); return parent; }

let uidN = 0;
export const uid = (p = 'id') => `${p}-${++uidN}`;

/** User-controlled text (names, notes): bidi-isolated, visually truncated, full text kept in a title attribute. */
export function userText(s, max = 80, tag = 'bdi') {
  const full = String(s ?? '');
  const shown = full.length > max ? full.slice(0, max - 1) + '…' : full;
  // strip control chars incl. NUL and bidi overrides from what is *displayed*; the stored value is untouched
  const cleaned = shown.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '�');
  const el = document.createElement(tag);
  el.setAttribute('dir', 'auto');
  el.textContent = cleaned;
  if (full.length > max) el.setAttribute('title', full.slice(0, 500));
  return el;
}
/** Same cleaning as userText but returns a plain string (for aria-labels, document.title, announcements). */
export function cleanText(s, max = 80) {
  const full = String(s ?? '');
  const shown = full.length > max ? full.slice(0, max - 1) + '…' : full;
  return shown.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '�');
}

// ---------------------------------------------------------------------------------------------- number formats (§9.1)
const NF = new Intl.NumberFormat('en-US');
export const fmt = {
  int: n => (Number.isFinite(n) ? NF.format(Math.round(n)) : '—'),
  f: (n, d = 1) => (Number.isFinite(n) ? NF.format(Number(n.toFixed(d))).replace(/^-0$/, '0') : '—'),
  fixed: (n, d = 3) => (Number.isFinite(n) ? n.toFixed(d) : '—'),
  pct: (n, d = 0) => (Number.isFinite(n) ? `${(n * 100).toFixed(d)}%` : '—'),
  p: p => (!Number.isFinite(p) ? '—' : p < 0.001 ? 'p < 0.001' : `p = ${Number(p.toPrecision(2))}`),
  pval: p => (!Number.isFinite(p) ? '—' : p < 0.001 ? '< 0.001' : String(Number(p.toPrecision(2)))),
  bytes: n => {
    if (!Number.isFinite(n)) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
    return `${(n / 1073741824).toFixed(2)} GB`;
  },
  date: iso => { try { return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return String(iso ?? ''); } },
  secs: ms => (Number.isFinite(ms) ? (ms / 1000).toFixed(ms < 10000 ? 2 : 1) : '—'),
};
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const short8 = hex => (typeof hex === 'string' ? hex.slice(0, 8) : '—');

// ---------------------------------------------------------------------------------------------- files
/** Safe download filename derived from user text (§ Probe notes): no path chars, controls, bidi overrides; ≤ 60 chars. */
export function safeFileName(s, fallback = 'project') {
  const t = String(s ?? '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);
  return t || fallback;
}
export function dateStamp(d = new Date()) { return d.toISOString().slice(0, 10); }

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** CSV with formula-injection guard (cells starting with = + - @ are prefixed with an apostrophe). */
export function toCSV(header, rows) {
  const cell = v => {
    if (v === null || v === undefined) return '';
    let s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const ta = h('textarea', { 'aria-hidden': 'true', class: 'visually-hidden', value: text });
      document.body.append(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch { return false; }
  }
}

// ---------------------------------------------------------------------------------------------- misc
export function el$(root, sel) { return root.querySelector(sel); }
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const raf = () => new Promise(r => requestAnimationFrame(() => r()));
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/** Read a CSS custom property of :root (Sable tokens). */
export function cssVar(name, fallback = '') {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
}
