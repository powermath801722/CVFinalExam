// Drives 03-destructive-reset-confirmation.html in real Chromium (Playwright) and checks the pattern's guarantees.
// Run: node knowledge/ux-designer-apple-hig/examples/03-check-in-chromium.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // pre-installed globally in this environment
import { pathToFileURL } from 'node:url'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const page_url = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '03-destructive-reset-confirmation.html')).href;
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(page_url);
const check = (name, ok) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
// the dialog 'close' event is dispatched asynchronously (queued task) → wait for it instead of reading immediately
const lastEvent = async (n) => { await p.waitForFunction((n) => window.__events.length >= n, n); return p.evaluate(() => window.__events.at(-1)); };
const focusedId = () => p.evaluate(() => document.activeElement?.id);

await p.click('#open-reset');
check('dialog open and modal', await p.evaluate(() => document.getElementById('reset-dialog').open));
check('initial focus on Cancel (safe default)', (await focusedId()) === 'cancel');
check('counts shown in text', (await p.textContent('#counts')) === '12 images and 31 analyses');
check('Delete disabled before typing', await p.isDisabled('#confirm'));
await p.fill('#confirm-text', 'reset');
check('lower-case "reset" does not enable Delete', await p.isDisabled('#confirm'));
await p.keyboard.press('Escape');
check('Esc closes and cancels', (await lastEvent(1)) === 'cancel');
check('focus returned to opener', (await focusedId()) === 'open-reset');

await p.click('#open-reset');
await p.click('#export-first');
check('export offered inside dialog', (await p.evaluate(() => window.__events.includes('export'))));
await p.fill('#confirm-text', 'RESET');
check('typed RESET enables Delete', !(await p.isDisabled('#confirm')));
await p.click('#confirm');
check('reset performed', (await lastEvent(3)) === 'reset');
console.log('status text:', await p.textContent('#status'));
await b.close();
// Verified: ran with node v22.23.5 + globally installed Playwright Chromium on 2026-12-03. Output: 10/10 PASS
//   (dialog modal; initial focus Cancel; counts shown; Delete disabled until exact "RESET"; Esc cancels; focus returns to opener;
//   export offered; reset performed). status text: "All local data deleted. The app has been restored to its initial state."
// Gotcha found by running: <dialog>'s 'close' event is queued asynchronously — the first version read window.__events right
// after pressing Esc and FAILED; tests must wait (waitForFunction) for the event.
