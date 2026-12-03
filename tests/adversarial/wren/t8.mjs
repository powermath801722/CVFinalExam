import { chromium, BASE, check, newPage, audit, focusInfo } from './lib.mjs';
const b = await chromium.launch();
const p = await newPage(b);
let block = true;
await p.route('**/vendor/opencv-4.12.0/opencv.js', r => block ? r.fulfill({ status: 500, body: 'nope' }) : r.continue());
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.addInitScript(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live(e.id + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
await p.goto(BASE); await p.waitForSelector('h1'); await p.waitForTimeout(6000);
console.log('pill', await p.locator('#status-pill').textContent(), 'live', live);
await p.locator('#status-pill').click();
console.log('popover', (await p.locator('#status-details').innerText()).replace(/\n+/g, ' | '));
await p.screenshot({ path: 'init-failed.png' });
await audit(p, 'init-failed');
// can the user browse & create project while engine failed?
await p.keyboard.press('Escape');
console.log('Analyze nav w/o image -> ', await p.locator('[data-nav=analyze]').getAttribute('href'));
await p.click('[data-nav=analyze]'); await p.waitForTimeout(800);
console.log('picker:', (await p.locator('#view').innerText()).slice(0, 500), '| focus', JSON.stringify(await focusInfo(p)), await p.title());
// Retry w/ engine allowed
block = false;
await p.locator('#status-pill').click();
await p.locator('#status-details button', { hasText: 'Restart engine' }).click(); await p.waitForTimeout(5000);
console.log('after restart pill', await p.locator('#status-pill').textContent(), 'live', live.slice(-3));
console.log('errors', p.errors.slice(0, 5));
await b.close();
