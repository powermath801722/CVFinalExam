// js/ui/pages.js — in-app science, limitations and resources pages (owner: Scribe / docs-writer).
//
// Content is data; rendering builds DOM with document.createElement + textContent only (no innerHTML, no inline
// scripts — CSP script-src 'self'). Every claim is traceable to docs/ (numbers: docs/07, 10, 22, 23, knowledge/*/examples),
// every citation to docs/19-literature-review.md, every official-docs URL to knowledge/SOURCES.md.
// Evidence labels used in text: [E] peer-reviewed / consensus, [D] official documentation, [R] our recommendation,
// [measured] produced by running a script in this repository (command named next to the number), [measured, synthetic]
// the same on synthetic data, [H] hypothesis not tested, [U] uncertain or not re-run, [planned] designed, not yet in the code.
//
// Exports: PAGES, PAGE_ORDER, RESOURCES, REPO_URL, GUIDE_URL, getPage(slug), renderPage(slug, container),
// renderResources(container).

export const REPO_URL = 'https://github.com/powermath801722/CVFinalExam';
export const GUIDE_URL = 'https://cvfinal-doc-scanner.netlify.app/guide/';
const DOCS = REPO_URL + '/blob/main/docs/';
const KNOW = REPO_URL + '/blob/main/knowledge/';

// ---------------------------------------------------------------------------------------------------------------
// Shared source entries (exact citation short forms from docs/19; URLs from docs/19 or knowledge/SOURCES.md)
// ---------------------------------------------------------------------------------------------------------------
const S = {
  otsu: { label: 'Otsu 1979 — threshold selection from grey-level histograms [E]', url: 'https://doi.org/10.1109/TSMC.1979.4310076' },
  sauvola: { label: 'Sauvola & Pietikäinen 2000 — adaptive binarization [E]', url: 'https://doi.org/10.1016/S0031-3203(99)00055-2' },
  vincent: { label: 'Vincent & Soille 1991 — watersheds by immersion [E]', url: 'https://doi.org/10.1109/34.87344' },
  meyer: { label: 'Meyer 1994 — topographic distance and watershed lines [E]', url: 'https://doi.org/10.1016/0165-1684(94)90060-4' },
  malpica: { label: 'Malpica et al. 1997 — watershed for clustered nuclei [E]', url: 'https://doi.org/10.1002/(SICI)1097-0320(19970801)28:4%3C289::AID-CYTO3%3E3.0.CO;2-7' },
  suzuki: { label: 'Suzuki & Abe 1985 — border following (findContours) [E]', url: 'https://doi.org/10.1016/0734-189X(85)90016-7' },
  borgefors: { label: 'Borgefors 1986 — distance transformations [E]', url: 'https://doi.org/10.1016/S0734-189X(86)80047-0' },
  meijering: { label: 'Meijering 2012 — cell segmentation: 50 years down the road [E]', url: 'https://doi.org/10.1109/MSP.2012.2204190' },
  zuiderveld: { label: 'Zuiderveld 1994 — CLAHE (Graphics Gems IV) [E]', url: 'https://dl.acm.org/doi/10.5555/180895.180940' },
  pizer: { label: 'Pizer et al. 1987 — adaptive histogram equalization [E]', url: 'https://doi.org/10.1016/S0734-189X(87)80186-X' },
  sternberg: { label: 'Sternberg 1983 — biomedical image processing (rolling ball) [E]', url: 'https://doi.org/10.1109/MC.1983.1654163' },
  tomasi: { label: 'Tomasi & Manduchi 1998 — bilateral filtering [E]', url: 'https://doi.org/10.1109/ICCV.1998.710815' },
  basic: { label: 'Peng et al. 2017 — BaSiC shading correction [E]', url: 'https://doi.org/10.1038/ncomms14836' },
  cidre: { label: 'Smith et al. 2015 — CIDRE illumination correction [E]', url: 'https://doi.org/10.1038/nmeth.3323' },
  dsb: { label: 'Caicedo et al. 2019 — 2018 Data Science Bowl (Nat Methods) [E]', url: 'https://doi.org/10.1038/s41592-019-0612-7' },
  caicedoCyto: { label: 'Caicedo et al. 2019 — deep learning vs classical nucleus segmentation (Cytometry A) [E]', url: 'https://doi.org/10.1002/cyto.a.23863' },
  cellpose: { label: 'Stringer et al. 2021 — Cellpose [E]', url: 'https://doi.org/10.1038/s41592-020-01018-x' },
  stardist: { label: 'Schmidt et al. 2018 — StarDist [E]', url: 'https://doi.org/10.1007/978-3-030-00934-2_30' },
  unet: { label: 'Ronneberger et al. 2015 — U-Net [E]', url: 'https://doi.org/10.1007/978-3-319-24574-4_28' },
  metrics: { label: 'Maier-Hein et al. 2024 — Metrics Reloaded [E]', url: 'https://doi.org/10.1038/s41592-023-02151-z' },
  dice: { label: 'Dice 1945 — origin of the Dice coefficient [E]', url: 'https://doi.org/10.2307/1932409' },
  jaccard: { label: 'Jaccard 1912 — origin of the Jaccard index (IoU) [E]', url: 'https://doi.org/10.1111/j.1469-8137.1912.tb05611.x' },
  coelho: { label: 'Coelho et al. 2009 — hand-segmented nuclei and annotator variability [E]', url: 'https://doi.org/10.1109/ISBI.2009.5193098' },
  simcep: { label: 'Lehmussola et al. 2007 — SIMCEP image simulator [E]', url: 'https://doi.org/10.1109/TMI.2007.896925' },
  ljosa: { label: 'Ljosa et al. 2012 — BBBC annotated image sets [E]', url: 'https://doi.org/10.1038/nmeth.2083' },
  lazic: { label: 'Lazic 2010 — pseudoreplication [E]', url: 'https://doi.org/10.1186/1471-2202-11-5' },
  lord: { label: 'Lord et al. 2020 — SuperPlots [E]', url: 'https://doi.org/10.1083/jcb.202001064' },
  cumming: { label: 'Cumming, Fidler & Vaux 2007 — error bars in experimental biology [E]', url: 'https://doi.org/10.1083/jcb.200611141' },
  waters: { label: 'Waters 2009 — accuracy and precision in quantitative fluorescence microscopy [E]', url: 'https://doi.org/10.1083/jcb.200903097' },
  jost: { label: 'Jost & Waters 2019 — designing a rigorous microscopy experiment [E]', url: 'https://doi.org/10.1083/jcb.201812109' },
  north: { label: 'North 2006 — pitfalls in image acquisition [E]', url: 'https://doi.org/10.1083/jcb.200507103' },
  cromey: { label: 'Cromey 2010 — ethical guidelines for scientific digital images [E]', url: 'https://doi.org/10.1007/s11948-010-9201-y' },
  rossner: { label: 'Rossner & Yamada 2004 — the temptation of image manipulation [E]', url: 'https://doi.org/10.1083/jcb.200406019' },
  fair: { label: 'Wilkinson et al. 2016 — FAIR Guiding Principles [E]', url: 'https://doi.org/10.1038/sdata.2016.18' },
  cellprofiler: { label: 'Carpenter et al. 2006 — CellProfiler [E]', url: 'https://doi.org/10.1186/gb-2006-7-10-r100' },
  fiji: { label: 'Schindelin et al. 2012 — Fiji [E]', url: 'https://doi.org/10.1038/nmeth.2019' },
  hu: { label: 'Hu 1962 — moment invariants [E]', url: 'https://doi.org/10.1109/TIT.1962.1057692' },
  pertuz: { label: 'Pertuz, Puig & Garcia 2013 — focus measure operators [E]', url: 'https://doi.org/10.1016/j.patcog.2012.11.011' },
  pech: { label: 'Pech-Pacheco et al. 2000 — variance of Laplacian focus measure [E]', url: 'https://doi.org/10.1109/ICPR.2000.903548' },
  haas: { label: 'Haas et al. 2017 — Bringing the web up to speed with WebAssembly [E]', url: 'https://doi.org/10.1145/3062341.3062363' },
  jangda: { label: 'Jangda et al. 2019 — WebAssembly vs native performance [E]', url: 'https://www.usenix.org/conference/atc19/presentation/jangda' },
  canny: { label: 'Canny 1986 — a computational approach to edge detection [E]', url: 'https://doi.org/10.1109/TPAMI.1986.4767851' },
  masterclass: { label: "Based on Dr. Ernesto Lee, CAI 2840 masterclass 'The Browser Is the Computer' (owner-supplied course material)", url: DOCS + 'notes/masterclass-slides.md' },
  gonzalez: { label: 'Gonzalez & Woods 2018 — Digital Image Processing, 4th ed. [E]', url: 'https://www.pearson.com/en-us/subject-catalog/p/Gonzalez-Digital-Image-Processing-4th-Edition/P200000003224' },
  // Official documentation [D]
  cvCanny: { label: 'OpenCV — Canny edge detector tutorial [D]', url: 'https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html' },
  mdnSW: { label: 'MDN — Using Service Workers [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers' },
  mdnCache: { label: 'MDN — Cache API [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Cache' },
  cvRoot: { label: 'OpenCV.js tutorials (official docs) [D]', url: 'https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html' },
  cvThreshold: { label: 'OpenCV.js — image thresholding [D]', url: 'https://docs.opencv.org/4.x/d7/dd0/tutorial_js_thresholding.html' },
  cvWatershed: { label: 'OpenCV.js — watershed segmentation [D]', url: 'https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html' },
  cvMorph: { label: 'OpenCV.js — morphological transformations [D]', url: 'https://docs.opencv.org/4.x/d4/d76/tutorial_js_morphological_ops.html' },
  cvHist: { label: 'OpenCV.js — histogram equalization and CLAHE [D]', url: 'https://docs.opencv.org/4.x/d7/d32/tutorial_js_histogram_equalization.html' },
  cvContourFeat: { label: 'OpenCV.js — contour features [D]', url: 'https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html' },
  cvContourProps: { label: 'OpenCV.js — contour properties [D]', url: 'https://docs.opencv.org/4.x/da/dc1/tutorial_js_contour_properties.html' },
  cpMeasure: { label: 'CellProfiler 4.2.6 manual — measurement modules [D]', url: 'https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html' },
  wasmOrg: { label: 'webassembly.org [D]', url: 'https://webassembly.org/' },
  mdnWasm: { label: 'MDN — WebAssembly [D]', url: 'https://developer.mozilla.org/en-US/docs/WebAssembly' },
  mdnWorkers: { label: 'MDN — Web Workers API [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API' },
  mdnTransfer: { label: 'MDN — Transferable objects [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects' },
  mdnIDB: { label: 'MDN — IndexedDB API [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API' },
  mdnQuota: { label: 'MDN — Storage quotas and eviction criteria [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria' },
  mdnPersist: { label: 'MDN — StorageManager.persist() [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist' },
  nist: { label: 'NIST/SEMATECH e-Handbook of Statistical Methods [D]', url: 'https://www.itl.nist.gov/div898/handbook/' },
  microscopyu: { label: 'Nikon MicroscopyU — microscopy basics [D]', url: 'https://www.microscopyu.com/microscopy-basics' },
  prov: { label: 'W3C PROV overview [D]', url: 'https://www.w3.org/TR/prov-overview/' },
  bbbc039: { label: 'BBBC039 dataset (CC0) [D]', url: 'https://bbbc.broadinstitute.org/BBBC039' },
  repo: { label: 'Project repository (source, docs/, tests/) ', url: REPO_URL },
  doc: (file, title) => ({ label: `Project doc — ${title}`, url: DOCS + file }),
};

