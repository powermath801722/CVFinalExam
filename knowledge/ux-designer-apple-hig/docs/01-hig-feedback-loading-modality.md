# Apple HIG for a long-running scientific workflow: feedback, loading, progress, modality, disclosure
**Sources:** [D] HIG Feedback https://developer.apple.com/design/human-interface-guidelines/feedback ; [D] HIG Loading
https://developer.apple.com/design/human-interface-guidelines/loading ; [D] HIG Progress indicators
https://developer.apple.com/design/human-interface-guidelines/progress-indicators ; [D] HIG Modality
https://developer.apple.com/design/human-interface-guidelines/modality ; [D] HIG Alerts https://developer.apple.com/design/human-interface-guidelines/alerts ;
[D] HIG Disclosure controls https://developer.apple.com/design/human-interface-guidelines/disclosure-controls ; [D] HIG Undo and redo
https://developer.apple.com/design/human-interface-guidelines/undo-and-redo . (Page text read 2026-12-03 via Apple's documentation JSON.)

## What the HIG actually says (paraphrased, [D])
**Feedback.** Match the *significance* of information to *how* it is delivered: passive status for routine state, an interruption
only for e.g. possible data loss. Make feedback accessible by using more than one channel (colour + text + icon). Put status
near the item it describes. Use alerts for critical, ideally actionable information. Warn before *unexpected and irreversible*
data loss, but not when loss is the expected result of the action. Confirm completion only for significant tasks. When a command
cannot run, say so and why.

**Loading.** Show something as soon as possible (placeholders instead of a blank view, which reads as "broken"). Let people do
other things while content loads in the background.

**Progress indicators.** Prefer determinate indicators when the duration is knowable; switch indeterminate → determinate when it
becomes knowable; never switch spinner ↔ bar shape. Keep indicators moving — a stationary indicator reads as a frozen app; if the
process stalls, explain and say what to do. Avoid vague descriptions like "Loading". Keep the indicator in a consistent place.
Let people halt processing when that has no negative side effects (Cancel); if cancelling loses progress, say so and offer to
confirm or resume.

**Modality.** Use modal presentation only with a clear benefit; keep modal tasks short and single-path; always provide an obvious
dismiss; confirm before dismissing if user content would be lost; title the modal with its task; never stack modals.

**Alerts.** Use sparingly; not for purely informational messages; not for common undoable actions; not at app start. Title says
what happened; buttons are 1–2 word verbs describing the result (not "OK" unless purely informational). Destructive *style* is for
a destructive action the person did not deliberately choose; if there is a destructive action include **Cancel**, and do not make
Cancel the default. Esc should cancel.

**Disclosure.** Hide details until relevant: most-used controls at the top, advanced functionality hidden by default, labels that
say what is hidden ("Advanced options").

**Undo.** Let people predict and see what undo does; allow multiple undos; consider batch revert; label the action ("Undo Delete Mask").

## Mapping to MicroScope Research Lab ([R], our recommendations)
* OpenCV.js init (~seconds, one-off): show the shell UI immediately with an inline status "Preparing image engine…"; the Library
  module is usable before the engine is ready — only actions that need the worker are disabled *with a reason* (tooltip + text).
* Pipeline runs: the worker reports stage `k/n` → determinate bar with the stage name ("Segmenting — Otsu threshold, 3 of 6").
  The watchdog's stall detection maps to the HIG "process stalls" case: replace motion with a message + **Cancel and restart engine**.
* Cancel = terminate+respawn the worker: no side effect on stored originals, so Cancel needs no confirmation; it does discard the
  in-progress result — say so in the status line after cancelling.
* Parameter panels: progressive disclosure. Default view = method + 1–2 key parameters; "Advanced parameters" disclosure holds
  kernel sizes, CLAHE clip, watershed thresholds. The *effective* full config is always shown in the provenance view.
* Destructive actions: deleting one analysis is common → undoable (soft delete + "Undo Delete Analysis" toast-like inline status,
  not an alert). Resetting the whole database is rare and irreversible → modal confirmation with export offered first
  (see `examples/03-destructive-reset-confirmation.html`).
* Science honesty is feedback too: every results view carries passive, non-dismissable limitation text (pixel units unless
  calibrated, 8-bit, morphology ≠ biology) near the numbers it qualifies.
