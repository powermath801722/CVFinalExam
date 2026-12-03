# Example 03 — decision-log entry: SINGLE_FILE opencv.js vs separate .wasm
**Sources:** [measured] `vendor/opencv-4.12.0/opencv.js` (commands below, run 2026-12-03, Node 22.23.5) ;
[D] MDN `WebAssembly.instantiateStreaming` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static ;
[D] Netlify headers https://docs.netlify.com/routing/headers/ ; [D] docs/17 ; knowledge/wasm-expert/docs/01 ; docs/team-protocol.md §2.6.

Format for `docs/decision-log.md`: **ID · date · decider · question · options · evidence (ranked) · decision · trade-off · revisit when · informed**.

---

### DL-003 · 2026-12-03 · Atlas (with Forge, Harbor) — Ship OpenCV.js as a SINGLE_FILE build or split JS + .wasm?

**Options**
* **A. SINGLE_FILE** (current vendored `opencv.js`, Wasm embedded as base64).
* **B. Split build** (`opencv.js` glue + `opencv_js.wasm`, served as `application/wasm`, streaming compile).

**Evidence (ranked: measured > peer-reviewed > docs > judgement)**
1. *[measured]* Vendored file: 10,872,779 bytes. It embeds one base64 Wasm payload: 10,647,536 chars → 7,985,650 bytes, magic
   `0061736d`, `WebAssembly.validate` = true. Glue without payload: 225,243 bytes.
2. *[measured]* Transfer size if compressed (Node zlib, gzip level 9 / brotli default):

   | Variant | gzip-9 | brotli |
   |---|---|---|
   | A. single file | 3,506,028 B | 2,548,135 B |
   | B. wasm + glue | 2,529,420 B | 1,867,011 B |
   | A − B | +976,608 B (+39%) | +681,124 B (+36%) |
   (Netlify's own CDN compression settings may differ; verify `content-encoding` on a Deploy Preview.)
3. *[D]* Streaming compilation (`instantiateStreaming`) requires `Content-Type: application/wasm`; a SINGLE_FILE build decodes base64 and
   compiles from bytes instead, so it has no MIME dependency but cannot stream-compile.
4. *[measured]* Both variants need CSP `'wasm-unsafe-eval'`; this build additionally needs `'unsafe-eval'` in the worker (Embind
   `new Function`) — knowledge/netlify-deploy/docs/02. Not affected by A vs B.
5. *[judgement, U]* We vendor a prebuilt artifact; no Emscripten toolchain is available in the sandbox to produce and test B, and
   a self-built B would need its own verification (API surface, version string) before use.

**Decision:** **A (SINGLE_FILE)** for now.

**Trade-off accepted:** ≈0.7–1.0 MB more compressed transfer on the **first** visit (then cached `immutable` for a year) and no streaming
compile, in exchange for one file, no MIME/locateFile path issues inside the worker, and an already-verified artifact (4.12.0, SHA-256 in
`vendor/opencv-4.12.0/SHA256`).

**Revisit when:** a verified split 4.12+ build is available (official or reproducibly built + tested), or measured first-load time on a
Deploy Preview exceeds the performance budget in docs/15.

**Informed:** Forge (owner of loading), Harbor (headers: keep `/*.wasm` → `application/wasm` rule ready for B), Probe (first-load benchmark).

---

## Commands that produced the numbers
```bash
node -e "const s=require('fs').readFileSync('vendor/opencv-4.12.0/opencv.js','latin1');const i=s.indexOf('AGFzbQ');let j=i;
while(s.charCodeAt(j)!==34)j++;const b=Buffer.from(s.slice(i,j),'base64');console.log(s.length,j-i,b.length,WebAssembly.validate(b))"
# → 10872779 10647536 7985650 true   (compression figures: same script + zlib.gzipSync(level 9) / zlib.brotliCompressSync)
```
