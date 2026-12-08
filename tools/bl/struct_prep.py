"""Tripo structure -> game model: decimate, 2K JPEG textures, GLB. run: blender -b -P tools/bl/struct_prep.py -- <src.glb> <out.glb> <tris> [tex px]"""
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:]; src, out, target = a[0], a[1], int(a[2]); px = int(a[3]) if len(a) > 3 else 2048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
for o in meshes:
    ratio = min(1.0, target / max(tris, 1))
    if ratio < 0.98:
        m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='dec')
    for p in o.data.polygons: p.use_smooth = True
for img in bpy.data.images:
    if img.size[0] > px: img.scale(px, px)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_image_format='JPEG', export_image_quality=88)
print('PREP', out, tris, '->', sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons), 'tris')
