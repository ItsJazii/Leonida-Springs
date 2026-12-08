"""Model twigs / fronds / moss / ground plants as real geometry and render them into card atlases with Cycles.
run:  blender -b -P tools/bl/atlas.py -- <outdir> [name ...]
out:  <outdir>/<name>.png (albedo RGBA), <outdir>/<name>_nrm.png (camera-space normals), <outdir>/atlas.json (grid + cell size in metres)"""
import bpy, bmesh, math, random, os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from mathutils import Vector
from common import *

OUT = sys.argv[sys.argv.index('--') + 1]; ONLY = sys.argv[sys.argv.index('--') + 2:]
os.makedirs(OUT, exist_ok=True)
CAM = Vector((0, -1, 0))                 # card plane is XZ, camera sits on -Y
V = Vector


def path(r, start, direction, length, segs, wiggle, gravity=0.0):
    pts = [start.copy()]; d = direction.normalized(); p = start.copy()
    for _ in range(segs):
        d = (d + V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * wiggle + V((0, 0, gravity))).normalized()
        p = p + d * (length / segs); pts.append(p.copy())
    return pts


def at(pts, t):
    f = min(max(t, 0.0), 0.9999) * (len(pts) - 1); i = int(f)
    return pts[i].lerp(pts[i + 1], f - i)


def dir_at(pts, t):
    i = min(int(max(t, 0.0) * (len(pts) - 1)), len(pts) - 2)
    return (pts[i + 1] - pts[i]).normalized()


def taper(r0, r1, n):
    return [r0 + (r1 - r0) * i / (n - 1) for i in range(n)]


class Cell:
    """builds one twig at the origin, then fits it into its atlas cell"""
    def __init__(self, bm, col, seed):
        self.bm = bm; self.col = col; self.r = random.Random(seed); self.n0 = len(bm.verts)

    def place(self, ox, oz, cw, ch, anchor='bottom', margin=0.03):
        self.bm.verts.ensure_lookup_table()
        vs = self.bm.verts[self.n0:]
        if not vs: return
        xs = [v.co.x for v in vs]; zs = [v.co.z for v in vs]
        half = max(max(xs), -min(xs), 1e-4)
        if anchor == 'bottom': span = max(max(zs), 1e-4); zoff = 0.0
        elif anchor == 'top': span = max(-min(zs), 1e-4); zoff = ch
        else: span = max(max(zs), -min(zs), 1e-4) * 2; zoff = ch / 2
        s = min((cw * 0.5 - margin) / half, (ch - 2 * margin) / span, 1.6)
        for v in vs:
            v.co.x = ox + cw * 0.5 + v.co.x * s; v.co.y *= s
            v.co.z = oz + zoff + v.co.z * s + (margin if anchor == 'bottom' else -margin if anchor == 'top' else 0)


def leaves_on(c, pts, n, leaf_len, leaf_w, shape, greens, t0=0.12, flat=0.35, terminal=4, ang=(30, 70)):
    r = c.r
    for k in range(n + terminal):
        term = k >= n
        t = 1.0 if term else t0 + (1 - t0) * (k + r.random()) / n
        p = at(pts, t); d = dir_at(pts, min(t, 0.99)); side = 1 if k % 2 else -1
        perp = d.cross(CAM)
        if perp.length < 1e-3: perp = V((1, 0, 0))
        perp.normalize()
        a = math.radians(r.uniform(-70, 70) if term else r.uniform(*ang))
        ld = (d * math.cos(a) + perp * ((1 if term else side) * math.sin(a)) + V((0, r.uniform(-flat, flat), 0))).normalized()
        nrm = (CAM + V((r.uniform(-0.7, 0.7), 0, r.uniform(-0.7, 0.7)))).normalized()
        ll = leaf_len * r.uniform(0.65, 1.15)
        leaf(c.bm, c.col, p, ld, nrm, ll, leaf_w * (ll / leaf_len) * r.uniform(0.85, 1.15), r.choice(greens), r, shape, fold=r.uniform(0.1, 0.45), curl=r.uniform(-0.1, 0.3))


