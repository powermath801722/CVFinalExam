#!/usr/bin/env python3
"""MSRL SYNTHETIC nuclei generator (SIMCEP-style) with exact instance ground truth.

Owner: Verity (validation-expert). Protocol: docs/23 Part A. Prototype: knowledge/microscopy-segmentation-expert/examples/01.
SIMCEP idea (simulated nuclei + optics + noise with known truth): Lehmussola et al. 2007, IEEE TMI, doi:10.1109/TMI.2007.896925.
This is a simplified re-implementation, NOT SIMCEP itself: perturbed ellipses, per-nucleus brightness + smooth texture,
Gaussian PSF, multiplicative illumination field, Poisson shot noise + Gaussian read noise, 8-bit quantisation.

Outputs per image
  <name>.png          8-bit single-channel (grayscale) PNG  (jpeg-artifact: <name>.jpg, quality 60)
  <name>_labels.png   RGBA PNG, instance id encoded per docs/architecture.md §4 (js/labels.js):
                      R = id & 255, G = (id >> 8) & 255, B = (id >> 16) & 255, A = 255; 0 = background.
Names: <condition>_s<seed>.

Usage
  python3 tests/fixtures/generate.py                 # demo set: 1 image/condition, seed 1, 512x512 -> samples/synthetic/
                                                     #           + samples/MANIFEST.json
  python3 tests/fixtures/generate.py --validation    # validation set -> benchmarks/data/ (gitignored):
                                                     #   test seeds 11,12,13 + tuning seeds 21,22,23, all conditions
                                                     #   incl. intermediate levels; benchmarks/data/MANIFEST.json
  python3 tests/fixtures/generate.py --check [MANIFEST]   # verify sha256 of every file listed in a manifest
  Options: --out DIR --manifest PATH --seeds 1,2 --conditions baseline,dense --size 512 --split NAME

Determinism: same seed + same numpy/opencv versions -> identical bytes (versions are recorded in the manifest).
Licence of generated data: MIT (generated), same as the repository.
"""
import argparse, hashlib, json, os, platform, sys
import numpy as np
import cv2

GENERATOR_VERSION = "1.0.0"
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Baseline = medium density, high photon count, flat illumination, no clustering, no extra blur (docs/23 Part A).
BASE = dict(size=512, n=40, photons=200, read_sigma=2.0, falloff=0.0, touch=0.0, blur=0.0, psf_sigma=0.8,
            modality="fluorescence", semi_major=(10.0, 15.0), semi_minor=(8.0, 12.0), shape_jitter=0.04,
            gap=3, background=0.08, texture=0.08, brightness=(0.75, 1.0), gain=200.0, offset=8.0)

# One factor at a time from the baseline. Demo conditions are bundled; *-mild levels complete the docs/23 factorial
# (falloff 30%, touching 0.3, blur 1.5) and are written only for the validation set.
CONDITIONS = {
    "baseline":                 {},
    "dense":                    {"n": 90},
    "sparse":                   {"n": 15},
    "noisy":                    {"photons": 50},
    "very-noisy":               {"photons": 15},
    "uneven-illumination":      {"falloff": 0.6},
    "touching":                 {"touch": 0.6},
    "blurred":                  {"blur": 3.0},
    "brightfield-like":         {"modality": "brightfield-like"},
    "jpeg-artifact":            {"jpeg_quality": 60},          # baseline image re-encoded as JPEG, same labels
    "uneven-illumination-mild": {"falloff": 0.3},
    "touching-mild":            {"touch": 0.3},
    "blurred-mild":             {"blur": 1.5},
}
DEMO_CONDITIONS = [c for c in CONDITIONS if not c.endswith("-mild")]
DEMO_SEEDS = [1]
TEST_SEEDS = [11, 12, 13]     # demo seed 1 deliberately excluded: demo images are looked at while building pipelines
TUNING_SEEDS = [21, 22, 23]


def params_for(condition):
    p = dict(BASE); p.update(CONDITIONS[condition]); return p


