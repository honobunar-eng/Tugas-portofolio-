# A 3D cartoon character for Blender in the Rick's Clips style, built from scratch around a real skeleton (an armature).
#   skeleton : root > hips > spine > head ; shoulder > upper arm > forearm ; thigh > shin    (rest pose: arms and legs hang straight down)
#   body     : a "bean" in the garment colour (clothes are real small meshes: collar, buttons, pockets, tie, scarf, name tag), turns with the spine
#   head     : a white ellipsoid wider than tall, thin soft shading; the face is flat black marks laid on its surface (eyes, brows, mouth), so it slides
#              around the sphere when the head turns; hats, hair, beard, glasses are meshes on the head bone
#   limbs    : smooth dark noodles skinned to the bones (they bend at the elbow / knee), black ball hands, small shoes
#   outline  : an inverted hull in near-black on every solid part
# Axes: x right, y = forward is -y (toward a camera at -y), z up. Head width W = 0.96 units; ground at z = 0.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix, Euler

LINE = (0.012, 0.009, 0.008, 1.0)
SPEC = dict(RX=0.48, RY=0.43, RZ=0.42, OL=0.05, LIMB=0.046, HAND=0.058, HIP=1.1, SIT_HIP=0.62, THIGH=0.55, SHIN=0.55, BODY_H=0.90, BODY_W=0.33, UPPER=0.36, FORE=0.36)
SHAPES = {'bean': dict(t=0.6, m=1.02, b=1.0, h=1.0, leg=1.0), 'wide': dict(t=1.0, m=1.55, b=1.6, h=0.95, leg=0.85), 'pear': dict(t=0.5, m=1.05, b=1.6, h=1.0, leg=0.95),
          'tall': dict(t=0.55, m=0.75, b=0.75, h=1.3, leg=1.1), 'round': dict(t=0.78, m=1.65, b=1.2, h=1.02, leg=0.85)}

def lin(h, mul=1.0):
    h = h.lstrip('#')
    if len(h) == 3: h = ''.join(ch * 2 for ch in h)
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) * mul for v in c)

def clamp(x, a, b): return max(a, min(b, x))

# ---------------------------------------------------------------- mesh helpers
def mesh_from(name, V, F, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], [tuple(f) for f in F]); me.update()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return me

def lathe(name, prof, rx=1.0, ry=1.0, seg=32):
    """prof: [(z, r)] bottom to top, elliptical section rx*r by ry*r around the z axis; normals outward."""
    V = []; F = []
    for z, r in prof:
        for j in range(seg):
            a = 2 * math.pi * j / seg; V.append((r * rx * math.cos(a), r * ry * math.sin(a), z))
    for i in range(len(prof) - 1):
        for j in range(seg):
            a = i * seg + j; b = i * seg + (j + 1) % seg; c = (i + 1) * seg + (j + 1) % seg; d = (i + 1) * seg + j
            F.append((a, b, c, d))
    return mesh_from(name, V, F)

def ellipsoid(name, rx, ry, rz, n=14, seg=32):
    prof = [(rz * math.sin(-math.pi / 2 + math.pi * i / n), max(1e-3, math.cos(-math.pi / 2 + math.pi * i / n))) for i in range(n + 1)]
    return lathe(name, prof, rx, ry, seg)

def tube_mesh(name, pts, radius, seg=10, taper=None):
    """A smooth tube along 3D points; returns (mesh, ring_index_per_vertex t in 0..1)."""
    pts = [np.array(p, float) for p in pts]; n = len(pts); V = []; F = []; T = []
    for i, p in enumerate(pts):
        tg = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]); tg = tg / (np.linalg.norm(tg) or 1)
        up = np.array([0, 1, 0]) if abs(tg[1]) < 0.9 else np.array([1, 0, 0]); u = np.cross(tg, up); u /= np.linalg.norm(u); v = np.cross(tg, u)
        r = radius * (taper(i / (n - 1)) if taper else 1.0)
        for j in range(seg):
            a = 2 * math.pi * j / seg; V.append(p + (u * math.cos(a) + v * math.sin(a)) * r); T.append(i / (n - 1))
    for i in range(n - 1):
        for j in range(seg):
            a = i * seg + j; b = i * seg + (j + 1) % seg; c = (i + 1) * seg + (j + 1) % seg; d = (i + 1) * seg + j
            F.append((a, d, c, b))
    # end caps
    c0 = len(V); V.append(pts[0]); c1 = len(V); V.append(pts[-1]); T += [0, 1]
    for j in range(seg): F.append((c0, j, (j + 1) % seg)); F.append((c1, (n - 1) * seg + (j + 1) % seg, (n - 1) * seg + j))
    return mesh_from(name, V, F), np.array(T)

def shell_mesh(name, rx, ry, rz, zc, th0, th1, ph_lo, ph_hi=math.pi / 2, nth=40, nph=14, closed=False):
    """A patch of an ellipsoid shell around the head: th is the angle around (0 = straight to the front, -y), ph the elevation (0 = equator, pi/2 = top);
    ph_lo may be a function of th, so the lower edge can follow a hairline or a jaw line."""
    V = []; F = []
    for i in range(nth + 1):
        th = th0 + (th1 - th0) * i / nth; lo = ph_lo(th) if callable(ph_lo) else ph_lo
        for j in range(nph + 1):
            ph = lo + (ph_hi - lo) * j / nph; c = math.cos(ph)
            V.append((rx * c * math.sin(th), -ry * c * math.cos(th), zc + rz * math.sin(ph)))
    for i in range(nth):
        for j in range(nph):
            a = i * (nph + 1) + j; b = (i + 1) * (nph + 1) + j; F.append((a, a + 1, b + 1, b))
    return mesh_from(name, V, F)

def wrap_uv(me, hip, box):
    """UVs that wrap a painted body texture round the bean: u = angle round the body (0.5 at the front, -y), v = height."""
    BW, BH, BB, bot, _ = box; layer = me.uv_layers.new(name='uv')
    for p in me.polygons:
        us = []; vs = []
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co; us.append(0.5 + math.atan2(v.x, -v.y) / (2 * math.pi)); vs.append((v.z - hip - bot + BB) / BH)
        if max(us) - min(us) > 0.5: us = [u + 1 if u < 0.5 else u for u in us]
        for li, u, vv in zip(p.loop_indices, us, vs): layer.data[li].uv = (u, vv)

