// MicroScope Research Lab — final presentation (structured deck, pptxgenjs)
// Rebuild: NODE_PATH=<dir containing pptxgenjs> node docs/presentation/build-deck.js (applyTheme comes from the pptx skill used to make this deck; any equivalent theme step works). Images in ./assets are app screenshots of SYNTHETIC samples.
// Pitch (10 slides): python3 docs/presentation/build-pitch.py after this script (writes MicroScope-Pitch.pptx/.pdf, pitch-transcript.md).
const pptxgen = require('pptxgenjs');
const fs = require('fs');
const path = require('path');
const { applyTheme } = require('/root/.claude/skills/synced/b6c4eb4f-5216-47c0-8a4a-f04cbe55d06d_7fa6ca58-9391-4f2e-8ea8-99837ed84d17/pptx/scripts/apply_theme.js');

const D = __dirname;
const SCRIPT = JSON.parse(fs.readFileSync(path.join(D, 'script.json'), 'utf8')); // [slide heading, spoken text]; also written to transcript.md
let slideNo = 0;
const notes = sl => { const [, text] = SCRIPT[slideNo++]; sl.addNotes(text); };
const img = f => 'image/png;base64,' + fs.readFileSync(path.join(D, 'assets', f)).toString('base64');

// Palette from fluorescence microscopy: dark field, GFP green, nucleic magenta, DAPI-free (no default blue)
const HEX = { ink: '0D1117', paper: 'FFFFFF', slate: '1B2430', mist: 'EEF2F1', green: '1E9E5A', magenta: 'C2185B', cyan: '2FD3C8', amber: 'B7791F', grey: '5C6B7A', mint: '8BE3B0' };
const THEME = {
  name: 'Field of View',
  headFontFace: 'Cambria',
  bodyFontFace: 'Calibri',
  colors: { dk1: HEX.ink, lt1: HEX.paper, dk2: HEX.slate, lt2: HEX.mist, accent1: HEX.green, accent2: HEX.magenta, accent3: HEX.cyan, accent4: HEX.amber, accent5: HEX.grey, accent6: HEX.mint, hlink: HEX.green, folHlink: HEX.magenta },
};

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5
pres.title = 'MicroScope Research Lab';
pres.author = 'Jacob Ignatius Lain';
pres.subject = 'CAI 2840 final project';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const W = 13.333, H = 7.5;

// ---------- Layouts ----------
pres.defineSlideMaster({
  title: 'TITLE_DARK',
  background: { color: C.text1 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.7, y: 2.0, w: 6.6, h: 2.0, fontFace: 'Cambria', fontSize: 44, bold: true, color: C.background1, valign: 'bottom', align: 'left', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.7, y: 4.15, w: 6.4, h: 1.6, fontSize: 18, color: C.accent6, valign: 'top', align: 'left', margin: 0 }, text: '' } },
  ],
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: C.background1 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.4, w: 12.1, h: 0.9, fontFace: 'Cambria', fontSize: 32, bold: true, color: C.text1, valign: 'middle', align: 'left', margin: 0 }, text: '' } },
  ],
  slideNumber: { x: 12.4, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: C.accent5, align: 'right' },
});
pres.defineSlideMaster({
  title: 'CONTENT_DARK',
  background: { color: C.text1 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.4, w: 12.1, h: 0.9, fontFace: 'Cambria', fontSize: 32, bold: true, color: C.background1, valign: 'middle', align: 'left', margin: 0 }, text: '' } },
  ],
  slideNumber: { x: 12.4, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: C.accent6, align: 'right' },
});
pres.defineSlideMaster({
  title: 'SECTION',
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.7, y: 2.6, w: 8.0, h: 1.3, fontFace: 'Cambria', fontSize: 40, bold: true, color: C.background1, valign: 'bottom', align: 'left', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.7, y: 4.05, w: 8.0, h: 1.2, fontSize: 18, color: C.accent6, valign: 'top', align: 'left', margin: 0 }, text: '' } },
  ],
});

// ---------- Helpers ----------
let n = 0;
const id = s => `${s}-${++n}`;
function eyepiece(slide, file, x, y, d, ring = C.accent3, ringW = 6) {
  // Motif: a microscope field of view — a circular image inside a ring
  slide.addShape(pres.shapes.OVAL, { x: x - 0.12, y: y - 0.12, w: d + 0.24, h: d + 0.24, fill: { color: C.text1 }, line: { color: ring, width: ringW }, objectName: id('eyepiece-ring') });
  slide.addImage({ data: img(file), x, y, w: d, h: d, rounding: true, objectName: id('eyepiece-view'), altText: 'Field of view' });
}
function stat(slide, x, y, w, big, small, { bigColor = C.accent1, smallColor = C.text1, bigSize = 48 } = {}) {
  slide.addText(big, { x, y, w, h: 0.95, fontFace: 'Cambria', fontSize: bigSize, bold: true, color: bigColor, margin: 0, valign: 'bottom', isTextBox: true, objectName: id('stat') });
  slide.addText(small, { x, y: y + 1.0, w, h: 0.8, fontSize: 14, color: smallColor, margin: 0, valign: 'top', isTextBox: true, objectName: id('stat-label') });
}
function card(slide, x, y, w, h, head, body, { fill = C.background2, headColor = C.text1, bodyColor = C.text1, dot = C.accent1 } = {}) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { color: fill }, objectName: id('card') });
  slide.addShape(pres.shapes.OVAL, { x: x + 0.3, y: y + 0.32, w: 0.22, h: 0.22, fill: { color: dot }, line: { color: dot }, objectName: id('card-dot') });
  slide.addText(head, { x: x + 0.65, y: y + 0.2, w: w - 0.9, h: 0.5, fontSize: 18, bold: true, color: headColor, margin: 0, valign: 'middle', isTextBox: true, objectName: id('card-head') });
  slide.addText(body, { x: x + 0.3, y: y + 0.8, w: w - 0.6, h: h - 1.0, fontSize: 14, color: bodyColor, margin: 0, valign: 'top', isTextBox: true, objectName: id('card-body') });
}
function source(slide, text, dark = false) {
  slide.addText(text, { x: 0.6, y: 6.95, w: 11.6, h: 0.35, fontSize: 10, italic: true, color: dark ? C.accent6 : C.accent5, margin: 0, valign: 'middle', isTextBox: true, objectName: id('source') });
}