// ---------------------------------------------------------------------------------------------------------------
// PAGES
// ---------------------------------------------------------------------------------------------------------------
export const PAGES = {
  about: {
    title: 'About MicroScope Research Lab',
    summary:
      'A browser-only research and teaching workbench for quantitative analysis of microscopy images: import, preprocess, ' +
      'segment, separate touching nuclei, measure shape, check image quality, validate against reference masks, run ' +
      'replicate-aware statistics and keep a reproducible record. It is not a diagnostic tool.',
    sections: [
      {
        heading: 'What you can do',
        paragraphs: ['Each step is a separate, inspectable stage with its parameters shown and saved.'],
        bullets: [
          'Import images into projects and record experimental metadata (modality, objective, pixel size, group, biological replicate, batch).',
          'Preprocess: choose a channel, invert, correct uneven background, denoise, enhance contrast (CLAHE).',
          'Segment nuclei with 5 thresholding methods × 2 instance methods = 10 comparable pipelines.',
          'Measure each object: area, perimeter, circularity, solidity, aspect ratio, intensity and more.',
          'Check image quality: focus, saturation, noise, illumination evenness.',
          'Validate a segmentation against a reference mask (Dice, IoU, object F1, merges and splits).',
          'Compare groups with statistics computed on biological replicates, shown as SuperPlots.',
          'Re-run any saved analysis and check that the label mask is bit-identical; export a research package.',
        ],
      },
      {
        heading: 'Who it is for',
        paragraphs: [
          'Students, teachers and researchers who want to understand and document classical image-analysis methods. ' +
            'Results describe what an algorithm found in an image. They are evidence about the method, not about biology, ' +
            'until they have been validated and the experiment has proper biological replicates.',
        ],
      },
      {
        heading: 'Where your data goes',
        paragraphs: [
          'Nowhere. Everything runs in your browser. The site (hosted on Netlify) only serves static files: there is no ' +
            'server-side processing, no account, no API key, no analytics and no upload. Images, masks and results are stored ' +
            'in your browser\'s IndexedDB. Browser storage can be cleared or evicted, so export projects you want to keep.',
          'Export packages can contain metadata such as dates and notes. Remove identifying information before sharing one. ' +
            'The app is not designed for identifiable patient data.',
        ],
      },
      {
        heading: 'What it is not',
        paragraphs: [],
        bullets: [
          'Not a diagnostic or clinical device; it makes no clinical claims.',
          'Not validated on real annotated images in this release: the bundled validation uses synthetic images only.',
          'Not a replacement for an expert looking at the images.',
        ],
      },
      {
        heading: 'How this project was built',
        paragraphs: [
          'The app was designed and implemented by a team of Claude Code subagents (one per specialty: OpenCV, WebAssembly, ' +
            'IndexedDB, segmentation, morphometry, validation, statistics, UX, QA, documentation, deployment), coordinated by an ' +
            'orchestrator. Factual statements carry a label: [E] peer-reviewed, [D] official documentation, [R] our recommendation, ' +
            '[H] hypothesis, [U] uncertain, [planned] not yet built, or [measured] / [measured, synthetic] from a script in this ' +
            'repository. Not every number is labelled yet: a few settings and thresholds are stated without a label. The 51 cited ' +
            'publications were checked against Crossref or publisher pages (two only partly; see docs/19b).',
        ],
      },
    ],
    sources: [
      S.repo,
      { label: 'Original project guide', url: GUIDE_URL },
      S.doc('00-research-overview.md', 'research overview'),
      S.doc('19-literature-review.md', 'literature review (51 publications)'),
      S.doc('18-research-ethics-and-limitations.md', 'ethics and limitations'),
    ],
  },

  'browser-computer': {
    title: 'The browser is the computer',
    summary:
      'A browser can compute, remember and see. This app uses WebAssembly to run OpenCV.js, IndexedDB to keep your records, ' +
      'and canvas to show the results. JavaScript coordinates all three. Images are processed on your device and are not uploaded.',
    sections: [
      {
        heading: 'Compute, remember, see',
        paragraphs: ['Three browser capabilities do the work. Each has one clear place in the app.'],
        table: {
          caption: 'Where each capability is used',
          columns: ['Capability', 'What it does here', 'Where in the code'],
          rows: [
            ['Compute (WebAssembly)', 'Runs OpenCV.js, the vision library, which is compiled from C and C++ to WebAssembly.', 'workers/vision.worker.js; vendor/opencv-4.12.0/opencv.js'],
            ['Remember (IndexedDB)', 'Stores projects, images, analyses and Edge Lab experiments in the database microscope-lab.', 'js/db.js'],
            ['See (canvas and DOM)', 'Draws images and edge maps on canvas. The page itself is HTML that JavaScript builds.', 'js/ui/*.js'],
          ],
        },
      },
      {
        heading: 'JavaScript and WebAssembly work together',
        paragraphs: [
          'WebAssembly is not an alternative to JavaScript. OpenCV is written in C and C++; it is compiled to a WebAssembly module with JavaScript bindings, and the browser loads it [D: OpenCV.js tutorials]. JavaScript loads the module, passes it inputs and reads its results.',
          'JavaScript keeps the logic, the events and the DOM. The interface never runs inside WebAssembly: buttons, sliders and tables stay in JavaScript, and only the pixel work crosses into the module. JavaScript plus WebAssembly, not JavaScript versus WebAssembly.',
        ],
      },
      {
        heading: 'Speed inside a sandbox',
        paragraphs: [
          'The browser sandbox limits what a page can do with memory and threads. This OpenCV.js build is single-threaded, and its WebAssembly memory can grow to 1024 MiB [measured in the vendored build; docs/performance-report.md §1]. Fast code is the goal, but the sandbox rules still apply, and copies and startup cost time.',
          'Measure the pipeline, not the slogan: time the whole path, including startup, copying the image in, the pipeline itself and copying the result out.',
        ],
        bullets: [
          '[measured, synthetic] Startup: loading and compiling OpenCV.js took about 320 to 370 ms to a ready worker on the test machine. A warm HTTP cache or the service worker did not make compilation faster (performance report §10.1; command: node benchmarks/bench-worker.mjs --startup --runs 5).',
          '[measured, synthetic] Copies: for the 2048 px analysis, moving the image in and the result out took 15.4 ms of a 2004.7 ms round trip (0.8 %). For the Edge Lab pipeline the same copies took 9.9 ms of 121.1 ms (8.2 %) (§10.2).',
          '[measured, synthetic] Whole pipeline in Node, 2048 × 2048 image, default settings: 2018.2 ms median of 5 (docs/performance-report.md §3.1; command: node benchmarks/bench.mjs).',
          '[measured, synthetic] Variable performance: the same case differed by up to about 25 % between sessions on the same machine (performance report §1). Compare numbers within one run, not across days.',
        ],
      },
      {
        heading: 'IndexedDB remembers what the tab forgets',
        paragraphs: [
          'IndexedDB is a database inside the browser. It stores records and blobs, such as the image and the edge map, and it survives a page refresh. Reads and writes run in transactions. Each Edge Lab experiment is stored with its image, its edge map, its thresholds and its creation time, and the store can be searched by creation time (js/db.js, store experiments, index byCreatedAt).',
          'A refresh survives, but that is not a permanent backup. The browser can evict site data when storage runs short, and clearing site data deletes it [D: MDN storage quotas and eviction criteria]. Export the project to keep it.',
        ],
      },
      {
        heading: 'No processing server; offline reopening',
        paragraphs: [
          'There is no processing server. Your image is read, processed and saved on your device. The app is a set of static files, so the server only delivers those files, and the app sends no image anywhere (project invariant, CLAUDE.md: browser-only, no server, no remote processing).',
          'A service worker caches the app so it can open offline. When it installs, it stores the app files, including OpenCV.js, in the Cache API. Later requests are answered from the cache first and from the network second [D: MDN Using Service Workers; MDN Cache API].',
          'Initial delivery may be online: the first visit downloads the files. Offline use needs those dependencies cached first. A new version of the app waits until the page asks to apply it.',
        ],
        links: [
          { label: 'Open the Edge Lab, where experiments are saved', href: '#/edges' },
          { label: 'Open the resources page', href: '#/resources' },
        ],
      },
      {
        heading: 'Credit',
        paragraphs: [
          "Based on Dr. Ernesto Lee, CAI 2840 masterclass 'The Browser Is the Computer' (owner-supplied course material). The slide requirements are transcribed in docs/notes/masterclass-slides.md.",
        ],
      },
    ],
    sources: [S.wasmOrg, S.mdnWasm, S.mdnWorkers, S.cvRoot, S.haas, S.mdnIDB, S.mdnQuota, S.mdnPersist, S.mdnSW, S.mdnCache, S.masterclass,
      { label: 'Project invariants: browser-only, no server, no remote processing (CLAUDE.md)', url: REPO_URL + '/blob/main/CLAUDE.md' },
      S.doc('performance-report.md', 'performance report (startup, copies, pipeline timings)'), S.doc('architecture.md', 'architecture'),
      S.doc('13-opencvjs-reference.md', 'OpenCV.js reference (Edge Lab measurements)')],
  },
  science: {
    title: 'How it works',
    summary:
      'Three browser technologies do all the work: OpenCV.js analyses the image, WebAssembly inside a Web Worker runs it ' +
      'fast without freezing the page, and IndexedDB keeps your archive. Netlify only delivers the files.',
    sections: [
      {
        heading: 'The three technologies in plain words',
        paragraphs: [],
        table: {
          caption: 'Roles of the three core technologies',
          columns: ['Piece', 'What it does here', 'Rule that keeps it safe'],
          rows: [
            ['OpenCV.js — the eyes', 'The OpenCV image-processing library (C++) compiled for the browser. It preprocesses, segments, separates and measures objects.', 'Every image matrix (cv.Mat) is freed explicitly with .delete(), also when an error occurs.'],
            ['WebAssembly + Web Worker — the engine', 'WebAssembly runs compiled code at near-native speed; the Web Worker is a background thread, so the page stays responsive while OpenCV works.', 'Heavy work never runs on the main thread; a stuck job is cancelled by stopping and restarting the worker.'],
            ['IndexedDB — the archive', 'A database built into the browser. It stores originals, label masks, measurements, parameters, annotations and history.', 'Originals are never overwritten; schema changes go through versioned migrations.'],
          ],
        },
      },
      {
        heading: 'Data flow',
        paragraphs: ['An analysis travels through these steps. Pixel data is transferred between threads, not copied.'],
        bullets: [
          '1. You import a file or a sample. The page decodes it to an ImageBitmap and stores the original Blob, with its SHA-256 hash, in IndexedDB.',
          '2. The bitmap is transferred to the Web Worker (zero-copy transfer).',
          '3. In the worker, OpenCV.js runs: channel → (invert) → background correction → denoise → contrast → threshold → clean-up → instance separation → measurement → quality metrics. Progress is reported after each stage.',
          '4. The worker transfers back the label image, measurements and quality metrics.',
          '5. The page draws overlays, tables and charts, and saves the configuration, results and hashes to IndexedDB.',
        ],
        formulas: ['File → ImageBitmap → [Worker: OpenCV.js (Wasm) → preprocess → segment → separate → measure → QC] → labels + measurements → IndexedDB'],
      },
      {
        heading: 'Facts about this build (measured, not assumed)',
        paragraphs: [
          'These facts were measured by loading the vendored OpenCV.js file in Node 22 (docs/step-01, docs/13).',
        ],
        bullets: [
          'OpenCV 4.12.0 from the npm package @techstark/opencv-js (4.12.0-release.1), vendored in the repository. [measured]',
          'The WebAssembly binary is embedded inside the ~10.9 MB opencv.js file (SINGLE_FILE build), so no separate .wasm file or special MIME type is needed. [measured]',
          'The build is single-threaded, so the site does not need cross-origin isolation (COOP/COEP headers). [measured]',
          'The WebAssembly memory starts at 128 MB and only grows; when matrices were deliberately leaked it reached about 1 GB and then failed with out-of-memory. This is why every cv.Mat is deleted. [measured]',
          'cv.createCLAHE is not available in this build (CLAHE uses new cv.CLAHE(...)), and non-local-means denoising is absent. [measured]',
          'WebAssembly is fast but not native: SPEC benchmarks ran on average about 1.45× (Firefox) to 1.55× (Chrome) slower than native code (Jangda et al. 2019). [E]',
        ],
      },
      {
        heading: 'Cancelling, recovering and security',
        paragraphs: [
          'A WebAssembly call cannot be interrupted halfway. The Cancel button and the watchdog timeout therefore stop the ' +
            'worker and start a fresh one (re-starting OpenCV takes a machine-dependent time that has not been benchmarked in this release). Pending requests fail with a clear ' +
            'message instead of hanging.',
          'The page itself runs under a strict Content Security Policy (scripts only from this site). The OpenCV.js glue code ' +
            'needs JavaScript evaluation to start, which was confirmed by testing in Chromium, so \'unsafe-eval\' and ' +
            '\'wasm-unsafe-eval\' are allowed only for the worker script, which never evaluates user input (decision D2).',
        ],
      },
      {
        heading: 'Storage',
        paragraphs: [
          'The database is called microscope-lab. Its stores are projects, images, analyses, annotations, validations, ' +
            'history and settings. All records for one analysis are written in a single transaction, so either everything is ' +
            'saved or nothing is. Browsers may evict this storage under disk pressure; the app asks for persistent storage and ' +
            'shows usage, but the only safe backup is an exported package.',
        ],
      },
    ],
    sources: [
      S.cvRoot,
      { label: 'npm — @techstark/opencv-js [D]', url: 'https://www.npmjs.com/package/@techstark/opencv-js' },
      S.wasmOrg, S.mdnWasm, S.mdnWorkers, S.mdnTransfer,
      { label: 'MDN — OffscreenCanvas [D]', url: 'https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas' },
      S.mdnIDB, S.mdnQuota,
      S.haas, S.jangda,
      S.doc('step-01-three-technologies.md', 'the three technologies'),
      S.doc('14-webassembly-and-workers.md', 'WebAssembly and workers'),
      S.doc('16-indexeddb-research-archive.md', 'IndexedDB research archive'),
      S.doc('decision-log.md', 'decision log'),
    ],
  },

  microscopy: {
    title: 'Microscopy basics',
    summary:
      'How an image is formed decides what can be measured. Modality, resolution, pixel size and acquisition artifacts ' +
      'all shape the numbers this app produces.',
    sections: [
      {
        heading: 'Contrast modalities',
        paragraphs: ['Tell the app which modality and polarity your image has; no single pipeline fits all of them. [R]'],
        table: {
          caption: 'How contrast arises and what it means for segmentation [E]',
          columns: ['Modality', 'How contrast arises', 'Consequence for segmentation'],
          rows: [
            ['Brightfield', 'Absorption and scattering of transmitted light', 'Dark objects on a bright background; often needs inversion and background flattening; unstained cells are nearly invisible.'],
            ['Phase contrast', 'Optical path (phase) differences become intensity', 'Bright halos at edges break simple thresholds; edges are not boundaries.'],
            ['DIC', 'Gradient of optical path length', 'Intensity is a derivative (shaded relief); thresholding is inappropriate without reconstruction.'],
            ['Widefield fluorescence', 'Emission from labelled molecules', 'Bright objects on a dark background — the best case for threshold-based nucleus segmentation; out-of-focus blur adds background.'],
            ['Confocal', 'A pinhole rejects out-of-focus light', 'Thin optical section and lower background, but fewer photons and photobleaching.'],
          ],
        },
      },
      {
        heading: 'Resolution is not magnification',
        paragraphs: [
          'Lateral resolution is limited by the wavelength λ and the numerical aperture NA of the objective. With λ = 520 nm ' +
            'and NA = 1.4, the Rayleigh limit is about 0.23 µm (Abbe form about 0.19 µm). Axial resolution is several times ' +
            'worse, so a 2-D image is a projection or an optical section of a 3-D object. Enlarging an image beyond its ' +
            'resolution ("empty magnification") adds blur, not detail. [E]',
        ],
        formulas: ['Rayleigh: d = 0.61 λ / NA', 'Abbe: d = λ / (2 NA)', 'Axial (approx.): d_z ≈ 2 λ n / NA²', 'Nyquist sampling: pixel size at the specimen ≤ about d / 2'],
      },
      {
        heading: 'Pixel size and calibration',
        paragraphs: [
          'The physical pixel size equals the camera pixel pitch divided by the total magnification, or it is read from ' +
            'acquisition metadata. A PNG or JPEG from the web usually carries no calibration. The app therefore reports ' +
            'pixels (px, px²) unless you enter a pixel size in µm and its source; calibrated values are flagged as ' +
            '"user-supplied calibration" in the provenance record. [R]',
        ],
        formulas: ['pixel size (µm/px) = camera pixel pitch (µm) / (objective magnification × intermediate magnification)'],
      },
      {
        heading: 'Acquisition artifacts',
        paragraphs: ['Processing cannot recover information that acquisition lost. [E]'],
        bullets: [
          'Uneven illumination (vignetting): centre brighter than corners → background correction before thresholding.',
          'Photobleaching: intensity falls with exposure → never compare raw intensities across differently exposed images.',
          'Saturation: pixels clipped at 255 (8-bit) → true intensity above the ceiling is unknown; the quality panel reports the saturated fraction.',
          'Defocus: blurred edges, low Laplacian variance → focus metric in the quality panel.',
          'Dust and debris: specks and rings → size filters or manual exclusion.',
          'Channel bleed-through: signal in the wrong channel → out of scope for single-image 2-D analysis.',
        ],
      },
      {
        heading: 'Limits of 2-D images',
        paragraphs: [],
        bullets: [
          'Objects that touch in 2-D may be separate in 3-D, and the reverse.',
          'Areas are cross-sections, not volumes; a nucleus cut off-centre looks smaller.',
          'Counts depend on how fields of view were chosen (field-selection bias).',
          'Treat intensities as relative unless acquisition settings were identical and documented (Waters 2009).',
        ],
      },
    ],
    sources: [S.waters, S.north, S.jost, S.gonzalez, S.microscopyu, S.doc('01-microscopy-fundamentals.md', 'microscopy fundamentals')],
  },

  processing: {
    title: 'Image preprocessing',
    summary:
      'Preprocessing makes objects easier to segment, but every step changes pixel values. The app keeps originals ' +
      'untouched, records every step, and measures intensity on the unprocessed channel.',
    sections: [
      {
        heading: 'Pipeline order',
        paragraphs: [
          'Every stage is optional, has explicit parameters, and is stored in the analysis configuration so it can be ' +
            're-run exactly. [R]',
        ],
        formulas: ['channel → (invert) → background correction → denoise → contrast (CLAHE) → segmentation'],
      },
      {
        heading: 'Operations',
        paragraphs: [],
        table: {
          caption: 'Preprocessing operations, their maths, use and danger',
          columns: ['Operation', 'Maths', 'Use when', 'Danger'],
          rows: [
            ['Channel / grayscale', 'weighted sum or single channel', 'Always first', 'Luminance mixes fluorescence channels'],
            ['Invert', '255 − I', 'Dark objects (brightfield) before bright-object pipelines', 'None'],
            ['Gaussian blur', 'G_σ(x,y) = exp(−(x²+y²)/2σ²) / (2πσ²)', 'Gaussian noise before thresholding', 'Merges close objects'],
            ['Median', 'rank filter', 'Impulse ("salt and pepper") noise', 'Erases small objects'],
            ['Bilateral', 'spatial × range Gaussian weights', 'Edge-preserving smoothing', 'Slow'],
            ['White top-hat background', 'I − open(I, B_r)', 'Bright objects on uneven background; radius r larger than the largest object', 'Removes objects wider than the kernel'],
            ['Gaussian background division', 'I / G_σlarge(I) × mean', 'Multiplicative shading (flat-field estimate)', 'Bright clusters bias the estimate'],
            ['CLAHE', 'per-tile equalisation, histogram clipped, bilinear blend', 'Uneven contrast before segmentation', 'Not for intensity measurement; tile seams'],
            ['Histogram equalisation', 'T(k) = (L−1)·CDF(k)', 'Display only', 'Amplifies noise; destroys intensity meaning'],
          ],
        },
      },
      {
        heading: 'When it helps and when it hurts',
        paragraphs: [],
        bullets: [
          'Helps: uneven illumination makes a global threshold lose the corners — top-hat or Gaussian-division background correction fixes this.',
          'Helps: light Gaussian smoothing (σ ≈ 1–2 px) before thresholding reduces speckle objects.',
          'Hurts: smoothing with σ comparable to the gap between nuclei merges them.',
          'Hurts: equalisation or CLAHE before intensity measurement invalidates intensity comparisons. The app computes intensity features on the original analysis channel; only the mask may come from the processed image. [R]',
          'Apply the same processing to every image you compare (Cromey 2010; Rossner & Yamada 2004). The app stores one configuration per comparison and warns when images were analysed differently. [E]/[R]',
        ],
      },
      {
        heading: 'Formulas',
        paragraphs: [],
        formulas: [
          'CLAHE clip limit: excess above β = clip × (tile pixels / L) is redistributed uniformly',
          'Morphological opening: A ∘ B = (A ⊖ B) ⊕ B',
          'White top-hat: I − (I ∘ B)',
          'Gaussian kernel size ≈ 2⌈3σ⌉ + 1',
        ],
      },
      {
        heading: 'In this build',
        paragraphs: [
          'CLAHE is created with new cv.CLAHE(clipLimit, tileGridSize) because cv.createCLAHE is not exposed; non-local-means ' +
            'denoising is not available. Set-based shading correction (BaSiC, CIDRE) is better than single-image estimates ' +
            'but is future work. [measured]/[E]',
        ],
      },
    ],
    sources: [S.zuiderveld, S.pizer, S.sternberg, S.tomasi, S.basic, S.cidre, S.cromey, S.rossner, S.cvHist, S.cvMorph,
      S.doc('04-preprocessing-and-enhancement.md', 'preprocessing and enhancement')],
  },

  edges: {
    title: 'Edges: clues, not understanding',
    summary:
      'An edge marks where brightness changes quickly. The Edge Lab runs the five-step OpenCV.js pipeline (imread, cvtColor, ' +
      'GaussianBlur, Canny, imshow) and lets you change the blur and the two thresholds. An edge map is a clue about the image. ' +
      'It is not a segmentation and not a measurement of the specimen.',
    sections: [
      {
        heading: 'What Canny does',
        paragraphs: [
          'An edge is a place where image brightness changes quickly. Canny finds edges by smoothing the image, measuring how steeply brightness changes, thinning the result to one-pixel lines, and keeping lines whose gradient strength clears two thresholds [E: Canny 1986].',
          'The thresholds measure gradient strength, not brightness. high decides where an edge may start, low decides how far it may continue, and keeping low at one-half to one-third of high is the usual rule. The OpenCV tutorial gives the ratio as upper:lower between 2:1 and 3:1 [D].',
          'Blur trades detail for noise: more blur removes noise edges, and it also removes fine structure and can blur away the gap between touching objects.',
        ],
      },
      {
        heading: 'The five steps in the Edge Lab',
        paragraphs: [
          'The pipeline runs in the Web Worker, where OpenCV.js runs as WebAssembly. Each step is one OpenCV call:',
        ],
        bullets: [
          '1. cv.imread: read the RGBA pixels of the image into a cv.Mat.',
          '2. cv.cvtColor (RGBA2GRAY): convert the image to one grey channel.',
          '3. cv.GaussianBlur: smooth with the blur kernel you choose (an odd size from 1 to 31; 1 means no blur).',
          '4. cv.Canny: measure gradients, thin them to one-pixel lines, then apply the low and high thresholds.',
          '5. cv.imshow: draw the edge map (0 or 255) on a canvas.',
        ],
      },
      {
        heading: 'A step the slides do not show',
        paragraphs: [
          'When an image is larger than the analysis size limit (maxSide), the pipeline first shrinks it with INTER_AREA, between reading and blurring. The blur size and the thresholds then act on the smaller image. Compare edge fractions only between images processed at the same size and settings (js/vision/pipeline.js, edgeDetect; docs/22 §7).',
        ],
      },
      {
        heading: 'Detail against noise',
        paragraphs: [
          'Lower thresholds and less blur keep fine detail, and they also keep noise. Higher thresholds and more blur keep only strong, broad edges. No single setting is right for every image.',
          'On synthetic images, the blur size and the value of high mattered more than the ratio between low and high. At blur 5, the 1:2 and 1:3 ratios gave almost the same result [measured, synthetic; docs/edge-lab-science.md §1.2 to §1.3].',
          'The Edge Lab has two presets: the default (blur 5, low 50, high 150) and a noisy-microscopy preset (blur 7, the same thresholds). They are starting points, not validated settings.',
        ],
      },
      {
        heading: 'The plateau rule',
        paragraphs: [
          'A good habit: raise high until the edge fraction stops falling quickly. The edges that remain are less likely to be noise, because edges on the steep part of the curve are mostly noise. Choose each image\'s setting this way, not by the picture that looks nicest.',
        ],
      },
      {
        heading: 'Edges are clues, not understanding',
        paragraphs: [
          'In microscopy an edge is not a cell boundary. Noise, texture, halos and uneven light all make edges, and touching cells often have no edge between them, so this app segments cells with thresholds and watershed, not with Canny.',
          'On a synthetic set of touching nuclei (40 nuclei, 28 of them in contact), the default settings closed only 16 outlines. Where two nuclei touched, only 65 % of the shared border had an edge within 2 px [measured, synthetic; docs/edge-lab-science.md §2.2]. Real nuclei are likely to be harder still [H].',
          'Edge counts and edge fractions describe the image and the settings, not the specimen. Edges are clues, not understanding.',
        ],
      },
      {
        heading: 'Delete every allocated Mat',
        paragraphs: [
          'An OpenCV.js matrix (cv.Mat) lives in WebAssembly memory, and JavaScript does not free it for you. Delete every Mat the pipeline allocates, including on error paths, and call .delete() on each one when you finish. Then the memory is free.',
          'Measured in the worker: 4 Mats were tracked during one edge run and 0 were still alive afterwards [measured, synthetic; docs/13-opencvjs-reference.md, Edge Lab].',
        ],
      },
      {
        heading: 'Question these edges',
        paragraphs: ['Before you trust an edge map, check it. The Edge Lab shows the same questions.'],
        bullets: [
          'Is this an edge of the object, or of the light? Shadows, halos, reflections, uneven illumination and dust all make edges.',
          'Does the line close? An open curve is not an outline. Count how many objects are fully enclosed.',
          'Where two objects touch, is there a line between them? Often there is not. Edges do not count cells.',
          'Did you find the plateau? Raise high until the edge fraction stops falling quickly.',
          'Would a different setting tell a different story? If a small change in thresholds changes your conclusion, the threshold made the conclusion.',
        ],
        links: [{ label: 'Open the Edge Lab and question your edges (#/edges)', href: '#/edges' }],
      },
      {
        heading: 'Credit',
        paragraphs: [
          "Based on Dr. Ernesto Lee, CAI 2840 masterclass 'The Browser Is the Computer' (slides 6, 7 and 10 of the owner-supplied course material).",
        ],
      },
    ],
    sources: [S.canny, S.cvCanny, S.waters, S.meijering, S.malpica, S.masterclass,
      S.doc('edge-lab-science.md', 'Edge Lab: the science behind the defaults (measured, synthetic)'),
      S.doc('22-mathematical-reference.md', 'mathematical reference: edge detection')],
  },
  segmentation: {
    title: 'Segmentation and touching nuclei',
    summary:
      'Segmentation decides which pixels belong to which object. The app offers 10 transparent classical pipelines: ' +
      '5 ways to find foreground × 2 ways to split it into objects. A count is an algorithm\'s hypothesis until it is validated.',
    sections: [
      {
        heading: 'Semantic vs instance segmentation',
        paragraphs: [
          'Semantic segmentation labels each pixel as object or background. Instance segmentation also says which object ' +
            'each pixel belongs to — required for counts and per-object measurements. A binary mask can overlap the truth ' +
            'very well while the count is wrong, because touching nuclei merge into one object. [E]',
        ],
      },
      {
        heading: 'Foreground methods (thresholds)',
        paragraphs: [],
        table: {
          caption: 'Thresholding methods available in the app',
          columns: ['Method', 'Idea', 'Most sensitive to', 'Typical failure'],
          rows: [
            ['Global', 'One fixed cut-off T', 'Illumination', 'Corners lost under uneven light'],
            ['Otsu', 'T maximising between-class variance (Otsu 1979)', 'Foreground fraction; unimodal histograms', 'Sparse cells → T too low'],
            ['Triangle', 'T at maximum distance from a line peak-to-tail', 'Peak shape', 'Dense images → T too high'],
            ['Adaptive mean', 'T(x) = local mean − C over window W', 'W relative to object size', 'Hollow masks inside large objects'],
            ['Adaptive Gaussian', 'Gaussian-weighted local mean − C', 'Same', 'Same'],
          ],
        },
        formulas: [
          'Global: B(x) = 1 if I(x) > T else 0',
          'Otsu: σ_B²(T) = ω0(T) ω1(T) [μ0(T) − μ1(T)]²,   T* = argmax_T σ_B²(T)',
          'Adaptive: T(x) = Σ w(u) I(x+u) − C over window W (W should exceed the object diameter)',
        ],
      },
      {
        heading: 'Clean-up and connected components',
        paragraphs: [
          'Morphological opening removes specks smaller than the structuring element; closing fills small gaps; holes are ' +
            'filled by flooding the background from the border. Connected-component labelling then gives each 8-connected ' +
            'region its own id in one pass over the image. Its weakness: nuclei that share even one pixel become one object, ' +
            'which causes systematic under-counting in dense cultures (Malpica 1997). [E]',
        ],
      },
      {
        heading: 'Distance-transform watershed (splitting touching nuclei)',
        paragraphs: [
          'The distance transform gives each foreground pixel its distance to the background, so nucleus centres become ' +
            'peaks. The smoothed map is thresholded at a fraction α of the maximum, and each resulting peak becomes a marker. ' +
            'Each foreground pixel is then flooded from the markers, highest distance first, inside the foreground mask only; ' +
            'it takes the label of the marker that reaches it first (Vincent & Soille 1991; Meyer 1994; Malpica 1997). [E]',
          'Since pipeline 1.1.0 (decisions D11 and D12): a foreground component that has no peak above α gets its own peak, so ' +
            'small isolated nuclei are not deleted; and the flood is done by the app, not by cv.watershed. On a symmetric pair of ' +
            'synthetic discs, cv.watershed split the pixels 842 / 446 before post-processing, and the in-app flood split them 979 / 958 ' +
            '(each disc ≈ 968 px) [measured, synthetic].',
          'α (default 0.4) controls splitting: too low merges, too high over-splits elongated cells. One global α is crude ' +
            'when large and small nuclei share an image. [R]',
        ],
        formulas: [
          'D(x) = min over background pixels y of ‖x − y‖₂, then smoothed as D_s (Gaussian, σ = 1 by default)',
          'seeds = { x : D_s(x) ≥ α · max over the image of D_s }, plus, for each foreground component with no seed, { x : D_s(x) ≥ α · max over that component }',
          'markers = connected components of the seeds; flood the foreground mask from the highest D_s down, labels from the markers (no background marker, no boundary lines)',
        ],
      },
      {
        heading: 'Default pipeline and Method Advisor',
        paragraphs: [
          'Default: white top-hat background → Gaussian σ = 1 → Otsu → opening and hole filling → distance-transform ' +
            'watershed with α = 0.4. The Method Advisor suggests a starting pipeline from measured image quality (foreground ' +
            'fraction, background unevenness, noise). It is a suggestion, not a guarantee — check the overlay. [R]',
          'Background unevenness: the old background-variation coefficient of variation depended on camera offset and is no longer used as a warning (known issue K2, fixed). Since pipeline 1.1.0 (decision D17) the quality check also reports an object-contrast non-uniformity score, NU, and an F statistic for a fitted smooth surface. It shows a "possible uneven illumination" warning only when NU > 0.35 and F > 5. The warning is a prompt to look, not a correction: flat-field correction is outside the app. These thresholds were calibrated on synthetic images only and must be re-checked on real data (known issue K10). [measured, synthetic]',
        ],
        bullets: [
          'Fluorescence, dense and touching nuclei: Otsu + watershed, or top-hat → Otsu + watershed.',
          'Uneven illumination: adaptive threshold or top-hat background correction first.',
          'Sparse foreground (few objects on a large background): Otsu is the default. On synthetic tuning images, after background correction, Otsu matched or beat Triangle in every sparse case. Triangle is still available as a manual choice. [measured, synthetic]',
          'Brightfield or phase contrast: invert, use adaptive or top-hat; expect lower accuracy.',
        ],
      },
      {
        heading: 'Why no deep learning model?',
        paragraphs: [
          'No single method segments every image well (Meijering 2012). Deep models such as U-Net, StarDist and Cellpose ' +
            'generalise better across modalities (Caicedo et al. 2019), but they need a model download, a separate runtime, ' +
            'licence checks and their own validation. No verified, licensed, browser-tested model was available for this ' +
            'project, so none is shipped (decision D4). [R]',
        ],
      },
    ],
    sources: [S.otsu, S.sauvola, S.vincent, S.meyer, S.malpica, S.suzuki, S.borgefors, S.meijering, S.dsb, S.caicedoCyto,
      S.unet, S.stardist, S.cellpose, S.cvThreshold, S.cvWatershed,
      S.doc('05-segmentation-methods.md', 'segmentation methods'), S.doc('06-instance-separation.md', 'instance separation'),
      S.doc('21-algorithm-comparison.md', 'algorithm comparison')],
  },

  morphometry: {
    title: 'Morphometry: measuring shape',
    summary:
      'Each object\'s size and shape are computed from its mask. Values are in pixels unless you supply a calibration, ' +
      'and small objects have measurable digitisation biases.',
    sections: [
      {
        heading: 'Units',
        paragraphs: [
          'Areas are in px² and lengths in px by default. If you enter a calibration s (µm per pixel), the app also reports ' +
            'µm values: area × s², lengths × s. If the image was downsampled for analysis by a factor f, measurements are ' +
            'converted back to original pixels (lengths × f, areas × f²). A wrong calibration gives confidently wrong µm values, ' +
            'so the calibration source is recorded with it. [R]',
        ],
      },
      {
        heading: 'Read circularity with care',
        callout: 'Circularity is comparable only between objects of similar size.',
        paragraphs: [
          'On a pixel grid, a perfect disc does not score 1: large digital discs score about 0.91. Small objects can score ' +
            'above 1 when their area is below about 200 px², and an object does not have to be flagged "small" for this to ' +
            'happen. Do not read circularity above 1 as "rounder than a circle". It is a digitisation artefact. [measured, synthetic]',
        ],
      },
      {
        heading: 'Per-object features',
        paragraphs: [],
        table: {
          caption: 'Features computed for each object (A = area, P = perimeter)',
          columns: ['Feature', 'Definition', 'Range'],
          rows: [
            ['Area A', 'Pixel count of the object', '> 0'],
            ['Perimeter P', 'Length of the outer contour polygon', '> 0'],
            ['Equivalent diameter', '√(4A/π)', '> 0'],
            ['Circularity', '4πA / P²', '(0, 1] in theory; on a pixel grid it can exceed 1 (digitisation artefact, see above)'],
            ['Aspect ratio', 'Major / minor axis of the moment ellipse, √(λ1/λ2)', '≥ 1'],
            ['Eccentricity', '√(1 − λ2/λ1)', '[0, 1)'],
            ['Solidity', 'A / area of the convex hull', '(0, 1]'],
            ['Extent', 'A / (bounding-box width × height)', '(0, 1]'],
            ['Orientation', '½ atan2(2μ11, μ20 − μ02)', '(−90°, 90°]'],
            ['Mean / integrated intensity', 'Mean / sum of the unprocessed analysis channel inside the object', '0–255 per pixel'],
            ['Touches border', 'Bounding box touches the image edge', 'yes / no'],
          ],
        },
      },
      {
        heading: 'Moment ellipse',
        paragraphs: ['The moment ellipse has the same second moments as the object; it gives aspect ratio, eccentricity and orientation.'],
        formulas: [
          'm_pq = Σ x^p y^q,   centroid (x̄, ȳ) = (m10/m00, m01/m00)',
          'μ_pq = Σ (x − x̄)^p (y − ȳ)^q',
          'C = [[μ20, μ11], [μ11, μ02]] / μ00,   eigenvalues λ1 ≥ λ2',
          'semi-axes a = 2√λ1, b = 2√λ2',
        ],
      },
      {
        heading: 'Measured digitisation biases',
        paragraphs: [
          'A circle drawn on a pixel grid is not a perfect circle. We rendered filled discs of known radius with the vendored ' +
            'OpenCV.js and measured them (node knowledge/morphology-expert/examples/01-descriptor-bias.js; contours with ' +
            'CHAIN_APPROX_NONE; re-run 2026-12-03, Node 22). [measured]',
        ],
        table: {
          caption: 'Measured error on rendered discs (synthetic shapes of known geometry)',
          columns: ['Radius (px)', 'Area error', 'Perimeter error', 'Circularity (ideal 1)'],
          rows: [
            ['3', '+2.6%', '+2.5%', '0.977'],
            ['5', '+3.1%', '+4.9%', '0.936'],
            ['10', '+0.9%', '+4.9%', '0.916'],
            ['20', '0.0%', '+4.9%', '0.908'],
            ['50', '−0.1%', '+4.9%', '0.907'],
          ],
        },
        bullets: [
          'Area is within about ±1% for r ≥ 10 px in our measurements; at r = 3 and 5 px the errors are +2.6% and +3.1%.',
          'Contour perimeter is about 5% too long (staircase boundary), so a perfect digital disc has circularity ≈ 0.91, not 1. Calibrate any "round" threshold on discs.',
          'Aspect ratio from pixel moments tracks the drawn shape: a nominal 2.0 ellipse (60 × 30 px) drawn with cv.ellipse at nine angles reads 1.977–1.989, and 1.989 at 30°. The rendered pixel set (60.5 × 30.5 px) has a reference ratio of 1.984, so the measurement is about 0.25 % higher [measured, synthetic].',
          'Objects touching the image border are truncated, so their size is biased low. They are included by default; tick "Exclude objects touching the border or flagged Small" in the Morphometry view to remove them.',
          'Objects with fewer than 30 analysis pixels are flagged Small: their shape descriptors are unreliable.',
        ],
      },
      {
        heading: 'Why the values depend on size, position and scale',
        paragraphs: [],
        bullets: [
          'Why. The area counts whole pixels, but the perimeter is traced through pixel centres along an 8-connected outline. Small objects therefore get too little perimeter for their area, and slanted edges get too much (+4.95 % on large discs). [measured, synthetic]',
          'Shape ranking can invert at small sizes. A 10 × 10 px square scores 0.97, which is rounder than a radius-5 px disc (0.94), even though the value for a true square is 0.785. [measured, synthetic]',
          'The same object can score differently. The value depends on where the object sits relative to the pixel grid: a radius-10 px disc scores 0.92 or 0.96. It also depends on its rotation: a 40 px square scores 0.71–0.83. [measured, synthetic]',
          'Downsampling changes shape values. Areas and lengths are rescaled to original pixels. Shape descriptors are re-measured on the coarser grid, though: the same disc scored 0.91 at full resolution and 0.997 at 1/4 resolution. Compare shape descriptors only between analyses run at the same scale. [measured, synthetic]',
          'Solidity of convex shapes is also below 1 for small objects. A digital disc scores 0.91 at radius 5 px and 0.99 at radius 50 px. [measured, synthetic]',
          'Recommendation. Calibrate any "round" or "irregular" threshold on reference shapes of the expected size. Report shape descriptors with the analysis scale. [R]',
        ],
      },
      {
        heading: 'Spatial features',
        paragraphs: [
          'Object density is count / analysed area. The Clark–Evans ratio compares the mean nearest-neighbour distance with ' +
            'that expected for a random pattern (R ≈ 1 random, < 1 clustered, > 1 dispersed); edge effects bias it, so it is ' +
            'descriptive only. [R]',
        ],
        formulas: ['Clark–Evans: R = mean(NND) / (0.5 / √ρ),   ρ = objects per unit area'],
      },
      {
        heading: 'Interpreting shape',
        paragraphs: [
          'Shape descriptors describe a mask, not a cell. Low circularity can come from a segmentation error, a mitotic figure, ' +
            'a dying cell or an imaging artefact. The app never assigns biological states. [R]',
        ],
      },
    ],
    sources: [S.hu, S.gonzalez, S.cellprofiler, S.cpMeasure, S.cvContourFeat, S.cvContourProps,
      S.doc('07-cellular-morphometry.md', 'cellular morphometry'), S.doc('22-mathematical-reference.md', 'mathematical reference'),
      { label: 'Morphology expert notes — shape descriptors and measured biases', url: KNOW + 'morphology-expert/docs/02-shape-descriptors-and-biases.md' }],
  },

  validation: {
    title: 'Validating a segmentation',
    summary:
      'Validation compares an algorithm\'s objects with a trusted reference mask. It is evidence about the method on that ' +
      'kind of image — not about biology. In this release the bundled validation uses synthetic images only.',
    sections: [
      {
        heading: 'What "ground truth" means here',
        paragraphs: [
          'In microscopy there is rarely true ground truth, only reference annotations made by people. Annotators disagree, ' +
            'especially on boundaries and touching objects (Coelho et al. 2009), so agreement with one annotator is only ' +
            'meaningful relative to agreement between annotators. Synthetic images have exact truth by construction, but only ' +
            'for the simulator\'s world (Lehmussola et al. 2007). [E]',
        ],
        table: {
          caption: 'Types of reference data',
          columns: ['Reference', 'Truth quality', 'Available in the app'],
          rows: [
            ['Synthetic, known by construction', 'Exact for the simulator', 'Yes — bundled samples with label masks'],
            ['Expert manual annotation', 'Variable, boundary noise', 'You draw it or import a mask'],
            ['Consensus of several annotators', 'Better', 'Not available offline'],
            ['Public annotated datasets (BBBC038, BBBC039)', 'Curated', 'Download and import yourself (not bundled)'],
          ],
        },
      },
      {
        heading: 'Pixel-level metrics',
        paragraphs: ['P is the predicted mask, G the reference. If both are empty, Dice is defined as 1 and this is reported explicitly.'],
        formulas: [
          'Dice = 2|P ∩ G| / (|P| + |G|) = 2TP / (2TP + FP + FN)',
          'IoU (Jaccard) = |P ∩ G| / |P ∪ G| = TP / (TP + FP + FN)',
          'Dice = 2 IoU / (1 + IoU)',
          'Precision = TP / (TP + FP),   Recall = TP / (TP + FN)',
        ],
      },
      {
        heading: 'Object-level metrics',
        paragraphs: [
          'For counting, object-level metrics matter more than pixel Dice (Maier-Hein et al. 2024). A predicted object matches ' +
            'a reference object when their IoU is strictly greater than 0.5; this threshold guarantees a one-to-one matching, ' +
            'because two disjoint objects cannot both overlap the same object by more than half (decision D3). [E]/[R]',
        ],
        formulas: [
          'TP = matched pairs, FP = unmatched predictions, FN = unmatched references',
          'Object F1 = 2PR / (P + R)',
          'DSB 2018 score = mean over τ ∈ {0.50, 0.55, …, 0.95} of TP(τ) / (TP(τ) + FP(τ) + FN(τ))',
        ],
        bullets: [
          'Merges: one prediction covers at least half of the area of each of two or more reference objects — typical of connected components on touching nuclei.',
          'Splits: one reference object is covered by two or more predictions — typical of watershed with noisy markers.',
          'Boundary F1 at a 2 px tolerance measures contour quality, which pixel Dice hides inside large interiors.',
          'Count error = predicted count − reference count.',
        ],
      },
      {
        heading: 'Averaging over images',
        paragraphs: [
          'Micro averaging pools TP, FP and FN over all images (large images dominate). Macro averaging computes the metric per ' +
            'image, then reports mean ± SD and 95% CI across images. Reports state which one is used and the number of images.',
        ],
      },
      {
        heading: 'Validation protocol',
        paragraphs: [],
        bullets: [
          'Synthetic test images vary one factor at a time: density (15, 40, 90 nuclei), noise, illumination falloff (0, 30, 60%), touching fraction, blur, and an inverted brightfield-like variant; 3 seeds per condition.',
          'Pipeline settings are frozen on a separate tuning set before test results are seen — no tuning on the test set.',
          'Acceptance target (synthetic baseline): best pipeline object F1 ≥ 0.90 and |count error| ≤ 5%. If not met, the report says so.',
          'Real data: run the same frozen configurations on the BBBC039 test split yourself in the Validation Lab.',
          'Results, failure cases and what the results do not show are published in the validation report in the repository.',
        ],
      },
    ],
    sources: [S.metrics, S.dice, S.jaccard, S.dsb, S.coelho, S.simcep, S.ljosa, S.bbbc039,
      S.doc('09-ground-truth-and-validation.md', 'ground truth and validation'), S.doc('23-validation-protocol.md', 'validation protocol'),
      S.doc('decision-log.md', 'decision log (D3: IoU > 0.5)')],
  },

  statistics: {
    title: 'Statistics and replicates',
    summary:
      'Thousands of cells from three dishes are three experiments, not thousands. The app summarises each biological ' +
      'replicate first and compares groups on those summaries.',
    sections: [
      {
        heading: 'The experimental unit',
        paragraphs: [
          'The experimental unit is what a treatment was independently applied to — the dish, well or animal, not the cell. ' +
            'Cells from one dish share its conditions, so they are correlated. Treating each cell as an independent replicate ' +
            'is called pseudoreplication and inflates significance (Lazic 2010; Lord et al. 2020). [E]',
        ],
      },
      {
        heading: 'How large is the problem? A synthetic simulation',
        paragraphs: [
          'We simulated 2000 experiments with no true difference between two groups: 3 biological replicates per group, 200 ' +
            'cells per replicate, replicate-to-replicate SD 1 and cell-to-cell SD 1 (seeded PRNG, seed 42). We counted how often ' +
            'a Welch t-test reported p < 0.05. [measured, synthetic]',
        ],
        table: {
          caption: 'False-positive rate with no true effect (synthetic, 2000 simulated experiments)',
          columns: ['Analysis', 'n per group', 'False-positive rate', 'Nominal rate'],
          rows: [
            ['Cells treated as replicates (pseudoreplication)', '600 cells', '87.2%', '5%'],
            ['Replicate means', '3 replicates', '3.0%', '5%'],
          ],
        },
        bullets: [
          'Command: node knowledge/statistics-expert/examples/01-pseudoreplication-simulation.mjs (re-run 2026-12-03, Node 22).',
          'The replicate-level test is slightly conservative at n = 3 (3.0% instead of 5%).',
          'This is why the app tests replicate summaries by default.',
        ],
      },
      {
        heading: 'What the app does',
        paragraphs: [],
        bullets: [
          'Every image carries a biological replicate id (by default the image itself) and an optional technical replicate id.',
          'It computes one summary per biological replicate (median by default), then compares groups on those summaries.',
          'It shows a SuperPlot: every cell as a faint point coloured by replicate, replicate summaries as large markers.',
          'It reports n as "n = 3 biological replicates (2 714 cells)" — never the cell count alone.',
        ],
      },
      {
        heading: 'Descriptive statistics',
        paragraphs: [
          'n, mean, median, sample SD, SEM, IQR, MAD, minimum and maximum. The 95% CI of the mean uses the t distribution; ' +
            'the 95% CI of the median uses a percentile bootstrap (2000 resamples, seeded so it is reproducible). Outliers ' +
            'are flagged with Tukey fences, never removed automatically.',
        ],
        formulas: [
          's = √( Σ(x − x̄)² / (n − 1) ),   SEM = s / √n',
          '95% CI = x̄ ± t(0.975, n−1) · SEM',
          'Tukey fences: Q1 − 1.5·IQR, Q3 + 1.5·IQR',
          'Freedman–Diaconis bin width = 2 · IQR · n^(−1/3)',
        ],
      },
      {
        heading: 'Comparing two groups',
        paragraphs: [
          'With only 3 replicates per group, power is low. The app therefore shows the effect size with its confidence ' +
            'interval first and the p-value second (Cumming et al. 2007). Comparisons of more than two groups (ANOVA, mixed ' +
            'models) are not implemented.',
        ],
        formulas: [
          'Welch: t = (x̄1 − x̄2) / √(s1²/n1 + s2²/n2), df by Welch–Satterthwaite',
          'Mann–Whitney: U1 = R1 − n1(n1 + 1)/2',
          'Cohen\'s d = (x̄1 − x̄2) / s_p;   Hedges\' g = d · (1 − 3 / (4(n1 + n2) − 9))',
          'Holm: sort p ascending; reject while p_(i) ≤ α / (m − i + 1)',
        ],
      },
      {
        heading: 'Reporting rules',
        paragraphs: [],
        bullets: [
          'Always state n and what n counts.',
          'Label every error bar: SD (spread), SEM or 95% CI (precision of the mean).',
          'No "significant" without the test, n, effect size and CI.',
          'When many features are compared, p-values are Holm-adjusted and the analysis is labelled exploratory.',
          'Confidence intervals do not include segmentation uncertainty.',
          'Before a comparison, check: identical imaging settings, independent replicates, groups balanced across batches, identical analysis configuration, blinded analysis.',
        ],
      },
    ],
    sources: [S.lazic, S.lord, S.cumming, S.jost, S.nist,
      S.doc('10-statistics-and-quantitative-analysis.md', 'statistics'), S.doc('11-experimental-design.md', 'experimental design'),
      { label: 'Statistics expert notes — measured pseudoreplication simulation', url: KNOW + 'statistics-expert/docs/01-replicates-and-superplots.md' }],
  },

  reproducibility: {
    title: 'Reproducibility and provenance',
    summary:
      'Every saved analysis records what went in, what was done and what came out, with hashes, so it can be re-run and ' +
      'checked bit for bit.',
    sections: [
      {
        heading: 'What is recorded',
        paragraphs: [],
        table: {
          caption: 'Provenance captured for each analysis',
          columns: ['Item', 'Stored as', 'Why'],
          rows: [
            ['Original image', 'Blob + SHA-256 hash', 'Detects any change; originals are never overwritten'],
            ['Analysis channel, downsampling', 'Configuration', 'Changes every number'],
            ['Every step and parameter', 'Configuration JSON with sorted keys', 'Exact re-execution'],
            ['Configuration hash', 'SHA-256 of the canonical JSON', 'Identifies "the same analysis"'],
            ['Software versions', 'App version, OpenCV version, schema version', 'Algorithms change between versions'],
            ['Outputs', 'Label mask (PNG), measurements, quality metrics', 'Audit'],
            ['Output hash', 'SHA-256 of the label mask', 'Determinism check'],
            ['Manual edits', 'Separate annotation layer', 'Keeps human and algorithm apart'],
            ['History', 'Append-only log of import, analyse, annotate, delete, export, reset', 'Audit trail'],
          ],
        },
      },
      {
        heading: 'Reproduce button',
        paragraphs: [
          'Classical OpenCV operations are deterministic for the same input, parameters, build and platform (no randomness, ' +
            'single thread). Reproduce re-runs a saved configuration on the stored original and compares the new label-mask hash ' +
            'with the saved one: either "bit-identical" or a count of differing pixels. Bootstrap intervals use a seeded random ' +
            'generator whose seed is stored. [R]',
          'Caveat: a different browser or OpenCV build can round differently, so the environment is recorded with each result.',
        ],
      },
      {
        heading: 'Export package',
        paragraphs: [
          'A project exports as one self-describing JSON file (.msrl.json): manifest (schema and app version), project, ' +
            'images with metadata and originals, analyses with configurations, outputs and hashes, annotations, validations ' +
            'and history. Import verifies every hash before accepting anything. This follows the FAIR principles — Findable, ' +
            'Accessible, Interoperable, Reusable (Wilkinson et al. 2016) — and the pipelines-as-configuration practice of ' +
            'CellProfiler and Fiji. [E]/[R]',
        ],
      },
      {
        heading: 'Good practice',
        paragraphs: [],
        bullets: [
          'Export after each working session — browser storage can be evicted.',
          'Record metadata (modality, objective, NA, pixel size and its source, exposure, replicate, group, batch, field selection) at import.',
          'Use one configuration for all images in a comparison.',
          'Report processing steps alongside results (Cromey 2010).',
        ],
      },
    ],
    sources: [S.fair, S.cellprofiler, S.fiji, S.cromey, S.prov,
      S.doc('12-reproducibility-and-provenance.md', 'reproducibility and provenance'),
      S.doc('16-indexeddb-research-archive.md', 'IndexedDB research archive')],
  },

  limitations: {
    title: 'Limitations and responsible interpretation',
    summary:
      'Read this before using any number from the app. This is a research and education tool. It is not a diagnostic ' +
      'device and does not support clinical decisions.',
    sections: [
      {
        heading: 'Not a diagnostic tool',
        paragraphs: [
          'This tool does not diagnose disease and is not validated for clinical use. Do not use it to make decisions about ' +
            'patients. It is not designed for identifiable patient data.',
        ],
      },
      {
        heading: 'Known limitations',
        paragraphs: [],
        bullets: [
          '8-bit analysis only. 16-bit images and TIFF files are not supported; convert them to 8-bit PNG with a documented intensity stretch first. Intensities above 255 are clipped.',
          'Synthetic validation only. The accuracy figures bundled with the app come from synthetic images. Accuracy on your real images is unknown until you validate against reference masks.',
          'Pixel units. Sizes are in px and px² unless you enter a calibration (µm per pixel); a wrong calibration gives wrong µm values.',
          'Morphology is not biology. Shapes describe masks; counts are algorithm hypotheses. Low circularity can be an error, a dividing cell, a dying cell or an artifact.',
          'Statistics exclude segmentation uncertainty. Confidence intervals reflect replicate variability only, not errors in the masks.',
          'Browser storage is evictable. IndexedDB can be cleared by the browser or by you; export projects to keep them.',
          'Single 2-D images: no 3-D, time-lapse, tracking or multi-channel colocalisation.',
          'Classical methods only: no deep-learning model is included. Accuracy on other modalities (brightfield, phase contrast, histology) is untested here. The literature on deep-learning nucleus segmentation (Caicedo et al. 2019 [E]) does not measure this app.',
          'Large images are downsampled to a maximum side length (2048 px by default) to fit browser memory; measurements are converted back to original pixels.',
          'JPEG compression artifacts can bias measurements; prefer lossless PNG.',
        ],
      },
      {
        heading: 'Responsible interpretation',
        paragraphs: [],
        bullets: [
          'Look at the overlay before trusting any number.',
          'Validate on images like yours (same modality, density, magnification) before reporting counts or sizes.',
          'Use biological replicates; report n as replicates, not cells.',
          'Apply identical processing to all compared images, and disclose every processing step (Cromey 2010).',
          'Treat quality warnings as "possible issue", not verdicts; focus and noise metrics are only comparable within a dataset (Pertuz et al. 2013).',
          'Report a metric together with its matching rule and reference data (Maier-Hein et al. 2024).',
        ],
      },
      {
        heading: 'Data and licences',
        paragraphs: [
          'Bundled sample images are synthetic and generated by this project. BBBC005, BBBC038 and BBBC039 are CC0 but were ' +
            'not bundled because they could not be downloaded and verified in the build environment. Cell Tracking Challenge ' +
            'data needs the organisers\' permission for use outside the challenge; IDR licences differ per study.',
        ],
      },
    ],
    sources: [S.cromey, S.rossner, S.metrics, S.dsb, S.pertuz, S.lazic, S.mdnQuota,
      S.doc('18-research-ethics-and-limitations.md', 'ethics and limitations'), S.doc('20-dataset-catalog.md', 'dataset catalogue'),
      S.doc('24-risk-register.md', 'risk register'), S.doc('25-open-research-questions.md', 'open research questions')],
  },
};

