import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
async function dlgTest(name, openFn, { escCloses = true, expectInitial } = {}) {
  await openFn();
  await p.waitForTimeout(300);
  const open = await p.locator('dialog[open]').count();
  if (!open) { check(`${name}: opens`, false); return; }
  const f0 = await focusInfo(p);
  const title = await p.locator('dialog[open] h2').first().textContent();
  const labelled = await p.locator('dialog[open]').getAttribute('aria-labelledby');
  const modal = await p.evaluate(() => { const d = document.querySelector('dialog[open]'); return d.matches(':modal'); });
  const seen = new Set(); let escaped = false;
  for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); const f = await focusInfo(p); seen.add(f.tag + f.text); if (!f.inDialog) escaped = true; }
  for (let i = 0; i < 6; i++) { await p.keyboard.press('Shift+Tab'); const f = await focusInfo(p); if (!f.inDialog) escaped = true; }
  const btns = await p.locator('dialog[open] button').allTextContents();
  console.log(`DIALOG ${name}: title="${title}" initial=${f0.tag}:${f0.text || f0.label} modal=${modal} labelled=${!!labelled} buttons=${JSON.stringify(btns.map(s => s.trim()))}`);
  check(`${name}: modal+labelled+trap`, modal && labelled && !escaped);
  await audit(p, 'dlg ' + name);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const stillOpen = await p.locator('dialog[open]').count();
  const fr = await focusInfo(p);
  console.log(`   after Esc: open=${stillOpen} focus=${fr.tag}:${fr.label || fr.text}`);
  return { stillOpen, fr };
}
// New project via keyboard
const np = p.locator('button:has-text("New project")').first();
await np.focus();
await dlgTest('New project', async () => { await p.keyboard.press('Enter'); });
console.log('opener restored?', await p.evaluate(() => document.activeElement.textContent.trim()));
// discard gate
await np.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
await p.keyboard.press('Enter'); // create with empty name?
await p.waitForTimeout(300);
console.log('empty create: error shown', await p.locator('dialog .field__error:not([hidden])').allTextContents(), 'focus', JSON.stringify(await focusInfo(p)), 'name aria-invalid', await p.locator('dialog input').first().getAttribute('aria-invalid'));
await p.keyboard.type('Test A'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
console.log('esc with content: dialog still open', await p.locator('dialog[open]').count(), 'gate text', await p.locator('dialog [role=group]').allInnerTexts(), 'focus', JSON.stringify(await focusInfo(p)));
await p.keyboard.press('Enter'); // Keep editing
await p.waitForTimeout(200); console.log('keep editing -> focus', JSON.stringify(await focusInfo(p)), 'gate gone', await p.locator('dialog [role=group]').count());
await p.keyboard.press('Escape'); await p.waitForTimeout(200); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
await p.keyboard.press('Escape'); await p.waitForTimeout(100);
console.log('state', await p.locator('dialog[open]').count(), JSON.stringify(await focusInfo(p)));
await p.keyboard.press('Escape');
await p.screenshot({ path: 'dlg-newproject.png' });
await b.close();
