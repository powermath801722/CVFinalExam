// node tests/troubleshooting.browser.mjs [--only 1,5,R] — one browser scenario per failure category of STEP 12 (docs/troubleshooting.md)
// plus the in-app recovery interface. Owner: Probe. Playwright Chromium (resolved from the environment, never installed here)
// against tools/serve.mjs (Netlify headers emulated). Every scenario runs in a FRESH browser context (empty IndexedDB, localStorage),
// so nothing here can touch real user data. Images are SYNTHETIC (bundled samples, or PNGs generated in this file).
//
// How faults are produced (all in the throw-away profile, none in app code):
//   network faults   Playwright context.route() answers a request with 404 / a truncated file / changed headers
//   engine faults    an init script records every Worker and can (a) swallow 'analyze' messages (an unresponsive worker) and
//                    (b) shorten the watchdog timers (60-200 s -> 0.3 s); a synthetic ErrorEvent stands in for a worker crash
//   storage faults   an init script can make IDBObjectStore.add/put throw QuotaExceededError / abort the transaction on demand,
//                    and can stub navigator.storage.estimate
//   misconfiguration serve.mjs --config <broken copy of netlify.toml in os.tmpdir()> then tools/check-headers.mjs / check-assets.mjs
// Each result line: PASS|FAIL|SKIP  [cat N]  name. Exit code 0 only if nothing FAILED (SKIP is explicit and carries a reason).
// Category numbers are the 18 of docs/notes/step-12-assignment.md; R = recovery interface.
//   --only 9        run category 9 only         --only 1,2,3   several         --only R   the recovery-interface scenarios
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-trouble-'));
const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg >= 0 ? new Set(String(process.argv[onlyArg + 1] || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean)) : null;
const wanted = cats => !ONLY || cats.some(c => ONLY.has(String(c).toUpperCase()));

// ----------------------------------------------------------------------------------------------- servers
const children = [];
function startServer(extra = []) {
  const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), '--port', '0', '--quiet', ...extra], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  return new Promise((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error('serve.mjs did not report a URL in 10 s:\n' + buf)), 10000);
    const on = d => { buf += d; const m = /Serving .* at (http:\/\/[^\s]+)/.exec(buf); if (m) { clearTimeout(t); resolve({ base: m[1].replace(/\/$/, ''), child }); } };
    child.stdout.on('data', on); child.stderr.on('data', on);
    child.on('exit', c => reject(new Error('serve.mjs exited with code ' + c + '\n' + buf)));
  });
}
const { base: BASE } = await startServer();
console.log(`server: ${BASE}`);
const browser = await chromium.launch();
console.log(`Chromium ${browser.version()}, Node ${process.version}, ${os.platform()} ${os.release()}`);

