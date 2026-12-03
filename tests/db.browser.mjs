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
