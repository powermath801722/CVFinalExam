---
name: frontend-architecture
description: Dependency-free ES modules SPA, routing, state, safe DOM (no innerHTML of user data). Use when building UI modules.
---

# frontend-architecture

**Shared by:** frontend-engineer

## When to use
Building UI modules.

## Procedure
ES modules, hash router, one view module per lab, state in a small store; DOM via createElement/textContent (never innerHTML with user data).

## Mathematical definitions
—

## Scientific considerations
—

## Implementation standards
No build step; relative paths; works from any subpath.

## Common mistakes
innerHTML with filenames (XSS); main-thread heavy loops.

## Verification
E2E navigation through all views; CSP without 'unsafe-inline' scripts.

## Sources
MDN

## Examples
js/app.js
