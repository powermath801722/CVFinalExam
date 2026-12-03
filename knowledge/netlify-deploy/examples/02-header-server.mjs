// Example 02 — production-like static server that applies netlify.toml [[headers]] rules (node:http only).
// Sources: [D] https://docs.netlify.com/routing/headers/ (for/values, wildcards `*`, placeholders `:name`,
//          multi-line values collapsed with ","); [D] MDN Cache-Control, CSP script-src.
//
// Usage:
//   node 02-header-server.mjs <siteRoot> <netlify.toml> [port]   serve a folder with the configured headers
//   node 02-header-server.mjs --demo                             temp site + fetch() checks, then exit
//   node 02-header-server.mjs --browser                          (needs Playwright) load vendored opencv.js in a
//                                                                worker under two CSPs and report what happens
//
// Scope / honesty [R]: this is an EMULATION. It implements only the [[headers]] subset of netlify.toml
// (string values, '''multi-line''' values, `for` globs). It does not compress, redirect or emulate Netlify's
// CDN. Netlify's merge rule for two matching rules that set the same header is not documented [U]; we
// apply rules in file order, let the later rule win, and print a WARNING so the overlap gets fixed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

/** Parse only the [[headers]] tables of a netlify.toml-like file. Returns [{for, values:{name:value}}]. */
export function parseHeaderRules(text) {
  const rules = []; let cur = null; let inValues = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^\s+/, '');
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('[[headers]]')) { cur = { for: null, values: {} }; rules.push(cur); inValues = false; continue; }
    if (line.startsWith('[headers.values]')) { inValues = cur !== null; continue; }
    if (line.startsWith('[')) { cur = null; inValues = false; continue; } // any other table ends the rule
    if (!cur) continue;
    const m = line.match(/^("?[A-Za-z0-9_.-]+"?)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1].replace(/"/g, ''); let raw = m[2];
    let value;
    if (raw.startsWith("'''") || raw.startsWith('"""')) {           // multi-line string
      const q = raw.slice(0, 3); let body = raw.slice(3);
      while (!body.includes(q)) body += '\n' + lines[++i];
      value = body.slice(0, body.indexOf(q));
      value = value.split('\n').map(s => s.trim()).filter(Boolean).join('').replace(/,\s*/g, ',');
    } else {
      const q = raw[0];
      value = (q === '"' || q === "'") ? raw.slice(1, raw.indexOf(q, 1)) : raw.split('#')[0].trim();
    }
    if (inValues) cur.values[key] = value; else if (key === 'for') cur.for = value;
  }
  return rules.filter(r => r.for);
}

/** Netlify-style path glob -> RegExp. `*` = any characters; `:name` at segment start = one segment. */
export function globToRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') re += '.*';
    else if (c === ':' && pattern[i - 1] === '/') { while (i + 1 < pattern.length && /[A-Za-z0-9_]/.test(pattern[i + 1])) i++; re += '[^/]+'; }
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

/** Headers for one URL path: every matching rule applies, in file order. Returns {headers, overlaps}. */
export function headersFor(rules, urlPath) {
  const headers = {}; const setBy = {}; const overlaps = [];
  for (const r of rules) {
    if (!globToRegExp(r.for).test(urlPath)) continue;
    for (const [k, v] of Object.entries(r.values)) {
      const lk = k.toLowerCase();
      if (setBy[lk] && setBy[lk] !== r.for) overlaps.push(`${k}: "${setBy[lk]}" and "${r.for}"`);
      headers[lk] = v; setBy[lk] = r.for;
    }
  }
  return { headers, overlaps };
}

export function createServer(root, rules, { log = () => {} } = {}) {
  const absRoot = path.resolve(root);
  return http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.resolve(absRoot, '.' + urlPath);
    if (!file.startsWith(absRoot)) { res.writeHead(403).end('forbidden'); return; }   // path traversal guard
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
    const { headers, overlaps } = headersFor(rules, urlPath);
    for (const o of overlaps) log(`WARNING overlapping rules for ${urlPath} -> ${o}`);
    res.setHeader('content-type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);               // config overrides default MIME
    res.writeHead(200);
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  });
}

const here = path.dirname(fileURLToPath(import.meta.url));
const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

