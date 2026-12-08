"""Forest-wall strips: a 64 m row of the same Blender trees + shrubs, rendered as one impostor (albedo + normals) to close the skyline.
run: blender -b -P tools/bl/walls.py -- <atlas dir> <glb dir (unused)> <impostor out dir>"""
import bpy, sys, os, json, math, random
sys.path.insert(0, os.path.dirname(__file__))
import trees as TR
from common import *
WALLS = {
    'wall_a': ['oak_a', 'laurel_a', 'palm_a', 'laurel_b', 'oak_b', 'palm_c', 'cypress_c', 'laurel_a', 'palm_b', 'oak_a', 'laurel_b', 'pine_b', 'laurel_a', 'oak_b'],
    'wall_b': ['cypress_a', 'cypress_b', 'cypress_c', 'oak_b', 'cypress_a', 'laurel_b', 'cypress_c', 'cypress_b', 'cypress_a', 'oak_a', 'cypress_c', 'cypress_a', 'laurel_a'],
    'wall_c': ['pine_a', 'pine_b', 'palm_a', 'oak_a', 'pine_a', 'laurel_a', 'pine_b', 'palm_c', 'pine_a', 'oak_b', 'pine_b', 'laurel_b', 'pine_a'],
}
ipath = os.path.join(TR.IMP_DIR, 'imp.json'); info = json.load(open(ipath)) if os.path.exists(ipath) else {}
W = 64.0
for name, members in WALLS.items():
    sc = reset(samples=32); r = random.Random(sum(map(ord, name))); objs = []; by_mat = {}; cache = {}; imgs = {}; Hmax = 0.0
    def get(kind, atlas=None, color=None):
        key = (kind, atlas, color)
        if key not in cache:
            if kind == 'bark': m = mat_bark('bark', color=color); n = mat_normal('n_bark')
            else:
                if atlas not in imgs: imgs[atlas] = bpy.data.images.load(os.path.join(TR.ATLAS_DIR, atlas + '.png'))
                m = mat_image(kind + atlas, imgs[atlas], tint_attr='Col', translucent=0.3, gain=TR.gain(atlas)); n = mat_normal('n_' + atlas, imgs[atlas])
            by_mat[m] = n; cache[key] = m
        return cache[key]
    for sp in members + ['myrtle_a'] * 16:
        T = TR.SPECIES[sp](); H, R = T.bounds(); small = sp == 'myrtle_a'
        s = r.uniform(0.85, 1.2) * (r.uniform(1.1, 1.9) if small else 1.0)
        x = r.uniform(-W / 2 + R * s * 0.8, W / 2 - R * s * 0.8); y = r.uniform(-10, -5) if small else r.uniform(-6, 6); rot = r.uniform(0, math.tau)
        for kind, (bm, normals) in T.build(0).items():
            if not bm.faces: bm.free(); continue
            m = get('bark', color=tuple(T.bark_col)) if kind == 'bark' else get(kind, T.leaf_atlas if kind == 'leaf' else 'moss')
            ob = new_obj(kind, bm, [m])
            if normals: ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
            ob.location = (x, y, 0); ob.rotation_euler = (0, 0, rot); ob.scale = (s, s, s); objs.append(ob)
        Hmax = max(Hmax, H * s)
    Hmax *= 1.02
    axes = ortho_cam((0, 0, Hmax / 2), W, Hmax, direction=(0, -1, 0), up=(0, 0, 1), dist=90, res_long=2048)
    render_pair(os.path.join(TR.IMP_DIR, name), objs, lambda m: by_mat[m], axes)
    info[name] = {'height': round(Hmax, 3), 'radius': W / 2, 'res': 2048, 'wall': True}
    json.dump(info, open(ipath, 'w'), indent=1); print('WALL', name, 'H', round(Hmax, 1), 'objects', len(objs))
print('WALLS DONE')