def nucleus_polygon(rng, cx, cy, a, b, theta, jitter):
    """SIMCEP-like shape: ellipse radius modulated by low-order harmonics (k = 2..4). Returns float (N,2) vertices."""
    t = np.linspace(0, 2 * np.pi, 72, endpoint=False)
    r = a * b / np.sqrt((b * np.cos(t)) ** 2 + (a * np.sin(t)) ** 2)
    for k in (2, 3, 4):
        r = r * (1 + rng.uniform(0, jitter) * np.cos(k * t + rng.uniform(0, 2 * np.pi)))
    ct, st = np.cos(theta), np.sin(theta)
    x, y = r * np.cos(t), r * np.sin(t)
    return np.stack([cx + x * ct - y * st, cy + x * st + y * ct], axis=1)


def raster(poly, size):
    """Rasterise polygon into a crop; returns (y0, x0, mask) or None if it leaves the image."""
    x0, y0 = int(np.floor(poly[:, 0].min())) - 1, int(np.floor(poly[:, 1].min())) - 1
    x1, y1 = int(np.ceil(poly[:, 0].max())) + 2, int(np.ceil(poly[:, 1].max())) + 2
    if x0 < 1 or y0 < 1 or x1 > size - 1 or y1 > size - 1:
        return None                                   # keep every nucleus fully inside (1 px margin)
    m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    pts = np.round((poly - [x0, y0]) * 16).astype(np.int32)        # 4 fractional bits (sub-pixel vertices)
    cv2.fillPoly(m, [pts], 1, lineType=cv2.LINE_8, shift=4)
    return (y0, x0, m) if m.any() else None


def place_nuclei(rng, p):
    size, labels = p["size"], np.zeros((p["size"], p["size"]), np.int32)
    keepout = np.zeros_like(labels, np.uint8)          # labels dilated by `gap` (isolated nuclei keep this distance)
    kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * p["gap"] + 1, 2 * p["gap"] + 1))
    centres = []
    for k in range(1, p["n"] + 1):
        for _ in range(400):
            a = rng.uniform(*p["semi_major"]); b = min(a, rng.uniform(*p["semi_minor"])); th = rng.uniform(0, np.pi)
            if centres and rng.random() < p["touch"]:
                # Cluster: march outwards from a random existing nucleus until the new one no longer overlaps -> contact.
                px, py, pr = centres[rng.integers(len(centres))]; ang = rng.uniform(0, 2 * np.pi)
                placed = None
                for d in np.arange(0.5 * (pr + b), pr + a + 6, 0.5):
                    cx, cy = px + d * np.cos(ang), py + d * np.sin(ang)
                    r = raster(nucleus_polygon(np.random.default_rng(rng.integers(2**31)), cx, cy, a, b, th,
                                               p["shape_jitter"]), size)
                    if r is None: break
                    y0, x0, m = r; win = labels[y0:y0 + m.shape[0], x0:x0 + m.shape[1]]
                    if not (win[m > 0] > 0).any(): placed = (cx, cy, r); break
                if placed is None: continue
                cx, cy, (y0, x0, m) = placed
            else:
                cx, cy = rng.uniform(0, size, 2)
                r = raster(nucleus_polygon(np.random.default_rng(rng.integers(2**31)), cx, cy, a, b, th,
                                           p["shape_jitter"]), size)
                if r is None: continue
                y0, x0, m = r
                if (keepout[y0:y0 + m.shape[0], x0:x0 + m.shape[1]][m > 0] > 0).any(): continue
            win = labels[y0:y0 + m.shape[0], x0:x0 + m.shape[1]]; win[m > 0] = k
            centres.append((cx, cy, a)); break
        else:
            continue                                   # could not place after 400 attempts (recorded as n_objects < n)
        keepout = cv2.dilate((labels > 0).astype(np.uint8), kern)
    # relabel consecutively 1..N (failed placements leave gaps)
    ids = np.unique(labels[labels > 0]); lut = np.zeros(labels.max() + 1, np.int32); lut[ids] = np.arange(1, len(ids) + 1)
    return lut[labels]


def count_touching(labels):
    """Number of nuclei 8-adjacent to a different nucleus."""
    H, W = labels.shape; P = np.pad(labels, 1); c = P[1:H + 1, 1:W + 1]; touching = set()
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        nb = P[1 + dy:H + 1 + dy, 1 + dx:W + 1 + dx]
        sel = (c > 0) & (nb > 0) & (c != nb)
        touching.update(c[sel].tolist()); touching.update(nb[sel].tolist())
    return len(touching)


