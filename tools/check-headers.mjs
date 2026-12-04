#!/usr/bin/env node
// tools/check-headers.mjs — asserts the HTTP headers produced by netlify.toml (owner: Harbor).
//
// Usage:  node tools/check-headers.mjs                 local: starts tools/serve.mjs on a free port and checks it
//         node tools/check-headers.mjs --fixture       also runs every check against a temporary stand-in site (with a
//                                                      stand-in opencv.wasm, so the application/wasm rule is exercised)
//         node tools/check-headers.mjs --base <origin> live: the same assertions against a running site, e.g. a Netlify
//                                                      deploy preview or the production URL. GET/HEAD only, read-only.
// Output: PASS / WARN / FAIL lines; exit code = number of FAILs (0 = all good). WARN never fails the run.
//
// D1 (SINGLE_FILE OpenCV.js, docs/decision-log.md): vendor/opencv-4.12.0/opencv.wasm must be ABSENT, must not be referenced by
// runtime code, and must answer 404. The earlier WARN ("not present yet") was replaced by this assertion.
// Also audits every file in the repository for overlapping header rules (local config, both modes).
//
// Expected values follow netlify.toml and docs/decision-log.md D2 (strict page CSP, worker-scoped 'unsafe-eval').
// Scope [R]: local mode verifies the EMULATION (tools/serve.mjs). --base verifies a deployed site; compare its output
// with docs/17 section "Post-deploy verification". Netlify-specific behaviour not documented in a fetched source is [U].
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHeaderRules, headersFor } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const config = path.join(repo, 'netlify.toml');
const argv = process.argv.slice(2);
const withFixture = argv.includes('--fixture');
const baseIdx = argv.indexOf('--base');
const EXTERNAL = baseIdx >= 0 ? String(argv[baseIdx + 1] ?? '').replace(/\/+$/, '') : null;
if (baseIdx >= 0 && !/^https?:\/\/[^/]+$/.test(EXTERNAL ?? '')) {
  console.error('usage: --base <origin>, e.g. --base https://example.netlify.app (origin only, no path)');
  process.exit(2);
}

// Page CSP (N3: no blob: in img-src, the app draws on canvas and downloads via <a href=blob:>, which img-src does not govern).
const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
// Worker CSP (N1 + N6): exact match. Measured by Forge and Probe (tests/adversarial/probe-worker-csp.mjs) and by worker.browser.
const WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'";
// Vendored OpenCV.js (D19): the version is in the path; the pin is the SHA256 file next to the file.
const VENDOR_DIR = 'vendor/opencv-4.12.0';
// Directives compared as a set: Netlify serves "public,max-age=0,must-revalidate" (no spaces) — same meaning (live check, row 145).
const REVALIDATE = /^public,\s*max-age=0,\s*must-revalidate$/i;
const IMMUTABLE = /^public,\s*max-age=31536000,\s*immutable$/i;

let fails = 0, warns = 0, passes = 0;
const pass = m => { passes++; console.log(`PASS  ${m}`); };
const fail = m => { fails++; console.log(`FAIL  ${m}`); };
const warn = m => { warns++; console.log(`WARN  ${m}`); };
const short = v => (v == null ? '<absent>' : v.length > 90 ? v.slice(0, 90) + '...' : v);

/** Common security headers expected on every 200 response. */
const SECURITY = [
  ['x-content-type-options', v => v === 'nosniff'],
  ['referrer-policy', v => v === 'no-referrer'],
  ['permissions-policy', v => v === 'camera=(), microphone=(), geolocation=()'],
];
const noEval = v => !/unsafe-eval/.test(v ?? '');

/**
 * [urlPath, fileInRepo or null, expected status, [[header, predicate, label], ...], options]
 * A file that is missing from the site is a FAIL. liveOptional: on a live site a non-matching status is a WARN [U].
 */
