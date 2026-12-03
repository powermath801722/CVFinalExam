import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
await p.goto(BASE + '#/archive'); await p.waitForTimeout(800);
const rb = p.locator('button:has-text("Reset all local data")');
await rb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await rb.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); // Cancel -> Reset? order: Cancel, Reset, (input is before)
console.log('focus', JSON.stringify(await focusInfo(p)));
await p.locator('dialog[open] input').focus(); await p.keyboard.type('RESET');
await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); console.log('focus2', JSON.stringify(await focusInfo(p)));
await p.keyboard.press('Enter');
for (let i = 0; i < 5; i++) { await p.waitForTimeout(1000); console.log(i, p.url(), await p.locator('dialog[open]').count()); }
await b.close();
