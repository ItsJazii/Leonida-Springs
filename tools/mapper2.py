"""Metric map of the long reference, second pass. The minimap zooms out with speed, so its scale changes all the time.
The dashed GPS line is drawn with a constant width in the world, so its width on screen gives the zoom of every frame:
    scale(t) [m / minimap pixel] = c / width_px(t)
One constant c is fitted against the distance read-out (tools/mapper.py COUNTER_*). Needs artifacts/mm/reg2d.npy and badge_pos.npy (python tools/mapper.py badge / metric).
usage: python tools/mapper2.py            -> artifacts/mm/track_m.npy, metric_water.npy, metric_cnt.npy, metric_meta.json, metric.png"""
import sys, json, math
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
from scipy.optimize import least_squares
sys.argv = [sys.argv[0], 'lib']
import importlib.util
spec = importlib.util.spec_from_file_location('mapper', 'tools/mapper.py'); M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
D, FPS, F, N = M.D, M.FPS, M.F, M.N
k, d = 0.55, 0.0018; T_END = int(438 * FPS)

pos = np.load(D + 'badge_pos.npy'); psi = M.heading_from_badge(pos, k, M.P0); ps = psi.copy()
for i in range(1, N - 1): ps[i] = np.median(psi[i - 1: i + 2])
reg = np.load(D + 'reg2d.npy'); good = reg[:, 2] > 0.55; idx = np.arange(T_END); tt = idx / FPS
lat = np.interp(idx, idx[good], reg[good, 0]); fwd = np.interp(idx, idx[good], reg[good, 1])
sm = lambda v, n=5: np.convolve(np.pad(v, n // 2, mode='edge'), np.ones(n) / n, mode='valid'); lat = sm(lat); fwd = sm(fwd)
hm = np.concatenate([[ps[0]], 0.5 * (ps[1:T_END] + ps[:T_END - 1])])
ex = fwd * np.sin(hm) + lat * np.cos(hm); ez = -fwd * np.cos(hm) + lat * np.sin(hm)

# ---- width of the route line in ground pixels, per frame ----
GXf, GYf = np.meshgrid(np.arange(-45, 45.01, 0.5), np.arange(-10, 50.01, 0.5)); uf, vf, denf = M.project(GXf, GYf, k, d)
ring = (np.hypot(GXf, GYf) > 7) & (np.hypot(GXf, GYf) < 46)
wid = np.full(T_END, np.nan, np.float32)
for t in range(T_END):
    f = F[t].astype(np.float32); cy = ((f[..., 1] - f[..., 0] > 95) & (f[..., 2] - f[..., 0] > 88) & (f[..., 0] < 92) & (f[..., 1] > 138)).astype(np.float32)
    m = (M.sample(cy, uf, vf) > 0.5) & ring
    if m.sum() < 40: continue
    wid[t] = 2 * distance_transform_edt(m).max() * 0.5                 # grid step 0.5 px
ok = ~np.isnan(wid); print('route line visible in', int(ok.sum()), 'of', T_END, 'frames; width px p5/50/95', np.nanpercentile(wid, [5, 50, 95]).round(1))
w = np.interp(idx, idx[ok], wid[ok])
for i in range(3, T_END - 3): w[i] = np.median(w[i - 3: i + 4])
w = sm(w, 9)

obs = M.counter_obs()
vpx = np.hypot(ex, ez) * FPS                                  # ground pixels per second
def scale_dyn(p):
    """the radar zooms out with speed: s -> s0 + s1 * smoothstep(va, vb, speed), followed with a lag tau. Simulated forward (speed = s * pixel speed)."""
    s0, s1, va, vb, tau = p; s = np.empty(T_END); cur = s0
    for i in range(T_END):
        v = cur * vpx[i]; x = min(1.0, max(0.0, (v - va) / max(vb - va, 0.3))); tgt = s0 + s1 * x * x * (3 - 2 * x)
        cur += (tgt - cur) * min(1.0, (1.0 / FPS) / max(tau, 0.3)); s[i] = cur
    return s
def track(p):
    s = scale_dyn(p); return np.column_stack([np.cumsum(ex * s), np.cumsum(ez * s)]), s
def resid(p):
    P, s = track(p); it = int(404 * FPS); hd = ps[it]; dest = P[it] + 20.7 * np.array([math.sin(hd), -math.cos(hd)])
    return np.array([np.linalg.norm(np.array([np.interp(t, tt, P[:, 0]), np.interp(t, tt, P[:, 1])]) - dest) - dm for t, dm in obs])
# The zoom-with-speed model above explains the read-out only to about 20 m rms, so the scale is fitted freely instead: one knot every 8 s, kept smooth, held between
# the slowest (0.3) and fastest (1.1) plausible zoom. Where the boat runs east-west the read-out says nothing about scale; smoothness carries it across.
KN = np.arange(0, 438 + 1e-6, 8.0)
def track(sk):
    s = np.interp(tt, KN, sk); return np.column_stack([np.cumsum(ex * s), np.cumsum(ez * s)]), s
def resid_k(sk):
    P, s = track(sk); it = int(404 * FPS); hd = ps[it]; dest = P[it] + 20.7 * np.array([math.sin(hd), -math.cos(hd)])
    r = [(np.linalg.norm(np.array([np.interp(t, tt, P[:, 0]), np.interp(t, tt, P[:, 1])]) - dest) - dm) / 6.0 for t, dm in obs]
    return np.concatenate([r, 9.0 * np.diff(sk), 0.08 * (sk - 0.55)])
sol = least_squares(resid_k, np.full(len(KN), 0.55), bounds=(0.3, 1.1)); best = sol.x; r = resid_k(best)[: len(obs)] * 6.0
print('free-knot scale fit: residual rms', round(float(np.sqrt((r ** 2).mean())), 1), 'm  max', round(float(np.abs(r).max()), 1), 'm')
print('scale at knots:', ' '.join(f'{int(t)}:{v:.2f}' for t, v in zip(KN, best)))
P, s = track(best); sp = np.hypot(ex, ez) * s * FPS

print('scale m/px every 16 s:', ' '.join(f'{int(t)}:{s[int(t * FPS)]:.2f}' for t in range(0, 438, 16)))
print('speed m/s  every 16 s:', ' '.join(f'{int(t)}:{sp[int(t * FPS): int((t + 16) * FPS)].mean():.1f}' for t in range(0, 432, 16)))
print('path length', round(float(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])).sum())), 'm;  start -> 404 s:', np.round(P[int(404 * FPS)] - P[0]).tolist(), ' extent E-W', round(float(np.ptp(P[:, 0]))), 'N-S', round(float(np.ptp(P[:, 1]))))
print('positions (s: east, south m):', ' '.join(f'{sec}:({P[sec * FPS, 0]:.0f},{P[sec * FPS, 1]:.0f})' for sec in (0, 16, 30, 40, 56, 64, 72, 84, 92, 100, 108, 116, 124, 132, 140, 156, 180, 200, 224, 260, 280, 300, 320, 344, 372, 388, 404, 420, 436)))
np.save(D + 'track_m.npy', np.column_stack([tt, P, ps[:T_END], s, sp]))