// ----------------------------------------------------------------------------------------------- harness
const results = [];   // { cats, name, status: 'PASS'|'FAIL'|'SKIP', err? }
const assert = (c, m) => { if (!c) throw new Error('assert: ' + m); };
const tag = cats => `[cat ${cats.join(',')}]`;
async function scenario(cats, name, fn) {
  if (!wanted(cats)) return;
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push({ cats, name, status: 'PASS' });
    console.log(`PASS  ${tag(cats)} ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (note) console.log(`        ${note}`);
  } catch (e) {
    if (e && e.skip) { results.push({ cats, name, status: 'SKIP', reason: e.skip }); console.log(`SKIP  ${tag(cats)} ${name}\n        reason: ${e.skip}`); return; }
    results.push({ cats, name, status: 'FAIL', err: e });
    console.log(`FAIL  ${tag(cats)} ${name}\n        ${String(e && e.stack || e).split('\n').slice(0, 7).join('\n        ')}`);
  }
}
const skip = reason => Object.assign(new Error('skip'), { skip: reason });

// Injected into every page BEFORE any app script. Inert until a test sets a flag.
function HOOKS() {
  window.__workers = [];
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) {
      super(...a); window.__workers.push(this);
      const post = this.postMessage.bind(this);
      this.postMessage = (m, t) => { if (window.__mute && m && m.type === 'analyze') { window.__muted = (window.__muted || 0) + 1; return undefined; } return post(m, t); };
    }
  };
  const st = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...r) => st(fn, window.__fastWatchdog && ms >= 60000 && ms <= 200000 ? 300 : ms, ...r);   // job watchdog is 60-180 s
  const faultFor = (store, op) => {
    const f = window.__idbFault;
    if (!f || (f.store && f.store !== store) || (f.op && f.op !== op)) return null;
    return f;
  };
  for (const op of ['add', 'put']) {
    const real = IDBObjectStore.prototype[op];
    IDBObjectStore.prototype[op] = function (...a) {
      const f = faultFor(this.name, op);
      if (f) {
        f.hits = (f.hits || 0) + 1;
        if (f.kind === 'quota') throw new DOMException('The quota has been exceeded (simulated by tests/troubleshooting.browser.mjs).', 'QuotaExceededError');
        if (f.kind === 'abort') { const r = real.apply(this, a); try { this.transaction.abort(); } catch { /* already finished */ } return r; }
      }
      return real.apply(this, a);
    };
  }
}

async function withEnv(opts, fn) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...(opts.context || {}) });
  await context.addInitScript(HOOKS);
  for (const s of opts.init || []) await context.addInitScript(s);
  const errors = [];
  const env = { context, errors, pages: [] };
  const mkPage = async () => {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    env.pages.push(page);
    return page;
  };
  env.newPage = mkPage;
  const page = await mkPage();
  env.page = page;
  Object.assign(env, helpers(env, page));
  try {
    const r = await fn(env);
    if (errors.length && !opts.allowPageErrors) throw new Error('uncaught page errors: ' + errors.join(' | '));
    return r;
  } catch (e) {
    try { const f = path.join(TMP, `fail-${results.length + 1}.png`); await page.screenshot({ path: f }); console.log(`        screenshot: ${f}`); } catch { /* page closed */ }
    throw e;
  } finally { await context.close(); }
}

function helpers(env, page) {
  const h = {};
  h.goto = async (hash = '#/', p = page) => { await p.goto(`${BASE}/${hash}`); await p.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 }); };
  h.route = async (hash, p = page) => { await p.evaluate(x => { location.hash = x; }, hash); await p.waitForFunction(() => document.querySelector('#view:not([aria-busy="true"])') && document.querySelector('#view h1'), null, { timeout: 20000 }); };
  h.pill = (p = page) => p.evaluate(() => document.getElementById('status-pill').dataset.state);
  h.waitPill = (states, timeout = 90000, p = page) => p.waitForFunction(s => s.includes(document.getElementById('status-pill').dataset.state), [].concat(states), { timeout });
  h.waitReady = (p = page) => h.waitPill(['ready', 'storage', 'completed'], 90000, p);
  h.dbCall = (fn, arg, p = page) => p.evaluate(fn, arg);
  const origin = async () => { if (!page.url().startsWith(BASE)) await h.goto('#/'); };   // module imports need the app origin
  h.mkProject = async name => { await origin(); return page.evaluate(async n => { const db = await import('/js/db.js'); return (await db.createProject({ name: n })).id; }, name); };
  /** Add a bundled SYNTHETIC sample to a project through the app's own import code. */
  h.addSample = async (pid, file, metadata) => { await origin(); return page.evaluate(async a => {
    const db = await import('/js/db.js'); const { prepareImageFile } = await import('/js/ui/images.js');
    const blob = await (await fetch('/samples/synthetic/' + a.file)).blob();
    const prep = await prepareImageFile(new File([blob], a.file));
    return (await db.addImage({ projectId: a.pid, blob: prep.blob, name: a.file, width: prep.width, height: prep.height, metadata: { synthetic: true, modality: 'Fluorescence', polarity: 'Bright objects on dark', ...(a.metadata || {}) } })).id;
  }, { pid, file, metadata }); };
  h.snapshot = async () => { await origin(); return page.evaluate(async () => {
    const db = await import('/js/db.js'); const o = { projects: 0, images: 0, analyses: 0, annotations: 0, shas: [] };
    for (const p of await db.listProjects()) { o.projects++; o.analyses += (await db.listAnalyses({ projectId: p.id })).length; for (const i of await db.listImages(p.id)) { o.images++; o.shas.push(i.sha256); o.annotations += (await db.listAnnotations(i.id)).length; } }
    o.shas.sort(); return o;
  }); };
  h.runAnalysis = async imageId => {
    await h.route(`#/analyze/${imageId}`); await h.waitReady();
    await page.getByRole('button', { name: 'Run analysis' }).click();
    await page.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
    return Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, ''));
  };
  h.saveResult = async () => {
    await page.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
    await page.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  };
  h.analyzeAndSave = async imageId => { const n = await h.runAnalysis(imageId); await h.saveResult(); return n; };
  h.bannerText = id => page.locator(`[data-banner="${id}"]`).innerText().then(t => t.replace(/\s+/g, ' ').trim());
  h.upload = (name, buffer, mimeType = 'application/octet-stream', sel = 'input[type=file]') => page.locator(sel).first().setInputFiles({ name, mimeType, buffer });
  return h;
}

