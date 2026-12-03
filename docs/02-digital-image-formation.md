# 02 — Digital image formation and representation

**Sources:** Gonzalez & Woods; MDN *Canvas API* https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API ;
MDN *createImageBitmap* https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap ;
OME data model https://docs.openmicroscopy.org/ome-model/ ; Linkert et al. 2010 (Bio-Formats) — see 19.

## 1. Sampling and quantisation

An image is a sampled, quantised measurement: `I[x, y] = Q( ∫∫ PSF ⊛ object · sensor )`.
* **Sampling** (spatial): pixel pitch at the specimen — see Nyquist in 01.
* **Quantisation** (intensity): `b` bits → `2^b` levels. Scientific cameras produce 12–16-bit data; screens, JPEG and the
  browser canvas are **8-bit per channel**.

| Bit depth | Levels | Typical source | What the browser keeps |
|---|---|---|---|
| 8 | 256 | JPEG/PNG, screenshots | Everything |
| 12 / 14 | 4096 / 16384 | sCMOS, CCD | Lost if decoded through `<img>`/canvas (rescaled to 8-bit) |
| 16 | 65536 | TIFF from acquisition software | Lost through canvas; needs a JS TIFF decoder to keep |

**Verified constraint [D]:** `CanvasRenderingContext2D.getImageData` returns `Uint8ClampedArray` RGBA — 8 bits per
channel. Converting a 16-bit TIFF through the canvas therefore discards dynamic range. This app's limitation:
**8-bit analysis only**; documented in `docs/limitations.md`. **[R]** A future extension could decode TIFF
in JS (e.g. UTIF/geotiff) into `CV_16UC1` Mats.

## 2. Dynamic range and histograms

Dynamic range used = (max − min) / (2^b − 1). A histogram tells you whether exposure is appropriate:
piled up at 0 → under-exposed/clipped blacks; spike at 255 → saturated. The app shows a histogram for every
image and reports `% pixels at 0` and `% at 255` (08).

## 3. Colour spaces

| Space | Use here |
|---|---|
| RGB(A) | What the canvas gives us |
| Grayscale `Y = 0.299R + 0.587G + 0.114B` (`cv.COLOR_RGBA2GRAY`) | Default for brightfield / single-channel |
| Single channel extraction (`cv.split`) | Fluorescence images stored as RGB with signal in one channel — **better than luminance**, which mixes channels |
| HSV | Colour-based stain selection (e.g. H&E) **[R]** |
| Lab | Perceptual distances; colour deconvolution alternatives **[R]** |

**App rule [R]:** the user chooses *Luminance*, *Red*, *Green*, *Blue* or *Max channel* as the analysis channel; the choice
is stored in provenance.

## 4. Normalisation

* Min–max: `I' = (I − min) / (max − min) · 255` — sensitive to single outlier pixels.
* Percentile stretch (e.g. 1st–99th): robust; **changes intensities**, so intensity measurements must be taken on the
  un-normalised channel **[R]**.
* Z-score: for statistics, not display.

## 5. File formats and compression

| Format | Compression | Bit depth | Metadata | Suitable for quantitative work? |
|---|---|---|---|---|
| TIFF / OME-TIFF | none / LZW / deflate (lossless) | 8–32 | Rich (OME-XML) | **Yes** — preferred |
| PNG | lossless (deflate) | 8/16 | Minimal | Yes for 8-bit; browsers decode 16-bit PNG to 8-bit canvas |
| JPEG | lossy DCT, 8×8 blocks | 8 | EXIF | **No** for intensity measurements — block artifacts, ringing **[E]** (Cromey 2010) |
| WebP / AVIF | lossy or lossless | 8–12 | Minimal | Lossless modes only |
| Proprietary (CZI, ND2, LIF) | various | 8–16 | Rich | Not decodable in a browser without heavy libraries — out of scope |

## 6. Browser decoding limits

* Browsers decode PNG, JPEG, GIF, BMP, WebP, AVIF natively; **TIFF is not decoded by Chrome's `<img>`** **[D]**.
* `createImageBitmap(blob)` decodes off the main thread and the resulting `ImageBitmap` is **transferable** to a worker.
* Canvas area limits differ by browser (Chrome allows very large canvases but memory is the practical limit). The app
  caps analysis at a configurable maximum side (default 4096 px) and records any downsampling in provenance (15).

## How to test
* Upload the same image as PNG and as JPEG (quality 70) → compare masks and mean intensity (expect differences).
* Upload a TIFF → app must show "unsupported format" rather than fail silently.
