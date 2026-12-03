// Minimal DOM test double for Node tests (createElementNS, setAttribute, appendChild, textContent) + XML serialiser that
// escapes text/attributes exactly like a real serialiser would. Not a DOM implementation — just enough for render tests.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
class FakeEl {
  constructor(ns, tag) { this.namespaceURI = ns; this.tagName = tag; this.attributes = new Map(); this.children = []; this._text = null; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  appendChild(c) { this.children.push(c); return c; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text ?? this.children.map(c => c.textContent).join(''); }
  querySelectorAll(tag) { const out = []; const walk = (e) => { for (const c of e.children) { if (c.tagName === tag) out.push(c); walk(c); } }; walk(this); return out; }
  get outerHTML() {
    const a = [...this.attributes].map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    const inner = this._text != null ? esc(this._text) : this.children.map(c => c.outerHTML).join('');
    return `<${this.tagName}${this.tagName === 'svg' ? ` xmlns="${this.namespaceURI}"` : ''}${a}>${inner}</${this.tagName}>`;
  }
}
export const fakeDocument = { createElementNS: (ns, tag) => new FakeEl(ns, tag) };
