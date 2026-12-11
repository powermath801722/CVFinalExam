# MicroScope Research Lab: presentation transcript

Jacob Ignatius Lain · CAI 2840 Introduction to Computer Vision · presented December 12, 2026

Full talk: about 10:45 for slides 1–16 at 140 words per minute, then questions on the references slide. The same text is in each slide's speaker notes (generated from `docs/presentation/script.json` by `build-deck.js`).

**7-minute version:** present slides 1, 2, 3, 4, 5, 7, 8, 15, 16 (about 6:08), and skip the others; they stay in the deck for questions. Use the remaining time for a short live demo after slide 8: load a sample, run Analyze, show the overlay and the How it works page.

**Delivery notes:** pause after each headline number; point at the chart or image you are describing; say "synthetic" every time you quote a score.

## Slide 1: MicroScope Research Lab  (~0:33)

Good morning. My name is Jacob Ignatius Lain, and this is MicroScope Research Lab: a quantitative cell-imaging workbench that runs entirely inside a web browser. The image on the right is not a mock-up. It is the application's own output on a synthetic field of touching nuclei, with every outline drawn by OpenCV running locally in this tab. I will cover the problem, the method, how well it works, where it fails, and how it was built.

## Slide 2: The question  (~0:55)

Counting stained nuclei is one of the most routine measurements in cell biology, and in teaching laboratories and small groups it is still largely done by hand. That is slow, it varies between operators, and it leaves no record of how each object was decided. Deep-learning segmenters generalise well, but they need a model download and a runtime, and their individual decisions are hard to inspect. So my question was narrower and, I think, more testable: can a zero-install, zero-upload browser application deliver nucleus counts whose accuracy, failure modes and provenance are all measured? Three constraints followed. Local: pixels never leave the device. Measured: every number in this talk comes from a script in the repository. Honest: morphology is not biology, and the application refuses statistics it cannot justify.

## Slide 3: Contributions  (~0:42)

The work makes four contributions. First, a classical pipeline (top-hat background correction, Otsu thresholding and a distance-transform watershed) running in WebAssembly inside a Web Worker, and working offline. Second, a validation on 39 synthetic images with exact masks, with every parameter frozen before any test image existed. Third, a quantified failure analysis rather than a single headline score. Fourth, a reproducible archive: hash-verified originals, replicate-aware statistics and byte-identical re-runs. On the right is the design brief from the course masterclass, 'The Browser Is the Computer'. Each of its ten requirements has an automated acceptance check, and all ten pass.

## Slide 4: Architecture  (~0:38)

The architecture follows the masterclass model of muscle, memory and eyes. JavaScript is control: it owns the interface, and the DOM never enters WebAssembly. WebAssembly is compute: OpenCV 4.12 compiled to Wasm, loaded once in a dedicated worker, supervised by a watchdog, with cancellation implemented as terminate-and-restart. IndexedDB is memory: originals with their SHA-256 hashes, masks, analyses and experiments. A service worker caches the whole application after one visit. With the network switched off, the app reopens, OpenCV is served from the cache, and no request reaches the server.

## Slide 5: Segmentation pipeline  (~0:35)

The segmentation pipeline has four stages. Background: a white top-hat with an octagonal structuring element removes uneven illumination. Threshold: Otsu's method by default, with Triangle, adaptive and global thresholds available as frozen comparators. Separation: a marker-controlled watershed on the distance transform splits touching nuclei, with markers placed at forty percent of each component's maximum distance. Measurement: area, perimeter, circularity, solidity and axis lengths. Because these are computed on a pixel grid, the grid biases were measured and are stated in the documentation.

## Slide 6: Edge Lab  (~0:42)

The course asked for an explicit pixels-to-edges pipeline, so the Edge Lab runs exactly five OpenCV calls (imread, cvtColor, GaussianBlur, Canny and imshow) and shows each intermediate image with its measured time. After more than ten edge jobs and a full analysis, the number of live OpenCV matrices returns to zero, so memory is released deterministically. But edges are clues, not understanding. On forty touching nuclei, Canny closed only sixteen outlines, because touching nuclei often have no dark gap between them. That is why counting does not use Canny, and the Edge Lab shows the user why.

## Slide 7: Validation  (~0:51)

This is the central result. The chart shows object-level F1, with a strict intersection-over-union threshold of 0.5, for seven of the thirteen test conditions. Grey is Otsu with plain connected components; green is the default, Otsu with the watershed. On well-separated nuclei both are perfect. On touching nuclei, connected components fall to 0.41, and the watershed recovers 0.86. Across all 39 images the default reaches an object F1 of 0.985. Two methodological points matter. Pixel Dice would have hidden this difference entirely: on the touching images both methods score 0.987. And all 420 validation runs reproduce byte for byte. The caveat in magenta is the important one: these are synthetic images, and they say nothing yet about real microscopy.

