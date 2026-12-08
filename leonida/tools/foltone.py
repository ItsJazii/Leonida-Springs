"""Foliage colour by tone, reference vs game, in a box of matching frames. Foliage pixels = greenish, not sky; split by luminance quartiles (dark / mid / lit / top).
usage: python tools/foltone.py <tag> [t,t,...]     (frames shots/<tag>/t<sec>.png vs ../artifacts/ref_a/t<sec>.jpg)"""
import sys, os, numpy as np
from PIL import Image
BOX = {12: (300, 0, 1100, 230), 28: (0, 0, 1280, 300), 40: (0, 150, 1280, 330), 96: (0, 0, 1280, 300), 112: (0, 215, 1280, 340), 116: (0, 215, 1280, 340), 148: (0, 200, 1280, 340), 232: (0, 0, 1280, 330), 268: (0, 0, 1280, 300)}
tag = sys.argv[1]; ts = [int(v) for v in sys.argv[2].split(',')] if len(sys.argv) > 2 else [12, 40, 112]
def fol(p, box):
    a = np.asarray(Image.open(p).convert('RGB').resize((1280, 720))).astype(float)[box[1]:box[3], box[0]:box[2]].reshape(-1, 3)
    mn = a.min(1); l = a @ np.array([.2126, .7152, .0722]); veg = (a[:, 1] >= a[:, 2] + 6) & (a[:, 1] >= a[:, 0] - 12) & (mn < 150)
    v = a[veg]; lv = l[veg]; q = np.percentile(lv, [25, 50, 75, 92]); out = []
    for lo, hi in ((0, q[0]), (q[0], q[2]), (q[2], q[3]), (q[3], 999)):
        s = v[(lv >= lo) & (lv < hi)]; out.append(s.mean(0))
    return veg.mean(), out
for t in ts:
    r = f'../artifacts/ref_a/t{t:03d}.jpg'; g = f'shots/{tag}/t{t:03d}.png'
    if not (os.path.exists(r) and os.path.exists(g)): continue
    box = BOX.get(t, (0, 0, 1280, 330))
    for name, p in (('REF ', r), ('MINE', g)):
        veg, o = fol(p, box)
        print(f'{t:3d}s {name} veg {100 * veg:2.0f}% | ' + ' | '.join(f'{nm} {m[0]:3.0f},{m[1]:3.0f},{m[2]:3.0f} r/g {m[0] / m[1]:.2f} b/g {m[2] / m[1]:.2f}' for nm, m in zip(('dark', 'mid', 'lit', 'top'), o)))
