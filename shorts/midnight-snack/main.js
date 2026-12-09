// "The Guy Who Kept Hiding Food From Himself": a 64 s vertical Short in three.js, timed to audio/voice.mp3.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { RIG, roll } from './rig.js';
import { SPEC, headTexture, bodyTexture, drawDecals, rigPoints, drawCharacter, defaultPose, lerpPose, evalClip, walkPose, POSES, SHAPES as CSHAPES, LH_LOOKS, PASSENGER_LOOKS } from './character.js';

const q = new URLSearchParams(location.search);
const RENDER = q.has('render');
const SCALE = parseFloat(q.get('scale') || '1');
const W = Math.round(720 * SCALE), H = Math.round(1280 * SCALE), FPS = 30;
const DISSOLVE = 0.2;     // 6 frames, like the reference Shorts

// ---------------------------------------------------------------- renderer
const stage = document.getElementById('stage');
stage.style.setProperty('--w', W + 'px');
stage.style.setProperty('--h', H + 'px');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false;   // counted per output frame (seek), see drawInfo   // drawn once per shot frame, not again for every pass and mirror
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
stage.appendChild(renderer.domElement);
const capCanvas = document.createElement('canvas');
capCanvas.width = W; capCanvas.height = H;
stage.appendChild(capCanvas);
const cctx = capCanvas.getContext('2d');

const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 500);
// each shot: render -> ambient occlusion (soft contact darkening) -> bloom (lamp glow), in half float
function shotComposer() {
  const c = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
  c.renderToScreen = false;
  c.rp = new RenderPass(null, camera); c.addPass(c.rp);
  c.ao = new GTAOPass(null, camera, W, H, undefined, { radius: 0.5, distanceExponent: 1.5, thickness: 1, scale: 1.2, samples: 8 });
  c.ao.updatePdMaterial({ samples: 8 });   // AO was ~45 % of a frame; 8 GTAO + 4 denoise taps look the same at half res
  c.ao.blendIntensity = 0.7; c.addPass(c.ao);
  const aoSize = c.ao.setSize.bind(c.ao); c.ao.setSize = (w, h) => aoSize(w / 2, h / 2);   // AO is soft: half resolution is enough
  c.ao.setSize(W, H);
  // halo sprites and face decals are see-through: keep them out of the AO depth/normal pass
  // figure cards go in as flat, camera-facing cut-outs: the set behind them no longer darkens their faces
  c.ao._overrideVisibility = function () {
    this.scene.traverse(o => {
      if (o.userData.aoMat && o.visible) { o.userData.mat = o.material; o.material = o.userData.aoMat; return; }
      if ((o.isSprite || o.isPoints || o.isLine || o.isReflector || o.material?.transparent || o.userData.noAO) && o.visible) { o.visible = false; this._visibilityCache.push(o); }
    });
  };
  const aoRestore = c.ao._restoreVisibility.bind(c.ao);
  c.ao._restoreVisibility = function () { this.scene.traverse(o => { if (o.userData.aoMat && o.material === o.userData.aoMat) o.material = o.userData.mat; }); aoRestore(); };
  const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.4, 0.5, 1.6);   // only bulbs pass 1.6, not the 1.3 heads
  const bloomSize = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bloomSize(w / 2, h / 2);   // glow is blurry anyway
  c.addPass(bloom); c.bloom = bloom;
  return c;
}
const rtA = shotComposer(), rtB = shotComposer();
window.PIPE = { rtA, rtB, renderer };
// a NaN in the HDR buffer turns the whole frame black on some GPUs: render_fast draws such a frame again without AO and bloom
window.safeMode = on => { for (const c of [rtA, rtB]) c.ao.enabled = c.bloom.enabled = !on; };   // for profiling
const mixMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: null }, b: { value: null }, k: { value: 0 }, flash: { value: 0 }, whip: { value: 0 }, wdir: { value: new THREE.Vector2(1, 0) }, tilt: { value: 0 }, gain: { value: new THREE.Vector3(1, 1, 1) }, lift: { value: 0.07 }, cctv: { value: 0 }, time: { value: 0 }, dof: { value: 0 }, dofY: { value: 0.5 }, texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D a, b; uniform float k, flash, whip, tilt, lift, cctv, time, dof, dofY; uniform vec3 gain; uniform vec2 texel, wdir; float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } varying vec2 vUv;
    vec4 raw(vec2 uv){ return mix(texture2D(a, uv), texture2D(b, uv), k); }
    vec4 at(vec2 o){ return raw(vUv + o * texel); }
    void main(){
      float ty = max(tilt * smoothstep(.12, .5, abs(vUv.y - .5)), dof * smoothstep(.1, .38, abs(vUv.y - dofY)));   // tilt-shift: the picture goes soft toward the top and bottom edges (aerial shots read as a miniature)
      if (whip > .001 || ty > .01) {
        vec4 m = vec4(0.);
        for (int j = 0; j < 20; j++) { float f = float(j) / 19. - .5; m += raw(vUv + wdir * whip * .24 * f + vec2(0., f * ty * .05)); }   // whip pan: a directional blur that hides the join
        m /= 20.; gl_FragColor = vec4(m.rgb, 1.);
      } else {
      vec4 m = at(vec2(0.));
      // unsharp mask: the references are much crisper than a plain WebGL render
      vec4 blur = (at(vec2(1., 0.)) + at(vec2(-1., 0.)) + at(vec2(0., 1.)) + at(vec2(0., -1.))) * .25;
      gl_FragColor = vec4(max(m.rgb + (m.rgb - blur.rgb) * 0.45, 0.), 1.); }
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), flash);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 0.98);
      c = (c - .5) * 1.02 + .5 - .03;
      vec2 v = (vUv - .5) * vec2(1., .8);
      c *= 1. - .4 * dot(v, v);
      c *= gain; c = c * (1. - 2. * lift) + lift;   // lifted blacks: the references never crush shadows
      if (cctv > .5) { float l = pow(dot(c, vec3(.3, .59, .11)), .85) * 1.3; vec3 g = vec3(.2, 1., .3) * l; g *= .88 + .12 * sin(vUv.y * 2260.); g += (hsh(vUv * vec2(720., 1280.) + time) - .5) * .17; g *= 1. - .85 * smoothstep(.4, .95, length((vUv - .5) * vec2(1., 1.3))); c = g; }
      gl_FragColor.rgb = clamp(c, 0., 1.);
    }`,
  depthTest: false, depthWrite: false,
});
const quadScene = new THREE.Scene();
quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mixMat));
const quadCam = new THREE.Camera();

// ---------------------------------------------------------------- materials & helpers
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = a => a[Math.floor(rnd() * a.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.redraw = (...a) => { draw(c.getContext('2d'), w, h, ...a); tex.needsUpdate = true; };
  tex.redraw();
  return tex;
}

let env;
const ENV = () => env ??= new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

// ---------------------------------------------------------------- loading (all assets are Poly Haven CC0, fonts OFL)
const LOADS = [];
const texLoader = new THREE.TextureLoader(), gltfLoader = new GLTFLoader();
const font = (name, url) => LOADS.push(new FontFace(name, `url(${url})`).load().then(f => document.fonts.add(f)));
font('Caveat', './assets/fonts/Caveat.ttf'); font('Rye', './assets/fonts/Rye.ttf');
function tex(url, { srgb = true, rep = [1, 1] } = {}) {
  let ok; LOADS.push(new Promise(r => ok = r));
  const t = texLoader.load(url, ok, undefined, ok);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// PBR surface from a Poly Haven texture set: diffuse, OpenGL normal, ARM (G = roughness, B = metalness)
function pbr(name, rep = [1, 1], { color = '#ffffff', normal = 0.4, rough = 1, metal = 0, side } = {}) {   // gentle relief: their sets read as clean colour fields
  const b = `./assets/tex/${name}_`, arm = tex(b + 'arm.jpg', { srgb: false, rep });
  return new THREE.MeshStandardMaterial({ map: tex(b + 'diff.jpg', { rep }), normalMap: tex(b + 'nor_gl.jpg', { srgb: false, rep }), normalScale: new THREE.Vector2(normal, normal),
    roughnessMap: arm, roughness: rough, metalnessMap: arm, metalness: metal, color, ...(side && { side }) });
}
const MODELS = {};
gltfLoader.setDRACOLoader(new DRACOLoader().setDecoderPath('./node_modules/three/examples/jsm/libs/draco/gltf/'));
const TRI_BUDGET = 90000;   // hero tier: scanned props keep their full detail (the heaviest is ~86k triangles)
const simplifier = new SimplifyModifier();
async function toBudget(root) {
  const list = []; root.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3; if (tris <= TRI_BUDGET) continue;
    try { o.geometry = await simplifier.modify(g, Math.floor(g.attributes.position.count * (1 - TRI_BUDGET / tris))); } catch (e) { console.warn('simplify failed', e.message); } }
}
const model = name => LOADS.push(gltfLoader.loadAsync(`./assets/models/${name}/${name}_1k.gltf`).then(async g => { await toBudget(g.scene); MODELS[name] = g.scene; }));
['potted_plant_01', 'vintage_video_camera', 'vintage_electric_kettle', 'bananas', 'food_apple_01', 'wall_clock', 'dining_table', 'dining_chair_02', 'old_bed_frame', 'desk_lamp_arm_01', 'wooden_bowl_01', 'side_table_01', 'modern_ceiling_lamp_01'].forEach(model);
// a placed copy; s in world units per metre (a figure is ~2.2 units, so ~1.2 units per metre)
function place(name, parent, p, ry = 0, s = 1.25) {
  const m = MODELS[name].clone(true);
  m.position.set(...p); m.rotation.y = ry; m.scale.setScalar(s);
  m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  parent.add(m); return m;
}

// a model scaled to a height (world units) and set down with its centre at x,z and its base at y
function prop(name, parent, x, z, h, ry = 0, y = 0) {
  const m = MODELS[name].clone(true); m.rotation.y = ry; m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m), k = h / (b.max.y - b.min.y); m.scale.setScalar(k); m.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(m); m.position.set(x - (b2.min.x + b2.max.x) / 2, y - b2.min.y, z - (b2.min.z + b2.max.z) / 2);
  m.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); parent.add(m); return m;
}

// ---------------------------------------------------------------- 2D figures (character rig from character-lab)
// Each figure is a card parallel to the image plane, redrawn every frame by drawCharacter: a 2D skeleton with
// pose-to-pose easing, 3/4 turns, shading from the set's key light, textured hair and hats.
const FOOT = 0.12, FW = 2.8, FH = 4.2;            // card size in world units, feet FOOT above its lower edge
const PEOPLE = [], GLINTS = [], WHITE = new THREE.Color(1, 1, 1);
const blobTex = canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.55, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
});
const BOOST = 1.56;   // card colours go through the same exposure and grade as the set

function figure(look = {}, { lod = 1 } = {}) {
  const px = Math.round(400 * Math.max(1, SCALE) * lod);   // crisp in close-ups, where heads fill half the frame
  const cv = document.createElement('canvas'); cv.width = Math.round(FW * px); cv.height = Math.round(FH * px);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide });
  mat.color.setScalar(BOOST);
  const g = new THREE.Group();
  const card = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), mat);
  card.position.y = FH / 2 - FOOT; card.renderOrder = 2; g.add(card);
  card.userData.aoMat = new THREE.ShaderMaterial({ uniforms: { map: { value: t } }, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ if (texture2D(map, vUv).a < .5) discard; gl_FragColor = vec4(.5, .5, 1., 1.); }' });
  card.userData.aoMat.allowOverride = false;
  card.castShadow = true;   // the drawn silhouette casts a soft shadow on the set, like the references
  card.customDepthMaterial = new THREE.MeshDepthMaterial({ map: t, alphaTest: 0.5, depthPacking: THREE.RGBADepthPacking });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.75), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; g.add(blob);
  const head = new THREE.Object3D(); head.position.y = 2.27; head.scale.setScalar(0.49 / 0.42); g.add(head);
  const u = g.userData = { lod, cv, ctx: cv.getContext('2d'), tex: t, mat, card, blob, head, px, look, phase: rnd() * 10, light: [-0.6, 0.8] };
  u.reset = () => { u.pose = defaultPose(); return u.pose; };
  u.reset();
  PEOPLE.push(g);
  return g;
}
// head height above the feet for a pose, the way drawCharacter places it (for the camera before the card is drawn)
function headY(look, P) {
  const SH = CSHAPES[look.shape || 'bean'], hip = lerp(1.1 * SH.leg, 0.62, P.sit) + P.bob;
  return hip + 0.9 * SH.h * (1 - P.squash) - 0.1 + 0.37;
}
// nobody is ever still: a slow breath in the head, a sway in the torso, a little drift in both arms, each figure on its own phase
function alive(g, T) {
  const u = g.userData, p = u.pose, ph = u.phase || 0, sp = clamp01((p.mouth || 0) / 0.4);   // sp: how hard this figure is talking right now
  u.pose = { ...p, hb: (p.hb || 0) + 0.014 * Math.sin(T * 2.3 + ph) + sp * 0.03 * Math.abs(Math.sin(T * 5.6 + ph)),   // breath, and a nod on every stressed syllable
    tilt: p.tilt + 0.035 * Math.sin(T * 0.9 + ph * 1.7) + sp * 0.04 * Math.sin(T * 3.1 + ph), lean: p.lean + 0.02 * Math.sin(T * 1.2 + ph * 0.7) + sp * 0.02 * Math.sin(T * 2.2 + ph),
    squash: p.squash + 0.012 * Math.sin(T * 1.4 + ph * 2.1),   // a slow weight shift
    arms: p.arms.map((a, i) => ({ a: a.a + 0.07 * Math.sin(T * 1.6 + ph + i * 1.9) + (a.a < 0.7 ? sp * 0.45 * Math.sin(T * 4.1 + i * 2.3 + ph) : 0), e: a.e + 0.09 * Math.sin(T * 2.1 + ph * 1.3 + i) + (a.a < 0.7 ? sp * 0.3 * Math.sin(T * 4.7 + i) : 0) })) };   // talking hands
}
function drawFigure(g, T) {
  const u = g.userData, c = u.ctx, px = u.px, cw = u.cv.width, ch = u.cv.height;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cw, ch);
  const r = drawCharacter(c, u.look, u.pose, { x: cw / 2, y: ch - FOOT * px, px, T, phase: u.phase, light: u.light, noShadow: true, key: u.cl?.key, fill: u.cl?.fill });
  u.hands = r.hands;
  u.tex.needsUpdate = true;
  u.blob.material.opacity = u.pose.alpha;
}

// acting: P(base, overrides) builds a pose from the library; act() eases through keys [t, pose, ease?]
const P = (base, o = {}) => {
  const p = lerpPose(POSES[base] || POSES.idle, POSES[base] || POSES.idle, 0); const { arms, legs, ...r } = o; Object.assign(p, r);
  arms?.forEach((x, i) => x && (p.arms[i] = { ...p.arms[i], ...x })); legs?.forEach((x, i) => x && (p.legs[i] = { ...p.legs[i], ...x })); return p;
};
// startle: every time the face turns to 'shock' the head pops up and settles in two damped bounces, the body dips a little
const startle = (keys, t) => { let hb = 0, dip = 0; keys.forEach(([kt, pose], i) => { if (pose.face === 'shock' && (i === 0 || keys[i - 1][1].face !== 'shock') && t >= kt) { const d = t - kt, e = Math.exp(-6.5 * d); hb += 0.17 * e * Math.sin(d * 13.5); dip += 0.03 * e * Math.cos(d * 13.5); } }); return [hb, dip]; };
const act = (g, t, keys) => { const p = { ...evalClip(keys.map(([kt, pose, ease]) => ({ t: kt, pose, ease })), t) }, [hb, dip] = startle(keys, t); p.hb = hb; p.squash += Math.max(0, dip); g.userData.pose = p; return p; };
// 2-bone reach: the hand i goes to a world point, k blends it in over the authored pose (solved per frame once the camera is known)
const reachTo = (g, i, p, k = 1) => { (g.userData.reach ??= []).push({ i, p, k }); };
const _rt = new THREE.Vector3();
function applyReach(g, camRight) {
  const R = g.userData.reach; if (!R) return; g.userData.reach = null;
  const P = g.userData.pose, L = g.userData.look, S = SPEC; g.getWorldPosition(_wp);
  for (const { i, p, k } of R) {
    if (k <= 0) continue;
    const rp = rigPoints(L, P), s = rp.arms[i].s, sd = i ? 1 : -1;
    if (!p.rel) _rt.set(p[0] - _wp.x, p[1] - _wp.y, p[2] - _wp.z);
    const tx = p.rel ? rp.head[0] + p.rel[0] : _rt.dot(camRight), ty = p.rel ? rp.head[1] + p.rel[1] : _rt.y;
    let dx = tx - s[0], dy = ty - s[1], D = Math.hypot(dx, dy); const A = S.UPPER, B = S.FORE;
    D = Math.min(Math.max(D, 0.08), A + B - 0.012); const th = Math.atan2(sd * dx, -dy);
    const al = Math.acos(Math.max(-1, Math.min(1, (A * A + D * D - B * B) / (2 * A * D)))), ga = Math.acos(Math.max(-1, Math.min(1, (A * A + B * B - D * D) / (2 * A * B))));
    let best = null;
    for (const m of [-1, 1]) { const a = th + m * al, e = -m * (Math.PI - ga), ey = s[1] - Math.cos(a) * A; if (!best || ey < best.ey) best = { a, e, ey }; }   // the elbow hangs low
    const a0 = P.arms[i], a1 = best.a - rp.lean * sd;
    P.arms[i] = { a: a0.a + (a1 - a0.a) * k, e: a0.e + (best.e - a0.e) * k };
  }
}
const walkTo = (g, t, base, speed = 1, stride = 1) => { g.userData.pose = walkPose(t * speed, base, stride); return g.userData.pose; };

// ---------------------------------------------------------------- set helpers
const GOLD = { color: '#d9a94a', metalness: 0.85, roughness: 0.32 };
let haloTex;
const HALO = () => haloTex ??= canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,240,200,.55)'); g.addColorStop(1, 'rgba(255,200,120,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
});
function halo(parent, p, size = 0.6, color = '#ffd58a', k = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color: new THREE.Color(color).multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.position.set(...p); s.scale.setScalar(size); parent.add(s); return s;
}
function bulb(parent, p, r = 0.06, color = '#fff1c8', k = 3.2) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
  m.position.set(...p); parent.add(m); return m;
}
function plight(parent, p, color = '#ffb866', intensity = 3, dist = 8, shadow = false) {
  const l = new THREE.PointLight(color, intensity, dist, 1.6); l.position.set(...p); parent.add(l);
  if (shadow) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; }
  return l;
}
function plane(parent, w, h, mat, p, r = [0, 0, 0], segs = [1, 1]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, ...segs), mat); m.position.set(...p); m.rotation.set(...r); m.receiveShadow = true; parent.add(m); return m;
}
function block(parent, w, h, d, mat, p, r = [0, 0, 0]) {
  const bv = Math.min(0.035, Math.min(w, h, d) * 0.18), m = new THREE.Mesh(bv > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, bv) : new THREE.BoxGeometry(w, h, d), mat); m.position.set(...p); m.rotation.set(...r); m.castShadow = m.receiveShadow = true; parent.add(m); return m;   // medium tier: every box gets a small bevel, so it catches light like the modelled props
}
// UVs of a box in world units, so a tiled texture keeps its scale on every face
function worldUV(geo, k = 1) {
  geo.computeBoundingBox(); const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    uv.setXY(i, (nx > 0.5 ? z : x) * k, (ny > 0.5 ? z : y) * k);
  }
  return geo;
}
// velvet drape: a plane folded by sines, hanging straight
function drape(parent, w, h, mat, p, ry = 0, folds = 2.4, depth = 0.22, sweep = 0) {
  const g = new THREE.PlaneGeometry(w, h, Math.round(w * 12), 24), pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), v = 1 - (y / h + 0.5);
    pos.setZ(i, Math.sin(x * folds) * depth * (0.7 + 0.3 * Math.sin(x * 0.7 + 1)) + Math.sin(x * folds * 2.3 + 1) * depth * 0.25);
    pos.setX(i, x + sweep * v * v * (x / w + 0.5) * w * 0.5);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.position.set(...p); m.rotation.y = ry; m.receiveShadow = m.castShadow = true; parent.add(m); return m;
}

// Glass: a fresnel rim, two vertical highlight streaks and a hot spot on the dome, the way the references draw glass
function glassMat(a = 0.06) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { a: { value: a }, fade: { value: 1 } },
    vertexShader: `varying vec3 vN, vV; varying float vY;
      void main(){ vec4 p = vec4(position, 1.); vec3 n = normal;
        #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * p; vN = normalize(normalMatrix * n); vV = -mv.xyz; vY = position.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float a, fade; varying vec3 vN, vV; varying float vY;
      void main(){
        vec3 n = normalize(vN), v = normalize(vV); if (!gl_FrontFacing) n = -n;
        float f = 1. - abs(dot(n, v)), rim = pow(f, 2.6);
        float s1 = smoothstep(.42, .5, n.x) * smoothstep(.66, .56, n.x), s2 = smoothstep(-.78, -.72, n.x) * smoothstep(-.6, -.66, n.x);
        float dome = smoothstep(.8, .95, n.y) * .8;
        float hi = (s1 + .5 * s2) * (gl_FrontFacing ? 1. : .35) + dome;
        vec3 c = mix(vec3(.75, .88, 1.), vec3(1.), rim) * (1. + hi * 1.2);
        gl_FragColor = vec4(c, clamp(a + rim * .75 + hi * .75, 0., 1.) * fade);
      }`,
  });
}
// cloche bell profile (radius, height) for a lathe; the big stage bell is this scaled up
// smoke puffs for the vanishing: soft sprites that swell and fade
const SMOKE = () => smokeTex ??= canvasTex(128, 128, (c, w, h) => {
  for (let k = 0; k < 7; k++) { const x = w * (0.3 + 0.4 * rnd()), y = h * (0.3 + 0.4 * rnd()), r = w * (0.18 + 0.12 * rnd());
    const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); }
});
let smokeTex;
function smoke(parent, n = 14, spread = 0.9) {
  const g = new THREE.Group(); parent.add(g);
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SMOKE(), color: '#f4eee6', transparent: true, depthWrite: false }));
    s.userData = { a: rnd() * Math.PI * 2, r: spread * (0.3 + 0.7 * rnd()), y: 0.2 + rnd() * 2, d: rnd() * 0.25 }; g.add(s);
  }
  g.update = k => g.children.forEach(s => { const u = s.userData, q = clamp01((k - u.d) / 0.75);
    s.position.set(Math.cos(u.a) * u.r * (0.4 + q), u.y + q * 0.5, Math.sin(u.a) * u.r * (0.4 + q) * 0.6); s.scale.setScalar(0.6 + q * 1.6); s.material.opacity = Math.sin(Math.PI * q) * 0.9; });
  g.update(0); return g;
}
function glint(parent, p, size = 0.3) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR(), color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.position.set(...p); s.userData = { size, phase: rnd() * 6 }; s.scale.setScalar(size); parent.add(s); GLINTS.push(s); return s;
}
let starTex;
const STAR = () => starTex ??= canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,250,230,.6)'); g.addColorStop(0.4, 'rgba(255,240,200,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w * 0.53, h / 2); c.lineTo(w / 2, h); c.lineTo(w * 0.47, h / 2); c.fill(); c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w / 2, h * 0.53); c.lineTo(w, h / 2); c.lineTo(w / 2, h * 0.47); c.fill();
});

// rival's study: a cork board of the magician's posters and failed theories, a desk of papers, a year calendar
const wallpaper = (a, b) => { const t = canvasTex(256, 256, (c, w, h) => { c.fillStyle = a; c.fillRect(0, 0, w, h); c.fillStyle = b; for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 22, h);
  c.fillStyle = 'rgba(255,255,255,.08)'; for (let y = 16; y < h; y += 64) for (let x = 43; x < w; x += 64) { c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); } }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
// ---- surfaces for the home (Poly Haven CC0 textures; everything else is plain painted colour)
const SURF = {
  floorWood: pbr('brown_planks_03', [3.2, 2.4], { normal: 0.5, side: THREE.DoubleSide }),
  floorWood2: pbr('brown_planks_03', [2.6, 2.0], { normal: 0.5, side: THREE.DoubleSide }),
  tiles: pbr('brown_floor_tiles', [4.2, 3.0], { normal: 0.5, side: THREE.DoubleSide }),
  wallBlue: pbr('blue_plaster_wall', [1, 1], { normal: 0.25, side: THREE.DoubleSide }),
  wallBeige: pbr('beige_wall_001', [1, 1], { normal: 0.25, side: THREE.DoubleSide }),
  darkWood: pbr('dark_wood', [1, 1], { normal: 0.4 }),
};

await Promise.all(LOADS); await document.fonts.ready;   // models are measured and fonts drawn while the sets are built
// ---------------------------------------------------------------- sets
const SETS = {};
function makeSet(name, build) { const scene = new THREE.Scene(); const set = { scene, reset() { }, frame() { } }; build(set, scene); SETS[name] = set; return set; }
const fitModel = (name, len) => { const m = MODELS[name]; const b = new THREE.Box3().setFromObject(m), s = new THREE.Vector3(); b.getSize(s); return len / Math.max(s.x, s.z); };
const TAU = Math.PI * 2, SANS = '"DejaVu Sans", Arial, sans-serif';
const C3 = h => new THREE.Color(h);
const mstd = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const mbas = (color, k = 1) => new THREE.MeshBasicMaterial({ color: C3(color).multiplyScalar(k) });
// ================================================================ the home: shared helpers
const k_uv = 0.26;
function wallRect(parent, mat, ax, az, bx, bz, y0, y1, s0 = 0) {   // a wall piece from (ax,az) to (bx,bz); uv in world units so every piece of one wall carries the same texture scale
  const L = Math.hypot(bx - ax, bz - az), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([s0 * k_uv, y0 * k_uv, (s0 + L) * k_uv, y0 * k_uv, (s0 + L) * k_uv, y1 * k_uv, s0 * k_uv, y1 * k_uv], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
function floorPlane(parent, mat, x0, x1, z0, z1, y = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; parent.add(m); return m;
}
function ceilingPlane(parent, color, x0, x1, z0, z1, y) {   // seen from below only; from above (the aerial shots) you look straight into the room, but it still blocks the sun
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mstd(color, { side: THREE.BackSide, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
const cyl = (parent, r, h, mat, p, o = {}) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(o.rt ?? r, r, h, o.seg ?? 20), mat); m.position.set(...p); if (o.r) m.rotation.set(...o.r); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
const ball = (parent, r, mat, p, s = [1, 1, 1]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat); m.position.set(...p); m.scale.set(...s); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
const paint = (c, o = {}) => mstd(c, { roughness: 0.62, ...o });
const brass = () => mstd('#d4a64a', { metalness: 0.9, roughness: 0.3 });
const steel = () => mstd('#aab2bb', { metalness: 0.85, roughness: 0.35 });
const noteTex = (lines, { w = 512, h = 640, bg = '#f6f1de', ink = '#2b2f55', size = 62, rule = true, title } = {}) => canvasTex(w, h, (c) => {
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  if (rule) { c.strokeStyle = 'rgba(80,110,170,.28)'; c.lineWidth = 2; for (let y = 90; y < h; y += size * 0.92) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }
  c.fillStyle = ink; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  let y = 78; if (title) { c.font = `700 ${size * 1.05}px Caveat, cursive`; c.fillText(title, 34, y); y += size * 1.0; }
  c.font = `600 ${size}px Caveat, cursive`; for (const l of lines) { c.fillText(l, 34, y); y += size * 0.92; }
});
const labelTex = (text, bg, fg, w = 256, h = 128, size = 52, font = '"Arial Black", Arial, sans-serif') => canvasTex(w, h, (c) => {
  c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.font = `900 ${size}px ${font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 2);
});

