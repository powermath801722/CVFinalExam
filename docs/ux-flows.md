# UX flows, states and accessibility — MicroScope Research Lab

**Owner:** Wren (ux-designer-apple-hig). **Implements:** Juno (frontend-engineer). **Visuals:** Sable (ui-designer-apple-liquid-glass).
**Reviewers:** Sable, Probe (qa-engineer).
**Status:** specification. No UI code existed when this was written, so nothing in it has been tested in the app yet. The two
knowledge examples it builds on were run (see §15).

**Binding contracts:** `docs/architecture.md` §1–§6 (routes, worker states, db API). If this document and the architecture differ,
the architecture wins. Differences I propose are listed in §16 and need a decision-log entry from Atlas.

**Sources (all opened or verified for this team, listed in `knowledge/SOURCES.md` and `knowledge/ux-designer-apple-hig/docs/`):**
[D] Apple HIG: Feedback, Loading, Progress indicators, Modality, Alerts, Disclosure controls, Undo and redo, Keyboards,
Accessibility, Charting data (https://developer.apple.com/design/human-interface-guidelines/). [D] WCAG 2.2
https://www.w3.org/TR/WCAG22/. [D] WAI-ARIA APG keyboard interface and modal dialog patterns. [E] Lord et al. 2020 (SuperPlots),
Cumming et al. 2007 (error bars), Lazic 2010 (pseudoreplication), as cited in `docs/10`, `docs/11` and `docs/19`.
[E] QuPath (Bankhead 2017), Fiji (Schindelin 2012), CellProfiler (Carpenter 2006) as precedents for the annotation and pipeline
patterns, as cited in `knowledge/ux-designer-apple-hig/docs/04`.

**Evidence labels:** [D] official guideline, [E] peer-reviewed, [R] our design decision, [U] still open (owner named).
Rules without a label are [R].

---

## 0. Design principles (summary)

1. **Show the app right away and explain what is disabled** (HIG Loading [D]). The shell, the Projects list and the Learn pages
   work before OpenCV is ready. Only actions that need the worker are unavailable, and each one says why.
2. **One status surface, always in the same place** (HIG Progress indicators [D]). The global status pill in the header is the
   only place that shows engine and job state. Its text is announced through one persistent live region (WCAG 4.1.3 [D]).
3. **Basic first, Advanced on request** (HIG Disclosure [D]). Basic is a method preset plus 3 sliders. Advanced lists every
   pipeline parameter. The full effective config is always visible in Provenance.
4. **Prevent, then undo, then confirm** (§8). Confirm only for rare, irreversible actions, and always offer export first.
5. **Honest scientific wording** (§9). Units next to every number, "objects" and not "cells", n always stated with what it counts,
   synthetic data always labelled, and the "Not a diagnostic tool" footer on every view.
6. **Everything works with the keyboard and a screen reader** (§12–§13). WCAG 2.2 AA.

---

## 1. Information architecture and navigation

### 1.1 App shell (present on every route)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [Skip to main content]  (visible only on focus)                               │
│ HEADER  MicroScope Research Lab   ·  breadcrumb  ·  [status pill]  [Science notes]│
├──────────────┬────────────────────────────────────────────────────────────────┤
│ SIDEBAR nav  │ BANNER REGION (0–n stacked banners: storage, calibration, DB…)  │
│  Projects    │ MAIN  <main id="main"> <h1 tabindex="-1">View title</h1> …     │
│  Analyze     │                                                                │
│  Compare     │                                                                │
│  Quantify    │                                                                │
│  Validate    │                                                                │
│  ──────────  │                                                                │
│  Archive     │                                                                │
│  Learn       │                                                                │
│  Resources   │                                                                │
├──────────────┴────────────────────────────────────────────────────────────────┤
│ FOOTER  Research and education tool — not a diagnostic tool. · All processing │
│         runs in this browser; nothing is uploaded. · Troubleshooting · v1.0.0 │
└───────────────────────────────────────────────────────────────────────────────┘
```

* Landmarks: `<header>` (banner), `<nav aria-label="Main">`, `<main id="main">`, `<footer>` (contentinfo). Exactly one `<h1>` per
  view. Banners sit inside `<main>` before the `<h1>`, in a `<section aria-label="Notices">`.
* At a viewport of ≤ 760 CSS px, the sidebar collapses into a **Menu** button (`aria-expanded`, `aria-controls="sidebar"`) at
  the start of the header. Esc closes the menu and returns focus to the button. At 320 CSS px nothing scrolls in two directions
  except the image canvas and wide data tables, which scroll inside their own regions (WCAG 1.4.10).
* **Science notes** (header, always in the same place, WCAG 3.2.6 Consistent Help): goes to the Learn page for the current
  context (Analyze → `#/learn/segmentation`, Quantify → `#/learn/statistics`, Validate → `#/learn/validation`,
  otherwise → `#/learn/about`).
* **Breadcrumb** (`<nav aria-label="Breadcrumb">`, the last item has `aria-current="page"`). Example:
  `Projects › Nuclei demo (synthetic) › nuclei_dense_01.png › Analyze`.

### 1.2 Sidebar sections → routes

| Sidebar item | Route it opens | Context rule |
|---|---|---|
| **Projects** | `#/` (dashboard). `#/project/:id` is reached from here. | Always enabled. |
| **Analyze** | `#/analyze/:imageId` | Opens the **current image** (last image opened, kept in memory and in `setSetting('ui.currentImageId')`). With no current image it opens the image picker (see §1.3). |
| **Compare** | `#/compare/:imageId` | Same current-image rule. |
| **Quantify** | `#/quant/:projectId` | Opens the **current project** (the project of the current image, or the last project opened). With no project it opens the project picker. |
| **Validate** | `#/validate/:imageId` | Same current-image rule. |
| **Archive** | `#/archive` | Always enabled. |
| **Learn** | `#/learn/about` | A disclosure in the sidebar lists the 10 slugs (§6.9). |
| **Resources** | `#/resources` | `#/troubleshooting` is linked from the footer, from error states, and from the Resources page. |

* The current item has `aria-current="page"`. Image-scoped items (Analyze, Compare, Validate) show the current image's file name
  as secondary text, e.g. "Analyze — nuclei_dense_01.png", so it is clear which image they will open.
* While a job is running, the sidebar item of the route that owns the job shows a small progress glyph plus the visually hidden
  text "(processing)". Colour is never the only cue.

### 1.3 Picker state (image-scoped or project-scoped route without a valid id)
Applies when `#/analyze/`, `#/compare/`, `#/validate/` or `#/quant/` has a missing or unknown id. **[R], see §16 item 1.**
* `<h1>`: "Choose an image to analyze" (or "…to compare" / "…to validate"; for Quantify: "Choose a project to quantify").
* Body: a list of recent images (thumbnail, name, project, Synthetic badge) as links to the route with that id.
* Empty: "No images yet. Import images into a project, or open the synthetic sample project to try the app."
  Buttons: **Go to Projects**, **Open sample project**.
* Unknown id: "That image is not in this browser's archive. It may have been deleted, or the link came from another browser."
  Button: **Go to Projects**.

### 1.4 Document titles (WCAG 2.4.2)
Format: `{View} — {context} · MicroScope Research Lab`. Examples: `Projects · MicroScope Research Lab`;
`Analyze — nuclei_dense_01.png · MicroScope Research Lab`; `Quantify — Nuclei demo (synthetic) · MicroScope Research Lab`.
While a job runs, prefix the title with the percentage: `(45%) Analyze — …` (shows progress in background tabs).

---

## 2. Global status pill (state machine)

### 2.1 Elements
* **Pill** (header): icon + short label. It is a `<button>` that opens the **Status details popover**
  (`aria-expanded`, `aria-controls="status-details"`). The popover shows the detail message and the next-action buttons.
  Esc closes it and returns focus to the pill. The popover text is not shown on hover only, so it stays persistent and
  dismissable (WCAG 1.4.13).
* **Live regions** (in `index.html` from page load and never re-created; WCAG 4.1.3):
  * `<div id="app-status" role="status" aria-live="polite" aria-atomic="true" class="visually-hidden">` receives the
    **announcement string** for each state.
  * `<div id="app-alert" role="alert" class="visually-hidden">` is used **only** for the Error state.
* **Progress bar** inside the pill and the popover while processing:
  `role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="{pct}" aria-valuetext="{Stage}, stage {k} of {n}, {pct} percent"`.
  It is always determinate once the first `progress` message arrives, and indeterminate before that. Its shape never changes
  between spinner and bar (HIG [D]).

### 2.2 States, exact strings, next actions

Placeholders are in `{braces}`. Strings are final English copy. Use curly quotes around file names as shown.

