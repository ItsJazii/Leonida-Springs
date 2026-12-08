"""Fair LOD colour comparison: mean colour of ALL non-sky pixels in the tree band (the old lodstats.py only looked at saturated green pixels,
so a grey impostor passed). usage: python tools/lodfair.py <tag>   (after node tools/lodcheck.mjs <tag>)"""
import sys, numpy as np
from PIL import Image
tag = sys.argv[1]
for view in ('front', 'back', 'swamp', 'side'):
    ims = {m: np.array(Image.open(f'shots/{tag}/{view}_{m}.png').convert('RGB')).astype(float) for m in ('imp', 'lod1', 'lod0')}
    h = ims['imp'].shape[0]; mask = None
    for m, a in ims.items():
        a = a[int(h * 0.08): int(h * 0.55)]; notsky = ~((a.min(2) > 150) & ((a.max(2) - a.min(2)) < 40))
        mask = notsky if mask is None else mask & notsky
    out = []
    for m, a in ims.items():
        a = a[int(h * 0.08): int(h * 0.55)][mask]; mx = a.max(1); sat = ((mx - a.min(1)) / np.maximum(mx, 1)).mean()
        out.append(f"{m} {a[:, 0].mean():3.0f},{a[:, 1].mean():3.0f},{a[:, 2].mean():3.0f} sat {sat:.2f}")
    print(view.ljust(6), '  |  '.join(out), f'  ({mask.mean() * 100:.0f}% of band)')