// the sky behind the windows: a golden morning with hills and a low sun, and a starry night with a moon
const skyTex = kind => canvasTex(1024, 512, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  if (kind === 'morning') { g.addColorStop(0, '#7fb6e6'); g.addColorStop(0.45, '#f6d9a8'); g.addColorStop(0.72, '#ffb872'); g.addColorStop(1, '#ff9a5e'); }
  else { g.addColorStop(0, '#04081a'); g.addColorStop(0.55, '#14224e'); g.addColorStop(1, '#2b3d78'); }
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  if (kind === 'morning') {
    const s = c.createRadialGradient(w * 0.3, h * 0.64, 0, w * 0.3, h * 0.64, w * 0.5); s.addColorStop(0, 'rgba(255,248,210,1)'); s.addColorStop(0.08, 'rgba(255,236,170,.9)'); s.addColorStop(0.4, 'rgba(255,190,110,.35)'); s.addColorStop(1, 'rgba(255,170,90,0)'); c.fillStyle = s; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,214,200,.55)'; for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(w * (0.05 + 0.11 * i), h * (0.2 + 0.12 * ((i * 5) % 3) / 2), 90 + 20 * (i % 3), 16, 0, 0, 7); c.fill(); }
  } else {
    c.fillStyle = '#fff'; for (let i = 0; i < 160; i++) { c.globalAlpha = 0.25 + 0.75 * rnd(); c.fillRect(rnd() * w, rnd() * h * 0.7, 1 + 1.5 * rnd(), 1 + 1.5 * rnd()); } c.globalAlpha = 1;
    const m = c.createRadialGradient(w * 0.68, h * 0.28, 0, w * 0.68, h * 0.28, 150); m.addColorStop(0, 'rgba(255,255,240,1)'); m.addColorStop(0.1, 'rgba(235,242,255,.95)'); m.addColorStop(0.16, 'rgba(180,205,255,.35)'); m.addColorStop(1, 'rgba(120,150,230,0)'); c.fillStyle = m; c.fillRect(0, 0, w, h);
  }
  const hill = (col, y0, amp, f, ph) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 8) c.lineTo(x, h * y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.7 + ph * 2) * amp * 0.35); c.lineTo(w, h); c.fill(); };
  hill(kind === 'morning' ? '#c88a5a' : '#10183a', 0.74, 14, 0.006, 1); hill(kind === 'morning' ? '#7d8f58' : '#0b1228', 0.82, 12, 0.01, 3);
  for (let i = 0; i < 14; i++) { const x = rnd() * w, y = h * (0.8 + 0.06 * rnd()); c.fillStyle = kind === 'morning' ? '#4d6a3e' : '#070d1e'; c.beginPath(); c.arc(x, y, 12 + 10 * rnd(), 0, 7); c.fill(); }
  if (kind === 'night') { c.fillStyle = '#ffd27a'; for (let i = 0; i < 9; i++) c.fillRect(rnd() * w, h * (0.84 + 0.1 * rnd()), 5, 4); }
});
const SKY = { morning: skyTex('morning'), night: skyTex('night') };

