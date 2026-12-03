import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
for (const n of ['baseline_s1.png', 'touching_s1.png', 'sparse_s1.png']) {
  await p.goto(BASE + '#/'); await p.waitForTimeout(500);
  await p.click('a:has-text("Nuclei demo")'); await p.waitForTimeout(500);
  await p.click(`a:has-text("${n}")`); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(500);
  await p.click('a.btn:text-is("Validate")'); await p.waitForURL(/#\/validate\//); await p.waitForTimeout(600);
  await p.locator('#val-ref').selectOption({ index: 1 });
  await p.click('button:has-text("Run default analysis now")'); await p.waitForTimeout(3500);
  const t = await p.locator('table').first().innerText().catch(() => 'no table');
  console.log(n, t.replace(/\n/g, ' | ').replace(/\t/g, ' ').slice(0, 420));
}
await b.close();
