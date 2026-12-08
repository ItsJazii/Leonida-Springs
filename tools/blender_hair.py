# Blender headless: add spring-able hair bones to the Tripo driver and re-export with its clips.
import bpy, sys
from mathutils import Vector
src, dst = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); meshes = [o for o in bpy.data.objects if o.type == 'MESH']; mesh = max(meshes, key=lambda o: len(o.data.vertices))
for o in meshes:
    if o is not mesh: bpy.data.objects.remove(o, do_unlink=True)
print('actions:', [a.name for a in bpy.data.actions], 'verts:', len(mesh.data.vertices))
gi = {g.name: g.index for g in mesh.vertex_groups}
hi = gi['Head']; fi = gi.get('FacialBone', -1)
mw = mesh.matrix_world
head_w = arm.matrix_world @ arm.data.bones['Head'].head_local
sel = []
for v in mesh.data.vertices:
    w = sum(g.weight for g in v.groups if g.group in (hi, fi))
    if w > 0.5: sel.append((v.index, mw @ v.co, w))
ztop = max(p.z for _, p, _ in sel); cx = sum(p.x for _, p, _ in sel) / len(sel); cy = sum(p.y for _, p, _ in sel) / len(sel)
zbrow = head_w.z + 0.6 * (ztop - head_w.z)
print('head z', round(head_w.z, 3), 'top', round(ztop, 3), 'brow', round(zbrow, 3), 'head verts', len(sel), 'centre', round(cx, 3), round(cy, 3))
bpy.context.view_layer.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones; inv = arm.matrix_world.inverted(); L = (ztop - zbrow) * 1.1
for name, dx in (('Hair_Front', 0.05), ('Hair_Top', 0.0), ('Hair_Back', -0.06)):
    b = eb.new(name); b.head = inv @ Vector((cx + dx, cy, zbrow)); b.tail = inv @ Vector((cx + dx * 2.2, cy, zbrow + L)); b.parent = eb['Head']; b.use_deform = True
bpy.ops.object.mode_set(mode='OBJECT')
vg = {n: mesh.vertex_groups.new(name=n) for n in ('Hair_Front', 'Hair_Top', 'Hair_Back')}
moved = 0
for idx, p, w in sel:
    if p.z <= zbrow: continue
    t = min(1.0, (p.z - zbrow) / (0.45 * (ztop - zbrow))); m = t * t * (3 - 2 * t) * 0.9
    name = 'Hair_Front' if p.x > cx + 0.025 else 'Hair_Back' if p.x < cx - 0.03 else 'Hair_Top'
    for g in mesh.data.vertices[idx].groups:
        if g.group in (hi, fi): g.weight *= (1 - m)
    vg[name].add([idx], w * m, 'ADD'); moved += 1
print('hair verts weighted:', moved)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True, export_yup=True)
print('exported', dst)
