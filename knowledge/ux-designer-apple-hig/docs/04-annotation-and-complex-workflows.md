# Scientific annotation interfaces and complex-workflow design
**Sources:** [E] Bankhead P et al. QuPath: open source software for digital pathology image analysis. Sci Rep 2017;7:16878
https://doi.org/10.1038/s41598-017-17204-5 ; [E] Schindelin J et al. Fiji: an open-source platform for biological-image analysis.
Nat Methods 2012;9:676–682 https://doi.org/10.1038/nmeth.2019 ; [E] Carpenter AE et al. CellProfiler. Genome Biol 2006;7:R100
https://doi.org/10.1186/gb-2006-7-10-r100 ; [D] HIG Charting data https://developer.apple.com/design/human-interface-guidelines/charting-data ;
[D] HIG Undo and redo https://developer.apple.com/design/human-interface-guidelines/undo-and-redo ; [D] WCAG 2.2 SC 2.5.7 Dragging
Movements https://www.w3.org/TR/WCAG22/#dragging-movements .

## What established tools show ([E] for the tools' existence/design; lessons are [R])
* QuPath, Fiji and CellProfiler all separate **objects/annotations** (editable, inspectable, exportable) from **pixels** (immutable
  original). Lesson: annotations and masks are layers over an untouched original; the original is never edited in place.
* CellProfiler expresses analysis as an ordered **pipeline of modules** with parameters saved in a file. Lesson: show our pipeline as
  an ordered, inspectable list of stages with their parameters — the same list is the provenance record.
* QuPath links each detected object to a measurement table row. Lesson: **bidirectional linking** — selecting a row highlights the
  object outline; selecting an object scrolls to and focuses its row (focus, not just colour, so it is keyboard/AT visible).

## Annotation canvas design rules [R]
* Modes are explicit and visible (Select / Draw polygon / Brush / Erase / Pan), shown as a toolbar with `aria-pressed`, and the
  current mode is also written in the status bar. The mouse cursor alone is not an indicator.
* Everything possible with a mouse drag has a non-drag path (WCAG 2.5.7): polygon by successive clicks or Enter-to-add-vertex at a
  keyboard cursor; move object by arrow keys; resize brush by `[`/`]` or a numeric field.
* Overlay legibility: outlines (not fills) by default, 1–2 px device-independent, high-contrast against the image; toggle overlay
  visibility (`O`) and opacity; never encode class *only* by hue (add label IDs / dash patterns).
* Undo/redo covers every annotation edit with a visible history ("Undo Merge objects 14+15").
* Zoom/pan must not change measurements; display the zoom level and a scale bar only when calibrated.
* Large images: draw overlays from label buffers in tiles; keep the main thread free (worker computes, main thread composites).

## Complex-workflow design [R]
* **Information architecture:** 8 modules (Library, Workspace, Compare, Morphometry, QC, Quant, Validation, Archive) as top-level
  navigation in a persistent sidebar; each module's URL is addressable (hash route) so state survives reload.
* **Linear default, non-linear allowed:** show a step indicator Import → Preprocess → Segment → Separate → Measure → Review, but
  allow jumping back; downstream steps show "Out of date — re-run" rather than silently stale numbers.
* **Defaults that are scientifically safe** (e.g. Otsu + fill holes) with an explanation link; advanced parameters behind disclosure.
* **Batch work**: queue with per-item state (queued / running / done / failed) and a single summary; failures don't stop the batch.
* **Charts** (HIG Charting data): describe the chart in text, label axes with units, avoid decorative chart types, make data
  available as a table.
* **Honesty affordances:** every number exports with its config hash and units; limitation notes are part of the UI, not a modal.
