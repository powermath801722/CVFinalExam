// MicroScope Research Lab — final presentation (structured deck, pptxgenjs)
// Rebuild: NODE_PATH=<dir containing pptxgenjs> node docs/presentation/build-deck.js (applyTheme comes from the pptx skill used to make this deck; any equivalent theme step works). Images in ./assets are app screenshots of SYNTHETIC samples.
const pptxgen = require('pptxgenjs');
const fs = require('fs');
const path = require('path');
const { applyTheme } = require('/root/.claude/skills/synced/b6c4eb4f-5216-47c0-8a4a-f04cbe55d06d_7fa6ca58-9391-4f2e-8ea8-99837ed84d17/pptx/scripts/apply_theme.js');

const D = __dirname;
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
pres.author = 'MicroScope Research Lab project (prepared with Claude)';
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
  { text: 'A quantitative cell-imaging laboratory that runs entirely in one browser tab', options: { breakLine: true } },
  { text: 'Jacob Ignatius Lain · December 12, 2026', options: { fontSize: 16, bold: true, color: C.background1, breakLine: true } },
  { text: 'CAI 2840 · Introduction to Computer Vision · final project', options: { fontSize: 14, color: C.background2, breakLine: true } },
  { text: 'cvfinal-microscope.netlify.app', options: { fontSize: 14, color: C.accent3 } },
], { placeholder: 'body' });
eyepiece(s, 'overlay_sq.png', 8.25, 1.15, 4.6);
s.addText('Synthetic nuclei, segmented in the browser by OpenCV.js', { x: 8.0, y: 6.15, w: 5.1, h: 0.4, fontSize: 11, italic: true, color: C.accent6, align: 'center', margin: 0, isTextBox: true, objectName: 'title-caption' });
s.addNotes('Opening. The image is the app itself: 35 nuclei found on a synthetic touching-nuclei sample, coloured outlines drawn by the overlay. Research and education only; not a diagnostic tool.');

// ---------- 2. Question ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Opening' });
s.addText('Can a browser tab be a trustworthy cell-imaging lab?', { placeholder: 'title' });
s.addText('The original final project asked for a document scanner. I replaced it with a harder question: count and measure cell nuclei, compare methods, validate against ground truth and keep every analysis reproducible, with no server at all.', { x: 0.6, y: 1.55, w: 8.2, h: 2.2, fontSize: 20, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: 'question-lede' });
card(s, 0.6, 4.35, 3.85, 2.35, 'Local', 'Pixels never leave the device. No upload, no analytics, no API keys. Works offline after one visit.', { dot: C.accent1 });
card(s, 4.72, 4.35, 3.85, 2.35, 'Measured', 'Every claim carries a number from a script in the repository, labelled synthetic where it is.', { dot: C.accent3 });
card(s, 8.85, 4.35, 3.85, 2.35, 'Honest', 'Morphology is not biology. Statistics refuse to run without biological replicates. Not a diagnostic tool.', { dot: C.accent2 });
eyepiece(s, 'zoom_sq.png', 9.95, 1.45, 2.55, C.accent1, 4);
s.addNotes('Three constraints that shaped every decision: local, measured, honest.');

