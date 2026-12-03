# 01 — Microscopy and optical imaging fundamentals

**Sources:** Waters 2009 (JCB); North 2006 (JCB); Jost & Waters 2019 (JCB); Gonzalez & Woods, *Digital Image Processing*; MicroscopyU (Nikon) — https://www.microscopyu.com/microscopy-basics ; full citations in [19-literature-review.md](19-literature-review.md).
**Evidence labels used in this library:** **[E]** established consensus / peer-reviewed, **[D]** official documentation, **[R]** engineering recommendation, **[H]** hypothesis / unverified.

## 1. Contrast modalities

| Modality | How contrast arises | Typical image | Consequences for segmentation |
|---|---|---|---|
| Brightfield | Absorption / scattering of transmitted light | Dark-ish objects on bright background, low contrast for unstained cells | Often needs inversion, background flattening; unstained cells nearly invisible **[E]** |
| Phase contrast | Converts optical path (phase) differences into intensity | Grey cells with bright "halo" at edges | Halos break simple thresholds; edges ≠ boundaries **[E]** |
| DIC | Gradient of optical path length | Pseudo-3D shaded relief | Intensity is a *derivative* — thresholding is inappropriate without reconstruction **[E]** |
| Widefield fluorescence | Emission from labelled molecules | Bright objects on dark background | Best case for threshold-based nucleus segmentation; out-of-focus blur and background **[E]** |
| Confocal | Pinhole rejects out-of-focus light | Thin optical section, lower background | Better SNR per plane, but photobleaching and lower photon counts **[E]** |

**Implication for this app [R]:** the segmentation laboratory must ask for (or let the user state) the modality and
polarity (*bright objects on dark* vs. *dark on bright*) and must not claim that one pipeline fits all.

## 2. Resolution, magnification and numerical aperture

* Lateral resolution (Rayleigh criterion) for incoherent emission: **d = 0.61 λ / NA**. With λ = 520 nm and NA = 1.4,
  d ≈ 0.23 µm. Abbe's form **d = λ / (2 NA)** gives ≈ 0.19 µm **[E]**.
* Axial resolution is roughly **2 λ n / NA²** — several times worse than lateral; a 2-D image is a projection or
  an optical section of a 3-D object **[E]**.
* **Magnification is not resolution.** "Empty magnification" enlarges blur without adding detail **[E]**.
* **Nyquist sampling:** pixel size at the specimen should be ≤ about d/2 (often d/2.3 is quoted) to avoid
  aliasing; coarser sampling loses small structures, finer sampling wastes photons and memory **[E]**.

## 3. Pixel size and physical calibration

Physical pixel size = camera pixel pitch / (objective magnification × any intermediate magnification), or is read
from metadata (e.g. OME-TIFF `PhysicalSizeX`). A JPEG/PNG from the web usually carries **no** calibration.

**App rule [R]:** measurements are reported in **px / px²** unless the user enters a calibration (µm per pixel) and
its source. Calibrated values are flagged as "user-supplied calibration" in provenance. (See 07, 18.)

## 4. Illumination and acquisition artifacts

| Artifact | Cause | Visible symptom | Mitigation |
|---|---|---|---|
| Vignetting / uneven illumination | Köhler misalignment, optics falloff | Centre brighter than corners | Flat-field correction, background subtraction (04) |
| Photobleaching | Fluorophore destruction over exposure | Intensity drops across a time series or tile scan | Normalise per frame; never compare raw intensities across differently exposed images **[E]** |
| Saturation / clipping | Exposure too long, gain too high | Flat-topped peaks at 255 (8-bit) | Detect % saturated pixels (08); intensities above the ceiling are unknown |
| Dust / debris | Optics, coverslip | Out-of-focus rings, specks | Size filters, manual exclusion |
| Defocus | Wrong focal plane | Blurred edges, low Laplacian variance | Focus metric (08) |
| Bleed-through / crosstalk | Spectral overlap between channels | Signal in wrong channel | Out of scope for 2-D single-image analysis; documented limitation |

## 5. Limits of 2-D imaging [E]

* Touching objects in 2-D may be separated in 3-D (and vice versa).
* Areas are cross-sections, not volumes; a nucleus cut off-centre looks smaller.
* Counts from a field of view depend on how fields were chosen (selection bias, see 11).

## Implementation implications

1. Record modality, objective, NA, pixel size (if known), exposure and channel as experimental metadata (12, 16).
2. Offer polarity inversion and background correction before thresholding.
3. Treat intensities as **relative** unless acquisition settings are identical and documented (Waters 2009).

## How to test

* Synthetic images with known pixel size → check µm conversion.
* Images with deliberately uneven illumination → compare segmentation with and without flat-field correction.

## Open questions
* Can useful calibration be recovered from common file metadata in the browser (TIFF tags)? See 02 and 25.