def leafy_twig(c, L, leaf_len, leaf_w, shape, greens, n_side, per_side, spread, twig_col, droop=-0.03, tert=0.6):
    r = c.r
    main = path(r, V((0, 0, 0)), V((r.uniform(-0.25, 0.25), r.uniform(-0.04, 0.04), 1)), L, 9, 0.11)
    tube(c.bm, c.col, main, taper(0.012, 0.003, 10), 5, twig_col)
    for i in range(n_side):
        t = 0.04 + 0.9 * (i + r.random() * 0.6) / n_side
        p = at(main, t); d = dir_at(main, t); side = 1 if i % 2 else -1
        a = math.radians(r.uniform(35, 68))
        sd = (d * math.cos(a) + V((side * math.sin(a), r.uniform(-0.3, 0.3), 0))).normalized()
        sl = L * spread * (1 - 0.5 * t) * r.uniform(0.6, 1.0)
        sub = path(r, p, sd, sl, 5, 0.1, droop)
        tube(c.bm, c.col, sub, taper(0.0055, 0.0015, 6), 4, twig_col)
        leaves_on(c, sub, per_side, leaf_len, leaf_w, shape, greens)
        for _ in range(3):
            if r.random() < tert:
                tt = r.uniform(0.25, 0.8); q = at(sub, tt); qd = dir_at(sub, tt)
                a2 = math.radians(r.uniform(35, 65)) * r.choice((-1, 1))
                td = (qd * math.cos(a2) + qd.cross(CAM).normalized() * math.sin(a2) + V((0, r.uniform(-0.3, 0.3), 0))).normalized()
                tw = path(r, q, td, sl * r.uniform(0.3, 0.55), 3, 0.1, droop)
                tube(c.bm, c.col, tw, taper(0.003, 0.001, 4), 3, twig_col)
                leaves_on(c, tw, max(3, per_side // 2), leaf_len, leaf_w, shape, greens)
    leaves_on(c, main, per_side, leaf_len, leaf_w, shape, greens, t0=0.3)


def needle(c, p, d, length, width, color):
    x = d.cross(CAM)
    if x.length < 1e-4: x = V((1, 0, 0))
    x = x.normalized() * (width * 0.5); k = 0.85 + 0.3 * c.r.random()
    vs = [c.bm.verts.new(p - x), c.bm.verts.new(p + x), c.bm.verts.new(p + d * length + x * 0.3), c.bm.verts.new(p + d * length - x * 0.3)]
    f = c.bm.faces.new(vs)
    for lp in f.loops: lp[c.col] = (color[0] * k, color[1] * k, color[2] * k, 1)


def cypress_twig(c, L, greens, twig_col):
    r = c.r
    main = path(r, V((0, 0, 0)), V((r.uniform(-0.1, 0.1), 0, 1)), L, 9, 0.05)
    tube(c.bm, c.col, main, taper(0.01, 0.0025, 10), 5, twig_col)
    n_side = r.randint(11, 14)
    for i in range(n_side + 1):
        last = i == n_side
        t = 1.0 if last else 0.08 + 0.88 * (i + r.random() * 0.5) / n_side
        p = at(main, t); d = dir_at(main, min(t, 0.99)); side = 1 if i % 2 else -1
        a = 0.0 if last else math.radians(r.uniform(45, 72))
        sd = (d * math.cos(a) + V((side * math.sin(a), r.uniform(-0.25, 0.25), 0))).normalized()
        sl = L * 0.5 * (1 - 0.45 * t) * r.uniform(0.65, 1.0)
        sub = path(r, p, sd, sl, 5, 0.06, -0.05)
        tube(c.bm, c.col, sub, taper(0.004, 0.0012, 6), 3, twig_col)
        nf = max(5, int(sl / 0.02))
        for k in range(nf):                                   # feathers (deciduous branchlets) along the side twig
            ft = 0.1 + 0.9 * (k + 0.5) / nf; q = at(sub, ft); qd = dir_at(sub, min(ft, 0.99)); fs = 1 if k % 2 else -1
            fa = math.radians(r.uniform(48, 72))
            fperp = qd.cross(CAM).normalized()
            fd = (qd * math.cos(fa) + fperp * (fs * math.sin(fa)) + V((0, r.uniform(-0.3, 0.3), -0.25))).normalized()
            fl = r.uniform(0.07, 0.115) * (1 - 0.4 * ft); g = r.choice(greens)
            nn = max(8, int(fl / 0.0032)); np_ = fd.cross(CAM).normalized()
            for m in range(nn):
                s = (m + 0.5) / nn; base = q + fd * (fl * s)
                for sgn in (-1, 1):
                    nd = (fd * 0.55 + np_ * sgn * 0.85 + V((0, r.uniform(-0.2, 0.2), 0))).normalized()
                    needle(c, base, nd, 0.015 * (1 - 0.5 * s) + 0.005, 0.0042, g)


def pine_twig(c, L, greens, twig_col):
    r = c.r
    main = path(r, V((0, 0, 0)), V((r.uniform(-0.15, 0.15), 0, 1)), L * 0.62, 6, 0.08)
    tube(c.bm, c.col, main, taper(0.014, 0.007, 7), 5, twig_col)
    tips = [(main[-1], dir_at(main, 0.99), 1.0)]
    for i in range(r.randint(2, 4)):
        t = r.uniform(0.25, 0.85); p = at(main, t); side = r.choice((-1, 1)); a = math.radians(r.uniform(35, 60))
        sd = (dir_at(main, t) * math.cos(a) + V((side * math.sin(a), r.uniform(-0.3, 0.3), 0))).normalized()
        sub = path(r, p, sd, L * r.uniform(0.25, 0.4), 4, 0.08, 0.04)
        tube(c.bm, c.col, sub, taper(0.008, 0.004, 5), 4, twig_col)
        tips.append((sub[-1], dir_at(sub, 0.99), 0.8))
    for p, d, sc in tips:
        g = r.choice(greens)
        for k in range(110):
            back = r.random() ** 1.5                           # most needles sweep forward, some stand out sideways
            a = math.radians(15 + 75 * back); rot = r.uniform(0, math.tau)
            x = d.cross(V((0.3, 0.8, 0.5))).normalized(); y = d.cross(x)
            nd = (d * math.cos(a) + (x * math.cos(rot) + y * math.sin(rot)) * math.sin(a)).normalized()
            needle(c, p - d * (0.1 * r.random()), nd, r.uniform(0.16, 0.24) * sc, 0.0035, g)


def moss(c, H, cols):
    r = c.r
    for s in range(r.randint(24, 30)):
        x0 = r.gauss(0, 0.075); L = H * (r.uniform(0.25, 1.0) ** 0.7); col = r.choice(cols)
        p = V((x0, r.uniform(-0.06, 0.06), 0)); d = V((r.uniform(-0.2, 0.2), 0, -1)); pts = [p.copy()]
        segs = max(6, int(L / 0.035))
        for i in range(segs):
            d = (d + V((r.uniform(-1, 1) * 0.5 - p.x * 1.5, r.uniform(-1, 1) * 0.3, -0.45))).normalized()
            p = p + d * (L / segs); pts.append(p.copy())
        w0 = r.uniform(0.011, 0.02)
        tube(c.bm, c.col, pts, [w0 * (1 - 0.6 * i / segs) for i in range(segs + 1)], 3, col)
        for i in range(2, segs, 1):                           # curly side wisps
            if r.random() < 0.8:
                q = pts[i]; wd = V((r.uniform(-1, 1), r.uniform(-0.4, 0.4), r.uniform(-1.0, 0.2))).normalized()
                wl = r.uniform(0.05, 0.16); wp = [q.copy()]
                for j in range(4):
                    wd = (wd + V((r.uniform(-1, 1) * 0.7, 0, -0.4))).normalized(); wp.append(wp[-1] + wd * (wl / 4))
                k = r.uniform(0.85, 1.2)
                tube(c.bm, c.col, wp, taper(0.008, 0.003, 5), 3, (col[0] * k, col[1] * k, col[2] * k))


def strap(c, pts, w0, w1, color, tipcol=None, fold=0.3, taper_pow=1.0, normal=None):
    """long folded blade along a polyline (grass, palm segment)"""
    prev = None; n = len(pts)
    for i, p in enumerate(pts):
        t = i / (n - 1); d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        x = d.cross(normal or CAM)
        if x.length < 1e-4: x = V((1, 0, 0))
        x.normalize(); z = x.cross(d)
        hw = (w0 + (w1 - w0) * (t ** taper_pow)) * 0.5
        cc = color if tipcol is None else tuple(color[j] + (tipcol[j] - color[j]) * t * t for j in range(3))
        k = 0.9 + 0.2 * c.r.random()
        vs = [c.bm.verts.new(p - x * hw + z * fold * hw), c.bm.verts.new(p), c.bm.verts.new(p + x * hw + z * fold * hw)]
        cs = [(cc[0] * k, cc[1] * k, cc[2] * k, 1), (min(cc[0] * 1.35, 1), min(cc[1] * 1.25, 1), cc[2] * 1.1, 1), (cc[0] * k, cc[1] * k, cc[2] * k, 1)]
        if prev:
            for a in (0, 1):
                f = c.bm.faces.new((prev[0][a], prev[0][a + 1], vs[a + 1], vs[a])); f.smooth = True
                for lp, q in zip(f.loops, (prev[1][a], prev[1][a + 1], cs[a + 1], cs[a])): lp[c.col] = q
        prev = (vs, cs)


def palm_frond(c, green, tip, stem):
    r = c.r
    pet = [V((0, 0, 0)), V((0, 0.0, 0.3)), V((0, 0.0, 0.62))]
    strap(c, pet, 0.045, 0.03, stem, fold=0.5)
    hub = pet[-1]; costa = 0.42; nseg = 58
    for i in range(nseg):
        u = i / (nseg - 1); a = math.radians(-128 + 256 * u)             # fan angle from the petiole axis
        org = hub + V((0, 0, costa * (1 - abs(a) / math.radians(128)) ** 1.5))      # segments leave the curved costa
        L = (0.95 + 0.42 * math.cos(a * 0.62)) * r.uniform(0.9, 1.06)
        d0 = V((math.sin(a), r.uniform(-0.06, 0.06), math.cos(a)))
        pts = [org.copy()]; d = d0.copy(); p = org.copy()
        for s in range(6):
            sag = 0.0 if s < 3 else 0.16 * (s - 2)                           # outer third droops towards the viewer's back
            d = (d + V((r.uniform(-0.03, 0.03), sag, -0.02 * (s > 3)))).normalized(); p = p + d * (L / 6); pts.append(p.copy())
        k = r.uniform(0.85, 1.12); g = (green[0] * k, green[1] * k, green[2] * k)
        strap(c, pts, 0.052, 0.004, g, tip, fold=0.55, taper_pow=0.8)


def fern_clump(c, greens):
    r = c.r
    for f in range(r.randint(6, 9)):
        a = math.radians(r.uniform(-62, 62)); L = r.uniform(0.5, 0.85)
        rach = path(r, V((r.uniform(-0.05, 0.05), r.uniform(-0.08, 0.08), 0)), V((math.sin(a), r.uniform(-0.25, 0.25), math.cos(a))), L, 10, 0.03, -0.06)
        tube(c.bm, c.col, rach, taper(0.004, 0.001, 11), 3, (0.07, 0.09, 0.03)); g = r.choice(greens)
        npin = 26
        for k in range(npin):
            t = 0.12 + 0.88 * k / npin; p = at(rach, t); d = dir_at(rach, min(t, 0.99)); perp = d.cross(CAM).normalized()
            pl = 0.12 * math.sin(math.pi * (t * 0.85 + 0.1)) ** 0.8 * r.uniform(0.85, 1.1)
            for sgn in (-1, 1):
                pd = (d * 0.35 + perp * sgn + V((0, r.uniform(-0.15, 0.15), 0))).normalized()
                leaf(c.bm, c.col, p, pd, (CAM + V((r.uniform(-0.4, 0.4), 0, r.uniform(-0.4, 0.4)))).normalized(), pl, pl * 0.26, g, r, 'lance', fold=0.2, curl=0.25, rows=3)


def grass_clump(c, greens, dry, H, n, w=0.007, spread=42):
    r = c.r
    for b in range(n):
        a = math.radians(r.gauss(0, spread * 0.5)); L = H * r.uniform(0.45, 1.0)
        base = V((r.gauss(0, 0.05), r.uniform(-0.06, 0.06), 0))
        pts = path(r, base, V((math.sin(a), r.uniform(-0.3, 0.3), math.cos(a))), L, 6, 0.04, -0.07 - 0.1 * r.random())
        col = r.choice(dry) if r.random() < 0.14 else r.choice(greens)
        strap(c, pts, w * r.uniform(0.8, 1.3), 0.0012, col, (min(col[0] * 1.9, 1), min(col[1] * 1.5, 1), col[2] * 1.2), fold=0.4)


def pickerel(c, greens, stem):
    r = c.r
    for s in range(r.randint(11, 16)):
        a = math.radians(r.gauss(0, 20)); L = r.uniform(0.4, 0.82)
        base = V((r.gauss(0, 0.1), r.uniform(-0.1, 0.1), 0))
        st = path(r, base, V((math.sin(a), r.uniform(-0.2, 0.2), math.cos(a))), L, 5, 0.03)
        tube(c.bm, c.col, st, taper(0.007, 0.004, 6), 4, stem)
        d = dir_at(st, 0.99); ld = (d + V((r.uniform(-0.5, 0.5), r.uniform(-0.3, 0.3), 0.2))).normalized()
        ll = r.uniform(0.17, 0.26)
        leaf(c.bm, c.col, st[-1], ld, (CAM + V((r.uniform(-0.5, 0.5), 0, r.uniform(-0.2, 0.6)))).normalized(), ll, ll * r.uniform(0.38, 0.5), r.choice(greens), r, 'oval', fold=0.3, curl=r.uniform(0.0, 0.35), rows=6)
    for s in range(r.randint(1, 2)):                         # violet flower spikes
        base = V((r.gauss(0, 0.08), 0, 0)); st = path(r, base, V((r.uniform(-0.15, 0.15), 0, 1)), r.uniform(0.7, 0.9), 5, 0.02)
        tube(c.bm, c.col, st, taper(0.006, 0.004, 6), 4, stem)
        sp = [st[-1] + V((0, 0, 0.012 * i)) for i in range(9)]
        tube(c.bm, c.col, sp, [0.016, 0.02, 0.021, 0.02, 0.018, 0.015, 0.012, 0.008, 0.003], 6, lin(118, 96, 190))


def lily_pads(c, greens):
    """seen from above: pads lie in the XZ card plane"""
    r = c.r; placed = []
    for i in range(60):
        rad = r.uniform(0.07, 0.15); p = V((r.uniform(-0.38, 0.38), 0, r.uniform(-0.38, 0.38)))
        if any((p - q).length < rad + rq + 0.01 for q, rq in placed): continue
        placed.append((p, rad)); notch = r.uniform(0, math.tau); g = r.choice(greens); k = r.uniform(0.85, 1.15)
        ctr = c.bm.verts.new(p + V((0, -0.004, 0))); ring = []
        for j in range(22):
            a = notch + 0.18 + (math.tau - 0.36) * j / 21
            ring.append(c.bm.verts.new(p + V((math.cos(a) * rad, 0.003 * math.sin(a * 5), math.sin(a) * rad))))
        for j in range(21):
            f = c.bm.faces.new((ctr, ring[j], ring[j + 1])); f.smooth = True
            for lp, cc in zip(f.loops, ((g[0] * 1.3 * k, g[1] * 1.2 * k, g[2] * k, 1), (g[0] * k, g[1] * k, g[2] * k, 1), (g[0] * k, g[1] * k, g[2] * k, 1))): lp[c.col] = cc
        if len(placed) > 11: break


TW = lin(74, 60, 44)
SPEC = {
    # name: (cols, rows, cell w, cell h, anchor, long-side pixels, builder)
    'oak_twig': (2, 2, 1.3, 1.3, 'bottom', 2048, lambda c: leafy_twig(c, 1.15, 0.046, 0.02, 'oval',
        [lin(50, 80, 34), lin(58, 90, 38), lin(42, 70, 30), lin(74, 104, 44), lin(92, 118, 52)], 16, 30, 0.6, TW, tert=1.0)),
    'laurel_twig': (2, 2, 1.3, 1.3, 'bottom', 2048, lambda c: leafy_twig(c, 1.15, 0.066, 0.02, 'lance',
        [lin(62, 100, 40), lin(74, 114, 46), lin(54, 90, 36), lin(96, 128, 56)], 14, 22, 0.58, TW, droop=-0.06, tert=1.0)),
    'cypress_twig': (2, 2, 1.2, 1.3, 'bottom', 2048, lambda c: cypress_twig(c, 1.15, [lin(84, 124, 46), lin(98, 136, 52), lin(72, 112, 42), lin(116, 146, 62)], lin(96, 78, 60))),
    'pine_twig': (2, 2, 1.0, 1.0, 'bottom', 2048, lambda c: pine_twig(c, 0.9, [lin(58, 92, 44), lin(70, 104, 48), lin(50, 82, 40)], lin(88, 66, 48))),
    'moss': (4, 1, 0.6, 2.4, 'top', 2048, lambda c: moss(c, 2.3, [lin(150, 158, 128), lin(166, 170, 140), lin(132, 142, 112), lin(176, 176, 150)])),
    'palm_frond': (2, 1, 2.7, 2.4, 'bottom', 2048, lambda c: palm_frond(c, lin(82, 116, 50), lin(150, 160, 84), lin(96, 120, 60))),
    'fern': (2, 2, 1.1, 0.9, 'bottom', 2048, lambda c: fern_clump(c, [lin(70, 118, 40), lin(86, 132, 46), lin(60, 104, 36)])),
    'grass': (4, 1, 0.9, 0.8, 'bottom', 2048, lambda c: grass_clump(c, [lin(74, 116, 38), lin(92, 134, 44), lin(110, 146, 50), lin(64, 100, 34)], [lin(170, 156, 96), lin(150, 132, 80)], 0.7, 85)),
    'marsh': (4, 1, 1.0, 1.5, 'bottom', 2048, lambda c: grass_clump(c, [lin(128, 146, 60), lin(146, 158, 66), lin(110, 134, 54), lin(160, 164, 80)], [lin(186, 170, 104), lin(170, 150, 90)], 1.4, 70, w=0.011, spread=26)),
    'pickerel': (2, 2, 1.1, 1.1, 'bottom', 2048, lambda c: pickerel(c, [lin(86, 132, 44), lin(104, 148, 50), lin(120, 160, 58), lin(74, 118, 40)], lin(96, 128, 52))),
    'lilypad': (2, 2, 1.0, 1.0, 'center', 1024, lambda c: lily_pads(c, [lin(70, 118, 44), lin(88, 132, 50), lin(120, 146, 60), lin(60, 100, 40)])),
}

meta = {}
if os.path.exists(os.path.join(OUT, 'atlas.json')): meta = json.load(open(os.path.join(OUT, 'atlas.json')))
for name, (cols, rows, cw, ch, anchor, res, build) in SPEC.items():
    if ONLY and name not in ONLY: continue
    sc = reset(samples=40)
    bm = bmesh.new(); col = color_layer(bm)
    for j in range(rows):
        for i in range(cols):
            c = Cell(bm, col, sum(map(ord, name)) * 131 + i * 17 + j * 7); build(c); c.place(i * cw, j * ch, cw, ch, anchor)
    ob = new_obj(name, bm, [mat_vcol('leaf', translucent=0.3)])
    print(name, 'verts', len(ob.data.vertices), 'faces', len(ob.data.polygons))
    W, H = cols * cw, rows * ch
    axes = ortho_cam((W / 2, 0, H / 2), W, H, direction=(0, -1, 0), up=(0, 0, 1), dist=10, res_long=res)
    nm = mat_normal('nrm')
    render_pair(os.path.join(OUT, name), [ob], lambda m: nm, axes)
    meta[name] = {'cols': cols, 'rows': rows, 'cw': cw, 'ch': ch, 'anchor': anchor}
    json.dump(meta, open(os.path.join(OUT, 'atlas.json'), 'w'), indent=1)
print('ATLAS DONE', list(meta))
