"""Studio beauty shots of a model for sharing: 1920x1080, soft three-point light, dark grey backdrop with a floor shadow.
run: blender -b -P tools/bl/beauty.py -- <out prefix> <model.glb> [view,view..]   views: front34, back34, side, front, top34, or custom "name:azimuth:elevation" (azimuth 0 = camera on -Y, 90 = camera on +X)"""
import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; out, src = a[0], a[1]; views = (a[2] if len(a) > 2 else 'front34,back34').split(',')
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 96; sc.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'OPTIX'; prefs.get_devices()
    for d in prefs.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception as e: print('gpu not used', e)
sc.render.resolution_x = 1920; sc.render.resolution_y = 1080; sc.render.image_settings.file_format = 'PNG'; sc.view_settings.view_transform = 'Standard'
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in sc.objects if o.type == 'MESH']
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
dg = bpy.context.evaluated_depsgraph_get()
for o in meshes:
    ev = o.evaluated_get(dg); me = ev.to_mesh()
    for v in me.vertices:
        w = ev.matrix_world @ v.co
        for i in range(3): mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
    ev.to_mesh_clear()
size = mx - mn; ctr = (mx + mn) / 2; R = max(size.x, size.y, size.z)
print('MODEL', src, 'size', [round(v, 2) for v in size])
# backdrop: floor + world
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.045, 0.05, 0.058, 1); bg.inputs[1].default_value = 1.0
bpy.ops.mesh.primitive_plane_add(size=R * 60, location=(ctr.x, ctr.y, mn.z)); fl = bpy.context.object
fm = bpy.data.materials.new('floor'); fm.use_nodes = True; b = fm.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.055, 0.06, 0.07, 1); b.inputs['Roughness'].default_value = 0.55; fl.data.materials.append(fm)
def area(name, loc, energy, sz, col=(1, 1, 1)):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = energy; l.size = sz; l.color = col; o = bpy.data.objects.new(name, l); sc.collection.objects.link(o)
    o.location = loc; d = (ctr - Vector(loc)); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return o
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.lens = 70
VIEW = {'front34': (-35, 14), 'back34': (145, 14), 'side': (-90, 8), 'front': (0, 8), 'top34': (-35, 38)}       # azimuth from the model's front (-Y), elevation
tall = size.z > max(size.x, size.y) * 1.2
for v in views:
    if ':' in v: v, az, el = v.split(':'); az, el = float(az), float(el)            # custom view "name:azimuth:elevation"
    else: az, el = VIEW[v]
    az = math.radians(az); el = math.radians(el)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    dist = max(size.z * 4.07, max(size.x, size.y) * 1.08 * 2.29) * 1.02            # fill about 85 % of the frame (70 mm lens, 16:9)
    cam.location = ctr + d * dist; cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for o in [o for o in sc.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
    right = Vector((d.y, -d.x, 0)).normalized()
    E = R * R * 55
    area('key', ctr + d * R * 1.6 + right * R * 1.4 + Vector((0, 0, R * 1.5)), E, R * 1.2, (1.0, 0.96, 0.9))
    area('fill', ctr + d * R * 1.4 - right * R * 1.9 + Vector((0, 0, R * 0.5)), E * 0.3, R * 2.0, (0.85, 0.92, 1.0))
    area('rim', ctr - d * R * 2.0 + right * R * 0.4 + Vector((0, 0, R * 1.6)), E * 0.9, R * 1.0)
    sc.render.filepath = f'{out}_{v}.png'; bpy.ops.render.render(write_still=True); print('RENDERED', sc.render.filepath)
