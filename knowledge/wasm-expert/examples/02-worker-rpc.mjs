// Example 02 — persistent OpenCV worker with promise RPC, progress, errors, watchdog + recovery.
// Runs in Node using worker_threads as a stand-in for a browser Worker (same message protocol as the app's worker).
import { Worker } from 'node:worker_threads';
const WORKER = `
const { parentPort } = require('node:worker_threads');
const load = require(${JSON.stringify(new URL('../../_shared/load-opencv.cjs', import.meta.url).pathname)});
let cv; const ready = load().then(m => { cv = m; parentPort.postMessage({ type: 'ready', version: cv.getBuildInformation().match(/Version control:\\s+(\\S+)/)[1] }); });
parentPort.on('message', async ({ id, type, size }) => {
  await ready;
  try {
    if (type === 'hang') { while (true) {} }              // simulates a stuck synchronous Wasm call
    if (type === 'fail') throw new Error('bad input');
    const m = new cv.Mat(size, size, cv.CV_8UC1, new cv.Scalar(0)); const out = new cv.Mat();
    try {
      cv.circle(m, new cv.Point(size/2, size/2), size/4, new cv.Scalar(255), -1);
      parentPort.postMessage({ id, type: 'progress', stage: 'threshold' });
      const T = cv.threshold(m, out, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
      parentPort.postMessage({ id, type: 'result', value: { T, nonzero: cv.countNonZero(out), heap: cv.HEAPU8.length } });
    } finally { m.delete(); out.delete(); }
  } catch (e) { parentPort.postMessage({ id, type: 'error', message: String(e.message || e) }); }
});`;
class Client {
  constructor(timeoutMs) { this.timeoutMs = timeoutMs; this.n = 0; this.pending = new Map(); this.spawn(); }
  spawn() {
    this.w = new Worker(WORKER, { eval: true });
    this.ready = new Promise(r => this.w.once('message', m => r(m.version)));
    this.w.on('message', m => { const p = this.pending.get(m.id); if (!p) return;
      if (m.type === 'progress') return console.log('  progress', m.stage);
      clearTimeout(p.timer); this.pending.delete(m.id); m.type === 'result' ? p.res(m.value) : p.rej(new Error(m.message)); });
  }
  call(type, payload = {}) {
    const id = ++this.n;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); this.restart(); rej(new Error('watchdog timeout → worker restarted')); }, this.timeoutMs);
      this.pending.set(id, { res, rej, timer }); this.w.postMessage({ id, type, ...payload });
    });
  }
  restart() { this.w.terminate(); for (const p of this.pending.values()) { clearTimeout(p.timer); p.rej(new Error('worker restarted')); } this.pending.clear(); this.spawn(); }
}
const c = new Client(3000);
console.log('ready, OpenCV', await c.ready);
console.log('result', await c.call('analyze', { size: 256 }));
await c.call('fail').catch(e => console.log('error propagated:', e.message));
await c.call('hang').catch(e => console.log(e.message));
console.log('ready again, OpenCV', await c.ready);
console.log('result after recovery', await c.call('analyze', { size: 128 }));
await c.w.terminate();
