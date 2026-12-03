// js/ui/presets.js — the 10 comparable pipelines (METHODS.pipelines) as UI presets; config helpers.
// js/vision/pipeline.js is a UMD file loaded as a classic <script> in index.html → window.MSRLPipeline (pure; cv is only used in the worker).
export const P = () => {
  const p = globalThis.MSRLPipeline;
  if (!p) throw new Error('js/vision/pipeline.js was not loaded (classic script in index.html)');
  return p;
};

const THR = { global: 'Global threshold', otsu: 'Otsu', triangle: 'Triangle', adaptiveMean: 'Adaptive mean', adaptiveGaussian: 'Adaptive Gaussian' };
const INST = { cc: 'Connected components', watershed: 'Watershed' };
export const DEFAULT_PRESET = 'otsu+watershed';
const DESC = {
  global: 'Fixed grey-level cut-off (set with the Threshold value slider).',
  otsu: 'Automatic global threshold that maximises between-class variance (Otsu 1979).',
  triangle: 'Automatic global threshold from the histogram triangle (suited to a dominant background peak).',
  adaptiveMean: 'Per-pixel threshold from the local mean (neighbourhood size and offset C).',
  adaptiveGaussian: 'Per-pixel threshold from a Gaussian-weighted local mean (neighbourhood size and offset C).',
  cc: 'Each connected foreground region becomes one object; touching objects are not split.',
  watershed: 'Splits touching round objects using the distance transform (marker-controlled watershed).',
};

export function presetList() {
  return P().METHODS.pipelines.map(p => ({
    id: p.id, threshold: p.threshold, instance: p.instance,
    label: `${THR[p.threshold]} + ${INST[p.instance]}${p.id === DEFAULT_PRESET ? ' (recommended default)' : ''}`,
    short: `${THR[p.threshold]} + ${INST[p.instance]}`,
    description: `${DESC[p.threshold]} ${DESC[p.instance]}`,
  })).sort((a, b) => (a.id === DEFAULT_PRESET ? -1 : b.id === DEFAULT_PRESET ? 1 : 0));
}
export const presetById = id => presetList().find(p => p.id === id) || null;

export const clone = o => JSON.parse(JSON.stringify(o));

/** Full config of a preset: pipeline defaults + threshold/instance method (global cut-off 100 as in benchmarks/configs.json). */
export function presetConfig(id, { umPerPixel = null, maxSide } = {}) {
  const p = presetById(id) || presetById(DEFAULT_PRESET);
  const c = clone(P().DEFAULT_CONFIG);
  c.threshold.method = p.threshold; c.threshold.value = 100; c.instance.method = p.instance;
  c.calibration.umPerPixel = umPerPixel ?? null;
  if (maxSide) c.maxSide = maxSide;
  return c;
}

/** Preset id a config corresponds to exactly (ignoring calibration), or null (= Custom). */
export function matchPreset(cfg, ref) {
  for (const p of presetList()) {
    const base = presetConfig(p.id);
    base.calibration = { umPerPixel: null };
    const c = clone(cfg); c.calibration = { umPerPixel: null };
    if (ref && ref.maxSide) base.maxSide = ref.maxSide;
    if (JSON.stringify(sortKeys(base)) === JSON.stringify(sortKeys(c))) return p.id;
  }
  return null;
}
function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') return Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys(o[k])]));
  return o;
}

/** Name of the pipeline a (normalised) config describes, e.g. "Otsu + Watershed". */
export function describeConfig(cfg) {
  const t = cfg && cfg.threshold && cfg.threshold.method, i = cfg && cfg.instance && cfg.instance.method;
  const p = presetList().find(x => x.threshold === t && x.instance === i);
  return p ? p.short : `${t || '?'} + ${i || '?'}`;
}

export const getPath = (o, path) => path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
export function setPath(o, path, v) {
  const ks = path.split('.'); const last = ks.pop();
  let cur = o; for (const k of ks) cur = cur[k];
  cur[last] = v;
}
