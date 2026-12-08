"""Procedural Florida trees built in Blender: trunk + limbs as real geometry, foliage as cards cut from the Cycles-rendered twig atlases.
For every tree: LOD0 + LOD1 GLB, an impostor (albedo + normals) rendered from the very same model, and a lit preview.
run: blender -b -P tools/bl/trees.py -- <atlas dir> <glb out dir> <impostor out dir> [name ...]"""
import bpy, bmesh, math, random, os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from mathutils import Vector
from common import *

ARGS = sys.argv[sys.argv.index('--') + 1:]
ATLAS_DIR, GLB_DIR, IMP_DIR = ARGS[0], ARGS[1], ARGS[2]; ONLY = ARGS[3:]
os.makedirs(GLB_DIR, exist_ok=True); os.makedirs(IMP_DIR, exist_ok=True); os.makedirs(os.path.join(IMP_DIR, 'preview'), exist_ok=True)
ATLAS = json.load(open(os.path.join(ATLAS_DIR, 'atlas.json')))
V = Vector; TAU = math.tau
# The game multiplies each foliage atlas by its own colour (leonida/src/world/flora.js LEAF) and the impostor by one gain K:
# bake colour / K into the impostor so far and near trees have the same colour.
K = 2.0
GAME = {'oak_twig': (2.2, 1.72, 0.98), 'laurel_twig': (2.08, 1.67, 0.94), 'cypress_twig': (1.45, 1.35, 0.95), 'pine_twig': (1.7, 1.6, 1.15), 'palm_frond': (1.05, 1.0, 0.62), 'moss': (1.75, 1.75, 1.45)}
gain = lambda atlas: tuple(v / K for v in GAME[atlas])
# trunk albedo as the game shows it (bark texture mean x colour, / K, lifted for the extra ambient trunks get in flora.js)
BARKS = {'oak': (0.06, 0.04, 0.023), 'laurel': (0.077, 0.05, 0.028), 'cypress': (0.07, 0.051, 0.034), 'palm': (0.124, 0.097, 0.068), 'pine': (0.13, 0.084, 0.038), 'snag': (0.13, 0.086, 0.052)}
UP = V((0, 0, 1))


def path(r, start, direction, length, segs, wiggle, gravity=0.0):
    pts = [start.copy()]; d = direction.normalized(); p = start.copy()
    for _ in range(segs):
        d = (d + V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1) * 0.6)) * wiggle + V((0, 0, gravity))).normalized()
        p = p + d * (length / segs); pts.append(p.copy())
    return pts


def at(pts, t):
    f = min(max(t, 0.0), 0.9999) * (len(pts) - 1); i = int(f)
    return pts[i].lerp(pts[i + 1], f - i)


def dir_at(pts, t):
    i = min(int(max(t, 0.0) * (len(pts) - 1)), len(pts) - 2)
    return (pts[i + 1] - pts[i]).normalized()


def taper(r0, r1, n, power=1.0):
    return [r0 + (r1 - r0) * (i / (n - 1)) ** power for i in range(n)]


def sph(az, el):
    return V((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))


def rv(r, k=1.0):
    return V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * k


