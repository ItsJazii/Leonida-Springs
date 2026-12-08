"""Reconstruct the reference's map and the boat's track from the minimap of "new refrence.mp4".

The minimap is boat-heading-up and drawn in perspective (the ground tilted away from the viewer). The N badge slides along its border in the
direction of north, the land / water shapes flow past the fixed player marker. So:
  1. track the N badge through every frame (dynamic programming along the border)      -> heading(t)
  2. rectify each frame to a top-down, boat-centred picture (two parameters: squash k, perspective d)
  3. register consecutive rectified frames (rotation known from 1, forward shift searched) -> speed(t)
  4. dead-reckon the track, splat every frame into a north-up mosaic                   -> water mask + track
usage:  python tools/mapper.py badge | calib | track [k d] | all [k d]
input:  artifacts/mm/mini_2fps.rgb  (ffmpeg -i "new refrence.mp4" -vf "fps=2,crop=236:150:8:570" -f rawvideo -pix_fmt rgb24 ...)
"""
import sys, json, math
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, binary_dilation

D = 'artifacts/mm/'; W, H, FPS = 236, 150, 2
BOX = (13, 19, 214, 130); P0 = (114.0, 105.0)             # minimap rectangle and player marker in crop pixels
raw = np.fromfile(D + 'mini_2fps.rgb', dtype=np.uint8); N = raw.size // (W * H * 3); F = raw[: N * W * H * 3].reshape(N, H, W, 3)

# ---------------------------------------------------------------- 1. N badge
def border_path():
    x0, y0, x1, y1 = BOX; pts = []
    pts += [(x, y1) for x in range(x0, x1)] + [(x1, y) for y in range(y1, y0, -1)] + [(x, y0) for x in range(x1, x0, -1)] + [(x0, y) for y in range(y0, y1)]
    return np.array(pts, np.int32)

def track_badge():
    path = border_path(); P = len(path); R = 10
    yy, xx = np.mgrid[-R: R + 1, -R: R + 1]; rr = np.hypot(xx, yy)
    ring = (rr >= 3.2) & (rr <= 6.0); core = rr <= 3.0; out = (rr >= 7.8) & (rr <= 9.8)
    pad = 14; S = np.zeros((N, P), np.float32); off = np.zeros((N, P, 2), np.int8)
    for t in range(N):
        f = np.pad(F[t].astype(np.int16), ((pad, pad), (pad, pad), (0, 0)), mode='edge'); mx = f.max(2); mn = f.min(2); lum = f.mean(2)
        dark = (mx < 78).astype(np.float32); white = (mn > 165).astype(np.float32)
        for i, (bx, by) in enumerate(path):
            best = 0.0
            for dx, dy in ((0, 0), (0, 3), (0, -3), (3, 0), (-3, 0)):
                cx, cy = bx + dx + pad, by + dy + pad
                wd = dark[cy - R: cy + R + 1, cx - R: cx + R + 1]; ww = white[cy - R: cy + R + 1, cx - R: cx + R + 1]; wl = lum[cy - R: cy + R + 1, cx - R: cx + R + 1]
                d = wd[ring].mean(); wh = ww[core].mean(); con = np.clip((wl[out].mean() - wl[ring].mean()) / 55.0, 0, 1)
                s = d * min(1.0, wh * 3.5) * (0.35 + 0.65 * con)
                if s > best: best = s; off[t, i] = (dx, dy)
            S[t, i] = best
        if t % 200 == 0: print('badge scores', t, '/', N, flush=True)
    # Viterbi along the (circular) border: the badge cannot jump
    MAXJ, LAM = 46, 0.012; cost = np.full((N, P), -1e9, np.float32); back = np.zeros((N, P), np.int16); cost[0] = S[0]
    idx = np.arange(P)
    for t in range(1, N):
        best = np.full(P, -1e9, np.float32); arg = np.zeros(P, np.int16)
        for j in range(-MAXJ, MAXJ + 1):
            c = np.roll(cost[t - 1], j) - LAM * abs(j)              # coming from idx - j
            m = c > best; best[m] = c[m]; arg[m] = j
        cost[t] = best + S[t]; back[t] = arg
    p = np.zeros(N, np.int32); p[-1] = int(cost[-1].argmax())
    for t in range(N - 1, 0, -1): p[t - 1] = (p[t] - back[t][p[t]]) % P
    pos = path[p].astype(np.float32) + off[np.arange(N), p]
    np.save(D + 'badge_pos.npy', pos); np.save(D + 'badge_score.npy', S[np.arange(N), p])
    return pos

