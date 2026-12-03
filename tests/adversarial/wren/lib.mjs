import { createRequire } from 'node:module';
export const { chromium } = createRequire(import.meta.url)('playwright');
export const BASE = process.env.BASE || 'http://127.0.0.1:44125/';
export const log = (...a) => console.log(...a);
export const results = [];
export const check = (name, ok, ev = '') => { results.push({ name, ok: !!ok, ev }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ev ? '  :: ' + ev : ''}`); };
export async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('requestfailed', r => errors.push('REQFAILED ' + r.url()));
  page.errors = errors;
  return page;
}
export const focusInfo = p => p.evaluate(() => { const a = document.activeElement; if (!a) return null; const r = a.getBoundingClientRect(); return { tag: a.tagName, id: a.id, cls: a.className && a.className.baseVal === undefined ? String(a.className).slice(0, 40) : '', text: (a.textContent || '').trim().slice(0, 40), label: a.getAttribute('aria-label'), role: a.getAttribute('role'), inDialog: !!a.closest('dialog[open]'), top: Math.round(r.top) }; });

// axe-like static audit run in page
export const AUDIT = () => {
  const out = [];
  const vis = el => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0 || el.closest('.visually-hidden'); };
  const root = document;
  const isHiddenAria = el => !!el.closest('[aria-hidden="true"],[hidden],[inert]');
  const textOf = id => { const e = document.getElementById(id); return e ? e.textContent.trim() : ''; };
  const accName = el => {
    const al = el.getAttribute('aria-label'); if (al && al.trim()) return al.trim();
    const lb = el.getAttribute('aria-labelledby'); if (lb) { const t = lb.split(/\s+/).map(textOf).join(' ').trim(); if (t) return t; }
    if (el.labels && el.labels.length) { const t = [...el.labels].map(l => l.textContent.trim()).join(' ').trim(); if (t) return t; }
    if (['BUTTON', 'A', 'SUMMARY'].includes(el.tagName) || ['button', 'link', 'tab', 'menuitem', 'radio'].includes(el.getAttribute('role'))) { const t = (el.textContent || '').trim(); if (t) return t; const im = el.querySelector('img[alt]'); if (im && im.alt) return im.alt; }
    const ti = el.getAttribute('title'); if (ti) return ti;
    return '';
  };
  // 1 buttons/links/inputs names
  for (const el of root.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=slider],[role=tab],[role=radio],[role=switch],[role=checkbox],[role=menuitem],canvas[tabindex]')) {
    if (isHiddenAria(el) && !el.closest('.visually-hidden')) continue; if (!vis(el)) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    if (!accName(el)) out.push({ rule: 'name', sel: sig(el) });
  }
  // 2 images alt
  for (const im of root.querySelectorAll('img')) if (!im.hasAttribute('alt') && !isHiddenAria(im)) out.push({ rule: 'img-alt', sel: sig(im) });
  // 3 h1 count
  const h1 = [...root.querySelectorAll('h1')].filter(vis); if (h1.length !== 1) out.push({ rule: 'h1-count', sel: String(h1.length) });
  // 4 heading order
  let prev = 0; for (const hh of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) { if (!vis(hh)) continue; const l = +hh.tagName[1]; if (prev && l > prev + 1) out.push({ rule: 'heading-skip', sel: `${prev}->${l} ${hh.textContent.trim().slice(0, 40)}` }); prev = l; }
  // 5 landmarks
  const lm = { banner: root.querySelectorAll('header,[role=banner]').length, main: root.querySelectorAll('main,[role=main]').length, nav: root.querySelectorAll('nav,[role=navigation]').length, contentinfo: root.querySelectorAll('footer,[role=contentinfo]').length };
  // 6 duplicate ids
  const ids = {}; for (const e of root.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1; for (const [k, v] of Object.entries(ids)) if (v > 1) out.push({ rule: 'dup-id', sel: k });
  // 7 aria refs
  for (const e of root.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls]')) for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) { const v = e.getAttribute(a); if (v) for (const id of v.split(/\s+/)) if (!document.getElementById(id) && !(a === 'aria-controls' && e.getAttribute('aria-expanded') === 'false')) out.push({ rule: 'aria-ref', sel: `${sig(e)} ${a}=${id}` }); }
  // 8 table headers
  for (const t of root.querySelectorAll('table')) { if (!vis(t)) continue; if (!t.querySelector('th')) out.push({ rule: 'table-th', sel: sig(t) }); if (!t.querySelector('caption') && !t.getAttribute('aria-label') && !t.getAttribute('aria-labelledby')) out.push({ rule: 'table-caption', sel: sig(t) }); for (const th of t.querySelectorAll('th')) if (!th.getAttribute('scope') && !th.closest('thead')) out.push({ rule: 'th-scope', sel: th.textContent.trim().slice(0, 30) }); }
  // 9 target size < 24
  for (const el of root.querySelectorAll('button,a[href],input:not([type=hidden]):not([type=file]),select,[role=button],[role=slider]')) { if (!vis(el) || isHiddenAria(el)) continue; if (el.closest('.visually-hidden')) continue; const r = el.getBoundingClientRect(); if (r.width && (r.width < 24 || r.height < 24)) { const cs = getComputedStyle(el); if (el.tagName === 'A' && cs.display === 'inline') continue; out.push({ rule: 'target-24', sel: `${sig(el)} ${Math.round(r.width)}x${Math.round(r.height)}` }); } }
  // 10 contrast of text (simple, solid backgrounds only)
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
  const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = el => { let layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255 }; if (!layers.length || layers[layers.length - 1].a < 1) { const bc = parse(getComputedStyle(document.body).backgroundColor); if (bc && bc.a) base = bc; } for (const c of layers.reverse()) base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; return base; };
  const seen = new Set(); const lows = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (!n.textContent.trim()) continue; const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el); if (!vis(el) || el.closest('.visually-hidden,[aria-hidden="true"],script,style,canvas,svg')) continue; const cs = getComputedStyle(el); if (+cs.opacity === 0) continue; const fg0 = parse(cs.color); if (!fg0) continue; const bg = bgOf(el); const fg = { r: fg0.r * fg0.a + bg.r * (1 - fg0.a), g: fg0.g * fg0.a + bg.g * (1 - fg0.a), b: fg0.b * fg0.a + bg.b * (1 - fg0.a) }; const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const large = size >= 24 || (size >= 18.66 && bold); const need = large ? 3 : 4.5; if (el.disabled || el.closest(':disabled')) continue; if (ratio < need) lows.push({ rule: 'contrast', sel: `${sig(el)} "${n.textContent.trim().slice(0, 30)}" ${ratio.toFixed(2)}<${need}` }); }
  out.push(...lows.slice(0, 15)); if (lows.length > 15) out.push({ rule: 'contrast-more', sel: String(lows.length - 15) });
  // 11 aria-hidden containing focusables
  for (const e of root.querySelectorAll('[aria-hidden="true"]')) if (e.querySelector('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])') && !e.classList.contains('visually-hidden')) out.push({ rule: 'aria-hidden-focusable', sel: sig(e) });
  // 12 positive tabindex
  for (const e of root.querySelectorAll('[tabindex]')) if (+e.getAttribute('tabindex') > 0) out.push({ rule: 'tabindex-pos', sel: sig(e) });
  // 13 role=progressbar value
  for (const e of root.querySelectorAll('[role=progressbar]')) if (!accName(e)) out.push({ rule: 'progress-name', sel: sig(e) });
  // 14 outline none w/o replacement is checked separately
  function sig(el) { return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${(el.textContent || '').trim() ? ' "' + el.textContent.trim().slice(0, 25) + '"' : ''}`; }
  return { out, lm, title: document.title };
};
export async function audit(page, label) {
  const r = await page.evaluate(AUDIT);
  const grouped = {}; for (const o of r.out) (grouped[o.rule] ||= []).push(o.sel);
  console.log(`AUDIT ${label}: title="${r.title}" landmarks=${JSON.stringify(r.lm)} issues=${r.out.length}`);
  for (const [k, v] of Object.entries(grouped)) console.log(`   ${k} x${v.length}: ${v.slice(0, 4).join(' | ')}`);
  return r;
}
export const tabTo = async (page, pred, max = 80) => { for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(pred)) return i + 1; } return -1; };
export async function setup(browser, opts = {}) {
  const p = await newPage(browser, opts);
  await p.goto(BASE); await p.waitForSelector('h1');
  await p.click('text=Open sample project'); await p.waitForURL(/#\/project\//, { timeout: 60000 }); await p.waitForTimeout(800);
  return p;
}
export async function focusWalk(p, max = 120, label = '') {
  const rows = [];
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
  // start from h1
  await p.evaluate(() => { const h = document.querySelector('h1'); h && h.focus(); });
  for (let i = 0; i < max; i++) {
    await p.keyboard.press('Tab');
    const r = await p.evaluate(() => {
      const a = document.activeElement; if (!a || a === document.body) return { body: true };
      const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
      const ow = parseFloat(cs.outlineWidth) || 0; const hasOutline = cs.outlineStyle !== 'none' && ow > 0; const shadow = cs.boxShadow !== 'none';
      // obscured?
      let obscured = false; const cx = r.left + r.width / 2, cy = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
      const t = document.elementFromPoint(cx, cy); if (t && t !== a && !a.contains(t) && !t.contains(a)) obscured = (t.closest('header,.toolbar,#status-details,.toast-region') ? t.className.toString().slice(0, 30) : false);
      const sig = `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''} "${(a.getAttribute('aria-label') || a.textContent || a.value || '').trim().slice(0, 28)}"`;
      return { sig, hasOutline, ow, shadow, outlineColor: cs.outlineColor, top: Math.round(r.top), bottom: Math.round(r.bottom), obscured, w: Math.round(r.width), h: Math.round(r.height), inView: r.bottom > 0 && r.top < innerHeight, vis: cs.visibility };
    });
    if (r.body) { rows.push('BODY (focus left document at stop ' + i + ')'); break; }
    rows.push(r);
    if (rows.length > 3 && rows.slice(0, -1).some(x => x.sig === r.sig && x.sig && rows.indexOf(x) < rows.length - 1 && rows.filter(y => y.sig === r.sig).length > 1)) { break; }
  }
  const noRing = rows.filter(r => r.sig && !r.hasOutline && !r.shadow);
  const obsc = rows.filter(r => r.sig && r.obscured);
  const offscreen = rows.filter(r => r.sig && !r.inView);
  console.log(`FOCUSWALK ${label}: ${rows.length} stops. no-ring=${noRing.length} obscured=${obsc.length} offscreen=${offscreen.length}`);
  noRing.slice(0, 6).forEach(r => console.log('   no-ring:', r.sig)); obsc.slice(0, 6).forEach(r => console.log('   obscured:', r.sig, r.obscured)); offscreen.slice(0, 6).forEach(r => console.log('   offscreen:', r.sig, r.top));
  console.log('   order: ' + rows.map(r => r.sig || r).join(' > ').slice(0, 1800));
  return rows;
}
