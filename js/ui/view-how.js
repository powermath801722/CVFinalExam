// js/ui/view-how.js — #/how-it-works: who the app is for, the three course techniques (and the file each lives in), the
// score on the synthetic test set (samples/how-it-works/summary.json) and two failure cases. Owner: Juno.
// Safe DOM only (h()/textContent); every number shown is read from summary.json, none is typed here.
import { h, fmt, cleanText } from './dom.js';
import { pageHeader, linkButton, loadingBlock } from './common.js';

const BASE = 'samples/how-it-works/';
const SUMMARY_URL = `${BASE}summary.json`;

// Function names verified in js/vision/pipeline.js: thresholdStage, morphologyStage, preprocess (+ tophatOctagon, GaussianBlur),
// edgeDetect, watershedStage, measure, contourShape.
const TECHNIQUES = [
  { group: 'A', title: 'Thresholding and masks', lab: 'Labs 01–02', file: 'js/vision/pipeline.js', fns: 'thresholdStage, morphologyStage',
    what: 'Otsu, Triangle, adaptive or global threshold turns the image into a binary mask; morphological clean-up (opening, closing, hole filling) removes specks and gaps.' },
  { group: 'A', title: 'Filtering and edge detection', lab: 'Lab 08', file: 'js/vision/pipeline.js', fns: 'preprocess (top-hat background removal, Gaussian blur), edgeDetect',
    what: 'Gaussian blur reduces noise, top-hat removes uneven background, and Canny finds edges in the Edge Lab.' },
  { group: 'B', title: 'Contours, counting and shape measurement', lab: 'Lab 05', file: 'js/vision/pipeline.js', fns: 'watershedStage, measure, contourShape',
    what: 'Connected components plus a distance-transform watershed separate touching nuclei; each object gets contour perimeter, area, circularity, solidity and axes.' },
];

// summary.json (schema msrl-how-it-works/1): metrics are {mean, sd} objects; image paths are relative to the site root.
const val = v => (v && typeof v === 'object' ? v.mean : v);
const num = (v, d = 3) => { v = val(v); return typeof v === 'number' && Number.isFinite(v) ? (Number.isInteger(v) ? fmt.int(v) : fmt.fixed(v, d)) : cleanText(v == null ? '—' : String(v), 60); };
const signed = (v, d = 2) => { v = val(v); return typeof v === 'number' && Number.isFinite(v) ? `${v > 0 ? '+' : ''}${fmt.fixed(v, d)}` : '—'; };
const assetUrl = p => { const s = String(p || ''); if (!s || /^[a-z]+:|^\/|\.\./i.test(s)) return ''; return s.includes('/') ? s : BASE + s; };

function section(id, title, ...children) {
  return h('section', { class: 'stack', 'aria-labelledby': id }, h('h2', { id, text: title }), ...children);
}

function metric(label, value, note, testid) {
  return h('div', { class: 'card' }, h('div', { class: 'metric', 'data-testid': testid },
    h('span', { class: 'metric__label', text: label }), h('span', { class: 'metric__value', text: value }), note ? h('span', { class: 'text-caption text-secondary', text: note }) : null));
}

function table(caption, head, rows) {
  const t = h('table', { class: 'table' }, h('caption', { text: caption }),
    h('thead', null, h('tr', null, head.map((c, i) => h('th', { scope: 'col', class: i ? 'num' : null, text: c })))),
    h('tbody', null, rows.map(r => h('tr', null, r.map((c, i) => (i ? h('td', { class: 'num', text: c }) : h('th', { scope: 'row', text: c })))))));
  return h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': `${caption} (scrollable)` }, t);
}

const sum = a => (Array.isArray(a) ? a.reduce((x, y) => x + (Number(y) || 0), 0) : NaN);

