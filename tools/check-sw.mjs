#!/usr/bin/env node
// tools/check-sw.mjs — keeps sw.js PRECACHE and ASSET_DIGEST in sync with the app (owner: Forge; D24, docs/architecture.md §7.4).
//
// Usage:  node tools/check-sw.mjs          verify; exit code = number of FAILs
//         node tools/check-sw.mjs --fix    rewrite the PRECACHE block and ASSET_DIGEST in sw.js, then verify
//
// Required set = every asset that tools/check-assets.mjs crawls over HTTP from index.html (scripts, styles, ES-module imports,
// importScripts, the worker, samples/MANIFEST.json + every sample image and label PNG it lists) + EXTRA below.
// FAIL when: an asset of the required set is missing from PRECACHE; PRECACHE lists a file that does not exist (cache.addAll
// would make the whole install fail); a precached path is not served 200 by tools/serve.mjs; ASSET_DIGEST differs from the
// digest of the current files (the version rule: any change to a precached file must change sw.js so browsers update).
// WARN when PRECACHE lists something the crawl did not reach and EXTRA does not name (allowed, but probably dead).
// Digest = first 16 hex of SHA-256 over lines "<path>\0<sha256 of file bytes>\n" in PRECACHE order ('./' = index.html), then
// "sw.js\0<sha256 of sw.js source with the ASSET_DIGEST value blanked>\n" (Iris review B1: any change to sw.js logic changes the
// cache name too, so an update never installs into the active worker's cache).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crawl, startServer } from './check-assets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const SW = path.join(repo, 'sw.js');
const FIX = process.argv.includes('--fix');

// Needed offline but not reachable by the static crawl: the site root document and the in-app troubleshooting link.
// A favicon file is added automatically once index.html links one (<link rel="icon" href="...">); today it is a data: URL.
const EXTRA = ['./', 'docs/troubleshooting.md', 'samples/how-it-works/failure-brightfield-truth.png','samples/how-it-works/failure-brightfield.png','samples/how-it-works/failure-touching-truth.png','samples/how-it-works/failure-touching.png','samples/how-it-works/success-baseline-truth.png','samples/how-it-works/success-baseline.png','samples/how-it-works/summary.json']; // how-it-works data is fetched dynamically, so the crawl cannot see it

let fails = 0, warns = 0;
const pass = (m) => console.log(`PASS  ${m}`);
const fail = (m) => { fails++; console.log(`FAIL  ${m}`); };
const warn = (m) => { warns++; console.log(`WARN  ${m}`); };

