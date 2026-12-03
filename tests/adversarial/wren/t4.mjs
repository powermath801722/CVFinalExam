import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(1200);
await p.click('summary:has-text("Advanced parameters")'); await p.waitForTimeout(300);
console.log('details open', await p.locator('details:has(summary:text("Advanced parameters"))').evaluate(e => e.open));
console.log('fieldsets', await p.locator('fieldset > legend').allTextContents());
await audit(p, 'analyze-advanced');
// threshold method -> adaptive mean, set block size 50
const thr = p.locator('select').filter({ has: p.locator('option', { hasText: 'Adaptive mean' }) }).last();
console.log('thr sel count', await p.locator('select').filter({ has: p.locator('option', { hasText: 'Adaptive mean' }) }).count());
await thr.selectOption({ label: 'Adaptive mean' }).catch(e => console.log('sel err', e.message.slice(0, 100)));
const bs = p.locator('#n-62');
await bs.fill('50'); await bs.blur(); await p.waitForTimeout(300);
console.log('bs invalid', await bs.getAttribute('aria-invalid'), 'desc', await bs.getAttribute('aria-describedby'));
console.log('inline text', await p.evaluate(() => [...document.querySelectorAll('.field__error:not([hidden])')].map(e => e.textContent + ' | btns: ' + [...e.parentElement.querySelectorAll('button')].map(b => b.textContent).join(','))));
// not-used group
console.log('disabled count', await p.locator('details fieldset[disabled], details input:disabled, details select:disabled').count());
console.log('not used text', await p.locator('text=not used by this preset').count());
// max side options
console.log('maxSide options', await p.locator('select option', { hasText: 'full resolution' }).allTextContents());
await p.screenshot({ path: 'adv.png' });
// help tooltip: Esc closes
await p.locator('button[aria-label^="Help: Smoothing"]').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
console.log('help expanded', await p.locator('button[aria-label^="Help: Smoothing"]').first().getAttribute('aria-expanded'), 'describedby', await p.locator('button[aria-label^="Help: Smoothing"]').first().getAttribute('aria-describedby'));
console.log('tip visible', await p.evaluate(() => [...document.querySelectorAll('[role=tooltip],.tip,.help-pop')].map(e => e.textContent.slice(0, 60) + ' hidden=' + e.hidden)));
await p.keyboard.press('Escape'); await p.waitForTimeout(100);
console.log('after esc', await p.evaluate(() => [...document.querySelectorAll('[role=tooltip],.tip,.help-pop')].map(e => 'hidden=' + e.hidden + ' disp=' + getComputedStyle(e).display)), JSON.stringify(await focusInfo(p)));
// mod+enter
await p.evaluate(() => document.activeElement.blur());
await p.keyboard.press('Control+Enter'); await p.waitForTimeout(500);
console.log('pill after Ctrl+Enter', await p.locator('#status-pill').textContent());
await p.waitForTimeout(5000);
console.log('pill', await p.locator('#status-pill').textContent());
console.log('errors', p.errors);
await b.close();
