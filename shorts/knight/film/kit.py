"""Shared building blocks for THE KNIGHT WHO STOLE SECONDS (Blender, bpy): materials, meshes, rigs."""
import bpy, math, random
from mathutils import Vector, Matrix

def hexc(h, a=1.0):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)

# ---------------------------------------------------------------- materials
def _mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bs.outputs[0], out.inputs[0]); return m, nt, bs

def _noise(nt, scale, detail=6, rough=0.6):
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; return n

def _bump(nt, bs, src, strength, dist=0.02):
    b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist
    nt.links.new(src, b.inputs['Height']); nt.links.new(b.outputs['Normal'], bs.inputs['Normal']); return b

def _ramp(nt, src, stops):
    r = nt.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp; e.elements[0].position, e.elements[0].color = stops[0][0], hexc(stops[0][1])
    e.elements[1].position, e.elements[1].color = stops[-1][0], hexc(stops[-1][1])
    for p, c in stops[1:-1]: el = e.elements.new(p); el.color = hexc(c)
    nt.links.new(src, r.inputs[0]); return r

def metal(name, base, rough=(0.22, 0.5), scratch=0.25):
    m, nt, bs = _mat(name); bs.inputs['Metallic'].default_value = 1.0
    n = _noise(nt, 18, 8); r = _ramp(nt, n.outputs['Fac'], [(0.35, '#3a3a3a'), (0.7, '#9a9a9a')])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = rough
    nt.links.new(r.outputs['Color'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], bs.inputs['Roughness'])
    c = _noise(nt, 4, 3); cr = _ramp(nt, c.outputs['Fac'], [(0.3, base), (0.75, _shade(base, 0.82))]); nt.links.new(cr.outputs['Color'], bs.inputs['Base Color'])
    s = nt.nodes.new('ShaderNodeTexWave'); s.inputs['Scale'].default_value = 60; s.inputs['Distortion'].default_value = 12
    _bump(nt, bs, s.outputs['Fac'], scratch * 0.12, 0.002); return m

def _shade(h, k):
    h = h.lstrip('#'); return '#' + ''.join(f'{max(0, min(255, int(int(h[i:i + 2], 16) * k))):02x}' for i in (0, 2, 4))

def stone(name, base='#8a8780', moss=None):
    m, nt, bs = _mat(name); bs.inputs['Roughness'].default_value = 0.88
    v = nt.nodes.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = 6
    n = _noise(nt, 9, 10, 0.65); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'FLOAT'; mx.inputs['Factor'].default_value = 0.5
    nt.links.new(v.outputs['Distance'], mx.inputs['A']); nt.links.new(n.outputs['Fac'], mx.inputs['B'])
    stops = [(0.2, _shade(base, 0.55)), (0.5, base), (0.85, _shade(base, 1.25))]
    if moss: stops.insert(1, (0.3, moss))
    r = _ramp(nt, mx.outputs['Result'], stops); nt.links.new(r.outputs['Color'], bs.inputs['Base Color'])
    _bump(nt, bs, mx.outputs['Result'], 0.55, 0.05); return m

def cloth(name, base, rough=0.75):
    m, nt, bs = _mat(name); bs.inputs['Roughness'].default_value = rough; bs.inputs['Sheen Weight'].default_value = 0.6
    w = nt.nodes.new('ShaderNodeTexWave'); w.inputs['Scale'].default_value = 140; w.wave_type = 'BANDS'
    r = _ramp(nt, w.outputs['Fac'], [(0.0, _shade(base, 0.9)), (1.0, base)]); nt.links.new(r.outputs['Color'], bs.inputs['Base Color'])
    _bump(nt, bs, w.outputs['Fac'], 0.08, 0.002); return m

def plain(name, base, rough=0.5, metal_=0.0, sss=0.0):
    m, nt, bs = _mat(name); bs.inputs['Base Color'].default_value = hexc(base); bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal_; bs.inputs['Subsurface Weight'].default_value = sss; return m

def emit(name, color, strength=6.0):
    m, nt, bs = _mat(name); bs.inputs['Base Color'].default_value = hexc(color); bs.inputs['Emission Color'].default_value = hexc(color)
    bs.inputs['Emission Strength'].default_value = strength; return m

def crystal(name, color='#6ff3ff'):
    m, nt, bs = _mat(name); bs.inputs['Base Color'].default_value = hexc(color); bs.inputs['Transmission Weight'].default_value = 0.9
    bs.inputs['Roughness'].default_value = 0.05; bs.inputs['IOR'].default_value = 1.6; bs.inputs['Emission Color'].default_value = hexc(color)
    bs.inputs['Emission Strength'].default_value = 4.0; return m

def living(name, young, old, dead='#7d7a74', rough=0.7, bump=0.2):
    """A plant material that ages: object property 'age' 0 (alive) -> 0.6 (old, brown) -> 1 (dust grey). Keyframe obj['age']."""
    m, nt, bs = _mat(name); bs.inputs['Roughness'].default_value = rough
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_type = 'OBJECT'; a.attribute_name = 'age'
    n = _noise(nt, 0.9, 6); g = nt.nodes.new('ShaderNodeNewGeometry'); nt.links.new(g.outputs['Position'], n.inputs['Vector'])   # world-space: neighbouring tiles share one pattern, no seams
    cr = _ramp(nt, n.outputs['Fac'], [(0.3, _shade(young, 0.8)), (0.7, young)])
    r = _ramp(nt, a.outputs['Fac'], [(0.0, '#ffffff'), (0.6, old), (1.0, dead)])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    nt.links.new(a.outputs['Fac'], mix.inputs['Factor'])
    mix2 = nt.nodes.new('ShaderNodeMix'); mix2.data_type = 'RGBA'
    nt.links.new(a.outputs['Fac'], mix2.inputs['Factor']); nt.links.new(cr.outputs['Color'], mix2.inputs['A']); nt.links.new(r.outputs['Color'], mix2.inputs['B'])
    nt.links.new(mix2.outputs['Result'], bs.inputs['Base Color']); _bump(nt, bs, n.outputs['Fac'], bump, 0.01); return m

