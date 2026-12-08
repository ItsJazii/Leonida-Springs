"""Weathered dock decking, modelled board by board and rendered to a tileable 2 m x 2 m texture (albedo with baked contact shade + normal map).
run: blender -b -P tools/bl/planks.py -- <out dir>      -> planks.png, planks_nrm.png"""
import bpy, bmesh, math, random, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from mathutils import Vector
from common import reset, lin, new_obj, ortho_cam, render, _mat

OUT = sys.argv[sys.argv.index('--') + 1]; os.makedirs(OUT, exist_ok=True)
TILE, NB, GAP, THICK = 2.0, 14, 0.006, 0.03
r = random.Random(7)
sc = reset(samples=64); sc.render.film_transparent = False

bm = bmesh.new(); col = bm.loops.layers.float_color.new('Col'); seed_l = bm.verts.layers.float.new('Seed')
BW = TILE / NB
PALETTE = [lin(168, 152, 130), lin(150, 136, 116), lin(182, 170, 150), lin(140, 124, 104), lin(160, 146, 128), lin(128, 116, 100), lin(174, 158, 134)]


def board(y0, x0, x1, seed, color, lift):
    """one board piece: rounded edges, slightly cupped top"""
    w = BW - GAP
    prof = [(0.0, -0.004), (0.003, -0.0012), (0.012, 0.0), (w / 2, 0.0012 * r.uniform(-1, 1)), (w - 0.012, 0.0), (w - 0.003, -0.0012), (w, -0.004)]
    rows = []
    for x in (x0, x1):
        row = []
        for off, dz in prof:
            v = bm.verts.new(Vector((x, y0 + GAP / 2 + off, lift + dz))); v[seed_l] = seed; row.append(v)
        rows.append(row)
    for i in range(len(prof) - 1):
        f = bm.faces.new((rows[0][i], rows[1][i], rows[1][i + 1], rows[0][i + 1])); f.smooth = True
        for lp in f.loops: lp[col] = (*color, 1.0)
    # ends + sides so gaps look like real board edges
    for row, flip in ((rows[0], False), (rows[1], True)):
        lo = [bm.verts.new(Vector((row[0].co.x, row[0].co.y, lift - THICK))), bm.verts.new(Vector((row[-1].co.x, row[-1].co.y, lift - THICK)))]
        for v in lo: v[seed_l] = seed
        f = bm.faces.new((row[0], row[-1], lo[1], lo[0]) if flip else (row[-1], row[0], lo[0], lo[1]))
        for lp in f.loops: lp[col] = (color[0] * 0.5, color[1] * 0.5, color[2] * 0.5, 1.0)


heads = []
for i in range(NB):
    y0 = i * BW; seed = r.uniform(0, 1000); c = r.choice(PALETTE); k = r.uniform(0.86, 1.1); c = (c[0] * k, c[1] * k, c[2] * k); lift = r.uniform(-0.0015, 0.0015)
    if r.random() < 0.4:                                  # a butt joint somewhere along this run
        xj = r.uniform(0.25, 1.75); board(y0, 0.0, xj - 0.002, seed, c, lift)
        c2 = r.choice(PALETTE); board(y0, xj + 0.002, TILE, seed + 400, (c2[0] * k, c2[1] * k, c2[2] * k), lift + r.uniform(-0.001, 0.001))
        heads += [(xj - 0.03, y0), (xj + 0.03, y0)]
    else:
        board(y0, 0.0, TILE, seed, c, lift)
    heads += [(x, y0) for x in (0.25, 0.75, 1.25, 1.75)]
# screw heads: dark, slightly sunk, a faint rust halo comes from the shader
for x, y0 in heads:
    for off in (0.028, BW - 0.028):
        cx, cy = x + r.uniform(-0.004, 0.004), y0 + off + r.uniform(-0.003, 0.003); ring = []
        for a in range(10):
            v = bm.verts.new(Vector((cx + math.cos(a / 10 * math.tau) * 0.0045, cy + math.sin(a / 10 * math.tau) * 0.0045, 0.0022))); v[seed_l] = -1.0; ring.append(v)
        f = bm.faces.new(ring)
        for lp in f.loops: lp[col] = (0.03, 0.028, 0.026, 1.0)
# what you see through the gaps: darkness
for v4 in [((0, 0), (TILE, 0), (TILE, TILE), (0, TILE))]:
    vs = [bm.verts.new(Vector((x, y, -THICK - 0.02))) for x, y in v4]
    for v in vs: v[seed_l] = 0.0
    f = bm.faces.new(vs)
    for lp in f.loops: lp[col] = (0.01, 0.009, 0.008, 1.0)


