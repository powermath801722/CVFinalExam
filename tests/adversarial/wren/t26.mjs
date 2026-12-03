import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
await p.addInitScript(() => { const orig = navigator.storage.estimate.bind(navigator.storage); navigator.storage.estimate = async () => ({ usage: 8.7e9, quota: 1e10 }); });
const live = []; await p.exposeFunction('__live', t => live.push(t));
await p.addInitScript(() => { const go = () => new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live(e.id + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); go(); });
await p.goto(BASE); await p.waitForSelector('h1'); await p.waitForTimeout(3500);
console.log('pill', await p.locator('#status-pill').textContent());
console.log('banner', (await p.locator('#app-notices').innerText()).replace(/\n+/g, ' | '));
await p.locator('#status-pill').click(); console.log('popover', (await p.locator('#status-details').innerText()).replace(/\n+/g, ' | '));
console.log('live', live.slice(-4));
await audit(p, 'storage-warning');
await p.screenshot({ path: 'storage-warning.png' });
// dismiss via keyboard
await p.keyboard.press('Escape');
await p.locator('#app-notices button:has-text("Dismiss")').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
console.log('after dismiss pill', await p.locator('#status-pill').textContent(), 'focus', JSON.stringify(await focusInfo(p)));
// worker kill
const cdp = await ctx.newCDPSession(p);
const { targetInfos } = await cdp.send('Target.getTargets');
console.log('targets', targetInfos.map(t => t.type));
live.length = 0;
for (const t of targetInfos.filter(t => t.type === 'worker')) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(e => console.log('close err', e.message));
await p.waitForTimeout(3000);
console.log('after worker kill pill', await p.locator('#status-pill').textContent(), 'live', live);
await b.close();