def render(labels, rng, p):
    size = p["size"]; n = int(labels.max())
    bright = np.concatenate([[0.0], rng.uniform(*p["brightness"], n)])
    tex = cv2.GaussianBlur(rng.normal(0, 1, (size, size)), (0, 0), 2.0); tex /= max(tex.std(), 1e-9)
    obj = bright[labels] * (1 + p["texture"] * tex) * (labels > 0)            # nucleus "stain" in [0, ~1]
    if p["modality"] == "brightfield-like":
        signal = 0.85 * (1 - 0.55 * obj)               # absorbing (dark) nuclei on a bright background
    else:
        signal = p["background"] + (1 - p["background"]) * obj
    sigma = float(np.hypot(p["psf_sigma"], p["blur"]))
    signal = cv2.GaussianBlur(signal, (0, 0), sigma)
    yy, xx = np.mgrid[0:size, 0:size]; h = size / 2
    signal = signal * (1 - p["falloff"] * ((xx - h) ** 2 + (yy - h) ** 2) / (2 * h * h))   # corners = 1 - falloff
    counts = rng.poisson(np.clip(signal, 0, None) * p["photons"]) + rng.normal(0, p["read_sigma"], signal.shape)
    return np.clip(np.round(p["offset"] + counts / p["photons"] * p["gain"]), 0, 255).astype(np.uint8)


def encode_labels_bgra(labels):
    """Contract encoding (R = id & 255, G = (id>>8) & 255, B = (id>>16) & 255, A = 255). cv2 writes BGRA order."""
    if labels.max() >= 1 << 24: raise ValueError("label id exceeds 24 bits")
    out = np.empty(labels.shape + (4,), np.uint8)
    out[..., 0] = (labels >> 16) & 255; out[..., 1] = (labels >> 8) & 255; out[..., 2] = labels & 255; out[..., 3] = 255
    return out


def decode_labels_bgra(bgra):
    return bgra[..., 2].astype(np.int32) | (bgra[..., 1].astype(np.int32) << 8) | (bgra[..., 0].astype(np.int32) << 16)


def sha256(path):
    with open(path, "rb") as f: return hashlib.sha256(f.read()).hexdigest()


