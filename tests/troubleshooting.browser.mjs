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
// Category numbers are the 18 of docs/notes/step-12-assignment.md plus 19 = offline (D24); R = recovery interface.
//   --only 9        run category 9 only         --only 1,2,3   several         --only R   the recovery-interface scenarios
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createServer, parseHeaderRules } from '../tools/serve.mjs';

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
// Playwright route() does not see requests answered by a service worker (and the app's SW is cache-first), so every scenario of
// categories 1-3 that injects faults through route() runs in a context with serviceWorkers:'block': the faults then reach the page.
const NO_SW = { context: { serviceWorkers: 'block' } };
const engineBanner = page => page.locator('[data-banner="engine-error"]');
const waitErrorPill = (env, t = 60000) => env.page.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'error', null, { timeout: t });

await scenario([1], 'OpenCV.js blocked (HTTP 404): engine-error banner, app still browsable, Restart engine works once unblocked', () => withEnv({ ...NO_SW }, async env => {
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

await scenario([2], 'Truncated opencv.js (200 KB of the real file): init-failed state with the parse error, Restart works after unblocking', () => withEnv({ ...NO_SW }, async env => {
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

await scenario([2], 'Worker served without wasm-unsafe-eval/unsafe-eval (CSP): Wasm cannot start, init-failed state, Restart works after the header is fixed', () => withEnv({ ...NO_SW }, async env => {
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

await scenario([2], 'Corrupted embedded Wasm (bytes flipped inside the base64 payload of opencv.js)', () => withEnv({ ...NO_SW, allowPageErrors: true }, async env => {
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

await scenario([3], 'Worker crash (synthetic ErrorEvent on the live Worker): error banner; Restart engine in the banner and in Archive > Recovery recover; analysis works again', () => withEnv({ ...NO_SW }, async env => {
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

await scenario([3, 6], 'Unresponsive worker (analyze swallowed) -> watchdog (timers shortened to 0.3 s) -> "stopped responding" message, recovering -> ready, re-run works', () => withEnv({ ...NO_SW }, async env => {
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
  // Retry clicked while the engine is still restarting must wait for ready and then run (it used to be dropped silently).
  await engineBanner(page).getByRole('button', { name: 'Retry', exact: true }).click();
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 60000 });
  assert(Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) > 0, 'a new run after the watchdog restart completes with objects');
  await env.waitReady();
  return `message: "${txt.slice(0, 130)}"`;
}));

// ---- 4, 18, 5  import: decode failures, unsupported formats, size ----------------------------------------------------------------
const UNSUPPORTED_SUFFIX = '8-bit PNG or JPEG only — convert it first, then import it again.';
/** Import one file through the project page's file input; returns the queue-row text and the number of images stored afterwards. */
async function importOne(env, pid, name, buffer, mime) {
  const { page } = env;
  await env.route(`#/project/${pid}`);
  await env.upload(name, buffer, mime);
  const row = page.locator('ul.list li', { hasText: name }).first();
  await page.waitForFunction(n => [...document.querySelectorAll('li')].some(li => li.textContent.includes(n) && /Imported|Not imported|Skipped/.test(li.querySelector('.list__meta') ? li.querySelector('.list__meta').textContent : '')), name, { timeout: 60000 });
  const meta = (await row.locator('.list__meta').innerText()).trim();
  const want = `Imported ${meta === 'Imported' ? 1 : 0} of 1 images.`;
  await page.locator('#view').getByText(want, { exact: true }).first().waitFor({ timeout: 10000 });   // summary line is written after the row
  const stored = await page.evaluate(async id => (await (await import('/js/db.js')).listImages(id)).length, pid);
  return { meta, stored, summary: want };
}

await scenario([4], 'Corrupt images (truncated PNG, garbage PNG/JPEG stream, text named .png): "could not be read" message, nothing stored, next good import works', () => withEnv({}, async env => {
  const pid = await env.mkProject('Decode test');
  const out = [];
  for (const [name, buf, mime] of [['truncated.png', FIX.truncatedPng(), 'image/png'], ['garbage.png', FIX.garbagePng(), 'image/png'], ['garbage.jpg', FIX.garbageJpeg(), 'image/jpeg'], ['notimage.png', FIX.textAsPng(), 'image/png']]) {
    const r = await importOne(env, pid, name, buf, mime);
    // IHDR is validated (length 13, type, CRC) before dimensions are trusted, so junk after a PNG signature is a decode failure, never "64 megapixels".
    assert(/^Not imported: .*could not be read as an 8-bit PNG or JPEG image/.test(r.meta) && !/megapixels/.test(r.meta), `${name}: ${r.meta}`);
    assert(r.stored === 0, `${name}: nothing stored (${r.stored})`);
    assert(r.summary === 'Imported 0 of 1 images.', `${name}: summary "${r.summary}"`);
    out.push(`${name} -> "${r.meta}"`);
  }
  const good = await importOne(env, pid, 'good.png', sampleBytes('baseline_s1.png'), 'image/png');
  assert(good.meta === 'Imported' && good.stored === 1, `a valid PNG still imports afterwards: ${good.meta}, stored ${good.stored}`);
  return out[0];
}));

await scenario([18], 'Unsupported formats (TIFF, 16-bit PNG, BMP, GIF, WebP): refused with the "8-bit PNG or JPEG only" message, nothing stored', () => withEnv({}, async env => {
  const pid = await env.mkProject('Format test');
  const seen = [];
  for (const [name, buf, what] of [['scan.tif', FIX.tiff(), 'TIFF files are'], ['depth16.png', FIX.grey16(), '16-bit images are'], ['pic.bmp', FIX.bmp(), 'BMP files are'], ['anim.gif', FIX.gif(), 'GIF files are'], ['web.webp', FIX.webp(), 'WebP files are']]) {
    const r = await importOne(env, pid, name, buf);
    assert(r.meta.startsWith('Not imported: ') && r.meta.includes(`${what} not supported in this version.`) && r.meta.includes(UNSUPPORTED_SUFFIX), `${name}: ${r.meta}`);
    assert(r.stored === 0, `${name}: nothing stored`);
    seen.push(r.meta);
  }
  // the claimed type is never trusted: a PNG named .jpg with a JPEG-looking MIME type still imports as PNG
  const ok = await importOne(env, pid, 'really-png.jpg', sampleBytes('baseline_s1.png'), 'image/jpeg');
  assert(ok.meta === 'Imported', `sniffed type wins over name/MIME: ${ok.meta}`);
  return seen[0];
}));

await scenario([5], 'Size limits: > 64 Mpx PNG refused from its header (before decoding), nothing stored; pure pre-flight refuses 14500^2 and 13000^2 with the worker-client wording', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Size test');
  const r = await importOne(env, pid, 'huge-8200x8200.png', pngGrey(8200, 8200), 'image/png');   // 67.2 Mpx > 64 Mpx, ~70 KB on disk
  assert(r.meta.startsWith('Not imported: ') && /images above 64 megapixels are not supported/.test(r.meta) && r.meta.includes(UNSUPPORTED_SUFFIX), r.meta);
  assert(r.stored === 0, 'nothing stored');
  const pf = await page.evaluate(async () => {
    const { preflight } = await import('/js/worker-client.js'); const o = {};
    for (const [k, w, mx] of [['rgba', 14500, 2048], ['footprint', 13000, 2048], ['ok', 4096, 2048]]) { try { o[k] = JSON.stringify(preflight(w, w, mx)); } catch (e) { o[k] = `${e.reason}|${e.code}|${e.message}`; } }
    return o;
  });
  assert(/^too-large\|too-large\|.*limit 768 MiB/.test(pf.rgba), `rgba rule: ${pf.rgba}`);
  assert(/^too-large\|too-large\|Estimated Wasm memory for this analysis is \d+ MB/.test(pf.footprint), `footprint rule: ${pf.footprint}`);
  assert(/estimatedBytes/.test(pf.ok), `an ordinary 4096^2 job is accepted: ${pf.ok.slice(0, 80)}`);
  return `import: "${r.meta}"`;
}));

await scenario([5], 'Analysis refused by the pre-flight (7000 x 7000 px at Resolution 4096): "too large to analyse safely (estimated N MB)", nothing runs, stored data unchanged', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Preflight test');
  const r = await importOne(env, pid, 'big-7000.png', pngGrey(7000, 7000), 'image/png');   // 49 Mpx: under the import cap
  assert(r.meta === 'Imported', `49 Mpx image imports: ${r.meta}`);
  const id = await page.evaluate(async p => (await (await import('/js/db.js')).listImages(p))[0].id, pid);
  const before = await env.snapshot();
  await env.route(`#/analyze/${id}`); await env.waitReady();
  await page.locator('#view select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => o.value === '4096')); s.value = '4096'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await waitErrorPill(env, 60000);
  const txt = await env.bannerText('engine-error');
  assert(/This image is too large to analyse safely \(estimated \d+ MB\)\./.test(txt) && /stored data is unchanged/.test(txt), `banner: ${txt.slice(0, 260)}`);
  assert((await page.evaluate(() => window.__workers.length)) === 1, 'no worker was respawned (pre-flight refusal, not a crash)');
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'stored data unchanged');
  return `banner: "${txt.slice(0, 170)}"`;
}));

// ---- 6  too long: Cancel a real long job ---------------------------------------------------------------------------------------
const BIG4096 = async (page, pid, name) => page.evaluate(async a => {
  const db = await import('/js/db.js');
  const c = document.createElement('canvas'); c.width = c.height = 4096; const g = c.getContext('2d');
  g.fillStyle = '#141414'; g.fillRect(0, 0, 4096, 4096); g.fillStyle = '#dcdcdc';
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 400; i++) { g.beginPath(); g.arc(60 + rnd() * 3976, 60 + rnd() * 3976, 14 + rnd() * 10, 0, 6.2832); g.fill(); }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return (await db.addImage({ projectId: a.pid, blob, name: a.name, width: 4096, height: 4096, metadata: { modality: 'Fluorescence', polarity: 'Bright objects on dark', synthetic: true, notes: 'SYNTHETIC 4096 x 4096' } })).id;
}, { pid, name });

await scenario([6], 'Long job (SYNTHETIC 4096^2 at full resolution): Cancel from the status pill -> "Analysis cancelled", worker respawned, nothing saved, next analysis works', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Cancel test');
  await env.goto('#/');
  const big = await BIG4096(page, pid, 'cancel-4096.png');
  const small = await env.addSample(pid, 'baseline_s1.png');
  await env.route(`#/analyze/${big}`); await env.waitReady();
  await page.locator('#view select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => o.value === '4096')); s.value = '4096'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await env.waitPill(['processing', 'stalled'], 30000);
  await page.locator('#status-pill').click();
  await page.locator('#status-details').getByRole('button', { name: 'Cancel' }).click();
  await page.waitForFunction(() => /cancelled|recovering/.test(document.getElementById('status-pill').dataset.state), null, { timeout: 30000 });
  const txt = '';
  await env.waitPill(['cancelled', 'ready'], 60000);
  await page.locator('#status-pill').click();   // the Cancelled state stays until the next action; it reports when the engine is back
  await page.waitForFunction(() => /Analysis cancelled\. Your images and saved analyses are unchanged.*Image engine ready\./.test(document.getElementById('status-details').textContent), null, { timeout: 60000 });
  await page.keyboard.press('Escape');
  assert((await page.locator('[data-testid="object-count"]').count()) === 0, 'no result shown for the cancelled job');
  assert((await env.snapshot()).analyses === 0, 'nothing saved');
  assert((await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null, 'cancel leaves no interrupted-job descriptor');
  assert((await env.runAnalysis(small)) > 0, 'next analysis works after the cancel');
  return `pill text after cancel: "${txt.replace(/\s+/g, ' ').slice(0, 120)}"`;
}));

// ---- 7  Mat accounting in the worker ------------------------------------------------------------------------------------------
const COUNTING_CV = `(() => {
  const real = self.cv; const tracked = []; const seen = new Set();
  const reg = (v) => { if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !seen.has(v)) { seen.add(v); tracked.push(v);
    for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); } } return v; };
  self.cv = new Proxy(real, { get(o, k) { const v = o[k]; if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => reg(new T(...a)) });
    if (/^[A-Z]/.test(k)) return v; return (...a) => reg(v.apply(o, a)); } });
  self.__acct = { tracked, live: () => tracked.filter((m) => !m.isDeleted()).length };
})()`;
await scenario([7], 'cv.Mat accounting inside the real app worker: 4 UI analyses + the Quality page leave 0 live Mats; a deliberately leaked Mat IS detected (the check can fail)', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Leak test');
  const ids = []; for (const f of ['baseline_s1.png', 'dense_s1.png', 'noisy_s1.png', 'sparse_s1.png']) ids.push(await env.addSample(pid, f));
  await env.goto('#/'); await env.waitReady();
  const wk = page.workers().find(w => /vision\.worker\.js/.test(w.url()));
  assert(wk, 'app worker found through Playwright');
  await wk.evaluate(COUNTING_CV);
  for (const id of ids) assert((await env.runAnalysis(id)) > 0, 'analysis produced objects');
  await env.route(`#/qc/${pid}`);
  await page.waitForFunction(() => document.querySelectorAll('#view table tbody tr').length >= 4, null, { timeout: 90000 });
  await env.waitReady();
  const acct = await wk.evaluate(() => ({ tracked: self.__acct.tracked.length, live: self.__acct.live() }));
  assert(acct.tracked > 100 && acct.live === 0, `tracked ${acct.tracked} Mat-like objects, live ${acct.live}`);
  const leaked = await wk.evaluate(() => { const m = new self.cv.Mat(); const live = self.__acct.live(); m.delete(); return { live, after: self.__acct.live() }; });
  assert(leaked.live === 1 && leaked.after === 0, `negative control: leaked Mat seen as live ${leaked.live}, 0 after delete ${leaked.after}`);
  return `tracked ${acct.tracked}, live ${acct.live}`;
}));

// ---- 8  empty / incorrect masks -----------------------------------------------------------------------------------------------
await scenario([8], 'Black image: count 0 with the QC wording "No objects detected with this configuration."; mis-set polarity is flagged with a "Turn on Invert" hint', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Empty mask test');
  const r = await importOne(env, pid, 'black.png', FIX.black128(), 'image/png');
  assert(r.meta === 'Imported', r.meta);
  const id = await page.evaluate(async p => (await (await import('/js/db.js')).listImages(p))[0].id, pid);
  const n = await env.runAnalysis(id);
  assert(n === 0, `object count is 0 (got ${n})`);
  await page.getByRole('tab', { name: 'Quality' }).click();
  await page.locator('ul.qc-warnings').getByText('No objects detected with this configuration.').waitFor({ timeout: 10000 });
  assert(!/\bNaN\b|\bundefined\b/.test(await page.locator('#view').innerText()), 'no NaN/undefined in the empty result');
  // polarity: a dark-on-bright sample whose metadata says so
  const bf = await env.addSample(pid, 'brightfield-like_s1.png', { modality: 'Brightfield', polarity: 'Dark objects on bright' });
  await env.route(`#/analyze/${bf}`); await env.waitReady();
  const note = page.locator('[data-banner="polarity"]');
  await note.waitFor({ timeout: 10000 });
  const t = (await note.innerText()).replace(/\s+/g, ' ');
  assert(/dark objects on a bright background/.test(t) && (await note.getByRole('button', { name: 'Turn on Invert' }).count()) === 1, `polarity hint: ${t}`);
  return `count ${n}; polarity: "${t.slice(0, 120)}"`;
}));

// ---- 9  blocked / versionchange ------------------------------------------------------------------------------------------------
const SAME_ORIGIN_BLANK = `${BASE}/samples/MANIFEST.json`;   // a same-origin document with no app code, used as the "other tab"
await scenario([9], 'Blocked upgrade: another tab holds the OLD (v2) database open (the app is now v4) -> "Database update waiting" banner; closing that tab lets the app continue', () => withEnv({}, async env => {
  const { context, page } = env;
  const old = await env.newPage();
  await old.goto(SAME_ORIGIN_BLANK);
  await old.evaluate(() => new Promise((res, rej) => {   // a v2 database with the app's v2 stores, kept open and deaf to versionchange
    const r = indexedDB.open('microscope-lab', 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      const p = db.createObjectStore('projects', { keyPath: 'id' }); p.createIndex('byCreated', 'created');
      const i = db.createObjectStore('images', { keyPath: 'id' }); i.createIndex('byProject', 'projectId'); i.createIndex('byGroup', 'metadata.group'); i.createIndex('bySha', 'sha256');
      const a = db.createObjectStore('analyses', { keyPath: 'id' }); a.createIndex('byImage', 'imageId'); a.createIndex('byConfigHash', 'configHash'); a.createIndex('byCreated', 'created'); a.createIndex('byProject', 'projectId');
      db.createObjectStore('settings', { keyPath: 'key' });
      const an = db.createObjectStore('annotations', { keyPath: 'id' }); an.createIndex('byImage', 'imageId'); an.createIndex('byProject', 'projectId');
      const v = db.createObjectStore('validations', { keyPath: 'id' }); v.createIndex('byImage', 'imageId'); v.createIndex('byAnalysis', 'analysisId'); v.createIndex('byProject', 'projectId');
      const h = db.createObjectStore('history', { keyPath: 'seq', autoIncrement: true }); h.createIndex('byTs', 'ts');
    };
    r.onsuccess = () => { window.__oldConn = r.result; res(r.result.version); };
    r.onerror = () => rej(r.error);
  }));
  await page.goto(`${BASE}/#/`);
  const b = page.locator('[data-banner="db-blocked"]');
  await b.waitFor({ timeout: 20000 });
  const txt = await env.bannerText('db-blocked');
  assert(/Database update waiting/.test(txt) && /Close other tabs of the app; this page continues as soon as they are closed\./.test(txt), `banner: ${txt}`);
  assert((await b.getByRole('button', { name: 'Retry' }).count()) === 1, 'Retry offered');
  await old.evaluate(() => window.__oldConn.close());   // the user closes the other tab
  await page.waitForFunction(() => !document.querySelector('[data-banner="db-blocked"]') && document.querySelector('#view h1'), null, { timeout: 30000 });
  await env.waitReady();
  const v = await page.evaluate(async () => { const db = await import('/js/db.js'); return { version: (await indexedDB.databases()).find(d => d.name === 'microscope-lab').version, projects: (await db.listProjects()).length }; });
  assert(v.version === 4 && v.projects === 0, `upgraded v2 -> v4 and usable: ${JSON.stringify(v)}`);
  const stores = await page.evaluate(async () => { const db = await import('/js/db.js'); const c = await db.openDB(); return [...c.objectStoreNames].sort(); });
  assert(stores.includes('experiments') && stores.includes('projects'), `v4 schema has the experiments store (D23): ${stores.join(', ')}`);
  return `banner: "${txt.slice(0, 150)}"`;
}));

await scenario([9], 'Version change: another tab deletes the database -> this tab closes its connection and shows "Reload needed"; Reload restores a working app', () => withEnv({}, async env => {
  const { page } = env;
  await env.goto('#/'); await env.waitReady();
  await env.mkProject('Will be wiped');
  const other = await env.newPage();
  await other.goto(SAME_ORIGIN_BLANK);
  await other.evaluate(() => new Promise((res, rej) => { const r = indexedDB.deleteDatabase('microscope-lab'); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => {}; }));
  const b = page.locator('[data-banner="db-version"]');
  await b.waitFor({ timeout: 20000 });
  const txt = await env.bannerText('db-version');
  assert(/Reload needed/.test(txt) && /Reload to continue/.test(txt), `banner: ${txt}`);
  await b.getByRole('button', { name: 'Reload' }).click();
  await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 });
  await env.waitReady();
  assert((await page.locator('[data-banner="db-version"]').count()) === 0, 'banner gone after reload');
  assert((await env.snapshot()).projects === 0, 'fresh empty archive after the other tab deleted it (the delete came from that tab, not this app)');
  return `banner: "${txt.slice(0, 140)}"`;
}));

// ---- 10, 11  transaction abort and quota ---------------------------------------------------------------------------------------
async function pillMessage(page) { await page.locator('#status-pill').click(); const t = (await page.locator('#status-details').innerText()).replace(/\s+/g, ' '); await page.keyboard.press('Escape'); return t; }
const historyActions = page => page.evaluate(async () => (await (await import('/js/db.js')).listHistory(500)).map(h => `${h.action}:${h.entity}`));

await scenario([10, 11], 'Transaction fails while importing an image (QuotaExceededError on the history write, and a forced abort): message shown, NOTHING partial stored (image + history rolled back), clean retry works', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Abort test');
  await env.route(`#/project/${pid}`);
  const png = sampleBytes('baseline_s1.png');
  const imgCount = () => page.evaluate(async id => (await (await import('/js/db.js')).listImages(id)).length, pid);
  // (a) quota error raised by the second write of the transaction (history), after the image was already added
  await page.evaluate(() => { window.__idbFault = { store: 'history', op: 'add', kind: 'quota' }; });
  await env.upload('a.png', png, 'image/png');
  await waitErrorPill(env, 30000);
  let msg = await pillMessage(page);
  assert(/Could not save: browser storage is full\./.test(msg), `quota wording: ${msg.slice(0, 200)}`);
  assert((await page.evaluate(() => window.__idbFault.hits)) >= 1, 'the fault really fired');
  assert((await imgCount()) === 0, 'image rolled back (0 stored)');
  assert(!(await historyActions(page)).includes('add:image'), 'no orphan history entry for the failed add');
  // (b) forced abort right after the image write
  await page.evaluate(() => { window.__idbFault = { store: 'images', op: 'add', kind: 'abort' }; });
  await env.upload('b.png', png, 'image/png');
  await page.waitForFunction(() => /Saving was interrupted|Could not save in the browser archive/.test(document.getElementById('status-pill').textContent + document.getElementById('app-alert').textContent + (document.getElementById('status-details').textContent || '')) || document.getElementById('status-pill').dataset.state === 'error', null, { timeout: 30000 });
  await page.waitForFunction(() => window.__idbFault.hits >= 1, null, { timeout: 10000 });
  const msgB = await pillMessage(page);
  assert(/Saving was interrupted; nothing was changed\. Try again\./.test(msgB) && !/transaction has finished/i.test(msgB), `abort wording: ${msgB.slice(0, 220)}`);
  assert((await imgCount()) === 0, 'aborted transaction left 0 images');
  assert(!(await historyActions(page)).includes('add:image'), 'no orphan history entry after the abort');
  // retry once the fault is gone
  await page.evaluate(() => { window.__idbFault = null; });
  await env.upload('c.png', png, 'image/png');
  await page.waitForFunction(() => [...document.querySelectorAll('li')].some(li => li.textContent.includes('c.png') && /Imported/.test(li.textContent)), null, { timeout: 30000 });
  assert((await imgCount()) === 1 && (await historyActions(page)).includes('add:image'), 'after the fault is gone the same file imports (image + history together)');
  return `quota: "${msg.slice(0, 110)}" | abort: "${msgB.slice(0, 110)}"`;
}));

