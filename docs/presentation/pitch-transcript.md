# MicroScope Research Lab: 7-minute pitch transcript

Jacob Ignatius Lain · CAI 2840 Introduction to Computer Vision · presented December 12, 2026

Spoken text: about 4:35 at 140 words per minute, including the narration over the 44-second demo video on slide 6, leaving about 2:25 of slack within 7 minutes. Slides: `docs/presentation/MicroScope-Pitch.pdf` (the same text is in the speaker notes of `MicroScope-Pitch.pptx`).

## Slide 1: MicroScope Research Lab  (~0:18)

Good morning. I'm Jacob Ignatius Lain. MicroScope Research Lab counts and measures cell nuclei entirely inside a web browser: no installation, no upload, no server. The image on the right is the app's own output, drawn by OpenCV running in this tab.

## Slide 2: The question  (~0:40)

Counting stained nuclei is routine in cell biology, yet in teaching labs it is still often done by hand: slow, different between operators, and with no record of how each object was decided. My user is a student or research assistant with a microscope image, no programming experience, no licence for commercial software, and no permission to upload unpublished images. Deep-learning tools generalise well but need a model download and are hard to inspect. So my question: can a zero-install, zero-upload app give counts whose accuracy and failure modes are measured rather than assumed?

## Slide 3: The pipeline  (~0:27)

The pipeline uses three families of course techniques, all in OpenCV.js compiled to WebAssembly and running in a Web Worker. Filtering: an octagonal top-hat removes uneven illumination, and a Gaussian blur removes noise. Thresholding and masks: Otsu's method picks the cut-off, and morphology cleans the mask. Contours and counting: a distance-transform watershed splits touching nuclei, and contours give area, perimeter, circularity and solidity.

## Slide 4: Validation  (~0:41)

I tested it on 39 synthetic images with exact masks: thirteen conditions, three seeds each, with every parameter frozen before any test image existed. A detection counts only if it overlaps a true nucleus with an intersection-over-union above 0.5. Grey is plain connected components; green is the watershed. On touching nuclei the watershed lifts object F1 from 0.41 to 0.86, and over the whole set the default reaches 0.985, with exact counts on 33 of 39 images. Pixel Dice would have hidden that difference. And these are synthetic images: they say nothing yet about real microscopy.

## Slide 5: Failure analysis  (~0:27)

Two failures dominate. Touching nuclei that meet along a wide boundary merge: on this image the app found 29 of 40, so counts from crowded fields are lower bounds. And polarity: a brightfield-like image analysed without Invert outlines background and matches none of the forty nuclei; with Invert, it finds all forty. The app cannot infer polarity reliably, so it asks the user.

## Slide 6: Live demo (video)  (~0:38)

Here is the demo, recorded on the live site. I open the sample project and choose the touching image. The app suggests Otsu plus watershed; I run it, in the browser, and it reports 35 objects with a measurement table. The How it works page states the user, the three techniques and the file for each, the score on 39 test images, and the two failure cases. Running the analysis again gives the same 35. On a phone, Take a photo opens the camera, and nothing is uploaded.

## Slide 7: How I built it  (~0:47)

I built it alone, with Claude Code writing most of the code under my direction. I rejected the guide's document scanner as too narrow and rewrote the step prompts around this workbench: research before code, sixteen specialised agents where the guide required four, a source for every method, and a second agent's review of every deliverable. Directing meant checking. I found nothing on the main branch and required every commit on both; I held back deployment until a compliance check; and when the build met the course masterclass only in part, I refused partial alignment and had it rebuilt with offline use, the Edge Lab and an experiments store.

## Slide 8: Limitations  (~0:18)

The limits matter. All validation is synthetic, so boundary agreement is probably optimistic. Analysis is 8-bit and two-dimensional, in pixels unless calibrated. This is a research and education tool, not a diagnostic device. And it has been tested only in Chromium.

## Slide 9: Conclusion  (~0:19)

A browser tab can host a credible, auditable first count of stained nuclei, if the method is transparent and its failures are measured. Next: real annotated data, Firefox and Safari, and 16-bit input. It's live at cvfinal-microscope.netlify.app. Thank you; I'm happy to take questions.

## Slide 10: References  (~0:12)

Leave this slide on screen during questions. All images in the deck are synthetic; AI assistance (Claude Code) is disclosed in the paper and on this slide.
