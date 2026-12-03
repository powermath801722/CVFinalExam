// Shared harness for Probe's adversarial worker checks (new file; read-only against the app). Serves the repo with the D2 CSP
// (strict page, relaxed /workers/*), optionally overriding the worker CSP via opts.workerCsp. Instruments window.Worker so tests
// can count created/terminated workers (orphan check).
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
export const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
export const WORKER_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'";
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
const HARNESS = `
import { VisionClient } from '/js/worker-client.js';
function makeImage(n, seed = 1, h = n) {
  const c = new OffscreenCanvas(n, h); const g = c.getContext('2d');
  g.fillStyle = 'rgb(25,25,25)'; g.fillRect(0, 0, n, h);
  let s = seed >>> 0; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  g.fillStyle = 'rgb(210,210,210)';
  const step = 48;
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < n; x += step) {
    if (rnd() < 0.2) continue;
    g.beginPath(); g.arc(x + (rnd() - 0.5) * 12, y + (rnd() - 0.5) * 12, 8 + rnd() * 7, 0, Math.PI * 2); g.fill();
  }
  return g.getImageData(0, 0, n, h);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, msg: e && e.message, reason: e && e.reason, stage: e && e.stage }));
const waitState = async (c, st, ms = 30000) => { const t0 = performance.now(); while (c.state !== st && performance.now() - t0 < ms) await sleep(10); return c.state === st; };
window.T = { VisionClient, makeImage, sleep, settle, waitState };
window.__harnessReady = true;
`;
export async function start(opts = {}) {
  const pageCsp = opts.pageCsp ?? PAGE_CSP, workerCsp = opts.workerCsp ?? WORKER_CSP;
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const h = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Content-Security-Policy': p.startsWith('/workers/') ? workerCsp : pageCsp };
    if (p === '/__t/index.html') { res.writeHead(200, { ...h, 'Content-Type': MIME['.html'] }); return res.end('<!doctype html><meta charset="utf-8"><title>t</title><script type="module" src="/__t/h.js"></script>'); }
    if (p === '/__t/h.js') { res.writeHead(200, { ...h, 'Content-Type': MIME['.js'] }); return res.end(HARNESS); }
    const file = path.join(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404, h); return res.end('nf'); } res.writeHead(200, { ...h, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(opts.launch || {});
  return { server, base, browser, async close() { await browser.close(); server.close(); } };
}
export async function newPage(env, { instrument = true } = {}) {
  const page = await env.browser.newPage();
  page.setDefaultTimeout(240000);
  const lines = [];
  page.on('console', (m) => lines.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => lines.push(`[pageerror] ${e.message}`));
  page.on('crash', () => lines.push('[CRASH] renderer crashed'));
  if (instrument) await page.addInitScript(() => {
    const W = window.Worker; window.__w = { created: 0, terminated: 0, live: new Set() };
    window.Worker = class extends W {
      constructor(...a) { super(...a); window.__w.created++; window.__w.live.add(this); }
      terminate() { if (window.__w.live.delete(this)) window.__w.terminated++; return super.terminate(); }
    };
  });
  await page.goto(`${env.base}/__t/index.html`);
  await page.waitForFunction(() => window.__harnessReady === true);
  return { page, lines };
}
export function reporter() {
  const rows = [];
  const log = (id, ok, info) => { rows.push({ id, ok }); console.log(`${ok === true ? 'PASS' : ok === false ? 'FAIL' : 'INFO'}  ${id} :: ${typeof info === 'string' ? info : JSON.stringify(info)}`); };
  return { log, rows, done() { const f = rows.filter((r) => r.ok === false).length; console.log(`\n${rows.filter((r) => r.ok === true).length} pass, ${f} fail, ${rows.filter((r) => r.ok == null).length} info`); } };
}