class Tree:
    def __init__(self, seed, leaf_atlas, bark_col):
        self.r = random.Random(seed); self.tubes = []; self.cards = []; self.leaf_atlas = leaf_atlas; self.bark_col = bark_col
        self.center = V((0, 0, 8)); self.puff = 0.65; self.radial = False

    def tube(self, level, pts, radii):
        self.tubes.append((level, pts, radii))

    def card(self, kind, base, along, w, h, tint=(1, 1, 1), top=False, droop=0.12, key=None, fold=0.0, segs=2, normal=None):
        """kind: 'leaf' | 'moss'.  base = attach point, along = growth direction (moss: hangs down from base)"""
        self.cards.append(dict(kind=kind, base=base.copy(), along=along.normalized(), w=w, h=h, tint=tint, top=top, droop=droop,
                               key=self.r.random() if key is None else key, cell=self.r.randrange(64), fold=fold, segs=segs, normal=normal, roll=rv(self.r)))

    # ---- mesh construction -------------------------------------------------
    def build(self, lod):
        r = random.Random(1234)
        out = {}
        bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
        sides = {0: (14, 8), 1: (9, 5), 2: (6, 3), 3: (4, 0)}
        for level, pts, radii in self.tubes:
            s = sides.get(level, (4, 0))[lod]
            if s < 3: continue
            if lod == 1 and len(pts) > 5: pts, radii = pts[::2] + ([pts[-1]] if (len(pts) - 1) % 2 else []), radii[::2] + ([radii[-1]] if (len(radii) - 1) % 2 else [])
            tube(bm, None, pts, radii, s, uv=uv, vscale=0.3 if level == 0 else 0.45)
        out['bark'] = (bm, None)
        for kind, atlas in (('leaf', self.leaf_atlas), ('moss', 'moss')):
            a = ATLAS[atlas]; cols, rows = a['cols'], a['rows']
            bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); uv2 = bm.loops.layers.uv.new('UV2'); col = bm.loops.layers.float_color.new('Col'); normals = []
            dists = sorted(((c['base'] - self.center).length if not self.radial else math.hypot(c['base'].x, c['base'].y)) for c in self.cards) or [1.0]
            dref = dists[int(len(dists) * 0.85)] or 1.0
            for c in self.cards:
                if c['kind'] != kind: continue
                dd = ((c['base'] - self.center).length if not self.radial else math.hypot(c['base'].x, c['base'].y)) / dref
                ao = 0.42 + 0.58 * min(max((dd - 0.25) / 0.75, 0.0), 1.0) ** 1.2
                if kind == 'moss': ao = 0.75 + 0.25 * ao
                c = dict(c, tint=tuple(v * ao for v in c['tint']))
                scale = 1.0
                if lod == 1:
                    if c['key'] > getattr(self, 'keep1', 0.5): continue
                    scale = 1.42 if getattr(self, 'keep1', 0.5) <= 0.5 else 1.15
                ci, cj = c['cell'] % cols, (c['cell'] // cols) % rows
                u0, u1, v0, v1 = ci / cols, (ci + 1) / cols, cj / rows, (cj + 1) / rows
                along = c['along']; w = c['w'] * scale; h = c['h'] * scale
                planes = [c['normal'] if c['normal'] is not None else along.cross(c['roll']).normalized()]
                if lod == 0 and kind == 'leaf' and c['fold'] == 0.0 and c['key'] < 0.45: planes.append(along.cross(planes[0]).normalized())
                for pi, n0 in enumerate(planes):
                    x = along.cross(n0).normalized() * (w * 0.5 * (0.8 if pi else 1.0)); hh = h * (0.8 if pi else 1.0)
                    segs = c['segs'] if lod == 0 else 1; prev = None
                    for k in range(segs + 1):
                        t = k / segs
                        ctr = c['base'] + along * (hh * t) + V((0, 0, -1)) * (c['droop'] * hh * t * t)
                        row = [ctr - x, ctr + x] if c['fold'] == 0.0 else [ctr - x - n0 * (c['fold'] * w * 0.5), ctr, ctr + x - n0 * (c['fold'] * w * 0.5)]
                        vs = [bm.verts.new(p) for p in row]
                        for p in row:
                            radial = (p - self.center) if not self.radial else V((p.x, p.y, 0.0))
                            if radial.length < 1e-4: radial = UP.copy()
                            normals.append((radial.normalized() * self.puff + UP * 0.35 + n0 * 0.2).normalized())
                        vv = (v1 - (v1 - v0) * t) if c['top'] else (v0 + (v1 - v0) * t)
                        us = [u0, u1] if len(row) == 2 else [u0, (u0 + u1) / 2, u1]
                        sway = (1 - t if c['top'] else t)
                        if c['top']: sway = t
                        if prev:
                            for q in range(len(row) - 1):
                                f = bm.faces.new((prev[0][q], prev[0][q + 1], vs[q + 1], vs[q]))
                                data = ((prev[1][q], prev[2], prev[3]), (prev[1][q + 1], prev[2], prev[3]), (us[q + 1], vv, sway), (us[q], vv, sway))
                                for lp, (uu, vvv, sw) in zip(f.loops, data):
                                    lp[uv].uv = (uu, vvv); lp[uv2].uv = (sw, 0.0); lp[col] = (*c['tint'], 1.0)
                        prev = (vs, us, vv, sway)
            out[kind] = (bm, normals)
        return out

    def bounds(self):
        zs = [p.z for _, pts, _ in self.tubes for p in pts]; rs = [math.hypot(p.x, p.y) for _, pts, _ in self.tubes for p in pts]
        for c in self.cards:
            tip = c['base'] + c['along'] * c['h'] * (1 if not c['top'] else 1)
            for p in (c['base'], tip): zs.append(p.z); rs.append(math.hypot(p.x, p.y) + c['w'] * 0.4)
        return max(zs), max(rs)


def greens(r, base=1.0, warm=0.0):
    k = base * r.uniform(0.78, 1.0)
    w = warm + r.uniform(-0.05, 0.12)
    return (min(k * (1 + w), 1), min(k, 1), min(k * (1 - w * 1.2), 1))


def foliage(T, pts, n, size, t0=0.25, spread=0.7, droop=0.12, sag=-0.15, scale_tip=0.8):
    r = T.r
    for c in range(n):
        ct = t0 + (1 - t0) * (c + r.random() * 0.5) / n
        along = (dir_at(pts, min(ct, 0.99)) + rv(r, spread) + V((0, 0, sag))).normalized()
        s = size * r.uniform(0.8, 1.25) * (1 - (1 - scale_tip) * ct)
        T.card('leaf', at(pts, ct), along, s, s, greens(r), droop=droop)


def hang_moss(T, pts, n, lo=0.5, hi=1.2):
    """Spanish moss: long narrow veils hanging straight down from a branch"""
    r = T.r
    for _ in range(n):
        p = at(pts, r.uniform(0.15, 0.98)); s = r.uniform(lo, hi) * r.choice((0.55, 0.8, 1.0, 1.0, 1.25)); k = r.uniform(0.62, 0.95)      # wisps of uneven length, grey-green
        T.card('moss', p + V((0, 0, 0.05)), V((r.uniform(-0.1, 0.1), r.uniform(-0.1, 0.1), -1)), 0.42 * s, 1.75 * s, (k, k, k * 0.92), top=True, droop=0.0, segs=3)


def limb_path(r, start, direction, length, segs=12, twist=0.22, sag=0.05, lift=0.06, turn=0.55):
    """a limb that wanders: a slowly changing sideways bend, gravity pulling it down over the first part, the tip turning up to the light"""
    pts = [start.copy()]; d = direction.normalized(); p = start.copy(); bend = rv(r, 1.0)
    for i in range(segs):
        t = i / segs
        if i % 3 == 0: bend = (bend * 0.35 + rv(r, 1.0)).normalized()
        d = (d + V((bend.x, bend.y, bend.z * 0.5)) * (twist * 0.45) + V((0, 0, -sag if t < turn else lift))).normalized()
        p = p + d * (length / segs); pts.append(p.copy())
    return pts


def live_oak(seed, lean=0.0, moss=1.0, spread=0.25, big=1.0):
    """Southern live oak: a short thick trunk forking low into a few massive limbs that wander outwards, sag and turn up at the tips; bare wood shows
    through an open crown of small leaf sprays carried on the outer branches; moss veils hang from limbs and branches.
    spread 0 = upright crown carried high .. 1 = wide low crown on long, almost level limbs."""
    T = Tree(seed, 'oak_twig', BARKS['oak']); r = T.r; mix = lambda a, b: a + (b - a) * spread
    trunk_h = r.uniform(1.6, 2.6) * mix(1.0, 0.85); br = r.uniform(0.62, 0.8) * big; ph = r.uniform(0, 6)
    tr = path(r, V((0, 0, -0.6)), V((lean * 0.7 + r.uniform(-0.08, 0.08), r.uniform(-0.08, 0.08), 1)), trunk_h + 0.6, 4, 0.05)
    T.tube(0, tr, [lambda a: br * 1.85 * (1 + 0.22 * math.sin(a * 5 + ph)), lambda a: br * 1.32 * (1 + 0.12 * math.sin(a * 5 + ph)), br * 1.06, br * 1.0, br * 0.98])
    top = tr[-1]; n = r.randint(5, 6) + (1 if spread > 0.6 else 0); T.center = V((top.x + lean * 4, 0, trunk_h + mix(6.5, 4.2) * big))
    az0 = r.uniform(0, TAU)
    for i in range(n + 2):
        leader = i >= n                                   # two limbs go up to fill the top of the dome
        az = az0 + i / n * TAU + r.uniform(-0.45, 0.45)
        el = r.uniform(mix(0.7, 0.38), mix(1.25, 0.95)); L = r.uniform(mix(12.5, 11.5), mix(16.0, 15.5)) * big * r.choice((0.82, 1.0, 1.0, 1.08))
        if leader: az, el, L = r.uniform(0, TAU), r.uniform(mix(1.25, 1.1), 1.45), r.uniform(mix(12.0, 9.0), mix(14.5, 11.5)) * big
        low = lean and i == 0
        if low: az, el, L = 0.0, 0.55, max(L, 15.0 * big)        # the long limb that sweeps out over the water, high enough to drive under
        limb = limb_path(r, top, sph(az, el), L, 12, twist=r.uniform(0.2, 0.34), sag=0.0 if leader else mix(0.035, 0.06), lift=0.03 if leader else mix(0.05, 0.085), turn=r.uniform(0.45, 0.62))
        T.tube(1, limb, taper(br * (0.54 if not leader else 0.45), 0.055, 13, 0.85))
        hang_moss(T, limb, int(3.2 * moss + r.random() * 2), 0.8, 1.6)
        foliage(T, limb, 8, 1.45, t0=0.55, spread=0.9, droop=0.2)                  # leaf masses along the outer half of every limb
        ns = 12
        for k in range(ns):
            t = 0.3 + 0.7 * (k + r.random() * 0.7) / ns       # the lower third of every limb stays bare
            pt = at(limb, t); d = dir_at(limb, t)
            sd = (sph(az + r.uniform(-2.2, 2.2), r.uniform(-0.2, 0.65)) * 1.0 + d * 0.3).normalized()             # spreading sideways from the limb
            sl = r.uniform(3.6, 7.2) * (1.15 - 0.35 * t) * big
            sub = limb_path(r, pt, sd, sl, 6, twist=0.38, sag=0.03, lift=0.07, turn=0.5)
            T.tube(2, sub, taper(0.1 * (1.2 - 0.5 * t) * big, 0.02, 7))
            for m in range(5):
                tt = 0.28 + 0.72 * (m + r.random()) / 5
                tw = path(r, at(sub, tt), (dir_at(sub, tt) + rv(r, 0.95) + V((0, 0, 0.04))).normalized(), r.uniform(1.2, 2.3), 3, 0.3, -0.1)
                T.tube(3, tw, taper(0.028, 0.01, 4))
                foliage(T, tw, 6, 1.12, t0=0.12, spread=0.85, droop=0.25, sag=-0.3)      # small sprays, many of them: fine foliage
                if r.random() < 0.12 * moss: hang_moss(T, tw, 1, 0.6, 1.3)
            foliage(T, sub, 6, 1.2, t0=0.4, spread=0.7, droop=0.2)
            if r.random() < 0.45 * moss: hang_moss(T, sub, 1 + int(r.random() * 1.4), 0.7, 1.5)
    return T


def laurel(seed, moss=0.3, tall=1.0):
    """tall slim bank tree (laurel oak / water oak): a clean trunk, steep limbs, an open narrow crown of small sprays"""
    T = Tree(seed, 'laurel_twig', BARKS['laurel']); r = T.r
    trunk_h = r.uniform(5.0, 7.0) * tall; br = r.uniform(0.28, 0.36) * (0.6 + 0.4 * tall)
    tr = path(r, V((0, 0, -0.5)), V((r.uniform(-0.06, 0.06), r.uniform(-0.06, 0.06), 1)), trunk_h + 0.5, 6, 0.04)
    T.tube(0, tr, [br * 1.5, br * 1.12, br, br * 0.95, br * 0.9, br * 0.86, br * 0.82])
    top = tr[-1]; n = r.randint(5, 6); T.center = V((top.x, top.y, trunk_h + 5.5))
    for i in range(n):
        az = i / n * TAU + r.uniform(-0.4, 0.4); el = r.uniform(0.8, 1.3) if i else 1.45
        limb = limb_path(r, top, sph(az, el), r.uniform(7.0, 11.0) * tall, 9, twist=r.uniform(0.2, 0.32), sag=0.02, lift=0.05, turn=0.5)
        T.tube(1, limb, taper(br * 0.6, 0.045, 10, 0.8))
        hang_moss(T, limb, int(1.5 * moss + r.random()), 0.7, 1.4)
        foliage(T, limb, 7, 1.4, t0=0.5, spread=0.9, droop=0.15)
        for k in range(9):
            t = 0.22 + 0.78 * (k + r.random() * 0.7) / 9
            sub = path(r, at(limb, t), (sph(az + r.uniform(-1.9, 1.9), r.uniform(0.0, 1.0)) * 0.8 + dir_at(limb, t) * 0.4).normalized(), r.uniform(2.2, 4.0) * (1.1 - 0.4 * t), 5, 0.3, -0.04)
            T.tube(2, sub, taper(0.07, 0.018, 6))
            for m in range(5):
                tt = 0.28 + 0.72 * (m + r.random()) / 5
                tw = path(r, at(sub, tt), (dir_at(sub, tt) + rv(r, 0.9) + V((0, 0, 0.08))).normalized(), r.uniform(1.1, 2.0), 3, 0.3, -0.07)
                T.tube(3, tw, taper(0.026, 0.009, 4))
                foliage(T, tw, 6, 1.12, t0=0.12, spread=0.85, droop=0.18)
            foliage(T, sub, 6, 1.2, t0=0.4, spread=0.7)
            if r.random() < moss: hang_moss(T, sub, 1, 0.6, 1.3)
    return T


def cypress(seed, H=24.0, crown=1.0, moss=1.0, sparse=False):
    T = Tree(seed, 'cypress_twig', BARKS['cypress']); r = T.r; ph = r.uniform(0, 6); br = 0.42 + H * 0.007
    tr = path(r, V((0, 0, -0.8)), V((0, 0, 1)), H + 0.8, 14, 0.012)
    def rad(i):
        t = i / 14; rr = br * (1 - 0.9 * t ** 0.9) + 0.02
        if i == 0: return lambda a: rr * 2.6 * (1 + 0.25 * math.sin(a * 6 + ph))
        if i == 1: return lambda a: rr * 1.55 * (1 + 0.14 * math.sin(a * 6 + ph))
        return rr
    T.tube(0, tr, [rad(i) for i in range(15)])
    for k in range(r.randint(4, 7)):                      # knees
        a = r.uniform(0, TAU); d = r.uniform(1.2, 2.6); kh = r.uniform(0.35, 0.9)
        b = V((math.cos(a) * d, math.sin(a) * d, -0.5))
        T.tube(1, [b, b + V((0, 0, 0.5 + kh * 0.6)), b + V((0, 0, 0.5 + kh))], [0.13, 0.09, 0.03])
    T.radial = True; T.puff = 0.55
    lo = 0.5 if sparse else 0.3; nb = 28 if sparse else 48
    for i in range(nb):
        t = lo + (0.985 - lo) * (i + r.random() * 0.5) / nb
        p = at(tr, t); az = i * 2.39996 + r.uniform(-0.3, 0.3)
        L = (5.2 * crown * (1.06 - t) + r.uniform(0.4, 1.3)) * (0.75 if sparse else 1.0)
        bp = path(r, p, sph(az, r.uniform(-0.05, 0.3)), L, 6, 0.12, -0.03)
        T.tube(2, bp, taper(0.085 * (1.3 - t), 0.02, 7))
        foliage(T, bp, 5 if not sparse else 4, 1.8, t0=0.2, spread=0.45, droop=0.25, sag=-0.1)
        for m in range(4):
            tt = 0.25 + 0.75 * (m + r.random()) / 4
            sb = path(r, at(bp, tt), (dir_at(bp, tt) + V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.25, 0.25)))).normalized(), r.uniform(1.0, 2.0), 3, 0.2, -0.05)
            T.tube(3, sb, taper(0.03, 0.01, 4))
            foliage(T, sb, 2, 1.6, t0=0.3, spread=0.45, droop=0.25, sag=-0.1)
        hang_moss(T, bp, 1 + int(r.random() * 2.0 * moss), 0.8, 1.9)
    return T