// ---------- 3. Two rulebooks ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Opening' });
s.addText('Two rulebooks, both satisfied', { placeholder: 'title' });
card(s, 0.6, 1.5, 5.9, 4.9, 'The upgraded assignment', 'Owner-written prompts for Steps 1 and 4–13, replacing the document scanner with a research platform.', { dot: C.accent1 });
[['8','laboratory modules'],['52','verified sources (target 25)'],['16','expert agents'],['18','failure types tested']].forEach(([b,t],i)=>{ const x=0.9+(i%2)*2.75, y=2.95+Math.floor(i/2)*1.65; s.addText(b,{x,y,w:2.5,h:0.75,fontFace:'Cambria',fontSize:40,bold:true,color:C.accent1,margin:0,valign:'bottom',isTextBox:true,objectName:id('assign-big')}); s.addText(t,{x,y:y+0.78,w:2.5,h:0.6,fontSize:14,color:C.text1,margin:0,valign:'top',isTextBox:true,objectName:id('assign-small')}); });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 6.8, y: 1.5, w: 5.9, h: 4.9, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'masterclass-card' });
s.addText('“The Browser Is the Computer”', { x: 7.1, y: 1.7, w: 5.3, h: 0.5, fontSize: 18, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: 'masterclass-head' });
s.addText('CAI 2840 masterclass, 10 slides. Partial does not count.', { x: 7.1, y: 2.2, w: 5.3, h: 0.4, fontSize: 14, color: C.accent6, margin: 0, isTextBox: true, objectName: 'masterclass-sub' });
const slideNames = ['Compute, remember, see', 'Server was the tab', 'Muscle, memory, eyes', 'JS + Wasm', 'Speed in a sandbox', 'Vision toolbox', 'Pixels to edges', 'Database in browser', 'Full local app', 'The mission'];
slideNames.forEach((t, i) => {
  const col = i % 2, row = Math.floor(i / 2);
  const x = 7.1 + col * 2.7, y = 2.8 + row * 0.66;
  s.addShape(pres.shapes.OVAL, { x, y: y + 0.07, w: 0.36, h: 0.36, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: id('slide-pass') });
  s.addText(String(i + 1), { x, y: y + 0.07, w: 0.36, h: 0.36, fontSize: 11, bold: true, color: C.background1, align: 'center', valign: 'middle', margin: 0, isTextBox: true, objectName: id('slide-num') });
  s.addText(t, { x: x + 0.45, y, w: 2.2, h: 0.5, fontSize: 12, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('slide-name') });
});
source(s, 'Evidence: tests/acceptance.browser.mjs checks S1–S10 (all PASS); docs/final-audit.md re-audit; docs/notes/masterclass-slides.md');
s.addNotes('The owner then supplied the CAI 2840 masterclass and asked for every slide to be met; the gaps (offline, Canny pipeline, experiments store, startup cost, verified function list) were built in a dedicated rework.');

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
s.addNotes('Slides 3, 4, 8 and 9 of the masterclass map onto these three layers plus the offline cache.');

// ---------- 5. Segmentation ----------
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'How it works' });
s.addText('From pixels to counted, measured nuclei', { placeholder: 'title' });
eyepiece(s, 'overlay_sq.png', 0.85, 1.6, 4.6, C.accent1, 5);
const steps = [
  ['Background', 'Top-hat with an octagon element, opening estimated on a σ2 copy (D13, D18)'],
  ['Threshold', 'Otsu, Triangle, adaptive or global: 10 frozen pipelines to compare'],
  ['Separate', 'Distance-transform watershed with per-component rescue and an in-mask flood (D11, D12)'],
  ['Measure', 'Area, perimeter, circularity, pixel-based solidity, axes; grid biases measured and stated'],
];
steps.forEach(([h, t], i) => {
  const y = 1.6 + i * 1.18;
  s.addShape(pres.shapes.OVAL, { x: 6.2, y: y + 0.05, w: 0.55, h: 0.55, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: id('step-dot') });
  s.addText(String(i + 1), { x: 6.2, y: y + 0.05, w: 0.55, h: 0.55, fontSize: 16, bold: true, color: C.text1, align: 'center', valign: 'middle', margin: 0, isTextBox: true, objectName: id('step-num') });
  s.addText(h, { x: 7.0, y, w: 5.6, h: 0.42, fontSize: 18, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: id('step-head') });
  s.addText(t, { x: 7.0, y: y + 0.42, w: 5.6, h: 0.65, fontSize: 14, color: C.accent6, margin: 0, valign: 'top', isTextBox: true, objectName: id('step-text') });
});
source(s, 'Decisions D10–D18 in docs/decision-log.md; method choices in docs/algorithm-decisions.md; Otsu [1], Vincent & Soille [2], Meyer [3]', true);
s.addNotes('Image: the touching_s1 synthetic sample, 35 objects found against 40 in the reference — the remaining merges are the honest weak spot shown later.');

