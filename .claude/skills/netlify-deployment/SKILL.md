---
name: netlify-deployment
description: Static publish, netlify.toml headers, caching, CSP for Wasm, previews, rollback. Use when deploy config and verification.
---

# netlify-deployment

**Shared by:** netlify-deploy

## When to use
Deploy config and verification.

## Procedure
netlify.toml: publish='.', no command; headers for vendor caching, CSP with 'wasm-unsafe-eval', nosniff, application/wasm for *.wasm. Verify with curl -I and Console.

## Mathematical definitions
—

## Scientific considerations
—

## Implementation standards
Same headers emulated by tools/serve.mjs locally.

## Common mistakes
Missing wasm-unsafe-eval → Wasm compile blocked; absolute paths.

## Verification
docs/17 checklist.

## Sources
https://docs.netlify.com/routing/headers/

## Examples
netlify.toml
