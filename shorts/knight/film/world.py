"""The world: the battlefield in tiles that can age one by one, trees, flowers, rocks, the ruined fortress, the candle, the bird, arrows."""
import bpy, math, random
from mathutils import Vector
from kit import box, cyl, ball, coll, living, stone, plain, emit, metal, cloth, hexc

R = random.Random(7)
W = {}

def _move(o, c):
    for cc in list(o.users_collection): cc.objects.unlink(o)
    c.objects.link(o); return o

def ground_tiles(c, n=8, size=7.0, origin=(0, 6)):
    """n x n tiles of displaced grass ground; each has obj['age'] so a patch can age on its own."""
    mat = living('grass_ground', '#4f8a2e', '#8a6a3a', '#7a7570', 0.85, 0.35)
    hair = living('grass_blades', '#5fa035', '#a07a3a', '#8a857c', 0.6, 0.0)
    tiles = []
    for i in range(n):
        for j in range(n):
            x = origin[0] + (i - (n - 1) / 2) * size; y = origin[1] + (j - (n - 1) / 2) * size
            bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=24, size=size, location=(x, y, 0)); o = bpy.context.object; o.name = f'tile_{i}_{j}'
            tex = W.get('disp') or bpy.data.textures.new('ground_disp', 'CLOUDS'); tex.noise_scale = 3.0; W['disp'] = tex
            d = o.modifiers.new('disp', 'DISPLACE'); d.texture = tex; d.strength = 0.35; d.texture_coords = 'GLOBAL'
            o.data.materials.append(mat); o.data.materials.append(hair)
            for p in o.data.polygons: p.use_smooth = True
            o['age'] = 0.0
            ps = o.modifiers.new('grass', 'PARTICLE_SYSTEM').particle_system.settings
            ps.type = 'HAIR'; ps.count = 900; ps.hair_length = 0.22; ps.child_type = 'INTERPOLATED'; ps.child_percent = 12; ps.rendered_child_count = 12
            ps.material_slot = 'grass_blades'; ps.root_radius = 0.012; ps.tip_radius = 0.0; ps.use_advanced_hair = True; ps.brownian_factor = 0.02
            ps.clump_factor = 0.2; ps.roughness_2 = 0.05; ps.length_random = 0.6
            _move(o, c); tiles.append(o)
    W['tiles'] = tiles; return tiles

def hills(c):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=80, y_subdivisions=80, size=400, location=(0, 120, -0.4)); o = bpy.context.object; o.name = 'hills'
    t = bpy.data.textures.new('hills_disp', 'CLOUDS'); t.noise_scale = 40
    d = o.modifiers.new('disp', 'DISPLACE'); d.texture = t; d.strength = 14; d.texture_coords = 'GLOBAL'
    o.data.materials.append(living('far_grass', '#5d8a3a', '#8a6a3a')); o['age'] = 0.0
    for p in o.data.polygons: p.use_smooth = True
    return _move(o, c)

def tree(c, name, loc, h=6.0):
    bark = W.get('bark') or living('bark', '#6b4a2e', '#5a4636', '#8a857c', 0.9, 0.5); W['bark'] = bark
    leaf = W.get('leaf') or living('leaves', '#3f7f2a', '#b07a2a', '#8a857c', 0.7, 0.3); W['leaf'] = leaf
    parts = [cyl(name + '_trunk', 0.28 * h / 6, h * 0.55, (loc[0], loc[1], h * 0.275), bark, r2=0.16 * h / 6, seg=16)]
    for k in range(3):
        a = R.uniform(0, 6.28); parts.append(cyl(name + f'_br{k}', 0.07, h * 0.3, (loc[0] + math.cos(a) * 0.5, loc[1] + math.sin(a) * 0.5, h * 0.6), bark, rot=(math.cos(a) * 0.6, math.sin(a) * 0.6, 0), r2=0.03, seg=10))
    for k in range(9):
        a = R.uniform(0, 6.28); rr = R.uniform(0.4, 1.4) * h / 6
        parts.append(ball(name + f'_crown{k}', R.uniform(0.9, 1.5) * h / 6, (loc[0] + math.cos(a) * rr, loc[1] + math.sin(a) * rr, h * R.uniform(0.68, 0.95)), leaf, ico=True))
    for o in parts:
        if '_crown' in o.name:
            t = W.get('leafdisp') or bpy.data.textures.new('leaf_disp', 'VORONOI'); W['leafdisp'] = t; t.noise_scale = 0.35
            d = o.modifiers.new('lumps', 'DISPLACE'); d.texture = t; d.strength = 0.25
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR') if False else None
    o['age'] = 0.0; _move(o, c); return o

