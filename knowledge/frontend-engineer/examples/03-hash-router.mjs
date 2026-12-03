// Example 03 — tiny hash router (Juno). Routes like '#/workspace/:imageId?tab=qc'. No dependencies; `win` is injectable for tests.
// Why hash routing: static Netlify hosting with no rewrite rules — the fragment never reaches the server, deep links survive reload.
// Sources: [D] MDN hashchange https://developer.mozilla.org/en-US/docs/Web/API/Window/hashchange_event ;
// [D] MDN URLSearchParams https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams ;
// [D] MDN decodeURIComponent (throws URIError on malformed input) https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/decodeURIComponent
// Test: node --test knowledge/frontend-engineer/examples/03-hash-router.test.mjs

/** Compile '/workspace/:imageId' into a matcher. Params match one non-empty path segment. */
function compile(pattern) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/\/+$/, '').split('/').map(seg => {
    if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; }
    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/') + '/?$');
  return { re, keys };
}

/** Parse a location.hash into { path, query }. '' and '#' → '/'. */
export function parseHash(hash) {
  const raw = (hash || '').replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path.startsWith('/') ? path : '/' + path, query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function createRouter(routes, { win = globalThis.window, notFound = 'notFound' } = {}) {
  const table = Object.entries(routes).map(([pattern, name]) => ({ name, pattern, ...compile(pattern) }));
  const listeners = new Set();
  function resolve(hash) {
    const { path, query } = parseHash(hash);
    for (const r of table) {
      const m = r.re.exec(path);
      if (!m) continue;
      try {
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        return { name: r.name, params, query, path };
      } catch { return { name: notFound, params: {}, query, path, error: 'malformed URL encoding' }; }
    }
    return { name: notFound, params: {}, query, path };
  }
  const emit = () => { const route = resolve(win.location.hash); for (const fn of listeners) fn(route); };
  return {
    resolve,
    /** Build a hash for a named route; params are encoded so ids with '/', '?' or spaces round-trip. */
    href(name, params = {}, query = {}) {
      const r = table.find(t => t.name === name); if (!r) throw new Error('unknown route ' + name);
      const path = r.pattern.replace(/:([A-Za-z_]\w*)/g, (_, k) => {
        if (params[k] == null || params[k] === '') throw new Error(`missing param ${k}`); return encodeURIComponent(params[k]); });
      const qs = new URLSearchParams(query).toString();
      return '#' + path + (qs ? '?' + qs : '');
    },
    navigate(hashOrName, params, query) { win.location.hash = hashOrName.startsWith('#') ? hashOrName : this.href(hashOrName, params, query); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    start() { win.addEventListener('hashchange', emit); emit(); return () => win.removeEventListener('hashchange', emit); },
  };
}

// Usage in the app (js/app.js):
//   const router = createRouter({ '/': 'library', '/workspace/:imageId': 'workspace', '/compare': 'compare', '/archive': 'archive' });
//   router.subscribe(({ name, params, query }) => mountView(name, params, query));   // views render with textContent only
//   router.start();
