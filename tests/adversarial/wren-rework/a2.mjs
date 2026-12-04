import { chromium, serve, waitReady, edgeReady, LIVE_OBSERVER } from './lib.mjs';
const S = await serve(); const log = (...a) => console.log(...a);
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { const W = window.Worker; window.Worker = class extends W { postMessage(m, t) { if (window.__failEdges && m && m.type === 'edges') { const id = m.id; setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'error', id, message: 'simulated wasm abort', stage: 'canny', fatal: true } })), 50); return; } return super.postMessage(m, t); } }; });
const page = await ctx.newPage();
await page.goto(S.base + '/#/edges'); await page.waitForSelector('#view h1');
await page.getByRole('button', { name: 'Open sample project' }).click();
await page.waitForFunction(() => /#\/edges\/.+/.test(location.hash), null, { timeout: 60000 }); await waitReady(page); await edgeReady(page);
await page.evaluate(LIVE_OBSERVER);
const pill = async () => (await page.locator('#status-pill').innerText()).replace(/\s+/g, ' ') + ' / ' + await page.locator('#status-pill').getAttribute('data-state');
await page.evaluate(() => { window.__failEdges = true; });
await page.locator('#edge-high').focus(); await page.keyboard.press('ArrowRight');
for (const t of [300, 1500, 4000]) { await page.waitForTimeout(t); log('t+', t, 'pill:', await pill(), '| run:', await page.locator('[data-testid="edge-state"]').getAttribute('data-run')); }
log('alert region', await page.locator('#app-alert').innerText().catch(()=>'?'));
log('notices', await page.evaluate(() => document.getElementById('app-notices') ? document.getElementById('app-notices').innerText : 'no #app-notices'));
log('focus', await page.evaluate(() => document.activeElement.id || document.activeElement.tagName));
await page.evaluate(() => { window.__failEdges = false; });
// keyboard: open the pill popover
await page.locator('#status-pill').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
log('popover:', (await page.locator('#status-details').innerText()).replace(/\s+/g, ' ').slice(0, 400));
log('popover focus', await page.evaluate(() => document.activeElement.tagName + ':' + document.activeElement.textContent.slice(0, 20)));
const btns = await page.locator('#status-details button').allInnerTexts(); log('popover buttons', JSON.stringify(btns));
await page.screenshot({ path: 'fatal-pop.png' });
await page.keyboard.press('Escape');
// Run again by keyboard
await page.evaluate(() => { window.__live.length = 0; });
await page.getByRole('button', { name: 'Run again' }).focus(); await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('[data-testid="edge-state"]').dataset.run === 'done', null, { timeout: 30000 });
await page.waitForTimeout(1000);
log('after Run again: pill:', await pill(), '| state', (await page.locator('[data-testid="edge-state"]').innerText()).slice(0, 60));
(await page.evaluate(() => window.__live)).forEach(x => log(JSON.stringify(x)));
await page.screenshot({ path: 'after-recover.png' });
await browser.close(); S.stop();
