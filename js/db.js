// db.js — IndexedDB research archive (ESM). Owner: Ledger.
// Contract: docs/architecture.md §4. Design notes: docs/16-indexeddb-research-archive.md, docs/12.
// Sources [D]: MDN IndexedDB API https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API ;
//              Chrome DevTools IndexedDB https://developer.chrome.com/docs/devtools/storage/indexeddb
//
// Rules implemented here:
//  * Incremental migrations by oldVersion (v0→v4 … v3→v4 all work). v3 adds history.byProject; v4 adds the
//    `experiments` store (Edge Lab, decision D23).
//  * Blobs and hashes are prepared BEFORE a transaction opens; inside a transaction only IDB requests are awaited
//    (awaiting other promises would let the transaction auto-commit).
//  * Every write is logged to `history` in the SAME readwrite transaction (atomic).
//  * Originals are immutable: addImage stores the Blob; updateImageMetadata only touches `metadata`.

import { canonicalJSON, sha256Hex } from './provenance.js';
import { pngBlobToLabels } from './labels.js';

export const DB_NAME = 'microscope-lab';
export const DB_VERSION = 4;
export const APP_VERSION = '1.1.0';
export const PACKAGE_FORMAT = 'msrl';

export const DEFAULT_METADATA = Object.freeze({
  modality: 'unspecified', polarity: 'unknown', channelNote: '', objective: '', na: null, umPerPixel: null,
  calibrationSource: 'none', group: 'unassigned', bioReplicate: '', techReplicate: '', batch: '',
  fieldSelection: '', acquired: '', notes: '',
});