def flowers(c, name, loc, n=14, r=1.2):
    cols = ['#e03b3b', '#f2c230', '#f5f2ea', '#9a5ad0', '#ff7a3a']
    stem = W.get('stem') or living('stem', '#4f9a35', '#8a6a3a'); W['stem'] = stem
    parts = []
    for k in range(n):
        x, y = loc[0] + R.uniform(-r, r), loc[1] + R.uniform(-r, r); hh = R.uniform(0.25, 0.45); col = cols[k % len(cols)]
        pm = W.get('petal' + col) or living('petal' + col, col, '#7a5a3a', '#7d7a74', 0.5, 0.0); W['petal' + col] = pm
        parts.append(cyl(f'{name}_s{k}', 0.008, hh, (x, y, hh / 2), stem, seg=6, bevel=0))
        for p in range(5):
            a = p * 1.2566; parts.append(ball(f'{name}_p{k}_{p}', 0.035, (x + math.cos(a) * 0.035, y + math.sin(a) * 0.035, hh), pm, (1, 1, 0.35), seg=10))
        parts.append(ball(f'{name}_c{k}', 0.022, (x, y, hh + 0.01), W.get('fcentre') or W.setdefault('fcentre', plain('flower_centre', '#f2a51a', 0.6)), seg=10))
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.context.scene.cursor.location = (loc[0], loc[1], 0); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    o['age'] = 0.0; _move(o, c); return o

def rock(c, name, loc, s=1.0):
    m = W.get('rock') or stone('rock', '#7d7a72', '#56683e'); W['rock'] = m
    o = ball(name, 0.6 * s, loc, m, (1.3, 1, 0.7), ico=True); t = W.get('rockdisp') or bpy.data.textures.new('rock_disp', 'VORONOI'); W['rockdisp'] = t; t.noise_scale = 0.5
    d = o.modifiers.new('disp', 'DISPLACE'); d.texture = t; d.strength = 0.3 * s; o.rotation_euler.z = R.uniform(0, 6.28); return _move(o, c)

def fortress(c, at=(0, 46, 0)):
    """A ruined keep on a rise: broken walls with crenellations, three towers, a stair, the top platform where the king stands."""
    m = W.get('fstone') or stone('fortress_stone', '#9a948a', '#5d6b45'); W['fstone'] = m
    x0, y0, z0 = at; parts = []
    parts.append(box('mound', (40, 26, 6), (x0, y0 + 4, z0 + 1.5), W.get('rock') or stone('rock', '#7d7a72', '#56683e'), bevel=2.0))
    for k, (dx, w_, h) in enumerate([(-11, 9, 9), (-1, 7, 6.5), (9, 10, 8)]):   # the front wall, broken in three runs
        parts.append(box(f'wall{k}', (w_, 1.6, h), (x0 + dx, y0 - 6, z0 + 4.5 + h / 2), m, bevel=0.15))
        for q in range(int(w_ / 1.2)):
            if R.random() < 0.75: parts.append(box(f'cren{k}_{q}', (0.7, 1.6, 0.8), (x0 + dx - w_ / 2 + 0.6 + q * 1.2, y0 - 6, z0 + 4.5 + h + 0.4), m, bevel=0.06))
    for k, (dx, dy, h) in enumerate([(-15, -5, 16), (15, -5, 13), (0, 6, 20)]):
        parts.append(cyl(f'tower{k}', 3.0, h, (x0 + dx, y0 + dy, z0 + 4.5 + h / 2), m, seg=40, bevel=0.1))
        for q in range(12):
            if R.random() < 0.7: a = q * 0.5236; parts.append(box(f'tcren{k}_{q}', (0.9, 0.7, 1.0), (x0 + dx + math.cos(a) * 2.8, y0 + dy + math.sin(a) * 2.8, z0 + 4.5 + h + 0.5), m, rot=(0, 0, a), bevel=0.06))
    # the keep's top platform (the climax): x0, y0+6 at height z0 + 4.5 + 20
    top = z0 + 24.5; parts.append(cyl('platform', 6.5, 0.8, (x0, y0 + 6, top + 0.4), m, seg=48, bevel=0.1))
    for q in range(7):
        a = q * 0.9 + 0.3; hh = R.uniform(1.2, 3.5); parts.append(box(f'pillar{q}', (0.8, 0.8, hh), (x0 + math.cos(a) * 5.8, y0 + 6 + math.sin(a) * 5.8, top + 0.8 + hh / 2), m, rot=(R.uniform(-0.1, 0.1), R.uniform(-0.1, 0.1), a), bevel=0.08))
    for o in parts: _move(o, c)
    W['top'] = (x0, y0 + 6, top + 0.8); return parts

