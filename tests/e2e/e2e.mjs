// node tests/e2e/e2e.mjs — end-to-end scenarios in real Chromium (Playwright) against tools/serve.mjs (Netlify headers emulated).
// Playwright is resolved from the environment (never installed here). Images used are the bundled SYNTHETIC samples (512 x 512).
// Exit code 0 only when every scenario passes. Output is the evidence: nothing is reported as passed without a PASS line.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-e2e-'));

// ----------------------------------------------------------------------------------------------- server
// BASE=<origin> (e.g. a deploy preview or the production URL) runs the same scenarios against that site instead of a
// local tools/serve.mjs. Origin only, no path. Without BASE the behaviour is unchanged. The scenarios use a fresh
// browser context, so the only data written is in that throw-away profile (IndexedDB of the site, not of the owner).
const EXTERNAL = (process.env.BASE || '').replace(/\/+$/, '');
if (EXTERNAL && !/^https?:\/\/[^/]+$/.test(EXTERNAL)) { console.error(`BASE must be an origin such as https://example.netlify.app (got ${EXTERNAL})`); process.exit(2); }
const server = EXTERNAL ? null : spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), '--port', '0', '--quiet'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
const BASE = EXTERNAL || await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('serve.mjs did not report a URL in 10 s:\n' + buf)), 10000);
  const on = d => { buf += d; const m = /Serving .* at (http:\/\/[^\s]+)/.exec(buf); if (m) { clearTimeout(t); resolve(m[1].replace(/\/$/, '')); } };
  server.stdout.on('data', on); server.stderr.on('data', on);
  server.on('exit', c => reject(new Error('serve.mjs exited with code ' + c + '\n' + buf)));
});
console.log(`${EXTERNAL ? 'external site (BASE)' : 'server'}: ${BASE}`);

// ----------------------------------------------------------------------------------------------- harness
const browser = await chromium.launch();
// Live runs behind an HTTPS proxy: route the context's APIRequestContext through it too (handoff row 145).
const PX = process.env.HTTPS_PROXY || process.env.https_proxy;
const viaProxy = process.env.BASE && PX ? { proxy: { server: PX }, ignoreHTTPSErrors: true } : {};
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...viaProxy });
await context.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`)); });
const page = await context.newPage();
const problems = [];
page.on('console', m => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });
page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
page.on('requestfailed', r => problems.push(`requestfailed: ${r.url()}`));
page.on('request', r => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.origin !== BASE) problems.push(`third-party request: ${r.url()}`); });

const results = [];
async function scenario(name, fn) {
  const t0 = Date.now();
  const before = problems.length;
  try {
    await fn();
    if (problems.length > before) throw new Error('console/CSP/network problems during scenario: ' + problems.slice(before).join(' | '));
    results.push({ name, ok: true }); console.log(`PASS  ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    results.push({ name, ok: false, err: e }); console.log(`FAIL  ${name}\n      ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n      ')}`);
    try { await page.screenshot({ path: path.join(TMP, `fail-${results.length}.png`) }); console.log(`      screenshot: ${path.join(TMP, `fail-${results.length}.png`)}`); } catch { /* ignore */ }
  }
}
const assert = (c, m) => { if (!c) throw new Error('assert: ' + m); };
const goto = async hash => { await page.goto(`${BASE}/${hash}`); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 15000 }); };
const route = async hash => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForFunction(() => document.querySelector('#view:not([aria-busy="true"])') && document.querySelector('#view h1'), null, { timeout: 15000 }); };
const waitReady = () => page.waitForFunction(() => ['ready', 'storage', 'completed'].includes(document.getElementById('status-pill').dataset.state), null, { timeout: 90000 });
// Test setup/inspection helper. The page CSP forbids eval, so each function imports the app's own db module itself.
const dbCall = (fn, arg) => page.evaluate(fn, arg);
const h1Text = () => page.locator('#view h1').first().innerText();
const imageByName = async name => (await dbCall(async () => { const db = await import('/js/db.js'); const out = []; for (const p of await db.listProjects()) for (const i of await db.listImages(p.id)) out.push({ id: i.id, name: i.name, projectId: i.projectId }); return out; })).find(i => i.name === name);
async function analyzeAndSave(name) {
  const img = await imageByName(name); assert(img, `image ${name} present`);
  await route(`#/analyze/${img.id}`); await waitReady();
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  const count = Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, ''));
  assert(count > 0, `${name}: object count > 0 (got ${count})`);
  await page.getByRole('button', { name: /^Save (to archive|as new analysis)$/ }).click();
  await page.locator('#view').getByText(/^Saved as analysis #/).waitFor({ timeout: 15000 });
  return { img, count };
}

// SYNTHETIC 4096 x 4096 image (400 deterministic discs) used to make jobs slow enough to interrupt / to grow the Wasm heap.
const addBig4096 = (pid, name) => dbCall(async a => {
  const db = await import('/js/db.js');
  const c = document.createElement('canvas'); c.width = c.height = 4096; const g = c.getContext('2d');
  g.fillStyle = '#141414'; g.fillRect(0, 0, 4096, 4096); g.fillStyle = '#dcdcdc';
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 400; i++) { g.beginPath(); g.arc(60 + rnd() * 3976, 60 + rnd() * 3976, 14 + rnd() * 10, 0, 6.2832); g.fill(); }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return (await db.addImage({ projectId: a.pid, blob, name: a.name, width: 4096, height: 4096, metadata: { modality: 'Fluorescence', polarity: 'Bright objects on dark', notes: 'SYNTHETIC 4096 x 4096 e2e image', synthetic: true } })).id;
}, { pid, name });
const setMaxSide4096 = () => page.locator('#view select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => o.value === '4096')); s.value = '4096'; s.dispatchEvent(new Event('change', { bubbles: true })); });

// ----------------------------------------------------------------------------------------------- scenarios
await scenario('app loads: shell, landmarks, single h1, limitations notice, no console errors or CSP violations', async () => {
  await goto('#/');
  assert((await page.locator('h1').count()) === 1, 'exactly one h1');
  assert((await h1Text()) === 'Projects', 'Projects h1');
  for (const sel of ['header', 'nav[aria-label="Main"]', 'main#main', 'footer', '#app-status[role="status"]', '#app-alert[role="alert"]', 'nav[aria-label="Breadcrumb"]']) assert((await page.locator(sel).count()) === 1, `landmark ${sel}`);
  const notice = await page.locator('#limitations-notice').innerText();
  for (const k of ['8-bit', 'synthetic', 'pixels', 'Morphology is not biology', 'segmentation uncertainty', 'cleared by the browser']) assert(notice.includes(k), `limitations notice mentions "${k}"`);
  assert((await page.locator('#footer').innerText()).includes('not a diagnostic tool'), 'footer says not diagnostic');
  assert(!(await page.title()).includes('undefined'), 'document title set');
  assert((await page.evaluate(() => window.__csp)).length === 0, 'no CSP violations');
  assert(await page.evaluate(() => !document.querySelector('[onclick],[onload],[onerror]')), 'no inline event handler attributes');
});

await scenario('worker becomes ready (status pill: Ready, engine info shown)', async () => {
  await waitReady();
  const label = await page.locator('#status-pill').innerText();
  assert(/Ready|Storage/.test(label), `pill label "${label}"`);
  await page.locator('#status-pill').click();
  const txt = await page.locator('#status-details').innerText();
  assert(/OpenCV 4\./.test(txt), `popover shows OpenCV version: ${txt.slice(0, 120)}`);
  await page.keyboard.press('Escape');
  assert(await page.locator('#status-details').isHidden(), 'Escape closes the status popover');
  assert(await page.evaluate(() => document.activeElement.id) === 'status-pill', 'focus returns to the pill');
});

await scenario('keyboard navigation of the main nav; focus lands on the h1 after navigation', async () => {
  await goto('#/');
  await page.locator('#skip-link').focus();
  await page.keyboard.press('Enter');
  assert((await page.evaluate(() => document.activeElement.tagName)) === 'H1', 'skip link moves focus to the h1');
  await page.locator('[data-nav="projects"]').focus();
  const order = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement.dataset.nav || '')); }
  assert(order.join(',') === 'analyze,compare,edges,morphometry', `Tab order through nav: ${order.join(',')}`);
  await page.locator('[data-nav="archive"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#view h1') && document.querySelector('#view h1').textContent === 'Archive');
  await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'H1', null, { timeout: 5000 }).catch(() => {});
  assert((await page.evaluate(() => document.activeElement.tagName)) === 'H1', 'focus on h1 after nav');
  assert((await page.locator('[data-nav="archive"]').getAttribute('aria-current')) === 'page', 'aria-current on active nav item');
  assert((await page.title()).startsWith('Archive'), 'title updated');
});

