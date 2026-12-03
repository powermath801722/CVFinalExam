#!/usr/bin/env node
// tools/serve.mjs — zero-dependency, production-like static server for MicroScope Research Lab (owner: Harbor).
// Serves the repository root and applies the [[headers]] rules of netlify.toml with Netlify-style path matching,
// so local and e2e tests see the same Cache-Control / CSP / nosniff headers as the deployed site.
//
// Usage:  node tools/serve.mjs [--port 8080] [--host 127.0.0.1] [--root <dir>] [--config <netlify.toml>] [--quiet]
//         --port 0 picks a free port; the actual URL is printed as "Serving <root> at http://host:port/".
// Library: import { parseHeaderRules, globToRegExp, headersFor, createServer, MIME } from './serve.mjs'
//
// Sources: [D] https://docs.netlify.com/routing/headers/ (for/values, `*` wildcard, `:placeholder` at segment start,
//          multi-line values collapsed with ",", header names case-insensitive);
//          [D] https://docs.netlify.com/configure-builds/file-based-configuration/
// Scope / honesty [R]: an EMULATION of the [[headers]] subset only. No compression, no CDN cache, no redirects,
// no pretty URLs. Netlify's merge rule for two matching rules that set the same header is undocumented [U]:
// rules apply in file order, the later one wins, and an overlap WARNING is printed (netlify.toml keeps rules disjoint).
// `*` is emulated as "any characters including /" [U: Netlify documents it as matching inside a path segment].
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
};

/** Parse only the [[headers]] tables of a netlify.toml. Returns [{for, values:{Name:value}}] in file order. */
export function parseHeaderRules(text) {
  const rules = [];
  let cur = null;
  let inValues = false;
  const lines = text.split(/\r?\n/);
  const unquote = raw => {
    const q = raw[0];
    if (q === '"' || q === "'") {
      const end = raw.indexOf(q, 1);
      if (end < 0) throw new Error(`unterminated string: ${raw}`);
      return raw.slice(1, end);
    }
    return raw.split('#')[0].trim();
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('[[headers]]')) { cur = { for: null, values: {} }; rules.push(cur); inValues = false; continue; }
    if (line.startsWith('[headers.values]')) { inValues = cur !== null; continue; }
    if (line.startsWith('[')) { cur = null; inValues = false; continue; } // any other table ends the rule
    if (!cur) continue;
    const m = line.match(/^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1].replace(/^["']|["']$/g, '');
    const raw = m[2];
    let value;
    if (raw.startsWith("'''") || raw.startsWith('"""')) { // TOML multi-line string -> Netlify comma-joined value
      const q = raw.slice(0, 3);
      let body = raw.slice(3);
      while (!body.includes(q)) {
        if (i + 1 >= lines.length) throw new Error(`unterminated multi-line string for ${key}`);
        body += '\n' + lines[++i];
      }
      value = body.slice(0, body.indexOf(q)).split('\n').map(s => s.trim()).filter(Boolean).join('').replace(/,\s*/g, ',');
    } else {
      value = unquote(raw);
    }
    if (inValues) cur.values[key] = value;
    else if (key === 'for') cur.for = value;
  }
  return rules.filter(r => r.for);
}

/** Netlify-style header path pattern -> RegExp. `*` = any characters; `:name` at segment start = one segment. */
export function globToRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') re += '.*';
    else if (c === ':' && pattern[i - 1] === '/') {
      while (i + 1 < pattern.length && /[A-Za-z0-9_]/.test(pattern[i + 1])) i++;
      re += '[^/]+';
    } else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

/** Headers for one URL path: every matching rule applies in file order. Returns {headers, overlaps, matched}. */
export function headersFor(rules, urlPath) {
  const headers = {};
  const setBy = {};
  const overlaps = [];
  const matched = [];
  for (const r of rules) {
    r.re ??= globToRegExp(r.for);
    if (!r.re.test(urlPath)) continue;
    matched.push(r.for);
    for (const [k, v] of Object.entries(r.values)) {
      const lk = k.toLowerCase();
      if (setBy[lk] && setBy[lk] !== r.for) overlaps.push(`${lk} set by "${setBy[lk]}" and "${r.for}"`);
      headers[lk] = v;
      setBy[lk] = r.for;
    }
  }
  return { headers, overlaps, matched };
}

/** Create (not start) the server. root = site directory; rules = parseHeaderRules(...) output. */
export function createServer(root, rules, { log = () => {} } = {}) {
  const absRoot = path.resolve(root);
  const warned = new Set();

  const resolveFile = urlPath => {
    const file = path.resolve(absRoot, '.' + urlPath);
    if (file !== absRoot && !file.startsWith(absRoot + path.sep)) return { forbidden: true };
    let st;
    try { st = fs.statSync(file); } catch { return { file: null }; }
    if (st.isDirectory()) {
      const idx = path.join(file, 'index.html');
      try { const s2 = fs.statSync(idx); if (s2.isFile()) return { file: idx, st: s2 }; } catch { /* fall through */ }
      return { file: null };
    }
    return st.isFile() ? { file, st } : { file: null };
  };

  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' }).end('method not allowed');
      return;
    }
    let urlPath;
    try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('bad request'); return; }
    if (urlPath.includes('\0')) { res.writeHead(400).end('bad request'); return; }

    const { headers, overlaps } = headersFor(rules, urlPath);
    for (const o of overlaps) {
      const msg = `WARNING overlapping header rules for ${urlPath}: ${o}`;
      if (!warned.has(msg)) { warned.add(msg); log(msg); }
    }

    const { forbidden, file, st } = resolveFile(urlPath);
    if (forbidden) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('forbidden'); return; }

    let status = 200;
    let body = file;
    let stat = st;
    if (!file) {
      // Netlify serves /404.html with status 404 when present.
      status = 404;
      const nf = resolveFile('/404.html');
      body = nf.file; stat = nf.st;
    }

    const type = body ? (MIME[path.extname(body).toLowerCase()] || 'application/octet-stream') : 'text/plain; charset=utf-8';
    res.setHeader('content-type', type);
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v); // config overrides default MIME (e.g. *.wasm)

    if (status === 200) {
      const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      res.setHeader('etag', etag);
      if (req.headers['if-none-match'] === etag) { res.writeHead(304).end(); return; }
    }
    if (!body) { res.writeHead(404).end(req.method === 'HEAD' ? undefined : 'Not Found'); return; }
    res.setHeader('content-length', stat.size);
    res.writeHead(status);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(body).on('error', () => res.destroy()).pipe(res);
  });
}