// ---------- 1. Title ----------
pres.addSection({ title: 'Opening' });
let s = pres.addSlide({ masterName: 'TITLE_DARK', sectionTitle: 'Opening' });
s.addText('MicroScope Research Lab', { placeholder: 'title' });
s.addText([
  { text: 'Validated classical nucleus segmentation in a serverless browser workbench', options: { breakLine: true } },
  { text: 'Jacob Ignatius Lain · December 12, 2026', options: { fontSize: 16, bold: true, color: C.background1, breakLine: true } },
  { text: 'CAI 2840 · Introduction to Computer Vision · final project', options: { fontSize: 14, color: C.background2, breakLine: true } },
  { text: 'cvfinal-microscope.netlify.app', options: { fontSize: 14, color: C.accent3 } },
], { placeholder: 'body' });
eyepiece(s, 'overlay_sq.png', 8.25, 1.15, 4.6);
s.addText('Synthetic nuclei, segmented in the browser by OpenCV.js', { x: 8.0, y: 6.15, w: 5.1, h: 0.4, fontSize: 11, italic: true, color: C.accent6, align: 'center', margin: 0, isTextBox: true, objectName: 'title-caption' });
notes(s);

// ---------- 2. Question ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Opening' });
s.addText('Can a browser tab be a trustworthy cell-imaging lab?', { placeholder: 'title' });
s.addText('Manual nucleus counts are slow, operator-dependent and leave no audit trail [1]. Deep models generalise, but need a runtime and are hard to inspect [2]. Can a zero-install, zero-upload app deliver counts whose accuracy, failure modes and provenance are all measured?', { x: 0.6, y: 1.55, w: 8.6, h: 2.5, fontSize: 20, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: 'question-lede' });
card(s, 0.6, 4.55, 3.85, 2.05, 'Local', 'Pixels never leave the device. No upload, no analytics, no API keys. Works offline after one visit.', { dot: C.accent1 });
card(s, 4.72, 4.55, 3.85, 2.05, 'Measured', 'Every claim carries a number from a script in the repository, labelled synthetic where it is.', { dot: C.accent3 });
card(s, 8.85, 4.55, 3.85, 2.05, 'Honest', 'Morphology is not biology. Statistics refuse to run without biological replicates. Not a diagnostic tool.', { dot: C.accent2 });
eyepiece(s, 'zoom_sq.png', 9.95, 1.45, 2.55, C.accent1, 4);
source(s, 'Meijering [1]; Caicedo et al. [2]. Not a diagnostic tool; research and education only.');
notes(s);

// ---------- 3. Two rulebooks ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Opening' });
s.addText('Contributions and design brief', { placeholder: 'title' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 1.5, w: 5.9, h: 4.9, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: 'contrib-card' });
[
  ['In-browser pipeline', 'Top-hat, Otsu and distance-transform watershed in WebAssembly, inside a Web Worker, offline.'],
  ['Pre-registered validation', '39 synthetic images with exact masks; parameters frozen before any test image existed.'],
  ['Quantified failures', 'Merges and polarity errors measured, explained and shown to the user.'],
  ['Reproducible archive', 'SHA-256-verified originals, replicate-aware statistics, byte-identical re-runs.'],
].forEach(([h, t], i) => {
  const y = 1.75 + i * 1.12;
  s.addText(String(i + 1), { x: 0.9, y, w: 0.5, h: 0.5, fontFace: 'Cambria', fontSize: 26, bold: true, color: C.accent1, margin: 0, valign: 'top', isTextBox: true, objectName: id('contrib-num') });
  s.addText(h, { x: 1.5, y, w: 4.75, h: 0.38, fontSize: 17, bold: true, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('contrib-head') });
  s.addText(t, { x: 1.5, y: y + 0.38, w: 4.75, h: 0.62, fontSize: 13, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('contrib-text') });
});
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 6.8, y: 1.5, w: 5.9, h: 4.9, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'masterclass-card' });
s.addText('Design brief: “The Browser Is the Computer”', { x: 7.1, y: 1.7, w: 5.3, h: 0.5, fontSize: 18, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: 'masterclass-head' });
s.addText('CAI 2840 masterclass: 10 of 10 requirements met, each by an automated check', { x: 7.1, y: 2.2, w: 5.3, h: 0.4, fontSize: 13, color: C.accent6, margin: 0, isTextBox: true, objectName: 'masterclass-sub' });
const slideNames = ['Compute, remember, see', 'Server was the tab', 'Muscle, memory, eyes', 'JS + Wasm', 'Speed in a sandbox', 'Vision toolbox', 'Pixels to edges', 'Database in browser', 'Full local app', 'The mission'];
slideNames.forEach((t, i) => {
  const col = i % 2, row = Math.floor(i / 2);
  const x = 7.1 + col * 2.7, y = 2.8 + row * 0.66;
  s.addShape(pres.shapes.OVAL, { x, y: y + 0.07, w: 0.36, h: 0.36, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: id('slide-pass') });
  s.addText(String(i + 1), { x, y: y + 0.07, w: 0.36, h: 0.36, fontSize: 11, bold: true, color: C.background1, align: 'center', valign: 'middle', margin: 0, isTextBox: true, objectName: id('slide-num') });
  s.addText(t, { x: x + 0.45, y, w: 2.2, h: 0.5, fontSize: 12, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('slide-name') });
});
source(s, 'Evidence: tests/acceptance.browser.mjs checks S1–S10 (all pass on the live site); docs/notes/masterclass-slides.md');
notes(s);