let projectId;
await scenario('create a project (dialog: focus, validation, Create) and import a synthetic image file', async () => {
  await goto('#/');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'New project' });
  await dlg.waitFor();
  assert(await page.evaluate(() => document.activeElement.tagName) === 'INPUT', 'dialog focuses the name field');
  await dlg.getByRole('button', { name: 'Create' }).click();
  assert(await dlg.getByText('Enter a project name.').isVisible(), 'empty name is refused with a message');
  await dlg.getByLabel(/^Name/).fill('E2E demo');
  await dlg.getByRole('button', { name: 'Create' }).click();
  await page.waitForURL(/#\/project\//);
  await page.waitForFunction(() => document.querySelector('#view h1') && /E2E demo/.test(document.querySelector('#view h1').textContent));
  projectId = decodeURIComponent(page.url().split('#/project/')[1]);
  await page.locator('input[type=file]').first().setInputFiles(path.join(ROOT, 'samples', 'synthetic', 'touching_s1.png'));
  await page.getByRole('link', { name: 'touching_s1.png' }).first().waitFor({ timeout: 20000 });
  const imgs = await dbCall(async id => { const db = await import('/js/db.js'); return (await db.listImages(id)).map(i => ({ n: i.name, sha: i.sha256, w: i.width })); }, projectId);
  assert(imgs.length === 1 && /^[0-9a-f]{64}$/.test(imgs[0].sha) && imgs[0].w === 512, `image stored with SHA-256: ${JSON.stringify(imgs)}`);
});

await scenario('add bundled synthetic samples (labelled SYNTHETIC, ground-truth masks attached)', async () => {
  await route(`#/project/${projectId}`);
  await page.getByRole('button', { name: 'Add samples' }).click();
  await page.getByRole('link', { name: 'baseline_s1.png' }).first().waitFor({ timeout: 60000 });
  const n = await dbCall(async id => { const db = await import('/js/db.js'); const imgs = await db.listImages(id); let a = 0; for (const i of imgs) a += (await db.listAnnotations(i.id)).length; return { imgs: imgs.length, anns: a, syn: imgs.filter(i => i.metadata.synthetic === true).length }; }, projectId);
  assert(n.imgs >= 10 && n.anns >= 9 && n.syn >= 9, `samples imported: ${JSON.stringify(n)}`);
  assert((await page.locator('#view').innerText()).includes('Synthetic'), 'Synthetic badge visible');
});

let baseline;
await scenario('run the default analysis: count > 0 and the overlay canvas is drawn', async () => {
  const r = await analyzeAndSave('baseline_s1.png'); baseline = r;
  const drawn = await page.evaluate(() => {
    const c = document.querySelector('.viewer__layer--overlay'); if (!c || !c.getContext) return -1;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n;
  });
  assert(drawn > 100, `overlay has drawn pixels (${drawn})`);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples', 'MANIFEST.json'), 'utf8')).images.find(i => i.file === 'baseline_s1.png');
  console.log(`      baseline_s1.png: ${r.count} objects found (generator placed ${manifest.n_objects}; SYNTHETIC)`);
  assert((await page.locator('#view').innerText()).includes('Objects (algorithm count)'), 'result labelled as an algorithm count');
});

await scenario('compare pipelines on one image (all 10 run; table and overlays shown)', async () => {
  await route(`#/compare/${baseline.img.id}`); await waitReady();
  await page.getByRole('button', { name: 'Run all 10 pipelines' }).click();
  await page.waitForFunction(() => document.querySelectorAll('ul[aria-label="Pipeline results"] > li').length >= 10, null, { timeout: 170000 });
  const rows = await page.locator('table:has(caption:has-text("Pipeline comparison")) tbody tr').count();
  assert(rows >= 10, `comparison table rows: ${rows}`);
  const text = await page.locator('#view').innerText();
  assert(/Dice \d\.\d{3}/.test(text) && text.includes('Highest F1 on this image'), 'reference scores and honest "highest F1 on this image" wording');
  assert(text.includes('One image is not a validation'), 'one-image caveat shown');
});

await scenario('validation on a synthetic sample with its labels: Dice reported', async () => {
  await route(`#/validate/${baseline.img.id}`);
  await page.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 20000 });
  const t = await page.locator('table:has(caption:has-text("Metrics:"))').innerText();
  const m = /Dice \(pixel overlap\)\s+(\d\.\d{3})/.exec(t);
  assert(m, `Dice shown: ${t.slice(0, 200)}`);
  assert(Number(m[1]) > 0.5, `Dice plausible on SYNTHETIC baseline (${m[1]})`);
  assert((await page.locator('#view').innerText()).includes('SYNTHETIC'), 'synthetic caveat visible');
  await page.getByRole('button', { name: 'Save this validation' }).click();
  await page.locator('#view').getByText('Validation saved to the archive.').waitFor();
  console.log(`      Dice ${m[1]} on SYNTHETIC baseline_s1.png`);
});

await scenario('B1 polarity: validate baseline, touching and sparse (bright on dark) gives F1 well above 0; only brightfield-like gets the Invert hint', async () => {
  // touching_s1.png was imported as a plain file earlier (no reference): attach its exact SYNTHETIC ground truth first.
  const tImg = await imageByName('touching_s1.png');
  await dbCall(async id => { const db = await import('/js/db.js'); if ((await db.listAnnotations(id)).length) return; const blob = await (await fetch('/samples/synthetic/touching_s1_labels.png')).blob(); const r = await db.getImage(id); await db.saveAnnotation({ imageId: id, projectId: r.projectId, labelsBlob: blob, width: 512, height: 512, source: 'synthetic-ground-truth', annotator: 'generator (exact by construction)', note: 'SYNTHETIC ground truth' }); }, tImg.id);
  const f1s = {};
  for (const n of ['baseline_s1.png', 'touching_s1.png', 'sparse_s1.png']) {
    const img = await imageByName(n);
    const pol = await dbCall(async id => { const db = await import('/js/db.js'); return (await db.getImage(id)).metadata.polarity; }, img.id);
    await route(`#/validate/${img.id}`); await waitReady();
    // Use the same path a user takes: run the default analysis from Validate (it must not invert bright-on-dark images).
    await page.getByRole('button', { name: 'Run default analysis now' }).click();
    await page.locator('table:has(caption:has-text("Metrics:"))').waitFor({ timeout: 60000 });
    const t = await page.locator('table:has(caption:has-text("Metrics:"))').innerText();
    const m = /Object F1 \(IoU > 0\.5\)\s+(\d\.\d{3})/.exec(t);
    assert(m, `${n}: object F1 shown`);
    f1s[n] = Number(m[1]);
    const ref = await dbCall(async id => { const db = await import('/js/db.js'); return (await db.listAnnotations(id)).length; }, img.id);
    if (ref) assert(f1s[n] > 0.3, `${n} (polarity "${pol}"): object F1 ${m[1]} must be well above 0`);
  }
  console.log(`      object F1 (SYNTHETIC): ${JSON.stringify(f1s)}`);
  // Analyze hint: only the dark-on-bright image shows it; Compare only claims Invert for that image.
  const hint = async n => { const img = await imageByName(n); await route(`#/analyze/${img.id}`); return (await page.locator('#view').innerText()).includes('Turn on Invert'); };
  for (const n of ['baseline_s1.png', 'touching_s1.png', 'sparse_s1.png', 'dense_s1.png']) assert(!(await hint(n)), `${n}: no false Invert hint`);
  assert(await hint('brightfield-like_s1.png'), 'brightfield-like_s1.png (dark on bright) shows the Invert hint');
  const cmp = async n => { const img = await imageByName(n); await route(`#/compare/${img.id}`); return (await page.locator('#view').innerText()); };
  await page.getByRole('button', { name: 'Run all 10 pipelines' }).count();
  assert(!(await cmp('baseline_s1.png')).includes('Invert was applied'), 'Compare does not claim Invert for baseline');
});

await scenario('B2 compare: no star and no ranking when every pipeline scores 0 against the reference', async () => {
  const img = await imageByName('baseline_s1.png');
  const badId = await dbCall(async id => {
    const db = await import('/js/db.js'); const L = await import('/js/labels.js'); const lab = new Int32Array(512 * 512); for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) lab[y * 512 + x] = 1; // one 3x3 object in a corner: matches nothing
    const blob = await L.labelsToPngBlob(lab, 512, 512);
    const imgRec = await db.getImage(id);
    const a = await db.saveAnnotation({ imageId: id, projectId: imgRec.projectId, labelsBlob: blob, width: 512, height: 512, source: 'imported', annotator: 'e2e', note: 'deliberately non-matching reference' });
    return a.id;
  }, img.id);
  await route('#/archive'); // leave Compare first so the view re-reads the annotation list
  await route(`#/compare/${img.id}`); await waitReady();
  await page.getByRole('button', { name: 'Run all 10 pipelines' }).click();
  await page.waitForFunction(() => document.querySelectorAll('ul[aria-label="Pipeline results"] > li').length >= 10, null, { timeout: 170000 });
  assert((await page.locator('#view').innerText()).includes('Highest F1 on this image'), 'with the correct reference a best pipeline is starred');
  await page.locator('#cmp-ref').selectOption(badId);
  await page.getByText('No pipeline matched the reference').waitFor({ timeout: 10000 });
  const text = await page.locator('#view').innerText();
  assert(!text.includes('Highest F1 on this image'), 'no "Highest F1" star when the top F1 is 0');
  assert(!text.includes('Ranked by object F1'), 'no ranking claim for an all-zero tie');
});

