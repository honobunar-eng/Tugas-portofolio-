"""The cast: the knight, the stone warriors, the armoured king, the old man beneath. Rigid parts on a humanoid rig."""
import bpy, math
from kit import box, cyl, ball, rig, attach, metal, stone, cloth, plain, emit, crystal, coll as mkcoll

M = {}
def mats():
    if M: return M
    M.update(steel=metal('steel', '#b9bec6', (0.18, 0.42)), dsteel=metal('dark_steel', '#4a4e56', (0.3, 0.55)), gold=metal('gold', '#d9a441', (0.2, 0.35), 0.1),
             iron=metal('black_iron', '#2a2b30', (0.35, 0.6)), tabard=cloth('tabard', '#1f4f9a'), cape=cloth('cape', '#9a1f2a'), leather=plain('leather', '#4a2f1e', 0.6),
             visor=plain('visor_dark', '#050507', 0.3), plume=cloth('plume', '#c8262e', 0.6), stone=stone('stone_warrior', '#8b8a84', '#5d6b45'),
             eyes=emit('stone_eyes', '#ff8a2a', 18), kcape=cloth('king_cape', '#3d1a52'), crystal=crystal('crystal'), skin=plain('old_skin', '#e2b59a', 0.55, sss=0.15),
             beard=cloth('beard', '#ece8e0', 0.9), robe=cloth('robe', '#6b5a48'), black=plain('eye_black', '#0a0a0a', 0.2), blade=metal('blade', '#dfe4ea', (0.08, 0.2), 0.05))
    return M

def sword(c, arm, bone, scale=1.0, mat=None, length=0.95):
    m = mats(); hand = arm.pose.bones[bone]; bpy.context.view_layer.update()
    p = arm.matrix_world @ hand.tail if False else arm.matrix_world @ hand.bone.tail_local
    x, y, z = p; s = scale
    parts = [cyl('grip', 0.018 * s, 0.17 * s, (x, y, z), m['leather'], seg=12),
             box('guard', (0.2 * s, 0.035 * s, 0.03 * s), (x, y, z + 0.09 * s), m['gold'], bevel=0.008),
             box('blade', (0.055 * s, 0.012 * s, length * s), (x, y, z + (0.1 + length / 2) * s), mat or m['blade'], bevel=0.004),
             ball('pommel', 0.03 * s, (x, y, z - 0.1 * s), m['gold'])]
    for o in parts:
        for cc in list(o.users_collection): cc.objects.unlink(o)
        c.objects.link(o); attach(o, arm, bone)
    return parts

def _limbs(c, arm, m_upper, m_fore, m_hand, m_thigh, m_shin, m_foot, r=1.0, blocky=False):
    mk = (lambda n, rad, h, loc, mat: box(n, (rad * 2, rad * 2, h), loc, mat, bevel=0.025, coll=c)) if blocky else (lambda n, rad, h, loc, mat: cyl(n, rad, h, loc, mat, seg=24, bevel=0.01, coll=c))
    out = []
    for s, sx in (('L', 1), ('R', -1)):
        out += [(mk('upper_arm.' + s, 0.058 * r, 0.3, (0.235 * sx, 0, 1.32), m_upper), 'upper_arm.' + s),
                (mk('forearm.' + s, 0.062 * r, 0.27, (0.26 * sx, -0.005, 1.05), m_fore), 'forearm.' + s),
                (box('hand.' + s, (0.085 * r, 0.09 * r, 0.11), (0.275 * sx, -0.025, 0.86), m_hand, bevel=0.025, coll=c), 'hand.' + s),
                (mk('thigh.' + s, 0.078 * r, 0.45, (0.115 * sx, -0.005, 0.755), m_thigh), 'thigh.' + s),
                (mk('shin.' + s, 0.068 * r, 0.44, (0.12 * sx, 0.005, 0.315), m_shin), 'shin.' + s),
                (box('foot.' + s, (0.11 * r, 0.26, 0.08), (0.12 * sx, -0.05, 0.05), m_foot, bevel=0.025, coll=c), 'foot.' + s)]
    for o, b in out: attach(o, arm, b)

