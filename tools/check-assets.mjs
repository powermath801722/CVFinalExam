#!/usr/bin/env node
// tools/check-assets.mjs — crawls the site from index.html and checks that every referenced asset is served (owner: Harbor).
//
// Usage:  node tools/check-assets.mjs                  local: starts tools/serve.mjs on a free port and crawls it
//         node tools/check-assets.mjs --base <origin>  live: crawls a running site (GET requests only, read-only)
//
// Discovery is done over HTTP, from the bytes the server actually returns:
//   - "/" and /index.html: src= and href= of <script> and <link>
//   - JS modules and workers: import/export ... from '...', import '...', import('...'), importScripts('...') (relative to the file)
//   - new Worker('...'), the VisionClient default url, and fetch('...') with a literal path (relative to the document)
//   - CSS: url(...)
//   - samples/MANIFEST.json: every images[].file and images[].labels under samples/<directory>/
// Dynamic references that cannot be resolved statically (fetch(variable), import(template)) are listed as UNRESOLVED.
// Checks per asset: status 200; X-Content-Type-Options nosniff; Content-Type matches the file extension;
// Cache-Control is "immutable" under /vendor/ and "must-revalidate" everywhere else (app code and data must not be stale
// after a redeploy). Live only: /.git/HEAD should not be served (WARN, because publish "." would include repository metadata [U]).
// Local files that the crawl never reached are listed as INFO (dead modules or dynamically loaded files).
// Output: PASS / WARN / FAIL / UNRESOLVED / INFO lines; exit code = number of FAILs.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const argv = process.argv.slice(2);
const baseIdx = argv.indexOf('--base');
const EXTERNAL = baseIdx >= 0 ? String(argv[baseIdx + 1] ?? '').replace(/\/+$/, '') : null;
if (baseIdx >= 0 && !/^https?:\/\/[^/]+$/.test(EXTERNAL ?? '')) {
  console.error('usage: --base <origin>, e.g. --base https://example.netlify.app (origin only, no path)');
  process.exit(2);
}

// D19 (N5): the vendored OpenCV.js lives at a versioned path; its served bytes must match the pin next to it.
const VENDOR_DIR = 'vendor/opencv-4.12.0';
let vendorSha = null;
// Directives compared as a set: Netlify serves "public,max-age=0,must-revalidate" (no spaces) — same meaning (live check, row 145).
const REVALIDATE = /^public,\s*max-age=0,\s*must-revalidate$/i;
const IMMUTABLE = /^public,\s*max-age=31536000,\s*immutable$/i;
const CONTENT_TYPE_BY_EXT = [
  [/\.m?js$/, /javascript/],
  [/\.css$/, /^text\/css/],
  [/\.html$/, /^text\/html/],
  [/\.json$/, /json/],
  [/\.png$/, /^image\/png$/],
  [/\.jpe?g$/, /^image\/jpeg$/],
  [/\.wasm$/, /^application\/wasm$/],
];

let fails = 0, warns = 0, passes = 0;
const pass = m => { passes++; console.log(`PASS  ${m}`); };
const fail = m => { fails++; console.log(`FAIL  ${m}`); };
const warn = m => { warns++; console.log(`WARN  ${m}`); };
const info = m => console.log(`INFO  ${m}`);
const unresolvedLines = [];

