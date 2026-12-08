import bpy, sys
print('BLENDER', bpy.app.version_string)
prefs = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA', 'NONE'):
    try:
        prefs.compute_device_type = t; prefs.get_devices()
        devs = [(d.name, d.type, d.use) for d in prefs.devices]
        print('type', t, devs)
        if t != 'NONE' and any(d.type == t for d in prefs.devices): break
    except Exception as e: print('fail', t, e)
import addon_utils
print('addons:', [m.__name__ for m in addon_utils.modules() if 'sapling' in m.__name__.lower() or 'tree' in m.__name__.lower() or 'gltf' in m.__name__.lower()])