| State | Pill label (visible) | Icon | Detail message (popover, and the announcement unless noted) | Next actions (buttons in popover / view) | Live | Goes to |
|---|---|---|---|---|---|---|
| **Loading** | `Loading` | spinner | `Opening MicroScope Research Lab…` | none (shell placeholders are visible) | status | Initialising OpenCV, Error |
| **Initialising OpenCV** | `Initialising OpenCV` | spinner | `Preparing the image engine (OpenCV.js). It runs only on this device. You can browse projects and import images meanwhile.` | **Browse projects**; actions that need the engine show "Image engine is still starting." | status | Ready, Error, Recovering |
| **Ready** | `Ready` | check-circle (outline) | `Image engine ready · OpenCV {opencv} · pipeline {pipelineVersion}` | context actions, e.g. **Run analysis** | status (announced only on the transition from Initialising, Cancelled or Recovering, not on every route change) | Processing, Storage warning |
| **Processing** | `Processing — {Stage} {pct}%` | determinate bar | `{Job}: {Stage} (stage {k} of {n}). Images and saved analyses are not affected if you cancel.` Announce on **stage change only** (§2.4). | **Cancel** (no confirmation, §2.5); the user can keep using other views | status (throttled) | Completed, Cancelled, Error, Recovering |
| ↳ *Stalled* (sub-state of Processing) | `Processing — still working` | bar paused + warning icon | `This step is taking longer than expected (no progress for 20 s). It will be stopped automatically after {timeoutS} s.` | **Keep waiting**, **Cancel and restart engine** | status | Processing, Cancelled, Error |
| **Completed** | `Completed` | check-circle (filled) | Analysis: `Analysis complete: {count} objects measured in {secs} s. Units: {unitNote}.` Compare: `Comparison complete: {done} of 10 pipelines finished{, {failed} failed}.` Reproduce: `Reproduced: {identicalText}.` | **Save to archive** (if unsaved), **View objects table** | status | Ready (on the next user action or navigation, never on a timer), Processing, Storage warning |
| **Cancelled** | `Cancelled` | info | `Analysis cancelled. Your images and saved analyses are unchanged; the unfinished result was discarded.` Second line while the worker respawns: `Restarting image engine…`, which then becomes `Image engine ready.` | **Run again**, **Adjust parameters** (focuses the Parameters panel heading) | status | Ready (after respawn), Error |
| **Error** | `Error` | error triangle | One template from §2.3 | Per template, always ≥ 1 action. **Copy error details** is always present. | **alert** | Recovering, Initialising OpenCV, Ready (after an action that does not need recovery, e.g. a decode error) |
| **Storage warning** | `Storage {pct}% full` | warning | `Browser storage for this site is {pct}% full ({usage} of {quota}). Data in this browser can be evicted — export your projects.` | **Export projects** (→ `#/archive#export`), **Review storage** (→ `#/archive#storage`), **Request persistent storage** (hidden if already persisted), **Dismiss for this session** | status | the underlying state (it is an overlay, §2.6) |
| **Recovering** | `Recovering` | spinner | `Restarting the image engine after a problem. Your stored data is safe. The parameters on screen are unchanged: use Run again when the engine is ready.` | **Run again**, **Review parameters** | status | Ready, Error |

`{unitNote}` is `px (not calibrated)` or `µm (calibrated: {umPerPixel} µm/px, source: {calibrationSource})`.
`{identicalText}` is `bit-identical — output hash matches ({hash8})` or `not identical — {nDiff} pixels differ ({pctDiff}%)`.
`{Job}` is `Analyzing “{imageName}”`, `Comparing pipelines on “{imageName}” ({i} of 10: {presetLabel})`, or
`Reproducing analysis #{id}`.

### 2.3 Error templates (Error state). The message names what happened and why, and offers a way out (HIG Alerts [D]; WCAG 3.3.1/3.3.3)

| Code | Trigger | Message | Actions |
|---|---|---|---|
| `init-failed` | `init()` rejects or `initTimeoutMs` (45 s) passes | `The image engine could not start: {message}. Browsing and the archive still work.` | **Retry** (`restart()`), **Open Troubleshooting** |
| `timeout` | watchdog `timeoutMs` (60 s) | `The analysis stopped responding after {timeoutS} s and was stopped. Your stored data is unchanged.` | **Retry at 1024 px** (sets `maxSide: 1024`), **Retry**, **Copy error details** |
| `too-large` | worker pre-flight refusal (before any Wasm call) | `This image is too large to analyse safely (estimated {X} MB). Lower the Resolution (longest side) setting or downscale the image. Your stored data is unchanged.` | **Retry at 1024 px**, **Open Troubleshooting**, **Copy error details** |
| `oom` | a real out-of-memory error from the engine (not a pre-flight refusal), or the heap is above the 768 MB warning (docs/14) | `The image engine ran out of memory while {stage} ({width} × {height} px). Your stored data is unchanged.` | **Retry at 1024 px**, **Restart engine**, **Copy error details** |
| `decode` | the image cannot be decoded | `“{name}” could not be read as an image. Supported: 8-bit PNG and JPEG.` | **Choose another file** |
| `unsupported` | TIFF or 16-bit input | `“{name}” was not imported: {TIFF files are / 16-bit images are / GIF, WebP and BMP files are} not supported in this version. 8-bit PNG or JPEG only — convert it first, then import it again.` | **Learn why** (→ `#/learn/limitations`) |
| `config` | `normalizeConfig` throws | Shown **inline under the field** (not in the pill): `{message from normalizeConfig}` plus a suggestion button when one is known (e.g. **Use 5**) | inline fix |
| `quota` | `QuotaExceededError` | `Could not save: browser storage is full. Export projects and delete old analyses, then save again. The result is still on screen.` | **Export projects**, **Review storage** |
| `db` | other IndexedDB failure | `Could not {save/read/delete} in the browser archive: {message}. Nothing was changed.` | **Retry**, **Open Troubleshooting** |
| `import-integrity` | `importProject` hash mismatch | `Import stopped: {n} original image(s) in “{file}” failed the integrity check (SHA-256 mismatch). Nothing was imported.` | **Choose another file** |
| `worker` | worker `error` / `messageerror` | `The image engine stopped unexpectedly during {stage}. Your stored data is unchanged.` | **Restart engine**, **Copy error details** |

* Errors are **never auto-dismissed** (WCAG 2.2.1). They clear when the user takes one of the actions or starts a new job.
* **Copy error details** copies to the clipboard (and to nothing else): `{code, message, stage, opencv, pipelineVersion, heapMB, imageWH, configHash, time}`.
  Then the detail line says `Error details copied.`

### 2.4 Announcement throttling (WCAG 4.1.3, HIG)
* Write to `#app-status` only when (a) the state changes, (b) the **stage** changes during Processing, or (c) the job finishes.
  Never write once per percent. `aria-valuenow` on the progress bar carries the percentage.
* Write the same string twice → clear the region, then set the text again in the next animation frame, so it is re-announced.
* Do not announce Ready on every route change. Route changes are announced by moving focus to the `<h1>` (§13.3).

### 2.5 Cancel
* Cancel = `VisionClient.cancel()` (terminate and respawn). Nothing stored is lost, so there is **no confirmation dialog**
  (HIG Progress indicators [D]).
* After Cancel: **Run analysis** shows `aria-disabled="true"` with the reason "Image engine is restarting." until the worker is
  `ready` again. Parameters are kept.
* Compare batch: **Cancel** stops the current pipeline and marks the remaining ones "Cancelled". Finished results are kept
  on screen.

### 2.6 Priority and mapping
* The pill shows exactly one state. Priority, highest first: **Error › Recovering › Processing (incl. Stalled) › Cancelled ›
  Completed › Initialising OpenCV › Loading › Storage warning › Ready**.
* Storage warning is an **overlay**. While a higher state is showing, the storage condition appears only as the banner (§3).
  It takes the pill only when the base state is Ready, Completed or Cancelled.
* Mapping from `VisionClient.state`: `idle` → Loading; `loading` → Initialising OpenCV; `ready` → Ready (or Completed / Cancelled
  if one is still pending acknowledgement); `processing` → Processing; `cancelled` → Cancelled; `error` → Error; `recovering` →
  Recovering. **Completed** and **Storage warning** are UI-level states derived from job results and `storageInfo()`.
* Stall: the UI shows Stalled when no `progress` message has arrived for **20 s** [R]. The worker client's watchdog still decides
  the hard timeout (60 s default, architecture §3).

### 2.7 Stage labels (worker `progress.stage` → visible text)
`decode` → "Reading image"; `channel` → "Selecting channel"; `background` → "Correcting background"; `denoise` → "Smoothing";
`clahe` → "Enhancing contrast"; `threshold` → "Thresholding"; `morphology` → "Cleaning mask"; `instance` → "Separating objects";
`measure` → "Measuring objects"; `qc` → "Checking image quality"; `preview` → "Preparing preview"; `done` → "Finishing".
Any unknown key → the key with its first letter capitalised. Verified against `js/vision/pipeline.js` (`PROGRESS` table: decode 2,
channel 5, background 15, denoise 30, clahe 38, threshold 45, morphology 55, instance 65, measure 82, qc 92, preview 97, done 100).
So `pct` is **overall** 0–100. The worker forwards `{stage, pct}` and may send `pct: null`; show the previous percentage in that
case. For the "stage {k} of {n}" text, n = the number of stages enabled by the config (skip `background`, `denoise` and `clahe`
when they are off), and k = the position of the current stage in that list.

---

## 3. Banners (passive, persistent, in the Notices region)

The banners are not modal and do not take focus. Each has an icon and text, so colour is not the only cue. Banners that can be
dismissed have a **Dismiss** button with `aria-label="Dismiss: {banner title}"`.

