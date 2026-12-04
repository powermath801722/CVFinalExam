# Review: Edge Lab, compute panel, offline/update UI (Wren, UX and accessibility)

Reviewer: Wren (ux-designer-apple-hig). Author: Juno. Matrix review for audit item N7 (`docs/final-audit.md`).
Scope: `js/ui/view-edges.js` (#/edges, #/edges/:id), `js/ui/compute-panel.js`, `js/ui/offline.js`, Archive "Offline readiness" (`js/ui/view-archive.js`).
Criteria: `docs/ux-flows.md` principles, `docs/notes/masterclass-slides.md` slides 7 and 9 to 10, WCAG 2.2 AA [D], Apple HIG feedback/modality [D].
Evidence labels: [D] official doc, [R] engineering recommendation, [U] not verified. All numbers below come from my own Playwright runs (below). No app files were edited, nothing committed.

## Verdict: APPROVED WITH 2 BLOCKING FIXES

The Edge Lab loop (choose, five steps, move thresholds, save, reopen, compare, delete, offline) works by keyboard alone, reflows at 320 px and at 200 % zoom, has no motion to reduce, and passes contrast. Two defects are state-honesty or dead-end problems and should be fixed before the final submission. Nine smaller items are NON-BLOCKING.

## How I verified

Environment: Chromium (pre-installed Playwright), `node tools/serve.mjs --port 0`, synthetic sample project, scripts in `/tmp/claude-0/s/128380596128/scratchpad/wren-rework/` (`a1.mjs` interaction and live regions, `a2.mjs` fatal error, `a3.mjs` offline pill, update banner and Archive on a scratch copy of the site so the app's `sw.js` was not touched, `a4.mjs` reflow, motion, contrast).
* Contrast gate: `node tools/contrast-check.mjs` gave `243/243 checks pass`.
* In-browser text contrast scan of every visible text node in `#view` on the lab page (computed colours, composited backgrounds), light and dark: 0 failures. Limits: it does not test pseudo-element glyphs, borders or canvases.
* Reflow: 320x640 and 640 px CSS width (200 % of 1280): `scrollWidth == clientWidth`, no overflowing element; compare view at 320 also clean.
* Reduced motion (`prefers-reduced-motion: reduce`): no running animation or transition found in `#view`, `scroll-behavior: auto`. Default motion: also none in `#view` after load.
* Screen readers were NOT used [U]. Live-region behaviour was measured with a MutationObserver on every `role=status|alert` and `aria-live` node, which shows what is written, not how NVDA/VoiceOver speak it.
* The worker fatal was simulated by wrapping `Worker.postMessage` to answer an `edges` job with `{type:'error', fatal:true}`; the real VisionClient fatal path (terminate, respawn) ran. A genuine Wasm abort was not produced [U].

## What passes (keep)

* Keyboard: nav item, Quick-pick, sliders (arrows, Home, PageUp), presets, Save (Space), checkboxes (Space), Compare (Enter), Open, Delete all work with no mouse. Tab order is logical (header actions, pipeline, controls, saved list). The `h1` is focused after navigation and the title becomes "Edge Lab - name".
* Sliders have visible labels, an `<output>`, `aria-describedby` hints, and a 24 px high hit area (SC 2.5.8). The "Low above high" warning is plain text, not colour.
* Delete confirm is a native modal dialog: initial focus on Cancel, Tab stays inside, Esc cancels and returns focus to the Delete button, the text says what is and is not removed (SC 3.3.4 style prevention).
* Compare moves focus to its heading, announces "Comparison ready.", and has a plain-language delta that separates settings from image content. Canvases have accessible names. No selection gives "Select exactly two experiments first." (announced).
* Empty states: no images gives "No images yet" with Projects link and "Open sample project"; no experiments gives "No saved experiments yet. Run the five steps, then press Save experiment." Both have a next step.
* Error state, worker fatal during edges: the failed step is marked, `data-run=error`, `role=alert` message says "Your stored data is unchanged", a "Run again" button is present and works, focus stays on the slider (not stolen).
* Offline pill: `role=status`, text plus icon (not colour only), not focusable, announces once on offline and once on online, hides again when back online. Archive "Offline readiness": section labelled by its h2, verdict in a status callout, key-file table with caption and column/row headers, "Check again" button. It is honest about unsupported or not-yet-controlled states.
* Compute panel: layers explained in text (JS control, Wasm compute, IndexedDB storage), unmeasured values read "n/a", "measured on this device" badge, connector arrows are `aria-hidden`. Matches slides 4 and 5.
* Slide 7: five named steps in order with per-step ms, detail-to-noise scale with text ends (not colour only), "Delete every Mat" is code-side, out of UX scope. Slides 9 and 10 loop is complete in the UI.

## BLOCKING

### B1. Global status pill stays "Error" after a successful recovery; the pill popover offers no way to continue
Steps (`a2.mjs`): open any image in Edge Lab, force a fatal edge job, wait 4 s (pill shows Error), press Run again (Enter on the button) and let it finish. The page says "Done: 1.33 % ..." but `#status-pill` still reads `Error` (`data-state=error`), also 4 s later and after the successful run. The popover (Enter on the pill) offers only "Copy error details", "Dismiss", "Close": no Retry or Restart, although the page has Run again.
Why blocking: two surfaces contradict each other, and a user who trusts the pill will think results are untrustworthy or the engine is still broken (ux-flows principle: every state has an honest next step; HIG feedback [D]: status must match reality).
Fix (owner Juno): (a) in `view-edges.js` `show()` call the status controller's `clearError()` when a job completes after an error from this view, or have `StatusController.onClientState('ready')` clear a fatal error that was already recovered; (b) pass `{ retry: () => run() }` so the popover shows "Retry"; (c) add the next step to the in-page text, for example "... are unchanged. Press Run again to retry." Re-test: pill returns to Ready after the successful re-run.

### B2. Update banner "Later" removes the only Reload control; Archive then points to a banner that no longer exists; focus is lost
Steps (`a3.mjs`): with a waiting service worker, Tab to the banner Reload/Later, press Enter on Later. The banner is removed, focus drops to `BODY`, and Archive > Offline readiness still says "An update is waiting. Use Reload in the banner to switch to it." There is no Reload button anywhere else.
Why blocking: a dead-end instruction (ux-accessibility skill "common mistakes: dead-end states") plus lost focus (SC 2.4.3 [D]).
Fix (owner Juno): in `view-archive.js` render a "Reload to update" button when `r.waiting` (call `ctx.offline.applyUpdate()`), and change the sentence to "Use Reload below". In `offline.js` `hideBanner()`: return focus to the element focused before the banner (or `#main`) when the banner held focus.

## NON-BLOCKING (fix if time allows; all owner Juno)

N1. Live announcements are chatty. Measured on one slider press that triggers one re-run: four live-region writes: `edge-state` "Computing the five steps...", `edge-state` "Done: ...", `edge-plateau` (full sentence), and `#app-status` "Edges computed: x %". Presets add a fifth ("Preset Noisy microscopy..."). Eight quick ArrowRights coalesce to one run (good), but each pause makes four more. Fix [R]: remove `role="status"` from `edge-state` and `edge-plateau` (keep `data-run` for tests), and keep only `st.announce`. Fold the plateau result into that single message only when it changes meaning (for example when it flips to "may be the plateau"). Do not announce "Computing" at all for runs under about 1 s.

N2. Focus is lost after confirming Delete: after the list reloads, focus is on `BODY`. Fix: move focus to the next row's Open button, else to the "Saved experiments" heading (add `tabindex="-1"`).

N3. Compare stays visible with stale content after the selection changes (untick one box and the old A/B pair still shows) and has no close control. Fix: hide it on selection change (as delete already does) or add a "Close comparison" button that returns focus to Compare.

N4. Save feedback: (a) the reason Save is unavailable lives only in `title`, which touch and keyboard users cannot read; `saveWhy` (the `aria-describedby` target) is empty until a click, so the description is silent. Put `saveReason()` into `saveWhy` in `updateSaveGate()`. (b) `saveWhy` keeps old text, for example "Saved experiment b0b008fe..." after that experiment was deleted. Clear it on delete, open and slider change. (c) During compute the button is `aria-disabled=true` but still saves after waiting; say "Computing, then saving" instead.

N5. Pressing Save twice with unchanged settings stores two identical experiments with the same success message (confirmed: list went 1 to 2 with identical low/high/blur). Fix: disable or say "Same settings as saved experiment 33167201" and ask before duplicating.

N6. Narrow screens and 200 % zoom (single-column order, verified at 320 and 640 px): the sliders sit below the pipeline, result, plateau text and callout, roughly 1000 px under the result. Moving a slider hides the image it changes, so the detail-to-noise feedback loop (slide 7) is lost on a phone or zoomed window. Fix [R]: on narrow widths put Thresholds directly under the result figure and move the "Edges are clues" callout below them; or make the result `position: sticky` in a small viewport.

N7. Update banner placement: it is appended to the end of `body`, so keyboard users need 18 Tab presses from the h1 to reach Reload. Also Reload discards unsaved slider settings on the Edge Lab page without a warning. Fix: banner text "Update available. Reload applies it; unsaved settings on this page are lost." and place it right after the skip link in DOM order (keep it visually fixed at the bottom).

N8. Plateau hint overreaches on tiny steps: 150 to 151 gives "(0 % change). The fall has flattened: this may be the plateau", and earlier "(-0 % change)". One-step slider moves are noise-level. Fix [R]: only evaluate when high changed by at least about 10 % or 10 units, show "0 %" not "-0 %", otherwise say "Change is too small to judge."

N9. `Home` or `PageDown` on High jumps it to 0 and shows "Low is above high" at once, which reads as an error while it is an expected consequence. Fix: raise the minimum of High to the current Low, or phrase the hint as information, not a warning.

## Observed but not a defect, or not tested

* `OpenCV.js functions this app uses` first showed `0 of 0` in a full-page screenshot taken right after load and `43 of 43` later; I could not reproduce a persistent 0 of 0. Worth a check that it never shows "0 of 0 verified" before the list loads.
* Not tested: real screen-reader speech [U], Windows forced-colours [U] (CSS exists at `css/app.css` forced-colors block, not rendered by me), first visit before the service worker controls the page (Archive text for that state was read in code, not run), a true Wasm abort.
* Hidden file input (1x1) is `aria-hidden` and `tabindex=-1`, correct; no 24 px target failures otherwise at 320.

## Re-review

I will re-run `a1.mjs`, `a2.mjs`, `a3.mjs` after Juno's fixes; B1 and B2 pass when the pill returns to Ready after recovery and when Archive offers a working Reload button with focus kept.
