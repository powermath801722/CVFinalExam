// Probe: races, ordering, exactly-once settlement, watchdog, dispose, transfer semantics. Run: node tests/adversarial/probe-worker.mjs
import { start, newPage, reporter } from './probe-worker-lib.mjs';
const env = await start(); const { log, done } = reporter();
const { page, lines } = await newPage(env);
const ev = (fn, arg) => page.evaluate(fn, arg);
try {
  console.log('Chromium', env.browser.version());
  // A. cancel on a fresh, never-initialised client
  log('A cancel on fresh client then analyze', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const st = [];
    c.onState = (s) => st.push(s);
    c.cancel(); const afterCancel = c.state;
    const r = await T.settle(c.analyze(T.makeImage(256), {}));
    const out = { afterCancel, ok: r.ok, count: r.v?.count, msg: r.msg, states: st.join('>') , live: __w.live.size }; c.dispose(); return out;
  }));
  // B. cancel during init
  log('B cancel during init', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const st = [];
    c.onState = (s) => st.push(s);
    const p = c.init(); await T.sleep(5); c.cancel();
    const r = await T.settle(p); const ready = await T.waitState(c, 'ready');
    const next = await T.settle(c.analyze(T.makeImage(256), {}));
    const out = { initOutcome: r, ready, nextOk: next.ok, count: next.v?.count, states: st.join('>'), created: __w.created, live: __w.live.size, pending: c._pending.size, q: c._queue.length, cur: !!c._current };
    c.dispose(); return out;
  }));
  // C. analyze() then cancel() immediately (before init completes: job is awaiting init inside _pump)
  log('C analyze+cancel same tick on cold client; then analyze same tick', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' });
    const j1 = T.settle(c.analyze(T.makeImage(256), {})); c.cancel(); const j2 = T.settle(c.analyze(T.makeImage(256), {}));
    const [r1, r2] = await Promise.all([j1, j2]);
    await T.sleep(500);
    const out = { r1: r1.ok ? 'resolved' : r1.msg, r2: r2.ok ? 'resolved count ' + r2.v.count : r2.msg, created: __w.created, live: __w.live.size, state: c.state, pending: c._pending.size, q: c._queue.length, cur: !!c._current };
    c.dispose(); return out;
  }));
  // D. double cancel / triple restart on warm client with job in flight
  log('D double cancel + restart storm warm', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); const base = __w.created;
    const j = T.settle(c.analyze(T.makeImage(1024, 2), {})); await T.sleep(30);
    c.cancel(); c.cancel(); c.restart(); c.restart(); c.cancel();
    const r = await j; await T.waitState(c, 'ready'); await T.sleep(300);
    const next = await T.settle(c.analyze(T.makeImage(256), {}));
    const out = { r: r.msg, spawned: __w.created - base, live: __w.live.size, nextOk: next.ok, state: c.state, pending: c._pending.size };
    c.dispose(); return out;
  }));
  // E. cancel then analyze same tick (warm)
  log('E cancel then analyze same tick', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const j1 = T.settle(c.analyze(T.makeImage(1024, 2), {})); await T.sleep(20);
    c.cancel(); const j2 = T.settle(c.analyze(T.makeImage(512, 3), {}));
    const [r1, r2] = await Promise.all([j1, j2]);
    const out = { r1: r1.msg, r2ok: r2.ok, r2count: r2.v?.count, r2msg: r2.msg, live: __w.live.size, state: c.state }; c.dispose(); return out;
  }));
  // F. restart storm 40x sync, then jobs
  log('F 40 sync restart() calls on warm client', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); const base = __w.created;
    for (let i = 0; i < 40; i++) c.restart();
    await T.waitState(c, 'ready'); await T.sleep(300);
    const out = { spawned: __w.created - base, live: __w.live.size, state: c.state, infoOk: !!c.info }; 
    const r = await T.settle(c.analyze(T.makeImage(256), {})); out.nextOk = r.ok; c.dispose(); return out;
  }));
  // G. randomised op storm, exactly-once, no leaked pending
  log('G random storm 300 ops (seeded)', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 60000 });
    let s = 12345; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    const img = T.makeImage(256, 1); const bmp = await createImageBitmap(img);
    const recs = []; const progAfter = { n: 0 };
    const mk = (kind, p) => { const rec = { kind, settled: 0, ok: null, reason: null }; recs.push(rec); p.then((v) => { rec.settled++; rec.ok = true; }, (e) => { rec.settled++; rec.ok = false; rec.reason = e.reason || e.message; }); return rec; };
    for (let i = 0; i < 300; i++) {
      const x = rnd();
      if (x < 0.35) { const rec = mk('analyze', c.analyze(rnd() < 0.5 ? img : bmp, {}, { onProgress: () => { if (rec.settled) progAfter.n++; } })); }
      else if (x < 0.5) mk('qc', c.qc(img, {}));
      else if (x < 0.6) mk('memory', c.memory());
      else if (x < 0.7) mk('init', c.init());
      else if (x < 0.82) c.cancel();
      else if (x < 0.9) c.restart();
      else await T.sleep(Math.floor(rnd() * 40));
    }
    await T.waitState(c, 'ready', 60000); await T.sleep(1000);
    const unsettled = recs.filter((r) => r.settled !== 1);
    const reasons = {}; recs.forEach((r) => { const k = r.ok ? 'ok' : r.reason; reasons[k] = (reasons[k] || 0) + 1; });
    const out = { total: recs.length, unsettled: unsettled.length, doubleSettled: recs.filter((r) => r.settled > 1).length, reasons, progressAfterSettle: progAfter.n,
      pending: c._pending.size, q: c._queue.length, cur: !!c._current, state: c.state, created: __w.created, live: __w.live.size };
    const fin = await T.settle(c.analyze(img, {})); out.finalOk = fin.ok; c.dispose(); out.liveAfterDispose = __w.live.size; return out;
  }));
  // H. FIFO ordering of 8 queued jobs
  log('H queue order FIFO (results map to distinct inputs)', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const sizes = [128, 640, 200, 512, 256, 300, 384, 160]; const order = [];
    const ps = sizes.map((n) => c.analyze(T.makeImage(n, n), {}).then((r) => { order.push(r.width); return r.width; }));
    const res = await Promise.all(ps); const out = { sizes, resolvedWidths: res, completionOrder: order, fifo: JSON.stringify(order) === JSON.stringify(sizes) };
    c.dispose(); return out;
  }));
  // I. watchdog racing a result: sweep timeoutMs across the job duration
  log('I watchdog sweep around job duration', null, await ev(async () => {
    const img = T.makeImage(1024, 4); const c0 = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c0.init();
    await c0.analyze(img, {}); const t0 = performance.now(); await c0.analyze(img, {}); const dur = performance.now() - t0; c0.dispose();
    const outcomes = []; const bad = [];
    for (const f of [0.5, 0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.5]) {
      const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 600000, timeoutPerMegapixelMs: 0 }); await c.init(); await c.analyze(img, {});
      c.timeoutMs = Math.max(1, Math.round(dur * f));
      const q = c.analyze(T.makeImage(256), {}); // queued behind: must survive the watchdog on job 1
      c.timeoutMs = 600000;
      c.timeoutMs = Math.max(1, Math.round(dur * f));
      const j = T.settle(c.analyze(img, {})); // order: q first then j
      // restore timeout after q posted? timeoutMs is read when each job posts; leave as is
      const [rq, rj] = await Promise.all([T.settle(q), j]);
      await T.waitState(c, 'ready'); await T.sleep(100);
      const consistent = c._pending.size === 0 && c._queue.length === 0 && !c._current && __w.live.size <= 2;
      outcomes.push({ f, q: rq.ok ? 'ok' : rq.msg, j: rj.ok ? 'ok' : rj.msg, consistent });
      if (!consistent) bad.push(f);
      const after = await T.settle(c.analyze(T.makeImage(256), {})); if (!after.ok) bad.push('after-' + f + ':' + after.msg);
      c.dispose();
    }
    return { dur: Math.round(dur), outcomes, bad, liveAfter: __w.live.size };
  }));
  // J. dispose semantics
  log('J dispose during job / init / queued; use after dispose', null, await ev(async () => {
    const out = {};
    let c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const j1 = T.settle(c.analyze(T.makeImage(1024, 2), {})); const j2 = T.settle(c.analyze(T.makeImage(256), {})); await T.sleep(20); c.dispose();
    out.duringJob = [(await j1).msg, (await j2).msg]; out.stateAfter = c.state;
    out.analyzeAfter = (await T.settle(c.analyze(T.makeImage(64), {}))).msg; out.initAfter = (await T.settle(c.init())).msg; out.memAfter = (await T.settle(c.memory())).msg;
    c.cancel(); c.restart(); await T.sleep(500); out.stateAfterCancelRestart = c.state; out.liveAfterCancelRestart = __w.live.size;
    c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const p = T.settle(c.init()); await T.sleep(5); c.dispose(); out.duringInit = (await p).msg;
    c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const pj = T.settle(c.analyze(T.makeImage(256), {})); c.dispose(); out.coldJobDispose = (await pj).msg;
    c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); c.cancel(); c.dispose(); await T.sleep(800); out.cancelThenDisposeLive = __w.live.size; out.cancelThenDisposeState = c.state;
    out.liveFinal = __w.live.size; return out;
  }));
  // K. transfer semantics
  log('K transfer semantics', null, await ev(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const img = T.makeImage(256, 5);
    let bmp = await createImageBitmap(img);
    await c.analyze(bmp, {}); out.bitmapAfterNoTransfer = { w: bmp.width, h: bmp.height };
    try { const cv = new OffscreenCanvas(8, 8).getContext('2d'); cv.drawImage(bmp, 0, 0); out.drawAfterNoTransfer = 'ok'; } catch (e) { out.drawAfterNoTransfer = e.name; }
    // second use of same bitmap
    out.reuse = (await T.settle(c.analyze(bmp, {}))).ok;
    await c.analyze(bmp, {}, { transfer: true }); out.bitmapAfterTransfer = { w: bmp.width, h: bmp.height };
    out.reuseAfterTransfer = (await T.settle(c.analyze(bmp, {}))).msg;
    const len = img.data.buffer.byteLength; await c.analyze(img, {}); await c.analyze(img, {}, { transfer: true });
    out.imageDataBuffer = { before: len, after: img.data.buffer.byteLength, usable: img.data.length };
    const plain = { data: new Uint8ClampedArray(img.data), width: 256, height: 256 };
    await c.analyze(plain, {}); out.plainNoTransfer = plain.data.buffer.byteLength;
    await c.analyze(plain, {}, { transfer: true }); out.plainTransfer = plain.data.buffer.byteLength;
    // queued behind a slow job: does caller closing/mutating after call break the later job?
    const slow = c.analyze(T.makeImage(1024, 1), {});
    const b2 = await createImageBitmap(img); const queuedBmp = T.settle(c.analyze(b2, {})); b2.close();
    const p2 = { data: new Uint8ClampedArray(img.data), width: 256, height: 256 }; const queuedPlain = c.analyze(p2, {}).then((r) => r.count);
    p2.data.fill(0);
    const id2 = new ImageData(new Uint8ClampedArray(img.data), 256, 256); const queuedID = c.analyze(id2, {}).then((r) => r.count); id2.data.fill(0);
    await slow; const rb = await queuedBmp; out.queuedThenCallerClosed = rb.ok ? 'ok count ' + rb.v.count : rb.msg;
    out.queuedPlainMutatedAfterCall = await queuedPlain; out.queuedImageDataZeroedAfterCall = await queuedID;
    out.expectedCount = (await c.analyze(img, {})).count;
    // result buffers
    const res = await c.analyze(img, {}); out.resultBuffers = { labelsLen: res.labels.length, labelsBuf: res.labels.buffer.byteLength, procLen: res.processed.length, procBuf: res.processed.buffer.byteLength };
    c.dispose(); return out;
  }));
} catch (e) { log('harness', false, e.stack); }
finally { const bad = lines.filter((l) => /CSP|Refused|EvalError|pageerror|CRASH/.test(l)); if (bad.length) console.log('console issues:\n ' + bad.join('\n ')); await env.close(); done(); }