await scenario('statistics refuse inference with 1 replicate per group, then run with 2 (replicate-aware)', async () => {
  const ids = { 'baseline_s1.png': (await imageByName('baseline_s1.png')).id, 'dense_s1.png': (await imageByName('dense_s1.png')).id };
  await dbCall(async a => { const db = await import('/js/db.js'); await db.updateImageMetadata(a.c1, { group: 'Control', bioReplicate: 'C1' }); await db.updateImageMetadata(a.t1, { group: 'Treated', bioReplicate: 'T1' }); }, { c1: ids['baseline_s1.png'], t1: ids['dense_s1.png'] });
  await analyzeAndSave('dense_s1.png');
  await route(`#/quant/${projectId}`);
  await page.getByText(/Group comparison needs at least 2 biological replicates per group/).first().waitFor({ timeout: 15000 });
  let text = await page.locator('#view').innerText();
  assert(/pseudoreplication/i.test(text) && (await page.getByRole('link', { name: 'Learn about replicates' }).count()) === 1, 'refusal explains the rule and links to Learn about replicates');
  await page.getByRole('button', { name: 'Compare groups' }).click({ force: true }); // aria-disabled but focusable: activating it must explain, not compute
  text = await page.locator('#view').innerText();
  assert(!/Welch t-test/.test(text) && !/p = /.test(text), 'no test statistics or p-values shown with 1 replicate per group');
  assert(/n = 1 biological replicate/.test(text), 'n reported as biological replicates');
  // second replicate per group
  const noisy = (await imageByName('noisy_s1.png')).id, sparse = (await imageByName('sparse_s1.png')).id;
  await dbCall(async a => { const db = await import('/js/db.js'); await db.updateImageMetadata(a.c2, { group: 'Control', bioReplicate: 'C2' }); await db.updateImageMetadata(a.t2, { group: 'Treated', bioReplicate: 'T2' }); }, { c2: noisy, t2: sparse });
  await analyzeAndSave('noisy_s1.png'); await analyzeAndSave('sparse_s1.png');
  await route(`#/quant/${projectId}`);
  await page.getByRole('button', { name: 'Compare groups' }).click();
  await page.getByText('Welch t-test').waitFor({ timeout: 15000 });
  text = await page.locator('#view').innerText();
  assert(/n = 2 biological replicates/.test(text) && /power is very low/.test(text), 'n = 2 biological replicates per group, with the low-power warning');
  assert(text.indexOf('Hedges g') > text.indexOf('Difference of group means of replicate') && text.indexOf('Welch t-test') > text.indexOf('Hedges g') && text.indexOf('Mann–Whitney') > text.indexOf('Welch t-test'), 'results in the fixed order: difference/CI, Hedges g, Welch, Mann–Whitney');
  assert(text.includes('smallest possible exact Mann–Whitney p is 0.33') && text.includes('Exploratory comparison — choose your feature and groups before looking at results'), 'MW floor line (2 vs 2: 2/C(4,2)) and exploratory heading shown');
  assert(text.includes('Confounding checklist') && text.includes('These intervals do not include segmentation uncertainty'), 'checklist and segmentation-uncertainty line shown');
  assert(text.includes('Hedges g') && text.includes('Mann–Whitney'), 'effect size and rank test shown');
  assert((await page.locator('figure svg').count()) >= 1, 'SuperPlot SVG present');
  assert((await page.locator('figure svg[role="img"]').count()) >= 1, 'SuperPlot has an accessible name');
  await page.getByRole('button', { name: /Compare all features/ }).click();
  await page.getByText(/Holm-adjusted/).first().waitFor();
  assert((await page.locator('#view').innerText()).includes('Exploratory'), 'multiple features labelled exploratory');
});

await scenario('quality page measures every image and ranks focus within the project', async () => {
  await route(`#/qc/${projectId}`); await waitReady();
  await page.getByRole('button', { name: 'Measure quality of all images' }).click();
  await page.locator('#view').getByText(/^Measured \d+ images\.$/).waitFor({ timeout: 120000 });
  const text = await page.locator('#view').innerText();
  assert(/Focus rank/.test(text) && /possible issue/i.test(text), 'focus rank and "possible issue" wording');
  const blurry = /.{0,40}\b(is|are|looks?) (blurry|out of focus)\b.{0,40}/i.exec(text);
  assert(!blurry, `no absolute blur verdict (found: ${blurry && blurry[0]})`);
});

await scenario('export then import round-trip verifies hashes', async () => {
  await route('#/archive');
  await page.getByRole('button', { name: 'Export project E2E demo' }).click();
  const dlg = page.getByRole('dialog'); await dlg.waitFor();
  assert((await dlg.innerText()).includes('metadata'), 'export dialog warns that metadata is included');
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Export', exact: true }).click()]);
  const file = path.join(TMP, dl.suggestedFilename()); await dl.saveAs(file);
  assert(/\.msrl\.json$/.test(file) && fs.statSync(file).size > 10000, `export file ${path.basename(file)} (${fs.statSync(file).size} bytes)`);
  await page.keyboard.press('Escape').catch(() => {});
  const before = await dbCall(async () => { const db = await import('/js/db.js'); return (await db.listProjects()).length; });
  await page.locator('input[type=file]').first().setInputFiles(file);
  await page.locator('#view').getByText(/All hashes verified\./).waitFor({ timeout: 60000 });
  const after = await dbCall(async () => { const db = await import('/js/db.js'); return (await db.listProjects()).length; });
  assert(after === before + 1, `project imported as a new project (${before} -> ${after})`);
  await page.getByRole('button', { name: 'Verify archive' }).click();
  await page.locator('#view').getByText(/match their recorded SHA-256 hashes/).waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Reset database…' }).click();
  const rd = page.getByRole('dialog', { name: 'Reset database?' }); await rd.waitFor();
  assert(await page.evaluate(() => document.activeElement.textContent) === 'Cancel', 'destructive dialog focuses Cancel');
  assert(/permanently deletes \d+ projects?, \d+ images? and \d+ analys[ie]s?/.test(await rd.innerText()), 'reset dialog shows counts');
  assert((await rd.getByRole('button', { name: 'Export all projects' }).count()) === 1, 'reset dialog offers Export all projects');
  const del = rd.getByRole('button', { name: 'Delete Everything' });
  assert(await del.isDisabled(), 'Delete Everything disabled until the field matches');
  await rd.getByLabel('Type RESET to confirm').fill('reset');
  assert(await del.isDisabled(), 'case-sensitive: "reset" does not enable the button');
  await rd.getByLabel('Type RESET to confirm').fill('RESET ');
  assert(await del.isDisabled(), 'no trimming: "RESET " does not enable the button');
  await rd.getByLabel('Type RESET to confirm').fill('RESET');
  assert(await del.isEnabled(), 'exact RESET enables the button');
  await rd.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#view').getByText('Reset cancelled. Nothing was deleted.').waitFor();
  assert((await dbCall(async () => { const db = await import('/js/db.js'); return (await db.listProjects()).length; })) === after, 'cancelled reset deleted nothing');
});

await scenario('archive: no literal "null", anchors focus their h2, history filter, recovery section', async () => {
  await route('#/archive');
  const txt = await page.locator('#storage').innerText();
  assert(!/\bnull\b/.test(await page.locator('#view').innerText()), 'no literal "null" anywhere on Archive');
  assert(/Used .* of /.test(txt), 'storage card shows usage');
  for (const [a, h2] of [['reset', 'Danger zone'], ['history', 'History'], ['recovery', 'Recovery'], ['export', 'Export and import'], ['verify', 'Verify archive'], ['storage', 'Storage']]) {
    await page.evaluate(x => { location.hash = '#/archive#' + x; }, a);
    await page.waitForFunction(t => document.activeElement && document.activeElement.tagName === 'H2' && document.activeElement.textContent === t, h2, { timeout: 5000 });
  }
  await route('#/archive');
  await page.getByLabel('Filter by action').selectOption('export');
  const actions = await page.locator('table:has(caption:has-text("Recent actions")) tbody tr td:nth-child(2)').allInnerTexts();
  assert(actions.length > 0 && actions.every(a => a === 'export'), `filter shows only export rows (${actions.join(',')})`);
  const rec = await page.locator('#recovery').innerText();
  assert(rec.includes('Cancel current job') && rec.includes('Restart image engine') && rec.includes('Last engine restart'), 'recovery section');
  await page.getByLabel('Filter by action').selectOption('analyse');
  assert((await page.locator('#history button:has-text("Reproduce")').count()) > 0, 'analysis rows offer Reproduce');
});