def heading_from_badge(pos, k=1.0, origin=P0):
    dx = pos[:, 0] - origin[0]; dy = pos[:, 1] - origin[1]
    ang = np.arctan2(dx, -dy)                                       # screen angle of north, clockwise from up
    phi = np.arctan2(k * np.sin(ang), np.cos(ang))                  # undo the vertical squash of the tilted map
    return np.unwrap(-phi)                                          # heading: bearing of "up", radians, continuous

# ---------------------------------------------------------------- 2. classification + rectification
def classify(t):
    f = F[t].astype(np.float32); r, g, b = f[..., 0], f[..., 1], f[..., 2]
    c = np.clip((b - r) / (r + g + b + 1.0) / 0.28, 0, 1)            # 1 = water (blue), 0 = land (olive)
    bad = ((g > 195) & (b > 175) & (r < 165)) | (f.min(2) > 185) | ((r > 140) & (b > 190) & (g < 185)) | (f.max(2) < 75)   # route, text, POI icons, markers
    bad = binary_dilation(bad, iterations=2)
    ok = np.zeros((H, W), bool); ok[BOX[1] + 4: BOX[3] - 3, BOX[0] + 4: BOX[2] - 3] = True
    ok[BOX[1]: BOX[1] + 18, BOX[0]: BOX[0] + 62] = False              # distance read-out
    return c, (ok & ~bad).astype(np.float32)

def project(X, Y, k, d):
    den = 1.0 + d * Y
    return P0[0] + X / den, P0[1] - k * Y / den, den

def sample(img, u, v):
    return map_coordinates(img, [v, u], order=1, mode='constant', cval=0.0)

GX, GY = np.meshgrid(np.arange(-96, 97, 3.0), np.arange(-18, 181, 3.0))
def register(k, d, psi, frames, shifts=np.arange(-1.5, 9.01, 0.5)):
    """forward shift (player-row pixels) between consecutive frames, and the correlation reached"""
    u1, v1, den1 = project(GX, GY, k, d); ins1 = (den1 > 0.25)
    out_s = np.zeros(len(frames), np.float32); out_c = np.zeros(len(frames), np.float32); prev = None
    for n, t in enumerate(frames):
        c, ok = classify(t); cur = (c, ok)
        if prev is not None:
            a = sample(c, u1, v1); wa = sample(ok, u1, v1) * ins1
            dpsi = psi[t] - psi[t - 1]; cs, sn = math.cos(dpsi), math.sin(dpsi)
            Xr = GX * cs + GY * sn; Yr = GY * cs - GX * sn
            best = (-2, 0)
            for s in shifts:
                u0, v0, den0 = project(Xr, Yr + s, k, d)
                b = sample(prev[0], u0, v0); wb = sample(prev[1], u0, v0) * (den0 > 0.25)
                w = wa * wb; sw = w.sum()
                if sw < 150: continue
                ma = (a * w).sum() / sw; mb = (b * w).sum() / sw
                va = ((a - ma) ** 2 * w).sum() / sw; vb = ((b - mb) ** 2 * w).sum() / sw
                if va < 1e-4 or vb < 1e-4: continue
                cc = ((a - ma) * (b - mb) * w).sum() / sw / math.sqrt(va * vb)
                if cc > best[0]: best = (cc, s)
            out_c[n], out_s[n] = best
        prev = cur
    return out_s, out_c