await scenario([10, 11], 'Quota error on Save analysis: "storage is full ... result is still on screen", nothing saved, result kept, Save works after the fault clears', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Quota save test');
  const img = await env.addSample(pid, 'baseline_s1.png');
  assert((await env.runAnalysis(img)) > 0, 'analysis ran');
  await page.evaluate(() => { window.__idbFault = { store: 'analyses', op: 'add', kind: 'quota' }; });
  await page.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
  await waitErrorPill(env, 15000);
  const msg = await pillMessage(page);
  assert(/Could not save: browser storage is full\. Export projects and delete old analyses, then save again\. The result is still on screen\./.test(msg), `wording: ${msg.slice(0, 240)}`);
  assert((await page.locator('[data-testid="object-count"]').count()) === 1, 'result still on screen');
  assert((await env.snapshot()).analyses === 0 && !(await historyActions(page)).includes('analyse:analysis'), 'no analysis and no history row stored');
  await page.evaluate(() => { window.__idbFault = null; });
  await env.saveResult();
  assert((await env.snapshot()).analyses === 1, 'saved after the fault cleared');
  return `wording ok: "${msg.slice(0, 120)}"`;
}));

await scenario([11], 'Storage nearly full (navigator.storage.estimate stubbed at 92 %): banner, status pill "Storage 92% full", Archive storage warning, export route offered', () => withEnv({ init: [() => {
  Object.defineProperty(StorageManager.prototype, 'estimate', { configurable: true, value: async () => ({ usage: 92e6, quota: 100e6 }) });
}] }, async env => {
  const { page } = env;
  await env.goto('#/');
  await page.locator('[data-banner="storage"]').waitFor({ timeout: 20000 });
  const txt = await env.bannerText('storage');
  assert(/Browser storage is 92% full\./.test(txt) && /export your projects/i.test(txt), `banner: ${txt}`);
  await env.waitPill(['storage'], 30000);
  assert(/Storage 92% full/.test(await page.locator('#status-pill').innerText()), 'pill label');
  await page.locator('[data-banner="storage"]').getByRole('button', { name: 'Export projects' }).click();
  await page.waitForFunction(() => location.hash === '#/archive#export', null, { timeout: 5000 });
  await env.route('#/archive');
  assert(/Storage is more than 80% full/.test(await page.locator('#storage').innerText()), 'Archive storage card warns');
  return `banner: "${txt}"`;
}));

