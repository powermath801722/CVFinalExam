import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert,[role=status]'); if (e) window.__live((e.id||e.className) + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
await p.goto(BASE + '#/archive'); await p.waitForTimeout(800);
// anchor scroll
await p.goto(BASE + '#/archive#reset'); await p.waitForTimeout(800);
console.log('scrollY after #reset', await p.evaluate(() => scrollY), 'reset h2 top', await p.evaluate(() => Math.round(document.getElementById('ar-reset-h').getBoundingClientRect().top)));
const rb = p.locator('button:has-text("Reset all local data")'); await rb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
console.log('reset dlg:', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), '| focus', (await focusInfo(p)).text);
console.log('destructive disabled', await p.locator('dialog[open] button:has-text("Reset Everything")').evaluate(e => [e.disabled, e.getAttribute('aria-disabled'), e.getAttribute('aria-describedby')]));
console.log('buttons', await p.locator('dialog[open] button').allTextContents());
await p.screenshot({ path: 'dlg-reset.png' });
// type wrong
await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
console.log('focus now', JSON.stringify(await focusInfo(p)));
const inp = p.locator('dialog[open] input[type=text], dialog[open] input:not([type])'); console.log('input attrs', await inp.evaluate(e => [e.autocomplete, e.spellcheck, e.labels[0] && e.labels[0].textContent]));
await inp.fill('reset'); console.log('lowercase enables?', await p.locator('dialog[open] button:has-text("Reset Everything")').isDisabled());
await inp.fill('RESET '); console.log('trailing space enables?', await p.locator('dialog[open] button:has-text("Reset Everything")').isDisabled());
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
console.log('esc: open', await p.locator('dialog[open]').count(), 'focus', JSON.stringify(await focusInfo(p)), 'live', live.slice(-2));
console.log('projects still', await p.evaluate(async () => (await new Promise(r => { const q = indexedDB.open('microscope-lab'); q.onsuccess = () => { r(q.result.objectStoreNames.length); }; }))));
// confirm
await rb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
await inp.fill('RESET'); console.log('RESET enables?', !(await p.locator('dialog[open] button:has-text("Reset Everything")').isDisabled()));
live.length = 0;
await p.locator('dialog[open] button:has-text("Reset Everything")').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(4000);
console.log('after reset url', p.url(), 'focus', JSON.stringify(await focusInfo(p)), 'pill', await p.locator('#status-pill').textContent());
console.log('live', live); console.log((await p.locator('#view').innerText()).slice(0, 300));
console.log('errors', p.errors);
await b.close();
