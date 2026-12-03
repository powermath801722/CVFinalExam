# Typography and motion
**Sources:** [D] HIG Typography https://developer.apple.com/design/human-interface-guidelines/typography ; [D] HIG Motion
https://developer.apple.com/design/human-interface-guidelines/motion ; [D] HIG Accessibility https://developer.apple.com/design/human-interface-guidelines/accessibility ;
[D] MDN `prefers-reduced-motion` https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion ; [D] MDN `font-variant-numeric`
https://developer.mozilla.org/en-US/docs/Web/CSS/font-variant-numeric ; [D] WCAG 2.2 SC 1.4.4 Resize Text, 1.4.12 Text Spacing, 2.3.1 Three Flashes https://www.w3.org/TR/WCAG22/ .

## Typography ([D] HIG, paraphrased)
* Default/minimum sizes: macOS 13 pt / 10 pt; iOS & iPadOS 17 pt / 11 pt. Avoid Ultralight/Thin/Light weights at small sizes —
  prefer Regular, Medium, Semibold, Bold.
* Convey hierarchy with weight, size and colour; keep hierarchy when people enlarge text; minimise typefaces.
* Support enlarging text to at least 200 % (also WCAG 1.4.4).
* Apple's system families are SF (sans) and New York (serif); SF Mono for code.

## Web type stack ([R])
* `font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;` — gets SF on Apple devices without shipping a font
  (no third-party requests: privacy rule). Monospace: `ui-monospace, "SF Mono", Menlo, Consolas, monospace` for hashes/configs.
* Base 16 px (`1rem`) for body on the web (desktop browsers default to 16 px); scale in `rem` so browser zoom/text size works.
  Scale: 12 (caption, never for essential info) / 14 / 16 / 20 / 24 / 32.
* **Numbers in tables use tabular figures** — `font-variant-numeric: tabular-nums;` — so decimal columns align; right-align numeric
  columns; units in the header ("Area (px²)"), not repeated per cell.
* Line length 60–80 characters for science text; line-height 1.5 for body (meets 1.4.12 headroom).
* Never put essential text in images or canvas pixels (not resizable, not readable by AT).

## Motion ([D] HIG Motion, paraphrased)
* Add motion purposefully; gratuitous animation distracts or causes discomfort.
* **Make motion optional** — never the only carrier of information.
* Feedback animations brief and precise; avoid motion on frequent interactions; let people cancel motion / not wait for it.
* HIG Accessibility: be cautious with fast-moving and blinking animations; honour Reduce Motion (e.g. tighten springs, reduce bounce).

## Motion tokens ([R])
* `--dur-fast: 120ms; --dur-base: 200ms; --ease: cubic-bezier(.2,.8,.2,1);` — transitions on `opacity` and `transform` only.
* Under `prefers-reduced-motion: reduce` set durations to ~0 and disable spinners' rotation in favour of a static icon + text
  progress (the text stage label carries the information anyway).
* Progress bars animate width changes in steps from the worker, not a fake continuous animation (honest progress).
