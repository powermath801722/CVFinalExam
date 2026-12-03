// Probe's adversarial checks for js/db.js, js/labels.js, js/provenance.js (read-only against the repo).
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/p.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>p</title>'); return; }
  const file = path.resolve(ROOT, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT + path.sep)) { res.statusCode = 403; res.end(); return; }
  try { const b = await fs.readFile(file); res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream'); res.end(b); }
  catch { res.statusCode = 404; res.end('nf'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- PNG crafting
function chunk(type, data) {
  const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
  return Buffer.concat([len, t, data, crc]);
}
function png({ w, h, colorType, bitDepth, rows, plte, extra = [] }) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = bitDepth; ihdr[9] = colorType;
  const raw = Buffer.concat(rows.map(r => Buffer.concat([Buffer.from([0]), Buffer.from(r)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...extra, ...(plte ? [chunk('PLTE', Buffer.from(plte))] : []),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const b64 = b => b.toString('base64');

const out = [];
const log = (id, status, info) => { out.push({ id, status, info }); console.log(`${status.padEnd(5)} ${id} :: ${typeof info === 'string' ? info : JSON.stringify(info)}`); };

const browser = await chromium.launch();
const newPage = async ctx => { const p = await ctx.newPage(); p.on('pageerror', e => console.log('  [pageerror]', e.message)); await p.goto(origin + '/p.html'); return p; };

// ============ A. concurrent saves from two tabs
{
  const ctx = await browser.newContext();
  const A = await newPage(ctx), B = await newPage(ctx);
  const body = async tag => {
    const db = await import('/js/db.js');
    const p = await db.createProject({ name: 'proj-' + tag });
    const blob = new Blob([new Uint8Array(1000).fill(tag.charCodeAt(0))], { type: 'image/png' });
    const im = await db.addImage({ projectId: p.id, blob, name: 'i' + tag });
    await Promise.all(Array.from({ length: 30 }, (_, k) => db.saveAnalysis({ imageId: im.id, config: { k, tag }, count: k, labelsBlob: new Blob([new Uint8Array([k])]) })));
    return { pid: p.id };
  };
  const [ra, rb] = await Promise.all([A.evaluate(body, 'A'), B.evaluate(body, 'B')]);
  const stats = await A.evaluate(async () => {
    const db = await import('/js/db.js');
    const h = await db.listHistory(1000);
    const seqs = h.map(x => x.seq);
    const c = await db.openDB();
    return { projects: (await db.listProjects()).length, analyses: (await db.listAnalyses()).length, history: h.length, uniqueSeq: new Set(seqs).size, verify: (await db.verifyArchive()).ok };
  });
  const ok = stats.projects === 2 && stats.analyses === 60 && stats.history >= 2 + 2 + 60 && stats.uniqueSeq === stats.history && stats.verify;
  log('A concurrent saves from two tabs', ok ? 'PASS' : 'FAIL', stats);
  // delete while other tab reads
  const res = await Promise.all([
    A.evaluate(async pid => { const db = await import('/js/db.js'); await new Promise(r => setTimeout(r, 5)); try { return { del: await db.deleteProject(pid) }; } catch (e) { return { delErr: e.name + ':' + e.message }; } }, rb.pid),
    B.evaluate(async pid => {
      const db = await import('/js/db.js'); const errs = {}; const seen = [];
      for (let i = 0; i < 200; i++) {
        try { const ims = await db.listImages(pid); const an = await db.listAnalyses({ projectId: pid }); seen.push(`${ims.length}/${an.length}`);
          try { const b = await db.exportProject(pid); const t = JSON.parse(await b.text()); seen.push(`exp${t.images.length}/${t.analyses.length}`); } catch (e) { errs[e.name + ':' + e.message.slice(0, 40)] = 1; } }
        catch (e) { errs[e.name] = 1; }
      }
      return { errs, kinds: [...new Set(seen)].slice(0, 10) };
    }, rb.pid),
  ]);
  const torn = res[1].kinds.filter(k => /^\d+\/\d+$/.test(k) && !['1/30', '0/0'].includes(k));
  const tornExp = res[1].kinds.filter(k => k.startsWith('exp') && k !== 'exp1/30');
  log('C deleteProject while other tab reads/exports', torn.length || tornExp.length ? 'FAIL' : 'PASS', res);
  await ctx.close();
}

// ============ B. import fuzz
{
  const ctx = await browser.newContext();
  const P = await newPage(ctx);
  const r = await P.evaluate(async () => {
    const db = await import('/js/db.js'); const PV = await import('/js/provenance.js');
    const R = {};
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const bb = btoa(String.fromCharCode(...bytes));
    const sha = await PV.sha256Hex(new Blob([bytes]));
    const mk = (over = {}) => JSON.parse(JSON.stringify({ format: 'msrl', schemaVersion: 2, project: { id: 'p', name: 'n' },
      images: [{ id: 'i1', name: 'x', sha256: sha, original: { type: 'image/png', base64: bb } }], analyses: [], annotations: [], validations: [], history: [], ...over }));
    const attempt = async (name, pkg, textOverride) => {
      try { const pid = await db.importProject(textOverride ?? JSON.stringify(pkg)); R[name] = { ok: true, pid: pid.slice(0, 8) }; return pid; }
      catch (e) { R[name] = { err: `${e.name}: ${String(e.message).slice(0, 90)}` }; }
    };
    // missing / wrong-typed fields
    await attempt('project-without-name', mk({ project: { id: 'p' } }));
    await attempt('project-name-is-object', mk({ project: { id: 'p', name: { a: 1 } } }));
    await attempt('image-without-name-metadata', mk());
    await attempt('metadata-is-string', mk({ images: [{ id: 'i1', sha256: sha, original: { base64: bb }, metadata: 'abc' }] }));
    await attempt('metadata-is-array', mk({ images: [{ id: 'i1', sha256: sha, original: { base64: bb }, metadata: [1, 2] }] }));
    await attempt('analyses-not-array', mk({ analyses: {} }));
    await attempt('analysis-no-config', mk({ analyses: [{ id: 'a1', imageId: 'i1' }] }));
    await attempt('null-entries', mk({ images: [null] }));
    await attempt('pkg-is-array', null, '[]');
    await attempt('pkg-is-null', null, 'null');
    await attempt('empty-string', null, '');
    await attempt('project-id-missing', mk({ project: { name: 'n' } }));
    await attempt('schemaVersion-1', mk({ schemaVersion: 1 }));
    await attempt('base64-with-whitespace/newlines', mk({ images: [{ id: 'i1', sha256: sha, original: { base64: bb.slice(0, 3) + '\n' + bb.slice(3) } }] }));
    await attempt('base64-urlsafe', mk({ images: [{ id: 'i1', sha256: sha, original: { base64: 'éé' } }] }));
    await attempt('original.type text/html', mk({ images: [{ id: 'i1', sha256: sha, original: { type: 'text/html', base64: bb } }] }));
    // duplicate ids
    const bytes2 = new Uint8Array([9, 9, 9]); const sha2 = await PV.sha256Hex(new Blob([bytes2]));
    const pidDup = await attempt('duplicate-image-ids', mk({ images: [
      { id: 'dup', name: 'first', sha256: sha, original: { base64: bb } },
      { id: 'dup', name: 'second', sha256: sha2, original: { base64: btoa(String.fromCharCode(...bytes2)) } }],
      analyses: [{ id: 'a', imageId: 'dup', config: {}, configHash: 'x' }] }));
    if (pidDup) { const ims = await db.listImages(pidDup); const an = await db.listAnalyses({ projectId: pidDup }); R['duplicate-image-ids detail'] = { images: ims.map(i => i.name), analysisImage: an[0] && ims.find(i => i.id === an[0].imageId)?.name }; }
    // kind confusion: validation.analysisId points at an image id
    const pidKC = await attempt('validation-analysisId-points-at-image', mk({ validations: [{ id: 'v', imageId: 'i1', analysisId: 'i1' }] }));
    // tampered configHash / config
    const pidCfg = await attempt('tampered-config-keeps-old-configHash', mk({ analyses: [{ id: 'a1', imageId: 'i1', config: { thr: 999 }, configHash: 'a'.repeat(64) }] }));
    if (pidCfg) { const a = (await db.listAnalyses({ projectId: pidCfg }))[0]; R['tampered-config detail'] = { configHash: a.configHash.slice(0, 8), recomputed: (await PV.configHash(a.config)).slice(0, 8) }; }
    // prototype pollution
    const polluted = () => ({}).polluted === 1 || Object.prototype.polluted === 1 || ({}).isAdmin === true;
    const protoText = '{"format":"msrl","schemaVersion":2,"__proto__":{"polluted":1},"project":{"id":"p","name":"n","__proto__":{"polluted":1},"constructor":{"prototype":{"isAdmin":true}}},' +
      `"images":[{"id":"i1","name":"x","sha256":"${sha}","original":{"base64":"${bb}","__proto__":{"polluted":1}},"metadata":{"__proto__":{"polluted":1},"constructor":{"prototype":{"isAdmin":true}}},"__proto__":{"polluted":1}}],` +
      '"analyses":[{"id":"a1","imageId":"i1","config":{"__proto__":{"polluted":1}},"__proto__":{"polluted":1}}],"history":[{"__proto__":{"polluted":1},"action":"x"}]}';
    const pidP = await attempt('proto-pollution-keys', null, protoText);
    R['pollution after import'] = polluted() ? 'POLLUTED' : 'clean';
    if (pidP) {
      const im = (await db.listImages(pidP))[0]; const pr = await db.getProject(pidP); const an = (await db.listAnalyses({ projectId: pidP }))[0];
      R['proto stored as own key'] = { project: Object.hasOwn(pr, '__proto__'), image: Object.hasOwn(im, '__proto__'), metadata: Object.hasOwn(im.metadata, '__proto__'), analysis: Object.hasOwn(an, '__proto__'), configCanonical: await PV.configHash(an.config).then(h => h.slice(0, 8)) };
      // does export/import of that round-trip and spread into plain objects stay safe?
      const ex = await db.exportProject(pidP); const pid2 = await db.importProject(ex);
      R['proto round trip'] = { ok: !!pid2, pollutionAfter: polluted() ? 'POLLUTED' : 'clean' };
      // typical consumer pattern: merge metadata into new object
      const merged = Object.assign({}, im.metadata); const merged2 = { ...im.metadata };
      R['consumer Object.assign/spread of metadata'] = { assignProtoChanged: Object.getPrototypeOf(merged) !== Object.prototype, spreadProtoChanged: Object.getPrototypeOf(merged2) !== Object.prototype, pollution: polluted() ? 'POLLUTED' : 'clean' };
    }
    // huge strings
    const big = 'A'.repeat(50 * 1024 * 1024);
    let t0 = performance.now();
    await attempt('50MB project name', mk({ project: { id: 'p', name: big } }));
    R['50MB name ms'] = Math.round(performance.now() - t0);
    const pj = (await db.listProjects()).find(p => p.name.length === big.length);
    R['50MB name stored'] = !!pj;
    t0 = performance.now(); let lh = 0; try { lh = (await db.listHistory(50)).length; } catch (e) { lh = e.name; }
    await attempt('huge history detail', mk({ history: [{ action: 'x', detail: { s: big.slice(0, 20 * 1024 * 1024) } }] }));
    t0 = performance.now(); const hist = await db.listHistory(5); R['listHistory after huge detail ms'] = Math.round(performance.now() - t0);
    // many history entries
    t0 = performance.now(); await attempt('200k history entries', mk({ history: Array.from({ length: 200000 }, (_, i) => ({ ts: 't', action: 'a', entity: 'e', entityId: null, detail: { i } })) }));
    R['200k history ms'] = Math.round(performance.now() - t0);
    // forged audit entries: can import fake non-imported-looking history?
    const pidH = await attempt('forged history flagged imported', mk({ history: [{ ts: '2020-01-01T00:00:00Z', action: 'delete', entity: 'project', entityId: 'zzz', imported: false, projectId: 'other' }] }));
    if (pidH) { const h = (await db.listHistory(500)).filter(x => x.projectId === pidH && x.action === 'delete'); R['forged history detail'] = h.map(x => ({ imported: x.imported, projectId: x.projectId === pidH })); }
    return R;
  });
  for (const [k, v] of Object.entries(r)) console.log('  B', k, '=>', JSON.stringify(v));
  log('B import fuzz', r['pollution after import'] === 'clean' ? 'PASS' : 'FAIL', 'see lines above');
  await ctx.close();
}

// ============ D. labels codec on hostile PNGs
{
  const ctx = await browser.newContext();
  const P = await newPage(ctx);
  const W = 4, H = 1;
  const cases = {
    // RGBA 8-bit: ids 1,2,3 in R, alpha 255 baseline
    rgba_a255: png({ w: W, h: H, colorType: 6, bitDepth: 8, rows: [[1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 0, 0, 0, 255]] }),
    // rgb24 ids encoded with alpha 128 (partial alpha): id=0x010203 etc.
    rgba_a128_rgb24: png({ w: W, h: H, colorType: 6, bitDepth: 8, rows: [[1, 2, 3, 128, 255, 1, 7, 128, 100, 0, 0, 128, 0, 0, 0, 128]] }),
    rgba_a1_rgb24: png({ w: W, h: H, colorType: 6, bitDepth: 8, rows: [[1, 2, 3, 1, 255, 1, 7, 1, 100, 0, 0, 1, 0, 0, 0, 1]] }),
    // grey+alpha (colorType 4), grey ids 10,20,30,255 at alpha 128
    greyA_a128: png({ w: W, h: H, colorType: 4, bitDepth: 8, rows: [[10, 128, 20, 128, 30, 128, 255, 128]] }),
    // 8-bit grey (baseline)
    grey8: png({ w: W, h: H, colorType: 0, bitDepth: 8, rows: [[0, 1, 2, 255]] }),
    // 16-bit grey with small ids 0,1,2,3 (low byte only)
    grey16_small: png({ w: W, h: H, colorType: 0, bitDepth: 16, rows: [[0, 0, 0, 1, 0, 2, 0, 3]] }),
    // 16-bit grey with large ids 0,1000,2000,65535
    grey16_large: png({ w: W, h: H, colorType: 0, bitDepth: 16, rows: [[0, 0, 0x03, 0xE8, 0x07, 0xD0, 0xFF, 0xFF]] }),
    // 16-bit grey, two instances with ids 256 and 257 (differ only in low byte)
    grey16_hi_same: png({ w: W, h: H, colorType: 0, bitDepth: 16, rows: [[0, 0, 1, 0, 1, 1, 1, 2]] }),
    // indexed colour: index 0 black, 1 red, 2 green, 3 blue
    palette: png({ w: W, h: H, colorType: 3, bitDepth: 8, rows: [[0, 1, 2, 3]], plte: [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255] }),
    // indexed grey palette (index i -> grey i*10)
    palette_grey_shifted: png({ w: W, h: H, colorType: 3, bitDepth: 8, rows: [[0, 1, 2, 3]], plte: [0, 0, 0, 100, 100, 100, 200, 200, 200, 250, 250, 250] }),
    // 1-bit grey (binary mask): 0 / 1 -> 0 / 255 on decode
    grey1: png({ w: 8, h: 1, colorType: 0, bitDepth: 1, rows: [[0b01011010]] }),
    // gAMA chunk with grey ids (colour management must not alter values)
    grey8_gama: png({ w: W, h: H, colorType: 0, bitDepth: 8, rows: [[0, 50, 100, 150]], extra: [chunk('gAMA', Buffer.from([0, 0, 0x4e, 0x20]))] }),
    // RGB (no alpha) ids encoded
    rgb_plain: png({ w: W, h: H, colorType: 2, bitDepth: 8, rows: [[1, 0, 0, 0, 1, 0, 0, 0, 1, 255, 255, 255]] }),
  };
  const payload = Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, b64(v)]));
  const r = await P.evaluate(async payload => {
    const L = await import('/js/labels.js'); const R = {};
    for (const [k, v] of Object.entries(payload)) {
      const blob = new Blob([Uint8Array.from(atob(v), c => c.charCodeAt(0))], { type: 'image/png' });
      try { const d = await L.pngBlobToLabels(blob); R[k] = { mode: d.mode, labels: Array.from(d.labels), ids: d.ids }; } catch (e) { R[k] = { err: e.name + ': ' + e.message }; }
    }
    // dims past canvas limits
    try { const big = new Int32Array(1); await L.labelsToPngBlob(big, 1, 1); R.tiny = 'ok'; } catch (e) { R.tiny = e.message; }
    try { const w = 20000, h = 20000; const l = new Int32Array(w * h); const b = await L.labelsToPngBlob(l, w, h); R.huge20000sq = { size: b.size }; } catch (e) { R.huge20000sq = e.name + ': ' + e.message.slice(0, 100); }
    try { const w = 40000, h = 2; const l = new Int32Array(w * h); l[5] = 7; const b = await L.labelsToPngBlob(l, w, h); const d = await L.pngBlobToLabels(b, { mode: 'rgb24' }); R.wide40000 = { size: b.size, back: d.labels[5], w: d.width }; } catch (e) { R.wide40000 = e.name + ': ' + e.message.slice(0, 100); }
    // non-PNG blob
    try { await L.pngBlobToLabels(new Blob(['not a png'], { type: 'image/png' })); R.garbage = 'decoded?!'; } catch (e) { R.garbage = e.name + ': ' + e.message.slice(0, 60); }
    try { await L.pngBlobToLabels(new Blob([], { type: 'image/png' })); R.empty = 'decoded?!'; } catch (e) { R.empty = e.name + ': ' + e.message.slice(0, 60); }
    // labelsToRGBA invalid
    for (const [n, v] of [['neg', -1], ['nan', NaN], ['float', 1.5], ['2^24', 16777216]]) { try { L.labelsToRGBA([v], 1, 1); R['id ' + n] = 'accepted'; } catch (e) { R['id ' + n] = e.name; } }
    // Plain Array / Float32Array / Uint16Array inputs
    try { R.uint16 = Array.from(L.labelsToRGBA(new Uint16Array([65535]), 1, 1)); } catch (e) { R.uint16 = e.message; }
    return R;
  }, payload);
  for (const [k, v] of Object.entries(r)) console.log('  D', k, '=>', JSON.stringify(v));
  log('D labels hostile PNGs', 'INFO', 'see lines above');
  await ctx.close();
}

// ============ F. XSS-shaped names + input validation + canonicalJSON edges
{
  const ctx = await browser.newContext();
  const P = await newPage(ctx);
  const r = await P.evaluate(async () => {
    const db = await import('/js/db.js'); const PV = await import('/js/provenance.js'); const R = {};
    window.__xss = 0;
    const names = ['<img src=x onerror="window.__xss=1">', '"><script>window.__xss=2</script>', "'; DROP TABLE projects;--", 'javascript:alert(1)', '\u0000nul\u0000', '\ud800lone', '‮evil-rtl', '__proto__', 'constructor', 'toString', '{{7*7}}', 'a'.repeat(1000), '\u{1F600}'.repeat(10)];
    const bad = [];
    // Ledger's new API: names > LIMITS.maxNameChars must be rejected with a RangeError (named, no partial write)
    { const before = (await db.listProjects()).length; const rej = {};
      for (const [k, fn] of Object.entries({ createProject: () => db.createProject({ name: 'a'.repeat(1001) }), 'createProject 1e6': () => db.createProject({ name: 'a'.repeat(1_000_000) }), 'addImage 1e6': async () => { const q = await db.createProject({ name: 'nm' }); return db.addImage({ projectId: q.id, blob: new Blob([1]), name: 'a'.repeat(1_000_000) }); } })) {
        try { await fn(); rej[k] = 'ACCEPTED (regression)'; } catch (e) { rej[k] = e.name; } }
      R.longNameRejections = rej; R.longNameNoLeakProject = (await db.listProjects()).length - before <= 1; }
    for (const n of names) {
      const p = await db.createProject({ name: n, description: n });
      const g = await db.getProject(p.id);
      const im = await db.addImage({ projectId: p.id, blob: new Blob([n], { type: 'text/html' }), name: n, metadata: { notes: n, group: n } });
      const ex = await db.exportProject(p.id); const pid2 = await db.importProject(ex); const g2 = await db.getProject(pid2); const im2 = (await db.listImages(pid2))[0];
      const same = x => x === n;
      if (!same(g.name) || !same(g2.name) || !same(im2.name) || !same(im2.metadata.notes)) bad.push(n.slice(0, 20));
    }
    R.roundtripMismatch = bad; R.xssFlag = window.__xss; R.protoPolluted = ({}).polluted;
    R.lonSurrogateNote = 'lone surrogate roundtrip mismatches listed above if any';
    // history detail stores the name; check
    const h = await db.listHistory(5); R.historyHasName = typeof h[0].detail?.name;
    // input validation
    const p = await db.createProject({ name: 'iv' });
    const im = await db.addImage({ projectId: p.id, blob: new Blob([1]), name: 'x' });
    const p2 = await db.createProject({ name: 'iv2' });
    await db.addImage({ projectId: p2.id, blob: new Blob([2]), name: 'y' });
    const tryit = async (n, f) => { try { const v = await f(); R[n] = Array.isArray(v) ? `array(${v.length})` : v === null ? 'null' : typeof v === 'object' ? 'object' : v; } catch (e) { R[n] = 'throws ' + e.name; } };
    await tryit('listImages(undefined)', () => db.listImages(undefined));
    await tryit('listImages(null)', () => db.listImages(null));
    await tryit('listImages()', () => db.listImages());
    await tryit('listAnnotations(undefined)', () => db.listAnnotations(undefined));
    await tryit('listAnalyses({imageId:""})', () => db.listAnalyses({ imageId: '' }));
    await tryit('getProject(undefined)', () => db.getProject(undefined));
    await tryit('getImage(null)', () => db.getImage(null));
    await tryit('getProject({})', () => db.getProject({}));
    await tryit('updateProject name:""', async () => (await db.updateProject(p.id, { name: '' })).name === '');
    await tryit('updateProject name:null', async () => (await db.updateProject(p.id, { name: null })).name === null);
    await tryit('updateProject id spoof', async () => (await db.updateProject(p.id, { id: 'x', created: 'y' })).id === p.id);
    await tryit('createProject whitespace', async () => !!(await db.createProject({ name: '   ' })).id);
    await tryit('addImage unknown project', () => db.addImage({ projectId: 'nope', blob: new Blob([1]) }));
    await tryit('addImage no projectId', () => db.addImage({ blob: new Blob([1]) }));
    await tryit('addImage 0-byte blob', async () => !!(await db.addImage({ projectId: p.id, blob: new Blob([]) })).id);
    await tryit('addImage width=NaN/"abc"', async () => { const r = await db.addImage({ projectId: p.id, blob: new Blob([1]), width: 'abc', height: -5 }); return `${r.width},${r.height}`; });
    await tryit('addImage metadata umPerPixel:-1', async () => (await db.addImage({ projectId: p.id, blob: new Blob([1]), metadata: { umPerPixel: -1 } })).metadata.umPerPixel);
    await tryit('addImage metadata null', async () => !!(await db.addImage({ projectId: p.id, blob: new Blob([1]), metadata: null })).id);
    await tryit('saveAnalysis fn in config', () => db.saveAnalysis({ imageId: im.id, config: { f() {} } }));
    await tryit('saveAnalysis circular config', () => { const c = {}; c.c = c; return db.saveAnalysis({ imageId: im.id, config: c }); });
    await tryit('saveAnalysis caller-supplied id/projectId overridden', async () => { const a = await db.saveAnalysis({ imageId: im.id, id: 'mine', projectId: p2.id, config: {} }); return `${a.id === 'mine'}/${a.projectId === p.id}`; });
    await tryit('saveAnalysis caller labelsSha256 spoof', async () => { const a = await db.saveAnalysis({ imageId: im.id, labelsBlob: new Blob([1]), labelsSha256: 'x' }); return a.labelsSha256.length; });
    await tryit('saveAnalysis caller configHash spoof accepted', async () => (await db.saveAnalysis({ imageId: im.id, config: { a: 1 }, configHash: 'spoof' })).configHash);
    await tryit('saveAnalysis arbitrary extra field (blob in rec.config)', async () => !!(await db.saveAnalysis({ imageId: im.id, config: { b: new Blob([1]) } })).id);
    await tryit('deleteImage twice', async () => { const i2 = await db.addImage({ projectId: p.id, blob: new Blob([3]) }); await db.deleteImage(i2.id); return db.deleteImage(i2.id); });
    await tryit('setSetting undefined', async () => { await db.setSetting('k', undefined); return await db.getSetting('k', 'FALLBACK'); });
    await tryit('setSetting key __proto__', async () => { await db.setSetting('__proto__', { a: 1 }); return JSON.stringify(await db.getSetting('__proto__')); });
    await tryit('setSetting key undefined', () => db.setSetting(undefined, 1));
    await tryit('logHistory no args', () => db.logHistory());
    await tryit('listHistory(0)', () => db.listHistory(0));
    await tryit('listHistory(-1)', () => db.listHistory(-1));
    await tryit('exportProject(unknown)', () => db.exportProject('nope'));
    await tryit('exportProject writes history even if export huge? ok', async () => { const h = await db.listHistory(3); return h.map(x => x.action).join(','); });
    // canonicalJSON edges
    const cj0 = PV.canonicalJSON; const cj = x => { try { return cj0(x); } catch (e) { return 'throws ' + e.name; } };
    const deep = (() => { let o = {}; for (let i = 0; i < 20000; i++) o = { a: o }; try { cj0(o); return 'ok'; } catch (e) { return e.name + ': ' + e.message.slice(0, 40); } })();
    R.cj = {
      map: cj(new Map([['a', 1]])), set: cj(new Set([1])), numWrapper: cj({ a: new Number(1) }), sparse: cj([, 1]), negZero: cj(-0),
      dateInvalid: cj({ d: new Date(NaN) }), protoKey: cj(JSON.parse('{"__proto__":{"x":1},"a":2}')), undefinedTop: cj(undefined),
      sortUnicode: cj({ 'é': 1, z: 2, '😀': 3, '￿': 4 }), deep,
      float32: cj({ a: new Float32Array([0.1]) }), bigint: cj({ a: 1n }), fn: cj({ f() {} }), nan: cj({ a: NaN }),
      circular: (() => { const c = {}; c.c = c; return cj(c); })(),
      keyOrderIndependent: cj({ b: 1, a: 2 }) === cj({ a: 2, b: 1 }),
    };
    // Named rejection (not a crash/hang/RangeError stack overflow) is the expectation for non-JSON shapes
    R.cjNamedRejections = ['map', 'set', 'bigint', 'circular'].every(k => /^throws (TypeError|RangeError)/.test(R.cj[k]));
    R.cjDeepNamed = /Error/.test(R.cj.deep) || R.cj.deep === 'ok';
    return R;
  });
  for (const [k, v] of Object.entries(r)) console.log('  F', k, '=>', JSON.stringify(v));
  const longOK = Object.values(r.longNameRejections).every(v => v === 'RangeError') && r.longNameNoLeakProject; log('F xss/validation/canonical', r.xssFlag === 0 && longOK && r.cj.keyOrderIndependent && r.cjDeepNamed && r.cjNamedRejections && r.roundtripMismatch.length === 0 ? 'PASS' : 'FAIL', { xssFlag: r.xssFlag, longOK, roundtripMismatch: r.roundtripMismatch });
  await ctx.close();
}

// ============ E. quota / pressure
{
  const ctx = await browser.newContext();
  const P = await newPage(ctx);
  const r = await P.evaluate(async () => {
    const db = await import('/js/db.js'); const R = {};
    const p = await db.createProject({ name: 'quota' });
    const est0 = await navigator.storage.estimate(); R.quota = est0.quota;
    // 1) simulated QuotaExceededError on 2nd store add inside saveAnalysis tx -> rollback & error name propagation
    const im = await db.addImage({ projectId: p.id, blob: new Blob([new Uint8Array(100)]), name: 'q' });
    const hBefore = (await db.listHistory(1000)).length, aBefore = (await db.listAnalyses()).length;
    const orig = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (v) { if (this.name === 'analyses') throw new DOMException('simulated', 'QuotaExceededError'); return orig.call(this, v); };
    let err1; try { await db.saveAnalysis({ imageId: im.id, config: {}, labelsBlob: new Blob([1]) }); } catch (e) { err1 = e.name; }
    IDBObjectStore.prototype.add = orig;
    R.simulatedQuota = { err: err1, historyUnchanged: (await db.listHistory(1000)).length === hBefore, analysesUnchanged: (await db.listAnalyses()).length === aBefore };
    // 2) real: abort of tx after request (async quota-like abort): put big then tx.abort via failing second request
    // 3) many 5MB blobs
    const chunk = new Uint8Array(5 * 1024 * 1024);
    let n = 0, err = null, t0 = performance.now(); const times = [];
    try {
      for (; n < 60; n++) {
        crypto.getRandomValues(chunk.subarray(0, 65536)); chunk[chunk.length - 1] = n;
        const t1 = performance.now(); await db.addImage({ projectId: p.id, blob: new Blob([chunk.slice()]), name: 'big' + n }); times.push(performance.now() - t1);
      }
    } catch (e) { err = e.name + ': ' + e.message; }
    R.bigBlobs = { stored: n, error: err, totalMs: Math.round(performance.now() - t0), medianMs: Math.round(times.sort((a, b) => a - b)[times.length >> 1]) };
    const est = await navigator.storage.estimate(); R.usageMB = Math.round(est.usage / 1048576);
    const si = await db.storageInfo(); R.warning = si.warning;
    const t2 = performance.now(); const v = await db.verifyArchive(); R.verify = { ok: v.ok, checked: v.checked, ms: Math.round(performance.now() - t2) };
    // listImages loads all blobs? check the cost of listing (metadata-only list would be cheap)
    const t3 = performance.now(); const l = await db.listImages(p.id); R.listImages60x5MB_ms = Math.round(performance.now() - t3); R.listImagesCount = l.length;
    // export 60 x 5MB
    const t4 = performance.now(); try { const b = await db.exportProject(p.id); R.export = { MB: Math.round(b.size / 1048576), ms: Math.round(performance.now() - t4) };
      const t5 = performance.now(); await db.importProject(b); R.import = { ms: Math.round(performance.now() - t5) }; } catch (e) { R.export = e.name + ': ' + e.message.slice(0, 160); R.exportRejectedNamed = e.name === 'PackageTooLargeError' || e.name === 'TooLargeError' || /TooLarge/.test(e.name); }
    return R;
  });
  for (const [k, v] of Object.entries(r)) console.log('  E', k, '=>', JSON.stringify(v));
  log('E quota/pressure', r.simulatedQuota.err === 'QuotaExceededError' && r.simulatedQuota.historyUnchanged && r.simulatedQuota.analysesUnchanged && r.verify.ok ? 'PASS' : 'FAIL', { simulatedQuota: r.simulatedQuota, verify: r.verify, export: r.export });
  await ctx.close();
}

await browser.close(); server.close();
console.log('\nSUMMARY'); for (const o of out) console.log(o.status, o.id);
