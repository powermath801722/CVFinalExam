// Example 02 — node:test unit-test template (Probe). Copy, rename, replace the System Under Test.
// Sources: [D] Node.js test runner https://nodejs.org/api/test.html ; [D] node:assert (strict) https://nodejs.org/api/assert.html
// Run one file:  node --test knowledge/qa-engineer/examples/02-node-test-template.test.mjs
// Run a folder:  node --test "tests/**/*.test.mjs"   (quote the glob; on Node 22 `node --test tests/` FAILS with
//                "Cannot find module …/tests" — positional args are files/globs, not directories. Bare `node --test` searches cwd.)
// Filter:        node --test --test-name-pattern="edge" <file>
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// ---- System under test (inline here so the template runs; in the repo you `import { … } from '../js/…'`) ----
/** Circularity 4πA/P² — 1 for a perfect circle, clamped to [0, 1] (pixel perimeters can overshoot). */
export function circularity(area, perimeter) {
  if (!(area >= 0) || !(perimeter > 0)) throw new RangeError('area must be ≥ 0 and perimeter > 0');
  return Math.min(1, (4 * Math.PI * area) / (perimeter * perimeter));
}
async function loadFixture(name) { return { name, objects: [{ area: Math.PI * 100, perimeter: 2 * Math.PI * 10 }, { area: 100, perimeter: 40 }] }; }

describe('circularity()', () => {
  let fixture;
  before(async () => { fixture = await loadFixture('synthetic-discs-v1'); });   // fixtures: synthetic, labelled, versioned
  after(() => { fixture = undefined; });

  it('is 1 for an ideal circle (analytic value)', () => {
    const [disc] = fixture.objects;
    assert.ok(Math.abs(circularity(disc.area, disc.perimeter) - 1) < 1e-12);
  });
  it('is π/4 for a square (analytic value)', () => {
    const [, sq] = fixture.objects;
    assert.ok(Math.abs(circularity(sq.area, sq.perimeter) - Math.PI / 4) < 1e-12);
  });
  describe('edge cases', () => {
    for (const [a, p] of [[0, 0], [-1, 4], [NaN, 4], [1, -2]]) {
      it(`rejects area=${a}, perimeter=${p}`, () => assert.throws(() => circularity(a, p), RangeError));
    }
    it('clamps overshoot to 1', () => assert.equal(circularity(100, 30), 1));
  });
});

describe('mocking timers and functions (node:test mock)', () => {
  beforeEach(() => mock.restoreAll());
  it('fake timers drive a watchdog deterministically', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const onStall = mock.fn();
    setTimeout(onStall, 20_000);               // e.g. worker watchdog: 20 s without progress
    mock.timers.tick(19_999); assert.equal(onStall.mock.callCount(), 0);
    mock.timers.tick(1);      assert.equal(onStall.mock.callCount(), 1);
    mock.timers.reset();
  });
  it('spies record calls and arguments', () => {
    const log = mock.fn();
    [3, 5].forEach(k => log('kernel', k));
    assert.deepEqual(log.mock.calls.map(c => c.arguments), [['kernel', 3], ['kernel', 5]]);
  });
});

it.todo('add a regression test for every bug fixed (link the bug report id in the test name)');
// Verified: ran `node --test knowledge/qa-engineer/examples/02-node-test-template.test.mjs` with node v22.23.5 on 2026-12-03 →
//   "# tests 10  # pass 9  # fail 0  # todo 1". Also measured: `node --test knowledge/qa-engineer/examples/` → fails with
//   "Cannot find module '…/examples'"; `node --test "knowledge/qa-engineer/examples/**/*.test.mjs"` → 10 tests, 9 pass, 1 todo.
