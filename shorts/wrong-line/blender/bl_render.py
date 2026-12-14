# Cycles renderer for the five-minutes short: the sets come from the three.js engine (GLB), the camera and the figures from anim_*.json.
# usage: python bl_render.py DATA_DIR OUT_DIR f0 f1 [--spp 64] [--scale 1.0] [--gpu] [--step 1]
#   DATA_DIR holds <set>.glb, moods.json, anim_*.json and phone/<frame>.png (made by export_sets.mjs / export_anim.mjs)
import bpy, sys, os, json, math, glob, importlib, time
from mathutils import Vector, Matrix, Quaternion
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import char_rig; from char_rig import Character, lin

args = [a for a in sys.argv[sys.argv.index('--') + 1:] if True] if '--' in sys.argv else sys.argv[1:]
pos = [a for a in args if not a.startswith('--')]
def opt(n, d): return type(d)(args[args.index(n) + 1]) if n in args else d
DATA, OUT, F0, F1 = pos[0], pos[1], int(pos[2]), int(pos[3])
OUTLINE = opt('--outline', 0.035)
CHUNK, STRIDE, OFFSET, TOTAL, WAIT = opt('--chunk', 90), opt('--stride', 1), opt('--offset', 0), opt('--total', 10**9), '--wait' in args   # chunked export: this process renders every STRIDE-th chunk and waits for a chunk the exporter has not finished yet
SPP, SCALE, STEP, GPU = opt('--spp', 64), opt('--scale', 1.0), opt('--step', 1), '--gpu' in args
os.makedirs(OUT, exist_ok=True)
MOODS = json.load(open(f'{DATA}/moods.json'))
ANIM = {}
for p in glob.glob(f'{DATA}/anim_*.json'):
    for fr in json.load(open(p)): ANIM[fr['f']] = fr

def frame_data(f):
    """The animation record of frame f. With --wait it polls for the chunk file (the exporter is still running); None outside the film."""
    if f < 0 or f >= TOTAL: return None
    if f in ANIM: return ANIM[f]
    fn = f'{DATA}/anim_{(f // CHUNK) * CHUNK}.json'; t0 = time.time()
    while not os.path.exists(fn):
        if not WAIT or time.time() - t0 > 3600: return None
        time.sleep(2)
    for fr in json.load(open(fn)): ANIM[fr['f']] = fr
    return ANIM.get(f)

def bv(p): return Vector((p[0], -p[2], p[1]))                     # three (y up) -> blender (z up)
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; r = sc.render
EEVEE = opt('--engine', 'eevee') == 'eevee'   # EEVEE by default: a flat-lit film does not need path tracing, and a frame costs well under a second on a GPU
for _e in (('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT') if EEVEE else ('CYCLES',)):
    try: r.engine = _e; break
    except Exception: continue
r.resolution_x, r.resolution_y = round(720 * SCALE), round(1280 * SCALE); r.fps = 30
cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces, cy.transparent_max_bounces = (8, 4, 4, 6, 16) if '--legacy' in args else (6, 3, 1, 3, 8)   # a flat-lit film: fewer bounces cost nothing visible
cy.use_light_tree = True; cy.adaptive_min_samples = 16; cy.texture_limit_render = '2048'
cy.caustics_reflective = cy.caustics_refractive = False; cy.sample_clamp_indirect = 8.0
cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02; r.use_persistent_data = True   # spec: adaptive sampling, geometry cached in VRAM between frames
r.use_motion_blur = True; r.motion_blur_shutter = 0.45; r.motion_blur_position = 'CENTER'
try: cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
except Exception: pass
sc.view_settings.view_transform = 'AgX'
for lk in ('AgX - Medium High Contrast', 'Medium High Contrast', 'AgX - Punchy', 'Punchy'):
    try: sc.view_settings.look = lk; break
    except Exception: continue
if EEVEE:
    ev = sc.eevee
    for k, v in (('taa_render_samples', SPP), ('use_raytracing', True), ('use_shadows', True), ('shadow_ray_count', 2), ('shadow_step_count', 8), ('use_fast_gi', True), ('fast_gi_method', 'GLOBAL_ILLUMINATION'), ('fast_gi_quality', 0.6), ('gi_diffuse_bounces', 3), ('motion_blur_max', 96), ('bokeh_max_size', 48), ('use_overscan', False)):
        try: setattr(ev, k, v)
        except Exception as e: print('eevee setting skipped:', k, str(e)[:50])
