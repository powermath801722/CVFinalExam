import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live(e.id + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
// make one saved analysis so counts non-trivial
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(800);
await p.click('button:has-text("Run analysis")'); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed'); await p.click('button:has-text("Save to archive")'); await p.waitForTimeout(600);
// Delete image with dependents via project page
await p.click('a.btn:text-is("Project")'); await p.waitForURL(/#\/project\//); await p.waitForTimeout(600);
const mb = p.locator('button[aria-label^="More actions for baseline_s1"]'); await mb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
console.log('image menu', await p.locator('[role=menuitem]:visible').allTextContents());
await p.locator('[role=menuitem]:visible', { hasText: 'Delete' }).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
console.log('delete image dlg:', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), '| focus', (await focusInfo(p)).text);
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
console.log('esc focus', JSON.stringify(await focusInfo(p)));
// delete image w/o dependents (jpeg) -> undo pattern
await p.locator('input[type=file]').first().setInputFiles(['fx/ok.png']); await p.waitForTimeout(1500);
const mb2 = p.locator('button[aria-label^="More actions for ok.png"]'); await mb2.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
await p.locator('[role=menuitem]:visible', { hasText: 'Delete' }).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
console.log('delete no-dep: dialogs', await p.locator('dialog[open]').count(), 'live', live.slice(-2), 'focus', JSON.stringify(await focusInfo(p)));
console.log('undo buttons', await p.locator('button:has-text("Undo")').allTextContents());
await p.locator('button:has-text("Undo")').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
console.log('after undo focus', JSON.stringify(await focusInfo(p)), 'image back', await p.locator('a:has-text("ok.png")').count());
// project delete with counts
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
const pm = p.locator('button[aria-label^="More actions for Nuclei"]'); await pm.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
await p.locator('[role=menuitem]:visible', { hasText: 'Delete' }).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
console.log('delete project dlg:', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), '| focus', (await focusInfo(p)).text);
console.log('btn order', await p.locator('dialog[open] button').allTextContents());
await audit(p, 'delete-project-dialog');
await p.screenshot({ path: 'dlg-delete-project.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// Export dialog
await pm.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
await p.locator('[role=menuitem]:visible', { hasText: 'Export' }).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
console.log('export dlg:', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), '| focus', (await focusInfo(p)).text);
const dl = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
await p.locator('dialog[open] button:has-text("Export")').last().click();
const d = await dl; console.log('download', d && d.suggestedFilename()); await p.waitForTimeout(800);
console.log('after export: dialog', await p.locator('dialog[open]').count(), 'live', live.slice(-2));
// Archive & reset
await p.goto(BASE + '#/archive'); await p.waitForTimeout(1000);
console.log('archive focus', JSON.stringify(await focusInfo(p)));
console.log((await p.locator('#view').innerText()).slice(0, 2500));
await audit(p, 'archive');
for (const a of ['export', 'verify', 'storage', 'recovery', 'reset', 'history']) { await p.goto(BASE + '#/archive#' + a); await p.waitForTimeout(500); console.log('anchor', a, 'focus', JSON.stringify(await focusInfo(p))); }
await p.screenshot({ path: 'archive.png', fullPage: true });
console.log('errors', p.errors);
await b.close();
