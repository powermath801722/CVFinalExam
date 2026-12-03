// Probe: which CSP does the worker layer actually need? Runs init + analyze + qc + Blob input + cancel/restart under CSP variants
// and also against tools/serve.mjs (netlify.toml headers). Run: node tests/adversarial/probe-worker-csp.mjs
import path from 'node:path';
import { ROOT, start, newPage, reporter, PAGE_CSP, WORKER_CSP } from './probe-worker-lib.mjs';
import { spawn } from 'node:child_process';
const { log, done } = reporter();
const variants = {
  'D2 (page strict + worker wasm-unsafe-eval+unsafe-eval)': {},
  'worker WITHOUT unsafe-eval': { workerCsp: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'" },
  'worker WITHOUT wasm-unsafe-eval (unsafe-eval only)': { workerCsp: "default-src 'self'; script-src 'self' 'unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'" },
  'worker = page CSP (script-src self only)': { workerCsp: PAGE_CSP },
  'D2 + page CSP without worker-src (falls back to script-src)': { pageCsp: PAGE_CSP.replace("worker-src 'self'; ", '') },
  'D2 + page CSP without img-src blob: (Blob/ImageBitmap path)': { pageCsp: PAGE_CSP.replace(" blob:", '') },
  'D2 + worker connect-src none + default-src none': { workerCsp: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'" },
};
async function exercise(base, label, env) {
  const { page, lines } = await newPage(env);
  const r = await page.evaluate(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js', initTimeoutMs: 15000 });
    const i = await T.settle(c.init()); out.init = i.ok ? `ok ${i.v.opencv}` : `${i.reason}: ${(i.msg || '').slice(0, 120)}`;
    if (i.ok) {
      const a = await T.settle(c.analyze(T.makeImage(256, 2), {})); out.analyze = a.ok ? 'ok count ' + a.v.count : a.msg;
      const q = await T.settle(c.qc(T.makeImage(256, 2), {})); out.qc = q.ok ? 'ok' : q.msg;
      const oc = new OffscreenCanvas(128, 128); oc.getContext('2d').fillRect(10, 10, 50, 50); const blob = await oc.convertToBlob();
      const b = await T.settle(c.analyze(blob, {})); out.blobInput = b.ok ? 'ok count ' + b.v.count : b.msg;
      c.restart(); await T.waitState(c, 'ready', 20000); const r2 = await T.settle(c.analyze(T.makeImage(128, 2), {})); out.afterRestart = r2.ok ? 'ok' : r2.msg;
    }
    c.dispose(); return out;
  });
  const v = lines.filter((l) => /Content Security Policy|Refused|EvalError/.test(l)).map((l) => l.slice(0, 160));
  log(label, null, { ...r, cspConsole: [...new Set(v)].slice(0, 3) }); await page.close();
}
for (const [label, opts] of Object.entries(variants)) { const env = await start(opts); try { await exercise(env.base, label, env); } catch (e) { log(label, false, String(e).slice(0, 200)); } await env.close(); }
// real netlify.toml headers via tools/serve.mjs
const srv = spawn('node', [path.join(ROOT, 'tools', 'serve.mjs'), '--port', '0', '--quiet'], { cwd: ROOT });
let buf = ''; const base = await new Promise((res, rej) => { srv.stdout.on('data', (d) => { buf += d; const m = /http:\/\/[\d.]+:\d+/.exec(buf); if (m) res(m[0]); }); srv.stderr.on('data', (d) => buf += d); setTimeout(() => rej(new Error('serve.mjs did not report URL: ' + buf)), 8000); }).catch((e) => { console.log(String(e)); return null; });
if (base) {
  const { chromium } = (await import('node:module')).createRequire(import.meta.url)('playwright'); const browser = await chromium.launch(); const page = await browser.newPage(); const lines = []; page.on('console', (m) => lines.push(m.text()));
  const hdr = await (await fetch(base + '/workers/vision.worker.js')).headers.get('content-security-policy'); log('serve.mjs worker CSP header', null, hdr);
  await page.goto(base + '/index.html'); const r = await page.evaluate(async () => { const { VisionClient } = await import('/js/worker-client.js'); const c = new VisionClient({ url: 'workers/vision.worker.js' }); const i = await c.init().then((x) => 'ok ' + x.opencv, (e) => e.message);
    const d = new OffscreenCanvas(256, 256).getContext('2d'); d.fillStyle = '#222'; d.fillRect(0, 0, 256, 256); d.fillStyle = '#ddd'; d.beginPath(); d.arc(100, 100, 30, 0, 7); d.fill(); const im = d.getImageData(0, 0, 256, 256);
    const a = await c.analyze(im, {}).then((x) => 'ok count ' + x.count, (e) => e.message); c.dispose(); return { i, a }; });
  log('real netlify.toml headers (tools/serve.mjs) index.html + client', null, { ...r, csp: [...new Set(lines.filter((l) => /Content Security Policy|Refused/.test(l)))].slice(0, 3) }); await browser.close();
}
srv.kill(); done();
