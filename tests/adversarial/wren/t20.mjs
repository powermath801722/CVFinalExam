import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const proj = p.url();
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(500);
await p.click('a.btn:text-is("Morphometry")'); await p.waitForURL(/#\/morphometry\//); await p.waitForTimeout(2500);
console.log('MORPH', await p.title(), JSON.stringify(await focusInfo(p)));
console.log((await p.locator('#view').innerText()).slice(0, 2500));
await audit(p, 'morphometry');
await p.goto(proj); await p.waitForTimeout(400);
await p.click('a:text-is("Quality")'); await p.waitForURL(/#\/qc\//); await p.waitForTimeout(500);
console.log('QC', await p.title(), JSON.stringify(await focusInfo(p)));
console.log((await p.locator('#view').innerText()).slice(0, 1800));
const btn = p.locator('#view button').first();
console.log('QC buttons', await p.locator('#view button').allTextContents());
await audit(p, 'qc');
for (const h of ['#/learn/about', '#/learn/limitations', '#/learn/nope', '#/resources', '#/troubleshooting', '#/bogus', '#/analyze', '#/analyze/zzz', '#/compare', '#/validate', '#/quant', '#/project/zzz']) {
  await p.goto(BASE + h); await p.waitForTimeout(700);
  const r = await audit(p, h);
  console.log('   focus', JSON.stringify(await focusInfo(p)), '| h1:', await p.locator('h1').allTextContents());
}
console.log('errors', p.errors);
await b.close();
