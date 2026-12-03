// IndexedDB worked examples (browser code). Run them all in real Chromium: node knowledge/indexeddb-expert/examples/run-in-chromium.mjs
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const tx2p = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted')); });

// Example 1 + 4: versioned research database with incremental migrations (v1 → v2)
function openResearchDB(name, version, log = () => {}) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, version);
    r.onupgradeneeded = e => {
      const db = r.result, tx = r.transaction;
      log(`upgrade ${e.oldVersion} → ${e.newVersion}`);
      if (e.oldVersion < 1) {
        const im = db.createObjectStore('images', { keyPath: 'id' }); im.createIndex('byProject', 'projectId');
        const an = db.createObjectStore('analyses', { keyPath: 'id' }); an.createIndex('byImage', 'imageId');
      }
      if (e.oldVersion < 2 && version >= 2) {
        db.createObjectStore('history', { keyPath: 'seq', autoIncrement: true });
        // data migration: add a default 'group' to every existing image record
        tx.objectStore('images').openCursor().onsuccess = ev => { const c = ev.target.result; if (!c) return;
          const v = c.value; if (!v.group) { v.group = 'unassigned'; c.update(v); } c.continue(); };
      }
    };
    r.onblocked = () => log('BLOCKED: another connection is still open on the old version');
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { log('versionchange → closing'); db.close(); }; resolve(db); };
    r.onerror = () => reject(r.error);
  });
}
async function sha256(blob) { const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }

// Example 2 + 3: save original image + mask + measurements atomically
async function saveAnalysis(db, { imageId, original, mask, measurements, config }) {
  const [origHash, maskHash] = [await sha256(original), await sha256(mask)];      // prepare BEFORE the transaction
  const t = db.transaction(['images', 'analyses'], 'readwrite');
  t.objectStore('images').put({ id: imageId, projectId: 'p1', original, sha256: origHash, created: new Date().toISOString() });
  t.objectStore('analyses').put({ id: 'a-' + imageId, imageId, mask, maskHash, measurements, config });
  await tx2p(t); return { origHash, maskHash };
}
// Example 5: export + restore with hash verification
async function exportProject(db) {
  const t = db.transaction(['images', 'analyses']); const images = await req2p(t.objectStore('images').getAll()); const analyses = await req2p(t.objectStore('analyses').getAll());
  const enc = async b => ({ type: b.type, b64: btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()))) });
  return JSON.stringify({ schema: 2, images: await Promise.all(images.map(async i => ({ ...i, original: await enc(i.original) }))),
    analyses: await Promise.all(analyses.map(async a => ({ ...a, mask: await enc(a.mask) }))) });
}
async function importProject(db, json) {
  const pkg = JSON.parse(json); const dec = o => new Blob([Uint8Array.from(atob(o.b64), c => c.charCodeAt(0))], { type: o.type });
  const images = pkg.images.map(i => ({ ...i, original: dec(i.original) }));
  for (const i of images) if ((await sha256(i.original)) !== i.sha256) throw new Error('hash mismatch for ' + i.id);
  const t = db.transaction(['images', 'analyses'], 'readwrite');
  images.forEach(i => t.objectStore('images').put(i)); pkg.analyses.forEach(a => t.objectStore('analyses').put({ ...a, mask: dec(a.mask) }));
  await tx2p(t); return images.length;
}
// Example 6: safe reset (close, delete, report blocked)
function resetDatabase(db, name, log) {
  db && db.close();
  return new Promise((res, rej) => { const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => res('deleted'); r.onerror = () => rej(r.error); r.onblocked = () => log('delete blocked — close other tabs'); });
}

async function runAll() {
  const out = []; const log = m => out.push(m); const NAME = 'kb-demo';
  await new Promise(r => { const d = indexedDB.deleteDatabase(NAME); d.onsuccess = d.onerror = r; });
  let db = await openResearchDB(NAME, 1, log);
  const original = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/png' }), mask = new Blob([new Uint8Array([0, 1, 1, 0])], { type: 'image/png' });
  log('saved ' + JSON.stringify(await saveAnalysis(db, { imageId: 'img1', original, mask, measurements: [{ id: 1, area: 412 }], config: { method: 'otsu' } })));
  // second connection stays open on v1 → upgrade to v2 triggers versionchange on it, then succeeds
  const db2 = await openResearchDB(NAME, 2, log); db = db2;
  const img = await req2p(db.transaction('images').objectStore('images').get('img1'));
  log(`after migration: group=${img.group}, original blob size=${img.original.size}, stores=${[...db.objectStoreNames].join(',')}`);
  const pkg = await exportProject(db); log('export bytes ' + pkg.length);
  await resetDatabase(db, NAME, log); log('reset done');
  db = await openResearchDB(NAME, 2, log); log('restored images: ' + await importProject(db, pkg));
  const tampered = pkg.replace(/"sha256":"[0-9a-f]{4}/, '"sha256":"0000');
  try { await importProject(db, tampered); } catch (e) { log('tampered import rejected: ' + e.message); }
  const est = await navigator.storage.estimate(); log(`storage usage ${est.usage} of quota ${est.quota}`);
  await resetDatabase(db, NAME, log);
  return out;
}