const isLocal = r => !!r && !/^(data:|blob:|#|https?:|mailto:|javascript:|\/\/)/i.test(r.trim()) && !r.includes('${');
const resolveFrom = (fromPath, ref) => new URL(ref.trim(), 'http://site' + fromPath).pathname;
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Static references in one file. Returns [{path, why}] with absolute URL paths. */
function extract(p, text) {
  const out = [];
  const add = (ref, fromPath, why) => { if (isLocal(ref)) out.push({ path: resolveFrom(fromPath, ref), why }); };
  if (p === '/' || p.endsWith('.html')) {
    for (const m of text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*"([^"]+)"/gi)) add(m[1], '/', `${p} tag`);
    return out;
  }
  if (p.endsWith('.css')) {
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) add(m[1], p, `${p} url()`);
    return out;
  }
  const src = stripComments(text);
  // Declarations start a line (multi-line named imports are allowed); anchoring stops the match running into code.
  for (const m of src.matchAll(/^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/gm)) add(m[1], p, `${p} import`);
  for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) add(m[1], p, `${p} import`);
  for (const m of src.matchAll(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g)) add(m[2], p, `${p} import()`);
  for (const m of src.matchAll(/importScripts\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1], p, `${p} importScripts (relative to the worker)`);
  for (const m of src.matchAll(/new\s+Worker\(\s*['"]([^'"]+)['"]/g)) add(m[1], '/', `${p} new Worker (relative to the document)`);
  for (const m of src.matchAll(/\burl\s*=\s*['"]([^'"]+\.js)['"]/g)) add(m[1], '/', `${p} worker default url`);
  for (const m of src.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]/g)) add(m[1], '/', `${p} fetch (relative to the document)`);
  for (const m of src.matchAll(/\bfetch\(\s*([^'"\s)][^)]*)\)/g)) unresolvedLines.push(`UNRESOLVED ${p}: fetch(${m[1].trim()}) is dynamic; covered only if the target is listed elsewhere (samples manifest)`);
  return out;
}

export function startServer() {
  return new Promise((resolve, reject) => {
    const stderr = [];
    const child = spawn(process.execPath, [path.join(here, 'serve.mjs'), '--port', '0', '--root', repo, '--config', path.join(repo, 'netlify.toml'), '--quiet'],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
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

/** BFS over everything reachable from the entry points. Each asset is fetched once. */
export async function crawl(base) {
  const seen = new Map(); // urlPath -> {why:Set, status, headers, body}
  const queue = [];
  const enqueue = (urlPath, why) => {
    const rec = seen.get(urlPath);
    if (rec) { rec.why.add(why); return; }
    seen.set(urlPath, { why: new Set([why]), status: null, headers: null, text: null });
    queue.push(urlPath);
  };
  enqueue('/', 'entry: site root');
  enqueue('/index.html', 'entry: document served as /index.html');
  enqueue('/workers/vision.worker.js', 'entry: worker (VisionClient default url)');
  enqueue('/samples/MANIFEST.json', 'entry: sample manifest (js/ui/actions.js fetch)');
  while (queue.length) {
    const p = queue.shift();
    const rec = seen.get(p);
    const r = await fetch(base + p, { redirect: 'manual' });
    rec.status = r.status;
    rec.headers = r.headers;
    const buf = Buffer.from(await r.arrayBuffer());
    if (r.status === 200 && p === `/${VENDOR_DIR}/opencv.js`) vendorSha = crypto.createHash('sha256').update(buf).digest('hex');
    if (r.status !== 200) continue;
    if (p === '/' || /\.(html|m?js|css)$/.test(p)) {
      rec.text = buf.toString('utf8');
      for (const ref of extract(p, rec.text)) enqueue(ref.path, ref.why);
    }
    if (p === '/samples/MANIFEST.json') {
      let manifest;
      try { manifest = JSON.parse(buf.toString('utf8')); } catch (e) { fail(`/samples/MANIFEST.json is not valid JSON: ${e.message}`); continue; }
      const dir = manifest.directory || 'synthetic';
      for (const img of manifest.images ?? []) {
        if (img.file) enqueue(`/samples/${dir}/${img.file}`, 'samples/MANIFEST.json images[].file');
        if (img.labels) enqueue(`/samples/${dir}/${img.labels}`, 'samples/MANIFEST.json images[].labels');
      }
    }
  }
  return seen;
}

/** Files that exist in the repository's runtime tree, for the INFO list (local repo only). */
function localRuntimeFiles() {
  const out = [];
  const walk = d => {
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(m?js|css)$/.test(e.name)) out.push('/' + rel);
    }
  };
  for (const d of ['js', 'workers', 'css']) walk(d);
  return out;
}

async function main() {
  const started = EXTERNAL ? null : await startServer();
  const base = EXTERNAL ?? started.base;
  console.log(`== Asset crawl: ${base} ${EXTERNAL ? '(live, GET only)' : '(local serve.mjs emulation)'} ==`);
  try {
    const seen = await crawl(base);
    const entries = [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [p, rec] of entries) {
      const from = [...rec.why][0];
      if (rec.status !== 200) { fail(`${p} status ${rec.status} (referenced by: ${from})`); continue; }
      const ct = rec.headers.get('content-type') ?? '';
      const ctRule = CONTENT_TYPE_BY_EXT.find(([re]) => re.test(p));
      const ctOk = !ctRule || ctRule[1].test(ct);
      const cc = rec.headers.get('cache-control') ?? '';
      const ccOk = p.startsWith('/vendor/') ? IMMUTABLE.test(cc) : REVALIDATE.test(cc);
      const nosniff = rec.headers.get('x-content-type-options') === 'nosniff';
      const line = `${p}  content-type: ${ct || '<absent>'}  cache-control: ${cc || '<absent>'}`;
      if (ctOk && ccOk && nosniff) pass(`${line}  [${from}]`);
      else {
        const why = [!ctOk && 'content-type', !ccOk && `cache-control (expected ${p.startsWith('/vendor/') ? 'immutable' : 'must-revalidate'})`, !nosniff && 'nosniff']
          .filter(Boolean).join(', ');
        fail(`${line}  -> wrong: ${why}  [${from}]`);
      }
    }
    const assetPasses = passes;   // summary counts asset lines only; the hash check is reported separately
    const pinFile = path.join(repo, VENDOR_DIR, 'SHA256');
    if (!fs.existsSync(pinFile)) fail(`${VENDOR_DIR}/SHA256 is missing: no pin to check against`);
    else if (vendorSha === null) fail(`/${VENDOR_DIR}/opencv.js was not served (200): cannot hash`);
    else {
      const pin = fs.readFileSync(pinFile, 'utf8').trim().split(/\s+/)[0].toLowerCase();
      (vendorSha === pin ? pass : fail)(`/${VENDOR_DIR}/opencv.js sha256 ${vendorSha.slice(0, 16)}... ${vendorSha === pin ? 'equals' : 'DIFFERS from'} ${VENDOR_DIR}/SHA256`);
    }
    const unresolved = [...new Set(unresolvedLines)];
    for (const u of unresolved) console.log(u);
    if (EXTERNAL) {
      const r = await fetch(base + '/.git/HEAD', { redirect: 'manual' });
      await r.arrayBuffer();
      if (r.status === 200) warn(`/.git/HEAD is served (status 200): publish "." includes the repository metadata [U]; see docs/17 "What is public"`);
      else pass(`/.git/HEAD not served (status ${r.status})`);
    } else {
      const crawled = new Set(entries.map(([p]) => p));
      for (const f of localRuntimeFiles()) if (!crawled.has(f)) info(`${f} is not reached by the static graph (dead module or dynamically loaded)`);
    }
    console.log(`\n== ${entries.length} assets crawled: ${assetPasses} PASS, ${warns} WARN, ${fails} FAIL, ${unresolved.length} UNRESOLVED dynamic reference(s) ==`);
  } finally {
    started?.child.kill();
  }
  if (started) for (const line of started.stderr.filter(Boolean)) fail(`server stderr: ${line}`);
  process.exitCode = Math.min(fails, 255);
}

// Library use (tools/check-sw.mjs imports crawl/startServer): run main() only when executed directly.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(`check-assets: ${e.stack || e}`); process.exitCode = 1; });
}