/** Navigation order for #/learn/:slug, with short nav titles. */
export const PAGE_ORDER = [
  { slug: 'about', title: 'About' },
  { slug: 'browser-computer', title: 'Browser as computer' },
  { slug: 'science', title: 'How it works' },
  { slug: 'microscopy', title: 'Microscopy' },
  { slug: 'processing', title: 'Preprocessing' },
  { slug: 'edges', title: 'Edges' },
  { slug: 'segmentation', title: 'Segmentation' },
  { slug: 'morphometry', title: 'Morphometry' },
  { slug: 'validation', title: 'Validation' },
  { slug: 'statistics', title: 'Statistics' },
  { slug: 'reproducibility', title: 'Reproducibility' },
  { slug: 'limitations', title: 'Limitations' },
];

// ---------------------------------------------------------------------------------------------------------------
// RESOURCES — every link the project relies on
// ---------------------------------------------------------------------------------------------------------------
const PUBLICATIONS = // Generated verbatim from docs/19-literature-review.md (52 entries, 11 themes).
[
  {
    category: "Publications — Thresholding & classical segmentation",
    items: [
      { title: "Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66.", url: "https://doi.org/10.1109/TSMC.1979.4310076", note: "Introduces between-class-variance maximisation; still the default global threshold. Basis of our Otsu option. DOI: 10.1109/TSMC.1979.4310076." },
      { title: "Sauvola J, Pietikäinen M. Adaptive document image binarization. Pattern Recognition. 2000;33(2):225–236.", url: "https://doi.org/10.1016/S0031-3203(99)00055-2", note: "Local mean+SD threshold; motivates adaptive thresholding beyond mean-C. DOI: 10.1016/S0031-3203(99)00055-2." },
      { title: "Vincent L, Soille P. Watersheds in digital spaces: an efficient algorithm based on immersion simulations. IEEE Trans Pattern Anal Mach Intell. 1991;13(6):583–598.", url: "https://doi.org/10.1109/34.87344", note: "Immersion-simulation watershed algorithm; foundation of cv.watershed-style flooding. DOI: 10.1109/34.87344." },
      { title: "Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125.", url: "https://doi.org/10.1016/0165-1684(94)90060-4", note: "Formalises watershed via topographic distance; explains over-segmentation and marker control. DOI: 10.1016/0165-1684(94)90060-4." },
      { title: "Malpica N, de Solórzano CO, Vaquero JJ, et al. Applying watershed algorithms to the segmentation of clustered nuclei. Cytometry. 1997;28(4):289–297.", url: "https://doi.org/10.1002/(SICI)1097-0320(19970801)28:4%3C289::AID-CYTO3%3E3.0.CO;2-7", note: "Applies marker-controlled watershed to clustered nuclei — the direct precedent for our dtWatershed pipeline. DOI: 10.1002/(SICI)1097-0320(19970801)28:4<289::AID-CYTO3>3.0.CO;2-7." },
      { title: "Suzuki S, Abe K. Topological structural analysis of digitized binary images by border following. Comput Vis Graph Image Process. 1985;30(1):32–46.", url: "https://doi.org/10.1016/0734-189X(85)90016-7", note: "Border-following algorithm behind cv.findContours; defines contour hierarchy. DOI: 10.1016/0734-189X(85)90016-7." },
      { title: "Borgefors G. Distance transformations in digital images. Comput Vis Graph Image Process. 1986;34(3):344–371.", url: "https://doi.org/10.1016/S0734-189X(86)80047-0", note: "Chamfer distance transforms; background for cv.distanceTransform mask sizes. DOI: 10.1016/S0734-189X(86)80047-0." },
      { title: "Meijering E. Cell segmentation: 50 years down the road [Life Sciences]. IEEE Signal Process Mag. 2012;29(5):140–145.", url: "https://doi.org/10.1109/MSP.2012.2204190", note: "Review of 50 years of cell segmentation; argues no universal method exists. DOI: 10.1109/MSP.2012.2204190." },
    ],
  },
  {
    category: "Publications — Enhancement, denoising & illumination",
    items: [
      { title: "Zuiderveld K. Contrast limited adaptive histogram equalization. In: Graphics Gems IV. Academic Press; 1994.", url: "https://dl.acm.org/doi/10.5555/180895.180940", note: "CLAHE algorithm (clip limit, tiles, bilinear interpolation) used in preprocessing. No registered DOI; publisher page." },
      { title: "Pizer SM, Amburn EP, Austin JD, et al. Adaptive histogram equalization and its variations. Comput Vis Graph Image Process. 1987;39(3):355–368.", url: "https://doi.org/10.1016/S0734-189X(87)80186-X", note: "Adaptive histogram equalisation family; why clipping is needed. DOI: 10.1016/S0734-189X(87)80186-X." },
      { title: "Sternberg SR. Biomedical image processing. Computer (IEEE). 1983;16(1):22–34.", url: "https://doi.org/10.1109/MC.1983.1654163", note: "Rolling-ball background subtraction; we approximate with grey opening/top-hat. DOI: 10.1109/MC.1983.1654163." },
      { title: "Tomasi C, Manduchi R. Bilateral filtering for gray and color images. In: Sixth International Conference on Computer Vision (ICCV). 1998:839–846.", url: "https://doi.org/10.1109/ICCV.1998.710815", note: "Edge-preserving bilateral filter. DOI: 10.1109/ICCV.1998.710815." },
      { title: "Peng T, Thorn K, Schroeder T, et al. A BaSiC tool for background and shading correction of optical microscopy images. Nat Commun. 2017;8:14836.", url: "https://doi.org/10.1038/ncomms14836", note: "BaSiC shading correction from image sets — better than single-image estimates; future work. DOI: 10.1038/ncomms14836." },
      { title: "Smith K, Li Y, Piccinini F, et al. CIDRE: an illumination-correction method for optical microscopy. Nat Methods. 2015;12(5):404–406.", url: "https://doi.org/10.1038/nmeth.3323", note: "CIDRE illumination correction; shows uncorrected shading biases measurements. DOI: 10.1038/nmeth.3323." },
    ],
  },
  {
    category: "Publications — Edge detection",
    items: [
      { title: "Canny J. A computational approach to edge detection. IEEE Trans Pattern Anal Mach Intell. 1986;PAMI-8(6):679–698.", url: "https://doi.org/10.1109/TPAMI.1986.4767851", note: "Origin of cv.Canny: detection and localisation criteria, a single-response criterion, and gradient maxima of a Gaussian-smoothed image. DOI: 10.1109/TPAMI.1986.4767851." },
    ],
  },
  {
    category: "Publications — Deep learning & benchmarks",
    items: [
      { title: "Caicedo JC, Goodman A, Karhohs KW, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253.", url: "https://doi.org/10.1038/s41592-019-0612-7", note: "DSB 2018: 3,891 teams; deep learning generalises across modalities; defines the mAP-over-IoU-thresholds metric we implement. DOI: 10.1038/s41592-019-0612-7." },
      { title: "Caicedo JC, Roth J, Goodman A, et al. Evaluation of deep learning strategies for nucleus segmentation in fluorescence images. Cytometry A. 2019;95(9):952–965.", url: "https://doi.org/10.1002/cyto.a.23863", note: "Compares DL vs. CellProfiler classical pipelines on BBBC039; DL reduces merge errors. DOI: 10.1002/cyto.a.23863." },
      { title: "Stringer C, Wang T, Michaelos M, Pachitariu M. Cellpose: a generalist algorithm for cellular segmentation. Nat Methods. 2021;18(1):100–106.", url: "https://doi.org/10.1038/s41592-020-01018-x", note: "Cellpose generalist flow-based segmentation; candidate for optional local ML. DOI: 10.1038/s41592-020-01018-x." },
      { title: "Schmidt U, Weigert M, Broaddus C, Myers G. Cell detection with star-convex polygons. In: Medical Image Computing and Computer Assisted Intervention – MICCAI 2018. Springer; 2018:265–273.", url: "https://doi.org/10.1007/978-3-030-00934-2_30", note: "StarDist star-convex polygons for nuclei; compact model, candidate for ONNX export. DOI: 10.1007/978-3-030-00934-2_30." },
      { title: "Ronneberger O, Fischer P, Brox T. U-Net: convolutional networks for biomedical image segmentation. In: MICCAI 2015. Springer; 2015:234–241.", url: "https://doi.org/10.1007/978-3-319-24574-4_28", note: "U-Net architecture underpinning most biomedical DL segmentation. DOI: 10.1007/978-3-319-24574-4_28." },
      { title: "Hollandi R, Szkalisity A, Toth T, et al. nucleAIzer: a parameter-free deep learning framework for nucleus segmentation using image style transfer. Cell Syst. 2020;10(5):453–458.e6.", url: "https://doi.org/10.1016/j.cels.2020.04.003", note: "nucleAIzer: style transfer for domain adaptation in nucleus segmentation. DOI: 10.1016/j.cels.2020.04.003." },
      { title: "Kumar N, Verma R, Sharma S, et al. A dataset and a technique for generalized nuclear segmentation for computational pathology. IEEE Trans Med Imaging. 2017;36(7):1550–1560.", url: "https://doi.org/10.1109/TMI.2017.2677499", note: "MoNuSeg H&E nuclei dataset; AJI metric; histology domain. DOI: 10.1109/TMI.2017.2677499." },
      { title: "Maška M, Ulman V, Svoboda D, et al. A benchmark for comparison of cell tracking algorithms. Bioinformatics. 2014;30(11):1609–1617.", url: "https://doi.org/10.1093/bioinformatics/btu080", note: "Cell Tracking Challenge benchmark design (segmentation & tracking measures). DOI: 10.1093/bioinformatics/btu080." },
      { title: "Maška M, Ulman V, Delgado-Rodriguez P, et al. The Cell Tracking Challenge: 10 years of objective benchmarking. Nat Methods. 2023;20(7):1010–1020.", url: "https://doi.org/10.1038/s41592-023-01879-y", note: "Ten years of CTC results; segmentation quality as tracking bottleneck. DOI: 10.1038/s41592-023-01879-y." },
      { title: "Ulman V, Maška M, Magnusson KEG, et al. An objective comparison of cell-tracking algorithms. Nat Methods. 2017;14(12):1141–1152.", url: "https://doi.org/10.1038/nmeth.4473", note: "Objective comparison of tracking algorithms; informs time-lapse extension. DOI: 10.1038/nmeth.4473." },
    ],
  },
  {
    category: "Publications — Validation metrics & ground truth",
    items: [
      { title: "Maier-Hein L, Reinke A, Godau P, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212.", url: "https://doi.org/10.1038/s41592-023-02151-z", note: "Metrics Reloaded: choose metrics by problem fingerprint; pitfalls of Dice for small objects. DOI: 10.1038/s41592-023-02151-z." },
      { title: "Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302.", url: "https://doi.org/10.2307/1932409", note: "Origin of the Dice coefficient. DOI: 10.2307/1932409." },
      { title: "Jaccard P. The distribution of the flora in the alpine zone. New Phytol. 1912;11(2):37–50.", url: "https://doi.org/10.1111/j.1469-8137.1912.tb05611.x", note: "Origin of the Jaccard index (IoU). DOI: 10.1111/j.1469-8137.1912.tb05611.x." },
      { title: "Coelho LP, Shariff A, Murphy RF. Nuclear segmentation in microscope cell images: a hand-segmented dataset and comparison of algorithms. In: 2009 IEEE Int Symp Biomedical Imaging (ISBI). 2009:518–521.", url: "https://doi.org/10.1109/ISBI.2009.5193098", note: "Hand-segmented nuclei dataset; quantifies human vs. algorithm variability. DOI: 10.1109/ISBI.2009.5193098." },
      { title: "Lehmussola A, Ruusuvuori P, Selinummi J, Huttunen H, Yli-Harja O. Computational framework for simulating fluorescence microscope images with cell populations. IEEE Trans Med Imaging. 2007;26(7):1010–1016.", url: "https://doi.org/10.1109/TMI.2007.896925", note: "SIMCEP simulator — model for our synthetic ground-truth generator; generated BBBC005. DOI: 10.1109/TMI.2007.896925." },
      { title: "Ljosa V, Sokolnicki KL, Carpenter AE. Annotated high-throughput microscopy image sets for validation. Nat Methods. 2012;9(7):637.", url: "https://doi.org/10.1038/nmeth.2083", note: "BBBC: annotated image sets for validation (our recommended real data). DOI: 10.1038/nmeth.2083." },
    ],
  },
  {
    category: "Publications — Quantitative microscopy, statistics & design",
    items: [
      { title: "Lazic SE. The problem of pseudoreplication in neuroscientific studies: is it affecting your analysis? BMC Neurosci. 2010;11:5.", url: "https://doi.org/10.1186/1471-2202-11-5", note: "Pseudoreplication — cells are not independent replicates. DOI: 10.1186/1471-2202-11-5." },
      { title: "Lord SJ, Velle KB, Mullins RD, Fritz-Laylin LK. SuperPlots: communicating reproducibility and variability in cell biology. J Cell Biol. 2020;219(6):e202001064.", url: "https://doi.org/10.1083/jcb.202001064", note: "SuperPlots: show replicate-level variability; implemented in the Quantitative Lab. DOI: 10.1083/jcb.202001064." },
      { title: "Cumming G, Fidler F, Vaux DL. Error bars in experimental biology. J Cell Biol. 2007;177(1):7–11.", url: "https://doi.org/10.1083/jcb.200611141", note: "Error bars: SD vs SEM vs CI; how to read them. DOI: 10.1083/jcb.200611141." },
      { title: "Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148.", url: "https://doi.org/10.1083/jcb.200903097", note: "Accuracy/precision in quantitative fluorescence; acquisition pitfalls. DOI: 10.1083/jcb.200903097." },
      { title: "Jost AP-T, Waters JC. Designing a rigorous microscopy experiment: validating methods and avoiding bias. J Cell Biol. 2019;218(5):1452–1466.", url: "https://doi.org/10.1083/jcb.201812109", note: "Rigorous microscopy experiment design, blinding, validation. DOI: 10.1083/jcb.201812109." },
      { title: "North AJ. Seeing is believing? A beginners' guide to practical pitfalls in image acquisition. J Cell Biol. 2006;172(1):9–18.", url: "https://doi.org/10.1083/jcb.200507103", note: "Acquisition pitfalls (saturation, sampling) for beginners. DOI: 10.1083/jcb.200507103." },
    ],
  },
  {
    category: "Publications — Ethics, data & reproducibility",
    items: [
      { title: "Cromey DW. Avoiding twisted pixels: ethical guidelines for the appropriate use and manipulation of scientific digital images. Sci Eng Ethics. 2010;16(4):639–667.", url: "https://doi.org/10.1007/s11948-010-9201-y", note: "Ethical image-processing guidelines (12 rules). DOI: 10.1007/s11948-010-9201-y." },
      { title: "Rossner M, Yamada KM. What's in a picture? The temptation of image manipulation. J Cell Biol. 2004;166(1):11–15.", url: "https://doi.org/10.1083/jcb.200406019", note: "JCB policy on image manipulation. DOI: 10.1083/jcb.200406019." },
      { title: "Wilkinson MD, Dumontier M, Aalbersberg IJ, et al. The FAIR Guiding Principles for scientific data management and stewardship. Sci Data. 2016;3:160018.", url: "https://doi.org/10.1038/sdata.2016.18", note: "FAIR principles guiding our export package. DOI: 10.1038/sdata.2016.18." },
      { title: "Williams E, Moore J, Li SW, et al. Image Data Resource: a bioimage data integration and publication platform. Nat Methods. 2017;14(8):775–781.", url: "https://doi.org/10.1038/nmeth.4326", note: "IDR platform; data source with per-study licences. DOI: 10.1038/nmeth.4326." },
      { title: "Hartley M, Kleywegt GJ, Patwardhan A, et al. The BioImage Archive – building a home for life-sciences microscopy data. J Mol Biol. 2022;434(11):167505.", url: "https://doi.org/10.1016/j.jmb.2022.167505", note: "BioImage Archive; long-term deposition target. DOI: 10.1016/j.jmb.2022.167505." },
      { title: "Linkert M, Rueden CT, Allan C, et al. Metadata matters: access to image data in the real world. J Cell Biol. 2010;189(5):777–782.", url: "https://doi.org/10.1083/jcb.201004104", note: "Bio-Formats/metadata access; why proprietary formats need dedicated readers. DOI: 10.1083/jcb.201004104." },
    ],
  },
  {
    category: "Publications — Software platforms",
    items: [
      { title: "Carpenter AE, Jones TR, Lamprecht MR, et al. CellProfiler: image analysis software for identifying and quantifying cell phenotypes. Genome Biol. 2006;7(10):R100.", url: "https://doi.org/10.1186/gb-2006-7-10-r100", note: "CellProfiler: modular pipelines, MeasureObjectSizeShape definitions we mirror. DOI: 10.1186/gb-2006-7-10-r100." },
      { title: "Schindelin J, Arganda-Carreras I, Frise E, et al. Fiji: an open-source platform for biological-image analysis. Nat Methods. 2012;9(7):676–682.", url: "https://doi.org/10.1038/nmeth.2019", note: "Fiji/ImageJ: reference platform for classical methods. DOI: 10.1038/nmeth.2019." },
      { title: "Bankhead P, Loughrey MB, Fernández JA, et al. QuPath: open source software for digital pathology image analysis. Sci Rep. 2017;7:16878.", url: "https://doi.org/10.1038/s41598-017-17204-5", note: "QuPath: open-source pathology analysis; interface ideas for annotation. DOI: 10.1038/s41598-017-17204-5." },
    ],
  },
  {
    category: "Publications — Shape & focus measures",
    items: [
      { title: "Hu MK. Visual pattern recognition by moment invariants. IRE Trans Inf Theory. 1962;8(2):179–187.", url: "https://doi.org/10.1109/TIT.1962.1057692", note: "Moment invariants; basis for moment-based shape features. DOI: 10.1109/TIT.1962.1057692." },
      { title: "Pertuz S, Puig D, Garcia MA. Analysis of focus measure operators for shape-from-focus. Pattern Recognition. 2013;46(5):1415–1432.", url: "https://doi.org/10.1016/j.patcog.2012.11.011", note: "Compares 36 focus operators; no single best — motivates relative QC. DOI: 10.1016/j.patcog.2012.11.011." },
      { title: "Pech-Pacheco JL, Cristóbal G, Chamorro-Martínez J, Fernández-Valdivia J. Diatom autofocusing in brightfield microscopy: a comparative study. In: Proc 15th Int Conf Pattern Recognition (ICPR-2000). 2000;3:314–317.", url: "https://doi.org/10.1109/ICPR.2000.903548", note: "Variance of Laplacian focus measure used in QC. DOI: 10.1109/ICPR.2000.903548." },
    ],
  },
  {
    category: "Publications — WebAssembly",
    items: [
      { title: "Haas A, Rossberg A, Schuff DL, et al. Bringing the web up to speed with WebAssembly. In: Proc 38th ACM SIGPLAN Conf Programming Language Design and Implementation (PLDI). 2017:185–200.", url: "https://doi.org/10.1145/3062341.3062363", note: "Design of WebAssembly; safety and near-native goals. DOI: 10.1145/3062341.3062363." },
      { title: "Jangda A, Powers B, Berger ED, Guha A. Not so fast: analyzing the performance of WebAssembly vs. native code. In: 2019 USENIX Annual Technical Conference (USENIX ATC 19). USENIX Association; 2019:107–120.", url: "https://www.usenix.org/conference/atc19/presentation/jangda", note: "Measured Wasm slowdown vs native (~1.45–1.55× mean on SPEC). No registered DOI; publisher page." },
    ],
  },
  {
    category: "Publications — Textbook",
    items: [
      { title: "Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4.", url: "https://www.pearson.com/en-us/subject-catalog/p/Gonzalez-Digital-Image-Processing-4th-Edition/P200000003224", note: "Standard reference for filtering, morphology, segmentation, descriptors. No registered DOI; publisher page." },
    ],
  },
];