def mat_painted(name, img, base, emit=0.3, bw=0.33, band=None):
    """The garment colour with the painted texture over it (alpha), flat, with a painted shade on the far side."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.extension = 'REPEAT'; img.alpha_mode = 'STRAIGHT'
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*base[:3], 1)
    nt.links.new(t.outputs['Alpha'], mx.inputs[0]); nt.links.new(t.outputs['Color'], mx.inputs[7])
    col = _shade_nodes(nt, mx.outputs[2], 1.0 / bw, 0.25, 0.25, 0.34)
    if band: col = _band(nt, col, *band)
    col = _rim(nt, col, 0.14, -1, 0.0)
    nt.links.new(_lit(nt, col), out.inputs[0]); return m

def shift(me, x, y, z):
    for v in me.vertices: v.co = v.co + Vector((x, y, z))
    return me

# ---------------------------------------------------------------- materials
def _shade_nodes(nt, color_out, wx, wz, off, amount):
    """multiply a colour by a painted shade: darker toward +x / -z (the lower right), like the references' cel side. Uses object-space coordinates."""
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sp.inputs[0])
    a1 = nt.nodes.new('ShaderNodeMath'); a1.operation = 'MULTIPLY'; a1.inputs[1].default_value = wx; nt.links.new(sp.outputs['X'], a1.inputs[0])
    a2 = nt.nodes.new('ShaderNodeMath'); a2.operation = 'MULTIPLY_ADD'; a2.inputs[1].default_value = -wz; nt.links.new(sp.outputs['Z'], a2.inputs[0]); nt.links.new(a1.outputs[0], a2.inputs[2])
    a3 = nt.nodes.new('ShaderNodeMapRange'); a3.inputs[1].default_value = off - 0.35; a3.inputs[2].default_value = off + 0.35; a3.inputs[3].default_value = 1.0; a3.inputs[4].default_value = 1.0 - amount; nt.links.new(a2.outputs[0], a3.inputs[0])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0; nt.links.new(color_out, mx.inputs[6])
    comb = nt.nodes.new('ShaderNodeCombineXYZ');  [nt.links.new(a3.outputs[0], comb.inputs[k]) for k in range(3)]; nt.links.new(comb.outputs[0], mx.inputs[7]); return mx.outputs[2]

def _band(nt, col, z0, z1, amount):
    """darken a colour between two heights (object space): the shadow the head throws on the chest."""
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sp.inputs[0])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = z0; mr.inputs[2].default_value = z1; mr.inputs[3].default_value = 1.0; mr.inputs[4].default_value = 1.0 - amount; nt.links.new(sp.outputs['Z'], mr.inputs[0])
    cb = nt.nodes.new('ShaderNodeCombineXYZ'); [nt.links.new(mr.outputs[0], cb.inputs[k]) for k in range(3)]
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0; nt.links.new(col, mx.inputs[6]); nt.links.new(cb.outputs[0], mx.inputs[7]); return mx.outputs[2]

def _rim(nt, col, amount=0.3, side=-1, cx=0.0, width=0.35):
    """a thin light edge on the side facing the light (x < 0): the painted highlight line the references have along the lit contour."""
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.78
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sp.inputs[0])
    mk = nt.nodes.new('ShaderNodeMapRange'); mk.inputs[1].default_value = cx - side * 0.02; mk.inputs[2].default_value = cx + side * width; mk.inputs[3].default_value = 0.0; mk.inputs[4].default_value = 1.0; nt.links.new(sp.outputs['X'], mk.inputs[0])
    mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; nt.links.new(lw.outputs['Fresnel'], mu.inputs[0]); nt.links.new(mk.outputs[0], mu.inputs[1])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'ADD'; mx.inputs[7].default_value = (amount, amount, amount, 1); nt.links.new(mu.outputs[0], mx.inputs[0]); nt.links.new(col, mx.inputs[6]); return mx.outputs[2]

LIT = {'amb': 0.5}     # how much of the colour glows on its own (the rest is lit by the scene): low = more of the scene's colour on the figure
def _lit(nt, col_socket, amb=None):
    """soft light: a diffuse lit by the scene plus a small self glow, so the figure takes the colour of the lamp and the sky but its dark side never goes black."""
    d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs['Roughness'].default_value = 1.0; nt.links.new(col_socket, d.inputs['Color'])
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[1].default_value = LIT['amb'] if amb is None else amb; nt.links.new(col_socket, e.inputs['Color'])
    ad = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(d.outputs[0], ad.inputs[0]); nt.links.new(e.outputs[0], ad.inputs[1]); return ad.outputs[0]

def mat(name, color, emit=0.22, rough=0.95, shade=0.0, wx=1.0, wz=1.0, off=0.0, amb=None, rim=0.0, cx=0.0, band=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); rgb = nt.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*color[:3], 1); col = rgb.outputs[0]
    if shade > 0: col = _shade_nodes(nt, col, wx, wz, off, shade)
    if band: col = _band(nt, col, *band)
    if rim > 0: col = _rim(nt, col, rim, -1, cx)
    nt.links.new(_lit(nt, col, amb), o.inputs[0]); return m

def mat_emit(name, color, strength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*color[:3], 1); e.inputs[1].default_value = strength; o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); return m

_OL = {}
def outline_mat():
    try:
        if 'm' in _OL and _OL['m'].name in bpy.data.materials: return _OL['m']
    except ReferenceError: pass
    m = bpy.data.materials.new('outline'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    g = nt.nodes.new('ShaderNodeNewGeometry'); e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = LINE; t = nt.nodes.new('ShaderNodeBsdfTransparent')
    mx = nt.nodes.new('ShaderNodeMixShader'); o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(g.outputs['Backfacing'], mx.inputs[0]); nt.links.new(e.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], o.inputs[0])
    _OL['m'] = m; return m

