import { chromium, serve, waitReady, edgeReady, LIVE_OBSERVER } from './lib.mjs';
const S = await serve(); const out = []; const log = (...a) => { console.log(...a); };
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { const W = window.Worker; window.Worker = class extends W { postMessage(m, t) { if (window.__failEdges && m && m.type === 'edges') { const id = m.id; setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'error', id, message: 'simulated wasm abort', stage: 'canny', fatal: true } })), 50); return; } return super.postMessage(m, t); } }; });
const page = await ctx.newPage(); const problems = [];
page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); }); page.on('pageerror', e => problems.push('pageerror ' + e.message));
await page.goto(S.base + '/#/edges'); await page.waitForSelector('#view h1');
await page.waitForTimeout(1500);
// 1. EMPTY STATE
log('--- empty #/edges');
log('h1', await page.locator('#view h1').innerText());
log('text', (await page.locator('#view').innerText()).replace(/\n+/g, ' | ').slice(0, 1400));
await page.screenshot({ path: 'empty.png', fullPage: true });
const heads = await page.evaluate(() => [...document.querySelectorAll('#view h1,#view h2,#view h3')].map(h => h.tagName + ' ' + h.textContent.trim()));
log('headings', JSON.stringify(heads));
// tab order on empty page
await page.locator('#view h1').evaluate(h => { h.setAttribute('tabindex', '-1'); h.focus(); });
const order = []; for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => { const a = document.activeElement; return (a.tagName + ':' + (a.getAttribute('aria-label') || a.textContent || a.id || '').trim().slice(0, 30)); })); }
log('tab order empty', JSON.stringify(order));
// open sample project via keyboard
await page.getByRole('button', { name: 'Open sample project' }).focus(); await page.keyboard.press('Enter');
await page.waitForFunction(() => /#\/edges\/.+/.test(location.hash), null, { timeout: 60000 });
await waitReady(page); await edgeReady(page);
log('--- lab url', await page.evaluate(() => location.hash));
log('active after nav', await page.evaluate(() => document.activeElement.tagName + ' ' + (document.activeElement.id || document.activeElement.textContent.slice(0, 30))));
log('title', await page.title(), '| h1', await page.locator('#view h1').innerText());
log('empty experiments text', await page.locator('[data-testid="exp-panel"]').innerText());
await page.screenshot({ path: 'lab.png', fullPage: true });
// 2. Live regions during slider use
await page.evaluate(LIVE_OBSERVER);
await page.locator('#edge-high').focus();
for (let i = 0; i < 8; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60); }
await edgeReady(page); await page.waitForTimeout(800);
log('--- live log after 8 ArrowRight on high (fast)'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
await page.evaluate(() => { window.__live.length = 0; });
await page.keyboard.press('Home'); await page.waitForTimeout(100); await page.keyboard.press('PageUp'); await edgeReady(page); await page.waitForTimeout(600);
log('--- live log Home+PageUp'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('slider a11y', JSON.stringify(await page.evaluate(() => ['edge-low', 'edge-high', 'edge-blur'].map(id => { const e = document.getElementById(id); return { id, label: e.labels[0].textContent, val: e.value, min: e.min, max: e.max, desc: e.getAttribute('aria-describedby'), vt: e.getAttribute('aria-valuetext') }; }))));
// preset
await page.evaluate(() => { window.__live.length = 0; });
await page.locator('[data-testid="preset-noisy"]').focus(); await page.keyboard.press('Enter'); await edgeReady(page); await page.waitForTimeout(600);
log('--- live log preset'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('focus after preset', await page.evaluate(() => document.activeElement.textContent));
// save gating & keyboard
await page.evaluate(() => { window.__live.length = 0; });
const sb = page.locator('[data-testid="edge-save"]'); await sb.focus();
log('save aria-disabled', await sb.getAttribute('aria-disabled'), 'title', await sb.getAttribute('title'), 'describedby text:', await page.locator('#edge-save-why').innerText());
await page.keyboard.press('Space'); await page.waitForFunction(() => document.getElementById('edge-save-why').dataset.saved, null, { timeout: 20000 }); await page.waitForTimeout(500);
log('--- live log save'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('focus after save', await page.evaluate(() => document.activeElement.textContent));
// save again immediately w/o change (what happens?)
await page.evaluate(() => { window.__live.length = 0; });
await sb.focus(); await page.keyboard.press('Space'); await page.waitForTimeout(1200);
log('--- second save w/o change: count', await page.locator('.exp-item').count()); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
await page.locator('#edge-low').focus(); await page.keyboard.press('ArrowRight'); await edgeReady(page);
await sb.focus(); await page.keyboard.press('Space'); await page.waitForTimeout(1500);
log('experiments now', await page.locator('.exp-item').count());
// Compare keyboard path
await page.evaluate(() => { window.__live.length = 0; });
const cmp = page.locator('[data-testid="exp-compare-btn"]');
await cmp.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
log('--- compare with 0 selected live:'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
await page.evaluate(() => { window.__live.length = 0; });
const boxes = page.locator('.exp-item__pick'); await boxes.nth(0).focus(); await page.keyboard.press('Space'); await boxes.nth(1).focus(); await page.keyboard.press('Space');
log('cmp aria-disabled', await cmp.getAttribute('aria-disabled'), '| hint:', await page.locator('.exp-panel .field__hint, [data-testid="exp-panel"] .field__hint').last().innerText());
await cmp.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
log('focus after compare', await page.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.textContent));
log('--- compare live'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('compare delta', await page.locator('[data-testid="exp-delta"]').innerText());
await page.screenshot({ path: 'compare.png', fullPage: true });
// Compare panes: canvases with role img; labelling
log('compare canvases', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.exp-compare canvas')].map(c => c.getAttribute('aria-label')))));
// stale compare after selection change?
await boxes.nth(0).focus(); await page.keyboard.press('Space');
log('compare still visible after untick:', await page.evaluate(() => !document.querySelector('[data-testid="exp-compare"]').hidden));
await page.keyboard.press('Space');
// Delete flow
await page.evaluate(() => { window.__live.length = 0; });
const del = page.getByRole('button', { name: /^Delete Experiment/ }).first(); await del.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
log('--- delete dialog: focus', await page.evaluate(() => document.activeElement.textContent), '| dialog title', await page.locator('dialog h2').innerText(), '| role', await page.locator('dialog').getAttribute('role'));
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
log('focus after Esc', await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent), 'count', await page.locator('.exp-item').count());
await del.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
await page.keyboard.press('Tab'); log('tab in dialog ->', await page.evaluate(() => document.activeElement.textContent)); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
log('after confirm delete: count', await page.locator('.exp-item').count(), '| focus:', await page.evaluate(() => document.activeElement.tagName + ' ' + (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').slice(0, 40)));
log('compare hidden after delete', await page.evaluate(() => document.querySelector('[data-testid="exp-compare"]').hidden));
log('--- delete live'); (await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
// Open saved via keyboard
await page.evaluate(() => { window.__live.length = 0; });
await page.getByRole('button', { name: /^Open Experiment/ }).first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
log('--- open saved: focus', await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent), '| state:', await page.locator('[data-testid="edge-state"]').innerText(), '| save why:', await page.locator('#edge-save-why').innerText());
(await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
// Fatal error
await page.evaluate(() => { window.__failEdges = true; window.__live.length = 0; });
await page.locator('#edge-high').focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(2500);
log('--- fatal: state', await page.locator('[data-testid="edge-state"]').innerText(), '| run', await page.locator('[data-testid="edge-state"]').getAttribute('data-run'));
(await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('status pill', await page.locator('#status-pill').innerText(), await page.locator('#status-pill').getAttribute('data-state'));
log('banners', await page.evaluate(() => [...document.querySelectorAll('[data-banner]')].map(b => b.getAttribute('data-banner') + ': ' + b.textContent.trim().slice(0, 200))));
await page.screenshot({ path: 'fatal.png', fullPage: false });
await page.evaluate(() => { window.__failEdges = false; });
const retry = page.getByRole('button', { name: /retry|run again/i }); log('retry buttons', await retry.count(), JSON.stringify(await retry.allInnerTexts()));
await page.evaluate(() => { window.__live.length = 0; });
await page.getByRole('button', { name: 'Run again' }).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
try { await waitReady(page); await edgeReady(page); log('recovered after Run again: ', await page.locator('[data-testid="edge-state"]').innerText()); } catch (e) { log('NOT recovered', e.message.slice(0, 100), await page.locator('[data-testid="edge-state"]').innerText()); }
(await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
log('problems', JSON.stringify(problems));
await browser.close(); S.stop();