// lighting moods shared by the three rooms: a sun or a moon through the window, a sky/ground fill, the tint the cut-out figures get, the grade of the picture
const MOOD = {
  golden: { sun: ['#ffae55', 6.2, [-5, 6.2, -15]], sky: '#ffeccf', gnd: '#d9a070', hemi: 1.25, env: 0.95, exp: 1.25, tint: '#fff0d8', bgsky: 'morning', skyK: 2.4, practical: 0, gain: [1.07, 1.0, 0.9], lift: 0.06, shaft: ['#ffc070', 1.0] },
  night: { sun: ['#86a4ff', 3.0, [6, 9, -14]], sky: '#6a84d0', gnd: '#34406a', hemi: 1.25, env: 0.4, exp: 1.4, tint: '#e2e6f6', bgsky: 'night', skyK: 1.4, practical: 1, gain: [0.94, 0.99, 1.1], lift: 0.035, shaft: ['#8aa8ff', 0.7] },
  cctv: { sun: ['#ffffff', 0, [0, 8, -10]], sky: '#d8dde0', gnd: '#8a8f92', hemi: 2.3, env: 0.4, exp: 1.3, tint: '#ffffff', bgsky: 'night', skyK: 1.0, practical: 0, gain: [1, 1, 1], lift: 0.04, shaft: ['#ffffff', 0] },
};
// give a set the sun/moon, the fill, the mood switch and the key-light vector the cut-out figures read
function addMoodLights(set, sc, win) {
  const sun = new THREE.DirectionalLight('#fff', 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  sc.add(sun, sun.target); const hemi = new THREE.HemisphereLight('#fff', '#888', 1); sc.add(hemi);
  set.key = new THREE.Vector3(); set.tint = new THREE.Color('#fff'); set.sun = sun; set.hemi = hemi;
  set.setMood = name => {
    const m = MOOD[name]; set.moodName = name; set.mood = m;
    sun.color.set(m.sun[0]); sun.intensity = m.sun[1]; sun.position.set(...m.sun[2]); set.key.copy(sun.position);
    hemi.color.set(m.sky); hemi.groundColor.set(m.gnd); hemi.intensity = m.hemi; sc.environmentIntensity = m.env; set.tint.set(m.tint);
    win.mat.map = SKY[m.bgsky]; win.mat.color.setScalar(m.skyK); win.mat.needsUpdate = true;
    sc.background = new THREE.Color(m.bgsky === 'morning' ? '#f0c28c' : '#0a1226');
    set.shaft?.set(m.shaft[0], m.shaft[1]); set.onMood?.(name, m);
  };
  return set;
}

// a shaft of sun or moonlight from a window: two crossed additive quads along the beam, with dust drifting in it
function lightShaft(set, sc, from, to, w, len) {
  const d = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize(), g = new THREE.Group(); sc.add(g);
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { col: { value: new THREE.Color('#ffc880') }, k: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 col; uniform float k; varying vec2 vUv; void main(){ float e = smoothstep(0., .22, vUv.x) * smoothstep(1., .78, vUv.x); float l = smoothstep(0., .06, vUv.y) * pow(1. - vUv.y, 1.4); gl_FragColor = vec4(col * e * l * k * .55, 1.); }' });
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), mat); m.geometry.translate(0, len / 2, 0); m.quaternion.copy(q); m.rotateY(i * Math.PI / 2); m.position.set(...from); m.renderOrder = 3; g.add(m); }
  const n = 70, pos = new Float32Array(n * 3), seed = Array.from({ length: n }, () => [rnd(), rnd(), rnd()]);
  const pts = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ size: 0.05, color: '#ffe2b0', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })); pts.frustumCulled = false; g.add(pts);
  const side = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(side, d).normalize();
  const s = { group: g, mat, pts, set: (col, k) => { mat.uniforms.col.value.set(col); mat.uniforms.k.value = k; pts.material.color.set(col); g.visible = k > 0.01; },
    frame: T => { for (let i = 0; i < n; i++) { const [a, b, c] = seed[i], t = (b + T * 0.012 * (0.5 + c)) % 1, r = (a - 0.5) * w * (0.4 + 0.5 * t); const p = new THREE.Vector3(...from).addScaledVector(d, t * len * 0.9).addScaledVector(side, r + Math.sin(T * 0.5 + c * 9) * 0.1).addScaledVector(up, (c - 0.5) * w * 0.3 + Math.sin(T * 0.6 + a * 7) * 0.08); pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; } pts.geometry.attributes.position.needsUpdate = true; } };
  return s;
}
function windowFrame(parent, cx, cy, w, h, z, { cols = 2, rows = 2, t = 0.1, d = 0.22, color = '#f4efe4' } = {}) {
  const mat = paint(color, { roughness: 0.5 });
  block(parent, w + 2 * t, t, d, mat, [cx, cy - h / 2 - t / 2, z]); block(parent, w + 2 * t, t, d, mat, [cx, cy + h / 2 + t / 2, z]);
  block(parent, t, h, d, mat, [cx - w / 2 - t / 2, cy, z]); block(parent, t, h, d, mat, [cx + w / 2 + t / 2, cy, z]);
  for (let i = 1; i < cols; i++) block(parent, t * 0.6, h, d * 0.6, mat, [cx - w / 2 + (w * i) / cols, cy, z]);
  for (let j = 1; j < rows; j++) block(parent, w, t * 0.6, d * 0.6, mat, [cx, cy - h / 2 + (h * j) / rows, z]);
  block(parent, w + 0.5, 0.08, d + 0.3, mat, [cx, cy - h / 2 - t - 0.04, z + 0.12]);   // the sill
}