| Banner | When | Text | Actions |
|---|---|---|---|
| Storage | usage ≥ 80% of quota (docs/16) | `Browser storage is {pct}% full. Data in this browser can be evicted — export your projects.` | Export projects · Request persistent storage · Dismiss for this session |
| Not persisted (Archive and Projects views only) | `persisted === false` after the first save | `Storage mode: best-effort. The browser may clear this data under storage pressure. Export regularly.` | Request persistent storage |
| Uncalibrated (Analyze, Quantify, Compare) | `umPerPixel` is null | `Not calibrated: lengths are in px and areas in px². Add the pixel size in the image metadata to report µm.` | Edit metadata (→ project view, metadata form for that image, focused on "Pixel size") |
| Downsampled (Analyze) | `scale > 1` | `Analysed at {w} × {h} px (downsampled ×{1/scale} from {W} × {H} px). Measurements are reported in original-image px.` | Change resolution (focuses Advanced › Resolution) |
| DB blocked | `openDB` `onBlocked` | `Another tab of MicroScope Research Lab is open with an older archive version. Close the other tabs of the app, then select Retry.` | Retry |
| DB version change | `onVersionChange` | `A newer version of the app was opened in another tab. Reload this tab to continue. Your saved data is safe.` | Reload |
| Mixed configurations (Quantify) | images in the selected groups were analysed with different `configHash` values | `Images in this comparison were analysed with {k} different configurations. Analyst bias risk: use one configuration for all images (docs/11).` | Show which images · Re-analyse all with “{config8}” |

---

## 4. Primary user journeys

Each step is written as **User action → System response (exact text)**. Probe's E2E test should follow J1–J7 in order.

### J1 — First run with synthetic samples
1. Open the app → shell with skeleton cards. Pill: `Loading`, then `Initialising OpenCV`.
2. Projects shows the empty state (§6.1): "No projects yet" with **Open sample project** as the primary button.
3. **Open sample project** → creates the project "Nuclei demo (synthetic)" from `samples/synthetic/MANIFEST.json`. It imports
   each image, then imports each `*_labels.png` as an annotation with `source: 'synthetic-ground-truth'`. Metadata from the
   manifest entry: `modality` ← `params.modality` (`fluorescence` → Fluorescence, `brightfield-like` → Brightfield),
   `polarity` ← `polarity` (`bright-on-dark` / `dark-on-bright`), `notes` ← `Synthetic: condition “{condition}”, seed {seed}, {n_objects} objects`.
   The manifest has **no** group, replicate or batch fields (checked in `samples/MANIFEST.json`), so `group` stays empty and
   `bioReplicate` defaults to the image itself. Quantify then shows its "Assign a group" empty state, which is honest: the
   samples are single images per condition, not replicated experiments. Images with `polarity: 'dark-on-bright'` get the
   Analyze hint `This image has dark objects on a bright background. Turn on Advanced › Invert.` Progress is shown inline: `Importing samples… {i} of {n}`. When done:
   `Sample project created: {n} synthetic images with exact ground-truth masks.` Focus moves to the new project's `<h1>`.
4. When the engine is ready, the pill shows `Ready` and the announcement is `Image engine ready · OpenCV 4.12.0 · pipeline 1.1.0`.

### J2 — Analyze one image
1. In the project, activate a thumbnail → `#/analyze/:imageId`. Focus goes to the `<h1>` “nuclei_dense_01.png”.
2. The Basic panel shows the preset **Otsu + Watershed (recommended default)** and three sliders (§7.1). If the Method Advisor has
   run QC, a suggestion card appears: `Suggestion (confidence: {low/medium}): {preset}. Reasons: {reasons}. This is a starting point, not a validated choice.`
   Button: **Use suggestion**.
3. **Run analysis** (or Mod+Enter) → pill `Processing — Thresholding 45%`, then `Completed`. The result view shows the overlay, the
   count, the objects table and QC.
4. Changing any parameter afterwards → a result header line `Out of date — parameters changed since this result. Run again to update.`
   with **Run again**. Numbers stay on screen and are dimmed with the label "Out of date". They are never silently recomputed.

### J3 — Save and reproduce
1. **Save to archive** → `saveAnalysis`. Inline confirmation: `Saved as analysis #{id} · config {config8} · output {hash8}.`
   On the first save ever, `requestPersistence()` is called and the result is reported: `Persistent storage granted.` or
   `The browser kept storage in best-effort mode. Export regularly.`
2. Saved analyses are immutable. Running again with changed parameters creates a new analysis. **Save to archive** then says
   **Save as new analysis**.
3. **Reproduce** (in Analyze › History or in Archive) → re-runs the saved config on the stored original → Completed message
   `Reproduced: bit-identical — output hash matches (9f8e7d6c).` or `Reproduced: not identical — 37 pixels differ (0.002%). Environment: {browser}, OpenCV {opencv}.`

### J4 — Compare pipelines
1. Sidebar **Compare** → `#/compare/:imageId`. Empty state: `Run all 10 pipelines on this image to compare counts and overlays.`
2. **Run all 10 pipelines** → a queue list with each row's state: `Queued`, `Running {pct}%`, `Done`, `Failed: {reason}`, `Cancelled`.
   A failure does not stop the batch.
3. Result grid and metrics table (§6.4). With a reference mask: Dice, object F1, DSB score, merges, splits and count error per
   pipeline. Caption: `Ranked by object F1 on this one image. One image is not a validation — see Validate and docs/23.`
4. **Open in Analyze** on a card → applies that preset in Analyze, with the "Out of date" state until it is run.

### J5 — Validate against ground truth
1. Sidebar **Validate** → `#/validate/:imageId`. For a sample image, the reference is pre-selected:
   `Reference: Synthetic ground truth (exact by construction)`.
2. Choose **Prediction**: a saved analysis (select) or **Current Analyze result (unsaved)**.
3. Metrics appear (§6.6). **Save validation** → `Validation saved for analysis #{id}.`
4. Optional: correct or draw a reference with the annotation canvas (§11). **Save annotation** stores a new annotation and never
   overwrites the existing one.

### J6 — Quantify groups
1. Sidebar **Quantify** → `#/quant/:projectId`.
2. Step 1 **Feature**: select (e.g. "Area (px²)"). Step 2 **Groups**: Group A / Group B selects, filled from metadata `group`.
3. The replicate table and SuperPlot appear. The summary line, for example: `Control: n = 3 biological replicates (2,714 objects)`.
4. The confounding checklist (5 items, docs/11) is shown above **Compare groups**. Unchecked items are not blocking but are
   copied into the report as "Not confirmed".
5. **Compare groups** → results in the order effect size, CI, then tests (§6.5). If a group has fewer than 2 biological replicates
   the button is `aria-disabled` with the reason (§6.5).

### J7 — Export
1. Project view or Archive → **Export project…** → dialog `Export “{project}”` with the privacy note (§8.4) → **Export** downloads
   `{project-slug}-{yyyy-mm-dd}.msrl.json`. Inline confirmation: `Exported {n} images, {m} analyses ({size}). Keep this file — browser storage can be cleared.`
2. Tables: **Export CSV** on the objects table and on the Quantify replicate table. CSV column headers include units.

---

## 5. Common view states (every route)

| View state | Rule |
|---|---|
| Loading data | Skeleton placeholders with the same shape as the content (HIG Loading [D]). `aria-busy="true"` on the region. No blank screens. If loading takes longer than 1 s, show the text `Loading {thing}…`. |
| Engine not ready | Engine-dependent buttons use `aria-disabled="true"` (they stay focusable) with `aria-describedby` → "Image engine is still starting." Activating one shows that reason inline. Never disable silently. |
| Job running elsewhere | **Run** buttons: `aria-disabled` with "Another analysis is running. Wait for it to finish or cancel it in the status pill." |
| Empty | Each route defines its exact text and one primary action (§6). |
| Error loading data | `Could not load {thing}: {message}.` plus **Retry** and **Open Troubleshooting**. Never a dead end. |

---

## 6. Routes

Layout regions are listed top to bottom (in a wide view, left to right). "Primary" is the single default button of the view.

### 6.1 `#/` — Projects (dashboard)
* **Purpose:** start or resume work, see storage and engine health.
* **Regions:** (1) `<h1>Projects</h1>` + **New project** (primary) + **Import project…**; (2) project cards grid; (3) side column:
  Storage meter, Engine card.
* **Project card:** name, description (2 lines), `{n} images · {m} analyses`, last modified, **Synthetic** badge if every image is
  synthetic. The whole card is a link to `#/project/:id`. The overflow menu (`aria-label="More actions for {name}"`) has: Rename…,
  Export…, Delete… (§8.2).
* **New project** dialog `New project`: Name (required, 1–80 characters, inline error "Enter a project name."), Description
  (optional). Buttons **Cancel** · **Create**. On success go to the new project.
* **Storage meter:** `<meter>` + text `Using {usage} of {quota} available to this site ({pct}%).` and
  `Storage mode: {Persistent / Best-effort (can be cleared by the browser)}`. Link **Manage storage** → `#/archive#storage`.
* **Engine card:** `Image engine: {state label}` · `OpenCV {v}` · `Heap {MB} MB` (warning text at > 768 MB:
  `High memory use. Restart the engine if analyses slow down.` + **Restart engine**).
* **Empty state:** title `No projects yet`; body `Create a project for your images, or open the synthetic sample project to explore the app with images that have exact ground truth.`;
  buttons **Open sample project** (primary), **New project**.
* **Keyboard:** the cards are links in DOM order. The overflow menu follows the APG menu button pattern (Enter/Space opens,
  arrow keys move, Esc closes).

### 6.2 `#/project/:id` — Image library, metadata, import
* **Purpose:** manage images and their experimental metadata. This is the source of truth for replicates.
* **Regions:** (1) `<h1>{project name}</h1>`, description, actions **Import images…** (primary), **Add samples**, **Export project…**,
  **Blind mode** switch; (2) a toolbar: filter by group, filter by replicate, sort (name / date / group), a Grid/List view
  segmented control; (3) image grid or list; (4) metadata inspector (side panel) for the selected image(s).
