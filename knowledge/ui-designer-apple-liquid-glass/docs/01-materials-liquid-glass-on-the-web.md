# Materials and "Liquid Glass" — what Apple specifies and how to approximate it on the web
**Sources:** [D] HIG Materials https://developer.apple.com/design/human-interface-guidelines/materials ; [D] HIG Color (Liquid Glass color)
https://developer.apple.com/design/human-interface-guidelines/color ; [D] MDN `backdrop-filter` https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter ;
[D] MDN `@supports` https://developer.mozilla.org/en-US/docs/Web/CSS/@supports ; [D] MDN `prefers-reduced-transparency`
https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency ; [D] HIG Accessibility
https://developer.apple.com/design/human-interface-guidelines/accessibility . (HIG text read 2026-12-03.)

## What the HIG says ([D], paraphrased)
* Materials separate foreground (text, controls) from background (content) by letting colour pass through, creating hierarchy.
* Apple platforms have two kinds: **Liquid Glass** — a dynamic material forming a *functional layer* for controls and navigation
  (tab bars, sidebars, toolbars) that floats above content — and **standard materials** (blur/vibrancy, e.g. iOS ultra-thin, thin,
  regular, thick) used *within* the content layer.
* **Don't use Liquid Glass in the content layer**; use it sparingly; most system components already adopt it.
* Two variants: **regular** (blurs and adjusts luminosity of the background to keep text legible — default for most components) and
  **clear** (highly translucent, for components over visually rich media). For clear glass over *bright* content, consider a
  **dark dimming layer of 35 % opacity**.
* Thicker (more opaque) materials give better contrast for text and fine detail; thinner ones preserve context.
* Choose materials by semantic purpose, not by the colour they appear to impart — system settings change their appearance.
* Liquid Glass has no inherent colour; apply tint sparingly (status, primary action), and prefer colouring the background of a
  primary action rather than its text.

## Web approximation ([R], our implementation decisions)
| Apple concept | Web mechanism | Our rule |
|---|---|---|
| Functional glass layer | `backdrop-filter: blur(20px) saturate(160%)` over a semi-opaque tint | Only header, sidebar, floating tool palette, popovers. Never on data tables, charts or the image canvas. |
| Regular variant | tint alpha 0.84 (light) / 0.86 (dark); measured minimum 0.82 / 0.85 | Default. Alpha chosen so text passes 4.5:1 over **pure white and pure black** backdrops (see 04 + contrast script). |
| Clear variant | low-alpha tint | **Not used for text** in this app; microscopy images can be any brightness. |
| Dimming layer | extra dark layer under controls over bright media | Image-viewer overlay toolbar uses a 35 % black scrim (HIG figure). |
| Reduce Transparency | `@media (prefers-reduced-transparency: reduce)` | Replace glass with solid `--surface-elevated`. |
| No support | `@supports not (backdrop-filter: blur(1px))` | Same solid fallback; never rely on blur for legibility. |

### Facts about `backdrop-filter` ([D] MDN)
* Applies filters to the area *behind* the element; the element (or its background) must be at least partly transparent to see it.
* Creates a new stacking context and containing block for fixed-position descendants — fixed popovers inside a glass header will be
  positioned relative to the header. Put popovers outside the glass element.
* Safari historically required `-webkit-backdrop-filter`; include both.
* `prefers-reduced-transparency` is **experimental and not Baseline** per MDN (2026-12): treat as progressive enhancement; the
  solid fallback must already be legible on its own.

## Performance cautions ([R], to be measured by Probe/Forge)
* Large blurred areas recomposite whenever content beneath scrolls or animates. Keep glass surfaces small and avoid glass above the
  continuously redrawn image canvas while a pipeline is running.
* Never animate `backdrop-filter` values; animate `opacity`/`transform` only, and not at all under `prefers-reduced-motion: reduce`.