// ================================================================ the kitchen (x -7..7, z -4.5..4.5, ceiling 4.4)
const LOOKS = {
  guy: { body: '#2f7f86', garment: 'shirt', hair: 'side', hairColor: '#3a2a1c', brows: '#2a1e14', collar: '#f1ead8' },
  pj: { body: '#6283cf', garment: 'shirt', hair: 'side', hairColor: '#3a2a1c', brows: '#2a1e14', pattern: 'stripes', patternColor: '#eef1fb', hat: 'knit', hatColor: '#e8806a', collar: '#f1ead8' },
  bro: { body: '#e8b93a', garment: 'shirt', build: 0.62, hair: 'spiky', hairColor: '#7a4a22', brows: '#4a2e18', blush: true },
};
const mk = (sc, look, lod = 1) => { const g = figure(look, { lod }); sc.add(g); g.visible = false; return g; };
makeSet('kitchen', (set, sc) => {
  const X0 = -7, X1 = 7, Z0 = -4.5, Z1 = 4.5, H = 4.4;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 22), win.mat); back.position.set(2, 5.2, Z0 - 9); sc.add(back);
  addMoodLights(set, sc, win);
  // shell: floor, ceiling, three walls (the fourth is the camera's), window and door openings
  floorPlane(sc, SURF.tiles, X0, X1, Z0, Z1); ceilingPlane(sc, '#efe6d4', X0, X1, Z0, Z1, H);
  const W = SURF.wallBlue, wx0 = 0.8, wx1 = 3.6, wy0 = 2.15, wy1 = 3.95;
  wallRect(sc, W, X0, Z0, wx0, Z0, 0, H, 0); wallRect(sc, W, wx1, Z0, X1, Z0, 0, H, wx1 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, 0, wy0, wx0 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, wy1, H, wx0 - X0);
  wallRect(sc, W, X0, Z1, X0, Z0, 0, H, 0);   // left wall
  wallRect(sc, W, X1, Z0, X1, -0.4, 0, H, 0); wallRect(sc, W, X1, 2.0, X1, Z1, 0, H, 6.4); wallRect(sc, W, X1, -0.4, X1, 2.0, 3.5, H, 4.1);   // right wall with the doorway to the hall
  const hall = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshBasicMaterial({ color: '#0d1226' })); hall.position.set(X1 + 3.2, 2.4, 0.8); hall.rotation.y = -Math.PI / 2; sc.add(hall);
  windowFrame(sc, 2.2, (wy0 + wy1) / 2, wx1 - wx0, wy1 - wy0, Z0 + 0.1);
  block(sc, 0.2, 3.5, 2.6, paint('#f4efe4'), [X1 - 0.1, 1.75, -0.4 + 1.2 + 0.0 - 1.2]);   // door frame (right jamb is hidden by the wall piece)
  block(sc, 0.4, 0.12, 2.5, paint('#f4efe4'), [X1 - 0.2, 3.5 + 0.06, 0.8]);
  // baseboards
  block(sc, X1 - X0, 0.22, 0.08, paint('#f4efe4'), [0, 0.11, Z0 + 0.04]); block(sc, 0.08, 0.22, Z1 - Z0, paint('#f4efe4'), [X0 + 0.04, 0.11, 0]);
  // curtains
  { const cm = paint('#f0c25a', { side: THREE.DoubleSide, roughness: 0.95 }); drape(sc, 0.9, 2.2, cm, [0.55, 3.1, Z0 + 0.35], 0, 5, 0.07); drape(sc, 0.9, 2.2, cm, [3.9, 3.1, Z0 + 0.35], 0, 5, 0.07);
    block(sc, 4.6, 0.06, 0.06, brass(), [2.2, 4.25, Z0 + 0.35]); }
  // counters along the back wall
  const cream = paint('#ead9bb'), cream2 = paint('#dcc9a6'), top = paint('#8a5a36', { roughness: 0.55 });
  const BASE = [[-4.1, 1.4], [-2.7, 1.4], [-1.3, 1.4], [0.1, 1.4], [3.9, 1.4], [5.3, 1.4], [6.4, 0.8]];
  for (const [cx, cw] of BASE) { block(sc, cw - 0.04, 1.05, 1.3, cream, [cx, 0.62, Z0 + 0.65]); block(sc, cw - 0.2, 0.8, 0.05, cream2, [cx, 0.62, Z0 + 1.31]); cyl(sc, 0.04, 0.3, brass(), [cx + 0.35, 0.95, Z0 + 1.38], { r: [0, 0, Math.PI / 2] }).rotation.set(Math.PI / 2, 0, 0); }
  block(sc, 3.2, 1.05, 1.3, cream, [2.2, 0.62, Z0 + 0.65]);   // under the window: the sink unit
  block(sc, X1 - (X0 + 2.8), 0.12, 1.45, top, [(X1 + X0 + 2.8) / 2, 1.16, Z0 + 0.72]);
  block(sc, 1.6, 0.03, 0.9, steel(), [2.2, 1.23, Z0 + 0.8]); cyl(sc, 0.05, 0.7, steel(), [2.2, 1.55, Z0 + 0.33]); cyl(sc, 0.04, 0.6, steel(), [2.2, 1.9, Z0 + 0.62], { r: [Math.PI / 2, 0, 0] });
  // tiled splash and the upper cabinets
  const subway = canvasTex(256, 128, (c, w, h) => { c.fillStyle = '#f6f2ea'; c.fillRect(0, 0, w, h); c.strokeStyle = '#c9c1b2'; c.lineWidth = 3; for (let y = 0; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); for (let x = (y / 32) % 2 ? 0 : 32; x < w; x += 64) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 32); c.stroke(); } } });
  subway.wrapS = subway.wrapT = THREE.RepeatWrapping; subway.repeat.set(5, 0.9);
  plane(sc, 5.0, 1.0, mstd('#fff', { map: subway, roughness: 0.4 }), [-1.8, 1.7, Z0 + 0.03]); subway.repeat.set(3, 0.9); plane(sc, 3.0, 1.0, mstd('#fff', { map: subway.clone(), roughness: 0.4 }), [5.4, 1.7, Z0 + 0.03]);
  const upper = (cx, cw) => { block(sc, cw - 0.04, 1.1, 0.8, cream, [cx, 3.0, Z0 + 0.4]); block(sc, cw - 0.2, 0.9, 0.04, cream2, [cx, 3.0, Z0 + 0.82]); cyl(sc, 0.035, 0.25, brass(), [cx + 0.3, 2.65, Z0 + 0.88], { r: [0, 0, 0] }); };
  for (const [cx, cw] of [[-3.5, 1.4], [-2.1, 1.4], [4.4, 1.4], [5.8, 1.4]]) upper(cx, cw);
  // the snack cupboard: an open carcass with a shelf, and a door that swings out
  { const cw = 1.5, cx = -0.45, y0 = 2.45, y1 = 3.55, zb = Z0 + 0.05, zf = Z0 + 0.8, wood = paint('#c8a874'), liner = paint('#f1e6cf');
    block(sc, 0.05, y1 - y0, zf - zb, wood, [cx - cw / 2, (y0 + y1) / 2, (zb + zf) / 2]); block(sc, 0.05, y1 - y0, zf - zb, wood, [cx + cw / 2, (y0 + y1) / 2, (zb + zf) / 2]);
    block(sc, cw, 0.05, zf - zb, wood, [cx, y1, (zb + zf) / 2]); block(sc, cw, 0.05, zf - zb, wood, [cx, y0, (zb + zf) / 2]); block(sc, cw, y1 - y0, 0.03, liner, [cx, (y0 + y1) / 2, zb]);
    block(sc, cw - 0.1, 0.04, zf - zb - 0.1, liner, [cx, (y0 + y1) / 2 + 0.02, (zb + zf) / 2]);
    set.cabInner = new THREE.Group(); set.cabInner.position.set(cx, (y0 + y1) / 2 + 0.04, (zb + zf) / 2); sc.add(set.cabInner);   // crumbs and a wrapper live here
    const crumb = paint('#8a5a2a'); for (let i = 0; i < 9; i++) block(set.cabInner, 0.05 + 0.04 * rnd(), 0.025, 0.05 + 0.03 * rnd(), crumb, [(rnd() - 0.5) * 1.1, 0.02, (rnd() - 0.5) * 0.45], [0, rnd() * 3, 0]);
    block(set.cabInner, 0.34, 0.012, 0.2, paint('#c4301c'), [0.35, 0.02, 0.02], [0, 0.6, 0]);   // an empty wrapper
    const dg = new THREE.Group(); dg.position.set(cx - cw / 2, (y0 + y1) / 2, zf + 0.02); sc.add(dg);
    block(dg, cw, y1 - y0, 0.06, cream, [cw / 2, 0, 0.03]); block(dg, cw - 0.2, y1 - y0 - 0.2, 0.03, cream2, [cw / 2, 0, 0.075]); cyl(dg, 0.035, 0.25, brass(), [cw - 0.15, -0.3, 0.12]);
    set.cabDoor = dg; set.cab = k => { dg.rotation.y = -k * 2.0; }; }
  // the fridge: a mint shell, a white inside with its own light, shelves of vegetables with a hidden pizza behind them, a door with the shopping list
  { const fx = -5.5, fz = Z0 + 1.0, FW = 2.2, FH = 3.3, FD = 1.9, mint = paint('#8fcdbd', { roughness: 0.4 }), white = paint('#f4f7f6', { roughness: 0.5, emissive: '#fff6e8', emissiveIntensity: 0.08 });
    const fr = new THREE.Group(); fr.position.set(fx, 0, fz); sc.add(fr); set.fridge = fr;
    block(fr, 0.1, FH, FD, mint, [-FW / 2 + 0.05, FH / 2 + 0.1, 0]); block(fr, 0.1, FH, FD, mint, [FW / 2 - 0.05, FH / 2 + 0.1, 0]); block(fr, FW, 0.1, FD, mint, [0, FH + 0.05, 0]); block(fr, FW, 0.1, FD, mint, [0, 0.15, 0]); block(fr, FW, FH, 0.08, mint, [0, FH / 2 + 0.1, -FD / 2 + 0.04]);
    block(fr, FW - 0.2, FH - 0.1, 0.02, white, [0, FH / 2 + 0.1, -FD / 2 + 0.1]); block(fr, 0.02, FH - 0.1, FD - 0.1, white, [-FW / 2 + 0.11, FH / 2 + 0.1, 0.0]); block(fr, 0.02, FH - 0.1, FD - 0.1, white, [FW / 2 - 0.11, FH / 2 + 0.1, 0.0]);
    block(fr, FW - 0.2, 0.02, FD - 0.1, white, [0, FH - 0.0, 0.0]); block(fr, FW - 0.2, 0.02, FD - 0.1, white, [0, 0.22, 0]);
    block(fr, FW, 0.2, 0.2, paint('#2a2a2e'), [0, 0.1, FD / 2 - 0.1]);
    const glass = mstd('#d8f0ee', { transparent: true, opacity: 0.35, roughness: 0.1 });
    for (const y of [1.15, 2.05, 2.75]) block(fr, FW - 0.24, 0.04, FD - 0.3, glass, [0, y, 0.1]);
    set.fridgeContents = new THREE.Group(); fr.add(set.fridgeContents);
    const veg = (kind, x, y, z) => { if (kind === 'carrot') { const m = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 10), paint('#f08a2a')); m.rotation.z = Math.PI / 2; m.position.set(x, y + 0.07, z); m.castShadow = true; set.fridgeContents.add(m); }
      else if (kind === 'broc') { cyl(set.fridgeContents, 0.05, 0.22, paint('#79b24a'), [x, y + 0.11, z]); ball(set.fridgeContents, 0.2, paint('#3f8a3a'), [x, y + 0.34, z], [1, 0.8, 1]); }
      else if (kind === 'lettuce') ball(set.fridgeContents, 0.3, paint('#8fd05a'), [x, y + 0.3, z], [1, 0.95, 1]);
      else if (kind === 'tomato') ball(set.fridgeContents, 0.15, paint('#d8402a', { roughness: 0.35 }), [x, y + 0.15, z]);
      else if (kind === 'cabbage') ball(set.fridgeContents, 0.32, paint('#9ac98a'), [x, y + 0.32, z]); };
    set.veg = new THREE.Group(); set.veg.position.set(0, 0, 0); fr.add(set.veg);   // the vegetables in front of the pizza: pushed aside when he looks
    { const keep = set.fridgeContents; set.fridgeContents = set.veg;
      veg('broc', -0.7, 1.17, 0.45); veg('lettuce', -0.25, 1.17, 0.5); veg('carrot', 0.25, 1.17, 0.55); veg('carrot', 0.3, 1.17, 0.4); veg('cabbage', 0.72, 1.17, 0.45); veg('broc', 0.05, 1.17, 0.3); veg('tomato', -0.45, 1.17, 0.25);
      set.fridgeContents = keep; }
    veg('tomato', 0.7, 2.07, 0.2); veg('tomato', 0.9, 2.07, 0.1);
    block(fr, 0.35, 0.6, 0.35, paint('#f4f4f4'), [-0.6, 2.35, 0.1]); block(fr, 0.34, 0.2, 0.34, paint('#3a6cc4'), [-0.6, 2.75 - 0.0, 0.1]);   // milk
    cyl(fr, 0.16, 0.4, paint('#e8a43a'), [-0.1, 2.27, 0.2]); block(fr, 0.55, 0.22, 0.35, paint('#e6d3a0'), [0.4, 2.17, 0.15]);
    set.pizza = new THREE.Group(); set.pizza.position.set(0, 1.78, -0.62); fr.add(set.pizza);   // the emergency pizza, standing on the middle shelf at the back
    block(set.pizza, 1.55, 1.1, 0.12, paint('#d9a45a'), [0, 0.0, 0]); (set.labels ??= []).push(plane(set.pizza, 1.4, 0.95, mstd('#fff', { map: labelTex('EMERGENCY PIZZA', '#e8512e', '#fff6d8', 512, 350, 46), roughness: 0.6 }), [0, 0, 0.065]));
    const crisp = mstd('#bfe8c8', { transparent: true, opacity: 0.45 }); block(fr, 0.9, 0.7, 1.0, crisp, [-0.5, 0.65, 0.2]); block(fr, 0.9, 0.7, 1.0, crisp, [0.5, 0.65, 0.2]);
    set.fridgeLight = new THREE.PointLight('#fff3e0', 0, 9, 1.4); set.fridgeLight.position.set(0, 2.2, 0.9); fr.add(set.fridgeLight);
    // the door
    const dg = new THREE.Group(); dg.position.set(-FW / 2, 0, FD / 2); fr.add(dg);
    block(dg, FW, FH, 0.2, mint, [FW / 2, FH / 2 + 0.1, 0.1]); block(dg, 0.07, 1.6, 0.14, steel(), [FW - 0.2, FH / 2 + 0.3, 0.27]);
    for (const y of [1.0, 1.8, 2.5]) { block(dg, FW - 0.3, 0.06, 0.3, paint('#f1f4f4'), [FW / 2, y, -0.12]); } for (const [x, y, c] of [[0.5, 1.1, '#3a8a4a'], [0.9, 1.1, '#c4402a'], [1.3, 1.1, '#e8b93a'], [0.7, 1.9, '#4a6ad8'], [1.2, 1.9, '#4a6ad8']]) cyl(dg, 0.09, 0.4, paint(c), [x, y + 0.2, -0.12]);
    // the shopping list on the door: his handwriting, held by a magnet
    (set.labels ??= []).push(plane(dg, 0.82, 1.02, mstd('#fff', { map: noteTex(['cookies', 'chocolate', 'pizza (emergency)', 'milk'], { w: 400, h: 500, size: 58, title: 'SHOP' }), roughness: 0.8 }), [0.8, 2.15, 0.215]));
    cyl(dg, 0.07, 0.04, paint('#d8302a'), [0.8, 2.62, 0.23], { r: [Math.PI / 2, 0, 0] });
    set.fridgeDoor = dg; set.fridgeOpen = k => { dg.rotation.y = -k * 1.95; set.fridgeLight.intensity = 3.5 * smooth(k * 3); white.emissiveIntensity = 0.05 + 0.1 * smooth(k * 3); };
  }
  // table, chairs, a pendant lamp and the snack box
  { const tab = prop('dining_table', sc, 1.6, 1.0, 1.0, 0); set.table = tab; const tb = new THREE.Box3().setFromObject(tab); set.tableTop = tb.max.y; set.tableC = [(tb.min.x + tb.max.x) / 2, (tb.min.z + tb.max.z) / 2];
    prop('dining_chair_02', sc, 0.0, 2.3, 1.35, -2.6); prop('dining_chair_02', sc, 3.2, 2.4, 1.35, 2.8); prop('dining_chair_02', sc, 3.5, -0.3, 1.35, 1.2);
    const lamp = prop('modern_ceiling_lamp_01', sc, 1.6, 1.0, 0.9, 0, 3.0); set.lamp = lamp; cyl(sc, 0.015, 0.9, paint('#222'), [1.6, 3.95, 1.0]);
    set.bulb = bulb(sc, [1.6, 3.2, 1.0], 0.16, '#fff1c8', 3.2); set.bulbHalo = halo(sc, [1.6, 3.3, 1.0], 1.8, '#ffd58a', 0.5); set.pendant = plight(sc, [1.6, 3.0, 1.0], '#ffbd70', 0, 12, false); }
  const TY = () => set.tableTop;
  // snack box on the table, with a lid that opens, a padlock and the cookies
  { const g = new THREE.Group(); g.position.set(1.5, set.tableTop, 0.9); sc.add(g); set.box = g; const metal = mstd('#a3b0c2', { metalness: 0.45, roughness: 0.45 });
    block(g, 0.9, 0.42, 0.6, metal, [0, 0.21, 0]); const lg = new THREE.Group(); lg.position.set(0, 0.42, -0.3); g.add(lg); block(lg, 0.92, 0.1, 0.62, mstd('#b7c3d4', { metalness: 0.45, roughness: 0.4 }), [0, 0.05, 0.3]); set.boxLid = lg;
    const pad = new THREE.Group(); pad.position.set(0, 0.36, 0.34); g.add(pad); block(pad, 0.2, 0.18, 0.08, mstd('#e0b43a', { metalness: 0.9, roughness: 0.3 }), [0, 0, 0]); const sh = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 8, 16, Math.PI), steel()); sh.position.set(0, 0.09, 0); pad.add(sh); set.pad = pad; set.padShackle = sh;
    set.cookies = new THREE.Group(); set.cookies.position.set(0, 0.38, 0); g.add(set.cookies); for (let i = 0; i < 6; i++) { const m = cyl(set.cookies, 0.12, 0.04, paint('#d49a4e'), [-0.3 + 0.12 * (i % 5) + (i > 4 ? 0.05 : 0), 0.04 * Math.floor(i / 3), -0.1 + 0.14 * (i % 3)]); for (let k = 0; k < 4; k++) block(m, 0.03, 0.01, 0.03, paint('#4a2c18'), [(rnd() - 0.5) * 0.16, 0.026, (rnd() - 0.5) * 0.16]); }
    set.crumbs = new THREE.Group(); g.add(set.crumbs); for (let i = 0; i < 7; i++) block(set.crumbs, 0.04, 0.02, 0.04, paint('#8a5a2a'), [(rnd() - 0.5) * 0.7, 0.4, (rnd() - 0.5) * 0.45], [0, rnd() * 3, 0]);
    set.boxOpen = k => { lg.rotation.x = -k * 1.9; pad.visible = k < 0.05 || true; pad.position.set(k > 0.01 ? 0.7 : 0, k > 0.01 ? 0.1 : 0.36, k > 0.01 ? 0.6 : 0.34); pad.rotation.z = k > 0.01 ? 0.6 : 0; sh.rotation.z = k > 0.01 ? 0.9 : 0; }; set.boxOpen(0); }
  // a note on the table (revealed line by line), and a copy beside the shopping list on the fridge: the same handwriting
  { const lines = ['Nice try.', 'Hide the key', 'somewhere better', 'next time.'];
    const nt = canvasTex(400, 500, (c, w, h, n = 4) => { c.fillStyle = '#fbf4cf'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(80,110,170,.28)'; c.lineWidth = 2; for (let y = 90; y < h; y += 61) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
      c.fillStyle = '#2b2f55'; c.font = '600 66px Caveat, cursive'; c.textAlign = 'left'; for (let i = 0; i < Math.min(n, 4); i++) c.fillText(lines[i], 34, 78 + i * 61); });
    set.noteTex = nt; set._nl = 4; set.noteLines = n => { if (set._nl !== n) { set._nl = n; nt.redraw(n); } };
    const m = mstd('#fff', { map: nt, roughness: 0.85 });
    const n = plane(sc, 0.8, 0.95, m, [2.0, set.tableTop + 0.012, 1.4], [-Math.PI / 2, 0, -0.3]); set.note = n; set.note.visible = false; (set.labels ??= []).push(n);
    set.cmpNote = plane(set.fridgeDoor, 0.8, 0.95, m, [1.65, 2.15, 0.216]); set.cmpNote.visible = false; (set.labels ??= []).push(set.cmpNote); cyl(set.fridgeDoor, 0.07, 0.04, paint('#2a6ad8'), [1.65, 2.6, 0.23], { r: [Math.PI / 2, 0, 0] }).parent === set.fridgeDoor; }
  // stars that circle his head after the wall
  { const g = new THREE.Group(); sc.add(g); set.stars = g; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, s = glint(g, [Math.cos(a) * 0.5, 0.05 * i, Math.sin(a) * 0.5], 0.6); } g.visible = false; }
  // the key's hiding place: a potted plant on the counter, and the jar with its lid
  { prop('potted_plant_01', sc, 6.15, Z0 + 0.8, 1.7, 0.4, 1.22); const key = new THREE.Group(); key.position.set(6.1, 1.23, Z0 + 1.35); sc.add(key); set.keyProp = key;
    cyl(key, 0.06, 0.02, brass(), [0, 0, 0]); block(key, 0.22, 0.015, 0.03, brass(), [0.16, 0, 0]); key.visible = true; }
  { const jg = new THREE.Group(); jg.position.set(-3.5, 1.22, Z0 + 0.7); sc.add(jg); set.jar = jg;
    const gm = mstd('#cfe8ee', { transparent: true, opacity: 0.38, roughness: 0.05 }); cyl(jg, 0.45, 0.9, gm, [0, 0.45, 0], { rt: 0.45 }); const lid = new THREE.Group(); lid.position.set(0, 0.92, 0); jg.add(lid); cyl(lid, 0.47, 0.1, paint('#c4402a'), [0, 0.05, 0]); ball(lid, 0.08, paint('#c4402a'), [0, 0.14, 0]);
    (set.labels ??= []).push(plane(jg, 0.5, 0.3, mstd('#fff', { map: labelTex('COOKIES', '#f4e2b8', '#7a4a22', 256, 150, 40), roughness: 0.7 }), [0, 0.45, 0.46]));
    for (let i = 0; i < 3; i++) block(jg, 0.05, 0.02, 0.05, paint('#8a5a2a'), [(rnd() - 0.5) * 0.5, 0.02, (rnd() - 0.5) * 0.4]);
    set.jarLid = lid; set.jarOpen = k => { lid.position.set(-0.6 * k, 0.92 + 0.5 * k, 0); lid.rotation.z = 0.7 * k; }; }
  // small things: the kettle, bananas and apples in a bowl, a wall clock, a wrapper, a calendar
  prop('vintage_electric_kettle', sc, -1.6, Z0 + 0.85, 0.95, 0.5, 1.22); { const b = prop('wooden_bowl_01', sc, 5.0, Z0 + 0.8, 0.28, 0, 1.22); prop('bananas', sc, 5.0, Z0 + 0.8, 0.3, 0.5, 1.45); prop('food_apple_01', sc, 5.3, Z0 + 0.9, 0.22, 0, 1.45); }
  { const c = prop('wall_clock', sc, X0 + 0.12, 1.4, 0.8, Math.PI / 2, 3.1); set.clock = c; }
  { const cal = canvasTex(256, 320, (c, w, h) => { c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, w, h); c.fillStyle = '#d8402a'; c.fillRect(0, 0, w, 58); c.fillStyle = '#fff'; c.font = '700 36px Arial'; c.textAlign = 'center'; c.fillText('MORNING', w / 2, 42); c.fillStyle = '#444'; c.font = '600 24px Arial'; for (let i = 0; i < 28; i++) c.fillText(String(i + 1), 28 + (i % 7) * 33, 100 + Math.floor(i / 7) * 42); });
    plane(sc, 1.0, 1.25, mstd('#fff', { map: cal }), [X0 + 0.03, 2.9, -2.2], [0, Math.PI / 2, 0]); }
  // the rug under the table
  { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.03, 40), paint('#c9754a')); r.scale.set(1.35, 1, 0.9); r.position.set(1.6, 0.02, 1.0); r.receiveShadow = true; sc.add(r); const r2 = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.035, 40), paint('#f0d9a8')); r2.scale.set(1.35, 1, 0.9); r2.position.set(1.6, 0.025, 1.0); r2.receiveShadow = true; sc.add(r2); }
  // the camera on a tripod (shot 20) — it is also where the night-vision picture is taken from
  { const tg = new THREE.Group(); tg.position.set(-5.2, 0, 2.6); sc.add(tg); set.tripod = tg; const leg = paint('#222'); for (let i = 0; i < 3; i++) { const a = i * 2.09 + 0.3; cyl(tg, 0.03, 2.2, leg, [Math.sin(a) * 0.3, 1.05, Math.cos(a) * 0.3], { r: [Math.cos(a) * 0.15, 0, -Math.sin(a) * 0.15] }); }
    const cam = prop('vintage_video_camera', tg, 0, 0, 0.8, 0.6, 2.18); set.cam = cam; set.rec = bulb(tg, [-0.12, 2.9, 0.38], 0.04, '#ff2a1a', 4); set.recHalo = halo(tg, [-0.12, 2.9, 0.4], 0.5, '#ff4a3a', 1); tg.visible = false; }
  // under-cabinet strip and a small night light: the warm pools of the night kitchen
  set.strip = new THREE.PointLight('#ffbb77', 0, 8, 1.6); set.strip.position.set(-2.6, 2.3, -3.2); sc.add(set.strip); set.nl = new THREE.PointLight('#ffb070', 0, 6, 1.7); set.nl.position.set(5.6, 1.5, -3.6); sc.add(set.nl); set.ir = new THREE.PointLight('#ffffff', 0, 30, 1.2); set.ir.position.set(-5, 3.2, 2.2); sc.add(set.ir);
  set.onMood = (name, m) => { const night = name === 'night'; set.pendant.intensity = night ? 9 : 0; set.bulb.visible = set.bulbHalo.visible = night; set.strip.intensity = night ? 22 : 0; set.nl.intensity = night ? 7 : 0; set.ir.intensity = name === 'cctv' ? 55 : 0; };
  set.shaft = lightShaft(set, sc, [2.2, 3.05, Z0 + 0.2], [0, 0, 0], 2.6, 9.5);
  set.setMood('golden'); set.fridgeOpen(0); set.cab(0);
  set.reset = () => { set.setMood('golden'); set.fridgeOpen(0); set.cab(0); set.boxOpen(0); set.jarOpen(0); set.cookies.visible = true; set.crumbs.visible = false; set.note.visible = false; set.cmpNote.visible = false; set.stars.visible = false; set.veg.position.set(0, 0, 0); set.veg.visible = true; set.pizza.visible = true; set.tripod.visible = false; set.keyProp.visible = true; set.cabInner.visible = true; set.fridge.visible = true;
    Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); };
  set.frame = T => { set.shaft.frame(T); const m = set.mood; set.bulb.visible = set.bulbHalo.visible = set.pendant.intensity > 0; set.rec.visible = set.recHalo.visible = set.tripod.visible && (T * 1.6) % 1 < 0.6; };
  set.cast = { guy: mk(sc, LOOKS.guy), pj: mk(sc, LOOKS.pj), bro: mk(sc, LOOKS.bro) };
});