// ---------- 4. Architecture ----------
pres.addSection({ title: 'How it works' });
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it works' });
s.addText('Muscle, memory and eyes in one tab', { placeholder: 'title' });
const layers = [
  ['JavaScript', 'Control', 'Logic, events, the whole UI. Orchestrates the other layers. The DOM never enters WebAssembly.', C.accent2],
  ['WebAssembly', 'Compute', 'OpenCV 4.12.0 compiled to .wasm, one Web Worker, watchdog, cancel = restart. 43 functions verified at start-up.', C.accent1],
  ['IndexedDB', 'Remember', 'Schema v4: originals with SHA-256, masks, analyses, validations, experiments. Export is the backup.', C.amber || C.accent4],
];
layers.forEach(([name, role, text, col], i) => {
  const x = 0.6 + i * 4.2;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.55, w: 3.8, h: 3.3, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: id('layer') });
  s.addShape(pres.shapes.OVAL, { x: x + 0.3, y: 1.8, w: 0.9, h: 0.9, fill: { color: col }, line: { color: col }, objectName: id('layer-dot') });
  s.addText(role, { x: x + 1.35, y: 1.8, w: 2.3, h: 0.45, fontSize: 20, bold: true, color: C.text1, margin: 0, isTextBox: true, objectName: id('layer-role') });
  s.addText(name, { x: x + 1.35, y: 2.25, w: 2.3, h: 0.4, fontSize: 14, color: C.accent5, margin: 0, isTextBox: true, objectName: id('layer-name') });
  s.addText(text, { x: x + 0.3, y: 2.95, w: 3.2, h: 1.8, fontSize: 14, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('layer-text') });
  if (i < 2) s.addText('⇄', { x: x + 3.8, y: 2.9, w: 0.4, h: 0.5, fontSize: 22, color: C.accent5, align: 'center', margin: 0, isTextBox: true, objectName: id('arrow') });
});
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 5.15, w: 12.1, h: 1.45, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'sw-band' });
s.addText([
  { text: 'Service worker + Cache API, cache first.  ', options: { bold: true, color: C.background1 } },
  { text: 'After one online visit the app reopens with the network off: OpenCV is served from cache (0 bytes transferred) and 0 requests reach the server. A new deploy shows “Update available — Reload”.', options: { color: C.accent6 } },
], { x: 0.9, y: 5.25, w: 11.5, h: 1.25, fontSize: 15, margin: 0, valign: 'middle', isTextBox: true, objectName: 'sw-text' });
source(s, 'Evidence: tests/offline.browser.mjs 13/13; tests/worker.browser.mjs A1 (43/43 functions); js/db.js DB_VERSION 4');
notes(s);

// ---------- 5. Segmentation ----------
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'How it works' });
s.addText('From pixels to counted, measured nuclei', { placeholder: 'title' });
eyepiece(s, 'overlay_sq.png', 0.85, 1.6, 4.6, C.accent1, 5);
const steps = [
  ['Background', 'White top-hat with an octagonal element (r = 25 px), estimated on a smoothed copy'],
  ['Threshold', 'Otsu by default; Triangle, adaptive and global as frozen comparators'],
  ['Separate', 'Marker-controlled watershed on the distance transform; markers at 0.4 of the maximum'],
  ['Measure', 'Area, perimeter, circularity, solidity, axes; pixel-grid biases measured and stated'],
];
steps.forEach(([h, t], i) => {
  const y = 1.6 + i * 1.18;
  s.addShape(pres.shapes.OVAL, { x: 6.2, y: y + 0.05, w: 0.55, h: 0.55, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: id('step-dot') });
  s.addText(String(i + 1), { x: 6.2, y: y + 0.05, w: 0.55, h: 0.55, fontSize: 16, bold: true, color: C.text1, align: 'center', valign: 'middle', margin: 0, isTextBox: true, objectName: id('step-num') });
  s.addText(h, { x: 7.0, y, w: 5.6, h: 0.42, fontSize: 18, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: id('step-head') });
  s.addText(t, { x: 7.0, y: y + 0.42, w: 5.6, h: 0.65, fontSize: 14, color: C.accent6, margin: 0, valign: 'top', isTextBox: true, objectName: id('step-text') });
});
source(s, 'Otsu [3]; Vincent & Soille [4]; Meyer [5]; Gonzalez & Woods [6]. Method choices: docs/algorithm-decisions.md', true);
notes(s);

