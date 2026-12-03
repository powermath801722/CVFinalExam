# WebAssembly fundamentals
**Sources:** [D] https://webassembly.org/ ; [D] MDN WebAssembly concepts https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts ;
[D] MDN `WebAssembly.Memory` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory ;
[D] MDN `instantiateStreaming` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static ;
[E] Haas et al. 2017 PLDI doi:10.1145/3062341.3062363 ; [E] Jangda et al. 2019 USENIX ATC.
* Module (compiled code) → Instance (module + imports + memory). Linear memory = one growable ArrayBuffer, 64 KiB pages, never shrinks.
* Streaming compile requires `Content-Type: application/wasm`; otherwise `instantiateStreaming` throws TypeError (fallback: `arrayBuffer()` + `instantiate`).
* SINGLE_FILE builds embed base64 Wasm in JS: no MIME constraint, ~33% larger pre-compression.
* Performance: expect ~1.5× native on average (Jangda 2019), single-threaded unless pthreads + COOP/COEP.
* Example 01 compiles a hand-written minimal Wasm module (no toolchain) and demonstrates `memory.grow` detaching old views.