// ================================================================ the bedroom (x -6..6, z -4.5..4.5)
makeSet('bedroom', (set, sc) => {
  const X0 = -6, X1 = 6, Z0 = -4.5, Z1 = 4.5, H = 4.4;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.night }) };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 22), win.mat); back.position.set(2, 5.2, Z0 - 9); sc.add(back);
  addMoodLights(set, sc, win);
  floorPlane(sc, SURF.floorWood2, X0, X1, Z0, Z1); ceilingPlane(sc, '#eee6d8', X0, X1, Z0, Z1, H);
  const W = SURF.wallBeige, wx0 = 2.0, wx1 = 4.6, wy0 = 1.7, wy1 = 3.7;
  wallRect(sc, W, X0, Z0, wx0, Z0, 0, H, 0); wallRect(sc, W, wx1, Z0, X1, Z0, 0, H, wx1 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, 0, wy0, wx0 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, wy1, H, wx0 - X0);
  wallRect(sc, W, X0, Z1, X0, Z0, 0, H, 0); wallRect(sc, W, X1, Z0, X1, Z1, 0, H, 0);
  windowFrame(sc, 3.3, (wy0 + wy1) / 2, wx1 - wx0, wy1 - wy0, Z0 + 0.1, { cols: 2, rows: 3 });
  { const cm = paint('#5a6fae', { side: THREE.DoubleSide, roughness: 0.95 }); drape(sc, 1.2, 3.1, cm, [1.65, 2.9, Z0 + 0.4], 0, 5, 0.09); drape(sc, 1.2, 3.1, cm, [4.95, 2.9, Z0 + 0.4], 0, 5, 0.09); block(sc, 4.6, 0.06, 0.06, brass(), [3.3, 4.2, Z0 + 0.4]); }
  block(sc, X1 - X0, 0.22, 0.08, paint('#f4efe4'), [0, 0.11, Z0 + 0.04]);
  // the bed: head to the back wall, mattress, pillow, a checked blanket that hides the figure's legs
  prop('old_bed_frame', sc, -2.2, -2.3, 2.3, 0);
  block(sc, 2.7, 0.5, 4.0, paint('#f2eee4'), [-2.2, 0.78, -2.4]); block(sc, 1.2, 0.3, 0.7, paint('#fff'), [-2.2, 1.18, -4.0]); block(sc, 1.0, 0.3, 0.65, paint('#fff'), [-2.2, 1.18, -4.0 + 0.0]);
  const check = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#4a8a92'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.28)'; for (let i = 0; i < 8; i++) { c.fillRect(i * 32, 0, 16, h); c.fillRect(0, i * 32, w, 16); } });
  check.wrapS = check.wrapT = THREE.RepeatWrapping; check.repeat.set(2, 2);
  set.blanket = block(sc, 2.75, 0.5, 2.6, mstd('#fff', { map: check, roughness: 0.95 }), [-2.2, 1.0, -1.55]); block(sc, 2.75, 0.12, 0.5, paint('#f4f0e6'), [-2.2, 1.28, -2.8]);
  // bedside table with the clock and the lamp
  prop('side_table_01', sc, 0.7, -3.7, 1.25, 0); { const tb = new THREE.Box3(); sc.traverse(o => { }); }
  const clk = new THREE.Group(); clk.position.set(0.5, 1.25, -3.5); sc.add(clk); block(clk, 0.7, 0.36, 0.3, paint('#2a2c34'), [0, 0.18, 0]);
  const clockTex = canvasTex(256, 128, (c, w, h, txt = '11:58') => { c.fillStyle = '#1a0606'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff3a2a'; c.shadowColor = '#ff3a2a'; c.shadowBlur = 18; c.font = '700 96px "DejaVu Sans Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, w / 2, h / 2 + 4); });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.24), new THREE.MeshBasicMaterial({ map: clockTex, toneMapped: false })); face.position.set(0, 0.2, 0.16); clk.add(face); face.material.color.setScalar(1.6); set.clockTex = clockTex; (set.labels ??= []).push(face); set.clockProp = clk; set.setClock = t => { if (set._ct !== t) { set._ct = t; clockTex.redraw(t); } };
  set.clockHalo = halo(clk, [0, 0.22, 0.3], 1.6, '#ff3a2a', 0.5);
  { const l = prop('desk_lamp_arm_01', sc, 1.15, -3.8, 1.0, -0.4, 1.25); set.lampProp = l; set.lampLight = plight(sc, [1.0, 2.4, -3.2], '#ffb866', 0, 12, false); set.lampBulb = bulb(sc, [0.95, 2.1, -3.45], 0.07, '#fff1c8', 3.5); set.lampHalo = halo(sc, [0.95, 2.1, -3.45], 1.2, '#ffd58a', 0.6);
    set.lampK = k => { set.lampLight.intensity = 22 * k; set.lampBulb.visible = set.lampHalo.visible = k > 0.02; }; }
  // a rug, a poster, a dresser, slippers
  { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.03, 40), paint('#d9b25a')); r.scale.set(1.3, 1, 0.9); r.position.set(-2.2, 0.02, 1.2); r.receiveShadow = true; sc.add(r); }
  plane(sc, 1.5, 2.0, mstd('#fff', { map: canvasTex(300, 400, (c, w, h) => { c.fillStyle = '#1d2a52'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd25a'; c.beginPath(); c.arc(w * 0.5, h * 0.4, 60, 0, 7); c.fill(); c.fillStyle = '#e8512e'; c.beginPath(); c.moveTo(0, h); c.lineTo(w * 0.35, h * 0.62); c.lineTo(w * 0.7, h); c.fill(); c.fillStyle = '#fff'; c.font = '900 34px Arial'; c.textAlign = 'center'; c.fillText('SLEEP WELL', w / 2, 44); }) }), [X0 + 0.03, 2.8, -1.0], [0, Math.PI / 2, 0]);
  { const dr = paint('#a8774a'); block(sc, 1.2, 1.7, 1.6, dr, [X1 - 0.8, 0.85, 0.2]); for (let i = 0; i < 3; i++) { block(sc, 1.05, 0.45, 0.03, paint('#b98a5a'), [X1 - 0.8 - 0.62, 0.35 + i * 0.52, 0.2]); } }
  set.shaft = lightShaft(set, sc, [3.3, 2.7, Z0 + 0.2], [-1.2, 0, 0.8], 2.2, 9);
  set.onMood = (name) => { set.lampK(0); };
  set.setMood('night'); set.lampK(0);
  set.reset = () => { set.setMood('night'); set.lampK(0); set.setClock('11:58'); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); };
  set.frame = T => { set.shaft.frame(T); };
  set.cast = { pj: mk(sc, LOOKS.pj) };
});

// ================================================================ the stairs and the hall (side view: the staircase runs down to the right)
const STEP_N = 9, STEP_W = 0.95, STEP_H = 0.5, STAIR_X0 = -4.2, TOP_Y = STEP_N * STEP_H;
const stairY = x => { const i = (x - STAIR_X0) / STEP_W; return i <= 0 ? TOP_Y : i >= STEP_N ? 0 : TOP_Y - Math.floor(i) * STEP_H - STEP_H; };   // the tread under x
makeSet('hall', (set, sc) => {
  const X0 = -9, X1 = 9, Z0 = -3.2, Z1 = 3.2, H = 8;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.night }) };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 22), win.mat); back.position.set(-6, 7.2, Z0 - 8); sc.add(back);
  addMoodLights(set, sc, win);
  floorPlane(sc, SURF.floorWood, X0, X1, Z0, Z1, 0); ceilingPlane(sc, '#e8e0d0', X0, X1, Z0, Z1, H); floorPlane(sc, SURF.floorWood, X0, STAIR_X0, Z0, Z1, TOP_Y);
  const W = SURF.wallBeige, wx0 = -7.4, wx1 = -5.0, wy0 = TOP_Y + 1.4, wy1 = TOP_Y + 3.4;
  wallRect(sc, W, X0, Z0, wx0, Z0, 0, H, 0); wallRect(sc, W, wx1, Z0, X1, Z0, 0, H, wx1 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, 0, wy0, wx0 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, wy1, H, wx0 - X0);
  windowFrame(sc, -6.2, (wy0 + wy1) / 2, wx1 - wx0, wy1 - wy0, Z0 + 0.1, { cols: 2, rows: 2 });
  wallRect(sc, W, X0, Z1, X0, Z0, 0, H, 0); wallRect(sc, W, X1, Z0, X1, Z1, 0, H, 0);
  for (let i = 0; i < STEP_N; i++) { const top = TOP_Y - (i + 1) * STEP_H; block(sc, STEP_W, top + 0.0001, 3.2, paint(i % 2 ? '#8a5a36' : '#94623c', { roughness: 0.6 }), [STAIR_X0 + (i + 0.5) * STEP_W, top / 2 + 0.0, -1.6 + 0.0]); }
  // under the first steps there is nothing to see; a banister runs along the front of the stairs
  const rail = block(sc, Math.hypot(STEP_N * STEP_W, TOP_Y) + 0.4, 0.12, 0.14, paint('#5a3a22'), [STAIR_X0 + STEP_N * STEP_W / 2, TOP_Y / 2 + 1.5 - 0.0, 0.9], [0, 0, -Math.atan2(TOP_Y, STEP_N * STEP_W)]);
  for (let i = 0; i <= STEP_N; i++) { const x = STAIR_X0 + i * STEP_W, y = TOP_Y - i * STEP_H; block(sc, 0.07, 1.5, 0.07, paint('#f1ead8'), [x, y + 0.75 - (i === 0 ? 0 : 0) + (i === STEP_N ? 0 : 0), 0.9]); }
  // framed photos climbing the wall along the stairs, a nightlight on the landing
  for (let i = 0; i < 5; i++) { const x = STAIR_X0 + 1.5 + i * 1.8, y = TOP_Y - (i * 1.8 + 1.5) / STEP_W * STEP_H + 2.6; const col = ['#e8b93a', '#d8402a', '#4a8a92', '#8fcdbd', '#e8806a'][i]; block(sc, 0.9, 1.1, 0.06, paint('#3a2a1c'), [x, y, Z0 + 0.06]); plane(sc, 0.7, 0.9, mstd(col, { roughness: 0.8 }), [x, y, Z0 + 0.1]); }
  set.nl = plight(sc, [-3.4, TOP_Y + 2.4, -1.5], '#ffb070', 0, 12, false); set.warm = plight(sc, [4, 2.8, -1.2], '#ffb070', 0, 12, false);
  set.onMood = name => { const night = name === 'night'; set.nl.intensity = night ? 10 : 0; set.warm.intensity = night ? 5 : 0; };
  set.shaft = lightShaft(set, sc, [-6.2, TOP_Y + 2.4, Z0 + 0.2], [-2, TOP_Y - 0.5, 1.2], 2.0, 8);
  set.setMood('night');
  set.reset = () => { set.setMood('night'); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); };
  set.frame = T => { set.shaft.frame(T); };
  set.cast = { pj: mk(sc, LOOKS.pj) };
});