elif GPU:
    pref = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try: pref.compute_device_type = t; pref.get_devices(); break
        except Exception: continue
    for d in pref.devices: d.use = d.type != 'CPU'
    sc.cycles.device = 'GPU'; cy.denoiser = 'OPENIMAGEDENOISE'
elif not EEVEE: cy.device = 'CPU'; cy.denoiser = 'OPENIMAGEDENOISE'
r.image_settings.file_format = 'PNG'; r.image_settings.compression = opt('--png', 0);   # uncompressed PNG: the encoder is a real share of a fast EEVEE frame (about 2.7 MB a frame on the local disk) r.film_transparent = False

def compositor():
    """Spec: soft fog glow on lights/phone screens + a thin lens dispersion. The compositor API moved in Blender 5, so both are tried."""
    try:
        if hasattr(sc, 'compositing_node_group'):
            ng = bpy.data.node_groups.new('comp', 'CompositorNodeTree'); sc.compositing_node_group = ng
            rl = ng.nodes.new('CompositorNodeRLayers'); gl = ng.nodes.new('CompositorNodeGlare'); ld = ng.nodes.new('CompositorNodeLensdist')
            ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor'); go = ng.nodes.new('NodeGroupOutput')
            nd_in, nd_out = (lambda n: n), (lambda n: n)
        else:
            sc.use_nodes = True; ng = sc.node_tree; ng.nodes.clear(); rl = ng.nodes.new('CompositorNodeRLayers'); gl = ng.nodes.new('CompositorNodeGlare'); ld = ng.nodes.new('CompositorNodeLensdist'); go = ng.nodes.new('CompositorNodeComposite')
        if hasattr(gl, 'glare_type'): gl.glare_type = 'FOG_GLOW'; gl.threshold = 1.2; gl.size = 7; gl.mix = -0.3
        else: gl.inputs['Type'].default_value = 'Fog Glow'; gl.inputs['Threshold'].default_value = 1.2; gl.inputs['Strength'].default_value = 0.4; gl.inputs['Size'].default_value = 0.5   # Blender 5: settings are inputs
        try: ld.inputs['Dispersion'].default_value = 0.004
        except Exception: ld.use_fit = False; ld.inputs[2].default_value = 0.004
        hs = ng.nodes.new('CompositorNodeHueSat')   # the references are more saturated than a plain AgX render
        try: hs.inputs['Saturation'].default_value = 1.35
        except Exception: hs.color_saturation = 1.35
        ng.links.new(rl.outputs['Image'], gl.inputs['Image']); ng.links.new(gl.outputs['Image'], ld.inputs['Image']); ng.links.new(ld.outputs['Image'], hs.inputs['Image']); ng.links.new(hs.outputs['Image'], go.inputs[0])
        print('compositor: glare + dispersion on')
    except Exception as e: print('compositor skipped:', e)
compositor()

cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.sensor_fit = 'VERTICAL'; cam_d.clip_start = 0.05; cam_d.clip_end = 600
cam_d.dof.use_dof = True; cam_d.dof.aperture_fstop = 2.8; cam_d.sensor_height = 24

world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True; bg = world.node_tree.nodes['Background']

# ---------------------------------------------------------------- phone
phone = {}
def make_phone():
    me = bpy.data.meshes.new('ph'); import bmesh; bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('phone', me); sc.collection.objects.link(o); o.scale = (0.6, 0.06, 1.22)
    m = bpy.data.materials.new('phb'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.025, 1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.3; o.data.materials.append(m)
    sm = bpy.data.meshes.new('phs'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5, calc_uvs=True); bm.to_mesh(sm); bm.free()
    s = bpy.data.objects.new('screen', sm); sc.collection.objects.link(s); s.parent = o
    s.location = (0, -0.52, 0); s.rotation_euler = (math.pi / 2, 0, 0); s.scale = (0.9, 0.885, 1)
    mt = bpy.data.materials.new('phs'); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear(); em = nt.nodes.new('ShaderNodeEmission'); em.inputs[1].default_value = 1.1
    tx = nt.nodes.new('ShaderNodeTexImage'); out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(tx.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0]); s.data.materials.append(mt)
    phone.update(o=o, tex=tx, light=None)
    return o

