import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live((e.id||e.className) + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
// keyboard: select first checkbox
const cb = p.locator('input[aria-label^="Select baseline"]'); await cb.focus(); await p.keyboard.press('Space'); await p.waitForTimeout(300);
console.log('inspector:', (await p.locator('aside, .inspector, #meta-panel').first().innerText().catch(() => 'n/a')).slice(0, 1800));
const fields = await p.locator('form input, form select, form textarea').evaluateAll(es => es.map(e => ({ id: e.id, label: e.labels && e.labels[0] && e.labels[0].textContent.trim(), type: e.type, hint: e.getAttribute('aria-describedby') })));
console.log(JSON.stringify(fields));
await audit(p, 'project-inspector');
await p.screenshot({ path: 'inspector.png', fullPage: false });
console.log('errors', p.errors);
await b.close();