// ---------- 6. Edge Lab ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it works' });
s.addText('Edge Lab: five OpenCV calls, no leaked memory', { placeholder: 'title' });
s.addImage({ data: img('shots/pipe.png'), x: 0.6, y: 1.45, w: 12.1, h: 12.1 * 404 / 1508, objectName: 'pipe-strip', altText: 'Edge Lab pipeline strip: cv.imread, cv.cvtColor, cv.GaussianBlur, cv.Canny, cv.imshow with per-step times' });
stat(s, 0.6, 4.95, 3.6, '0 live', 'OpenCV matrices after 10+ edge jobs and an analysis (494 created)');
stat(s, 4.6, 4.95, 3.6, '16 of 40', 'nuclei outlines closed by Canny on touching nuclei');
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 8.6, y: 4.95, w: 4.1, h: 1.75, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'clue-card' });
s.addText('“Edges are clues, not understanding.” So segmentation never uses Canny; the Edge Lab teaches why.', { x: 8.85, y: 5.05, w: 3.6, h: 1.55, fontSize: 15, italic: true, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: 'clue-text' });
source(s, 'Timings measured in the app (Chromium, 512 × 512). Evidence: tests/acceptance.browser.mjs S7; docs/edge-lab-science.md (450 Canny runs, synthetic); Canny [7]');
notes(s);

// ---------- 7. Validation chart ----------
pres.addSection({ title: 'Evidence' });
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Validation: the watershed rescues touching nuclei', { placeholder: 'title' });
const conds = ['touching', 'touching-mild', 'blurred', 'baseline', 'dense', 'very-noisy', 'uneven-illum.'];
const cc = [0.413, 0.749, 0.945, 1.0, 1.0, 1.0, 1.0];
const ws = [0.864, 0.938, 1.0, 1.0, 1.0, 1.0, 1.0];
s.addChart(pres.charts.BAR, [
  { name: 'Otsu + connected components', labels: conds, values: cc },
  { name: 'Otsu + watershed (default)', labels: conds, values: ws },
], {
  x: 0.6, y: 1.4, w: 8.2, h: 5.3, barDir: 'bar', barGrouping: 'clustered',
  chartColors: [HEX.grey, HEX.green], showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 11, dataLabelFormatCode: '0.000',
  dataLabelColor: HEX.ink, dataLabelFontFace: '+mn-lt',
  catAxisLabelColor: HEX.ink, catAxisLabelFontSize: 12, catAxisLabelFontFace: '+mn-lt', catAxisOrientation: 'maxMin',
  valAxisMinVal: 0, valAxisMaxVal: 1.1, valAxisLabelColor: HEX.grey, valAxisLabelFontSize: 10, valAxisLabelFontFace: '+mn-lt', valAxisLabelFormatCode: '0.0',
  valGridLine: { color: 'E1E6E4', size: 0.5 }, catGridLine: { style: 'none' },
  showLegend: true, legendPos: 'b', legendFontSize: 12, legendFontFace: '+mn-lt', legendColor: HEX.ink,
  showTitle: true, title: 'Object F1 by condition (mean of 3 frozen test seeds)', titleFontSize: 13, titleColor: HEX.ink, titleFontFace: '+mn-lt',
  objectName: 'validation-chart',
});
stat(s, 9.2, 1.55, 3.5, '0.985', 'object F1, default pipeline, 39 test images (± 0.050)', { bigSize: 54 });
stat(s, 9.2, 3.4, 3.5, '420', 'validation runs reproduced byte for byte; pixel Dice on touching: 0.987 for both methods', { bigSize: 44, bigColor: C.text1 });
s.addText('Synthetic images with exact ground truth; n = 3 seeds per condition. Says nothing about real microscopy.', { x: 9.2, y: 5.4, w: 3.5, h: 1.2, fontSize: 12, italic: true, color: C.accent2, margin: 0, isTextBox: true, objectName: 'validation-caveat' });
source(s, 'Simulator after Lehmussola et al. [8]; Dice [9]; Metrics Reloaded [10]. benchmarks/results/validation-1.2.0.json; docs/validation-report.md');
notes(s);

