// js/router.js — hash router (docs/architecture.md §6, extended by D7 pickers). Owner: Juno.
// Hash form: #/name/param#anchor  (the second # is an in-view anchor, e.g. #/archive#export).
export const ROUTES = [
  { name: 'projects', pattern: /^\/?$/ },
  { name: 'project', pattern: /^\/project\/([^/]+)$/ },
  { name: 'analyze', pattern: /^\/analyze(?:\/([^/]*))?$/ },
  { name: 'compare', pattern: /^\/compare(?:\/([^/]*))?$/ },
  { name: 'edges', pattern: /^\/edges(?:\/([^/]*))?$/ },
  { name: 'morphometry', pattern: /^\/morphometry(?:\/([^/]*))?$/ },
  { name: 'qc', pattern: /^\/qc(?:\/([^/]*))?$/ },
  { name: 'quant', pattern: /^\/quant(?:\/([^/]*))?$/ },
  { name: 'validate', pattern: /^\/validate(?:\/([^/]*))?$/ },
  { name: 'archive', pattern: /^\/archive$/ },
  { name: 'howitworks', pattern: /^\/how-it-works$/ },
  { name: 'learn', pattern: /^\/learn(?:\/([^/]*))?$/ },
  { name: 'resources', pattern: /^\/resources$/ },
  { name: 'troubleshooting', pattern: /^\/troubleshooting$/ },
];

export function parseHash(hash = location.hash) {
  let s = String(hash || '').replace(/^#/, '');
  let anchor = '';
  const i = s.indexOf('#');
  if (i >= 0) { anchor = s.slice(i + 1); s = s.slice(0, i); }
  if (s === '') s = '/';
  for (const r of ROUTES) {
    const m = r.pattern.exec(s);
    if (m) {
      let id = m[1] === undefined ? '' : m[1];
      try { id = decodeURIComponent(id); } catch { /* keep raw */ }
      return { name: r.name, id, anchor, hash: String(hash || '#/') };
    }
  }
  return { name: 'notfound', id: '', anchor, hash: String(hash || '') };
}

export const href = (name, id = '', anchor = '') => {
  const base = name === 'projects' ? '#/' : `#/${name}${id ? '/' + encodeURIComponent(id) : ''}`;
  return anchor ? `${base}#${anchor}` : base;
};

export class Router {
  constructor(onRoute) { this.onRoute = onRoute; this.current = null; this._h = () => this.resolve(); }
  start() { window.addEventListener('hashchange', this._h); this.resolve(); }
  stop() { window.removeEventListener('hashchange', this._h); }
  resolve() { this.current = parseHash(); return this.onRoute(this.current); }
  go(hash) { if (location.hash === hash) this.resolve(); else location.hash = hash; }
}
