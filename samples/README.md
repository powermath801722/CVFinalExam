# Samples: SYNTHETIC images with exact ground truth

> **Every image in this folder is SYNTHETIC.** These are computer-generated "nuclei", not photographs of cells.
> Metrics measured on them describe how a method behaves in the simulator's world. They say nothing about biology,
> and they do not show that a method works on real microscopy. This is a research and education tool, not a diagnostic device.

## Contents

`synthetic/` holds one image per condition (seed 1, 512 × 512 px). Each image has a ground-truth file next to it:

| Condition | Change from baseline |
|---|---|
| `baseline` | 40 nuclei, 200 photons/px at full signal, flat illumination, no clustering, PSF σ 0.8 px |
| `dense` / `sparse` | 90 / 15 nuclei |
| `noisy` / `very-noisy` | 50 / 15 photons (more Poisson shot noise) |
| `uneven-illumination` | radial fall-off, corners at 40 % of the centre |
| `touching` | 60 % of nuclei placed in contact with an existing nucleus (clusters) |
| `blurred` | extra Gaussian blur σ = 3 px |
| `brightfield-like` | **inverted polarity**: dark nuclei on a bright background |
| `jpeg-artifact` | the baseline image saved as JPEG at quality 60, with the same labels |

Files:
* `<condition>_s<seed>.png`: an 8-bit single-channel (grayscale) PNG. The `jpeg-artifact` image is a `.jpg`.
* `<condition>_s<seed>_labels.png`: the ground-truth **instance labels** as an RGBA PNG. Each nucleus has its own id, encoded as
  `id = R + 256·G + 65536·B` with `A = 255`, and `0` is background. This is the `js/labels.js` encoding from
  `docs/architecture.md` §4. Ids run from 1 to `n_objects`.
* `MANIFEST.json` (one folder up): one entry per image with the file names, condition, seed, every generator parameter, `n_objects`,
  `n_touching`, `polarity`, SHA-256 of the image and the labels, the licence, and the generator command and versions.

The ground truth is exact *by construction*, because the generator draws the masks first and renders the image from them.
Real reference annotations are different: people disagree, mostly about boundaries and touching objects
(Coelho et al. 2009, docs/19 #37), so expect lower agreement on real data.

## Provenance and licence

* Generator: `tests/fixtures/generate.py`, a simplified SIMCEP-style simulator. The SIMCEP idea is from Lehmussola et al. 2007,
  IEEE TMI, doi:10.1109/TMI.2007.896925 (docs/19 #36). This is not SIMCEP itself. The nuclei are perturbed ellipses with
  per-nucleus brightness and smooth texture, followed by a Gaussian PSF, a multiplicative illumination field, Poisson shot noise
  plus Gaussian read noise, and 8-bit quantisation.
* Licence: **MIT (generated)**, the same as the repository. No third-party data is included.
* Regenerate: `python3 tests/fixtures/generate.py` (needs numpy and opencv-python). With the same numpy and OpenCV versions the output
  is byte-identical. The versions are recorded in the manifest.
* Verify: run `python3 tests/fixtures/generate.py --check` (checks the SHA-256 of every file against `MANIFEST.json`) or
  `node --test tests/validation.test.mjs`.

## Validation set (not bundled)

`python3 tests/fixtures/generate.py --validation` writes 78 images to `benchmarks/data/`, which is gitignored. That is 13 conditions:
the 10 above plus `uneven-illumination-mild` (30 %), `touching-mild` (0.3) and `blurred-mild` (σ 1.5), which complete the
docs/23 factorial. The set has two splits:
* **test** seeds 11, 12, 13
* **tuning** seeds 21, 22, 23

Seed 1 (this demo set) is in neither split, because people look at demo images while they build pipelines. Freeze every
configuration on the tuning split before you look at test results (docs/23 Part A).

## Real data: BBBC039 (recommended, not bundled)

BBBC039 v1 (https://bbbc.broadinstitute.org/BBBC039) has 200 U2OS Hoechst fields (520 × 696, 16-bit TIFF), about 23 000
manually annotated nuclei and official train/validation/test splits. It is licensed **CC0** (checked: docs/19b, Datasets).
It is not bundled because the build sandbox could not download and verify it (docs/20).

To use it:
1. Download the images, the masks and the split files from the BBBC039 page. Record the retrieval date and the SHA-256 of each file.
2. Convert the 16-bit TIFFs to 8-bit PNGs with a documented linear stretch (for example, in Fiji set the display range to p0.1–p99.9,
   then use *Image ▸ Type ▸ 8-bit*). Write the stretch down: it is part of the method.
3. In the app, import each image and its mask as a reference in the Validation Lab. Use the frozen configurations, and evaluate
   **only the test split**.
4. Cite "BBBC039v1, Caicedo et al. 2018" together with Ljosa et al. 2012 (docs/19 #15), as the BBBC page asks.