def register2(k, d, psi, pairs, fwd=np.arange(-2, 40.01, 1.0), lat=np.arange(-6, 6.01, 2.0)):
    """wide-baseline check: frames several seconds apart, rotation from the badge, forward and lateral shift searched. Returns the mean best correlation."""
    u1, v1, den1 = project(GX, GY, k, d); ins1 = (den1 > 0.25); tot = []; cache = {}
    def cl(t):
        if t not in cache: cache[t] = classify(t)
        return cache[t]
    for t0, t1 in pairs:
        c1, ok1 = cl(t1); c0, ok0 = cl(t0)
        a = sample(c1, u1, v1); wa = sample(ok1, u1, v1) * ins1
        dpsi = psi[t1] - psi[t0]; cs, sn = math.cos(dpsi), math.sin(dpsi)
        Xr = GX * cs + GY * sn; Yr = GY * cs - GX * sn; best = -2
        for s in fwd:
            for l in lat:
                u0, v0, den0 = project(Xr + l, Yr + s, k, d)
                b = sample(c0, u0, v0); wb = sample(ok0, u0, v0) * (den0 > 0.25)
                w = wa * wb; sw = w.sum()
                if sw < 400: continue
                ma = (a * w).sum() / sw; mb = (b * w).sum() / sw
                va = ((a - ma) ** 2 * w).sum() / sw; vb = ((b - mb) ** 2 * w).sum() / sw
                if va < 1e-4 or vb < 1e-4: continue
                best = max(best, ((a - ma) * (b - mb) * w).sum() / sw / math.sqrt(va * vb))
        if best > -1: tot.append(best)
    return float(np.mean(tot)), len(tot)

