// Node test for 03-hash-router.mjs with a fake window (no browser needed).
// Run: node --test knowledge/frontend-engineer/examples/03-hash-router.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, parseHash } from './03-hash-router.mjs';

function fakeWindow(initial = '') {
  const handlers = new Set(); let hash = initial;
  return { handlers,
    location: { get hash() { return hash; }, set hash(v) { const n = v.startsWith('#') ? v : '#' + v; if (n !== hash) { hash = n; queueMicrotask(() => handlers.forEach(h => h())); } } },
    addEventListener: (t, h) => t === 'hashchange' && handlers.add(h), removeEventListener: (t, h) => handlers.delete(h) };
}
const ROUTES = { '/': 'library', '/workspace/:imageId': 'workspace', '/compare/:a/:b': 'compare' };

test('parseHash defaults and query', () => {
  assert.deepEqual(parseHash(''), { path: '/', query: {} });
  assert.deepEqual(parseHash('#/workspace/img1?tab=qc&z=2'), { path: '/workspace/img1', query: { tab: 'qc', z: '2' } });
});

test('resolve: params, trailing slash, not found, malformed encoding', () => {
  const r = createRouter(ROUTES, { win: fakeWindow() });
  assert.deepEqual(r.resolve('#/workspace/abc?tab=qc'), { name: 'workspace', params: { imageId: 'abc' }, query: { tab: 'qc' }, path: '/workspace/abc' });
  assert.equal(r.resolve('#/workspace/abc/').name, 'workspace');
  assert.deepEqual(r.resolve('#/compare/x/y').params, { a: 'x', b: 'y' });
  assert.equal(r.resolve('#/nope').name, 'notFound');
  assert.equal(r.resolve('#/workspace/').name, 'notFound', 'empty param does not match');
  const bad = r.resolve('#/workspace/%E0%A4%A');
  assert.equal(bad.name, 'notFound'); assert.equal(bad.error, 'malformed URL encoding');
});

test('href encodes params so awkward ids round-trip', () => {
  const r = createRouter(ROUTES, { win: fakeWindow() });
  const id = 'plate 3/well A?1 <b>';
  const h = r.href('workspace', { imageId: id }, { tab: 'qc' });
  assert.equal(h, '#/workspace/plate%203%2Fwell%20A%3F1%20%3Cb%3E?tab=qc');
  assert.equal(r.resolve(h).params.imageId, id);
  assert.throws(() => r.href('workspace', {}), /missing param/);
});

test('start emits current route, navigate triggers hashchange, stop unsubscribes', async () => {
  const win = fakeWindow('#/compare/a/b'); const r = createRouter(ROUTES, { win }); const seen = [];
  r.subscribe(x => seen.push(x.name + JSON.stringify(x.params)));
  const stop = r.start();
  r.navigate('workspace', { imageId: 'img-7' });
  await new Promise(res => setTimeout(res, 0));
  stop(); r.navigate('#/');
  await new Promise(res => setTimeout(res, 0));
  assert.deepEqual(seen, ['compare{"a":"a","b":"b"}', 'workspace{"imageId":"img-7"}']);
  console.log('route sequence:', seen.join(' → '));
});
// Verified: ran `node --test` with node v22.23.5 on 2026-12-03 → 4 pass, 0 fail;
//   "route sequence: compare{"a":"a","b":"b"} → workspace{"imageId":"img-7"}" (navigation after stop() correctly not observed).