const toRel = (p) => (p === '/' ? './' : p.replace(/^\//, ''));
const fileOf = (rel) => path.join(repo, rel === './' ? 'index.html' : rel);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function readPrecache(src) {
  const m = /\/\/ PRECACHE:BEGIN[^\n]*\n([\s\S]*?)\/\/ PRECACHE:END/.exec(src);
  if (!m) throw new Error('sw.js: PRECACHE:BEGIN / PRECACHE:END markers not found');
  const arr = /const PRECACHE = (\[[\s\S]*?\]);/.exec(m[1]);
  if (!arr) throw new Error('sw.js: "const PRECACHE = [...];" not found between the markers');
  return JSON.parse(arr[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
}

/** sw.js source with the digest value blanked (the only part of sw.js that cannot hash itself). */
export function swSelfSource(src) { return src.replace(/const ASSET_DIGEST = '[0-9a-f]*';/, "const ASSET_DIGEST = '';"); }

export function digestOf(list, swSrc) {
  const h = crypto.createHash('sha256');
  for (const rel of list) h.update(`${rel}\0${sha(fs.readFileSync(fileOf(rel)))}\n`);
  h.update(`sw.js\0${sha(swSelfSource(swSrc ?? fs.readFileSync(SW, 'utf8')))}\n`);
  return h.digest('hex').slice(0, 16);
}

function sortKey(rel) { return rel === './' ? '' : rel === 'index.html' ? '\u0001' : rel; }

async function main() {
  const started = await startServer();
  let crawled;
  try {
    const seen = await crawl(started.base);
    // sw.js is never precached: it would make the digest self-referential and the browser must always fetch it from the
    // network to detect updates (the crawl reaches it through js/sw-register.js `url = 'sw.js'`).
    crawled = [...seen.entries()].filter(([p, r]) => r.status === 200 && p !== '/sw.js').map(([p]) => toRel(p));
    for (const [p, r] of seen) if (r.status !== 200) fail(`crawl: ${p} status ${r.status} (fix the reference first; check-assets.mjs reports the source)`);
    const required = [...new Set([...crawled, ...EXTRA])].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
    let src = fs.readFileSync(SW, 'utf8');

    if (FIX) {
      const body = 'const PRECACHE = [\n' + required.map((r) => `  '${r}',`).join('\n') + '\n];\n';
      src = src.replace(/(\/\/ PRECACHE:BEGIN[^\n]*\n)[\s\S]*?(\/\/ PRECACHE:END)/, `$1${body}$2`);
      const missingNow = required.filter((r) => !fs.existsSync(fileOf(r)));
      if (missingNow.length) throw new Error(`cannot --fix: missing files ${missingNow.join(', ')}`);
      const dg = digestOf(required, src);   // PRECACHE block already written into src; the digest value itself is blanked
      src = src.replace(/const ASSET_DIGEST = '[0-9a-f]*';/, `const ASSET_DIGEST = '${dg}';`);
      fs.writeFileSync(SW, src);
      console.log(`sw.js rewritten: ${required.length} PRECACHE entries, ASSET_DIGEST ${dg}`);
    }

    const precache = readPrecache(src);
    const set = new Set(precache);
    const dupes = precache.filter((r, i) => precache.indexOf(r) !== i);
    if (dupes.length) fail(`PRECACHE has duplicates: ${dupes.join(', ')}`);
    if (set.has('sw.js')) fail('PRECACHE lists sw.js itself (the service worker script must always come from the network)');
    const missing = required.filter((r) => !set.has(r));
    for (const r of missing) fail(`PRECACHE misses ${r} (${EXTRA.includes(r) ? 'EXTRA' : 'reached by the asset crawl'}) — run: node tools/check-sw.mjs --fix`);
    if (!missing.length) pass(`PRECACHE covers all ${required.length} required assets (${crawled.length} crawled + EXTRA ${EXTRA.join(', ')})`);
    for (const r of precache) {
      if (!fs.existsSync(fileOf(r))) { fail(`PRECACHE lists ${r} but the file does not exist (install would fail)`); continue; }
      if (!required.includes(r)) warn(`PRECACHE lists ${r}, which the crawl does not reach and EXTRA does not name`);
    }
    // Every precached URL must be served 200 by the production-like server (cache.addAll semantics).
    const bad = [];
    await Promise.all(precache.map(async (r) => {
      const res = await fetch(new URL(r, started.base + '/'), { redirect: 'manual' });
      await res.arrayBuffer();
      if (res.status !== 200) bad.push(`${r} → ${res.status}`);
    }));
    if (bad.length) fail(`precached URLs not served 200 by tools/serve.mjs: ${bad.join(', ')}`);
    else pass(`all ${precache.length} precached URLs served 200 by tools/serve.mjs`);

    const declared = (/const ASSET_DIGEST = '([0-9a-f]*)';/.exec(src) || [])[1];
    const release = (/const RELEASE = '([^']*)';/.exec(src) || [])[1];
    if (!release || !/^\d+\.\d+\.\d+$/.test(release)) fail(`RELEASE '${release}' is not semver x.y.z`);
    const actual = precache.every((r) => fs.existsSync(fileOf(r))) ? digestOf(precache, src) : null;
    if (actual && declared === actual) pass(`ASSET_DIGEST ${declared} matches the precached files → CACHE 'msrl-${release}+${declared}'`);
    else fail(`ASSET_DIGEST ${declared} != ${actual} (a precached file or sw.js itself changed): run node tools/check-sw.mjs --fix so browsers receive the update`);

    const swRes = await fetch(started.base + '/sw.js');
    await swRes.arrayBuffer();
    const cc = swRes.headers.get('cache-control') || '';
    if (swRes.status !== 200) fail(`/sw.js status ${swRes.status}`);
    else if (/no-cache|max-age=0/.test(cc)) pass(`/sw.js served 200, cache-control: ${cc}`);
    else warn(`/sw.js cache-control is '${cc || '<absent>'}' — Harbor: add a netlify.toml rule for "/sw.js" with "no-cache" (D24). js/sw-register.js registers with updateViaCache:'none', so browsers still revalidate it.`);
  } finally {
    started.child.kill();
  }
  console.log(`\n== check-sw: ${fails} FAIL, ${warns} WARN ==`);
  process.exitCode = Math.min(fails, 255);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`check-sw: ${e.stack || e}`); process.exitCode = 1; });
}
