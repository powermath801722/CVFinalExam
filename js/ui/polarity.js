// js/ui/polarity.js — the single place that interprets image polarity metadata.
// Metadata stores one of the two select labels (or '' / 'unknown'). Comparison is an EXACT match on a normalised label,
// never a substring test: "Bright objects on dark" contains the word "dark" but means the opposite of "Dark objects on bright".
export const POLARITY_BRIGHT = 'Bright objects on dark';
export const POLARITY_DARK = 'Dark objects on bright';
const norm = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const TABLE = new Map([
  [norm(POLARITY_BRIGHT), 'bright-on-dark'], ['bright-on-dark', 'bright-on-dark'],
  [norm(POLARITY_DARK), 'dark-on-bright'], ['dark-on-bright', 'dark-on-bright'],
]);
/** → 'bright-on-dark' | 'dark-on-bright' | 'unknown' */
export const polarityOf = meta => TABLE.get(norm(meta && meta.polarity)) || 'unknown';
/** True only for dark objects on a bright background: the pipeline expects bright objects, so such images need Invert. */
export const needsInvert = meta => polarityOf(meta) === 'dark-on-bright';
