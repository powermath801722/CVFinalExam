# 20 — Dataset catalogue

Licence facts were checked on the providers' pages (log: [19b](19b-citation-verification-log.md#datasets)).

| Dataset | Content | Annotation | Licence | Fit for this app | Status |
|---|---|---|---|---|---|
| **MSRL synthetic set** (ours, `samples/synthetic/`) | Fluorescence-like nuclei, controlled density / noise / illumination / touching / blur; brightfield-like variant | **Exact** label masks by construction | MIT (repo) | Unit tests, validation sweeps, demos | **Bundled** |
| BBBC039 v1 — https://bbbc.broadinstitute.org/BBBC039 | 200 U2OS Hoechst fields, 520×696, 16-bit TIFF, ~23 000 nuclei | Manual, instance masks, official splits | CC0 | Best real-data validation target; requires TIFF→8-bit PNG conversion before upload | Recommended download |
| BBBC038 v1 (DSB 2018) — https://bbbc.broadinstitute.org/BBBC038 | Diverse nuclei: fluorescence, brightfield, histology | One PNG mask per nucleus | CC0 | Modality-diversity test | Recommended download |
| BBBC005 v1 — https://bbbc.broadinstitute.org/BBBC005 | 19 200 SIMCEP synthetic images, counts in filename, 48 blur levels | Foreground GT for in-focus images, counts for all | CC0 | Count accuracy vs blur | Recommended download |
| Cell Tracking Challenge — https://celltrackingchallenge.net/datasets/ | 2D/3D time-lapse, many modalities | Partial GT | Permission needed outside the challenge | Time-lapse extension only | **Not used** |
| IDR — https://idr.openmicroscopy.org/ | Thousands of published studies | Varies | Per study (CC0/CC BY/CC BY-NC) | Case-by-case | Not used |
| BioImage Archive — https://www.ebi.ac.uk/bioimage-archive/ | Deposited datasets | Varies | Per dataset | Deposition target | Not used |
| MoNuSeg (Kumar 2017) | H&E histology nuclei | Manual | See challenge terms | Histology domain only | Not used |

## Why not bundled
The build sandbox's network policy blocked `data.broadinstitute.org` / `bbbc.broadinstitute.org` downloads, so no real
images could be fetched and verified. Bundling unverified files would violate the provenance rule. Users can import them;
`docs/validation-report.md` describes the protocol to follow (23).

## Converting BBBC039 for the app
16-bit TIFF → 8-bit PNG with a documented linear stretch (e.g. Fiji: *Image ▸ Type ▸ 8-bit* after setting display range
p0.1–p99.9); masks: label PNG (each nucleus a distinct value) — imported in the Validation Lab as a reference mask.
