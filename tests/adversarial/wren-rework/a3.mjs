import { fileURLToPath as __f } from 'node:url'; import { resolve as __r, join as __j } from 'node:path'; import { tmpdir as __t } from 'node:os';
const __ROOT = __r(__f(new URL('.', import.meta.url)), '../../..');
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const SITE = __j(__t(),'wren-rework-site2');
const server = spawn(process.execPath, [SITE + '/tools/serve.mjs', '--port', '0', '--quiet'], { cwd: SITE, stdio: ['ignore', 'pipe', 'pipe'] });
const base = await new Promise((res, rej) => { let b = ''; const on = d => { b += d; const m = /Serving .* at (http:\/\/[^\s]+)/.exec(b); if (m) res(m[1].replace(/\/$/, '')); }; server.stdout.on('data', on); server.stderr.on('data', on); setTimeout(() => rej(new Error(b)), 10000); });
const log = (...a) => console.log(...a);
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
await page.goto(base + '/#/archive'); await page.waitForSelector('#view h1');
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 60000 }).catch(async () => { await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 }); });
await page.waitForTimeout(1500);
log('--- Archive offline readiness (online, controlled)');
log((await page.locator('#offline').innerText()).replace(/\n+/g, ' | '));
log('structure', JSON.stringify(await page.evaluate(() => { const s = document.getElementById('offline'); return { tag: s.tagName, labelledby: s.getAttribute('aria-labelledby'), h2: s.querySelector('h2') && s.querySelector('h2').textContent, verdictRole: s.querySelector('[data-testid=offline-verdict]').getAttribute('role'), tbl: !!s.querySelector('table caption'), caption: s.querySelector('caption') && s.querySelector('caption').textContent, th: [...s.querySelectorAll('th')].map(t => t.scope + ':' + t.textContent) }; })));
await page.locator('#offline').scrollIntoViewIfNeeded(); await page.screenshot({ path: 'offline-ready.png' });
// offline pill
const live = []; await page.exposeFunction('__rec', s => live.push(s));
await page.evaluate(() => { new MutationObserver(() => __rec(document.getElementById('app-status').textContent)).observe(document.getElementById('app-status'), { childList: true, characterData: true, subtree: true }); });
await ctx.setOffline(true); await page.waitForTimeout(800);
const pill = page.locator('#conn-pill');
log('--- offline pill hidden?', await pill.evaluate(e => e.hidden), '| text', (await pill.innerText()).replace(/\s+/g, ' '), '| role', await pill.getAttribute('role'), '| announce:', JSON.stringify(live));
log('pill box', JSON.stringify(await pill.boundingBox()), 'pill tabbable?', await pill.getAttribute('tabindex'));
await page.screenshot({ path: 'offline-pill.png', clip: { x: 0, y: 0, width: 1280, height: 120 } });
log('archive text offline', (await page.locator('#offline').innerText()).replace(/\n+/g, ' | ').slice(0, 700));
await ctx.setOffline(false); await page.waitForTimeout(800); log('after online: pill hidden', await pill.evaluate(e => e.hidden), JSON.stringify(live));
// update banner: change sw.js bytes
fs.appendFileSync(SITE + '/sw.js', '\n// update probe ' + Date.now() + '\n');
await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
await page.waitForSelector('[data-testid="update-banner"]', { timeout: 30000 }).catch(() => log('NO BANNER'));
await page.waitForTimeout(500);
const b = page.locator('[data-testid="update-banner"]');
log('--- banner', await b.count(), (await b.innerText()).replace(/\n+/g, ' | '), '| role', await b.getAttribute('role'), '| announce', JSON.stringify(live.slice(-2)));
log('banner buttons', JSON.stringify(await b.locator('button').allInnerTexts()));
log('archive waiting msg', (await page.locator('#offline').innerText()).includes('An update is waiting'));
log('active element', await page.evaluate(() => document.activeElement.tagName));
// keyboard reachability: tab order position of banner
await page.evaluate(() => document.querySelector('#view h1').setAttribute('tabindex', '-1')); await page.locator('#view h1').focus();
let hit = -1; for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); const t = await page.evaluate(() => document.activeElement.className); if (/update-banner__action/.test(t)) { hit = i + 1; break; } }
log('tab presses from h1 to Reload:', hit);
await page.screenshot({ path: 'banner.png' });
// banner at 320
await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(300); await page.screenshot({ path: 'banner320.png' });
log('banner 320 box', JSON.stringify(await b.boundingBox()));
// Later
await page.setViewportSize({ width: 1280, height: 900 });
await b.getByRole('button', { name: 'Later' }).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
log('after Later: banner count', await b.count(), 'focus', await page.evaluate(() => document.activeElement.tagName), 'announce', JSON.stringify(live.slice(-1)));
await browser.close(); server.kill();
