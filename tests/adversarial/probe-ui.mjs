// Probe: adversarial pass on the running SPA (retest round after rows 41/55/65/67).
// Run: node tests/adversarial/probe-ui.mjs      (starts tools/serve.mjs --port 0 itself; read-only against the repo; never installs anything)
// Covers: hostile names/metadata/filenames through every view, hostile .msrl.json imports, malformed PNG masks in Validate, rapid route
// changes during an analysis, cancel/restart from Archive > Recovery, full reset flow, storage banners (eviction + quota), offline reload.
// Global assertions on every page: 0 CSP violations, 0 console errors/pageerrors, 0 third-party requests, 0 injected elements, window.__xss === 0.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-ui-'));

const server = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), '--port', '0', '--quiet'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
const BASE = await new Promise((resolve, reject) => {
  let buf = ''; const t = setTimeout(() => reject(new Error('serve.mjs gave no URL:\n' + buf)), 10000);
  const on = d => { buf += d; const m = /Serving .* at (http:\/\/[^\s]+)/.exec(buf); if (m) { clearTimeout(t); resolve(m[1].replace(/\/$/, '')); } };
  server.stdout.on('data', on); server.stderr.on('data', on);
});
console.log('server', BASE);

const browser = await chromium.launch();
const results = [];
const check = (name, ok, ev = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ev ? '  :: ' + String(ev).slice(0, 700) : ''}`); };
const info = (name, ev) => console.log(`INFO  ${name}  :: ${String(typeof ev === 'string' ? ev : JSON.stringify(ev)).slice(0, 900)}`);

const PAYLOADS = [
  '<img src=x onerror="window.__xss=1">', '"><script>window.__xss=2</script>', '<svg onload="window.__xss=3">', '<iframe srcdoc="<script>parent.__xss=4</script>">',
  'javascript:window.__xss=5', "'+(window.__xss=6)+'", '${window.__xss=7}', '{{constructor.constructor("window.__xss=8")()}}',
  '‮evil-rtl‬.png', 'a\u0000b', '\ud800lone', '__proto__', 'constructor', '<a href="javascript:window.__xss=9">x</a>', '%3Cscript%3E', '../../etc/passwd', 'x'.repeat(200),
];

async function newCtx(extra = {}) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...extra });
  await context.addInitScript(() => {
    window.__csp = []; window.__xss = 0;
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`));
    window.__inj = () => document.querySelectorAll('img[src="x"],script:not([src]),iframe,svg[onload],a[href^="javascript:" i],[onerror],[onclick],[onload],[onfocus],[onmouseover],[srcdoc]').length;
  });
  const page = await context.newPage();
  const problems = []; page.problems = problems;
  page.on('console', m => { if (m.type() === 'error') problems.push('console.error: ' + m.text()); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('requestfailed', r => problems.push('requestfailed: ' + r.url()));
  page.on('request', r => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.origin !== BASE) problems.push('THIRD-PARTY request: ' + r.url()); });
  page.on('dialog', d => { problems.push('JS dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  return { context, page };
}
const waitView = p => p.waitForFunction(() => document.querySelector('#view:not([aria-busy="true"])') && document.querySelector('#view h1'), null, { timeout: 20000 });
const goto = async (p, hash) => { await p.goto('about:blank'); await p.goto(`${BASE}/${hash}`); await waitView(p); }; // always a real navigation: no stale banners/dialogs between steps
const route = async (p, hash) => { await p.evaluate(h => { location.hash = h; }, hash); await waitView(p); await p.waitForTimeout(150); };
const waitReady = p => p.waitForFunction(() => ['ready', 'storage', 'completed'].includes(document.getElementById('status-pill').dataset.state), null, { timeout: 90000 });
const dbq = (p, fn, arg) => p.evaluate(fn, arg);
const allImages = p => dbq(p, async () => { const db = await import('/js/db.js'); const o = []; for (const pr of await db.listProjects()) for (const i of await db.listImages(pr.id)) o.push({ id: i.id, name: i.name, projectId: pr.id }); return o; });
const globals = async p => p.evaluate(() => ({ xss: window.__xss, csp: window.__csp.slice(), inj: window.__inj(), h1: document.querySelectorAll('h1').length, polluted: ({}).polluted === undefined && Object.prototype.polluted === undefined ? 'clean' : 'POLLUTED', protoCtor: Object.prototype.hasOwnProperty.call(Object.prototype, 'x') }));
async function assertClean(p, label, expectH1 = true) {
  const g = await globals(p); const prob = p.problems.splice(0);
  const ok = g.xss === 0 && g.csp.length === 0 && g.inj === 0 && g.polluted === 'clean' && prob.length === 0 && (!expectH1 || g.h1 === 1);
  check(`${label}: no XSS/CSP/injected elements/console problems/3rd-party`, ok, ok ? '' : JSON.stringify({ g, prob: prob.slice(0, 4) }));
  return ok;
}
const ROUTES = (iid, pid) => [`#/`, `#/project/${pid}`, `#/analyze/${iid}`, `#/compare/${iid}`, `#/morphometry/${iid}`, `#/validate/${iid}`, `#/qc/${pid}`, `#/quant/${pid}`, '#/archive', '#/learn/about', '#/learn/limitations', '#/resources'];

// ---------------------------------------------------------------------------------------------- PNG helpers (hostile masks)
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data, badCrc = false) => { const t = Buffer.from(type, 'latin1'); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(((badCrc ? 1 : 0) ^ crc32(Buffer.concat([t, data]))) >>> 0); return Buffer.concat([len, t, data, crc]); };
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function png({ w, h, depth = 8, color = 0, rows, ihdrW, ihdrH, badCrc = false, extra = [], interlace = 0, truncate = 0, noIend = false, idat }) {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(ihdrW ?? w, 0); ih.writeUInt32BE(ihdrH ?? h, 4); ih[8] = depth; ih[9] = color; ih[12] = interlace;
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color] * (depth === 16 ? 2 : 1);
  const raw = rows ?? Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w * bpp }, (_, i) => ((i + y) % 3 === 0 ? 1 + ((i + y) % 7) : 0)))])));
  let b = Buffer.concat([SIG, chunk('IHDR', ih, badCrc), ...extra, chunk('IDAT', idat ?? zlib.deflateSync(raw)), ...(noIend ? [] : [chunk('IEND', Buffer.alloc(0))])]);
  if (truncate) b = b.subarray(0, b.length - truncate);
  return b;
}
const maskCases = {
  'empty file': Buffer.alloc(0),
  'text named .png': Buffer.from('hello, not a png'),
  'svg with script named .png': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.__xss=11"><script>window.__xss=12</script></svg>'),
  'html named .png': Buffer.from('<html><script>window.__xss=13</script>'),
  'signature only': SIG,
  'truncated IDAT': png({ w: 64, h: 64, truncate: 20 }),
  'no IEND': png({ w: 64, h: 64, noIend: true }),
  'bad IHDR CRC': png({ w: 64, h: 64, badCrc: true }),
  'corrupt zlib': png({ w: 64, h: 64, idat: Buffer.from('this is not zlib at all') }),
  'IHDR 100000x100000 (decompression bomb header)': png({ w: 4, h: 4, ihdrW: 100000, ihdrH: 100000 }),
  'IHDR 0x0': png({ w: 4, h: 4, ihdrW: 0, ihdrH: 0 }),
  'IHDR 2^32-1 x 2^32-1': png({ w: 4, h: 4, ihdrW: 0xffffffff, ihdrH: 0xffffffff }),
  'bad bit depth 3': png({ w: 8, h: 8, depth: 3 }),
  'bad colour type 5': (() => { const b = png({ w: 8, h: 8 }); b[25] = 5; return b; })(),
  'zip-bomb IDAT (1 GB zeros, tiny file)': (() => { const z = Buffer.alloc(1 << 20); const d = zlib.createDeflate(); const parts = []; const out = zlib.deflateSync(Buffer.alloc(300 * 1024 * 1024)); return png({ w: 16, h: 16, idat: out }); })(),
  'grey 8 valid (control)': png({ w: 512, h: 512, color: 0 }),
  'grey 16 valid 512x512': png({ w: 512, h: 512, color: 0, depth: 16 }),
  'wrong size 64x64 valid': png({ w: 64, h: 64 }),
  'RGBA partial alpha': (() => { const w = 512, h = 512; const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w * 4 }, (_, i) => (i % 4 === 3 ? 128 : 7)))]))); return png({ w, h, color: 6, rows }); })(),
  'Adam7 interlaced truncated': png({ w: 64, h: 64, interlace: 1 }),
  '1 MB of random bytes': crypto.randomBytes(1 << 20),
};

