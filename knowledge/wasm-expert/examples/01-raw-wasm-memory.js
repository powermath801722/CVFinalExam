// Example 01 — build a tiny Wasm module by hand (bytes), instantiate it, and show linear-memory growth detaching views.
// Module: (memory (export "mem") 1) (func (export "sum") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add)
const bytes = new Uint8Array([0,97,115,109,1,0,0,0, 1,7,1,96,2,127,127,1,127, 3,2,1,0, 5,3,1,0,1,
  7,13,2,3,109,101,109,2,0,3,115,117,109,0,0, 10,9,1,7,0,32,0,32,1,106,11]);
(async () => {
  console.log('valid module:', WebAssembly.validate(bytes));
  const { instance } = await WebAssembly.instantiate(bytes);
  const { sum, mem } = instance.exports;
  console.log('sum(2,40) =', sum(2, 40));
  const view = new Uint8Array(mem.buffer); console.log('pages:', mem.buffer.byteLength / 65536, 'view length', view.length);
  mem.grow(3);
  console.log('after grow → pages:', mem.buffer.byteLength / 65536, '| old view length (detached):', view.length);
})();
