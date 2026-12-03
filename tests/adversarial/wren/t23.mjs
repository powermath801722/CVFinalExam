import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b, {});
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
await p.screenshot({ path: 'projects-1280.png' });
// text size 200%
await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
await p.waitForTimeout(300);
console.log('text200 scroll', await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]));
await p.screenshot({ path: 'text200.png' });
const proj = await p.evaluate(() => 0);
// text spacing via CSSOM on all elements
await p.evaluate(() => { document.documentElement.style.fontSize = ''; const s = new CSSStyleSheet(); s.replaceSync('*{line-height:1.5 !important;letter-spacing:0.12em !important;word-spacing:0.16em !important} p{margin-bottom:2em !important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; });
await p.waitForTimeout(300);
const clipped = await p.evaluate(() => [...document.querySelectorAll('button,a,label,h1,h2,h3,.badge,.status-pill,.callout')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible').map(e => e.tagName + ' ' + e.textContent.trim().slice(0, 30)).slice(0, 8));
console.log('text spacing clipped', clipped);
await p.screenshot({ path: 'spacing.png' });
await b.close();