// ---- 12, 13  corrupted projects, export / import failures ----------------------------------------------------------------------
async function seededProject(env) {
  const { page } = env;
  const pid = await env.mkProject('Integrity project');
  const a = await env.addSample(pid, 'baseline_s1.png'); await env.addSample(pid, 'dense_s1.png');
  await env.analyzeAndSave(a);
  return pid;
}
const exportText = (page, pid) => page.evaluate(async id => (await (await import('/js/db.js')).exportProject(id)).text(), pid);
const tamperLongestString = text => {
  const pkg = JSON.parse(text); let best = null;
  const walk = (o, parent, key) => { if (typeof o === 'string') { if (!best || o.length > best.v.length) best = { parent, key, v: o }; } else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], o, k); };
  walk(pkg.images[0], pkg.images[0], 'original');
  const mid = Math.floor(best.v.length / 2), ch = best.v[mid] === 'A' ? 'B' : 'A';
  best.parent[best.key] = best.v.slice(0, mid) + ch + best.v.slice(mid + 1);
  return JSON.stringify(pkg);
};

await scenario([12], 'Tampered export package (one byte of an original flipped) is rejected on import, nothing written; truncated package rejected as invalid JSON; the untouched package imports with hashes verified', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await seededProject(env);
  const text = await exportText(page, pid);
  const before = await env.snapshot();
  await env.route('#/archive');
  await env.upload('tampered.msrl.json', Buffer.from(tamperLongestString(text)), 'application/json');
  await waitErrorPill(env, 30000);
  const m1 = await pillMessage(page);
  assert(/^.*Import stopped: /.test(m1) && /(sha256|hash|checksum|original)/i.test(m1), `tamper message: ${m1.slice(0, 260)}`);
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'tampered import wrote nothing');
  await page.locator('#status-pill').click(); await page.locator('#status-details').getByRole('button', { name: 'Dismiss' }).click();
  await env.upload('cut.msrl.json', Buffer.from(text.slice(0, Math.floor(text.length * 0.7))), 'application/json');
  await page.waitForFunction(() => /not valid JSON/.test(document.getElementById('status-details').textContent) || /not valid JSON/.test(document.getElementById('app-alert').textContent), null, { timeout: 30000 }).catch(() => {});
  const m2 = await pillMessage(page);
  assert(/Import stopped: not valid JSON/.test(m2), `truncated: ${m2.slice(0, 200)}`);
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'truncated import wrote nothing');
  await page.locator('#status-pill').click(); await page.locator('#status-details').getByRole('button', { name: 'Dismiss' }).click();
  await env.upload('good.msrl.json', Buffer.from(text), 'application/json');
  await page.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 60000 });
  assert((await env.snapshot()).projects === 2, 'the untouched package imports as a new project');
  return `tamper: "${m1.slice(0, 150)}"`;
}));