# ---- metric mosaic, 1 px = 1 m, north up ----
MX, MY = np.meshgrid(np.arange(-100, 101, 1.0), np.arange(-14, 131, 1.0)); u, v, den = M.project(MX, MY, k, d)
wgt = 1.0 / (1.0 + (np.maximum(MY, 0) / 45.0) ** 4 + (np.abs(MX) / 90.0) ** 6) * (den > 0.25)
pad = 170; x0, z0 = P[:, 0].min() - pad, P[:, 1].min() - pad; Wm, Hm = int(np.ptp(P[:, 0]) + 2 * pad), int(np.ptp(P[:, 1]) + 2 * pad)
acc = np.zeros((Hm, Wm), np.float32); cnt = np.zeros((Hm, Wm), np.float32)
for t in range(T_END):
    c, okm = M.classify(t); regn = okm[95:113, 94:135] > 0.5
    if regn.sum() < 30: continue
    fr = F[t].astype(np.float32); rb = fr[..., 0] - fr[..., 2]; cw = np.median(rb[95:113, 94:135][regn])
    a = M.sample((rb - cw < 18.0).astype(np.float32), u, v); ww = M.sample(okm, u, v) * wgt * (0.3 + s[t]) ** -2
    fv = np.array([math.sin(ps[t]), -math.cos(ps[t])]); rv = np.array([math.cos(ps[t]), math.sin(ps[t])])
    wx = P[t, 0] + s[t] * (MY * fv[0] + MX * rv[0]) - x0; wz = P[t, 1] + s[t] * (MY * fv[1] + MX * rv[1]) - z0
    n = max(1, int(math.ceil(s[t])))
    for ox in range(n):
        for oz in range(n):
            ix = np.floor(wx).astype(np.int32) + ox; iz = np.floor(wz).astype(np.int32) + oz; m = (ww > 0.02) & (ix >= 0) & (iz >= 0) & (ix < Wm) & (iz < Hm)
            np.add.at(acc, (iz[m], ix[m]), (a * ww)[m]); np.add.at(cnt, (iz[m], ix[m]), ww[m])
water = np.where(cnt > 0.1, acc / np.maximum(cnt, 1e-6), 0.0)
np.save(D + 'metric_water.npy', water); np.save(D + 'metric_cnt.npy', cnt); json.dump({'x0': float(x0), 'z0': float(z0), 'c': [float(v) for v in best]}, open(D + 'metric_meta.json', 'w'))
known = cnt > 0.1; wv = np.clip((water - 0.4) / 0.2, 0, 1); rgb = np.zeros((Hm, Wm, 3), np.uint8)
rgb[..., 0] = np.where(known, 150 - 110 * wv, 24); rgb[..., 1] = np.where(known, 160 - 40 * wv, 28); rgb[..., 2] = np.where(known, 70 + 150 * wv, 30)
Z = 2; im = Image.fromarray(rgb).resize((Wm * Z, Hm * Z), Image.NEAREST); dr = ImageDraw.Draw(im); pts = [((p[0] - x0) * Z, (p[1] - z0) * Z) for p in P]; dr.line(pts, fill=(255, 235, 60), width=2)
for sec in range(0, 438, 10):
    q = pts[sec * FPS]; dr.ellipse([q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3], fill=(255, 80, 60))
    if sec % 20 == 0: dr.text((q[0] + 6, q[1] - 5), str(sec), fill=(255, 255, 255))
for g in range(0, Hm, 100): dr.line([(0, g * Z), (10, g * Z)], fill=(255, 255, 255)); dr.text((14, g * Z - 5), f'{g} m', fill=(255, 255, 255))
im.save(D + 'metric.png'); print('metric mosaic', im.size, 'extent m', Wm, Hm)