def pine(seed, H=23.0):
    T = Tree(seed, 'pine_twig', BARKS['pine']); r = T.r; br = 0.27; T.keep1 = 0.8                # few big needle cards: the reduced model must keep most of them
    tr = path(r, V((0, 0, -0.5)), V((r.uniform(-0.05, 0.05), r.uniform(-0.05, 0.05), 1)), H + 0.5, 12, 0.02)
    T.tube(0, tr, [br * 1.35] + [br * (1 - 0.72 * (i / 12)) for i in range(1, 13)])
    T.center = V((0, 0, H * 0.8)); T.puff = 0.6
    for k in range(3):                                    # dead stubs on the bare bole
        t = r.uniform(0.35, 0.6); st = path(r, at(tr, t), sph(r.uniform(0, TAU), r.uniform(-0.1, 0.4)), r.uniform(0.6, 1.6), 3, 0.15)
        T.tube(2, st, taper(0.04, 0.012, 4))
    nb = r.randint(22, 27)
    for i in range(nb):
        t = 0.54 + 0.45 * (i + r.random() * 0.5) / nb
        az = i * 2.39996 + r.uniform(-0.4, 0.4)
        L = r.uniform(2.8, 5.6) * (1.25 - 0.55 * (t - 0.54) / 0.46)
        bp = path(r, at(tr, t), sph(az, r.uniform(0.05, 0.55)), L, 6, 0.16, 0.035)
        T.tube(1, bp, taper(0.085, 0.02, 7))
        for m in range(5):
            tt = 0.3 + 0.7 * (m + r.random()) / 5
            sb = path(r, at(bp, tt), (dir_at(bp, tt) + rv(r, 0.8) + V((0, 0, 0.35))).normalized(), r.uniform(0.8, 1.7), 3, 0.2, 0.05)
            T.tube(3, sb, taper(0.025, 0.01, 4))
            for c in range(2):
                T.card('leaf', at(sb, 0.55 + 0.45 * c), (dir_at(sb, 0.9) + rv(r, 0.5) + V((0, 0, 0.3))).normalized(), 2.2 * r.uniform(0.85, 1.25), 2.2 * r.uniform(0.85, 1.25), greens(r, 1.0, -0.03), droop=0.0)
        T.card('leaf', bp[-1], (dir_at(bp, 0.99) + V((0, 0, 0.4))).normalized(), 2.6, 2.6, greens(r, 1.0, -0.03), droop=0.0)
    return T