* **Import:** file picker (`accept="image/png,image/jpeg"`, multiple) **and** a drop zone. The drop zone is also a button:
  `Drop 8-bit PNG or JPEG images here, or choose files`. Each file appears in a queue list: `Hashing…`, `Imported`,
  `Skipped: duplicate of “{existing}” (same SHA-256)`, `Not imported: {reason}`. Summary: `Imported {k} of {n} images.`
  The import is allowed while the engine is initialising.
* **Thumbnail:** `alt="{name}, {modality or 'modality not set'}"`. Below it: name, `{W} × {H} px`, group chip, replicate chip,
  **Synthetic** badge, `{k} analyses`. Activating a thumbnail opens Analyze. Its context menu: Analyze, Compare, Validate,
  Edit metadata, Delete… (§8.3).
* **Metadata inspector** (form, `<label for>` on every field, help text under each field):
  Modality (select: Fluorescence, Brightfield, Phase contrast, DIC, Other), Polarity (Bright objects on dark / Dark objects on
  bright), Channel / stain note, Objective, NA, **Pixel size (µm/px)** (number, > 0, empty = not calibrated) + Calibration source
  (select: Stage micrometer, Microscope metadata, Manufacturer nominal, Other), **Group**, **Biological replicate**, Technical
  replicate, Batch, Field selection (Random, Systematic, Operator-chosen, Unknown), Acquired (date), Notes.
  Multi-select edit: fields where the values differ show `Mixed` as the placeholder, and only edited fields are written. Each
  new image is pre-filled with the previous image's group, batch and calibration (WCAG 3.3.7 Redundant Entry).
  Save: `Metadata saved for {k} image(s).`
  Help text for Biological replicate: `The independent experimental unit (e.g. a culture or animal on a separate day). Statistics use this as n. Defaults to the image itself.`
* **Blind mode:** hides group chips, group filters and group fields in this view and in Validate. A header chip says
  `Blind mode on`. The setting is stored per project.
* **Empty state:** `No images in this project. Import 8-bit PNG or JPEG images, or add the synthetic samples.` Buttons:
  **Import images…**, **Add samples**.
* **Keyboard:** the grid is a list of links (Tab between items). The arrow-key grid is optional and not required. Select for
  metadata editing with the checkbox on each item; Shift+click alternative: "Select all" checkbox.

### 6.3 `#/analyze/:imageId` — Analysis workspace
* **Purpose:** run one pipeline on one image, inspect the result, save, reproduce.
* **Regions** (wide: 3 columns; narrow: stacked in this order):
  1. **Header:** `<h1>{image name}</h1>`, Synthetic badge, `{W} × {H} px`, calibration chip (`px (not calibrated)` /
     `{umPerPixel} µm/px`), step indicator `Preprocess › Segment › Separate › Measure › Review` (informational links that scroll
     to the matching panel section; the current step has `aria-current="step"`).
  2. **Parameters panel** (left): Basic (§7.1), the `Advanced parameters` disclosure (§7.2), then **Run analysis** (primary,
     Mod+Enter), then **Reset to preset**.
  3. **Image stage** (centre): view segmented control `Original | Processed | Overlay | Labels` (radiogroup), a
     **Compare before/after** switch (split view with a divider: the divider is a `role="slider"` with Arrow keys moving 5%,
     so no dragging is needed, WCAG 2.5.7), overlay opacity slider (0–100%), zoom controls `−`, `Fit`, `+` and zoom read-out
     `{zoom}%`. Scale bar only when calibrated.
  4. **Results panel** (right): summary `{count} objects` · `Threshold used: {t} (grey level 0–255)` or `Threshold: adaptive (per pixel)` ·
     `Time: {s} s`; tabs `Objects | Quality | Provenance | History`.
* **Objects tab:** a `<table>` with columns `ID`, `Area ({px²|µm²})`, `Perimeter ({px|µm})`, `Eq. diameter ({px|µm})`,
  `Circularity`, `Aspect ratio`, `Solidity`, `Eccentricity`, `Mean intensity (0–255)`, `Integrated intensity`, `Flags`
  (`Touches border`, `Small`). The headers are sort buttons with `aria-sort`. Shows 100 rows per page with "Show next 100".
  Caption: `{count} objects. Units: {unitNote}. Intensities are measured on the unprocessed analysis channel.`
  **Bidirectional linking:** selecting a row outlines that object on the stage and pans to it. Selecting an object on the
  stage (click, or `n` on the focused stage) moves **focus** to its row. Buttons: **Export CSV**.
* **Quality tab:** a definition list of QC metrics with a tooltip definition for each (`Laplacian variance — focus measure; higher is sharper. Depends on image content.`),
  then `qc.warnings` shown verbatim as warning items. The Advisor suggestion card is here too.
* **Provenance tab:** the effective full config as formatted JSON (read-only, monospace, **Copy config**), config hash, original
  SHA-256, OpenCV version, pipeline version, scale, timings per stage.
* **History tab:** the saved analyses of this image (newest first): `#{id} · {date} · {preset} · {count} objects · config {config8}`.
  Actions per row: **Load**, **Reproduce**, **Delete** (undoable, §8.1).
* **Actions after Completed:** **Save to archive** (primary), **Reproduce** (saved analyses only), **Open in Validate**,
  **Export CSV**.
* **Empty / initial state** (no run yet): the stage shows the original image. The results panel says
  `No result yet. Choose a method and select Run analysis.` If the engine is not ready, it adds `The image engine is still starting; you can adjust parameters meanwhile.`
* **Loading:** the image is decoded with a skeleton stage. Error → `decode` template.
* **Keyboard:** Mod+Enter = Run analysis (when focus is not in a multiline text field). On the focused stage: `o` toggles the
  overlay, `+`/`-`/`0` zoom, arrow keys pan by 10% of the view, `n`/`Shift+n` select the next/previous object. These single-key
  shortcuts work **only while the stage has focus** (WCAG 2.1.4). The stage is one tab stop, and Tab leaves it.

### 6.4 `#/compare/:imageId` — Pipeline comparison
* **Purpose:** run all 10 pipelines (§7.1 all ten presets) on one image and compare them side by side. Each pipeline uses its frozen
  preset config (owner: Lumen). The image's calibration and maxSide are applied the same way to all of them.
* **Regions:** (1) `<h1>Compare pipelines — {image name}</h1>` + **Run all 10 pipelines** (primary, Mod+Enter) + **Cancel**
  (while running); (2) reference selector: `Reference mask: {None / Synthetic ground truth / Annotation #{id} by {annotator}}`;
  (3) queue / progress list; (4) results: a cards grid (overlay thumbnail at a common zoom, preset name, `{count} objects`, `{s} s`,
  and metrics if a reference exists), plus a **metrics table** with the same data (sortable; columns: Pipeline, Objects,
  Count error, Dice, Object F1 (IoU > 0.5), DSB score, Merges, Splits, Time (s)).
* **Without a reference:** the metric columns show `—` with the column note `Needs a reference mask`. Text:
  `No reference mask for this image. Counts can be compared, but accuracy cannot. Import or draw a reference in Validate.` +
  **Go to Validate**.
* **Highlighting:** the highest object F1 gets a "Highest F1 on this image" badge (text + icon, not only colour). Caption from
  J4.3. There is no "best method" wording.
* **Card actions:** **Open in Analyze**, **Enlarge** (dialog with the full overlay; Esc closes and focus returns).
* **Empty state:** `Run all 10 pipelines on this image to compare counts and overlays. This takes about as long as 10 single analyses.`
* **Keyboard:** the cards are a list. Each card's actions are buttons in DOM order. The table follows the Objects table rules.

### 6.5 `#/quant/:projectId` — Quantify (replicate-aware statistics)
* **Purpose:** compare groups using biological replicates as n (docs/10, docs/11).
* **Regions:** (1) `<h1>Quantify — {project}</h1>`; (2) a step form: **Feature** (select, labels include units), **Analysis set**
  (radio: `Latest saved analysis per image` (default) / `Analyses with config {config8}`), **Group A**, **Group B**, **Replicate
  summary** (select: Median per replicate (default), Mean per replicate); (3) Data overview: replicate table, histogram,
  SuperPlot; (4) Confounding checklist; (5) **Compare groups** (primary) and results; (6) **Export CSV**, **Copy summary**.
* **Replicate table** (`<table>`): Group · Biological replicate · Objects · `{summary} {feature} ({unit})` · Images · Batch.
  Caption: `Each row is one biological replicate; objects are pooled within it.`
* **Summary line per group** (exact format, §9.3): `{Group}: n = {k} biological replicates ({N} objects)`.
* **Charts:** histogram (§10.1) and SuperPlot (§10.2), each with **Show data table** (disclosure).
* **Confounding checklist** (checkboxes, from docs/11): `All groups were imaged with identical settings` · `Replicates are independent` ·
  `Groups are balanced across batches` · `The analysis configuration was identical for all images` · `Analysis was blinded`.
  The 4th box is pre-checked and locked when the app has verified a single `configHash`. Otherwise the Mixed-configuration
  banner (§3) is shown.
* **Blocking rule:** if either group has fewer than **2** biological replicates, **Compare groups** has `aria-disabled` with:
  `Group comparison needs at least 2 biological replicates per group. “{group}” has {k}. Objects from one replicate are not independent samples (pseudoreplication).`
  + link **Learn about replicates** (`#/learn/statistics`). With 2 replicates in a group, a warning (not a block):
  `With n = {k} replicates per group, statistical power is very low. Report the effect size and CI; treat p-values as exploratory.`
  **[U]** The 2-replicate threshold must be confirmed by Quinn against the `compareGroups` warnings.
