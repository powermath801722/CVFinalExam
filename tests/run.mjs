// node tests/run.mjs — runs every automated test and prints a summary; exit code 0 only if all pass.
//   1. unit tests:  node --test "tests/*.test.mjs"   (glob is quoted so Node expands it, not the shell)
//   2. browser:     node tests/db.browser.mjs, node tests/worker.browser.mjs, node tests/edges.browser.mjs   (Playwright Chromium)
// The end-to-end suite and the troubleshooting suite (STEP 12: one scenario per failure category + recovery UI) are separate
// because they are slower; pass --e2e to include them (node tests/e2e/e2e.mjs, node tests/troubleshooting.browser.mjs), plus the
// STEP 13 acceptance suite (tests/acceptance.browser.mjs, BASE=<origin> for the post-deploy run), plus the D24 offline checks: node tools/check-sw.mjs (PRECACHE/ASSET_DIGEST gate; fix with --fix) and node tests/offline.browser.mjs.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const withE2E = process.argv.includes('--e2e');
const steps = [
  { name: 'unit (node --test tests/*.test.mjs)', args: ['--test', 'tests/*.test.mjs'] },
  { name: 'IndexedDB + PNG labels in Chromium (tests/db.browser.mjs)', args: ['tests/db.browser.mjs'] },
  { name: 'Worker + OpenCV.js in Chromium (tests/worker.browser.mjs)', args: ['tests/worker.browser.mjs'] },
  { name: 'Edge Lab: cv.imread/cv.imshow on OffscreenCanvas in a worker, Chromium (tests/edges.browser.mjs)', args: ['tests/edges.browser.mjs'] },
  ...(withE2E ? [{ name: 'end-to-end (tests/e2e/e2e.mjs)', args: ['tests/e2e/e2e.mjs'] },
    { name: 'troubleshooting: 18 failure categories + recovery UI in Chromium (tests/troubleshooting.browser.mjs)', args: ['tests/troubleshooting.browser.mjs'] },
    { name: 'service worker PRECACHE + ASSET_DIGEST in sync with the app (tools/check-sw.mjs)', args: ['tools/check-sw.mjs'] },
    { name: 'STEP 13 acceptance: one check per bullet of assignment sections A, C, D and per masterclass slide S1-S10, real UI in Chromium (tests/acceptance.browser.mjs; writes docs/acceptance-results.md)', args: ['tests/acceptance.browser.mjs'] },
    { name: 'offline: service worker cache-first, offline reload/new tab/worker/analysis/edges/IndexedDB, update flow, Chromium (tests/offline.browser.mjs)', args: ['tests/offline.browser.mjs'] }] : []),
];

const results = [];
for (const s of steps) {
  console.log(`\n=== ${s.name} ===`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, s.args, { cwd: ROOT, stdio: 'inherit', timeout: 15 * 60 * 1000 });
  const ok = r.status === 0;
  results.push({ name: s.name, ok, secs: (Date.now() - t0) / 1000, code: r.status === null ? `signal ${r.signal || 'timeout'}` : r.status });
}

console.log('\n================ summary ================');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  (${r.secs.toFixed(1)} s${r.ok ? '' : `, exit ${r.code}`})`);
const failed = results.filter(r => !r.ok).length;
console.log(`${results.length - failed}/${results.length} test groups passed`);
process.exit(failed ? 1 : 0);
