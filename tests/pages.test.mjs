// tests/pages.test.mjs — content and rendering checks for js/ui/pages.js (owner: Scribe). Run: node --test tests/pages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PAGES, PAGE_ORDER, RESOURCES, REPO_URL, GUIDE_URL, getPage, renderPage, renderResources } from '../js/ui/pages.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lit = readFileSync(join(root, 'docs/19-literature-review.md'), 'utf8');
const src = readFileSync(join(root, 'js/ui/pages.js'), 'utf8');

// ---- helpers ---------------------------------------------------------------------------------------------------
function* strings(v) {
  if (typeof v === 'string') yield v;
  else if (Array.isArray(v)) for (const x of v) yield* strings(x);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) yield* strings(x);
}
const allUrls = () => [
  ...Object.values(PAGES).flatMap((p) => p.sources.map((s) => s.url)),
  ...RESOURCES.flatMap((c) => c.items.map((i) => i.url)),
];

// Minimal DOM: enough for createElement/textContent/setAttribute/appendChild/replaceChildren/createTextNode.
class Node_ {
  constructor(tag, doc) { this.tagName = tag && tag.toUpperCase(); this.ownerDocument = doc; this.children = []; this.attrs = {}; this.className = ''; this._text = ''; }
  set textContent(t) { this.children = []; this._text = String(t); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { this.children.push(c); return c; }
  replaceChildren(...c) { this.children = c; this._text = ''; }
  all(tag) { const out = []; const walk = (n) => { for (const c of n.children) { if (c.tagName === tag) out.push(c); walk(c); } }; walk(this); return out; }
}
class Doc_ {
  createElement(t) { return new Node_(t, this); }
  createTextNode(t) { const n = new Node_(null, this); n._text = String(t); return n; }
}
const container = () => { const d = new Doc_(); return d.createElement('main'); };

// ---- content ---------------------------------------------------------------------------------------------------
test('PAGE_ORDER and PAGES cover the same 12 slugs from docs/architecture.md §6', () => {
  const expected = ['about', 'browser-computer', 'science', 'microscopy', 'processing', 'edges', 'segmentation', 'morphometry', 'validation', 'statistics', 'reproducibility', 'limitations'];
  assert.deepEqual(PAGE_ORDER.map((p) => p.slug), expected);
  assert.deepEqual(Object.keys(PAGES).sort(), [...expected].sort());
  for (const p of PAGE_ORDER) assert.ok(p.title && typeof p.title === 'string');
});

test('every page has title, summary, sections and sources with the documented shape', () => {
  for (const [slug, p] of Object.entries(PAGES)) {
    assert.ok(typeof p.title === 'string' && p.title.length > 0, slug + ' title');
    assert.ok(typeof p.summary === 'string' && p.summary.length > 0, slug + ' summary');
    assert.ok(Array.isArray(p.sections) && p.sections.length >= 2, slug + ' sections');
    for (const s of p.sections) {
      assert.ok(typeof s.heading === 'string' && s.heading.length > 0, slug + ' heading');
      assert.ok(Array.isArray(s.paragraphs), slug + '/' + s.heading + ' paragraphs');
      for (const k of ['bullets', 'formulas']) if (s[k] !== undefined) assert.ok(Array.isArray(s[k]) && s[k].every((x) => typeof x === 'string'));
      if (s.table) {
        assert.ok(s.table.columns.length > 0 && s.table.rows.length > 0);
        for (const r of s.table.rows) assert.equal(r.length, s.table.columns.length, `${slug}/${s.heading} row width`);
      }
      assert.ok(s.paragraphs.length + (s.bullets || []).length + (s.formulas || []).length + (s.table ? 1 : 0) > 0, 'section not empty');
    }
    assert.ok(Array.isArray(p.sources) && p.sources.length > 0, slug + ' sources');
    for (const s of p.sources) assert.ok(s.label && s.url, slug + ' source shape');
    assert.equal(getPage(slug), p);
  }
  assert.equal(getPage('nope'), null);
  assert.equal(getPage('__proto__'), null);
});

test('every URL is https and well-formed', () => {
  const urls = allUrls();
  assert.ok(urls.length > 150);
  for (const u of urls) {
    assert.match(u, /^https:\/\//, u);
    assert.doesNotThrow(() => new URL(u), u);
    assert.ok(!/\s/.test(u), u);
  }
});

test('RESOURCES contains the repository, the original guide and the required official docs', () => {
  const urls = new Set(RESOURCES.flatMap((c) => c.items.map((i) => i.url)));
  assert.equal(REPO_URL, 'https://github.com/powermath801722/CVFinalExam');
  assert.equal(GUIDE_URL, 'https://cvfinal-doc-scanner.netlify.app/guide/');
  for (const u of [
    REPO_URL, GUIDE_URL,
    'https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html',
    'https://developer.mozilla.org/en-US/docs/WebAssembly',
    'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API',
    'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API',
    'https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas',
    'https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API',
    'https://webassembly.org/',
    'https://developer.chrome.com/docs/devtools/storage/indexeddb',
    'https://docs.netlify.com/',
    'https://code.claude.com/docs/en/sub-agents',
    'https://code.claude.com/docs/en/skills',
    'https://www.npmjs.com/package/@techstark/opencv-js',
    'https://bbbc.broadinstitute.org/BBBC039', 'https://bbbc.broadinstitute.org/BBBC038', 'https://bbbc.broadinstitute.org/BBBC005',
    'https://idr.openmicroscopy.org/', 'https://www.ebi.ac.uk/bioimage-archive/', 'https://celltrackingchallenge.net/datasets/',
  ]) assert.ok(urls.has(u), 'missing ' + u);
  for (const c of RESOURCES) for (const i of c.items) assert.ok(i.title && i.url && typeof i.note === 'string');
});

test('all 52 publications of docs/19 are listed, each URL taken verbatim from docs/19', () => {
  const pubs = RESOURCES.filter((c) => c.category.startsWith('Publications')).flatMap((c) => c.items);
  assert.equal(pubs.length, 52);
  assert.equal(new Set(pubs.map((p) => p.url)).size, 52, 'no duplicate publication URLs');
  for (const p of pubs) assert.ok(lit.includes('<' + p.url + '>'), 'not in docs/19: ' + p.url);
  assert.equal(pubs.filter((p) => p.url.startsWith('https://doi.org/')).length, 49, '49 DOIs + 3 entries without a registered DOI');
  // Every DOI cited in page sources must also be in docs/19 (no citations from memory).
  for (const p of Object.values(PAGES)) for (const s of p.sources) if (s.url.includes('doi.org')) assert.ok(lit.includes(s.url), s.url);
});

test('no string contains "<script" and the module never uses HTML-string sinks', () => {
  for (const s of strings({ PAGES, PAGE_ORDER, RESOURCES })) assert.ok(!/<script/i.test(s), s);
  assert.ok(!/\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write/.test(src), 'HTML sink found in pages.js');
});

test('key scientific facts are present and match the measured sources', () => {
  const lim = JSON.stringify(PAGES.limitations);
  for (const k of ['not a diagnostic', '8-bit', 'ynthetic', 'px', 'evict']) assert.ok(lim.includes(k), 'limitations missing ' + k);
  const stats = JSON.stringify(PAGES.statistics);
  assert.ok(stats.includes('87.2%') && stats.includes('3.0%') && stats.includes('synthetic'));
  const morph = JSON.stringify(PAGES.morphometry);
  for (const k of ['0.907', '+4.9%', '1.989', '1.984', 'px²']) assert.ok(morph.includes(k), 'morphometry missing ' + k);
  assert.ok(JSON.stringify(PAGES.validation).includes('strictly greater than 0.5'));
});

test('morphometry page carries the verbatim circularity callout from docs/notes/morphometry-page-notes.md', () => {
  // Euler hand-off: the callout is the blockquote in the notes; only the markdown bold markers are removed.
  const notes = readFileSync(join(root, 'docs/notes/morphometry-page-notes.md'), 'utf8');
  const quoted = notes.split('\n').filter((l) => l.startsWith('> ')).map((l) => l.slice(2).trimEnd()).join(' ').replace(/\*\*/g, '')
    // Atlas decision: the page labels measured results "[measured, synthetic]"; the notes keep "[E: measured ...]".
    .replace(/\[E: measured( on synthetic shapes)?\]/g, '[measured, synthetic]');
  assert.match(quoted, /^Circularity is comparable only between objects of similar size\. On a pixel grid/);
  const sec = PAGES.morphometry.sections.find((s) => s.callout);
  assert.ok(sec, 'morphometry has a callout section');
  assert.equal(sec.callout + ' ' + sec.paragraphs.join(' '), quoted, 'page callout differs from the notes');
  const box = renderPage('morphometry', container()).all('DIV').find((d) => /\bcallout\b/.test(d.className));
  assert.ok(box, 'callout is rendered');
  assert.equal(box.getAttribute('role'), 'note');
  assert.equal(box.textContent, quoted, 'rendered callout differs from the notes');
});

test('morphometry page states the default-off border/small exclusion and the 30-px small flag', () => {
  const morph = JSON.stringify(PAGES.morphometry);
  assert.ok(morph.includes('They are included by default'), 'border default wording');
  assert.ok(morph.includes('fewer than 30 analysis pixels'), 'small threshold (SMALL_AREA_PX = 30, js/vision/pipeline.js)');
  assert.ok(!morph.includes('excluded from size statistics by default'), 'old wrong default wording removed');
});

test('retired advisor rule B1 (sparse → Triangle, D16) is not described as in-app behaviour; D17 is described as shipped in 1.1.0', () => {
  const all = JSON.stringify(PAGES);
  assert.ok(!all.includes('Triangle rather than Otsu'), 'D16: old sparse→Triangle wording removed');
  assert.ok(!all.includes('Very sparse foreground'), 'D16: old bullet removed');
  assert.ok(all.includes('Triangle is still available as a manual choice'), 'D16: manual Triangle stated');
  const seg = JSON.stringify(PAGES.segmentation);
  assert.ok(seg.includes('pipeline 1.1.0') && seg.includes('NU > 0.35') && seg.includes('F > 5'), 'D17: shipped in 1.1.0 with NU and F thresholds');
  assert.ok(seg.includes('K10') && !seg.includes('not yet in the code'), 'D17: synthetic-only caveat (K10); not described as planned');
});

test('segmentation page: D11/D12 flood is described as the app flood, not cv.watershed (decisions doc §4.3)', () => {
  const seg = JSON.stringify(PAGES.segmentation);
  assert.ok(!seg.includes('labelled −1'), 'no cv.watershed boundary-label claim');
  assert.ok(seg.includes('not by cv.watershed') && seg.includes('D11') && seg.includes('D12'), 'D11/D12 stated');
});

test('unsupported or unlabelled claims removed (audit M3, M4)', () => {
  const all = JSON.stringify(PAGES);
  assert.ok(!all.includes('state-of-the-art'), 'M3: no comparison with state-of-the-art models');
  assert.ok(!all.includes('Every scientific claim'), 'M4: no universal labelling claim');
  assert.ok(!all.includes('0.2–1 s'), 'M4: unsourced re-initialisation timing removed');
  assert.ok(all.includes('untested here'), 'L14 wording present');
  assert.ok(PAGES.limitations && JSON.stringify(PAGES.limitations).includes('untested here'), 'L14 in limitations page');
  assert.ok(src.includes('[H] hypothesis, not tested') && src.includes('[measured, synthetic] the same'), 'source legend lists [H], [U], [planned], [measured, synthetic]');
});

test('every external URL in the in-app pages is listed in docs/19, docs/19b or knowledge/SOURCES.md (audit M9)', () => {
  const cited = ['docs/19-literature-review.md', 'docs/19b-citation-verification-log.md', 'knowledge/SOURCES.md']
    .map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
  for (const u of new Set(allUrls())) {
    if (u.startsWith(REPO_URL)) continue; // the project's own repository and docs/ pages
    const esc = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.ok(new RegExp(esc + '(?![\\w/.@-])').test(cited), 'not cited in docs/19, docs/19b or SOURCES.md: ' + u);
  }
  assert.ok(GUIDE_URL.length > 0 && cited.includes('cvfinal-doc-scanner.netlify.app/guide'), 'guide origin recorded in docs/19b');
});

// ---- rendering -------------------------------------------------------------------------------------------------
test('renderPage builds accessible DOM for every page', () => {
  for (const { slug } of PAGE_ORDER) {
    const c = container();
    const art = renderPage(slug, c);
    const page = PAGES[slug];
    assert.equal(c.children.length, 1);
    assert.equal(art.tagName, 'ARTICLE');
    assert.match(art.className, /\bpage\b/);
    const h1 = art.all('H1');
    assert.equal(h1.length, 1);
    assert.equal(h1[0].textContent, page.title);
    assert.equal(art.all('H2').length, page.sections.length + 1, 'one h2 per section + Sources');
    for (const t of art.all('TABLE')) {
      assert.match(t.className, /\bdata-table\b/);
      assert.equal(t.all('CAPTION').length, 1);
      for (const th of t.all('TH')) assert.ok(['col', 'row'].includes(th.getAttribute('scope')));
    }
    const expectedFormulas = page.sections.reduce((n, s) => n + (s.formulas || []).length, 0);
    assert.equal(art.all('CODE').filter((x) => x.className === 'formula').length, expectedFormulas);
    for (const a of art.all('A')) {
      const href = a.getAttribute('href');
      if (href.startsWith('https://')) {
        assert.equal(a.getAttribute('target'), '_blank');
        assert.match(a.getAttribute('rel'), /noopener/);
      } else assert.match(href, /^#\//);
    }
    const ids = [...art.all('H1'), ...art.all('H2')].map((h) => h.getAttribute('id'));
    assert.equal(new Set(ids).size, ids.length, 'unique heading ids');
  }
});

test('renderPage handles unknown slugs; renderResources renders every link', () => {
  const art = renderPage('does-not-exist', container());
  assert.equal(art.getAttribute('data-page'), 'not-found');
  const c = container();
  const res = renderResources(c);
  assert.equal(res.all('H1').length, 1);
  assert.equal(res.all('H2').length, RESOURCES.length);
  const links = res.all('A');
  assert.equal(links.length, RESOURCES.reduce((n, cat) => n + cat.items.length, 0));
  for (const a of links) assert.equal(a.getAttribute('rel'), 'noopener noreferrer');
});

// ---- Edges and browser-computer Learn pages (masterclass slides 1-10; D21-D25) ---------------------------------
test('internal links in sections point only at in-app routes that exist (router.js)', () => {
  const routes = readFileSync(join(root, 'js/router.js'), 'utf8');
  const names = [...routes.matchAll(/name: '([a-z-]+)'/g)].map((m) => m[1]);
  for (const p of Object.values(PAGES)) for (const sec of p.sections) for (const l of sec.links || []) {
    assert.match(l.href, /^#\//, l.href);
    const route = l.href.slice(2).split('/')[0];
    assert.ok(names.includes(route) || route === 'learn' || route === 'resources', 'unknown route ' + l.href);
    assert.ok(l.label && l.label.length > 0);
  }
});

test('Edges page carries the five-step pipeline, the trade-off, the plateau rule and the clue wording', () => {
  const t = JSON.stringify(PAGES.edges);
  for (const k of ['cv.imread', 'cv.cvtColor', 'cv.GaussianBlur', 'cv.Canny', 'cv.imshow', 'Delete every allocated Mat',
    'Edges are clues, not understanding', 'plateau', 'detail', 'noise', 'one-half to one-third']) assert.ok(t.includes(k), 'edges missing ' + k);
  assert.ok(JSON.stringify(PAGES.edges.sections.flatMap((s) => s.links || [])).includes('"href":"#/edges"'), 'checklist links to Edge Lab #/edges');
  assert.ok(t.includes('INTER_AREA'), 'the resize step the slides do not show is disclosed');
  assert.ok(PAGES.edges.sources.some((s) => s.url === 'https://doi.org/10.1109/TPAMI.1986.4767851'), 'Canny 1986 cited with the verified DOI');
});

test('browser-computer page covers compute/remember/see, the JS+Wasm split, timing, IndexedDB and offline wording', () => {
  const t = JSON.stringify(PAGES['browser-computer']);
  for (const k of ['Compute', 'Remember', 'See', 'JavaScript plus WebAssembly, not JavaScript versus WebAssembly',
    'remembers what the tab forgets', 'not a permanent backup', 'Export the project', 'Cache API', 'static files',
    'Initial delivery may be online', 'Measure the pipeline, not the slogan', 'docs/performance-report.md']) assert.ok(t.includes(k), 'browser page missing ' + k);
  assert.ok(t.includes('2018.2 ms') && t.includes('9.9 ms of 121.1 ms'), 'timings taken from the performance report');
  assert.ok(PAGES['browser-computer'].sources.some((s) => s.url === 'https://developer.mozilla.org/en-US/docs/Web/API/Cache'), 'Cache API cited');
});

test('both new pages credit the owner-supplied masterclass as a source entry', () => {
  const credit = "Based on Dr. Ernesto Lee, CAI 2840 masterclass 'The Browser Is the Computer'";
  for (const slug of ['edges', 'browser-computer']) {
    const labels = PAGES[slug].sources.map((s) => s.label);
    assert.ok(labels.some((l) => l.startsWith(credit)), slug + ' credit source entry');
  }
});

test('the Edge Lab and browser pages are in the navigation and render their links', () => {
  assert.ok(PAGE_ORDER.some((p) => p.slug === 'edges') && PAGE_ORDER.some((p) => p.slug === 'browser-computer'));
  const c = container();
  const art = renderPage('edges', c);
  const links = art.all('A').filter((a) => a.className === 'internal-link');
  assert.ok(links.some((a) => a.getAttribute('href') === '#/edges'), 'Edge Lab link rendered');
  const table = renderPage('browser-computer', container()).all('TABLE');
  assert.equal(table.length, 1);
});
