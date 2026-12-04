# UI design system (Sable) — reference for Juno

Source of truth: `css/app.css`. Contrast gate: `node tools/contrast-check.mjs` (exit 1 on any failure). Evidence labels per
`evidence-standards`. Sources: [D] HIG Materials / Color / Dark Mode / Typography / Motion; [D] MDN backdrop-filter,
prefers-reduced-transparency (experimental, not Baseline), prefers-reduced-motion; [D] WCAG 2.2 SC 1.4.1, 1.4.3, 1.4.11;
[E] Wong 2011 / [D] Okabe & Ito CUD (palette). Details: `knowledge/ui-designer-apple-liquid-glass/docs/`.

## Rules (do not break)
* **CSP `style-src 'self'`**: never write `style="…"` in markup or `setAttribute('style', …)`. Set dynamic values with
  `el.style.setProperty('--split', '40%')` (CSSOM). Verified: no CSP violation in Chromium under the page CSP. [R, measured]
* **Glass only on the functional layer**: `.app__sidebar`, `.toolbar`, `.popover` (+ `.glass`) and the image `.hud`. Never on
  tables, charts, cards or image pixels. Put popovers/menus outside `.glass` ancestors (backdrop-filter makes a containing block). [D MDN]
* **Status is never colour-only**: every pill/toast/callout/badge has an icon slot **and** a word. [D WCAG 1.4.1]
* **Image pixels are never theme-adjusted**: `.viewer__stage` uses `--canvas-backdrop` (same grey in both themes). [R]
* **Theme**: follows the system by default. `<html data-theme="light|dark">` overrides (tests/screenshots; HIG advises against an
  in-app appearance switch, so expose it only as an optional preference). [D HIG Dark Mode]
* Units in headers (`Area (px²)`), numeric cells `.num`. Never call pixel values µm unless `.badge--calibrated`.

## Tokens (`:root`; dark values in `@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`)
| Group | Tokens |
|---|---|
| Backgrounds | `--bg` `--surface` `--surface-elevated` `--fill` `--fill-subtle` `--separator` (decorative only) |
| Text | `--text` `--text-secondary` |
| Accent / semantic | `--accent` `--accent-hover` `--on-accent` `--accent-bg` · `--danger` `--danger-hover` `--on-danger` `--danger-bg` · `--success` `--success-bg` · `--warning` `--warning-bg` · `--neutral` `--neutral-bg` |
| Boundaries | `--border-strong` `--focus-ring` `--toggle-off` `--toggle-on` `--toggle-knob` |
| Glass | `--glass-tint` `--glass-alpha` (0.84 light / 0.86 dark; measured minima 0.82 / 0.85) `--glass-blur` |
| Image stage / HUD | `--canvas-backdrop` `--on-canvas` · `--hud-tint` `--hud-alpha` `--hud-text` `--hud-text-secondary` `--hud-accent` `--hud-scrim` |
| Charts | `--chart-bg` `--chart-axis` `--chart-text` `--chart-grid` (decorative) `--chart-bar` `--chart-mark-outline` |
| Data palette | `--cat-1`…`--cat-8` + `--cat-k-halo` (see below) |
| Scale | `--space-1/2/3/4/5/6/8/10/12` (4–48 px) · `--fs-caption/small/body/title3/title2/title1` (12–32 px, rem) · `--radius-panel/card/control/pill` · `--shadow-1/2/3` · `--control-h` 36 px, `--control-h-sm` 28 px |
| Motion | `--dur-fast` 120 ms `--dur-base` 200 ms `--ease` — opacity/transform only; ~0 under reduced motion |
| Fonts | `--font-ui` (system-ui stack, no web fonts) `--font-mono` |

Read a token in JS: `getComputedStyle(document.documentElement).getPropertyValue('--cat-1').trim()`.

