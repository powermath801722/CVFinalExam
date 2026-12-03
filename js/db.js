// db.js — IndexedDB research archive (ESM). Owner: Ledger.
// Contract: docs/architecture.md §4. Design notes: docs/16-indexeddb-research-archive.md, docs/12.
// Sources [D]: MDN IndexedDB API https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API ;
//              Chrome DevTools IndexedDB https://developer.chrome.com/docs/devtools/storage/indexeddb
//
// Rules implemented here:
//  * Incremental migrations by oldVersion (v0→v2 and v1→v2 both work).
//  * Blobs and hashes are prepared BEFORE a transaction opens; inside a transaction only IDB requests are awaited
//    (awaiting other promises would let the transaction auto-commit).
//  * Every write is logged to `history` in the SAME readwrite transaction (atomic).
//  * Originals are immutable: addImage stores the Blob; updateImageMetadata only touches `metadata`.

import { canonicalJSON, sha256Hex } from './provenance.js';

export const DB_NAME = 'microscope-lab';
export const DB_VERSION = 2;
export const APP_VERSION = '1.0.0';
export const PACKAGE_FORMAT = 'msrl';

export const DEFAULT_METADATA = Object.freeze({
  modality: 'unspecified', polarity: 'unknown', channelNote: '', objective: '', na: null, umPerPixel: null,
  calibrationSource: 'none', group: 'unassigned', bioReplicate: '', techReplicate: '', batch: '',
  fieldSelection: '', acquired: '', notes: '',
});

const STORES = ['projects', 'images', 'analyses', 'settings', 'annotations', 'validations', 'history'];

// ---------------------------------------------------------------------------------------------------------------
// Connection management
let dbPromise = null;
const handlers = { onBlocked: null, onVersionChange: null };

function callHandler(name, arg) {
  const fn = handlers[name];
  if (typeof fn === 'function') { try { fn(arg); } catch (e) { console.error(`db.${name} handler failed`, e); } }
}

function upgrade(db, tx, oldVersion) {
  if (oldVersion < 1) {
    const projects = db.createObjectStore('projects', { keyPath: 'id' });
    projects.createIndex('byCreated', 'created');
    const images = db.createObjectStore('images', { keyPath: 'id' });
    images.createIndex('byProject', 'projectId');
    images.createIndex('byGroup', 'metadata.group');
    images.createIndex('bySha', 'sha256');
    const analyses = db.createObjectStore('analyses', { keyPath: 'id' });
    analyses.createIndex('byImage', 'imageId');
    analyses.createIndex('byConfigHash', 'configHash');
    analyses.createIndex('byCreated', 'created');
    db.createObjectStore('settings', { keyPath: 'key' });
  }
  if (oldVersion < 2) {
    const annotations = db.createObjectStore('annotations', { keyPath: 'id' });
    annotations.createIndex('byImage', 'imageId');
    annotations.createIndex('byProject', 'projectId');
    const validations = db.createObjectStore('validations', { keyPath: 'id' });
    validations.createIndex('byImage', 'imageId');
    validations.createIndex('byAnalysis', 'analysisId');
    validations.createIndex('byProject', 'projectId');
    const history = db.createObjectStore('history', { keyPath: 'seq', autoIncrement: true });
    history.createIndex('byTs', 'ts');
    const analyses = tx.objectStore('analyses');
    if (!analyses.indexNames.contains('byProject')) analyses.createIndex('byProject', 'projectId');

    // Data migration (only runs when upgrading an existing v1 database; on v0 the stores are empty).
    // 1) images: fill metadata defaults (keep any existing values; lift a legacy top-level `group`).
    // 2) analyses: backfill projectId from the owning image so the new byProject index covers them.
    if (oldVersion >= 1) {
      const imageProject = new Map();
      tx.objectStore('images').openCursor().onsuccess = ev => {
        const c = ev.target.result;
        if (c) {
          const v = c.value;
          const legacy = {};
          if (v.group != null && (v.metadata == null || v.metadata.group == null)) legacy.group = v.group;
          v.metadata = { ...DEFAULT_METADATA, ...legacy, ...(v.metadata || {}) };
          if (v.migratedFrom == null) v.migratedFrom = oldVersion;
          imageProject.set(v.id, v.projectId);
          c.update(v);
          c.continue();
          return;
        }
        analyses.openCursor().onsuccess = ev2 => {
          const c2 = ev2.target.result;
          if (!c2) return;
          const a = c2.value;
          if (a.projectId == null && imageProject.has(a.imageId)) { a.projectId = imageProject.get(a.imageId); c2.update(a); }
          c2.continue();
        };
      };
    }
  }
}