if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if mode == 'badge':
        pos = track_badge(); sc = np.load(D + 'badge_score.npy')
        for k in (1.0, 0.37):
            psi = np.degrees(heading_from_badge(pos, k)) % 360
            print(f'k={k}: ' + ' '.join(f'{t}s:{psi[t * FPS]:.0f}' for t in (4, 12, 16, 20, 24, 28, 40, 48, 56, 64, 72, 80, 88, 96, 104, 112, 116, 120, 128, 136, 150, 180, 220, 260, 300, 340, 380, 404, 430)))
        print('mean score', sc.mean().round(3), 'frames with score < 0.15:', int((sc < 0.15).sum()))
    elif mode == 'calib':
        pos = np.load(D + 'badge_pos.npy'); frames = list(range(2 * FPS, 150 * FPS))
        for origin, oname in ((P0, 'player'), ((113.5, 74.5), 'centre')):
            for kb in (1.0, None):
                for k in (0.3, 0.37, 0.45, 0.55, 0.7):
                    for d in (0.0015, 0.0023, 0.0032):
                        psi = heading_from_badge(pos, k if kb is None else kb, origin)
                        s, c = register(k, d, psi, frames); mv = s > 0.75
                        print(f'origin {oname:6s} badge-k {"same" if kb is None else "1":4s} k {k:.2f} d {d:.4f}  corr all {c.mean():.4f}  moving {c[mv].mean():.4f}  turning {c[np.abs(np.diff(psi[frames[0] - 1: frames[-1] + 1])) > 0.03].mean():.4f}', flush=True)
    elif mode == 'calib2':
        pos = np.load(D + 'badge_pos.npy'); G = 6
        pairs = [(t, t + G) for t in range(6 * FPS, 150 * FPS, 5)] + [(t, t + G) for t in range(205 * FPS, 300 * FPS, 9)]
        for origin, oname, kb in ((P0, 'player', None), ((113.5, 74.5), 'centre', 1.0), (P0, 'player', 1.0), ((113.5, 74.5), 'centre', None)):
            for k in (0.4, 0.55, 0.7, 0.85, 1.0):
                for d in (0.0, 0.0008, 0.0015, 0.0025):
                    psi = heading_from_badge(pos, k if kb is None else kb, origin)
                    c, n = register2(k, d, psi, pairs)
                    print(f'origin {oname:6s} badge-k {"same" if kb is None else "1":4s} k {k:.2f} d {d:.4f}  corr {c:.4f}  ({n} pairs)', flush=True)
    elif mode in ('track', 'all'):
        k = float(sys.argv[2]) if len(sys.argv) > 2 else 0.55; d = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0015
        oname = sys.argv[4] if len(sys.argv) > 4 else 'centre'; kb = None if (len(sys.argv) > 5 and sys.argv[5] == 'same') else 1.0
        origin = P0 if oname == 'player' else (113.5, 74.5)
        pos = np.load(D + 'badge_pos.npy'); psi = heading_from_badge(pos, k if kb is None else kb, origin)
        ps = psi.copy()
        for i in range(1, N - 1): ps[i] = np.median(psi[i - 1: i + 2])                       # knock out single-frame badge glitches
        T_END = int(438 * FPS)
        sh, cc = register(k, d, ps, list(range(0, T_END)))
        good = cc > 0.55; idx = np.arange(T_END); sh2 = np.interp(idx, idx[good], sh[good]) if good.sum() > 10 else sh
        sh2 = np.convolve(np.pad(sh2, 2, mode='edge'), np.ones(5) / 5, mode='valid')              # 2.5 s smoothing
        P = np.zeros((T_END, 2)); 
        for t in range(1, T_END):
            hm = 0.5 * (ps[t] + ps[t - 1]); P[t] = P[t - 1] + sh2[t] * np.array([math.sin(hm), -math.cos(hm)])
        np.save(D + 'track_px.npy', np.column_stack([P, ps[:T_END], sh2, cc])); print('track length (player-row px):', float(sh2.sum().round(1)), ' frames with weak registration:', int((~good).sum()))
        # ---- mosaic (north up, 1 px = 1 player-row pixel) ----
        MX, MY = np.meshgrid(np.arange(-100, 101, 1.0), np.arange(-14, 131, 1.0))
        u, v, den = project(MX, MY, k, d); wgt = 1.0 / (1.0 + (np.maximum(MY, 0) / 45.0) ** 4 + (np.abs(MX) / 90.0) ** 6) * (den > 0.25)     # trust what is close to the boat
        pad = 260; x0, z0 = P[:, 0].min() - pad, P[:, 1].min() - pad; Wm, Hm = int(np.ptp(P[:, 0]) + 2 * pad), int(np.ptp(P[:, 1]) + 2 * pad)
        acc = np.zeros((Hm, Wm), np.float32); cnt = np.zeros((Hm, Wm), np.float32)
        for t in range(0, T_END):
            c, ok = classify(t)
            # the panel is translucent: the picture behind it shifts every colour. The boat always floats, so "water" is whatever looks like the patch round the player marker.
            reg = ok[95:113, 94:135] > 0.5
            if reg.sum() < 30: continue
            fr = F[t].astype(np.float32); rb = fr[..., 0] - fr[..., 2]                      # land is redder / less blue than water by a fixed amount (bimodal: +3 water, +33 land)
            cw = np.median(rb[95:113, 94:135][reg]); a = sample((rb - cw < 18.0).astype(np.float32), u, v); w = sample(ok, u, v) * wgt
            f = np.array([math.sin(ps[t]), -math.cos(ps[t])]); r = np.array([math.cos(ps[t]), math.sin(ps[t])])
            wx = P[t, 0] + MY * f[0] + MX * r[0] - x0; wz = P[t, 1] + MY * f[1] + MX * r[1] - z0
            ix = np.round(wx).astype(np.int32); iz = np.round(wz).astype(np.int32); m = (w > 0.02) & (ix >= 0) & (iz >= 0) & (ix < Wm) & (iz < Hm)
            np.add.at(acc, (iz[m], ix[m]), (a * w)[m]); np.add.at(cnt, (iz[m], ix[m]), w[m])
        water = np.where(cnt > 0.15, acc / np.maximum(cnt, 1e-6), 0.0)
        np.save(D + 'mosaic_water.npy', water); np.save(D + 'mosaic_cnt.npy', cnt); json.dump({'x0': float(x0), 'z0': float(z0), 'k': k, 'd': d, 'origin': oname}, open(D + 'mosaic_meta.json', 'w'))
        # picture: water blue, land green, unknown dark; track in yellow with a tick every 10 s and a label every 20 s
        rgb = np.zeros((Hm, Wm, 3), np.uint8); known = cnt > 0.15
        wv = np.clip((water - 0.4) / 0.2, 0, 1)
        rgb[..., 0] = np.where(known, 150 - 110 * wv, 24); rgb[..., 1] = np.where(known, 160 - 40 * wv, 28); rgb[..., 2] = np.where(known, 70 + 150 * wv, 30)
        im = Image.fromarray(rgb).resize((Wm * 2, Hm * 2), Image.NEAREST)
        from PIL import ImageDraw
        dr = ImageDraw.Draw(im); pts = [((p[0] - x0) * 2, (p[1] - z0) * 2) for p in P]; dr.line(pts, fill=(255, 235, 60), width=2)
        for sec in range(0, 438, 10):
            q = pts[sec * FPS]; dr.ellipse([q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3], fill=(255, 80, 60))
            if sec % 20 == 0: dr.text((q[0] + 5, q[1] - 5), str(sec), fill=(255, 255, 255))
        im.save(D + 'mosaic.png'); print('mosaic', im.size)