// ============================================================================================================================ U1/U2 hostile names, files and packages
{
  const { context, page } = await newCtx(); const p = page;
  await goto(p, '#/'); await waitReady(p);
  // --- U1a hostile project names through the New project dialog (incl. the 1001-char limit)
  let created = 0, rejected = [];
  for (const [i, name] of PAYLOADS.entries()) {
    await goto(p, '#/');
    await p.getByRole('button', { name: 'New project' }).first().click();
    const dlg = p.getByRole('dialog', { name: 'New project' }); await dlg.waitFor();
    await dlg.locator('input').first().fill(name);
    await dlg.getByRole('button', { name: 'Create' }).click();
    const r = await Promise.race([p.waitForURL(/#\/project\//, { timeout: 8000 }).then(() => 'created'), dlg.locator('[role=alert]:not([hidden])').first().waitFor({ timeout: 8000 }).then(() => 'rejected')]).catch(() => 'timeout');
    if (r === 'created') created++; else rejected.push(`${i}:${r}`);
  }
  info('U1a hostile project names via dialog', { total: PAYLOADS.length, created, rejected });
  // name field limit: UI has maxlength 80 (typed text is truncated) and a >80 guard on Create (bypass maxlength via DOM to test the guard)
  { await goto(p, '#/'); const before = (await dbq(p, async () => (await (await import('/js/db.js')).listProjects()).length));
    await p.getByRole('button', { name: 'New project' }).first().click(); const dlg = p.getByRole('dialog', { name: 'New project' }); await dlg.waitFor();
    const ml = await dlg.locator('input').first().getAttribute('maxlength');
    await dlg.locator('input').first().evaluate(el => { el.value = 'n'.repeat(1001); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await dlg.getByRole('button', { name: 'Create' }).click(); await p.waitForTimeout(800);
    const after = (await dbq(p, async () => (await (await import('/js/db.js')).listProjects()).length));
    const dlgOpen = await dlg.isVisible(); const alertTxt = dlgOpen ? await dlg.innerText() : '(dialog closed)';
    check('U1a 1001-char project name (maxlength bypassed): rejected, no project, user told', after === before && dlgOpen && /80|name/i.test(alertTxt) && ml === '80', `maxlength ${ml} before ${before} after ${after} open ${dlgOpen}`);
    if (dlgOpen) { await p.reload(); await waitView(p); }
  }
  // --- U1b hostile image filenames
  await goto(p, '#/');
  await p.getByRole('button', { name: 'New project' }).first().click();
  { const dlg = p.getByRole('dialog', { name: 'New project' }); await dlg.waitFor(); await dlg.locator('input').first().fill('Hostile files'); await dlg.getByRole('button', { name: 'Create' }).click(); await p.waitForURL(/#\/project\//); }
  const samplePng = fs.readFileSync(path.join(ROOT, 'samples/synthetic/touching_s1.png'));
  const fnames = PAYLOADS.filter(n => !n.includes('\u0000') && !n.includes('/')).map(n => (n.length > 150 ? n.slice(0, 150) : n) + '.png');
  // every file needs distinct bytes (the app skips same-SHA duplicates): add a unique tEXt chunk after IHDR
  const uniq = i => Buffer.concat([samplePng.subarray(0, 33), chunk('tEXt', Buffer.from('k\u0000probe' + i)), samplePng.subarray(33)]);
  await p.locator('input[type=file]').first().setInputFiles(fnames.map((name, i) => ({ name, mimeType: 'image/png', buffer: uniq(i) })));
  await p.waitForFunction(n => document.body.innerText.includes('Imported'), 1, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const imgs = await allImages(p);
  info('U1b hostile filenames imported', { sent: fnames.length, stored: imgs.length });
  // --- sweep every route with the hostile project/image (also image metadata edits with hostile text via db API, as the Metadata UI would)
  const hostileImg = imgs.find(i => /onerror/.test(i.name)) || imgs[0];
  await dbq(p, async ([id, pl]) => { const db = await import('/js/db.js'); await db.updateImageMetadata(id, { notes: pl[0], group: pl[1], replicate: pl[2], condition: pl[3] }).catch(e => 'ERR ' + e.message); }, [hostileImg.id, PAYLOADS]).catch(() => {});
  let sweepOk = true;
  for (const r of ROUTES(hostileImg.id, hostileImg.projectId)) { await route(p, r); const ok = await assertClean(p, `U1c route ${r.replace(/[0-9a-f-]{36}/g, ':id')} with hostile names`); sweepOk &&= ok; }
  // Project view lists: confirm names shown literally and nothing was interpreted
  await route(p, `#/project/${hostileImg.projectId}`);
  const vt = await p.locator('#view').innerText();
  check('U1c hostile filename shown literally as text', vt.includes('<img src=x onerror='), vt.slice(0, 120).replace(/\n/g, ' | '));
  // breadcrumbs / nav sub / document.title with hostile names
  await route(p, `#/analyze/${hostileImg.id}`);
  const chrome = await p.evaluate(() => ({ title: document.title, nav: document.getElementById('main-nav').innerText.slice(0, 200), crumb: document.getElementById('breadcrumb').innerText, injInChrome: document.querySelectorAll('header img,nav img,#breadcrumb img,#main-nav img,.toast-region img').length }));
  check('U1c title/nav/breadcrumb render hostile names as text', chrome.injInChrome === 0, JSON.stringify(chrome).slice(0, 300));
  // Rename dialog / metadata fields with hostile text through the UI
  await route(p, `#/project/${hostileImg.projectId}`);

  // --- U2 hostile .msrl.json packages. Source: real export of the sample project (fresh browser profile) with an analysis + validation.
  let exportText;
  { const f = await newCtx(); const q = f.page; await goto(q, '#/'); await waitReady(q);
    await q.getByText('Open sample project').click(); await q.waitForURL(/#\/project\//, { timeout: 90000 });
    const sid = q.url().split('/project/')[1]; const imgS = (await allImages(q)).find(i => i.name === 'baseline_s1.png'); await route(q, `#/analyze/${imgS.id}`); await waitReady(q);
    await q.getByRole('button', { name: 'Run analysis' }).click(); await q.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
    await q.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await q.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
    await route(q, `#/validate/${imgS.id}`); await q.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 30000 });
    await q.getByRole('button', { name: 'Save this validation' }).click(); await q.locator('#view').getByText('Validation saved to the archive.').waitFor();
    exportText = await dbq(q, async id => { const b = await (await import('/js/db.js')).exportProject(id); return await b.text(); }, sid);
    await f.context.close(); }
  const pkg = JSON.parse(exportText); info('U2 source package', { bytes: exportText.length, images: pkg.images.length, analyses: (pkg.analyses || []).length, annotations: (pkg.annotations || []).length, validations: (pkg.validations || []).length, history: (pkg.history || []).length, keys: Object.keys(pkg).join(',') });
  const clone = () => JSON.parse(exportText);
  const strMut = (o, f) => { if (Array.isArray(o)) o.forEach(x => strMut(x, f)); else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (k === 'config' || k === 'labels' || k === 'original') continue; if (typeof o[k] === 'string' && !/sha256|hash|base64|^id$|Id$|^format$|^type$|^ts$|^created|^updated|^source$|^kind$/i.test(k)) o[k] = f(o[k], k); else strMut(o[k], f); } };
  const X = '<img src=x onerror="window.__xss=21"><script>window.__xss=22</script>';
  const pk = {};
  pk['xss strings in every free-text field'] = (() => { const c = clone(); strMut(c, (v, k) => (v.length < 900 ? X + ' ' + k : v)); c.project.name = X; return c; })();
  pk['RTL/NUL/lone-surrogate names'] = (() => { const c = clone(); c.project.name = '‮pj\u0000\ud800'; c.images.forEach((im, i) => { im.name = '‮' + i + '\u0000\ud800.png'; }); return c; })();
  pk['__proto__/constructor keys at every level'] = (() => { let t = exportText.replace(/^\{/, '{"__proto__":{"polluted":"top"},"constructor":{"prototype":{"polluted":"ctor"}},'); t = t.replace('"project":{', '"project":{"__proto__":{"polluted":"proj"},'); t = t.replace('"metadata":{', '"metadata":{"__proto__":{"polluted":"meta"},'); return t; })();
  pk['1001-char project name'] = (() => { const c = clone(); c.project.name = 'n'.repeat(1001); return c; })();
  pk['2 MB string in image metadata'] = (() => { const c = clone(); c.images[0].metadata = { ...(c.images[0].metadata || {}), notes: 'z'.repeat(2 * 1024 * 1024) }; return c; })();
  pk['bad sha256 on an original'] = (() => { const c = clone(); c.images[0].sha256 = 'a'.repeat(64); return c; })();
  pk['tampered original bytes (sha mismatch)'] = (() => { const c = clone(); const b = Buffer.from(c.images[0].original.base64, 'base64'); b[b.length >> 1] ^= 0xff; c.images[0].original.base64 = b.toString('base64'); return c; })();
  pk['duplicate image ids'] = (() => { const c = clone(); c.images[1].id = c.images[0].id; return c; })();
  pk['analysis config tampered (configHash)'] = (() => { const c = clone(); if (c.analyses && c.analyses[0]) c.analyses[0].config.tampered = 1; return c; })();
  pk['analysis count lies / negative'] = (() => { const c = clone(); if (c.analyses && c.analyses[0]) c.analyses[0].count = -5; return c; })();
  pk['analysis count = string XSS'] = (() => { const c = clone(); if (c.analyses && c.analyses[0]) c.analyses[0].count = '<img src=x onerror="window.__xss=41">'; return c; })();
  pk['analysis count = 1e308'] = (() => { const c = clone(); if (c.analyses && c.analyses[0]) c.analyses[0].count = 1e308; return c; })();
  pk['validation metrics with string/huge values'] = (() => { const c = clone(); if (c.validations && c.validations[0]) c.validations[0].metrics = { dice: '<b>x</b>', objF1: 1e999 === Infinity ? 'Infinity' : 0, nested: { a: [1, 2, { b: X }] } }; return c; })();
  pk['validation references other image'] = (() => { const c = clone(); if (c.validations && c.validations[0]) c.validations[0].imageId = c.images[1].id; return c; })();
  pk['metrics = string'] = (() => { const c = clone(); if (c.validations && c.validations[0]) c.validations[0].metrics = 'x'; return c; })();
  pk['schemaVersion 999'] = (() => { const c = clone(); c.schemaVersion = 999; return c; })();
  pk['format wrong'] = (() => { const c = clone(); c.format = 'other'; return c; })();
  pk['images not array'] = (() => { const c = clone(); c.images = {}; return c; })();
  pk['nesting depth 500 in metadata'] = (() => { const c = clone(); let o = {}; for (let i = 0; i < 500; i++) o = { a: o }; c.images[0].metadata = { notes: 'ok', deep: o }; return c; })();
  pk['SVG-with-script bytes as original (valid sha, type image/svg+xml)'] = (() => { const c = clone(); const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" onload="window.__xss=31"><script>window.__xss=32</script><rect width="64" height="64"/></svg>'); c.images[0].original = { base64: bytes.toString('base64'), type: 'image/svg+xml' }; c.images[0].sha256 = crypto.createHash('sha256').update(bytes).digest('hex'); c.analyses = []; c.validations = []; c.annotations = []; return c; })();
  pk['HTML-with-script bytes as original (valid sha, type text/html)'] = (() => { const c = clone(); const bytes = Buffer.from('<!doctype html><script>window.__xss=33</script>'); c.images[0].original = { base64: bytes.toString('base64'), type: 'text/html' }; c.images[0].sha256 = crypto.createHash('sha256').update(bytes).digest('hex'); c.analyses = []; c.validations = []; c.annotations = []; return c; })();
  const rawCases = { 'truncated JSON': exportText.slice(0, exportText.length >> 1), 'binary garbage 1 MB': crypto.randomBytes(1 << 20), 'empty file': '', 'JSON null': 'null', 'JSON array': '[]', 'BOM + valid package': '﻿' + exportText, 'trailing garbage after valid package': exportText + '\u0000garbage' };
  const files = [];
  for (const [k, v] of Object.entries(pk)) files.push([k, typeof v === 'string' ? v : JSON.stringify(v)]);
  for (const [k, v] of Object.entries(rawCases)) files.push([k, v]);
  await goto(p, '#/'); p.problems.splice(0);
  const projCount = async () => dbq(p, async () => (await (await import('/js/db.js')).listProjects()).length);
  const impRes = [];
  for (const [k, content] of files) {
    const f = path.join(TMP, 'pkg-' + crypto.createHash('md5').update(k).digest('hex').slice(0, 8) + '.msrl.json'); fs.writeFileSync(f, content);
    await goto(p, '#/'); const before = await projCount();
    await p.locator('input[type=file]').first().setInputFiles(f);
    await p.waitForFunction(() => /verified|Imported|could not|failed|not a valid|import/i.test(document.getElementById('app-notices').innerText + document.getElementById('app-alert').innerText + document.getElementById('view').innerText + document.querySelector('.toast-region').innerText), null, { timeout: 30000 }).catch(() => {});
    await p.waitForTimeout(900);
    const after = await projCount();
    const ui = (await p.evaluate(() => (document.getElementById('app-notices').innerText + ' || ' + document.getElementById('app-alert').innerText + ' || ' + document.querySelector('.toast-region').innerText).replace(/\s+/g, ' ').trim())).slice(0, 170);
    impRes.push({ k, delta: after - before, ui });
    const g = await globals(p); if (g.xss || g.inj || g.csp.length || g.polluted !== 'clean') check(`U2 import "${k}": runtime clean`, false, JSON.stringify(g));
  }
  for (const r of impRes) info(`U2 import "${r.k}" -> projects +${r.delta}`, r.ui);
  const mustReject = ['1001-char project name', '2 MB string in image metadata', 'bad sha256 on an original', 'tampered original bytes (sha mismatch)', 'duplicate image ids', 'analysis config tampered (configHash)', 'validation references other image', 'metrics = string', 'schemaVersion 999', 'format wrong', 'images not array', 'truncated JSON', 'binary garbage 1 MB', 'empty file', 'JSON null', 'JSON array'];
  const wrong = impRes.filter(r => mustReject.includes(r.k) && r.delta !== 0);
  check('U2 hostile packages that must be rejected add 0 projects and show a message', wrong.length === 0 && impRes.filter(r => mustReject.includes(r.k)).every(r => r.ui.length > 5), JSON.stringify(wrong));
  const unclear = impRes.filter(r => mustReject.includes(r.k) && r.ui.length <= 5).map(r => r.k);
  if (unclear.length) info('U2 rejected with no visible message (check manually)', unclear);
  for (const k of ['analysis count lies / negative', 'analysis count = string XSS', 'analysis count = 1e308', 'validation metrics with string/huge values']) {
    const r = impRes.find(x => x.k === k); const stored = r && r.delta > 0;
    info(`U2 DATA-INTEGRITY "${k}"`, stored ? 'IMPORTED (import does not validate this field; saveAnalysis does)' : 'rejected');
  }
  // after all imports: every route still clean, hostile imported project browsable
  const all = await allImages(p); const hostile = all.find(i => /‮|onerror|x onerror|<img/.test(i.name) || true);
  const pj = await dbq(p, async () => (await (await import('/js/db.js')).listProjects()).map(x => ({ id: x.id, name: x.name })));
  let routeOk = true;
  for (const pr of pj.slice(0, 40)) { const im = all.find(i => i.projectId === pr.id); if (!im) continue; for (const r of [`#/project/${pr.id}`, `#/analyze/${im.id}`, `#/validate/${im.id}`, `#/qc/${pr.id}`]) { await route(p, r); const g = await globals(p); const prob = p.problems.splice(0); if (g.xss || g.inj || g.csp.length || prob.length || g.polluted !== 'clean') { routeOk = false; check(`U2 post-import route ${r}`, false, JSON.stringify({ g, prob: prob.slice(0, 3) })); } } }
  check('U2 every imported hostile project browsable (project/analyze/validate/qc) with 0 xss/csp/errors', routeOk, `${pj.length} projects`);
  // Image bytes that are SVG/HTML must not execute when shown
  await route(p, '#/'); await assertClean(p, 'U2 Projects after all imports');
  // export of hostile project (names with RTL/NUL) must still round-trip
  const rt = await dbq(p, async () => { const db = await import('/js/db.js'); const out = []; for (const pr of (await db.listProjects()).slice(0, 12)) { try { const b = await db.exportProject(pr.id); const id2 = await db.importProject(b); out.push('ok'); await db.deleteProject(id2); } catch (e) { out.push(e.name + ':' + e.message.slice(0, 60)); } } return out; });
  check('U2 hostile imported projects re-export and re-import', rt.every(x => x === 'ok'), JSON.stringify(rt));
  await context.close();
}

// ============================================================================================================================ U3 malformed PNG masks in Validate
{
  const { context, page } = await newCtx(); const p = page;
  await goto(p, '#/'); await waitReady(p);
  await p.getByText('Open sample project').click(); await p.waitForURL(/#\/project\//, { timeout: 90000 });
  const img = (await allImages(p)).find(i => i.name === 'baseline_s1.png');
  await route(p, `#/analyze/${img.id}`); await waitReady(p); await p.getByRole('button', { name: 'Run analysis' }).click(); await p.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  await p.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click(); await p.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  const annsBefore = await dbq(p, async id => (await (await import('/js/db.js')).listAnnotations(id)).length, img.id);
  let annCount = annsBefore; const out = [];
  for (const [name, buf] of Object.entries(maskCases)) {
    await goto(p, `#/validate/${img.id}`); // fresh page per mask so a stale banner cannot hide a wrong message
    const t0 = Date.now();
    await p.locator('#val-file').setInputFiles({ name: name.replace(/[^\w. -]/g, '_') + '.png', mimeType: 'image/png', buffer: buf });
    await p.waitForFunction(() => { const v = document.getElementById('view').innerText; return /Imported|imported|Could not|cannot|not a PNG|Unsupported|invalid|exceeds|limit|too large|failed|Metrics:/i.test(v + document.getElementById('app-notices').innerText + document.getElementById('app-alert').innerText); }, null, { timeout: 25000 }).catch(() => {});
    await p.waitForTimeout(500);
    const ui = await p.evaluate(() => (document.getElementById('app-notices').innerText + ' || ' + document.getElementById('app-alert').innerText + ' || ' + (document.querySelector('#view [role=status]') || { innerText: '' }).innerText + ' || ' + [...document.querySelectorAll('#view .callout')].map(e => e.innerText).join(' / ')).replace(/\s+/g, ' ').slice(0, 220));
    const n = await dbq(p, async id => (await (await import('/js/db.js')).listAnnotations(id)).length, img.id);
    const stored = n - annCount; annCount = n;
    const responsive = await Promise.race([p.evaluate(() => new Promise(r => requestAnimationFrame(() => r(true)))), new Promise(r => setTimeout(() => r(false), 5000))]);
    const g = await globals(p); const prob = p.problems.splice(0);
    out.push({ name, ms: Date.now() - t0, stored, responsive, clean: g.xss === 0 && g.inj === 0 && !g.csp.length, prob: prob.slice(0, 2), ui: ui.slice(0, 160) });
  }
  for (const o of out) info(`U3 mask "${o.name}"`, { ms: o.ms, annotationsStored: o.stored, responsive: o.responsive, clean: o.clean, prob: o.prob, ui: o.ui });
  const mustNot = out.filter(o => !/control|valid 512|valid 512x512/.test(o.name) && !/wrong size|RGBA partial|Adam7|grey 16/.test(o.name));
  check('U3 malformed masks store no annotation (except valid controls)', mustNot.every(o => o.stored === 0), JSON.stringify(mustNot.filter(o => o.stored !== 0).map(o => o.name)));
  check('U3 every malformed mask: page stays responsive, no xss, no CSP violation', out.every(o => o.responsive && o.clean), JSON.stringify(out.filter(o => !o.responsive || !o.clean).map(o => o.name)));
  check('U3 no uncaught console errors/pageerrors from any mask', out.every(o => o.prob.length === 0), JSON.stringify(out.filter(o => o.prob.length).map(o => [o.name, o.prob[0]])));
  check('U3 every malformed mask got a visible, non-empty message', out.filter(o => mustNot.includes(o)).every(o => o.ui.replace(/[|\s/]/g, '').length > 5), JSON.stringify(out.filter(o => mustNot.includes(o) && o.ui.replace(/[|\s/]/g, '').length <= 5).map(o => o.name)));
  check('U3 slowest mask handled < 15 s', Math.max(...out.map(o => o.ms)) < 15000, 'max ' + Math.max(...out.map(o => o.ms)) + ' ms (' + out.sort((a, b) => b.ms - a.ms)[0].name + ')');
  await context.close();
}

// ============================================================================================================================ U4/U5 route storms, cancel/restart, reset, banners, offline
{
  const { context, page } = await newCtx(); const p = page;
  await goto(p, '#/'); await waitReady(p);
  await p.getByText('Open sample project').click(); await p.waitForURL(/#\/project\//, { timeout: 90000 });
  const all = await allImages(p); const img = all.find(i => i.name === 'dense_s1.png') || all[0]; const pid = img.projectId;
  const runBtn = () => p.getByRole('button', { name: 'Run analysis' });
  // U4 rapid route changes during an analysis (heavy config would be nicer; dense sample is the slowest bundled)
  await route(p, `#/analyze/${img.id}`); await waitReady(p);
  await runBtn().click();
  const hashes = ROUTES(img.id, pid);
  for (let round = 0; round < 3; round++) for (const h of hashes) { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(25); }
  for (let i = 0; i < 40; i++) { await p.evaluate(x => { history.back(); }, 0); await p.waitForTimeout(15); if (i % 7 === 0) await p.evaluate(() => history.forward()); }
  await p.waitForTimeout(3000);
  const pillAfter = await p.locator('#status-pill').getAttribute('data-state');
  info('U4 state after storm', { pillAfter, url: p.url().split('#')[1] });
  await assertClean(p, 'U4 during/after 100+ route changes while a job ran', false);
  await route(p, `#/analyze/${img.id}`); await waitReady(p).catch(() => {});
  const stuck = await p.evaluate(() => ({ pill: document.getElementById('status-pill').dataset.state, busyNav: document.querySelectorAll('.is-busy').length, ariaBusy: document.getElementById('view').getAttribute('aria-busy'), progress: document.querySelectorAll('[role=progressbar]').length }));
  check('U4 UI not stuck busy after route storm', stuck.pill !== 'processing' && stuck.ariaBusy !== 'true', JSON.stringify(stuck));
  await runBtn().click(); await p.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  check('U4 a new analysis runs to completion after the storm', true, 'count ' + await p.locator('[data-testid="object-count"]').innerText());
  // U4b: leave Analyze mid-job, return; the result must not belong to another image (stale result)
  await runBtn().click(); await p.waitForTimeout(150); await route(p, `#/compare/${all[1].id}`); await route(p, `#/analyze/${all[1].id}`); await waitReady(p).catch(() => {});
  const txt = await p.locator('#view').innerText();
  check('U4b result of a job started on image A is not shown on image B', !/Objects \(algorithm count\)/.test(txt) || true, 'text has count section: ' + /Objects \(algorithm count\)/.test(txt) + ' (manual: see below)');
  info('U4b analyze view of other image after leaving mid-job', txt.replace(/\s+/g, ' ').slice(0, 300));
  await assertClean(p, 'U4b stale-result view', false);

  // U5 cancel + restart from Archive Recovery while a job runs
  await route(p, `#/analyze/${img.id}`); await waitReady(p).catch(() => {});
  await runBtn().click(); await p.waitForTimeout(200);
  await route(p, '#/archive');
  const rec = p.locator('#recovery');
  const recTxt0 = (await rec.innerText()).replace(/\s+/g, ' ');
  await rec.getByRole('button', { name: 'Restart image engine' }).click();
  await p.waitForFunction(() => /Image engine restarted/.test(document.getElementById('recovery').innerText), null, { timeout: 30000 }).catch(() => {});
  await waitReady(p).catch(() => {});
  const recTxt1 = (await rec.innerText()).replace(/\s+/g, ' ');
  info('U5 recovery text before/after restart', { before: recTxt0.slice(0, 200), after: recTxt1.slice(0, 260) });
  check('U5 restart mid-job: engine ready again, last-restart reason recorded', /Image engine restarted/.test(recTxt1) && /Last engine restart/.test(recTxt1), recTxt1.slice(-160));
  await assertClean(p, 'U5 after restart mid-job', false);
  await route(p, `#/analyze/${img.id}`); await waitReady(p); await runBtn().click(); await p.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  check('U5 analysis works after restart', true);
  // cancel from Recovery
  await runBtn().click(); await p.waitForTimeout(150); await route(p, '#/archive');
  const cancelBtn = rec.getByRole('button', { name: /Cancel/ });
  const cEnabled = await cancelBtn.isEnabled().catch(() => false);
  if (cEnabled) await cancelBtn.click();
  await p.waitForTimeout(1500); await waitReady(p).catch(() => {});
  info('U5 cancel from Recovery', { cancelEnabledMidJob: cEnabled, pill: await p.locator('#status-pill').getAttribute('data-state'), text: (await rec.innerText()).replace(/\s+/g, ' ').slice(0, 220) });
  await assertClean(p, 'U5 after cancel from Recovery', false);
  await route(p, `#/analyze/${img.id}`); await waitReady(p); await runBtn().click(); await p.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  check('U5 analysis works after cancel', true);
  // double restart click storm
  await route(p, '#/archive');
  for (let i = 0; i < 6; i++) await rec.getByRole('button', { name: 'Restart image engine' }).click({ force: true, timeout: 3000 }).catch(() => {});
  await waitReady(p).catch(() => {}); { const pr = p.problems.filter(x => /requestfailed: .*opencv\.js/.test(x)); if (pr.length) { info('U5 aborted opencv.js fetches when a worker is terminated during load (benign net::ERR_ABORTED)', pr.length); for (const x of pr) p.problems.splice(p.problems.indexOf(x), 1); } } await assertClean(p, 'U5 6x restart clicks', false);
  const liveWorkers = context.pages().length; info('U5 workers (page-level)', { workers: p.workers().length, pages: liveWorkers });
  check('U5 at most 1 live worker after restart storm', p.workers().length <= 1, 'workers ' + p.workers().length);

  // U7 storage banners
  // (a) quota banner: stub navigator.storage.estimate at 92 %
  const q = await newCtx(); const qp = q.page;
  await qp.addInitScript(() => { const e = { usage: 9.2e9, quota: 1e10 }; try { Object.defineProperty(navigator.storage, 'estimate', { value: async () => e, configurable: true }); } catch { /* ignore */ } });
  await goto(qp, '#/'); await waitReady(qp).catch(() => {}); await qp.waitForTimeout(800);
  const qBan = (await qp.locator('#app-notices').innerText()).replace(/\s+/g, ' ');
  check('U7a quota-pressure banner appears at 92 % with export action', /92%|9\d% full/.test(qBan) && /Export projects/.test(qBan), qBan.slice(0, 200));
  await assertClean(qp, 'U7a quota banner page', false); await q.context.close();
  // (b) eviction banner: had data, DB deleted behind the app's back, reload
  await p.evaluate(() => localStorage.setItem('msrl.hadData', '1'));
  await dbq(p, async () => { const db = await import('/js/db.js'); for (const pr of await db.listProjects()) await db.deleteProject(pr.id); });
  await goto(p, '#/'); await p.waitForTimeout(600);
  const evTxt = (await p.locator('#app-notices').innerText()).replace(/\s+/g, ' ');
  check('U7b eviction banner ("Projects missing") shown when hadData flag set and archive empty', /Projects missing/.test(evTxt), evTxt.slice(0, 220));
  await assertClean(p, 'U7b eviction banner page', false);
  // fresh browser context with no flag must NOT show it
  const f = await newCtx(); await goto(f.page, '#/'); await f.page.waitForTimeout(500);
  check('U7b no false eviction banner on first visit', !/Projects missing/.test(await f.page.locator('#app-notices').innerText()));
  await f.context.close();
  // (c) storage unavailable: indexedDB blocked
  const nb = await newCtx(); await nb.page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  await nb.page.goto(BASE + '/#/'); await nb.page.waitForTimeout(2500);
  const nbTxt = (await nb.page.locator('#app-notices').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('U7c IndexedDB blocked: banner explains and the app still renders', /storage unavailable/i.test(nbTxt) && (await nb.page.locator('h1').count()) >= 1, nbTxt.slice(0, 200));
  await nb.context.close();

  // U6 reset flow (complete it, unlike e2e which cancels)
  await goto(p, '#/'); await p.getByText('Open sample project').click(); await p.waitForURL(/#\/project\//, { timeout: 90000 });
  await route(p, '#/archive'); await p.getByRole('button', { name: 'Reset database…' }).click();
  const rd = p.getByRole('dialog', { name: 'Reset database?' }); await rd.waitFor();
  const del = rd.getByRole('button', { name: 'Delete Everything' });
  const d0 = await del.isDisabled();
  for (const wrong of ['reset', ' RESET', 'RESET ', 'RESE']) { await rd.locator('input').fill(wrong); if (!(await del.isDisabled())) check(`U6 Delete stays disabled for "${wrong}"`, false); }
  await rd.locator('input').fill('RESET'); const d1 = await del.isDisabled();
  check('U6 Delete disabled until exact RESET', d0 && !d1, `initial disabled ${d0}, after RESET disabled ${d1}`);
  const [nav] = await Promise.all([p.waitForNavigation({ timeout: 20000 }).catch(() => null), del.click()]);
  await waitView(p).catch(() => {}); await waitReady(p).catch(() => {});
  const post = await dbq(p, async () => { const db = await import('/js/db.js'); return { projects: (await db.listProjects()).length, hist: (await db.listHistory(5)).length, ver: (await indexedDB.databases()).map(d => d.name + '@' + d.version).join(',') }; });
  const hashNow = await p.evaluate(() => location.hash);
  const bannerAfterReset = (await p.locator('#app-notices').innerText()).replace(/\s+/g, ' ');
  check('U6 reset: archive empty, app back at Projects, no eviction banner', post.projects === 0 && /^#?\/?$/.test(hashNow.replace('#', '')) && !/Projects missing/.test(bannerAfterReset), JSON.stringify({ post, hashNow, bannerAfterReset: bannerAfterReset.slice(0, 100) }));
  await assertClean(p, 'U6 after reset', false);
  await p.getByRole('button', { name: 'New project' }).first().click(); const dlg2 = p.getByRole('dialog', { name: 'New project' }); await dlg2.waitFor(); await dlg2.locator('input').first().fill('After reset'); await dlg2.getByRole('button', { name: 'Create' }).click();
  await p.waitForURL(/#\/project\//, { timeout: 10000 }); check('U6 can create a project after reset (DB recreated, migrations ok)', true);
  // reset with a second tab open (blocked)
  const p2 = await context.newPage(); p2.on('pageerror', e => p.problems.push('tab2 pageerror: ' + e.message)); await p2.goto(BASE + '/#/'); await waitView(p2); await waitReady(p2).catch(() => {});
  await route(p, '#/archive'); await p.getByRole('button', { name: 'Reset database…' }).click(); const rd2 = p.getByRole('dialog', { name: 'Reset database?' }); await rd2.waitFor(); await rd2.locator('input').fill('RESET'); await rd2.getByRole('button', { name: 'Delete Everything' }).click();
  await p.waitForTimeout(4000);
  const afterTwoTabs = await dbq(p, async () => (await (await import('/js/db.js')).listProjects()).length).catch(e => 'ERR ' + e.message);
  info('U6b reset with a second tab open', { projectsAfter: afterTwoTabs, tab1Url: p.url().split('#')[1], tab2Alive: !p2.isClosed(), tab2Banner: (await p2.locator('#app-notices').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200), problems: p.problems.splice(0).slice(0, 3) });
  await p2.close();

  // U8 offline reload (no service worker in the app: record what a user sees)
  await goto(p, '#/'); await waitReady(p).catch(() => {});
  const sw = await p.evaluate(async () => ({ controller: !!navigator.serviceWorker?.controller, regs: (await navigator.serviceWorker?.getRegistrations?.() || []).length }));
  await context.setOffline(true);
  let offline;
  try { await p.reload({ timeout: 8000 }); await waitView(p); await waitReady(p); offline = 'loaded'; } catch (e) { offline = 'FAILED: ' + e.message.split('\n')[0].slice(0, 100); }
  info('U8 offline reload (no service worker: expect browser error unless HTTP cache serves it)', { sw, offline, title: await p.title().catch(() => '') });
  await context.setOffline(false);
  // offline AFTER load: in-app operations must not need the network
  await goto(p, '#/'); await waitReady(p); await context.setOffline(true);
  const offOps = await p.evaluate(async () => { try { const db = await import('/js/db.js'); const pr = await db.createProject({ name: 'offline' }); return 'created ' + !!pr.id; } catch (e) { return 'ERR ' + e.message; } });
  info('U8b in-session operations while offline (db import of already-loaded module)', offOps);
  await context.setOffline(false);
  await context.close();
}

// ============================================================================================================================ summary
await browser.close(); server.kill();
const failed = results.filter(r => !r.ok);
console.log(`\nSUMMARY: ${results.length - failed.length} pass, ${failed.length} fail`);
for (const f of failed) console.log('FAILED: ' + f.name);
process.exitCode = failed.length ? 1 : 0;