# ---------------------------------------------------------------- sets
cur = {'name': None, 'objs': [], 'chars': {}, 'lights': []}
def clear_set():
    for o in cur['objs'] + cur['lights']: bpy.data.objects.remove(o, do_unlink=True)
    for c in cur['chars'].values():
        for o in c.parts + [c.arm]: bpy.data.objects.remove(o, do_unlink=True)
    cur.update(name=None, objs=[], chars={}, lights=[])
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for d in list(coll):
            if d.users == 0: coll.remove(d)

def eevee_materials():
    if not EEVEE: return
    for m in bpy.data.materials:
        try: m.surface_render_method = 'DITHERED'
        except Exception: pass

def fix_materials(objs):
    """Glass must not block the sun (no caustics): transparent for shadow rays. Textures stay as exported; everything gets a slight clearcoat of realism."""
    seen = set()
    for o in objs:
        if o.type != 'MESH': continue
        o.data.shade_smooth() if False else None
        for sl in o.material_slots:
            m = sl.material
            if m and m.use_nodes and not any(n.type == 'BSDF_PRINCIPLED' for n in m.node_tree.nodes): o.visible_shadow = False   # unlit sky planes and bulbs must not block the sun
            if not m or m.name in seen or not m.use_nodes: continue
            seen.add(m.name); nt = m.node_tree
            if m.use_backface_culling:   # three.js FrontSide: Cycles has no culling, so the back faces become transparent
                out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); src = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].is_linked else None
                if src:
                    gm = nt.nodes.new('ShaderNodeNewGeometry'); mx = nt.nodes.new('ShaderNodeMixShader'); tr0 = nt.nodes.new('ShaderNodeBsdfTransparent')
                    nt.links.new(gm.outputs['Backfacing'], mx.inputs[0]); nt.links.new(src, mx.inputs[1]); nt.links.new(tr0.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs['Surface'])
            pb = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); src_out = None
            if pb and pb.inputs['Transmission Weight'].default_value > 0.5:
                out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); lp = nt.nodes.new('ShaderNodeLightPath'); mix = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent')
                nt.links.new(lp.outputs['Is Shadow Ray'], mix.inputs[0]); nt.links.new(pb.outputs[0], mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs['Surface'])

def load_set(name):
    if cur['name'] == name: return
    clear_set(); before = set(sc.objects)
    bpy.ops.import_scene.gltf(filepath=f'{DATA}/{name}.glb')
    new = [o for o in sc.objects if o not in before]; cur['objs'] = new; cur['name'] = name; fix_materials(new)
    cur['mov'] = {}   # moving props (carts, coupons, groceries): one GLB each, moved by an empty every frame
    for fn in sorted(glob.glob(f'{DATA}/{name}__*.glb')):
        key = os.path.basename(fn)[len(name) + 2:-4]; b0 = set(sc.objects); bpy.ops.import_scene.gltf(filepath=fn)
        em = bpy.data.objects.new('MOV_' + key, None); sc.collection.objects.link(em); got = [o for o in sc.objects if o not in b0 and o is not em]
        for o in got:
            if o.parent is None: o.parent = em
        fix_materials(got); cur['mov'][key] = em; cur['objs'] += got + [em]
    for o in new:   # the engine's fake light-shaft planes and other custom-shader meshes export without a material: Cycles lights the room for real
        if o.type == 'MESH' and not o.data.materials: o.hide_render = o.hide_viewport = True
    outline_props(new); eevee_materials()
    for o in new:   # round the edges a little: bevel catches the light like real furniture
        if o.type == 'MESH' and len(o.data.polygons) < 40000 and not o.data.name.startswith('Plane'):
            try: md = o.modifiers.new('bevel', 'BEVEL'); md.width = 0.015; md.segments = 2; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(40)
            except Exception: pass