def build_material(name, normal_pass):
    m, nt, out = _mat(name); N = nt.nodes.new; L = nt.links.new
    def math_(op, a, b=None, c=None):
        n = N('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L(v, n.inputs[i])
        return n.outputs[0]
    tc = N('ShaderNodeTexCoord'); sep = N('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], sep.inputs[0])
    seed = N('ShaderNodeAttribute'); seed.attribute_name = 'Seed'; sd = seed.outputs['Fac']
    th = math_('MULTIPLY', sep.outputs['X'], math.pi)                  # x wraps every 2 m -> the texture tiles along the boards
    def noise(radius, yscale, seedmul, scale, detail):
        cx = math_('MULTIPLY', math_('COSINE', th), radius); sx = math_('MULTIPLY', math_('SINE', th), radius)
        yy = math_('ADD', math_('MULTIPLY', sep.outputs['Y'], yscale), math_('MULTIPLY', sd, seedmul))
        v = N('ShaderNodeCombineXYZ'); L(cx, v.inputs[0]); L(sx, v.inputs[1]); L(yy, v.inputs[2])
        n = N('ShaderNodeTexNoise'); n.noise_dimensions = '3D'; n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
        L(v.outputs[0], n.inputs['Vector']); return n.outputs[0]
    grain = noise(0.7, 230.0, 37.0, 1.0, 5.0)                         # fine grain lines running along the board
    figure = noise(0.5, 26.0, 11.0, 1.0, 3.0)                         # broad early/late-wood bands
    stain = noise(0.35, 5.0, 3.0, 1.3, 2.0)                           # weathering blotches
    crack = math_('GREATER_THAN', noise(0.3, 520.0, 71.0, 1.0, 2.0), 0.705)
    base = N('ShaderNodeAttribute'); base.attribute_name = 'Col'
    def remap(v, lo, hi):
        n = N('ShaderNodeMapRange'); n.inputs['From Min'].default_value = 0.28; n.inputs['From Max'].default_value = 0.72
        n.inputs['To Min'].default_value = lo; n.inputs['To Max'].default_value = hi; L(v, n.inputs['Value']); return n.outputs[0]
    k = math_('MULTIPLY', math_('MULTIPLY', remap(grain, 0.8, 1.14), remap(figure, 0.84, 1.12)), remap(stain, 0.74, 1.16))
    k = math_('MULTIPLY', k, math_('SUBTRACT', 1.0, math_('MULTIPLY', crack, 0.62)))
    scl = N('ShaderNodeVectorMath'); scl.operation = 'SCALE'; L(base.outputs['Color'], scl.inputs[0]); L(k, scl.inputs['Scale'])
    hgt = math_('SUBTRACT', math_('ADD', math_('MULTIPLY', grain, 0.55), math_('MULTIPLY', figure, 0.45)), math_('MULTIPLY', crack, 1.4))
    bump = N('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.55; bump.inputs['Distance'].default_value = 0.0025; L(hgt, bump.inputs['Height'])
    if not normal_pass:
        d = N('ShaderNodeBsdfDiffuse'); L(scl.outputs[0], d.inputs['Color']); L(bump.outputs[0], d.inputs['Normal']); L(d.outputs[0], out.inputs['Surface'])
    else:
        comb = N('ShaderNodeCombineXYZ')
        for i, ax in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1))):
            dp = N('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; L(bump.outputs[0], dp.inputs[0]); dp.inputs[1].default_value = ax; L(dp.outputs['Value'], comb.inputs[i])
        s2 = N('ShaderNodeVectorMath'); s2.operation = 'SCALE'; s2.inputs['Scale'].default_value = 0.5; L(comb.outputs[0], s2.inputs[0])
        ad = N('ShaderNodeVectorMath'); ad.operation = 'ADD'; ad.inputs[1].default_value = (0.5, 0.5, 0.5); L(s2.outputs[0], ad.inputs[0])
        em = N('ShaderNodeEmission'); L(ad.outputs[0], em.inputs['Color']); L(em.outputs[0], out.inputs['Surface'])
    return m


ob = new_obj('planks', bm, [build_material('wood', False)])
ortho_cam((TILE / 2, TILE / 2, 0), TILE, TILE, direction=(0, 0, 1), up=(0, 1, 0), dist=5, res_long=2048)
render(os.path.join(OUT, 'planks.png'))
ob.material_slots[0].material = build_material('wood_n', True)
sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
render(os.path.join(OUT, 'planks_nrm.png'), raw=True)
print('PLANKS DONE')
