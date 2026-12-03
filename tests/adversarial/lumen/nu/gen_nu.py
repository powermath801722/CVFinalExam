# Usage (cwd = a scratch dir, NOT the repo): python3 <repo>/tests/adversarial/lumen/nu/gen_nu.py img && python3 <repo>/tests/adversarial/lumen/nu/decode_nu.py
#   then: node <repo>/tests/adversarial/lumen/nu/{nu2,sparse,sparse2,thnoise}.mjs   (Lumen, review follow-up N1/N2)
# SYNTHETIC tuning-seed images (seeds 21-23 only) for illumination-metric design. Uses the repo generator unmodified.
import sys, json, itertools, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'fixtures')); import generate as G
import os
out = sys.argv[1]; os.makedirs(out, exist_ok=True); conds = {}
for f in [0.0, 0.15, 0.3, 0.45, 0.6]:
    k = f'f{int(f*100):02d}'
    conds[k+'_base'] = {'falloff': f}
    conds[k+'_off40'] = {'falloff': f, 'offset': 40.0}
    conds[k+'_gain120'] = {'falloff': f, 'gain': 120.0}
    conds[k+'_ph50'] = {'falloff': f, 'photons': 50}
    conds[k+'_ph15'] = {'falloff': f, 'photons': 15}
    conds[k+'_n15'] = {'falloff': f, 'n': 15}
    conds[k+'_n90'] = {'falloff': f, 'n': 90}
    conds[k+'_blur3'] = {'falloff': f, 'blur': 3.0}
    conds[k+'_bg20'] = {'falloff': f, 'background': 0.20}
for n in [1, 2, 3, 5, 8, 15]: conds[f'sparse_n{n}'] = {'n': n}
conds.update({'sparse_n2_ph15': {'n': 2, 'photons': 15}, 'sparse_n5_ph15': {'n': 5, 'photons': 15}, 'sparse_n2_ph50': {'n': 2, 'photons': 50},
              'f60_ph50x': {'falloff': 0.6, 'photons': 50}, 'f60_ph15x': {'falloff': 0.6, 'photons': 15}, 'f00_ph50x': {'photons': 50}})
G.CONDITIONS.update(conds)
meta = {}
for c in conds:
    for s in (21, 22, 23):
        e = G.generate(c, s, out, 'tuning', 512); meta[e['file']] = {'cond': c, 'seed': s, 'labels': e['labels'], 'n': e['n_objects'], 'params': e['params']}
json.dump(meta, open(out + '/meta.json', 'w'), indent=0); print(len(meta), 'images')
