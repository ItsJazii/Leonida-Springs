"""Turn generated RGBA cutouts into game textures: trimmed + colour-bled albedo, and a pseudo normal/thickness map
(dome from the alpha distance field + luminance clumps) so impostors can be lit by the scene sun."""
import os, sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
SRC = 'artifacts/gen/out'; DST = 'leonida/public/tex/veg'; os.makedirs(DST, exist_ok=True)
MAXSIDE = {'forestwall_a': 2048, 'forestwall_b': 2048, 'oak_a': 1280, 'oak_b': 1280, 'understory': 1024, 'palmetto': 1024}
SMALL = {'grass_tuft', 'reeds', 'aquatic', 'fern', 'oak_branch', 'moss_strand', 'cypress_spray', 'palm_frond'}
meta = {}
for f in sorted(os.listdir(SRC)):
    name = f[:-4]
    if name in ('algae_mat', 'foam'): continue
    im = Image.open(os.path.join(SRC, f)).convert('RGBA'); a = np.array(im)[:, :, 3]
    ys, xs = np.where(a > 10); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    pad = 6; x0 = max(0, x0 - pad); y0 = max(0, y0 - pad); x1 = min(im.width, x1 + pad); y1 = min(im.height, y1 + (0 if name.startswith(('forestwall', 'understory')) else pad))
    im = im.crop((x0, y0, x1, y1))
    side = MAXSIDE.get(name, 512 if name in SMALL else 1024)
    s = side / max(im.size); im = im.resize((max(8, round(im.width * s)), max(8, round(im.height * s))), Image.LANCZOS)
    arr = np.array(im).astype(np.float32); rgb, al = arr[:, :, :3], arr[:, :, 3] / 255.0
    solid = al > 0.55
    # bleed opaque colours outward so mip-mapping never pulls in dark/white fringes
    idx = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = rgb[idx[0], idx[1]]
    # pseudo height: big dome (silhouette) + medium clumps (blurred luminance) + fine leaf detail
    dt = ndi.distance_transform_edt(al > 0.3)
    R = 0.16 * im.width
    dome = np.sqrt(np.clip(dt / R, 0, 1))
    lum = rgb @ np.array([0.3, 0.59, 0.11], dtype=np.float32) / 255.0
    clump = ndi.gaussian_filter(lum, im.width / 60.0); clump = (clump - clump.mean()) / (clump.std() + 1e-5)
    fine = lum - ndi.gaussian_filter(lum, 2.0)
    h = dome * R * 0.9 + clump * im.width * 0.012 + fine * 6.0
    h = ndi.gaussian_filter(h, 1.2)
    gy, gx = np.gradient(h)
    n = np.dstack([-gx, gy, np.ones_like(h) * 1.6]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    thick = np.clip(dt / (0.07 * im.width), 0, 1)                      # 0 at the silhouette edge -> light leaks through
    out = np.dstack([np.clip(rgb, 0, 255), al * 255]).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(os.path.join(DST, name + '.png'), optimize=True)
    nm = np.dstack([(n * 0.5 + 0.5) * 255, thick * 255]).astype(np.uint8)
    Image.fromarray(nm, 'RGBA').save(os.path.join(DST, name + '_n.png'), optimize=True)
    meta[name] = {'w': im.width, 'h': im.height, 'aspect': round(im.width / im.height, 4)}
    print(name, im.size)
import json; json.dump(meta, open(os.path.join(DST, 'meta.json'), 'w'), indent=1)

def seamless(a):
    h, w = a.shape[:2]; b = np.roll(np.roll(a, h // 2, 0), w // 2, 1)
    yy, xx = np.mgrid[0:h, 0:w]
    wa = np.clip(((1 - np.abs(xx / (w - 1) * 2 - 1)) * (1 - np.abs(yy / (h - 1) * 2 - 1))) ** 0.6 * 2.2, 0, 1)
    wa = wa if a.ndim == 2 else wa[:, :, None]
    return a * wa + b * (1 - wa)
al = np.array(Image.open(f'{SRC}/algae_mat.png').convert('RGB')).astype(np.float32)
Image.fromarray(np.clip(seamless(al), 0, 255).astype(np.uint8)).save('leonida/public/tex/algae_mat.jpg', quality=90)
fo = np.array(Image.open(f'{SRC}/foam.png').convert('L')).astype(np.float32)
fo = np.clip((seamless(fo) - 25) * 1.2, 0, 255)
Image.fromarray(fo.astype(np.uint8)).save('leonida/public/tex/foam.png', optimize=True)
print('done')