// Opens (or returns the cached) connection. onBlocked(event): another tab holds an older version open — ask the
// user to close other tabs (the open keeps waiting and completes once they close). onVersionChange(event): another
// tab upgraded or deleted the database; this connection has already been closed — ask the user to reload.
// Handlers persist for later implicit opens (last non-null value wins).
export function openDB({ onBlocked, onVersionChange } = {}) {
  if (onBlocked) handlers.onBlocked = onBlocked;
  if (onVersionChange) handlers.onVersionChange = onVersionChange;
  if (dbPromise) return dbPromise;
  const p = new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
    req.onupgradeneeded = e => upgrade(req.result, req.transaction, e.oldVersion);
    req.onblocked = e => callHandler('onBlocked', e);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = e => {
        db.close();
        if (dbPromise === p) dbPromise = null;
        callHandler('onVersionChange', e);
      };
      db.onclose = () => { if (dbPromise === p) dbPromise = null; }; // abnormal close (e.g. storage cleared)
      resolve(db);
    };
    req.onerror = () => { if (dbPromise === p) dbPromise = null; reject(req.error); };
  });
  dbPromise = p;
  return p;
}

// Close the cached connection (tests, reset).
export async function closeDB() {
  const p = dbPromise;
  dbPromise = null;
  if (p) { try { (await p).close(); } catch { /* open had failed */ } }
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// Runs body(tx) inside one transaction. body may only await IDB requests (req2p). Resolves with body's value after
// `complete`; rejects (and aborts) if body throws, a request fails, or the transaction aborts (e.g. QuotaExceededError).
async function withTx(storeNames, mode, body) {
  const db = await openDB();
  const tx = db.transaction(storeNames, mode);
  let failure = null;
  const done = new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onabort = () => rej(failure || tx.error || new DOMException('Transaction aborted', 'AbortError'));
  });
  done.catch(() => {});
  let value;
  try {
    value = await body(tx);
  } catch (e) {
    failure = e;
    try { tx.abort(); } catch { /* already aborting */ }
    await done.catch(() => {});
    throw e;
  }
  await done;
  return value;
}

function newId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const now = () => new Date().toISOString();

function historyEntry(action, entity, entityId, projectId, detail) {
  return { ts: now(), action, entity, entityId: entityId ?? null, projectId: projectId ?? null, detail: detail ?? null };
}

function notFound(kind, id) {
  const e = new Error(`${kind} not found: ${id}`); e.name = 'NotFoundError'; return e;
}

function isBlob(x) { return typeof Blob !== 'undefined' && x instanceof Blob; }

const byCreated = (a, b) => String(a.created || '').localeCompare(String(b.created || ''));

// ---------------------------------------------------------------------------------------------------------------
// Projects
export async function createProject({ name, description = '' } = {}) {
  if (!name || typeof name !== 'string') throw new TypeError('createProject: name required');
  const rec = { id: newId(), name, description, created: now(), updated: now() };
  await withTx(['projects', 'history'], 'readwrite', async tx => {
    tx.objectStore('history').add(historyEntry('create', 'project', rec.id, rec.id, { name }));
    await req2p(tx.objectStore('projects').add(rec));
  });
  return rec;
}

export async function listProjects() {
  const all = await withTx(['projects'], 'readonly', tx => req2p(tx.objectStore('projects').getAll()));
  return all.sort(byCreated);
}

export async function getProject(id) {
  return (await withTx(['projects'], 'readonly', tx => req2p(tx.objectStore('projects').get(id)))) ?? null;
}

export async function updateProject(id, patch = {}) {
  return withTx(['projects', 'history'], 'readwrite', async tx => {
    const store = tx.objectStore('projects');
    const cur = await req2p(store.get(id));
    if (!cur) throw notFound('project', id);
    const { id: _i, created: _c, ...rest } = patch;
    const next = { ...cur, ...rest, id: cur.id, created: cur.created, updated: now() };
    store.put(next);
    tx.objectStore('history').add(historyEntry('update', 'project', id, id, { fields: Object.keys(rest) }));
    return next;
  });
}