# ================================================================= metric reconstruction
# Distance read-out of the minimap, read by eye from artifacts/mm/counter.png: (second, value shown from then on). Miles, then feet near the end.
COUNTER_MI = [(19.5, .76), (28, .75), (33, .74), (39, .73), (42, .72), (54, .71), (62, .70), (67.5, .69), (86, .70), (90, .71), (92.5, .70), (102, .69), (106, .68), (108, .67), (110, .66),
    (113.5, .65), (118.5, .64), (126, .63), (127.5, .62), (131, .61), (134.5, .60), (137, .59), (141.5, .58), (145.5, .57), (147, .56), (152.5, .55), (155.5, .54), (164.5, .53), (170.5, .52),
    (186, .51), (191.5, .50), (196.5, .49), (202, .48), (205.5, .47), (208.5, .46), (212, .45), (216, .44), (219.5, .43), (224, .42), (264, .41), (269, .40), (270, .39), (277, .38), (279, .37),
    (283, .36), (285.5, .35), (288, .34), (291, .33), (295.5, .32), (298.5, .31), (302.5, .30), (307, .29), (311, .28), (316, .27), (318, .26), (321.5, .25), (326.5, .24), (330, .23), (333, .21),
    (336, .20), (337, .19), (340.5, .18), (346.5, .17), (372, .16), (376.5, .15), (381.5, .14), (384, .13), (387, .12), (389.5, .11)]
COUNTER_FT = [(394, 403), (395.5, 378), (396, 363), (397, 333), (397.5, 318), (398, 300), (401.5, 152), (402, 141), (402.5, 124), (403, 108), (403.5, 93), (404, 68)]
MI = 1609.34

def counter_obs():
    """[(second, metres to the destination)] at the moments the read-out changes (value = midway between the two readings)"""
    obs = []; prev = .77
    for t, v in COUNTER_MI:
        if abs(v - prev) < 0.015: obs.append((t, (v + prev) / 2 * MI))
        prev = v
    return obs + [(t, f * 0.3048) for t, f in COUNTER_FT]