// ----------------------------------------------------------------------------------------------- fixtures (generated, SYNTHETIC)
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}
/** Uniform grey PNG (colour type 0), bit depth 8 or 16, every sample = fill (0 = black). */
function pngGrey(w, h, { depth = 8, fill = 0 } = {}) {
  const stride = 1 + w * (depth / 8);
  const raw = Buffer.alloc(h * stride, fill);
  for (let y = 0; y < h; y++) raw[y * stride] = 0;   // filter type 0 (None)
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = depth; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
const sampleBytes = f => fs.readFileSync(path.join(ROOT, 'samples', 'synthetic', f));
const FIX = {
  black128: () => pngGrey(128, 128, { fill: 0 }),
  grey16: () => pngGrey(64, 64, { depth: 16, fill: 0 }),
  tiff: () => Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0, 0, 0]), Buffer.alloc(64)]),
  bmp: () => Buffer.concat([Buffer.from('BM'), Buffer.alloc(80)]),
  gif: () => Buffer.concat([Buffer.from('GIF89a'), Buffer.from([1, 0, 1, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b])]),
  webp: () => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(32)]),
  truncatedPng: () => sampleBytes('baseline_s1.png').subarray(0, 300),                 // valid signature + IHDR, cut inside the data
  garbagePng: () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('this is not a png stream, it only starts like one')]),
  garbageJpeg: () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('not a jpeg stream')]),
  textAsPng: () => Buffer.from('hello, this is plain text saved as .png'),
};

// ----------------------------------------------------------------------------------------------- scenarios
// ===== SCENARIOS =====

// ---- 1-3  engine: load failure, init failure, crash / unresponsive worker ------------------------------------------------------
const OPENCV_URL = '**/vendor/opencv-4.12.0/opencv.js';
const engineBanner = page => page.locator('[data-banner="engine-error"]');
const waitErrorPill = (env, t = 60000) => env.page.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'error', null, { timeout: t });

await scenario([1], 'OpenCV.js blocked (HTTP 404): engine-error banner, app still browsable, Restart engine works once unblocked', () => withEnv({}, async env => {
  const { context, page } = env;
  let blocked = true, hits = 0;
  await context.route(OPENCV_URL, r => { hits++; return blocked ? r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }) : r.continue(); });
  await env.goto('#/');
  await waitErrorPill(env);
  assert(hits >= 1, `the blocked opencv.js was requested (${hits} hit(s))`);
  const b = engineBanner(page); await b.waitFor();
  const txt = await env.bannerText('engine-error');
  assert(/Image engine problem/.test(txt) && /could not start/i.test(txt), `banner names the problem: ${txt.slice(0, 200)}`);
  assert(/Browsing and the archive still work/.test(txt), 'banner says browsing still works');
  assert((await b.getByRole('button', { name: 'Restart engine' }).count()) === 1, 'Restart engine action offered');
  assert((await b.getByRole('link', { name: 'Troubleshooting guide' }).count()) === 1, 'Troubleshooting guide linked from the banner');
  assert((await page.locator('#status-pill').innerText()).includes('Error'), 'status pill says Error');
  assert((await page.locator('#view h1').first().innerText()) === 'Projects', 'Projects page still renders while the engine is down');
  blocked = false;
  await b.getByRole('button', { name: 'Restart engine' }).click();
  await env.waitReady();
  assert((await engineBanner(page).count()) === 0, 'banner cleared after the restart');
  await page.locator('#status-pill').click();
  assert(/OpenCV 4\./.test(await page.locator('#status-details').innerText()), 'engine reports OpenCV 4.x again');
  return `message: "${txt.slice(0, 150)}"`;
}));

