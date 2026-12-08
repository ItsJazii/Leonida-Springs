"""Blender renders -> game textures. usage: python tools/bl/post.py atlas|imp
atlas: artifacts/bl/atlas/<name>.png(+_nrm) -> leonida/public/tex/veg/a_<name>.png, a_<name>_n.png (rgb = normal, a = thickness), atlas.json
imp:   artifacts/bl/imp/<name>.png(+_nrm)   -> leonida/public/tex/veg/<name>.png, <name>_n.png, meta.json entries (tree impostors)"""
import os, sys, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
mode = sys.argv[1]; SRC = f'artifacts/bl/{mode}'; DST = 'leonida/public/tex/veg'
def process(name, out, long_side, trim=False):
    im = Image.open(f'{SRC}/{name}.png').convert('RGBA'); nm = Image.open(f'{SRC}/{name}_nrm.png').convert('RGBA')
    if trim:
        a = np.array(im)[:, :, 3]; ys, xs = np.where(a > 12); pad = 4
        box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + 1 + pad), im.height)   # keep the ground line at the bottom edge
        im = im.crop(box); nm = nm.crop(box)
    s = long_side / max(im.size); size = (max(8, round(im.width * s)), max(8, round(im.height * s)))
    im = im.resize(size, Image.LANCZOS); nm = nm.resize(size, Image.LANCZOS)
    arr = np.array(im).astype(np.float32); rgb, al = arr[:, :, :3], arr[:, :, 3] / 255.0
    solid = al > 0.5
    idx = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = rgb[idx[0], idx[1]]                                                  # bleed colour outwards: no dark fringes in mip-maps
    n = np.array(nm).astype(np.float32)[:, :, :3] / 255.0 * 2 - 1
    n = n[idx[0], idx[1]]; ln = np.linalg.norm(n, axis=2, keepdims=True); n = np.where(ln > 0.2, n / np.maximum(ln, 1e-5), np.array([0, 0, 1.0]))
    dt = ndi.distance_transform_edt(al > 0.3)
    thick = np.clip(dt / (0.012 * max(size)), 0, 1)                              # 0 at leaf / silhouette edges -> light leaks through
    Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).astype(np.uint8), 'RGBA').save(f'{DST}/{out}.png', optimize=True)
    Image.fromarray(np.dstack([(n * 0.5 + 0.5) * 255, thick * 255]).astype(np.uint8), 'RGBA').save(f'{DST}/{out}_n.png', optimize=True)
    return im.size
if mode == 'atlas':
    meta = json.load(open(f'{SRC}/atlas.json'))
    for name in meta:
        w, h = process(name, 'a_' + name, 1024); meta[name]['w'] = w; meta[name]['h'] = h; print(name, w, h)
    json.dump(meta, open(f'{DST}/atlas.json', 'w'), indent=1)
else:
    meta = json.load(open(f'{DST}/meta.json')); info = json.load(open(f'{SRC}/imp.json'))
    for name, d in info.items():
        w, h = process(name, name, d.get('res', 1024), trim=True)
        meta[name] = {'w': w, 'h': h, 'aspect': round(w / h, 4), 'height': d.get('height')}; print(name, w, h)
    json.dump(meta, open(f'{DST}/meta.json', 'w'), indent=1)
print('post done')