// ---------- 6. Edge Lab ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it works' });
s.addText('Five OpenCV calls, every Mat deleted', { placeholder: 'title' });
s.addImage({ data: img('shots/pipe.png'), x: 0.6, y: 1.45, w: 12.1, h: 12.1 * 404 / 1508, objectName: 'pipe-strip', altText: 'Edge Lab pipeline strip: cv.imread, cv.cvtColor, cv.GaussianBlur, cv.Canny, cv.imshow with per-step times' });
stat(s, 0.6, 4.95, 3.6, '0 live', 'Mats after 10+ edge jobs and an analysis (494 created)');
stat(s, 4.6, 4.95, 3.6, '16 of 40', 'nuclei outlines closed by Canny on touching nuclei');
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 8.6, y: 4.95, w: 4.1, h: 1.75, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'clue-card' });
s.addText('“Edges are clues, not understanding.” So segmentation never uses Canny; the Edge Lab teaches why.', { x: 8.85, y: 5.05, w: 3.6, h: 1.55, fontSize: 15, italic: true, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: 'clue-text' });
source(s, 'Timings measured in the app (Chromium, 512 × 512). Evidence: tests/acceptance.browser.mjs S7; docs/edge-lab-science.md (450 Canny runs, synthetic); Canny 1986 [51]');
s.addNotes('Masterclass slide 7 exactly: imread → cvtColor → GaussianBlur → Canny → imshow, thresholds live, memory freed. cv.imread and cv.imshow needed a call-scoped shim to work on OffscreenCanvas inside the worker.');

// ---------- 7. Validation chart ----------
pres.addSection({ title: 'Evidence' });
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Watershed rescues touching nuclei', { placeholder: 'title' });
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
stat(s, 9.2, 3.4, 3.5, '420', 'validation runs, byte-identical on re-run, still identical after the Edge Lab release', { bigSize: 44, bigColor: C.text1 });
s.addText('Synthetic images with exact ground truth; n = 3 seeds per condition. Says nothing about real microscopy.', { x: 9.2, y: 5.4, w: 3.5, h: 1.2, fontSize: 12, italic: true, color: C.accent2, margin: 0, isTextBox: true, objectName: 'validation-caveat' });
source(s, 'benchmarks/results/validation-1.2.0.json; docs/validation-report.md (pre-registered tuning on separate seeds). Metrics: Dice [23]; Metrics Reloaded [22]');
s.addNotes('Object F1 with strict IoU > 0.5 matching. The pre-registered tuning comparison (D18 on/off) was a tie, so shipped settings were kept.');

// ---------- 8. Failures ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Where it fails, in numbers', { placeholder: 'title' });
eyepiece(s, 'zoom_sq.png', 0.85, 1.65, 3.6, C.accent2, 5);
s.addText('A merge: three touching nuclei counted as one (pink outline)', { x: 0.5, y: 5.55, w: 4.3, h: 0.6, fontSize: 12, italic: true, color: C.accent5, align: 'center', margin: 0, isTextBox: true, objectName: 'merge-caption' });
const fails = [
  ['0.000', 'Brightfield analysed as-is. Dark nuclei need Invert; with it, 1.000'],
  ['0.000', 'Fixed threshold after top-hat on inverted brightfield (K14)'],
  ['0 edges', 'Pure-blue DAPI-style image: grey keeps 11 % of blue contrast — now warned'],
  ['r ≈ 4 px', 'Smallest touching pairs never split at any α (K9)'],
];
fails.forEach(([big, t], i) => {
  const x = 5.2 + (i % 2) * 3.8, y = 1.6 + Math.floor(i / 2) * 2.55;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: 3.5, h: 2.3, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: id('fail-card') });
  s.addText(big, { x: x + 0.3, y: y + 0.2, w: 3.0, h: 0.8, fontFace: 'Cambria', fontSize: 34, bold: true, color: C.accent2, margin: 0, valign: 'bottom', isTextBox: true, objectName: id('fail-num') });
  s.addText(t, { x: x + 0.3, y: y + 1.1, w: 2.95, h: 1.1, fontSize: 14, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('fail-text') });
});
source(s, 'docs/validation-report.md §5; docs/known-issues.md K9, K14; docs/reviews/lumen-edge-lab.md NB1 — all synthetic');
s.addNotes('Failures are reported with the same precision as successes; each has a documented cause and either a fix or a stated limit.');

// ---------- 8b. First-time user ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Built for someone who has never coded', { placeholder: 'title' });
[
  ['How it works page', 'Plain-language page: the three course techniques, the function that runs each one, the score on 39 synthetic images and both failure cases with pictures.'],
  ['Take a photo', 'On a phone, “Take a photo” opens the rear camera, so an image goes straight from the bench into a project. Nothing is uploaded.'],
  ['Edge Lab', 'Runs imread → cvtColor → GaussianBlur → Canny → imshow step by step, and explains why counting does not use edges.'],
].forEach(([h, t], i) => card(s, 0.6 + i * 4.1, 1.6, 3.85, 3.0, h, t, { dot: [C.accent1, C.accent3, C.accent2][i] }));
s.addText('The count is a first draft to check against the picture, not an answer. Research and education only.', { x: 0.6, y: 5.0, w: 12.1, h: 1.2, fontFace: 'Cambria', fontSize: 24, italic: true, color: C.accent5, margin: 0, valign: 'middle', isTextBox: true, objectName: 'first-draft' });
source(s, 'js/ui/view-how.js (#/how-it-works); js/ui/view-project.js, js/ui/view-edges.js (capture="environment"); samples/how-it-works/summary.json — synthetic');
s.addNotes('Camera capture was checked in Chromium automation only; test it on a real phone before the pitch.');

