---
name: scientific-visualization
description: Honest charts: histograms, SuperPlots, overlays, colour maps, labelled error bars. Use when charts, overlays, colour maps.
---

# scientific-visualization

**Shared by:** statistics-expert, frontend-engineer, ux-designer-apple-hig, ui-designer-apple-liquid-glass

## When to use
Charts, overlays, colour maps.

## Procedure
Histogram (Freedman–Diaconis), SuperPlot, scatter; overlays with colour-blind-safe palette; label every axis/unit/error bar; provide a data table alternative.

## Mathematical definitions
FD bin width 2·IQR·n^(−1/3).

## Scientific considerations
Charts must show replicate structure and n.

## Implementation standards
Dependency-free SVG in `js/ui/charts.js`.

## Common mistakes
Truncated axes for counts; rainbow colour maps; unlabeled error bars.

## Verification
Visual review by Wren + Sable; a11y check for chart text alternatives.

## Sources
Lord 2020; Cumming 2007

## Examples
js/ui/charts.js
