# Decode generated SYNTHETIC tuning images (img/) to raw RGBA + int32 labels (raw/) for the Node probes. Run in the scratch cwd.
import json, os, numpy as np
from PIL import Image
os.makedirs('raw', exist_ok=True); m = json.load(open('img/meta.json')); out = {}
for f, e in m.items():
    name = f.rsplit('.', 1)[0]
    np.array(Image.open('img/' + f).convert('RGBA'), dtype=np.uint8).tofile('raw/' + name + '.rgba')
    lab = np.array(Image.open('img/' + e['labels']).convert('RGB')).astype(np.int32)
    (lab[..., 0] | (lab[..., 1] << 8) | (lab[..., 2] << 16)).astype(np.int32).tofile('raw/' + name + '.lab')
    out[name] = dict(e, w=512, h=512)
json.dump(out, open('raw/meta.json', 'w')); print(len(out), 'decoded')
