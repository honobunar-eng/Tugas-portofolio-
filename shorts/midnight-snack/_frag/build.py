import re,sys
P=open('/home/user/Tugas-portofolio-/shorts/phone/main.js').read().split('\n')
L=lambda a,b: '\n'.join(P[a-1:b])
frag=lambda n: open(f'/home/user/Tugas-portofolio-/shorts/midnight-snack/_frag/{n}').read()
head=L(1,357)
head=head.replace('// "The Fake Call" (phone): a 54 s vertical Short in three.js, timed to audio/voice.mp3.','// "The Guy Who Kept Hiding Food From Himself": a 64 s vertical Short in three.js, timed to audio/voice.mp3.')
head=head.replace("import { SPEC,","import { RIG, roll } from './rig.js';\nimport { SPEC,",1)
i=head.index("['street_lamp_02'"); j=head.index(".forEach(model);",i)+len(".forEach(model);")
head=head[:i]+"['potted_plant_01', 'vintage_video_camera', 'vintage_electric_kettle', 'bananas', 'food_apple_01', 'wall_clock', 'dining_table', 'dining_chair_02', 'old_bed_frame', 'desk_lamp_arm_01', 'wooden_bowl_01', 'side_table_01', 'modern_ceiling_lamp_01'].forEach(model);"+head[j:]
head=re.sub(r"LOADS\.push\(gltfLoader\.loadAsync\('\./assets/models/ferrari\.glb'\).*\n","",head)
head=head.replace("tilt: { value: 0 }, texel:","tilt: { value: 0 }, gain: { value: new THREE.Vector3(1, 1, 1) }, lift: { value: 0.07 }, cctv: { value: 0 }, time: { value: 0 }, dof: { value: 0 }, dofY: { value: 0.5 }, texel:")
head=head.replace("uniform float k, flash, whip, tilt; uniform vec2 texel, wdir;","uniform float k, flash, whip, tilt, lift, cctv, time, dof, dofY; uniform vec3 gain; uniform vec2 texel, wdir; float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }")
head=head.replace("float ty = tilt * smoothstep(.12, .5, abs(vUv.y - .5));","float ty = max(tilt * smoothstep(.12, .5, abs(vUv.y - .5)), dof * smoothstep(.1, .38, abs(vUv.y - dofY)));")
head=head.replace("c = c * .86 + .07;   // lifted blacks: the references never crush shadows","c *= gain; c = c * (1. - 2. * lift) + lift;   // lifted blacks: the references never crush shadows\n      if (cctv > .5) { float l = pow(dot(c, vec3(.3, .59, .11)), .85) * 1.3; vec3 g = vec3(.2, 1., .3) * l; g *= .88 + .12 * sin(vUv.y * 2260.); g += (hsh(vUv * vec2(720., 1280.) + time) - .5) * .17; g *= 1. - .85 * smoothstep(.4, .95, length((vUv - .5) * vec2(1., 1.3))); c = g; }")
for need in ["uniform float k, flash, whip, tilt, lift","float ty = max(","c *= gain;"]: assert need in head, need
DRAW=L(734,815)
assert "camera.rotateZ(0.008 * hr);" in DRAW
DRAW=DRAW.replace("camera.rotateZ(0.008 * hr);","camera.rotateZ(0.008 * hr); if (s.roll) camera.rotateZ(s.roll(p));")
DRAW=DRAW.replace("  if (s.set === 'street') crowd(set, s, i, t);\n","")
TAIL=L(943,len(P))
TAIL=re.sub(r"  \{ let j = i, e = i; while \(SHOTS\[j\]\.cut.*\n","  { const m = SETS[SHOTS[i].set].mood; renderer.toneMappingExposure = (m?.exp ?? 1.3) * (0.97 + 0.06 * clamp01((T - s.start) / s.dur));\n    mixMat.uniforms.gain.value.set(...(m?.gain ?? [1, 1, 1])); mixMat.uniforms.lift.value = m?.lift ?? 0.07; mixMat.uniforms.cctv.value = s.cctv ? 1 : 0; mixMat.uniforms.time.value = (T * 7.3) % 50;\n    mixMat.uniforms.dof.value = s.dof ?? 0; mixMat.uniforms.dofY.value = s.dofY ?? 0.5; }\n",TAIL)
assert "mixMat.uniforms.cctv.value" in TAIL
TAIL=TAIL.replace("mixMat.uniforms.tilt.value = T < 2.4 ? 1 - T / 2.4 : 0;","mixMat.uniforms.tilt.value = 0;")
TAIL=TAIL.replace("bedGain.gain.value = 0.05;","bedGain.gain.value = 0;")
HUD='''function drawHud(T) {   // the night-vision camera's overlay: name, timecode, a blinking REC
  const s = SHOTS[shotAt(T)]; if (!s.cctv) return;
  const sec = Math.max(0, Math.floor(T - 50.62)); cctx.save(); cctx.font = `700 ${Math.round(24 * SCALE)}px "DejaVu Sans Mono", monospace`; cctx.textBaseline = 'top'; cctx.fillStyle = '#d8ffd8'; cctx.shadowColor = '#000'; cctx.shadowBlur = 4 * SCALE;
  cctx.fillText('CAM 01  NIGHT', 28 * SCALE, 40 * SCALE); cctx.fillText('00:00:' + String(sec % 60).padStart(2, '0'), 28 * SCALE, 72 * SCALE);
  if ((T * 1.4) % 1 < 0.65) { cctx.fillStyle = '#ff3030'; cctx.beginPath(); cctx.arc(W - 120 * SCALE, 54 * SCALE, 9 * SCALE, 0, 7); cctx.fill(); cctx.fillStyle = '#d8ffd8'; cctx.fillText('REC', W - 100 * SCALE, 42 * SCALE); }
  cctx.restore();
}
function drawCaption(T) {
  cctx.clearRect(0, 0, W, H); drawChip(T); drawHud(T);'''
old="function drawCaption(T) {\n  cctx.clearRect(0, 0, W, H); drawChip(T);"
assert old in TAIL
TAIL=TAIL.replace(old,HUD)
out=[head, frag('A_materials.js'), L(358,358), L(359,366), frag('B1_common.js'), frag('B2_kitchen.js'), frag('B3_rooms.js'), L(716,723), DRAW, frag(sys.argv[1]), TAIL, frag('D_info.js')]
open('/home/user/Tugas-portofolio-/shorts/midnight-snack/main.js','w').write('\n'.join(out))