def palm(seed, H=9.5, lean=0.0):
    T = Tree(seed, 'palm_frond', BARKS['palm']); r = T.r
    tr = path(r, V((0, 0, -0.4)), V((lean, 0, 1)), H + 0.4, 10, 0.02, 0.012 if lean else 0.0)
    T.tube(0, tr, [0.3, 0.215] + [0.185] * 6 + [0.2, 0.26, 0.24])
    top = tr[-1]; T.center = top.copy(); T.puff = 0.5
    n = 56                                               # a full round cabbage-palm head
    for i in range(n):
        t = i / (n - 1)                                   # 0 = youngest (upright spear) .. 1 = oldest (hanging)
        el = 1.3 - t * 2.35 + r.uniform(-0.12, 0.12)
        az = i * 2.39996 + r.uniform(-0.25, 0.25)
        d = sph(az, el); dead = t > 0.84
        s = r.uniform(0.82, 1.0) * (0.8 if dead else 1.0)
        tint = (0.78, 0.6, 0.36) if dead else greens(r, 1.0, 0.02)
        side = V((-math.sin(az), math.cos(az), 0.0))
        T.card('leaf', top + V((0, 0, -0.25 * t)) + d * 0.1, d, 3.0 * s, 2.7 * s, tint, droop=0.1 + 0.32 * t, fold=0.22, segs=4, normal=d.cross(side).normalized() * (1 if d.cross(side).z > 0 else -1), key=0.2 + 0.6 * (i % 2))
    return T


