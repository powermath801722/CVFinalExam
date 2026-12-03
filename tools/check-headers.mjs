#!/usr/bin/env node
// tools/check-headers.mjs — asserts the HTTP headers produced by netlify.toml (owner: Harbor).
// Starts tools/serve.mjs as a child process on a free port, fetches key paths and checks the headers.
//
// Usage:  node tools/check-headers.mjs              repo site (missing app files -> WARN, skipped)
//         node tools/check-headers.mjs --fixture    ALSO run every check against a temporary stand-in site
//                                                   (same netlify.toml) so no check is skipped
// Output: PASS / WARN / FAIL lines; exit code = number of FAILs (0 = all good).
// Also audits every file in the repository for overlapping header rules (same header set by two matching rules).
//
// Expected values follow netlify.toml and docs/decision-log.md D2 (strict page CSP, worker-scoped 'unsafe-eval').
// Scope [R]: verifies the LOCAL EMULATION. The deployed site must be checked separately (docs/17 checklist).
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHeaderRules, headersFor } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const config = path.join(repo, 'netlify.toml');
const withFixture = process.argv.includes('--fixture');

const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; worker-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const REVALIDATE = /^public, max-age=0, must-revalidate$/;
const IMMUTABLE = /^public, max-age=31536000, immutable$/;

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
const hasWorkerEval = v => /'wasm-unsafe-eval'/.test(v) && /'unsafe-eval'/.test(v) && /script-src 'self'/.test(v);
const noEval = v => !/unsafe-eval/.test(v ?? '');

/** [urlPath, fileOnDisk (relative) or null, expected status, [[header, predicate, label], ...]] */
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
  ]],
  ['/vendor/opencv/opencv.js', 'vendor/opencv/opencv.js', 200, [
    ...SECURITY,
    ['cache-control', v => IMMUTABLE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', v => v == null, 'no CSP on vendor file (worker CSP governs importScripts)'],
  ]],
  ['/workers/vision.worker.js', 'workers/vision.worker.js', 200, [
    ...SECURITY,
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', hasWorkerEval, "worker CSP: script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' (D2)"],
  ]],
  ['/js/app.js', 'js/app.js', 200, [
    ...SECURITY,
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /javascript/.test(v)],
    ['content-security-policy', noEval, "no 'unsafe-eval' outside /workers/"],
  ]],
  ['/css/app.css', 'css/app.css', 200, [
    ['cache-control', v => REVALIDATE.test(v)],
    ['content-type', v => /^text\/css/.test(v)],
  ]],
  ['/vendor/opencv/opencv.wasm', 'vendor/opencv/opencv.wasm', 200, [
    ['content-type', v => v === 'application/wasm'],
    ['cache-control', v => IMMUTABLE.test(v)],
  ]],
  ['/this-path-does-not-exist-check-headers.js', null, 404, []],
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

async function runChecks(label, root) {
  console.log(`\n== ${label}: ${root} ==`);
  const { child, base, stderr } = await startServer(root);
  console.log(`serve.mjs listening at ${base}/`);
  try {
    for (const [urlPath, file, status, expects] of CHECKS) {
      if (file && !fs.existsSync(path.join(root, file))) { warn(`${urlPath}: ${file} not present yet -> skipped`); continue; }
      const r = await fetch(base + urlPath);
      await r.arrayBuffer();
      if (r.status === status) pass(`${urlPath} status ${r.status}`);
      else { fail(`${urlPath} status ${r.status} (expected ${status})`); continue; }
      for (const [h, ok, desc] of expects) {
        const v = r.headers.get(h);
        (ok(v) ? pass : fail)(`${urlPath} ${h}: ${short(v)}${desc ? `  [${desc}]` : ''}`);
      }
    }
    // HEAD must carry the same headers without a body.
    const h = await fetch(base + '/vendor/opencv/opencv.js', { method: 'HEAD' });
    (h.status === 200 && IMMUTABLE.test(h.headers.get('cache-control') ?? '') ? pass : fail)(
      `HEAD /vendor/opencv/opencv.js ${h.status} cache-control: ${short(h.headers.get('cache-control'))}`);
    // Path traversal must not escape the site root.
    // Raw request (fetch() would normalise the path): encoded slashes survive URL parsing and are decoded by the server.
    const raw = '/..%2f..%2f..%2f..%2fetc%2fpasswd';
    const tStatus = await new Promise((res, rej) => http.get(base + raw, r => { r.resume(); res(r.statusCode); }).on('error', rej));
    (tStatus === 403 ? pass : fail)(`path traversal ${raw} -> ${tStatus} (expected 403)`);
  } finally {
    child.kill();
  }
  for (const line of stderr.filter(Boolean)) fail(`server stderr: ${line}`);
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
    '/vendor/opencv/opencv.wasm', '/samples/synthetic/a.png');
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
  const o = headersFor(bad, '/vendor/opencv/opencv.js').overlaps;
  (o.length === 1 ? pass : fail)(`overlap detector flags a deliberately bad config: ${o.join('; ') || 'none'}`);
}

function makeFixture() {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-headers-'));
  const put = (p, s) => { fs.mkdirSync(path.dirname(path.join(site, p)), { recursive: true }); fs.writeFileSync(path.join(site, p), s); };
  put('index.html', '<!doctype html><title>fixture</title>');
  put('js/app.js', 'export const x = 1;\n');
  put('css/app.css', 'body{}\n');
  put('workers/vision.worker.js', 'self.onmessage = () => {};\n');
  put('vendor/opencv/opencv.js', '/* stand-in, not OpenCV */\n');
  put('vendor/opencv/opencv.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  return site;
}

console.log(`check-headers: node ${process.version}, config ${config}`);
auditOverlaps();
await runChecks('Repository site', repo);
if (withFixture) {
  const site = makeFixture();
  try { await runChecks('Fixture site (stand-in files, same netlify.toml)', site); }
  finally { fs.rmSync(site, { recursive: true, force: true }); }
}
console.log(`\n== ${passes} PASS, ${warns} WARN, ${fails} FAIL ==`);
process.exitCode = Math.min(fails, 255);
