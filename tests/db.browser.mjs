// node tests/db.browser.mjs — js/db.js + js/labels.js in real Chromium (Playwright), no fake-indexeddb.
// Serves the repo root with node:http on localhost (secure context → crypto.subtle, randomUUID available).
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/__db_test__.html') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<!doctype html><meta charset="utf-8"><title>db test</title>');
    return;
  }
  const file = path.resolve(ROOT, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT + path.sep)) { res.statusCode = 403; res.end(); return; }
  try {
    const body = await fs.readFile(file);
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch { res.statusCode = 404; res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// ---------------------------------------------------------------------------------------------------------------
// In-page test suite (runs in Chromium). Returns [{name, ok, info}].
async function inPage() {
  const db = await import('/js/db.js');
  const L = await import('/js/labels.js');
  const P = await import('/js/provenance.js');
  const results = [];
  const assert = (c, m) => { if (!c) throw new Error('assert: ' + m); };
  const eq = (a, b, m) => { if (a !== b) throw new Error(`assert: ${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const t = async (name, fn) => {
    try { const info = await fn(); results.push({ name, ok: true, info: info ?? '' }); }
    catch (e) { results.push({ name, ok: false, info: `${e && e.name}: ${e && e.message}` }); }
  };
  const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx2p = x => new Promise((res, rej) => { x.oncomplete = () => res(); x.onabort = x.onerror = () => rej(x.error); });
  const rawDelete = () => new Promise((res, rej) => { const r = indexedDB.deleteDatabase(db.DB_NAME); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
  const count = async store => { const c = await db.openDB(); return req2p(c.transaction(store).objectStore(store).count()); };
  const pngOf = async (w, h, seed) => {
    const c = new OffscreenCanvas(w, h); const g = c.getContext('2d');
    g.fillStyle = `rgb(${seed % 256},${(seed * 7) % 256},${(seed * 13) % 256})`; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.fillRect(seed % w, 1, 3, 3);
    return c.convertToBlob({ type: 'image/png' });
  };
  const labelsEqual = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  await db.closeDB();
  await rawDelete();

  // 1. v1 database created by hand (no db.js involved), with an old connection kept open
  let v1conn, v1Image;
  await t('v1 fixture created by hand', async () => {
    v1conn = await new Promise((res, rej) => {
      const r = indexedDB.open(db.DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        const p = d.createObjectStore('projects', { keyPath: 'id' }); p.createIndex('byCreated', 'created');
        const i = d.createObjectStore('images', { keyPath: 'id' }); i.createIndex('byProject', 'projectId');
        i.createIndex('byGroup', 'metadata.group'); i.createIndex('bySha', 'sha256');
        const a = d.createObjectStore('analyses', { keyPath: 'id' }); a.createIndex('byImage', 'imageId');
        a.createIndex('byConfigHash', 'configHash'); a.createIndex('byCreated', 'created');
        d.createObjectStore('settings', { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const blob = await pngOf(16, 12, 3);
    v1Image = { id: 'v1-img', projectId: 'v1-proj', name: 'legacy.png', blob, type: blob.type, size: blob.size,
      sha256: await P.sha256Hex(blob), width: 16, height: 12, group: 'control', metadata: { modality: 'brightfield' }, created: '2025-01-01T00:00:00.000Z' };
    const x = v1conn.transaction(['projects', 'images', 'analyses', 'settings'], 'readwrite');
    x.objectStore('projects').put({ id: 'v1-proj', name: 'Legacy', description: '', created: '2025-01-01T00:00:00.000Z' });
    x.objectStore('images').put(v1Image);
    x.objectStore('images').put({ id: 'v1-img2', projectId: 'v1-proj', name: 'nometa.png', blob, sha256: v1Image.sha256, created: '2025-01-02T00:00:00.000Z' });
    x.objectStore('analyses').put({ id: 'v1-an', imageId: 'v1-img', config: { a: 1 }, configHash: await P.configHash({ a: 1 }), created: '2025-01-03T00:00:00.000Z' });
    x.objectStore('settings').put({ key: 'theme', value: 'dark' });
    await tx2p(x);
    return `v1 stores: ${[...v1conn.objectStoreNames].join(',')} (old connection left open, no versionchange handler)`;
  });

  // 2. blocked upgrade: open v2 while the v1 connection is open → onBlocked; closing it lets the upgrade proceed
  await t('blocked upgrade calls onBlocked, then completes after the old connection closes', async () => {
    let blocked = 0;
    const opening = db.openDB({ onBlocked: () => { blocked++; }, onVersionChange: () => { window.__vc = (window.__vc || 0) + 1; } });
    let resolved = false; opening.then(() => { resolved = true; });
    for (let i = 0; i < 100 && !blocked; i++) await sleep(20);
    eq(blocked, 1, 'onBlocked called once');
    eq(resolved, false, 'open still pending while blocked');
    v1conn.close();
    const conn = await opening;
    eq(conn.version, db.DB_VERSION, 'version');
    return `stores after upgrade: ${[...conn.objectStoreNames].join(',')}`;
  });

  await t('v1 → v2 migration keeps data and adds metadata defaults', async () => {
    const im = await db.getImage('v1-img');
    eq(im.metadata.modality, 'brightfield', 'existing metadata kept');
    eq(im.metadata.group, 'control', 'legacy top-level group lifted into metadata');
    eq(im.metadata.polarity, 'unknown', 'default polarity');
    eq(im.metadata.umPerPixel, null, 'default umPerPixel');
    eq(im.migratedFrom, 1, 'migratedFrom marker');
    eq(await P.sha256Hex(im.blob), v1Image.sha256, 'original bytes intact');
    const im2 = await db.getImage('v1-img2');
    eq(im2.metadata.group, 'unassigned', 'default group for record without metadata');
    const an = await db.getAnalysis('v1-an');
    eq(an.projectId, 'v1-proj', 'analysis projectId backfilled');
    eq((await db.listAnalyses({ projectId: 'v1-proj' })).length, 1, 'byProject index covers migrated analysis');
    eq(await db.getSetting('theme'), 'dark', 'settings kept');
    const c = await db.openDB();
    for (const s of ['annotations', 'validations', 'history']) assert(c.objectStoreNames.contains(s), 'store ' + s);
    const byGroup = await req2p(c.transaction('images').objectStore('images').index('byGroup').getAllKeys('unassigned'));
    eq(byGroup.length, 1, 'byGroup index sees migrated metadata.group');
    return 'images, analyses, settings preserved; new stores present';
  });

  // 3. CRUD
  let P1, P2, img1, img2, imgOther;
  await t('projects + images CRUD, originals immutable', async () => {
    P1 = await db.createProject({ name: 'Alpha', description: 'first' });
    P2 = await db.createProject({ name: 'Beta' });
    assert((await db.listProjects()).some(p => p.id === P1.id), 'listed');
    eq((await db.getProject(P1.id)).name, 'Alpha', 'get');
    const up = await db.updateProject(P1.id, { description: 'changed', id: 'hack', created: 'x' });
    eq(up.description, 'changed', 'update'); eq(up.id, P1.id, 'id immutable'); eq(up.created, P1.created, 'created immutable');
    const b1 = await pngOf(32, 24, 1), b2 = await pngOf(32, 24, 2);
    img1 = await db.addImage({ projectId: P1.id, blob: b1, name: 'a.png', width: 32, height: 24, metadata: { group: 'ctrl', bioReplicate: 'R1' } });
    img2 = await db.addImage({ projectId: P1.id, blob: b2, name: 'b.png', width: 32, height: 24, metadata: { group: 'treated', bioReplicate: 'R1' } });
    imgOther = await db.addImage({ projectId: P2.id, blob: b2, name: 'other.png', width: 32, height: 24 });
    eq(img1.sha256, await P.sha256Hex(b1), 'sha256 computed');
    eq((await db.listImages(P1.id)).length, 2, 'listImages');
    const before = await db.getImage(img1.id);
    const after = await db.updateImageMetadata(img1.id, { umPerPixel: 0.65, notes: 'calibrated', blob: 'ignored-as-metadata' });
    eq(after.metadata.umPerPixel, 0.65, 'metadata updated'); eq(after.metadata.group, 'ctrl', 'other metadata kept');
    const stored = await db.getImage(img1.id);
    assert(stored.blob instanceof Blob, 'blob still a Blob');
    eq(await P.sha256Hex(stored.blob), before.sha256, 'original bytes unchanged');
    eq(stored.sha256, before.sha256, 'stored hash unchanged');
    let threw = false; try { await db.addImage({ projectId: 'nope', blob: b1 }); } catch (e) { threw = e.name === 'NotFoundError'; }
    assert(threw, 'addImage to unknown project rejected');
    await db.setSetting('k', { a: [1, 2] }); eq((await db.getSetting('k')).a[1], 2, 'settings');
    eq(await db.getSetting('missing', 'fb'), 'fb', 'fallback');
    return `img1 sha256=${img1.sha256.slice(0, 16)}…`;
  });

  // 4. analyses atomic with history
  let an1, labels1, W = 40, H = 30;
  await t('saveAnalysis writes analysis + history atomically', async () => {
    labels1 = new Int32Array(W * H); for (let i = 0; i < labels1.length; i++) labels1[i] = (i % 97 === 0) ? 70000 : (i % 5);
    const labelsBlob = await L.labelsToPngBlob(labels1, W, H);
    const h0 = await count('history');
    an1 = await db.saveAnalysis({ imageId: img1.id, config: { b: 2, a: 1 }, labelsBlob, count: 5, objects: [{ id: 1, area: 10 }],
      qc: { meanIntensity: 1 }, threshold: 87, scale: 1, width: W, height: H, timings: {}, versions: { opencv: '4.12.0' },
      outputHash: await P.sha256Hex(labels1) });
    eq(an1.projectId, P1.id, 'projectId taken from image');
    eq(an1.configHash, await P.sha256Hex(P.canonicalJSON({ a: 1, b: 2 })), 'configHash = sha256(canonicalJSON)');
    eq(an1.labelsSha256, await P.sha256Hex(labelsBlob), 'labelsSha256');
    eq(await count('history'), h0 + 1, 'one history entry');
    const hist = await db.listHistory(1);
    eq(hist[0].action, 'analyse', 'history action'); eq(hist[0].entityId, an1.id, 'history entityId');
    // failure mid-transaction: history entry is added first, the analysis put then throws DataCloneError
    const a0 = await count('analyses'), h1 = await count('history');
    let err = null;
    try { await db.saveAnalysis({ imageId: img1.id, config: {}, labelsBlob, note: () => 'not cloneable' }); } catch (e) { err = e; }
    assert(err && err.name === 'DataCloneError', 'DataCloneError surfaced, got ' + (err && err.name));
    eq(await count('analyses'), a0, 'no analysis written'); eq(await count('history'), h1, 'history entry rolled back');
    let nf = null; try { await db.saveAnalysis({ imageId: 'missing', config: {}, labelsBlob }); } catch (e) { nf = e; }
    assert(nf && nf.name === 'NotFoundError', 'unknown image rejected');
    eq(await count('history'), h1, 'still no history');
    eq((await db.listAnalyses({ imageId: img1.id })).length, 1, 'listAnalyses by image');
    return `rollback verified (analyses=${a0}, history=${h1} unchanged after failed save)`;
  });

  let ann1, val1;
  await t('annotations + validations', async () => {
    const ref = new Int32Array(W * H); ref.fill(3, 0, 200);
    ann1 = await db.saveAnnotation({ imageId: img1.id, labelsBlob: await L.labelsToPngBlob(ref, W, H), width: W, height: H, source: 'manual', annotator: 'tester' });
    val1 = await db.saveValidation({ imageId: img1.id, analysisId: an1.id, annotationId: ann1.id, metrics: { dice: 0.5 } });
    eq((await db.listAnnotations(img1.id)).length, 1, 'listAnnotations');
    eq((await db.listValidations({ projectId: P1.id })).length, 1, 'listValidations by project');
    eq((await db.listValidations({ imageId: img1.id }))[0].metrics.dice, 0.5, 'metrics');
    eq(val1.projectId, P1.id, 'projectId');
    // analysis/annotation on second image, used later for cascade + export
    await db.saveAnalysis({ imageId: img2.id, config: { x: 1 }, labelsBlob: await L.labelsToPngBlob(ref, W, H), count: 1, width: W, height: H });
    await db.saveAnalysis({ imageId: imgOther.id, config: { x: 1 }, labelsBlob: await L.labelsToPngBlob(ref, W, H), count: 1, width: W, height: H });
    // deleteAnalysis cascades its validations
    const tmpAn = await db.saveAnalysis({ imageId: img2.id, config: { tmp: 1 } });
    await db.saveValidation({ imageId: img2.id, analysisId: tmpAn.id, metrics: {} });
    const r = await db.deleteAnalysis(tmpAn.id);
    eq(r.validations, 1, 'validation of deleted analysis removed');
    eq(await db.getAnalysis(tmpAn.id), null, 'analysis gone');
  });

  // 5. labels PNG round trip
  await t('labels PNG round trip (ids up to 70000 and 0xFFFFFF)', async () => {
    const w = 300, h = 250, lab = new Int32Array(w * h);
    for (let i = 0; i < lab.length; i++) lab[i] = (i * 7919) % 70001; // 0..70000
    lab[5] = 70000; lab[6] = 65536; lab[7] = 256; lab[8] = 255; lab[9] = 0xFFFFFF; lab[10] = 65793;
    const blob = await L.labelsToPngBlob(lab, w, h);
    eq(blob.type, 'image/png', 'png');
    const back = await L.pngBlobToLabels(blob);
    eq(back.mode, 'rgb24', 'mode'); eq(back.width, w, 'w'); eq(back.height, h, 'h');
    assert(labelsEqual(back.labels, lab), 'labels identical');
    const fromDb = await L.pngBlobToLabels((await db.getAnalysis(an1.id)).labelsBlob);
    assert(labelsEqual(fromDb.labels, labels1), 'stored labels decode identically');
    // grey/binary mask PNG (e.g. an imported reference mask)
    const c = new OffscreenCanvas(20, 10); const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 20, 10); g.fillStyle = '#fff'; g.fillRect(2, 2, 5, 5); g.fillStyle = 'rgb(128,128,128)'; g.fillRect(10, 2, 4, 4);
    const grey = await L.pngBlobToLabels(await c.convertToBlob({ type: 'image/png' }));
    eq(grey.mode, 'grey', 'grey mode'); eq(JSON.stringify(grey.ids), '[128,255]', 'unique grey ids');
    eq(grey.labels[2 * 20 + 2], 255, 'white pixel → 255'); eq(grey.labels[0], 0, 'black → 0');
    return `${w}x${h} PNG ${blob.size} bytes, bit-exact`;
  });

  // 6. verifyArchive
  await t('verifyArchive detects a corrupted original', async () => {
    const ok = await db.verifyArchive();
    assert(ok.ok, 'clean archive ok: ' + JSON.stringify(ok.problems));
    // corrupt a stored original behind the API's back
    const c = await db.openDB();
    const x = c.transaction('images', 'readwrite'); const s = x.objectStore('images');
    const rec = await req2p(s.get(imgOther.id)); rec.blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }); s.put(rec); await tx2p(x);
    const bad = await db.verifyArchive();
    eq(bad.ok, false, 'not ok'); eq(bad.problems.length, 1, 'one problem'); eq(bad.problems[0].id, imgOther.id, 'which image');
    return `clean: checked=${ok.checked}; corrupted: ${bad.problems[0].message}`;
  });

  // 7. cascade delete
  await t('deleteProject cascades in one transaction', async () => {
    const counts = await db.deleteProject(P2.id);
    eq(counts.images, 1, 'images'); eq(counts.analyses, 1, 'analyses');
    eq(await db.getImage(imgOther.id), null, 'image gone');
    eq((await db.listAnalyses({ projectId: P2.id })).length, 0, 'analyses gone');
    eq(await db.getProject(P2.id), null, 'project gone');
    eq((await db.listImages(P1.id)).length, 2, 'other project untouched');
    eq((await db.listAnalyses({ projectId: P1.id })).length, 2, 'other analyses untouched');
    // deleteProject of v1 project removes migrated data too
    const c2 = await db.deleteProject('v1-proj');
    eq(c2.images, 2, 'legacy images'); eq(c2.analyses, 1, 'legacy analysis');
    eq((await db.verifyArchive()).ok, true, 'archive clean again');
    return JSON.stringify(counts);
  });

  // 8. export → reset → import round trip
  let pkgText, imported1;
  await t('export → resetDatabase → import round trip with hash verification', async () => {
    const before = { images: await db.listImages(P1.id), analyses: await db.listAnalyses({ projectId: P1.id }) };
    const blob = await db.exportProject(P1.id);
    eq(blob.type, 'application/json', 'type');
    pkgText = await blob.text();
    const pkg = JSON.parse(pkgText);
    eq(pkg.format, 'msrl', 'format'); eq(pkg.schemaVersion, db.DB_VERSION, 'schemaVersion'); assert(pkg.appVersion, 'appVersion');
    eq(pkg.images.length, 2, 'images'); eq(pkg.analyses.length, 2, 'analyses'); eq(pkg.annotations.length, 1, 'annotations');
    eq(pkg.validations.length, 1, 'validations'); assert(pkg.history.length >= 5 && pkg.history.every(h => h.projectId === P1.id), 'history subset');
    assert(typeof pkg.images[0].original.base64 === 'string' && /^[0-9a-f]{64}$/.test(pkg.images[0].sha256), 'original base64 + sha256');
    eq(await db.resetDatabase(), 'deleted', 'reset');
    eq((await db.listProjects()).length, 0, 'empty after reset');
    imported1 = await db.importProject(blob);
    assert(imported1 !== P1.id, 'new project id');
    const proj = await db.getProject(imported1);
    eq(proj.name, 'Alpha', 'name'); eq(proj.importedFrom.id, P1.id, 'importedFrom');
    const imgs = await db.listImages(imported1);
    eq(imgs.length, 2, 'images restored');
    for (const im of imgs) {
      const orig = before.images.find(b => b.sha256 === im.sha256);
      assert(orig, 'hash matches an original'); assert(im.id !== orig.id, 'new image id');
      eq(await P.sha256Hex(im.blob), im.sha256, 'restored bytes hash');
      eq(JSON.stringify(im.metadata), JSON.stringify(orig.metadata), 'metadata restored');
    }
    const ans = await db.listAnalyses({ projectId: imported1 });
    eq(ans.length, 2, 'analyses restored');
    const imgIds = new Set(imgs.map(i => i.id));
    assert(ans.every(a => imgIds.has(a.imageId)), 'analysis imageId remapped');
    const a1 = ans.find(a => a.importedFrom.id === an1.id);
    eq(a1.outputHash, an1.outputHash, 'outputHash kept'); eq(a1.configHash, an1.configHash, 'configHash kept');
    assert(labelsEqual((await L.pngBlobToLabels(a1.labelsBlob)).labels, labels1), 'labels decode identically after import');
    const vals = await db.listValidations({ projectId: imported1 });
    eq(vals[0].analysisId, a1.id, 'validation analysisId remapped');
    eq(vals[0].annotationId, (await db.listAnnotations(a1.imageId))[0].id, 'validation annotationId remapped');
    const hist = await db.listHistory(500);
    assert(hist.some(h => h.action === 'import' && h.entityId === imported1 && !h.imported), 'import logged');
    assert(hist.some(h => h.imported && h.action === 'analyse' && h.entityId === a1.id), 'imported history remapped');
    eq((await db.verifyArchive()).ok, true, 'verifyArchive after import');
    return `package ${pkgText.length} bytes; ${imgs.length} images, ${ans.length} analyses verified`;
  });

  await t('importing twice assigns new ids (no collision)', async () => {
    const id2 = await db.importProject(pkgText);
    assert(id2 !== imported1, 'distinct project ids');
    const a = await db.listImages(imported1), b = await db.listImages(id2);
    eq(b.length, 2, 'second copy complete');
    assert(!b.some(x => a.some(y => y.id === x.id)), 'image ids disjoint');
    const an2 = await db.listAnalyses({ projectId: id2 });
    const bIds = new Set(b.map(x => x.id));
    assert(an2.every(x => bIds.has(x.imageId)), 'second copy analyses point to second copy images');
    eq((await db.listAnalyses({ projectId: imported1 })).length, 2, 'first copy untouched');
    return `projects ${imported1.slice(0, 8)}… / ${id2.slice(0, 8)}…`;
  });

  await t('tampered / invalid packages rejected, nothing written', async () => {
    const nProjects = (await db.listProjects()).length, nImages = await count('images'), nHist = await count('history');
    const tamperB64 = b64 => { const bin = atob(b64); const u = Uint8Array.from(bin, ch => ch.charCodeAt(0)); u[Math.floor(u.length / 2)] ^= 1; let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
    const cases = [];
    const p1 = JSON.parse(pkgText); p1.images[1].original.base64 = tamperB64(p1.images[1].original.base64); cases.push(['original byte flipped', p1, /sha256 mismatch for original/]);
    const p2 = JSON.parse(pkgText); p2.analyses[0].labels.base64 = tamperB64(p2.analyses[0].labels.base64); cases.push(['labels byte flipped', p2, /labels sha256 mismatch/]);
    const p3 = JSON.parse(pkgText); p3.format = 'other'; cases.push(['wrong format', p3, /format/]);
    const p4 = JSON.parse(pkgText); p4.schemaVersion = db.DB_VERSION + 1; cases.push(['future schema', p4, /schemaVersion/]);
    const p5 = JSON.parse(pkgText); p5.analyses[0].imageId = 'dangling'; cases.push(['dangling reference', p5, /unknown id/]);
    const p6 = JSON.parse(pkgText); p6.images[0].sha256 = 'zz'; cases.push(['malformed hash', p6, /valid sha256/]);
    const msgs = [];
    for (const [name, pkg, re] of cases) {
      let err = null; try { await db.importProject(JSON.stringify(pkg)); } catch (e) { err = e; }
      assert(err && re.test(err.message), `${name}: expected ${re}, got ${err && err.message}`);
      msgs.push(`${name} → "${err.message.slice(0, 50)}"`);
    }
    let nj = null; try { await db.importProject('{not json'); } catch (e) { nj = e; } assert(nj, 'non-JSON rejected');
    eq((await db.listProjects()).length, nProjects, 'no project written'); eq(await count('images'), nImages, 'no image written');
    eq(await count('history'), nHist, 'no history written');
    return msgs.join('; ');
  });

  // 9. storage
  await t('storageInfo / requestPersistence', async () => {
    const s = await db.storageInfo();
    assert(typeof s.usage === 'number' && typeof s.quota === 'number' && typeof s.persisted === 'boolean', 'shape');
    const p = await db.requestPersistence();
    eq(typeof p, 'boolean', 'persist returns boolean');
    return `usage=${s.usage} quota=${s.quota} persisted=${s.persisted} persist()→${p}`;
  });

  // 10. onversionchange: another "tab" deletes the DB → our connection closes itself and calls onVersionChange
  await t('versionchange from another connection closes ours and calls onVersionChange', async () => {
    await db.openDB();
    const vc0 = window.__vc || 0;
    await rawDelete(); // would hang (blocked) if our connection did not close
    eq((window.__vc || 0) - vc0, 1, 'onVersionChange called');
    const c = await db.openDB(); // cached handle was dropped → fresh v2 database
    eq(c.version, db.DB_VERSION, 'reopened');
    assert(c.transaction('history').objectStore('history').indexNames.contains('byProject'), 'fresh v0→v3 database has history.byProject'); eq((await db.listProjects()).length, 0, 'fresh database');
    return 'deleteDatabase from second connection was not blocked';
  });

  // 11. resetDatabase blocked by a second connection that ignores versionchange
  await t('resetDatabase rejects Error("blocked") while another connection stays open', async () => {
    await db.createProject({ name: 'x' });
    const other = await new Promise((res, rej) => { const r = indexedDB.open(db.DB_NAME); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    let err = null; try { await db.resetDatabase(); } catch (e) { err = e; }
    eq(err && err.message, 'blocked', 'blocked error');
    other.close(); // queued deletion now completes
    for (let i = 0; i < 50; i++) { const list = await indexedDB.databases(); if (!list.some(d => d.name === db.DB_NAME)) break; await sleep(20); }
    const list = await indexedDB.databases();
    assert(!list.some(d => d.name === db.DB_NAME), 'database deleted after blocker closed');
    eq(await db.resetDatabase(), 'deleted', 'unblocked reset resolves');
    return 'queued delete completed after the blocker closed';
  });

  // =============================================================================================================
  // Regression tests for Probe's review (B1, N1–N8)
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = u8 => { let c = 0xFFFFFFFF; for (const b of u8) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const u32 = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const chunkOf = (type, data) => { const t = new TextEncoder().encode(type); return cat(u32(data.length), t, data, u32(crc(cat(t, data)))); };
  const deflate = async raw => new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const craftPng = async ({ w, h, colorType, bitDepth, rows, plte }) => {
    const ihdr = cat(u32(w), u32(h), new Uint8Array([bitDepth, colorType, 0, 0, 0]));
    const raw = cat(...rows.map(r => cat(new Uint8Array([0]), new Uint8Array(r))));
    return new Blob([cat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunkOf('IHDR', ihdr), ...(plte ? [chunkOf('PLTE', new Uint8Array(plte))] : []),
      chunkOf('IDAT', await deflate(raw)), chunkOf('IEND', new Uint8Array(0)))], { type: 'image/png' });
  };
  const throwsNamed = async (fn, name, m) => { let e = null; try { await fn(); } catch (x) { e = x; } assert(e && e.name === name, `${m}: expected ${name}, got ${e && e.name}: ${e && e.message}`); return e; };
  const validPkg = () => JSON.parse(pkgText);
  const importErr = async (pkg, re, m) => { const e = await throwsNamed(() => db.importProject(typeof pkg === 'string' ? pkg : JSON.stringify(pkg)), 'ImportError', m); assert(re.test(e.message), `${m}: expected ${re}, got "${e.message}"`); return e.message; };

  await t('B1: pngBlobToLabels decodes 16-bit grey exactly (labels 256 and 257 stay distinct)', async () => {
    const d = await L.pngBlobToLabels(await craftPng({ w: 4, h: 1, colorType: 0, bitDepth: 16, rows: [[0, 0, 0x01, 0x00, 0x01, 0x01, 0xFF, 0xFF]] }));
    eq(JSON.stringify([...d.labels]), '[0,256,257,65535]', '16-bit ids'); eq(d.mode, 'grey', 'mode'); eq(d.bitDepth, 16, 'bitDepth');
    eq(JSON.stringify(d.ids), '[256,257,65535]', 'unique ids');
    return 'ids [0,256,257,65535] intact';
  });
  await t('B1: indexed PNG gives the palette INDEX, not the palette colour', async () => {
    const d = await L.pngBlobToLabels(await craftPng({ w: 4, h: 1, colorType: 3, bitDepth: 8, rows: [[0, 1, 2, 3]], plte: [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255] }));
    eq(JSON.stringify([...d.labels]), '[0,1,2,3]', 'palette indices'); eq(d.mode, 'grey', 'mode');
    await throwsNamed(() => craftPng({ w: 2, h: 1, colorType: 3, bitDepth: 8, rows: [[0, 9]], plte: [0, 0, 0, 1, 1, 1] }).then(b => L.pngBlobToLabels(b)), 'InvalidPngError', 'index beyond palette');
  });
  await t('B1: RGBA with partial alpha is rejected (UnsupportedPngError); alpha 0/255 accepted; grey+alpha too', async () => {
    for (const a of [1, 128, 254]) {
      const e = await throwsNamed(async () => L.pngBlobToLabels(await craftPng({ w: 2, h: 1, colorType: 6, bitDepth: 8, rows: [[1, 2, 3, a, 4, 5, 6, 255]] })), 'UnsupportedPngError', `alpha ${a}`);
      assert(/partial alpha/.test(e.message), 'message names the cause');
    }
    await throwsNamed(async () => L.pngBlobToLabels(await craftPng({ w: 2, h: 1, colorType: 4, bitDepth: 8, rows: [[10, 128, 20, 255]] })), 'UnsupportedPngError', 'grey+alpha 128');
    const ok = await L.pngBlobToLabels(await craftPng({ w: 3, h: 1, colorType: 6, bitDepth: 8, rows: [[1, 2, 3, 255, 9, 9, 9, 0, 7, 0, 0, 255]] }), { mode: 'rgb24' });
    eq(JSON.stringify([...ok.labels]), JSON.stringify([1 | (2 << 8) | (3 << 16), 0, 7]), 'A=255 decoded, A=0 background');
    await throwsNamed(async () => L.pngBlobToLabels(await craftPng({ w: 1, h: 1, colorType: 2, bitDepth: 16, rows: [[0, 1, 0, 2, 0, 3]] })), 'UnsupportedPngError', '16-bit RGB');
    await throwsNamed(() => L.pngBlobToLabels(new Blob(['not a png'])), 'InvalidPngError', 'garbage');
    await throwsNamed(() => L.pngBlobToLabels(new Blob([])), 'InvalidPngError', 'empty');
  });
  await t('B1: our own RGBA A=255 encoding still round-trips bit-exactly through the new decoder (canvas-encoded PNG)', async () => {
    const w = 211, h = 97, lab = new Int32Array(w * h);
    for (let i = 0; i < lab.length; i++) lab[i] = (i * 104729) % 16777216;
    lab[0] = 0; lab[1] = 0xFFFFFF; lab[2] = 65793; lab[3] = 1; lab[4] = 256;
    const back = await L.pngBlobToLabels(await L.labelsToPngBlob(lab, w, h), { mode: 'rgb24' });
    assert(labelsEqual(back.labels, lab), 'bit-exact 24-bit ids'); eq(back.colorType, 6, 'colorType 6'); eq(back.bitDepth, 8, 'depth 8');
    const auto = await L.pngBlobToLabels(await L.labelsToPngBlob(lab, w, h));
    eq(auto.mode, 'rgb24', 'auto picks rgb24'); assert(labelsEqual(auto.labels, lab), 'auto identical');
    return `${w}x${h} random 24-bit ids identical`;
  });

  await t('N1: export pre-flight throws ExportTooLargeError (sizes in the error), writes no history; import size limit too', async () => {
    const p = await db.createProject({ name: 'size-limit' });
    const bytes = new Uint8Array(60000); crypto.getRandomValues(bytes);
    await db.addImage({ projectId: p.id, blob: new Blob([bytes], { type: 'image/png' }), name: 'big.png' });
    const big = (await db.exportProject(p.id)); // normal limit works; logs an export entry
    const S = big.size;
    const h0 = await count('history'), saved = db.LIMITS.maxPackageBytes;
    try {
      db.LIMITS.maxPackageBytes = 50000;
      const e = await throwsNamed(() => db.exportProject(p.id), 'ExportTooLargeError', 'export over limit');
      eq(e.limitBytes, 50000, 'limitBytes'); assert(e.estimatedBytes > 50000, 'estimate > limit'); assert(/MB/.test(e.message) && /limit/.test(e.message), 'message names sizes');
      eq(await count('history'), h0, 'failed export logged nothing');
      db.LIMITS.maxPackageBytes = 1000;
      const ei = await throwsNamed(() => db.importProject(big), 'ImportTooLargeError', 'import Blob over limit');
      assert(ei.estimatedBytes === S, 'blob size reported');
      await throwsNamed(() => db.importProject('x'.repeat(2000)), 'ImportTooLargeError', 'import text over limit');
      db.LIMITS.maxPackageBytes = 1; // estimate accuracy: compare with the real package of the same state
      const e2 = await throwsNamed(() => db.exportProject(p.id), 'ExportTooLargeError', 'estimate probe');
      db.LIMITS.maxPackageBytes = saved;
      const real = (await db.exportProject(p.id)).size;
      assert(Math.abs(e2.estimatedBytes - real) < 4096, `estimate ${e2.estimatedBytes} vs real ${real}`);
      return `estimate ${e2.estimatedBytes} vs real ${real} bytes`;
    } finally { db.LIMITS.maxPackageBytes = saved; }
  });

  // a fresh, valid package for the N2/N3/N4 tests
  await t('N2: importProject rejects duplicate ids, cross-kind references, bad project/metadata/config, oversize strings/history', async () => {
    const msgs = [];
    let p = validPkg(); p.images.push({ ...p.images[0] }); msgs.push(await importErr(p, /duplicate image id/, 'dup image'));
    p = validPkg(); p.analyses.push({ ...p.analyses[0] }); msgs.push(await importErr(p, /duplicate analysis id/, 'dup analysis'));
    p = validPkg(); p.validations[0].analysisId = p.images[0].id; msgs.push(await importErr(p, /unknown id/, 'validation.analysisId → image id'));
    p = validPkg(); p.validations[0].annotationId = p.analyses[0].id; msgs.push(await importErr(p, /unknown id/, 'validation.annotationId → analysis id'));
    p = validPkg(); p.analyses[0].imageId = p.annotations[0].id; msgs.push(await importErr(p, /unknown id/, 'analysis.imageId → annotation id'));
    for (const bad of [undefined, '', '   ', { a: 1 }, 5]) { p = validPkg(); if (bad === undefined) delete p.project.name; else p.project.name = bad; msgs.push(await importErr(p, /project name/, 'project name ' + JSON.stringify(bad))); }
    p = validPkg(); p.project = []; await importErr(p, /missing project/, 'project is array');
    p = validPkg(); p.images[0].metadata = 'abc'; msgs.push(await importErr(p, /metadata must be a plain object/, 'metadata string'));
    p = validPkg(); p.images[0].metadata = [1, 2]; await importErr(p, /metadata must be a plain object/, 'metadata array');
    p = validPkg(); p.images[0].metadata = { umPerPixel: -3 }; await importErr(p, /umPerPixel/, 'metadata umPerPixel');
    p = validPkg(); p.images[0].width = 1.5; await importErr(p, /width/, 'width');
    p = validPkg(); delete p.analyses[0].config; msgs.push(await importErr(p, /config missing/, 'analysis without config'));
    p = validPkg(); p.analyses[0].config = [1]; await importErr(p, /config missing/, 'config array');
    p = validPkg(); p.images[0] = null; await importErr(p, /image entry must be an object/, 'null image');
    p = validPkg(); p.history.push(null); await importErr(p, /history entry/, 'null history');
    p = validPkg(); p.annotations[0].labels = null; await importErr(p, /no labels/, 'annotation without labels');
    p = validPkg(); p.validations[0].analysisId = p.analyses[1].id; await importErr(p, /different image/, 'validation analysis of another image');
    await importErr('[]', /format/, 'array package'); await importErr('null', /format/, 'null package'); await importErr('', /valid JSON/, 'empty text');
    const L0 = { ...db.LIMITS };
    try {
      db.LIMITS.maxHistory = 2; p = validPkg(); assert(p.history.length > 2, 'fixture history'); msgs.push(await importErr(p, /history has \d+ entries \(limit 2\)/, 'history count'));
      db.LIMITS.maxHistory = L0.maxHistory; db.LIMITS.maxRecords = 1; await importErr(validPkg(), /entries \(limit 1\)/, 'record count'); db.LIMITS.maxRecords = L0.maxRecords;
      db.LIMITS.maxStringChars = 10; p = validPkg(); p.project.description = 'x'.repeat(11); msgs.push(await importErr(p, /string longer than 10/, 'long string'));
      db.LIMITS.maxStringChars = L0.maxStringChars; db.LIMITS.maxNameChars = 3; await importErr(validPkg(), /project name longer/, 'long name');
      db.LIMITS.maxNameChars = L0.maxNameChars; db.LIMITS.maxDepth = 2; p = validPkg(); p.project.description = 'ok'; p.images[0].metadata = { a: { b: { c: { d: 1 } } } }; await importErr(p, /nested deeper/, 'depth');
    } finally { Object.assign(db.LIMITS, L0); }
    p = validPkg(); p.images[0].original.type = 'text/html'; const pid = await db.importProject(JSON.stringify(p));
    eq((await db.listImages(pid))[0].type, 'application/octet-stream', 'non-image original type neutralised');
    eq((await db.getProject(pid)).name, 'Alpha', 'a valid package still imports');
    return msgs.slice(0, 3).join(' | ');
  });

  await t('N2b: analysis count and validation metrics are type-checked on save and on import', async () => {
    const T = (f, n) => throwsNamed(f, 'TypeError', n);
    const p = await db.createProject({ name: 'n2b' });
    const im = await db.addImage({ projectId: p.id, blob: new Blob([9]), name: 'n2b.png' });
    for (const c of [-5, 1.5, 1e308, NaN, Infinity, '<img src=x>', '3', {}, 2 ** 53]) await T(() => db.saveAnalysis({ imageId: im.id, config: {}, count: c }), 'saveAnalysis count ' + String(c));
    eq((await db.saveAnalysis({ imageId: im.id, config: {}, count: 0 })).count, 0, 'count 0 ok'); eq((await db.saveAnalysis({ imageId: im.id, config: {}, count: null })).count, null, 'count null ok');
    for (const [n, m] of [['string value', { dice: '0.5' }], ['Infinity string', { dice: 'Infinity' }], ['Infinity number', { dice: Infinity }], ['NaN', { iou: NaN }], ['object value', { dice: { a: 1 } }],
      ['html string', { dice: '<img src=x onerror=1>' }], ['unknown key', { evil: 1 }], ['array metrics', [1]], ['bad empty', { empty: 'maybe' }], ['bad matched', { matched: [{ p: 1, r: 'x', iou: 0.6 }] }],
      ['matched not array', { matched: {} }], ['matched iou Infinity', { matched: [{ p: 1, r: 1, iou: Infinity }] }]]) await T(() => db.saveValidation({ imageId: im.id, metrics: m }), 'saveValidation ' + n);
    // the real validation.js output (incl. matched[] and empty) must be accepted
    const V = await import('/js/validation.js');
    const pr = new Int32Array(16), rf = new Int32Array(16); pr.fill(1, 0, 6); rf.fill(1, 2, 8); pr.fill(2, 10, 13); rf.fill(2, 10, 14);
    const real = V.evaluate(pr, rf, { width: 4, height: 4 });
    assert(Array.isArray(real.matched) && typeof real.empty === 'string', 'fixture has matched + empty');
    const sv = await db.saveValidation({ imageId: im.id, metrics: real }); eq(sv.metrics.objTP, real.objTP, 'real metrics saved');
    const nullMetric = await db.saveValidation({ imageId: im.id, metrics: { boundaryF1: null, dice: 0 } }); eq(nullMetric.metrics.boundaryF1, null, 'null metric ok');
    // import side, from a valid package
    let pk = validPkg(); pk.analyses[0].count = -5; await importErr(pk, /count must be a non-negative safe integer/, 'import count -5');
    pk = validPkg(); pk.analyses[0].count = '<img src=x onerror=1>'; await importErr(pk, /count/, 'import count html');
    pk = validPkg(); pk.analyses[0].count = 1e308; await importErr(pk, /count/, 'import count 1e308');
    pk = validPkg(); pk.analyses[0].count = 2.5; await importErr(pk, /count/, 'import count 2.5');
    for (const [n, m] of [['string', { dice: 'x' }], ['"Infinity"', { dice: 'Infinity' }], ['object', { dice: { a: 1 } }], ['unknown key', { evil: 'x' }], ['array', [1]], ['bad matched', { matched: [1] }], ['bad empty', { empty: 5 }]]) {
      pk = validPkg(); pk.validations[0].metrics = m; await importErr(pk, /metrics|unknown metric/, 'import metrics ' + n);
    }
    pk = validPkg(); pk.validations[0].metrics = real; const okId = await db.importProject(JSON.stringify(pk));
    eq((await db.listValidations({ projectId: okId }))[0].metrics.objTP, real.objTP, 'real metrics import');
    pk = validPkg(); pk.analyses[0].count = 7; pk.validations[0].metrics = { dice: 0.25, boundaryF1: null }; await db.importProject(JSON.stringify(pk));
  });

  await t('N3: configHash always derived on save; import re-verifies configHash and outputHash', async () => {
    const p = await db.createProject({ name: 'n3' });
    const im = await db.addImage({ projectId: p.id, blob: new Blob([7]), name: 'n3.png' });
    const spoof = await db.saveAnalysis({ imageId: im.id, config: { a: 1, b: 2 }, configHash: 'spoof' });
    eq(spoof.configHash, await P.configHash({ b: 2, a: 1 }), 'caller configHash ignored');
    const lab = new Int32Array(12); lab[3] = 9;
    const blob = await L.labelsToPngBlob(lab, 4, 3);
    const good = await db.saveAnalysis({ imageId: im.id, config: { z: 1 }, labelsBlob: blob, outputHash: await P.sha256Hex(lab) });
    eq(good.outputHash.length, 64, 'matching outputHash accepted');
    const e = await throwsNamed(() => db.saveAnalysis({ imageId: im.id, config: { z: 1 }, labelsBlob: blob, outputHash: 'a'.repeat(64) }), 'IntegrityError', 'save with wrong outputHash');
    assert(/outputHash mismatch/.test(e.message), e.message);
    await throwsNamed(() => db.saveAnalysis({ imageId: im.id, config: { z: 1 }, outputHash: 'nothex' }), 'TypeError', 'outputHash format');
    // import side
    let pk = validPkg(); pk.analyses[0].config.tampered = 1; await importErr(pk, /configHash mismatch/, 'config edited, old configHash');
    pk = validPkg(); pk.analyses[0].configHash = 'b'.repeat(64); await importErr(pk, /configHash mismatch/, 'configHash edited');
    pk = validPkg(); delete pk.analyses[0].configHash; await importErr(pk, /configHash mismatch/, 'configHash missing');
    pk = validPkg(); const a0 = pk.analyses.find(a => a.outputHash); a0.outputHash = 'c'.repeat(64); await importErr(pk, /outputHash mismatch/, 'outputHash edited');
    pk = validPkg(); pk.analyses.find(a => a.outputHash).outputHash = 'XYZ'; await importErr(pk, /outputHash/, 'outputHash not hex');
    // corruption behind the API's back: verifyArchive reports it, export refuses (a package must be importable)
    const c = await db.openDB();
    const x = c.transaction('analyses', 'readwrite'); const s = x.objectStore('analyses'); const rec = await req2p(s.get(spoof.id)); rec.configHash = 'd'.repeat(64); s.put(rec); await tx2p(x);
    const v = await db.verifyArchive();
    assert(!v.ok && v.problems.some(q => q.id === spoof.id && q.code === 'configHash'), 'verifyArchive reports configHash: ' + JSON.stringify(v.problems));
    const ee = await throwsNamed(() => db.exportProject(p.id), 'IntegrityError', 'export of a record import would reject');
    assert(ee.id === spoof.id, 'error names the record');
    await db.deleteAnalysis(spoof.id);
    assert((await db.verifyArchive()).ok, 'clean again'); await db.exportProject(p.id);
    return 'save derives, import verifies, export/verify agree';
  });

  await t('N4: own __proto__ / constructor / prototype keys are stripped at import; no pollution', async () => {
    const txt = pkgText.replace('"project":{', '"project":{"__proto__":{"polluted":1},"constructor":{"prototype":{"isAdmin":true}},')
      .replace('"metadata":{', '"metadata":{"__proto__":{"polluted":1},"prototype":{"x":1},').replace('"config":{', '"config":{"__proto__":{"polluted":1},')
      .replace('{"format"', '{"__proto__":{"polluted":1},"format"');
    assert(txt.includes('"constructor":{"prototype"') && (txt.match(/__proto__/g) || []).length >= 3, 'fixture really carries the keys');
    const pid = await db.importProject(txt);
    eq(({}).polluted, undefined, 'Object.prototype clean'); eq(({}).isAdmin, undefined, 'isAdmin clean'); eq(Object.prototype.x, undefined, 'x clean');
    const pr = await db.getProject(pid), im = (await db.listImages(pid))[0], an = (await db.listAnalyses({ projectId: pid }))[0];
    for (const [n, o] of [['project', pr], ['metadata', im.metadata], ['config', an.config]]) {
      for (const k of ['__proto__', 'constructor', 'prototype']) assert(!Object.hasOwn(o, k), `${n} has own ${k}`);
    }
    eq({ ...im.metadata }.polluted, undefined, 'spread of metadata clean');
    const h = (await db.listHistory(500)).find(q => q.action === 'import' && q.entityId === pid);
    assert(h.detail.strippedKeys >= 4, 'strippedKeys recorded: ' + h.detail.strippedKeys);
    return `strippedKeys=${h.detail.strippedKeys}`;
  });

  await t('N5: by-parent lists throw TypeError on falsy ids / present-but-empty filters', async () => {
    for (const [n, f] of [['listImages()', () => db.listImages()], ['listImages(null)', () => db.listImages(null)], ['listImages("")', () => db.listImages('')],
      ['listAnnotations(undefined)', () => db.listAnnotations(undefined)], ['listAnalyses imageId:""', () => db.listAnalyses({ imageId: '' })],
      ['listAnalyses imageId:undefined', () => db.listAnalyses({ imageId: undefined })], ['listAnalyses projectId:null', () => db.listAnalyses({ projectId: null })],
      ['listValidations imageId:0', () => db.listValidations({ imageId: 0 })], ['listValidations projectId:undefined', () => db.listValidations({ projectId: undefined })],
      ['getProject()', () => db.getProject()], ['getImage(null)', () => db.getImage(null)], ['exportProject()', () => db.exportProject()]]) await throwsNamed(f, 'TypeError', n);
    assert(Array.isArray(await db.listAnalyses()) && Array.isArray(await db.listAnalyses({})) && Array.isArray(await db.listValidations()), 'unfiltered lists still work');
  });

  await t('N6: writes validate names, dimensions, calibration, settings, history args', async () => {
    const T = (f, n) => throwsNamed(f, 'TypeError', n);
    for (const bad of ['', '   ', null, undefined, 5]) await T(() => db.createProject({ name: bad }), 'createProject name ' + JSON.stringify(bad));
    const g = await db.createProject({ name: '  Gamma  ', description: 'd' }); eq(g.name, 'Gamma', 'name stored trimmed');
    await T(() => db.updateProject(g.id, { name: '  ' }), 'updateProject empty name'); await T(() => db.updateProject(g.id, { name: null }), 'updateProject null name');
    await T(() => db.updateProject(g.id, { description: 5 }), 'updateProject description');
    eq((await db.updateProject(g.id, { description: undefined, name: ' G2 ' })).name, 'G2', 'undefined patch values ignored, name trimmed');
    const b = new Blob([1]);
    await T(() => db.addImage({ projectId: g.id, blob: b, name: '' }), 'addImage empty name');
    for (const [w, h] of [['abc', 1], [1, -5], [0, 1], [1.5, 1], [NaN, 1]]) await T(() => db.addImage({ projectId: g.id, blob: b, width: w, height: h }), `addImage ${w}x${h}`);
    for (const u of [-1, 0, NaN, Infinity, '0.5']) await T(() => db.addImage({ projectId: g.id, blob: b, metadata: { umPerPixel: u } }), 'umPerPixel ' + u);
    await T(() => db.addImage({ projectId: g.id, blob: b, metadata: { na: -1 } }), 'na'); await T(() => db.addImage({ projectId: g.id, blob: b, metadata: 'x' }), 'metadata string');
    await T(() => db.addImage({ projectId: g.id, blob: b, metadata: { group: '  ' } }), 'empty group'); await T(() => db.addImage({ projectId: g.id, blob: b, metadata: { bioReplicate: 3 } }), 'replicate type');
    await T(() => db.addImage({ blob: b }), 'addImage without projectId');
    const ok = await db.addImage({ projectId: g.id, blob: b, name: ' ok ', width: 5, height: 6, metadata: { umPerPixel: 0.5, na: null, group: 'A' } });
    eq(ok.name, 'ok', 'image name trimmed'); eq(ok.width, 5, 'width'); eq((await db.addImage({ projectId: g.id, blob: b, metadata: null })).metadata.group, 'unassigned', 'metadata null → defaults');
    await T(() => db.updateImageMetadata(ok.id, { umPerPixel: Infinity }), 'updateImageMetadata Infinity'); await T(() => db.updateImageMetadata(ok.id, { umPerPixel: -2 }), 'updateImageMetadata negative');
    eq((await db.updateImageMetadata(ok.id, { umPerPixel: null, notes: 'n' })).metadata.umPerPixel, null, 'null clears calibration');
    await T(() => db.saveAnalysis({ imageId: ok.id }), 'saveAnalysis without config'); await T(() => db.saveAnalysis({ imageId: ok.id, config: {}, count: -1 }), 'count');
    await T(() => db.saveAnalysis({ imageId: ok.id, config: {}, width: 0 }), 'analysis width'); await T(() => db.saveAnalysis({ imageId: ok.id, config: { m: new Map() } }), 'non-canonical config');
    await T(() => db.saveAnnotation({ imageId: ok.id, labelsBlob: b, width: -1 }), 'annotation width');
    await T(() => db.saveValidation({ imageId: ok.id, metrics: 'x' }), 'metrics');
    await throwsNamed(() => db.saveValidation({ imageId: ok.id, analysisId: 'nope' }), 'NotFoundError', 'validation dangling analysis');
    const other = await db.addImage({ projectId: g.id, blob: b, name: 'o' }); const oa = await db.saveAnalysis({ imageId: other.id, config: {} });
    await T(() => db.saveValidation({ imageId: ok.id, analysisId: oa.id }), 'validation analysis of other image');
    // settings
    await db.setSetting('s1', { a: 1 }); eq((await db.getSetting('s1')).a, 1, 'set');
    eq(await db.setSetting('s1', undefined), undefined, 'returns value'); eq(await db.getSetting('s1', 'FB'), 'FB', 'undefined deletes → fallback');
    await db.setSetting('never-set', undefined); eq(await db.getSetting('never-set', 'FB'), 'FB', 'deleting a missing key is fine');
    await db.setSetting('s2', null); eq(await db.getSetting('s2', 'FB'), null, 'null is a value');
    await T(() => db.setSetting(undefined, 1), 'setSetting key undefined'); await T(() => db.setSetting('', 1), 'setSetting empty key'); await T(() => db.getSetting(), 'getSetting no key');
    await T(() => db.logHistory(), 'logHistory no args'); await T(() => db.logHistory('a'), 'logHistory no entity'); await T(() => db.listHistory(-1), 'listHistory -1'); await T(() => db.listHistory('5'), 'listHistory string');
    eq((await db.listHistory(0)).length, 0, 'listHistory(0)');
  });

  await t('N7: canonicalJSON in-browser: Blob in a config is rejected, not hashed as {}', async () => {
    await throwsNamed(async () => P.canonicalJSON({ b: new Blob([1]) }), 'TypeError', 'Blob'); eq(P.canonicalJSON([, 1]), '[null,1]', 'sparse');
    let e = null; try { let o = {}; for (let i = 0; i < 20000; i++) o = { a: o }; P.canonicalJSON(o); } catch (x) { e = x; }
    assert(e && e.name === 'RangeError' && /deeper/.test(e.message), 'deep nesting → clean RangeError: ' + (e && e.message));
  });

  await t('N8: v2 → v3 migration adds history.byProject and keeps every record; export uses it', async () => {
    await db.closeDB(); await rawDelete();
    const blob = await pngOf(8, 8, 5), sha = await P.sha256Hex(blob);
    const conn = await new Promise((res, rej) => {
      const r = indexedDB.open(db.DB_NAME, 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        const p = d.createObjectStore('projects', { keyPath: 'id' }); p.createIndex('byCreated', 'created');
        const i = d.createObjectStore('images', { keyPath: 'id' }); i.createIndex('byProject', 'projectId'); i.createIndex('byGroup', 'metadata.group'); i.createIndex('bySha', 'sha256');
        const a = d.createObjectStore('analyses', { keyPath: 'id' }); a.createIndex('byImage', 'imageId'); a.createIndex('byConfigHash', 'configHash'); a.createIndex('byCreated', 'created'); a.createIndex('byProject', 'projectId');
        d.createObjectStore('settings', { keyPath: 'key' });
        const an = d.createObjectStore('annotations', { keyPath: 'id' }); an.createIndex('byImage', 'imageId'); an.createIndex('byProject', 'projectId');
        const v = d.createObjectStore('validations', { keyPath: 'id' }); v.createIndex('byImage', 'imageId'); v.createIndex('byAnalysis', 'analysisId'); v.createIndex('byProject', 'projectId');
        d.createObjectStore('history', { keyPath: 'seq', autoIncrement: true }).createIndex('byTs', 'ts');
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    eq(conn.version, 2, 'fixture is v2');
    const x = conn.transaction(['projects', 'images', 'analyses', 'history', 'settings'], 'readwrite');
    x.objectStore('projects').put({ id: 'v2p', name: 'V2 project', description: '', created: '2025-06-01T00:00:00.000Z', updated: '2025-06-01T00:00:00.000Z' });
    x.objectStore('projects').put({ id: 'v2q', name: 'Other', description: '', created: '2025-06-02T00:00:00.000Z', updated: '2025-06-02T00:00:00.000Z' });
    x.objectStore('images').put({ id: 'v2i', projectId: 'v2p', name: 'v2.png', blob, type: 'image/png', size: blob.size, sha256: sha, width: 8, height: 8, metadata: { ...db.DEFAULT_METADATA, group: 'g' }, created: '2025-06-01T00:00:01.000Z' });
    x.objectStore('analyses').put({ id: 'v2a', imageId: 'v2i', projectId: 'v2p', config: { k: 1 }, configHash: await P.configHash({ k: 1 }), labelsSha256: null, outputHash: null, created: '2025-06-01T00:00:02.000Z' });
    for (const [action, projectId] of [['create', 'v2p'], ['add', 'v2p'], ['analyse', 'v2p'], ['create', 'v2q'], ['verify', null]]) x.objectStore('history').add({ ts: '2025-06-01T00:00:00.000Z', action, entity: 'x', entityId: null, projectId, detail: null });
    x.objectStore('settings').put({ key: 'theme', value: 'light' });
    await tx2p(x);
    const hist0 = await req2p(conn.transaction('history').objectStore('history').count());
    assert(!conn.transaction('history').objectStore('history').indexNames.contains('byProject'), 'v2 has no byProject yet');
    conn.close();
    const c3 = await db.openDB(); // upgrades 2 → 3 (→ 4)
    eq(c3.version, db.DB_VERSION, 'upgraded to the current version (2 → 3 → 4 in one open)');
    const hs = c3.transaction('history').objectStore('history');
    assert(hs.indexNames.contains('byProject'), 'byProject index created');
    eq(await req2p(hs.count()), hist0, 'no history record lost');
    eq((await req2p(hs.index('byProject').getAll('v2p'))).length, 3, 'index covers pre-existing entries (v2p)');
    eq((await req2p(hs.index('byProject').getAll('v2q'))).length, 1, 'index covers pre-existing entries (v2q)');
    const im = await db.getImage('v2i');
    eq(await P.sha256Hex(im.blob), sha, 'original intact'); eq(im.metadata.group, 'g', 'metadata intact'); eq((await db.getAnalysis('v2a')).config.k, 1, 'analysis intact');
    eq(await db.getSetting('theme'), 'light', 'settings intact'); eq((await db.listProjects()).length, 2, 'projects intact');
    assert((await db.verifyArchive()).ok, 'archive verifies after migration');
    const pkg = JSON.parse(await (await db.exportProject('v2p')).text());
    eq(pkg.history.filter(h => h.action !== 'verify').length, 3, 'export history = this project only (via index)');
    assert(pkg.history.every(h => h.projectId === 'v2p'), 'no foreign history');
    const back = await db.importProject(JSON.stringify(pkg));
    eq((await db.listImages(back)).length, 1, 'migrated project round-trips');
    return `history ${hist0} records kept; byProject: v2p=3, v2q=1`;
  });


  // ------------------------------------------------------------------------------------------------------------
  // v4: experiments (Edge Lab, D23)
  const expRec = async (imageId, seed, over = {}) => ({
    imageId, imageBlob: await pngOf(16, 12, seed), edgesBlob: await pngOf(16, 12, seed + 50),
    thresholds: { low: 50, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: false }, edgeFraction: 0.0625,
    timings: { read: 1.5, cvtColor: 0.2, blur: 0.8, canny: 2.5, show: 0.4, total: 5.4 }, pipelineVersion: 'edge-1', opencv: '4.12.0', ...over,
  });

  await t('N9: v3 → v4 migration (hand-built v3 fixture) keeps every record and adds experiments with its 3 indexes', async () => {
    await db.closeDB(); await rawDelete();
    const blob = await pngOf(8, 8, 9), sha = await P.sha256Hex(blob);
    const lab = await pngOf(8, 8, 10), labSha = await P.sha256Hex(lab);
    const conn = await new Promise((res, rej) => {
      const r = indexedDB.open(db.DB_NAME, 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        const p = d.createObjectStore('projects', { keyPath: 'id' }); p.createIndex('byCreated', 'created');
        const i = d.createObjectStore('images', { keyPath: 'id' }); i.createIndex('byProject', 'projectId'); i.createIndex('byGroup', 'metadata.group'); i.createIndex('bySha', 'sha256');
        const a = d.createObjectStore('analyses', { keyPath: 'id' }); a.createIndex('byImage', 'imageId'); a.createIndex('byConfigHash', 'configHash'); a.createIndex('byCreated', 'created'); a.createIndex('byProject', 'projectId');
        d.createObjectStore('settings', { keyPath: 'key' });
        const an = d.createObjectStore('annotations', { keyPath: 'id' }); an.createIndex('byImage', 'imageId'); an.createIndex('byProject', 'projectId');
        const v = d.createObjectStore('validations', { keyPath: 'id' }); v.createIndex('byImage', 'imageId'); v.createIndex('byAnalysis', 'analysisId'); v.createIndex('byProject', 'projectId');
        const h = d.createObjectStore('history', { keyPath: 'seq', autoIncrement: true }); h.createIndex('byTs', 'ts'); h.createIndex('byProject', 'projectId');
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    eq(conn.version, 3, 'fixture is v3'); assert(!conn.objectStoreNames.contains('experiments'), 'v3 has no experiments store');
    const x = conn.transaction([...conn.objectStoreNames], 'readwrite');
    x.objectStore('projects').put({ id: 'v3p', name: 'V3 project', description: 'd', created: '2025-09-01T00:00:00.000Z', updated: '2025-09-01T00:00:00.000Z' });
    x.objectStore('images').put({ id: 'v3i', projectId: 'v3p', name: 'v3.png', blob, type: 'image/png', size: blob.size, sha256: sha, width: 8, height: 8, metadata: { ...db.DEFAULT_METADATA, group: 'g3' }, created: '2025-09-01T00:00:01.000Z' });
    x.objectStore('analyses').put({ id: 'v3a', imageId: 'v3i', projectId: 'v3p', config: { k: 3 }, configHash: await P.configHash({ k: 3 }), labelsSha256: null, outputHash: null, created: '2025-09-01T00:00:02.000Z' });
    x.objectStore('annotations').put({ id: 'v3n', imageId: 'v3i', projectId: 'v3p', labelsBlob: lab, labelsSha256: labSha, width: 8, height: 8, source: 'manual', annotator: '', note: '', created: '2025-09-01T00:00:03.000Z' });
    x.objectStore('validations').put({ id: 'v3v', imageId: 'v3i', projectId: 'v3p', analysisId: 'v3a', annotationId: 'v3n', metrics: { dice: 0.5 }, created: '2025-09-01T00:00:04.000Z' });
    for (const action of ['create', 'add', 'analyse']) x.objectStore('history').add({ ts: '2025-09-01T00:00:00.000Z', action, entity: 'x', entityId: null, projectId: 'v3p', detail: null });
    x.objectStore('settings').put({ key: 'theme', value: 'dark' });
    await tx2p(x);
    conn.close();
    const c4 = await db.openDB(); // upgrades 3 → 4
    eq(c4.version, 4, 'now v4'); eq(db.DB_VERSION, 4, 'DB_VERSION is 4');
    const es = c4.transaction('experiments').objectStore('experiments');
    eq(es.keyPath, 'id', 'keyPath id');
    eq([...es.indexNames].sort().join(','), 'byCreatedAt,byImage,byProject', 'three indexes');
    eq(es.index('byCreatedAt').keyPath, 'createdAt', 'byCreatedAt keyPath'); eq(es.index('byImage').keyPath, 'imageId', 'byImage keyPath'); eq(es.index('byProject').keyPath, 'projectId', 'byProject keyPath');
    eq(await req2p(es.count()), 0, 'experiments empty after migration');
    const im = await db.getImage('v3i');
    eq(await P.sha256Hex(im.blob), sha, 'original intact'); eq(im.metadata.group, 'g3', 'metadata intact');
    eq((await db.getAnalysis('v3a')).config.k, 3, 'analysis intact'); eq((await db.listAnnotations('v3i')).length, 1, 'annotation intact');
    eq((await db.listValidations({ projectId: 'v3p' }))[0].metrics.dice, 0.5, 'validation intact');
    eq(await count('history'), 3, 'history intact'); eq(await db.getSetting('theme'), 'dark', 'settings intact'); eq((await db.listProjects()).length, 1, 'projects intact');
    assert(c4.transaction('history').objectStore('history').indexNames.contains('byProject'), 'history.byProject kept');
    const ex = await db.saveExperiment(await expRec('v3i', 1));
    eq(ex.projectId, 'v3p', 'experiment on a migrated image');
    assert((await db.verifyArchive()).ok, 'archive verifies after migration');
    return 'project, image, analysis, annotation, validation, 3 history rows, setting kept; experiments store + 3 indexes created';
  });

  let XP, XI1, XI2;
  await t('N10: saveExperiment/listExperiments/getExperiment — fields, hashes, newest-first via byCreatedAt, filters, validation', async () => {
    XP = await db.createProject({ name: 'Edge project' }); const XQ = await db.createProject({ name: 'Other edge project' });
    XI1 = await db.addImage({ projectId: XP.id, blob: await pngOf(16, 12, 21), name: 'e1.png', width: 16, height: 12 });
    XI2 = await db.addImage({ projectId: XP.id, blob: await pngOf(16, 12, 22), name: 'e2.png', width: 16, height: 12 });
    const XI3 = await db.addImage({ projectId: XQ.id, blob: await pngOf(16, 12, 23), name: 'e3.png', width: 16, height: 12 });
    const h0 = await count('history');
    const r1 = await expRec(XI1.id, 1, { projectId: 'forged', imageSha256: 'f'.repeat(64), edgesSha256: 'e'.repeat(64), id: 'forged-id', createdAt: '1999-01-01T00:00:00.000Z' });
    await throwsNamed(() => db.saveExperiment(r1), 'TypeError', 'caller projectId that does not match the image is rejected');
    eq(await count('history'), h0, 'rejected save leaves no history');
    delete r1.projectId;
    const e1 = await db.saveExperiment(r1);
    const e2 = await db.saveExperiment(await expRec(XI2.id, 2, { thresholds: { low: 20, high: 80, blurKsize: 3, blurSigma: 1.2, L2gradient: true }, edgeFraction: 0.12 }));
    const e3 = await db.saveExperiment(await expRec(XI1.id, 3));
    const e4 = await db.saveExperiment(await expRec(XI3.id, 4));
    eq(e1.projectId, XP.id, 'projectId from the image'); assert(e1.id !== 'forged-id', 'id generated here');
    eq(e1.imageSha256, XI1.sha256, 'imageSha256 = archived original (forged caller value ignored)'); eq(e1.imagePreviewSha256, await P.sha256Hex(r1.imageBlob), 'imagePreviewSha256 computed'); eq(e1.edgesSha256, await P.sha256Hex(r1.edgesBlob), 'edgesSha256 computed');
    assert(e1.createdAt !== '1999-01-01T00:00:00.000Z' && !Number.isNaN(Date.parse(e1.createdAt)) && /Z$/.test(e1.createdAt), 'createdAt is a generated ISO string');
    assert(e1.createdAt < e2.createdAt && e2.createdAt < e3.createdAt && e3.createdAt < e4.createdAt, 'createdAt strictly increasing even within one millisecond');
    eq(await count('history'), h0 + 4, 'one history entry per experiment');
    const hist = (await db.listHistory(1))[0]; eq(hist.action, 'experiment', 'history action'); eq(hist.entityId, e4.id, 'history entityId');
    const byProject = await db.listExperiments({ projectId: XP.id });
    eq(byProject.map(e => e.id).join(), [e3.id, e2.id, e1.id].join(), 'project list newest first');
    eq((await db.listExperiments({ imageId: XI1.id })).map(e => e.id).join(), [e3.id, e1.id].join(), 'image list newest first');
    eq((await db.listExperiments({ imageId: XI3.id })).length, 1, 'other image');
    assert((await db.listExperiments()).length >= 4, 'no filter lists all');
    await throwsNamed(() => db.listExperiments({ imageId: undefined }), 'TypeError', 'present-but-undefined filter');
    const got = await db.getExperiment(e2.id);
    eq(JSON.stringify(got.thresholds), JSON.stringify({ low: 20, high: 80, blurKsize: 3, blurSigma: 1.2, L2gradient: true }), 'thresholds round trip');
    eq(got.edgeFraction, 0.12, 'edgeFraction'); eq(got.timings.canny, 2.5, 'timings'); eq(got.pipelineVersion, 'edge-1', 'pipelineVersion'); eq(got.opencv, '4.12.0', 'opencv');
    eq(await P.sha256Hex(got.edgesBlob), got.edgesSha256, 'stored edges blob matches its hash'); eq(await P.sha256Hex(got.imageBlob), got.imagePreviewSha256, 'stored preview blob matches its hash'); eq(got.imageSha256, XI2.sha256, 'imageSha256 links the archived original');
    eq(await db.getExperiment('nope'), null, 'unknown id → null');
    // validation
    const bad = async (over, name, m) => { const before = await count('experiments'); await throwsNamed(async () => db.saveExperiment({ ...(await expRec(XI1.id, 7)), ...over }), name, m); eq(await count('experiments'), before, m + ': nothing stored'); };
    await bad({ imageBlob: 'x' }, 'TypeError', 'imageBlob not a Blob'); await bad({ edgesBlob: new Blob([1, 2, 3, 4, 5, 6, 7, 8, 9]) }, 'TypeError', 'edgesBlob not a PNG');
    await bad({ thresholds: { low: 50, high: 150, blurKsize: 5, blurSigma: 0 } }, 'TypeError', 'threshold key missing');
    await bad({ thresholds: { low: 50, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: false, extra: 1 } }, 'TypeError', 'unknown threshold key');
    await bad({ thresholds: { low: 200, high: 100, blurKsize: 5, blurSigma: 0, L2gradient: false } }, 'RangeError', 'high < low');
    await bad({ thresholds: { low: 50, high: 150, blurKsize: 4, blurSigma: 0, L2gradient: false } }, 'RangeError', 'even blurKsize');
    await bad({ thresholds: { low: 50, high: 501, blurKsize: 5, blurSigma: 0, L2gradient: false } }, 'RangeError', 'high > 500');
    await bad({ thresholds: { low: NaN, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: false } }, 'RangeError', 'NaN low');
    await bad({ thresholds: { low: 50, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: 'yes' } }, 'TypeError', 'L2gradient not boolean');
    await bad({ edgeFraction: 1.5 }, 'RangeError', 'edgeFraction > 1'); await bad({ edgeFraction: 'a' }, 'RangeError', 'edgeFraction string');
    await bad({ timings: { total: -1 } }, 'TypeError', 'negative timing'); await bad({ timings: [] }, 'TypeError', 'timings array');
    await bad({ opencv: 4 }, 'TypeError', 'opencv not a string');
    await throwsNamed(async () => db.saveExperiment({ ...(await expRec('missing-image', 7)) }), 'NotFoundError', 'unknown image');
    await throwsNamed(async () => db.saveExperiment(null), 'TypeError', 'null record');
    return 'order e3 > e2 > e1; hashes computed; 14 invalid inputs rejected with nothing stored';
  });

  await t('N11: transaction rollback — a failing experiments.add rolls back the history entry; deleteExperiment is atomic too', async () => {
    const x0 = await count('experiments'), h0 = await count('history');
    const orig = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (v) { if (this.name === 'experiments') throw new DOMException('simulated', 'QuotaExceededError'); return orig.call(this, v); };
    let err = null;
    try { await db.saveExperiment(await expRec(XI1.id, 31)); } catch (e) { err = e; } finally { IDBObjectStore.prototype.add = orig; }
    assert(err && err.name === 'QuotaExceededError', 'QuotaExceededError surfaced, got ' + (err && err.name));
    eq(await count('experiments'), x0, 'no experiment written'); eq(await count('history'), h0, 'history entry rolled back');
    // deleteExperiment of an unknown id: NotFoundError, no history
    await throwsNamed(() => db.deleteExperiment('missing'), 'NotFoundError', 'delete unknown');
    eq(await count('history'), h0, 'no history for a failed delete');
    const e = await db.saveExperiment(await expRec(XI1.id, 32));
    eq(await count('experiments'), x0 + 1, 'saved after the failure');
    const r = await db.deleteExperiment(e.id);
    eq(r.deleted, 1, 'deleted'); eq(await db.getExperiment(e.id), null, 'gone'); eq((await db.listHistory(1))[0].action, 'delete', 'delete logged');
    eq(await count('experiments'), x0, 'count restored');
    return `simulated QuotaExceededError: experiments=${x0}, history=${h0} unchanged`;
  });

  let expPkgText, expBack;
  await t('N12: export → import round trip with experiments (schemaVersion 4; accepts 1–4; per-kind id maps; verified)', async () => {
    const before = await db.listExperiments({ projectId: XP.id });
    assert(before.length >= 3, 'fixture has experiments');
    const blob = await db.exportProject(XP.id);
    expPkgText = await blob.text();
    const pkg = JSON.parse(expPkgText);
    eq(pkg.schemaVersion, 4, 'package schemaVersion 4'); eq(pkg.experiments.length, before.length, 'all experiments exported');
    assert(pkg.experiments.every(e => typeof e.image.base64 === 'string' && typeof e.edges.base64 === 'string' && !('imageBlob' in e) && !('edgesBlob' in e)), 'blobs encoded, raw blob keys absent');
    expBack = await db.importProject(expPkgText);
    const after = await db.listExperiments({ projectId: expBack });
    eq(after.length, before.length, 'imported count');
    const imgs = await db.listImages(expBack); const imgIds = new Set(imgs.map(i => i.id));
    for (const b of before) {
      const a = after.find(x => x.importedFrom.id === b.id);
      assert(a, 'imported experiment found by importedFrom'); assert(a.id !== b.id, 'new id');
      eq(a.createdAt, b.createdAt, 'createdAt preserved'); eq(JSON.stringify(a.thresholds), JSON.stringify(b.thresholds), 'thresholds'); eq(a.edgeFraction, b.edgeFraction, 'edgeFraction');
      eq(a.edgesSha256, b.edgesSha256, 'edgesSha256'); eq(await P.sha256Hex(a.edgesBlob), b.edgesSha256, 'edges bytes identical');
      eq(await P.sha256Hex(a.imageBlob), b.imagePreviewSha256, 'preview bytes identical'); eq(a.imagePreviewSha256, b.imagePreviewSha256, 'imagePreviewSha256'); eq(a.imageSha256, (await db.getImage(a.imageId)).sha256, 'imageSha256 equals the imported original'); assert(imgIds.has(a.imageId), 'imageId remapped to an imported image');
      eq(a.projectId, expBack, 'projectId remapped'); eq(a.pipelineVersion, b.pipelineVersion, 'pipelineVersion');
    }
    eq(after.map(a => a.createdAt).join(), [...after.map(a => a.createdAt)].sort().reverse().join(), 'imported list newest first');
    const hist = await db.listHistory(500);
    const ids = new Set(after.map(a => a.id));
    assert(hist.some(h => h.imported && h.entity === 'experiment' && ids.has(h.entityId)), 'imported experiment history entries point at the new ids');
    assert((await db.verifyArchive()).ok, 'archive verifies');
    // schemaVersion window 1..4; experiments only in 4
    for (const v of [1, 2, 3]) { const p = JSON.parse(expPkgText); p.schemaVersion = v; delete p.experiments; await db.importProject(JSON.stringify(p)); }
    const withExp3 = JSON.parse(expPkgText); withExp3.schemaVersion = 3;
    await importErr(withExp3, /cannot contain experiments/, 'v3 package with experiments rejected');
    const p5 = JSON.parse(expPkgText); p5.schemaVersion = 5; await importErr(p5, /schemaVersion/, 'schemaVersion 5 rejected');
    const p0 = JSON.parse(expPkgText); p0.schemaVersion = 0; await importErr(p0, /schemaVersion/, 'schemaVersion 0 rejected');
    return `${before.length} experiments exported and re-imported; v1, v2, v3 packages accepted`;
  });

  await t('N13: tamper rejection — edgesBlob/imageBlob bytes, hashes, references; stored corruption caught by verifyArchive and export', async () => {
    const flip = b64 => { const s = atob(b64); return btoa(s.slice(0, s.length - 5) + String.fromCharCode(s.charCodeAt(s.length - 5) ^ 0xff) + s.slice(s.length - 4)); };
    const projects0 = (await db.listProjects()).length, x0 = await count('experiments');
    let pkg = JSON.parse(expPkgText); pkg.experiments[0].edges.base64 = flip(pkg.experiments[0].edges.base64);
    await importErr(pkg, /edges sha256 mismatch for experiment/, 'edges bytes flipped');
    pkg = JSON.parse(expPkgText); pkg.experiments[1].image.base64 = flip(pkg.experiments[1].image.base64);
    await importErr(pkg, /image preview sha256 mismatch for experiment/, 'preview bytes flipped');
    pkg = JSON.parse(expPkgText); pkg.experiments[0].edgesSha256 = '0'.repeat(64); await importErr(pkg, /edges sha256 mismatch/, 'edgesSha256 replaced');
    pkg = JSON.parse(expPkgText); delete pkg.experiments[0].edgesSha256; await importErr(pkg, /edgesSha256 is not a sha256/, 'edgesSha256 removed');
    pkg = JSON.parse(expPkgText); pkg.experiments[0].edges = null; await importErr(pkg, /no base64/, 'edges removed');
    pkg = JSON.parse(expPkgText); pkg.experiments[0].imageId = 'unknown'; await importErr(pkg, /references unknown id/, 'dangling imageId');
    pkg = JSON.parse(expPkgText); pkg.experiments[0].thresholds.low = 9999; await importErr(pkg, /thresholds\.low/, 'out-of-range threshold');
    pkg = JSON.parse(expPkgText); pkg.experiments[0].createdAt = 'not a date'; await importErr(pkg, /createdAt/, 'bad createdAt');
    pkg = JSON.parse(expPkgText); pkg.experiments.push({ ...pkg.experiments[0] }); await importErr(pkg, /duplicate experiment id/, 'duplicate experiment id');
    pkg = JSON.parse(expPkgText); pkg.experiments = {}; await importErr(pkg, /experiments must be an array/, 'experiments not an array');
    pkg = JSON.parse(expPkgText); { const raw = atob(pkg.experiments[0].edges.base64); const notPng = 'XXXXXXXX' + raw.slice(8); pkg.experiments[0].edges.base64 = btoa(notPng); pkg.experiments[0].edgesSha256 = await P.sha256Hex(new Blob([Uint8Array.from(notPng, c => c.charCodeAt(0))])); }
    await importErr(pkg, /edges blob is not a PNG/, 'consistent hash but not a PNG');
    eq((await db.listProjects()).length, projects0, 'no project created by rejected imports'); eq(await count('experiments'), x0, 'no experiment created by rejected imports');
    // stored corruption: overwrite an edges blob in place (bypassing db.js)
    const victim = (await db.listExperiments({ projectId: XP.id }))[0];
    const c = await db.openDB();
    const swapped = await pngOf(16, 12, 99); // build the blob before the transaction opens (awaiting inside would auto-commit it)
    const w = c.transaction('experiments', 'readwrite'); w.objectStore('experiments').put({ ...victim, edgesBlob: swapped }); await tx2p(w);
    const v = await db.verifyArchive();
    assert(!v.ok && v.problems.some(p => p.entity === 'experiment' && p.id === victim.id && p.code === 'edgesSha256'), 'verifyArchive reports the corrupted experiment');
    const e = await throwsNamed(() => db.exportProject(XP.id), 'IntegrityError', 'export refuses a corrupted experiment'); assert(/experiment/.test(e.message), 'message names the experiment');
    const w2 = c.transaction('experiments', 'readwrite'); w2.objectStore('experiments').put(victim); await tx2p(w2);
    assert((await db.verifyArchive()).ok, 'restored → verifies again');
    return 'edges/image tampering, hash removal, dangling refs, range, duplicates, non-PNG all rejected; nothing written; stored corruption detected';
  });

  await t('N14: cascade — deleteImage and deleteProject remove experiments (and only theirs)', async () => {
    const P3 = await db.createProject({ name: 'Cascade' });
    const i1 = await db.addImage({ projectId: P3.id, blob: await pngOf(16, 12, 41), name: 'c1.png', width: 16, height: 12 });
    const i2 = await db.addImage({ projectId: P3.id, blob: await pngOf(16, 12, 42), name: 'c2.png', width: 16, height: 12 });
    await db.saveExperiment(await expRec(i1.id, 41)); await db.saveExperiment(await expRec(i1.id, 43)); const keep = await db.saveExperiment(await expRec(i2.id, 42));
    const others0 = (await db.listExperiments({ projectId: XP.id })).length;
    const c1 = await db.deleteImage(i1.id);
    eq(c1.experiments, 2, 'deleteImage reports 2 experiments');
    eq((await db.listExperiments({ imageId: i1.id })).length, 0, 'image experiments gone'); eq((await db.listExperiments({ imageId: i2.id })).length, 1, 'sibling image experiments kept');
    const c2 = await db.deleteProject(P3.id);
    eq(c2.experiments, 1, 'deleteProject reports the remaining experiment'); eq(await db.getExperiment(keep.id), null, 'project experiment gone');
    eq((await db.listExperiments({ projectId: P3.id })).length, 0, 'no experiments left for the project');
    eq((await db.listExperiments({ projectId: XP.id })).length, others0, 'other projects untouched');
    const hist = (await db.listHistory(2)).find(h => h.action === 'delete' && h.entity === 'project'); eq(hist.detail.experiments, 1, 'history detail counts experiments');
    assert((await db.verifyArchive()).ok, 'archive clean');
    return 'deleteImage: 2 experiments removed; deleteProject: 1 removed; others untouched';
  });

  await t('N15: optional run-geometry fields (scale, maxSide, inputWidth, inputHeight) validated, stored, exported, imported; older records still import', async () => {
    const e = await db.saveExperiment(await expRec(XI1.id, 61, { scale: 2.5, maxSide: 1024, inputWidth: 2560, inputHeight: 1920 }));
    eq(e.scale, 2.5, 'scale'); eq(e.maxSide, 1024, 'maxSide'); eq(e.inputWidth, 2560, 'inputWidth'); eq(e.inputHeight, 1920, 'inputHeight');
    const plain = await db.saveExperiment(await expRec(XI1.id, 62));
    eq(plain.scale, null, 'absent scale stored as null'); eq(plain.maxSide, null, 'absent maxSide null'); eq(plain.inputWidth, null, 'absent inputWidth null');
    const x0 = await count('experiments');
    const bad = async (over, name, m) => { await throwsNamed(async () => db.saveExperiment({ ...(await expRec(XI1.id, 63)), ...over }), name, m); eq(await count('experiments'), x0, m + ': nothing stored'); };
    await bad({ scale: 0.5 }, 'RangeError', 'scale < 1'); await bad({ scale: NaN }, 'RangeError', 'scale NaN'); await bad({ scale: Infinity }, 'RangeError', 'scale Infinity'); await bad({ scale: '2' }, 'RangeError', 'scale string');
    await bad({ maxSide: 63 }, 'RangeError', 'maxSide 63'); await bad({ maxSide: 4097 }, 'RangeError', 'maxSide 4097'); await bad({ maxSide: 512.5 }, 'RangeError', 'maxSide fractional');
    await bad({ inputWidth: 0 }, 'RangeError', 'inputWidth 0'); await bad({ inputHeight: -3 }, 'RangeError', 'inputHeight negative'); await bad({ inputHeight: 1.5 }, 'RangeError', 'inputHeight fractional');
    await db.saveExperiment(await expRec(XI1.id, 64, { maxSide: 64, scale: 1 })); // boundaries accepted
    // export → import keeps them; a package record without them (older experiment) imports with nulls
    const pkg = JSON.parse(await (await db.exportProject(XP.id)).text());
    const exp = pkg.experiments.find(x => x.id === e.id);
    eq(exp.scale, 2.5, 'exported scale'); eq(exp.maxSide, 1024, 'exported maxSide'); eq(exp.inputWidth, 2560, 'exported inputWidth');
    for (const x of pkg.experiments) { if (x.id === plain.id) for (const k of ['scale', 'maxSide', 'inputWidth', 'inputHeight']) delete x[k]; }
    const back = await db.importProject(JSON.stringify(pkg));
    const imp = await db.listExperiments({ projectId: back });
    const ie = imp.find(x => x.importedFrom.id === e.id), ip = imp.find(x => x.importedFrom.id === plain.id);
    eq(ie.scale, 2.5, 'imported scale'); eq(ie.maxSide, 1024, 'imported maxSide'); eq(ie.inputWidth, 2560, 'imported inputWidth'); eq(ie.inputHeight, 1920, 'imported inputHeight');
    eq(ip.scale, null, 'older record: scale null'); eq(ip.maxSide, null, 'older record: maxSide null');
    // tampered values in a package are rejected
    const t1 = JSON.parse(JSON.stringify(pkg)); t1.experiments.find(x => x.id === e.id).scale = 0.1; await importErr(t1, /scale/, 'package scale < 1');
    const t2 = JSON.parse(JSON.stringify(pkg)); t2.experiments.find(x => x.id === e.id).maxSide = 99999; await importErr(t2, /maxSide/, 'package maxSide too large');
    const t3 = JSON.parse(JSON.stringify(pkg)); t3.experiments.find(x => x.id === e.id).inputWidth = -1; await importErr(t3, /inputWidth/, 'package inputWidth negative');
    assert((await db.verifyArchive()).ok, 'archive verifies');
    return 'optional fields stored/exported/imported; 10 invalid values + 3 tampered package values rejected; older record imports with nulls';
  });

  await t('N16: D26 — imageBlob is a bounded PNG preview; imageSha256 = archived original; legacy full-copy records still verify/export/import; 5 experiments grow storage and package by ~ (edges + preview) each', async () => {
    const P4 = await db.createProject({ name: 'D26' });
    const bigBytes = new Uint8Array(4 * 1024 * 1024); for (let o = 0; o < bigBytes.length; o += 65536) crypto.getRandomValues(bigBytes.subarray(o, o + 65536));
    const bigBlob = new Blob([bigBytes], { type: 'image/png' }); // incompressible 4 MB "original" (addImage does not decode)
    const im = await db.addImage({ projectId: P4.id, blob: bigBlob, name: 'big.png', width: 2000, height: 1500 });
    const preview = await pngOf(64, 48, 5), edges = await pngOf(64, 48, 6);
    // validation of the preview
    const bad = async (over, name, m) => throwsNamed(async () => db.saveExperiment({ ...(await expRec(im.id, 70)), ...over }), name, m);
    await bad({ imageBlob: new Blob([new Uint8Array(100)]) }, 'TypeError', 'preview not a PNG');
    await bad({ imageBlob: await pngOf(600, 20, 3) }, 'RangeError', 'preview longer side 600 > 512');
    await bad({ imageBlob: await pngOf(20, 513, 3) }, 'RangeError', 'preview height 513 > 512');
    const huge = new Uint8Array(2 * 1024 * 1024 + 1); huge.set([137, 80, 78, 71, 13, 10, 26, 10]); huge.set([0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0, 0, 1, 0], 8);
    await bad({ imageBlob: new Blob([huge], { type: 'image/png' }) }, 'RangeError', 'preview above 2 MB');
    await db.saveExperiment({ ...(await expRec(im.id, 71)), imageBlob: await pngOf(512, 400, 3) }); // boundary 512 accepted
    // storage + package growth
    const pkg0 = (await (await db.exportProject(P4.id)).size);
    const e0 = (await navigator.storage.estimate()).usage;
    const saved = [];
    for (let i = 0; i < 5; i++) saved.push(await db.saveExperiment({ ...(await expRec(im.id, 80 + i)), imageBlob: preview, edgesBlob: edges }));
    for (const e of saved) { eq(e.imageSha256, im.sha256, 'imageSha256 = original'); eq(e.imagePreviewSha256, await P.sha256Hex(preview), 'preview hash'); }
    await sleep(300);
    const e1 = (await navigator.storage.estimate()).usage;
    const pkg1 = (await (await db.exportProject(P4.id)).size);
    const perExp = preview.size + edges.size;
    const pkgGrowth = pkg1 - pkg0, storGrowth = e1 - e0;
    assert(pkgGrowth < 5 * perExp * 2 + 20000, `package growth ${pkgGrowth} B ~ 5 x (edges+preview)=${5 * perExp} B x 4/3 + JSON, far below the original (${bigBlob.size} B)`);
    assert(pkgGrowth < bigBlob.size / 4, 'package growth well below one original (full copies would add 5 x 4 MB)');
    assert(storGrowth < bigBlob.size, `storage growth ${storGrowth} B (approximate estimate) below one original; full copies would add ~${5 * bigBlob.size} B`);
    // export/import: the original appears once; imported experiments link to the imported original
    const text = await (await db.exportProject(P4.id)).text(); const pkg = JSON.parse(text);
    eq(pkg.images.length, 1, 'one original'); assert(text.length < bigBlob.size * 4 / 3 + 200000, 'package ≈ one original + small experiments');
    const back = await db.importProject(text);
    const imp = await db.listExperiments({ projectId: back }); const impImg = (await db.listImages(back))[0];
    eq(imp.length, 6, 'all experiments imported'); assert(imp.every(x => x.imageSha256 === im.sha256 && x.imageId === impImg.id), 'imageSha256 / imageId link to the imported original');
    // imageSha256 tamper (does not match the original) rejected on import and verifyArchive
    const t1 = JSON.parse(text); t1.experiments[0].imageSha256 = 'a'.repeat(64); await importErr(t1, /does not match the archived original/, 'imageSha256 != original');
    const c = await db.openDB(); const w = c.transaction('experiments', 'readwrite'); w.objectStore('experiments').put({ ...saved[0], imageSha256: 'b'.repeat(64) }); await tx2p(w);
    const v = await db.verifyArchive(); assert(!v.ok && v.problems.some(p => p.entity === 'experiment' && p.id === saved[0].id && p.code === 'imageSha256'), 'verifyArchive flags imageSha256 != original');
    await throwsNamed(() => db.exportProject(P4.id), 'IntegrityError', 'export refuses it');
    const w2 = c.transaction('experiments', 'readwrite'); w2.objectStore('experiments').put(saved[0]); await tx2p(w2);
    // legacy v4 record: full copy in imageBlob, imageSha256 = hash of that copy, no imagePreviewSha256
    const copy = await pngOf(40, 30, 9), copyEdges = await pngOf(40, 30, 10);
    const legacy = { id: 'legacy-exp', projectId: P4.id, imageId: im.id, imageSha256: await P.sha256Hex(copy), imageBlob: copy, edgesSha256: await P.sha256Hex(copyEdges), edgesBlob: copyEdges,
      thresholds: { low: 50, high: 150, blurKsize: 5, blurSigma: 0, L2gradient: false }, edgeFraction: 0.1, timings: { total: 3 }, createdAt: '2025-01-01T00:00:00.000Z', pipelineVersion: 'edge-1', opencv: '4.12.0' };
    const w3 = c.transaction('experiments', 'readwrite'); w3.objectStore('experiments').put(legacy); await tx2p(w3);
    assert((await db.verifyArchive()).ok, 'legacy record verifies');
    const lpkg = JSON.parse(await (await db.exportProject(P4.id)).text());
    const lrec = lpkg.experiments.find(x => x.id === 'legacy-exp'); assert(lrec && !('imagePreviewSha256' in lrec), 'legacy exported as is');
    const lback = await db.importProject(JSON.stringify(lpkg));
    const limp = (await db.listExperiments({ projectId: lback })).find(x => x.importedFrom.id === 'legacy-exp');
    assert(limp && limp.imageSha256 === legacy.imageSha256 && (await P.sha256Hex(limp.imageBlob)) === legacy.imageSha256, 'legacy full copy imported and verified');
    const lt = JSON.parse(JSON.stringify(lpkg)); { const r = lt.experiments.find(x => x.id === 'legacy-exp'); r.imageSha256 = 'c'.repeat(64); } await importErr(lt, /image sha256 mismatch for experiment/, 'legacy copy hash tamper');
    // S2: filtered lists come from byProject / byImage and stay newest first
    const byImg = await db.listExperiments({ imageId: im.id }); const ts = byImg.map(x => x.createdAt);
    eq(ts.join(), [...ts].sort().reverse().join(), 'byImage list newest first'); eq(byImg[0].id, saved[4].id, 'newest saved first');
    // S4: geometry cross-check
    const geo = async over => db.saveExperiment({ ...(await expRec(im.id, 90)), ...over });
    await geo({ scale: 2, maxSide: 1000, inputWidth: 2000, inputHeight: 1500 }); // 2000/1000
    await geo({ scale: 1, maxSide: 4096, inputWidth: 2000, inputHeight: 1500 }); // not downscaled
    await throwsNamed(() => geo({ scale: 1, maxSide: 1000, inputWidth: 2000, inputHeight: 1500 }), 'RangeError', 'inconsistent scale');
    await throwsNamed(() => geo({ scale: 3, maxSide: 4096, inputWidth: 2000, inputHeight: 1500 }), 'RangeError', 'scale without downscale');
    const gt = JSON.parse(text); gt.experiments[0].scale = 2; gt.experiments[0].maxSide = 1000; gt.experiments[0].inputWidth = 2000; gt.experiments[0].inputHeight = 1500; gt.experiments[0].scale = 5;
    await importErr(gt, /inconsistent/, 'import cross-check');
    return `5 experiments: package +${pkgGrowth} B, storage +${storGrowth} B (estimate) vs 4 MB original; legacy v4 copy imports/verifies; imageSha256 tamper rejected`;
  });

  await db.closeDB();
  await rawDelete();
  return results;
}

// ---------------------------------------------------------------------------------------------------------------
let failed = 0;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/__db_test__.html`);
  const results = await page.evaluate(inPage);
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.info ? ' — ' + r.info : ''}`);
  }
  for (const e of pageErrors) { failed++; console.log('FAIL page error — ' + e); }
  console.log(`\n${results.length - failed} passed, ${failed} failed (Chromium ${browser.version()})`);
} catch (e) {
  failed++; console.log('FAIL harness — ' + (e && e.stack || e));
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
