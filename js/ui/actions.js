// js/ui/actions.js — multi-step actions shared by views: bundled samples, export, import, label-file import.
import * as db from '../db.js';
import { sha256Hex } from '../provenance.js';
import { pngBlobToLabels, labelsToPngBlob, resampleLabelsNearest } from '../labels.js';
import { binaryToInstances } from '../validation.js';
import { prepareImageFile } from './images.js';
import { download, safeFileName, dateStamp, fmt, plural } from './dom.js';

export const SAMPLE_PROJECT_NAME = 'Nuclei demo (synthetic)';

async function fetchBlob(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load ${url} (HTTP ${r.status})`);
  return r.blob();
}

/** Import the bundled synthetic samples (+ exact ground-truth masks as annotations) into a project. */
export async function addSamples(projectId, onProgress = () => {}) {
  const manifest = await (await fetch('samples/MANIFEST.json')).json();
  const dir = manifest.directory || 'synthetic';
  const existing = new Map((await db.listImages(projectId)).map(i => [i.sha256, i]));
  const added = [];
  let i = 0;
  for (const m of manifest.images) {
    i++; onProgress(i, manifest.images.length);
    const imgBlob = await fetchBlob(`samples/${dir}/${m.file}`);
    const prep = await prepareImageFile(new File([imgBlob], m.file));
    if (existing.has(prep.sha256)) continue;
    const mod = m.params && m.params.modality === 'fluorescence' ? 'Fluorescence' : 'Brightfield';
    const rec = await db.addImage({
      projectId, blob: prep.blob, name: m.file, width: prep.width, height: prep.height,
      metadata: {
        modality: mod, polarity: m.polarity === 'dark-on-bright' ? 'Dark objects on bright' : 'Bright objects on dark',
        notes: `Synthetic: condition “${m.condition}”, seed ${m.seed}, ${m.n_objects} objects`, synthetic: true,
      },
    });
    const labelsBlob = await fetchBlob(`samples/${dir}/${m.labels}`);
    await db.saveAnnotation({ imageId: rec.id, labelsBlob, width: m.width, height: m.height, source: 'synthetic-ground-truth', annotator: 'generator (exact by construction)', note: `SYNTHETIC ground truth, ${m.n_objects} objects` });
    added.push(rec);
  }
  return added;
}

export async function createSampleProject(onProgress) {
  const p = await db.createProject({ name: SAMPLE_PROJECT_NAME, description: 'Computer-generated images with exact ground-truth masks. Not real microscopy.' });
  const added = await addSamples(p.id, onProgress);
  return { project: p, images: added };
}

/** Export one project as {slug}-{date}.msrl.json. Throws db errors (ExportTooLargeError, IntegrityError, …). */
export async function exportToFile(projectId, name) {
  const [imgs, ans] = [await db.listImages(projectId), await db.listAnalyses({ projectId })];
  const exps = typeof db.listExperiments === 'function' ? (await db.listExperiments({ projectId }).catch(() => [])).length : 0;
  const blob = await db.exportProject(projectId);
  download(blob, `${safeFileName(name)}-${dateStamp()}.msrl.json`);
  return { images: imgs.length, analyses: ans.length, size: blob.size, text: `Exported ${plural(imgs.length, 'image')}, ${plural(ans.length, 'analysis', 'analyses')}${exps ? `, ${plural(exps, 'Edge Lab experiment')}` : ''} (${fmt.bytes(blob.size)}). Keep this file — browser storage can be cleared.` };
}

export async function importFromFile(file) {
  const id = await db.importProject(file);
  const [p, imgs, ans] = [await db.getProject(id), await db.listImages(id), await db.listAnalyses({ projectId: id })];
  return { id, project: p, text: `Imported “${p.name}”: ${plural(imgs.length, 'image')}, ${plural(ans.length, 'analysis', 'analyses')}. All hashes verified.` };
}

/**
 * Decode a user-supplied reference mask PNG into an instance label image.
 * Returns { labels, width, height, note, kind: 'labels'|'binary' }. Throws the named UnsupportedPngError / InvalidPngError.
 */
export async function readReferenceMask(file) {
  const r = await pngBlobToLabels(file, { mode: 'auto' });
  let { labels } = r, note = '', kind = 'labels';
  if (r.mode === 'grey') {
    const ids = r.ids || [];
    const binary = ids.length <= 1;
    if (binary) {
      labels = binaryToInstances(labels, r.width, r.height, { mode: 'binary' });
      let k = 0; for (const v of labels) if (v > k) k = v;
      note = `Converted a binary mask to ${k} objects using 8-connectivity. Touching objects may be merged.`;
      kind = 'binary';
    } else {
      labels = new Int32Array(labels);
      note = `Grey-value mask: each of the ${ids.length} grey values is one object id.`;
    }
  }
  return { labels, width: r.width, height: r.height, note, kind };
}

export { resampleLabelsNearest, labelsToPngBlob, sha256Hex };
