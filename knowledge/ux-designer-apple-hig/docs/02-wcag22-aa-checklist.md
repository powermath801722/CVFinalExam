# WCAG 2.2 Level AA — the criteria that matter for this app
**Sources:** [D] W3C Recommendation, WCAG 2.2 https://www.w3.org/TR/WCAG22/ ; [D] What's new in WCAG 2.2
https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ ; [D] Understanding SC 1.4.3 https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html ;
[D] Understanding SC 4.1.3 https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html ; [D] HIG Accessibility
https://developer.apple.com/design/human-interface-guidelines/accessibility .

Conformance level AA = all Level A + AA success criteria. 4.1.1 Parsing is obsolete/removed in 2.2. New in 2.2 (marked ★).

| SC | Level | Requirement (short) | How it applies here [R] |
|---|---|---|---|
| 1.1.1 Non-text Content | A | Text alternative for non-text content | Image thumbnails: `alt` = filename + modality; charts: `<title>`/`<desc>` + a data table alternative |
| 1.3.1 Info and Relationships | A | Structure is programmatic | Real `<table>` for per-object measurements, `<th scope>`, `<label for>` on every parameter |
| 1.4.1 Use of Color | A | Colour is not the only means | Overlay classes also differ by outline style / label number; status uses icon + text |
| 1.4.3 Contrast (Minimum) | AA | Text ≥ 4.5:1; large text (≥18pt, or ≥14pt bold) ≥ 3:1 | Checked by Sable's contrast script for both themes |
| 1.4.10 Reflow | AA | No 2-D scrolling at 320 CSS px width (except content that needs it, e.g. images, data tables) | Image canvas may pan; panels stack |
| 1.4.11 Non-text Contrast | AA | UI component boundaries, focus indicators, meaningful graphics ≥ 3:1 | Input borders, chart bars, mask outlines vs image |
| 1.4.12 Text Spacing | AA | No loss when user increases line/letter/word spacing | No fixed-height text boxes |
| 1.4.13 Content on Hover or Focus | AA | Tooltips dismissable (Esc), hoverable, persistent | Parameter help popovers |
| 2.1.1 Keyboard | A | All functionality via keyboard | Including canvas annotation (example 02) |
| 2.1.2 No Keyboard Trap | A | Focus can always leave | Canvas: Tab leaves; Esc exits edit mode |
| 2.1.4 Character Key Shortcuts | A | Single-key shortcuts can be turned off/remapped, or work only on focus | Canvas shortcuts active only while canvas focused |
| 2.2.1 Timing Adjustable | A | No unannounced time limits | Never auto-dismiss errors |
| 2.4.3 Focus Order | A | Logical order | DOM order = visual order |
| 2.4.7 Focus Visible | AA | Visible focus indicator | `:focus-visible` ring ≥ 3:1 against neighbours |
| 2.4.11 Focus Not Obscured (Minimum) ★ | AA | Focused item not entirely hidden by author content | Sticky glass toolbars must not cover focused rows → `scroll-padding` |
| 2.5.7 Dragging Movements ★ | AA | Dragging has a single-pointer alternative | Polygon drawing by clicks; ROI move by arrow keys / numeric fields |
| 2.5.8 Target Size (Minimum) ★ | AA | Targets ≥ 24×24 CSS px or sufficient spacing | Toolbar icons 28–32 px (HIG macOS min. 20×20 pt, default 28×28 pt) |
| 3.2.6 Consistent Help ★ | A | Help in the same relative place | "Science notes" link always in header |
| 3.3.1 Error Identification | A | Errors identified in text | "Kernel size must be odd (you entered 4)" |
| 3.3.3 Error Suggestion | AA | Suggest a correction when known | Offer "Use 5" button |
| 3.3.4 Error Prevention (Legal, Financial, Data) | AA | Reversible, checked or confirmed submissions *for legal/financial/test data or user-controllable data deletion* | DB reset & analysis delete are reversible or confirmed |
| 3.3.7 Redundant Entry ★ | A | Don't make users re-enter info in the same process | Pre-fill calibration/metadata from previous image in a batch |
| 3.3.8 Accessible Authentication (Minimum) ★ | AA | No cognitive tests for login | N/A (no accounts) — record as not applicable |
| 4.1.2 Name, Role, Value | A | Custom controls expose name/role/state | `aria-pressed` on tool buttons, `aria-expanded` on disclosures |
| 4.1.3 Status Messages | AA | Status announced without focus move | One `role="status"` live region for pipeline progress; `role="alert"` only for errors |

## Live-region rules [D]/[R]
* `role="status"` = polite; `role="alert"` = assertive. Keep the region in the DOM from page load and change its text; regions
  inserted together with their text are often not announced.
* Throttle progress announcements (e.g. stage changes only, not every percent) — a live region updated 60×/s is unusable.
* HIG and WCAG agree that contrast must hold in **both** light and dark appearance and with Increase Contrast.

## HIG numbers worth remembering ([D] HIG Accessibility)
* Text contrast table: up to 17 pt → 4.5:1; 18 pt or bold → 3:1 (same thresholds as WCAG 1.4.3).
* Minimum control size macOS 20×20 pt (default 28×28 pt); iOS 44×44 pt default, 28×28 pt minimum.
* Text should be enlargeable to at least 200 %. Minimise time-boxed elements; prefer explicit dismissal.
