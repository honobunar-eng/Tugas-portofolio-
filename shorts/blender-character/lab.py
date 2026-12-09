# Character lab: renders sheets of the Blender character (turntable, expressions, poses) for comparison with the references.
# usage: python lab.py SHEET OUT.png [samples] [look]   (SHEET: turn | faces | poses | one)
import bpy, sys, os, math, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import char_rig; importlib.reload(char_rig)
from char_rig import Character, lin
from mathutils import Vector

LOOKS = {
 'keeper': dict(body='#2c3d5c', garment='coat', hat='peak', hatColor='#24324d', hair='short', hairColor='#b9b9bd', brows='#8a8a90', beard='#c9c9cd', nametag='E. HALLORAN'),
 'operator': dict(body='#9fc0dc', build=0.95, shape='tall', garment='shirt', tie='#8a2a2a', hair='short', hairColor='#3a2618', brows='#2a1a10', glasses='#2a2a30', headset=True),
 'curly': dict(body='#c4782f', garment='dress', shape='round', hair='curly', hairColor='#3a2416'),
 'bowler': dict(body='#8a6a3a', garment='coat', shape='wide', hat='bowler', hair='short', hairColor='#151515'),
 'tophat': dict(body='#22202a', garment='coat', hat='top', band='#b3202c', hairColor='#161214', hair='short', brows='#161214'),
 'knit': dict(body='#6a4a8a', garment='shirt', shape='tall', hat='knit', hatColor='#c8402a', hair='short', hairColor='#b8b8b8'),
 'straw': dict(body='#2f6d74', garment='shirt', hat='straw', hatColor='#d9b45a', band='#7a2a1a', hair='short', hairColor='#4a3226'),
 'magician': dict(body='#f2efe6', garment='coat', hat='top', hatColor='#f0ece0', band='#1a1a1a', hair='short', hairColor='#161214', brows='#161214', stache=True),
 'boss': dict(body='#1d2a52', garment='suit', tie='#d8372a', collar='#f4f0e6', hair='short', hairColor='#9a9aa0', brows='#16110f', blush=True),
 'bun': dict(body='#e8bb3c', garment='dress', shape='pear', hair='bun', hairColor='#5a3220'),
}
def pose(**k):
    P = dict(lean=0, bob=0, tilt=0, dir=0, dirY=0, arms=[dict(a=0.05, e=0.06), dict(a=0.05, e=0.06)], legs=[dict(a=0.04, k=0), dict(a=0.04, k=0)]); P.update(k); return P
POSES = {'idle': pose(), 'point': pose(arms=[dict(a=0.2, e=0.25), dict(a=1.55, e=0.04)]), 'akimbo': pose(arms=[dict(a=0.8, e=-1.5), dict(a=0.8, e=-1.5)]), 'cheer': pose(arms=[dict(a=2.65, e=0.35)] * 2),
         'think': pose(arms=[dict(a=0.3, e=3.6), dict(a=0.35, e=3.15)]), 'shrug': pose(arms=[dict(a=0.45, e=1.7)] * 2), 'walk': pose(legs=[dict(a=0.4, k=0.1), dict(a=-0.3, k=0.4)], arms=[dict(a=-0.3, e=0.3), dict(a=0.45, e=0.4)], lean=0.03)}

