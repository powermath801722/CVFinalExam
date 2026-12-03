# Safe DOM and Content Security Policy
**Sources:** [D] MDN `Element.innerHTML` — Security considerations https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML#security_considerations ;
[D] MDN `Node.textContent` https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent ; [D] MDN `Document.createElementNS`
https://developer.mozilla.org/en-US/docs/Web/API/Document/createElementNS ; [D] MDN Content Security Policy guide https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP ;
[D] MDN `Content-Security-Policy` header https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy ; [D] OWASP XSS Prevention
Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html .

## Why no innerHTML with user data ([D] MDN)
* Assigning a string to `innerHTML` parses it as HTML. `<script>` elements inserted that way do not execute, **but** other markup
  can run code, e.g. `<img src=x onerror=alert(1)>`. MDN therefore recommends `textContent` for plain text and warns against
  `innerHTML` with any string you don't control.
* In this app "user data" includes **file names, image metadata (EXIF/TIFF tags), imported JSON/CSV, project names, notes** — and
  anything read back from IndexedDB or an imported export package (which may have been edited by someone else).
* `textContent` sets text without parsing; it also is faster than `innerHTML` for text. (`innerText` triggers layout — avoid in loops.)

## Safe building blocks ([R])
```js
export function h(tag, attrs = {}, ...children) {          // tiny element helper, no HTML parsing anywhere
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) throw new Error('attach listeners with addEventListener, not attributes');
    if (k === 'href' && !/^(#|https:|\.\/|\.\.\/)/.test(String(v))) continue;   // no javascript: URLs
    el.setAttribute(k, String(v));
  }
  for (const c of children) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
```
* `el.append(string)` inserts a text node — safe. `setAttribute('href', userValue)` is **not** automatically safe
  (`javascript:` URLs): allow-list schemes.
* SVG: build with `document.createElementNS('http://www.w3.org/2000/svg', 'rect')`; labels via `textContent` on `<text>`/`<title>`.
* Static, developer-authored markup (templates with no data) may use `<template>` + `cloneNode(true)`; fill data with `textContent`.
* Downloads: build files with `new Blob([...])` + `URL.createObjectURL`; revoke the URL afterwards.

## CSP basics ([D] MDN, applied [R])
* CSP is delivered as an HTTP header (Netlify `[[headers]]`), restricting where scripts, styles, images, workers etc. may load from.
  Inline `<script>` and `eval` are blocked unless explicitly allowed — another reason to keep all JS in files.
* WebAssembly compilation needs `'wasm-unsafe-eval'` in `script-src` (instead of the much broader `'unsafe-eval'`) [D].
  **Project exception (measured, `docs/decision-log.md` D2):** OpenCV.js's Embind bindings use `new Function`, so with
  `'wasm-unsafe-eval'` alone the worker failed with `EvalError` in Chromium. Decision: the **page** policy stays strict; only the
  same-origin worker script's response carries `'wasm-unsafe-eval' 'unsafe-eval'` (the worker never evaluates user input).
* Page policy shape (owner: Harbor, who sets the authoritative headers in `netlify.toml` — check there, not here):
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; worker-src 'self'; connect-src 'self';
  object-src 'none'; base-uri 'none'; frame-ancestors 'none'` (as in `netlify.toml`; no `'wasm-unsafe-eval'` on the page, no `form-action`)
  — `blob:` for previews of local files; no third-party origins (privacy rule: no analytics, no CDNs). [R]
* `style-src 'self'` forbids `<style>` blocks and `style="…"` attributes in HTML, but setting `el.style.width = …` from JS (CSSOM) is
  allowed. Prefer classes + CSS custom properties.
* Test the policy with `Content-Security-Policy-Report-Only` first; violations appear in the DevTools console.

> Updated in Step 11 (audit M11), 2026-12-03: the page policy above previously listed `'wasm-unsafe-eval'`, `base-uri 'self'` and `form-action 'self'`; the deployed page CSP has none of these (D2). Only the worker script response carries `'wasm-unsafe-eval' 'unsafe-eval'`.