def generate(condition, seed, out_dir, split, size):
    p = params_for(condition); p["size"] = size
    jpeg_q = p.pop("jpeg_quality", None)
    # Independent streams: geometry depends only on (seed, n, touch, shape params) -> paired layouts across conditions.
    geo_rng, img_rng = np.random.default_rng([seed, 0]), np.random.default_rng([seed, 1])
    labels = place_nuclei(geo_rng, p)
    img = render(labels, img_rng, p)
    name = f"{condition}_s{seed}"
    img_file = name + (".jpg" if jpeg_q else ".png")
    if jpeg_q: ok = cv2.imwrite(os.path.join(out_dir, img_file), img, [cv2.IMWRITE_JPEG_QUALITY, jpeg_q])
    else: ok = cv2.imwrite(os.path.join(out_dir, img_file), img, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    lab_file = name + "_labels.png"
    ok = ok and cv2.imwrite(os.path.join(out_dir, lab_file), encode_labels_bgra(labels), [cv2.IMWRITE_PNG_COMPRESSION, 9])
    if not ok: raise IOError(f"failed to write {name}")
    back = cv2.imread(os.path.join(out_dir, lab_file), cv2.IMREAD_UNCHANGED)       # round-trip self-check
    assert back.shape == labels.shape + (4,) and np.array_equal(decode_labels_bgra(back), labels), "label round-trip failed"
    params = {k: (list(v) if isinstance(v, tuple) else v) for k, v in p.items()}
    if jpeg_q: params["jpeg_quality"] = jpeg_q
    fg = img[labels > 0].astype(float); bg = img[labels == 0].astype(float)
    return {
        "file": img_file, "labels": lab_file, "condition": condition, "seed": seed, "split": split,
        "width": size, "height": size, "params": params,
        "modality": "SYNTHETIC " + ("brightfield-like" if p["modality"] == "brightfield-like" else "fluorescence-like"),
        "polarity": "dark-on-bright" if p["modality"] == "brightfield-like" else "bright-on-dark",
        "n_requested": p["n"], "n_objects": int(labels.max()), "n_touching": count_touching(labels),
        "fg_mean": round(fg.mean(), 2), "bg_mean": round(bg.mean(), 2), "bg_sd": round(bg.std(), 2),
        "sha256": sha256(os.path.join(out_dir, img_file)), "labels_sha256": sha256(os.path.join(out_dir, lab_file)),
        "licence": "MIT (generated)", "synthetic": True,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--validation", action="store_true", help="write test+tuning sets to benchmarks/data/")
    ap.add_argument("--check", nargs="?", const=os.path.join(REPO, "samples", "MANIFEST.json"), metavar="MANIFEST")
    ap.add_argument("--out"); ap.add_argument("--manifest"); ap.add_argument("--seeds"); ap.add_argument("--conditions")
    ap.add_argument("--split", default=None); ap.add_argument("--size", type=int, default=BASE["size"])
    a = ap.parse_args(argv)

    if a.check:
        man = json.load(open(a.check)); base = os.path.join(os.path.dirname(a.check), man["directory"]); bad = 0
        for e in man["images"]:
            for f, h in ((e["file"], e["sha256"]), (e["labels"], e["labels_sha256"])):
                got = sha256(os.path.join(base, f)) if os.path.exists(os.path.join(base, f)) else "MISSING"
                if got != h: bad += 1; print(f"MISMATCH {f}: {got}")
        print(f"checked {2 * len(man['images'])} files, {bad} problems"); return 1 if bad else 0

    if a.validation:
        root = a.out or os.path.join(REPO, "benchmarks", "data")
        out, manifest, directory = os.path.join(root, "synthetic"), a.manifest or os.path.join(root, "MANIFEST.json"), "synthetic"
        conds = a.conditions.split(",") if a.conditions else list(CONDITIONS)
        jobs = [(c, s, "test") for c in conds for s in TEST_SEEDS] + [(c, s, "tuning") for c in conds for s in TUNING_SEEDS]
    else:
        out = a.out or os.path.join(REPO, "samples", "synthetic")
        manifest = a.manifest or os.path.join(os.path.dirname(out.rstrip("/")), "MANIFEST.json")
        directory = os.path.relpath(out, os.path.dirname(manifest))
        conds = a.conditions.split(",") if a.conditions else DEMO_CONDITIONS
        jobs = [(c, s, "demo") for c in conds for s in DEMO_SEEDS]
    if a.seeds:
        seeds = [int(s) for s in a.seeds.split(",")]
        jobs = [(c, s, a.split or "custom") for c in conds for s in seeds]
    for c, _, _ in jobs:
        if c not in CONDITIONS: ap.error(f"unknown condition {c}; known: {', '.join(CONDITIONS)}")
    os.makedirs(out, exist_ok=True)

    entries = []
    for c, s, split in jobs:
        e = generate(c, s, out, split, a.size); entries.append(e)
        print(f"{e['file']:34s} split={split:6s} objects={e['n_objects']:3d}/{e['n_requested']:3d} touching={e['n_touching']:3d} "
              f"fg={e['fg_mean']:6.1f} bg={e['bg_mean']:6.1f} bgSD={e['bg_sd']:5.2f}")
    cmd = "python3 tests/fixtures/generate.py" + ("" if argv is None and len(sys.argv) == 1 else " " + " ".join(sys.argv[1:] if argv is None else argv))
    doc = {
        "description": "SYNTHETIC nuclei images with exact instance ground truth (SIMCEP-style, simplified). Not real cells.",
        "directory": directory, "licence": "MIT (generated)",
        "labels_encoding": "RGBA PNG; id = R + 256*G + 65536*B; A = 255; 0 = background (docs/architecture.md section 4)",
        "generator": {"script": "tests/fixtures/generate.py", "version": GENERATOR_VERSION, "command": cmd,
                      "python": platform.python_version(), "numpy": np.__version__, "opencv": cv2.__version__},
        "seeds": {"demo": DEMO_SEEDS, "test": TEST_SEEDS, "tuning": TUNING_SEEDS},
        "images": entries,
    }
    with open(manifest, "w") as f: json.dump(doc, f, indent=2, sort_keys=True); f.write("\n")
    print(f"wrote {len(entries)} images to {os.path.relpath(out, REPO)} and {os.path.relpath(manifest, REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