## Data palette (Okabe–Ito, colour-blind safe) [E Wong 2011 / D Okabe & Ito]
`--cat-1` blue #0072b2 · `-2` orange #e69f00 · `-3` bluish green #009e73 · `-4` vermillion #d55e00 · `-5` sky blue #56b4e9 ·
`-6` reddish purple #cc79a7 · `-7` yellow #f0e442 · `-8` ink (#000 light / #fff dark). Same hues in both themes.
* **Charts**: class `.rep-1`…`.rep-8` on a mark or `<g>` sets `--mark`; `.chart__point` fills with it and is outlined with
  `--chart-mark-outline`. Several fills are < 3:1 on the chart background (light yellow 1.32:1), so the outline carries the
  boundary and charts.js must also vary **shape** per replicate and show n. > 8 replicates: reuse colours with different shapes.
* **Image overlays (canvas)**: use `--cat-1`…`--cat-7` only (ink is invisible on fluorescence/brightfield extremes); draw a 1 px
  `--cat-k-halo` under each stroke; beyond 7 classes add dash patterns (`[6,3]`, `[2,2]`, …) and label ids.

## Class reference
**Shell** `.app` > `.app__sidebar.glass` (`.app__brand`, `.app__brand-mark`, `.nav`, `.nav__section`, `.nav__link[aria-current=page]`,
`.nav__icon`, `.sidebar-extra` hidden on phones) + `.app__main` > `.toolbar.glass` (`.toolbar__title`, `.toolbar__spacer`,
`.toolbar__group`) + `.content` (`.page-header`, `__title`, `__subtitle`) + `.footer-disclaimer` (`__inner`). Under 760 px the sidebar
becomes a top bar with a horizontally scrolling nav. `.skip-link`, `.visually-hidden`.

**Layout** `.stack(--sm|--lg)` `.cluster(--end|--between)` `.grid` + `--2|--3|--4|--auto|--auto-sm|--sidebar` `.span-all` `.prose`.

**Content** `.card` (`--flush`, `--interactive`, `__header`, `__title`, `__subtitle`, `__body`, `__footer`) · `.metric` (`__label`,
`__value`, `__unit`) · `.callout--info|success|warning|danger` (`__icon`, `__title`, `__body`) · `.list` (`__item`, `--link`,
`__main`, `__title`, `__meta`) · `.thumb` · `.dropzone(.is-dragover)` · `.empty-state` (`__icon`, `__title`, `__text`, `__actions`).

**Buttons** `.btn` (+ `--primary`, `--secondary`, `--destructive`, `--ghost`, `--sm`, `--lg`, `--icon`, `--block`, `__icon`,
`[aria-busy=true]` spinner, `:disabled`). Focus: 3 px `--focus-ring`, offset 2 px, on every focusable element.

**Forms** `.field` (`__label`, `__row`, `__hint`, `__error` – prefixed "Error:", `__value`) · `.fieldset` · `.input` (`--num`) ·
`.select` (CSS-only chevron) · `.textarea` · `[aria-invalid=true]` · `.check` · `.slider` in `.slider-field` (label, `<output>`,
range, hint) · `.switch` on `<input type=checkbox role=switch>` in `.switch-field` · `.segmented` with `.segmented__item`
(`[aria-checked|aria-pressed|aria-selected=true]`, or visually-hidden radio + label) · `details.disclosure` (`--plain`,
`> summary`, `.disclosure__body`) · `.tooltip-term`.

**Tabs** `.tabs[role=tablist]` > `.tab[role=tab][aria-selected]`; panels `.tab-panel`.

**Status pill** `.status-pill.is-{loading|init|ready|processing|done|cancelled|error|warning|recovering}` with
`.status-pill__icon` (leave empty → default glyph/spinner; decorative), `.status-pill__label` (the word, required),
`.status-pill__detail` (stage/%, hidden < 760 px), optional `progress.status-pill__progress`. Put `role="status"`
`aria-live="polite"` on the pill.

**Badges** `.badge` + `--synthetic` (◆ + "Synthetic"), `--calibrated` (✓ + "Calibrated · x µm/px"), `--px` ("px – uncalibrated"),
`--info|--success|--warning|--danger`.