def outline_props(objs):
    """Rick's-Clips look: every prop gets a dark outline. Inverted hull: a Solidify shell with flipped normals: only the far side of the shell shows (black)."""
    om = bpy.data.materials.get('outline')
    if om is None:
        om = bpy.data.materials.new('outline'); om.use_nodes = True; nt = om.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); gm = nt.nodes.new('ShaderNodeNewGeometry'); mx = nt.nodes.new('ShaderNodeMixShader')
        tr = nt.nodes.new('ShaderNodeBsdfTransparent'); em = nt.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = (0.03, 0.025, 0.02, 1); em.inputs[1].default_value = 1.0
        lp = nt.nodes.new('ShaderNodeLightPath'); inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0; mxx = nt.nodes.new('ShaderNodeMath'); mxx.operation = 'MAXIMUM'   # the hull is only ever seen by the camera: shadow and bounce rays pass through
        nt.links.new(lp.outputs['Is Camera Ray'], inv.inputs[1]); nt.links.new(gm.outputs['Backfacing'], mxx.inputs[0]); nt.links.new(inv.outputs[0], mxx.inputs[1]); nt.links.new(mxx.outputs[0], mx.inputs[0]); nt.links.new(em.outputs[0], mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])   # flipped hull: its far side faces the lens (front, black); its near side is a back face (transparent)
    n = 0
    for o in objs:
        if o.type != 'MESH' or not o.data.materials or o.hide_render: continue
        d = o.dimensions
        if max(d) > 5.0 or max(d) < 0.12 or len(o.data.polygons) > 30000 or o.name.startswith(('SCR_', 'LAMP_', 'FRONT')): continue
        if any(m and m.use_nodes and not any(x.type == 'BSDF_PRINCIPLED' for x in m.node_tree.nodes) for m in o.data.materials): continue   # unlit things (screens, sky, bulbs) stay clean
        k = max(abs(o.matrix_world.to_scale().x), 1e-3); o.data.materials.append(om)
        md = o.modifiers.new('outline', 'SOLIDIFY'); md.thickness = OUTLINE / k; md.offset = 1.0; md.use_flip_normals = True; md.material_offset = len(o.data.materials) - 1; md.use_rim = False; n += 1
    print('outlined', n, 'objects')

def set_lights(mood):
    for o in cur['lights']: bpy.data.objects.remove(o, do_unlink=True)
    cur['lights'] = []; m = MOODS[mood]
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun); cur['lights'].append(sun)
    d = -bv(m['sun'][2]); sun.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); sun.data.color = lin('#FFF2DC' if cur['name'] != 'street' else '#FFFFFF')[:3]; sun.data.energy = m['sun'][1] * 0.9; sun.data.angle = math.radians(2.0)
    fl = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'SUN')); sc.collection.objects.link(fl); cur['lights'].append(fl)
    fl.rotation_euler = Vector((0.5, 0.6, -0.5)).to_track_quat('-Z', 'Y').to_euler(); fl.data.color = lin('#B8D8FF')[:3]; fl.data.energy = 0.25 * m['sun'][1] * 0.9; fl.data.angle = math.radians(20)
    big = cur['name'] == 'supermarket'
    if cur['name'] != 'street':   # the engine lights every room with a hemisphere + environment fill: one big soft panel under the ceiling does the same job
        ar = bpy.data.objects.new('roomfill', bpy.data.lights.new('roomfill', 'AREA')); sc.collection.objects.link(ar); cur['lights'].append(ar)
        ar.data.shape = 'RECTANGLE'; ar.data.size = 18 if big else 11; ar.data.size_y = 20 if big else 7; ar.location = (0, -4.0 if big else 0, 4.4 if big else 4.15); ar.data.energy = 520 * (3.2 if big else 1) * m['hemi'] * m['env']; ar.data.color = lin(m['sky'])[:3]; ar.data.cycles.is_portal = False
    bg.inputs[0].default_value = (*lin('#fff0d6' if EEVEE and cur['name'] != 'street' else m['sky'])[:3], 1)   # EEVEE lights rooms with the world colour: warm, or the whole set turns blue; bg.inputs[1].default_value = m['hemi'] * 0.55
    sc.view_settings.exposure = math.log2(m['exp']) - 0.1
    return m

# ---------------------------------------------------------------- figures
def figure(look, pid):
    if pid in cur['chars']: return cur['chars'][pid]
    c = Character({**look, 'beard': look.get('beard')}, name=f'p{pid}'); cur['chars'][pid] = c; c._face = None; return c

