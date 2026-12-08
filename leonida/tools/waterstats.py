"""mean colour of fixed water regions in the calibration views vs the 4K reference. usage: python tools/waterstats.py <tag>"""
import sys, numpy as np
from PIL import Image
tag = sys.argv[1]
def m(path, box, w=780.0):
    a = np.array(Image.open(path).convert('RGB')).astype(float); k = a.shape[1] / w; x0, y0, x1, y1 = box
    return a[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)].reshape(-1, 3).mean(0).round(0).astype(int).tolist()
print('REF 22s near water', m('../artifacts/water_study/ref4k_22.jpg', (30, 275, 250, 335)), m('../artifacts/water_study/ref4k_22.jpg', (520, 285, 760, 335)), ' tree reflection', m('../artifacts/water_study/ref4k_22.jpg', (40, 215, 260, 255)))
print('MINE k22 near water', m(f'shots/{tag}/k22.png', (30, 275, 250, 335)), m(f'shots/{tag}/k22.png', (520, 285, 760, 335)), ' tree reflection', m(f'shots/{tag}/k22.png', (40, 215, 260, 255)))
print('REF 19s near right ', m('../artifacts/water_study/ref4k_19.jpg', (590, 290, 770, 420)), ' MINE k19', m(f'shots/{tag}/k19.png', (590, 290, 770, 420)))
