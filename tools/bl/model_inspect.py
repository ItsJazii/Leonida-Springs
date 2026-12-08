"""import a model, print its bounds/tris, render top + side views. run: blender -b -P tools/bl/model_inspect.py -- <out.jpg> <model> [decimate_tris out.glb]"""
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
from mathutils import Vector, Matrix
from common import reset, render
a = sys.argv[sys.argv.index('--') + 1:]; out, src = a[0], a[1]
sc = reset(samples=24); sc.render.film_transparent = False
bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.6, 0.7, 0.8, 1); bg.inputs[1].default_value = 1.0
if src.lower().endswith(('.glb', '.gltf')): bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3); tris = 0
for o in meshes:
    tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        for i in range(3): mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
size = mx - mn; ctr = (mx + mn) / 2
print('MODEL', os.path.basename(src), 'meshes', len(meshes), 'tris', tris, 'min', [round(v, 2) for v in mn], 'max', [round(v, 2) for v in mx])
if len(a) >= 4:
    target = int(a[2])
    for o in meshes:
        n = sum(len(p.vertices) - 2 for p in o.data.polygons); ratio = min(1.0, target / max(tris, 1))
        if ratio < 0.98:
            m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=a[3], export_format='GLB', use_selection=True, export_yup=True, export_image_format='JPEG', export_image_quality=85)
    print('DECIMATED ->', a[3], sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons), 'tris')
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.0; sun.rotation_euler = (math.radians(40), 0, math.radians(30)); sc.collection.objects.link(sun)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.type = 'ORTHO'
sc.render.resolution_x = 640; sc.render.resolution_y = 640; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'RGB'
R = max(size) * 1.1; cd.ortho_scale = R
def look(d, up, name):
    d = Vector(d).normalized(); u = Vector(up); r = u.cross(d).normalized(); u = d.cross(r); e = ctr + d * (R * 3)
    cam.matrix_world = Matrix(((r.x, u.x, d.x, e.x), (r.y, u.y, d.y, e.y), (r.z, u.z, d.z, e.z), (0, 0, 0, 1))); cd.clip_end = R * 10
    render(out.replace('.jpg', f'_{name}.jpg'))
look((0, 0, 1), (0, 1, 0), 'top'); look((0, -1, 0), (0, 0, 1), 'front'); look((1, 0, 0), (0, 0, 1), 'side')
