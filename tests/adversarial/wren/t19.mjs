import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const live = [];
await p.exposeFunction('__live', t => live.push(t));
await p.evaluate(() => { new MutationObserver(ms => { for (const m of ms) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; const e = t && t.closest && t.closest('#app-status,#app-alert'); if (e) window.__live((e.id||e.className) + ': ' + e.textContent.trim().slice(0, 250)); } }).observe(document, { childList: true, subtree: true, characterData: true }); });
const proj = p.url();
const assign = [['baseline_s1.png', 'Control', '1'], ['noisy_s1.png', 'Control', '2'], ['blurred_s1.png', 'Treated', '3'], ['uneven-illumination_s1.png', 'Treated', '4']];
for (const [n, g, r] of assign) {
  await p.goto(proj); await p.waitForTimeout(500);
  await p.locator(`input[aria-label^="Select ${n}"]`).check(); await p.waitForTimeout(200);
  await p.getByLabel('Group', { exact: true }).last().fill(g); await p.getByLabel('Biological replicate').fill(r);
  await p.locator('button:has-text("Save metadata"), button:has-text("Save")').first().click(); await p.waitForTimeout(500);
  if (n === 'baseline_s1.png') console.log('meta live', live.slice(-2), 'focus', JSON.stringify(await focusInfo(p)));
  await p.click(`a:has-text("${n}")`); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(500);
  await p.click('button:has-text("Run analysis")'); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed'); await p.click('button:has-text("Save to archive")'); await p.waitForTimeout(500);
}
await p.goto(proj); await p.waitForTimeout(500);
await p.click('a:text-is("Quantify")'); await p.waitForURL(/#\/quant\//); await p.waitForTimeout(1500);
console.log('quant focus', JSON.stringify(await focusInfo(p)), await p.title());
console.log((await p.locator('#view').innerText()).slice(0, 4500));
await audit(p, 'quant');
await focusWalk(p, 60, 'quant');
await p.screenshot({ path: 'quant.png', fullPage: true });
console.log('errors', p.errors);
await b.close();