* **Results** (order fixed, after Cumming 2007 [E]): `Difference of replicate {medians/means} (B − A): {diff} {unit} [95% CI {lo}, {hi}]`
  → `Hedges’ g = {g}` → `Welch’s t-test: t = {t}, df = {df}, p = {p}` → `Mann–Whitney U = {U}, p = {p}` →
  `n = {kA} vs {kB} biological replicates ({NA} vs {NB} objects)` → `compareGroups` warnings verbatim → limitation line
  `These intervals do not include segmentation uncertainty.` If several features are compared at once: `p-values adjusted by Holm–Bonferroni across {m} tests. Exploratory.`
* **Empty states:** no analyses → `No saved analyses in this project yet. Analyze and save images first.` + **Go to project**.
  No groups → `Assign a group to each image in the project metadata to compare groups.` + **Edit metadata**.
  One group → `Only one group (“{g}”) found. Assign at least two groups to compare.`
* **Keyboard:** standard form. The charts are not focusable as a whole. The data tables are the keyboard and screen-reader
  equivalent.

### 6.6 `#/validate/:imageId` — Validation and annotation
* **Purpose:** compare a prediction with a reference mask, and create or correct reference masks.
* **Regions:** (1) `<h1>Validate — {image name}</h1>`; (2) a source bar: **Reference** select (Synthetic ground truth /
  saved annotations / None) + **Import reference mask…** + **New annotation**; **Prediction** select (saved analyses / current
  unsaved result); (3) the annotation toolbar + canvas + canvas status line (§11); (4) the metrics panel; (5) annotation
  history (undo list).
* **Import reference mask:** accepts PNG. Label-encoded PNGs are decoded with `pngBlobToLabels`. Binary or grey masks are
  converted with `binaryToInstances` and the note `Converted a binary mask to {k} objects using 8-connectivity. Touching objects may be merged.`
  If the size differs from the image: `The mask is {w} × {h} px but the image is {W} × {H} px. Resample it to the image size (nearest neighbour)?`
  Buttons **Cancel** · **Resample**.
* **Metrics panel** (definition list, each term has a tooltip, all values are 3 decimals): Dice, IoU, Pixel precision,
  Pixel recall, Object precision, Object recall, Object F1 (`matched at IoU > 0.5`), DSB score (`mean over IoU thresholds 0.50–0.95`),
  Merges, Splits, Objects predicted / reference, Count error (`{+/-k} ({pct}%)`), Boundary F1. Source line:
  `Reference: {Synthetic ground truth (exact by construction) / Annotation #{id} by {annotator}, {date}}`. For a human reference:
  `Agreement with one annotator is not ground truth; compare with inter-annotator agreement (docs/09).`
  **Save validation** (primary).
* **Empty state:** `Choose a reference mask and a prediction to compute metrics. No reference yet? Import a mask or select New annotation to draw one.`
* **Blind mode:** when it is on, the group of the image is hidden here.

### 6.7 `#/archive` — Archive, export, recovery
* **Purpose:** audit trail, reproduction, export/import, storage, recovery and reset.
* **Regions** (sections with `<h2>` and `id` anchors so `#/archive#export` scrolls there and moves focus to that `<h2>`):
  1. `History` (`#history`): a table `Time · Action · Item · Details` from `listHistory(200)`. Filter by action.
     Per analysis row: **Reproduce**, **Open**.
  2. `Export and import` (`#export`): **Export project…** (project select), **Export all projects…**, **Import project…**
     (`.msrl.json`). Import progress: `Verifying {i} of {n} originals…`, then success `Imported “{name}”: {n} images, {m} analyses. All hashes verified.`
  3. `Integrity` (`#verify`): **Verify archive** → `Checked {checked} originals: all hashes match.` or
     `Checked {checked} originals: {k} problem(s) found.` + a problem list.
  4. `Storage` (`#storage`): meter, mode, **Request persistent storage**, and the largest projects by size with **Export** / **Delete…**.
  5. `Recovery` (`#recovery`): **Cancel current job** (disabled with the reason "No job is running." when idle),
     **Restart image engine**, and `Last engine restart: {time, reason}`.
  6. `Danger zone` (`#reset`): **Reset database…** (§8.3).
* **Empty state** (History): `No activity recorded yet. Imports, analyses, edits, exports and deletions will appear here.`

### 6.8 `#/learn/:slug` — Science pages (content from Scribe's `js/ui/pages.js`)
* Slugs and their sidebar labels: `about` About · `science` The science · `microscopy` Microscopy · `processing` Preprocessing ·
  `segmentation` Segmentation · `morphometry` Morphometry · `validation` Validation · `statistics` Statistics ·
  `reproducibility` Reproducibility · `limitations` Limitations.
* Layout: `<h1>` + an "On this page" list of anchors + the article. Previous/Next links at the bottom. Readable line length
  (~70 characters).
* Unknown slug: `Page not found. Choose a topic from Learn.` + the list of topics.

### 6.9 `#/resources` and `#/troubleshooting`
* Resources: links grouped by `Official documentation`, `Papers`, `Datasets`, `Accessibility and design`. Every external link
  has the visible text of the source title. External links open in the same tab unless the user chooses otherwise. There is
  no tracking.
* Troubleshooting: one `<h2>` per problem with Symptom / Cause / What to do: `The image engine does not start`,
  `“Out of memory” or very slow analysis`, `Storage almost full or data disappeared`, `“Close other tabs” message`,
  `My TIFF or 16-bit image is not accepted`, `Results differ between browsers`. Error templates link to the matching anchor.

### 6.10 Unknown route
`<h1>Page not found</h1>` · `The address “{hash}” does not match a page in this app.` · **Go to Projects**.

---

## 7. Parameters: progressive disclosure

Labels below are the exact UI labels. Every control has a `<label>`, a help tooltip (an `ⓘ` button, `aria-describedby`, Esc to
close), and shows its unit. Each slider has a paired number field. Both update the same value, and the number field accepts
typed input. Ranges are UI limits [R]. **`P.normalizeConfig` is authoritative**: if it throws, show its message inline (§2.3
`config`). The preset ids must match Lumen's frozen configs **[U]**.

### 7.1 Basic (visible by default)
1. **Method preset** (select). The option values are the frozen pipeline ids in `benchmarks/configs.json` (Lumen; all ten share the
   same preprocessing: top-hat background, Gaussian smoothing):

   | Option label | Pipeline id |
   |---|---|
   | `Otsu + Watershed (recommended default)` — listed first and pre-selected | `otsu+dtws` (`isDefault: true`) |
   | `Global threshold + Connected components` | `global+cc` |
   | `Global threshold + Watershed` | `global+dtws` |
   | `Otsu + Connected components` | `otsu+cc` |
   | `Triangle + Connected components` | `triangle+cc` |
   | `Triangle + Watershed` | `triangle+dtws` |
   | `Adaptive mean + Connected components` | `adaptive-mean+cc` |
   | `Adaptive mean + Watershed` | `adaptive-mean+dtws` |
   | `Adaptive Gaussian + Connected components` | `adaptive-gaussian+cc` |
   | `Adaptive Gaussian + Watershed` | `adaptive-gaussian+dtws` |
   | `Custom` | — appears and is selected automatically when any value differs from the preset; it cannot be chosen directly. The note under the select says `Modified from “{preset}”.` with **Reset to preset**. |

   When the Advisor has a suggestion, the matching option gets the suffix ` — suggested` (text, not only an icon).

   Under the select: a one-sentence description of the preset, e.g. `Automatic global threshold; splits touching round objects using the distance transform.`
2. **Smoothing (σ)**: slider 0–5, step 0.1, unit `px`. 0 sets `denoise.method = 'none'`. A value > 0 with method `none` sets
   `gaussian`. If Advanced sets `median`, this slider is replaced by **Smoothing kernel** (select 3, 5, 7, 9, 11 `px`).
   Help: `Reduces noise before thresholding. Too much merges nearby objects.`
3. **Minimum object area**: slider 0–5,000, step 1, unit `px²` (`morphology.minArea`). Help:
   `Objects smaller than this are removed. Measured in px² of the analysed image (after any downsampling).` Verified: the
   `js/vision/pipeline.js` header states that radii, `minArea` and `smoothSigma` are in analysis pixels. When `scale > 1`, the
   label reads `Minimum object area (analysis px²)`, and the help adds `≈ {minArea·scale²} px² in the original image.`
4. **Method key parameter** (one slider whose label depends on the preset):

   | Preset threshold / instance | Slider label | Config key | Range | Unit |
   |---|---|---|---|---|
   | Global (any instance) | `Threshold value` | `threshold.value` | 0–255, step 1 | grey level (0–255) |
   | Adaptive mean / Gaussian (any instance) | `Neighbourhood size` | `threshold.blockSize` | 3–255, odd only (step 2) | px |
   | Otsu / Triangle + Watershed | `Separation strength (α)` | `instance.alpha` | 0.05–0.95, step 0.05 | — (fraction of max distance) |
   | Otsu / Triangle + Connected components | `Clean-up radius (opening)` | `morphology.openRadius` | 0–10, step 1 | px |

   For Otsu and Triangle, the computed threshold appears after a run as read-only text: `Otsu chose {t}.`

### 7.2 Advanced parameters (disclosure button `Advanced parameters`, `aria-expanded`; its open state is remembered per session)
Grouped by fieldsets with `<legend>` in pipeline order. Each group shows `(not used by this preset)` and disables its controls
when that is the case (for example Neighbourhood size with Otsu).

