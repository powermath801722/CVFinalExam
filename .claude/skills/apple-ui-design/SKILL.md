---
name: apple-ui-design
description: Apple-inspired visual language: materials, typography, spacing, motion, dark mode. Use when visual design.
---

# apple-ui-design

**Shared by:** frontend-engineer, ui-designer-apple-liquid-glass

## When to use
Visual design.

## Procedure
Tokens on :root (light) and dark; translucent 'glass' panels with backdrop-filter and solid fallback; SF-like system font stack; 8-pt spacing; restrained motion with prefers-reduced-motion.

## Mathematical definitions
Contrast ≥ 4.5:1 text, 3:1 UI.

## Scientific considerations
Data colours must stay distinguishable.

## Implementation standards
css/app.css only.

## Common mistakes
Glass over images reducing contrast; colour-only status.

## Verification
Contrast check in test results.

## Sources
Apple HIG (materials, color, typography)

## Examples
knowledge/ui-designer-apple-liquid-glass/examples/