const CHECKS = [
  ['/', 'index.html', 200, [
    ...SECURITY,
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /^text\/html/.test(v)],
    ['content-security-policy', v => v === PAGE_CSP, 'exact page CSP'],
    ['content-security-policy', noEval, "page CSP has no 'unsafe-eval' / 'wasm-unsafe-eval'"],
  ]],
  ['/index.html', 'index.html', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-security-policy', v => v === PAGE_CSP, 'exact page CSP'],
  ], { liveOptional: true }],
  ['/vendor/opencv-4.12.0/opencv.js', 'vendor/opencv-4.12.0/opencv.js', 200, [
    ...SECURITY,
    ['cache-control', v => IMMUTABLE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', v => v == null, 'no CSP on vendor file (worker CSP governs importScripts)'],
  ]],
  ['/workers/vision.worker.js', 'workers/vision.worker.js', 200, [
    ...SECURITY,
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', v => v === WORKER_CSP, 'exact worker CSP (N1/N6, D2)'],
  ]],
  ['/js/app.js', 'js/app.js', 200, [
    ...SECURITY,
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', noEval, "no 'unsafe-eval' outside /workers/"],
  ]],
  // Nested file: loaded by the worker through importScripts('../js/vision/pipeline.js'). Verifies that the /js/* rule
  // reaches sub-folders on the live site too (see the Caveat in netlify.toml).
  ['/js/vision/pipeline.js', 'js/vision/pipeline.js', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', noEval, "no 'unsafe-eval' outside /workers/"],
  ]],
  ['/css/app.css', 'css/app.css', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /^text\/css/.test(v)],
  ]],
  ['/samples/MANIFEST.json', 'samples/MANIFEST.json', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /json/.test(v)],
  ]],
  ['/samples/synthetic/baseline_s1.png', 'samples/synthetic/baseline_s1.png', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => v === 'image/png'],
  ]],
  ['/tools/serve.mjs', 'tools/serve.mjs', 200, [
    ['content-type', v => /javascript/.test(v)],
  ]],
  ['/this-path-does-not-exist-check-headers.js', null, 404, []],
];
const WASM_PATH = '/vendor/opencv-4.12.0/opencv.wasm';
const WASM_FILE = 'vendor/opencv-4.12.0/opencv.wasm';
const WASM_HEADERS = [
  ['content-type', v => v === 'application/wasm'],
  ['cache-control', v => IMMUTABLE.test(v)],
];

function startServer(root) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(here, 'serve.mjs'), '--port', '0', '--root', root, '--config', config, '--quiet'],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const stderr = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error(`serve.mjs did not start: ${out}`)); }, 10000);
    child.stdout.on('data', d => {
      out += d;
      const m = out.match(/at (http:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve({ child, base: m[1].replace(/\/$/, ''), stderr }); }
    });
    child.stderr.on('data', d => stderr.push(String(d).trim()));
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`serve.mjs exited (${code}): ${stderr.join(' ')}`)); });
  });
}

/** N5 (D19): the bytes served at the versioned path must hash to the pin in <root>/VENDOR_DIR/SHA256. */
async function checkVendorHash(base, root) {
  const pinFile = path.join(root, VENDOR_DIR, 'SHA256');
  if (!fs.existsSync(pinFile)) { fail(`${VENDOR_DIR}/SHA256 is missing: no pin to check against`); return; }
  const pin = fs.readFileSync(pinFile, 'utf8').trim().split(/\s+/)[0].toLowerCase();
  const r = await fetch(`${base}/${VENDOR_DIR}/opencv.js`);
  const body = Buffer.from(await r.arrayBuffer());
  if (r.status !== 200) { fail(`/${VENDOR_DIR}/opencv.js status ${r.status}: cannot hash`); return; }
  const got = crypto.createHash('sha256').update(body).digest('hex');
  (got === pin ? pass : fail)(`/${VENDOR_DIR}/opencv.js sha256 ${got.slice(0, 16)}... ${got === pin ? 'equals' : 'DIFFERS from'} ${VENDOR_DIR}/SHA256 (${pin.slice(0, 16)}...)`);
}

