import bpy
props = bpy.ops.export_scene.gltf.get_rna_type().properties
for k in props.keys():
    if any(s in k for s in ('color', 'material', 'attr', 'image', 'texcoord', 'normal')):
        p = props[k]; e = [i.identifier for i in p.enum_items] if p.type == 'ENUM' else ''
        print('PROP', k, p.type, e, 'default', getattr(p, 'default', None))