# ---------------------------------------------------------------- meshes
def _finish(o, mat, bevel=0.0, smooth=True, coll=None, seg=3):
    if mat: o.data.materials.append(mat)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.harden_normals = False
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    if bevel and smooth: o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    if coll:
        for c in list(o.users_collection): c.objects.unlink(o)
        coll.objects.link(o)
    return o

def box(name, size, loc, mat=None, rot=(0, 0, 0), bevel=0.02, coll=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot); o = bpy.context.object; o.name = name
    o.scale = size; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return _finish(o, mat, bevel, True, coll)

def cyl(name, r, h, loc, mat=None, rot=(0, 0, 0), r2=None, seg=32, bevel=0.01, coll=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=seg, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, vertices=seg, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; return _finish(o, mat, bevel, True, coll)

def ball(name, r, loc, mat=None, scale=(1, 1, 1), rot=(0, 0, 0), seg=32, coll=None, ico=False):
    if ico: bpy.ops.mesh.primitive_ico_sphere_add(radius=r, subdivisions=3, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=seg // 2, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = scale; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, mat, 0, True, coll)

def coll(name, parent=None):
    c = bpy.data.collections.new(name); (parent or bpy.context.scene.collection).children.link(c); return c

# ---------------------------------------------------------------- the rig: a humanoid armature; rigid parts are parented to bones (armour does not bend)
HUMAN = {   # bone: (head, tail, parent) in metres for a 1.85 m figure facing -Y, Z up
    'root': ((0, 0, 0), (0, 0.25, 0), None),
    'hips': ((0, 0, 0.98), (0, 0, 1.08), 'root'),
    'spine': ((0, 0, 1.08), (0, 0, 1.3), 'hips'), 'chest': ((0, 0, 1.3), (0, 0, 1.5), 'spine'),
    'neck': ((0, 0, 1.5), (0, 0, 1.6), 'chest'), 'head': ((0, 0, 1.6), (0, 0, 1.86), 'neck'),
    'upper_arm.L': ((0.22, 0, 1.46), (0.25, 0.01, 1.18), 'chest'), 'forearm.L': ((0.25, 0.01, 1.18), (0.27, -0.02, 0.92), 'upper_arm.L'), 'hand.L': ((0.27, -0.02, 0.92), (0.28, -0.03, 0.8), 'forearm.L'),
    'upper_arm.R': ((-0.22, 0, 1.46), (-0.25, 0.01, 1.18), 'chest'), 'forearm.R': ((-0.25, 0.01, 1.18), (-0.27, -0.02, 0.92), 'upper_arm.R'), 'hand.R': ((-0.27, -0.02, 0.92), (-0.28, -0.03, 0.8), 'forearm.R'),
    'thigh.L': ((0.11, 0, 0.98), (0.12, -0.01, 0.53), 'hips'), 'shin.L': ((0.12, -0.01, 0.53), (0.12, 0.02, 0.1), 'thigh.L'), 'foot.L': ((0.12, 0.02, 0.1), (0.12, -0.16, 0.03), 'shin.L'),
    'thigh.R': ((-0.11, 0, 0.98), (-0.12, -0.01, 0.53), 'hips'), 'shin.R': ((-0.12, -0.01, 0.53), (-0.12, 0.02, 0.1), 'thigh.R'), 'foot.R': ((-0.12, 0.02, 0.1), (-0.12, -0.16, 0.03), 'shin.R'),
}

def rig(name, collection, loc=(0, 0, 0), scale=1.0):
    a = bpy.data.armatures.new(name + '_arm'); o = bpy.data.objects.new(name, a); collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; bpy.ops.object.mode_set(mode='EDIT')
    for b, (h, t, p) in HUMAN.items():
        e = a.edit_bones.new(b); e.head, e.tail = Vector(h), Vector(t)
        if p: e.parent = a.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT'); o.location = loc; o.scale = (scale,) * 3; o.show_in_front = False; o.hide_render = True
    for pb in o.pose.bones: pb.rotation_mode = 'XYZ'
    return o

def attach(part, arm, bone):
    """Parent a part (built in world space at rest) to a bone and keep it where it is."""
    bpy.context.view_layer.update()
    pb = arm.pose.bones[bone]; M = arm.matrix_world @ pb.matrix @ Matrix.Translation((0, pb.bone.length, 0))
    mw = part.matrix_world.copy(); part.parent = arm; part.parent_type = 'BONE'; part.parent_bone = bone
    part.matrix_parent_inverse = M.inverted() @ Matrix.Identity(4); part.matrix_world = mw
    return part

def pose(arm, frame, rots, loc=None, interp='BEZIER'):
    """rots: {bone: (x, y, z) degrees}; bones not named go back to rest at this key. loc: root (x, y, z) offset in metres."""
    for pb in arm.pose.bones:
        r = rots.get(pb.name, (0, 0, 0)); pb.rotation_euler = tuple(math.radians(v) for v in r); pb.keyframe_insert('rotation_euler', frame=frame)
    if loc is not None:
        arm.pose.bones['root'].location = loc; arm.pose.bones['root'].keyframe_insert('location', frame=frame)