# ---------------------------------------------------------------- the character
class Character:
    def __init__(self, look, name='char'):
        self.L = look; self.name = name; self.parts = []; self.S = dict(SPEC)
        self.sh = SHAPES[look.get('shape', 'bean')]; self.build = look.get('build', 1.0)
        S, sh = self.S, self.sh
        self.hip = S['HIP'] * sh['leg']; self.bw = S['BODY_W'] * self.build
        self.bot = self.hip - 0.1; self.top = self.hip + S['BODY_H'] * sh['h'] - 0.1
        self.shz = self.hip + 0.6 * sh['h']
        ctrl = [(self.hip + 0.42 * sh['h'], self.bw * sh['m']), (self.top - 0.2, self.bw * sh['t'] * 1.08), (self.top - 0.05, self.bw * sh['t'] * 0.82)]
        self.shx = float(np.interp(self.shz, [c[0] for c in ctrl], [c[1] for c in ctrl])) * 0.97      # the shoulder joint sits on the body's side at that height
        self.hz = self.top + 0.37
        self.body_c = lin(look['body']); self.hair_c = lin(look['hairColor']) if look.get('hairColor') else None
        self.mats = {}
        self.build_rig(); self.build_body(); self.build_head(); self.build_limbs()
        if not self.L.get('_tex'): self.build_garment()
        if self.L.get('_head'): self.build_head_decal()
        else:
            if look.get('hat'): self.build_hat()
            if look.get('hair'): self.build_hair()
            self.build_extras(); self.build_face(); self.set_face('neutral')

    # ---- skeleton
    def build_rig(self):
        S = self.S; arm_d = bpy.data.armatures.new(self.name + '_rig'); self.arm = bpy.data.objects.new(self.name + '_rig', arm_d)
        bpy.context.scene.collection.objects.link(self.arm); bpy.context.view_layer.objects.active = self.arm
        bpy.ops.object.mode_set(mode='EDIT'); eb = arm_d.edit_bones
        def bone(n, h, t, parent=None):
            b = eb.new(n); b.head = h; b.tail = t
            if parent: b.parent = eb[parent]
            return b
        z = lambda v: Vector(v)
        bone('root', z((0, 0, 0)), z((0, 0, 0.1)))
        bone('hips', z((0, 0, self.hip)), z((0, 0, self.hip + 0.1)), 'root')
        bone('spine', z((0, 0, self.hip)), z((0, 0, self.top)), 'hips')
        bone('head', z((0, 0, self.top)), z((0, 0, self.top + 0.74)), 'spine')
        self.armY = -(self.bw * self.sh['m'] * 0.64 + 0.03)          # the arms hang just in front of the body surface
        for sd, s in ((-1, 'L'), (1, 'R')):
            sh = z((sd * self.shx, self.armY, self.shz)); el = sh + z((0, 0, -S['UPPER'])); hd = el + z((0, 0, -S['FORE']))
            bone('upper.' + s, sh, el, 'spine'); bone('fore.' + s, el, hd, 'upper.' + s)
            lh = z((sd * self.bw * 0.36 * min(self.sh['b'], 1.15), 0, self.hip)); kn = lh + z((0, 0, -S['THIGH'] * self.sh['leg'])); ft = kn + z((0, 0, -S['SHIN'] * self.sh['leg']))
            bone('thigh.' + s, lh, kn, 'hips'); bone('shin.' + s, kn, ft, 'thigh.' + s)
            self.__dict__['hand_' + s] = hd; self.__dict__['foot_' + s] = ft; self.__dict__['knee_' + s] = kn; self.__dict__['elbow_' + s] = el
        bpy.ops.object.mode_set(mode='OBJECT')
        for pb in self.arm.pose.bones: pb.rotation_mode = 'XYZ'

    def add(self, me, material, bone, outline=0.0, name='part', shadow=True):
        o = bpy.data.objects.new(self.name + '_' + name, me); bpy.context.scene.collection.objects.link(o); o.parent = self.arm
        if material is not None: me.materials.append(material)
        vg = o.vertex_groups.new(name=bone); vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
        md = o.modifiers.new('rig', 'ARMATURE'); md.object = self.arm; self.parts.append(o)
        if outline > 0: self.hull(o, me, bone, outline)
        return o

    def hull(self, o, me, bone, t):
        bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
        sd = Vector((0.62, 0.0, -0.78))        # the shadow side: away from the light (upper left)
        for v in bm.verts: v.co = v.co + v.normal * t * (0.55 + 1.05 * max(0.0, v.normal.dot(sd)))   # thin on the lit side, thick on the shadow side, like the references
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:]); hm = bpy.data.meshes.new(me.name + '_hull'); bm.to_mesh(hm); bm.free(); hm.materials.append(outline_mat())
        h = bpy.data.objects.new(o.name + '_ol', hm); bpy.context.scene.collection.objects.link(h); h.parent = self.arm
        vg = h.vertex_groups.new(name=bone); vg.add(list(range(len(hm.vertices))), 1.0, 'REPLACE'); md = h.modifiers.new('rig', 'ARMATURE'); md.object = self.arm
        h.visible_shadow = False; self.parts.append(h)

    # ---- body: a bean
    def build_body(self):
        S, sh, bw = self.S, self.sh, self.bw; bot, top, hip = self.bot, self.top, self.hip; mh = hip + 0.42 * sh['h']
        mid = hip + 0.2 * sh['h']; tw = max(sh['t'], 0.8 * sh['m'])
        prof = [(bot - 0.03, 1e-3), (bot + 0.02, bw * sh['b'] * 0.55), (bot + 0.1, bw * sh['b'] * 0.86), (bot + 0.26, bw * sh['b'] * 0.98), (mid, bw * (sh['m'] + sh['b']) / 2),
                (top - 0.42, bw * sh['m'] * 0.98), (top - 0.24, bw * (0.5 * (sh['m'] + tw)) * 0.97), (top - 0.08, bw * tw * 0.9), (top + 0.03, 1e-3)]
        zs = np.linspace(prof[0][0], prof[-1][0], 34); rs = np.interp(zs, [p[0] for p in prof], [p[1] for p in prof])
        k = np.array([1, 4, 6, 4, 1], float); k /= k.sum(); pad = np.pad(rs, 2, mode='edge'); rs = np.convolve(pad, k, mode='valid')   # smooth the silhouette
        rs[0] = rs[-1] = 1e-3; rs[1] = max(rs[1], rs[2] * 0.55); rs[-2] = max(rs[-2], rs[-3] * 0.55)
        prof = [(float(z), float(r)) for z, r in zip(zs, rs)]
        self.body_prof = prof
        me = lathe('body', prof, 1.0, 0.64); self.body_mat = mat('body', self.body_c, shade=0.34, wx=1.0 / self.bw, wz=0.25, off=0.25, rim=0.14, band=(self.top - 0.34, self.top + 0.02, 0.24))
        tex = self.L.get('_tex')                                   # a painted body texture (character-lab bodyTexture): clothes are paint, not parts
        if tex and os.path.exists(tex + '.png'):
            import json; box = json.load(open(tex + '.json')); wrap_uv(me, hip, box)
            self.body_mat = mat_painted('bodyP', bpy.data.images.load(tex + '.png'), self.body_c, 0.3, self.bw, band=(self.top - 0.34, self.top + 0.02, 0.24))
        self.add(me, self.body_mat, 'spine', S['OL'], 'body')
        if self.L.get('garment') == 'dress':
            sk = lathe('skirt', [(hip - 0.52, bw * 1.34), (hip - 0.3, bw * 1.26), (hip + 0.02, bw * 0.96), (hip + 0.2, bw * 0.9)], 1.0, 0.66)
            self.add(sk, mat('skirt', self.body_c, 0.3), 'hips', S['OL'], 'skirt')

    def body_r(self, z):
        """half width of the body at height z (linear between profile rings)."""
        p = self.body_prof
        for i in range(len(p) - 1):
            if p[i][0] <= z <= p[i + 1][0]:
                t = (z - p[i][0]) / ((p[i + 1][0] - p[i][0]) or 1); return p[i][1] + (p[i + 1][1] - p[i][1]) * t
        return p[-1][1]

    # ---- head
    def build_head(self):
        S = self.S; me = ellipsoid('head', S['RX'], S['RZ'], S['RY'], 16, 36)   # lathe(rx, ry=y depth, z height)
        for v in me.vertices:   # an egg: a little wider across the cheeks than the brow, the top a touch flatter, leaning slightly
            u = v.co.z / S['RY']; v.co.x = v.co.x * (1.0 + 0.05 * (0.2 - u)) + 0.02 * u * S['RX']; v.co.z = v.co.z * (0.97 if u > 0 else 1.02)
        for v in me.vertices: v.co = v.co + Vector((0, 0, self.hz))
        self.head_mat = mat('head', lin('#fbf8f3'), shade=0.2, wx=1.0 / S['RX'], wz=1.0 / S['RY'], off=0.5, amb=0.85, rim=0.1, cx=0.0)   # the head stays the lightest thing, only tinted by the light
        self.add(me, self.head_mat, 'head', S['OL'], 'head')
        self.head_img = self.L.get('_head')

    def surf(self, x, z, off=0.0):
        """a point on the front surface of the head (relative to the head centre), pushed out by off; y is forward = -y."""
        S = self.S; k = 1 - (x / S['RX']) ** 2 - (z / S['RY']) ** 2
        return Vector((x, -(S['RZ'] * math.sqrt(max(k, 0.0)) + off), z + self.hz))

    # ---- limbs: smooth noodles skinned to two bones
    def build_limbs(self):
        S = self.S; black = mat('limb', lin('#16110f'), 0.0)
        for s in ('L', 'R'):
            sd = -1 if s == 'L' else 1
            for (a, b, bone_a, bone_b, nm) in ((Vector((sd * self.shx, self.armY, self.shz)), getattr(self, 'elbow_' + s), 'upper.' + s, 'fore.' + s, 'arm'),
                                                (Vector((sd * self.bw * 0.36 * min(self.sh['b'], 1.15), 0, self.hip)), getattr(self, 'knee_' + s), 'thigh.' + s, 'shin.' + s, 'leg')):
                end = getattr(self, 'hand_' + s) if nm == 'arm' else getattr(self, 'foot_' + s)
                pts = [a + (b - a) * t for t in np.linspace(0, 1, 13)] + [b + (end - b) * t for t in np.linspace(0, 1, 13)[1:]]
                me, T = tube_mesh(nm + '.' + s, pts, S['LIMB'] / 2, 8)
                o = bpy.data.objects.new(self.name + '_' + nm + s, me); bpy.context.scene.collection.objects.link(o); o.parent = self.arm; me.materials.append(black)
                ga, gb = o.vertex_groups.new(name=bone_a), o.vertex_groups.new(name=bone_b); tm = 0.5; w = 0.16   # blend over the joint: a soft noodle bend
                for i in range(len(me.vertices)):
                    t = T[i]; wb = clamp((t - (tm - w)) / (2 * w), 0, 1); ga.add([i], 1 - wb, 'REPLACE'); gb.add([i], wb, 'REPLACE')
                md = o.modifiers.new('rig', 'ARMATURE'); md.object = self.arm; self.parts.append(o)
            hs = getattr(self, 'hand_' + s); self.add(ellipsoid('hand', S['HAND'], S['HAND'], S['HAND'], 8, 16), black, 'fore.' + s, 0.0, 'hand' + s).location = hs
            ft = getattr(self, 'foot_' + s); sm = mat('shoe', lin(self.L.get('shoes', '#16110f')), 0.1)
            self.add(ellipsoid('shoe', 0.075, 0.09, 0.04, 8, 16), sm, 'shin.' + s, 0.0, 'shoe' + s).location = (ft.x + 0.0, ft.y - 0.04, ft.z + 0.02)
            # the hands and shoes are placed in object space; the armature modifier needs them at the origin with vertices at the right place
            for nm in ('hand', 'shoe'):
                o = bpy.data.objects.get(self.name + '_' + nm + s)
                if o: loc = o.location.copy(); o.location = (0, 0, 0); [setattr(v, 'co', v.co + loc) for v in o.data.vertices]

    # ---- the head drawing: face, brows, hair, hat, beard, glasses on one transparent plane just in front of the ball (it faces the camera)
    def build_head_decal(self):
        import json; S = self.S; p = self.L['_head']; hb = json.load(open(p + '.json')); img = bpy.data.images.load(p + '.png'); img.alpha_mode = 'STRAIGHT'
        V = [(-hb[0] / 2, -S['RZ'] - 0.012, self.hz - hb[2]), (hb[0] / 2, -S['RZ'] - 0.012, self.hz - hb[2]), (hb[0] / 2, -S['RZ'] - 0.012, self.hz + hb[1] - hb[2]), (-hb[0] / 2, -S['RZ'] - 0.012, self.hz + hb[1] - hb[2])]
        me = mesh_from('hdecal', V, [(0, 1, 2, 3)], False); l = me.uv_layers.new(name='uv')
        for li, uv in zip(range(4), [(0, 0), (1, 0), (1, 1), (0, 1)]): l.data[li].uv = uv
        m = bpy.data.materials.new('hdec'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.extension = 'CLIP'
        e = nt.nodes.new('ShaderNodeEmission'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mx = nt.nodes.new('ShaderNodeMixShader'); o = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(t.outputs['Color'], e.inputs[0]); nt.links.new(t.outputs['Alpha'], mx.inputs[0]); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(e.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], o.inputs[0])
        ob = self.add(me, m, 'head', 0.0, 'hdecal'); ob.visible_shadow = False

    # ---- hats
    def build_hat(self):
        L, S = self.L, self.S; h = L['hat']; hc = self.hz; hcol = lin(L.get('hatColor', '#333333')); top = hc + S['RY'] * 0.72
        def put(me, material, ol=S['OL'] * 0.9, nm='hat', dy=-0.02): return self.add(shift(me, 0, dy, 0), material, 'head', ol, nm)
        if h == 'top':
            band = lin(L.get('band', '#b3202c')); dark = mat('tophat', lin('#25232b'), 0.15)
            put(lathe('tophat', [(top - 0.02, 1e-3), (top, 0.42), (top + 0.04, 0.245), (top + 0.55, 0.25), (top + 0.62, 0.22), (top + 0.66, 1e-3)], 1.0, 0.95), dark)
            put(lathe('brim', [(top - 0.03, 1e-3), (top - 0.03, 0.42), (top + 0.03, 0.42), (top + 0.03, 1e-3)], 1.0, 0.95), dark, nm='brim')
            put(lathe('band', [(top + 0.06, 0.2515), (top + 0.16, 0.2515)], 1.0, 0.95), mat('band', band, 0.2), 0.0, 'band')
        elif h == 'peak':
            put(shift(ellipsoid('cap', 0.46, 0.43, 0.30, 12, 32), 0, 0, top - 0.02), mat('cap', hcol, 0.15), nm='dome')
            put(shift(ellipsoid('visor', 0.34, 0.30, 0.025, 8, 24), 0, -0.42, top - 0.06), mat('visor', lin('#141216'), 0.05), nm='visor', dy=0)
            put(lathe('capband', [(top - 0.09, 0.455), (top - 0.01, 0.455)], 1.0, 0.95), mat('capband', lin('#1a2540'), 0.2), 0.0, 'capband')
            put(shift(ellipsoid('badge', 0.045, 0.012, 0.04, 6, 14), 0, -0.43, top - 0.05), mat('badge', lin('#e2b84a'), 0.5), 0.0, 'badge', 0)
        elif h == 'bowler':
            m = mat('bowler', lin('#25232b'), 0.15)
            put(shift(ellipsoid('bdome', 0.36, 0.34, 0.34, 12, 28), 0, 0, top + 0.02), m, nm='bdome')
            put(lathe('bbrim', [(top - 0.02, 1e-3), (top - 0.02, 0.52), (top + 0.02, 0.5), (top + 0.02, 1e-3)], 1.0, 0.95), m, nm='bbrim')
        elif h == 'knit':
            m = mat('knit', hcol, 0.2)
            put(shift(ellipsoid('kdome', 0.47, 0.44, 0.40, 12, 32), 0, 0, top - 0.02), m, nm='kdome')
            put(lathe('kcuff', [(top - 0.07, 0.5), (top + 0.07, 0.5)], 1.0, 0.95), mat('kcuff', tuple(c * 0.85 for c in hcol), 0.2), nm='kcuff')
            put(shift(ellipsoid('pom', 0.08, 0.08, 0.08, 8, 16), 0, 0, top + 0.42), mat('pom', tuple(min(1, c * 1.3) for c in hcol), 0.2), nm='pom')
        elif h == 'straw':
            m = mat('straw', hcol, 0.2)
            put(lathe('sbrim', [(top - 0.04, 1e-3), (top - 0.04, 0.68), (top + 0.0, 0.66), (top + 0.0, 1e-3)], 1.0, 0.95), m, nm='sbrim')
            put(shift(ellipsoid('scrown', 0.33, 0.31, 0.28, 10, 28), 0, 0, top), m, nm='scrown')
            put(lathe('sband', [(top + 0.02, 0.335), (top + 0.1, 0.335)], 1.0, 0.95), mat('sband', lin(L.get('band', '#7a2a1a')), 0.2), 0.0, 'sband')
        elif h == 'cap':
            m = mat('news', hcol, 0.15)
            put(shift(ellipsoid('ndome', 0.46, 0.43, 0.30, 12, 32), 0, 0, top - 0.04), m, nm='ndome')
            put(shift(ellipsoid('nvis', 0.3, 0.26, 0.025, 8, 24), 0, -0.38, top - 0.08), mat('nvis', tuple(c * 0.7 for c in hcol), 0.1), nm='nvis', dy=0)

    # ---- hair
    def build_hair(self):
        L, S = self.L, self.S; kind = L['hair']; hc = self.hz; col = self.hair_c; m = mat('hair', col, 0.18)
        if L.get('hat') in ('top',): return
        if kind in ('short', 'slick'):   # a cap that covers the crown and the back, with a hairline across the forehead
            line = lambda th: 0.62 - 0.55 * min(1.0, abs(th) / 2.0) + 0.1 * math.cos(th * 3)
            me = shell_mesh('hair', S['RX'] * 1.06, S['RZ'] * 1.06, S['RY'] * 1.06, hc, -math.pi, math.pi, line, math.pi / 2, 56, 14); self.add(me, m, 'head', S['OL'] * 0.8, 'hair')
        elif kind == 'bun':
            me = shell_mesh('hair', S['RX'] * 1.06, S['RZ'] * 1.06, S['RY'] * 1.06, hc, -math.pi, math.pi, lambda th: 0.7 - 0.5 * min(1.0, abs(th) / 2.0), math.pi / 2, 56, 14); self.add(me, m, 'head', S['OL'] * 0.8, 'hair')
            b = shift(ellipsoid('bun', 0.16, 0.14, 0.13, 8, 20), 0, 0.18, hc + S['RY'] * 0.85); self.add(b, m, 'head', S['OL'] * 0.8, 'bun')
        elif kind == 'curly':
            rng = np.random.RandomState(7); V = []; F = []; base = 0; seg = 10
            def sph(cx, cy, cz, r):
                nonlocal base
                m0 = ellipsoid('c', r, r, r, 6, seg);
                for v in m0.vertices: V.append((v.co.x + cx, v.co.y + cy, v.co.z + cz))
                for p in m0.polygons: F.append(tuple(i + base for i in p.vertices))
                base += len(m0.vertices); bpy.data.meshes.remove(m0)
            for k in range(46):
                th = rng.uniform(0, 2 * math.pi); ph = rng.uniform(0.15, 1.0)   # ph: 0 equator..1 pole, but only the top and back
                x = S['RX'] * 0.98 * math.cos(ph * math.pi / 2) * math.cos(th); y = S['RZ'] * 0.98 * math.cos(ph * math.pi / 2) * math.sin(th); z = S['RY'] * 0.98 * math.sin(ph * math.pi / 2)
                if y < -0.1 and z < S['RY'] * 0.55: continue    # keep the face clear
                sph(x, y * 1.0 + 0.04, hc + z, 0.11)
            me = mesh_from('curls', V, F); self.add(me, m, 'head', S['OL'] * 0.7, 'curls')

    # ---- clothes, as real small meshes
    def build_garment(self):
        L, S = self.L, self.S; g = L.get('garment'); bc = self.body_c; top, hip = self.top, self.hip; dk = tuple(c * 0.45 for c in bc)
        fy = lambda z: -(self.body_r(z) * 0.64 + 0.004)          # y of the front surface of the body at height z
        def bump(x, z, rx, rz, ry=0.012, material=None, nm='b'):
            me = ellipsoid(nm, rx, ry, rz, 6, 14); [setattr(v, 'co', v.co + Vector((x, fy(z) - 0.004, z))) for v in me.vertices]; self.add(me, material or mat(nm, dk, 0.1), 'spine', 0.0, nm); return me
        if g in ('coat', 'shirt'):
            col = lin(L.get('collar', '#f4f0e6')) if g == 'shirt' else tuple(c * 0.8 for c in bc)
            for sd in (-1, 1):   # collar points
                me = mesh_from('collar', [(sd * 0.01, fy(top - 0.02), top - 0.02), (sd * 0.15, fy(top) - 0.01, top + 0.0), (sd * 0.1, fy(top - 0.12) - 0.01, top - 0.12)], [(0, 2, 1)] if sd > 0 else [(0, 1, 2)], False)
                self.add(me, mat('collar', col, 0.2), 'spine', 0.0, 'collar')
            for k in range(3 if g == 'coat' else 4): bump(0.0, hip + 0.38 - k * 0.14 if g == 'coat' else hip + 0.5 - k * 0.12, 0.022, 0.022, material=mat('button', lin('#e2c25a' if g == 'coat' else '#f4f0e6'), 0.4))
            if g == 'coat':
                for sd in (-1, 1):
                    me = mesh_from('pocket', [(sd * 0.09, fy(hip + 0.14), hip + 0.14), (sd * 0.25, fy(hip + 0.14), hip + 0.14), (sd * 0.24, fy(hip + 0.08), hip + 0.08), (sd * 0.1, fy(hip + 0.08), hip + 0.08)], [(0, 1, 2, 3)] if sd > 0 else [(1, 0, 3, 2)], False)
                    me2 = ellipsoid('pk', 0.075, 0.01, 0.028, 6, 14); [setattr(v, 'co', v.co + Vector((sd * 0.17, fy(hip + 0.11) - 0.006, hip + 0.11))) for v in me2.vertices]; self.add(me2, mat('pocket', tuple(c * 0.78 for c in bc), 0.2), 'spine', S['OL'] * 0.4, 'pocket')
        if L.get('tie'):
            tm = mesh_from('tie', [(-0.035, fy(top - 0.08) - 0.012, top - 0.07), (0.035, fy(top - 0.08) - 0.012, top - 0.07), (0.06, fy(top - 0.34) - 0.012, top - 0.34), (0, fy(top - 0.42) - 0.012, top - 0.42), (-0.06, fy(top - 0.34) - 0.012, top - 0.34)], [(0, 4, 3, 2, 1)], False)
            self.add(tm, mat('tie', lin(L['tie']), 0.3), 'spine', S['OL'] * 0.5, 'tie')
        if L.get('scarf'):
            sc = tube_mesh('scarf', [Vector((-self.body_r(top - 0.06) * 0.95, -0.02, top - 0.05)), Vector((0, -self.body_r(top - 0.06) * 0.6 - 0.04, top - 0.07)), Vector((self.body_r(top - 0.06) * 0.95, -0.02, top - 0.05))], 0.055, 10)[0]
            self.add(sc, mat('scarf', lin(L['scarf']), 0.3), 'spine', S['OL'] * 0.6, 'scarf')
        if L.get('nametag'):
            tx = bpy.data.curves.new('tag', 'FONT'); tx.body = L['nametag']; tx.size = 0.05; tx.align_x = 'CENTER'; tx.extrude = 0.002
            plate = ellipsoid('plate', 0.1, 0.008, 0.04, 6, 14); [setattr(v, 'co', v.co + Vector((-0.15, fy(top - 0.26) - 0.004, top - 0.26))) for v in plate.vertices]
            self.add(plate, mat('plate', lin('#f2ead6'), 0.5), 'spine', 0.0, 'plate')
            to = bpy.data.objects.new(self.name + '_tagtext', tx); bpy.context.scene.collection.objects.link(to); to.parent = self.arm
            to.rotation_euler = (math.pi / 2, 0, 0); to.location = (-0.15, fy(top - 0.26) - 0.016, top - 0.272); tx.materials.append(mat('tagink', lin('#2a2018'), 0.0)); self.tagtext = to

    def build_extras(self):
        L, S = self.L, self.S; hc = self.hz
        if L.get('beard'):   # a short beard along the jaw: a patch from ear to ear below the mouth line
            me = shell_mesh('beard', S['RX'] * 1.045, S['RZ'] * 1.045, S['RY'] * 1.045, hc, -1.75, 1.75, -math.pi / 2 + 0.05, lambda th: -0.38 + 0.0 * th, 40, 12) if False else \
                 shell_mesh('beard', S['RX'] * 1.045, S['RZ'] * 1.045, S['RY'] * 1.045, hc, -1.8, 1.8, -math.pi / 2 + 0.05, -0.30, 40, 12)
            self.add(me, mat('beard', lin(L['beard']), 0.2), 'head', S['OL'] * 0.7, 'beard')
        if L.get('stache'):   # a showman's moustache: wide, thick, with upturned curled tips
            sm = mat('stache', lin(L.get('hairColor', '#1a1a1a')), 0.1)
            for sd in (-1, 1):
                pts = [self.surf(sd * 0.01, -0.092, 0.02), self.surf(sd * 0.09, -0.108, 0.026), self.surf(sd * 0.2, -0.085, 0.026), self.surf(sd * 0.26, -0.04, 0.022), self.surf(sd * 0.235, -0.02, 0.02)]
                tm, _ = tube_mesh('st', pts, 0.028, 8, taper=lambda t: 1.0 - 0.45 * t); self.add(tm, sm, 'head', S['OL'] * 0.3, 'stache')
        if L.get('blush'):
            for sd in (-1, 1): bl = shift(ellipsoid('bl', 0.06, 0.006, 0.035, 6, 14), *self.surf(sd * 0.26, -0.06, 0.0)); self.add(bl, mat_emit('blush', (0.9, 0.45, 0.45), 0.6), 'head', 0.0, 'blush')
        if L.get('glasses'):
            gm = mat('glasses', lin(L['glasses']), 0.0)
            for sd in (-1, 1):
                p = self.surf(sd * 0.145, 0.05, 0.02); ring, _ = tube_mesh('ring', [p + Vector((0.085 * math.cos(a), -0.0, 0.085 * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 18)], 0.008, 6); self.add(ring, gm, 'head', 0.0, 'glass')
            br, _ = tube_mesh('bridge', [self.surf(-0.06, 0.06, 0.02), self.surf(0, 0.07, 0.03), self.surf(0.06, 0.06, 0.02)], 0.008, 6); self.add(br, gm, 'head', 0.0, 'bridge')
        if L.get('headset'):
            hm = mat('headset', lin('#2a2a30'), 0.1); band, _ = tube_mesh('band', [Vector((0.5 * math.cos(a), 0.0, hc + 0.46 * math.sin(a))) for a in np.linspace(math.radians(10), math.radians(170), 22)], 0.02, 8); self.add(band, hm, 'head', S['OL'] * 0.5, 'hband')
            for sd in (-1, 1): cup = ellipsoid('cup', 0.075, 0.06, 0.11, 8, 16); [setattr(v, 'co', v.co + Vector((sd * 0.52, 0.0, hc - 0.02))) for v in cup.vertices]; self.add(cup, hm, 'head', S['OL'] * 0.5, 'cup')
            mic, _ = tube_mesh('mic', [Vector((-0.5, 0, hc - 0.05)), Vector((-0.45, -0.3, hc - 0.2)), Vector((-0.12, -0.5, hc - 0.26))], 0.012, 6); self.add(mic, hm, 'head', 0.0, 'mic')

    # ---- face: flat marks on the surface of the head
    def build_face(self):
        S = self.S; self.face_objs = {}
        ink = mat_emit('ink', lin('#16110f')[:3], 1.0); self.ink = ink
        self.eyes = []
        for sd in (-1, 1):
            e = ellipsoid('eye', 0.034, 0.012, 0.048, 8, 16); o = self.add(e, ink, 'head', 0.0, 'eye'); self.eyes.append(o)
        self.mouth = None

    def set_face(self, face='neutral', mouth=0.0, dir=0.0):
        if mouth > 0.05 and face in ('neutral', 'smile', 'smug', 'determined', 'lidded', 'frown', 'worried', 'angry'): face = {'worried': 'worried', 'angry': 'angry'}.get(face, 'happy')   # a speaking mouth opens
        """Rebuild the eyes, brows and mouth for an expression; the marks sit on the head surface."""
        S = self.S; hz = self.hz
        for o in self.parts[:]:
            if any(o.name.startswith(self.name + '_' + k) for k in ('mouth', 'drop', 'teeth', 'brow')):
                self.parts.remove(o); bpy.data.objects.remove(o, do_unlink=True)
        ink = self.ink; st = {'neutral': dict(eye='o', brow=0.0, mouth='line'), 'smile': dict(eye='o', brow=0.0, mouth='smile'), 'happy': dict(eye='arc', brow=-0.05, mouth='open'),
                              'laugh': dict(eye='arc', brow=-0.1, mouth='open'), 'smug': dict(eye='lid', brow=0.12, mouth='smug'), 'determined': dict(eye='o', brow=0.25, mouth='line'),
                              'worried': dict(eye='o', brow=-0.45, mouth='frown', drop=1), 'angry': dict(eye='o', brow=0.45, mouth='frown'), 'shock': dict(eye='ring', brow=-0.3, mouth='open', drop=1),
                              'grit': dict(eye='o', brow=0.2, mouth='grit'), 'lidded': dict(eye='lid', brow=0.05, mouth='line'), 'frown': dict(eye='o', brow=0.0, mouth='frown')}[face]
        ex, ez = 0.145, 0.05
        for o in self.eyes: o.hide_render = st['eye'] == 'arc'
        for sd, o in zip((-1, 1), self.eyes):   # eye position and shape
            kind = st['eye']; p = self.surf(sd * ex, ez, 0.0); o.location = (0, 0, 0)
            me = o.data
            for v in me.vertices: v.co = v.co  # keep
            sx, sz = {'o': (1, 1), 'lid': (1.35, 0.7), 'arc': (1.6, 0.18), 'ring': (1.7, 1.5)}[kind]
            o.scale = (sx, 1, sz); o.location = p + Vector((0, 0.003, 0)); o.rotation_euler = (0, 0, 0)
        if st['eye'] == 'arc':   # closed, smiling eyes: two arcs
            for sd in (-1, 1):
                pts = [self.surf(sd * ex + (k - 3) * 0.02, ez + 0.035 * (1 - ((k - 3) / 3) ** 2) - 0.012, 0.004) for k in range(7)]
                m_, _ = tube_mesh('eyearc', pts, 0.014, 6); self.add(m_, ink, 'head', 0.0, 'brow_arc')
        for sd in (-1, 1):
            bz = ez + 0.11 + (0.04 if face == 'shock' else 0); a = st['brow']
            pts = [self.surf(sd * ex - sd * 0.085, bz - a * 0.07, 0.004), self.surf(sd * ex, bz + 0.012, 0.004), self.surf(sd * ex + sd * 0.085, bz + a * 0.05, 0.004)]
            me, _ = tube_mesh('brow', pts, 0.02, 6); self.add(me, mat_emit('brow', lin(self.L.get('brows', '#16110f'))[:3], 1.0), 'head', 0.0, 'brow')
        my = -0.17; mk = st['mouth']; mo = 0.04 if self.L.get('beard') else 0.0   # the mouth sits in front of a beard
        def tube_at(pts, r, nm, material=ink):
            m, _ = tube_mesh(nm, pts, r, 6); o = self.add(m, material, 'head', 0.0, nm); return o
        if mk == 'line': tube_at([self.surf(x, my, 0.003 + mo) for x in (-0.05, 0, 0.05)], 0.0125, 'mouth')
        elif mk == 'smile': tube_at([self.surf(x, my + 0.03 * (1 - (x / 0.075) ** 2) * -1 + 0.03, 0.003 + mo) for x in np.linspace(-0.075, 0.075, 7)], 0.0125, 'mouth')
        elif mk == 'smug': tube_at([self.surf(x, my + 0.004 + 0.03 * (x + 0.075) / 0.15 * 0.4 - 0.025 * (1 - (x / 0.075) ** 2), 0.003 + mo) for x in np.linspace(-0.075, 0.08, 7)], 0.0125, 'mouth')
        elif mk == 'frown': tube_at([self.surf(x, my - 0.02 + 0.045 * (1 - (x / 0.065) ** 2), 0.003 + mo) for x in np.linspace(-0.065, 0.065, 7)], 0.0125, 'mouth')
        elif mk == 'open':
            w = 0.12; pts = [self.surf(w * math.cos(a), my + 0.0 + 0.1 * math.sin(a) * -1, 0.004) for a in np.linspace(math.pi, 2 * math.pi, 14)]   # lower lip arc
            pts = [self.surf(w * math.cos(a), my + 0.03 + 0.09 * math.sin(a), 0.004 + mo) for a in np.linspace(0, 2 * math.pi, 22)]
            m, _ = tube_mesh('mouth', pts, 0.012, 6); o = self.add(m, ink, 'head', 0.0, 'mouth')
            disc = ellipsoid('inside', w * 0.96, 0.006, 0.075, 8, 20); [setattr(v, 'co', v.co + self.surf(0, my + 0.0, mo) + Vector((0, 0.001, 0.0))) for v in disc.vertices]; self.add(disc, mat_emit('inside', lin('#4a1512')[:3], 1.0), 'head', 0.0, 'mouth_in')
        elif mk == 'grit':
            bar = ellipsoid('teeth', 0.11, 0.008, 0.05, 6, 16); [setattr(v, 'co', v.co + self.surf(0, my, mo)) for v in bar.vertices]; self.add(bar, mat_emit('teeth', (0.95, 0.95, 0.95), 1.0), 'head', 0.0, 'teeth')
            tube_at([self.surf(x, my, 0.012) for x in (-0.11, 0.11)], 0.007, 'mouth')
        if st.get('drop'):
            d = ellipsoid('drop', 0.03, 0.01, 0.05, 6, 12); [setattr(v, 'co', v.co + self.surf(0.34, 0.2, 0.0)) for v in d.vertices]; self.add(d, mat_emit('drop', lin('#a8dcff')[:3], 1.0), 'head', 0.0, 'drop')

    # ---- pose: the same schema as the 2D rig (arms a/e, legs a/k, lean, tilt, dir, dirY, bob, sit, squash)
    def set_pose(self, P):
        """Bones point up (+z), so a bone's own y axis is the world z axis and its z axis is the world -y axis: a swing in the screen plane
        (about the world y axis by w) is a rotation about the bone's z axis by -w."""
        pb = self.arm.pose.bones
        for pbn in pb: pbn.rotation_euler = (0, 0, 0); pbn.location = (0, 0, 0)
        pb['root'].rotation_euler = (0, P.get('dir', 0) * 0.22, 0)                  # turn the whole body about the vertical (dir > 0: toward screen right)
        pb['hips'].location = (0, P.get('bob', 0), 0)
        pb['spine'].rotation_euler = (0, 0, P.get('lean', 0))
        pb['head'].rotation_euler = (-P.get('dirY', 0) * 0.15, P.get('dir', 0) * 0.1, P.get('tilt', 0))
        for i, s in enumerate(('L', 'R')):
            sd = -1 if s == 'L' else 1; a = P['arms'][i]; l = P['legs'][i]
            pb['upper.' + s].rotation_euler = (0, 0, -sd * a['a'])
            pb['fore.' + s].rotation_euler = (0, 0, -sd * a['e'])
            pb['thigh.' + s].rotation_euler = (0, 0, -sd * l['a'])
            pb['shin.' + s].rotation_euler = (0, 0, sd * l['k'])
        bpy.context.view_layer.update()

    def hold(self, kind, side):
        """A small prop in a hand (skinned to the forearm, so it follows the arm)."""
        h = getattr(self, 'hand_' + side); sizes = {'radio': (0.14, 0.07, 0.24, '#3a3a34', 0.05, 0.05), 'lantern': (0.15, 0.1, 0.24, '#ffe6a0', 3.0, -0.2), 'mic': (0.1, 0.08, 0.16, '#2c2c30', 0.05, 0.04),
                                                    'key': (0.14, 0.02, 0.03, '#c9a23a', 0.3, 0.0), 'paper': (0.24, 0.01, 0.32, '#f6f0e0', 0.4, 0.06), 'wand': (0.04, 0.04, 0.5, '#141214', 0.0, 0.2), 'crowbar': (0.05, 0.05, 0.6, '#b23a2a', 0.1, 0.2)}
        w, d, ht, col, em, dz = sizes.get(kind, (0.1, 0.1, 0.1, '#888888', 0.1, 0))
        V = [(sx * w / 2, sy * d / 2, sz * ht / 2) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]; F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        me = shift(mesh_from('prop', V, F, False), h.x, h.y, h.z + dz); self.add(me, mat('prop_' + kind, lin(col), em), 'fore.' + side, 0.0, 'prop')

    def place(self, x, y, yaw=0.0):
        self.arm.location = (x, y, 0); self.arm.rotation_euler = (0, 0, yaw)
        if getattr(self, 'tagtext', None): pass