def shrub(seed, size=3.0):
    T = Tree(seed, 'laurel_twig', BARKS['laurel']); r = T.r; T.center = V((0, 0, size * 0.45)); T.puff = 0.7
    for i in range(r.randint(5, 7)):
        az = r.uniform(0, TAU); st = path(r, V((r.uniform(-0.2, 0.2), r.uniform(-0.2, 0.2), -0.2)), sph(az, r.uniform(0.75, 1.35)), size * r.uniform(0.6, 1.0), 5, 0.2)
        T.tube(1, st, taper(0.05, 0.012, 6))
        foliage(T, st, 5, 1.1, t0=0.25, spread=0.9, droop=0.1)
        for m in range(3):
            tw = path(r, at(st, r.uniform(0.3, 0.9)), sph(r.uniform(0, TAU), r.uniform(0.1, 1.0)), size * r.uniform(0.2, 0.4), 3, 0.3)
            T.tube(3, tw, taper(0.02, 0.008, 4)); foliage(T, tw, 3, 1.0, t0=0.2, spread=0.9)
    return T


def palmetto(seed):
    T = Tree(seed, 'palm_frond', BARKS['oak']); r = T.r; T.center = V((0, 0, 0.3)); T.puff = 0.5
    n = r.randint(13, 17)
    for i in range(n):
        az = i * 2.39996 + r.uniform(-0.3, 0.3); el = r.uniform(0.35, 1.25); d = sph(az, el); s = r.uniform(0.42, 0.6)
        side = V((-math.sin(az), math.cos(az), 0.0)); nn = d.cross(side).normalized()
        if nn.z < 0: nn = -nn
        T.card('leaf', V((r.uniform(-0.25, 0.25), r.uniform(-0.25, 0.25), 0.0)), d, 2.7 * s, 2.4 * s, greens(r, 0.95, -0.02), droop=0.06, fold=0.2, segs=3, normal=nn, key=r.random())
    return T