await scenario([12], 'Corrupted STORED original (blob replaced behind the app): Archive > Verify archive lists the sha256 mismatch; export refuses it ("run Verify archive")', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await seededProject(env);
  await page.evaluate(() => new Promise((res, rej) => {   // direct IndexedDB write = what a faulty disk / extension / manual DevTools edit would do
    const o = indexedDB.open('microscope-lab');
    o.onsuccess = () => {
      const db = o.result, tx = db.transaction('images', 'readwrite'), st = tx.objectStore('images');
      st.openCursor().onsuccess = e => { const c = e.target.result; if (c) { const v = c.value; v.blob = new Blob([new Uint8Array(64).fill(7)], { type: 'image/png' }); c.update(v); } };
      tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error);
    };
  }));
  const r = await page.evaluate(async () => { const v = await (await import('/js/db.js')).verifyArchive(); return { ok: v.ok, problems: v.problems.map(p => `${p.entity}: ${p.message}`) }; });
  assert(r.ok === false && r.problems.length >= 1 && r.problems.some(p => /sha256 mismatch/.test(p)), `verifyArchive: ${JSON.stringify(r)}`);
  await env.route('#/archive');
  await page.getByRole('button', { name: 'Verify archive' }).click();
  await page.locator('#verify').getByText(/\d+ problems? found among \d+ checked items/).waitFor({ timeout: 30000 });
  assert(/sha256 mismatch/.test(await page.locator('#verify').innerText()), 'problem table names the sha256 mismatch');
  await page.getByRole('button', { name: 'Export project Integrity project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click();
  await waitErrorPill(env, 30000);
  const msg = await pillMessage(page);
  assert(/fails sha256 check/.test(msg) && /Run Verify archive to see which records are affected\./.test(msg) && /nothing was exported/.test(msg), `export refusal: ${msg.slice(0, 260)}`);
  return `verify: ${r.problems[0]}`;
}));

await scenario([13], 'Import failures carry named, specific messages and write nothing: not an msrl file, invalid JSON, future schemaVersion, package over the size limit; export over the limit says how to split', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await seededProject(env);
  const text = await exportText(page, pid);
  const before = await env.snapshot();
  await env.route('#/archive');
  const tryImport = async (name, body, re) => {
    await env.upload(name, Buffer.from(body), 'application/json');
    await page.waitForFunction(r => new RegExp(r).test(document.getElementById('app-alert').textContent), re.source, { timeout: 15000 }).catch(async e => { throw new Error(`${name}: no alert; alert="${await page.locator('#app-alert').textContent()}" pill=${await env.pill()} msg=${(await pillMessage(page)).slice(0, 200)}`); });
    const m = await pillMessage(page);
    assert(re.test(m), `${name}: ${m.slice(0, 240)}`);
    assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), `${name}: nothing written`);
    await page.locator('#status-pill').click(); await page.locator('#status-details').getByRole('button', { name: 'Dismiss' }).click();
    return m.slice(0, 120);
  };
  const seen = [];
  seen.push(await tryImport('other.json', '{"hello": 1}', /Import stopped: not an msrl package \(format\)/));
  seen.push(await tryImport('plain.msrl.json', 'this is not json', /Import stopped: not valid JSON/));
  seen.push(await tryImport('future.msrl.json', JSON.stringify({ ...JSON.parse(text), schemaVersion: 99 }), /Import stopped: unsupported schemaVersion 99/));
  await page.evaluate(() => import('/js/db.js').then(db => { db.LIMITS.maxPackageBytes = 1000; }));   // the documented test hook: LIMITS is a mutable export
  seen.push(await tryImport('big.msrl.json', text, /Import stopped: package is about [\d.]+ MB, above the [\d.]+ MB limit this browser can parse\. Re-export the project in smaller parts\./));
  await page.getByRole('button', { name: 'Export project Integrity project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click();
  await page.waitForFunction(() => /package would be about/.test(document.getElementById('app-alert').textContent), null, { timeout: 30000 });
  const em = await pillMessage(page);
  assert(/package would be about [\d.]+ MB, above the [\d.]+ MB limit/.test(em) && /Split the project into smaller projects and export each\./.test(em), `export too large: ${em.slice(0, 260)}`);
  return `e.g. "${seen[0]}"`;
}));