/** Expected: opencv.wasm absent (D1) and 404. Fixture: stand-in present, so the wasm rules are asserted. */
async function checkWasm(base, root, expectWasm) {
  const present = fs.existsSync(path.join(root, WASM_FILE));
  if (!expectWasm) {
    if (present) fail(`${WASM_FILE} is present, but D1 (SINGLE_FILE build) says there is no .wasm file: record a decision and update this check`);
    else pass(`${WASM_FILE} absent (D1: SINGLE_FILE build, Wasm embedded in opencv.js)`);
    const r = await fetch(base + WASM_PATH);
    await r.arrayBuffer();
    (r.status === 404 ? pass : fail)(`${WASM_PATH} status ${r.status} (expected 404: nothing to serve)`);
    return;
  }
  const r = await fetch(base + WASM_PATH);
  await r.arrayBuffer();
  if (r.status !== 200) { fail(`${WASM_PATH} status ${r.status} (expected 200 for the fixture stand-in)`); return; }
  pass(`${WASM_PATH} status 200 (fixture stand-in)`);
  for (const [h, ok] of WASM_HEADERS) {
    const v = r.headers.get(h);
    (ok(v) ? pass : fail)(`${WASM_PATH} ${h}: ${short(v)}`);
  }
}

/** Live only: opencv.js should be sent compressed. Netlify's CDN does this [U]; the local emulator does not compress. */
async function checkCompression(base) {
  try {
    const r = await fetch(base + '/vendor/opencv-4.12.0/opencv.js', { headers: { 'accept-encoding': 'br, gzip' } });
    await r.arrayBuffer();
    const enc = r.headers.get('content-encoding');
    (enc && /^(br|gzip)$/.test(enc) ? pass : warn)(`/vendor/opencv-4.12.0/opencv.js content-encoding: ${enc ?? '<absent>'} (expected br or gzip for a 10.9 MB file)`);
  } catch (e) {
    warn(`compression probe failed: ${e.message}`);
  }
}

async function runChecks(label, root, { expectWasm }) {
  console.log(`\n== ${label} ==`);
  const started = EXTERNAL ? null : await startServer(root);
  const base = EXTERNAL ?? started.base;
  console.log(EXTERNAL ? `target: ${base} (live site, GET/HEAD only)` : `serve.mjs listening at ${base}/ (root ${root})`);
  try {
    for (const [urlPath, file, status, expects, opts = {}] of CHECKS) {
      if (file && !fs.existsSync(path.join(root, file))) { fail(`${urlPath}: ${file} is missing from the site`); continue; }
      const r = await fetch(base + urlPath);
      await r.arrayBuffer();
      if (r.status === status) pass(`${urlPath} status ${r.status}`);
      else if (EXTERNAL && opts.liveOptional) { warn(`${urlPath} status ${r.status} (expected ${status}; a live redirect of /index.html is [U])`); continue; }
      else { fail(`${urlPath} status ${r.status} (expected ${status})`); continue; }
      for (const [h, ok, desc] of expects) {
        const v = r.headers.get(h);
        (ok(v) ? pass : fail)(`${urlPath} ${h}: ${short(v)}${desc ? `  [${desc}]` : ''}`);
      }
    }
    await checkVendorHash(base, root);
    await checkWasm(base, root, expectWasm);
    // HEAD must carry the same headers without a body.
    const h = await fetch(base + '/vendor/opencv-4.12.0/opencv.js', { method: 'HEAD' });
    (h.status === 200 && IMMUTABLE.test(h.headers.get('cache-control') ?? '') ? pass : fail)(
      `HEAD /vendor/opencv-4.12.0/opencv.js ${h.status} cache-control: ${short(h.headers.get('cache-control'))}`);
    // Path traversal must not escape the site root. Raw request: fetch() would normalise the path.
    const raw = '/..%2f..%2f..%2f..%2fetc%2fpasswd';
    const mod = base.startsWith('https:') ? https : http;
    const tStatus = await new Promise((res, rej) => mod.get(base + raw, r => { r.resume(); res(r.statusCode); }).on('error', rej));
    if (EXTERNAL) (tStatus !== 200 ? pass : fail)(`path traversal ${raw} -> ${tStatus} (live: must not be 200)`);
    else (tStatus === 403 ? pass : fail)(`path traversal ${raw} -> ${tStatus} (expected 403)`);
    if (EXTERNAL) await checkCompression(base);
  } finally {
    started?.child.kill();
  }
  if (started) for (const line of started.stderr.filter(Boolean)) fail(`server stderr: ${line}`);
}

