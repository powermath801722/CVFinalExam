---
name: ux-accessibility
description: HIG flows, states, progressive disclosure, keyboard, WCAG 2.2 AA. Use when flows, states, interaction, accessibility.
---

# ux-accessibility

**Shared by:** frontend-engineer, ux-designer-apple-hig, ui-designer-apple-liquid-glass

## When to use
Flows, states, interaction, accessibility.

## Procedure
Define every state (loading, initialising OpenCV, ready, processing, done, cancelled, error, storage warning, recovery) with a next action; progressive disclosure for parameters; keyboard paths; aria-live status.

## Mathematical definitions
—

## Scientific considerations
Use precise scientific terms with tooltips.

## Implementation standards
WCAG 2.2 AA.

## Common mistakes
Dead-end error states; destructive actions without confirmation.

## Verification
Keyboard-only E2E pass; axe-like checks for labels.

## Sources
Apple HIG; WCAG 2.2

## Examples
knowledge/ux-designer-apple-hig/examples/