def knight(name='knight', loc=(0, 0, 0)):
    m = mats(); c = mkcoll(name); arm = rig(name + '_rig', c)
    parts = [(ball('helmet', 0.145, (0, 0, 1.73), m['steel'], (1, 1.08, 1.18)), 'head'),
             (box('visor', (0.2, 0.03, 0.022), (0, -0.152, 1.75), m['visor'], bevel=0.006), 'head'),
             (box('crest', (0.02, 0.26, 0.09), (0, 0.02, 1.9), m['plume'], bevel=0.02), 'head'),
             (cyl('gorget', 0.085, 0.12, (0, 0, 1.56), m['dsteel']), 'neck'),
             (box('breastplate', (0.42, 0.27, 0.3), (0, 0, 1.38), m['steel'], bevel=0.08), 'chest'),
             (box('tabard_top', (0.3, 0.02, 0.22), (0, -0.14, 1.36), m['tabard'], bevel=0.01), 'chest'),
             (box('emblem', (0.08, 0.01, 0.1), (0, -0.152, 1.38), m['gold'], bevel=0.01), 'chest'),
             (box('belly', (0.36, 0.23, 0.2), (0, 0, 1.17), m['dsteel'], bevel=0.05), 'spine'),
             (box('belt', (0.38, 0.25, 0.06), (0, 0, 1.06), m['leather'], bevel=0.02), 'hips'),
             (box('tabard_skirt', (0.32, 0.03, 0.42), (0, -0.13, 0.86), m['tabard'], bevel=0.01), 'hips'),
             (box('cape', (0.52, 0.025, 1.05), (0, 0.16, 1.0), m['cape'], bevel=0.01), 'chest'),
             (ball('pauldron.L', 0.125, (0.25, 0, 1.47), m['steel'], (1.1, 1, 0.75)), 'chest'),
             (ball('pauldron.R', 0.125, (-0.25, 0, 1.47), m['steel'], (1.1, 1, 0.75)), 'chest')]
    for o, b in parts:
        for cc in list(o.users_collection): cc.objects.unlink(o)
        c.objects.link(o); attach(o, arm, b)
    cape = bpy.data.objects['cape']; d = cape.modifiers.new('fold', 'SIMPLE_DEFORM'); d.deform_method = 'BEND'; d.angle = math.radians(-25); d.deform_axis = 'X'
    _limbs(c, arm, m['steel'], m['steel'], m['dsteel'], m['dsteel'], m['steel'], m['dsteel'])
    sword(c, arm, 'hand.R')
    arm.location = loc; return arm, c

def warrior(name, loc=(0, 0, 0), scale=1.1):
    m = mats(); c = mkcoll(name); arm = rig(name + '_rig', c)
    parts = [(box(name + '_head', (0.24, 0.24, 0.27), (0, 0, 1.73), m['stone'], bevel=0.035), 'head'),
             (box(name + '_eyes', (0.17, 0.02, 0.03), (0, -0.125, 1.76), m['eyes'], bevel=0.005), 'head'),
             (box(name + '_chest', (0.48, 0.3, 0.36), (0, 0, 1.36), m['stone'], bevel=0.05), 'chest'),
             (box(name + '_belly', (0.38, 0.26, 0.22), (0, 0, 1.13), m['stone'], bevel=0.04), 'spine'),
             (box(name + '_hips', (0.4, 0.27, 0.16), (0, 0, 1.0), m['stone'], bevel=0.04), 'hips'),
             (box(name + '_crack', (0.02, 0.01, 0.2), (0.06, -0.152, 1.38), m['eyes'], rot=(0, 0.3, 0), bevel=0.002), 'chest')]
    for o, b in parts:
        for cc in list(o.users_collection): cc.objects.unlink(o)
        c.objects.link(o); attach(o, arm, b)
    _limbs(c, arm, m['stone'], m['stone'], m['stone'], m['stone'], m['stone'], m['stone'], r=1.25, blocky=True)
    sword(c, arm, 'hand.R', 1.15, m['stone'], 0.8)
    arm.location = loc; arm.scale = (scale,) * 3; return arm, c