def snag(seed, H=11.0):
    T = Tree(seed, 'oak_twig', BARKS['snag']); r = T.r
    tr = path(r, V((0, 0, -0.4)), V((r.uniform(-0.1, 0.1), 0, 1)), H, 8, 0.05)
    T.tube(0, tr, taper(0.24, 0.05, 9))
    for i in range(6):
        t = r.uniform(0.35, 0.95); bp = path(r, at(tr, t), sph(r.uniform(0, TAU), r.uniform(0.1, 0.9)), r.uniform(1.2, 3.2) * (1.2 - t), 4, 0.25)
        T.tube(1, bp, taper(0.07 * (1.2 - t), 0.012, 5))
    return T


SPECIES = {
    'oak_a': lambda: live_oak(11), 'oak_b': lambda: live_oak(12, moss=1.4, spread=0.45), 'oak_c': lambda: live_oak(13, lean=0.55, moss=1.2, spread=0.35),
    'oak_d': lambda: live_oak(14, moss=1.1, spread=0.95), 'oak_e': lambda: live_oak(15, moss=1.6, spread=0.8),      # wide spreading crowns on long low limbs
    'laurel_a': lambda: laurel(21), 'laurel_b': lambda: laurel(22, moss=0.12), 'laurel_c': lambda: laurel(23, moss=0.5, tall=1.25), 'laurel_d': lambda: laurel(24, moss=0.2, tall=0.8),
    'cypress_a': lambda: cypress(31, 25.0), 'cypress_b': lambda: cypress(32, 28.0, crown=0.8, moss=1.4, sparse=True), 'cypress_c': lambda: cypress(33, 20.0, crown=0.9, moss=0.7), 'cypress_d': lambda: cypress(34, 23.0, crown=1.15, moss=1.0),
    'palm_a': lambda: palm(41, 9.5), 'palm_b': lambda: palm(42, 7.0, lean=0.12), 'palm_c': lambda: palm(43, 11.5, lean=-0.07), 'palm_d': lambda: palm(44, 13.5, lean=0.09),
    'pine_a': lambda: pine(51, 23.0), 'pine_b': lambda: pine(52, 19.0), 'pine_c': lambda: pine(53, 21.0),
    'myrtle_a': lambda: shrub(61, 3.0), 'palmetto_a': lambda: palmetto(71), 'snag_a': lambda: snag(81),
}