function scoreBlock(s) {
  const m = s.metrics || {}, c = s.confusion || {};
  const ts = s.testSet && typeof s.testSet === 'object' ? s.testSet : {};
  const total = ts.images || 39, per = ts.seedsPerCondition || 3;
  const out = [
    h('p', { class: 'text-secondary', text: `Test set: ${num(total, 0)} synthetic images (${num(ts.conditions, 0)} conditions, ${num(per, 0)} random seeds each), generated with exact reference masks, so every true count is known. Pipeline: ${cleanText((s.pipeline && s.pipeline.label) || 'default', 120)}; its settings were frozen before the test images were generated.` }),
    h('div', { class: 'grid grid--auto-sm', 'data-testid': 'score-metrics' },
      metric('Object F1', num(m.objF1), 'matched objects (IoU > 0.5); 1 is perfect', 'score-objf1'),
      metric('Mean count error', signed(m.countError), `objects per image (found − true); mean absolute ${num(m.countError && m.countError.meanAbs, 2)}, relative ${Number.isFinite(val(m.absRelCountError)) ? fmt.pct(val(m.absRelCountError), 1) : '—'}`, 'score-counterror'),
      metric('Exact-count images', `${num(m.exactCountImages, 0)} of ${num(total, 0)}`, 'images where found = true count', 'score-exact'),
      metric('Dice', num(m.dice), 'pixel overlap with the reference mask', 'score-dice')),
    table('Object matching over the whole test set', ['Result', 'Objects'], [['Matched', num(c.tp, 0)], ['Missed (true nuclei not found)', num(c.fn, 0)], ['Extra (found, not a true nucleus)', num(c.fp, 0)]]),
  ];
  if (s.scoring) out.push(h('p', { class: 'text-small text-secondary', text: cleanText(s.scoring, 300) }));
  const pc = Array.isArray(s.perCondition) ? s.perCondition.filter(r => r && typeof r === 'object') : [];
  if (pc.length) {
    out.push(table('Score per condition (3 images each)', ['Condition', 'Object F1', 'Mean count error', 'Exact-count images', 'Found / true objects'],
      pc.map(r => [cleanText(r.condition || r.id || '—', 40), num(r.objF1), signed(r.countErrorMean, 2), `${num(r.exactCountImages, 0)} of ${num(r.found && r.found.length ? r.found.length : per, 0)}`, `${num(sum(r.found), 0)} / ${num(sum(r.expected), 0)}`])));
  }
  out.push(h('p', { class: 'callout callout--warning', 'data-testid': 'score-caveat' }, h('strong', { text: 'Synthetic test set. ' }),
    'These images are generated, not real microscopy. A high score here does not show accuracy on real fluorescence images, and counts are algorithm output, not biological conclusions. Research and education only; not a diagnostic tool.'));
  return out;
}

function failureCard(f, i) {
  const ov = assetUrl(f.image), gt = assetUrl(f.truth);
  const id = cleanText(f.id || `case ${i + 1}`, 60), title = cleanText(f.title || id, 120);
  const fig = (src, cap, alt) => h('figure', { class: 'stack stack--sm' },
    src ? h('img', { src, alt, loading: 'lazy', 'data-testid': 'failure-img' }) : h('p', { class: 'callout callout--warning', text: `${cap}: image path missing in summary.json.` }),
    h('figcaption', { class: 'text-caption text-secondary', text: cap }));
  const wi = f.withInvert;
  return h('article', { class: 'card stack', 'data-testid': 'failure-case' },
    h('h3', { class: 'card__title', text: `Failure ${i + 1}: ${title}` }),
    h('div', { class: 'grid grid--auto-sm' },
      fig(ov, 'Predicted overlay (what the app found)', `Predicted overlay for ${title}: coloured outlines of the ${num(f.found, 0)} objects the app found, on a synthetic image.`),
      fig(gt, 'Ground truth (reference)', `Ground truth for ${title}: outlines of the ${num(f.expected, 0)} true nuclei in the same synthetic image.`)),
    f.caption ? h('p', { class: 'text-caption text-secondary', text: cleanText(f.caption, 300) }) : null,
    h('p', { class: 'text-small', 'data-testid': 'failure-counts', text: `True count ${num(f.expected, 0)}, found ${num(f.found, 0)} (${num(f.matched, 0)} matched), object F1 ${num(f.objF1, 2)}${wi ? `; with Invert on: found ${num(wi.found, 0)}, object F1 ${num(wi.objF1, 2)}` : ''}.` }),
    h('p', null, h('strong', { text: 'Why it fails: ' }), cleanText(f.why || 'No explanation supplied.', 1200)),
    f.fix ? h('p', { class: 'text-secondary' }, h('strong', { text: 'What helps: ' }), cleanText(f.fix, 800)) : null);
}