await scenario('recovery: Clear temporary processing resources reports heap before/after, restarts the worker, leaves every project intact', async () => {
  const snap = () => dbCall(async () => { const db = await import('/js/db.js'); const o = { projects: 0, images: 0, analyses: 0, annotations: 0, shas: [] }; for (const p of await db.listProjects()) { o.projects++; o.analyses += (await db.listAnalyses({ projectId: p.id })).length; for (const i of await db.listImages(p.id)) { o.images++; o.shas.push(i.sha256); o.annotations += (await db.listAnnotations(i.id)).length; } } o.shas.sort(); return o; });
  const big = await addBig4096(projectId, 'e2e-heap-4096.png');
  await route(`#/analyze/${big}`); await waitReady(); await setMaxSide4096();   // a 4096 px job grows the Wasm heap
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 120000 });
  const before = await snap();
  await route('#/archive'); await waitReady();
  const heapLine = await page.locator('#recovery').innerText();
  assert(/Engine memory \(Wasm heap\): \d+ MB/.test(heapLine), `heap shown before clearing: ${heapLine.slice(0, 160)}`);
  const btn = page.getByRole('button', { name: 'Clear temporary processing resources' });
  assert((await btn.count()) === 1, 'Clear temporary processing resources button present in Archive > Recovery');
  await btn.click();
  const out = page.locator('[data-testid="clear-resources-result"]');
  await page.waitForFunction(() => /Wasm heap\): \d+ MB before, \d+ MB after/.test(document.querySelector('[data-testid="clear-resources-result"]').textContent), null, { timeout: 60000 });
  const m = /(\d+) MB before, (\d+) MB after/.exec(await out.innerText());
  assert(Number(m[2]) < Number(m[1]) && Number(m[2]) > 0, `heap after (${m[2]} MB) is reported and smaller than before (${m[1]} MB)`);
  console.log(`      Wasm heap: ${m[1]} MB before, ${m[2]} MB after clearing (measured in this run)`);
  await waitReady();
  assert(/Ready|Storage/.test(await page.locator('#status-pill').innerText()), 'worker ready after clearing');
  assert(/Last engine restart: .*temporary resources cleared by you/.test(await page.locator('#recovery').innerText()), 'restart recorded with its reason');
  const after = await snap();
  assert(JSON.stringify(before) === JSON.stringify(after), `IndexedDB untouched (projects/images/analyses/annotations/SHA-256): ${JSON.stringify({ ...before, shas: before.shas.length })} vs ${JSON.stringify({ ...after, shas: after.shas.length })}`);
  // the engine works again
  const img = await imageByName('baseline_s1.png');
  await route(`#/analyze/${img.id}`); await waitReady();
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 90000 });
  assert(Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) > 0, 'analysis runs after the worker was restarted');
  await dbCall(async id => { const db = await import('/js/db.js'); await db.deleteImage(id); }, big);   // test clean-up of the synthetic image
});

await scenario('recovery: reload mid-job shows "interrupted" banner; Re-run restores the configuration and completes; Discard clears it', async () => {
  const big = await addBig4096(projectId, 'e2e-big-4096.png');
  await route(`#/analyze/${big}`); await waitReady();
  // full resolution (maxSide 4096) so the job is slow enough to be interrupted
  await setMaxSide4096();
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await page.waitForFunction(() => document.getElementById('status-pill').dataset.state === 'processing' || document.getElementById('status-pill').dataset.state === 'stalled', null, { timeout: 30000 });
  const desc = await page.evaluate(() => JSON.parse(localStorage.getItem('msrl.activeJob') || 'null'));
  assert(desc && desc.imageId === big && desc.config.maxSide === 4096 && /^[0-9a-f]{64}$/.test(desc.configHash) && desc.startedAt, `job descriptor persisted while running: ${JSON.stringify(desc && { imageId: desc.imageId, maxSide: desc.config.maxSide, hash: String(desc.configHash).slice(0, 8) })}`);
  assert(JSON.stringify(desc).length < 20000, `descriptor is small (${JSON.stringify(desc).length} bytes)`);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 15000 });
  const banner = page.locator('[data-banner="job-interrupted"]');
  await banner.waitFor({ timeout: 15000 });
  const bt = await banner.innerText();
  assert(/analysis of .e2e-big-4096\.png. was interrupted/i.test(bt) && /Re-run/.test(bt) && /Discard/.test(bt), `banner text: ${bt.replace(/\s+/g, ' ')}`);
  assert(/Troubleshooting guide/.test(bt), 'banner links to the troubleshooting guide');
  assert((await dbCall(async () => { const db = await import('/js/db.js'); let n = 0; for (const p of await db.listProjects()) for (const i of await db.listImages(p.id)) if (i.name === 'e2e-big-4096.png') n++; return n; })) === 1, 'original image still stored after the interruption');
  await banner.getByRole('button', { name: 'Re-run' }).click();
  await page.waitForFunction(id => location.hash === `#/analyze/${id}`, big, { timeout: 10000 });
  await page.locator('[data-testid="object-count"]').waitFor({ timeout: 175000 });
  const restored = await page.locator('#view select').evaluateAll(sels => { const s = sels.find(x => [...x.options].some(o => o.value === '4096')); return s ? s.value : null; });
  assert(restored === '4096', `Re-run restored maxSide 4096 (select value ${restored})`);
  assert(Number((await page.locator('[data-testid="object-count"]').innerText()).replace(/,/g, '')) > 0, 'Re-run completed with objects (SYNTHETIC image)');
  assert((await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null, 'descriptor cleared on success');
  assert((await page.locator('[data-banner="job-interrupted"]').count()) === 0, 'banner gone after Re-run');
  // Discard path (a stale descriptor, as left by a closed tab)
  await page.evaluate(id => localStorage.setItem('msrl.activeJob', JSON.stringify({ v: 1, runId: 'x', tab: 'other-tab', imageId: id, imageName: 'e2e-big-4096.png', config: { maxSide: 1024 }, configHash: null, startedAt: new Date().toISOString(), heartbeat: 0 })), big);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 15000 });
  await page.locator('[data-banner="job-interrupted"]').waitFor({ timeout: 15000 });
  await page.locator('[data-banner="job-interrupted"]').getByRole('button', { name: 'Discard' }).click();
  assert((await page.locator('[data-banner="job-interrupted"]').count()) === 0 && (await page.evaluate(() => localStorage.getItem('msrl.activeJob'))) === null, 'Discard removes the banner and the descriptor');
  // a live descriptor of another tab (fresh heartbeat) is not reported as interrupted
  await page.evaluate(id => localStorage.setItem('msrl.activeJob', JSON.stringify({ v: 1, runId: 'y', tab: 'other-tab', imageId: id, imageName: 'x', config: { maxSide: 1024 }, heartbeat: Date.now() })), big);
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 15000 });
  assert((await page.locator('[data-banner="job-interrupted"]').count()) === 0, 'another tab\'s running job is not shown as interrupted');
  await page.evaluate(() => localStorage.removeItem('msrl.activeJob'));
  await dbCall(async id => { const db = await import('/js/db.js'); await db.deleteImage(id); }, big);   // test clean-up of the synthetic image
});