// ---------- 8. Failures ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Failure analysis, in numbers', { placeholder: 'title' });
s.addImage({ path: path.join(D, '../../samples/how-it-works/failure-touching.png'), x: 0.6, y: 1.5, w: 2.15, h: 2.15, objectName: 'fail-img-touching', altText: 'Detected outlines on synthetic touching_s11: merged pairs share one outline' });
s.addImage({ path: path.join(D, '../../samples/how-it-works/failure-brightfield.png'), x: 2.95, y: 1.5, w: 2.15, h: 2.15, objectName: 'fail-img-brightfield', altText: 'Brightfield-like_s11 analysed without inversion: outlines enclose background' });
s.addText('(a) Touching nuclei merge', { x: 0.6, y: 3.72, w: 2.15, h: 0.35, fontSize: 12, italic: true, color: C.accent5, align: 'center', margin: 0, isTextBox: true, objectName: 'fail-cap-a' });
s.addText('(b) No Invert: background found', { x: 2.95, y: 3.72, w: 2.15, h: 0.35, fontSize: 12, italic: true, color: C.accent5, align: 'center', margin: 0, isTextBox: true, objectName: 'fail-cap-b' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 4.35, w: 4.5, h: 2.25, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'pooled-card' });
s.addText('Pooled over 39 images', { x: 0.9, y: 4.5, w: 4.0, h: 0.4, fontSize: 15, bold: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'pooled-head' });
s.addText('1,599 matched · 7 spurious · 36 missed of 1,635 true nuclei; 22 merges, 0 splits; exact count on 33 of 39 images', { x: 0.9, y: 4.95, w: 4.0, h: 1.5, fontSize: 15, color: C.background1, margin: 0, valign: 'top', isTextBox: true, objectName: 'pooled-text' });
const fails = [
  ['29 / 40', 'nuclei found on touching_s11: 7 merges, yet pixel Dice 0.984'],
  ['0 / 40', 'matched on brightfield-like_s11 without Invert; 40 / 40 with it'],
  ['0 edges', 'Pure-blue DAPI-style image: grey keeps 11 % of blue contrast; now warned'],
  ['r ≈ 4 px', 'Smallest touching pairs never split at any marker threshold'],
];
fails.forEach(([big, t], i) => {
  const x = 5.4 + (i % 2) * 3.7, y = 1.5 + Math.floor(i / 2) * 2.6;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: 3.45, h: 2.45, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: id('fail-card') });
  s.addText(big, { x: x + 0.3, y: y + 0.2, w: 2.9, h: 0.8, fontFace: 'Cambria', fontSize: 34, bold: true, color: C.accent2, margin: 0, valign: 'bottom', isTextBox: true, objectName: id('fail-num') });
  s.addText(t, { x: x + 0.3, y: y + 1.1, w: 2.85, h: 1.2, fontSize: 14, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('fail-text') });
});
source(s, 'samples/how-it-works/summary.json; docs/validation-report.md §5; docs/known-issues.md. All images synthetic');
notes(s);

// ---------- 8b. Live demo (screen recording of the live site) ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Live demo: the touching sample, start to finish', { placeholder: 'title' });
const VW = 8.55, VH = VW * 1102 / 1920;
s.addMedia({ type: 'video', path: path.join(D, 'media/live-demo.mp4'), x: 0.6, y: 1.45, w: VW, h: VH, cover: 'image/png;base64,' + fs.readFileSync(path.join(D, 'media/live-demo-poster.png')).toString('base64'), objectName: 'live-demo-video' });
s.addText([
  { text: 'Screen recording of the live site, 44 s, no audio; synthetic image. ', options: {} },
  { text: 'Watch: cvfinal-microscope.netlify.app/docs/presentation/media/live-demo.mp4', options: { hyperlink: { url: 'https://cvfinal-microscope.netlify.app/docs/presentation/media/live-demo.mp4' }, color: C.accent1 } },
], { x: 0.6, y: 1.5 + VH, w: VW, h: 0.4, fontSize: 11, italic: true, color: C.accent5, margin: 0, valign: 'top', isTextBox: true, objectName: 'video-caption' });
const beats = [
  ['0:00', 'Open the synthetic sample project; choose touching_s1'],
  ['0:06', 'Suggested preset: Otsu + watershed. Run analysis'],
  ['0:10', '35 objects; area, perimeter, circularity, solidity per object'],
  ['0:16', 'How it works: user, three techniques, the file for each'],
  ['0:20', 'Score on 39 test images; both failure cases'],
  ['0:32', 'Run again: the same 35, computed on this device'],
];
beats.forEach(([t, txt], k) => {
  const y = 1.5 + k * 0.82;
  s.addText(t, { x: 9.5, y, w: 0.75, h: 0.4, fontFace: 'Cambria', fontSize: 16, bold: true, color: C.accent1, margin: 0, valign: 'top', isTextBox: true, objectName: id('beat-time') });
  s.addText(txt, { x: 10.3, y, w: 2.45, h: 0.75, fontSize: 12.5, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('beat-text') });
});
s.addText('On a phone, “Take a photo” opens the camera; nothing is uploaded.', { x: 9.5, y: 6.45, w: 3.25, h: 0.45, fontSize: 11, italic: true, color: C.accent5, margin: 0, valign: 'top', isTextBox: true, objectName: 'photo-note' });
source(s, 'Recorded on cvfinal-microscope.netlify.app (Chromium-based browser, macOS), December 11, 2026; samples/synthetic/touching_s1.png; js/ui/view-how.js');
notes(s);

