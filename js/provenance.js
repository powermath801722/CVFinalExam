// provenance.js — canonical JSON + SHA-256 helpers (ESM, browser + Node 22).
// Owner: Ledger. Contract: docs/architecture.md §4. Rationale: docs/12-reproducibility-and-provenance.md.
//
// canonicalJSON(value): deterministic serialisation — object keys sorted (UTF-16 code-unit order) recursively,
// arrays keep their order, no whitespace. Follows JSON.stringify semantics for primitives (NaN/±Infinity → null,
// undefined/functions/symbols omitted in objects and → null in arrays, sparse-array holes → null, toJSON() honoured,
// e.g. Date → ISO string, invalid Date → null). Typed arrays (not DataView) are serialised as plain number arrays.
// Rejected with TypeError: cycles, BigInt, and every other non-plain object (Map, Set, Blob, ArrayBuffer, DataView,
// RegExp, Error, boxed primitives, class instances) — they have no canonical form, and silently hashing them as "{}"
// would make different configurations collide. Nesting deeper than MAX_CANONICAL_DEPTH throws RangeError.

export const MAX_CANONICAL_DEPTH = 256;

function typeName(v) {
  const c = Object.getPrototypeOf(v)?.constructor;
  return (c && c.name) || Object.prototype.toString.call(v);
}

export function canonicalJSON(value) {
  const stack = [];
  const ser = (v, inArray) => {
    if (v !== null && typeof v === 'object' && typeof v.toJSON === 'function') v = v.toJSON();
    if (v === null) return 'null';
    switch (typeof v) {
      case 'string': return JSON.stringify(v);
      case 'number': return Number.isFinite(v) ? JSON.stringify(v) : 'null';
      case 'boolean': return v ? 'true' : 'false';
      case 'bigint': throw new TypeError('canonicalJSON: BigInt is not serialisable');
      case 'undefined': case 'function': case 'symbol': return inArray ? 'null' : undefined;
      default: break;
    }
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) v = Array.from(v);
    const isArr = Array.isArray(v);
    if (!isArr) {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new TypeError(`canonicalJSON: cannot serialise a ${typeName(v)} (only plain objects, arrays, typed arrays and primitives)`);
    }
    if (stack.includes(v)) throw new TypeError('canonicalJSON: circular structure');
    if (stack.length >= MAX_CANONICAL_DEPTH) throw new RangeError(`canonicalJSON: nesting deeper than ${MAX_CANONICAL_DEPTH} levels`);
    stack.push(v);
    let out;
    if (isArr) {
      const parts = new Array(v.length);
      for (let i = 0; i < v.length; i++) parts[i] = ser(v[i], true); // holes read as undefined → 'null' (as JSON.stringify)
      out = '[' + parts.join(',') + ']';
    } else {
      const parts = [];
      for (const k of Object.keys(v).sort()) {
        const s = ser(v[k], false);
        if (s !== undefined) parts.push(JSON.stringify(k) + ':' + s);
      }
      out = '{' + parts.join(',') + '}';
    }
    stack.pop();
    return out;
  };
  const s = ser(value, false);
  return s === undefined ? undefined : s;
}

async function toBytes(input) {
  if (typeof input === 'string') return new TextEncoder().encode(input);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof Blob !== 'undefined' && input instanceof Blob) return new Uint8Array(await input.arrayBuffer());
  throw new TypeError('sha256Hex: expected Blob, ArrayBuffer, typed array or string');
}

// SHA-256 (crypto.subtle.digest) as lowercase hex. Strings are hashed as UTF-8.
// Typed arrays hash their exact bytes (platform byte order — little-endian on all supported browsers).
export async function sha256Hex(input) {
  const bytes = await toBytes(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const h = new Uint8Array(digest);
  let s = '';
  for (let i = 0; i < h.length; i++) s += h[i].toString(16).padStart(2, '0');
  return s;
}

// Convenience: identity of "the same analysis configuration" (docs/12).
export async function configHash(config) {
  return sha256Hex(canonicalJSON(config));
}