def export_glb(objs, filepath):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    want = dict(filepath=filepath, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_texcoords=True, export_normals=True,
                export_tangents=False, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='NAME', export_vertex_color_name='Col', export_all_vertex_colors=False,
                export_active_vertex_color_when_no_material=True, export_animations=False, export_cameras=False, export_lights=False)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})


if __name__ == '__main__':
    info = {}
    ipath = os.path.join(IMP_DIR, 'imp.json')
    if os.path.exists(ipath): info = json.load(open(ipath))
    for name, make in SPECIES.items():
        if ONLY and name not in ONLY: continue
        sc = reset(samples=32)
        T = make(); H, R = T.bounds(); R *= 1.02; H *= 1.01
        imgs = {k: bpy.data.images.load(os.path.join(ATLAS_DIR, k + '.png')) for k in {T.leaf_atlas, 'moss'}}
        mats = {'bark': mat_bark('bark', color=T.bark_col), 'leaf': mat_image('leaf', imgs[T.leaf_atlas], tint_attr='Col', gain=gain(T.leaf_atlas)), 'moss': mat_image('moss', imgs['moss'], tint_attr='Col', translucent=0.35, gain=gain('moss'))}
        nrm = {'bark': mat_normal('n_bark'), 'leaf': mat_normal('n_leaf', imgs[T.leaf_atlas]), 'moss': mat_normal('n_moss', imgs['moss'])}
        lods = {}
        for lod in (0, 1):
            objs = []; tris = 0
            for kind, (bm, normals) in T.build(lod).items():
                if not bm.faces: bm.free(); continue
                ob = new_obj(f'{kind}', bm, [mats[kind]])
                if normals: ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
                if 'Col' in ob.data.color_attributes:
                    ca = ob.data.color_attributes; ca.active_color = ca['Col']; ca.render_color_index = list(ca.keys()).index('Col')
                tris += sum(len(p.vertices) - 2 for p in ob.data.polygons); objs.append(ob)
            export_glb(objs, os.path.join(GLB_DIR, f'{name}_lod{lod}.glb'))
            lods[lod] = (objs, tris)
            if lod == 1:
                for o in objs: o.hide_render = True
        objs = lods[0][0]
        # impostor: side view, trunk on the centre line, ground on the bottom edge
        axes = ortho_cam((0, 0, H / 2), 2 * R, H, direction=(0, -1, 0), up=(0, 0, 1), dist=60, res_long=1024)
        by_mat = {mats[k]: nrm[k] for k in mats}
        render_pair(os.path.join(IMP_DIR, name), objs, lambda m: by_mat[m], axes)
        # lit preview (not used by the game): low warm sun + sky fill
        sc.render.film_transparent = False
        bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.5, 0.64, 0.85, 1); bg.inputs[1].default_value = 0.9
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4.0; sun.data.color = (1.0, 0.93, 0.8); sun.data.angle = 0.03
        sun.rotation_euler = (math.radians(58), 0, math.radians(140)); sc.collection.objects.link(sun)
        gbm = bmesh.new(); bmesh.ops.create_grid(gbm, x_segments=1, y_segments=1, size=120); new_obj('ground', gbm, [mat_bark('g', color=lin(96, 118, 62))], smooth=False)
        cd = sc.camera.data; cd.type = 'PERSP'; cd.lens = 32; cd.clip_end = 500
        dist = max(H, 2 * R) * 0.92
        eye = V((dist * 0.55, -dist * 0.85, 1.7 + H * 0.12)); tgt = V((0, 0, H * 0.5)); d = (eye - tgt).normalized(); rgt = UP.cross(d).normalized(); upv = d.cross(rgt)
        sc.camera.matrix_world = Matrix(((rgt.x, upv.x, d.x, eye.x), (rgt.y, upv.y, d.y, eye.y), (rgt.z, upv.z, d.z, eye.z), (0, 0, 0, 1)))
        sc.render.resolution_x = 800; sc.render.resolution_y = 800; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'RGB'
        render(os.path.join(IMP_DIR, 'preview', name + '.jpg'))
        info[name] = {'height': round(H, 3), 'radius': round(R, 3), 'res': 1024, 'tris0': lods[0][1], 'tris1': lods[1][1], 'leaf': T.leaf_atlas}
        json.dump(info, open(ipath, 'w'), indent=1)
        print('TREE', name, 'H', round(H, 1), 'R', round(R, 1), 'tris lod0', lods[0][1], 'lod1', lods[1][1])
    print('TREES DONE', list(info))
