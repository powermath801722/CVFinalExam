import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
const p = await setup(b);
const proj = p.url();
// make an analysis available on analyze view
await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(500);
const aurl = p.url(); const iid = aurl.split('/analyze/')[1];
const pid = proj.split('/project/')[1];
const routes = { projects: '#/', project: `#/project/${pid}`, analyze: `#/analyze/${iid}`, compare: `#/compare/${iid}`, validate: `#/validate/${iid}`, quant: `#/quant/${pid}`, archive: '#/archive', learn: '#/learn/segmentation', morph: `#/morphometry/${iid}`, qc: `#/qc/${pid}`, trouble: '#/troubleshooting' };
for (const [w, h, label] of [[320, 640, '320'], [640, 450, '200%zoom'], [1280, 900, '1280']]) {
  await p.setViewportSize({ width: w, height: h });
  for (const [name, hash] of Object.entries(routes)) {
    await p.goto(BASE + hash); await p.waitForTimeout(900);
    if (name === 'analyze') { await p.click('button:has-text("Run analysis")'); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed'); await p.waitForTimeout(300); }
    const r = await p.evaluate(() => {
      const de = document.documentElement; const over = [];
      const vw = de.clientWidth;
      for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.width && r.right > vw + 1 && !el.closest('.table-wrap,[role=region],.viewer__stage,.visually-hidden,.skip-link,canvas,pre,.chart')) { const sc = (() => { for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (['auto', 'scroll', 'hidden'].includes(o) && e !== document.body && e !== de) return true; } return false; })(); if (!sc) over.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className).slice(0, 30) + ' r=' + Math.round(r.right)); } }
      return { sw: de.scrollWidth, cw: vw, over: over.slice(0, 4), hdrH: Math.round(document.getElementById('toolbar').getBoundingClientRect().height), sticky: getComputedStyle(document.getElementById('toolbar')).position };
    });
    const flag = r.sw > r.cw + 1 || r.over.length;
    console.log(`${flag ? 'FAIL' : 'ok  '} ${label} ${name}: scrollW=${r.sw} clientW=${r.cw} header=${r.hdrH} ${r.over.join(' ; ')}`);
    if (w === 320 && ['projects', 'analyze', 'quant', 'validate'].includes(name)) await p.screenshot({ path: `r320-${name}.png`, fullPage: true });
    if (w === 640 && ['projects', 'analyze', 'quant', 'validate'].includes(name)) await p.screenshot({ path: `r640-${name}.png`, fullPage: false });
  }
}
await b.close();