// ---- 14  stale assets: cache headers + service worker (D24) -------------------------------------------------------------------
// Reality since D24: the app registers /sw.js (cache-first, precache 'msrl-<RELEASE>+<ASSET_DIGEST>'). Staleness is therefore prevented at
// two layers: (1) HTTP headers (app files and /sw.js must-revalidate, vendor versioned + immutable) so the browser always learns about
// a new sw.js; (2) the SW version rule (any change to a precached file changes sw.js -> new cache -> "Update available" banner).
// 14a/14b observe the NETWORK (serviceWorkers:'block'); 14c-14e run against a private site root so a "new deploy" can be staged.
const runTool = (script, args) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', script), ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const head = async (p, base = BASE) => { const r = await fetch(base + p, { redirect: 'manual' }); await r.arrayBuffer(); return { status: r.status, h: r.headers }; };
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const SW_RELEASE = /const RELEASE = '([^']+)'/.exec(SW_SRC)[1];
const SW_DIGEST = /const ASSET_DIGEST = '([0-9a-f]+)'/.exec(SW_SRC)[1];
const SW_CACHE = `msrl-${SW_RELEASE}+${SW_DIGEST}`;
const SW_PRECACHE_N = (/const PRECACHE = \[([\s\S]*?)\];/.exec(SW_SRC)[1].match(/'[^']*'/g) || []).length;

/** A private site root (symlinks to the runtime tree + REAL COPIES of sw.js and docs/) served in-process with the netlify.toml rules, so a
 *  "new deploy" can be staged by editing the copies. Counts requests that reach the server while `offline` is set (they are dropped). */
async function startSite() {
  const dir = fs.mkdtempSync(path.join(TMP, 'site-'));
  for (const e of ['index.html', 'css', 'js', 'workers', 'vendor', 'samples']) fs.symlinkSync(path.join(ROOT, e), path.join(dir, e));
  fs.cpSync(path.join(ROOT, 'docs'), path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sw.js'), SW_SRC);
  const srv = createServer(dir, parseHeaderRules(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8')));
  const handler = srv.listeners('request')[0];
  srv.removeAllListeners('request');
  const site = { dir, offline: false, hits: [], sockets: new Set() };
  srv.on('connection', s => { site.sockets.add(s); s.on('close', () => site.sockets.delete(s)); if (site.offline) s.destroy(); });
  srv.on('request', (req, res) => { if (site.offline) { site.hits.push(req.url); req.socket.destroy(); return; } handler(req, res); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  site.base = `http://127.0.0.1:${srv.address().port}`;
  site.cut = () => { site.offline = true; for (const s of site.sockets) s.destroy(); };
  site.close = () => { srv.close(); for (const s of site.sockets) s.destroy(); };
  site.deploy = ({ release, tsText }) => {   // stage a new deploy: new RELEASE in sw.js (=> new cache name) and/or changed troubleshooting.md
    if (release) fs.writeFileSync(path.join(dir, 'sw.js'), SW_SRC.replace(`const RELEASE = '${SW_RELEASE}';`, `const RELEASE = '${release}';`));
    if (tsText !== undefined) fs.appendFileSync(path.join(dir, 'docs', 'troubleshooting.md'), tsText);
  };
  return site;
}
const swState = p => p.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  const keys = (await caches.keys()).filter(k => k.startsWith('msrl-'));
  const counts = {}; for (const k of keys) counts[k] = (await (await caches.open(k)).keys()).length;
  return { registered: !!reg, active: !!(reg && reg.active), waiting: !!(reg && reg.waiting), controlled: !!navigator.serviceWorker.controller, keys, counts };
});
// Polled from Node (an async predicate inside waitForFunction was not reliable): activated worker + controlled page + complete precache.
const waitControlled = async p => {
  const t0 = Date.now();
  for (;;) {
    const r = await p.evaluate(async n => {
      const reg = await navigator.serviceWorker.getRegistration();
      const ks = (await caches.keys()).filter(k => k.startsWith('msrl-'));
      let max = 0; for (const k of ks) max = Math.max(max, (await (await caches.open(k)).keys()).length);
      return !!(reg && reg.active && reg.active.state === 'activated') && !!navigator.serviceWorker.controller && max >= n;
    }, SW_PRECACHE_N);
    if (r) return;
    if (Date.now() - t0 > 60000) throw new Error('service worker did not activate and control the page with a complete precache in 60 s');
    await new Promise(r => setTimeout(r, 200));
  }
};
const waitView = p => p.waitForFunction(() => { const v = document.getElementById('view'); return v && v.getAttribute('aria-busy') !== 'true' && v.textContent.trim().length > 20; }, null, { timeout: 60000 });
const guideText = p => p.evaluate(async () => (await (await fetch('docs/troubleshooting.md')).text()).slice(-80));
const BUMPED = SW_RELEASE.replace(/(\d+)$/, d => String(+d + 1));

await scenario([14], 'Cache headers prevent stale app code: documents, js, css, worker, samples AND /sw.js are max-age=0 + must-revalidate; versioned vendor/opencv-4.12.0 is immutable (1 year); the worker names that exact versioned path (network view, service worker blocked)', () => withEnv({ ...NO_SW }, async env => {
  const REVAL = /^public, max-age=0, must-revalidate$/, IMM = /^public, max-age=31536000, immutable$/;
  const lines = [];
  for (const [p, re] of [['/', REVAL], ['/index.html', REVAL], ['/sw.js', REVAL], ['/js/app.js', REVAL], ['/js/db.js', REVAL], ['/js/sw-register.js', REVAL], ['/js/vision/pipeline.js', REVAL], ['/css/app.css', REVAL], ['/workers/vision.worker.js', REVAL], ['/samples/MANIFEST.json', REVAL], ['/vendor/opencv-4.12.0/opencv.js', IMM]]) {
    const r = await head(p);
    const cc = r.h.get('cache-control');
    assert(r.status === 200 && re.test(cc || ''), `${p}: HTTP ${r.status}, Cache-Control "${cc}"`);
    assert(r.h.get('x-content-type-options') === 'nosniff', `${p}: nosniff`);
    lines.push(`${p} -> ${cc}`);
  }
  const swh = await head('/sw.js');
  assert(/javascript/.test(swh.h.get('content-type') || ''), `/sw.js is served as JavaScript: ${swh.h.get('content-type')}`);
  const md = await head('/docs/troubleshooting.md');
  assert(md.status === 200 && /^text\/markdown/.test(md.h.get('content-type') || ''), `troubleshooting.md is served as text/markdown: ${md.status} ${md.h.get('content-type')}`);
  const worker = fs.readFileSync(path.join(ROOT, 'workers', 'vision.worker.js'), 'utf8');
  assert(/importScripts\('\.\.\/vendor\/opencv-4\.12\.0\/opencv\.js'\)/.test(worker), 'worker imports the version-pinned opencv path (new version = new folder = new URL)');
  // in the browser (service worker blocked, so these are the network headers): the document, sw.js and the vendor file
  const { page } = env;
  const seen = {};
  page.on('response', r => { const u = new URL(r.url()); if (['/', '/js/app.js', '/vendor/opencv-4.12.0/opencv.js'].includes(u.pathname)) seen[u.pathname] = r.headers()['cache-control']; });
  await env.goto('#/'); await env.waitReady();
  assert(REVAL.test(seen['/'] || '') && REVAL.test(seen['/js/app.js'] || '') && IMM.test(seen['/vendor/opencv-4.12.0/opencv.js'] || ''), `headers as the browser received them: ${JSON.stringify(seen)}`);
  assert((await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0, 'serviceWorkers:"block" really blocked registration (so the headers above are network headers)');
  return lines.slice(0, 3).join('; ') + '; ' + lines.at(-1);
}));

await scenario([14], 'Service worker version rule: cache name is msrl-<RELEASE>+<digest> in sw.js, in Cache Storage and in the controller\'s own report; precache is complete; tools/check-sw.mjs agrees the digest is current', () => withEnv({}, async env => {
  const { page } = env;
  assert(/^\d+\.\d+\.\d+/.test(SW_RELEASE) && /^[0-9a-f]{16}$/.test(SW_DIGEST), `sw.js carries RELEASE "${SW_RELEASE}" and a 16-hex ASSET_DIGEST "${SW_DIGEST}"`);
  assert(/^public, max-age=0, must-revalidate$/.test((await head('/sw.js')).h.get('cache-control') || ''), '/sw.js must-revalidate');
  await env.goto('#/');
  await waitControlled(page);
  const s = await swState(page);
  assert(s.keys.length === 1 && s.keys[0] === SW_CACHE, `Cache Storage holds exactly ${SW_CACHE}: ${JSON.stringify(s.keys)}`);
  assert(s.counts[SW_CACHE] >= SW_PRECACHE_N, `cache holds all ${SW_PRECACHE_N} PRECACHE entries (has ${s.counts[SW_CACHE]})`);
  const ver = await page.evaluate(async () => (await import('/js/sw-register.js')).getVersion());
  assert(ver && ver.cache === SW_CACHE && ver.appVersion === `${SW_RELEASE}+${SW_DIGEST}`, `controller reports ${JSON.stringify(ver)}`);
  const chk = runTool('check-sw.mjs', []);
  assert(chk.code === 0, `tools/check-sw.mjs exits 0 (ASSET_DIGEST matches the current precached files). Exit ${chk.code}: ${chk.out.split('\n').filter(l => /FAIL/.test(l)).join(' | ')}  -> owner Forge: run "node tools/check-sw.mjs --fix" after the last edit of any precached file`);
  return `cache ${SW_CACHE}, ${s.counts[SW_CACHE]}/${SW_PRECACHE_N} entries; check-sw exit 0`;
}));

await scenario([14], 'New deploy: sw.js changes -> update check installs a WAITING worker, banner "Update available — Reload" appears while the old cache still serves; Reload -> new cache replaces the old (old msrl-* deleted) and the new content shows', async () => {
  const site = await startSite();
  try {
    return await withEnv({}, async env => {
      const { page } = env;
      await page.goto(site.base + '/'); await waitControlled(page); await waitView(page);
      const s0 = await swState(page);
      assert(s0.keys.length === 1 && s0.keys[0] === SW_CACHE, `v1 cache ${SW_CACHE}: ${JSON.stringify(s0.keys)}`);
      const old = await guideText(page);
      const MARK = '\n\n<!-- deploy-2 marker (tests/troubleshooting.browser.mjs) -->\n';
      site.deploy({ release: BUMPED, tsText: MARK });
      const NEW_CACHE = `msrl-${BUMPED}+${SW_DIGEST}`;
      assert((await head('/sw.js', site.base)).status === 200, 'staged sw.js served');
      await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
      const banner = page.locator('[data-testid="update-banner"]');
      await banner.waitFor({ timeout: 30000 });
      const btxt = (await banner.innerText()).replace(/\s+/g, ' ').trim();
      assert(/Update available — Reload/.test(btxt), `banner text: "${btxt}"`);
      const mid = await swState(page);
      assert(mid.waiting && mid.keys.includes(SW_CACHE) && mid.keys.includes(NEW_CACHE), `waiting worker; both caches present: ${JSON.stringify(mid.keys)}`);
      assert(await guideText(page) === old && !/deploy-2 marker/.test(await guideText(page)), 'before Reload the OLD cache still serves the old content (no code swapped under a running page)');
      const nav = page.waitForEvent('load', { timeout: 30000 });
      await banner.getByRole('button', { name: 'Reload' }).click();
      await nav; await waitControlled(page); await waitView(page);
      const s1 = await swState(page);
      assert(s1.keys.length === 1 && s1.keys[0] === NEW_CACHE && !s1.waiting, `only the new cache remains: ${JSON.stringify(s1.keys)}`);
      assert(/deploy-2 marker/.test(await guideText(page)), 'after Reload the new deploy\'s content is served');
      assert((await page.locator('[data-testid="update-banner"]').count()) === 0, 'banner gone after the reload');
      return `${SW_CACHE} -> ${NEW_CACHE}; banner "${btxt}"`;
    });
  } finally { site.close(); }
});

await scenario([14], 'Stale-asset recovery: a file changed WITHOUT a new sw.js (version rule broken) stays stale under cache-first; recovery = unregister + delete msrl-* caches + reload gives the new file and re-registers; projects in IndexedDB are untouched', async () => {
  const site = await startSite();
  try {
    return await withEnv({}, async env => {
      const { page } = env;
      await page.goto(site.base + '/'); await waitControlled(page); await waitView(page);
      const pid = await page.evaluate(async () => (await (await import('/js/db.js')).createProject({ name: 'Survives recovery (synthetic)' })).id);
      site.deploy({ tsText: '\n\n<!-- stale-marker -->\n' });   // precached file changed, sw.js unchanged: exactly what check-sw.mjs prevents
      await page.reload(); await waitView(page);
      assert(!/stale-marker/.test(await guideText(page)), 'precondition: cache-first keeps serving the OLD precached file (this is the failure the recovery steps address)');
      // Recovery steps (what troubleshooting 14 tells the user, DevTools > Application equivalents): Unregister, delete caches, reload. IndexedDB is NOT touched.
      const done = await page.evaluate(async () => {
        const regs = await navigator.serviceWorker.getRegistrations(); for (const r of regs) await r.unregister();
        for (const k of await caches.keys()) if (k.startsWith('msrl-')) await caches.delete(k);
        return { regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).filter(k => k.startsWith('msrl-')).length };
      });
      assert(done.regs === 0 && done.caches === 0, `unregistered and cache cleared: ${JSON.stringify(done)}`);
      await page.reload(); await waitView(page);
      assert(/stale-marker/.test(await guideText(page)), 'after recovery the new file comes from the network');
      await waitControlled(page);
      const s = await swState(page);
      assert(s.keys.length === 1 && s.keys[0] === SW_CACHE, `service worker re-registered and re-cached: ${JSON.stringify(s.keys)}`);
      const still = await page.evaluate(async id => { const db = await import('/js/db.js'); return (await db.listProjects()).some(p => p.id === id); }, pid);
      assert(still, 'the project created before recovery is still in IndexedDB');
      return `recovery: unregister + delete msrl-* + reload; cache ${SW_CACHE} rebuilt; project kept`;
    });
  } finally { site.close(); }
});

// ---- 19  the app does not open offline (D24) -----------------------------------------------------------------------------------
// 19a: first visit online, then offline -> reload works from the service-worker cache. 19b: with the service worker unregistered and the
// cache cleared, the same offline reload fails at the BROWSER level (the app is not loaded, so it cannot show a message of its own).
await scenario([19], 'Offline: first visit online, then offline reload opens the app from the cache (shell, engine, IndexedDB, offline pill); no request reaches the server; back online the pill clears', async () => {
  const site = await startSite();
  try {
    return await withEnv({}, async env => {
      const { page, context } = env;
      await page.goto(site.base + '/'); await waitControlled(page); await waitView(page);
      assert((await swState(page)).counts[SW_CACHE] >= SW_PRECACHE_N, 'precache complete before going offline');
      site.cut(); await context.setOffline(true);
      await page.reload(); await waitView(page);
      assert(/MicroScope/.test(await page.title()), `offline reload shows the app: "${await page.title()}"`);
      assert((await swState(page)).controlled, 'offline page is controlled by the service worker');
      await env.waitReady();   // OpenCV worker boots from the cache
      const pill = await page.evaluate(() => { const p = document.getElementById('conn-pill'); return p ? { hidden: p.hidden, text: p.textContent.trim() } : null; });
      assert(pill && !pill.hidden && /Offline/.test(pill.text), `offline pill visible: ${JSON.stringify(pill)}`);
      const n = await page.evaluate(async () => { const db = await import('/js/db.js'); await db.createProject({ name: 'Made offline (synthetic)' }); return (await db.listProjects()).length; });
      assert(n === 1, 'IndexedDB works offline');
      assert(site.hits.length === 0, `no request reached the server while offline: ${site.hits.slice(0, 5).join(', ')}`);
      site.offline = false; await context.setOffline(false);
      await page.waitForFunction(() => { const p = document.getElementById('conn-pill'); return !p || p.hidden; }, null, { timeout: 15000 });
      return `offline reload OK (${SW_CACHE}); pill "${pill.text}"; 0 server hits`;
    });
  } finally { site.close(); }
});

await scenario([19], 'Offline without the service worker (unregistered, caches cleared): reload fails at the browser level with net::ERR_INTERNET_DISCONNECTED (the app never loads); going online and reloading recovers', async () => {
  const site = await startSite();
  try {
    return await withEnv({ allowPageErrors: true }, async env => {
      const { page, context } = env;
      await page.goto(site.base + '/'); await waitControlled(page); await waitView(page);
      await page.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); });
      assert((await swState(page)).keys.length === 0, 'caches cleared');
      site.cut(); await context.setOffline(true);
      let msg = '';
      try { await page.reload({ timeout: 20000 }); } catch (e) { msg = String(e.message).split('\n')[0]; }
      assert(/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_CONNECTION/.test(msg), `reload failed with a browser network error: "${msg}"`);
      site.offline = false; await context.setOffline(false);
      await page.goto(site.base + '/'); await waitView(page);
      await waitControlled(page);   // the app registers the service worker again on the next online visit
      assert((await swState(page)).keys[0] === SW_CACHE, 'next online visit re-registers and re-fills the cache');
      return `browser message: "${msg}" (the app itself cannot show anything: it never loaded)`;
    });
  } finally { site.close(); }
});

// ---- 15  Netlify deployment: misconfigured local sites must make the checkers FAIL --------------------------------------------------
await scenario([15], 'Misconfigured deployments are detected: check-headers / check-assets exit 0 on the real config and exit non-zero (with FAIL lines) on a broken netlify.toml and on a wrong publish directory', async () => {
  const good = await startServer(['--root', ROOT, '--config', path.join(ROOT, 'netlify.toml')]);
  const goodHeaders = runTool('check-headers.mjs', ['--base', good.base]);
  const goodAssets = runTool('check-assets.mjs', ['--base', good.base]);
  assert(goodHeaders.code === 0 && goodAssets.code === 0, `control (correct config) must pass: headers exit ${goodHeaders.code}, assets exit ${goodAssets.code}\n${goodHeaders.out.split('\n').filter(l => /FAIL/.test(l)).slice(0, 5).join('\n')}\n${goodAssets.out.split('\n').filter(l => /FAIL/.test(l)).slice(0, 5).join('\n')}`);
  // broken copy of netlify.toml: vendor loses `immutable`, app code becomes immutable (stale after a redeploy), worker loses 'unsafe-eval'
  let toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  const brokenToml = toml
    .replace('Cache-Control = "public, max-age=31536000, immutable"', 'Cache-Control = "no-store"')
    .replace(/(for = "\/js\/\*"\s+\[headers\.values\]\s+)Cache-Control = "public, max-age=0, must-revalidate"/, '$1Cache-Control = "public, max-age=31536000, immutable"')
    .replace("script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'", "script-src 'self'");
  assert(brokenToml !== toml && brokenToml.split('immutable').length > toml.split('immutable').length - 1 - 1, 'the broken copy differs from the real config');
  const brokenPath = path.join(TMP, 'netlify.broken.toml'); fs.writeFileSync(brokenPath, brokenToml);
  const bad = await startServer(['--root', ROOT, '--config', brokenPath]);
  const badHeaders = runTool('check-headers.mjs', ['--base', bad.base]);
  const badAssets = runTool('check-assets.mjs', ['--base', bad.base]);
  const fails = r => r.out.split('\n').filter(l => /^FAIL/.test(l));
  assert(badHeaders.code > 0 && fails(badHeaders).length >= 2, `check-headers on the broken config: exit ${badHeaders.code}, ${fails(badHeaders).length} FAIL lines`);
  assert(badAssets.code > 0 && fails(badAssets).length >= 1, `check-assets on the broken config: exit ${badAssets.code}, ${fails(badAssets).length} FAIL lines`);
  // wrong publish directory: the site root has no app (what Netlify serves when `publish` points at the wrong folder)
  const empty = fs.mkdtempSync(path.join(TMP, 'wrong-publish-')); fs.writeFileSync(path.join(empty, 'index.html'), fs.readFileSync(path.join(ROOT, 'index.html')));
  const wrong = await startServer(['--root', empty, '--config', path.join(ROOT, 'netlify.toml')]);
  const wrongAssets = runTool('check-assets.mjs', ['--base', wrong.base]);
  assert(wrongAssets.code > 0 && fails(wrongAssets).length >= 3, `check-assets with the wrong publish directory: exit ${wrongAssets.code}, ${fails(wrongAssets).length} FAIL lines`);
  return `control exit 0/0; broken toml: check-headers exit ${badHeaders.code} (${fails(badHeaders).length} FAIL), check-assets exit ${badAssets.code} (${fails(badAssets).length} FAIL); wrong publish dir: check-assets exit ${wrongAssets.code} (${fails(wrongAssets).length} FAIL). e.g. "${(fails(badHeaders)[0] || '').slice(0, 130)}"`;
});
results.push({ cats: [15], name: 'A real Netlify deploy/build failure (build log, publish setting on Netlify, CDN propagation)', status: 'SKIP', reason: 'needs a Netlify account and a deploy; not reproducible locally. Only the observable consequences (wrong headers, missing files) are tested above; live checks use `node tools/check-headers.mjs --base <origin>` and `node tools/check-assets.mjs --base <origin>`.' });
if (wanted([15])) console.log(`SKIP  ${tag([15])} real Netlify deploy/build failure\n        reason: ${results.at(-1).reason}`); else results.pop();

// ---- 16  calibration -----------------------------------------------------------------------------------------------------------
const firstAreaCell = async page => page.evaluate(() => {
  const t = document.querySelector('#view table'); const heads = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim());
  const col = heads.findIndex(x => /^Area/.test(x)); const row = t.querySelector('tbody tr');
  return { head: heads[col], value: Number(row.children[col].textContent.replace(/[^\d.\-]/g, '')), heads };
});
await scenario([16], 'Calibration: pixel size <= 0 / NaN / text rejected (database, form, pipeline); uncalibrated results are px only with a "Not calibrated" notice and no µm columns; a calibration scales areas by s^2 and is labelled', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Calibration test');
  const img = await env.addSample(pid, 'baseline_s1.png');
  const r = await page.evaluate(async id => {
    const db = await import('/js/db.js'); const o = {};
    for (const v of [0, -1, NaN, Infinity, 'abc', '0.5']) { try { await db.updateImageMetadata(id, { umPerPixel: v }); o[String(v)] = 'ACCEPTED'; } catch (e) { o[String(v)] = `${e.name}: ${e.message}`; } }
    o.stored = (await db.getImage(id)).metadata.umPerPixel;
    try { MSRLPipeline.normalizeConfig({ calibration: { umPerPixel: 0 } }); o.pipeline = 'ACCEPTED'; } catch (e) { o.pipeline = e.message; }
    try { MSRLPipeline.normalizeConfig({ calibration: { umPerPixel: -0.3 } }); o.pipelineNeg = 'ACCEPTED'; } catch (e) { o.pipelineNeg = e.message; }
    return o;
  }, img);
  for (const k of ['0', '-1', 'NaN', 'Infinity', 'abc', '0.5']) assert(/^TypeError: .*metadata\.umPerPixel must be a finite number > 0 or null/.test(r[k]), `database rejects ${k}: ${r[k]}`);
  assert(r.stored === null, `nothing stored after the rejected updates (umPerPixel = ${r.stored})`);
  assert(/invalid calibration\.umPerPixel/.test(r.pipeline) && /invalid calibration\.umPerPixel/.test(r.pipelineNeg), `pipeline rejects 0 and negative: ${r.pipeline} | ${r.pipelineNeg}`);
  // the form
  await env.route(`#/project/${pid}#meta:${img}:umPerPixel`);
  const field = page.getByLabel('Pixel size (µm/px)');
  for (const bad of ['-2', '0']) {
    await field.fill(bad); await page.getByRole('button', { name: 'Save metadata' }).click();
    await page.getByText('Pixel size must be a number greater than 0.').waitFor({ timeout: 5000 });
  }
  assert((await page.evaluate(async id => (await (await import('/js/db.js')).getImage(id)).metadata.umPerPixel, img)) === null, 'form refused to store 0 / -2');
  // uncalibrated analysis
  const n = await env.runAnalysis(img);
  assert(n > 0, 'analysis ran');
  const notice = (await page.locator('[data-banner="uncal"]').innerText()).replace(/\s+/g, ' ');
  assert(/Not calibrated: lengths are in px and areas in px²\./.test(notice), `notice: ${notice}`);
  const px = await firstAreaCell(page);
  assert(px.head === 'Area (px²)' && !px.heads.some(x => /µm/.test(x)), `uncalibrated columns are px only: ${px.heads.join(' | ')}`);
  assert(/px – uncalibrated/.test(await page.locator('#view').innerText()), 'badge "px – uncalibrated"');
  // calibrated
  await page.evaluate(async id => { await (await import('/js/db.js')).updateImageMetadata(id, { umPerPixel: 0.5, calibrationSource: 'stage micrometer (test)' }); }, img);
  await env.route('#/');   // leave and re-open Analyze so it reads the new metadata
  await env.runAnalysis(img);
  const um = await firstAreaCell(page);
  assert(um.head === 'Area (µm²)', `calibrated column label: ${um.head}`);
  assert(Math.abs(um.value - px.value * 0.25) <= 0.06 + 0.001 * px.value, `area scales by s^2 (0.5 µm/px): ${px.value} px² -> ${um.value} µm² (expected ${px.value * 0.25})`);
  assert((await page.locator('[data-banner="uncal"]').count()) === 0 && /Calibrated · 0\.5 µm\/px/.test(await page.locator('#view').innerText()), 'notice replaced by the Calibrated badge');
  return `first object ${px.value} px² -> ${um.value} µm² at 0.5 µm/px`;
}));