// Cascade: images, analyses, annotations, validations of the project — one transaction.
export async function deleteProject(id) {
  return withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('projects').get(id));
    if (!cur) throw notFound('project', id);
    const imageIds = await req2p(tx.objectStore('images').index('byProject').getAllKeys(id));
    const counts = { images: imageIds.length, analyses: 0, annotations: 0, validations: 0 };
    for (const storeName of ['analyses', 'annotations', 'validations']) {
      const store = tx.objectStore(storeName);
      const keys = new Set(await req2p(store.index('byProject').getAllKeys(id)));
      for (const imgId of imageIds) for (const k of await req2p(store.index('byImage').getAllKeys(imgId))) keys.add(k);
      for (const k of keys) store.delete(k);
      counts[storeName] = keys.size;
    }
    for (const k of imageIds) tx.objectStore('images').delete(k);
    tx.objectStore('projects').delete(id);
    tx.objectStore('history').add(historyEntry('delete', 'project', id, id, { name: cur.name, ...counts }));
    return counts;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Images (originals immutable)
export async function addImage({ projectId, blob, name = 'image', width, height, metadata = {} } = {}) {
  if (!isBlob(blob)) throw new TypeError('addImage: blob must be a Blob');
  const sha256 = await sha256Hex(blob); // before the transaction
  const rec = {
    id: newId(), projectId, name, blob, type: blob.type || 'application/octet-stream', size: blob.size, sha256,
    width: width ?? null, height: height ?? null, metadata: { ...DEFAULT_METADATA, ...metadata }, created: now(),
  };
  await withTx(['projects', 'images', 'history'], 'readwrite', async tx => {
    const p = await req2p(tx.objectStore('projects').get(projectId));
    if (!p) throw notFound('project', projectId);
    tx.objectStore('images').add(rec);
    tx.objectStore('history').add(historyEntry('add', 'image', rec.id, projectId, { name, sha256, size: blob.size }));
  });
  return rec;
}

export async function listImages(projectId) {
  const all = await withTx(['images'], 'readonly', tx => req2p(tx.objectStore('images').index('byProject').getAll(projectId)));
  return all.sort(byCreated);
}

export async function getImage(id) {
  return (await withTx(['images'], 'readonly', tx => req2p(tx.objectStore('images').get(id)))) ?? null;
}

// Only `metadata` changes; blob, sha256, size and dimensions are never touched.
export async function updateImageMetadata(id, metadataPatch = {}) {
  if (metadataPatch === null || typeof metadataPatch !== 'object' || Array.isArray(metadataPatch)) {
    throw new TypeError('updateImageMetadata: patch must be an object');
  }
  return withTx(['images', 'history'], 'readwrite', async tx => {
    const store = tx.objectStore('images');
    const cur = await req2p(store.get(id));
    if (!cur) throw notFound('image', id);
    const next = { ...cur, metadata: { ...DEFAULT_METADATA, ...(cur.metadata || {}), ...metadataPatch }, metadataUpdated: now() };
    store.put(next);
    tx.objectStore('history').add(historyEntry('metadata', 'image', id, cur.projectId, { fields: Object.keys(metadataPatch) }));
    return next;
  });
}

