import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert,[role=status],[role=alert],[aria-live]'); if (e) window.__live((e.id || e.className) + ': ' + e.textContent.trim().slice(0, 140)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(1000);
await p.click('button:has-text("Run analysis")'); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed', null, { timeout: 30000 });
live.length = 0;
// stage keys
await p.locator('.viewer__stage').focus();
await p.keyboard.press('o'); const m1 = await p.locator('figure.viewer').getAttribute('data-view');
await p.keyboard.press('o'); const m2 = await p.locator('figure.viewer').getAttribute('data-view');
check('stage o toggles overlay', m1 !== m2, `${m1}->${m2}`);
await p.keyboard.press('o');
await p.keyboard.press('+'); await p.keyboard.press('+'); const z = await p.locator('figure.viewer figcaption').textContent(); check('stage + zooms', /1[2-9]\d%|[2-9]\d\d%/.test(z), z);
await p.keyboard.press('ArrowRight'); await p.keyboard.press('0'); check('stage 0 fits', /100%/.test(await p.locator('figure.viewer figcaption').textContent()));
await p.keyboard.press('n');
console.log('after n focus', JSON.stringify(await focusInfo(p)), 'live', live.slice(-3));
check('n moves focus to table row', await p.evaluate(() => !!document.activeElement.closest('table')), JSON.stringify(await focusInfo(p)));
// shortcuts elsewhere do nothing
await p.locator('button:has-text("Run analysis"), button:has-text("Run again")').first().focus(); const before = await p.locator('figure.viewer').getAttribute('data-view'); await p.keyboard.press('o'); check('o outside stage inert', before === await p.locator('figure.viewer').getAttribute('data-view'));
// Tab leaves stage
await p.locator('.viewer__stage').focus(); await p.keyboard.press('Tab'); check('Tab leaves stage', !(await p.evaluate(() => document.activeElement.classList.contains('viewer__stage'))), JSON.stringify(await focusInfo(p)));
// table sort
const th = p.locator('th button', { hasText: 'Area' }); await th.click();
console.log('aria-sort', await p.locator('th[aria-sort]').evaluateAll(es => es.map(e => e.textContent.trim() + '=' + e.getAttribute('aria-sort'))), 'focus kept?', JSON.stringify(await focusInfo(p)));
console.log('sort live', live.slice(-2));
// row select by Enter on row button
const rowBtn = p.locator('tbody tr').nth(2).locator('button,a').first(); console.log('row btn count', await p.locator('tbody tr').nth(2).locator('button,a,[tabindex]').count());
await p.locator('tbody tr').nth(2).locator('button,a,[tabindex]').first().focus().catch(()=>{});
await p.keyboard.press('Enter'); await p.waitForTimeout(200);
console.log('row selected?', await p.evaluate(() => [...document.querySelectorAll('tr[aria-selected=true],tr.is-selected,[aria-current=true]')].length), JSON.stringify(await focusInfo(p)));
// tabs
await p.locator('[role=tab]').first().focus(); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
console.log('tab sel', await p.locator('[role=tab][aria-selected=true]').textContent(), 'focus', JSON.stringify(await focusInfo(p)));
await p.keyboard.press('End'); console.log('End ->', await p.locator('[role=tab][aria-selected=true]').textContent());
await p.keyboard.press('Home'); console.log('Home ->', await p.locator('[role=tab][aria-selected=true]').textContent());
await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
console.log('Provenance:', (await p.locator('[role=tabpanel]:visible').innerText()).slice(0, 700));
await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(100);
console.log('Quality:', (await p.locator('[role=tabpanel]:visible').innerText()).slice(0, 900));
await audit(p, 'analyze-quality-tab');
// Save
await p.click('button:has-text("Save to archive")'); await p.waitForTimeout(800);
console.log('save live', live.slice(-3)); console.log('save inline', await p.evaluate(() => [...document.querySelectorAll('.text-success,[role=status]')].map(e => e.textContent.trim()).filter(Boolean)));
console.log('button now', await p.locator('button:has-text("Save")').allTextContents(), 'focus', JSON.stringify(await focusInfo(p)));
// History
await p.locator('[role=tab]', { hasText: 'History' }).click(); await p.waitForTimeout(300);
console.log('history:', (await p.locator('[role=tabpanel]:visible').innerText()).slice(0, 500));
live.length = 0;
await p.locator('[role=tabpanel]:visible button', { hasText: 'Reproduce' }).first().click(); await p.waitForTimeout(4000);
console.log('reproduce live', live.slice(-3), 'pill', await p.locator('#status-pill').textContent());
await p.locator('[role=tab]', { hasText: 'History' }).click(); 
// Delete + undo
live.length = 0;
const del = p.locator('[role=tabpanel]:visible button', { hasText: 'Delete' }).first();
await del.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
console.log('delete live', live.slice(-3), 'focus', JSON.stringify(await focusInfo(p)), 'dialog?', await p.locator('dialog[open]').count());
console.log('undo btn', await p.locator('button', { hasText: /Undo/ }).allTextContents());
await p.locator('button', { hasText: /Undo/ }).first().click(); await p.waitForTimeout(400);
console.log('after undo focus', JSON.stringify(await focusInfo(p)), (await p.locator('[role=tabpanel]:visible').innerText()).slice(0, 200));
console.log('errors', p.errors);
await b.close();
