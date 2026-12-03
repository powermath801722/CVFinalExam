# Keyboard navigation and error prevention
**Sources:** [D] WAI-ARIA Authoring Practices — Developing a Keyboard Interface https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/ ;
[D] APG Dialog (Modal) pattern https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ ; [D] APG Alert and Message Dialogs pattern
https://www.w3.org/WAI/ARIA/apg/patterns/alertdialog/ ; [D] WCAG 2.2 https://www.w3.org/TR/WCAG22/ (2.1.1, 2.1.2, 2.1.4, 2.4.3, 2.4.7, 3.3.4) ;
[D] HIG Keyboards https://developer.apple.com/design/human-interface-guidelines/keyboards ; [D] MDN `<dialog>` https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog .

## Keyboard model ([D] APG, applied [R])
* **Tab/Shift+Tab move between components; arrow keys move within a component** (toolbar, tab list, listbox, grid). Implement
  with *roving tabindex* (one item `tabindex="0"`, others `-1`) or `aria-activedescendant`.
* Keep focus visible at all times; never `outline: none` without a replacement `:focus-visible` style.
* Esc closes the topmost transient surface (popover → dialog → edit mode), one level per press.
* Don't override browser/AT shortcuts (Ctrl/Cmd+L, Ctrl/Cmd+F, Tab, screen-reader modifier combos). HIG also says: don't redefine
  system shortcuts; use standard ones (Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z redo).
* WCAG 2.1.4: single-character shortcuts (e.g. `B` brush) must be off-able/remappable **or** active only while the component has
  focus. We choose "only while the canvas has focus" and list them in a visible shortcut sheet (`?`).
* Modal dialog (APG): on open, focus moves inside (first field or least-destructive action); Tab is trapped inside; Esc closes;
  on close, focus returns to the invoking control. Native `<dialog>` with `showModal()` gives inertness of the page and Esc for free.

## Error prevention ladder ([R], informed by HIG Feedback/Alerts and WCAG 3.3.x)
1. **Make the error impossible**: constrain inputs (`<input type=number min max step>`; odd kernel sizes via a select of 3,5,7…).
2. **Validate inline, on change, in text** next to the field (3.3.1) with a suggested fix (3.3.3). Don't disable "Run" silently —
   keep it enabled and explain, or disable *and* show why.
3. **Make it reversible**: soft delete + undo for per-item deletions (HIG: no alert for common undoable actions).
4. **Confirm** only rare, irreversible, high-impact actions (DB reset, deleting a project with N analyses). Name the consequence
   with numbers ("Deletes 12 images, 31 analyses"), offer **Export first**, require deliberate input (typed `RESET`), Cancel is
   the default focus, destructive button labelled with the verb ("Delete Everything"), never "OK".
5. **Recover**: after a crash/terminated worker, restore the last saved parameters and say what was lost.

## Scientific-specific errors to prevent [R]
* Measuring in pixels while the UI implies microns → unit always printed next to the value; calibration banner when uncalibrated.
* Comparing groups with n = 1 experimental unit → statistics view blocks the test and explains pseudoreplication (owner: Quinn).
* Re-running with changed parameters overwriting an old result → results are immutable; re-runs create a new version.

## Measured gotcha (from running `examples/03-check-in-chromium.mjs`, Chromium via Playwright, 2026-12-03)
* `<dialog>`'s `close` event fires asynchronously after `close()`/Esc. Code that updates status text must live in the `close`
  handler, and tests must wait for it. Native `showModal()` restored focus to the opener by itself in this run.