/** Every file in the repo -> URL path -> no header may be set by two different matching rules. */
function auditOverlaps() {
  console.log('\n== Overlap audit (every repo file, emulator matcher) ==');
  const rules = parseHeaderRules(fs.readFileSync(config, 'utf8'));
  const skip = new Set(['.git', 'node_modules']);
  const paths = ['/'];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) paths.push('/' + path.relative(repo, p).split(path.sep).join('/'));
    }
  };
  walk(repo);
  // Planned files (docs/architecture.md) that may not exist yet, plus a future split Wasm build.
  paths.push('/index.html', '/js/app.js', '/js/vision/pipeline.js', '/css/app.css', '/workers/vision.worker.js',
    '/vendor/opencv-4.12.0/opencv.wasm', '/samples/synthetic/a.png');
  let overlapCount = 0, noSecurity = 0;
  for (const p of new Set(paths)) {
    const { overlaps, headers } = headersFor(rules, p);
    for (const o of overlaps) { overlapCount++; fail(`overlap at ${p}: ${o}`); }
    if (headers['x-content-type-options'] !== 'nosniff') { noSecurity++; fail(`no nosniff at ${p}`); }
  }
  console.log(`rules: ${rules.length}; paths audited: ${new Set(paths).size}`);
  if (!overlapCount) pass('no header is set by two rules for any audited path');
  if (!noSecurity) pass('every audited path gets the "/*" security headers');
  // Self-test of the detector: a deliberately overlapping config must be flagged.
  const bad = parseHeaderRules('[[headers]]\n for = "/*"\n [headers.values]\n Cache-Control = "max-age=0"\n' +
    '[[headers]]\n for = "/vendor/*"\n [headers.values]\n Cache-Control = "max-age=31536000, immutable"\n');
  const o = headersFor(bad, '/vendor/opencv-4.12.0/opencv.js').overlaps;
  (o.length === 1 ? pass : fail)(`overlap detector flags a deliberately bad config: ${o.join('; ') || 'none'}`);
}

/** Runtime sources must not reference the .wasm file (D1). Documentation may mention it; the app must not. */
function checkNoWasmReference() {
  console.log('\n== D1 reference audit (runtime sources) ==');
  const files = ['index.html'];
  const walk = d => {
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const p = path.posix.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) files.push(p);
    }
  };
  for (const d of ['js', 'workers', 'css']) walk(d);
  const hits = files.filter(f => /opencv\.wasm/.test(fs.readFileSync(path.join(repo, f), 'utf8')));
  (hits.length === 0 ? pass : fail)(`runtime sources (index.html, js/, workers/, css/) never reference opencv.wasm${hits.length ? `: ${hits.join(', ')}` : ''}`);
}

function makeFixture() {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-headers-'));
  const put = (p, s) => { fs.mkdirSync(path.dirname(path.join(site, p)), { recursive: true }); fs.writeFileSync(path.join(site, p), s); };
  put('index.html', '<!doctype html><title>fixture</title>');
  put('js/app.js', 'export const x = 1;\n');
  put('js/vision/pipeline.js', 'export const p = 1;\n');
  put('css/app.css', 'body{}\n');
  put('workers/vision.worker.js', 'self.onmessage = () => {};\n');
  const standIn = '/* stand-in, not OpenCV */\n';
  put('vendor/opencv-4.12.0/opencv.js', standIn);
  put('vendor/opencv-4.12.0/SHA256', crypto.createHash('sha256').update(standIn).digest('hex') + '  opencv.js\n');
  put('vendor/opencv-4.12.0/opencv.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  put('samples/MANIFEST.json', '{"images":[]}\n');
  put('samples/synthetic/baseline_s1.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  put('tools/serve.mjs', 'export {};\n');
  return site;
}

console.log(`check-headers: node ${process.version}, config ${config}${EXTERNAL ? `, live target ${EXTERNAL}` : ''}`);
auditOverlaps();
checkNoWasmReference();
if (EXTERNAL) {
  await runChecks('Live site (read-only)', repo, { expectWasm: false });
} else {
  await runChecks('Repository site (serve.mjs emulation)', repo, { expectWasm: false });
  if (withFixture) {
    const site = makeFixture();
    try { await runChecks('Fixture site (stand-in files incl. a .wasm, same netlify.toml)', site, { expectWasm: true }); }
    finally { fs.rmSync(site, { recursive: true, force: true }); }
  }
}
console.log(`\n== ${passes} PASS, ${warns} WARN, ${fails} FAIL ==`);
process.exitCode = Math.min(fails, 255);