def register2d(k, d, psi, frames):
    """per-frame ground displacement (lateral, forward) in player-row pixels: forward search, then lateral, then forward again"""
    u1, v1, den1 = project(GX, GY, k, d); ins1 = (den1 > 0.25); out = np.zeros((len(frames), 3), np.float32); prev = None
    def score(a, wa, pc, pok, Xr, Yr, l, s):
        u0, v0, den0 = project(Xr + l, Yr + s, k, d); b = sample(pc, u0, v0); wb = sample(pok, u0, v0) * (den0 > 0.25); w = wa * wb; sw = w.sum()
        if sw < 150: return -2
        ma = (a * w).sum() / sw; mb = (b * w).sum() / sw; va = ((a - ma) ** 2 * w).sum() / sw; vb = ((b - mb) ** 2 * w).sum() / sw
        return -2 if va < 1e-4 or vb < 1e-4 else ((a - ma) * (b - mb) * w).sum() / sw / math.sqrt(va * vb)
    for n, t in enumerate(frames):
        c, ok = classify(t)
        if prev is not None:
            a = sample(c, u1, v1); wa = sample(ok, u1, v1) * ins1
            dpsi = psi[t] - psi[t - 1]; cs, sn = math.cos(dpsi), math.sin(dpsi); Xr = GX * cs + GY * sn; Yr = GY * cs - GX * sn
            f = max(((score(a, wa, prev[0], prev[1], Xr, Yr, 0.0, s), s) for s in np.arange(-3, 10.01, 0.5)))[1]
            l = max(((score(a, wa, prev[0], prev[1], Xr, Yr, l, f), l) for l in np.arange(-5, 5.01, 0.5)))[1]
            cc, f = max(((score(a, wa, prev[0], prev[1], Xr, Yr, l, s), s) for s in np.arange(f - 1, f + 1.01, 0.25)))
            out[n] = (l, f, cc)
        prev = (c, ok)
    return out

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'metric':
    from scipy.optimize import least_squares
    k, d = 0.55, 0.0018; T_END = int(438 * FPS)
    pos = np.load(D + 'badge_pos.npy'); psi = heading_from_badge(pos, k, P0); ps = psi.copy()
    for i in range(1, N - 1): ps[i] = np.median(psi[i - 1: i + 2])
    try: reg = np.load(D + 'reg2d.npy'); assert len(reg) == T_END
    except Exception: reg = register2d(k, d, ps, list(range(T_END))); np.save(D + 'reg2d.npy', reg)
    good = reg[:, 2] > 0.55; idx = np.arange(T_END)
    lat = np.interp(idx, idx[good], reg[good, 0]); fwd = np.interp(idx, idx[good], reg[good, 1])
    sm = lambda v: np.convolve(np.pad(v, 2, mode='edge'), np.ones(5) / 5, mode='valid'); lat = sm(lat); fwd = sm(fwd)
    print('mean |lateral| / mean forward px per frame:', float(np.abs(lat).mean().round(2)), '/', float(fwd.mean().round(2)), ' weak frames', int((~good).sum()))
    hm = np.concatenate([[ps[0]], 0.5 * (ps[1:T_END] + ps[:T_END - 1])])
    ex = fwd * np.sin(hm) + lat * np.cos(hm); ez = -fwd * np.cos(hm) + lat * np.sin(hm)          # per-frame displacement in pixels, east / south
    KN = np.arange(0, 438 + 1e-6, 8.0); obs = counter_obs(); tt = idx / FPS
    def track(sk):
        s = np.interp(tt, KN, sk); return np.column_stack([np.cumsum(ex * s), np.cumsum(ez * s)]), s
    def resid(sk):
        P, s = track(sk); it = int(404 * FPS); hd = ps[it]; dest = P[it] + 20.7 * np.array([math.sin(hd), -math.cos(hd)])     # 68 ft beyond the 404 s position
        r = [(np.linalg.norm(np.array([np.interp(t, tt, P[:, 0]), np.interp(t, tt, P[:, 1])]) - dest) - dm) / 6.0 for t, dm in obs]
        return np.concatenate([r, 6.0 * np.diff(sk), 0.02 * (sk - 0.5)])
    sol = least_squares(resid, np.full(len(KN), 0.5), bounds=(0.12, 1.6))
    P, s = track(sol.x); r = resid(sol.x)[: len(obs)] * 6.0
    print('scale m/px at knots:', ' '.join(f'{int(t)}:{v:.2f}' for t, v in zip(KN, sol.x)))
    print('distance residual (m): rms', float(np.sqrt((r ** 2).mean()).round(1)), 'max', float(np.abs(r).max().round(1)), ' path length', float(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])).sum().round(0)), 'm')
    sp = np.hypot(ex, ez) * s * FPS
    print('speed m/s per 8 s:', ' '.join(f'{int(t)}:{sp[int(t * FPS): int((t + 8) * FPS)].mean():.1f}' for t in KN[:-1]))
    np.save(D + 'track_m.npy', np.column_stack([tt, P, ps[:T_END], s, sp]))
    # ---- metric mosaic, 1 px = 1 m, north up ----
    MX, MY = np.meshgrid(np.arange(-100, 101, 1.0), np.arange(-14, 131, 1.0)); u, v, den = project(MX, MY, k, d)
    wgt = 1.0 / (1.0 + (np.maximum(MY, 0) / 45.0) ** 4 + (np.abs(MX) / 90.0) ** 6) * (den > 0.25)
    pad = 170; x0, z0 = P[:, 0].min() - pad, P[:, 1].min() - pad; Wm, Hm = int(np.ptp(P[:, 0]) + 2 * pad), int(np.ptp(P[:, 1]) + 2 * pad)
    acc = np.zeros((Hm, Wm), np.float32); cnt = np.zeros((Hm, Wm), np.float32)
    for t in range(T_END):
        c, ok = classify(t); regn = ok[95:113, 94:135] > 0.5
        if regn.sum() < 30: continue
        fr = F[t].astype(np.float32); rb = fr[..., 0] - fr[..., 2]; cw = np.median(rb[95:113, 94:135][regn])
        a = sample((rb - cw < 18.0).astype(np.float32), u, v); w = sample(ok, u, v) * wgt * (0.3 + s[t]) ** -2      # zoomed-in frames are sharper per metre
        f = np.array([math.sin(ps[t]), -math.cos(ps[t])]); rr = np.array([math.cos(ps[t]), math.sin(ps[t])])
        wx = P[t, 0] + s[t] * (MY * f[0] + MX * rr[0]) - x0; wz = P[t, 1] + s[t] * (MY * f[1] + MX * rr[1]) - z0
        # splat with a footprint of about one source pixel
        n = max(1, int(round(s[t] * 1.2)))
        for ox in range(n):
            for oz in range(n):
                ix = np.floor(wx).astype(np.int32) + ox; iz = np.floor(wz).astype(np.int32) + oz; m = (w > 0.02) & (ix >= 0) & (iz >= 0) & (ix < Wm) & (iz < Hm)
                np.add.at(acc, (iz[m], ix[m]), (a * w)[m]); np.add.at(cnt, (iz[m], ix[m]), w[m])
    water = np.where(cnt > 0.1, acc / np.maximum(cnt, 1e-6), 0.0)
    np.save(D + 'metric_water.npy', water); np.save(D + 'metric_cnt.npy', cnt); json.dump({'x0': float(x0), 'z0': float(z0)}, open(D + 'metric_meta.json', 'w'))
    from PIL import ImageDraw
    known = cnt > 0.1; wv = np.clip((water - 0.4) / 0.2, 0, 1); rgb = np.zeros((Hm, Wm, 3), np.uint8)
    rgb[..., 0] = np.where(known, 150 - 110 * wv, 24); rgb[..., 1] = np.where(known, 160 - 40 * wv, 28); rgb[..., 2] = np.where(known, 70 + 150 * wv, 30)
    Z = 2; im = Image.fromarray(rgb).resize((Wm * Z, Hm * Z), Image.NEAREST); dr = ImageDraw.Draw(im); pts = [((p[0] - x0) * Z, (p[1] - z0) * Z) for p in P]; dr.line(pts, fill=(255, 235, 60), width=2)
    for sec in range(0, 438, 10):
        q = pts[sec * FPS]; dr.ellipse([q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3], fill=(255, 80, 60))
        if sec % 20 == 0: dr.text((q[0] + 6, q[1] - 5), str(sec), fill=(255, 255, 255))
    for gx in range(0, Wm, 100): dr.line([(gx * Z, 0), (gx * Z, 8)], fill=(255, 255, 255)); dr.text((gx * Z + 2, 10), f'{gx}m', fill=(255, 255, 255))
    im.save(D + 'metric.png'); print('metric mosaic', im.size, 'extent m', Wm, Hm)