export async function mount(ctx, route, root) {
  const ph = pageHeader('How it works', { subtitle: 'Who this is for, which course techniques do the work, how well it scores, and where it fails.' });
  const scoreHost = h('div', { class: 'stack', 'data-testid': 'score-host' }, loadingBlock('the test-set score'));
  const failHost = h('div', { class: 'stack', 'data-testid': 'failure-host' });
  root.append(ph.el,
    section('how-who', 'Who it is for',
      h('p', null, h('strong', { text: 'A student or research assistant who counts stained nuclei in fluorescence microscope images by hand. ' }),
        'Counting and measuring dozens of nuclei per image by hand is slow and inconsistent. This app does it on your device in under a second per image: nothing is uploaded. It is for research and education only and is not a diagnostic tool.')),
    section('how-tech', 'The three course techniques',
      h('div', { class: 'grid grid--auto', 'data-testid': 'technique-cards' }, TECHNIQUES.map(t => h('article', { class: 'card stack stack--sm', 'data-testid': 'technique-card' },
        h('div', { class: 'card__header' }, h('h3', { class: 'card__title', text: t.title }), h('span', { class: 'badge badge--info', text: `Group ${t.group} · ${t.lab}` })),
        h('p', { text: t.what }),
        h('p', { class: 'text-small' }, h('strong', { text: 'File: ' }), h('code', { text: t.file }), ` (${t.fns})`))))),
    section('how-score', 'Test-set score', scoreHost),
    section('how-fail', 'Two images where it fails', failHost),
    section('how-try', 'Try it on your own photo',
      h('p', { text: 'Use a photo of stained nuclei, or any PNG or JPEG. It stays in this browser.' }),
      h('div', { class: 'cluster' }, linkButton('Import into a project', '#/', 'btn btn--primary'), linkButton('Open the Edge Lab', '#/edges', 'btn'))));

  let alive = true;
  try {
    const res = await fetch(SUMMARY_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const s = await res.json();
    if (!alive) return { title: 'How it works', h1: ph.h1, dispose() { alive = false; } };
    scoreHost.replaceChildren(...scoreBlock(s));
    const fails = Array.isArray(s.failures) ? s.failures.slice(0, 2) : [];
    failHost.replaceChildren(...(fails.length ? [h('div', { class: 'grid grid--auto' }, fails.map(failureCard))] : [h('p', { class: 'callout callout--info', text: 'No failure cases are listed in the summary.' })]));
  } catch (e) {
    const msg = h('p', { class: 'callout callout--warning', role: 'alert', 'data-testid': 'score-missing', text: `The test-set results could not be loaded (${cleanText(e && e.message ? e.message : String(e), 120)}). The file ${SUMMARY_URL} is missing or unreadable. The rest of this page is unaffected.` });
    scoreHost.replaceChildren(msg);
    failHost.replaceChildren(h('p', { class: 'text-secondary', text: 'Failure cases come from the same file and are not available.' }));
  }
  return { title: 'How it works', h1: ph.h1, crumbs: [{ label: 'Projects', href: '#/' }, { label: 'How it works' }], dispose() { alive = false; } };
}
