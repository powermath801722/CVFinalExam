---
name: netlify-deployment
description: Static publish, netlify.toml headers, caching, CSP for Wasm, previews, rollback. Use when deploy config and verification.
---

# netlify-deployment

**Shared by:** netlify-deploy

## When to use
Deploy config and verification.

## Procedure
netlify.toml: publish='.', no command; headers for vendor caching, strict page CSP (script-src 'self', no unsafe-eval), a worker-scoped CSP with 'wasm-unsafe-eval' 'unsafe-eval' on /workers/* only (D2: the Embind glue calls new Function), nosniff. The SINGLE_FILE build has no separate .wasm. Verify with `node tools/check-headers.mjs`, `node tools/check-assets.mjs`, curl -I and Console.

## Mathematical definitions
—

## Scientific considerations
—

## Implementation standards
Same headers emulated by tools/serve.mjs locally.

## Common mistakes
Worker CSP without 'unsafe-eval' → EvalError in the OpenCV.js glue (measured, D2); putting 'unsafe-eval' on the page policy; absolute paths.

## Verification
docs/17 checklist.

## Sources
https://docs.netlify.com/routing/headers/

## Examples
netlify.toml