await scenario('recovery: delete image / delete project / reset all offer "Export first" and never delete without confirmation', async () => {
  const img = await imageByName('sparse_s1.png');
  await route(`#/project/${projectId}`);
  // image with dependents (it has analyses and a reference mask): confirm dialog with Export first; Cancel deletes nothing
  await page.getByRole('button', { name: 'More actions for sparse_s1.png' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  const dlg = page.getByRole('dialog', { name: /^Delete “sparse_s1\.png”\?/ }); await dlg.waitFor();
  assert(/also deletes \d+ analys[ie]s?, \d+ annotations? and \d+ validations?/.test(await dlg.innerText()), 'dialog lists the dependents that go with the image');
  assert((await dlg.getByRole('button', { name: 'Export first' }).count()) === 1, 'delete-image dialog offers Export first');
  assert(await page.evaluate(() => document.activeElement.textContent) === 'Cancel', 'destructive dialog focuses Cancel');
  const [dl1] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Export first' }).click()]);
  assert(/\.msrl\.json$/.test(dl1.suggestedFilename()), `delete-image Export first downloads a package (${dl1.suggestedFilename()})`);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  assert((await imageByName('sparse_s1.png')) && (await imageByName('sparse_s1.png')).id === img.id, 'cancelling the dialog deleted nothing');
  // an image without dependents is confirmed too (no deferred "undo" deletion of originals)
  await dbCall(async pid => { const db = await import('/js/db.js'); const c = document.createElement('canvas'); c.width = c.height = 16; c.getContext('2d').fillRect(0, 0, 8, 8); const blob = await new Promise(r => c.toBlob(r, 'image/png')); await db.addImage({ projectId: pid, blob, name: 'e2e-lonely.png', width: 16, height: 16, metadata: { synthetic: true } }); }, projectId);
  await route('#/'); await route(`#/project/${projectId}`);
  await page.getByRole('button', { name: 'More actions for e2e-lonely.png' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  const d2 = page.getByRole('dialog', { name: /^Delete “e2e-lonely\.png”\?/ }); await d2.waitFor();
  assert((await imageByName('e2e-lonely.png')) !== undefined, 'image still stored while the confirmation is open');
  await d2.getByRole('button', { name: 'Cancel' }).click();
  assert((await imageByName('e2e-lonely.png')) !== undefined, 'Cancel keeps the image');
  await page.getByRole('button', { name: 'More actions for e2e-lonely.png' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page.getByRole('dialog', { name: /^Delete “e2e-lonely\.png”\?/ }).getByRole('button', { name: 'Delete Image' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-image-id]') || ![...document.querySelectorAll('[data-image-id] a')].some(a => a.textContent === 'e2e-lonely.png'));
  assert((await imageByName('e2e-lonely.png')) === undefined, 'confirmed delete removed the image');
  // project: Export first
  await page.getByRole('button', { name: 'More actions for E2E demo' }).click();
  await page.getByRole('menuitem', { name: 'Delete project…' }).click();
  const pd = page.getByRole('dialog', { name: /^Delete “E2E demo”\?/ }); await pd.waitFor();
  assert((await pd.getByRole('button', { name: 'Export first' }).count()) === 1, 'delete-project dialog offers Export first');
  const [dl2] = await Promise.all([page.waitForEvent('download'), pd.getByRole('button', { name: 'Export first' }).click()]);
  assert(/\.msrl\.json$/.test(dl2.suggestedFilename()), `delete-project Export first downloads a package (${dl2.suggestedFilename()})`);
  await pd.getByRole('button', { name: 'Cancel' }).click();
  assert((await imageByName('sparse_s1.png')) !== undefined, 'cancelled project delete kept the data');
  // Reset dialog: Export all projects downloads one package per project
  await route('#/archive');
  await page.getByRole('button', { name: 'Reset database…' }).click();
  const rd = page.getByRole('dialog', { name: 'Reset database?' }); await rd.waitFor();
  const n = await dbCall(async () => { const db = await import('/js/db.js'); return (await db.listProjects()).length; });
  const files = [];
  page.on('download', d => files.push(d.suggestedFilename()));
  await rd.getByRole('button', { name: 'Export all projects' }).click();
  await rd.getByText(/^Exported \d+ projects?\./).waitFor({ timeout: 90000 });
  await page.waitForTimeout(500);
  assert(files.length === n && files.every(f => /\.msrl\.json$/.test(f)), `Export all projects produced ${files.length} package(s) for ${n} project(s)`);
  await rd.getByRole('button', { name: 'Cancel' }).click();
  assert((await dbCall(async () => { const db = await import('/js/db.js'); return (await db.listProjects()).length; })) === n, 'nothing deleted by exporting or cancelling');
});

await scenario('recovery: troubleshooting guide is linked from Troubleshooting, Archive > Recovery and the engine-error banner and resolves (HTTP 200)', async () => {
  const hrefs = {};
  await route('#/troubleshooting');
  hrefs.page = await page.locator('[data-testid="trouble-guide"] a[href$="troubleshooting.md"]').getAttribute('href');
  await route('#/archive');
  hrefs.recovery = await page.locator('#recovery a[href$="troubleshooting.md"]').getAttribute('href');
  // engine-error banner: render the real StatusController with a worker error in a scratch container
  hrefs.banner = await page.evaluate(async () => {
    const { StatusController } = await import('/js/ui/status.js');
    const mk = () => { const d = document.createElement('div'); document.body.append(d); return d; };
    const els = { pill: document.createElement('button'), popover: mk(), live: mk(), alert: mk(), notices: mk(), toasts: mk() };
    document.body.append(els.pill);
    const sc = new StatusController(els, {});
    sc.fail('worker', { message: 'e2e simulated crash', stage: 'threshold' });
    const a = els.notices.querySelector('[data-banner="engine-error"] a[href$="troubleshooting.md"]');
    const href = a ? a.getAttribute('href') : null;
    for (const e of Object.values(els)) e.remove();
    return href;
  });
  for (const [where, href] of Object.entries(hrefs)) {
    assert(href && href === hrefs.page, `${where}: link present (${href})`);
    const resp = await page.request.get(new URL(href, page.url()).href);
    assert(resp.status() === 200, `${where}: ${href} -> HTTP ${resp.status()}`);
    assert(/markdown|text\/plain/.test(resp.headers()['content-type'] || ''), `${where}: content-type ${resp.headers()['content-type']}`);
    assert((await resp.text()).length > 200, `${where}: guide has content`);
  }
});

await scenario('Scribe fixes: GIF/WebP/BMP unsupported message, 64 Mpx refusal before decoding, pre-flight "too large" message, recovering text, blocked-upgrade wording', async () => {
  const r = await page.evaluate(async () => {
    const I = await import('/js/ui/images.js'); const { StatusController } = await import('/js/ui/status.js');
    const out = {};
    const tryFile = async bytes => { try { await I.prepareImageFile(new File([new Uint8Array(bytes)], 'x.bin')); return 'accepted'; } catch (e) { return `${e.name}|${e.what || ''}`; } };
    out.gif = await tryFile([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]);
    out.webp = await tryFile([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    out.bmp = await tryFile([0x42, 0x4d, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array(33); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); const dv = new DataView(png.buffer); dv.setUint32(16, 20000); dv.setUint32(20, 20000); png[24] = 8; png[25] = 0;
    let c = 0xffffffff; for (let i = 12; i < 29; i++) { c ^= png[i]; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } dv.setUint32(29, (c ^ 0xffffffff) >>> 0);   // valid IHDR CRC
    out.bigPng = await tryFile(png);   // header says 400 Mpx, body is garbage: only a pre-decode refusal yields UnsupportedImageError; a bad CRC would instead give DecodeError
    out.hdr = JSON.stringify(I.headerSize(png, 'png'));
    const mk = () => { const d = document.createElement('div'); document.body.append(d); return d; };
    const els = { pill: document.createElement('button'), popover: mk(), live: mk(), alert: mk(), notices: mk(), toasts: mk() }; document.body.append(els.pill);
    const sc = new StatusController(els, {});
    const err = Object.assign(new Error('Estimated Wasm memory for this analysis is 912 MB (4096×4096, analysed at 4096×4096; limit 900 MB) — try a smaller maxSide or downscale the image.'), { reason: 'too-large', code: 'too-large', stage: 'preflight' });
    sc.failFrom(err, {});
    out.tooLarge = els.notices.querySelector('[data-banner="engine-error"]').innerText + '|' + !!els.notices.querySelector('a[href$="troubleshooting.md"]');
    sc.onClientState('recovering', { reason: 'crash' }); sc.clearError(); sc.onClientState('recovering', { reason: 'crash' });
    out.recovering = sc.derive().text;
    for (const e of Object.values(els)) e.remove();
    return out;
  });
  assert(r.gif === 'UnsupportedImageError|GIF files are' && r.webp === 'UnsupportedImageError|WebP files are' && r.bmp === 'UnsupportedImageError|BMP files are', `GIF/WebP/BMP -> unsupported: ${r.gif}, ${r.webp}, ${r.bmp}`);
  assert(r.bigPng === 'UnsupportedImageError|images above 64 megapixels are', `64 Mpx refused from the header before decoding (${r.bigPng}; header ${r.hdr})`);
  assert(/too large to analyse safely \(estimated 912 MB\)\. Lower the Resolution/.test(r.tooLarge) && !/ran out of memory/.test(r.tooLarge) && r.tooLarge.endsWith('|true'), `pre-flight message: ${r.tooLarge}`);
  assert(!/Last parameters will be restored/.test(r.recovering) && /Run again/.test(r.recovering), `recovering text: ${r.recovering}`);
  await route('#/troubleshooting');
  assert((await page.locator('#view').textContent()).includes('Split the project into smaller projects and export each'), 'in-app export-size advice matches the error text');
});

// ----------------------------------------------------------------------------------------------- masterclass mission (slide 10)
// Choose -> Process -> Save -> Compare -> Improve, then reload and offline. Images are the bundled SYNTHETIC samples.
const edgeNum = async () => Number((await page.locator('[data-testid="edge-fraction"]').innerText()).replace(/[^\d.]/g, ''));
// Deterministic waits: the view marks its run state (pending | running | done | error | saved); we wait for 'done' (never a stale previous result).
const edgeReady = () => page.waitForFunction(() => { const st = document.querySelector('[data-testid="edge-state"]'); const e = document.querySelector('[data-testid="edge-fraction"]'); return st && st.dataset.run === 'done' && e && /\d/.test(e.textContent); }, null, { timeout: 90000 });
const edgeSave = async () => {   // click Save and wait until the save (incl. the refreshed list) has resolved
  const prev = await page.locator('#edge-save-why').getAttribute('data-saved');
  await page.getByRole('button', { name: 'Save experiment' }).click();
  // identical settings already saved on this image -> "Save another copy?" confirmation (Wren N5); accept it
  const dlg = page.getByRole('dialog');
  await Promise.race([dlg.waitFor({ timeout: 30000 }).then(() => dlg.getByRole('button', { name: 'Save another copy' }).click()).catch(() => {}),
    page.waitForFunction(p => { const e = document.getElementById('edge-save-why'); return e && e.dataset.saved && e.dataset.saved !== p; }, prev, { timeout: 30000 })]);
  await page.waitForFunction(p => { const e = document.getElementById('edge-save-why'); return e && e.dataset.saved && e.dataset.saved !== p; }, prev, { timeout: 30000 });
};
const setSlider = (id, v) => page.evaluate(([i, val]) => { const el = document.getElementById(i); el.value = String(val); el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
let mission = null;

await scenario('Edge Lab nav: keyboard reachable, route #/edges shows h1, callout and checklist, picker lists images', async () => {
  await goto('#/');
  await page.locator('[data-nav="edges"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#view h1') && document.querySelector('#view h1').textContent === 'Edge Lab');
  assert((await page.locator('[data-nav="edges"]').getAttribute('aria-current')) === 'page', 'aria-current on Edge Lab');
  assert(await page.evaluate(() => location.hash.startsWith('#/edges')), 'hash is #/edges...');
  await route('#/edges');
  const txt = await page.locator('#view').innerText();
  for (const k of ['Edges are clues, not understanding', 'Question these edges', 'How this page computes', 'Measured on this device', 'JavaScript', 'WebAssembly', 'IndexedDB']) assert(txt.includes(k), `Edge Lab home mentions "${k}"`);
  assert((await page.locator('#view ul[aria-label="Images"] a').count()) > 0, 'image list present');
  assert((await page.locator('[data-testid="edge-quickpick"]').count()) === 1, 'quick-pick control present');
});

await scenario('mission 1/4: import 3 photos, run the five steps, change a threshold, save two experiments', async () => {
  mission = await dbCall(async () => { const db = await import('/js/db.js'); const p = await db.createProject({ name: 'Mission (synthetic photos)' }); return { pid: p.id }; });
  await route(`#/project/${mission.pid}`);
  const files = ['baseline_s1.png', 'dense_s1.png', 'sparse_s1.png'].map(f => path.join(ROOT, 'samples', 'synthetic', f));
  await page.locator('input[type=file]').first().setInputFiles(files);
  for (const f of ['baseline_s1.png', 'dense_s1.png', 'sparse_s1.png']) await page.getByRole('link', { name: f }).first().waitFor({ timeout: 30000 });
  const all = await dbCall(async pid => { const db = await import('/js/db.js'); return (await db.listImages(pid)).map(i => ({ id: i.id, name: i.name })); }, mission.pid);
  assert(all.length === 3, `3 photos imported (got ${all.length})`);
  mission.imgs = Object.fromEntries(all.map(i => [i.name, i.id]));
  await route(`#/edges/${mission.imgs['baseline_s1.png']}`); await waitReady(); await edgeReady();
  const steps = await page.locator('.pipe__step').count(); assert(steps === 5, `five pipeline steps (got ${steps})`);
  for (const k of ['read', 'cvtColor', 'blur', 'canny', 'show']) assert(/ms/.test(await page.locator(`[data-testid="step-ms-${k}"]`).innerText()), `step ${k} shows its ms`);
  const names = await page.locator('.pipe__name').allInnerTexts();
  assert(names.join(',') === 'cv.imread,cv.cvtColor,cv.GaussianBlur,cv.Canny,cv.imshow', `step names ${names}`);
  const lit = await page.evaluate(() => { const c = document.querySelector('[data-testid="edge-canvas"]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 127) n++; return n; });
  assert(lit > 0, 'edge canvas has edge pixels drawn');
  const base = await edgeNum();
  await edgeSave();
  // change a threshold (live re-run, debounced), compare the edge fraction, save again
  await setSlider('edge-high', 300); await setSlider('edge-low', 100);
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid="edge-thresholds"]'); return /high 300/.test(e.textContent); }, null, { timeout: 30000 });
  await edgeReady();
  const hi = await edgeNum();
  assert(hi !== base && hi < base, `raising the thresholds lowers the edge fraction (${base} % -> ${hi} %)`);
  assert(/Find the plateau|plateau|high raised/.test(await page.locator('[data-testid="edge-plateau"]').innerText()), 'plateau teaching text shown');
  await edgeSave();
  assert((await page.locator('[data-testid="exp-count"]').innerText()) === '2', 'two experiments listed after the second save');
  for (const f of ['dense_s1.png', 'sparse_s1.png']) {
    await route(`#/edges/${mission.imgs[f]}`); await edgeReady();
    await edgeSave();
    assert((await page.locator('[data-testid="exp-count"]').innerText()) === '1', `${f}: one experiment listed`);
  }
  mission.base = base; mission.hi = hi;
  const sv = await dbCall(async () => { const db = await import('/js/db.js'); const out = []; for (const p of await db.listProjects()) out.push(...await db.listExperiments({ projectId: p.id })); return out.map(e => ({ low: e.thresholds.low, high: e.thresholds.high, png: e.edgesBlob.type, ib: e.imageBlob.size > 0, ca: typeof e.createdAt })); });
  assert(sv.length === 4 && sv.every(e => e.ib && e.ca === 'string'), `4 experiments stored with imageBlob + createdAt (${JSON.stringify(sv)})`);
});

await scenario('presets, clue callout and checklist: Noisy microscopy sets blur 7 and 50/150', async () => {
  await route(`#/edges/${mission.imgs['baseline_s1.png']}`); await edgeReady();
  await page.locator('[data-testid="preset-noisy"]').click(); await edgeReady();
  assert((await page.locator('#edge-blur').inputValue()) === '7' && (await page.locator('#edge-low').inputValue()) === '50' && (await page.locator('#edge-high').inputValue()) === '150', 'preset values applied');
  await page.locator('[data-testid="preset-default"]').click(); await edgeReady();
  assert((await page.locator('#edge-blur').inputValue()) === '5', 'default preset restores blur 5');
  await page.locator('[data-testid="edges-checklist"] summary').click();
  assert((await page.locator('[data-testid="edges-checklist"] li').count()) === 8, 'checklist has 8 items');
  assert(/not a segmentation/i.test(await page.locator('[data-testid="edges-limits"]').innerText()), 'limitation line visible');
});

await scenario('mission 2/4: reload, saved list (newest first), reopen, compare two experiments side by side, delete with confirm', async () => {
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])'); await waitReady();
  await route(`#/edges/${mission.imgs['baseline_s1.png']}`); await edgeReady();
  await page.waitForFunction(() => document.querySelectorAll('.exp-item').length >= 2, null, { timeout: 15000 });
  const metas = await page.locator('.exp-item .exp-item__meta').allInnerTexts();
  assert(/high 300/.test(metas[0]) && /high 150/.test(metas[1]), `newest first: ${metas.join(' | ')}`);
  await page.locator('.exp-item').nth(1).getByRole('button', { name: /^Open/ }).click();
  await page.waitForFunction(() => /Showing saved experiment/.test(document.querySelector('[data-testid="edge-state"]').textContent), null, { timeout: 15000 });
  assert((await page.locator('#edge-high').inputValue()) === '150', 'reopened experiment restores its thresholds');
  await page.locator('.exp-item .exp-item__pick').nth(0).check(); await page.locator('.exp-item .exp-item__pick').nth(1).check();
  await page.locator('[data-testid="exp-compare-btn"]').click();
  await page.locator('[data-testid="exp-compare"]:not([hidden])').waitFor({ timeout: 15000 });
  const ctext = await page.locator('[data-testid="exp-compare"]').innerText();
  for (const k of ['Edge pixels', 'Low', 'High', 'cv.Canny', 'Total']) assert(ctext.includes(k), `compare shows ${k}`);
  assert((await page.locator('[data-testid="exp-compare"] canvas').count()) === 4, 'compare shows input and edges canvases for both');
  assert(/percentage points/.test(await page.locator('[data-testid="exp-delta"]').innerText()), 'delta sentence');
  assert(/Downscale/.test(ctext) && /Input size/.test(ctext), 'compare shows the stored scale / input size');
  await page.locator('[data-testid="exp-compare-close"]').click();
  assert(await page.locator('[data-testid="exp-compare"]').isHidden(), 'Close comparison hides the comparison');
  await page.locator('[data-testid="exp-compare-btn"]').click(); await page.locator('[data-testid="exp-compare"]:not([hidden])').waitFor();
  await page.locator('.exp-item .exp-item__pick').nth(0).uncheck();
  assert(await page.locator('[data-testid="exp-compare"]').isHidden(), 'changing the selection hides the stale comparison');
  await page.locator('.exp-item .exp-item__pick').nth(0).check();
  await page.locator('[data-testid="exp-compare-btn"]').click(); await page.locator('[data-testid="exp-compare"]:not([hidden])').waitFor();
  // delete needs a confirm; cancel keeps it, confirm removes it
  await page.locator('.exp-item').nth(0).getByRole('button', { name: /^Delete/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  assert((await page.locator('.exp-item').count()) === 2, 'cancel keeps the experiment');
  await page.locator('.exp-item').nth(0).getByRole('button', { name: /^Delete/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete experiment' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exp-item').length === 1, null, { timeout: 15000 });
  await page.locator('[data-testid="preset-default"]').click(); await edgeReady();
  await edgeSave();
  assert((await page.locator('.exp-item').count()) === 2, 'two experiments listed after saving again');
});

await scenario('quick-pick: a file is added to the project "Edge Lab" and opened; the original is preserved (SHA-256)', async () => {
  await route('#/edges');
  await page.locator('[data-testid="edge-quickpick"]').setInputFiles(path.join(ROOT, 'samples', 'synthetic', 'noisy_s1.png'));
  await page.waitForFunction(() => /^#\/edges\/.+/.test(location.hash), null, { timeout: 20000 });
  await edgeReady();
  const r = await dbCall(async () => { const db = await import('/js/db.js'); const p = (await db.listProjects()).find(x => x.name === 'Edge Lab'); const imgs = p ? await db.listImages(p.id) : []; return { has: !!p, n: imgs.length, name: imgs[0] && imgs[0].name, sha: imgs[0] && imgs[0].sha256.length }; });
  assert(r.has && r.n === 1 && r.name === 'noisy_s1.png' && r.sha === 64, `Edge Lab project holds the original: ${JSON.stringify(r)}`);
});

await scenario('Archive: "How this page computes" with measured numbers, experiments in export, Offline readiness section', async () => {
  await route('#/archive'); await waitReady();
  const how = page.locator('[data-testid="how-panel"]'); await how.waitFor();
  await page.waitForFunction(() => /\d/.test((document.querySelector('[data-metric="startup-ready"] , output[data-metric="startup-ready"]') || {}).textContent || ''), null, { timeout: 15000 });
  const t = await how.innerText();
  for (const k of ['Measured on this device', 'Startup', 'transfer', 'Wasm heap', 'Storage used', 'JavaScript', 'WebAssembly', 'IndexedDB']) assert(t.includes(k), `compute panel mentions ${k}`);
  assert(/\d/.test(await page.locator('output[data-metric="heap"]').innerText()), 'heap MB measured');
  const api = page.locator('[data-testid="how-api"] details'); await api.waitFor({ timeout: 15000 });
  const ds = await api.evaluate(d => ({ ...d.dataset, text: d.querySelector('summary').textContent, items: d.querySelectorAll('li').length }));
  assert(Number(ds.checked) > 0 && Number(ds.missing) === 0 && Number(ds.available) === Number(ds.checked), `OpenCV functions verified, none missing: ${JSON.stringify(ds)}`);
  assert(/^OpenCV\.js functions this app uses: \d+ of \d+ verified in this build \(4\./.test(ds.text), `disclosure title: ${ds.text}`);
  assert((await page.locator('[data-testid="how-api-missing"]').count()) === 0, 'no missing-function warning');
  assert(/Edge Lab experiment/.test(await page.locator('#export').innerText()), 'export section shows that experiments are included');
  const off = await page.locator('#offline').innerText();
  for (const k of ['Offline readiness', 'Service worker', 'Cache']) assert(off.includes(k), `offline readiness mentions ${k}`);
});

await scenario('mission 3/4: service worker takes control and caches the app (count, version)', async () => {
  await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])');
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 60000 });
  await route('#/archive');
  await page.waitForFunction(() => /controlling this page/.test((document.querySelector('[data-testid="offline-sw"]') || {}).textContent || ''), null, { timeout: 30000 });
  const cache = await page.locator('[data-testid="offline-cache"]').innerText();
  const m = /(\d[\d,]*) files? cached in (msrl-\S+)/.exec(cache);
  assert(m && Number(m[1].replace(/,/g, '')) > 20, `cache holds the app: ${cache}`);
  assert(/Ready: this app can be reopened offline/.test(await page.locator('[data-testid="offline-verdict"]').innerText()), 'verdict: ready');
});

await scenario('mission 4/4: go offline, reload, the app and saved experiments still work; offline badge shown', async () => {
  await route(`#/edges/${mission.imgs['baseline_s1.png']}`); await edgeReady();
  await context.setOffline(true);
  try {
    await page.waitForFunction(() => !document.getElementById('conn-pill').hidden, null, { timeout: 10000 });
    assert(/Offline/.test(await page.locator('#conn-pill').innerText()) && /working from cached copy/.test(await page.locator('#conn-pill').innerText()), 'offline badge text');
    await page.reload(); await page.waitForSelector('#view:not([aria-busy="true"])', { timeout: 30000 });
    assert(await page.evaluate(() => navigator.onLine === false), 'page is offline');
    await route(`#/edges/${mission.imgs['dense_s1.png']}`);
    await waitReady(); await edgeReady();
    assert((await edgeNum()) > 0, 'edges computed offline');
    await page.waitForFunction(() => document.querySelectorAll('.exp-item').length >= 1, null, { timeout: 15000 });
    await setSlider('edge-high', 250); await setSlider('edge-low', 83);
    await page.waitForFunction(() => /high 250/.test(document.querySelector('[data-testid="edge-thresholds"]').textContent), null, { timeout: 30000 });
    await edgeReady();
    await edgeSave();
    assert((await page.locator('.exp-item').count()) >= 2, 'experiment saved while offline');
    await route('#/archive');
    assert(/offline/i.test(await page.locator('#offline').innerText()), 'archive offline section renders offline');
  } finally { await context.setOffline(false); }
  await page.waitForFunction(() => document.getElementById('conn-pill').hidden, null, { timeout: 10000 });
});

await scenario('D26: three experiments on one large image grow the export by far less than 3x the original (bounded input preview, not a copy)', async () => {
  const pid = (await dbCall(async () => { const db = await import('/js/db.js'); return (await db.createProject({ name: 'Export size (synthetic 4096)' })).id; }));
  const iid = await addBig4096(pid, 'big_for_export.png');
  const orig = await dbCall(async id => (await (await import('/js/db.js')).getImage(id)).blob.size, iid);
  const exportSize = () => dbCall(async p => (await (await import('/js/db.js')).exportProject(p)).size, pid);
  const before = await exportSize();
  await route(`#/edges/${iid}`); await waitReady(); await edgeReady();
  await edgeSave();
  for (const [lo, hi] of [[67, 200], [83, 250]]) {
    await setSlider('edge-high', hi); await setSlider('edge-low', lo);
    await page.waitForFunction(v => new RegExp(`high ${v}`).test(document.querySelector('[data-testid="edge-thresholds"]').textContent), hi, { timeout: 60000 });
    await edgeReady(); await edgeSave();
  }
  const after = await exportSize();
  const growth = after - before;
  const kinds = await dbCall(async p => { const db = await import('/js/db.js'); return (await db.listExperiments({ projectId: p })).map(e => ({ img: e.imageBlob.size, edges: e.edgesBlob.size, type: e.imageBlob.type })); }, pid);
  console.log(`      original ${orig} B; export before ${before} B, after 3 experiments ${after} B (growth ${growth} B = ${(growth / orig).toFixed(2)} x original; a full copy each would be about 3 x); stored previews ${JSON.stringify(kinds)}`);
  assert(kinds.length === 3 && kinds.every(k => k.type === 'image/png' && k.img < orig), 'each experiment stores a PNG input preview smaller than the original');
  assert(growth < orig * 1.5, `export grew by ${growth} B for 3 experiments; must be far less than 3 x the original (${3 * orig} B)`);
  await route(`#/edges/${iid}`); await edgeReady();
});

await scenario('How it works: nav before Learn, 3 technique cards, score numbers from summary.json, both failure cases load, no horizontal scroll at 390x844 and 320 px', async () => {
  const summary = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples', 'how-it-works', 'summary.json'), 'utf8'));
  const navTexts = await page.locator('#main-nav .nav__link .nav__text').allInnerTexts();
  const iHow = navTexts.findIndex(t => t.startsWith('How it works')), iLearn = navTexts.findIndex(t => t.startsWith('Learn'));
  assert(iHow >= 0 && iHow < iLearn, `nav lists How it works before Learn (${navTexts.join(' | ')})`);
  // keyboard: the link is a real focusable anchor and Enter opens the route
  await route('#/'); await page.locator('#main-nav a[data-nav="howitworks"]').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash === '#/how-it-works');
  await page.waitForSelector('[data-testid="score-objf1"], [data-testid="score-missing"]', { timeout: 15000 });
  assert((await h1Text()) === 'How it works', 'h1 is How it works');
  assert((await page.locator('[data-testid="technique-card"]').count()) === 3, 'three technique cards');
  const cards = await page.locator('[data-testid="technique-card"]').allInnerTexts();
  for (const [i, k] of [['Thresholding', 'thresholdStage'], ['Filtering', 'edgeDetect'], ['Contours', 'contourShape']].entries()) assert(cards[i].includes(k[0]) && cards[i].includes(k[1]) && cards[i].includes('js/vision/pipeline.js'), `card ${i + 1} content`);
  assert((await page.locator('[data-testid="score-missing"]').count()) === 0, 'summary.json loaded');
  const m = { objF1: summary.metrics.objF1.mean, exactCountImages: summary.metrics.exactCountImages };
  const shown = id => page.locator(`[data-testid="${id}"] .metric__value`).innerText();
  assert((await shown('score-objf1')) === m.objF1.toFixed(3), `object F1 shown ${await shown('score-objf1')} vs ${m.objF1}`);
  assert((await shown('score-exact')).startsWith(`${m.exactCountImages} of`), 'exact-count images shown');
  assert((await shown('score-counterror')).length > 0, 'count error shown');
  const body = (await page.locator('#view').innerText()).replace(/(\d),(?=\d{3}\b)/g, '$1');
  assert(/synthetic test set/i.test(body), 'synthetic caveat shown');
  for (const n of [summary.confusion.tp, summary.confusion.fp, summary.confusion.fn]) assert(body.includes(String(n)), `confusion value ${n} shown`);
  assert((await page.locator('[data-testid="failure-case"]').count()) === 2, 'two failure cases');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="failure-img"]')].every(i => i.complete), null, { timeout: 15000 });
  const imgs = await page.locator('[data-testid="failure-img"]').evaluateAll(l => l.map(i => ({ w: i.naturalWidth, alt: i.alt, src: i.getAttribute('src') })));
  assert(imgs.length === 4 && imgs.every(i => i.w > 0 && i.alt.length > 10), `4 failure images load with alt text: ${JSON.stringify(imgs)}`);
  for (const f of summary.failures.slice(0, 2)) assert(body.includes(f.why.slice(0, 40)) && body.includes(`found ${f.found}`), 'why text and counts shown');
  assert((await page.locator('#view a[href="#/edges"]').count()) >= 1 && (await page.locator('#view a[href="#/"]').count()) >= 1, 'try-it links');
  for (const [w, hgt] of [[390, 844], [320, 700]]) {
    await page.setViewportSize({ width: w, height: hgt }); await page.waitForTimeout(250);
    const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert(d.sw <= d.cw, `no horizontal scroll at ${w} px (${d.sw} > ${d.cw})`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});

await scenario('own photo: "Take a photo" inputs use accept=image/* capture=environment; a JPEG still imports through the project and Edge Lab', async () => {
  await route(`#/project/${projectId}`);
  assert((await page.getByRole('button', { name: 'Take a photo' }).count()) === 1, 'project view has Take a photo');
  assert((await page.locator('[data-testid="photo-input"]').getAttribute('capture')) === 'environment' && (await page.locator('[data-testid="photo-input"]').getAttribute('accept')) === 'image/*', 'project photo input attributes');
  // A fresh JPEG (phone cameras deliver JPEG): SYNTHETIC discs drawn on a canvas, so it is never a duplicate of an earlier import.
  const mkJpg = async (name, seed) => {
    const b64 = await page.evaluate(async sd => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
      g.fillStyle = '#101010'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#e0e0e0';
      for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(30 + ((i * 53 + sd * 17) % 200), 30 + ((i * 97 + sd * 31) % 200), 12, 0, 6.2832); g.fill(); }
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
      return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    }, seed);
    const f = path.join(TMP, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f;
  };
  const jpg = await mkJpg('photo-a.jpg', 1), jpg2 = await mkJpg('photo-b.jpg', 2);
  await page.locator('[data-testid="photo-input"]').setInputFiles(jpg);
  await page.locator('#view').getByText('Imported 1 of 1 images.').waitFor({ timeout: 20000 });
  await route('#/edges');
  assert((await page.getByRole('button', { name: 'Take a photo' }).count()) === 1, 'Edge Lab has Take a photo');
  assert((await page.locator('[data-testid="edge-photo"]').getAttribute('capture')) === 'environment', 'edge photo input capture');
  await page.locator('[data-testid="edge-photo"]').setInputFiles(jpg2);
  await page.waitForFunction(() => /^#\/edges\/.+/.test(location.hash), null, { timeout: 20000 });
});

await scenario('reflow at 320 px: no horizontal page scroll on any route (incl. Quantify with results)', async () => {
  const img = await imageByName('baseline_s1.png');
  await page.setViewportSize({ width: 320, height: 700 });
  const routes = ['#/', `#/project/${projectId}`, `#/analyze/${img.id}`, `#/compare/${img.id}`, '#/edges', `#/edges/${img.id}`, `#/morphometry/${img.id}`, `#/validate/${img.id}`, `#/qc/${projectId}`, `#/quant/${projectId}`, '#/archive', '#/how-it-works', '#/learn/statistics', '#/resources', '#/troubleshooting'];
  const bad = [];
  for (const r of routes) {
    await route('#/learn/about'); await route(r);
    if (r.startsWith('#/quant')) { await page.getByRole('button', { name: 'Compare groups' }).click(); await page.getByText('Welch t-test').waitFor(); }
    await page.waitForTimeout(250);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    if (m.sw > m.cw) bad.push(`${r.slice(0, 20)} (${m.sw} > ${m.cw})`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  assert(!bad.length, `horizontal overflow on: ${bad.join('; ')}`);
});

await scenario('science pages, resources and troubleshooting render (one h1, sources, limitations link)', async () => {
  const slugs = ['about', 'browser-computer', 'science', 'microscopy', 'processing', 'edges', 'segmentation', 'morphometry', 'validation', 'statistics', 'reproducibility', 'limitations'];
  for (const s of slugs) {
    await route(`#/learn/${s}`);
    assert((await page.locator('h1').count()) === 1, `${s}: one h1`);
    assert((await page.locator('#view article').count()) === 1, `${s}: article rendered`);
    assert((await page.locator('#view h1').innerText()).length > 2, `${s}: h1 has text`);
  }
  assert(/synthetic|8-bit/i.test(await page.locator('#view').innerText()), 'limitations page states the scope');
  await route('#/resources'); assert((await page.locator('#view a[href^="https://"]').count()) > 20, 'resources list has links');
  assert((await page.locator('#view a[href^="https://"]:not([rel*="noopener"])').count()) === 0, 'external links use rel=noopener');
  await route('#/troubleshooting'); assert((await h1Text()) === 'Troubleshooting', 'troubleshooting page');
  await route('#/definitely-not-a-page'); assert((await h1Text()) === 'Page not found', 'unknown route shows not-found page');
});

await scenario('picker states for routes without ids; no raw ids leak into the UI', async () => {
  await route('#/analyze/not-a-real-id');
  assert((await h1Text()).startsWith('Choose an image'), 'unknown image id -> picker');
  assert((await page.locator('#view').innerText()).includes('not in this browser'), 'explains the unknown id');
  await route('#/quant');
  assert((await h1Text()).startsWith('Choose a project'), 'quant without id -> project picker');
});

await scenario('safe DOM: hostile project name is rendered as text, never as markup', async () => {
  await dbCall(async () => { const db = await import('/js/db.js'); await db.createProject({ name: '<img src=x onerror="window.__pwn=1">‮evil' }); });
  await route('#/'); await page.waitForTimeout(300);
  assert((await page.evaluate(() => window.__pwn)) === undefined, 'no script ran');
  assert((await page.locator('#view img[src="x"]').count()) === 0, 'no injected element');
  assert((await page.locator('#view').innerText()).includes('<img src=x'), 'name shown literally');
});

// ----------------------------------------------------------------------------------------------- summary
const csp = await page.evaluate(() => window.__csp).catch(() => []);
await browser.close(); server?.kill();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed; ${csp.length} CSP violations; ${problems.length} console/network problems`);
if (csp.length) console.log('CSP violations:\n  ' + csp.join('\n  '));
if (problems.length) console.log('problems:\n  ' + problems.join('\n  '));
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(failed.length || csp.length ? 1 : 0);