def setup(w, h, spp):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = spp; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = True; sc.cycles.transparent_max_bounces = 16
    sc.render.resolution_x, sc.render.resolution_y = w, h; sc.view_settings.view_transform = 'Standard'
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes['Background']; bg.inputs[0].default_value = (*lin('#9aa3ad'), 1); bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun); sun.data.energy = 2.6; sun.rotation_euler = (math.radians(55), 0, math.radians(-30)); sun.data.angle = math.radians(6)
    fl = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'AREA')); sc.collection.objects.link(fl); fl.data.energy = 160; fl.data.size = 6; fl.location = (3, -4, 2.5); fl.rotation_euler = (math.radians(70), 0, math.radians(35))
    gr = bpy.data.meshes.new('g'); import bmesh; bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30); bm.to_mesh(gr); bm.free()
    go = bpy.data.objects.new('ground', gr); sc.collection.objects.link(go); m = bpy.data.materials.new('gm'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*lin('#9aa3ad'), 1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; go.data.materials.append(m)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    return sc, cam

def frame_cam(cam, target, dist, fov=34):
    cam.data.angle = math.radians(fov); cam.data.sensor_fit = 'VERTICAL'; cam.location = (target.x, target.y - dist, target.z + 0.05)
    d = (target - cam.location); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def render(sc, path): sc.render.filepath = path; bpy.ops.render.render(write_still=True)

def paint_textures(outdir, jobs):
    """jobs: {name: (lookname, pose-dict)}: paint body and head drawings with character-lab, point the looks at them."""
    import json, subprocess
    here = os.path.dirname(os.path.abspath(__file__)); os.makedirs(outdir, exist_ok=True); jf = os.path.join(outdir, 'jobs.json')
    json.dump({n: dict(look={k: v for k, v in LOOKS[lk].items() if not k.startswith('_')}, pose=pz) for n, (lk, pz) in jobs.items()}, open(jf, 'w'))
    env = dict(os.environ); env['PW'] = env.get('PW') or subprocess.check_output(['npm', 'root', '-g']).decode().strip() + '/playwright'
    subprocess.run(['node', os.path.join(here, 'tools', 'make_textures.mjs'), jf, outdir, os.path.join(here, '..', 'character-lab')], check=True, env=env, stdout=subprocess.DEVNULL)

def look_for(name, lk, outdir):
    d = dict(LOOKS[lk]); d['_tex'] = os.path.join(outdir, 'tex_' + name); d['_head'] = os.path.join(outdir, 'head_' + name); return d

if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    sheet, out = a[0], a[1]; spp = int(a[2]) if len(a) > 2 else 24; look = a[3] if len(a) > 3 else 'keeper'
    P = lambda n: POSES[n]
    TD = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'tex')
    FACE = {'neutral': 'neutral', 'smile': 'smile', 'happy': 'happy', 'smug': 'smug', 'determined': 'determined', 'worried': 'worried', 'angry': 'angry', 'shock': 'shock', 'grit': 'grit', 'lidded': 'lidded', 'laugh': 'laugh', 'frown': 'frown'}
    def row(items, outp, w, h, dist, spacing=1.7, zc=1.3, fov=30):
        jobs = {}; 
        for i, (lk, pz, fc, yaw, mo) in enumerate(items): jobs['c%d' % i] = (lk, dict(face=fc, mouth=mo, dir=POSES[pz].get('dir', 0) + (yaw / 60.0 if abs(yaw) < 100 else 0)))
        paint_textures(TD, jobs); sc, cam = setup(w, h, spp); n = len(items)
        for i, (lk, pz, fc, yaw, mo) in enumerate(items):
            ch = Character(look_for('c%d' % i, lk, TD), 'c%d' % i); P = dict(POSES[pz]); P['dir'] = jobs['c%d' % i][1]['dir']; ch.set_pose(P); ch.place((i - (n - 1) / 2) * spacing, 0, 0)
        frame_cam(cam, Vector((0, 0, zc)), dist, fov); render(sc, outp)
    if sheet == 'one': row([(look, a[4] if len(a) > 4 else 'idle', a[5] if len(a) > 5 else 'smug', float(a[6]) if len(a) > 6 else 0, 0.0)], out, 480, 720, 8.2)
    if sheet == 'close': row([(look, a[4], a[5], float(a[6]), 0.0)], out, 480, 720, float(a[8]), 1.7, float(a[7]), 30)
    if sheet == 'turn': row([(look, 'idle', 'smug', y, 0.0) for y in (-45, -25, 0, 25, 45)], out, 1250, 520, 11.5)
    if sheet == 'faces': row([(look, 'idle', f, 0, 0.0) for f in ('neutral', 'smile', 'happy', 'laugh', 'smug', 'determined', 'worried', 'angry', 'shock', 'grit', 'lidded', 'frown')], out, 2000, 360, 17, 1.6, 2.1, 22)
    if sheet == 'poses': row([(look, p, 'smile', 0, 0.0) for p in ('idle', 'point', 'akimbo', 'cheer', 'think', 'shrug', 'walk')], out, 1700, 520, 12.5, 1.9)
    if sheet == 'looks': row([(k, 'idle', 'smile', 0, 0.0) for k in ('keeper', 'operator', 'curly', 'bowler', 'tophat', 'knit', 'straw', 'bun', 'magician')], out, 2100, 520, 15.5, 1.7)

    if sheet == 'boss':   # the japan.mp4 boss close-up: a warm lamp above, a blue wall behind, the head taking the light
        jobs = {'b': ('boss', dict(face='grin', dir=0.0))}; paint_textures(TD, jobs); sc, cam = setup(720, 1280, spp)
        for o in list(sc.objects):
            if o.type == 'LIGHT': bpy.data.objects.remove(o)
        bpy.data.objects['ground'].data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*lin('#1c2a8a'), 1)
        wd = sc.world.node_tree.nodes['Background']; wd.inputs[0].default_value = (*lin('#5a58b8'), 1); wd.inputs[1].default_value = 0.9
        import bmesh; bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12); me = bpy.data.meshes.new('wall'); bm.to_mesh(me); bm.free()
        w = bpy.data.objects.new('wall', me); sc.collection.objects.link(w); w.rotation_euler = (math.pi / 2, 0, 0); w.location = (0, 2.2, 3.0)
        wm = bpy.data.materials.new('wm'); wm.use_nodes = True; nt = wm.node_tree; nt.nodes.clear(); tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sp.inputs[0])
        ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = (*lin('#e8b8a0'), 1); ramp.color_ramp.elements[1].color = (*lin('#3a3ec8'), 1); ramp.color_ramp.elements[0].position = 0.55; ramp.color_ramp.elements[1].position = 0.9
        nt.links.new(sp.outputs['Y'], ramp.inputs[0]); em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(ramp.outputs[0], em.inputs[0]); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], o.inputs[0]); me.materials.append(wm)
        lamp = bpy.data.objects.new('lamp', bpy.data.lights.new('lamp', 'POINT')); sc.collection.objects.link(lamp); lamp.location = (-0.5, -1.4, 4.2); lamp.data.energy = 900; lamp.data.color = (1.0, 0.78, 0.5); lamp.data.shadow_soft_size = 0.8
        fill = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'AREA')); sc.collection.objects.link(fill); fill.location = (2, -3, 1.0); fill.data.energy = 120; fill.data.color = (0.45, 0.5, 1.0); fill.data.size = 6; fill.rotation_euler = (math.radians(80), 0, math.radians(30))
        ch = Character(look_for('b', 'boss', TD), 'b'); P = dict(POSES['idle']); ch.set_pose(P); ch.place(0, 0, 0); frame_cam(cam, Vector((0.0, 0, 2.05)), 5.3, 34); render(sc, out)
