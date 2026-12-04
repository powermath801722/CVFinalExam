// Offline-first service worker test in Playwright Chromium (Forge; D24, docs/architecture.md §7.4; masterclass slides 2, 9, 10).
// Run: node tests/offline.browser.mjs        (Chromium pre-installed with Playwright; nothing is installed)
//
// Serves the app with tools/serve.mjs (createServer + the netlify.toml header rules) from a temporary site root made of
// symlinks to the repository's runtime folders plus a COPY of sw.js, so the update phase can change sw.js on the "server"
// without touching the repository. Offline = BOTH context.setOffline(true) AND a server switch that destroys every
// connection; the server counts requests that still reach it while offline (must be 0).
//   O1  first online visit: the app registers /sw.js itself; it activates and controls the page; cache 'msrl-<version>' holds
//       every PRECACHE entry (incl. vendor/opencv-4.12.0/opencv.js)
//   O2  offline page.reload() → the app shell renders from the cache
//   O3  offline: worker + OpenCV 4.12.0 initialise from the cache (opencv.js delivered by the service worker)
//   O4  offline: an analysis and an Edge Lab job on a bundled SYNTHETIC sample (fetched through the cache)
//   O5  offline: IndexedDB works (project, image, experiment saved; still listed after another offline reload)
//   O6  offline: a NEW tab opens the app (and the #/edges route) from the cache
//   O7  no request reached the server while offline
//   U1  update: sw.js changes on the server → registration.update() → new worker WAITING, update banner shown
//   B1  (Iris review) a sw.js edit with the SAME cache name whose precache fails (one URL → HTTP 500) must not delete the
//       active cache: offline reload and a new tab still work; the cache still holds every entry
//   U2  skipWaiting via the page (banner "Reload" or applyUpdate) → controllerchange → reload; only the new cache remains
//   S1  (Iris review) a second open tab receives onControllerChange({initiatedHere:false}) when the update activates
//   B1c negative control: the same B1 scenario with the PRE-FIX install logic deletes the live cache and breaks offline
//       reopen (shows that B1 can fail); runs last because it damages the cache
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer, parseHeaderRules } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- temporary site root: symlinks to the runtime tree + a private copy of sw.js ----
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-offline-'));
for (const e of ['index.html', 'css', 'js', 'workers', 'vendor', 'samples', 'docs']) fs.symlinkSync(path.join(ROOT, e), path.join(SITE, e));
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
fs.writeFileSync(path.join(SITE, 'sw.js'), SW_SRC);
const RELEASE = /const RELEASE = '([^']+)'/.exec(SW_SRC)[1];
const DIGEST = /const ASSET_DIGEST = '([0-9a-f]+)'/.exec(SW_SRC)[1];
const PRECACHE_N = (/const PRECACHE = \[([\s\S]*?)\];/.exec(SW_SRC)[1].match(/'[^']*'/g) || []).length;
const CACHE_V1 = `msrl-${RELEASE}+${DIGEST}`;

const rules = parseHeaderRules(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8'));
const srv = createServer(SITE, rules);
const sockets = new Set();
let offline = false, offlineHits = [];
const failPaths = new Set();   // URL paths answered with HTTP 500 (B1: a precache fetch that fails during an update)
const handler = srv.listeners('request')[0];
srv.removeAllListeners('request');
srv.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); if (offline) s.destroy(); });
srv.on('request', (req, res) => {
  if (offline) { offlineHits.push(req.url); req.socket.destroy(); return; }
  if (failPaths.has(new URL(req.url, 'http://x').pathname)) { res.writeHead(500, { 'content-type': 'text/plain' }).end('injected failure'); return; }
  handler(req, res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}`;
const goOffline = async (ctx) => { offline = true; for (const s of sockets) s.destroy(); await ctx.setOffline(true); };
const goOnline = async (ctx) => { offline = false; await ctx.setOffline(false); };

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const info = (m) => console.log(`INFO  ${m}`);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const consoleLines = [];
const watch = (p, tag) => { p.on('console', (m) => consoleLines.push(`[${tag} ${m.type()}] ${m.text()}`)); p.on('pageerror', (e) => consoleLines.push(`[${tag} pageerror] ${e.message}`)); p.setDefaultTimeout(180000); };
const page = await context.newPage();
watch(page, 'tab1');

const swState = (p) => p.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  const keys = (await caches.keys()).filter((k) => k.startsWith('msrl-'));
  const counts = {}; for (const k of keys) counts[k] = (await (await caches.open(k)).keys()).length;
  return { registered: !!reg, active: reg && reg.active && reg.active.state, waiting: !!(reg && reg.waiting), controlled: !!navigator.serviceWorker.controller,
    script: reg && reg.active && reg.active.scriptURL, keys, counts, title: document.title };
});
/** registration.update() and wait for the resulting install to finish: 'installed' (waiting) or 'redundant' (failed). */
const updateAndSettle = (p) => p.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  const outcome = new Promise((resolve) => {
    const watchSw = (sw) => { if (!sw) return; const f = () => { if (sw.state === 'installed' || sw.state === 'redundant' || sw.state === 'activated') resolve(sw.state); }; sw.addEventListener('statechange', f); f(); };
    reg.addEventListener('updatefound', () => watchSw(reg.installing), { once: true });
    setTimeout(() => resolve('no-update-found'), 30000);
  });
  try { await reg.update(); } catch (e) { return 'update() threw: ' + e.message; }
  return outcome;
});
const appRendered = (p) => p.waitForFunction(() => { const v = document.getElementById('view'); return v && v.getAttribute('aria-busy') !== 'true' && v.textContent.trim().length > 20; }, null, { timeout: 60000 }).then(() => true, () => false);

try {
  console.log(`Chromium ${browser.version()} — site ${BASE} (tools/serve.mjs + netlify.toml rules) — cache ${CACHE_V1}, ${PRECACHE_N} PRECACHE entries — samples SYNTHETIC`);

  // ---------------- O1 first online visit ----------------
  await page.goto(BASE + '/');
  const t0 = Date.now();
  const selfRegistered = await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()), null, { timeout: 30000, polling: 200 }).then(() => true, () => false);
  if (!selfRegistered) {
    info('the app did not register /sw.js within 30 s; registering through js/sw-register.js so the remaining checks still run');
    await page.evaluate(async () => (await import('/js/sw-register.js')).registerServiceWorker({}));
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
  const s1 = await swState(page);
  const keyAssets = await page.evaluate(async (c) => {
    const cache = await caches.open(c); const out = {};
    for (const u of ['./', 'index.html', 'js/app.js', 'js/sw-register.js', 'workers/vision.worker.js', 'js/vision/pipeline.js', 'vendor/opencv-4.12.0/opencv.js', 'samples/MANIFEST.json', 'docs/troubleshooting.md'])
      out[u] = !!(await cache.match(new URL(u, location.href).href));
    return out;
  }, CACHE_V1);
  check('O1 app registers /sw.js on its own after load', selfRegistered, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check('O1 first online visit: service worker activated, page controlled, cache populated with every PRECACHE entry',
    s1.active === 'activated' && s1.controlled && s1.keys.length === 1 && s1.keys[0] === CACHE_V1 && s1.counts[CACHE_V1] >= PRECACHE_N && Object.values(keyAssets).every(Boolean),
    `${s1.script} ${s1.active}; caches ${JSON.stringify(s1.counts)}; key assets ${Object.values(keyAssets).filter(Boolean).length}/${Object.keys(keyAssets).length}`);

  // ---------------- offline ----------------
  await goOffline(context);
  const onLineFlag = await page.evaluate(() => navigator.onLine);
  info(`offline: context.setOffline(true) and server connections refused (navigator.onLine = ${onLineFlag})`);

  // O2 reload
  await page.reload();
  const r2 = await appRendered(page);
  const s2 = await swState(page);
  const pill = await page.evaluate(() => { const p = document.getElementById('conn-pill'); return p ? { hidden: p.hidden, text: p.textContent.trim() } : null; });
  check('O2 offline page.reload() → app shell renders from the cache (controlled)', r2 && s2.controlled && /MicroScope/.test(s2.title), `title "${s2.title}", controlled ${s2.controlled}`);
  info(`offline pill: ${JSON.stringify(pill)}`);

  // O3 + O4 worker, analysis, edges offline
  const r3 = await page.evaluate(async () => {
    const { VisionClient } = await import('/js/worker-client.js');
    const c = new VisionClient({ url: 'workers/vision.worker.js' });
    const inf = await c.init();
    const manifest = await (await fetch('samples/MANIFEST.json')).json();
    const s = manifest.images.find((i) => i.file === 'baseline_s1.png') || manifest.images[0];
    const blob = await (await fetch(`samples/${manifest.directory}/${s.file}`)).blob();
    const a = await c.analyze(blob, {});
    const e = await c.edges(blob, { low: 50, high: 150, blurKsize: 5 });
    const cv = new OffscreenCanvas(e.preview.width, e.preview.height); cv.getContext('bitmaprenderer').transferFromImageBitmap(e.preview);
    const edgesPng = await cv.convertToBlob({ type: 'image/png' });
    window.__offline = { blob, edgesPng, e: { opts: e.opts, edgeFraction: e.edgeFraction, timings: e.timings, pipelineVersion: e.pipelineVersion, opencv: e.opencv } };
    c.dispose();
    return { opencv: inf.opencv, startup: inf.startup, sample: s.file, expected: s.n_objects, count: a.count, aTransfer: a.transferMs, edgeFraction: e.edgeFraction, io: e.io, eTransfer: e.transferMs, pngBytes: edgesPng.size };
  });
  check('O3 offline: worker + OpenCV 4.12.0 initialise; opencv.js delivered by the service worker', r3.opencv === '4.12.0' && r3.startup.opencvFromServiceWorker === true,
    `startup ms: fetch ${r3.startup.scriptFetchMs.toFixed(1)}, eval ${r3.startup.scriptEvalMs.toFixed(1)}, compile+init ${r3.startup.wasmCompileInitMs.toFixed(1)}, first ready ${r3.startup.firstReadyMs.toFixed(1)}; transferSize ${r3.startup.opencvTransferSize}`);
  check('O4 offline: analysis of a bundled SYNTHETIC sample + Edge Lab job (cv.imread → cv.imshow)', r3.count > 0 && r3.edgeFraction > 0 && r3.io.read === 'cv.imread' && r3.io.show === 'cv.imshow',
    `${r3.sample}: count ${r3.count} (ground truth ${r3.expected}), transfer ${r3.aTransfer.toFixed(2)} ms; edges fraction ${r3.edgeFraction.toFixed(4)}, transfer ${r3.eTransfer.toFixed(2)} ms, PNG ${r3.pngBytes} B`);

  // O5 IndexedDB offline (the app's own db.js)
  const r5 = await page.evaluate(async () => {
    const db = await import('/js/db.js'); const o = window.__offline;
    const p = await db.createProject({ name: 'Offline test (synthetic)' });
    const bmp = await createImageBitmap(o.blob);
    const img = await db.addImage({ projectId: p.id, blob: o.blob, name: 'baseline_s1.png', width: bmp.width, height: bmp.height });
    const pick = (x) => ({ low: x.low, high: x.high, blurKsize: x.blurKsize, blurSigma: x.blurSigma, L2gradient: x.L2gradient });
    const ex = await db.saveExperiment({ projectId: p.id, imageId: img.id, imageBlob: o.blob, edgesBlob: o.edgesPng, thresholds: pick(o.e.opts),
      edgeFraction: o.e.edgeFraction, timings: o.e.timings, pipelineVersion: o.e.pipelineVersion, opencv: o.e.opencv });
    return { projectId: p.id, experimentId: ex.id, listed: (await db.listExperiments({ projectId: p.id })).length };
  });
  await page.reload();
  await appRendered(page);
  const r5b = await page.evaluate(async (pid) => { const db = await import('/js/db.js'); const l = await db.listExperiments({ projectId: pid }); return { n: l.length, png: l[0] && l[0].edgesBlob && l[0].edgesBlob.size }; }, r5.projectId);
  check('O5 offline: IndexedDB saves project + image + experiment; experiment still listed after another offline reload', r5.listed === 1 && r5b.n === 1 && r5b.png > 0,
    `experiment ${r5.experimentId}, after reload ${r5b.n} listed, edgesBlob ${r5b.png} B`);

  // O6 new tab offline
  const tab2 = await context.newPage();
  watch(tab2, 'tab2');
  await tab2.goto(BASE + '/');
  const r6 = await appRendered(tab2);
  await tab2.goto(BASE + '/#/edges');
  const r6b = await appRendered(tab2);
  const s6 = await swState(tab2);
  const edgesRoute = await tab2.evaluate(() => document.getElementById('view').textContent.replace(/\s+/g, ' ').trim().slice(0, 90));
  check('O6 offline: a new tab opens the app and the #/edges route from the cache', r6 && r6b && s6.controlled && /MicroScope/.test(s6.title), `view: "${edgesRoute}…"`);
  await tab2.close();

  // O7
  check('O7 no request reached the server while offline', offlineHits.length === 0, offlineHits.length ? offlineHits.slice(0, 5).join(', ') : '0 requests');


  // ---------------- B1: failed update install with the SAME cache name must not delete the live cache ----------------
  await goOnline(context);
  const cacheBefore = (await swState(page)).counts[CACHE_V1];
  failPaths.add('/docs/troubleshooting.md');
  fs.writeFileSync(path.join(SITE, 'sw.js'), SW_SRC + '\n// B1 test: comment-only edit, same RELEASE and ASSET_DIGEST → same cache name\n');
  const b1Outcome = await updateAndSettle(page);
  failPaths.clear();
  fs.writeFileSync(path.join(SITE, 'sw.js'), SW_SRC);   // byte-identical to the active worker again (update() becomes a no-op)
  const sB1 = await swState(page);
  await goOffline(context);
  await page.reload();
  const b1Reload = await appRendered(page);
  const tabB = await context.newPage(); watch(tabB, 'tabB'); await tabB.goto(BASE + '/'); const b1Tab = await appRendered(tabB); await tabB.close();
  await goOnline(context);
  check('B1 update install with the same cache name and a failing precache (HTTP 500) → install fails, live cache kept; offline reload and new tab still work',
    b1Outcome === 'redundant' && sB1.keys.length === 1 && sB1.keys[0] === CACHE_V1 && sB1.counts[CACHE_V1] === cacheBefore && sB1.active === 'activated' && b1Reload && b1Tab,
    `install outcome ${b1Outcome}; cache ${CACHE_V1} ${cacheBefore} → ${sB1.counts[CACHE_V1]} entries; offline reload ${b1Reload}, new tab ${b1Tab}`);

  // ---------------- update flow ----------------
  await goOnline(context);
  const RELEASE2 = RELEASE.replace(/(\d+)$/, (d) => String(+d + 1));
  fs.writeFileSync(path.join(SITE, 'sw.js'), SW_SRC.replace(`const RELEASE = '${RELEASE}';`, `const RELEASE = '${RELEASE2}';`));
  const CACHE_V2 = `msrl-${RELEASE2}+${DIGEST}`;
  const u1 = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg.update();
    const t0 = performance.now();
    while (!reg.waiting && performance.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 100));
    return { waiting: !!reg.waiting, script: reg.waiting && reg.waiting.scriptURL };
  });
  const banner = await page.waitForSelector('[data-testid="update-banner"]', { timeout: 10000 }).then(() => true, () => false);
  const cachesWhileWaiting = (await swState(page)).keys;
  check('U1 sw.js changed on the server → new worker installed and WAITING; old cache still serves; update banner shown',
    u1.waiting && banner && cachesWhileWaiting.includes(CACHE_V1) && cachesWhileWaiting.includes(CACHE_V2), `caches ${cachesWhileWaiting.join(', ')}; banner ${banner}`);

  const tabS = await context.newPage(); watch(tabS, 'tabS'); await tabS.goto(BASE + '/'); await appRendered(tabS);
  await tabS.evaluate(async () => { window.__cc = []; await (await import('/js/sw-register.js')).registerServiceWorker({ onControllerChange: (d) => window.__cc.push(d) }); });
  const nav = page.waitForEvent('load', { timeout: 30000 });
  let via;
  if (banner) { via = 'banner "Reload" button (js/ui/offline.js)'; await page.click('[data-testid="update-banner"] .update-banner__action'); }
  else { via = 'js/sw-register.js applyUpdate()'; await page.evaluate(async () => (await import('/js/sw-register.js')).applyUpdate(await navigator.serviceWorker.getRegistration())); }
  await nav;
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  const s8 = await swState(page);
  const ver = await page.evaluate(async () => (await import('/js/sw-register.js')).getVersion());
  check('U2 skipWaiting from the page → controllerchange → reload; new cache active, old cache deleted',
    s8.keys.length === 1 && s8.keys[0] === CACHE_V2 && s8.counts[CACHE_V2] >= PRECACHE_N && !s8.waiting && ver && ver.cache === CACHE_V2,
    `via ${via}; caches ${JSON.stringify(s8.counts)}; controller reports ${ver && ver.appVersion}`);
  const cc = await tabS.waitForFunction(() => window.__cc && window.__cc.length > 0, null, { timeout: 15000 }).then(() => tabS.evaluate(() => window.__cc), () => tabS.evaluate(() => window.__cc));
  check('S1 another open tab gets onControllerChange({initiatedHere:false}) when the update activates (so the UI can prompt a reload)',
    cc.length === 1 && cc[0].initiatedHere === false && /\/sw\.js$/.test(cc[0].scriptURL || ''), JSON.stringify(cc));
  await tabS.close();

  // ---------------- B1c negative control: PRE-FIX install logic (delete the cache even if it already existed) ----------------
  const V2_SRC = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8');
  const buggy = V2_SRC.replace('if (!existed) await caches.delete(CACHE);', 'await caches.delete(CACHE);') + '\n// B1c: pre-fix logic, same cache name\n';
  const injected = buggy !== V2_SRC + '\n// B1c: pre-fix logic, same cache name\n';
  failPaths.add('/docs/troubleshooting.md');
  fs.writeFileSync(path.join(SITE, 'sw.js'), buggy);
  const cOutcome = await updateAndSettle(page);
  failPaths.clear();
  const sC = await swState(page);
  await goOffline(context);
  await page.reload().catch(() => {});
  const cReload = await appRendered(page);
  const cTitle = await page.title().catch(() => '');
  await goOnline(context);
  check('B1c negative control: the pre-fix install logic in the same scenario deletes the live cache and offline reopen FAILS (the B1 check can fail)',
    injected && cOutcome === 'redundant' && sC.keys.length === 0 && !cReload,
    `install outcome ${cOutcome}; msrl caches after ${JSON.stringify(sC.counts)}; offline reload rendered app ${cReload} (title "${cTitle}")`);
} catch (e) {
  check('test harness', false, e && e.stack || String(e));
} finally {
  const bad = consoleLines.filter((l) => /pageerror|Content Security Policy|Refused|Uncaught/.test(l));
  if (bad.length) console.log('console problems:\n  ' + bad.slice(0, 20).join('\n  '));
  if (results.some((r) => !r.ok)) console.log('console (last 30):\n  ' + consoleLines.slice(-30).join('\n  '));
  await browser.close();
  srv.close();
  for (const s of sockets) s.destroy();
  fs.rmSync(SITE, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
