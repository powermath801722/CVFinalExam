import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live(e.id + ': ' + e.textContent.trim().slice(0, 200)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
// import bad files
const fi = p.locator('input[type=file]').first();
console.log('file input accept', await fi.getAttribute('accept'), 'multiple', await fi.getAttribute('multiple'));
await fi.setInputFiles(['fx/sixteen.png', 'fx/t.tif', 'fx/corrupt.png', 'fx/notimage.txt', 'fx/ok.png', 'fx/ok.png']);
await p.waitForTimeout(3000);
console.log('IMPORT LIVE', live.join('\n'));
console.log('queue', await p.evaluate(() => [...document.querySelectorAll('ul,ol')].filter(u => /Imported|Not imported|Skipped|Hashing/.test(u.textContent)).map(u => u.innerText).join('\n---\n').slice(0, 1500)));
console.log('pill', await p.locator('#status-pill').textContent());
await p.screenshot({ path: 'import-errors.png' });
// big image
live.length = 0;
await fi.setInputFiles(['fx/big.png']); await p.waitForTimeout(6000);
console.log('big import live', live.slice(-4));
console.log('big imported?', await p.locator('a:has-text("big.png")').count());
await p.locator('a:has-text("big.png")').first().click(); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(1500);
console.log('analyze big', await p.title(), JSON.stringify(await focusInfo(p)));
console.log('banners', await p.locator('#app-notices').innerText());
live.length = 0;
await p.click('button:has-text("Run analysis")'); await p.waitForTimeout(2500);
console.log('pill during', await p.locator('#status-pill').textContent(), 'title', await p.title());
console.log('run button now', await p.evaluate(() => [...document.querySelectorAll('button')].filter(b => /Run|Cancel/.test(b.textContent)).map(b => b.textContent.trim() + ':' + b.getAttribute('aria-disabled') + ':' + b.disabled + ' desc=' + b.getAttribute('aria-describedby'))));
// press run while running
await p.locator('button:has-text("Run analysis")').first().click().catch(() => {});
await p.screenshot({ path: 'running.png' });
await p.locator('button:has-text("Cancel")').first().click(); await p.waitForTimeout(500);
console.log('pill after cancel', await p.locator('#status-pill').textContent(), 'data-state', await p.locator('#status-pill').getAttribute('data-state'));
console.log('run btn during restart', await p.evaluate(() => [...document.querySelectorAll('button')].filter(b => /Run/.test(b.textContent)).map(b => b.textContent.trim() + ':aria-disabled=' + b.getAttribute('aria-disabled') + ' desc=' + (document.getElementById(b.getAttribute('aria-describedby') || '') || {}).textContent)));
await p.waitForTimeout(3000);
console.log('pill later', await p.locator('#status-pill').textContent());
console.log('LIVE', live.join('\n'));
console.log('focus', JSON.stringify(await focusInfo(p)));
// open popover to see cancelled actions
await p.locator('#status-pill').click(); console.log('popover', (await p.locator('#status-details').innerText()).replace(/\n+/g, ' | '));
await p.screenshot({ path: 'cancelled.png' });
console.log('errors', p.errors);
await b.close();