def king(name='king', loc=(0, 0, 0), scale=1.9):
    m = mats(); c = mkcoll(name); arm = rig(name + '_rig', c)
    parts = [(ball('k_helm', 0.15, (0, 0, 1.73), m['iron'], (1, 1.05, 1.2)), 'head'),
             (box('k_visor', (0.21, 0.03, 0.02), (0, -0.155, 1.75), m['eyes'], bevel=0.005), 'head'),
             (box('k_chest', (0.5, 0.32, 0.34), (0, 0, 1.38), m['iron'], bevel=0.08), 'chest'),
             (box('k_trim', (0.52, 0.02, 0.05), (0, -0.16, 1.5), m['gold'], bevel=0.01), 'chest'),
             (box('k_belly', (0.4, 0.26, 0.22), (0, 0, 1.17), m['iron'], bevel=0.05), 'spine'),
             (box('k_belt', (0.42, 0.28, 0.07), (0, 0, 1.06), m['gold'], bevel=0.02), 'hips'),
             (box('k_cape', (0.62, 0.03, 1.3), (0, 0.18, 0.95), m['kcape'], bevel=0.01), 'chest'),
             (ball('k_pauldron.L', 0.16, (0.28, 0, 1.48), m['iron'], (1.15, 1, 0.8)), 'chest'),
             (ball('k_pauldron.R', 0.16, (-0.28, 0, 1.48), m['iron'], (1.15, 1, 0.8)), 'chest')]
    for i in range(5):   # the crown: gold spikes round the helm
        a = (i - 2) * 0.32; parts.append((cyl(f'k_spike{i}', 0.03, 0.14, (math.sin(a) * 0.12, -math.cos(a) * 0.12, 1.9), m['gold'], r2=0.0, seg=12), 'head'))
    for o, b in parts:
        for cc in list(o.users_collection): cc.objects.unlink(o)
        c.objects.link(o); attach(o, arm, b)
    _limbs(c, arm, m['iron'], m['iron'], m['iron'], m['iron'], m['iron'], m['iron'], r=1.15)
    sword(c, arm, 'hand.R', 1.2, None, 1.1)
    gem = ball('crystal', 0.075, (0.28, -0.09, 0.8), m['crystal'], (1, 1, 1.5), ico=True); [cc.objects.unlink(gem) for cc in list(gem.users_collection)]; c.objects.link(gem); attach(gem, arm, 'hand.L')
    arm.location = loc; arm.scale = (scale,) * 3; return arm, c

def oldman(name='oldman', loc=(0, 0, 0)):
    m = mats(); c = mkcoll(name); arm = rig(name + '_rig', c)
    parts = [(ball('o_head', 0.13, (0, 0, 1.72), m['skin'], (1, 1.05, 1.12)), 'head'),
             (ball('o_beard', 0.12, (0, -0.07, 1.6), m['beard'], (1.05, 0.8, 1.6)), 'head'),
             (ball('o_brow.L', 0.04, (0.05, -0.12, 1.79), m['beard'], (1.5, 0.6, 0.5)), 'head'), (ball('o_brow.R', 0.04, (-0.05, -0.12, 1.79), m['beard'], (1.5, 0.6, 0.5)), 'head'),
             (ball('o_eye.L', 0.018, (0.048, -0.125, 1.755), m['black']), 'head'), (ball('o_eye.R', 0.018, (-0.048, -0.125, 1.755), m['black']), 'head'),
             (ball('o_nose', 0.03, (0, -0.14, 1.71), m['skin'], (0.9, 1, 1.2)), 'head'),
             (cyl('o_robe_top', 0.2, 0.45, (0, 0, 1.3), m['robe'], r2=0.15), 'chest'),
             (cyl('o_robe', 0.33, 0.98, (0, 0, 0.55), m['robe'], r2=0.2), 'hips')]
    for o, b in parts:
        for cc in list(o.users_collection): cc.objects.unlink(o)
        c.objects.link(o); attach(o, arm, b)
    for s, sx in (('L', 1), ('R', -1)):
        for n, rad, h, z in (('upper_arm', 0.06, 0.3, 1.32), ('forearm', 0.055, 0.27, 1.05)):
            o = cyl(f'o_{n}.{s}', rad, h, (0.24 * sx, 0, z), m['robe'], seg=20, coll=c); attach(o, arm, f'{n}.{s}')
        o = ball(f'o_hand.{s}', 0.045, (0.275 * sx, -0.025, 0.86), m['skin'], coll=c); attach(o, arm, f'hand.{s}')
    arm.location = loc; return arm, c
