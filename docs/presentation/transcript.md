# MicroScope Research Lab: presentation transcript

Jacob Ignatius Lain · CAI 2840 Introduction to Computer Vision · presented December 12, 2026

Full talk: about 12:40 for slides 1–16 at 140 words per minute, then questions on the references slide. The same text is in each slide's speaker notes (generated from `docs/presentation/script.json` by `build-deck.js`).

**7-minute version:** present slides 1, 2, 5, 7, 8, 13, 16 (about 6:36), and skip the others; they stay in the deck for questions. Slide 7 already carries the synthetic-data caveat. Use the remaining time (about 30 seconds) for a live demo after slide 8: load a sample, run Analyze, show the overlay and the How it works page.

**Delivery notes:** pause after each headline number; point at the chart or image you are describing; say "synthetic" every time you quote a score.

## Slide 1: MicroScope Research Lab  (~0:32)

Good morning. My name is Jacob Ignatius Lain, and this is MicroScope Research Lab: validated classical nucleus segmentation in a serverless browser workbench. The image on the right is not a mock-up. It is the application's own output on a synthetic field of touching nuclei, with every outline drawn by OpenCV running locally in this tab. I will cover the problem, the method, how well it works, where it fails, and how I built it.

## Slide 2: The question  (~1:03)

Counting stained nuclei underlies routine estimates of cell density and proliferation, yet in teaching laboratories and small groups it is still often done by hand. Manual counts are slow, they vary between operators, and they leave no record of how each object was decided; by my own estimate, which I have not measured, a careful count of one image takes several minutes. The user I designed for is a student or research assistant with a microscope image, no programming experience, no licence for commercial software, and no permission to send unpublished images to an external server. Deep-learning segmenters generalise well, but they need a model download and a runtime, and their decisions are hard to inspect. So the question is: can a zero-install, zero-upload application deliver counts whose accuracy, failure modes and provenance are all measured rather than assumed? Three constraints follow: local, measured, and honest.

## Slide 3: Contributions  (~0:42)

The work makes four contributions. First, a classical pipeline (top-hat background correction, Otsu thresholding and a distance-transform watershed) running in WebAssembly inside a Web Worker, and working offline. Second, a validation on 39 synthetic images with exact masks, with every parameter frozen before any test image existed. Third, a quantified failure analysis rather than a single headline score. Fourth, a reproducible archive: hash-verified originals, replicate-aware statistics and byte-identical re-runs. On the right is the design brief from the course masterclass, 'The Browser Is the Computer'. Each of its ten requirements has an automated acceptance check, and all ten pass.

## Slide 4: Architecture  (~0:38)

The architecture follows the masterclass model of muscle, memory and eyes. JavaScript is control: it owns the interface, and the DOM never enters WebAssembly. WebAssembly is compute: OpenCV 4.12 compiled to Wasm, loaded once in a dedicated worker, supervised by a watchdog, with cancellation implemented as terminate-and-restart. IndexedDB is memory: originals with their SHA-256 hashes, masks, analyses and experiments. A service worker caches the whole application after one visit. With the network switched off, the app reopens, OpenCV is served from the cache, and no request reaches the server.

## Slide 5: Segmentation pipeline  (~0:53)

The pipeline combines three families of technique from the course. Filtering: a white top-hat with an octagonal structuring element of radius 25 pixels removes uneven illumination; the octagon approximates a disk at one-fourteenth of the cost. A Gaussian blur with sigma of one pixel then suppresses noise. Thresholding and masks: Otsu's method picks the grey level that maximises the between-class variance; the mask is opened, holes are filled, and objects under 20 pixels are removed. Contours, counting and shape: a marker-controlled watershed on the distance transform splits touching nuclei, with markers where the distance exceeds 0.4 of each component's maximum; contours then give perimeter, solidity and axis lengths. Because these are measured on a pixel grid, the grid biases were measured and are stated.

## Slide 6: Edge Lab  (~0:42)

The course asked for an explicit pixels-to-edges pipeline, so the Edge Lab runs exactly five OpenCV calls (imread, cvtColor, GaussianBlur, Canny and imshow) and shows each intermediate image with its measured time. After more than ten edge jobs and a full analysis, the number of live OpenCV matrices returns to zero, so memory is released deterministically. But edges are clues, not understanding. On forty touching nuclei, Canny closed only sixteen outlines, because touching nuclei often have no dark gap between them. That is why counting does not use Canny, and the Edge Lab shows the user why.

## Slide 7: Validation  (~1:07)

This is the central result. The test set is 39 synthetic images from a SIMCEP-style simulator with exact masks: thirteen conditions, three seeds each. Every parameter was frozen on separate tuning seeds before any test image was generated, and inversion of the brightfield-like images was declared in advance. A detection counts as correct when it overlaps one reference nucleus with an intersection-over-union above 0.5, matched one to one. Grey is Otsu with plain connected components; green is the default, Otsu with the watershed. On touching nuclei, connected components fall to 0.41 and the watershed recovers 0.86; across all conditions the watershed raises mean object F1 from 0.931 to 0.985, with an exact count on 33 of 39 images. Pixel Dice would have hidden this: on touching images both methods score 0.987. All 420 validation runs reproduce byte for byte. The caveat in magenta matters most: these are synthetic images, and they say nothing yet about real microscopy.

## Slide 8: Failure analysis  (~1:01)