## Slide 8: Failure analysis  (~0:54)

Failures are reported with the same precision as successes. On the left are the two dominant ones. On the touching image, the pipeline found 29 of 40 nuclei: seven pairs merged because their distance-transform cores fused into a single marker. The pixel mask is still accurate, with a Dice of 0.984, so this is purely a counting error, and counts in crowded fields should be read as lower bounds. On the brightfield-like image analysed without inversion, the pipeline outlined background and matched none of the forty nuclei; with inversion it found all forty. Two smaller findings: a pure-blue image loses most of its contrast when converted to grey, which the app now warns about, and the very smallest touching pairs never split at any marker threshold.

## Slide 9: First-time user  (~0:39)

The intended user has never written code, so three features matter. A plain-language How it works page lists the techniques, the function that implements each one, the test-set score and both failure cases with images. On a phone, Take a photo opens the rear camera, so an image goes straight from the bench into a project without being uploaded anywhere. And the Edge Lab makes the classical pipeline visible step by step. The principle throughout is that the count is a first draft, to be checked against the picture, not an answer.

## Slide 10: Performance  (~0:42)

Performance claims were measured, not assumed. Replacing an exact elliptical top-hat with an octagonal one made background removal fourteen times faster, at a mean area change of 0.11 percent. OpenCV is ready in the worker about a third of a second after start-up. While a 2048-pixel image is analysed, the longest frame gap stays at or below 33 milliseconds, so the interface does not freeze. The worst accepted memory peak is 855 mebibytes, under a one-gibibyte ceiling that a pre-flight check enforces. These timings come from one machine, and the app labels them 'measured on this device'.

## Slide 11: Statistics  (~0:38)

Statistics are where image analysis most often overreaches. Cells within one sample are not independent replicates; treating them as such is pseudoreplication. So the quantification view works at the level of biological replicates and draws SuperPlots, in which small dots are cells and large shapes are replicate means. With fewer than two replicates per group, the app refuses inference and shows description only. With two against two, it states that the smallest achievable exact Mann-Whitney p-value is 0.33. When all features are compared, p-values are Holm-adjusted and labelled exploratory.

## Slide 12: Persistence  (~0:41)

IndexedDB is the application's memory. Each experiment record stores a bounded preview of the input, the edge map with its hash, the parameters and the run geometry, indexed by date. With the network off, zero requests reach the server. A review found that every saved experiment duplicated the full original image; it now stores a preview, and exporting three experiments on one image grows the package 1.16-fold instead of about threefold. Persistence is not backup, though: browsers can evict this storage, so projects export to a package that is re-verified hash by hash on import.

## Slide 13: Independent review  (~0:47)

I built the application with sixteen AI agents, each with a defined role, under one orchestrator, and independent review changed the code. Five examples. Typed-array views went stale when the WebAssembly heap grew, so the first large run found zero nuclei instead of 1,467. A text match misread a polarity label and inverted every fluorescence image, giving a Dice of 0.02. A one-gibibyte allocation crashed the tab; a pre-flight check now refuses it. The memory estimate was half the measured peak and was recalibrated. And experiments stored full copies of the image, which led to the preview you just saw. Every acceptance was re-run rather than taken on trust.

## Slide 14: Verification  (~0:28)

The verification rule was simple: never report a pass without output. All nine test groups pass, including 179 unit tests. The 48 acceptance checks, one per requirement, pass against the live Netlify deployment, not only a local server. Thirty-two end-to-end scenarios run twice. There are zero content-security-policy violations and zero third-party requests. And the literature base is 52 verified sources, 49 of them with DOIs.

## Slide 15: Limitations  (~0:30)

Equally important is what these numbers do not show. The validation is synthetic only, with three seeds per condition; performance on real micrographs is untested. Analysis is 8-bit and two-dimensional. Units are pixels unless the user calibrates, a shape descriptor is not a cell state, and this is not a diagnostic tool. And although offline operation is proven on the live site, it has been tested only in Chromium.

## Slide 16: Conclusion  (~0:30)

To conclude: a browser tab can host a credible, auditable first count of stained nuclei, provided the method is simple enough to inspect and the evaluation is honest about its limits. The next steps are clear: validate on a public annotated dataset such as the Broad Bioimage Benchmark Collection, test Firefox and Safari, and support 16-bit input. The application is live at cvfinal-microscope.netlify.app. Thank you. I welcome your questions.

## Slide 17: Sources (1 of 2)  (~0:10)

Leave this slide on screen during questions. Every figure in the deck comes from a file in the repository, and all images are synthetic.

## Slide 18: Sources (2 of 2)  (~0:18)

Second page of sources, including the course material and the software used. If asked about AI use: the deck, paper and code were prepared with Claude Code under my direction, and every number was taken from a result file in the repository.