| Fieldset | Label | Config key | Control / range | Unit |
|---|---|---|---|---|
| Input | Analysis channel | `channel` | select: Luminance, Red, Green, Blue, Maximum of RGB | — |
| Input | Invert (dark objects on bright background) | `invert` | switch | — |
| Input | Resolution (longest side) | `maxSide` | select: 1024, 2048 (default), 4096 `— full resolution, slower, more memory` | px |
| Background | Background correction | `background.method` | select: None, Top-hat (subtract), Gaussian divide | — |
| Background | Background radius | `background.radius` | 1–200, step 1 | px |
| Smoothing | Smoothing method | `denoise.method` | select: None, Gaussian, Median, Bilateral | — |
| Smoothing | Sigma | `denoise.sigma` | 0–5, step 0.1 | px |
| Smoothing | Kernel size | `denoise.ksize` | select 3, 5, 7, 9, 11 (odd only, so an even value cannot be entered) | px |
| Contrast | CLAHE (contrast-limited adaptive histogram equalisation) | `clahe.enabled` | switch + note `Used for segmentation only; intensity measurements always use the unprocessed channel.` | — |
| Contrast | Clip limit | `clahe.clipLimit` | 0.5–10, step 0.5 | — |
| Contrast | Tiles per side | `clahe.tiles` | 2–16, step 1 | — |
| Threshold | Threshold method | `threshold.method` | select: Global, Otsu, Triangle, Adaptive mean, Adaptive Gaussian | — |
| Threshold | Threshold value | `threshold.value` | 0–255 | grey level |
| Threshold | Neighbourhood size | `threshold.blockSize` | 3–255 odd | px |
| Threshold | Offset (C) | `threshold.C` | −50–50, step 1 | grey level |
| Mask clean-up | Opening radius | `morphology.openRadius` | 0–10 | px |
| Mask clean-up | Closing radius | `morphology.closeRadius` | 0–10 | px |
| Mask clean-up | Fill holes | `morphology.fillHoles` | switch | — |
| Mask clean-up | Minimum object area | `morphology.minArea` | 0–5,000 | px² |
| Mask clean-up | Remove objects touching the border | `morphology.removeBorder` | switch | — |
| Separation | Instance method | `instance.method` | select: Connected components, Watershed (distance transform) | — |
| Separation | Separation strength (α) | `instance.alpha` | 0.05–0.95 | — |
| Separation | Distance-map smoothing | `instance.smoothSigma` | 0–5, step 0.1 | px |
| Calibration | Pixel size | `calibration.umPerPixel` | **read-only** here, taken from image metadata; link **Edit in metadata** | µm/px |

Inline validation example (if a typed value breaks a constraint): `Neighbourhood size must be odd (you entered 50).` + button
**Use 51**. The field keeps its value and gets `aria-invalid="true"` and `aria-describedby` → the message.

---

## 8. Destructive-action patterns

### 8.1 Undoable (common, no dialog): delete one analysis, one annotation, one validation
* The item disappears from the list. Inline status (in `#app-status` and next to the list):
  `Analysis #{id} deleted.` + **Undo Delete Analysis** button. Focus moves to the next row, or to the list heading if the
  list is now empty.
* **No timer** (WCAG 2.2.1): the delete is committed when the user leaves the route, starts another delete, or on `pagehide`.
  Until then it stays pending in memory. If the commit cannot run (tab closed abruptly), the record is kept, which is the safe
  failure. **Undo** restores the row and puts focus on it.
* The history entry is written at commit time.

### 8.2 Delete project (confirmed, shows counts)
`<dialog>` via `showModal()`, `aria-labelledby` on the title:
* Title: `Delete “{project}”?`
* Body: `This permanently deletes {i} images, {a} analyses, {n} annotations and {v} validations stored in this browser. This cannot be undone.`
  Then: `Export the project first if you may need it again.`
* Buttons, in this order: **Export first** (secondary; starts the export and the dialog stays open, with the inline line
  `Export started. You can delete after it finishes.`) · **Cancel** (gets `autofocus`; it is the default) · **Delete Project**
  (destructive style).
* Counts come from the db before the dialog opens. With 0 images: `This project is empty.` and the same buttons, without
  Export first.
* After deletion: `Project “{project}” deleted.` Focus goes to the Projects `<h1>`.

### 8.3 Delete image (confirmed when it has dependents)
* Without analyses or annotations → undoable pattern (§8.1): `Image “{name}” deleted.` + **Undo Delete Image**.
* With dependents → dialog `Delete “{name}”?` · `This also deletes {a} analyses, {n} annotations and {v} validations of this image.` ·
  **Cancel** (default) · **Delete Image**.

### 8.4 Reset database (rare, irreversible, typed confirmation)
Follows `knowledge/ux-designer-apple-hig/examples/03-destructive-reset-confirmation.html` (tested in Chromium, §15).
* Opener: **Reset database…** in Archive › Danger zone, with the help line
  `Deletes every project, image, analysis, annotation and setting stored by this app in this browser.`
* Dialog title: `Reset database?`
* Body: `This permanently deletes {p} projects, {i} images and {a} analyses stored in this browser. Files you exported are not affected.`
  Then: `Export all projects first if you may need them.` + **Export all projects** button.
* Field: label `Type RESET to confirm`, `autocomplete="off"`, `spellcheck="false"`. The match is case-sensitive and exact.
* Buttons: **Cancel** (`autofocus`, default) · **Delete Everything** (destructive; `disabled` until the field equals `RESET`,
  with `aria-describedby` → "Type RESET to enable this button.").
* Esc or Cancel → `Reset cancelled. Nothing was deleted.` Focus goes back to **Reset database…**.
* Confirm → pill `Processing — Resetting database` → `resetDatabase()`. Then:
  * `'deleted'` → reload to `#/`, then announce `All local data deleted. The app has been restored to its initial state.`
  * `Error('blocked')` → Error: `Reset is waiting for other tabs of MicroScope Research Lab to close. Close them, then select Retry.` + **Retry**.
* Update the status text in the dialog's `close` handler, not after `close()`. The `close` event is asynchronous (measured, §15).

### 8.5 Export privacy note (export dialog)
`Export packages include original images, image metadata and notes (for example dates and names you typed). Remove identifying information before sharing. The file is created on this device; nothing is uploaded.`

### 8.6 Dialog rules (all dialogs)
Use native `<dialog>` with `showModal()`. The title states the task. Focus goes to the first field, or to Cancel when the dialog
is destructive. Tab stays inside the dialog. Esc closes. Focus returns to the opener. Never stack dialogs. Buttons are verbs,
never "OK" (HIG Alerts [D]). If a dialog contains typed content (New project, metadata), closing it with content asks
`Discard changes?` inline in the dialog, with **Keep Editing** (default) and **Discard**. This is not a second dialog.

---

## 9. Scientific-language rules (copy guide)

### 9.1 Units
* Lengths are in `px` and areas in `px²` unless `umPerPixel` is set. Then they are in `µm` / `µm²` and the calibration source
  is shown once per view. The unit is printed in **every** column header, axis title, slider label and summary sentence.
  A unitless number is never shown for a dimensional quantity.
* Dimensionless shape measures (circularity, aspect ratio, solidity, eccentricity, extent) carry no unit and have a tooltip with
  the definition.
* Intensities: `grey level (0–255)`, together with the note `8-bit analysis`.
* Number formatting: `Intl.NumberFormat('en-US')` → `2,714`. Areas 1 decimal, lengths 2 decimals, ratios and metrics 3 decimals.
  p-values with 2 significant digits, and `p < 0.001` below that. Percentages as `45%`.

### 9.2 Words
* Algorithm output is **objects** ("143 objects", "Objects table"), never "cells" or "nuclei". "Nuclei" may appear only in a
  sample's descriptive name or in Learn pages that discuss biology.
* Avoid "significant", "proves", "diagnosis", "healthy", "abnormal". Report the test, n, effect size and CI instead.
* Advisor output is a "suggestion", with its confidence. Compare output is "highest F1 on this image", never "best method".
* Counts are "algorithm counts". Validation metrics state the reference type (synthetic ground truth vs a human annotation).

### 9.3 n and replicates
* Exact format: `n = 3 biological replicates (2,714 objects)`. Two groups: `n = 3 vs 3 biological replicates (1,402 vs 1,312 objects)`.
* Never show an object count as n. Statistics headers say `Unit of analysis: biological replicate`.
* Note: `docs/10` §3 writes "(2 714 cells)". For UI text this document's format applies (objects, comma separator).
  Scribe/Quinn should align docs/10.

### 9.4 Error bars and intervals
* Every error bar has a visible legend: `Error bars: 95% CI of replicate {medians/means} (n = {k})` or `… SD …`. The default is
  the 95% CI. SEM is not offered as a default.
* The limitation line appears near every CI: `Intervals exclude segmentation uncertainty.`

### 9.5 Synthetic badge
* Badge text `Synthetic`, with an icon and text (not only colour). Tooltip: `Generated image with exact ground-truth masks. Not real microscopy; results on it do not show real-data accuracy.`
* It appears on thumbnails, the Analyze header, Compare cards, the Validate reference line, project cards (when every image is
  synthetic), and in exported CSV as a column `synthetic` (true/false).

### 9.6 Persistent limitation text
* Footer (every view): `Research and education tool — not a diagnostic tool. All processing runs in this browser; nothing is uploaded.`
* Results panels (Analyze, Quantify) include a short static note: `8-bit analysis · {unitNote} · Morphology describes shapes in the image, not biology.`
  with the link **Limitations** (`#/learn/limitations`). The note is not dismissable.

---

## 10. Charts (Juno's `js/ui/charts.js`; visuals by Sable)