await scenario([2], 'Truncated opencv.js (200 KB of the real file): init-failed state with the parse error, Restart works after unblocking', () => withEnv({}, async env => {
  const { context, page } = env;
  const real = fs.readFileSync(path.join(ROOT, 'vendor', 'opencv-4.12.0', 'opencv.js'));
  let broken = true;
  await context.route(OPENCV_URL, r => (broken ? r.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: real.subarray(0, 200000) }) : r.continue()));
  await env.goto('#/');
  await waitErrorPill(env);
  const txt = await env.bannerText('engine-error');
  assert(/could not start/i.test(txt) && /(SyntaxError|Unexpected|Worker error|script failed)/i.test(txt), `init-failed message carries the cause: ${txt.slice(0, 220)}`);
  broken = false;
  await engineBanner(page).getByRole('button', { name: 'Restart engine' }).click();
  await env.waitReady();
  return `message: "${txt.slice(0, 150)}"`;
}));

await scenario([2], 'Worker served without wasm-unsafe-eval/unsafe-eval (CSP): Wasm cannot start, init-failed state, Restart works after the header is fixed', () => withEnv({}, async env => {
  const { context, page } = env;
  let strict = true;
  await context.route('**/workers/vision.worker.js', async r => {
    if (!strict) return r.continue();
    const resp = await r.fetch();
    return r.fulfill({ response: resp, headers: { ...resp.headers(), 'content-security-policy': "default-src 'none'; script-src 'self'; base-uri 'none'" } });
  });
  await env.goto('#/');
  await waitErrorPill(env);
  const txt = await env.bannerText('engine-error');
  assert(/could not start/i.test(txt), `init-failed shown: ${txt.slice(0, 220)}`);
  strict = false;
  await engineBanner(page).getByRole('button', { name: 'Restart engine' }).click();
  await env.waitReady();
  return `message: "${txt.slice(0, 170)}"`;
}));

await scenario([2], 'Corrupted embedded Wasm (bytes flipped inside the base64 payload of opencv.js)', () => withEnv({ allowPageErrors: true }, async env => {
  const { context, page } = env;
  const text = fs.readFileSync(path.join(ROOT, 'vendor', 'opencv-4.12.0', 'opencv.js'), 'utf8');
  const marker = 'base64,';
  const at = text.indexOf(marker);
  if (at < 0) throw skip('this opencv.js build has no embedded "base64," Wasm payload to corrupt');
  const mid = at + marker.length + 40000;
  const bad = text.slice(0, mid) + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'.repeat(4) + text.slice(mid + 192);
  let broken = true;
  await context.route(OPENCV_URL, r => (broken ? r.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: bad }) : r.continue()));
  await env.goto('#/');
  await waitErrorPill(env, 70000);
  const txt = await env.bannerText('engine-error');
  assert(/could not start|stopped unexpectedly/i.test(txt), `an engine error is shown: ${txt.slice(0, 240)}`);
  broken = false;
  await engineBanner(page).getByRole('button', { name: /Restart engine/ }).click();
  await env.waitReady();
  return `message: "${txt.slice(0, 170)}"`;
}));