async function demo() {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-demo-'));
  const put = (p, s) => { fs.mkdirSync(path.dirname(path.join(site, p)), { recursive: true }); fs.writeFileSync(path.join(site, p), s); };
  put('index.html', '<!doctype html><title>demo</title>');
  put('js/app.js', 'export const x = 1;');
  put('workers/vision.worker.js', 'self.onmessage = () => {};');
  put('vendor/opencv-4.12.0/opencv.js', '/* stand-in */');
  put('vendor/opencv-4.12.0/opencv.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  const rules = parseHeaderRules(fs.readFileSync(path.join(here, '01-netlify.toml'), 'utf8'));
  console.log(`parsed ${rules.length} [[headers]] rules from 01-netlify.toml; site = ${site}`);
  const warnings = [];
  const srv = createServer(site, rules, { log: m => warnings.push(m) });
  const port = await listen(srv);
  const checks = [
    ['/', 'cache-control', /must-revalidate/], ['/', 'content-security-policy', /'wasm-unsafe-eval'/],
    ['/', 'x-content-type-options', /^nosniff$/], ['/js/app.js', 'cache-control', /max-age=0/],
    ['/workers/vision.worker.js', 'content-security-policy', /'unsafe-eval'/], ['/js/app.js', 'content-security-policy', /^(?!.*'unsafe-eval')/],
    ['/vendor/opencv-4.12.0/opencv.js', 'cache-control', /immutable/], ['/vendor/opencv-4.12.0/opencv.wasm', 'content-type', /^application\/wasm$/],
    ['/missing.js', null, null],
  ];
  let fails = 0;
  for (const [p, h, re] of checks) {
    const r = await fetch(`http://127.0.0.1:${port}${p}`);
    if (!h) { const ok = r.status === 404; fails += !ok; console.log(`${ok ? 'PASS' : 'FAIL'} ${p} -> ${r.status}`); continue; }
    const v = r.headers.get(h) ?? '(absent)'; const ok = r.status === 200 && re.test(v); fails += !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${p} ${r.status} ${h}: ${v.length > 70 ? v.slice(0, 70) + '…' : v}`);
  }
  // Show the overlap warning with a deliberately bad rule set.
  const bad = parseHeaderRules(`[[headers]]\n for = "/*"\n [headers.values]\n Cache-Control = "max-age=0"\n[[headers]]\n for = "/vendor/*"\n [headers.values]\n Cache-Control = "max-age=31536000, immutable"`);
  console.log('overlap check on a bad config:', headersFor(bad, '/vendor/a.js').overlaps);
  console.log('warnings from the good config:', warnings.length);
  srv.close(); fs.rmSync(site, { recursive: true, force: true });
  console.log(fails ? `DEMO FAIL (${fails})` : 'DEMO PASS'); process.exitCode = fails ? 1 : 0;
}

// Loads the repo's vendored opencv.js inside a dedicated worker under a given CSP and reports the outcome.
async function browserCsp() {
  const { createRequire } = await import('node:module');
  const { chromium } = createRequire(import.meta.url)('playwright');
  const repo = path.resolve(here, '../../..');
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-csp-'));
  fs.mkdirSync(path.join(site, 'vendor/opencv'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'vendor/opencv-4.12.0/opencv.js'), path.join(site, 'vendor/opencv-4.12.0/opencv.js'));
  fs.writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>csp</title><script src="main.js"></script>');
  fs.writeFileSync(path.join(site, 'main.js'), `window.result = new Promise(res => { const w = new Worker('w.js');
    w.onmessage = e => res(e.data); w.onerror = e => res('worker error: ' + e.message); setTimeout(() => res('timeout 60s'), 60000); });`);
  fs.writeFileSync(path.join(site, 'w.js'), `try { importScripts('vendor/opencv-4.12.0/opencv.js');
    const ready = m => { postMessage('ready: ' + (m.getBuildInformation().match(/Version control:\\s*(\\S+)/) || [,'?'])[1]); };
    const go = m => { if (m.Mat) ready(m); else m.onRuntimeInitialized = () => ready(m); };
    if (self.cv instanceof Promise) self.cv.then(go, e => postMessage('reject: ' + e)); else go(self.cv);
  } catch (e) { postMessage('throw: ' + e); }
  self.addEventListener('error', e => postMessage('error: ' + e.message));`);
  const base = "default-src 'self'; worker-src 'self' blob:; object-src 'none'";
  const strict = `${base}; script-src 'self' 'wasm-unsafe-eval'`, loose = `${strict} 'unsafe-eval'`;
  const csp = v => ({ 'Content-Security-Policy': v });
  const cases = {
    'A: wasm-unsafe-eval only, all files': [{ for: '/*', values: csp(strict) }],
    'B: + unsafe-eval, all files': [{ for: '/*', values: csp(loose) }],
    // Disjoint rules: the document keeps the strict policy; only the worker script's response carries unsafe-eval.
    'C: strict document, unsafe-eval only on worker script': [
      { for: '/', values: csp(strict) }, { for: '/index.html', values: csp(strict) },
      { for: '/main.js', values: csp(strict) }, { for: '/w.js', values: csp(loose) }],
  };
  const browser = await chromium.launch();
  try {
    for (const [name, rules] of Object.entries(cases)) {
      const srv = createServer(site, rules); const port = await listen(srv);
      const page = await browser.newPage(); const violations = [];
      page.on('console', m => { if (/Content Security Policy|EvalError/i.test(m.text())) violations.push(m.text().slice(0, 160)); });
      await page.goto(`http://127.0.0.1:${port}/`);
      const out = await page.evaluate(() => window.result);
      console.log(`[${name}] -> ${String(out).slice(0, 200)}`);
      for (const v of violations.slice(0, 2)) console.log('   console:', v);
      await page.close(); srv.close();
    }
  } finally { await browser.close(); fs.rmSync(site, { recursive: true, force: true }); }
}

const arg = process.argv[2];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (arg === '--demo') await demo();
  else if (arg === '--browser') await browserCsp();
  else if (arg) {
    const [root, cfg, port = 8080] = process.argv.slice(2);
    const rules = parseHeaderRules(fs.readFileSync(cfg, 'utf8'));
    createServer(root, rules, { log: console.warn }).listen(Number(port), '127.0.0.1',
      () => console.log(`serving ${root} with ${rules.length} header rules on http://127.0.0.1:${port}/`));
  } else console.log('usage: node 02-header-server.mjs <siteRoot> <netlify.toml> [port] | --demo | --browser');
}
