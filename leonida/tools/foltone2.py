# foliage tones of game shots vs a reference frame: python tools/foltone2.py <ref.jpg> <x0,y0,x1,y1 ref> <x0,y0,x1,y1 game> <shot> [shot..]
import sys
from PIL import Image
import numpy as np
def stats(im, box, name):
    a = np.asarray(im.crop(box)).astype(float).reshape(-1, 3); r, g, b = a[:, 0], a[:, 1], a[:, 2]; L = 0.3 * r + 0.59 * g + 0.11 * b
    m = (g > b + 6) & (L < 215); f = a[m]; Lf = L[m]; f = f[np.argsort(Lf)]; n = len(f)
    q = lambda p0, p1: ','.join(str(int(v)) for v in f[int(n * p0):int(n * p1)].mean(0).round())
    mx = f.max(1); mn = f.min(1)
    print(f'{name:28s} veg {m.mean():.2f} | dark {q(0, .25)} | mid {q(.25, .6)} | lit {q(.6, .9)} | top {q(.9, 1)} | sat {((mx - mn) / np.maximum(mx, 1)).mean():.2f} Lstd {Lf.std():.0f}')
ref, rb, gb, *shots = sys.argv[1:]
stats(Image.open(ref).convert('RGB').resize((1280, 720)), tuple(map(int, rb.split(','))), 'REF')
for s in shots: stats(Image.open(s).convert('RGB'), tuple(map(int, gb.split(','))), s[-22:])
