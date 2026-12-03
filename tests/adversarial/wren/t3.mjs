import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
await focusWalk(p, 60, 'project');
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(1200);
await focusWalk(p, 80, 'analyze-initial');
// sliders
const sl = p.locator('input[type=range]').first();
const lbl = await sl.getAttribute('aria-label'); console.log('first slider', lbl, await sl.evaluate(e => e.id), await sl.inputValue());
await sl.focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('PageUp'); console.log('after keys', await sl.inputValue(), 'preset now', await p.locator('select').first().inputValue());
console.log('custom note', await p.locator('text=Modified from').count());
// number field linkage
const nums = await p.locator('input[type=number]').evaluateAll(es => es.map(e => ({ id: e.id, label: (e.labels[0] || {}).textContent, aria: e.getAttribute('aria-label'), v: e.value })));
console.log('numbers', JSON.stringify(nums));
// advanced
await p.click('button:has-text("Advanced parameters")'); await p.waitForTimeout(300);
console.log('adv expanded', await p.locator('button:has-text("Advanced parameters")').getAttribute('aria-expanded'));
console.log('fieldsets', await p.locator('fieldset > legend').allTextContents());
await audit(p, 'analyze-advanced');
// invalid blocksize
const sel = p.locator('select', { has: p.locator('option:text("Adaptive mean")') });
console.log('threshold selects', await sel.count());
await p.screenshot({ path: 'adv.png', fullPage: false });
console.log('errors', p.errors);
await b.close();
