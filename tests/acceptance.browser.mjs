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
async function newContext(tag, opts = {}) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...opts });
  contexts.push(context);
  await context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`));
    const W0 = window.Worker;
    window.__workers = { created: 0, msgs: [] };
    window.Worker = class extends W0 {
      constructor(...a) {
        super(...a); window.__workers.created++;
        this.addEventListener('message', ev => { const d = ev.data; if (d && ['progress', 'result', 'ready', 'error'].includes(d.type)) window.__workers.msgs.push({ id: d.id, type: d.type, stage: d.stage || null, at: performance.now() }); });
      }
    };
  });
  context.on('request', r => { let b = 0; try { const pd = r.postDataBuffer(); b = pd ? pd.length : 0; } catch { /* none */ } net.push({ tag, url: r.url(), method: r.method(), bodyBytes: b }); });
  context.on('page', p => watch(p, tag));
  return context;
}
function watch(p, tag) {
  p.on('console', m => { if (m.type() === 'error') problems.push(`[${tag}] console.error: ${m.text()}`); });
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
  async function runAnalysis(timeout = 120000) {
    const n0 = await page.evaluate(() => window.__workers.msgs.length);
    await page.getByRole('button', { name: 'Run analysis' }).click();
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
    await page.getByRole('button', { name: `Export project ${name}` }).click();
    const dlg = page.getByRole('dialog'); await dlg.waitFor();
    const file = await download(() => dlg.getByRole('button', { name: 'Export', exact: true }).click());
    await page.keyboard.press('Escape').catch(() => {});
    return file;
  }
  return { page, goto, route, waitReady, dbCall, imageByName, worker, runAnalysis, download, exportProjectViaUI };
}
/** Fresh-context SYNTHETIC PNG writer: solid-grey W x H 8-bit RGB PNG with an optional bright disc, built with zlib (no canvas). */
function makePng(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const v = fn ? fn(x, y) : 20; const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = raw[o + 1] = raw[o + 2] = v; } }
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
/** SYNTHETIC test image: dark background with `n` deterministic bright discs (LCG), as a PNG file on disk. */
function writeDiscPng(file, size, n, seed = 7) {
  let s = seed >>> 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const discs = Array.from({ length: n }, () => ({ x: 30 + rnd() * (size - 60), y: 30 + rnd() * (size - 60), r: 8 + rnd() * 8 }));
  fs.writeFileSync(file, makePng(size, size, (x, y) => { for (const d of discs) if ((x - d.x) ** 2 + (y - d.y) ** 2 <= d.r * d.r) return 200; return 20; }));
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
  if (!LIVE) skip('NOT DEPLOYED (owner instruction: no Netlify deploy until the final checklist). After deploy run: BASE=https://<your-site>.netlify.app node tests/acceptance.browser.mjs && node tools/check-headers.mjs https://<your-site>.netlify.app   (the same A/C/D/S checks run against the live origin)');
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
  const dense = state['id:dense_s1.png'];
  await A.route(`#/validate/${dense}`); await A.waitReady();
  const gt = path.join(SAMPLES, 'dense_s1_labels.png');
  const variants = await pageA.evaluate(async () => {
    const L = await import('/js/labels.js'); const r = await (await fetch('/samples/synthetic/dense_s1_labels.png')).blob(); const g = await L.pngBlobToLabels(r, { mode: 'rgb24' });
    const png = async (fn) => { const c = new OffscreenCanvas(g.width, g.height); const x = c.getContext('2d'); const id = x.createImageData(g.width, g.height); for (let i = 0; i < g.labels.length; i++) { const v = fn(g.labels[i]); id.data[4 * i] = v[0]; id.data[4 * i + 1] = v[1]; id.data[4 * i + 2] = v[2]; id.data[4 * i + 3] = 255; } x.putImageData(id, 0, 0); return Array.from(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())); };
    let maxId = 0; const ids = new Set(); for (const v of g.labels) if (v > 0) ids.add(v);
    return { n: ids.size, w: g.width, h: g.height, maxId: Math.max(...ids), grey: ids.size <= 255 ? await png(v => [v, v, v]) : null, binary: await png(v => (v > 0 ? [255, 255, 255] : [0, 0, 0])), rgb: await png(v => [v & 255, (v >> 8) & 255, (v >> 16) & 255]) };
  });
  assert(variants.grey, 'grey-value variant possible');
  const imports = {};
  for (const [kind, bytes] of [['rgb24', variants.rgb], ['grey', variants.grey], ['binary', variants.binary]]) {
    await pageA.locator('#val-file').setInputFiles({ name: `ref-${kind}.png`, mimeType: 'image/png', buffer: Buffer.from(bytes) });
    await pageA.locator('#view').getByText(/^Reference imported/).waitFor({ timeout: 20000 });
    const rec = await A.dbCall(async id => { const db = await import('/js/db.js'), L = await import('/js/labels.js'); const l = await db.listAnnotations(id); const a = l[l.length - 1]; const lab = (await L.pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' })).labels; const ids = new Set(); for (const v of lab) if (v > 0) ids.add(v); return { source: a.source, note: a.note, w: a.width, h: a.height, n: ids.size, size: a.labelsBlob.size, sha: a.labelsSha256 }; }, dense);
    imports[kind] = rec;
    await pageA.getByText(kind === 'binary' ? /Converted a binary mask|Reference imported/ : /Reference imported/).first().waitFor();
    await pageA.waitForTimeout(100);
  }
  assert(imports.rgb24.n === variants.n && imports.rgb24.source === 'imported' && imports.rgb24.w === variants.w, `24-bit label PNG keeps all ${variants.n} instances: ${JSON.stringify(imports.rgb24)}`);
  assert(imports.grey.n === variants.n, `grey-value PNG: one grey value per object -> ${imports.grey.n} of ${variants.n}`);
  assert(imports.binary.n >= 1 && imports.binary.n <= variants.n && /binary mask|connected/i.test(imports.binary.note || ''), `binary PNG converted by connected components: ${imports.binary.n} objects (<= ${variants.n}; touching objects merge) note "${imports.binary.note}"`);
  const opts = await pageA.locator('#val-ref option').allInnerTexts();
  assert(opts.filter(o => /Annotation #/.test(o)).length >= 3 && opts.some(o => /Synthetic ground truth/.test(o)), `reference dropdown lists the stored references: ${opts.join(' | ')}`);
  return `SYNTHETIC dense_s1 reference (${variants.n} objects) re-imported through the Validate "Import a PNG mask" input as 24-bit labels (${imports.rgb24.n} objects), grey-value (${imports.grey.n}) and binary (${imports.binary.n} after 8-connected components, touching objects merged, user is told); stored in the annotations store with source "imported" + SHA-256; all offered as "Reference mask" in Validate`;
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
    await pageA.locator('#val-file').setInputFiles({ name: `ref-shift${fnBody}.png`, mimeType: 'image/png', buffer: Buffer.from(bytes) });
    await pageA.locator('#view').getByText(/^Reference imported/).waitFor({ timeout: 20000 });
    await pageA.waitForFunction(() => document.querySelector('table')?.caption?.textContent.includes('Annotation #'), null, { timeout: 20000 });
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

// ==== MORE CHECKS INSERTED ABOVE THIS LINE ====

// ==== FOOTER ====
async function finish() {
  const failed = [...results.values()].filter(r => r.status === 'FAIL');
  const csp = [];
  for (const c of contexts) for (const p of c.pages()) { try { csp.push(...await p.evaluate(() => window.__csp || [])); } catch { /* closed */ } }
  console.log(`\n${results.size} checks: ${[...results.values()].filter(r => r.status === 'PASS').length} PASS, ${failed.length} FAIL, ${[...results.values()].filter(r => r.status === 'SKIP').length} SKIP; ${csp.length} CSP violations; ${problems.length} console/page problems`);
  if (problems.length) console.log('problems:\n  ' + problems.slice(0, 20).join('\n  '));
  await browser.close();
  if (srv) { for (const s of sockets) s.destroy(); srv.close(); }
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
}
try { await runChecks(); } catch (e) { console.error('harness error', e); } finally { await finish(); }
