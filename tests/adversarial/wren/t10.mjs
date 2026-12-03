import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
await p.locator('button:has-text("New project")').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
const seq = [];
for (let i = 0; i < 8; i++) { await p.keyboard.press('Tab'); const f = await focusInfo(p); seq.push(f.tag + ':' + (f.label || f.text) + (f.inDialog ? '' : '(OUT)')); }
console.log(seq.join(' > '));
await p.keyboard.press('Escape');
// empty create via click
await p.locator('button:has-text("New project")').first().click(); await p.waitForTimeout(200);
await p.locator('dialog button:has-text("Create")').click(); await p.waitForTimeout(300);
console.log('empty create: err', await p.locator('dialog .field__error:not([hidden])').allTextContents(), 'invalid', await p.locator('dialog input').first().getAttribute('aria-invalid'), 'focus', JSON.stringify(await focusInfo(p)));
await p.keyboard.type('Proj 1'); await p.locator('dialog button:has-text("Create")').click(); await p.waitForURL(/#\/project\//); await p.waitForTimeout(500);
console.log('after create focus', JSON.stringify(await focusInfo(p)), 'empty state', (await p.locator('#view').innerText()).slice(0, 400));
await audit(p, 'empty project');
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
console.log('Projects listing', (await p.locator('#view').innerText()).slice(0, 500));
// menu keyboard
const mb = p.locator('button[aria-label^="More actions for Proj 1"]'); await mb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
console.log('menu expanded', await mb.getAttribute('aria-expanded'), 'items', await p.locator('[role=menuitem]').allTextContents(), 'focus', JSON.stringify(await focusInfo(p)));
await p.keyboard.press('ArrowDown'); console.log('down ->', (await focusInfo(p)).text); await p.keyboard.press('End'); console.log('End ->', (await focusInfo(p)).text);
await p.keyboard.press('Escape'); console.log('esc -> focus', JSON.stringify(await focusInfo(p)), await mb.getAttribute('aria-expanded'));
// Delete empty project via menu
await mb.focus(); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150); console.log('ArrowDown on button opens?', await mb.getAttribute('aria-expanded'));
await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
console.log('delete dlg:', (await p.locator('dialog[open]').innerText()).replace(/\n+/g, ' | '), '| focus', JSON.stringify(await focusInfo(p)));
await p.screenshot({ path: 'dlg-delete.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
console.log('after esc focus', JSON.stringify(await focusInfo(p)), 'project still there', await p.locator('text=Proj 1').count());
await b.close();
