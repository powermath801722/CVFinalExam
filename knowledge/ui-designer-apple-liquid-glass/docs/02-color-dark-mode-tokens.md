# Colour, dark mode and design tokens
**Sources:** [D] HIG Color https://developer.apple.com/design/human-interface-guidelines/color ; [D] HIG Dark Mode
https://developer.apple.com/design/human-interface-guidelines/dark-mode ; [D] MDN `prefers-color-scheme`
https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme ; [D] MDN `color-scheme` https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme ;
[D] WCAG 2.2 SC 1.4.1, 1.4.3, 1.4.11 https://www.w3.org/TR/WCAG22/ ; [E] Wong B. Points of view: Color blindness. Nat Methods 2011;8:441
https://doi.org/10.1038/nmeth.1618 (note: an Author Correction exists, https://www.nature.com/articles/s41592-023-01974-0) ;
[D] Okabe M, Ito K. Color Universal Design https://jfly.uni-koeln.de/color/ .

## HIG colour rules ([D], paraphrased)
* Don't use the same colour to mean different things; use colour consistently for status/interactivity.
* All colours must work in light, dark **and increased-contrast** contexts; test under different lighting and displays.
* Inclusive colour: never rely on colour alone; avoid combinations hard for colour-blind people (red–green, blue–orange).
* Semantic (dynamic) colours are defined by purpose, not appearance; don't redefine their meaning (e.g. separator colour as text).
* Hierarchy of backgrounds: primary (overall view), secondary (groups), tertiary (groups within groups).
* Colour management: sRGB is accurate on most displays; Display P3 can be richer — similar P3 colours may be indistinguishable on sRGB.

## HIG dark-mode rules ([D], paraphrased)
* Respect the system setting; **avoid an app-specific appearance switch** (people may think the app is broken).
* Dark palettes use dimmer backgrounds and brighter foregrounds; they are **not simple inversions**.
* Minimum text contrast **4.5:1** in every appearance; test with Increase Contrast and Reduce Transparency on.
* iOS uses *base* and *elevated* dark backgrounds: elevated (lighter) for layered surfaces like sheets/popovers.
* Soften white-background images in dark mode so they don't glow. **For us [R]:** never alter microscopy pixels for theme — the
  image canvas keeps true pixel values; only the chrome around it adapts. The canvas backdrop is neutral mid/dark grey in both themes.

## Our token architecture ([R])
* Two tiers: **primitive** values never used directly in components; **semantic** tokens (`--text`, `--text-secondary`, `--bg`,
  `--surface`, `--surface-elevated`, `--accent`, `--on-accent`, `--danger`, `--success`, `--warning`, `--border-strong`,
  `--focus-ring`, `--glass-tint`, `--glass-alpha`) are what components use.
* Light values in `:root`; dark values in `@media (prefers-color-scheme: dark) { :root {…} }`; declare `color-scheme: light dark`
  so form controls and scrollbars follow.
* `@media (prefers-contrast: more)` raises secondary-text contrast and border strength.
* Every text/background pair is listed in `examples/03-contrast-check.mjs` and must pass 4.5:1 (normal text) — the script is the
  gate, not visual judgement.
* Status colours always come with an icon and a word ("Error", "Warning", "Done") — SC 1.4.1.

## Data colours are a separate system ([R])
* UI accent colours ≠ data colours. Overlays and categorical chart series use the Okabe–Ito palette (`examples/02-overlay-palette.mjs`);
  sequential data uses a perceptually uniform map (viridis-like) chosen by the visualization owner (Juno with scientific-visualization).
* Categorical palettes run out: with > 7 classes, combine colour with shape/dash/label instead of adding more hues.
