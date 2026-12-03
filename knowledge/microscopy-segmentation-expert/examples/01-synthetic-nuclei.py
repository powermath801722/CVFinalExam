"""Example 01 — SIMCEP-style synthetic nuclei with exact ground truth and controlled degradations (numpy + opencv-python).
Run: python3 knowledge/microscopy-segmentation-expert/examples/01-synthetic-nuclei.py  → prints image stats per condition."""
import numpy as np, cv2
def render(n=40, size=256, photons=60, falloff=0.0, blur=0.0, touch=0.0, seed=0):
    rng = np.random.default_rng(seed); labels = np.zeros((size, size), np.int32); centres = []
    for k in range(1, n + 1):
        for _ in range(200):
            if centres and rng.random() < touch:           # place next to an existing nucleus (touching cluster)
                cx, cy = centres[rng.integers(len(centres))]; ang = rng.random() * 2 * np.pi; d = rng.uniform(14, 18)
                x, y = int(cx + d * np.cos(ang)), int(cy + d * np.sin(ang))
            else: x, y = rng.integers(12, size - 12, 2)
            a, b, th = rng.uniform(7, 11), rng.uniform(6, 9), rng.uniform(0, 180)
            m = np.zeros_like(labels, np.uint8); cv2.ellipse(m, (int(x), int(y)), (int(a), int(b)), th, 0, 360, 1, -1)
            if m.any() and not (labels[m > 0] > 0).any(): labels[m > 0] = k; centres.append((x, y)); break
    signal = np.where(labels > 0, 1.0, 0.08)
    yy, xx = np.mgrid[0:size, 0:size]; illum = 1 - falloff * (((xx - size / 2) ** 2 + (yy - size / 2) ** 2) / (size / 2) ** 2 / 2)
    img = signal * illum
    if blur: img = cv2.GaussianBlur(img, (0, 0), blur)
    counts = rng.poisson(img * photons) + rng.normal(0, 2, img.shape)
    out = np.clip(counts / photons * 200, 0, 255).astype(np.uint8)
    return out, labels
for name, kw in {"baseline": {}, "noisy": {"photons": 15}, "uneven": {"falloff": 0.6}, "touching": {"touch": 0.6}, "blurred": {"blur": 3}}.items():
    img, lab = render(**kw); fg = img[lab > 0].mean(); bg = img[lab == 0].mean(); sd = img[lab == 0].std()
    T, _ = cv2.threshold(img, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
    print(f"{name:9s} objects={lab.max():2d} fg={fg:6.1f} bg={bg:5.1f} CNR={(fg-bg)/sd:5.2f} otsuT={T:.0f}")