// ---- 17  replication ---------------------------------------------------------------------------------------------------------------
await scenario([17], 'Replication: with 1 biological replicate per group (even with 2 images each = pseudoreplication) Quantify refuses tests and p-values; with 2 per group it runs and warns about power', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Replicate test');
  const f = { 'baseline_s1.png': ['Control', 'C1'], 'noisy_s1.png': ['Control', 'C1'], 'dense_s1.png': ['Treated', 'T1'], 'sparse_s1.png': ['Treated', 'T1'] };
  const ids = {};
  for (const [name, [group, rep]] of Object.entries(f)) { ids[name] = await env.addSample(pid, name, { group, bioReplicate: rep }); await env.analyzeAndSave(ids[name]); }
  await env.route(`#/quant/${pid}`);
  await page.getByText(/Group comparison needs at least 2 biological replicates per group/).first().waitFor({ timeout: 20000 });
  let text = await page.locator('#view').innerText();
  assert(/pseudoreplication/i.test(text) && (await page.getByRole('link', { name: 'Learn about replicates' }).count()) === 1, 'refusal explains pseudoreplication and links to Learn');
  await page.getByRole('button', { name: 'Compare groups' }).click({ force: true });
  text = await page.locator('#view').innerText();
  assert(!/Welch t-test/.test(text) && !/Mann–Whitney p/.test(text) && !/p = /.test(text), 'no test statistics or p-values with 1 replicate per group (4 images, 2 per group)');
  assert(/n = 1 biological replicate/.test(text), 'n counted as biological replicates, not images');
  // the fix: separate biological replicates
  await page.evaluate(async a => { const db = await import('/js/db.js'); await db.updateImageMetadata(a.n, { bioReplicate: 'C2' }); await db.updateImageMetadata(a.s, { bioReplicate: 'T2' }); }, { n: ids['noisy_s1.png'], s: ids['sparse_s1.png'] });
  await env.route('#/'); await env.route(`#/quant/${pid}`);
  await page.getByRole('button', { name: 'Compare groups' }).click();
  await page.getByText('Welch t-test').waitFor({ timeout: 20000 });
  text = await page.locator('#view').innerText();
  assert(/n = 2 biological replicates/.test(text) && /power is very low/.test(text), 'with 2 replicates per group the test runs and states that power is very low');
  return 'refused at n=1 per group, ran at n=2 (SYNTHETIC samples)';
}));