### 10.1 Histogram
Bins use Freedman–Diaconis `2·IQR·n^(−1/3)` (`stats.fdBins`). The x axis is `{Feature} ({unit})`. The y axis is
`Objects (count)` and **starts at 0**. Title: `Distribution of {feature}, {group} — {N} objects pooled from {k} replicates`.
The title says "pooled" because the histogram is descriptive and does not show replicate structure.

### 10.2 SuperPlot (Lord et al. 2020 [E])
Objects are faint jittered points coloured **and** shaped by replicate (circle, square, triangle, diamond…). Replicate summaries
are large markers with a matching shape and a dark outline. The group bar shows the mean of the replicate summaries ± the labelled
error bar (§9.4). The x axis shows groups with `n = {k}`. The legend lists replicates (`Replicate {id} ({N} objects)`).

### 10.3 Accessibility of charts
`<svg role="img" aria-labelledby="{titleId} {descId}">` with `<title>` and a generated `<desc>`, e.g.
`SuperPlot of area (px²) for Control and Treated. Control replicate medians: 412.0, 398.5, 430.1. Treated: 501.2, 476.9, 520.4.`
Each chart has **Show data table**. Colour-blind-safe palette (Sable). Marker shapes carry replicate identity, so colour is not
the only cue (WCAG 1.4.1). Graphics have ≥ 3:1 contrast (WCAG 1.4.11).

---

## 11. Annotation canvas (Validate)

### 11.1 Structure
* The original image is never modified. Annotations are a label layer (`Int32Array`) over it and are saved as a new annotation
  record (QuPath/Fiji/CellProfiler pattern [E], docs/04 of my knowledge folder).
* `<canvas tabindex="0" aria-label="Annotation canvas for {image name}" aria-describedby="canvas-help canvas-status">`.
  It is **one tab stop**. The plain-text `#canvas-help` says: `Use the toolbar or shortcut keys while the canvas is focused. Press ? for all shortcuts. Tab leaves the canvas.`
* **Toolbar** (`role="toolbar"`, `aria-label="Annotation tools"`, roving tabindex, Left/Right arrows move between tools, each tool
  button has `aria-pressed`): Select (V) · Polygon (P) · Brush (B) · Eraser (E) · Pan (H) · **Object ID** field with
  **New object** (A) · Brush size (number field, 1–50 px) · Overlay on/off (O) · Overlay opacity · Undo · Redo · Shortcuts (?).
  The tooltips show the shortcut letter. Targets are ≥ 24 × 24 CSS px (WCAG 2.5.8); Sable's default is 28–32 px.
* **Canvas status line** (visible, `id="canvas-status"`, `role="status"` polite, updated only on mode/object/size change, not on
  cursor motion): `Mode: Brush · Object 14 · Brush 6 px · Zoom 200% · Cursor 120, 88 px`.
  The cursor position is visible but not announced. **Shift+C** announces it on demand
  (`Cursor at 120, 88 px, over object 14`).
* The **keyboard cursor** is a visible crosshair with ≥ 3:1 contrast. It is shown when the canvas has keyboard focus.

### 11.2 Interactions (pointer and keyboard equivalents, WCAG 2.5.7)
| Task | Pointer | Keyboard / single-pointer alternative |
|---|---|---|
| Paint object | Brush tool, drag | Arrow keys move the cursor; **Enter** stamps the brush at the cursor (hold Enter to repeat) |
| Erase | Eraser tool, drag | Same, with the Eraser tool |
| Draw an object outline | Polygon tool, click vertices, double-click closes | **Enter** adds a vertex, **Backspace** removes the last one, **Shift+Enter** closes and commits |
| Start a new object | **New object** button | **A** (next free ID; status `New object 15`) |
| Pick the ID under the cursor | click with **I** (pick) | **I** at the keyboard cursor |
| Select / move object | click; drag | **Enter** selects under the cursor; arrow keys move the selection 1 px (Shift: 10 px) |
| Merge / delete | toolbar buttons | **M** merges the selection; **Delete** deletes it (undoable, no dialog) |
| Zoom / pan | wheel / pinch; Pan tool drag | **+** / **−** / **0**; arrow keys in Pan mode move by 10% of the view |
| Undo / redo | toolbar | **Mod+Z** / **Mod+Shift+Z**. The labels name the action: `Undo Merge objects 14 + 15`, `Redo Brush stroke on object 9` |

### 11.3 Keyboard map (scope "canvas" = only while the canvas has focus, WCAG 2.1.4)
Based on `knowledge/ux-designer-apple-hig/examples/02-annotation-keyboard-map.mjs` (self-check run, §15), extended with
**A**, **I** and **Shift+C** for object IDs. `Mod` is Cmd on macOS and Ctrl elsewhere.

| Key | Scope | Action |
|---|---|---|
| Tab / Shift+Tab | global | Leave the canvas to the next / previous control (never trapped) |
| Esc | canvas | One level per press: cancel the current polygon → deselect → back to the Select tool |
| V / P / B / E / H | canvas | Select / Polygon / Brush / Eraser / Pan tool |
| A | canvas | New object (next free ID) |
| I | canvas | Pick the object ID under the cursor |
| Arrow keys | canvas | Move the keyboard cursor 1 px (Shift: 10 px); in Select mode with a selection, move it; in Pan mode, pan |
| Enter | canvas | Brush/Eraser: stamp · Polygon: add a vertex · Select: select the object under the cursor |
| Shift+Enter | canvas | Close the polygon and commit |
| Backspace | canvas | Polygon: remove the last vertex |
| Delete | canvas | Delete the selected objects (undoable) |
| N / Shift+N | canvas | Select the next / previous object (reading order) |
| M | canvas | Merge the selected objects |
| [ / ] | canvas | Brush size −1 / +1 px |
| O | canvas | Toggle overlay visibility |
| + / − / 0 | canvas | Zoom in / out (about the cursor) / fit |
| Shift+C | canvas | Announce the cursor position and the object under it |
| Mod+Z / Mod+Shift+Z | canvas | Undo / Redo |
| ? | canvas | Open the shortcut sheet (dialog; Esc closes; focus returns to the canvas) |

**Never bind:** Space, Mod+L, Mod+F, Mod+W, Mod+T, Mod+R, F6, Mod+Tab, Alt+Arrow (browser and AT reserved; Space is left to
button activation and to screen-reader conventions).

### 11.4 Overlay rendering
Outlines by default (1–2 CSS px), not fills. Fill only on selection, at ≤ 35% opacity. The selected object also gets a dashed
outline, so selection is not shown by colour alone. Labels show object IDs at zoom ≥ 100%. The palette comes from Sable (colour-blind
safe, ≥ 3:1 against typical image backgrounds, with a dark halo stroke for contrast on bright areas).

### 11.5 Unsaved annotation edits
Leaving the route with unsaved edits shows an inline bar, not a dialog:
`You have unsaved annotation changes.` **Save annotation** · **Discard changes** · **Stay**. On `beforeunload` the browser's
native prompt is used.

---

## 12. Global keyboard behaviour
* There are no single-character shortcuts outside a focused canvas or stage (WCAG 2.1.4).
* **Mod+Enter**: Run analysis (Analyze) and Run all 10 pipelines (Compare). It is ignored inside `<textarea>`.
* **Esc** closes the topmost transient surface, one per press: tooltip → popover/menu → dialog → (canvas) edit level.
* Tab order = DOM order = visual order: header (skip link, menu, breadcrumb, pill, Science notes) → sidebar → notices →
  main → footer.
* Composite widgets follow APG: segmented controls are radiogroups (arrow keys), tabs are tablists (arrow keys, Home/End,
  automatic activation), toolbars use roving tabindex, menus use the menu button pattern, sliders are native
  `<input type="range">` (arrow keys, PageUp/PageDown, Home/End) plus a number field.
* Focus is never on an element that is hidden by sticky headers: use `scroll-padding-top` equal to the header height
  (WCAG 2.4.11).

---

## 13. Accessibility requirements (WCAG 2.2 AA)

