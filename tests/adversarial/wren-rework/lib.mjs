import { fileURLToPath as __f } from 'node:url'; import { resolve as __r, join as __j } from 'node:path'; import { tmpdir as __t } from 'node:os';
const __ROOT = __r(__f(new URL('.', import.meta.url)), '../../..');
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
export { chromium };
export async function serve() {
  const server = spawn(process.execPath, [__j(__ROOT,'tools/serve.mjs'), '--port', '0', '--quiet'], { cwd: __ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = await new Promise((res, rej) => { let b = ''; const t = setTimeout(() => rej(new Error('no url ' + b)), 10000);
    const on = d => { b += d; const m = /Serving .* at (http:\/\/[^\s]+)/.exec(b); if (m) { clearTimeout(t); res(m[1].replace(/\/$/, '')); } };
    server.stdout.on('data', on); server.stderr.on('data', on); });
  return { base, stop: () => server.kill() };
}
export const waitReady = page => page.waitForFunction(() => ['ready', 'storage', 'completed'].includes(document.getElementById('status-pill').dataset.state), null, { timeout: 90000 });
export const edgeReady = page => page.waitForFunction(() => { const st = document.querySelector('[data-testid="edge-state"]'); const e = document.querySelector('[data-testid="edge-fraction"]'); return st && st.dataset.run === 'done' && e && /\d/.test(e.textContent); }, null, { timeout: 90000 });
export const LIVE_OBSERVER = () => {
  window.__live = []; const t0 = performance.now();
  const seen = new WeakSet();
  const hook = el => { if (seen.has(el)) return; seen.add(el);
    new MutationObserver(() => { const txt = (el.textContent || '').trim(); if (txt) window.__live.push({ t: Math.round(performance.now() - t0), id: el.id || el.getAttribute('data-testid') || el.className.toString().slice(0, 30), role: el.getAttribute('role') || ('live:' + el.getAttribute('aria-live')), txt: txt.slice(0, 110) }); })
      .observe(el, { childList: true, characterData: true, subtree: true }); };
  const scan = () => document.querySelectorAll('[role=status],[role=alert],[aria-live]').forEach(hook);
  scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
};
