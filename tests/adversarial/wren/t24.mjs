import { chromium, BASE, check, newPage, audit, focusInfo, setup } from './lib.mjs';
const b = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  const p = await setup(b, { colorScheme: scheme, reducedMotion: 'reduce' });
  const proj = p.url(); const pid = proj.split('/project/')[1];
  await p.click('a:has-text("baseline_s1.png")'); await p.waitForURL(/#\/analyze\//); await p.waitForTimeout(600);
  const iid = p.url().split('/analyze/')[1];
  await p.click('button:has-text("Run analysis")'); await p.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'completed'); await p.waitForTimeout(300);
  const anim = await p.evaluate(() => { const out = []; for (const e of document.querySelectorAll('*')) { const cs = getComputedStyle(e); if (cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.01) out.push(e.className.toString().slice(0, 30) + ' ' + cs.animationName + ' ' + cs.animationDuration); if (parseFloat(cs.transitionDuration) > 0.05) out.push('T:' + e.className.toString().slice(0, 30) + ' ' + cs.transitionDuration); } return [...new Set(out)].slice(0, 8); });
  console.log(`[${scheme}] reduced-motion residual animations/transitions:`, anim);
  await audit(p, `${scheme} analyze+result`);
  for (const [n, h] of [['projects', '#/'], ['project', `#/project/${pid}`], ['quant', `#/quant/${pid}`], ['compare', `#/compare/${iid}`], ['validate', `#/validate/${iid}`], ['archive', '#/archive'], ['learn', '#/learn/limitations'], ['qc', `#/qc/${pid}`]]) { await p.goto(BASE + h); await p.waitForTimeout(700); await audit(p, `${scheme} ${n}`); }
  // pill states contrast
  const pill = await p.evaluate(() => { const out = {}; const pl = document.getElementById('status-pill'); for (const c of ['is-loading', 'is-init', 'is-ready', 'is-processing', 'is-done', 'is-cancelled', 'is-error', 'is-warning', 'is-recovering']) { pl.className = 'status-pill ' + c; const cs = getComputedStyle(pl); out[c] = [cs.color, cs.backgroundColor, cs.borderColor]; } return out; });
  const lum = c => { const m = c.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const bgBase = await p.evaluate(() => getComputedStyle(document.getElementById('toolbar')).backgroundColor + '|' + getComputedStyle(document.body).backgroundColor);
  for (const [k, [fg, bg, bd]] of Object.entries(pill)) { const L1 = lum(fg), L2 = lum(bg.includes('0)') ? 'rgb(245,245,247)' : bg); console.log(`[${scheme}] pill ${k}: text ${((Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05)).toFixed(2)}:1 fg=${fg} bg=${bg}`); }
  await p.close();
}
await b.close();
