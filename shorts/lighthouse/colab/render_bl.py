# Rebuild exported Lighthouse frames in Blender and render them.
# usage: blender -b -P render_bl.py -- FRAMES_DIR OUT_DIR ENGINE(EEVEE|CYCLES) SAMPLES RES_SCALE [first last]
# renders f<n>.glb / f<n>.json from FRAMES_DIR to OUT_DIR/<n>.png and skips frames that exist, so a cut-off Colab session resumes.
import bpy, json, math, sys, os
from mathutils import Matrix, Quaternion, Vector

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
D, OUT, ENGINE = A[0], A[1], (A[2] if len(A) > 2 else 'EEVEE').upper()
SPP = int(A[3]) if len(A) > 3 else 32; RS = float(A[4]) if len(A) > 4 else 0.75
ALL = sorted(int(f[1:-5]) for f in os.listdir(D) if f.startswith('f') and f.endswith('.json'))
FIRST = int(A[5]) if len(A) > 5 else ALL[0]; LAST = int(A[6]) if len(A) > 6 else ALL[-1]
os.makedirs(OUT, exist_ok=True)

def render_frame(n):
  info = json.load(open(f'{D}/f{n}.json'))
  bpy.ops.wm.read_factory_settings(use_empty=True)
  sc = bpy.context.scene
  bpy.ops.import_scene.gltf(filepath=f'{D}/f{n}.glb')

  for o in sc.objects:
      if o.type == 'MESH':
          try: o.data.shade_smooth()
          except Exception: pass
  C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # three (y up) -> blender (z up)
  def bv(p): return Vector((p[0], -p[2], p[1]))
  island = info['set'] == 'island'

  # ---- camera, as in the three.js frame
  cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
  q = info['cam']['q']; M = Matrix.Translation(Vector(info['cam']['p'])) @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()
  cam.matrix_world = C @ M
  cam_d.sensor_fit = 'VERTICAL'; cam_d.angle = math.radians(info['cam']['fov']); cam_d.clip_start = 0.05; cam_d.clip_end = 600
  sc.render.resolution_x, sc.render.resolution_y = round(720 * RS), round(1280 * RS)

  # ---- lights: the exported punctual lights, rescaled; the moon as a sun
  for o in sc.objects:
      if o.type == 'LIGHT':
          L = o.data
          if L.type == 'SUN': L.energy = 2.2 if island else 1.0; L.angle = math.radians(3)
          elif L.type == 'POINT': L.energy = max(L.energy, 1) * (14 if island else 5); L.shadow_soft_size = 0.15
          elif L.type == 'SPOT': L.energy *= 6

  # ---- the figure cards: unlit, cut out, with a soft shadow (they are drawn already shaded)
  for m in bpy.data.materials:
      nt = m.node_tree
      if not nt: continue
      if any(nd.type == 'TEX_IMAGE' and nd.image and nd.image.size[0] > 900 and nd.image.size[1] > nd.image.size[0] for nd in nt.nodes) and 'Emission' not in [nd.name for nd in nt.nodes]:
          pass
      m.blend_method = 'HASHED' if hasattr(m, 'blend_method') else None

  # ---- world: the painted sky (island) or a warm dark room
  w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; wn = w.node_tree.nodes; bg = wn['Background']
  if island:
      et = wn.new('ShaderNodeTexEnvironment'); et.image = bpy.data.images.load(f'{D}/sky.png'); w.node_tree.links.new(et.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1.4
      mp = wn.new('ShaderNodeMapping'); tc = wn.new('ShaderNodeTexCoord'); w.node_tree.links.new(tc.outputs['Generated'], mp.inputs[0]); w.node_tree.links.new(mp.outputs[0], et.inputs[0]); mp.inputs['Rotation'].default_value[2] = math.radians(90)
  else:
      bg.inputs[0].default_value = (0.25, 0.17, 0.11, 1); bg.inputs[1].default_value = 0.6

  def emit_mat(name, col, strength):
      m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
      e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); e.inputs[1].default_value = strength
      o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); return m

  if island:
      # sea: a wide plane, deep blue, glossy, rippled by layered wave bumps
      bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, -1.4)); sea = bpy.context.object
      m = bpy.data.materials.new('sea'); m.use_nodes = True; nt = m.node_tree; P = nt.nodes['Principled BSDF']
      P.inputs['Roughness'].default_value = 0.18
      wv = nt.nodes.new('ShaderNodeTexWave'); wv.inputs['Scale'].default_value = 0.35; wv.inputs['Distortion'].default_value = 6; wv.inputs['Detail'].default_value = 4
      nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.5
      mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'ADD'; nt.links.new(wv.outputs['Fac'], mx.inputs[0]); nt.links.new(nz.outputs['Fac'], mx.inputs[1])
      bm = nt.nodes.new('ShaderNodeBump'); bm.inputs['Strength'].default_value = 0.35; nt.links.new(mx.outputs[0], bm.inputs['Height']); nt.links.new(bm.outputs[0], P.inputs['Normal'])
      cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = (0.015, 0.07, 0.16, 1); cr.color_ramp.elements[1].color = (0.05, 0.22, 0.36, 1); nt.links.new(wv.outputs['Fac'], cr.inputs[0]); nt.links.new(cr.outputs[0], P.inputs['Base Color'])
      sea.data.materials.append(m)
      # moon
      bpy.ops.mesh.primitive_uv_sphere_add(radius=9, location=bv([-60, 75, -190])); bpy.context.object.data.materials.append(emit_mat('moon', (1, 0.97, 0.88), 12))
      # lantern room glass
      bpy.ops.mesh.primitive_cylinder_add(radius=1.05, depth=1.7, location=bv([-3.5, 12.1, -9])); g = bpy.context.object
      gm = bpy.data.materials.new('glass'); gm.use_nodes = True; gp = gm.node_tree.nodes['Principled BSDF']; gp.inputs['Transmission Weight'].default_value = 1; gp.inputs['Roughness'].default_value = 0.05; gp.inputs['Base Color'].default_value = (0.85, 0.95, 1, 1); g.data.materials.append(gm)
      # beam: two long cones of soft additive light
      b = info['extra'].get('beam')
      if b and b['visible']:
          bm_ = bpy.data.materials.new('beam'); bm_.use_nodes = True; nt = bm_.node_tree; nt.nodes.clear()
          tr = nt.nodes.new('ShaderNodeBsdfTransparent'); em = nt.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = (1, 0.93, 0.7, 1)
          lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.6
          gr = nt.nodes.new('ShaderNodeTexGradient'); gr.gradient_type = 'LINEAR'; tco = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tco.outputs['Generated'], gr.inputs[0])
          inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; nt.links.new(lw.outputs['Facing'], inv.inputs[1])
          sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tco.outputs['Generated'], sep.inputs[0])
          fall = nt.nodes.new('ShaderNodeMath'); fall.operation = 'SUBTRACT'; fall.inputs[0].default_value = 1; nt.links.new(sep.outputs['Z'], fall.inputs[1])
          pw = nt.nodes.new('ShaderNodeMath'); pw.operation = 'POWER'; nt.links.new(fall.outputs[0], pw.inputs[0]); pw.inputs[1].default_value = 1.6
          m1 = nt.nodes.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; nt.links.new(inv.outputs[0], m1.inputs[0]); nt.links.new(pw.outputs[0], m1.inputs[1])
          mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; nt.links.new(m1.outputs[0], mul.inputs[0]); mul.inputs[1].default_value = 1.6 * b['k']
          nt.links.new(mul.outputs[0], em.inputs[1])
          ad = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(tr.outputs[0], ad.inputs[0]); nt.links.new(em.outputs[0], ad.inputs[1])
          out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(ad.outputs[0], out.inputs[0])
          for sd in (1, -1):
              bpy.ops.mesh.primitive_cone_add(radius1=0.25, radius2=3.2, depth=42, end_fill_type='NOTHING'); c = bpy.context.object
              c.data.materials.append(bm_); c.rotation_euler = (0, sd * math.pi / 2, 0)
              c.location = Vector((sd * 21, 0, 0)); c.visible_shadow = False
              piv = bpy.data.objects.new('piv', None); sc.collection.objects.link(piv); piv.location = bv(b['p']); c.parent = piv; piv.rotation_euler = (0, 0, b['rotY'])
      # far crowd: ONE mesh of billboards cut from the atlas and turned to the lens (built from arrays: 184 separate objects took ~20 s)
      far = info['extra'].get('far')
      if far and far['spots']:
          import numpy as np
          img = bpy.data.images.load(f'{D}/atlas.png'); row = 1 - far['turned']
          cr = np.array(cam.matrix_world.to_3x3() @ Vector((1, 0, 0))); cr[2] = 0; cr = cr / (np.linalg.norm(cr) or 1)
          W2, H0, H1 = 256 / 150 / 2, -18 / 150, 640 / 150 - 18 / 150
          sp = np.array([bv(p[:3]) for p in far['spots']]); cells = np.array([p[3] for p in far['spots']])
          N = len(sp); V = np.zeros((N, 4, 3)); up = np.array([0, 0, 1.0])
          for k, (sx, z0) in enumerate(((-1, H0), (1, H0), (1, H1), (-1, H1))): V[:, k] = sp + cr * (sx * W2) + up * z0
          uv0 = np.array([[0, 0], [1, 0], [1, 1], [0, 1]]); UV = np.zeros((N, 4, 2))
          for k in range(4): UV[:, k, 0] = (uv0[k, 0] + cells) / 8; UV[:, k, 1] = (uv0[k, 1] + row) / 2
          me = bpy.data.meshes.new('crowd'); me.vertices.add(N * 4); me.vertices.foreach_set('co', V.reshape(-1))
          me.loops.add(N * 4); me.loops.foreach_set('vertex_index', np.arange(N * 4, dtype=np.int32))
          me.polygons.add(N); me.polygons.foreach_set('loop_start', np.arange(0, N * 4, 4, dtype=np.int32)); me.polygons.foreach_set('loop_total', np.full(N, 4, dtype=np.int32))
          me.uv_layers.new(name='uv').data.foreach_set('uv', UV.reshape(-1)); me.update()
          m = bpy.data.materials.new('crowd'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
          t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; em = nt.nodes.new('ShaderNodeEmission'); em.inputs[1].default_value = 0.9
          tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'; tint.inputs[0].default_value = 1; tint.inputs[7].default_value = (0.78, 0.86, 0.97, 1)
          nt.links.new(t.outputs[0], tint.inputs[6]); nt.links.new(tint.outputs[2], em.inputs[0])
          tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader'); nt.links.new(t.outputs[1], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2])
          o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(mix.outputs[0], o.inputs[0]); me.materials.append(m)
          ob = bpy.data.objects.new('crowd', me); sc.collection.objects.link(ob); ob.visible_shadow = False
      # light fog for depth
      vol = bpy.data.materials.new('fog'); vol.use_nodes = True; nt = vol.node_tree; nt.nodes.remove(nt.nodes['Principled BSDF'])
      pv = nt.nodes.new('ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = 0.0012; pv.inputs['Color'].default_value = (0.55, 0.7, 0.85, 1)
      nt.links.new(pv.outputs[0], nt.nodes['Material Output'].inputs['Volume'])
      bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 20)); fc = bpy.context.object; fc.scale = (260, 260, 45); fc.data.materials.append(vol); fc.visible_shadow = False

  # ---- halos: small glowing bulbs (shared mesh data, one material per colour); the glare turns them into soft blooms
  import bmesh
  bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0); sph = bpy.data.meshes.new('halo'); bm.to_mesh(sph); bm.free()
  hm = {}; sph.materials.append(emit_mat('halo0', (1, 1, 1), 1))
  for h in info['halos']:
      col = h['c'][:3]; mx = max(col) or 1; key = tuple(round(c / mx, 1) for c in col) + (round(mx, 1),)
      if key not in hm: hm[key] = emit_mat('halo', tuple(c / mx for c in col), 25 * mx)
      o = bpy.data.objects.new('halo', sph); sc.collection.objects.link(o)
      o.location = bv(h['p']); o.scale = (max(0.03, h['s'] * 0.035),) * 3; o.visible_shadow = False
      o.material_slots[0].link = 'OBJECT'; o.material_slots[0].material = hm[key]

  # ---- the characters: real 3D bodies with a skeleton (char_rig.py), posed from the exported pose and placed where the card stood
  if info.get('figs'):
      sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
      import importlib, char_rig; importlib.reload(char_rig)
      for k, fig in enumerate(info['figs']):
          look = dict(fig['look']); look['_tex'] = os.path.join(D, 'tex_' + fig['tex'])
          look['_head'] = os.path.join(D, 'head_%d_%d' % (n, k))
          P = fig['pose']; ch = char_rig.Character(look, 'f%d' % k); ch.set_pose(P)
          for i, kind in enumerate(P.get('hold') or []):
              if kind: ch.hold(kind, 'L' if i == 0 else 'R')
          p = fig['pos']; ch.place(p[0], -p[2], fig['yaw'] + (math.pi if P.get('back') else 0.0))
          ch.arm.location.z = p[1]

  # ---- the figure cards and other unlit imports: rebuilt with our own nodes (colour straight to light, alpha from the texture), so the result
  #      does not depend on how a Blender version imports "unlit" materials; alpha also makes them cast cut-out shadows
  for m in list(bpy.data.materials):
      nt = m.node_tree
      if not nt or not any(nd.type == 'LIGHT_PATH' for nd in nt.nodes): continue
      tex = next((nd.image for nd in nt.nodes if nd.type == 'TEX_IMAGE' and nd.image), None)
      if tex is None: continue
      tex.alpha_mode = 'STRAIGHT'
      nt.nodes.clear()
      t = nt.nodes.new('ShaderNodeTexImage'); t.image = tex; t.interpolation = 'Linear'; t.extension = 'CLIP'
      tn = info.get('tint', [1, 1, 1]); mt = nt.nodes.new('ShaderNodeMix'); mt.data_type = 'RGBA'; mt.blend_type = 'MULTIPLY'; mt.inputs[0].default_value = 1.0
      mt.inputs[7].default_value = (min(1.2, tn[0] * 1.08), min(1.2, tn[1] * 1.08), min(1.2, tn[2] * 1.08), 1); nt.links.new(t.outputs['Color'], mt.inputs[6])
      em = nt.nodes.new('ShaderNodeEmission'); em.inputs[1].default_value = 1.0
      tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mx = nt.nodes.new('ShaderNodeMixShader'); out = nt.nodes.new('ShaderNodeOutputMaterial')
      ar = nt.nodes.new('ShaderNodeMapRange'); ar.inputs[1].default_value = 0.42; ar.inputs[2].default_value = 0.58; nt.links.new(t.outputs['Alpha'], ar.inputs[0])   # a firm edge: ink is opaque or absent
      nt.links.new(mt.outputs[2], em.inputs['Color']); nt.links.new(ar.outputs[0], mx.inputs['Fac'])
      nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(em.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs['Surface'])
      try: m.surface_render_method = 'DITHERED'
      except Exception: pass
      try: m.blend_method = 'HASHED'; m.shadow_method = 'HASHED'
      except Exception: pass

  # ---- render
  if ENGINE == 'CYCLES':
    sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = not os.environ.get('NODENOISE'); cy.max_bounces = 6; cy.volume_bounces = 0; cy.transparent_max_bounces = 16
    try:
      cy.device = 'GPU'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'CUDA'; pr.get_devices()
      for d in pr.devices: d.use = True
      print('RENDER DEVICES:', [(d.name, d.type, d.use) for d in pr.devices])
    except Exception: cy.device = 'CPU'
  else:
    for name in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
      try: sc.render.engine = name; break
      except TypeError: pass
    for k, v in (('taa_render_samples', SPP), ('use_raytracing', True), ('use_gtao', True), ('use_soft_shadows', True)):
      try: setattr(sc.eevee, k, v)
      except Exception: pass
  sc.view_settings.view_transform = 'Standard'
  try: sc.view_settings.look = 'None'
  except Exception: pass
  sc.view_settings.exposure = 0.0
  sc.use_nodes = True
  try:
      tree = sc.compositing_node_group if hasattr(sc, 'compositing_node_group') else sc.node_tree
  except Exception: tree = None
  if tree is None:
      tree = bpy.data.node_groups.new('comp', 'CompositorNodeTree'); sc.compositing_node_group = tree
  for nd in list(tree.nodes): tree.nodes.remove(nd)
  rl = tree.nodes.new('CompositorNodeRLayers')
  gl = tree.nodes.new('CompositorNodeGlare')
  try: gl.glare_type = 'FOG_GLOW'; gl.threshold = 1.0; gl.size = 7
  except Exception:
      try: gl.inputs['Type'].default_value = 'Fog Glow'; gl.inputs['Threshold'].default_value = 1.0
      except Exception: pass
  tree.links.new(rl.outputs['Image'], gl.inputs[0] if not hasattr(gl.inputs, 'get') or 'Image' not in gl.inputs else gl.inputs['Image'])
  try:
      outn = tree.nodes.new('CompositorNodeComposite'); tree.links.new(gl.outputs[0], outn.inputs[0])
  except Exception:
      outn = tree.nodes.new('NodeGroupOutput'); tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor'); tree.links.new(gl.outputs[0], outn.inputs[0])
  sc.render.filepath = f'{OUT}/{n:05d}.png'
  bpy.ops.render.render(write_still=True)
  print('done', n)


for n in range(FIRST, LAST + 1):
  if n in ALL and not os.path.exists(f'{OUT}/{n:05d}.png'): render_frame(n)
