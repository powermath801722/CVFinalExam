// Probe: OOM poisoning + recovery, single huge allocation crash, exceptionFromPtr(garbage) crash, slow-legal-config vs watchdog,
// orphan worker targets (CDP), compare-style responsiveness. Run: node tests/adversarial/probe-worker3.mjs [section ...]
//   sections: efp oom oom-watchdog huge tophat orphans responsive   (default: all)
import { start, newPage, reporter } from './probe-worker-lib.mjs';
const want = process.argv.slice(2); const on = (s) => !want.length || want.includes(s);
const env = await start(); const { log, done } = reporter();
const fresh = async (fn) => { const p = await newPage(env); try { return await fn(p); } finally { await p.page.close().catch(() => {}); } };
console.log('Chromium', env.browser.version());
try {
  if (on('efp')) for (const [name, ptr] of [['-1', '-1'], ['heap-1', 'cv.HEAPU8.length-1'], ['heap-16', 'cv.HEAPU8.length-16'], ['1<<30', '1<<30']]) {
    log(`efp cv.exceptionFromPtr(${name}) directly in worker`, null, await fresh(async ({ page, lines }) => {
      await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); window.__c = c; await c.init(); });
      const wk = page.workers().at(-1); let r; try { r = await wk.evaluate(`(()=>{ try { const e = cv.exceptionFromPtr(${ptr}); return 'returned ' + typeof e; } catch (e) { return 'threw ' + e; } })()`); } catch (e) { r = 'WORKER EVAL FAILED: ' + String(e).slice(0, 60); }
      return { r, rendererCrash: lines.some((l) => /CRASH/.test(l)) };
    }));
  }
  if (on('efp')) log('efp errorMessage(<garbage number>) end-to-end (what the worker calls on a numeric throw)', null, await fresh(async ({ page, lines }) => {
    await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); window.__c = c; await c.init(); });
    const wk = page.workers().at(-1); let r; try { r = await wk.evaluate(`errorMessage(-1).slice(0,80)`); } catch (e) { r = 'WORKER EVAL FAILED: ' + String(e).slice(0, 60); }
    return { r, rendererCrash: lines.some((l) => /CRASH/.test(l)) };
  }));
  if (on('oom')) log('oom 8192² maxSide 8192 then follow-up jobs (timeout 300 s)', null, await fresh(async ({ page }) => {
    return page.evaluate(async () => {
      const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 300000 }); const st = []; c.onState = (s) => { if (st.at(-1) !== s) st.push(s); };
      await c.init(); const oc = new OffscreenCanvas(8192, 8192); const g = oc.getContext('2d'); g.fillStyle = '#202020'; g.fillRect(0, 0, 8192, 8192); g.fillStyle = '#d0d0d0';
      for (let y = 40; y < 8192; y += 96) for (let x = 40; x < 8192; x += 96) { g.beginPath(); g.arc(x, y, 12, 0, 6.3); g.fill(); }
      const bmp = await createImageBitmap(oc); const out = {}; const t0 = performance.now();
      const r = await T.settle(c.analyze(bmp, { maxSide: 8192 })); out.big = { ok: r.ok, reason: r.reason, stage: r.stage, msg: (r.msg || '').slice(0, 120), s: Math.round((performance.now() - t0) / 1000) };
      out.stateAfterBig = c.state; out.heapAfterBig = Math.round((c.info?.heap || 0) / 2 ** 20);
      out.followups = []; for (let i = 0; i < 3; i++) { const f = await T.settle(c.analyze(T.makeImage(256, 2), {})); out.followups.push(f.ok ? 'ok count ' + f.v.count : `${f.reason}/${f.stage}: ${f.msg}`); }
      out.qcFollow = (await T.settle(c.qc(T.makeImage(256, 2), {}))).ok; out.memFollow = (await T.settle(c.memory())).ok;
      out.statesSeen = st.join('>'); out.created = __w.created;
      c.restart(); await T.waitState(c, 'ready'); const a = await T.settle(c.analyze(T.makeImage(256, 2), {})); out.afterRestart = a.ok ? 'ok count ' + a.v.count : a.msg; out.heapAfterRestart = Math.round(((await T.settle(c.memory())).v?.heap || 0) / 2 ** 20);
      c.dispose(); return out;
    });
  }));
  if (on('oom-watchdog')) log('oom-watchdog same job under DEFAULT 60 s watchdog', null, await fresh(async ({ page }) => page.evaluate(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); const oc = new OffscreenCanvas(8192, 8192); const g = oc.getContext('2d'); g.fillStyle = '#202020'; g.fillRect(0, 0, 8192, 8192);
    const bmp = await createImageBitmap(oc); const t0 = performance.now(); const r = await T.settle(c.analyze(bmp, { maxSide: 8192 }));
    const out = { s: Math.round((performance.now() - t0) / 1000), reason: r.reason, msg: (r.msg || '').slice(0, 100) }; await T.waitState(c, 'ready');
    const f = await T.settle(c.analyze(T.makeImage(256, 2), {})); out.follow = f.ok ? 'ok' : f.msg; c.dispose(); return out;
  })));
  if (on('huge')) for (const [w, h] of [[14000, 14000], [16000, 16000], [16384, 16384]]) {
    log(`huge plain {data} ${w}x${h} (${(w * h * 4 / 2 ** 30).toFixed(3)} GiB RGBA) default config`, null, await fresh(async ({ page, lines }) => {
      const r = await page.evaluate(async ([w, h]) => {
        const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 300000 }); await c.init(); let data; try { data = new Uint8ClampedArray(w * h * 4).fill(40); } catch (e) { return { alloc: e.name }; }
        const t0 = performance.now(); const r = await T.settle(c.analyze({ data, width: w, height: h }, {}));
        const out = { ok: r.ok, reason: r.reason, stage: r.stage, msg: (r.msg || '').slice(0, 140), s: Math.round((performance.now() - t0) / 100) / 10 };
        const f = await T.settle(c.analyze(T.makeImage(256, 2), {})); out.follow = f.ok ? 'ok' : `${f.reason}/${f.stage}: ${f.msg}`; c.dispose(); return out;
      }, [w, h]).catch((e) => ({ evalError: String(e).slice(0, 80) }));
      r.rendererCrash = lines.some((l) => /CRASH/.test(l)); return r;
    }));
  }
  if (on('tophat')) log('tophat radius 250 / median ksize 31 / bilateral timing vs 60 s watchdog (UI-legal values)', null, await fresh(async ({ page }) => page.evaluate(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 600000 }); await c.init();
    for (const [name, n, cfg] of [['tophat250 1024', 1024, { background: { method: 'tophat', radius: 250 } }], ['tophat250 2048', 2048, { background: { method: 'tophat', radius: 250 } }], ['bilateral 2048', 2048, { denoise: { method: 'bilateral', sigma: 20, ksize: 31 } }], ['median31 2048', 2048, { denoise: { method: 'median', ksize: 31 } }]]) {
      const t0 = performance.now(); const r = await T.settle(c.analyze(T.makeImage(n, 2), cfg)); out[name] = r.ok ? Math.round((performance.now() - t0) / 100) / 10 + ' s' : r.msg; }
    c.dispose(); return out;
  })));
  if (on('orphans')) log('orphans: 30 restarts + 10 cancels, then CDP worker-target count', null, await fresh(async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const count = async () => (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'worker').length;
    const before = await count();
    const r = await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
      for (let i = 0; i < 30; i++) { c.restart(); await T.waitState(c, 'ready'); } for (let i = 0; i < 10; i++) { const j = T.settle(c.analyze(T.makeImage(512, i), {})); await T.sleep(15); c.cancel(); await j; await T.waitState(c, 'ready'); }
      const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 2 ** 20) : null; window.__c = c; return { created: __w.created, live: __w.live.size, jsHeapMB: heap, state: c.state }; });
    await new Promise((r) => setTimeout(r, 1500)); const mid = await count();
    await page.evaluate(() => window.__c.dispose()); await new Promise((r) => setTimeout(r, 1500)); const after = await count();
    return { ...r, workerTargetsBefore: before, workerTargetsWithClient: mid, workerTargetsAfterDispose: after };
  }));
  if (on('responsive')) log('responsive: compare-style 10 sequential jobs, rAF gap + long tasks', null, await fresh(async ({ page }) => page.evaluate(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 120000 }); await c.init(); await c.analyze(T.makeImage(256), {});
    for (const n of [1024, 2048]) {
      const bmp = await createImageBitmap(T.makeImage(n, 7)); const cfgs = ['global', 'otsu', 'triangle', 'adaptiveMean', 'adaptiveGaussian'].flatMap((m) => ['cc', 'watershed'].map((i) => ({ threshold: { method: m, value: 100 }, instance: { method: i } })));
      const gaps = []; const lt = []; let last = performance.now(), run = true; const tick = (t) => { gaps.push(t - last); last = t; if (run) requestAnimationFrame(tick); };
      let po; try { po = new PerformanceObserver((l) => l.getEntries().forEach((e) => lt.push(Math.round(e.duration)))); po.observe({ entryTypes: ['longtask'] }); } catch (_) {}
      await new Promise((r) => requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick); r(); })); await T.sleep(300);
      const t0 = performance.now(); const counts = [];
      for (const cfg of cfgs) { const r = await c.analyze(bmp, cfg, { onProgress: () => {} }); counts.push(r.count); }
      const total = performance.now() - t0; await T.sleep(300); run = false; po && po.disconnect();
      const s = [...gaps].sort((a, b) => a - b);
      out[n] = { jobs: cfgs.length, totalS: Math.round(total / 100) / 10, maxGapMs: Math.round(Math.max(...gaps)), medianGapMs: Math.round(s[s.length >> 1] * 10) / 10, gapsOver50: gaps.filter((g) => g > 50).length, gapsOver100: gaps.filter((g) => g > 100).length, longTasksMs: lt, bitmapStillUsable: bmp.width === n, counts: counts.join(',') };
    }
    c.dispose(); return out;
  })));
} catch (e) { log('harness', false, e.stack); }
finally { await env.close(); done(); }