// ---------- 9. Speed ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Performance: measured, not assumed', { placeholder: 'title' });
s.addChart(pres.charts.BAR, [{ name: 'Background stage at 2048² (ms)', labels: ['Exact ellipse top-hat', 'Octagon top-hat (shipped)'], values: [5518, 396] }], {
  x: 0.6, y: 1.4, w: 6.6, h: 3.6, barDir: 'col', chartColors: [HEX.grey, HEX.green],
  showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 12, dataLabelColor: HEX.ink, dataLabelFontFace: '+mn-lt', dataLabelFormatCode: '#,##0" ms"',
  catAxisLabelColor: HEX.ink, catAxisLabelFontSize: 12, catAxisLabelFontFace: '+mn-lt',
  valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, showLegend: false,
  showTitle: true, title: 'Background removal, 14× faster, area error 0.11 %', titleFontSize: 13, titleColor: HEX.ink, titleFontFace: '+mn-lt',
  objectName: 'speed-chart',
});
stat(s, 7.7, 1.5, 2.4, '0.32 s', 'until OpenCV is ready in the worker (fetch, compile, init)');
stat(s, 10.3, 1.5, 2.4, '≤ 33 ms', 'longest frame gap while a 2048² image is analysed');
stat(s, 7.7, 3.5, 2.4, '855 MiB', 'worst accepted peak, under a 1024 MiB Wasm ceiling', { bigColor: C.text1, bigSize: 40 });
stat(s, 10.3, 3.5, 2.4, '<1 %', 'of round trip spent copying for analysis (8–9 % for edges)', { bigColor: C.text1, bigSize: 40 });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 5.35, w: 12.1, h: 1.35, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: 'speed-band' });
s.addText('Startup and copies are part of the cost, so they are measured and shown in the app’s “How this page computes” panel, labelled “measured on this device”.', { x: 0.9, y: 5.45, w: 11.5, h: 1.15, fontSize: 15, color: C.text1, margin: 0, valign: 'middle', isTextBox: true, objectName: 'speed-text' });
source(s, 'docs/performance-report.md §5, §10 (Chromium 158, synthetic, one machine). WebAssembly: Haas et al. [11]');
notes(s);

// ---------- 10. Statistics ----------
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'Evidence' });
s.addText('Statistics: cells are not replicates', { placeholder: 'title' });
// Superplot-style drawing: replicate means (large) over cells (small)
const groups = [{ x: 1.4, col: C.accent3, means: [3.3, 3.0, 3.55] }, { x: 3.9, col: C.accent2, means: [2.6, 2.95, 2.4] }];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
groups.forEach((g, gi) => {
  g.means.forEach((m, ri) => {
    for (let k = 0; k < 14; k++) {
      const yv = m + (rnd() - 0.5) * 1.1, xv = g.x + (rnd() - 0.5) * 1.3;
      s.addShape(pres.shapes.OVAL, { x: xv, y: 6.0 - yv * 0.9, w: 0.09, h: 0.09, fill: { color: g.col, transparency: 55 }, line: { color: g.col, transparency: 55 }, objectName: id('cell') });
    }
    const xm = g.x - 0.35 + ri * 0.35;
    s.addShape(ri === 0 ? pres.shapes.OVAL : ri === 1 ? pres.shapes.RECTANGLE : pres.shapes.ISOSCELES_TRIANGLE, { x: xm, y: 6.0 - m * 0.9 - 0.13, w: 0.26, h: 0.26, fill: { color: g.col }, line: { color: C.background1, width: 1.5 }, objectName: id('rep-mean') });
  });
  s.addText(gi ? 'Group B' : 'Group A', { x: g.x - 0.8, y: 4.75, w: 1.8, h: 0.35, fontSize: 13, color: C.background1, align: 'center', margin: 0, isTextBox: true, objectName: id('group-label') });
});
s.addText('Small dots: cells. Shapes: one biological replicate each.', { x: 0.6, y: 1.45, w: 5.2, h: 0.4, fontSize: 12, italic: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'superplot-caption' });
const rules = [
  ['n < 2', 'replicates per group: the app refuses inference and shows description only'],
  ['p ≥ 0.33', 'smallest possible exact Mann–Whitney p with 2 vs 2 replicates — the app says so'],
  ['Holm', 'adjusted p-values when all features are compared, labelled exploratory'],
];
rules.forEach(([b, t], i) => {
  const y = 1.6 + i * 1.6;
  s.addText(b, { x: 6.6, y, w: 2.3, h: 0.8, fontFace: 'Cambria', fontSize: 30, bold: true, color: C.accent1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('rule-big') });
  s.addText(t, { x: 9.0, y, w: 3.7, h: 1.2, fontSize: 15, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('rule-text') });
});
source(s, 'SuperPlots: Lord et al. [12]; pseudoreplication: Lazic [13]; js/stats.js checked against SciPy. Schematic: illustrative points, not data', true);
notes(s);

// ---------- 11. Remember ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Persistence: IndexedDB remembers what the tab forgets', { placeholder: 'title' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 1.5, w: 5.4, h: 5.15, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'record-card' });
s.addText('experiments  (object store, v4)', { x: 0.9, y: 1.7, w: 4.9, h: 0.45, fontSize: 16, bold: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'record-head' });
const fields = [['id', 'primary key'], ['imageBlob', '≤ 512 px input preview'], ['edgesBlob', 'edge map PNG + SHA-256'], ['thresholds', 'low, high, blur, σ, L2'], ['createdAt', 'indexed: newest first'], ['scale, maxSide', 'run geometry']];
fields.forEach(([k, v], i) => {
  s.addText([{ text: k, options: { bold: true, color: C.background1 } }, { text: '   ' + v, options: { color: C.accent6 } }], { x: 0.9, y: 2.3 + i * 0.66, w: 4.9, h: 0.5, fontSize: 15, fontFace: 'Calibri', margin: 0, valign: 'middle', isTextBox: true, objectName: id('field') });
});
stat(s, 6.5, 1.55, 2.9, '0', 'requests reached the server while offline');
stat(s, 9.7, 1.55, 3.0, '1.16×', 'export growth for 3 experiments on one image (was ≈ 3× before review)', { bigColor: C.text1 });
card(s, 6.5, 3.65, 6.2, 2.95, 'Refresh survives ≠ backup', 'Browsers may evict IndexedDB. Projects export to a .msrl.json package that is re-verified hash by hash on import; tampered packages are refused without writing anything.', { dot: C.accent2 });
source(s, 'js/db.js; docs/16-indexeddb-research-archive.md; tests/offline.browser.mjs; tests/e2e/e2e.mjs');
notes(s);

