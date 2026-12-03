// Probe: odd/huge inputs, hostile config, exception-pointer decoding, worker poisoning, SAB-less env. Run: node tests/adversarial/probe-worker2.mjs [--big]
import { start, newPage, reporter } from './probe-worker-lib.mjs';
const BIG = process.argv.includes('--big');
const env = await start(); const { log, done } = reporter();
let { page, lines } = await newPage(env);
const ev = (fn, arg) => page.evaluate(fn, arg);
const getWk = () => page.workers().filter((w) => w.url().includes('vision.worker')).at(-1);
try {
  console.log('Chromium', env.browser.version());
  log('env: crossOriginIsolated / SharedArrayBuffer (page)', null, await ev(() => ({ coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer })));
  // 1. odd inputs through the client
  log('1 odd inputs (client+worker)', null, await ev(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 120000 }); await c.init(); const out = {};
    const run = async (name, mk, cfg = {}) => { let src; try { src = await mk(); } catch (e) { out[name] = 'construct-throw ' + e.name; return; } const r = await T.settle(c.analyze(src, cfg)); out[name] = r.ok ? `ok ${r.v.width}x${r.v.height} count ${r.v.count}` : `${r.reason || ''}|${r.stage || ''}|${(r.msg || '').slice(0, 110)}`; };
    const px = (w, h, f = 4) => ({ data: new Uint8ClampedArray(Math.max(0, w * h * f)).fill(120), width: w, height: h });
    await run('plain 0x0', () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }));
    await run('ImageData 0x0', () => new ImageData(1, 1) && new ImageData(0, 0));
    await run('plain 1x1', () => px(1, 1)); await run('plain 1x1000', () => px(1, 1000)); await run('plain 1000x1', () => px(1000, 1));
    await run('plain 2x2', () => px(2, 2)); await run('plain 3x3', () => px(3, 3));
    await run('ImageBitmap 1x1', () => createImageBitmap(new ImageData(1, 1)));
    await run('ImageBitmap 1x30000', () => createImageBitmap(new OffscreenCanvas(1, 30000)));
    await run('ImageBitmap 30000x1', () => createImageBitmap(new OffscreenCanvas(30000, 1)));
    await run('RGB (len w*h*3)', () => px(10, 10, 3)); await run('len w*h*4-1', () => ({ data: new Uint8ClampedArray(399), width: 10, height: 10 }));
    await run('NaN width', () => ({ data: new Uint8ClampedArray(400), width: NaN, height: 10 })); await run('NaN both', () => ({ data: new Uint8ClampedArray(400), width: NaN, height: NaN }));
    await run('Infinity width', () => ({ data: new Uint8ClampedArray(400), width: Infinity, height: 10 }));
    await run('negative width', () => ({ data: new Uint8ClampedArray(400), width: -10, height: -10 }));
    await run('float dims 2.5x2.5 len 100', () => ({ data: new Uint8ClampedArray(100).fill(120), width: 2.5, height: 2.5 }));
    await run('string dims "10"', () => ({ data: new Uint8ClampedArray(400).fill(120), width: '10', height: '10' }));
    await run('width 2^32+10 (wraps |0)', () => ({ data: new Uint8ClampedArray(400).fill(120), width: 4294967306, height: 10 }));
    await run('data = plain Array', () => ({ data: new Array(400).fill(120), width: 10, height: 10 }));
    await run('data = Uint8Array', () => ({ data: new Uint8Array(400).fill(120), width: 10, height: 10 }));
    await run('data = Float32Array len w*h*4 (values 0..255)', () => ({ data: new Float32Array(400).fill(120), width: 10, height: 10 }));
    await run('data = Uint16Array len w*h*4', () => ({ data: new Uint16Array(400).fill(65535), width: 10, height: 10 }));
    await run('source = number', () => 5); await run('source = {}', () => ({})); await run('source = null', () => null); await run('source = string', () => 'abc');
    await run('Blob non-image', () => new Blob(['not an image'])); await run('Blob empty', () => new Blob([]));
    await run('closed ImageBitmap', async () => { const b = await createImageBitmap(new ImageData(4, 4)); b.close(); return b; });
    await run('uniform 64x64 (no objects)', () => px(64, 64)); 
    out.afterAll = (await T.settle(c.analyze(T.makeImage(256), {}))).ok; out.state = c.state; out.live = __w.live.size; c.dispose(); return out;
  }));
  await page.close(); ({ page, lines } = await newPage(env)); // fresh page: exactly one worker for white-box checks
  // 2. SAB-less worker env + prototype pollution + worker globals
  log('2 worker env', null, await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); window.__c = c; return 'ok'; }));
  const wk = getWk();
  log('2b worker: SAB / coi / OffscreenCanvas / heap', null, await wk.evaluate(() => ({ coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer, oc: typeof OffscreenCanvas, heapMB: cv.HEAPU8.length / 2 ** 20, evalOk: (() => { try { new Function('return 1')(); return true; } catch (e) { return e.name; } })() })));
  // 3. garbage exception pointers
  log('3 decodeCvException garbage pointers (worker-local + pipeline)', null, await wk.evaluate(() => {
    const H = cv.HEAPU8.length; const out = { crashes: 0, nonNull: [], slowMs: 0 }; let s = 99;
    const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    const ptrs = [0, -1, 1, 2, 3, 4, 7, 15, 16, 2 ** 31, 2 ** 32 - 1, 2 ** 32, 2 ** 53, Infinity, -Infinity, NaN, 1.5, -0, H - 1, H - 15, H - 16, H - 17, H, H + 1, 12345678.9];
    for (let i = 0; i < 20000; i++) ptrs.push(Math.floor(rnd() * H));
    const fns = { local: (p) => decodeCvException(p), pipeline: (p) => MSRLPipeline.decodeCvException(cv, p), errMsg: (p) => errorMessage(p) };
    const savedEFP = cv.exceptionFromPtr; cv.exceptionFromPtr = undefined; // exceptionFromPtr(garbage) crashes the renderer: see probe-worker3.mjs
    const t0 = performance.now();
    for (const [n, f] of Object.entries(fns)) for (const p of ptrs) { try { const r = f(p); if (r != null && n !== 'errMsg' && String(r).length > 4096) out.crashes++; if (n !== 'errMsg' && r) out.nonNull.push([n, p, String(r).slice(0, 60)]); if (n === 'errMsg' && typeof r !== 'string') out.crashes++; } catch (e) { out.crashes++; out.firstThrow = out.firstThrow || [n, p, String(e)]; } }
    out.slowMs = Math.round(performance.now() - t0); cv.exceptionFromPtr = savedEFP; out.note = 'manual-decoder path only (exceptionFromPtr disabled)'; out.nonNull = out.nonNull.slice(0, 5); out.n = ptrs.length; return out;
  }));
  // 3b. Real C++ exception through the worker (invalid-size arithm) is decoded
  log('3b real cv exception message through client', null, await ev(async () => { const r = await T.settle(window.__c.analyze(T.makeImage(256), { clahe: { enabled: true, clipLimit: 2, tiles: 100000 } })); return r.ok ? 'ok' : { msg: (r.msg || '').slice(0, 200), stage: r.stage }; }));
  // 3c. fault injection: hostile error object thrown after handle() -> does the worker queue die permanently?
  log('3c fault injection: errorMessage throws -> worker queue', null, await (async () => {
    const r = await ev(async () => {
      const c = window.__c; const w = c._worker; 
      return 'ok';
    });
    const before = await ev(async () => (await T.settle(window.__c.memory())).ok);
    await wk.evaluate(() => { self.__orig = self.errorMessage; self.errorMessage = function () { throw new Error('injected'); }; });
    const bad = await ev(async () => { window.__c.timeoutMs = 3000; const r = await T.settle(window.__c.analyze({ data: new Uint8ClampedArray(3), width: 5, height: 5 }, {})); return { ok: r.ok, reason: r.reason, msg: r.msg }; });
    await ev(async () => { window.__c.timeoutMs = 3000; });
    const w2 = page.workers().filter((w) => w.url().includes('vision.worker'));
    return { before, badJobOutcome: bad, workersLive: w2.length };
  })());
  // 4. hostile config (fresh client each so a poisoned worker is detected), pollution checked inside the worker
  const cfgs = {
    'proto-pollution __proto__': 'JSON.parse(\'{"__proto__":{"polluted":"yes"},"threshold":{"__proto__":{"polluted2":"yes"}}}\')',
    'constructor.prototype': 'JSON.parse(\'{"constructor":{"prototype":{"polluted3":"yes"}},"background":{"constructor":{"prototype":{"polluted4":1}}}}\')',
    'maxSide 1e9': '{maxSide:1e9}', 'maxSide -5': '{maxSide:-5}', 'maxSide NaN': '{maxSide:NaN}', 'maxSide "abc"': '{maxSide:"abc"}', 'maxSide Infinity': '{maxSide:Infinity}',
    'bg radius 1e9': '{background:{method:"tophat",radius:1e9}}', 'bg radius 1e6 gaussianDivide': '{background:{method:"gaussianDivide",radius:1e6}}',
    'denoise sigma 1e9': '{denoise:{method:"gaussian",sigma:1e9}}', 'median ksize 1e9': '{denoise:{method:"median",ksize:1e9}}', 'bilateral sigma NaN': '{denoise:{method:"bilateral",sigma:NaN,ksize:99999}}',
    'clahe tiles 1e6': '{clahe:{enabled:true,tiles:1e6,clipLimit:1e9}}', 'adaptive blockSize 1e9': '{threshold:{method:"adaptiveMean",blockSize:1e9}}', 'blockSize 2 (even)': '{threshold:{method:"adaptiveGaussian",blockSize:2}}',
    'open radius 1e9': '{morphology:{openRadius:1e9,closeRadius:1e9}}', 'minArea Infinity': '{morphology:{minArea:Infinity}}', 'instance alpha 1e9': '{instance:{method:"watershed",alpha:1e9,smoothSigma:-1}}',
    'string for object': '{threshold:"otsu"}', 'array for object': '{morphology:[1,2,3]}', 'null nested': '{denoise:null,clahe:null}', 'umPerPixel 0': '{calibration:{umPerPixel:0}}', 'umPerPixel NaN/neg': '{calibration:{umPerPixel:-1}}',
    'config = string': '"abc"', 'config = array': '[1]', 'config = number': '42', 'config = huge object (1e5 keys)': '(()=>{const o={};for(let i=0;i<1e5;i++)o["k"+i]=i;return o})()',
    'deep nest 5000': '(()=>{let o={};const r=o;for(let i=0;i<5000;i++){o.a={};o=o.a}return r})()',
  };
  const results = {};
  for (const [name, expr] of Object.entries(cfgs)) {
    const r = await ev(async ([expr]) => {
      const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 25000 });
      const cfg = (0, eval)('(' + expr + ')'); const t0 = performance.now();
      const res = await T.settle(c.analyze(T.makeImage(256, 2), cfg)); const ms = Math.round(performance.now() - t0);
      let after = null; if (c._worker) after = (await T.settle(c.analyze(T.makeImage(256, 2), {}))).ok; else after = 'noworker:' + c.state;
      const heap = c.info?.heap ?? null; c.dispose();
      return { ok: res.ok, count: res.ok ? res.v.count : undefined, reason: res.reason, stage: res.stage, msg: (res.msg || '').slice(0, 90), ms, nextJobOk: after, heapMB: heap && Math.round(heap / 2 ** 20) };
    }, [expr]);
    results[name] = r; console.log('   cfg', name.padEnd(34), JSON.stringify(r));
  }
  // pollution check: fresh worker, send hostile configs, then inspect globals in the worker
  await ev(async () => { window.__c.dispose(); const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); window.__c = c;
    await T.settle(c.analyze(T.makeImage(128), JSON.parse('{"__proto__":{"polluted":"yes"},"threshold":{"__proto__":{"polluted2":"yes"}}}')));
    await T.settle(c.analyze(T.makeImage(128), JSON.parse('{"constructor":{"prototype":{"polluted3":"yes"}}}'))); });
  const wk2 = getWk();
  log('4 prototype pollution visible in worker?', null, await wk2.evaluate(() => ({ polluted: ({}).polluted, polluted2: ({}).polluted2, polluted3: ({}).polluted3, polluted4: ({}).polluted4, arr: [].polluted })));
  // 5. heavy sizes (opt-in)
  if (BIG) {
    for (const [n, h, cfg] of [[4096, 4096, { maxSide: 4096 }], [8192, 8192, {}], [8192, 8192, { maxSide: 8192 }], [16384, 4096, {}], [12000, 12000, {}], [16384, 16384, {}]]) {
      const p2 = await newPage(env); 
      const r = await p2.page.evaluate(async ([n, h, cfg]) => {
        const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 300000 }); const states = []; c.onState = (s, d) => { if (!states.length || states.at(-1) !== s) states.push(s); };
        const h0 = (await c.init()).heap; let src, t0 = performance.now(), build;
        try { const oc = new OffscreenCanvas(n, h); const g = oc.getContext('2d'); g.fillStyle = '#202020'; g.fillRect(0, 0, n, h); g.fillStyle = '#d0d0d0'; for (let y = 40; y < h; y += 96) for (let x = 40; x < n; x += 96) { g.beginPath(); g.arc(x, y, 12, 0, 6.3); g.fill(); } src = await createImageBitmap(oc); build = 'ok'; } catch (e) { build = e.name + ': ' + e.message; }
        if (!src) return { build };
        t0 = performance.now(); const res = await T.settle(c.analyze(src, cfg)); const ms = Math.round(performance.now() - t0);
        const out = { n, h, cfg, build, ok: res.ok, count: res.ok ? res.v.count : undefined, an: res.ok ? res.v.width + 'x' + res.v.height : undefined, reason: res.reason, stage: res.stage, msg: (res.msg || '').slice(0, 220), ms, states: states.join('>'), heap0MB: Math.round(h0 / 2 ** 20), live: __w.live.size };
        await T.sleep(500);
        const mem = await T.settle(c.memory()); out.memoryCallAfter = mem.ok ? Math.round(mem.v.heap / 2 ** 20) + ' MB' : mem.msg;
        const nx = await T.settle(c.analyze(T.makeImage(512, 3), {})); out.nextJob = nx.ok ? 'ok count ' + nx.v.count : (nx.reason + ': ' + nx.msg); out.stateEnd = c.state; out.created = __w.created; out.live2 = __w.live.size;
        c.dispose(); return out;
      }, [n, h, cfg]).catch((e) => ({ evalError: String(e).slice(0, 200) }));
      log(`5 ${n}x${h} ${JSON.stringify(cfg)}`, null, r); if (p2.lines.some((l) => /CRASH/.test(l))) console.log('   RENDERER CRASH');
      await p2.page.close().catch(() => {});
    }
  }
} catch (e) { log('harness', false, e.stack); }
finally { const bad = lines.filter((l) => /CSP|Refused|EvalError|pageerror|CRASH/.test(l)); if (bad.length) console.log('console issues:\n ' + bad.slice(0, 10).join('\n ')); await env.close(); done(); }