### 13.1 Success criteria mapped to components
| SC | Requirement | Components / how |
|---|---|---|
| 1.1.1 Non-text Content (A) | Text alternatives | Thumbnails `alt="{name}, {modality}"`; stage canvas `aria-label` + results summary; charts `<title>`/`<desc>` + data table; icons decorative (`aria-hidden`) when the text is present |
| 1.3.1 Info and Relationships (A) | Structure is programmatic | Landmarks; one `<h1>` per view, then `<h2>` per panel; `<table>` + `<th scope>` + `<caption>`; `<fieldset>/<legend>` for Advanced groups; `<label for>` on every input |
| 1.3.2 Meaningful Sequence (A) | DOM order = reading order | 3-column Analyze stacks in DOM order on narrow screens |
| 1.4.1 Use of Color (A) | Colour is not the only cue | Pill icon + text; badges with text; replicate markers with shapes; selection shown with a dashed outline; invalid fields shown with text |
| 1.4.3 Contrast Minimum (AA) | 4.5:1 text, 3:1 large text | All text including over glass materials, in both themes (Sable checks) |
| 1.4.4 Resize Text (AA) | 200% without loss | rem-based type; no fixed-height text containers |
| 1.4.10 Reflow (AA) | 320 CSS px without 2-D scrolling | Sidebar → Menu; panels stack; only the canvas and wide tables scroll inside their own region |
| 1.4.11 Non-text Contrast (AA) | 3:1 for controls, focus and graphics | Input borders, slider thumbs, chart bars and points, mask outlines (with halo), keyboard crosshair |
| 1.4.12 Text Spacing (AA) | Tolerates user spacing | No clipped labels; pill text may wrap in the popover |
| 1.4.13 Content on Hover or Focus (AA) | Dismissable, hoverable, persistent | `ⓘ` help tooltips and the status popover close with Esc and stay open while hovered |
| 2.1.1 Keyboard (A) | Everything works with the keyboard | Including the canvas (§11), the before/after divider (slider), the drop zone (button) and table sorting (buttons) |
| 2.1.2 No Keyboard Trap (A) | Focus can leave | Canvas and stage: Tab leaves; dialogs: Esc |
| 2.1.4 Character Key Shortcuts (A) | Single-key shortcuts only on focus | Canvas and stage only (§11.3, §6.3) |
| 2.2.1 Timing Adjustable (A) | No time limits | Errors, Completed and Undo have no timers (§2.2, §8.1) |
| 2.3.3 / reduced motion (AAA, adopted as [R]) | Respect `prefers-reduced-motion` | §13.4 |
| 2.4.1 Bypass Blocks (A) | Skip link | `Skip to main content` → `#main` |
| 2.4.2 Page Titled (A) | Descriptive titles | §1.4 |
| 2.4.3 Focus Order (A) | Logical | §12 |
| 2.4.6 Headings and Labels (AA) | Descriptive | Labels from §7; headings name the view and the image |
| 2.4.7 Focus Visible (AA) | Visible focus | `:focus-visible` ring, ≥ 2 px, ≥ 3:1; never `outline: none` without a replacement |
| 2.4.11 Focus Not Obscured (Minimum) (AA) | Not hidden by sticky UI | `scroll-padding-top`; the status popover does not cover the focused element |
| 2.5.3 Label in Name (A) | The accessible name contains the visible text | Icon+text buttons use the visible text; icon-only buttons have an `aria-label` that matches their tooltip |
| 2.5.7 Dragging Movements (AA) | Alternative to dragging | Canvas (§11.2), before/after divider, sliders + number fields, drop zone + file picker |
| 2.5.8 Target Size Minimum (AA) | ≥ 24 × 24 CSS px | Toolbar, pill, chips, table sort buttons, close buttons |
| 3.2.3 / 3.2.4 Consistent Navigation / Identification (AA) | Same place, same names | The sidebar and header never reorder; "Save to archive" means the same thing everywhere |
| 3.2.6 Consistent Help (A) | Help in the same place | **Science notes** in the header; Troubleshooting in the footer |
| 3.3.1 Error Identification (A) | Errors in text | Inline field errors; §2.3 templates |
| 3.3.2 Labels or Instructions (A) | Labels and hints | Help text for replicate, calibration and parameters |
| 3.3.3 Error Suggestion (AA) | Suggest a fix | **Use 51**, **Retry at 1024 px**, convert to PNG |
| 3.3.4 Error Prevention (AA) | Reversible or confirmed deletion of user data | §8 |
| 3.3.7 Redundant Entry (A) | No re-entry | Metadata pre-fill and multi-edit (§6.2) |
| 3.3.8 Accessible Authentication (AA) | — | Not applicable (no accounts) |
| 4.1.2 Name, Role, Value (A) | Custom controls expose state | `aria-pressed` (tools), `aria-expanded` (disclosures, menu, pill), `aria-current` (nav, steps), `aria-sort`, `aria-invalid`, `aria-disabled` + reason, `role="progressbar"` with value text |
| 4.1.3 Status Messages (AA) | Announced without moving focus | `#app-status` (polite) and `#app-alert` (errors only), §2.4; the canvas status line |

### 13.2 Live-region rules
* `#app-status` and `#app-alert` exist in `index.html` from the start and are never removed or re-rendered.
* Only errors use `role="alert"`. Storage, completion and cancellation messages are polite.
* Each status message is one sentence and ≤ 160 characters, so screen readers do not cut it off.
* Inline confirmations (Saved, Exported, Deleted with Undo) are written to `#app-status` **and** shown next to their control.

### 13.3 Focus management
* **Route change:** after the view renders, set `document.title`, then focus the view's `<h1 tabindex="-1">` with
  `preventScroll: false`, and scroll it to the top. Do not move focus for in-view updates, such as results arriving or a sort.
* **Hash anchors within a view** (`#/archive#export`): focus the matching `<h2 tabindex="-1">`.
* **Dialogs:** see §8.6. On close, focus returns to the opener. If the opener no longer exists (deleted item), focus goes to
  the next item, else the list heading, else the `<h1>`.
* **Deletions in lists:** focus goes to the next item, else the previous one, else the list heading.
* **Completed analysis:** do not steal focus. The announcement plus the **Save to archive** button being next in the tab
  order from **Run analysis** is enough.
* **Errors:** the alert is announced. Focus moves only when the error belongs to a form field (focus the first invalid field).

### 13.4 Reduced motion, contrast, forced colours
* `@media (prefers-reduced-motion: reduce)`: no view transitions, no glass parallax, no animated progress stripes, no zoom
  animation on the canvas. The spinner is replaced by a static icon. Progress keeps updating through the numeric percentage
  (HIG "keep indicators moving" is satisfied by the changing text) [R].
* `@media (prefers-contrast: more)`: glass materials become opaque surfaces, and borders are 2 px.
* `@media (forced-colors: active)`: focus rings, outlines and badges use system colours (`CanvasText`, `Highlight`). Mask
  overlays remain visible through their stroke.

### 13.5 Verification (Probe; results go in the test report, not here)
1. A keyboard-only E2E run of J1–J7 (no mouse events), checking that focus is on the `<h1>` after every route change.
2. Automated checks for labels/names on every input and button, a single `<h1>`, and `alt` on images (axe-like rule set in
   the Playwright run).
3. A live-region check: the `#app-status` text sequence during an analysis contains Initialising → Ready → stage changes →
   Completed, and it does **not** contain one entry per percent.
4. Reset dialog: Esc → nothing deleted; wrong text → button stays disabled; `RESET` → deleted; focus is restored in every case
   (adapt `knowledge/ux-designer-apple-hig/examples/03-check-in-chromium.mjs`).
5. Canvas: every action in §11.2 is done with the keyboard only; Tab leaves the canvas; single-key shortcuts do nothing when
   the canvas is not focused.
6. 320 CSS px reflow and 200% zoom screenshots for Projects, Analyze, Quantify and Validate.
7. Contrast check (Sable's script) in both themes for the pill states and banners.

---

## 14. String index (for `js/ui/strings.js`, recommended)
[R] Put all copy from §2, §3, §6, §8 and §9 in one module of keyed strings with `{placeholder}` substitution, rendered with
`textContent` only (CLAUDE.md: no `innerHTML` with user data). File names, project names and notes are user data and are always
inserted as text nodes.

---

## 15. What was verified for this document
* `node knowledge/ux-designer-apple-hig/examples/01-analysis-state-table.mjs` — previously run (node v22.23.5, 2026-12-03),
  recorded output: `OK: 10 states, all reachable, all have message + next action`. §2 extends this table with exact pill labels.
* `node knowledge/ux-designer-apple-hig/examples/02-annotation-keyboard-map.mjs` — previously run, recorded output:
  `23 bindings, 14 single-character (all canvas-scoped), 3 drag alternatives … OK`. §11.3 adds A, I and Shift+C, which are
  not yet covered by that self-check **[U]**: Juno or Probe should add them to the KEYMAP and re-run it.
* `knowledge/ux-designer-apple-hig/examples/03-check-in-chromium.mjs` (Playwright Chromium) measured that `<dialog>`'s `close`
  event is asynchronous and that `showModal()` returned focus to the opener in that run (§8.4).
* Re-run in this session (node v22.23.5): example 01 → `OK: 10 states, all reachable, all have message + next action`;
  example 02 → `OK: no duplicates, no reserved keys, SC 2.1.4 scoping respected`.
* Cross-checked against files other experts wrote in parallel (read on 2026-12-03): `js/vision/pipeline.js` (`PROGRESS`,
  analysis-pixel units), `workers/vision.worker.js` (progress message), `benchmarks/configs.json` (10 frozen ids, default
  `otsu+dtws`) and `samples/MANIFEST.json` / `samples/README.md` (fields, labels encoding, synthetic flag).
* The app UI (`js/app.js`, views) did not exist when this was written, so **no** flow in this document has been tested in the app.

## 16. Open items and proposed deltas (need Atlas or another owner)
1. **Picker state for routes without an id** (`#/analyze/` etc., §1.3): the router must accept an empty param. This is a
   proposed delta to architecture §6. Atlas should log it.
2. ~~Stage keys and `pct` semantics~~ resolved from `js/vision/pipeline.js` (§2.7). Re-check if Iris changes `PROGRESS`.
3. ~~Unit of `morphology.minArea`~~ resolved: analysis px (§7.1).
4. ~~Preset ids~~ resolved from `benchmarks/configs.json` (§7.1). The Basic sliders change a copy of the frozen config, which
   makes it `Custom`. Frozen files are never edited.
5. **Replicate threshold for group comparison** (2 to compare, warning at 2, §6.5): Quinn to confirm.
6. **Undo for deletes** (§8.1) is implemented as a deferred commit, so no db API change is needed.
7. **Sample manifest** has no group or replicate fields (J1 handles this). If Verity wants a Quantify demo, a replicated
   synthetic set with `group` and `bioReplicate` fields would be needed. That is an optional addition, not a blocker.
8. `docs/10` §3 uses "(2 714 cells)". UI copy uses "(2,714 objects)" (§9.3): Scribe/Quinn to align.
