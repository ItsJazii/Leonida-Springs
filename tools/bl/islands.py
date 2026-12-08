"""connected parts of a model, in game-boat coordinates (bow +z, up +y). run: blender -b -P tools/bl/islands.py -- <glb> <length m>"""
import bpy, bmesh, sys
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; src, L = a[0], float(a[1])
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
ob = max((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.verts.ensure_lookup_table()
mw = ob.matrix_world
def game(co):                      # blender (x, y, z) = gltf (x, -z, y); game = rotY(90deg)(gltf) * s  ->  (gltf z, gltf y, -gltf x) * s
    w = mw @ co; return Vector((-w.y, w.z, -w.x))
pts = [game(v.co) for v in bm.verts]
mn = Vector((min(p[i] for p in pts) for i in range(3))); mx = Vector((max(p[i] for p in pts) for i in range(3))); s = L / (mx.z - mn.z); c = (mn + mx) / 2
G = lambda p: Vector(((p.x - c.x) * s, (p.y - mn.y) * s - 0.2, (p.z - c.z) * s))
seen = set(); comps = []
for v in bm.verts:
    if v.index in seen: continue
    stack = [v]; seen.add(v.index); comp = []
    while stack:
        u = stack.pop(); comp.append(u.index)
        for e in u.link_edges:
            w = e.other_vert(u)
            if w.index not in seen: seen.add(w.index); stack.append(w)
    comps.append(comp)
print('ISLANDS', len(comps), 'verts', len(bm.verts))
for comp in sorted(comps, key=len, reverse=True)[:40]:
    ps = [G(pts[i]) for i in comp]; lo = [min(p[i] for p in ps) for i in range(3)]; hi = [max(p[i] for p in ps) for i in range(3)]
    print('ISL verts %6d  x %.2f..%.2f  y %.2f..%.2f  z %.2f..%.2f' % (len(comp), lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