const STORES = ['projects', 'images', 'analyses', 'settings', 'annotations', 'validations', 'history', 'experiments'];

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
  if (oldVersion < 3) {
    // v3: history.byProject (export no longer scans the whole audit trail). Existing entries already carry projectId
    // (null for global entries) and are indexed automatically by createIndex.
    const history = tx.objectStore('history');
    if (!history.indexNames.contains('byProject')) history.createIndex('byProject', 'projectId');
  }
  if (oldVersion < 4) {
    // v4: Edge Lab experiments (docs/architecture.md §7.3, D23). A new store: no existing record is touched.
    const experiments = db.createObjectStore('experiments', { keyPath: 'id' });
    experiments.createIndex('byCreatedAt', 'createdAt');
    experiments.createIndex('byImage', 'imageId');
    experiments.createIndex('byProject', 'projectId');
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

const named = (name, message, props) => { const e = new Error(message); e.name = name; return props ? Object.assign(e, props) : e; };
const isPlainObject = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const HEX64 = /^[0-9a-f]{64}$/;
const mb = n => (n / 1048576).toFixed(1);

// Size/shape limits. `maxPackageBytes` is bound by the engine's maximum string length (V8: 2^29-24 ≈ 536M chars):
// a package is one JSON string, ~4/3 of the raw bytes of all originals + labels. Tests may lower values.
export const LIMITS = {
  maxPackageBytes: 400 * 1024 * 1024, // export/import ceiling (package characters) → ≈ 300 MB of originals + labels
  maxStringChars: 1024 * 1024,        // any non-blob string inside an imported record
  maxNameChars: 1000,                 // project / image names
  maxRecords: 100000,                 // images, analyses, annotations, validations per package
  maxHistory: 100000,                 // history entries per package
  maxDepth: 64,                       // JSON nesting inside an imported record
  previewMaxSide: 512,                // experiment imageBlob (PNG preview): longer side in px (D26)
  previewMaxBytes: 2 * 1024 * 1024,   // experiment imageBlob size cap
};

function requireId(id, what) {
  if (typeof id !== 'string' || id === '') throw new TypeError(`${what}: id must be a non-empty string`);
  return id;
}
// Name: non-empty after trimming; stored trimmed.
function checkName(v, what) {
  if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${what}: name must be a non-empty string`);
  const t = v.trim();
  if (t.length > LIMITS.maxNameChars) throw new RangeError(`${what}: name longer than ${LIMITS.maxNameChars} characters`);
  return t;
}
function checkDim(v, what) {
  if (v == null) return null;
  if (!Number.isInteger(v) || v <= 0) throw new TypeError(`${what} must be a positive integer (got ${String(v)})`);
  return v;
}
const META_STRINGS = ['modality', 'polarity', 'channelNote', 'objective', 'calibrationSource', 'group', 'bioReplicate',
  'techReplicate', 'batch', 'fieldSelection', 'acquired', 'notes'];
// Validates (and returns a copy without undefined-valued keys of) an image-metadata object or patch.
function checkMetadata(m, what) {
  if (!isPlainObject(m)) throw new TypeError(`${what}: metadata must be a plain object`);
  const out = {};
  for (const [k, v] of Object.entries(m)) if (v !== undefined) out[k] = v;
  for (const k of META_STRINGS) if (k in out && typeof out[k] !== 'string') throw new TypeError(`${what}: metadata.${k} must be a string`);
  if ('group' in out && !out.group.trim()) throw new TypeError(`${what}: metadata.group must not be empty`);
  for (const k of ['umPerPixel', 'na']) {
    if (k in out && out[k] !== null && !(typeof out[k] === 'number' && Number.isFinite(out[k]) && out[k] > 0)) {
      throw new TypeError(`${what}: metadata.${k} must be a finite number > 0 or null`);
    }
  }
  return out;
}
function checkFilter(opts, key, what) {
  if (!isPlainObject(opts)) throw new TypeError(`${what}: options must be an object`);
  if (!Object.hasOwn(opts, key)) return undefined;
  return requireId(opts[key], `${what}.${key}`); // a present-but-empty filter must not silently mean "everything"
}
// Non-negative safe integer or null/undefined (analysis `count`).
function checkCount(v, what) {
  if (v != null && !(Number.isSafeInteger(v) && v >= 0)) throw new TypeError(`${what}: count must be a non-negative safe integer`);
}
// Validation metrics: exactly the keys js/validation.js produces. Numeric keys: finite number or null; `empty`: one of
// both|pred|ref|none; `matched`: array of { p, r (non-negative integers), iou (finite number) }. Unknown keys are rejected
// (a new metric must be added here deliberately). Returns the metrics unchanged.
export const METRIC_NUMBER_KEYS = Object.freeze(['dice', 'iou', 'precision', 'recall', 'objTP', 'objFP', 'objFN', 'objPrecision',
  'objRecall', 'objF1', 'dsb', 'merges', 'splits', 'countPred', 'countRef', 'countError', 'boundaryF1', 'pixTP', 'pixFP', 'pixFN']);
function checkMetrics(m, what) {
  if (!isPlainObject(m)) throw new TypeError(`${what}: metrics must be a plain object`);
  for (const [k, v] of Object.entries(m)) {
    if (METRIC_NUMBER_KEYS.includes(k)) {
      if (v !== null && !(typeof v === 'number' && Number.isFinite(v))) throw new TypeError(`${what}: metrics.${k} must be a finite number or null`);
    } else if (k === 'empty') {
      if (!['both', 'pred', 'ref', 'none'].includes(v)) throw new TypeError(`${what}: metrics.empty must be both|pred|ref|none`);
    } else if (k === 'matched') {
      if (!Array.isArray(v) || v.length > LIMITS.maxRecords * 10 || !v.every(x => isPlainObject(x) && Number.isSafeInteger(x.p) && x.p >= 0
        && Number.isSafeInteger(x.r) && x.r >= 0 && typeof x.iou === 'number' && Number.isFinite(x.iou))) {
        throw new TypeError(`${what}: metrics.matched must be an array of { p, r, iou }`);
      }
    } else throw new TypeError(`${what}: unknown metric "${k.slice(0, 40)}"`);
  }
  return m;
}
const withoutUndefined = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const byCreated = (a, b) => String(a.created || '').localeCompare(String(b.created || ''));

// ---------------------------------------------------------------------------------------------------------------
// Projects
export async function createProject({ name, description = '' } = {}) {
  name = checkName(name, 'createProject');
  if (typeof description !== 'string') throw new TypeError('createProject: description must be a string');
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
  requireId(id, 'getProject');
  return (await withTx(['projects'], 'readonly', tx => req2p(tx.objectStore('projects').get(id)))) ?? null;
}

export async function updateProject(id, patch = {}) {
  requireId(id, 'updateProject');
  if (!isPlainObject(patch)) throw new TypeError('updateProject: patch must be a plain object');
  patch = withoutUndefined(patch);
  if ('name' in patch) patch.name = checkName(patch.name, 'updateProject');
  if ('description' in patch && typeof patch.description !== 'string') throw new TypeError('updateProject: description must be a string');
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

// Cascade: images, analyses, annotations, validations, experiments of the project — one transaction.
export async function deleteProject(id) {
  requireId(id, 'deleteProject');
  return withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'experiments', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('projects').get(id));
    if (!cur) throw notFound('project', id);
    const imageIds = await req2p(tx.objectStore('images').index('byProject').getAllKeys(id));
    const counts = { images: imageIds.length, analyses: 0, annotations: 0, validations: 0, experiments: 0 };
    for (const storeName of ['analyses', 'annotations', 'validations', 'experiments']) {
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
  requireId(projectId, 'addImage projectId');
  if (!isBlob(blob)) throw new TypeError('addImage: blob must be a Blob');
  name = checkName(name, 'addImage');
  width = checkDim(width, 'addImage: width'); height = checkDim(height, 'addImage: height');
  const meta = checkMetadata(metadata ?? {}, 'addImage');
  const sha256 = await sha256Hex(blob); // before the transaction
  const rec = {
    id: newId(), projectId, name, blob, type: blob.type || 'application/octet-stream', size: blob.size, sha256,
    width, height, metadata: { ...DEFAULT_METADATA, ...meta }, created: now(),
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
  requireId(projectId, 'listImages');
  const all = await withTx(['images'], 'readonly', tx => req2p(tx.objectStore('images').index('byProject').getAll(projectId)));
  return all.sort(byCreated);
}

export async function getImage(id) {
  requireId(id, 'getImage');
  return (await withTx(['images'], 'readonly', tx => req2p(tx.objectStore('images').get(id)))) ?? null;
}

// Only `metadata` changes; blob, sha256, size and dimensions are never touched.
export async function updateImageMetadata(id, metadataPatch = {}) {
  requireId(id, 'updateImageMetadata');
  if (!isPlainObject(metadataPatch)) throw new TypeError('updateImageMetadata: patch must be an object');
  metadataPatch = checkMetadata(metadataPatch, 'updateImageMetadata');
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

// Deletes the image and everything derived from it (analyses, annotations, validations, experiments) in one transaction.
export async function deleteImage(id) {
  requireId(id, 'deleteImage');
  return withTx(['images', 'analyses', 'annotations', 'validations', 'experiments', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('images').get(id));
    if (!cur) throw notFound('image', id);
    const counts = {};
    for (const storeName of ['analyses', 'annotations', 'validations', 'experiments']) {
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
// rec: { imageId, config (plain object, required), labelsBlob, count, objects, qc, threshold, scale, width, height,
//        timings, versions, outputHash, note }. configHash is ALWAYS derived here as sha256(canonicalJSON(config)) — a
// caller-supplied configHash/labelsSha256/id/projectId/created is ignored. When labelsBlob and outputHash are both
// given, outputHash must equal sha256 of the decoded Int32 label array (else IntegrityError) — this is exactly what
// import re-verifies, so every saved analysis is guaranteed to survive export → import.
// Analysis + history entry are written atomically.

// Integrity problems of one stored/packaged analysis: [{ code, message }]. Used by export, verifyArchive and import.
async function analysisProblems(a) {
  const problems = [];
  if (!isPlainObject(a.config)) {
    problems.push({ code: 'config', message: 'config missing or not an object' });
  } else {
    try {
      if (a.configHash !== await sha256Hex(canonicalJSON(a.config))) problems.push({ code: 'configHash', message: 'configHash mismatch' });
    } catch (e) { problems.push({ code: 'config', message: `config cannot be canonicalised (${e.message})` }); }
  }
  if (a.outputHash != null && !HEX64.test(a.outputHash)) problems.push({ code: 'outputHash', message: 'outputHash is not a sha256 hex string' });
  if (a.labelsBlob != null) {
    if (!isBlob(a.labelsBlob)) { problems.push({ code: 'labels', message: 'labels blob missing' }); return problems; }
    let actual = null;
    try { actual = await sha256Hex(a.labelsBlob); } catch (e) { problems.push({ code: 'labels', message: `labels unreadable (${e.message})` }); return problems; }
    if (actual !== a.labelsSha256) { problems.push({ code: 'labelsSha256', message: 'labels sha256 mismatch', expected: a.labelsSha256, actual }); return problems; }
    if (a.outputHash != null && HEX64.test(a.outputHash)) {
      try {
        const { labels } = await pngBlobToLabels(a.labelsBlob, { mode: 'rgb24' });
        if ((await sha256Hex(labels)) !== a.outputHash) problems.push({ code: 'outputHash', message: 'outputHash mismatch (does not match the decoded label array)' });
      } catch (e) { problems.push({ code: 'labels', message: `labels cannot be decoded for outputHash check (${e.message})` }); }
    }
  }
  return problems;
}

export async function saveAnalysis(rec = {}) {
  if (!isPlainObject(rec)) throw new TypeError('saveAnalysis: record must be a plain object');
  requireId(rec.imageId, 'saveAnalysis imageId');
  if (!isPlainObject(rec.config)) throw new TypeError('saveAnalysis: config (plain object) required');
  if (rec.labelsBlob != null && !isBlob(rec.labelsBlob)) throw new TypeError('saveAnalysis: labelsBlob must be a Blob');
  checkDim(rec.width, 'saveAnalysis: width'); checkDim(rec.height, 'saveAnalysis: height');
  checkCount(rec.count, 'saveAnalysis');
  if (rec.outputHash != null && !HEX64.test(rec.outputHash)) throw new TypeError('saveAnalysis: outputHash must be a sha256 hex string');
  const configHash = await sha256Hex(canonicalJSON(rec.config)); // throws TypeError for non-canonicalisable configs
  const labelsSha256 = rec.labelsBlob ? await sha256Hex(rec.labelsBlob) : null;
  const out = {
    ...rec, id: newId(), configHash, labelsSha256, outputHash: rec.outputHash ?? null,
    versions: { schema: DB_VERSION, app: APP_VERSION, ...(rec.versions || {}) }, created: now(),
  };
  if (rec.labelsBlob && rec.outputHash != null) {
    const bad = (await analysisProblems(out)).find(p => p.code === 'outputHash' || p.code === 'labels');
    if (bad) throw named('IntegrityError', `saveAnalysis: ${bad.message}`, { code: bad.code });
  }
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

// Filters: a key that is present must be a non-empty string (TypeError otherwise) — `{ imageId: undefined }` never
// silently means "all analyses".
export async function listAnalyses(opts = {}) {
  const imageId = checkFilter(opts, 'imageId', 'listAnalyses'), projectId = checkFilter(opts, 'projectId', 'listAnalyses');
  const all = await withTx(['analyses'], 'readonly', tx => {
    const s = tx.objectStore('analyses');
    if (imageId) return req2p(s.index('byImage').getAll(imageId));
    if (projectId) return req2p(s.index('byProject').getAll(projectId));
    return req2p(s.getAll());
  });
  return all.filter(a => !projectId || a.projectId === projectId).sort(byCreated);
}

export async function getAnalysis(id) {
  requireId(id, 'getAnalysis');
  return (await withTx(['analyses'], 'readonly', tx => req2p(tx.objectStore('analyses').get(id)))) ?? null;
}

// Also deletes validations that reference this analysis.
export async function deleteAnalysis(id) {
  requireId(id, 'deleteAnalysis');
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
  requireId(imageId, 'saveAnnotation imageId');
  if (!isBlob(labelsBlob)) throw new TypeError('saveAnnotation: labelsBlob must be a Blob');
  width = checkDim(width, 'saveAnnotation: width'); height = checkDim(height, 'saveAnnotation: height');
  for (const [k, v] of [['source', source], ['annotator', annotator], ['note', note]]) {
    if (typeof v !== 'string') throw new TypeError(`saveAnnotation: ${k} must be a string`);
  }
  const labelsSha256 = await sha256Hex(labelsBlob);
  const rec = { id: newId(), imageId, projectId, labelsBlob, labelsSha256, width, height, source, annotator, note, created: now() };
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
  requireId(imageId, 'listAnnotations');
  const all = await withTx(['annotations'], 'readonly', tx => req2p(tx.objectStore('annotations').index('byImage').getAll(imageId)));
  return all.sort(byCreated);
}

// Also deletes validations that used this annotation as reference.
export async function deleteAnnotation(id) {
  requireId(id, 'deleteAnnotation');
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
// Validations. analysisId / annotationId, when given, must exist and belong to the same image (NotFoundError / TypeError).
export async function saveValidation({ imageId, projectId, analysisId = null, annotationId = null, metrics = {} } = {}) {
  requireId(imageId, 'saveValidation imageId');
  if (analysisId !== null) requireId(analysisId, 'saveValidation analysisId');
  if (annotationId !== null) requireId(annotationId, 'saveValidation annotationId');
  checkMetrics(metrics, 'saveValidation');
  const rec = { id: newId(), imageId, projectId, analysisId, annotationId, metrics, created: now() };
  await withTx(['images', 'analyses', 'annotations', 'validations', 'history'], 'readwrite', async tx => {
    const img = await req2p(tx.objectStore('images').get(imageId));
    if (!img) throw notFound('image', imageId);
    for (const [store, id, kind] of [['analyses', analysisId, 'analysis'], ['annotations', annotationId, 'annotation']]) {
      if (id === null) continue;
      const ref = await req2p(tx.objectStore(store).get(id));
      if (!ref) throw notFound(kind, id);
      if (ref.imageId !== imageId) throw new TypeError(`saveValidation: ${kind} ${id} belongs to a different image`);
    }
    rec.projectId = img.projectId;
    tx.objectStore('history').add(historyEntry('validate', 'validation', rec.id, img.projectId, { imageId, analysisId, annotationId }));
    tx.objectStore('validations').add(rec);
  });
  return rec;
}

export async function listValidations(opts = {}) {
  const imageId = checkFilter(opts, 'imageId', 'listValidations'), projectId = checkFilter(opts, 'projectId', 'listValidations');
  const all = await withTx(['validations'], 'readonly', tx => {
    const s = tx.objectStore('validations');
    if (imageId) return req2p(s.index('byImage').getAll(imageId));
    if (projectId) return req2p(s.index('byProject').getAll(projectId));
    return req2p(s.getAll());
  });
  return all.filter(v => !projectId || v.projectId === projectId).sort(byCreated);
}

// ---------------------------------------------------------------------------------------------------------------
// Experiments (Edge Lab; masterclass slide 8, docs/architecture.md §7.3, D23)
// Record: { id, projectId, imageId, imageSha256, imageBlob, edgesSha256, edgesBlob (PNG), thresholds {low, high, blurKsize,
//   blurSigma, L2gradient}, edgeFraction, timings, createdAt (ISO), pipelineVersion, opencv, and optional (null when
//   absent) scale ≥ 1, maxSide 64–4096, inputWidth, inputHeight }.
// D26: imageBlob is a PNG PREVIEW of the processed input (longer side <= LIMITS.previewMaxSide, <= LIMITS.previewMaxBytes) —
// never a copy of the archived original. projectId and imageSha256 are ALWAYS taken from the archived image (imageSha256 =
// the original's sha256; the original stays in `images`); imagePreviewSha256 / edgesSha256 are computed here from the blobs.
// Caller values for any of these are ignored. LEGACY v4 records (no imagePreviewSha256) hold a full copy in imageBlob with
// imageSha256 = sha256 of that blob; they still verify, export and import. Experiment + history are one transaction.
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
async function isPngBlob(blob) {
  if (!isBlob(blob) || blob.size < PNG_SIGNATURE.length) return false;
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return PNG_SIGNATURE.every((b, i) => head[i] === b);
}
// Width/height from the IHDR chunk (bytes 16..23, big-endian) of a blob that already passed isPngBlob.
async function pngDimensions(blob) {
  if (blob.size < 24) return null;
  const d = new DataView(await blob.slice(0, 24).arrayBuffer());
  return { width: d.getUint32(16), height: d.getUint32(20) };
}
// Preview rules (D26): PNG, <= previewMaxBytes, longer side <= previewMaxSide. Returns a message or null.
async function previewProblem(blob) {
  if (!(await isPngBlob(blob))) return 'preview is not a PNG';
  if (blob.size > LIMITS.previewMaxBytes) return `preview is ${mb(blob.size)} MB, above the ${mb(LIMITS.previewMaxBytes)} MB cap`;
  const dim = await pngDimensions(blob);
  if (!dim || dim.width < 1 || dim.height < 1 || Math.max(dim.width, dim.height) > LIMITS.previewMaxSide) {
    return `preview is ${dim ? `${dim.width}×${dim.height}` : 'unreadable'}, longer side must be <= ${LIMITS.previewMaxSide} px`;
  }
  return null;
}
const THRESHOLD_KEYS = ['low', 'high', 'blurKsize', 'blurSigma', 'L2gradient'];
const finiteIn = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
// Validates the scalar fields of an experiment (thresholds, edgeFraction, timings, pipelineVersion, opencv). Ranges follow
// MSRLPipeline.edgeDetect (architecture §7.1): low/high 0–500 with high ≥ low, blurKsize odd 1–31, blurSigma 0–10.
// Returns normalised copies; throws TypeError/RangeError.
function checkExperimentFields(r, what) {
  const th = r.thresholds;
  if (!isPlainObject(th)) throw new TypeError(`${what}: thresholds must be a plain object`);
  for (const k of Object.keys(th)) if (!THRESHOLD_KEYS.includes(k)) throw new TypeError(`${what}: unknown threshold "${k.slice(0, 40)}"`);
  for (const k of THRESHOLD_KEYS) if (!(k in th)) throw new TypeError(`${what}: thresholds.${k} missing`);
  if (!finiteIn(th.low, 0, 500)) throw new RangeError(`${what}: thresholds.low must be a number in 0..500`);
  if (!finiteIn(th.high, 0, 500)) throw new RangeError(`${what}: thresholds.high must be a number in 0..500`);
  if (th.high < th.low) throw new RangeError(`${what}: thresholds.high must be >= thresholds.low`);
  if (!Number.isInteger(th.blurKsize) || th.blurKsize < 1 || th.blurKsize > 31 || th.blurKsize % 2 === 0) throw new RangeError(`${what}: thresholds.blurKsize must be an odd integer in 1..31`);
  if (!finiteIn(th.blurSigma, 0, 10)) throw new RangeError(`${what}: thresholds.blurSigma must be a number in 0..10`);
  if (typeof th.L2gradient !== 'boolean') throw new TypeError(`${what}: thresholds.L2gradient must be a boolean`);
  if (!finiteIn(r.edgeFraction, 0, 1)) throw new RangeError(`${what}: edgeFraction must be a number in 0..1`);
  const timings = r.timings ?? {};
  if (!isPlainObject(timings)) throw new TypeError(`${what}: timings must be a plain object`);
  const tk = Object.keys(timings);
  if (tk.length > 32) throw new RangeError(`${what}: timings has more than 32 entries`);
  for (const k of tk) if (!finiteIn(timings[k], 0, Number.MAX_SAFE_INTEGER)) throw new TypeError(`${what}: timings.${k.slice(0, 40)} must be a finite number >= 0`);
  for (const k of ['pipelineVersion', 'opencv']) {
    const v = r[k];
    if (v != null && (typeof v !== 'string' || v.length > LIMITS.maxNameChars)) throw new TypeError(`${what}: ${k} must be a string of at most ${LIMITS.maxNameChars} characters`);
  }
  // Optional run-geometry fields (absent/null in experiments saved before they existed): scale ≥ 1, maxSide 64–4096,
  // inputWidth/inputHeight positive integers. Stored as null when absent.
  if (r.scale != null && !(typeof r.scale === 'number' && Number.isFinite(r.scale) && r.scale >= 1)) throw new RangeError(`${what}: scale must be a finite number >= 1`);
  if (r.maxSide != null && !(Number.isInteger(r.maxSide) && r.maxSide >= 64 && r.maxSide <= 4096)) throw new RangeError(`${what}: maxSide must be an integer in 64..4096`);
  for (const k of ['inputWidth', 'inputHeight']) {
    if (r[k] != null && !(Number.isSafeInteger(r[k]) && r[k] > 0)) throw new RangeError(`${what}: ${k} must be a positive integer`);
  }
  // Cross-check (S4): when all four are present, scale must match the analysis downscale
  // max(inputWidth, inputHeight) / min(maxSide, max(inputWidth, inputHeight)) within 2 % (the pipeline rounds the resized sides).
  if (r.scale != null && r.maxSide != null && r.inputWidth != null && r.inputHeight != null) {
    const big = Math.max(r.inputWidth, r.inputHeight), expected = big / Math.min(r.maxSide, big);
    if (Math.abs(r.scale - expected) > 0.02 * expected) throw new RangeError(`${what}: scale ${r.scale} is inconsistent with inputWidth/inputHeight/maxSide (expected about ${+expected.toFixed(4)})`);
  }
  return {
    thresholds: Object.fromEntries(THRESHOLD_KEYS.map(k => [k, th[k]])), edgeFraction: r.edgeFraction, timings: { ...timings },
    pipelineVersion: r.pipelineVersion ?? null, opencv: r.opencv ?? null,
    scale: r.scale ?? null, maxSide: r.maxSide ?? null, inputWidth: r.inputWidth ?? null, inputHeight: r.inputHeight ?? null,
  };
}

// Integrity problems of one stored/packaged experiment: [{ code, message, expected?, actual? }]. Used by export,
// verifyArchive and import. originalSha (optional) = sha256 of the archived original the experiment points at; when given,
// a new-format record's imageSha256 must equal it. New format = has imagePreviewSha256 (D26); legacy = full copy in imageBlob.
async function experimentProblems(e, originalSha) {
  const problems = [];
  const preview = e.imagePreviewSha256 != null;
  const blobChecks = [['imageBlob', preview ? 'imagePreviewSha256' : 'imageSha256', preview ? 'image preview' : 'image'], ['edgesBlob', 'edgesSha256', 'edges']];
  for (const [blobKey, shaKey, label] of blobChecks) {
    if (!HEX64.test(e[shaKey] || '')) { problems.push({ code: shaKey, message: `${shaKey} is not a sha256 hex string` }); continue; }
    if (!isBlob(e[blobKey])) { problems.push({ code: blobKey, message: `${label} blob missing` }); continue; }
    let actual;
    try { actual = await sha256Hex(e[blobKey]); } catch (err) { problems.push({ code: blobKey, message: `${label} blob unreadable (${err.message})` }); continue; }
    if (actual !== e[shaKey]) problems.push({ code: shaKey, message: `${label} sha256 mismatch`, expected: e[shaKey], actual });
  }
  if (preview) {
    if (!HEX64.test(e.imageSha256 || '')) problems.push({ code: 'imageSha256', message: 'imageSha256 is not a sha256 hex string' });
    else if (originalSha != null && e.imageSha256 !== originalSha) problems.push({ code: 'imageSha256', message: 'imageSha256 does not match the archived original', expected: originalSha, actual: e.imageSha256 });
    if (isBlob(e.imageBlob)) { const m = await previewProblem(e.imageBlob); if (m) problems.push({ code: 'imageBlob', message: m }); }
  }
  if (isBlob(e.edgesBlob) && !(await isPngBlob(e.edgesBlob))) problems.push({ code: 'edgesBlob', message: 'edges blob is not a PNG' });
  return problems;
}

// Last createdAt handed out by this module instance: createdAt is strictly increasing within a page so byCreatedAt order
// is deterministic even for two saves in the same millisecond.
let lastExperimentTs = 0;
function experimentTimestamp() {
  let t = Date.now();
  if (t <= lastExperimentTs) t = lastExperimentTs + 1;
  lastExperimentTs = t;
  return new Date(t).toISOString();
}

export async function saveExperiment(rec = {}) {
  if (!isPlainObject(rec)) throw new TypeError('saveExperiment: record must be a plain object');
  requireId(rec.imageId, 'saveExperiment imageId');
  if (rec.projectId != null) requireId(rec.projectId, 'saveExperiment projectId');
  if (!isBlob(rec.imageBlob)) throw new TypeError('saveExperiment: imageBlob must be a Blob (a PNG preview of the processed input)');
  if (!isBlob(rec.edgesBlob)) throw new TypeError('saveExperiment: edgesBlob must be a Blob');
  { const m = await previewProblem(rec.imageBlob); if (m) throw (m.includes('cap') || m.includes('longer side') ? new RangeError(`saveExperiment: imageBlob ${m}`) : new TypeError(`saveExperiment: imageBlob ${m}`)); }
  if (!(await isPngBlob(rec.edgesBlob))) throw new TypeError('saveExperiment: edgesBlob must be a PNG');
  const fields = checkExperimentFields(rec, 'saveExperiment');
  const imagePreviewSha256 = await sha256Hex(rec.imageBlob); // before the transaction
  const edgesSha256 = await sha256Hex(rec.edgesBlob);
  const out = {
    id: newId(), projectId: null, imageId: rec.imageId, imageSha256: null, imagePreviewSha256, imageBlob: rec.imageBlob, edgesSha256, edgesBlob: rec.edgesBlob,
    ...fields, createdAt: experimentTimestamp(),
  };
  await withTx(['images', 'experiments', 'history'], 'readwrite', async tx => {
    const img = await req2p(tx.objectStore('images').get(rec.imageId));
    if (!img) throw notFound('image', rec.imageId);
    if (rec.projectId != null && rec.projectId !== img.projectId) throw new TypeError(`saveExperiment: image ${rec.imageId} does not belong to project ${rec.projectId}`);
    out.projectId = img.projectId;
    out.imageSha256 = img.sha256; // provenance link: the archived original's hash (never supplied by the caller)
    // history first, then the experiment: if the experiment add fails, the history entry is rolled back too.
    tx.objectStore('history').add(historyEntry('experiment', 'experiment', out.id, img.projectId,
      { imageId: rec.imageId, thresholds: out.thresholds, edgeFraction: out.edgeFraction, imageSha256: out.imageSha256, imagePreviewSha256, edgesSha256 }));
    tx.objectStore('experiments').add(out);
  });
  return out;
}

// Newest first. Unfiltered: byCreatedAt cursor; with a filter: the byImage / byProject index, then sorted. Filters (all optional; a key that is present must be a non-empty
// string): { projectId } and/or { imageId }.
export async function listExperiments(opts = {}) {
  const imageId = checkFilter(opts, 'imageId', 'listExperiments'), projectId = checkFilter(opts, 'projectId', 'listExperiments');
  if (!imageId && !projectId) {
    return withTx(['experiments'], 'readonly', tx => new Promise((res, rej) => {
      const out = [];
      const r = tx.objectStore('experiments').index('byCreatedAt').openCursor(null, 'prev');
      r.onsuccess = () => { const c = r.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
      r.onerror = () => rej(r.error);
    }));
  }
  // Filtered: read the narrow index (cost ~ result size), then order by createdAt desc (strictly increasing per page; id breaks ties).
  const all = await withTx(['experiments'], 'readonly', tx => {
    const s = tx.objectStore('experiments');
    return imageId ? req2p(s.index('byImage').getAll(imageId)) : req2p(s.index('byProject').getAll(projectId));
  });
  return all.filter(v => (!imageId || v.imageId === imageId) && (!projectId || v.projectId === projectId))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.id).localeCompare(String(a.id)));
}

export async function getExperiment(id) {
  requireId(id, 'getExperiment');
  return (await withTx(['experiments'], 'readonly', tx => req2p(tx.objectStore('experiments').get(id)))) ?? null;
}

export async function deleteExperiment(id) {
  requireId(id, 'deleteExperiment');
  return withTx(['experiments', 'history'], 'readwrite', async tx => {
    const cur = await req2p(tx.objectStore('experiments').get(id));
    if (!cur) throw notFound('experiment', id);
    tx.objectStore('experiments').delete(id);
    tx.objectStore('history').add(historyEntry('delete', 'experiment', id, cur.projectId, { imageId: cur.imageId, createdAt: cur.createdAt }));
    return { deleted: 1 };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// History (append-only audit trail)
export async function logHistory(action, entity, entityId = null, detail = null) {
  if (typeof action !== 'string' || !action) throw new TypeError('logHistory: action must be a non-empty string');
  if (typeof entity !== 'string' || !entity) throw new TypeError('logHistory: entity must be a non-empty string');
  const projectId = detail && typeof detail === 'object' && detail.projectId ? detail.projectId : null;
  const e = historyEntry(action, entity, entityId, projectId, detail);
  e.seq = await withTx(['history'], 'readwrite', tx => req2p(tx.objectStore('history').add(e)));
  return e;
}

// Newest first.
export async function listHistory(limit = 200) {
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('listHistory: limit must be a non-negative integer');
  return withTx(['history'], 'readonly', tx => new Promise((res, rej) => {
    const out = [];
    const r = tx.objectStore('history').openCursor(null, 'prev');
    r.onsuccess = () => { const c = r.result; if (c && out.length < limit) { out.push(c.value); c.continue(); } else res(out); };
    r.onerror = () => rej(r.error);
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Settings
function checkKey(key, what) {
  if (typeof key !== 'string' || key === '') throw new TypeError(`${what}: key must be a non-empty string`);
}
export async function getSetting(key, fallback = undefined) {
  checkKey(key, 'getSetting');
  const r = await withTx(['settings'], 'readonly', tx => req2p(tx.objectStore('settings').get(key)));
  return r === undefined ? fallback : r.value;
}

// setSetting(key, undefined) DELETES the setting (getSetting then returns the fallback). Returns the value.
export async function setSetting(key, value) {
  checkKey(key, 'setSetting');
  await withTx(['settings'], 'readwrite', tx => req2p(value === undefined
    ? tx.objectStore('settings').delete(key)
    : tx.objectStore('settings').put({ key, value, updated: now() })));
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
const importError = m => named('ImportError', `import: ${m}`);
function decodeBlob(o, what, type) {
  if (!isPlainObject(o) || typeof o.base64 !== 'string') throw importError(`${what} has no base64 data`);
  let bytes;
  try { bytes = base64ToBytes(o.base64); } catch { throw importError(`${what} has invalid base64`); }
  return new Blob([bytes], { type });
}
// Only image types survive import as image originals (a text/html Blob must never become an original).
const safeImageType = t => (typeof t === 'string' && /^image\/[a-z0-9][a-z0-9.+-]*$/i.test(t) ? t.toLowerCase() : 'application/octet-stream');

// Estimated characters of the package JSON (exact up to a few hundred bytes): base64 is 4*ceil(n/3) per blob plus the
// JSON of every record without its blob.
function estimatePackage(data) {
  let chars = 1024, blobBytes = 0;
  let experimentBytes = 0;
  const addBlob = b => { blobBytes += b.size; chars += 4 * Math.ceil(b.size / 3) + 80; };
  const addRec = (rec, blobKey) => { const { [blobKey]: b, ...rest } = rec; chars += JSON.stringify(rest).length + 2; if (isBlob(b)) addBlob(b); };
  chars += JSON.stringify(data.project).length;
  for (const im of data.images) addRec(im, 'blob');
  for (const a of data.analyses) addRec(a, 'labelsBlob');
  for (const a of data.annotations) addRec(a, 'labelsBlob');
  for (const v of data.validations) chars += JSON.stringify(v).length + 2;
  for (const e of data.experiments) {
    addRec(e, 'imageBlob'); if (isBlob(e.edgesBlob)) addBlob(e.edgesBlob);
    experimentBytes += (isBlob(e.imageBlob) ? e.imageBlob.size : 0) + (isBlob(e.edgesBlob) ? e.edgesBlob.size : 0);
  }
  for (const h of data.history) chars += JSON.stringify(h).length + 2;
  return { chars, blobBytes, experimentBytes };
}
function tooLarge(kind, chars, blobBytes, extra) {
  const lim = LIMITS.maxPackageBytes;
  const msg = kind === 'export'
    ? `export: package would be about ${mb(chars)} MB, above the ${mb(lim)} MB limit (the browser cannot build a larger JSON string; ${extra && extra.experimentBytes >= 0.2 * blobBytes ? `originals and labels total ${mb(blobBytes - extra.experimentBytes)} MB and experiments (edge maps and image previews) another ${mb(extra.experimentBytes)} MB — delete experiments you no longer need` : `originals and labels total ${mb(blobBytes)} MB`}). Split the project into smaller projects and export each.`
    : `import: package is about ${mb(chars)} MB, above the ${mb(lim)} MB limit this browser can parse. Re-export the project in smaller parts.`;
  return named(kind === 'export' ? 'ExportTooLargeError' : 'ImportTooLargeError', msg, { estimatedBytes: chars, limitBytes: lim, blobBytes, ...extra });
}

// Returns a Blob (application/json). Everything that import verifies is verified first (originals, labels, configHash,
// outputHash): a package that this app could not import is never produced — a failure throws IntegrityError naming the
// record (run verifyArchive). Throws ExportTooLargeError (with estimatedBytes/limitBytes) before any encoding when the
// package would exceed LIMITS.maxPackageBytes.
export async function exportProject(projectId) {
  requireId(projectId, 'exportProject');
  const data = await withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'experiments', 'history'], 'readonly', async tx => {
    const project = await req2p(tx.objectStore('projects').get(projectId));
    if (!project) throw notFound('project', projectId);
    return {
      project,
      images: await req2p(tx.objectStore('images').index('byProject').getAll(projectId)),
      analyses: await req2p(tx.objectStore('analyses').index('byProject').getAll(projectId)),
      annotations: await req2p(tx.objectStore('annotations').index('byProject').getAll(projectId)),
      validations: await req2p(tx.objectStore('validations').index('byProject').getAll(projectId)),
      experiments: await req2p(tx.objectStore('experiments').index('byProject').getAll(projectId)),
      history: await req2p(tx.objectStore('history').index('byProject').getAll(projectId)),
    };
  });
  const est = estimatePackage(data);
  if (est.chars > LIMITS.maxPackageBytes) throw tooLarge('export', est.chars, est.blobBytes, { images: data.images.length, experimentBytes: est.experimentBytes });

  const integrity = (entity, id, message) => named('IntegrityError', `export: ${entity} ${id}: ${message} — run verifyArchive; nothing was exported`, { entity, id });
  const images = [];
  for (const im of data.images.sort(byCreated)) {
    if (!isBlob(im.blob)) throw integrity('image', im.id, 'original blob missing');
    if ((await sha256Hex(im.blob)) !== im.sha256) throw integrity('image', im.id, `original (${im.name}) fails sha256 check`);
    const { blob, ...rest } = im;
    images.push({ ...rest, original: await encodeBlob(blob) });
  }
  const encodeLabelled = async (list, kind) => {
    const out = [];
    for (const r of list.sort(byCreated)) {
      const { labelsBlob, ...rest } = r;
      const problems = kind === 'analysis' ? await analysisProblems(r)
        : labelsBlob ? (await sha256Hex(labelsBlob)) !== r.labelsSha256 ? [{ message: 'labels sha256 mismatch' }] : [] : [{ message: 'labels blob missing' }];
      if (problems.length) throw integrity(kind, r.id, problems[0].message);
      out.push({ ...rest, labels: labelsBlob ? await encodeBlob(labelsBlob) : null });
    }
    return out;
  };
  const originalShaById = new Map(data.images.map(im => [im.id, im.sha256]));
  const experiments = [];
  for (const e of data.experiments.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))) {
    const problems = await experimentProblems(e, originalShaById.get(e.imageId));
    if (problems.length) throw integrity('experiment', e.id, problems[0].message);
    const { imageBlob, edgesBlob, ...rest } = e;
    experiments.push({ ...rest, image: await encodeBlob(imageBlob), edges: await encodeBlob(edgesBlob) });
  }
  const pkg = {
    format: PACKAGE_FORMAT, schemaVersion: DB_VERSION, appVersion: APP_VERSION, exported: now(),
    project: data.project, images,
    analyses: await encodeLabelled(data.analyses, 'analysis'),
    annotations: await encodeLabelled(data.annotations, 'annotation'),
    validations: data.validations.sort(byCreated),
    experiments,
    history: data.history,
  };
  let json;
  try { json = JSON.stringify(pkg); } catch (e) {
    if (e instanceof RangeError) throw tooLarge('export', est.chars, est.blobBytes, { images: images.length, experimentBytes: est.experimentBytes });
    throw e;
  }
  await logHistory('export', 'project', projectId, { projectId, images: images.length, analyses: pkg.analyses.length, experiments: experiments.length });
  return new Blob([json], { type: 'application/json' });
}

// Own keys that could poison prototypes of objects later built from imported data are removed (recursively).
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Walks a record (not its base64 payloads): string length and nesting limits.
function checkShape(v, what, depth = 0) {
  if (depth > LIMITS.maxDepth) throw importError(`${what} is nested deeper than ${LIMITS.maxDepth} levels`);
  if (typeof v === 'string') {
    if (v.length > LIMITS.maxStringChars) throw importError(`${what} contains a string longer than ${LIMITS.maxStringChars} characters`);
  } else if (v !== null && typeof v === 'object') {
    for (const x of Array.isArray(v) ? v : Object.values(v)) checkShape(x, what, depth + 1);
  }
}

// Validates format + schema + every record, verifies sha256 of every original and labels blob, configHash of every
// analysis (re-derived from config) and outputHash where labels are present, assigns NEW ids (references remapped per
// entity kind), writes everything in one transaction and logs history. Returns the new project id. Nothing is written
// if any check fails (ImportError / ImportTooLargeError; messages start with "import:").
export async function importProject(blobOrText) {
  let text;
  if (typeof blobOrText === 'string') text = blobOrText;
  else if (isBlob(blobOrText)) {
    if (blobOrText.size > LIMITS.maxPackageBytes) throw tooLarge('import', blobOrText.size, blobOrText.size);
    try { text = await blobOrText.text(); } catch (e) {
      if (e instanceof RangeError) throw tooLarge('import', blobOrText.size, blobOrText.size);
      throw e;
    }
  } else throw new TypeError('importProject: expected a Blob or a string');
  if (text.length > LIMITS.maxPackageBytes) throw tooLarge('import', text.length, text.length);
  let strippedKeys = 0;
  let pkg;
  try { pkg = JSON.parse(text, (k, v) => { if (DANGEROUS_KEYS.has(k)) { strippedKeys++; return undefined; } return v; }); } catch { throw importError('not valid JSON'); }
  text = null;
  if (!isPlainObject(pkg) || pkg.format !== PACKAGE_FORMAT) throw importError('not an msrl package (format)');
  if (!Number.isInteger(pkg.schemaVersion) || pkg.schemaVersion < 1 || pkg.schemaVersion > DB_VERSION) {
    throw importError(`unsupported schemaVersion ${pkg.schemaVersion} (this app reads 1..${DB_VERSION})`);
  }
  const proj = pkg.project;
  if (!isPlainObject(proj)) throw importError('missing project');
  if (typeof proj.name !== 'string' || !proj.name.trim()) throw importError('project name must be a non-empty string');
  if (proj.name.length > LIMITS.maxNameChars) throw importError(`project name longer than ${LIMITS.maxNameChars} characters`);
  if (proj.id != null && typeof proj.id !== 'string') throw importError('project id must be a string');
  if (proj.description != null && typeof proj.description !== 'string') throw importError('project description must be a string');
  checkShape(proj, 'project');
  if (!Array.isArray(pkg.images)) throw importError('missing images array');
  const arr = (k, max) => {
    const v = pkg[k] == null ? [] : pkg[k];
    if (!Array.isArray(v)) throw importError(`${k} must be an array`);
    if (v.length > max) throw importError(`${k} has ${v.length} entries (limit ${max})`);
    return v;
  };
  if (pkg.images.length > LIMITS.maxRecords) throw importError(`images has ${pkg.images.length} entries (limit ${LIMITS.maxRecords})`);
  const analysesIn = arr('analyses', LIMITS.maxRecords), annotationsIn = arr('annotations', LIMITS.maxRecords);
  const validationsIn = arr('validations', LIMITS.maxRecords), historyIn = arr('history', LIMITS.maxHistory);
  const experimentsIn = arr('experiments', LIMITS.maxRecords);
  if (pkg.schemaVersion < 4 && experimentsIn.length) throw importError(`schemaVersion ${pkg.schemaVersion} packages cannot contain experiments (introduced in 4)`);

  const pid = newId();
  const ts = now();
  const imageMap = new Map(), analysisMap = new Map(), annotationMap = new Map(), validationMap = new Map(), experimentMap = new Map(); // per kind: old → new id
  const projectMap = new Map(proj.id ? [[proj.id, pid]] : []);
  const recordId = (r, kind, map) => {
    if (!isPlainObject(r)) throw importError(`${kind} entry must be an object`);
    if (typeof r.id !== 'string' || r.id === '' || r.id.length > 200) throw importError(`${kind} without a valid id`);
    if (map.has(r.id)) throw importError(`duplicate ${kind} id ${r.id}`);
    return r.id;
  };
  const ref = (map, old, what, required) => {
    if (old == null) { if (required) throw importError(`${what} missing`); return null; }
    if (typeof old !== 'string' || !map.has(old)) throw importError(`${what} references unknown id ${String(old).slice(0, 80)}`);
    return map.get(old);
  };
  const strField = (r, k, what) => { if (r[k] != null && typeof r[k] !== 'string') throw importError(`${what}: ${k} must be a string`); };
  const guard = (what, fn) => { try { return fn(); } catch (e) { if (e instanceof TypeError || e instanceof RangeError) throw importError(`${what}: ${e.message}`); throw e; } };

  const images = [];
  const originalShaByOldId = new Map(); // old image id → verified sha256 of its original (experiment imageSha256 must match)
  for (const im of pkg.images) {
    const oldId = recordId(im, 'image', imageMap);
    const what = `image ${oldId}`;
    if (!HEX64.test(im.sha256 || '')) throw importError(`${what} has no valid sha256`);
    const { original, ...rest } = im;
    checkShape(rest, what);
    const name = rest.name === undefined ? 'image' : guard(what, () => checkName(rest.name, 'name'));
    const width = guard(what, () => checkDim(rest.width, 'width')), height = guard(what, () => checkDim(rest.height, 'height'));
    const metadata = guard(what, () => checkMetadata(rest.metadata ?? {}, 'image'));
    if (isPlainObject(original) && original.type != null && typeof original.type !== 'string') throw importError(`${what}: original.type must be a string`);
    const blob = decodeBlob(original, what, safeImageType(original && original.type));
    if ((await sha256Hex(blob)) !== im.sha256) throw importError(`sha256 mismatch for original of image ${oldId} (${im.name})`);
    originalShaByOldId.set(oldId, im.sha256);
    const id = newId(); imageMap.set(oldId, id);
    images.push({ ...rest, id, projectId: pid, name, width, height, blob, type: blob.type, size: blob.size,
      metadata: { ...DEFAULT_METADATA, ...metadata }, importedFrom: { id: oldId } });
  }

  const labelled = async (list, kind, map) => {
    const out = [];
    for (const r of list) {
      const oldId = recordId(r, kind, map);
      const what = `${kind} ${oldId}`;
      const { labels, ...rest } = r;
      checkShape(rest, what);
      const imageId = ref(imageMap, r.imageId, `${what} imageId`, true);
      let labelsBlob = null;
      if (labels != null) {
        if (!HEX64.test(r.labelsSha256 || '')) throw importError(`${what} has no valid labelsSha256`);
        labelsBlob = decodeBlob(labels, what, 'image/png');
        if ((await sha256Hex(labelsBlob)) !== r.labelsSha256) throw importError(`labels sha256 mismatch for ${what}`);
      } else if (kind === 'annotation') throw importError(`${what} has no labels`);
      const cand = { ...rest, labelsBlob, labelsSha256: labelsBlob ? r.labelsSha256 : null };
      if (kind === 'analysis') {
        guard(what, () => checkCount(r.count, 'analysis'));
        const problems = await analysisProblems(cand);
        if (problems.length) throw importError(`${problems[0].message} for ${what}`);
      } else {
        for (const k of ['source', 'annotator', 'note']) strField(r, k, what);
        guard(what, () => { checkDim(r.width, 'width'); checkDim(r.height, 'height'); });
      }
      const id = newId(); map.set(oldId, id);
      out.push({ ...cand, id, projectId: pid, imageId, importedFrom: { id: oldId } });
    }
    return out;
  };
  const analyses = await labelled(analysesIn, 'analysis', analysisMap);
  const annotations = await labelled(annotationsIn, 'annotation', annotationMap);
  const imageOf = new Map([...analyses, ...annotations].map(r => [r.id, r.imageId]));

  const validations = validationsIn.map(v => {
    const oldId = recordId(v, 'validation', validationMap);
    const what = `validation ${oldId}`;
    checkShape(v, what);
    guard(what, () => { if (v.metrics != null) checkMetrics(v.metrics, 'validation'); });
    const imageId = ref(imageMap, v.imageId, `${what} imageId`, true);
    const analysisId = ref(analysisMap, v.analysisId, `${what} analysisId`, false);
    const annotationId = ref(annotationMap, v.annotationId, `${what} annotationId`, false);
    for (const [id, kind] of [[analysisId, 'analysis'], [annotationId, 'annotation']]) {
      if (id && imageOf.get(id) !== imageId) throw importError(`${what}: ${kind} belongs to a different image`);
    }
    const id = newId(); validationMap.set(oldId, id);
    return { ...v, id, projectId: pid, imageId, analysisId, annotationId, metrics: v.metrics ?? {}, importedFrom: { id: oldId } };
  });

  const experiments = [];
  for (const r of experimentsIn) {
    const oldId = recordId(r, 'experiment', experimentMap);
    const what = `experiment ${oldId}`;
    const { image, edges, ...rest } = r;
    checkShape(rest, what);
    const imageId = ref(imageMap, r.imageId, `${what} imageId`, true);
    const fields = guard(what, () => checkExperimentFields(r, 'experiment'));
    if (typeof r.createdAt !== 'string' || r.createdAt.length > 64 || Number.isNaN(Date.parse(r.createdAt))) throw importError(`${what}: createdAt must be an ISO date string`);
    for (const [o, k] of [[image, 'image'], [edges, 'edges']]) {
      if (isPlainObject(o) && o.type != null && typeof o.type !== 'string') throw importError(`${what}: ${k}.type must be a string`);
    }
    const imageBlob = decodeBlob(image, `${what} image`, safeImageType(image && image.type));
    const edgesBlob = decodeBlob(edges, `${what} edges`, 'image/png');
    const cand = { imageSha256: r.imageSha256, imageBlob, edgesSha256: r.edgesSha256, edgesBlob };
    if (r.imagePreviewSha256 != null) cand.imagePreviewSha256 = r.imagePreviewSha256;
    const problems = await experimentProblems(cand, originalShaByOldId.get(r.imageId));
    if (problems.length) throw importError(`${problems[0].message} for ${what}`);
    const id = newId(); experimentMap.set(oldId, id);
    experiments.push({ ...cand, ...fields, id, projectId: pid, imageId, createdAt: r.createdAt, importedFrom: { id: oldId } });
  }

  const project = { ...proj, id: pid, imported: ts,
    importedFrom: { id: proj.id ?? null, exported: pkg.exported ?? null, appVersion: pkg.appVersion ?? null, schemaVersion: pkg.schemaVersion } };
  // Imported audit entries keep their original timestamps, are flagged, and point at the new ids (mapped per entity kind).
  const kindMaps = new Map([['project', projectMap], ['image', imageMap], ['analysis', analysisMap], ['annotation', annotationMap], ['validation', validationMap], ['experiment', experimentMap]]);
  const history = historyIn.map(h => {
    if (!isPlainObject(h)) throw importError('history entry must be an object');
    if (typeof h.action !== 'string' || !h.action || typeof h.entity !== 'string') throw importError('history entry needs string action and entity');
    checkShape(h, 'history entry');
    const { seq, ...rest } = h;
    const mapped = typeof h.entityId === 'string' ? kindMaps.get(h.entity)?.get(h.entityId) : undefined;
    return { ...rest, projectId: pid, entityId: mapped ?? h.entityId ?? null, imported: true };
  });

  await withTx(['projects', 'images', 'analyses', 'annotations', 'validations', 'experiments', 'history'], 'readwrite', async tx => {
    tx.objectStore('projects').add(project);
    for (const r of images) tx.objectStore('images').add(r);
    for (const r of analyses) tx.objectStore('analyses').add(r);
    for (const r of annotations) tx.objectStore('annotations').add(r);
    for (const r of validations) tx.objectStore('validations').add(r);
    for (const r of experiments) tx.objectStore('experiments').add(r);
    const hs = tx.objectStore('history');
    for (const h of history) hs.add(h);
    hs.add(historyEntry('import', 'project', pid, pid, { originalId: proj.id ?? null, images: images.length,
      analyses: analyses.length, annotations: annotations.length, validations: validations.length, experiments: experiments.length, verified: true, strippedKeys }));
  });
  return pid;
}

// Re-hashes every stored original, labels, experiment-image and experiment-edges blob, re-derives every configHash and
// re-checks every outputHash.
export async function verifyArchive() {
  const data = await withTx(['images', 'analyses', 'annotations', 'experiments'], 'readonly', async tx => ({
    images: await req2p(tx.objectStore('images').getAll()),
    analyses: await req2p(tx.objectStore('analyses').getAll()),
    annotations: await req2p(tx.objectStore('annotations').getAll()),
    experiments: await req2p(tx.objectStore('experiments').getAll()),
  }));
  const problems = [];
  const details = { images: 0, analyses: 0, annotations: 0, experiments: 0 };
  const check = async (entity, id, blob, expected) => {
    details[entity === 'image' ? 'images' : entity === 'analysis' ? 'analyses' : 'annotations']++;
    if (!isBlob(blob)) { problems.push({ entity, id, expected, actual: null, message: 'blob missing' }); return; }
    let actual;
    try { actual = await sha256Hex(blob); } catch (e) { problems.push({ entity, id, expected, actual: null, message: `unreadable: ${e.message}` }); return; }
    if (actual !== expected) problems.push({ entity, id, expected, actual, message: 'sha256 mismatch' });
  };
  for (const im of data.images) await check('image', im.id, im.blob, im.sha256);
  for (const a of data.analyses) {
    if (a.labelsBlob) details.analyses++;
    for (const p of await analysisProblems(a)) problems.push({ entity: 'analysis', id: a.id, code: p.code, expected: p.expected ?? null, actual: p.actual ?? null, message: p.message });
  }
  for (const a of data.annotations) if (a.labelsBlob) await check('annotation', a.id, a.labelsBlob, a.labelsSha256);
  const originalSha = new Map(data.images.map(im => [im.id, im.sha256]));
  for (const e of data.experiments) {
    details.experiments++;
    for (const p of await experimentProblems(e, originalSha.get(e.imageId))) problems.push({ entity: 'experiment', id: e.id, code: p.code, expected: p.expected ?? null, actual: p.actual ?? null, message: p.message });
  }
  const checked = details.images + details.analyses + details.annotations + details.experiments;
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