// ---------- 9. Speed ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('Measure the pipeline, not the slogan', { placeholder: 'title' });
s.addChart(pres.charts.BAR, [{ name: 'Background stage at 2048² (ms)', labels: ['Exact ellipse top-hat', 'Octagon top-hat (D13)'], values: [5518, 396] }], {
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
source(s, 'docs/performance-report.md §5, §10 (Chromium 158, synthetic, this VM); masterclass slide 5. WebAssembly design: Haas et al. [40]');
s.addNotes('All timings are from one virtual machine and are relative, not general claims.');

// ---------- 10. Statistics ----------
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'Evidence' });
s.addText('Cells are not replicates', { placeholder: 'title' });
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
  ['n < 2', 'replicates per group: the app refuses inference and shows description only (D8)'],
  ['p ≥ 0.33', 'smallest possible exact Mann–Whitney p with 2 vs 2 replicates — the app says so'],
  ['Holm', 'adjusted p-values when all features are compared, labelled exploratory'],
];
rules.forEach(([b, t], i) => {
  const y = 1.6 + i * 1.6;
  s.addText(b, { x: 6.6, y, w: 2.3, h: 0.8, fontFace: 'Cambria', fontSize: 30, bold: true, color: C.accent1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('rule-big') });
  s.addText(t, { x: 9.0, y, w: 3.7, h: 1.2, fontSize: 15, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('rule-text') });
});
source(s, 'SuperPlots: Lord et al. [25]; pseudoreplication: Lazic [24]; js/stats.js checked against scipy (docs/reviews/quinn-validation-formulas.md)', true);
s.addNotes('Illustration only: the dots are a schematic SuperPlot, not data. The real SuperPlot is drawn by js/ui/charts.js.');

// ---------- 11. Remember ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Evidence' });
s.addText('IndexedDB remembers what the tab forgets', { placeholder: 'title' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 1.5, w: 5.4, h: 5.15, rectRadius: 0.12, fill: { color: C.text1 }, line: { color: C.text1 }, objectName: 'record-card' });
s.addText('experiments  (object store, v4)', { x: 0.9, y: 1.7, w: 4.9, h: 0.45, fontSize: 16, bold: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'record-head' });
const fields = [['id', 'primary key'], ['imageBlob', '≤ 512 px input preview (D26)'], ['edgesBlob', 'edge map PNG + SHA-256'], ['thresholds', 'low, high, blur, σ, L2'], ['createdAt', 'indexed: newest first'], ['scale, maxSide', 'run geometry']];
fields.forEach(([k, v], i) => {
  s.addText([{ text: k, options: { bold: true, color: C.background1 } }, { text: '   ' + v, options: { color: C.accent6 } }], { x: 0.9, y: 2.3 + i * 0.66, w: 4.9, h: 0.5, fontSize: 15, fontFace: 'Calibri', margin: 0, valign: 'middle', isTextBox: true, objectName: id('field') });
});
stat(s, 6.5, 1.55, 2.9, '0', 'requests reached the server while offline');
stat(s, 9.7, 1.55, 3.0, '1.16×', 'export growth for 3 experiments on one image (was ≈ 3× before D26)', { bigColor: C.text1 });
card(s, 6.5, 3.65, 6.2, 2.95, 'Refresh survives ≠ backup', 'Browsers may evict IndexedDB. Projects export to a .msrl.json package that is re-verified hash by hash on import; tampered packages are refused without writing anything.', { dot: C.accent2 });
source(s, 'js/db.js; docs/16-indexeddb-research-archive.md; tests/offline.browser.mjs O7; tests/e2e/e2e.mjs D26 scenario');
s.addNotes('Masterclass slide 8 lists exactly these fields; D26 came from Forge’s review, which found every experiment was storing a full copy of the original.');

