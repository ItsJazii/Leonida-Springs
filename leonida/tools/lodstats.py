"""mean colour of the vegetation pixels for each forced representation (after node tools/lodcheck.mjs <tag>). usage: python tools/lodstats.py <tag>"""
import sys, numpy as np
from PIL import Image
tag = sys.argv[1] if len(sys.argv) > 1 else 'lod'; ref = sys.argv[2] if len(sys.argv) > 2 else tag
for view in ('front', 'back', 'swamp', 'side'):
    out = []; ims = {m: np.array(Image.open(f'shots/{tag if m == "imp" else ref}/{view}_{m}.png').convert('RGB')).astype(float) for m in ('imp', 'lod1', 'lod0')}
    h = ims['imp'].shape[0]; mask = None
    for m, a in ims.items():
        a = a[: int(h * 0.6)]; mx = a.max(2); mn = a.min(2); veg = ((mx - mn) / np.maximum(mx, 1) > 0.2) & (a[:, :, 1] >= a[:, :, 2])
        mask = veg if mask is None else mask & veg
    for m, a in ims.items():
        a = a[: int(h * 0.6)][mask]; out.append(f"{m} {a[:, 0].mean():.0f},{a[:, 1].mean():.0f},{a[:, 2].mean():.0f}")
    print(view.ljust(6), '  |  '.join(out), f'  ({mask.mean() * 100:.0f}% of band)')
