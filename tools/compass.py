"""Camera compass bearing of every second of the long reference, read off the minimap's N badge.
The badge (black disc, white N) slides along the border of the minimap rectangle in the direction of north as seen from the player marker.
usage: python tools/compass.py [t0 t1 step]   -> prints second, bearing (0 = north, 90 = east), badge position, detection score"""
import subprocess, sys, math, io
import numpy as np
from PIL import Image
VID = 'new refrence.mp4'
t0, t1, st = (float(v) for v in (sys.argv[1:4] + ['0', '120', '2'][len(sys.argv) - 1:])) if len(sys.argv) > 1 else (0, 120, 2)
BOX = (21, 590, 223, 700); PLAYER = (122, 675.5)            # native 1280x720 pixels
def frame(t):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t), '-i', VID, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True).stdout
    return np.asarray(Image.open(io.BytesIO(out)).convert('L')).astype(np.float32)
yy, xx = np.mgrid[-9:10, -9:10]; rr = np.hypot(xx, yy); ring = (rr >= 4.5) & (rr <= 8); core = rr <= 3.6
def badge(L):
    best = (-1, 0, 0); x0, y0, x1, y1 = BOX
    pts = [(x, y0) for x in range(x0, x1 + 1)] + [(x, y1) for x in range(x0, x1 + 1)] + [(x0, y) for y in range(y0, y1 + 1)] + [(x1, y) for y in range(y0, y1 + 1)]
    for bx, by in pts:
        for dx in (-3, 0, 3):
            for dy in (-3, 0, 3):
                cx, cy = bx + dx, by + dy
                if cy - 9 < 0 or cy + 10 > L.shape[0] or cx - 9 < 0: continue
                w = L[cy - 9: cy + 10, cx - 9: cx + 10]
                dark = (w[ring] < 55).mean(); white = (w[core] > 150).mean()
                s = dark * min(1.0, white * 4)
                if s > best[0]: best = (s, cx, cy)
    return best
for t in np.arange(t0, t1 + 1e-6, st):
    L = frame(t); s, cx, cy = badge(L)
    dx, dy = cx - PLAYER[0], cy - PLAYER[1]
    phi = math.degrees(math.atan2(dx, -dy)); beta = (-phi) % 360
    print(f'{t:6.1f} s  bearing {beta:5.0f}  badge ({cx},{cy}) score {s:.2f}')