def candle(c, loc):
    wax = plain('wax', '#efe3c8', 0.45, sss=0.4); ledge = W.get('fstone') or stone('fortress_stone', '#9a948a')
    parts = [box('altar', (0.9, 0.6, 1.0), (loc[0], loc[1], loc[2] + 0.5), ledge, bevel=0.05), cyl('candle', 0.06, 0.32, (loc[0], loc[1], loc[2] + 1.16), wax, seg=24)]
    fl = ball('flame', 0.03, (loc[0], loc[1], loc[2] + 1.37), emit('flame', '#ffb347', 30), (1, 1, 2.2)); parts.append(fl)
    bpy.ops.object.light_add(type='POINT', location=(loc[0], loc[1], loc[2] + 1.45)); L = bpy.context.object; L.name = 'candle_light'; L.data.energy = 25; L.data.color = (1.0, 0.7, 0.35); L.data.shadow_soft_size = 0.05
    for o in parts + [L]: _move(o, c)
    W['flame'] = fl; W['candle_light'] = L; return parts

def bird(c, name='bird', loc=(0, 0, 20)):
    feath = W.get('feather') or living('feather', '#3a3f4a', '#8a8070', '#9a958c', 0.7, 0.0); W['feather'] = feath
    root = bpy.data.objects.new(name, None); root.location = loc; c.objects.link(root)
    body = ball(name + '_body', 0.12, loc, feath, (0.7, 1.6, 0.7)); beak = cyl(name + '_beak', 0.02, 0.07, (loc[0], loc[1] - 0.21, loc[2]), plain('beak', '#f2a51a', 0.5), rot=(math.pi / 2, 0, 0), r2=0.0, seg=8)
    wl = box(name + '_wing.L', (0.32, 0.14, 0.012), (loc[0] + 0.18, loc[1], loc[2]), feath, bevel=0.005); wr = box(name + '_wing.R', (0.32, 0.14, 0.012), (loc[0] - 0.18, loc[1], loc[2]), feath, bevel=0.005)
    for o in (body, beak, wl, wr): _move(o, c); o.parent = root; o.matrix_parent_inverse = root.matrix_world.inverted()
    for o, sx in ((wl, 1), (wr, -1)):   # wings hinge at the body: origin at the shoulder
        bpy.context.scene.cursor.location = (loc[0] + sx * 0.03, loc[1], loc[2]); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.origin_set(type='ORIGIN_CURSOR'); o.select_set(False)
    root['age'] = 0.0; W[name] = (root, wl, wr); return root

def arrow(c, name, loc, rot=(0, 0, 0)):
    shaft = cyl(name, 0.008, 0.75, loc, plain('arrow_wood', '#8a6a42', 0.6), rot=rot, seg=8, bevel=0)
    return _move(shaft, c)
