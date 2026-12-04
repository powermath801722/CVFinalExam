import { chromium, serve, waitReady, edgeReady } from './lib.mjs';
const S = await serve(); const log = (...a) => console.log(...a);
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
await page.goto(S.base + '/#/edges'); await page.waitForSelector('#view h1');
await page.getByRole('button', { name: 'Open sample project' }).click();
await page.waitForFunction(() => /#\/edges\/.+/.test(location.hash), null, { timeout: 60000 }); await waitReady(page); await edgeReady(page);
await page.locator('#edge-save-why').evaluate(() => {});
await page.locator('[data-testid="edge-save"]').click(); await page.waitForTimeout(1000);
await page.locator('#edge-low').focus(); await page.keyboard.press('ArrowRight'); await edgeReady(page);
await page.locator('[data-testid="edge-save"]').click(); await page.waitForTimeout(1000);
const hash = await page.evaluate(() => location.hash);
const overflow = () => page.evaluate(() => { const de = document.documentElement; const bad = []; for (const e of document.querySelectorAll('#view *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > de.clientWidth + 1 && getComputedStyle(e).position !== 'fixed') { bad.push(e.tagName + '.' + String(e.className).slice(0, 30) + ' r=' + Math.round(r.right)); if (bad.length > 6) break; } } return { sw: de.scrollWidth, cw: de.clientWidth, bad }; });
for (const [w, h, dpr, name] of [[320, 640, 1, '320'], [640, 450, 2, 'zoom200-1280css']]) {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
  log('---', name, JSON.stringify(await overflow()));
  await page.screenshot({ path: `lab-${name}.png`, fullPage: true });
}
await page.setViewportSize({ width: 320, height: 640 });
// compare at 320
await page.locator('.exp-item__pick').nth(0).check(); await page.locator('.exp-item__pick').nth(1).check(); await page.locator('[data-testid="exp-compare-btn"]').click(); await page.waitForTimeout(800);
log('--- compare 320', JSON.stringify(await overflow())); await page.locator('[data-testid="exp-compare"]').screenshot({ path: 'cmp320.png' });
// target sizes
log('--- target sizes (<24px) at 320'); log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#view button, #view input, #view a, #view summary, #view select')].map(e => { const r = e.getBoundingClientRect(); return r.width && (r.width < 24 || r.height < 24) ? `${e.tagName}${e.id ? '#' + e.id : ''} ${Math.round(r.width)}x${Math.round(r.height)} ${(e.getAttribute('aria-label') || e.textContent || '').slice(0, 25)}` : null; }).filter(Boolean))));
await page.setViewportSize({ width: 1280, height: 900 });
log('slider hit size', JSON.stringify(await page.evaluate(() => { const r = document.getElementById('edge-high').getBoundingClientRect(); return [r.width, r.height]; })));
// reduced motion
await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(200);
log('--- reduced motion: animated/transitioning elements', JSON.stringify(await page.evaluate(() => { const out = []; for (const e of document.querySelectorAll('#view *, #conn-pill, #status-pill')) { const s = getComputedStyle(e); if ((s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01) || [...s.transitionDuration.split(',')].some(d => parseFloat(d) > 0.01)) out.push(e.tagName + '.' + String(e.className).slice(0, 30) + ' a=' + s.animationName + ' ' + s.animationDuration + ' t=' + s.transitionDuration); } return out.slice(0, 8); })));
await page.locator('#edge-high').focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(100);
log('scroll-behavior', await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior));
await page.emulateMedia({ reducedMotion: 'no-preference' });
log('motion default: animated', JSON.stringify(await page.evaluate(() => { const out = []; for (const e of document.querySelectorAll('#view *')) { const s = getComputedStyle(e); if (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01) out.push(e.className + ' ' + s.animationName + ' ' + s.animationIterationCount); } return out.slice(0, 6); })));
// contrast, both schemes
const contrastJS = () => { const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
  const bgOf = el => { let layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a === 1) break; } } let base = { r: 255, g: 255, b: 255 }; if (!layers.length || layers[layers.length - 1].a < 1) { const b = parse(getComputedStyle(document.body).backgroundColor); if (b && b.a === 1) base = b; } for (const l of layers.reverse()) base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; return base; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const res = new Map();
  const w = document.createTreeWalker(document.querySelector('#view'), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const t = n.textContent.trim(); const e = n.parentElement; if (!t || !e) continue; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || e.closest('[hidden]') || e.closest('.visually-hidden') || e.closest('canvas')) continue; const r = e.getBoundingClientRect(); if (!r.width) continue;
    const fg = parse(s.color); const bg = bgOf(e); const fgc = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const L1 = lum(fgc), L2 = lum(bg); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight) >= 700; const need = (size >= 24 || (size >= 18.66 && bold)) ? 3 : 4.5;
    if (cr < need) res.set(e.tagName + '.' + String(e.className).slice(0, 28) + ' "' + t.slice(0, 24) + '"', cr.toFixed(2) + ' need ' + need + ' @' + size + 'px'); }
  return [...res.entries()].slice(0, 15); };
for (const scheme of ['light', 'dark']) { await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(300);
  log('--- contrast fails', scheme, JSON.stringify(await page.evaluate(contrastJS)));
  await page.screenshot({ path: `lab-${scheme}.png`, fullPage: true }); }
// opencv function list label
log('--- fn disclosure', await page.locator('summary', { hasText: 'OpenCV.js functions' }).innerText());
await browser.close(); S.stop();
