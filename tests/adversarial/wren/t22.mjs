import { chromium, BASE, check, newPage, audit, focusInfo, setup, focusWalk } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b, {});
await p.setViewportSize({ width: 320, height: 640 });
await p.goto(BASE + '#/'); await p.waitForTimeout(800);
await p.screenshot({ path: 'n320-top.png' });
console.log('nav info', await p.evaluate(() => { const n = document.getElementById('sidebar'); const nav = document.getElementById('main-nav'); const cs = getComputedStyle(nav); return { sidebarPos: getComputedStyle(n).position, navOverflowX: cs.overflowX, navSW: nav.scrollWidth, navCW: nav.clientWidth, tabindex: nav.getAttribute('tabindex'), sidebarH: n.getBoundingClientRect().height, toolbarTop: document.getElementById('toolbar').getBoundingClientRect().top }; }));
// tab from top
await p.evaluate(() => { document.activeElement.blur(); });
const seq = []; for (let i = 0; i < 16; i++) { await p.keyboard.press('Tab'); const f = await p.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return a.textContent.trim().slice(0, 18) + '@' + Math.round(r.left) + ',' + Math.round(r.top); }); seq.push(f); }
console.log(seq.join(' > '));
// after tabbing to last nav item, is it scrolled into view and not obscured?
await p.screenshot({ path: 'n320-tab.png' });
// 200% text size: increase root font-size and check
await p.setViewportSize({ width: 1280, height: 900 });
await p.addStyleTag({ content: 'html{font-size:200% !important}' }); await p.goto(BASE + '#/'); await p.waitForTimeout(500);
console.log('text200 scroll', await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]));
await p.screenshot({ path: 'text200.png' });
// text spacing
await p.addStyleTag({ content: '*{line-height:1.5 !important;letter-spacing:0.12em !important;word-spacing:0.16em !important} p{margin-bottom:2em !important}' });
await p.waitForTimeout(300); await p.screenshot({ path: 'spacing.png' });
await b.close();