// ---- R  recovery interface -------------------------------------------------------------------------------------------------------
await scenario(['R'], 'Archive > Recovery: Clear temporary processing resources reports heap before/after, restarts the engine, leaves projects/images/annotations/analyses/SHA-256 byte-identical, engine works afterwards', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Clear resources test');
  const a = await env.addSample(pid, 'baseline_s1.png'); await env.addSample(pid, 'dense_s1.png');
  await env.analyzeAndSave(a);
  const before = await env.snapshot();
  await env.route('#/archive'); await env.waitReady();
  const btn = page.getByRole('button', { name: 'Clear temporary processing resources' });
  assert((await btn.count()) === 1, 'button present');
  await btn.click();
  await page.waitForFunction(() => /Wasm heap\): \d+ MB before, \d+ MB after/.test(document.querySelector('[data-testid="clear-resources-result"]').textContent), null, { timeout: 60000 });
  const out = await page.locator('[data-testid="clear-resources-result"]').innerText();
  const m = /(\d+) MB before, (\d+) MB after/.exec(out);
  assert(Number(m[2]) > 0 && Number(m[2]) <= Number(m[1]), `heap reported and not larger after restart: ${out}`);
  assert(/Saved projects, images, annotations and analyses were not touched\./.test(await page.locator('#recovery').innerText()), 'message says stored data untouched');
  await env.waitReady();
  assert(/Last engine restart: .*temporary resources cleared by you/.test(await page.locator('#recovery').innerText()), 'restart reason recorded');
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), `IndexedDB untouched: ${JSON.stringify({ ...before, shas: before.shas.length })}`);
  assert((await page.evaluate(() => window.__workers.length)) >= 2, 'a new worker was started');
  assert((await env.runAnalysis(a)) > 0, 'analysis works after clearing');
  return out;
}));