// Deletes the image and everything derived from it (analyses, annotations, validations) in one transaction.
export async function deleteImage(id) {
  return withTx(['images', 'analyses', 'annotations', 'validations', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('images').get(id));
    if (!cur) throw notFound('image', id);
    const counts = {};
    for (const storeName of ['analyses', 'annotations', 'validations']) {
      const store = tx.objectStore(storeName);
      const keys = await req2p(store.index('byImage').getAllKeys(id));
      for (const k of keys) store.delete(k);
      counts[storeName] = keys.length;
    }
    tx.objectStore('images').delete(id);
    tx.objectStore('history').add(historyEntry('delete', 'image', id, cur.projectId, { name: cur.name, sha256: cur.sha256, ...counts }));
    return counts;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Analyses
// rec: { imageId, projectId?, config, configHash?, labelsBlob, count, objects, qc, threshold, scale, width, height,
//        timings, versions, outputHash, note }. configHash defaults to sha256(canonicalJSON(config)); labelsSha256 is
// always computed from labelsBlob (archive integrity). Analysis + history entry are written atomically.
export async function saveAnalysis(rec = {}) {
  if (!rec.imageId) throw new TypeError('saveAnalysis: imageId required');
  if (rec.labelsBlob != null && !isBlob(rec.labelsBlob)) throw new TypeError('saveAnalysis: labelsBlob must be a Blob');
  const configHash = rec.configHash || (rec.config != null ? await sha256Hex(canonicalJSON(rec.config)) : null);
  const labelsSha256 = rec.labelsBlob ? await sha256Hex(rec.labelsBlob) : null;
  const out = {
    ...rec, id: newId(), configHash, labelsSha256, outputHash: rec.outputHash ?? null,
    versions: { schema: DB_VERSION, app: APP_VERSION, ...(rec.versions || {}) }, created: now(),
  };
  await withTx(['images', 'analyses', 'history'], 'readwrite', async tx => {
    const img = await req2p(tx.objectStore('images').get(rec.imageId));
    if (!img) throw notFound('image', rec.imageId);
    out.projectId = img.projectId;
    // history first, then the analysis: if the analysis put fails, the history entry is rolled back too.
    tx.objectStore('history').add(historyEntry('analyse', 'analysis', out.id, img.projectId,
      { imageId: rec.imageId, configHash, outputHash: out.outputHash, count: rec.count ?? null }));
    tx.objectStore('analyses').add(out);
  });
  return out;
}

export async function listAnalyses({ imageId, projectId } = {}) {
  const all = await withTx(['analyses'], 'readonly', tx => {
    const s = tx.objectStore('analyses');
    if (imageId) return req2p(s.index('byImage').getAll(imageId));
    if (projectId) return req2p(s.index('byProject').getAll(projectId));
    return req2p(s.getAll());
  });
  return all.filter(a => !projectId || a.projectId === projectId).sort(byCreated);
}

export async function getAnalysis(id) {
  return (await withTx(['analyses'], 'readonly', tx => req2p(tx.objectStore('analyses').get(id)))) ?? null;
}

// Also deletes validations that reference this analysis.
export async function deleteAnalysis(id) {
  return withTx(['analyses', 'validations', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('analyses').get(id));
    if (!cur) throw notFound('analysis', id);
    const vs = tx.objectStore('validations');
    const vkeys = await req2p(vs.index('byAnalysis').getAllKeys(id));
    for (const k of vkeys) vs.delete(k);
    tx.objectStore('analyses').delete(id);
    tx.objectStore('history').add(historyEntry('delete', 'analysis', id, cur.projectId, { imageId: cur.imageId, validations: vkeys.length }));
    return { validations: vkeys.length };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Annotations (reference masks — human input kept separate from algorithm output)
export async function saveAnnotation({ imageId, projectId, labelsBlob, width, height, source = 'manual', annotator = '', note = '' } = {}) {
  if (!imageId) throw new TypeError('saveAnnotation: imageId required');
  if (!isBlob(labelsBlob)) throw new TypeError('saveAnnotation: labelsBlob must be a Blob');
  const labelsSha256 = await sha256Hex(labelsBlob);
  const rec = { id: newId(), imageId, projectId, labelsBlob, labelsSha256, width: width ?? null, height: height ?? null,
    source, annotator, note, created: now() };
  await withTx(['images', 'annotations', 'history'], 'readwrite', async tx => {
    const img = await req2p(tx.objectStore('images').get(imageId));
    if (!img) throw notFound('image', imageId);
    rec.projectId = img.projectId;
    tx.objectStore('history').add(historyEntry('annotate', 'annotation', rec.id, img.projectId, { imageId, source, labelsSha256 }));
    tx.objectStore('annotations').add(rec);
  });
  return rec;
}

export async function listAnnotations(imageId) {
  const all = await withTx(['annotations'], 'readonly', tx => req2p(tx.objectStore('annotations').index('byImage').getAll(imageId)));
  return all.sort(byCreated);
}

// Also deletes validations that used this annotation as reference.
export async function deleteAnnotation(id) {
  return withTx(['annotations', 'validations', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('annotations').get(id));
    if (!cur) throw notFound('annotation', id);
    const vs = tx.objectStore('validations');
    const related = (await req2p(vs.index('byImage').getAll(cur.imageId))).filter(v => v.annotationId === id);
    for (const v of related) vs.delete(v.id);
    tx.objectStore('annotations').delete(id);
    tx.objectStore('history').add(historyEntry('delete', 'annotation', id, cur.projectId, { imageId: cur.imageId, validations: related.length }));
    return { validations: related.length };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Validations
export async function saveValidation({ imageId, projectId, analysisId = null, annotationId = null, metrics = {} } = {}) {
  if (!imageId) throw new TypeError('saveValidation: imageId required');
  const rec = { id: newId(), imageId, projectId, analysisId, annotationId, metrics, created: now() };
  await withTx(['images', 'validations', 'history'], 'readwrite', async tx => {
    const img = await req2p(tx.objectStore('images').get(imageId));
    if (!img) throw notFound('image', imageId);
    rec.projectId = img.projectId;
    tx.objectStore('history').add(historyEntry('validate', 'validation', rec.id, img.projectId, { imageId, analysisId, annotationId }));
    tx.objectStore('validations').add(rec);
  });
  return rec;
}

export async function listValidations({ projectId, imageId } = {}) {
  const all = await withTx(['validations'], 'readonly', tx => {
    const s = tx.objectStore('validations');
    if (imageId) return req2p(s.index('byImage').getAll(imageId));
    if (projectId) return req2p(s.index('byProject').getAll(projectId));
    return req2p(s.getAll());
  });
  return all.filter(v => !projectId || v.projectId === projectId).sort(byCreated);
}

// ---------------------------------------------------------------------------------------------------------------
// History (append-only audit trail)
export async function logHistory(action, entity, entityId = null, detail = null) {
  const projectId = detail && typeof detail === 'object' && detail.projectId ? detail.projectId : null;
  const e = historyEntry(action, entity, entityId, projectId, detail);
  e.seq = await withTx(['history'], 'readwrite', tx => req2p(tx.objectStore('history').add(e)));
  return e;
}

// Newest first.
export async function listHistory(limit = 200) {
  return withTx(['history'], 'readonly', tx => new Promise((res, rej) => {
    const out = [];
    const r = tx.objectStore('history').openCursor(null, 'prev');
    r.onsuccess = () => { const c = r.result; if (c && out.length < limit) { out.push(c.value); c.continue(); } else res(out); };
    r.onerror = () => rej(r.error);
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Settings
export async function getSetting(key, fallback = undefined) {
  const r = await withTx(['settings'], 'readonly', tx => req2p(tx.objectStore('settings').get(key)));
  return r === undefined ? fallback : r.value;
}

export async function setSetting(key, value) {
  await withTx(['settings'], 'readwrite', tx => req2p(tx.objectStore('settings').put({ key, value, updated: now() })));
  return value;
}

// ---------------------------------------------------------------------------------------------------------------
// Export / import (.msrl.json)
function bytesToBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
async function encodeBlob(blob) {
  return { type: blob.type || 'application/octet-stream', size: blob.size, base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) };
}
function decodeBlob(o, what) {
  if (!o || typeof o.base64 !== 'string') throw new Error(`import: ${what} has no base64 data`);
  let bytes;
  try { bytes = base64ToBytes(o.base64); } catch { throw new Error(`import: ${what} has invalid base64`); }
  return new Blob([bytes], { type: typeof o.type === 'string' ? o.type : 'application/octet-stream' });
}

// Returns a Blob (application/json). Originals are re-hashed first; a mismatch throws (run verifyArchive).
export async function exportProject(projectId) {
  const data = await withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'history'], 'readonly', async tx => {
    const project = await req2p(tx.objectStore('projects').get(projectId));
    if (!project) throw notFound('project', projectId);
    return {
      project,
      images: await req2p(tx.objectStore('images').index('byProject').getAll(projectId)),
      analyses: await req2p(tx.objectStore('analyses').index('byProject').getAll(projectId)),
      annotations: await req2p(tx.objectStore('annotations').index('byProject').getAll(projectId)),
      validations: await req2p(tx.objectStore('validations').index('byProject').getAll(projectId)),
      history: await req2p(tx.objectStore('history').getAll()),
    };
  });
  const images = [];
  for (const im of data.images.sort(byCreated)) {
    const actual = await sha256Hex(im.blob);
    if (actual !== im.sha256) throw new Error(`export: original of image ${im.id} (${im.name}) fails sha256 check`);
    const { blob, ...rest } = im;
    images.push({ ...rest, original: await encodeBlob(blob) });
  }
  const encodeLabelled = async list => {
    const out = [];
    for (const r of list.sort(byCreated)) {
      const { labelsBlob, ...rest } = r;
      out.push({ ...rest, labels: labelsBlob ? await encodeBlob(labelsBlob) : null });
    }
    return out;
  };
  const pkg = {
    format: PACKAGE_FORMAT, schemaVersion: DB_VERSION, appVersion: APP_VERSION, exported: now(),
    project: data.project, images,
    analyses: await encodeLabelled(data.analyses),
    annotations: await encodeLabelled(data.annotations),
    validations: data.validations.sort(byCreated),
    history: data.history.filter(h => h.projectId === projectId),
  };
  await logHistory('export', 'project', projectId, { projectId, images: images.length, analyses: pkg.analyses.length });
  return new Blob([JSON.stringify(pkg)], { type: 'application/json' });
}

// Validates format + schema, verifies sha256 of every original and every labels blob, assigns NEW ids (references
// remapped), writes everything in one transaction and logs history. Returns the new project id. Nothing is written
// if any check fails.
export async function importProject(blobOrText) {
  const text = typeof blobOrText === 'string' ? blobOrText : await blobOrText.text();
  let pkg;
  try { pkg = JSON.parse(text); } catch { throw new Error('import: not valid JSON'); }
  if (!pkg || pkg.format !== PACKAGE_FORMAT) throw new Error('import: not an msrl package (format)');
  if (!Number.isInteger(pkg.schemaVersion) || pkg.schemaVersion < 1 || pkg.schemaVersion > DB_VERSION) {
    throw new Error(`import: unsupported schemaVersion ${pkg.schemaVersion} (this app reads 1..${DB_VERSION})`);
  }
  if (!pkg.project || typeof pkg.project !== 'object' || !Array.isArray(pkg.images)) throw new Error('import: missing project or images');
  const arr = k => (pkg[k] == null ? [] : Array.isArray(pkg[k]) ? pkg[k] : (() => { throw new Error(`import: ${k} must be an array`); })());
  const analysesIn = arr('analyses'), annotationsIn = arr('annotations'), validationsIn = arr('validations'), historyIn = arr('history');
  const HEX64 = /^[0-9a-f]{64}$/;

  const pid = newId();
  const idMap = new Map(); // old id -> new id (all entity kinds; ids are UUIDs so kinds cannot collide)
  const ts = now();

  const images = [];
  for (const im of pkg.images) {
    if (!im || typeof im.id !== 'string') throw new Error('import: image without id');
    if (!HEX64.test(im.sha256 || '')) throw new Error(`import: image ${im.id} has no valid sha256`);
    const blob = decodeBlob(im.original, `image ${im.id}`);
    const actual = await sha256Hex(blob);
    if (actual !== im.sha256) throw new Error(`import: sha256 mismatch for original of image ${im.id} (${im.name})`);
    const id = newId(); idMap.set(im.id, id);
    const { original, ...rest } = im;
    images.push({ ...rest, id, projectId: pid, blob, type: blob.type, size: blob.size,
      metadata: { ...DEFAULT_METADATA, ...(im.metadata || {}) }, importedFrom: { id: im.id } });
  }
  const mapRef = (old, what, required) => {
    if (old == null) { if (required) throw new Error(`import: ${what} missing`); return null; }
    if (!idMap.has(old)) throw new Error(`import: ${what} references unknown id ${old}`);
    return idMap.get(old);
  };
  const labelled = async (list, kind) => {
    const out = [];
    for (const r of list) {
      if (!r || typeof r.id !== 'string') throw new Error(`import: ${kind} without id`);
      let labelsBlob = null;
      if (r.labels) {
        if (!HEX64.test(r.labelsSha256 || '')) throw new Error(`import: ${kind} ${r.id} has no valid labelsSha256`);
        labelsBlob = decodeBlob(r.labels, `${kind} ${r.id}`);
        if ((await sha256Hex(labelsBlob)) !== r.labelsSha256) throw new Error(`import: labels sha256 mismatch for ${kind} ${r.id}`);
      }
      const id = newId(); idMap.set(r.id, id);
      const { labels, ...rest } = r;
      out.push({ ...rest, id, projectId: pid, imageId: mapRef(r.imageId, `${kind} ${r.id} imageId`, true), labelsBlob,
        importedFrom: { id: r.id } });
    }
    return out;
  };
  const analyses = await labelled(analysesIn, 'analysis');
  const annotations = await labelled(annotationsIn, 'annotation');
  const validations = validationsIn.map(v => {
    if (!v || typeof v.id !== 'string') throw new Error('import: validation without id');
    const id = newId(); idMap.set(v.id, id);
    return { ...v, id, projectId: pid, imageId: mapRef(v.imageId, `validation ${v.id} imageId`, true),
      analysisId: mapRef(v.analysisId, `validation ${v.id} analysisId`, false),
      annotationId: mapRef(v.annotationId, `validation ${v.id} annotationId`, false), importedFrom: { id: v.id } };
  });
  idMap.set(pkg.project.id, pid);
  const project = { ...pkg.project, id: pid, imported: ts,
    importedFrom: { id: pkg.project.id ?? null, exported: pkg.exported ?? null, appVersion: pkg.appVersion ?? null, schemaVersion: pkg.schemaVersion } };
  // Imported audit entries keep their original timestamps, are flagged, and point at the new ids.
  const history = historyIn.filter(h => h && typeof h === 'object').map(h => {
    const { seq, ...rest } = h;
    return { ...rest, projectId: pid, entityId: idMap.get(h.entityId) ?? h.entityId ?? null, imported: true };
  });

  await withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'history'], 'readwrite', async tx => {
    tx.objectStore('projects').add(project);
    for (const r of images) tx.objectStore('images').add(r);
    for (const r of analyses) tx.objectStore('analyses').add(r);
    for (const r of annotations) tx.objectStore('annotations').add(r);
    for (const r of validations) tx.objectStore('validations').add(r);
    const hs = tx.objectStore('history');
    for (const h of history) hs.add(h);
    hs.add(historyEntry('import', 'project', pid, pid, { originalId: pkg.project.id ?? null, images: images.length,
      analyses: analyses.length, annotations: annotations.length, validations: validations.length, verified: true }));
  });
  return pid;
}

// Re-hashes every stored original (and labels blob) and compares with the stored hash.
export async function verifyArchive() {
  const data = await withTx(['images', 'analyses', 'annotations'], 'readonly', async tx => ({
    images: await req2p(tx.objectStore('images').getAll()),
    analyses: await req2p(tx.objectStore('analyses').getAll()),
    annotations: await req2p(tx.objectStore('annotations').getAll()),
  }));
  const problems = [];
  const details = { images: 0, analyses: 0, annotations: 0 };
  const check = async (entity, id, blob, expected) => {
    details[entity === 'image' ? 'images' : entity === 'analysis' ? 'analyses' : 'annotations']++;
    if (!isBlob(blob)) { problems.push({ entity, id, expected, actual: null, message: 'blob missing' }); return; }
    let actual;
    try { actual = await sha256Hex(blob); } catch (e) { problems.push({ entity, id, expected, actual: null, message: `unreadable: ${e.message}` }); return; }
    if (actual !== expected) problems.push({ entity, id, expected, actual, message: 'sha256 mismatch' });
  };
  for (const im of data.images) await check('image', im.id, im.blob, im.sha256);
  for (const a of data.analyses) if (a.labelsBlob) await check('analysis', a.id, a.labelsBlob, a.labelsSha256);
  for (const a of data.annotations) if (a.labelsBlob) await check('annotation', a.id, a.labelsBlob, a.labelsSha256);
  const checked = details.images + details.analyses + details.annotations;
  const result = { ok: problems.length === 0, checked, details, problems };
  await logHistory('verify', 'archive', null, { ok: result.ok, checked, problems: problems.length });
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// Storage
export async function storageInfo() {
  const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  let usage = null, quota = null, persisted = false;
  if (s && typeof s.estimate === 'function') { const e = await s.estimate(); usage = e.usage ?? null; quota = e.quota ?? null; }
  if (s && typeof s.persisted === 'function') persisted = await s.persisted();
  const fraction = usage != null && quota ? usage / quota : null;
  return { usage, quota, persisted, fraction, warning: fraction != null && fraction >= 0.8 };
}

export async function requestPersistence() {
  const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!s || typeof s.persist !== 'function') return false;
  try { return await s.persist(); } catch { return false; }
}

// Closes this module's connection, then deletes the database. Rejects Error('blocked') if another connection
// (another tab) keeps it open; the deletion request stays queued and completes once that connection closes.
export async function resetDatabase() {
  await closeDB();
  return new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => resolve('deleted');
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('blocked'));
  });
}

export { STORES };
