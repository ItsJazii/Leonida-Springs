# pixel difference between two sets of stills: python tools/stilldiff.py <tagA> <tagB>
import sys, glob, os
import numpy as np
from PIL import Image
a, b = sys.argv[1], sys.argv[2]
for f in sorted(glob.glob(f'shots/{a}/s*.png')):
    g = f.replace(f'shots/{a}/', f'shots/{b}/')
    if not os.path.exists(g): continue
    x = np.asarray(Image.open(f).convert('RGB')).astype(int); y = np.asarray(Image.open(g).convert('RGB')).astype(int); d = np.abs(x - y).sum(2)
    print(os.path.basename(f), 'mean abs diff', round(float(d.mean()) / 3, 3), '| pixels differing by >24:', f'{(d > 24).mean() * 100:.3f}%', '| max', int(d.max()))
