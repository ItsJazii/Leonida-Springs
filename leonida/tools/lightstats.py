"""Lighting comparison, reference frame vs game frame at the same run second.
usage: python tools/lightstats.py <tag> [t1,t2,...]      (after node tools/run.mjs <tag> ...)
Prints, for the whole frame (minimap excluded) and for three horizontal bands, the luminance percentiles (display values 0-255),
mean colour and mean saturation. The tone curve, exposure and colour balance are right when these agree."""
import sys, glob, os
import numpy as np
from PIL import Image
tag = sys.argv[1]
ts = [int(v) for v in sys.argv[2].split(',')] if len(sys.argv) > 2 else sorted(int(os.path.basename(f)[1:4]) for f in glob.glob(f'shots/{tag}/t*.png'))
W, H = 640, 360
def load(p):
    a = np.asarray(Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32)
    m = np.ones((H, W), bool); m[int(H * 0.76):, : int(W * 0.2)] = False          # minimap
    return a, m
def stats(a, m):
    px = a[m]; lum = px @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mx = px.max(1); sat = ((mx - px.min(1)) / np.maximum(mx, 1)).mean()
    return np.percentile(lum, [2, 10, 25, 50, 75, 90, 98]), px.mean(0), sat
def fmt(s):
    p, c, sat = s
    return 'p2/10/25/50/75/90/98 ' + ' '.join(f'{v:3.0f}' for v in p) + f' | rgb {c[0]:3.0f},{c[1]:3.0f},{c[2]:3.0f} sat {sat:.2f}'
tot = {'ref': [], 'mine': []}
for t in ts:
    r = f'../artifacts/ref_a/t{t:03d}.jpg'; g = f'shots/{tag}/t{t:03d}.png'
    if not (os.path.exists(r) and os.path.exists(g)): continue
    (ra, rm), (ga, gm) = load(r), load(g)
    print(f't{t:03d}  REF  {fmt(stats(ra, rm))}')
    print(f'      MINE {fmt(stats(ga, gm))}')
    for name, y0, y1 in (('top', 0, 0.33), ('mid', 0.33, 0.6), ('low', 0.6, 1.0)):
        b = np.zeros((H, W), bool); b[int(H * y0): int(H * y1)] = True
        sr, sg = stats(ra, rm & b), stats(ga, gm & b)
        print(f'   {name}  REF p10/50/90 {sr[0][1]:3.0f} {sr[0][3]:3.0f} {sr[0][5]:3.0f} rgb {sr[1][0]:3.0f},{sr[1][1]:3.0f},{sr[1][2]:3.0f} s{sr[2]:.2f}   MINE p10/50/90 {sg[0][1]:3.0f} {sg[0][3]:3.0f} {sg[0][5]:3.0f} rgb {sg[1][0]:3.0f},{sg[1][1]:3.0f},{sg[1][2]:3.0f} s{sg[2]:.2f}')
    def sky(a_, m_):
        top = a_[: int(H * 0.45)]; mx_ = top.max(2); mn_ = top.min(2); return float(((mn_ > 150) & ((mx_ - mn_) < 60)).mean())
    print(f'   open sky in the upper 45%: REF {sky(ra, rm) * 100:.0f}%  MINE {sky(ga, gm) * 100:.0f}%')
    tot['ref'].append(np.concatenate([stats(ra, rm)[0], stats(ra, rm)[1], [stats(ra, rm)[2]]])); tot['mine'].append(np.concatenate([stats(ga, gm)[0], stats(ga, gm)[1], [stats(ga, gm)[2]]]))
if tot['ref']:
    r = np.mean(tot['ref'], 0); g = np.mean(tot['mine'], 0)
    print('MEAN  REF  p2/10/25/50/75/90/98 ' + ' '.join(f'{v:3.0f}' for v in r[:7]) + f' | rgb {r[7]:3.0f},{r[8]:3.0f},{r[9]:3.0f} sat {r[10]:.2f}')
    print('      MINE p2/10/25/50/75/90/98 ' + ' '.join(f'{v:3.0f}' for v in g[:7]) + f' | rgb {g[7]:3.0f},{g[8]:3.0f},{g[9]:3.0f} sat {g[10]:.2f}')

# ---- colour by tonal band over all frames: what the grade has to do ----
if tot['ref']:
    acc = {'ref': [], 'mine': []}
    for t in ts:
        r = f'../artifacts/ref_a/t{t:03d}.jpg'; g = f'shots/{tag}/t{t:03d}.png'
        if not (os.path.exists(r) and os.path.exists(g)): continue
        for k, p in (('ref', r), ('mine', g)):
            a, m = load(p); acc[k].append(a[m])
    print('colour by luminance band (share %, mean r,g,b, r/g, b/g):')
    for k in ('ref', 'mine'):
        px = np.concatenate(acc[k]); lum = px @ np.array([0.2126, 0.7152, 0.0722], np.float32); row = []
        for lo, hi in ((0, 40), (40, 80), (80, 120), (120, 170), (170, 256)):
            s = px[(lum >= lo) & (lum < hi)]
            row.append(f'{lo}-{hi}: {100 * len(s) / len(px):4.1f}% {s[:, 0].mean():3.0f},{s[:, 1].mean():3.0f},{s[:, 2].mean():3.0f} {s[:, 0].mean() / s[:, 1].mean():.2f} {s[:, 2].mean() / s[:, 1].mean():.2f}')
        print(f'  {k:5s}', ' | '.join(row))