// ---------- 12. Team ----------
pres.addSection({ title: 'How it was built' });
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'How it was built' });
s.addText('How I built it: directing, then checking', { placeholder: 'title' });
const decisions = [
  ['Scope', 'Rejected the guide’s document scanner; rewrote the prompts for Steps 1 and 4–13, run one step at a time'],
  ['Empty main branch', 'Agents committed only to a session branch; I required every commit on both'],
  ['No early deploy', 'Netlify waited for a requirement-by-requirement compliance check'],
  ['Partial ≠ done', 'Masterclass met only in part; rebuilt with offline use, Edge Lab, experiments store, start-up panel'],
  ['Rubric check', 'Added a named user, camera input and the How it works page; deployed it myself'],
];
decisions.forEach(([big, t], i) => {
  const y = 1.5 + i * 1.02;
  s.addText(big, { x: 0.6, y, w: 3.1, h: 0.85, fontFace: 'Cambria', fontSize: 22, bold: true, color: C.accent3, margin: 0, valign: 'middle', isTextBox: true, objectName: id('catch-big') });
  s.addText(t, { x: 3.8, y, w: 4.9, h: 0.85, fontSize: 14, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('catch-text') });
});
stat(s, 9.4, 1.5, 3.3, '16', 'role-specialised AI agents (Claude Code) under one orchestrator; the guide required 4', { bigColor: C.accent1, smallColor: C.background1 });
stat(s, 9.4, 3.3, 3.3, '150+', 'logged hand-offs and 26 recorded decisions; every deliverable reviewed by a second agent', { bigColor: C.accent1, smallColor: C.background1 });
s.addText('Agent reviews also caught real bugs: a run that found 0 of 1,467 nuclei (stale Wasm views) and a Dice of 0.020 (misread polarity).', { x: 9.4, y: 5.15, w: 3.3, h: 1.45, fontSize: 12, italic: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'team-note' });
source(s, 'docs/handoff-log.md; docs/decision-log.md; docs/reviews/; paper §6', true);
notes(s);

// ---------- 13. Evidence ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it was built' });
s.addText('Verification: never report a pass without output', { placeholder: 'title' });
const ev = [['9 / 9', 'test groups pass'], ['179', 'unit tests'], ['48 / 48', 'acceptance checks pass on the live Netlify site'], ['32', 'end-to-end scenarios, run twice'], ['0', 'CSP violations or third-party requests'], ['52', 'verified sources, 49 with a DOI']];
ev.forEach(([b, t], i) => {
  const x = 0.6 + (i % 3) * 4.1, y = 1.5 + Math.floor(i / 3) * 2.45;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: 3.8, h: 2.15, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: id('ev-card') });
  stat(s, x + 0.3, y + 0.15, 3.2, b, t, { bigSize: 44, bigColor: i === 4 ? C.accent2 : C.accent1 });
});
source(s, 'docs/test-results.md; docs/live-verification.md (live: headers 58/0/0, assets 73, e2e 32/32); Chromium 158 only — Firefox and Safari untested');
notes(s);

// ---------- 14. Limits ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it was built' });
s.addText('Limitations: what these numbers do not show', { placeholder: 'title' });
const limits = [
  ['Synthetic only', 'Validation uses generated nuclei with exact masks, 3 seeds per condition. Real microscopy is untested here.'],
  ['8-bit, 2-D', 'No 16-bit analysis, z-stacks or time series; one 2-D image at a time.'],
  ['Pixels, not biology', 'Units are px unless calibrated; shape is not cell state; not a diagnostic tool.'],
  ['One browser engine', 'Offline reopening is proven on the live Netlify site, but only in Chromium; Firefox and Safari are untested.'],
];
limits.forEach(([h, t], i) => {
  const x = 0.6 + (i % 2) * 6.15, y = 1.5 + Math.floor(i / 2) * 2.6;
  card(s, x, y, 5.95, 2.2, h, t, { dot: C.accent2 });
});
source(s, 'Quantitative microscopy: Waters [14]. docs/limitations.md; docs/known-issues.md');
notes(s);

// ---------- 15. Next ----------
s = pres.addSlide({ masterName: 'SECTION', sectionTitle: 'How it was built' });
s.addText('Build the laboratory, then question its vision', { placeholder: 'title' });
s.addText([
  { text: 'A browser tab can host an auditable first count, if the method is inspectable and the evaluation honest.', options: { breakLine: true, paraSpaceAfter: 10 } },
  { text: 'Next: a public annotated dataset (BBBC), Firefox and Safari, 16-bit input.', options: { breakLine: true, color: C.background1, fontSize: 16, paraSpaceAfter: 10 } },
  { text: 'cvfinal-microscope.netlify.app', options: { color: C.accent3, fontSize: 16 } },
], { placeholder: 'body' });
eyepiece(s, 'edges_sq.png', 9.15, 1.5, 3.6, C.accent3, 5);
notes(s);