// ---------- 12. Team ----------
pres.addSection({ title: 'How it was built' });
s = pres.addSlide({ masterName: 'CONTENT_DARK', sectionTitle: 'How it was built' });
s.addText('Reviews that changed the code', { placeholder: 'title' });
const catches = [
  ['Count 0 → 1 467', 'Typed-array views went stale when the Wasm heap grew; the first large run found nothing'],
  ['Dice 0.020', 'A regex read “Bright objects on dark” as dark-on-bright and inverted every fluorescence image'],
  ['Tab crash', 'A 1 GiB allocation killed the renderer; pre-flight now refuses it before Wasm'],
  ['2× too low', 'The memory estimate; recalibrated from measured peaks'],
  ['3.6 MB per save', 'Experiments copied the original; now a bounded preview'],
];
catches.forEach(([big, t], i) => {
  const y = 1.5 + i * 1.02;
  s.addText(big, { x: 0.6, y, w: 3.4, h: 0.85, fontFace: 'Cambria', fontSize: 24, bold: true, color: C.accent3, margin: 0, valign: 'middle', isTextBox: true, objectName: id('catch-big') });
  s.addText(t, { x: 4.1, y, w: 4.6, h: 0.85, fontSize: 14, color: C.background1, margin: 0, valign: 'middle', isTextBox: true, objectName: id('catch-text') });
});
stat(s, 9.4, 1.5, 3.3, '16', 'expert agents with their own skills and source-linked knowledge', { bigColor: C.accent1, smallColor: C.background1 });
stat(s, 9.4, 3.3, 3.3, '151', 'logged hand-offs through the orchestrator; 26 decisions', { bigColor: C.accent1, smallColor: C.background1 });
s.addText('The agents are AI (Claude); every acceptance was re-run by the orchestrator, not taken on trust.', { x: 9.4, y: 5.2, w: 3.3, h: 1.3, fontSize: 12, italic: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'team-note' });
source(s, 'docs/handoff-log.md rows 34, 61, 47, 73, 138; docs/decision-log.md D1–D26; docs/reviews/', true);
s.addNotes('Peer review followed docs/responsibility-matrix.md; reviewers wrote measured findings, owners fixed them, the orchestrator re-ran tests before accepting.');

// ---------- 13. Evidence ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it was built' });
s.addText('Never report a pass without output', { placeholder: 'title' });
const ev = [['9 / 9', 'test groups pass'], ['179', 'unit tests'], ['48 / 48', 'acceptance checks pass on the live Netlify site'], ['32', 'end-to-end scenarios, run twice'], ['0', 'CSP violations or third-party requests'], ['52', 'verified sources, 49 with a DOI']];
ev.forEach(([b, t], i) => {
  const x = 0.6 + (i % 3) * 4.1, y = 1.5 + Math.floor(i / 3) * 2.45;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: 3.8, h: 2.15, rectRadius: 0.12, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: id('ev-card') });
  stat(s, x + 0.3, y + 0.15, 3.2, b, t, { bigSize: 44, bigColor: i === 4 ? C.accent2 : C.accent1 });
});
source(s, 'docs/test-results.md; docs/live-verification.md (live: headers 58/0/0, assets 73, e2e 32/32); Chromium 158 only — Firefox and Safari untested');
s.addNotes('The acceptance suite has one check per Step-13 requirement in sections A, C and D and one per masterclass slide. The skipped check runs against the live Netlify URL after deployment.');

// ---------- 14. Limits ----------
s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'How it was built' });
s.addText('What these numbers do not show', { placeholder: 'title' });
const limits = [
  ['Synthetic only', 'Validation uses generated nuclei with exact masks, 3 seeds per condition. Real microscopy is untested here.'],
  ['8-bit, 2-D', 'No 16-bit analysis, z-stacks or time series; one 2-D image at a time.'],
  ['Pixels, not biology', 'Units are px unless calibrated; shape is not cell state; not a diagnostic tool.'],
  ['One browser engine', 'Offline reopening is proven on the live Netlify site, but only in Chromium; Firefox and Safari are untested.'],
];
limits.forEach(([h, t], i) => {
  const x = 0.6 + (i % 2) * 6.15, y = 1.5 + Math.floor(i / 2) * 2.6;
  card(s, x, y, 5.95, 2.35, h, t, { dot: C.accent2 });
});
source(s, 'docs/limitations.md L1–L33; docs/known-issues.md K1–K21');
s.addNotes('These limits are also visible in the app footer on every page.');

