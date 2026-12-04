# Citing sources in README, in-app pages and reports
**Sources:** [D] docs/19-literature-review.md (52 entries verified against Crossref/publisher pages) ; [D] docs/19b-citation-verification-log.md ;
[D] Crossref DOI resolution https://www.crossref.org/documentation/ ; CLAUDE.md "Citation requirements".

## The one rule
**Cite only entries that exist in docs/19-literature-review.md** (or knowledge/SOURCES.md once Kestrel creates it). If a claim
needs a paper that is not there, do **not** write the citation from memory: ask Atlas to route a verification request (Verity/
Kestrel), who resolves the DOI, adds the entry to docs/19 and logs it in docs/19b. Until then, label the claim [U].

## Format
* Short form in running text: *Author Year* + DOI link, e.g. "Otsu (1979) — <https://doi.org/10.1109/TSMC.1979.4310076>".
* In tables: `[E] Caicedo 2019` with the DOI in the page's **Sources** line.
* Official documentation: `[D]` + page title + URL (e.g. `[D] MDN CSP script-src`).
* Our own measurements: `[measured]` + file/command + date. Synthetic: always the word **synthetic**.
* Use the docs/19 bracket number (`[16]`) only inside docs/ where the bibliography is one click away; the README and in-app pages
  use author–year because numbers are meaningless outside docs/19.

## Evidence labels (from the roster)
| Label | Use for | Example |
|---|---|---|
| [E] | Peer-reviewed or established consensus | "Cell-level n inflates significance (Lazic 2010)" |
| [D] | Official documentation | "`cv.watershed` marks boundaries with −1 (OpenCV docs)" |
| [R] | Our engineering recommendation | "Export after each session" |
| [H] | Hypothesis we have not tested | "JPEG compression biases perimeter" |
| [U] | Uncertain / unsupported | "ORT Web needs no extra CSP" |

## Frequently needed entries (all in docs/19)
Otsu 1979 (threshold) · Vincent & Soille 1991, Malpica 1997 (watershed) · Meijering 2012 (no universal segmenter) ·
Caicedo 2019 Nat Methods (DSB 2018) · Stringer 2021 (Cellpose) · Schmidt 2018 (StarDist) · Maier-Hein 2024 (metrics) ·
Lazic 2010, Lord 2020, Cumming 2007 (statistics) · Cromey 2010 (image ethics) · Wilkinson 2016 (FAIR) · Haas 2017, Jangda 2019 (Wasm).

## Red flags a reviewer should reject
A DOI not in docs/19; a number with no source or command; "validated" without a validation report; a paper's accuracy figure
presented as this app's accuracy; synthetic results without the word synthetic.

## Edge detection references (verified 2026-12-04)
* Canny 1986 [E] (docs/19 #51, verified in Crossref and IEEE Xplore): Canny J. A computational approach to edge detection. IEEE Trans Pattern Anal Mach Intell. 1986;PAMI-8(6):679–698. — <https://doi.org/10.1109/TPAMI.1986.4767851>
* OpenCV Canny tutorial [D] (docs/19b D12): "OpenCV: Canny Edge Detector" — <https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html>
