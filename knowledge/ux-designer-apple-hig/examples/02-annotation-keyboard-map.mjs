// Example 02 — keyboard map for the annotation canvas (Wren). The canvas is ONE tab stop (role="application" is NOT used;
// we use a focusable <canvas tabindex="0" aria-describedby="shortcut-sheet"> plus a visible status line). Single-character
// shortcuts are active ONLY while the canvas has focus (WCAG 2.2 SC 2.1.4). Every drag action has a keyboard/click path
// (SC 2.5.7). Tab/Shift+Tab always leave the canvas (SC 2.1.2). Esc backs out one level.
// Sources: [D] https://www.w3.org/TR/WCAG22/ ; [D] https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/ ;
// [D] HIG Undo and redo (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z) https://developer.apple.com/design/human-interface-guidelines/undo-and-redo
// Run: node knowledge/ux-designer-apple-hig/examples/02-annotation-keyboard-map.mjs
export const KEYMAP = [
  // key (KeyboardEvent.key, Mod = Cmd on macOS / Ctrl elsewhere), scope, action, mouse-free alternative to
  { key: 'Tab',            scope: 'global', action: 'Leave canvas to next control (never trapped)' },
  { key: 'Escape',         scope: 'canvas', action: 'Cancel current polygon → deselect → exit to Select mode (one level per press)' },
  { key: 'v',              scope: 'canvas', action: 'Select tool' },
  { key: 'p',              scope: 'canvas', action: 'Polygon tool (click vertices; no drag needed)' },
  { key: 'b',              scope: 'canvas', action: 'Brush tool' },
  { key: 'e',              scope: 'canvas', action: 'Eraser tool' },
  { key: 'h',              scope: 'canvas', action: 'Pan (hand) tool' },
  { key: 'ArrowKeys',      scope: 'canvas', action: 'Move keyboard cursor 1 px (Shift: 10 px); in Select mode move selected object', alt: 'drag' },
  { key: 'Enter',          scope: 'canvas', action: 'Polygon: add vertex at keyboard cursor; Select: select object under cursor', alt: 'click' },
  { key: 'Shift+Enter',    scope: 'canvas', action: 'Close polygon and commit annotation', alt: 'double-click' },
  { key: 'Backspace',      scope: 'canvas', action: 'Polygon: remove last vertex' },
  { key: 'Delete',         scope: 'canvas', action: 'Delete selected objects (undoable, no alert)' },
  { key: 'n',              scope: 'canvas', action: 'Select next object (reading order); Shift+n previous', alt: 'click object' },
  { key: 'm',              scope: 'canvas', action: 'Merge selected objects (undoable)' },
  { key: '[',              scope: 'canvas', action: 'Brush size −1 px', alt: 'drag slider' },
  { key: ']',              scope: 'canvas', action: 'Brush size +1 px', alt: 'drag slider' },
  { key: 'o',              scope: 'canvas', action: 'Toggle overlay visibility' },
  { key: '+',              scope: 'canvas', action: 'Zoom in (about keyboard cursor)', alt: 'pinch/wheel' },
  { key: '-',              scope: 'canvas', action: 'Zoom out' },
  { key: '0',              scope: 'canvas', action: 'Fit image to view' },
  { key: 'Mod+z',          scope: 'canvas', action: 'Undo (label names the action, e.g. "Undo Merge 14+15")' },
  { key: 'Mod+Shift+z',    scope: 'canvas', action: 'Redo' },
  { key: '?',              scope: 'canvas', action: 'Show shortcut sheet (dialog; Esc closes; focus returns to canvas)' },
];
// Keys we must NOT bind because browsers or assistive tech use them [R]:
export const RESERVED = ['Mod+l', 'Mod+f', 'Mod+w', 'Mod+t', 'Mod+r', 'F6', 'Mod+Tab', 'Alt+ArrowLeft', 'Alt+ArrowRight', 'Space'];
// (Space is left to native button activation and to screen-reader browse/focus mode conventions; pan uses 'h'.)

export function matches(map, e) {         // tiny dispatcher helper usable in the app
  const mod = e.metaKey || e.ctrlKey;
  // Shift is spelled out only with Mod or for named keys; for printable keys Shift is already in e.key ('?', 'N').
  const k = (mod ? 'Mod+' : '') + (e.shiftKey && (mod || e.key.length > 1) ? 'Shift+' : '') + (mod ? e.key.toLowerCase() : e.key);
  return map.find(m => m.key === k || (m.key === 'ArrowKeys' && e.key.startsWith('Arrow')));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = [];
  const keys = KEYMAP.map(m => m.key);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (dup.length) problems.push('duplicate bindings: ' + dup);
  for (const r of RESERVED) if (keys.includes(r)) problems.push('binds reserved key ' + r);
  for (const m of KEYMAP) if (m.key.length === 1 && m.scope !== 'canvas') problems.push(`single-char ${m.key} must be canvas-scoped (SC 2.1.4)`);
  if (!KEYMAP.some(m => m.key === 'Tab' && /never trapped/.test(m.action))) problems.push('no documented exit (SC 2.1.2)');
  const dragAlts = KEYMAP.filter(m => m.alt === 'drag' || m.alt === 'drag slider').length;
  console.log(`${KEYMAP.length} bindings, ${KEYMAP.filter(m => m.key.length === 1).length} single-character (all canvas-scoped), ${dragAlts} drag alternatives`);
  console.log('dispatch Mod+z →', matches(KEYMAP, { key: 'z', ctrlKey: true, metaKey: false, shiftKey: false }).action);
  console.log('dispatch Mod+Shift+Z →', matches(KEYMAP, { key: 'Z', ctrlKey: false, metaKey: true, shiftKey: true }).action);
  console.log('dispatch Shift+Enter →', matches(KEYMAP, { key: 'Enter', ctrlKey: false, metaKey: false, shiftKey: true }).action);
  console.log('dispatch ArrowLeft →', matches(KEYMAP, { key: 'ArrowLeft', ctrlKey: false, metaKey: false, shiftKey: false }).key);
  console.log(problems.length ? 'PROBLEMS: ' + problems.join('; ') : 'OK: no duplicates, no reserved keys, SC 2.1.4 scoping respected');
}
// Verified: ran with node v22.23.5 on 2026-12-03. Output:
//   23 bindings, 14 single-character (all canvas-scoped), 3 drag alternatives
//   dispatch Mod+z → Undo ... | Mod+Shift+Z → Redo | Shift+Enter → Close polygon and commit annotation | ArrowLeft → ArrowKeys
//   OK: no duplicates, no reserved keys, SC 2.1.4 scoping respected
