import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const proj = p.url();
// skip link
await p.goto(BASE + '#/archive'); await p.waitForTimeout(600); await p.reload(); await p.waitForTimeout(800);
await p.locator('#skip-link').focus();
const sk = await p.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return [a.textContent.trim(), Math.round(r.top), Math.round(r.height), getComputedStyle(a).outlineStyle]; });
console.log('first tab', sk); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
console.log('after skip activate', JSON.stringify(await focusInfo(p)));
// drop zone
await p.goto(proj); await p.waitForTimeout(800);
console.log('dropzone', await p.evaluate(() => { const d = [...document.querySelectorAll('[role=button],div[tabindex="0"]')].find(e => /Drop 8-bit/.test(e.textContent)); return d ? [d.tagName, d.getAttribute('role'), d.getAttribute('tabindex'), d.getAttribute('aria-label')] : null; }));
// blind mode
const sw = p.locator('input[role=switch]').first(); await sw.focus(); await p.keyboard.press('Space'); await p.waitForTimeout(300);
console.log('blind', await sw.isChecked(), 'chip', await p.locator('text=Blind mode on').count(), 'group filter present', await p.locator('#f-group, select:has(option:text("All groups"))').count());
await p.keyboard.press('Space');
// Rename dialog from project card
await p.goto(BASE + '#/'); await p.waitForTimeout(600);
const mb = p.locator('button[aria-label^="More actions for Nuclei"]'); await mb.focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
console.log('rename dlg', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), JSON.stringify(await focusInfo(p)));
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
console.log('focus after', JSON.stringify(await focusInfo(p)));
// Compare enlarge + open in analyze
await p.goto(proj); await p.waitForTimeout(600);
await p.click('a:has-text("sparse_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.click('a.btn:text-is("Compare")'); await p.waitForURL(/#\/compare\//);
await p.waitForTimeout(800); await p.locator('button:has-text("Run all 10")').click(); await p.waitForTimeout(500); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed', null, { timeout: 90000 });
await p.waitForTimeout(1500); const en = p.locator('button:has-text("Enlarge")').first(); await en.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
console.log('enlarge dlg', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | ').slice(0, 200), JSON.stringify(await focusInfo(p)), 'img alt', await p.locator('dialog[open] canvas,dialog[open] img').evaluateAll(es => es.map(e => e.getAttribute('aria-label') || e.alt)));
await p.keyboard.press('Escape'); await p.waitForTimeout(300); console.log('after', JSON.stringify(await focusInfo(p)));
const oa = p.locator('a:has-text("Open in Analyze"), button:has-text("Open in Analyze")').nth(2); await oa.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
console.log('handoff', p.url(), await p.locator('select').first().inputValue(), (await p.locator('#view').innerText()).includes('Out of date'));
// J3 history Load
console.log('compare table sortable?'); 
console.log('errors', p.errors);
await b.close();