Two failure modes account for most of the remaining error. On the left, the touching image: the pipeline found 29 of 40 nuclei with seven merges, because the distance-transform cores of two nuclei that meet along a wide boundary fuse into a single marker. The pixel mask is still accurate, with a Dice of 0.984, so the error lies entirely in counting, and counts from crowded fields should be read as lower bounds. Next to it, the brightfield-like image analysed without inversion: the pipeline segmented 33 fragments of background and matched none of the forty nuclei; with inversion it recovers all forty. Because the application cannot infer polarity reliably, it asks the user. Two smaller findings: a pure-blue image loses most of its contrast in grey, which the app now warns about, and the smallest touching pairs never split at any marker threshold.

## Slide 9: First-time user  (~0:39)

The intended user has never written code, so three features matter. A plain-language How it works page lists the techniques, the function that implements each one, the test-set score and both failure cases with images. On a phone, Take a photo opens the rear camera, so an image goes straight from the bench into a project without being uploaded anywhere. And the Edge Lab makes the classical pipeline visible step by step. The principle throughout is that the count is a first draft, to be checked against the picture, not an answer.

## Slide 10: Performance  (~0:42)

Performance claims were measured, not assumed. Replacing an exact elliptical top-hat with an octagonal one made background removal fourteen times faster, at a mean area change of 0.11 percent. OpenCV is ready in the worker about a third of a second after start-up. While a 2048-pixel image is analysed, the longest frame gap stays at or below 33 milliseconds, so the interface does not freeze. The worst accepted memory peak is 855 mebibytes, under a one-gibibyte ceiling that a pre-flight check enforces. These timings come from one machine, and the app labels them 'measured on this device'.

## Slide 11: Statistics  (~0:38)

Statistics are where image analysis most often overreaches. Cells within one sample are not independent replicates; treating them as such is pseudoreplication. So the quantification view works at the level of biological replicates and draws SuperPlots, in which small dots are cells and large shapes are replicate means. With fewer than two replicates per group, the app refuses inference and shows description only. With two against two, it states that the smallest achievable exact Mann-Whitney p-value is 0.33. When all features are compared, p-values are Holm-adjusted and labelled exploratory.

## Slide 12: Persistence  (~0:41)

IndexedDB is the application's memory. Each experiment record stores a bounded preview of the input, the edge map with its hash, the parameters and the run geometry, indexed by date. With the network off, zero requests reach the server. A review found that every saved experiment duplicated the full original image; it now stores a preview, and exporting three experiments on one image grows the package 1.16-fold instead of about threefold. Persistence is not backup, though: browsers can evict this storage, so projects export to a package that is re-verified hash by hash on import.

## Slide 13: How I built it  (~1:24)

I built the application alone; Claude Code wrote most of the code and text under my direction. The course guide's worked example was a document scanner, which I judged too narrow, so I rewrote the guide's prompts for Steps 1 and 4 to 13 around a microscopy workbench and had them executed one step at a time. They asked for research before code, a team of sixteen role-specialised agents where the guide required four, a source for every method, and a second agent's review of every deliverable. Directing the work meant checking it. Early on I found nothing on the main branch, so I required every commit on both branches, and I withheld deployment until a requirement-by-requirement compliance check. The change that mattered most: the finished build met the course masterclass only in part. I refused partial alignment and had it rebuilt, adding offline use, the Edge Lab, the experiments store and the start-up panel. A last check against the rubric added a named user, camera input and the How it works page, and I deployed the site myself. The agents' own reviews also caught real bugs, such as a run that found zero of 1,467 nuclei.

## Slide 14: Verification  (~0:28)

The verification rule was simple: never report a pass without output. All nine test groups pass, including 179 unit tests. The 48 acceptance checks, one per requirement, pass against the live Netlify deployment, not only a local server. Thirty-two end-to-end scenarios run twice. There are zero content-security-policy violations and zero third-party requests. And the literature base is 52 verified sources, 49 of them with DOIs.

## Slide 15: Limitations  (~0:54)

Equally important is what these numbers do not show. Every number comes from synthetic images whose labels sit exactly on the intensity edge, so boundary agreement is probably optimistic, and nothing follows yet for real micrographs; a protocol for real annotated data is documented but has not been run. This is a research and education tool, not a diagnostic device: a count describes an image-processing result, not cell health, and the statistics do not include segmentation uncertainty. Analysis is 8-bit and two-dimensional, in pixels unless calibrated, and defaults tuned on the simulator may be biased toward it. No patient data, faces or personal photographs were used. Images never leave the device, but browsers can evict storage, so users should export their work. All testing was in Chromium.

## Slide 16: Conclusion  (~0:36)

To conclude: a browser tab can host a credible, auditable first count of stained nuclei, provided the method is transparent enough to inspect and its accuracy and failure modes are measured rather than assumed. The next steps are clear: validate on a public annotated dataset such as the Broad Bioimage Benchmark Collection, test Firefox and Safari, and support 16-bit input. Every number in this talk can be regenerated from the repository. The application is live at cvfinal-microscope.netlify.app. Thank you. I welcome your questions.

## Slide 17: Sources (1 of 2)  (~0:10)

Leave this slide on screen during questions. Every figure in the deck comes from a file in the repository, and all images are synthetic.

## Slide 18: Sources (2 of 2)  (~0:18)

Second page of sources, including the course material and the software used. If asked about AI use: the deck, paper and code were prepared with Claude Code under my direction, and every number was taken from a result file in the repository.