export const RESOURCES = [
  {
    category: 'This project',
    items: [
      { title: 'GitHub repository', url: REPO_URL, note: 'Source code, docs/ research library, tests and reports.' },
      { title: 'Original project guide', url: GUIDE_URL, note: 'The course guide this project started from.' },
      { title: 'Literature review (51 verified publications)', url: DOCS + '19-literature-review.md', note: 'Annotated bibliography with DOIs.' },
      { title: 'Citation verification log', url: DOCS + '19b-citation-verification-log.md', note: 'How each citation and dataset licence was checked.' },
      { title: 'Troubleshooting and recovery guide', url: DOCS + 'troubleshooting.md', note: 'Symptoms, causes, safe reproduction, DevTools steps and recovery for each failure category.' },
    ],
  },
  {
    category: 'OpenCV.js',
    items: [
      { title: 'OpenCV: Canny Edge Detector tutorial', url: 'https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html', note: 'The hysteresis rule and the 2:1 to 3:1 upper:lower ratio used by the Edge Lab.' },
      { title: 'OpenCV.js tutorials (root)', url: 'https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html', note: 'Official tutorials index.' },
      { title: 'Using OpenCV.js', url: 'https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html', note: 'Loading and readiness.' },
      { title: 'Basic operations on images', url: 'https://docs.opencv.org/4.x/de/d06/tutorial_js_basic_ops.html', note: 'cv.Mat creation, access and deletion.' },
      { title: 'Image processing tutorials', url: 'https://docs.opencv.org/4.x/d2/df0/tutorial_js_table_of_contents_imgproc.html', note: 'Filtering, thresholding, morphology, histograms.' },
      { title: 'Image thresholding', url: 'https://docs.opencv.org/4.x/d7/dd0/tutorial_js_thresholding.html', note: 'Global, Otsu and adaptive thresholds.' },
      { title: 'Morphological transformations', url: 'https://docs.opencv.org/4.x/d4/d76/tutorial_js_morphological_ops.html', note: 'Erosion, dilation, opening, top-hat.' },
      { title: 'Histogram equalization and CLAHE', url: 'https://docs.opencv.org/4.x/d7/d32/tutorial_js_histogram_equalization.html', note: 'Contrast enhancement.' },
      { title: 'Contours tutorials', url: 'https://docs.opencv.org/4.x/d0/d43/tutorial_js_table_of_contents_contours.html', note: 'Contour finding and analysis.' },
      { title: 'Contours: getting started', url: 'https://docs.opencv.org/4.x/d5/daa/tutorial_js_contours_begin.html', note: 'cv.findContours usage.' },
      { title: 'Contour features', url: 'https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html', note: 'Moments, area, perimeter, convex hull.' },
      { title: 'Contour properties', url: 'https://docs.opencv.org/4.x/da/dc1/tutorial_js_contour_properties.html', note: 'Aspect ratio, extent, solidity, equivalent diameter.' },
      { title: 'Watershed segmentation', url: 'https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html', note: 'Distance transform + marker watershed.' },
      { title: 'npm: @techstark/opencv-js', url: 'https://www.npmjs.com/package/@techstark/opencv-js', note: 'Package of the vendored build (4.12.0-release.1).' },
    ],
  },
  {
    category: 'WebAssembly and Web Workers',
    items: [
      { title: 'webassembly.org', url: 'https://webassembly.org/', note: 'Official WebAssembly site and specification.' },
      { title: 'MDN: WebAssembly', url: 'https://developer.mozilla.org/en-US/docs/WebAssembly', note: 'Guides and JavaScript API.' },
      { title: 'MDN: WebAssembly concepts', url: 'https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts', note: 'Modules, memory, instances.' },
      { title: 'MDN: WebAssembly.Memory', url: 'https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory', note: 'Linear memory that grows but never shrinks.' },
      { title: 'MDN: WebAssembly.instantiateStreaming()', url: 'https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static', note: 'Streaming compile; needs application/wasm.' },
      { title: 'MDN: Web Workers API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API', note: 'Background threads.' },
      { title: 'MDN: Using Web Workers', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers', note: 'Messaging and lifecycle.' },
      { title: 'MDN: Transferable objects', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects', note: 'Zero-copy transfer of ImageBitmap and ArrayBuffer.' },
      { title: 'MDN: Worker.terminate()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate', note: 'Hard cancel used by the app.' },
      { title: 'MDN: OffscreenCanvas', url: 'https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas', note: 'Canvas drawing inside the worker.' },
      { title: 'MDN: ImageBitmap', url: 'https://developer.mozilla.org/en-US/docs/Web/API/ImageBitmap', note: 'Decoded image handed to the worker.' },
      { title: 'MDN: createImageBitmap()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap', note: 'Decoding files off the main thread.' },
      { title: 'Chrome DevTools: memory', url: 'https://developer.chrome.com/docs/devtools/memory', note: 'Inspecting heap growth.' },
    ],
  },
  {
    category: 'Canvas and images',
    items: [
      { title: 'MDN: Canvas API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API', note: 'Drawing images and overlays.' },
      { title: 'MDN: Pixel manipulation with canvas', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Pixel_manipulation_with_canvas', note: 'ImageData read/write.' },
      { title: 'MDN: getImageData()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData', note: 'Reading RGBA pixels.' },
      { title: 'MDN: putImageData()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/putImageData', note: 'Writing RGBA pixels.' },
      { title: 'MDN: ImageData', url: 'https://developer.mozilla.org/en-US/docs/Web/API/ImageData', note: 'RGBA pixel container.' },
    ],
  },
  {
    category: 'IndexedDB and browser storage',
    items: [
      { title: 'MDN: IndexedDB API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API', note: 'The browser database used for the archive.' },
      { title: 'MDN: Using IndexedDB', url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB', note: 'Versions, upgrades, transactions.' },
      { title: 'MDN: IDBOpenDBRequest blocked event', url: 'https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event', note: 'Upgrades blocked by another open tab.' },
      { title: 'MDN: IDBTransaction', url: 'https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction', note: 'Atomic writes.' },
      { title: 'MDN: Storage quotas and eviction criteria', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria', note: 'Why browser storage is not an archive.' },
      { title: 'MDN: StorageManager.persist()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist', note: 'Requesting persistent storage.' },
      { title: 'MDN: StorageManager.estimate()', url: 'https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate', note: 'Usage and quota shown in the storage meter.' },
      { title: 'Chrome DevTools: view and change IndexedDB data', url: 'https://developer.chrome.com/docs/devtools/storage/indexeddb', note: 'Inspect the microscope-lab database.' },
    ],
  },
  {
    category: 'Deployment and security',
    items: [
      { title: 'Netlify docs', url: 'https://docs.netlify.com/', note: 'Static hosting documentation.' },
      { title: 'Netlify: file-based configuration (netlify.toml)', url: 'https://docs.netlify.com/build/configure-builds/file-based-configuration/', note: 'Publish directory and header rules.' },
      { title: 'Netlify: custom headers', url: 'https://docs.netlify.com/manage/routing/headers/', note: 'CSP and caching headers (older /routing/headers/ path redirects).' },
      { title: 'Netlify: deploy previews', url: 'https://docs.netlify.com/deploy/deploy-types/deploy-previews/', note: 'Per-PR preview sites.' },
      { title: 'Netlify: manage deploys and rollbacks', url: 'https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/', note: 'One-click rollback.' },
      { title: 'MDN: Content Security Policy', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP', note: 'Why there are no inline scripts.' },
      { title: 'MDN: CSP script-src', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/script-src', note: '\'wasm-unsafe-eval\' and \'unsafe-eval\'.' },
      { title: 'MDN: Cross-Origin-Embedder-Policy', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy', note: 'Not needed: the build is single-threaded.' },
    ],
  },
  {
    category: 'Development process (Claude Code)',
    items: [
      { title: 'Claude Code: subagents', url: 'https://code.claude.com/docs/en/sub-agents', note: 'How the 16 project agents are defined.' },
      { title: 'Claude Code: skills', url: 'https://code.claude.com/docs/en/skills', note: 'How the shared project skills are defined.' },
    ],
  },
  {
    category: 'Reference manuals and standards',
    items: [
      { title: 'CellProfiler 4.2.6 manual: measurement modules', url: 'https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html', note: 'Shape and image-quality measurement definitions we mirror.' },
      { title: 'NIST/SEMATECH e-Handbook of Statistical Methods', url: 'https://www.itl.nist.gov/div898/handbook/', note: 't-tests, nonparametric tests.' },
      { title: 'Nikon MicroscopyU: microscopy basics', url: 'https://www.microscopyu.com/microscopy-basics', note: 'Optics, resolution, modalities.' },
      { title: 'W3C PROV overview', url: 'https://www.w3.org/TR/prov-overview/', note: 'Provenance model.' },
      { title: 'WCAG 2.2', url: 'https://www.w3.org/TR/WCAG22/', note: 'Accessibility guidelines the UI follows.' },
    ],
  },
  {
    category: 'Datasets',
    items: [
      { title: 'Broad Bioimage Benchmark Collection (BBBC)', url: 'https://bbbc.broadinstitute.org/', note: 'Annotated image sets for validation (Ljosa et al. 2012).' },
      { title: 'BBBC039 — U2OS nuclei', url: 'https://bbbc.broadinstitute.org/BBBC039', note: 'CC0. 200 Hoechst fields, 16-bit TIFF, ~23 000 manually annotated nuclei, official splits. Recommended real-data validation target; convert to 8-bit PNG first.' },
      { title: 'BBBC038 — 2018 Data Science Bowl', url: 'https://bbbc.broadinstitute.org/BBBC038', note: 'CC0. Diverse nuclei (fluorescence, brightfield, histology); one PNG mask per nucleus.' },
      { title: 'BBBC005 — synthetic cells (SIMCEP)', url: 'https://bbbc.broadinstitute.org/BBBC005', note: 'CC0. 19 200 synthetic images, counts in file names, 48 blur levels.' },
      { title: 'Image Data Resource (IDR)', url: 'https://idr.openmicroscopy.org/', note: 'Published studies; licence differs per study (check each).' },
      { title: 'IDR FAQ (licensing)', url: 'https://idr.openmicroscopy.org/about/faq/', note: 'Mostly CC0 or CC BY 4.0; some CC BY-NC.' },
      { title: 'BioImage Archive', url: 'https://www.ebi.ac.uk/bioimage-archive/', note: 'Long-term deposition of microscopy data; licence per dataset.' },
      { title: 'Cell Tracking Challenge datasets', url: 'https://celltrackingchallenge.net/datasets/', note: 'Time-lapse data; use outside the challenge needs the organisers\' permission. Not used.' },
    ],
  },
  ...PUBLICATIONS,
];

export function getPage(slug) {
  return Object.prototype.hasOwnProperty.call(PAGES, slug) ? PAGES[slug] : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Rendering (DOM only via createElement/textContent; works with any container that has ownerDocument)
// ---------------------------------------------------------------------------------------------------------------
function docOf(container) {
  return (container && container.ownerDocument) || globalThis.document;
}

function el(d, tag, className, text) {
  const n = d.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
}

function externalLink(d, label, url) {
  const a = el(d, 'a', 'external-link', label);
  a.setAttribute('href', url);
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener noreferrer');
  return a;
}

function renderTable(d, table, idBase) {
  const wrap = el(d, 'div', 'table-wrap');
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('tabindex', '0'); // horizontally scrollable region must be keyboard-focusable
  const t = el(d, 'table', 'data-table table');
  if (table.caption) {
    const cap = el(d, 'caption', null, table.caption);
    cap.setAttribute('id', idBase + '-caption');
    wrap.setAttribute('aria-labelledby', idBase + '-caption');
    t.appendChild(cap);
  }
  const thead = el(d, 'thead');
  const hr = el(d, 'tr');
  for (const c of table.columns) {
    const th = el(d, 'th', null, c);
    th.setAttribute('scope', 'col');
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  t.appendChild(thead);
  const tbody = el(d, 'tbody');
  for (const row of table.rows) {
    const tr = el(d, 'tr');
    row.forEach((cell, i) => {
      const c = el(d, i === 0 ? 'th' : 'td', null, String(cell));
      if (i === 0) c.setAttribute('scope', 'row');
      tr.appendChild(c);
    });
    tbody.appendChild(tr);
  }
  t.appendChild(tbody);
  wrap.appendChild(t);
  return wrap;
}

function renderSection(d, sec, slug, index) {
  const id = `${slug}-${index}-${slugify(sec.heading)}`;
  const s = el(d, 'section', 'section');
  s.setAttribute('aria-labelledby', id);
  const h2 = el(d, 'h2', 'section-title', sec.heading);
  h2.setAttribute('id', id);
  s.appendChild(h2);
  if (sec.callout) {
    // Callout: bold lead-in sentence, then the body, inside a labelled note box (plain text, no markup parsing).
    const box = el(d, 'div', 'callout callout--warning');
    box.setAttribute('role', 'note');
    const p = el(d, 'p');
    p.appendChild(el(d, 'strong', null, sec.callout));
    p.appendChild(d.createTextNode(' ' + (sec.paragraphs || []).join(' ')));
    box.appendChild(p);
    s.appendChild(box);
  } else {
    for (const p of sec.paragraphs || []) s.appendChild(el(d, 'p', null, p));
  }
  if (sec.bullets && sec.bullets.length) {
    const ul = el(d, 'ul', 'bullets');
    for (const b of sec.bullets) ul.appendChild(el(d, 'li', null, b));
    s.appendChild(ul);
  }
  if (sec.formulas && sec.formulas.length) {
    const ul = el(d, 'ul', 'formula-list');
    ul.setAttribute('aria-label', 'Formulas');
    for (const f of sec.formulas) {
      const li = el(d, 'li');
      li.appendChild(el(d, 'code', 'formula', f));
      ul.appendChild(li);
    }
    s.appendChild(ul);
  }
  if (sec.links && sec.links.length) {
    // Internal links only (in-app routes such as #/edges); external sources go in the Sources list.
    const ul = el(d, 'ul', 'bullets');
    for (const l of sec.links) {
      const li = el(d, 'li');
      const a = el(d, 'a', 'internal-link', l.label);
      a.setAttribute('href', l.href);
      li.appendChild(a);
      ul.appendChild(li);
    }
    s.appendChild(ul);
  }
  if (sec.table) s.appendChild(renderTable(d, sec.table, id + '-table'));
  return s;
}

function renderSources(d, sources, slug) {
  const s = el(d, 'section', 'section sources');
  const id = `${slug}-sources`;
  s.setAttribute('aria-labelledby', id);
  const h2 = el(d, 'h2', 'section-title', 'Sources');
  h2.setAttribute('id', id);
  s.appendChild(h2);
  s.appendChild(el(d, 'p', 'source-legend',
    'Labels: [E] peer-reviewed or established consensus · [D] official documentation · [R] our engineering recommendation · ' +
    '[H] hypothesis, not tested · [U] uncertain or not re-run · [planned] designed, not yet in the code · ' +
    '[measured] produced by a script in this repository · [measured, synthetic] the same, on synthetic images.'));
  const ul = el(d, 'ul', 'source-list');
  for (const src of sources) {
    const li = el(d, 'li');
    li.appendChild(externalLink(d, src.label, src.url));
    ul.appendChild(li);
  }
  s.appendChild(ul);
  return s;
}

/**
 * Render a science page into `container` (its previous content is replaced).
 * Returns the <article> element, or a "not found" article for unknown slugs.
 */
export function renderPage(slug, container) {
  const d = docOf(container);
  const page = getPage(slug);
  const article = el(d, 'article', 'page prose');
  article.setAttribute('data-page', page ? slug : 'not-found');
  if (!page) {
    article.appendChild(el(d, 'h1', 'page-title', 'Page not found'));
    const p = el(d, 'p', 'page-summary', 'There is no page called "' + String(slug) + '". ');
    const a = el(d, 'a', null, 'Go to About');
    a.setAttribute('href', '#/learn/about');
    p.appendChild(a);
    article.appendChild(p);
  } else {
    const header = el(d, 'header', 'page-header');
    const hg = el(d, 'div');
    const h1 = el(d, 'h1', 'page-title page-header__title', page.title);
    h1.setAttribute('id', `${slug}-title`);
    h1.setAttribute('tabindex', '-1'); // router can move focus here on navigation
    article.setAttribute('aria-labelledby', `${slug}-title`);
    hg.appendChild(h1);
    hg.appendChild(el(d, 'p', 'page-summary page-header__subtitle', page.summary));
    header.appendChild(hg);
    article.appendChild(header);
    page.sections.forEach((sec, i) => article.appendChild(renderSection(d, sec, slug, i)));
    if (slug !== 'limitations') {
      const note = el(d, 'p', 'page-limitations-note callout callout--warning', 'Before relying on any number, read ');
      const a = el(d, 'a', null, 'Limitations and responsible interpretation');
      a.setAttribute('href', '#/learn/limitations');
      note.appendChild(a);
      note.appendChild(d.createTextNode('. Research and education only — not a diagnostic tool.'));
      article.appendChild(note);
    }
    article.appendChild(renderSources(d, page.sources, slug));
  }
  if (container) container.replaceChildren(article);
  return article;
}

/** Render the Resources page (all links, grouped by category) into `container`. Returns the <article>. */
export function renderResources(container) {
  const d = docOf(container);
  const article = el(d, 'article', 'page prose resources');
  article.setAttribute('data-page', 'resources');
  const header = el(d, 'header', 'page-header');
  const hg = el(d, 'div');
  const h1 = el(d, 'h1', 'page-title page-header__title', 'Resources');
  h1.setAttribute('id', 'resources-title');
  h1.setAttribute('tabindex', '-1');
  article.setAttribute('aria-labelledby', 'resources-title');
  hg.appendChild(h1);
  header.appendChild(hg);
  article.appendChild(header);
  const count = RESOURCES.reduce((n, c) => n + c.items.length, 0);
  hg.appendChild(el(d, 'p', 'page-summary page-header__subtitle',
    `Every link this project relies on (${count} links): official documentation, datasets, the repository, the original ` +
    'guide, and the 51 publications of the literature review. Links open in a new tab; this app sends no data to them.'));
  RESOURCES.forEach((cat, i) => {
    const id = `resources-${i}-${slugify(cat.category)}`;
    const s = el(d, 'section', 'section');
    s.setAttribute('aria-labelledby', id);
    const h2 = el(d, 'h2', 'section-title', cat.category);
    h2.setAttribute('id', id);
    s.appendChild(h2);
    const ul = el(d, 'ul', 'source-list');
    for (const item of cat.items) {
      const li = el(d, 'li');
      li.appendChild(externalLink(d, item.title, item.url));
      if (item.note) li.appendChild(el(d, 'span', 'source-note', ' — ' + item.note));
      ul.appendChild(li);
    }
    s.appendChild(ul);
    article.appendChild(s);
  });
  if (container) container.replaceChildren(article);
  return article;
}