def pose_figure(c, p):
    P = p['pose']; sit = P.get('sit', 0)
    c.set_pose(P)
    pb = c.arm.pose.bones
    if sit > 0.01:   # sitting: the hips drop and the thighs point at the lens, shins hang
        pb['hips'].location = (0, P.get('bob', 0) - sit * (c.hip - c.S['SIT_HIP']), 0)
        for s, sd in (('L', -1), ('R', 1)):
            pb['thigh.' + s].rotation_euler = (-1.5 * sit, 0, 0); pb['shin.' + s].rotation_euler = (1.5 * sit, 0, 0)
        bpy.context.view_layer.update()
    mouth = round(min(1, max(0, P.get('mouth', 0))) * 4) / 4; key = (P.get('face', 'neutral'), mouth, P.get('blink', 0) > 0.5)
    if key != c._face:
        c.set_face(P.get('face', 'neutral'), mouth); c._face = key
    for o in c.eyes: o.hide_render = o.hide_render or key[2]
    c.arm.location = bv(p['pos']); c.arm.rotation_euler = (0, 0, 0); c.arm.scale = (p['scale'],) * 3

# ---------------------------------------------------------------- figure cards: the engine's own drawn figures (outlines, faces, hats) as flat cut-outs in the 3D set, like the references
CARDS = '--chars3d' not in args
cards = {}
def card_obj(pid):
    if pid in cards: return cards[pid]
    import bmesh
    me = bpy.data.meshes.new('card'); me.from_pydata([(-.5, 0, -.5), (.5, 0, -.5), (.5, 0, .5), (-.5, 0, .5)], [], [(0, 1, 2, 3)]); me.update(); uv = me.uv_layers.new(name='UV')
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[i].uv = c
    o = bpy.data.objects.new(f'card{pid}', me); sc.collection.objects.link(o)
    m = bpy.data.materials.new(f'cardm{pid}'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); tx = nt.nodes.new('ShaderNodeTexImage'); tx.interpolation = 'Cubic'; tx.extension = 'CLIP'
    pb = nt.nodes.new('ShaderNodeBsdfPrincipled'); pb.inputs['Roughness'].default_value = 1.0; em = nt.nodes.new('ShaderNodeEmission'); em.inputs[1].default_value = 0.9
    mx = nt.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = 0.7; tr = nt.nodes.new('ShaderNodeBsdfTransparent'); am = nt.nodes.new('ShaderNodeMixShader')
    for l in ((tx.outputs[0], pb.inputs['Base Color']), (tx.outputs[0], em.inputs[0]), (pb.outputs[0], mx.inputs[1]), (em.outputs[0], mx.inputs[2]), (tx.outputs[1], am.inputs[0]), (tr.outputs[0], am.inputs[1]), (mx.outputs[0], am.inputs[2]), (am.outputs[0], out.inputs[0])): nt.links.new(*l)
    try: pb.inputs['Specular IOR Level'].default_value = 0.0
    except Exception: pass
    if EEVEE:
        try: m.surface_render_method = 'DITHERED'
        except Exception: pass
    o.data.materials.append(m); cards[pid] = (o, tx); return cards[pid]

