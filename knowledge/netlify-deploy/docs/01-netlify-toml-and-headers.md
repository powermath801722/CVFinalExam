# netlify.toml and custom headers for a build-free static site
**Sources:** [D] File-based configuration https://docs.netlify.com/configure-builds/file-based-configuration/ (redirects to https://docs.netlify.com/build/configure-builds/file-based-configuration/) ;
[D] Custom headers https://docs.netlify.com/routing/headers/ (redirects to https://docs.netlify.com/manage/routing/headers/) ;
[D] TOML array of tables https://toml.io/en/v1.0.0#array-of-tables ; [measured] examples 01–03 in this folder.

## What the file controls (for this project)
* `netlify.toml` lives at the repository root (base directory) and is version-controlled with the code, so a deploy's
  configuration is reproducible from the commit [D]. It can hold build settings, deploy contexts, redirects, headers,
  functions and dev settings; we use only `[build]` and `[[headers]]`.
* `[build] publish = "."` and an empty `command`: there is nothing to compile; Netlify uploads the repository files as-is.
  No environment variables, no functions, no redirects to other services (architecture invariant, CLAUDE.md).

## Header rules — syntax facts [D]
* Two ways: a `_headers` file in the publish directory, or `[[headers]]` tables in `netlify.toml` (TOML array of tables).
  We use **one** mechanism (`netlify.toml`) so there is a single source of truth.
* Each rule: `for = "<path pattern>"` plus a `[headers.values]` map. Header names are case-insensitive.
* Path patterns: `*` wildcard matches any characters; `:placeholder` only at the start of a segment, matching one segment;
  wildcard and placeholder cannot share a segment. Header path matching differs from redirect splats.
* Multi-value headers in TOML are written as a `'''multi-line'''` string; Netlify collapses them into one comma-joined value.
* Headers declared in `netlify.toml`/`_headers` are **global for all deploy contexts**; per-branch headers need the
  documented workaround of copying a context-specific `_headers` file during a build command (not applicable to us: no build).
* Headers only apply to files Netlify serves from its own store — not to proxied content or functions.
* Netlify ignores attempts to set some headers it controls itself, including `Content-Encoding`, `Content-Length`,
  `Date`, `Server`, `Location`, `Set-Cookie`, `Transfer-Encoding` (list in the headers doc).

## Overlapping rules — the trap [U] → [R]
The headers doc does not say what happens when two matching rules set the **same** header (e.g. `"/*"` sets
`Cache-Control: max-age=0` and `"/vendor/*"` sets `immutable`). Do not depend on undocumented merge order.
**Rule [R]:** make rules disjoint per header name — generic headers (nosniff, Referrer-Policy, Permissions-Policy) on `"/*"`;
`Cache-Control` and CSP only on specific paths (`/`, `/index.html`, `/js/*`, `/css/*`, `/workers/*`, `/vendor/*`).
Example 02 prints a WARNING when a config violates this, and example 03 checks the real result with curl after deploy.

## Local emulation (example 02)
`tools/serve.mjs` (Harbor deliverable) should reuse the parser/matcher in `examples/02-header-server.mjs`: it reads the same
`netlify.toml`, so local tests and production share one header definition. Limits: no compression, no CDN caching, the merge
of overlapping rules is a guess (later wins + warning). Measured run: 8 rules parsed, 10/10 fetch checks PASS (incl. 404), overlap detector fires on a bad config.