**Tables** `.table-wrap` (give `tabindex="0"` + `aria-label`; set `--table-max-h`) > `table.table` (`--compact`), sticky
`thead th`, `.num` cells, `th[aria-sort] > button`, `tr[aria-selected=true]`, `tfoot`.

**Feedback** `progress.progress` (no `value` → indeterminate), `.progress-field` (`__label`, `__value`) · `.meter` · `.spinner` ·
`dialog.dialog` (`--wide`, `--destructive`, `__header`, `__title`, `__body`, `__footer`) · `.toast-region` (container with
`aria-live="polite"`) > `.toast--success|warning|error` (`__icon`, `__title`, `__body`, `__actions`, `__close`; `role="alert"` on
error toasts) · `.popover.glass`.

**Image viewer** `figure.viewer(--split|--smooth)` > `.viewer__stage(--fixed)` > `.viewer__stack` (JS: `--zoom`, `--pan-x`,
`--pan-y`) > `canvas.viewer__layer--before|--after|--overlay|--annotation` (`.is-hidden`; `--overlay-opacity`); then
`.viewer__tag--before|--after`, `input.viewer__split-range` (must be immediately before) `.viewer__divider`, `.viewer__hud.hud`,
`.viewer__empty`; `figcaption.viewer__caption` with `.viewer__scalebar` (`--scalebar-px`). Split position: `--split` on
`.viewer__stage`. Layers render `image-rendering: pixelated`. `.viewer-grid` for the compare view.
**HUD** `.hud` (`.hud__btn[aria-pressed]`, `.hud__text`, `.hud__sep`). **Annotation** `.annot-toolbar[role=toolbar]` >
`.annot-toolbar__group` > `.tool-btn[aria-pressed]` (with `kbd`), `.swatch` (`--swatch`), `.brush-preview` (`--brush`), `dl.kbd-map`.

**Charts** `figure.chart` > `.chart__title`, `.chart__subtitle`, `svg` with `.chart__axis` (path/line), `.chart__axis-line`,
`.chart__tick`, `.chart__grid`/`.chart__gridline`, `.chart__axis-label`, `.chart__bar(--muted)`, `.chart__point(--cell|--replicate)`,
`.chart__mean`, `.chart__errorbar`, `.chart__line`, `.chart__ref-line`, `.chart__label`, `.chart__annotation`, `.rep-1…8`;
`.chart__caption` (n and error-bar meaning — required), `details.disclosure.chart__table` (data-table alternative).
**Legend** `ul.legend` > `.legend__item` > `.legend__swatch(--square|--diamond|--triangle|--line)` + text + `.legend__count`.

**Code** `code`, `kbd`, `pre`/`.code-block`, `.mono`, `.hash(--short)`. **Text** `.text-secondary|-small|-caption|-danger|-success|-warning`, `.num`, `.tabular`.

## Accessibility media
`prefers-reduced-motion` (durations ~0, spinners static), `prefers-reduced-transparency` (solid surfaces; experimental),
`prefers-contrast: more` (secondary text → `--text`, borders → `--text`, glass/HUD alpha 0.96), `forced-colors` (system colours;
image layers and chart SVG opt out), `print`.

## Verification (2026-12-03, node v22.23.5)
* `node tools/contrast-check.mjs` → **191/191 checks pass**, exit 0 (both themes; text ≥ 4.5:1, UI ≥ 3:1, glass and HUD over pure
  black and white, overlay stroke vs halo, dark blocks identical). First run failed one pair: light `--border-strong` #7c7c80 on light
  glass over black 2.86:1 → token changed to #6e6e73 (3.49:1).
* Chromium (Playwright 1.63) smoke test of a scratch page under `style-src 'self'`: tokens switch with `colorScheme` and
  `data-theme` in both directions; 375 px → single column, sidebar row, `scrollWidth` = 375 (no horizontal scroll); reduced
  motion → transition 1e-05 s; `prefers-contrast: more` → border `#f5f5f7`, glass alpha 0.96; `--split` via CSSOM → `clip-path:
  inset(0 0 0 30%)`; 0 CSP violations. Not yet tested: Safari/Firefox rendering, real app markup (Juno), screen readers. [U]