// ---------- 15. Next ----------
s = pres.addSlide({ masterName: 'SECTION', sectionTitle: 'How it was built' });
s.addText('Build the laboratory, then question its vision', { placeholder: 'title' });
s.addText([
  { text: 'Live at cvfinal-microscope.netlify.app. Next: validate on a public dataset such as BBBC, test Firefox and Safari, free full-size copies early (K17).', options: {} },
], { placeholder: 'body' });
eyepiece(s, 'edges_sq.png', 9.15, 1.5, 3.6, C.accent3, 5);
s.addNotes('Closing line borrowed from the masterclass. The deployed site passed 48/48 acceptance checks and 32/32 end-to-end scenarios on its live address.');

// ---------- 16–17. Sources ----------
pres.addSection({ title: 'Sources' });
const refs1 = [
  '[1] Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66. doi:10.1109/TSMC.1979.4310076',
  '[2] Vincent L, Soille P. Watersheds in digital spaces: an efficient algorithm based on immersion simulations. IEEE TPAMI. 1991;13(6):583–598. doi:10.1109/34.87344',
  '[3] Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125. doi:10.1016/0165-1684(94)90060-4',
  '[51] Canny J. A computational approach to edge detection. IEEE TPAMI. 1986;PAMI-8(6):679–698. doi:10.1109/TPAMI.1986.4767851',
  '[12] Meijering E. Cell segmentation: 50 years down the road. IEEE Signal Process Mag. 2012;29(5):140–145. doi:10.1109/MSP.2012.2204190',
  '[16] Caicedo JC, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253. doi:10.1038/s41592-019-0612-7',
  '[22] Maier-Hein L, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212. doi:10.1038/s41592-023-02151-z',
  '[23] Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302. doi:10.2307/1932409',
];
const refs2 = [
  '[24] Lazic SE. The problem of pseudoreplication in neuroscientific studies. BMC Neurosci. 2010;11:5. doi:10.1186/1471-2202-11-5',
  '[25] Lord SJ, Velle KB, Mullins RD, Fritz-Laylin LK. SuperPlots: communicating reproducibility and variability in cell biology. J Cell Biol. 2020;219(6):e202001064. doi:10.1083/jcb.202001064',
  '[27] Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148. doi:10.1083/jcb.200903097',
  '[40] Haas A, et al. Bringing the web up to speed with WebAssembly. PLDI 2017:185–200. doi:10.1145/3062341.3062363',
  '[47] Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4',
  'Lee E. The Browser Is the Computer: WebAssembly, IndexedDB, OpenCV.js. CAI 2840 masterclass slides (course material).',
  'CV Final guide (original assignment): https://cvfinal-doc-scanner.netlify.app/guide/',
  'MicroScope Research Lab (this project): https://cvfinal-microscope.netlify.app · https://github.com/powermath801722/CVFinalExam',
  'OpenCV 4.12.0 (OpenCV.js build, Apache-2.0) · OpenCV Canny tutorial: https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html',
];
[refs1, refs2].forEach((refs, k) => {
  const sl = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Sources' });
  sl.addText(k ? 'Sources (2 of 2)' : 'Sources (1 of 2)', { placeholder: 'title' });
  sl.addText(refs.map((r, i) => ({ text: r, options: { breakLine: i < refs.length - 1, paraSpaceAfter: 8 } })), { x: 0.6, y: 1.45, w: 12.1, h: 5.0, fontSize: 13, color: C.text1, margin: 0, valign: 'top', isTextBox: true, objectName: id('refs') });
  const note = k
    ? 'Bracketed numbers follow docs/19-literature-review.md (52 verified entries; checks in docs/19b). Prepared with Claude (an AI assistant) from this project’s repository; disclose AI assistance as your course requires.'
    : 'Every figure in this deck comes from a file in the repository named on its slide. Images are synthetic samples rendered by the app.';
  sl.addText(note, { x: 0.6, y: 6.55, w: 12.1, h: 0.6, fontSize: 11, italic: true, color: C.accent5, margin: 0, valign: 'top', isTextBox: true, objectName: id('refs-note') });
});

(async () => {
  const out = path.join(D, 'MicroScope-Research-Lab.pptx');
  await pres.writeFile({ fileName: out });
  await applyTheme(out, THEME);
  console.log('wrote', out);
})();
