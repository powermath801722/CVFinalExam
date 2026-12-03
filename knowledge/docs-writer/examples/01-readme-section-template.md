# Example 01 — README section template (copy, then replace every `<…>`)
**Sources:** [D] Google developer documentation style guide https://developers.google.com/style ; knowledge/docs-writer/docs/01–03.

The template below is for one feature section of `README.md`. Each sub-heading is mandatory; delete nothing — write
"None known" rather than dropping *Limitations*. Status must use exactly one word from docs/01 (Implemented / Tested /
Validated (synthetic) / Validated (real data)).

---

## <Feature name, e.g. "Touching-nucleus separation">

**Status:** <Tested> — <one sentence of evidence, e.g. "unit tests in `tests/vision.test.mjs` pass (`node tests/run.mjs`)">.
**Not yet:** <e.g. "validated on real annotated images">.

### What it does
<One or two plain-language sentences for a biologist. Example: "Splits nuclei that touch each other into separate objects
using a distance-transform watershed (Malpica 1997).">

### How to use it
1. <Step in the app, using the exact button/label text from the UI>
2. <Parameter, its default and unit, e.g. "Marker fraction α (default 0.4, range 0.2–0.8, unitless)">
3. <Where the result appears and how to export it>

### What the numbers mean
<Units (pixels² unless calibrated), what is measured per object, which metric if accuracy is shown, and on what data.>

### Limitations
- <Method-specific, e.g. "Over-splits elongated cells; under-splits clusters with weak necks.">
- Analysis is 8-bit; morphology describes shapes, not biology; results are for research/education, not diagnosis.
- <Validation scope, e.g. "Accuracy measured only on synthetic images (see docs/validation-report.md).">

### Evidence and references
- Code: `<path>` · Tests: `<path>` · Report: `<docs/... .md>`
- <Author Year — DOI link, only from docs/19-literature-review.md>

---

### Filled-in example (abridged)

## Touching-nucleus separation
**Status:** Implemented — `js/vision/pipeline.js` (DT-watershed). **Not yet:** tested, validated.
### What it does
Splits nuclei that touch into separate objects with a distance-transform watershed (Malpica 1997 — <https://doi.org/10.1002/(SICI)1097-0320(19970801)28:4%3C289::AID-CYTO3%3E3.0.CO;2-7>).
### Limitations
- Marker fraction α changes the object count (two r = 30 px discs 45 px apart: 1 object at α = 0.6, 2 at α = 0.75 — measured on
  a **synthetic** image, knowledge/opencv-expert/docs/03).
- 8-bit analysis; pixel units unless calibrated; not a diagnostic tool.