await scenario([3], 'Worker crash (synthetic ErrorEvent on the live Worker): error banner; Restart engine in the banner and in Archive > Recovery recover; analysis works again', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Crash test');
  const img = await env.addSample(pid, 'baseline_s1.png');
  await env.goto('#/'); await env.waitReady();
  // a worker that dies by itself surfaces as an 'error' event on the Worker object; dispatch exactly that event
  await page.evaluate(() => window.__workers.at(-1).dispatchEvent(new ErrorEvent('error', { message: 'simulated worker crash (tests/troubleshooting.browser.mjs)', cancelable: true })));
  await waitErrorPill(env, 15000);
  const txt = await env.bannerText('engine-error');
  assert(/stopped unexpectedly/.test(txt) && /simulated worker crash/.test(txt) && /stored data is unchanged/.test(txt), `banner: ${txt.slice(0, 220)}`);
  await engineBanner(page).getByRole('button', { name: 'Restart engine' }).click();
  await env.waitReady();
  assert((await engineBanner(page).count()) === 0, 'banner gone after restart');
  assert((await env.runAnalysis(img)) > 0, 'analysis works after the restart');
  // a second crash, recovered from the Archive > Recovery card instead
  await page.evaluate(() => window.__workers.at(-1).dispatchEvent(new ErrorEvent('error', { message: 'simulated worker crash 2', cancelable: true })));
  await waitErrorPill(env, 15000);
  await env.route('#/archive');
  await page.locator('#recovery').getByRole('button', { name: 'Restart image engine' }).click();
  await page.locator('#recovery').getByText('Image engine restarted.').waitFor({ timeout: 60000 });
  await env.waitReady();
  assert(/Last engine restart: .*restarted by you/.test(await page.locator('#recovery').innerText()), 'Recovery card records the restart and its reason');
  const snap = await env.snapshot();
  assert(snap.projects === 1 && snap.images === 1, `stored data unchanged: ${JSON.stringify({ ...snap, shas: snap.shas.length })}`);
  return `banner: "${txt.slice(0, 140)}"`;
}));

await scenario([3, 6], 'Unresponsive worker (analyze swallowed) -> watchdog (timers shortened to 0.3 s) -> "stopped responding" message, recovering -> ready, re-run works', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Watchdog test');
  const img = await env.addSample(pid, 'baseline_s1.png');
  await env.route(`#/analyze/${img}`); await env.waitReady();
  await page.evaluate(() => { window.__mute = true; window.__fastWatchdog = true; });
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await waitErrorPill(env, 30000);
  const txt = await env.bannerText('engine-error');
  assert(/stopped responding after \d+ s and was stopped/.test(txt) && /stored data is unchanged/.test(txt), `timeout wording: ${txt.slice(0, 200)}`);
  assert((await page.evaluate(() => window.__muted)) >= 1, 'the worker really received (and swallowed) the job');
  await page.evaluate(() => { window.__mute = false; window.__fastWatchdog = false; });
  const actions = await engineBanner(page).getByRole('button').allInnerTexts();
  assert(actions.some(a => /Retry/.test(a)), `Retry offered: ${actions.join(' | ')}`);
  await engineBanner(page).getByRole('button', { name: /^Retry$/ }).click();
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  assert(Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) > 0, 'Retry after the watchdog restart completes with objects');
  await env.waitReady();
  return `message: "${txt.slice(0, 130)}"`;
}));

// ===== FOOTER =====
await browser.close();
for (const c of children) c.kill();
const by = s => results.filter(r => r.status === s);
console.log('\n================ per-category summary ================');
const catRows = new Map();
for (const r of results) for (const c of r.cats) { const row = catRows.get(String(c)) || { PASS: 0, FAIL: 0, SKIP: 0 }; row[r.status]++; catRows.set(String(c), row); }
const order = [...Array(18).keys()].map(i => String(i + 1)).concat(['R']);
for (const c of order) { const row = catRows.get(c); if (!row) { if (!ONLY) console.log(`cat ${c.padEnd(2)}  NOT COVERED`); continue; } console.log(`cat ${c.padEnd(2)}  ${row.FAIL ? 'FAIL' : row.PASS ? 'PASS' : 'SKIP'}  (pass ${row.PASS}, fail ${row.FAIL}, skip ${row.SKIP})`); }
console.log(`\n${by('PASS').length} passed, ${by('FAIL').length} failed, ${by('SKIP').length} skipped of ${results.length} scenarios`);
for (const r of by('SKIP')) console.log(`SKIP  ${tag(r.cats)} ${r.name}: ${r.reason}`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(by('FAIL').length ? 1 : 0);