function parseArgs(argv) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const opts = { port: 8080, host: '127.0.0.1', root: path.resolve(here, '..'), config: null, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) throw new Error(`missing value for ${a}`); return v; };
    if (a === '--port') opts.port = Number(val());
    else if (a.startsWith('--port=')) opts.port = Number(a.slice(7));
    else if (a === '--host') opts.host = val();
    else if (a === '--root') opts.root = path.resolve(val());
    else if (a === '--config') opts.config = path.resolve(val());
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '-h' || a === '--help') {
      console.log('usage: node tools/serve.mjs [--port 8080] [--host 127.0.0.1] [--root <dir>] [--config <netlify.toml>] [--quiet]');
      process.exit(0);
    } else throw new Error(`unknown argument: ${a}`);
  }
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) throw new Error(`invalid --port: ${opts.port}`);
  opts.config ??= path.join(opts.root, 'netlify.toml');
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(String(e.message)); process.exit(2); }
  const rules = parseHeaderRules(fs.readFileSync(opts.config, 'utf8'));
  const srv = createServer(opts.root, rules, { log: m => console.warn(m) });
  if (!opts.quiet) srv.on('request', (req, res) => res.on('finish', () => console.log(`${res.statusCode} ${req.method} ${req.url}`)));
  srv.on('error', e => { console.error(`server error: ${e.message}`); process.exit(1); });
  srv.listen(opts.port, opts.host, () => {
    const { port } = srv.address();
    console.log(`Header rules: ${rules.length} from ${opts.config}`);
    console.log(`Serving ${opts.root} at http://${opts.host}:${port}/`);
  });
  const stop = () => srv.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
