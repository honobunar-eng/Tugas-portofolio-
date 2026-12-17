"""Lookdev: build the world once and render the key frames (python3 lookdev.py OUTDIR [scale] [samples])."""
import sys, os, math, time, random, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, chars, world, scene
out = sys.argv[1]; S = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5; SAMP = int(sys.argv[3]) if len(sys.argv) > 3 else 32
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = scene.setup(res=(int(1080 * S), int(1920 * S)), samples=SAMP, preview=True)
R = random.Random(3)
env = kit.coll('environment'); world.ground_tiles(env); world.hills(env); world.fortress(env)
for k in range(22):
    a = R.uniform(0, 6.28); d = R.uniform(18, 30); world.tree(env, f'tree{k}', (math.cos(a) * d, 6 + math.sin(a) * d * 0.6 - 4, 0), R.uniform(5, 8))
for k in range(26): world.flowers(env, f'fl{k}', (R.uniform(-24, 24), R.uniform(-18, 30)))
for k in range(18): world.rock(env, f'rock{k}', (R.uniform(-26, 26), R.uniform(-20, 32), 0.1), R.uniform(0.5, 1.6))
world.candle(env, (6, 20, 0)); world.bird(env, 'bird', (4, 30, 14))
kn, _ = chars.knight(loc=(0, 0, 0))
ws = [chars.warrior(f'w{i}', loc=(x, y, 0))[0] for i, (x, y) in enumerate([(2.2, 3.0), (-2.6, 4.2), (1.0, 6.5), (-1.2, 8.0), (3.8, 7.5), (-4.2, 2.0)])]
ki, _ = chars.king(loc=world.W['top']); om, _ = chars.oldman(loc=(world.W['top'][0] + 3, world.W['top'][1], world.W['top'][2]))
sc.frame_set(1)
# poses: the knight mid-dodge (leaning back from an arrow), warriors attacking
kit.pose(kn, 1, {'spine': (14, 0, -10), 'chest': (10, 0, -8), 'neck': (-6, 0, 0), 'upper_arm.R': (-60, 0, -20), 'forearm.R': (-40, 0, 0), 'upper_arm.L': (20, 0, 50), 'forearm.L': (-30, 0, 0),
             'thigh.L': (-35, 0, 0), 'shin.L': (40, 0, 0), 'thigh.R': (25, 0, 0), 'shin.R': (30, 0, 0)}, loc=(0, 0, -0.08))
for i, w in enumerate(ws): kit.pose(w, 1, {'upper_arm.R': (-150 + i * 10, 0, -10), 'forearm.R': (-30, 0, 0), 'thigh.L': (-25, 0, 0), 'shin.L': (20, 0, 0), 'chest': (0, 0, 10 * (i % 3 - 1))})
for i in range(3): world.arrow(env, f'arrow{i}', (0.3 + i * 0.9, -0.2 - i * 0.3, 1.75 - i * 0.05), rot=(math.radians(90), 0, math.radians(75)))
scene.act('battle'); sc.frame_set(1)
cams = {
 'k1_opener': ((1.8, -3.2, 1.1), (0.1, 0.4, 1.45), 40),
 'k2_battle': ((-6.5, -9.0, 3.2), (0.5, 8.0, 2.5), 28),
}
for name, (loc, tgt, lens) in cams.items():
    cam, aim = scene.camera(name, loc, tgt, lens, focus=(0,), fstop=2.8); sc.camera = cam
    sc.render.filepath = os.path.join(out, name + '.png'); t = time.time(); bpy.ops.render.render(write_still=True); print('RENDER', name, round(time.time() - t, 1), flush=True)
# aging: a patch of tiles, two trees and the flowers near it old and dead
for o in world.W['tiles'][:20]: o['age'] = 0.8
for k in range(6): bpy.data.objects[f'tree{k}']['age'] = 0.9; bpy.data.objects[f'fl{k}']['age'] = 0.85
scene.act('aging'); cam, aim = scene.camera('k3_aging', (-8, -12, 2.4), (-4, 4, 2.0), 30, focus=(0,), fstop=5.6); sc.camera = cam
sc.render.filepath = os.path.join(out, 'k3_aging.png'); t = time.time(); bpy.ops.render.render(write_still=True); print('RENDER k3', round(time.time() - t, 1), flush=True)
# the reveal: on the platform, the old man (the king's armour gone)
for o in bpy.data.collections['king'].objects: o.hide_render = True
x, y, z = world.W['top']; om.location = (x, y, z); kit.pose(om, 1, {'spine': (18, 0, 0), 'neck': (-10, 0, 0), 'head': (-8, 0, 0), 'upper_arm.L': (-20, 0, 10), 'forearm.L': (-50, 0, 0)})
kn.location = (x + 0.3, y - 3.2, z); kit.pose(kn, 1, {'chest': (-4, 0, 0), 'upper_arm.R': (-10, 0, 0)}); sc.frame_set(1)
scene.act('silence'); cam, aim = scene.camera('k4_reveal', (x + 1.6, y - 4.6, z + 1.55), (x, y, z + 1.6), 50, focus=(0,), fstop=2.0); sc.camera = cam
sc.render.filepath = os.path.join(out, 'k4_reveal.png'); t = time.time(); bpy.ops.render.render(write_still=True); print('RENDER k4', round(time.time() - t, 1), flush=True)