// ---------------------------------------------------------------- drawing
const ease = p => 0.7 * p + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * clamp01(p)));   // near-constant speed, never at rest
const settle = p => 1 - (1 - clamp01(p)) ** 3;
const MOVE = 2.6;   // camera travel, x the from->to path (the references move about twice as fast)
const v3 = (a, b, k) => new THREE.Vector3(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
const _wp = new THREE.Vector3(), _h = new THREE.Vector3(), _k = new THREE.Vector3();
const inScene = (g, sc) => { let o = g; while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };

function drawShot(i, T, target) {
  const s = SHOTS[i], set = SETS[s.set];
  const t = T - s.start, p = t / s.dur;
  set.reset();
  s.update(set, p, t, T);
  const live = PEOPLE.filter(g => inScene(g, set.scene));
  for (const g of live) { const P = g.userData.pose; g.userData.head.position.set(0, headY(g.userData.look, P), 0); g.userData.blob.visible = !P.sit; }
  set.frame(T);
  for (const g of live) { const u = g.userData; u.mat.color.copy(u.base ??= u.mat.color.clone()).multiply(set.tint ?? WHITE); }   // the figures sit in the set's light
  set.scene.updateMatrixWorld(true);
  if (s.aim) aimCamera(s, set, p, T); else if (s.keys) keyCamera(s, t, T); else pathCamera(s, i, p, T);
  for (const g of live) if (g.userData.lod < 1 && g.userData.head.getWorldPosition(_wp).distanceTo(camera.position) < 3.6) g.visible = false;   // no crowd heads in the lens
  if (s.shake) { const a = s.shake(p); camera.position.x += Math.sin(T * 71) * a; camera.position.y += Math.sin(T * 53) * a; }
  { // operator layer: handheld drift and a slight roll on every shot, a slow push-in, and a snap-settle (zoom pulled back, then in) after a hard cut
    const hx = Math.sin(T * 0.9 + 1) + 0.5 * Math.sin(T * 2.3), hy = Math.sin(T * 1.1 + 2) + 0.5 * Math.sin(T * 2.9 + 1), hr = Math.sin(T * 0.7) + 0.5 * Math.sin(T * 1.9 + 2);
    camera.position.x += 0.03 * hx; camera.position.y += 0.022 * hy; camera.rotateZ(0.008 * hr); if (s.roll) camera.rotateZ(s.roll(p));
    camera.fov *= 1 - 0.04 * smooth(p) + (s.cut ? 0.07 * Math.exp(-t * 7) : 0); camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();
  camera.getWorldDirection(_h); const camYaw = Math.atan2(-_h.x, -_h.z);
  for (const g of live) g.userData.cl = set.cardLight?.(T) ?? null;
  for (const g of live) if (set.key) {   // shading on each card follows the set's key light, as seen from this camera
    g.userData.head.getWorldPosition(_wp); _k.copy(set.key).sub(_wp).transformDirection(camera.matrixWorldInverse);
    const l = Math.hypot(_k.x, _k.y) || 1; g.userData.light = [_k.x / l, Math.max(0.2, _k.y / l)];
  }
  for (const g of live) {   // cards turn to the lens around their vertical axis, then are drawn for this frame
    if (!g.visible) continue;
    alive(g, T);
    g.getWorldPosition(_wp);
    g.rotation.y = camYaw - (g.parent.rotation?.y ?? 0);   // parallel to the image plane: two cards never cut through each other
    { // 2.5D: the figure turns with the camera, so a camera move reads as going around a body and not as a sliding picture
      const ang = Math.atan2(camera.position.x - _wp.x, camera.position.z - _wp.z), P = g.userData.pose;
      if (Math.abs(ang) < 1.9) P.dir = Math.max(-1, Math.min(1, (P.dir || 0) - ang * 0.75));
    }
    if (g.userData.reach) { _h.set(1, 0, 0).applyQuaternion(camera.quaternion); _h.y = 0; applyReach(g, _h.normalize()); }
    drawFigure(g, T);
  }
  for (const g of GLINTS) g.scale.setScalar(g.userData.size * (0.55 + 0.45 * Math.abs(Math.sin(T * 3.1 + g.userData.phase))));
  target.rp.scene = target.ao.scene = set.scene;
  renderer.shadowMap.needsUpdate = true;
  target.render();
}

function pathCamera(s, i, p, T) {
  const [f0, t0_, lf, lt, fov] = s.cam, k = s.settle ? settle(p) : ease(p);
  const m = s.settle ? 1 : s.move ?? MOVE;
  camera.position.copy(v3(f0, t0_, 0.5 + (k - 0.5) * m));
  const sway = s.settle ? 1 - k : 1;
  camera.position.x += Math.sin(T * 1.7) * 0.07 * sway; camera.position.y += Math.sin(T * 2.3) * 0.05 * sway;
  camera.fov = fov * (1 + (s.zoom ?? -0.14) * (k - 0.5) * (s.settle ? 0 : 1)); camera.updateProjectionMatrix();
  camera.lookAt(v3(lf, lt, k));
}

// Camera travelling between framings: eased moves between keys, a slow drift on the holds, a light hand-held sway
function keyCamera(s, t, T) {
  // one smooth path through the keys (Hermite, finite-difference tangents): no stop at a key, one ease over the whole shot
  const K = s.keys, n = K.length, tN = K[n - 1][0];
  const x = clamp01(t / tN), idx = SHOTS.indexOf(s), slowEnd = !SHOTS[idx + 1]?.cut;
  const tt = (slowEnd ? 1 - Math.pow(1 - x, 1.5) : x) * tN;   // the last fifth is the slowest part (0.56 of the mean speed in the references)
  let i = 0; while (i < n - 2 && tt > K[i + 1][0]) i++;
  const dt = Math.max(K[i + 1][0] - K[i][0], 1e-3), u = clamp01((tt - K[i][0]) / dt), u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const tan = (j, c) => { const a = K[Math.max(j - 1, 0)], b = K[Math.min(j + 1, n - 1)], d = Math.max(b[0] - a[0], 1e-3); return (b[c] - a[c]) / d; };
  const ev = (c, k) => { const v0 = c === 3 ? K[i][3] : K[i][c][k], v1 = c === 3 ? K[i + 1][3] : K[i + 1][c][k];
    const m = j => { const a = K[Math.max(j - 1, 0)], b = K[Math.min(j + 1, n - 1)], d = Math.max(b[0] - a[0], 1e-3); return ((c === 3 ? b[3] : b[c][k]) - (c === 3 ? a[3] : a[c][k])) / d; };
    return h00 * v0 + h10 * dt * m(i) + h01 * v1 + h11 * dt * m(i + 1); };
  camera.position.set(ev(1, 0), ev(1, 1), ev(1, 2)); camera.position.x += Math.sin(T * 1.7) * 0.04; camera.position.y += Math.sin(T * 2.3) * 0.03;
  camera.fov = ev(3); camera.updateProjectionMatrix(); camera.lookAt(ev(2, 0), ev(2, 1), ev(2, 2));
}
// Camera locked on a figure's head: distance sets the head size, the head sits a little above mid-height;
// yaw/pitch/distance travel through the shot.
function aimCamera(s, set, p, T) {
  const a = s.aim, k = ease(p), fig = typeof a.who === 'function' ? a.who(set) : set[a.who];
  fig.userData.head.getWorldPosition(_h);
  if (a.off) _h.add(new THREE.Vector3(...(a.offTo ? a.off.map((v, j) => lerp(v, a.offTo[j], k)) : a.off)));
  const d = 1.18 * lerp(a.d[0], a.d[1], 0.5 + (k - 0.5) * 1.7), yaw = lerp(a.yaw[0], a.yaw[1], k), pitch = lerp(...(a.pitch ?? [0.1, 0.1]), k), fov = a.fov ?? 45;
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(_h.x + Math.sin(yaw) * Math.cos(pitch) * d, _h.y + Math.sin(pitch) * d, _h.z + Math.cos(yaw) * Math.cos(pitch) * d);
  camera.position.x += Math.sin(T * 1.7) * 0.05; camera.position.y += Math.sin(T * 2.3) * 0.04;
  camera.lookAt(_h.x + (a.lx ?? 0), _h.y - d * Math.tan(fov * Math.PI / 360) * 0.18 + (a.ly ? lerp(a.ly[0], a.ly[1], k) : 0), _h.z);
}

// ---------------------------------------------------------------- shots
const AUDIO_LEN = 64.14;
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const put = (g, x, z = 0, y = 0) => { g.visible = true; g.position.set(x, y, z); return g; };
const K = (t, cx, cy, cz, lx, ly, lz, fov = 42) => [t, [cx, cy, cz], [lx, ly, lz], fov];
const KC = () => SETS.kitchen.cast, BC = () => SETS.bedroom.cast, HC = () => SETS.hall.cast;
const LOOKAT = (p, ...rest) => RIG.hold(p, ...rest);
const SLEEP = (o = {}) => P('idle', { face: 'lidded', tilt: 0.05, lean: 0.07, arms: [{ a: 1.45, e: 0.12 }, { a: 1.5, e: 0.1 }], ...o });   // a sleepwalker: arms out in front, eyes half shut
const sleepWalk = (g, t, speed = 1) => { const q = walkTo(g, t, SLEEP(), speed, 0.55); q.arms = [{ a: 1.45, e: 0.12 }, { a: 1.5, e: 0.1 }]; return q; };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const TT = () => SETS.kitchen.tableTop;
const CAMPOS = [-5.0, 3.0, 3.4];   // where the night-vision camera stands (on the tripod)
const CCTV = (lx, ly, lz, fov0, fov1 = fov0, dur = 3) => [K(0, ...CAMPOS, lx, ly, lz, fov0), K(dur / 2, ...CAMPOS, lx, ly, lz, (fov0 + fov1) / 2), K(dur, ...CAMPOS, lx, ly, lz, fov1)];
const SHOTS = [
  // 0 "The guy who kept hiding food from himself." — a crane down into the golden kitchen; he tiptoes to the fridge and hides a slice behind the vegetables
  { at: 0.0, set: 'kitchen', dof: 0.35, dofY: 0.5, keys: [K(0, -1.5, 8.2, 10.5, -3.6, 1.3, -1.5, 38), K(1.4, -2.2, 5.2, 8.0, -4.2, 1.6, -2.0, 36), K(3.58, -2.8, 3.2, 7.4, -4.9, 1.6, -2.4, 36)],
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy, o = ramp(t, 1.9, 2.4) * (1 - ramp(t, 3.0, 3.4));
      if (t < 2.0) walkTo(put(g, -1.0 - 2.6 * ramp(t, 0, 2.0), -1.5), t, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], lean: 0.06, arms: [{ a: 0.9, e: 1.5 }, null] }), 0.9, 0.6);
      else act(put(g, -3.6, -1.5), t - 2.0, [[0, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], arms: [{ a: 0.9, e: 1.5 }, null] })], [0.5, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], arms: [{ a: 1.4, e: 0.3 }, null] })], [1.0, P('idle', { dir: -0.4, face: 'happy', arms: [{ a: 1.4, e: 0.3 }, null] })], [1.6, P('idle', { dir: 0.3, face: 'laugh', arms: [{ a: 0.3, e: 0.3 }, { a: 2.5, e: 0.6 }] })]]);
      s.fridgeOpen(o); s.pizza.visible = true; reachTo(g, 0, [-5.4, 1.65, -2.7], ramp(t, 2.1, 2.4) * (1 - ramp(t, 2.9, 3.2))); } },
  // 1 "Every morning, a guy found his snacks missing."
  { at: 3.58, set: 'kitchen', dof: 0.3, dofY: 0.45, keys: RIG.push([-0.45, 2.9, -3.6], { az: 12, arc: -10, d0: 7.2, d1: 4.6, h0: 2.4, h1: 2.9, fov0: 38, fov1: 34, dur: 2.84 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.cab(ramp(t, 0.5, 1.1)); s.pizza.visible = false;
      act(put(g, -0.2, -2.4), t, [[0, P('idle', { dir: 0.2, face: 'lidded', arms: [{ a: 0.7, e: 2.3 }, { a: 0.5, e: 0.3 }], tilt: 0.04 })], [0.6, P('idle', { dir: 0.1, face: 'neutral', arms: [{ a: 0.7, e: 2.3 }, { a: 2.5, e: 0.2 }] })], [1.4, P('idle', { dir: 0, face: 'shock', arms: [{ a: 0.5, e: 0.3 }, { a: 2.6, e: 0.1 }] })], [2.2, P('shrug', { face: 'worried', arms: [{ a: 0.6, e: 1.6 }, { a: 0.6, e: 1.6 }] })]]); reachTo(g, 1, [-0.4, 3.0, -3.6], 0.6 * ramp(t, 0.6, 1.0) * (1 - ramp(t, 1.8, 2.2))); } },
  // 2 "His cookies, gone." — the jar
  { at: 6.42, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: RIG.push([-3.5, 1.7, -3.8], { az: -12, arc: 14, d0: 4.4, d1: 2.4, h0: 2.2, h1: 1.9, fov0: 36, fov1: 30, dur: 1.58 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.jarOpen(ramp(t, 0.2, 0.7)); s.pizza.visible = false;
      act(put(g, -2.6, -2.5), t, [[0, P('idle', { dir: -0.5, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 0.9, e: 1.0 }] })], [0.7, P('idle', { dir: -0.5, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.4 }], lean: 0.1 })], [1.3, P('idle', { dir: -0.5, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.4 }], lean: 0.12 })]]); reachTo(g, 1, [-3.2, 2.0, -3.7], ramp(t, 0.1, 0.6)); } },
  // 3 "His chocolate, gone." — the empty wrapper
  { at: 8.0, set: 'kitchen', dof: 0.55, dofY: 0.45, cut: true, keys: RIG.loom([-0.2, 2.45, -1.2], { az: -6, d0: 3.6, d1: 2.6, h: 2.1, fov: 36, dur: 1.86 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.cab(1); s.pizza.visible = false;
      act(put(g, -0.2, -1.2), t, [[0, P('idle', { face: 'happy', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.5 }] })], [0.5, P('idle', { face: 'shock', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.3 }] })], [1.2, P('idle', { face: 'worried', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 1.2 }], tilt: -0.08 })]]); } },
  // 4 "Even the emergency pizza he'd hidden behind the vegetables?" — into the fridge
  { at: 9.86, set: 'kitchen', dof: 0.3, dofY: 0.5, cut: true, keys: RIG.push([-5.5, 1.9, -3.1], { az: -6, arc: 8, d0: 7.0, d1: 3.8, h0: 2.4, h1: 2.1, fov0: 38, fov1: 32, dur: 3.56 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.fridgeOpen(ramp(t, 0.2, 0.9)); s.pizza.visible = false; s.veg.position.x = 0.9 * ramp(t, 1.8, 3.0);
      act(put(g, -3.7, -1.3), t, [[0, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.5, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.3 }] })], [3.0, P('idle', { dir: -0.6, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.3 }] })]]); reachTo(g, 1, [-5.0 + 1.1 * ramp(t, 1.8, 3.0), 1.65, -2.6], ramp(t, 1.2, 1.8)); } },
  // 5 "Gone." — the vertigo effect on the empty shelf
  { at: 13.42, set: 'kitchen', dof: 0.3, dofY: 0.5, cut: true, keys: RIG.dollyZoom([-5.5, 1.7, -3.3], { az: 4, d0: 3.6, d1: 7.2, h: 1.9, fov0: 32, dur: 1.44 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.fridgeOpen(1); s.pizza.visible = false; s.veg.position.x = 0.9;
      act(put(g, -3.7, -1.3), t, [[0, P('idle', { dir: -0.6, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.3 }] })], [0.7, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 6 "He blamed his little brother."
  { at: 14.86, set: 'kitchen', dof: 0.25, dofY: 0.5, keys: RIG.orbit([0.0, 1.5, -0.7], { az0: -24, az1: 20, d: 8.2, h: 2.2, fov: 40, dur: 1.64 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy, b = KC().bro; s.pizza.visible = false;
      act(put(g, -1.0, -0.9), t, [[0, P('point', { dir: 0.7, face: 'angry' })], [0.8, P('point', { dir: 0.7, face: 'angry', arms: [null, { a: 1.5, e: 0.04 }] })]]);
      act(put(b, 1.0, -0.5), t, [[0, P('idle', { dir: -0.5, face: 'happy', hold: [null, 'cup'], arms: [null, { a: 0.9, e: 1.8 }] })], [0.6, P('shrug', { dir: -0.5, face: 'smile', hold: [null, 'cup'] })], [1.2, P('shrug', { dir: -0.4, face: 'happy', hold: [null, 'cup'], tilt: 0.1 })]]); } },
  // 7 "Until one night, he decided to catch the thief."
  { at: 16.5, set: 'kitchen', place: 'THAT NIGHT', dof: 0.35, dofY: 0.5, cut: true, roll: roll(7, -5), keys: RIG.orbit([1.0, 1.6, 0.6], { az0: 32, az1: -20, d: 12.5, h: 3.4, dh: 0.5, fov: 40, dur: 3.1 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj;
      act(put(g, 0.9, 0.4), t, [[0, P('idle', { dir: 0.3, face: 'neutral', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [0.7, P('think', { dir: 0.2, face: 'smug' })], [1.8, P('think', { dir: 0, face: 'determined' })], [2.6, P('fists', { dir: 0, face: 'determined', arms: [{ a: 0.4, e: 1.9 }, { a: 0.4, e: 1.9 }] })]]); } },
  // 8 "He put cookies inside a locked box."
  { at: 19.6, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: RIG.orbit([1.5, TT() + 0.9, 0.6], { az0: -38, az1: 20, d: 5.2, h: TT() + 1.5, fov: 36, dur: 2.42 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; const o = t < 0.2 ? 1 : 1 - ramp(t, 1.1, 1.4); s.boxOpen(o); s.cookies.visible = true;
      act(put(g, 1.5, -0.2), t, [[0, P('idle', { face: 'smug', hold: [null, 'cookie'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.7 }] })], [0.8, P('idle', { face: 'smug', hold: [null, 'cookie'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.1, e: 0.8 }], lean: 0.08 })], [1.4, P('idle', { face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.4 }] })], [2.2, P('idle', { face: 'determined', arms: [{ a: 0.3, e: 0.3 }, { a: 0.4, e: 0.3 }] })]]); reachTo(g, 1, [1.5, TT() + 0.55, 0.9], ramp(t, 0.1, 0.5) * (1 - ramp(t, 1.0, 1.4))); } },
  // 9 "He hid the key."
  { at: 22.02, set: 'kitchen', dof: 0.35, dofY: 0.5, cut: true, keys: RIG.reveal([5.6, 2.0, -2.4], [6.15, 1.5, -3.7], { az: -8, d: 6.0, h: 2.5, fov: 34, dur: 1.16 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.keyProp.visible = t > 0.5;
      act(put(g, 5.5, -2.5), t, [[0, P('idle', { dir: 0.5, face: 'smug', hold: [null, 'key'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 0.5 }] })], [0.5, P('idle', { dir: 0.5, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 0.5 }] })], [1.1, P('idle', { dir: 0.1, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 0.4, e: 0.3 }], tilt: -0.08 })]]); reachTo(g, 1, [6.0, 1.5, -3.4], ramp(t, 0.1, 0.5)); } },
  // 10 "Then he went to sleep." — the lamp goes off, he lies down; the camera cranes up
  { at: 23.18, set: 'bedroom', cut: true, dof: 0.3, dofY: 0.5, keys: RIG.crane([-2.2, 1.6, -2.5], { az: 6, d: 7.6, h0: 1.4, h1: 3.9, fov: 40, dur: 2.08 }),
    update(s, p, t, T) { s.setMood('night'); const g = BC().pj; const lamp = 1 - ramp(t, 1.0, 1.15); s.lampK(lamp); s.setClock('11:58'); const lie = ramp(t, 0.2, 1.3);
      act(put(g, -2.2, -3.0, 0.55), t, [[0, P('sit', { face: 'lidded', arms: [{ a: 0.3, e: 0.9 }, { a: 0.3, e: 0.9 }] })], [0.9, P('sit', { face: 'lidded', lean: 0.12, arms: [{ a: 0.2, e: 0.5 }, { a: 0.2, e: 0.5 }] })], [1.6, P('sit', { face: 'lidded', arms: [{ a: 0.12, e: 0.15 }, { a: 0.12, e: 0.15 }] })]]);
      const settle = lie + 0.05 * Math.sin(Math.min(1, lie) * Math.PI) * (1 - ramp(t, 1.3, 1.9)), br = ramp(t, 1.4, 1.9) * Math.sin(T * 2.4);   // he drops onto the pillow, bounces once, then breathes
      g.userData.card.rotation.z = -1.4 * settle - 0.02 * br; g.position.y = 0.55 - 0.95 * lie + 0.012 * br; } },
  // 11 "At 2 AM, he heard a noise in the kitchen."
  { at: 25.26, set: 'bedroom', cut: true, dof: 0.3, dofY: 0.5, keys: RIG.reveal([0.3, 1.7, -3.4], [-1.6, 2.2, -3.0], { az: 4, d: 7.2, h: 2.4, fov: 40, dur: 2.6, hold: 0.42, drift: 0.4 }),
    update(s, p, t, T) { s.setMood('night'); const g = BC().pj; s.setClock('2:00'); s.lampK(0); const up = ramp(t, 0.9, 1.1);
      act(put(g, -2.2, -3.0, 0.55 - 0.95 * (1 - up)), t, [[0, P('sit', { face: 'lidded', arms: [{ a: 0.3, e: 0.9 }, { a: 0.3, e: 0.9 }] })], [1.0, P('sit', { face: 'shock', arms: [{ a: 0.3, e: 0.9 }, { a: 2.2, e: 0.7 }] })], [1.8, P('sit', { face: 'worried', arms: [{ a: 0.3, e: 0.9 }, { a: 2.2, e: 2.4 }], dir: 0.4 })]]); g.userData.card.rotation.z = -1.4 * (1 - up); } },
  // 12 "He rushed downstairs." — side-on, the camera runs with him
  { at: 27.86, set: 'hall', cut: true, dof: 0.2, dofY: 0.5, keys: RIG.track([-3.4, TOP_Y + 1.4, 0], [4.6, 1.6, 0], { az: 0, d: 6.6, h: 3.4, lead: 0.5, fov: 38, dur: 1.72 }),
    update(s, p, t, T) { s.setMood('night'); const g = HC().pj, x = -4.2 + 9.2 * ramp(t, 0.1, 1.6); walkTo(put(g, x, 0, stairY(x)), t, P('idle', { dir: 0.85, face: 'shock', lean: 0.14, arms: [{ a: 0.6, e: 0.8 }, { a: 0.6, e: 0.8 }] }), 2.6, 1.5); } },
  // 13 "The kitchen was empty."
  { at: 29.58, set: 'kitchen', cut: true, dof: 0.2, dofY: 0.5, keys: RIG.push([1.2, 1.9, -0.2], { az: 16, arc: -16, d0: 14.5, d1: 11.5, h0: 4.6, h1: 3.4, fov0: 50, fov1: 46, dur: 1.54 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; walkTo(put(g, 6.3 - 2.0 * ramp(t, 0.2, 1.5), 0.7), t, P('idle', { dir: -0.7, face: 'worried', lean: 0.05, arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] }), 1.0, 0.7); s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true; } },
  // 14 "The box was open."
  { at: 31.12, set: 'kitchen', cut: true, dof: 0.45, dofY: 0.5, keys: RIG.push([1.5, TT() + 0.4, 0.9], { az: 0, arc: -8, d0: 6.0, d1: 3.8, h0: 3.1, h1: 2.4, fov0: 36, fov1: 32, dur: 1.64 }),
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(0.4 + 0.6 * ramp(t, 0, 0.3)); s.cookies.visible = false; s.crumbs.visible = true; } },
  // 15 "The cookies were gone." — looking into the empty box, he grabs his head
  { at: 32.76, set: 'kitchen', cut: true, dof: 0.4, dofY: 0.5, keys: [K(0, 1.6, TT() + 2.5, 3.0, 1.5, TT() + 0.3, 0.9, 36), K(0.85, 1.55, TT() + 2.2, 2.7, 1.5, TT() + 0.3, 0.9, 32), K(1.68, 1.5, TT() + 1.9, 2.4, 1.5, TT() + 0.3, 0.9, 28)],
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true;
      act(put(g, 1.5, -0.6), t, [[0, P('idle', { face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [0.9, P('handsUp', { face: 'shock', arms: [{ a: 2.1, e: 2.6 }, { a: 2.1, e: 2.6 }] })]]); } },
  // 16 "But then, he noticed something terrifying." — the vertigo effect on his face
  { at: 34.44, set: 'kitchen', cut: true, dof: 0.5, dofY: 0.5, keys: RIG.dollyZoom([1.2, 2.4, 0.8], { az: -4, d0: 3.6, d1: 7.4, h: 2.4, fov0: 40, dur: 3.48 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true;
      act(put(g, 1.2, 0.8), t, [[0, P('idle', { dir: 0.2, face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.0, P('idle', { dir: -0.3, face: 'worried', tilt: -0.08 })], [1.4, P('idle', { dir: -0.5, face: 'shock', arms: [{ a: 0.8, e: 0.4 }, { a: 0.8, e: 0.4 }] })], [3.0, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 17 "There was a note beside the empty box."
  { at: 37.92, set: 'kitchen', cut: true, dof: 0.4, dofY: 0.5, keys: RIG.reveal([1.5, TT() + 0.35, 0.9], [2.0, TT() + 0.05, 1.4], { az: 6, d: 4.6, h: TT() + 1.8, fov: 34, dur: 2.82, drift: 0.8 }),
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true; s.note.visible = true; s.noteLines(4); } },
  // 18 "It said, nice try. Hide the key somewhere better next time." — the note, line by line with the voice
  { at: 40.74, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: [K(0, 2.7, TT() + 2.8, 3.4, 2.0, TT(), 1.4, 36), K(2.2, 2.4, TT() + 2.4, 3.0, 2.0, TT(), 1.4, 32), K(4.56, 2.2, TT() + 2.1, 2.7, 2.0, TT(), 1.4, 28)],
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(1); s.cookies.visible = false; s.note.visible = true; s.noteLines(T < 41.7 ? 0 : T < 42.9 ? 1 : T < 43.7 ? 2 : T < 44.2 ? 3 : 4); } },
  // 19 "He checked the handwriting. It looked exactly like his." — the note beside his shopping list on the fridge
  { at: 45.3, set: 'kitchen', cut: true, dof: 0.3, dofY: 0.5, keys: [K(0, -5.1, 2.4, 1.2, -5.4, 2.15, -2.4, 36), K(1.7, -5.3, 2.35, 0.3, -5.4, 2.15, -2.4, 28), K(3.62, -5.2, 2.3, 1.6, -5.4, 2.15, -2.4, 32)],
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.fridgeOpen(0); s.cmpNote.visible = true; s.noteLines(4);
      act(put(g, -3.6, -1.6), t, [[0, P('idle', { dir: -0.7, face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.5 }], hold: [null, 'paper'] })], [1.7, P('idle', { dir: -0.6, face: 'shock', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.5 }] })], [3.0, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 20 "The next night, he set up a camera."
  { at: 48.92, set: 'kitchen', place: 'THE NEXT NIGHT', cut: true, dof: 0.35, dofY: 0.5, keys: RIG.orbit([-4.7, 2.0, 2.7], { az0: 30, az1: -18, d: 9.2, h: 3.0, fov: 38, dur: 1.7 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.tripod.visible = true;
      act(put(g, -4.2, 2.9), t, [[0, P('idle', { dir: -0.7, face: 'determined', arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.5 }] })], [0.8, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.3 }] })], [1.3, P('cheer', { dir: -0.3, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 2.6, e: 0.4 }] })]]); reachTo(g, 1, [-5.1, 2.3, 2.6], ramp(t, 0.1, 0.5) * (1 - ramp(t, 1.0, 1.3))); } },
  // 21 "At midnight, someone entered the kitchen." — night vision, a fixed wide
  { at: 50.62, set: 'kitchen', cctv: true, cut: true, keys: CCTV(2.2, 1.2, -0.3, 56, 54, 2.94),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(0); s.cookies.visible = true; if (t > 1.5) sleepWalk(put(g, 6.6 - 1.9 * ramp(t, 1.5, 2.94), 0.8), t, 0.9); } },
  // 22 "It was him. Half asleep." — a digital zoom on the face
  { at: 53.56, set: 'kitchen', cctv: true, dof: 0.0, keys: CCTV(3.4, 2.2, 0.8, 38, 28, 2.2),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(0); sleepWalk(put(g, 3.5 - 0.5 * t, 0.8), t + 2, 0.5); g.userData.pose.face = 'lidded'; } },
  // 23 "He took the cookies," — at the table: the key, the lid, a cookie
  { at: 55.92, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 1.7, 0.2, 36, 32, 1.2),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(ramp(t, 0.3, 0.6)); s.cookies.visible = t < 0.9;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ hold: [null, 'key'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.5 }] })], [0.5, SLEEP({ hold: [null, 'key'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.5 }] })], [0.9, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.6 }] })], [1.2, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.9, e: 2.3 }] })]]); } },
  // 24 "ate them," — chewing, close
  { at: 57.12, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 2.2, -0.2, 36, 32, 0.78),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 2.1, e: 2.4 }] })], [0.4, SLEEP({ face: 'happy', hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 2.1, e: 2.4 }] })]]); g.userData.pose.mouth = 0.2 + 0.5 * Math.abs(Math.sin(T * 17)); } },
  // 25 "looked directly at the camera," — slow push, he turns to the lens
  { at: 57.9, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 2.2, -0.2, 32, 26, 1.6),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ dir: 0.6, arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.0, SLEEP({ dir: -0.5, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.5, SLEEP({ dir: -0.9, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); } },
  // 26 "and whispered, you'll never catch me."
  { at: 59.5, set: 'kitchen', cctv: true, keys: CCTV(1.5, 2.2, -0.2, 24, 21, 2.6),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ dir: -0.9, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.2, SLEEP({ dir: -0.95, face: 'smug', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); talk(g.userData, T, [[60.5, 61.7]]); } },
  // 27 "Then he walked straight into a wall."
  { at: 62.1, set: 'kitchen', cctv: true, cut: true, keys: CCTV(4.4, 1.5, -1.6, 50, 48, 2.04),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; const w = 6.55, x = Math.min(w, 3.2 + 2.6 * t), hit = x >= w - 0.001, th = Math.max(0, t - (w - 3.2) / 2.6);
      if (!hit) sleepWalk(put(g, x, -1.8), t, 1.1); else { act(put(g, w - 0.35 * Math.min(1, th * 5), -1.8), th, [[0, SLEEP({ dir: 0.8 })], [0.15, P('idle', { face: 'shock', dir: 0.8, tilt: -0.22, squash: 0.14, lean: -0.15, arms: [{ a: 1.9, e: 0.4 }, { a: 1.9, e: 0.4 }] }), 'out'], [0.7, P('idle', { face: 'lidded', dir: 0.5, tilt: 0.1, arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); } s.stars.visible = hit; s.stars.position.set(w - 0.5, 2.9, -1.7); s.stars.rotation.y = T * 5; } },
];

// ---- director pass: life, people in frame, splits
const drowsy = (g, T, k = 1) => { const q = g.userData.pose; q.tilt = (q.tilt || 0) + k * 0.13 * Math.sin(T * 2.6); q.lean = (q.lean || 0) + k * 0.1 * Math.sin(T * 1.7 + 1); if (q.arms) q.arms = q.arms.map((a, i) => a && { ...a, a: a.a + k * 0.32 * Math.sin(T * 3.3 + i * 2), e: a.e + k * 0.18 * Math.sin(T * 2.3 + i) }); };
const wrap = (i, f) => { const u = SHOTS[i].update; SHOTS[i].update = (s, p, t, T) => { u(s, p, t, T); f(s, p, t, T); }; };
[10, 21, 22, 23, 25, 26].forEach(i => wrap(i, (s, p, t, T) => { const g = (i === 10 ? BC() : KC()).pj; if (g.visible) drowsy(g, T, 1.2); }));
const alive2 = (i, k = 0.8) => wrap(i, (s, p, t, T) => { for (const g of [KC().guy, KC().pj, KC().bro, BC().pj]) if (g && g.visible) drowsy(g, T + i, k); });
[0, 1, 2, 3, 4, 6, 7, 8, 9, 11, 16, 19, 20, 27].forEach(i => alive2(i, 1.1));
// people in the insert chain (14, 17, 18): he stands at the table in the far side
const standBy = (i, x, z, face) => wrap(i, (s, p, t, T) => { const g = KC().pj; act(put(g, x, z), t, [[0, P('idle', { dir: 0.0, face, lean: 0.05, arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.2, P('idle', { dir: 0.1, face, lean: 0.1, arms: [{ a: 0.5, e: 0.5 }, { a: 1.3, e: 0.4 }] })]]); drowsy(g, T, 0.7); });
standBy(14, 2.0, -1.6, 'worried'); standBy(17, 2.4, -0.8, 'shock'); standBy(18, 2.4, -0.8, 'shock'); standBy(13, 4.0, 0.2, 'worried');
// split the shots that swallow a sentence start; the clone keeps the acting running
const split = (i, at, keys) => { const o = SHOTS[i], c = { ...o, at, keys, cut: true, place: undefined, update: (s, p, t, T) => o.update(s, p, t + (at - o.at), T) }; SHOTS.splice(i + 1, 0, c); };
split(22, 54.8, CCTV(3.0, 2.0, 0.8, 30, 26, 1.1));
split(19, 46.8, [K(0, -2.2, 3.4, 4.2, -4.6, 1.8, -2.2, 42), K(2.5, -2.8, 3.2, 3.6, -4.6, 1.8, -2.2, 38)]);
split(18, 42.9, [K(0, 4.2, TT() + 2.3, 3.4, 2.0, TT(), 1.4, 36), K(2.4, 3.6, TT() + 2.0, 3.0, 2.0, TT(), 1.4, 30)]);
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;

const WORDS = [
  ["The", 0.00, 0.22], ["guy", 0.22, 0.46], ["who", 0.46, 0.70], ["kept", 0.70, 0.90], ["hiding", 0.90, 1.18], ["food", 1.18, 1.70],
  ["from", 1.70, 1.92], ["himself.", 1.92, 2.44], ["Every", 3.58, 3.80], ["morning,", 3.80, 4.20], ["a", 4.46, 4.52], ["guy", 4.52, 4.70],
  ["found", 4.70, 4.98], ["his", 4.98, 5.16], ["snacks", 5.16, 5.46], ["missing.", 5.46, 5.86], ["His", 6.42, 6.54], ["cookies,", 6.54, 6.80],
  ["gone.", 7.24, 7.44], ["His", 8.00, 8.12], ["chocolate,", 8.12, 8.50], ["gone.", 8.88, 9.16], ["Even", 9.86, 10.08], ["the", 10.08, 10.20],
  ["emergency", 10.20, 10.56], ["pizza", 10.56, 11.06], ["he'd", 11.06, 11.34], ["hidden", 11.34, 11.52], ["behind", 11.52, 11.76], ["the", 11.76, 11.92],
  ["vegetables?", 11.92, 12.30], ["Gone.", 13.42, 13.98], ["He", 14.86, 15.06], ["blamed", 15.06, 15.30], ["his", 15.30, 15.46], ["little", 15.46, 15.64],
  ["brother.", 15.64, 15.98], ["Until", 16.50, 16.80], ["one", 16.80, 17.10], ["night,", 17.10, 17.36], ["he", 17.62, 17.74], ["decided", 17.74, 17.98],
  ["to", 17.98, 18.26], ["catch", 18.26, 18.54], ["the", 18.54, 18.82], ["thief.", 18.82, 19.00], ["He", 19.60, 19.76], ["put", 19.76, 19.94],
  ["cookies", 19.94, 20.28], ["inside", 20.28, 20.68], ["a", 20.68, 20.84], ["locked", 20.84, 21.12], ["box.", 21.12, 21.52], ["He", 22.02, 22.16],
  ["hid", 22.16, 22.32], ["the", 22.32, 22.50], ["key.", 22.50, 22.68], ["Then", 23.18, 23.48], ["he", 23.48, 23.86], ["went", 23.86, 24.02],
  ["to", 24.02, 24.18], ["sleep.", 24.18, 24.44], ["At", 25.26, 25.36], ["2 AM,", 25.36, 25.90], ["he", 26.24, 26.32], ["heard", 26.32, 26.48],
  ["a", 26.48, 26.60], ["noise", 26.60, 26.86], ["in", 26.86, 27.04], ["the", 27.04, 27.14], ["kitchen.", 27.14, 27.40], ["He", 27.86, 28.06],
  ["rushed", 28.06, 28.36], ["downstairs.", 28.36, 28.90], ["The", 29.58, 29.68], ["kitchen", 29.68, 29.94], ["was", 29.94, 30.16], ["empty.", 30.16, 30.56],
  ["The", 31.12, 31.20], ["box", 31.20, 31.52], ["was", 31.52, 31.82], ["open.", 31.82, 32.22], ["The", 32.76, 32.86], ["cookies", 32.86, 33.20],
  ["were", 33.20, 33.50], ["gone.", 33.50, 33.88], ["But", 34.44, 34.60], ["then,", 34.60, 34.92], ["he", 35.18, 35.38], ["noticed", 35.38, 35.64],
  ["something", 35.64, 36.08], ["terrifying.", 36.08, 36.76], ["There", 37.92, 38.44], ["was", 38.44, 38.60], ["a", 38.60, 38.70], ["note", 38.70, 39.00],
  ["beside", 39.00, 39.36], ["the", 39.36, 39.56], ["empty", 39.56, 39.80], ["box.", 39.80, 40.16], ["It", 40.74, 40.84], ["said,", 40.84, 41.10],
  ["nice", 41.70, 41.86], ["try.", 41.86, 42.24], ["Hide", 42.86, 43.06], ["the", 43.06, 43.20], ["key", 43.20, 43.36], ["somewhere", 43.36, 43.66],
  ["better", 43.66, 44.04], ["next", 44.04, 44.36], ["time.", 44.36, 44.62], ["He", 45.30, 45.52], ["checked", 45.52, 45.72], ["the", 45.72, 45.92],
  ["handwriting.", 45.92, 46.22], ["It", 46.80, 46.92], ["looked", 46.92, 47.10], ["exactly", 47.10, 47.68], ["like", 47.68, 48.04], ["his.", 48.04, 48.28],
  ["The", 48.92, 49.10], ["next", 49.10, 49.32], ["night,", 49.32, 49.58], ["he", 49.76, 49.90], ["set", 49.90, 50.06], ["up", 50.06, 50.20],
  ["a", 50.20, 50.28], ["camera.", 50.28, 50.62], ["At", 50.62, 51.20], ["midnight,", 51.20, 51.58], ["someone", 51.58, 52.26], ["entered", 52.26, 52.60],
  ["the", 52.60, 52.78], ["kitchen.", 52.78, 53.08], ["It", 53.56, 53.68], ["was", 53.68, 53.86], ["him.", 53.86, 54.16], ["Half", 54.76, 54.92],
  ["asleep.", 54.92, 55.32], ["He", 55.92, 56.02], ["took", 56.02, 56.18], ["the", 56.18, 56.34], ["cookies,", 56.34, 56.58], ["ate", 57.12, 57.22],
  ["them,", 57.22, 57.56], ["looked", 57.90, 58.02], ["directly", 58.02, 58.46], ["at", 58.46, 58.70], ["the", 58.70, 58.78], ["camera,", 58.78, 59.14],
  ["and", 59.50, 59.74], ["whispered,", 59.74, 60.24], ["you'll", 60.48, 60.76], ["never", 60.76, 61.10], ["catch", 61.10, 61.42], ["me.", 61.42, 61.68],
  ["Then", 62.10, 62.46], ["he", 62.46, 62.82], ["walked", 62.82, 63.02], ["straight", 63.02, 63.46], ["into", 63.46, 63.76], ["a", 63.76, 63.88],
  ["wall.", 63.88, 64.14],
];
// debug view: window.view('kitchen', 'night', [cx,cy,cz], [lx,ly,lz], fov, setupFn) draws one frame from any camera
window.view = (setName, mood, c, l, fov = 40, fn) => {
  const s = { at: 0, set: setName, dur: 2, start: 0, keys: [K(0, ...c, ...l, fov), K(2, ...c, ...l, fov)], update(set) { set.setMood(mood); fn?.(set); } };
  SHOTS.push(s); const i = SHOTS.length - 1; drawShot(i, 0.5, rtA); SHOTS.pop();
  mixMat.uniforms.a.value = rtA.readBuffer.texture; mixMat.uniforms.b.value = rtB.readBuffer.texture; mixMat.uniforms.k.value = 0; mixMat.uniforms.whip.value = 0; mixMat.uniforms.tilt.value = 0;
  renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
};

const CAPTIONS = WORDS.map(([word, a, b], i) => ({ word, t0: a, t1: Math.min(WORDS[i + 1]?.[1] ?? b + 0.4, b + 0.5) }));

function shotAt(T) { let i = SHOTS.findIndex(s => T < s.start + s.dur); return i < 0 ? SHOTS.length - 1 : i; }

function drawChip(T) {
  const s = SHOTS[shotAt(T)]; if (!s.place) return;
  const a = clamp01((T - s.start) / 0.3) * clamp01((s.start + s.dur - T) / 0.25 + 0.2); cctx.save(); cctx.globalAlpha = a; cctx.translate(W / 2, H * 0.1 + (1 - a) * -14);
  cctx.font = `800 ${Math.round(30 * SCALE)}px "Arial Black", Arial, sans-serif`; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
  const w = cctx.measureText(s.place).width + 48 * SCALE, h = 56 * SCALE; cctx.fillStyle = 'rgba(15,20,40,.72)'; cctx.beginPath(); cctx.roundRect(-w / 2, -h / 2, w, h, h / 2); cctx.fill();
  cctx.fillStyle = '#fff'; cctx.fillText(s.place, 0, 2 * SCALE); cctx.restore();
}
function drawHud(T) {   // the night-vision camera's overlay: name, timecode, a blinking REC
  const s = SHOTS[shotAt(T)]; if (!s.cctv) return;
  const sec = Math.max(0, Math.floor(T - 50.62)); cctx.save(); cctx.font = `700 ${Math.round(24 * SCALE)}px "DejaVu Sans Mono", monospace`; cctx.textBaseline = 'top'; cctx.fillStyle = '#d8ffd8'; cctx.shadowColor = '#000'; cctx.shadowBlur = 4 * SCALE;
  cctx.fillText('CAM 01  NIGHT', 28 * SCALE, 40 * SCALE); cctx.fillText('00:00:' + String(sec % 60).padStart(2, '0'), 28 * SCALE, 72 * SCALE);
  if ((T * 1.4) % 1 < 0.65) { cctx.fillStyle = '#ff3030'; cctx.beginPath(); cctx.arc(W - 120 * SCALE, 54 * SCALE, 9 * SCALE, 0, 7); cctx.fill(); cctx.fillStyle = '#d8ffd8'; cctx.fillText('REC', W - 100 * SCALE, 42 * SCALE); }
  cctx.restore();
}
function drawCaption(T) {
  cctx.clearRect(0, 0, W, H); drawChip(T); drawHud(T);
  const c = q.has("nocap") ? null : CAPTIONS.find(c => T >= c.t0 && T < c.t1);
  if (!c) return;
  const pop = 1 + 0.12 * (1 - clamp01((T - c.t0) / 0.08));
  cctx.save();
  cctx.translate(W / 2, H * 0.7); cctx.scale(pop, pop);
  cctx.font = `900 ${Math.round(46 * SCALE)}px "Arial Black", Arial, Helvetica, sans-serif`;
  cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
  cctx.lineJoin = 'round'; cctx.lineWidth = 9 * SCALE; cctx.strokeStyle = '#000';
  cctx.strokeText(c.word, 0, 0);
  cctx.fillStyle = '#fff'; cctx.fillText(c.word, 0, 0);
  cctx.restore();
}

// a whole-picture hold late in every other shot (the references hold a still in about half their shots)
function holdT(T) {
  const i = shotAt(T), s = SHOTS[i], t = T - s.start;
  if (T > DURATION - 0.55) return DURATION - 0.55;   // the last picture settles and stays
  // 24 new pictures a second in the 30 fps file, like the references: every fifth frame repeats the one before
  // (the repeat sits on the frame a 24 fps resampling skips, so the motion stays continuous on that grid)
  const f = Math.round(T * 30);
  return f % 5 === 3 ? (f - 1) / 30 : T;
}
function seek(T) {
  window.lastT = T; renderer.info.reset();
  T = Math.min(Math.max(T, 0), DURATION - 1e-6);
  const Tc = T; T = holdT(T);
  const i = shotAt(T), s = SHOTS[i];
  let a = i, b = -1, k = 0;
  const end = s.start + s.dur;
  if (i + 1 < SHOTS.length && !SHOTS[i + 1].cut && T > end - DISSOLVE / 2) { b = i + 1; k = (T - (end - DISSOLVE / 2)) / DISSOLVE; }
  else if (i > 0 && !s.cut && T < s.start + DISSOLVE / 2) { a = i - 1; b = i; k = (T - (s.start - DISSOLVE / 2)) / DISSOLVE; }
  drawShot(a, T, rtA);
  if (b >= 0) drawShot(b, T, rtB);
  mixMat.uniforms.a.value = rtA.readBuffer.texture; mixMat.uniforms.b.value = rtB.readBuffer.texture;
  mixMat.uniforms.k.value = b >= 0 ? k : 0;
  mixMat.uniforms.flash.value = s.flash ? clamp01(s.flash((T - s.start) / s.dur)) : 0;
  { // every join is a whip pan: the picture smears along the pan direction as the shot ends and clears as the next one starts, so the cut is hidden inside camera motion
    const W = 0.1, toNext = SHOTS[i + 1] ? SHOTS[i + 1].start - T : 9, fromStart = i > 0 ? T - s.start : 9, d = Math.min(toNext, fromStart), j = toNext < fromStart ? i + 1 : i;
    const w = clamp01(1 - d / W); mixMat.uniforms.whip.value = w * w * (3 - 2 * w);
    mixMat.uniforms.wdir.value.set(j % 2 ? 1 : -1, j % 3 === 0 ? 0.18 : -0.08);
    mixMat.uniforms.tilt.value = 0;
  }
  // the light drifts through each shot (the references' brightness changes inside a shot)
  { const m = SETS[SHOTS[i].set].mood; renderer.toneMappingExposure = (m?.exp ?? 1.3) * (0.97 + 0.06 * clamp01((T - s.start) / s.dur));
    mixMat.uniforms.gain.value.set(...(m?.gain ?? [1, 1, 1])); mixMat.uniforms.lift.value = m?.lift ?? 0.07; mixMat.uniforms.cctv.value = s.cctv ? 1 : 0; mixMat.uniforms.time.value = (T * 7.3) % 50;
    mixMat.uniforms.dof.value = s.dof ?? 0; mixMat.uniforms.dofY.value = s.dofY ?? 0.5; }
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
  drawCaption(Tc);
}

window.SHORT = {
  fps: FPS, width: W, height: H, duration: DURATION,
  captions: CAPTIONS,
  shots: SHOTS.map(s => ({ start: s.start, dur: s.dur, text: s.text })),
};
window.frameKey = T => { T = Math.min(Math.max(T, 0), DURATION - 1e-6); return holdT(T) + '|' + CAPTIONS.findIndex(c => T >= c.t0 && T < c.t1); };   // two frames with the same key are the same picture
window.frameLuma = () => { const c = document.createElement('canvas'); c.width = 24; c.height = 40; const g = c.getContext('2d'); g.drawImage(renderer.domElement, 0, 0, 24, 40); const d = g.getImageData(0, 0, 24, 40).data; let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i] + d[i + 1] + d[i + 2]; return m / (d.length / 4 * 3); };   // a blank frame reads ~0: the renderer retries it
window.seek = seek; window.DBG = { SETS, THREE, camera, SHOTS, shotAt, PEOPLE, bodyTexture, headTexture, inScene };   // used by colab/export_frames.mjs

// Audio master like the references: about -14 LUFS, flat level (gentle compression), a quiet desert-wind bed
// ~17 dB under the voice so pauses never fall silent, 48 kHz stereo, peaks kept under -1.5 dBFS.
window.masterAudio = async function (voice) {
  const n = voice.length, off = new OfflineAudioContext(2, n, 48000);
  const src = off.createBufferSource(); src.buffer = voice;
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -32; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
  src.connect(comp).connect(off.destination);
  const noise = off.createBuffer(2, 48000 * 4, 48000);
  { const l = noise.getChannelData(0), r = noise.getChannelData(1); let b = 0, b2 = 0; for (let i = 0; i < l.length; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); b2 = 0.985 * b2 + 0.015 * (Math.random() * 2 - 1); l[i] = b * 6; r[i] = (0.85 * b + 0.15 * b2) * 6; } }   // nearly mono, like the references
  const bed = off.createBufferSource(); bed.buffer = noise; bed.loop = true;
  const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
  const bedGain = off.createGain(); bedGain.gain.value = 0;
  bed.connect(lp).connect(bedGain).connect(off.destination);
  src.start(); bed.start();
  const out = await off.startRendering(), L = out.getChannelData(0), R = out.getChannelData(1);
  // gain to target: mean power of the 400 ms blocks above a -45 dB gate (a rough integrated loudness)
  let sum = 0, cnt = 0;
  for (let i = 0; i + 19200 <= n; i += 9600) { let e = 0; for (let j = i; j < i + 19200; j++) e += L[j] * L[j]; e /= 19200; if (e > 3e-5) { sum += e; cnt++; } }
  const g = Math.pow(10, -17.2 / 20) / Math.sqrt(sum / Math.max(cnt, 1));
  for (const d of [L, R]) for (let i = 0; i < n; i++) { const x = d[i] * g; d[i] = Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.24 * Math.tanh((Math.abs(x) - 0.6) / 0.24)); }
  return [L, R];
};
window.drawInfo = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
// tuning aid: largest on-screen head (fraction of frame width) and its centre, for the last drawn shot
window.headFrac = () => {
  const sc = SETS[SHOTS[shotAt(window.lastT ?? 0)].set].scene, c = new THREE.Vector3(), e = new THREE.Vector3(), ws = new THREE.Vector3();
  let best = { w: 0 };
  for (const g of PEOPLE) {
    let v = g.visible, o = g; while (o.parent) { o = o.parent; v &&= o.visible; }
    if (o !== sc || !v) continue;
    g.userData.head.getWorldPosition(c); g.userData.head.getWorldScale(ws);
    e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.42 * ws.x).add(c);
    const a = c.clone().project(camera), b = e.project(camera);
    if (a.z > 1 || Math.abs(a.x) > 1.1 || Math.abs(a.y) > 1.1) continue;
    const w = Math.abs(b.x - a.x);   // radius in NDC = diameter as a fraction of width
    if (w > best.w) best = { w, x: (a.x + 1) / 2, y: (1 - a.y) / 2 };
  }
  return best;
};

// ---------------------------------------------------------------- preview
if (!RENDER) {
  document.body.classList.add('preview');
  const fit = () => { stage.style.zoom = Math.min(1, (innerHeight - 60) / H); };
  fit(); addEventListener('resize', fit);
  const scrub = document.getElementById('scrub'), label = document.getElementById('time');
  let playing = false, T = 0, last = performance.now(), exporting = false;
  const voice = new Audio('./audio/voice.mp3');   // browsers only start sound after a click: press Play
  document.getElementById('play').onclick = () => { playing = !playing; if (playing) { voice.currentTime = T; voice.play(); } else voice.pause(); };
  const exportBtn = document.getElementById('export');
  const hd = document.getElementById('hd');
  if (SCALE !== 1) Object.assign(hd, { href: '?', textContent: '720p' });
  exportBtn.textContent = `Export MP4 (${W}x${H})`;
  // In-browser export: every frame is drawn, then encoded with WebCodecs (H.264) and muxed to MP4.
  window.exportVideo = async (seconds = DURATION) => {
    if (exporting) return;
    if (!('VideoEncoder' in window)) return alert('This browser cannot encode video (no WebCodecs). Use Chrome or Edge.');
    exporting = true; playing = false; exportBtn.disabled = true;
    try {
      const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
      const pkg = await fetch('./package.json').then(r => r.json()).catch(() => ({}));
      // High profile first; phones that lack it fall back to Main, then Baseline
      let config;
      for (const codec of ['avc1.640032', 'avc1.4d0032', 'avc1.420032']) {
        const c = { codec, width: W, height: H, bitrate: Math.round(5e6 * SCALE * SCALE), framerate: FPS };
        if ((await VideoEncoder.isConfigSupported(c)).supported) { config = c; break; }
      }
      if (!config) throw new Error('H.264 encoding is not supported in this browser');
      // narration: decode the mp3, encode AAC (or Opus where AAC is missing), mux it next to the video
      const pcm0 = await new AudioContext({ sampleRate: 48000 }).decodeAudioData(await fetch('./audio/voice.mp3').then(r => r.arrayBuffer()));
      const [mL, mR] = await window.masterAudio(pcm0);
      let acfg = null;
      for (const [codec, mux] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
        const c = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
        if ('AudioEncoder' in window && (await AudioEncoder.isConfigSupported(c)).supported) { acfg = { c, mux }; break; }
      }
      const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: FPS },
        ...(acfg && { audio: { codec: acfg.mux, sampleRate: 48000, numberOfChannels: 2 } }), fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
      if (acfg) {
        const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: e => { throw e; } });
        aenc.configure(acfg.c);
        const n = Math.min(mL.length, Math.round(Math.min(seconds, DURATION) * 48000));
        for (let i = 0; i < n; i += 4800) {
          const e = Math.min(n, i + 4800), part = new Float32Array((e - i) * 2); part.set(mL.subarray(i, e)); part.set(mR.subarray(i, e), e - i);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: e - i, numberOfChannels: 2, timestamp: Math.round(i / 48 * 1000), data: part });
          aenc.encode(ad); ad.close();
        }
        await aenc.flush();
      }
      let failed = null;
      const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { failed = e; } });
      enc.configure(config);
      const out = document.createElement('canvas'); out.width = W; out.height = H;
      const octx = out.getContext('2d');
      const frames = Math.floor(Math.min(seconds, DURATION) * FPS);
      for (let f = 0; f < frames; f++) {
        if (failed) throw failed;
        seek(f / FPS);
        octx.drawImage(renderer.domElement, 0, 0); octx.drawImage(capCanvas, 0, 0);
        const vf = new VideoFrame(out, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: f % (FPS * 2) === 0 }); vf.close();
        while (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 5));
        if (f % 10 === 0) { label.textContent = `exporting ${Math.round(100 * f / frames)} %`; await new Promise(r => setTimeout(r)); }
      }
      await enc.flush();
      if (failed) throw failed;
      muxer.finalize();
      const name = `${pkg.name ?? 'short'}_v${pkg.version ?? 'dev'}${SCALE === 1 ? '' : `_${SCALE}x`}.mp4`;
      const url = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
      Object.assign(document.createElement('a'), { href: url, download: name }).click();
      label.textContent = 'saved ' + name;
    } catch (e) {
      alert('Export failed: ' + e.message);
    } finally {
      exporting = false; exportBtn.disabled = false;
    }
  };
  exportBtn.onclick = () => window.exportVideo();
  scrub.oninput = () => { T = scrub.value * DURATION; voice.currentTime = T; };
  const loop = now => {
    if (playing) { T = voice.ended ? 0 : voice.currentTime; if (voice.ended) { voice.currentTime = 0; voice.play(); } }
    last = now;
    if (!exporting) { seek(T); scrub.value = T / DURATION; label.textContent = T.toFixed(2) + ' / ' + DURATION.toFixed(2); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
} else {
  seek(0);
}
await Promise.all(LOADS); await document.fonts.ready;
Object.values(SETS).forEach(s => s.ready?.());
window.READY = true;



// what is in the frame just drawn (for the director): people, readable labels, the camera
window.frameInfo = () => {
  const i = shotAt(window.lastT ?? 0), s = SHOTS[i], set = SETS[s.set], sc = set.scene, c = new THREE.Vector3(), f = new THREE.Vector3(), e = new THREE.Vector3(), ws = new THREE.Vector3();
  const vis = o => { while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };
  const people = [];
  for (const g of PEOPLE) {
    if (!vis(g)) continue;
    g.userData.head.getWorldPosition(c); g.userData.head.getWorldScale(ws); g.getWorldPosition(f);
    const a = c.clone().project(camera); e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.42 * ws.x).add(c); const b = e.clone().project(camera), ft = f.clone().project(camera), P = g.userData.pose;
    people.push({ who: g.userData.look.body, hx: (a.x + 1) / 2, hy: (1 - a.y) / 2, hw: Math.abs(b.x - a.x), fy: (1 - ft.y) / 2, behind: a.z > 1,
      pose: [...P.arms.flatMap(r => [r.a, r.e]), P.hb || 0, P.tilt, P.lean, P.mouth, P.bob, P.squash, P.dir || 0], face: P.face });
  }
  const labels = [];
  for (const m of set.labels ?? []) { if (!vis(m)) continue; m.getWorldPosition(c); const q = c.clone().project(camera); if (q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
    const w = m.geometry.parameters.width * m.getWorldScale(ws).x; e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(w / 2).add(c); labels.push({ x: (q.x + 1) / 2, y: (1 - q.y) / 2, w: Math.abs(e.project(camera).x - q.x) }); }
  const d = camera.getWorldDirection(new THREE.Vector3());
  return { shot: i, set: s.set, mood: set.moodName, cctv: !!s.cctv, people, labels, cam: { pos: camera.position.toArray(), dir: d.toArray(), fov: camera.fov } };
};