// ---------- 16–17. Sources ----------
pres.addSection({ title: 'References' });
const refs1 = [
  '[1] Meijering E. Cell segmentation: 50 years down the road. IEEE Signal Process Mag. 2012;29(5):140–145. doi:10.1109/MSP.2012.2204190',
  '[2] Caicedo JC, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253. doi:10.1038/s41592-019-0612-7',
  '[3] Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66. doi:10.1109/TSMC.1979.4310076',
  '[4] Vincent L, Soille P. Watersheds in digital spaces: an efficient algorithm based on immersion simulations. IEEE TPAMI. 1991;13(6):583–598. doi:10.1109/34.87344',
  '[5] Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125. doi:10.1016/0165-1684(94)90060-4',
  '[6] Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4',
  '[7] Canny J. A computational approach to edge detection. IEEE TPAMI. 1986;PAMI-8(6):679–698. doi:10.1109/TPAMI.1986.4767851',
  '[8] Lehmussola A, Ruusuvuori P, Selinummi J, Huttunen H, Yli-Harja O. Computational framework for simulating fluorescence microscope images with cell populations. IEEE Trans Med Imaging. 2007;26(7):1010–1016. doi:10.1109/TMI.2007.896925',
];
const refs2 = [
  '[9] Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302. doi:10.2307/1932409',
  '[10] Maier-Hein L, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212. doi:10.1038/s41592-023-02151-z',
  '[11] Haas A, et al. Bringing the web up to speed with WebAssembly. PLDI 2017:185–200. doi:10.1145/3062341.3062363',
  '[12] Lord SJ, Velle KB, Mullins RD, Fritz-Laylin LK. SuperPlots: communicating reproducibility and variability in cell biology. J Cell Biol. 2020;219(6):e202001064. doi:10.1083/jcb.202001064',
  '[13] Lazic SE. The problem of pseudoreplication in neuroscientific studies. BMC Neurosci. 2010;11:5. doi:10.1186/1471-2202-11-5',
  '[14] Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148. doi:10.1083/jcb.200903097',
  'Course: Lee E. The Browser Is the Computer: WebAssembly, IndexedDB, OpenCV.js. CAI 2840 masterclass slides.',
  'Software: OpenCV 4.12.0, OpenCV.js build (Apache-2.0), https://docs.opencv.org/4.x/ · Claude Code (Anthropic), AI coding agent.',
  'This project: https://cvfinal-microscope.netlify.app · https://github.com/powermath801722/CVFinalExam',
];
[refs1, refs2].forEach((refs, k) => {
  const sl = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'References' });
  sl.addText(k ? 'References (2 of 2)' : 'References (1 of 2)', { placeholder: 'title' });
  sl.addText(refs.map((r, i) => ({ text: r, options: { breakLine: i < refs.length - 1, paraSpaceAfter: 8 } })), { x: 0.6, y: 1.45, w: 12.1, h: 5.0, fontSize: 13, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('refs') });
  const note = k
    ? 'All entries are from the project’s verified bibliography (docs/19-literature-review.md). Prepared by the author with Claude Code (AI assistance), disclosed as required.'
    : 'Every figure in this deck comes from a file in the repository named on its slide. Images are synthetic samples rendered by the app.';
  notes(sl);
  sl.addText(note, { x: 0.6, y: 6.55, w: 12.1, h: 0.6, fontSize: 11, italic: true, color: C.accent5, margin: 0, valign: 'top', isTextBox: true, objectName: id('refs-note') });
});

function writeTranscript() {
  const wpm = 140; let t = 0;
  const rows = SCRIPT.map(([head, text], i) => { const sec = Math.round(text.split(/\s+/).length / wpm * 60); t += i < 16 ? sec : 0; return { i: i + 1, head, text, sec }; });
  const mmss = x => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
  const md = ['# MicroScope Research Lab: presentation transcript', '',
    'Jacob Ignatius Lain · CAI 2840 Introduction to Computer Vision · presented December 12, 2026', '',
    `Full talk: about ${mmss(t)} for slides 1–16 at ${wpm} words per minute, then questions on the references slide. The same text is in each slide's speaker notes (generated from \`docs/presentation/script.json\` by \`build-deck.js\`).`, '',
    '**7-minute version:** use the 10-slide pitch deck (`MicroScope-Pitch.pdf` / `.pptx`) with `pitch-transcript.md`. Slide 9 of this deck plays the 44-second demo recording (`media/live-demo.mp4`); narrate over it as written below.', '',
    '**Delivery notes:** pause after each headline number; point at the chart or image you are describing; say "synthetic" every time you quote a score.', '',
    ...rows.flatMap(r => [`## Slide ${r.i}: ${r.head}  (~${mmss(r.sec)})`, '', r.text, '']),
  ];
  fs.writeFileSync(path.join(D, 'transcript.md'), md.join('\n'));
}

(async () => {
  const out = path.join(D, 'MicroScope-Research-Lab.pptx');
  await pres.writeFile({ fileName: out });
  await applyTheme(out, THEME);
  writeTranscript();
  console.log('wrote', out);
})();
