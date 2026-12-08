"""Shared Blender helpers for the Leonida asset pipeline (run inside Blender 5.2, headless).
Everything is modelled here and rendered with Cycles: albedo under a uniform white dome (so the game does the lighting) + a camera-space normal pass."""
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix


def lin(r, g, b):                       # sRGB 0-255 -> linear floats
    f = lambda v: (v / 255.0) ** 2.2
    return (f(r), f(g), f(b))


def reset(samples=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'OPTIX'; prefs.get_devices()
        for d in prefs.devices: d.use = (d.type == 'OPTIX')
        sc.cycles.device = 'GPU'
    except Exception as e:
        print('GPU unavailable, CPU render:', e); sc.cycles.device = 'CPU'
    sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3
    sc.cycles.filter_width = 1.2
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '8'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    w = bpy.data.worlds.new('W'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    bg = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1.0
    return sc


def _mat(name):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    return m, nt, nt.nodes.new('ShaderNodeOutputMaterial')


def mat_vcol(name='leaf', translucent=0.25, back_lighten=0.25):
    """diffuse surface coloured by the 'Col' attribute; back faces a little paler; some light passes through"""
    m, nt, out = _mat(name)
    at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'Col'
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MIX'
    nt.links.new(geo.outputs['Backfacing'], mix.inputs[0])
    pale = nt.nodes.new('ShaderNodeMix'); pale.data_type = 'RGBA'; pale.blend_type = 'MIX'; pale.inputs[0].default_value = back_lighten
    nt.links.new(at.outputs['Color'], pale.inputs[6]); pale.inputs[7].default_value = (0.45, 0.5, 0.3, 1)
    nt.links.new(at.outputs['Color'], mix.inputs[6]); nt.links.new(pale.outputs[2], mix.inputs[7])
    d = nt.nodes.new('ShaderNodeBsdfDiffuse'); t = nt.nodes.new('ShaderNodeBsdfTranslucent'); ms = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(mix.outputs[2], d.inputs['Color']); nt.links.new(mix.outputs[2], t.inputs['Color'])
    ms.inputs[0].default_value = translucent
    nt.links.new(d.outputs[0], ms.inputs[1]); nt.links.new(t.outputs[0], ms.inputs[2]); nt.links.new(ms.outputs[0], out.inputs['Surface'])
    return m


def mat_image(name, image, alpha_test=0.4, translucent=0.2, tint_attr=None, gain=None):
    """alpha-tested card material: image colour (x optional vertex tint attribute)"""
    m, nt, out = _mat(name)
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image
    col = tex.outputs['Color']
    if tint_attr:
        at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = tint_attr
        mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1.0
        nt.links.new(tex.outputs['Color'], mul.inputs[6]); nt.links.new(at.outputs['Color'], mul.inputs[7]); col = mul.outputs[2]
    if gain:
        g2 = nt.nodes.new('ShaderNodeMix'); g2.data_type = 'RGBA'; g2.blend_type = 'MULTIPLY'; g2.inputs[0].default_value = 1.0
        nt.links.new(col, g2.inputs[6]); g2.inputs[7].default_value = (*gain, 1.0); col = g2.outputs[2]
    d = nt.nodes.new('ShaderNodeBsdfDiffuse'); t = nt.nodes.new('ShaderNodeBsdfTranslucent'); ms = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(col, d.inputs['Color']); nt.links.new(col, t.inputs['Color']); ms.inputs[0].default_value = translucent
    nt.links.new(d.outputs[0], ms.inputs[1]); nt.links.new(t.outputs[0], ms.inputs[2])
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = alpha_test
    nt.links.new(tex.outputs['Alpha'], gt.inputs[0])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); cut = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(gt.outputs[0], cut.inputs[0]); nt.links.new(tr.outputs[0], cut.inputs[1]); nt.links.new(ms.outputs[0], cut.inputs[2])
    nt.links.new(cut.outputs[0], out.inputs['Surface'])
    m['card_image'] = image.name
    return m


def mat_bark(name, image=None, color=(0.1, 0.08, 0.06)):
    m, nt, out = _mat(name)
    d = nt.nodes.new('ShaderNodeBsdfDiffuse')
    if image is not None:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image
        nt.links.new(tex.outputs['Color'], d.inputs['Color'])
    else:
        d.inputs['Color'].default_value = (*color, 1)
    nt.links.new(d.outputs[0], out.inputs['Surface'])
    return m


def mat_normal(name='nrm', image=None):
    """emits the surface normal in camera space as rgb (set axes with set_normal_axes); optional alpha-test image"""
    m, nt, out = _mat(name)
    geo = nt.nodes.new('ShaderNodeNewGeometry'); comb = nt.nodes.new('ShaderNodeCombineXYZ')
    for i, ax in enumerate('XYZ'):
        dp = nt.nodes.new('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; dp.name = 'AX' + ax
        nt.links.new(geo.outputs['Normal'], dp.inputs[0]); nt.links.new(dp.outputs['Value'], comb.inputs[i])
    sc = nt.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'; sc.inputs['Scale'].default_value = 0.5
    ad = nt.nodes.new('ShaderNodeVectorMath'); ad.operation = 'ADD'; ad.inputs[1].default_value = (0.5, 0.5, 0.5)
    nt.links.new(comb.outputs[0], sc.inputs[0]); nt.links.new(sc.outputs[0], ad.inputs[0])
    em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(ad.outputs[0], em.inputs['Color'])
    if image is None:
        nt.links.new(em.outputs[0], out.inputs['Surface'])
    else:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = image
        gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.4
        nt.links.new(tex.outputs['Alpha'], gt.inputs[0])
        tr = nt.nodes.new('ShaderNodeBsdfTransparent'); ms = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(gt.outputs[0], ms.inputs[0]); nt.links.new(tr.outputs[0], ms.inputs[1]); nt.links.new(em.outputs[0], ms.inputs[2])
        nt.links.new(ms.outputs[0], out.inputs['Surface'])
    return m


def set_normal_axes(mats, right, up, tocam):
    for m in mats:
        for ax, v in zip('XYZ', (right, up, tocam)): m.node_tree.nodes['AX' + ax].inputs[1].default_value = tuple(v)


def new_obj(name, bm, mats=(), smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    for m in mats: me.materials.append(m)
    return ob


def color_layer(bm, name='Col'):
    return bm.loops.layers.float_color.new(name)


def tube(bm, col_layer, pts, radii, sides=6, color=(0.1, 0.08, 0.05), uv=None, vscale=0.35, mat_index=0):
    """generalised cylinder along pts; radii[i] is a number or a function of the ring angle"""
    rings = []; length = 0.0
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        ref = Vector((1, 0, 0)) if abs(t.z) > 0.95 else Vector((0, 0, 1))
        n = t.cross(ref).normalized(); b = t.cross(n)
        if i: length += (p - pts[i - 1]).length
        ring = []
        for j in range(sides):
            a = j / sides * math.tau; r = radii[i](a) if callable(radii[i]) else radii[i]
            ring.append(bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * r))
        rings.append((ring, length))
    for i in range(len(rings) - 1):
        (ra, la), (rb, lb) = rings[i], rings[i + 1]
        for j in range(sides):
            k = (j + 1) % sides
            f = bm.faces.new((ra[j], ra[k], rb[k], rb[j])); f.material_index = mat_index; f.smooth = True
            us = (j / sides, (j + 1) / sides, (j + 1) / sides, j / sides); vs = (la, la, lb, lb)
            for lp, u_, v_ in zip(f.loops, us, vs):
                if col_layer is not None: lp[col_layer] = (*color, 1.0)
                if uv is not None: lp[uv].uv = (u_ * 2.0, v_ * vscale)
    return rings


def leaf(bm, col_layer, origin, direction, normal, length, width, color, rnd, shape='oval', fold=0.25, curl=0.15, rows=5):
    """a real leaf: tapered blade, folded along the midrib, curled along its length"""
    y = direction.normalized(); x = y.cross(normal)
    if x.length < 1e-5: x = y.cross(Vector((0.3, 0.9, 0.1)))
    x.normalize(); z = x.cross(y)
    prev = None
    for r in range(rows + 1):
        t = r / rows
        if shape == 'oval': w = math.sin(math.pi * min(t * 0.92 + 0.04, 1.0)) ** 0.75
        elif shape == 'lance': w = math.sin(math.pi * (t ** 0.75)) ** 1.1
        elif shape == 'needle': w = 1.0 - t * 0.6
        else: w = math.sin(math.pi * t) ** 0.6
        hw = width * 0.5 * w; lift = -curl * length * t * t
        c = origin + y * (length * t) + z * lift
        k = 0.88 + 0.24 * rnd.random()
        vs = [bm.verts.new(c - x * hw + z * (fold * hw)), bm.verts.new(c - z * (fold * hw * 0.2)), bm.verts.new(c + x * hw + z * (fold * hw))]
        edge = (color[0] * k, color[1] * k, color[2] * k, 1)
        cols = [edge, (min(color[0] * 1.5 + 0.01, 1), min(color[1] * 1.35 + 0.01, 1), color[2] * 1.2, 1), edge]
        if prev:
            for a in (0, 1):
                f = bm.faces.new((prev[0][a], prev[0][a + 1], vs[a + 1], vs[a])); f.smooth = True
                for lp, cc in zip(f.loops, (prev[1][a], prev[1][a + 1], cols[a + 1], cols[a])): lp[col_layer] = cc
        prev = (vs, cols)


def ortho_cam(center, width, height, direction=(0, -1, 0), up=(0, 0, 1), dist=30.0, res_long=1024):
    """orthographic camera looking at `center` from `direction` (unit vector from the subject towards the camera)"""
    sc = bpy.context.scene
    cam = sc.camera
    if cam is None:
        cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.clip_start = 0.01; cam.data.clip_end = dist * 3
    d = Vector(direction).normalized(); u = Vector(up).normalized(); r = u.cross(d).normalized(); u = d.cross(r)
    cam.matrix_world = Matrix(((r.x, u.x, d.x, center[0] + d.x * dist), (r.y, u.y, d.y, center[1] + d.y * dist), (r.z, u.z, d.z, center[2] + d.z * dist), (0, 0, 0, 1)))
    cam.data.ortho_scale = max(width, height)
    if width >= height:
        sc.render.resolution_x = res_long; sc.render.resolution_y = max(8, round(res_long * height / width))
    else:
        sc.render.resolution_y = res_long; sc.render.resolution_x = max(8, round(res_long * width / height))
    sc.render.resolution_percentage = 100
    return r, u, d


def render(path, raw=False):
    sc = bpy.context.scene
    sc.view_settings.view_transform = 'Raw' if raw else 'Standard'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_pair(path_base, objs, nrm_mat_for, axes):
    """albedo (as built) then normals (materials swapped) -> path_base.png, path_base_nrm.png"""
    render(path_base + '.png')
    saved = [(o, [s.material for s in o.material_slots]) for o in objs]
    used = []
    for o in objs:
        for s in o.material_slots:
            nm = nrm_mat_for(s.material); s.material = nm; used.append(nm)
    set_normal_axes(set(used), *axes)
    bg = bpy.context.scene.world.node_tree.nodes['Background']; old = bg.inputs[1].default_value; bg.inputs[1].default_value = 0.0
    render(path_base + '_nrm.png', raw=True)
    bg.inputs[1].default_value = old
    for o, ms in saved:
        for s, m in zip(o.material_slots, ms): s.material = m