# ---------------------------------------------------------------- frames
make_phone()
for f in [f for f in range(F0, F1, STEP) if (f // CHUNK) % STRIDE == OFFSET]:
    out = f'{OUT}/f{f:05d}.png'
    if os.path.exists(out): continue
    fr = frame_data(f)
    if not fr: print('no data for frame', f); continue
    load_set(fr['set']); set_lights(fr['mood'])
    for o in cur['objs']:   # the dressed fourth wall is hidden for close-ups that stand outside it
        n = o; hid = False
        while n is not None and not hid: hid = n.name.startswith('FRONT'); n = n.parent
        if hid: o.hide_render = o.hide_viewport = fr.get('hideFront', False)
    cm = fr['cam']
    cam.animation_data_clear(); cam_d.animation_data_clear(); cam.rotation_mode = 'QUATERNION'   # three keys (f-1, f, f+1): Cycles blurs the camera move, so a fast pan smears like the spec's whip-pan
    for k, df in enumerate((-1, 0, 1), 1):
        fk = frame_data(f + df); fk = fk if fk and fk['shot'] == fr['shot'] and fk['set'] == fr['set'] else fr; ck = fk['cam']; q = ck['quat']
        cam.matrix_world = C @ (Matrix.Translation(Vector(ck['pos'])) @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()); cam_d.lens = cam_d.sensor_height / 2 / math.tan(math.radians(ck['fov']) / 2)
        cam.keyframe_insert('location', frame=k); cam.keyframe_insert('rotation_quaternion', frame=k); cam_d.keyframe_insert('lens', frame=k)
    sc.frame_set(2)
    # focus on the nearest figure
    ppl = fr['people']; vis_ids = {p['id'] for p in ppl}
    for pid, c in cur['chars'].items():
        for o in c.parts + [c.arm]: o.hide_render = o.hide_viewport = pid not in vis_ids
    if ppl:
        cp = Vector(cm['pos']); near = min(ppl, key=lambda p: (Vector(p['pos']) + Vector((0, 1.6, 0)) - cp).length)
        cam_d.dof.focus_distance = max(0.3, (Vector(near['pos']) + Vector((0, 1.6, 0)) - cp).length)
    if CARDS:
        for pid, (o, tx) in cards.items(): o.hide_render = o.hide_viewport = pid not in vis_ids
        for p in ppl:
            o, tx = card_obj(p['id']); cd = p['card']; q = cd['quat']
            o.matrix_world = C @ (Matrix.Translation(Vector(cd['pos'])) @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()) @ C.inverted() @ Matrix.Diagonal(Vector((cd['w'], 1.0, cd['h'], 1.0)))
            old = tx.image; tx.image = bpy.data.images.load(f"{DATA}/card/{p['file']}" if p.get('file') else f"{DATA}/card/{f}_{p['id']}.png", check_existing=True)
            if old and old.users == 0 and old.name != tx.image.name: bpy.data.images.remove(old)
    else:
        for p in ppl:
            c = figure(p['look'], p['id']); pose_figure(c, p)
    for o in cur['objs']:   # top-down shots look through the ceiling: hidden for the camera, still casting light and shadow
        if o.type == 'MESH' and o.get('ceil') is None: o['ceil'] = bool(min((o.matrix_world @ Vector(c)).z for c in o.bound_box) > 4.3)
        if o.type == 'MESH' and o['ceil']: o.visible_camera = not fr.get('topdown', False)
    dy = fr.get('dyn')
    if dy:
        for key, em in cur['mov'].items():
            m = dy['mov'].get(key); em.hide_render = em.hide_viewport = m is None
            for ch in em.children_recursive: ch.hide_render = ch.hide_viewport = m is None
            if m:
                q = m['quat']; M = Matrix.Translation(Vector(m['pos'])) @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4() @ Matrix.Diagonal(Vector((*m['scale'], 1.0)))
                em.matrix_world = C @ M @ C.inverted()
        for key, col in dy['lamps'].items():
            ob = next((o for o in cur['objs'] if o.name.startswith('LAMP_' + key[-1])), None)
            if ob and ob.material_slots and ob.material_slots[0].material:
                nt = ob.material_slots[0].material.node_tree; pb = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
                if pb: c3 = lin(col)[:3]; pb.inputs['Base Color'].default_value = (*c3, 1); pb.inputs['Emission Color'].default_value = (*c3, 1)
        for key, fn in dy['screens'].items():
            ob = next((o for o in cur['objs'] if o.name.startswith('SCR_' + key)), None)
            if ob and ob.material_slots and ob.material_slots[0].material:
                tx = next((n for n in ob.material_slots[0].material.node_tree.nodes if n.type == 'TEX_IMAGE'), None)
                if tx: tx.image = bpy.data.images.load(f'{DATA}/scr/{fn}', check_existing=True)
    ph = fr.get('phone'); po = phone['o']; po.hide_render = po.hide_viewport = ph is None
    for ch in po.children: ch.hide_render = ph is None
    if ph:
        po.location = bv(ph['pos']); q = ph['quat']; po.rotation_euler = (C @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4() @ C.inverted()).to_euler(); po.scale = (0.6 * ph['scale'], 0.06 * ph['scale'], 1.22 * ph['scale'])
        im = bpy.data.images.load(f'{DATA}/phone/{f}.png', check_existing=False); phone['tex'].image = im
    HID = opt('--hide', '')
    if 'chars' in HID:
        for c in cur['chars'].values():
            for o in c.parts + [c.arm]: o.hide_render = True
    if 'phone' in HID: po.hide_render = True
    bpy.context.view_layer.update()
    r.filepath = out; bpy.ops.render.render(write_still=True); print('frame', f, flush=True)
