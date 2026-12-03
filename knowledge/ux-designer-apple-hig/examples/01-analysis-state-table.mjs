// Example 01 — full state table for the analysis workflow (Wren). Each state: what the user sees (message), how it is
// announced (live region politeness), what they can do next, and which states it may move to. The self-check at the bottom
// verifies the table is complete and every transition target exists.
// Run: node knowledge/ux-designer-apple-hig/examples/01-analysis-state-table.mjs
// Principles: HIG Feedback/Progress indicators (determinate when possible, keep moving, explain stalls, Cancel when harmless);
// WCAG 4.1.3 Status Messages (polite status, assertive only for errors). [D] + [R]
export const STATES = {
  loading: {
    message: 'Opening MicroScope Research Lab…', indicator: 'skeleton placeholders (no blank screen)', live: 'status',
    nextActions: ['Wait (usually < 1 s)'], disabled: ['everything except navigation'],
    to: ['initialisingEngine', 'error'] },
  initialisingEngine: {
    message: 'Preparing the image engine (OpenCV.js, runs only on this device)…', indicator: 'indeterminate spinner in status bar',
    live: 'status', nextActions: ['Browse Library', 'Import images (queued until ready)'],
    disabled: ['Run analysis — reason shown: "Image engine is still starting"'],
    to: ['ready', 'error', 'storageWarning'] },
  ready: {
    message: 'Ready. Select an image and a method to analyse.', indicator: 'none', live: 'status',
    nextActions: ['Import images', 'Choose method', 'Run analysis'], disabled: [],
    to: ['processing', 'storageWarning'] },
  processing: {
    message: 'Segmenting — Otsu threshold (stage 3 of 6)', indicator: 'determinate bar k/n stages + stage name', live: 'status (stage changes only)',
    nextActions: ['Cancel (no stored data is lost)', 'Keep browsing other modules'], disabled: ['Run analysis (one job at a time)'],
    to: ['completed', 'cancelled', 'error', 'stalled'] },
  stalled: {
    message: 'This step is taking longer than expected (no progress for 20 s).', indicator: 'bar stops; warning icon + text',
    live: 'status', nextActions: ['Keep waiting', 'Cancel and restart engine', 'Try a smaller image / lower resolution'],
    disabled: [], to: ['processing', 'cancelled', 'error'] },
  completed: {
    message: 'Analysis complete: 143 objects measured (units: pixels — not calibrated).', indicator: 'check icon + summary', live: 'status',
    nextActions: ['Review overlay', 'Open measurements table', 'Save to archive', 'Export package'], disabled: [],
    to: ['ready', 'processing', 'storageWarning'] },
  cancelled: {
    message: 'Analysis cancelled. Your images and saved analyses are unchanged; the unfinished result was discarded.',
    indicator: 'neutral info icon', live: 'status', nextActions: ['Adjust parameters', 'Run again'], disabled: [],
    to: ['initialisingEngine', 'ready'] }, // cancel = terminate + respawn worker → brief re-initialisation
  error: {
    message: 'The analysis could not finish: the image engine ran out of memory on a 12000×9000 image.',
    indicator: 'error icon + text (never colour alone)', live: 'alert',
    nextActions: ['Restart engine', 'Downscale image and retry', 'Copy error details'], disabled: ['Run analysis until engine restarted'],
    to: ['recovery', 'initialisingEngine'] },
  storageWarning: {
    message: 'Browser storage is 85 % full. Data in this browser can be evicted — export your archive.', indicator: 'persistent banner, not a modal',
    live: 'status', nextActions: ['Export archive', 'Delete old analyses', 'Request persistent storage', 'Dismiss for this session'],
    disabled: [], to: ['ready', 'processing', 'completed'] },
  recovery: {
    message: 'Recovered after an engine restart. Last saved parameters restored; the interrupted run was not saved.',
    indicator: 'info banner with details disclosure', live: 'status', nextActions: ['Run again', 'Review restored parameters'],
    disabled: [], to: ['ready', 'processing'] },
};

// ---- self-check (runs only when executed directly) ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const required = ['loading', 'initialisingEngine', 'ready', 'processing', 'completed', 'cancelled', 'error', 'storageWarning', 'recovery'];
  const problems = [];
  for (const s of required) if (!STATES[s]) problems.push(`missing state ${s}`);
  for (const [name, s] of Object.entries(STATES)) {
    if (!s.message || !s.nextActions?.length) problems.push(`${name}: needs message and ≥1 next action`);
    for (const t of s.to) if (!STATES[t]) problems.push(`${name} → unknown ${t}`);
    if (s.live === 'alert' && name !== 'error') problems.push(`${name}: only errors may be assertive`);
  }
  // reachability from 'loading'
  const seen = new Set(['loading']), q = ['loading'];
  while (q.length) for (const t of STATES[q.shift()].to) if (!seen.has(t)) { seen.add(t); q.push(t); }
  for (const s of Object.keys(STATES)) if (!seen.has(s)) problems.push(`${s} unreachable`);
  console.table(Object.fromEntries(Object.entries(STATES).map(([k, v]) => [k, { live: v.live, next: v.nextActions[0], to: v.to.join(',') }])));
  console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : `OK: ${Object.keys(STATES).length} states, all reachable, all have message + next action`);
}
// Verified: ran with node v22.23.5 on 2026-12-03. Output (table omitted): "OK: 10 states, all reachable, all have message + next action"
