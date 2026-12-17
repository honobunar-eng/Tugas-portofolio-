"""Scene setup: the sky, the sun and rim light, the haze, the render settings. One colour script per act."""
import bpy, math, os
from kit import hexc

HERE = os.path.dirname(os.path.abspath(__file__)); SKY = os.path.join(HERE, '..', 'assets', 'sky')
ACTS = {   # act: (hdri, sky strength, sun colour, sun energy, sun elevation, haze density, haze colour)
    'battle': ('spruit_sunrise_2k.hdr', 1.0, '#ffd2a0', 4.5, 14, 0.0025, '#e8c49a'),
    'aging': ('kloppenheim_06_puresky_2k.hdr', 0.6, '#d8c8b0', 3.0, 25, 0.004, '#b8b0a4'),
    'silence': ('rogland_moonlit_night_2k.hdr', 2.2, '#9fb4d8', 1.2, 30, 0.005, '#8a9ab8'),
    'regrowth': ('spruit_sunrise_2k.hdr', 1.3, '#ffe0b0', 5.0, 22, 0.002, '#f0d6b0'),
}

def setup(res=(1080, 1920), fps=24, samples=128, preview=False):
    sc = bpy.context.scene; r = sc.render
    r.engine = 'CYCLES'; r.resolution_x, r.resolution_y = res; r.fps = fps; r.film_transparent = False
    sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6 if not preview else 3; sc.cycles.volume_bounces = 0
    sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.03
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy' if 'AgX - Punchy' in [l for l in ('AgX - Punchy',)] else 'None'
    r.use_motion_blur = True; r.motion_blur_shutter = 0.4
    w = bpy.data.worlds.get('world') or bpy.data.worlds.new('world'); sc.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground'); env = nt.nodes.new('ShaderNodeTexEnvironment'); env.name = 'env'
    nt.links.new(env.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], out.inputs['Surface']); bg.name = 'bg'
    # haze: a volume box over the battlefield (a world volume reaches to infinity and swallows the sky)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 30, 18)); hz = bpy.context.object; hz.name = 'haze_box'; hz.scale = (160, 200, 40)
    hm = bpy.data.materials.new('haze'); hm.use_nodes = True; hn = hm.node_tree; hn.nodes.clear(); ho = hn.nodes.new('ShaderNodeOutputMaterial'); vol = hn.nodes.new('ShaderNodeVolumePrincipled'); vol.name = 'haze'
    hn.links.new(vol.outputs[0], ho.inputs['Volume']); hz.data.materials.append(hm); hz.visible_shadow = False
    bpy.ops.object.light_add(type='SUN', location=(0, 0, 30)); sun = bpy.context.object; sun.name = 'sun'; sun.data.angle = math.radians(2.5)
    bpy.ops.object.light_add(type='SUN', location=(0, 0, 30)); rim = bpy.context.object; rim.name = 'rim'; rim.data.angle = math.radians(4); rim.data.color = hexc('#9fc0ff')[:3]
    return sc

def act(name, frame=None):
    """Set (and key, if frame is given) the light and haze of an act."""
    hdr, k, col, e, el, dens, hz = ACTS[name]; w = bpy.context.scene.world; nt = w.node_tree
    env = nt.nodes['env']; path = os.path.join(SKY, hdr); img = bpy.data.images.get(hdr) or bpy.data.images.load(path); env.image = img
    nt.nodes['bg'].inputs[1].default_value = k; hzn = bpy.data.materials['haze'].node_tree.nodes['haze']; hzn.inputs['Density'].default_value = dens; hzn.inputs['Color'].default_value = hexc(hz)
    sun = bpy.data.objects['sun']; sun.data.color = hexc(col)[:3]; sun.data.energy = e; sun.rotation_euler = (math.radians(90 - el), 0, math.radians(35))
    rim = bpy.data.objects['rim']; rim.data.energy = e * 0.6; rim.rotation_euler = (math.radians(90 - el - 8), 0, math.radians(200))
    if frame is not None:
        for s in (nt.nodes['bg'].inputs[1], hzn.inputs['Density']): s.keyframe_insert('default_value', frame=frame)
        for L in (sun, rim): L.data.keyframe_insert('energy', frame=frame); L.data.keyframe_insert('color', frame=frame); L.keyframe_insert('rotation_euler', frame=frame)

def camera(name, loc, target, lens=35, focus=None, fstop=4.0):
    cd = bpy.data.cameras.new(name); cd.lens = lens; cd.sensor_width = 36; cam = bpy.data.objects.new(name, cd); bpy.context.scene.collection.objects.link(cam)
    cam.location = loc; aim = bpy.data.objects.new(name + '_aim', None); aim.location = target; bpy.context.scene.collection.objects.link(aim)
    t = cam.constraints.new('TRACK_TO'); t.target = aim; t.track_axis = 'TRACK_NEGATIVE_Z'; t.up_axis = 'UP_Y'
    if focus is not None:
        cd.dof.use_dof = True; cd.dof.focus_object = focus if not isinstance(focus, tuple) else None; cd.dof.aperture_fstop = fstop
        if isinstance(focus, tuple): cd.dof.focus_distance = (aim.location - cam.location).length
    return cam, aim