await scenario(['R'], 'Recovery: cancel a running job from Archive > Recovery (stored analysis untouched); with no job it says so', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Recovery cancel test');
  const a = await env.addSample(pid, 'baseline_s1.png');
  await env.analyzeAndSave(a);
  const before = await env.snapshot();
  await env.route('#/archive'); await env.waitReady();
  await page.getByRole('button', { name: 'Cancel current job' }).click({ force: true });   // aria-disabled but focusable: it must explain
  await page.locator('#recovery').getByText('No job is running.').first().waitFor({ timeout: 5000 });
  await page.evaluate(() => { window.__mute = true; });   // the job never answers: it stays "running"
  await page.locator('#history').getByRole('button', { name: /^Reproduce analysis/ }).first().click();
  await env.waitPill(['processing', 'stalled'], 30000);
  assert((await page.evaluate(() => window.__muted)) >= 1, 'the job reached the worker');
  assert((await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) !== null, 'job descriptor persisted while running');
  await page.evaluate(() => { window.__mute = false; });
  await page.getByRole('button', { name: 'Cancel current job' }).click();
  await page.locator('#recovery').getByText('Cancelling. The engine restarts; saved data is unchanged.').waitFor({ timeout: 10000 });
  await page.locator('#status-pill').click();
  await page.waitForFunction(() => /Image engine ready\./.test(document.getElementById('status-details').textContent), null, { timeout: 60000 });
  await page.keyboard.press('Escape');
  assert((await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null, 'descriptor cleared by a user cancel');
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'stored data unchanged by the cancel');
  return 'cancelled a muted (never-answering) Reproduce job';
}));

await scenario(['R'], 'Interrupted analysis: reloading mid-job shows "Analysis interrupted" with Re-run / Discard / guide link; Re-run restores the configuration and completes; Discard removes banner and descriptor; originals untouched', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Interrupted test');
  const img = await env.addSample(pid, 'baseline_s1.png');
  await env.route(`#/analyze/${img}`); await env.waitReady();
  await page.locator('#view select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => o.value === '1024')); if (s) { s.value = '1024'; s.dispatchEvent(new Event('change', { bubbles: true })); } });
  await page.evaluate(() => { window.__mute = true; });   // the job is accepted but never finishes, exactly like a hang followed by a reload
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await env.waitPill(['processing', 'stalled'], 30000);
  const desc = await page.evaluate(() => JSON.parse(localStorage.getItem('msrl.activeJob')));
  assert(desc && desc.imageId === img && desc.imageName === 'baseline_s1.png' && /^[0-9a-f]{64}$/.test(desc.configHash), `descriptor: ${JSON.stringify(desc && { imageId: desc.imageId, hash: String(desc.configHash).slice(0, 8) })}`);
  const before = await env.snapshot();
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 });
  const banner = page.locator('[data-banner="job-interrupted"]');
  await banner.waitFor({ timeout: 15000 });
  const bt = (await banner.innerText()).replace(/\s+/g, ' ');
  assert(/Analysis interrupted/.test(bt) && /baseline_s1\.png/.test(bt) && /Nothing was saved from it and your stored data is unchanged/.test(bt), `banner: ${bt}`);
  assert((await banner.getByRole('button', { name: 'Re-run' }).count()) === 1 && (await banner.getByRole('button', { name: 'Discard' }).count()) === 1 && (await banner.getByRole('link', { name: 'Troubleshooting guide' }).count()) === 1, 'Re-run, Discard and the guide link are offered');
  // it is also listed in Archive > Recovery
  await env.route('#/archive');
  assert((await page.locator('[data-testid="interrupted-job"]').count()) === 1, 'Recovery card lists the interrupted job');
  await page.locator('[data-banner="job-interrupted"]').getByRole('button', { name: 'Re-run' }).click();
  await page.waitForFunction(id => location.hash === `#/analyze/${id}`, img, { timeout: 10000 });
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  assert(Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) > 0, 'Re-run completed with objects');
  assert((await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null && (await page.locator('[data-banner="job-interrupted"]').count()) === 0, 'descriptor and banner cleared by success');
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'stored data unchanged by interruption + re-run (nothing auto-saved)');
  // Discard
  await page.evaluate(id => localStorage.setItem('msrl.activeJob', JSON.stringify({ v: 1, runId: 'z', tab: 'closed-tab', imageId: id, imageName: 'baseline_s1.png', config: { maxSide: 1024 }, configHash: null, startedAt: new Date().toISOString(), heartbeat: 0 })), img);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 });
  await page.locator('[data-banner="job-interrupted"]').getByRole('button', { name: 'Discard' }).click();
  assert((await page.locator('[data-banner="job-interrupted"]').count()) === 0 && (await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null, 'Discard removes banner and descriptor');
  assert(JSON.stringify(await env.snapshot()) === JSON.stringify(before), 'Discard deleted no research data');
  return 'real interruption: muted worker + reload (the app was not modified)';
}));

await scenario(['R'], 'Reset database: needs the exact typed word RESET, offers Export first (a real download) , Cancel deletes nothing; confirmed reset empties the archive and reloads', () => withEnv({}, async env => {
  const { page } = env;
  const pid = await env.mkProject('Reset test');
  await env.addSample(pid, 'baseline_s1.png');
  await env.route('#/archive');
  await page.getByRole('button', { name: 'Reset database…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Reset database?' }); await dlg.waitFor();
  assert(/permanently deletes 1 project, 1 image and 0 analyses/.test(await dlg.innerText()), `counts shown: ${(await dlg.innerText()).replace(/\s+/g, ' ').slice(0, 160)}`);
  assert(await page.evaluate(() => document.activeElement.textContent) === 'Cancel', 'focus starts on Cancel');
  const del = dlg.getByRole('button', { name: 'Delete Everything' }), field = dlg.getByLabel('Type RESET to confirm');
  for (const wrong of ['', 'reset', 'Reset', 'RESET ', ' RESET', 'RESE']) { await field.fill(wrong); assert(await del.isDisabled(), `"${wrong}" does not enable Delete Everything`); }
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Export all projects' }).click()]);
  assert(/\.msrl\.json$/.test(dl.suggestedFilename()), `Export first produced ${dl.suggestedFilename()}`);
  const saved = path.join(TMP, dl.suggestedFilename()); await dl.saveAs(saved);
  assert(fs.statSync(saved).size > 5000 && JSON.parse(fs.readFileSync(saved, 'utf8')).format === 'msrl', 'the export is a real msrl package');
  assert((await env.snapshot()).images === 1, 'exporting did not delete anything');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#view').getByText('Reset cancelled. Nothing was deleted.').waitFor({ timeout: 5000 });
  assert((await env.snapshot()).images === 1 && (await env.snapshot()).projects === 1, 'Cancel deleted nothing');
  await page.getByRole('button', { name: 'Reset database…' }).click();
  const dlg2 = page.getByRole('dialog', { name: 'Reset database?' }); await dlg2.waitFor();
  await dlg2.getByLabel('Type RESET to confirm').fill('RESET');
  await Promise.all([page.waitForEvent('load'), dlg2.getByRole('button', { name: 'Delete Everything' }).click()]);
  await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 });
  const after = await env.snapshot();
  assert(after.projects === 0 && after.images === 0, `archive empty after the confirmed reset: ${JSON.stringify({ ...after, shas: after.shas.length })}`);
  // the exported file restores it
  await env.route('#/archive');
  await env.upload('restore.msrl.json', fs.readFileSync(saved), 'application/json');
  await page.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 60000 });
  assert((await env.snapshot()).images === 1, 'importing the Export-first file restored the image');
  return `export-first file: ${dl.suggestedFilename()} (${fs.statSync(saved).size} bytes)`;
}));

// ===== FOOTER =====
await browser.close();
for (const c of children) c.kill();
const by = s => results.filter(r => r.status === s);
console.log('\n================ per-category summary ================');
const catRows = new Map();
for (const r of results) for (const c of r.cats) { const row = catRows.get(String(c)) || { PASS: 0, FAIL: 0, SKIP: 0 }; row[r.status]++; catRows.set(String(c), row); }
const order = [...Array(19).keys()].map(i => String(i + 1)).concat(['R']);
for (const c of order) { const row = catRows.get(c); if (!row) { if (!ONLY) console.log(`cat ${c.padEnd(2)}  NOT COVERED`); continue; } console.log(`cat ${c.padEnd(2)}  ${row.FAIL ? 'FAIL' : row.PASS ? 'PASS' : 'SKIP'}  (pass ${row.PASS}, fail ${row.FAIL}, skip ${row.SKIP})`); }
console.log(`\n${by('PASS').length} passed, ${by('FAIL').length} failed, ${by('SKIP').length} skipped of ${results.length} scenarios`);
for (const r of by('SKIP')) console.log(`SKIP  ${tag(r.cats)} ${r.name}: ${r.reason}`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(by('FAIL').length ? 1 : 0);
