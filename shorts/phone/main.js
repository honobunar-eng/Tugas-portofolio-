// "The Fake Call" (phone): a 54 s vertical Short in three.js, timed to audio/voice.mp3.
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
  c.addPass(bloom);
  return c;
}
const rtA = shotComposer(), rtB = shotComposer();
window.PIPE = { rtA, rtB, renderer };   // for profiling
const mixMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: null }, b: { value: null }, k: { value: 0 }, flash: { value: 0 }, whip: { value: 0 }, wdir: { value: new THREE.Vector2(1, 0) }, tilt: { value: 0 }, texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D a, b; uniform float k, flash, whip, tilt; uniform vec2 texel, wdir; varying vec2 vUv;
    vec4 raw(vec2 uv){ return mix(texture2D(a, uv), texture2D(b, uv), k); }
    vec4 at(vec2 o){ return raw(vUv + o * texel); }
    void main(){
      float ty = tilt * smoothstep(.12, .5, abs(vUv.y - .5));   // tilt-shift: the picture goes soft toward the top and bottom edges (aerial shots read as a miniature)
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
      c = c * .86 + .07;   // lifted blacks: the references never crush shadows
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
LOADS.push(gltfLoader.loadAsync('./assets/models/ferrari.glb').then(g => { MODELS.ferrari = g.scene; }));   // three.js examples, CC-BY (see README)
const TRI_BUDGET = 90000;   // hero tier: scanned props keep their full detail (the heaviest is ~86k triangles)
const simplifier = new SimplifyModifier();
async function toBudget(root) {
  const list = []; root.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3; if (tris <= TRI_BUDGET) continue;
    try { o.geometry = await simplifier.modify(g, Math.floor(g.attributes.position.count * (1 - TRI_BUDGET / tris))); } catch (e) { console.warn('simplify failed', e.message); } }
}
const model = name => LOADS.push(gltfLoader.loadAsync(`./assets/models/${name}/${name}_1k.gltf`).then(async g => { await toBudget(g.scene); MODELS[name] = g.scene; }));
['street_lamp_02', 'fire_hydrant', 'metal_trash_can', 'painted_wooden_bench', 'outdoor_table_chair_set_01', 'standing_chalkboard_01', 'potted_plant_02', 'planter_box_01', 'planter_box_02', 'shrub_02', 'shrub_03', 'croissant', 'carrot_cake', 'strawberry_chocolate_cake', 'korean_public_payphone_01', 'water_manhole_cover'].forEach(model);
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
await Promise.all(LOADS); await document.fonts.ready;   // models are measured and fonts drawn while the sets are built
// ---------------------------------------------------------------- sets
const SETS = {};
function makeSet(name, build) { const scene = new THREE.Scene(); const set = { scene, reset() { }, frame() { } }; build(set, scene); SETS[name] = set; return set; }
const fitModel = (name, len) => { const m = MODELS[name]; const b = new THREE.Box3().setFromObject(m), s = new THREE.Vector3(); b.getSize(s); return len / Math.max(s.x, s.z); };
const TAU = Math.PI * 2, SANS = '"DejaVu Sans", Arial, sans-serif';
const C3 = h => new THREE.Color(h);
const mstd = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const mbas = (color, k = 1) => new THREE.MeshBasicMaterial({ color: C3(color).multiplyScalar(k) });

// ---- looks (character-lab format)
const LOOKS = {
  man: { body: '#3d78c8', garment: 'shirt', hair: 'side', hairColor: '#4a3020', brows: '#2a1e14' },
  stranger: { body: '#6a6a72', garment: 'coat', shape: 'tall', hair: 'receding', hairColor: '#3a3430', brows: '#2a2420', beardStyle: 'stubble', beard: '#3a3430', glasses: '#2a2a2e' },
  neighbor: { body: '#a85a3a', garment: 'shirt', shape: 'wide', hair: 'old', hairColor: '#b8b8b8', brows: '#9a9a9a', mustache: 'walrus', mustacheColor: '#c8c8c8', glasses: '#2a2a2e' },
  classmate: { body: '#8a4a9a', garment: 'dress', hair: 'pony', hairColor: '#c89a48', brows: '#7a5a28', lashes: true, hband: '#f0c840' },
  waver: { body: '#d8a838', garment: 'dress', hair: 'bob', hairColor: '#161214', brows: '#161214', lashes: true, earring: '#e2b84a' },
  mother: { body: '#b04a6a', garment: 'dress', hair: 'bun', hairColor: '#8a7a6a', brows: '#6a5a4a', glasses: '#c4402a', lashes: true, earring: '#e2b84a', blush: true, build: 1.1 },
  e1: { body: '#c4402a', garment: 'shirt', hair: 'spiky', hairColor: '#c89a48', brows: '#7a5a28', pattern: 'plaid', patternColor: '#1c1a1a', beardStyle: 'stubble', beard: '#7a5a28' },
  e2: { body: '#e8bb3c', garment: 'dress', hair: 'long', hairColor: '#5a3220', brows: '#3a2416', lashes: true },
  e3: { body: '#6a8098', garment: 'coat', hair: 'flat', hairColor: '#161214', brows: '#161214' },
  e4: { body: '#4a6a9a', garment: 'shirt', hair: 'curly', hairColor: '#6a3a1a', brows: '#3a2416', beardStyle: 'stubble', beard: '#5a3220', apron: '#e8e0c8' },
  // new extras from the inventory
  e5: { body: '#c4402a', garment: 'shirt', shape: 'wide', hair: 'short', hairColor: '#5a3220', brows: '#3a2416', pattern: 'plaid', patternColor: '#1c1a1a', beardStyle: 'full', beard: '#5a3220' },
  e6: { body: '#4a5a72', garment: 'suit', shape: 'tall', hair: 'receding', hairColor: '#8a8a8a', brows: '#6a6a6a', tie: '#8a2a2a' },
  e7: { body: '#6a7a4a', garment: 'coat', hair: 'buzz', hairColor: '#3a3430', brows: '#2a2420', hat: 'cap', hatColor: '#3a3a40' },
  e8: { body: '#2a6a8a', garment: 'shirt', hair: 'quiff', hairColor: '#8a5a2a', brows: '#5a3a1a', pattern: 'stripes', patternColor: '#e8e0c8' },
};

// ---- canvases
const concrete = (base, seam, cols = 4) => { const t = canvasTex(512, 512, (c, w, h) => { c.fillStyle = base; c.fillRect(0, 0, w, h); for (let i = 0; i < 420; i++) { c.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.035})`; c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 12, 2 + rnd() * 12); }
  c.strokeStyle = seam; c.lineWidth = 4; c.strokeRect(0, 0, w, h); for (let i = 1; i < cols; i++) { c.beginPath(); c.moveTo(i * w / cols, 0); c.lineTo(i * w / cols, h); c.stroke(); } }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
// the big screen: idle radar, red LAUNCH alarm, the five-missile map, FALSE ALARM
const MAPPOLY = [[[.04, .3], [.1, .22], [.2, .2], [.27, .27], [.25, .38], [.2, .52], [.14, .62], [.09, .55], [.05, .42]], [[.52, .24], [.6, .2], [.72, .2], [.9, .26], [.95, .4], [.82, .5], [.68, .46], [.58, .5], [.5, .38]], [[.44, .5], [.5, .56], [.54, .74], [.48, .88], [.42, .7]]];
const screenTex = canvasTex(1024, 560, (c, w, h, st = 'idle', t = 0) => {
  const base = { idle: '#0c2418', alarm: '#8a0a0a', map: '#0a1a3a', false: '#0c3a22', five: '#0a1a3a' }[st] ?? '#0c2418'; c.fillStyle = base; c.fillRect(0, 0, w, h);
  if (st === 'alarm') { const f = 0.5 + 0.5 * Math.sin(t * 18); c.fillStyle = `rgba(255,40,30,${0.25 + 0.45 * f})`; c.fillRect(0, 0, w, h); }
  c.strokeStyle = st === 'alarm' ? 'rgba(255,200,190,.25)' : 'rgba(120,255,170,.16)'; c.lineWidth = 2; for (let x = 0; x <= w; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y <= h; y += 56) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  const land = () => { c.fillStyle = 'rgba(90,150,255,.35)'; c.strokeStyle = 'rgba(160,200,255,.7)'; c.lineWidth = 3; for (const poly of MAPPOLY) { c.beginPath(); poly.forEach(([x, y], i) => i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)); c.closePath(); c.fill(); c.stroke(); } };
  const txt = (s, x, y, size, col, stroke) => { c.font = `900 ${size}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; if (stroke) { c.lineWidth = size * 0.14; c.strokeStyle = stroke; c.lineJoin = 'round'; c.strokeText(s, x, y); } c.fillStyle = col; c.fillText(s, x, y); };
  if (st === 'alarm') { txt('LAUNCH', w / 2, h * 0.46, 210, '#ffffff', '#3a0000'); txt('ПУСК · ROCKET ATTACK DETECTED', w / 2, h * 0.82, 40, '#ffe0d8'); }
  if (st === 'map' || st === 'five') { land(); const mx = 0.74 * w, my = 0.3 * h; c.fillStyle = '#ffd84a'; c.beginPath(); c.arc(mx, my, 12, 0, TAU); c.fill(); txt('MOSCOW', mx, my - 30, 34, '#ffd84a');
    txt('USA', 0.14 * w, 0.14 * h, 32, '#9ec4ff');
    const n = st === 'five' ? 5 : 5, k = clamp01(t);
    for (let i = 0; i < n; i++) { const y0 = (0.34 + i * 0.045) * h, x0 = 0.18 * w, x1 = mx, y1 = my + (i - 2) * 8, q = clamp01(k * 1.15 - i * 0.04), x = lerp(x0, x1, q), y = lerp(y0, y1, q) - Math.sin(q * Math.PI) * 120;
      c.strokeStyle = 'rgba(255,70,60,.55)'; c.lineWidth = 4; c.beginPath(); for (let j = 0; j <= 20; j++) { const u = q * j / 20, xx = lerp(x0, x1, u), yy = lerp(y0, y1, u) - Math.sin(u * Math.PI) * 120; j ? c.lineTo(xx, yy) : c.moveTo(xx, yy); } c.stroke();
      c.fillStyle = '#ff3b30'; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke(); }
    if (st === 'five') txt('5  vs  WORLD WAR 3 ?', w / 2, h * 0.9, 56, '#ffffff', '#001030'); else txt('5 MISSILES INBOUND', w / 2, h * 0.92, 50, '#ff7a70', '#200000'); }
  if (st === 'idle') { c.strokeStyle = 'rgba(120,255,170,.5)'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, h * 0.38, 0, TAU); c.stroke(); c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(t * 2) * h * 0.38, h / 2 + Math.sin(t * 2) * h * 0.38); c.stroke(); txt('СИСТЕМА · SYSTEM NORMAL', w / 2, h * 0.9, 38, '#9fffc0'); }
  if (st === 'false') { txt('FALSE ALARM', w / 2, h * 0.46, 150, '#b8ffd0', '#003018'); txt('✔  NO ATTACK · ОТБОЙ', w / 2, h * 0.8, 44, '#d8ffe4'); }
  c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10);
});
const sign = (text, w, h, bg, fg, size, sub) => canvasTex(w, h, (c) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.strokeStyle = fg; c.lineWidth = Math.round(h * 0.06); c.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9); c.fillStyle = fg; c.font = `900 ${size}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, sub ? h * 0.4 : h / 2); if (sub) { c.font = `700 ${size * 0.5}px ${SANS}`; c.fillText(sub, w / 2, h * 0.76); } });
const starSprite = (parent, p, size, color = '#ff3b30') => halo(parent, p, size, color, 1.4);
function mkMissile(scale = 1) {   // an American missile: white body, red band, grey nose, three fins, a flame and a trail
  const g = new THREE.Group(), body = mstd('#f0eee6', { roughness: 0.5 });
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 3.0, 20), body); b.castShadow = true; g.add(b);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.0, 20), mstd('#8a8a90', { roughness: 0.4, metalness: 0.5 })); nose.position.y = 2.0; g.add(nose);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.3, 20), mstd('#c4261e')); band.position.y = 0.6; g.add(band);
  for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.8, 0.5), mstd('#2a2a30')); const a = i / 3 * TAU; f.position.set(Math.cos(a) * 0.42, -1.2, Math.sin(a) * 0.42); f.rotation.y = -a; g.add(f); }
  g.flame = halo(g, [0, -2.0, 0], 3.2, '#ff9a3a', 1.7); g.trail = []; for (let k = 1; k <= 9; k++) g.trail.push(halo(g, [0, -2.0 - k * 0.9, 0], 2.6 - k * 0.2, '#ffb060', 0.5 - k * 0.04));
  g.scale.setScalar(scale); return g;
}
const globeTex = canvasTex(1024, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1b4a8a'); g.addColorStop(0.5, '#2a78c8'); g.addColorStop(1, '#1b4a8a'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#4f9a58'; for (const [cx, cy, r] of [[0.2, 0.35, 0.11], [0.27, 0.62, 0.08], [0.5, 0.3, 0.1], [0.55, 0.58, 0.1], [0.72, 0.34, 0.14], [0.85, 0.7, 0.05]]) for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse((cx + (rnd() - 0.5) * 0.12) * w, (cy + (rnd() - 0.5) * 0.12) * h, r * w * (0.3 + rnd() * 0.5), r * h * (0.4 + rnd() * 0.6), rnd() * 3, 0, TAU); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 90; i++) { c.beginPath(); c.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 60, 5 + rnd() * 14, rnd() * 0.6, 0, TAU); c.fill(); } });
const goldFoil = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#c9a23a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,236,150' : '110,80,20'},${0.18 + rnd() * 0.25})`; c.beginPath(); c.moveTo(rnd() * w, rnd() * h); c.lineTo(rnd() * w, rnd() * h); c.lineTo(rnd() * w, rnd() * h); c.fill(); } });
const solarTex = canvasTex(256, 128, (c, w, h) => { c.fillStyle = '#1b3a8a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#7aa0e8'; c.lineWidth = 2; for (let x = 0; x <= w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y <= h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } c.strokeStyle = '#cfd8f0'; c.lineWidth = 6; c.strokeRect(0, 0, w, h); });
const skyGrad = (stops, stars = 0) => canvasTex(2048, 1024, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); stops.forEach(([p, col]) => g.addColorStop(p, col)); c.fillStyle = g; c.fillRect(0, 0, w, h);
  for (let i = 0; i < stars; i++) { c.fillStyle = `rgba(255,255,240,${0.3 + rnd() * 0.7})`; c.beginPath(); c.arc(rnd() * w, rnd() * h * 0.55, rnd() < 0.05 ? 1.6 : 0.8, 0, TAU); c.fill(); } });
// a live sky: the camera looks through a real cloud slab (raymarched 3-D noise, self-shadowed, sun-lit rims), so clouds have depth, drift and boil
function skyShader(sc, { sun = [-0.88, 0.56, 0.19], cover = 0.5, r = 200 } = {}) {
  const mk = () => new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uNight: { value: 0 }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3(...sun).normalize() }, uCov: { value: cover } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vD; uniform float uTime, uCov, uNight; uniform vec3 uSun;
      float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.03 + vec3(3.1, 1.7, 5.3); a *= .5; } return s; }
      const float H0 = 260., H1 = 520.;
      float dens(vec3 p){ float g = (p.y - H0) / (H1 - H0); float prof = smoothstep(0., .1, g) * smoothstep(1., .5, g);
        vec3 q = p * .0075 + vec3(uTime * .16, uTime * .02, uTime * .05);
        float f = fbm(q) * .92 + .08 * n3(q * 7.); return clamp((f - uCov) * 3.4, 0., 1.) * prof; }
      void main(){ vec3 d = normalize(vD), sd = normalize(uSun); float y = d.y;
        vec3 hor = vec3(.74, .84, .97), mid = vec3(.26, .52, .92), top = vec3(.07, .22, .62);
        vec3 c = mix(hor, mid, smoothstep(0., .25, y)); c = mix(c, top, smoothstep(.2, .85, y));
        float mu = max(dot(d, sd), 0.); c += vec3(1., .72, .42) * pow(mu, 6.) * .35 + vec3(1., .92, .75) * pow(mu, 120.) * 1.2;
        if (y > .015) {
          float t0 = (H0 - cameraPosition.y) / y, t1 = min((H1 - cameraPosition.y) / y, t0 + 1500.);
          const int N = 34; float dt = (t1 - t0) / float(N); float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          float T = 1.; vec3 L = vec3(0.);
          for (int i = 0; i < N; i++) { if (T < .03) break;
            vec3 p = cameraPosition + d * (t0 + dt * (float(i) + jit)); float ds = dens(p);
            if (ds > .01) { float sh = 0.; for (int k = 1; k <= 4; k++) sh += dens(p + sd * (float(k) * 22.));
              float beer = exp(-sh * 1.7), powder = 1. - exp(-ds * 5.), g = (p.y - H0) / (H1 - H0);
              float phase = .55 + .9 * pow(mu, 4.);
              vec3 amb = mix(vec3(.46, .56, .80), vec3(.82, .90, 1.), g);
              vec3 sunc = mix(vec3(1., .95, .86), vec3(1., .78, .55), pow(mu, 2.));
              vec3 li = amb * .75 + sunc * beer * (1.1 + powder * .7) * phase;
              float a = 1. - exp(-ds * dt * .035); L += T * a * li; T *= 1. - a; } }
          float fade = smoothstep(.015, .16, y); vec3 cc = c * T + L;
          c = mix(c, cc, fade); }
        c = mix(c, c * vec3(.06, .09, .2) + vec3(.008, .016, .05), uNight); c += step(.9985, h3(floor(d * 260.))) * smoothstep(.1, .5, y) * uNight * .9;
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.); }` }));
  const sky = mk(); sky.userData.noAO = true; sky.renderOrder = -10; sky.frustumCulled = false; sc.add(sky);
  sky.onBeforeRender = (rr, ss, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  const es = new THREE.Scene(); es.add(mk()); sc.environment = new THREE.PMREMGenerator(renderer).fromScene(es, 0.02).texture;
  return sky;
}
function skyDome(sc, tex, r = 200) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })); m.userData.noAO = true; sc.add(m); return m; }
function onion(color1, color2, r = 1) {   // an onion dome with stripes
  const prof = [[0, 0], [0.55, 0.12], [0.98, 0.45], [0.8, 0.9], [0.45, 1.35], [0.12, 1.75], [0, 2.1]].map(([x, y]) => new THREE.Vector2(x * r, y * r));
  const tex = canvasTex(64, 8, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? color1 : color2; c.fillRect(i * 8, 0, 8, h); } }); tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(2, 1);
  const m = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.2 })); m.castShadow = true; return m;
}
function glassTower(w, h, d, hue = '#86d890') { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: hue, emissive: '#2fb85a', emissiveIntensity: 0.1, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.82 })); m.castShadow = true; return m; }
// ================================================================ the street (one long block: stoop, café, school gate, park), by day
const bayTex = (wall, trim, glass, cur) => canvasTex(256, 160, (c, w, h) => {   // two bays of a facade: a window with a sill and a lintel each
  c.fillStyle = wall; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(0,0,0,${0.015 + rnd() * 0.03})`; c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 14, 1 + rnd() * 3); }
  for (let b = 0; b < 2; b++) {
    const x = 20 + b * 128, y = 22, ww = 88, hh = 100;
    c.fillStyle = trim; c.fillRect(x - 8, y - 10, ww + 16, 10); c.fillRect(x - 10, y + hh, ww + 20, 12);   // lintel and sill
    const g = c.createLinearGradient(x, y, x + ww, y + hh); g.addColorStop(0, shade2(glass, 0.35)); g.addColorStop(1, shade2(glass, -0.25)); c.fillStyle = g; c.fillRect(x, y, ww, hh);
    if (b === cur) { c.fillStyle = 'rgba(255,236,190,.9)'; c.fillRect(x, y, ww, hh * 0.55); c.fillStyle = 'rgba(200,150,110,.9)'; c.fillRect(x, y + hh * 0.5, ww, hh * 0.5); }   // curtains drawn
    c.strokeStyle = trim; c.lineWidth = 5; c.strokeRect(x, y, ww, hh); c.beginPath(); c.moveTo(x + ww / 2, y); c.lineTo(x + ww / 2, y + hh); c.moveTo(x, y + hh * 0.45); c.lineTo(x + ww, y + hh * 0.45); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.22)'; c.beginPath(); c.moveTo(x + 6, y + 6); c.lineTo(x + 34, y + 6); c.lineTo(x + 8, y + 52); c.closePath(); c.fill();   // a reflection streak
  }
});
const shade2 = (hex, k) => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = v => Math.round(Math.max(0, Math.min(255, k > 0 ? v + (255 - v) * k : v * (1 + k)))); return `rgb(${f(r)},${f(g)},${f(b)})`; };
const wallMat = (wall, trim, glass, W, H, cur = 1) => { const t = bayTex(wall, trim, glass, cur); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(W / 4.4, H / 2.6); t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }); };
const tiles = (a, b, line) => { const t = canvasTex(256, 256, (c, w, h) => { c.fillStyle = a; c.fillRect(0, 0, w, h); for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { c.fillStyle = (x + y) % 2 ? b : a; c.fillRect(x * 128, y * 128, 128, 128); }
  for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.04})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 10, 1 + rnd() * 6); } c.strokeStyle = line; c.lineWidth = 3; c.strokeRect(0, 0, w, h); c.beginPath(); c.moveTo(128, 0); c.lineTo(128, 256); c.moveTo(0, 128); c.lineTo(256, 128); c.stroke(); }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
const gloss = m => { m.userData.keep = true; return m; };   // exempt from the set-wide material rule
const shine = (g, o) => g.traverse(m => { if (m.isMesh) [].concat(m.material).forEach(mt => { if (mt.isMeshStandardMaterial) { Object.assign(mt, o); mt.userData.keep = true; } }); });
function carMesh(color) {
  if (MODELS.ferrari) {   // a real car model: length along x, nose toward +x, body paint recoloured per car
    const g = new THREE.Group(), pivot = new THREE.Group(), m = MODELS.ferrari.clone(true); pivot.add(m); g.add(pivot);
    let b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3()); if (sz.z > sz.x) pivot.rotation.y = Math.PI / 2;
    pivot.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(pivot); const cx = (b.min.x + b.max.x) / 2;
    let tail = null; m.traverse(o => { if (o.isMesh && /Taillight/.test([].concat(o.material)[0].name)) tail = o; });
    if (tail) { const tb = new THREE.Box3().setFromObject(tail); if ((tb.min.x + tb.max.x) / 2 > cx) pivot.rotation.y += Math.PI; }
    pivot.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(pivot); sz = b.getSize(new THREE.Vector3());
    const k = 4.0 / sz.x; pivot.scale.setScalar(k); pivot.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(pivot); pivot.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    m.traverse(o => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; o.material = [].concat(o.material).map(mt => { const c = mt.clone(); c.userData.keep = true; if (mt.name === 'Body_Color') { c.color.set(color); c.metalness = 0.6; c.roughness = 0.25; } return c; })[0]; });
    return g;
  }
  const g = new THREE.Group(), body = gloss(new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.4 })), glass = gloss(new THREE.MeshPhysicalMaterial({ color: '#1d2a38', roughness: 0.05, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2 })), chrome = gloss(mstd('#dfe3ea', { metalness: 1, roughness: 0.14, envMapIntensity: 1.8 }));
  { // a car body lofted from a side profile (hood, sloping cabin, boot) with a bevel, instead of stacked boxes
    const sh = new THREE.Shape(); sh.moveTo(-1.9, 0.32); sh.lineTo(-1.95, 0.7); sh.quadraticCurveTo(-1.95, 0.92, -1.7, 0.95); sh.lineTo(-1.0, 1.0); sh.quadraticCurveTo(-0.78, 1.02, -0.58, 1.5); sh.quadraticCurveTo(-0.5, 1.6, -0.3, 1.6);
    sh.lineTo(0.42, 1.6); sh.quadraticCurveTo(0.62, 1.6, 0.74, 1.4); sh.lineTo(1.05, 1.02); sh.quadraticCurveTo(1.12, 0.94, 1.4, 0.92); sh.lineTo(1.78, 0.86); sh.quadraticCurveTo(1.98, 0.82, 1.98, 0.64); sh.lineTo(1.94, 0.32); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 1.34, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 3, curveSegments: 10 }); geo.translate(0, 0, -0.67);
    g.add(new THREE.Mesh(geo, body));
    const pane = pts => { const p = new THREE.Shape(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); const m = new THREE.Mesh(new THREE.ExtrudeGeometry(p, { depth: 1.72, bevelEnabled: false }), glass); m.position.z = -0.86; g.add(m); };
    pane([[-0.9, 1.04], [-0.56, 1.46], [-0.1, 1.5], [-0.1, 1.04]]); pane([[0.0, 1.04], [0.0, 1.5], [0.4, 1.5], [0.66, 1.36], [0.92, 1.04]]);
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.62), glass); ws.position.set(0.9, 1.3, 0); ws.rotation.set(0, Math.PI / 2, 0); ws.rotateX(0); ws.rotation.z = 0; ws.rotation.order = 'YXZ'; ws.rotation.x = 0; g.add(ws);
    ws.rotation.set(0, Math.PI / 2, 0); ws.rotateZ(-0.0); ws.quaternion.setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)); ws.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.85, 0, 0)));
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.6), glass); rw.position.set(-0.78, 1.28, 0); rw.quaternion.setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)); rw.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, 0, 0))); g.add(rw);
  }
  for (const [x, z] of [[-1.25, 0.8], [1.25, 0.8], [-1.25, -0.8], [1.25, -0.8]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14), mstd('#16161a', { roughness: 0.8 })); w.rotation.x = Math.PI / 2; w.position.set(x, 0.38, z); g.add(w);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.32, 10), chrome); hub.rotation.x = Math.PI / 2; hub.position.set(x, 0.38, z); g.add(hub); }
  for (const z of [-0.55, 0.55]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.28), new THREE.MeshBasicMaterial({ color: C3('#fff2c0').multiplyScalar(1.4) })); l.position.set(1.97, 0.8, z); g.add(l);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.28), new THREE.MeshBasicMaterial({ color: C3('#ff3b30') })); r.position.set(-1.97, 0.8, z); g.add(r); }
  block(g, 0.12, 0.14, 1.5, chrome, [1.98, 0.5, 0]); block(g, 0.12, 0.14, 1.5, chrome, [-1.98, 0.5, 0]); block(g, 3.2, 0.03, 0.03, chrome, [0, 0.96, 0.81]); block(g, 3.2, 0.03, 0.03, chrome, [0, 0.96, -0.81]);   // bumpers and a chrome beltline
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); return g;
}
const _clump = [];
function treeMesh(h = 3.4, hue = '#4f9a4a') {
  const g = new THREE.Group(), bark = mstd('#4a3322', { roughness: 0.95 }), top = new THREE.Color(hue), base = new THREE.Color(hue).multiplyScalar(0.55).offsetHSL(0.02, 0, 0);
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * h / 3.4, 0.2 * h / 3.4, h * 0.62, 12), bark); tr.position.y = h * 0.31; tr.castShadow = true; g.add(tr);
  if (!_clump.length) for (let v = 0; v < 3; v++) { let geo = new THREE.IcosahedronGeometry(1, 3); geo.deleteAttribute('normal'); geo.deleteAttribute('uv'); geo = mergeVertices(geo); const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), n = 1 + 0.16 * Math.sin(x * 5.1 + v * 2) * Math.sin(y * 4.3 + v) * Math.sin(z * 4.7 + v * 3) + 0.08 * Math.sin(x * 11 + y * 9 + z * 8 + v); pos.setXYZ(i, x * n, y * n * 0.9, z * n); } geo.computeVertexNormals(); _clump.push(geo); }
  const R = h * 0.34, cy = h * 0.74, n = 15;
  for (let i = 0; i < n; i++) { const a = i * 2.4, up = 0.35 + 0.65 * ((i * 0.618) % 1), rr = R * (0.35 + 0.65 * ((i * 0.37) % 1)) * (i === 0 ? 0 : 1), x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = cy + (up - 0.5) * R * 1.1, s = R * (0.42 + 0.2 * ((i * 0.53) % 1));
    const geo = _clump[i % 3].clone(), col = [], P = geo.attributes.position, N = geo.attributes.normal, c = new THREE.Color();
    for (let k = 0; k < P.count; k++) { const lit = Math.max(0, Math.min(1, 0.5 + 0.55 * N.getY(k) + 0.25 * N.getX(k) * -1 + (y - cy) / R * 0.25)); c.copy(base).lerp(top, lit); col.push(c.r, c.g, c.b); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })); m.position.set(x, y, z); m.scale.setScalar(s); m.castShadow = m.receiveShadow = true; g.add(m);
    if (i < 5) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, Math.hypot(x, y - h * 0.45, z), 6), bark); br.position.set(x / 2, (y + h * 0.45) / 2, z / 2); br.lookAt(x, y, z); br.rotateX(Math.PI / 2); br.castShadow = true; g.add(br); } }
  return g;
}
const BIG = new THREE.Vector3();

// ---- real facade detail: recessed windows with frames, sills and lintels, flower boxes, balconies (instanced, so they cost a few draws)
const plainWall = (wall, W, H) => { const t = canvasTex(512, 512, (c, w, h) => { c.fillStyle = wall; c.fillRect(0, 0, w, h);   // brick courses: each brick a slightly different tone, dark mortar between
  const bw = 64, bh = 32; for (let y = 0; y < h / bh; y++) for (let x = -1; x < w / bw; x++) { const ox = (y % 2) * bw / 2; c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rnd() * 0.07})`; c.fillRect(x * bw + ox + 2, y * bh + 2, bw - 4, bh - 4); }
  c.fillStyle = 'rgba(40,30,20,.22)'; for (let y = 0; y < h / bh; y++) { c.fillRect(0, y * bh, w, 2.5); for (let x = -1; x < w / bw; x++) c.fillRect(x * bw + (y % 2) * bw / 2, y * bh, 2.5, bh); }
  for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rnd() * 0.05})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 6, 1 + rnd() * 3); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(W / 8, H / 8); t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 }); };
const winTex = kind => canvasTex(128, 160, (c, w, h) => {
  if (kind === 0) { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fff0c0'); g.addColorStop(1, '#eaa75a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(176,96,72,.85)'; c.fillRect(0, 0, w * 0.22, h); c.fillRect(w * 0.78, 0, w * 0.22, h); const r = c.createRadialGradient(w * 0.5, h * 0.3, 2, w * 0.5, h * 0.3, w * 0.5); r.addColorStop(0, 'rgba(255,250,220,.95)'); r.addColorStop(1, 'rgba(255,250,220,0)'); c.fillStyle = r; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(90,50,30,.55)'; c.fillRect(w * 0.22, h * 0.78, w * 0.56, h * 0.22); }
  else if (kind === 1) { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#a8d4ff'); g.addColorStop(0.55, '#5f9ad8'); g.addColorStop(1, '#2f66a8'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.5)'; c.beginPath(); c.moveTo(w * 0.1, 0); c.lineTo(w * 0.46, 0); c.lineTo(w * 0.1, h * 0.72); c.closePath(); c.fill(); }
  else { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#46607e'); g.addColorStop(1, '#1e2a40'); c.fillStyle = g; c.fillRect(0, 0, w, h); const r = c.createRadialGradient(w * 0.65, h * 0.35, 2, w * 0.65, h * 0.35, w * 0.5); r.addColorStop(0, 'rgba(255,214,140,.9)'); r.addColorStop(1, 'rgba(255,214,140,0)'); c.fillStyle = r; c.fillRect(0, 0, w, h); c.fillStyle = '#12301c'; for (let i = 0; i < 5; i++) { c.beginPath(); c.ellipse(w * (0.15 + i * 0.05), h * (0.86 - i * 0.04), 12, 20, -0.5 + i * 0.3, 0, TAU); c.fill(); } }
});
function inst(sc, geo, mat, list, shadow = true) {
  if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
  list.forEach(([sx, sy, sz, x, y, z], i) => im.setMatrixAt(i, M.compose(P.set(x, y, z), q, S.set(sx, sy, sz)))); im.castShadow = im.receiveShadow = shadow; sc.add(im); return im;
}
let _winMats;
function windows(sc, x0, x1, h, trim, { ground = false, skip = [], y0 = 4.6, zf = -3.2 } = {}) {
  _winMats ??= [0, 1, 2].map(k => { const t = winTex(k); return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: k === 1 ? 0.25 : 0.55, roughness: 0.08, metalness: 0.2 }); });
  const BOX = new THREE.BoxGeometry(1, 1, 1), W = x1 - x0, nb = Math.max(1, Math.floor(W / 4.4)), step = W / nb, bars = [], glass = [[], [], []], sills = [], boxes = [], leaves = [], flowers = [], slab = [], rail = [], dz = zf + 0.08;
  const floors = ground ? [1.95] : []; for (let y = y0; y + 1.3 < h - 0.4; y += 2.7) floors.push(y);
  for (let b = 0; b < nb; b++) { const cx = x0 + step * (b + 0.5); if (skip.some(([a, z]) => cx > a && cx < z)) continue;
    floors.forEach((y, f) => { const ww = 1.25, hh = 1.7;
      bars.push([ww + 0.42, 0.14, 0.2, cx, y + hh / 2 + 0.07, dz], [ww + 0.42, 0.14, 0.2, cx, y - hh / 2 - 0.07, dz], [0.14, hh + 0.28, 0.2, cx - ww / 2 - 0.14, y, dz], [0.14, hh + 0.28, 0.2, cx + ww / 2 + 0.14, y, dz], [0.06, hh, 0.1, cx, y, dz - 0.04], [ww, 0.06, 0.1, cx, y + 0.12, dz - 0.04]);
      sills.push([ww + 0.9, 0.12, 0.44, cx, y - hh / 2 - 0.22, zf + 0.2], [ww + 0.7, 0.18, 0.28, cx, y + hh / 2 + 0.25, zf + 0.12]);
      glass[Math.floor(rnd() * 3)].push([ww, hh, 1, cx, y, zf + 0.03]);
      const r = rnd();
      if (r < 0.3 && y > 2.5) { boxes.push([1.5, 0.3, 0.34, cx, y - hh / 2 - 0.46, zf + 0.3]); for (let k = 0; k < 7; k++) { const px = cx - 0.62 + k * 0.205; leaves.push([0.17, 0.15, 0.17, px, y - hh / 2 - 0.22, zf + 0.3]); if (k % 2 === 0) flowers.push([0.07, 0.07, 0.07, px + 0.04, y - hh / 2 - 0.1, zf + 0.42]); } }
      else if (r < 0.44 && f >= 1 && y > 2.5) { const by = y - hh / 2 - 0.12; slab.push([2.5, 0.12, 0.8, cx, by, zf + 0.4]); rail.push([2.5, 0.06, 0.06, cx, by + 0.92, zf + 0.76], [0.06, 0.92, 0.06, cx - 1.22, by + 0.46, zf + 0.76], [0.06, 0.92, 0.06, cx + 1.22, by + 0.46, zf + 0.76]); for (let k = 0; k < 8; k++) rail.push([0.035, 0.9, 0.035, cx - 1.05 + k * 0.3, by + 0.46, zf + 0.76]); }
    }); }
  inst(sc, BOX, mstd(trim, { roughness: 0.7 }), bars); inst(sc, BOX, mstd(trim, { roughness: 0.8 }), sills); inst(sc, BOX, mstd('#7a5236'), boxes); inst(sc, BOX, mstd('#c9c2b4', { roughness: 0.8 }), slab); inst(sc, BOX, mstd('#24262c', { metalness: 0.4, roughness: 0.5 }), rail);
  inst(sc, new THREE.IcosahedronGeometry(1, 1), mstd('#3d9a44', { roughness: 0.8 }), leaves); inst(sc, new THREE.IcosahedronGeometry(1, 0), mstd('#f0505a', { roughness: 0.7 }), flowers);
  glass.forEach((l, k) => inst(sc, new THREE.PlaneGeometry(1, 1), _winMats[k], l, false));
}
makeSet('street', (set, sc) => {
  sc.background = C3('#9cc4f0'); sc.fog = new THREE.Fog('#b4d2f4', 28, 210); sc.environmentIntensity = 0.9;
  set.sky = skyShader(sc, { sun: [-0.45, 0.6, -0.25], cover: 0.5 });
  const hemi = new THREE.HemisphereLight('#a8ccff', '#9a8a68', 1.5); sc.add(hemi);
  const sun = new THREE.DirectionalLight('#ffdfae', 4.9); sun.position.set(-26, 32, 16); sun.target.position.set(0, 0, 0); sc.add(sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 22, bottom: -18, near: 1, far: 110 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 3.5;
  set.sun = sun; set.hemi = hemi; set.focus = 0;
  // ground: pavement, kerb, asphalt with lane marks, crossing
  const pav = tiles('#cfcac0', '#c4bfb4', 'rgba(90,86,78,.5)'); pav.repeat.set(70, 5);
  plane(sc, 240, 5.4, new THREE.MeshStandardMaterial({ map: pav, roughness: 0.9 }), [0, 0, -0.5], [-Math.PI / 2, 0, 0]);
  const asp = canvasTex(512, 512, (c, w, h) => { c.fillStyle = '#4a4c52'; c.fillRect(0, 0, w, h); for (let i = 0; i < 300; i++) { const v = 62 + rnd() * 30 | 0; c.fillStyle = `rgba(${v},${v},${v + 4},${0.12 + rnd() * 0.12})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3); } for (let i = 0; i < 0; i++) { c.strokeStyle = 'rgba(20,20,24,.18)'; c.lineWidth = 1 + rnd() * 2; c.beginPath(); c.moveTo(rnd() * w, rnd() * h); c.lineTo(rnd() * w, rnd() * h); c.stroke(); } });
  asp.wrapS = asp.wrapT = THREE.RepeatWrapping; asp.repeat.set(60, 4); asp.anisotropy = 8;
  plane(sc, 240, 16, new THREE.MeshStandardMaterial({ map: asp, roughness: 0.95 }), [0, -0.01, 10.4], [-Math.PI / 2, 0, 0]);
  block(sc, 240, 0.2, 0.3, mstd('#b8b4ac'), [0, 0.1, 2.35]);   // kerb
  { const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.02, 0.18), mstd('#f4eed0'), 40), M = new THREE.Matrix4(); for (let i = 0; i < 40; i++) dash.setMatrixAt(i, M.makeTranslation(-110 + i * 5.6, 0.01, 8.4)); sc.add(dash);
    const zeb = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.02, 5.2), mstd('#f4f2ea'), 9); for (let i = 0; i < 9; i++) zeb.setMatrixAt(i, M.makeTranslation(17 + (i - 4) * 0.95, 0.012, 5.2)); sc.add(zeb); }
  // facades: [x0, x1, height, wall, trim, glass]
  const FA = [[-70, -50, 9.6, '#dcb468', '#f6eedc', '#5a7a9a'], [-50, -34, 10.6, '#b85a46', '#f0e4cc', '#4a6a8a'], [-34, -18, 9.0, '#559c9e', '#f2ead4', '#5a7898'], [-18, -4, 9.9, '#ecd388', '#a85a3a', '#5a7a96'],
    [-4, 10, 9.2, '#5a9a80', '#f2f6ee', '#4a6a88'], [10, 16, 8.6, '#e87a6a', '#f8f0dc', '#4a6a88'], [40, 56, 10.2, '#8ea6d4', '#f2f4fa', '#4a6a8a'], [56, 80, 9.6, '#d89a4c', '#7a5a38', '#5a7a96']];
  for (const [x0, x1, h, wall, trim, glass] of FA) { const W = x1 - x0, hh = h - 3.2;
    block(sc, W, h, 5, plainWall(wall, W, h), [(x0 + x1) / 2, h / 2, -5.7]); windows(sc, x0, x1, h, trim, { ground: x0 !== -4 && x0 !== 10, skip: [[-12.4, -9.6]], y0: x0 === -4 ? 6.1 : x0 === 10 ? 5.3 : 4.6 });
    block(sc, W + 0.3, 0.35, 5.4, mstd(trim), [(x0 + x1) / 2, h + 0.1, -5.7]);   // cornice
  }
  // the stoop and the neighbour's door (x = -11)
  { const door = mstd('#6a3a28', { roughness: 0.6 }); block(sc, 2.2, 3.0, 0.2, mstd('#e8dcc8'), [-11, 1.5, -3.1]); block(sc, 1.5, 2.6, 0.12, door, [-11, 1.4, -3.0]);
    plane(sc, 0.8, 0.6, new THREE.MeshBasicMaterial({ color: C3('#ffe4a8').multiplyScalar(1.2) }), [-11, 2.2, -2.93]); const kn = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mstd('#d9a94a', { metalness: 0.9, roughness: 0.3 })); kn.position.set(-10.55, 1.3, -2.9); sc.add(kn);
    for (let i = 0; i < 3; i++) block(sc, 2.6, 0.22, 0.6 - i * 0.12, mstd('#cfc8bc'), [-11, 0.11 + i * 0.22, -2.6 + i * -0.0 + 0.2 * (2 - i) - 0.2]);
    block(sc, 0.5, 0.6, 0.35, mstd('#8a8f98', { metalness: 0.6, roughness: 0.4 }), [-13.4, 1.6, -3.0]);   // mailboxes
    for (const x of [-9.2, -12.8]) prop('potted_plant_02', sc, x, -2.35, 1.0); }
  // café (x −4..10): glass front, warm inside, striped awning, a sign, two tables
  { const glass = mstd('#2a3a4a', { roughness: 0.08, metalness: 0.5 });
    block(sc, 11, 2.4, 0.1, glass, [3, 1.5, -3.15]); plane(sc, 10.4, 2.1, new THREE.MeshBasicMaterial({ map: canvasTex(1024, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#ffe8b4'); g.addColorStop(1, '#d89a58'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      // shelves of cups and jars on the back wall
      for (const y of [58, 112]) { c.fillStyle = '#7a4a26'; c.fillRect(0, y, w, 8); for (let k = 0; k < 24; k++) { const x = 30 + k * 41 + (y > 100 ? 18 : 0); c.fillStyle = ['#c8402a', '#3a78c8', '#f0c040', '#4f8a52', '#f4efe4'][(k + (y > 100 ? 2 : 0)) % 5]; c.fillRect(x, y - 30, 22, 30); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 3, y - 27, 4, 24); c.fillStyle = '#e8e0d0'; c.fillRect(x - 1, y - 33, 24, 5); } }
      // menu board
      c.fillStyle = '#2a2a28'; c.fillRect(60, 14, 150, 38); c.fillStyle = '#f4efe0'; c.font = `700 20px ${SANS}`; c.textAlign = 'left'; c.fillText('COFFEE  2.5', 70, 32); c.font = `600 15px ${SANS}`; c.fillText('TEA · CAKE · CROISSANT', 70, 46);
      // counter, espresso machine, cake stand, plant
      c.fillStyle = '#5a3418'; c.fillRect(0, 168, w, 88); c.fillStyle = '#8a5428'; c.fillRect(0, 160, w, 10); c.fillStyle = '#c8ccd2'; c.fillRect(380, 118, 110, 44); c.fillStyle = '#8a9098'; c.fillRect(380, 118, 110, 8); c.fillStyle = '#2a2a2e'; c.fillRect(400, 140, 12, 22); c.fillRect(440, 140, 12, 22);
      c.fillStyle = 'rgba(210,235,255,.55)'; c.fillRect(620, 124, 130, 38); c.strokeStyle = '#e8e0d0'; c.lineWidth = 3; c.strokeRect(620, 124, 130, 38); c.fillStyle = '#c8402a'; for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(640 + k * 30, 150, 11, Math.PI, TAU); c.fill(); }
      c.fillStyle = '#6a3a1e'; c.fillRect(870, 132, 26, 30); c.fillStyle = '#3d8a3f'; for (let k = 0; k < 6; k++) { c.beginPath(); c.ellipse(883 + (k - 2.5) * 8, 120 - (k % 2) * 8, 8, 22, (k - 2.5) * 0.3, 0, TAU); c.fill(); }
      // hanging lamps
      for (const x of [180, 512, 840]) { c.strokeStyle = '#2a1a10'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 34); c.stroke(); c.fillStyle = '#2a1a10'; c.beginPath(); c.arc(x, 56, 30, Math.PI, TAU); c.fill(); const r = c.createRadialGradient(x, 60, 4, x, 60, 90); r.addColorStop(0, 'rgba(255,240,180,.9)'); r.addColorStop(1, 'rgba(255,240,180,0)'); c.fillStyle = r; c.fillRect(x - 90, 0, 180, 150); c.fillStyle = '#fff6c8'; c.beginPath(); c.arc(x, 58, 10, 0, TAU); c.fill(); }
      c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(0, 0, w, 10); }), color: C3('#ffffff').multiplyScalar(0.9) }), [3, 1.45, -3.08]);
    const aw = canvasTex(512, 64, (c, w, h) => { for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#f4efe4' : '#c8402a'; c.fillRect(i * 32, 0, 32, h); } });
    const awn = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.14, 2.0), new THREE.MeshStandardMaterial({ map: aw, roughness: 0.8 })); awn.position.set(3, 3.05, -2.2); awn.rotation.x = 0.28; awn.castShadow = true; sc.add(awn);
    plane(sc, 4.4, 0.7, new THREE.MeshBasicMaterial({ map: sign('CAFÉ', 512, 80, '#2a1c14', '#f4d68a', 62) }), [3, 3.6, -3.1]);
    for (const x of [-0.5, 6.4]) prop('outdoor_table_chair_set_01', sc, x, -1.35, 1.12, Math.PI / 2);
    for (const x of [-1.6, 3.2, 7.6]) prop('planter_box_02', sc, x, -2.9, 0.58);
    { const cb = prop('standing_chalkboard_01', sc, 9.1, -1.7, 1.9, -0.25); set.chalk = cb; } }
  // narrow shop (x 10..16): a pink door and a bakery sign
  block(sc, 1.6, 2.6, 0.1, mstd('#3a6a8a'), [13, 1.3, -3.15]); block(sc, 4.6, 0.9, 0.1, mstd('#3a6a8a'), [13, 3.2, -3.15]); plane(sc, 4.2, 0.7, new THREE.MeshBasicMaterial({ map: sign('BAKERY', 448, 80, '#f4ecdc', '#c8402a', 60) }), [13, 3.2, -3.08]);
  // school (x 16..40): a long cream building with a red roof band, a sign, doors, a flag, a green fence with a gate at x = 26
  { const W = 24, x = 28; block(sc, W, 6.2, 5, plainWall('#f0dcb0', W, 6.2), [x, 3.1, -5.7]); windows(sc, 16, 40, 6.9, '#b8864a', { ground: true, skip: [[22.5, 29.5]], y0: 4.6 }); block(sc, W + 0.5, 0.5, 5.6, mstd('#a8362a'), [x, 6.45, -5.7]); block(sc, W, 0.25, 2.2, mstd('#b8a888'), [x, 3.4, -2.9]);
    block(sc, 3.4, 3.1, 0.12, mstd('#f4efe2'), [26, 1.55, -3.15]);
    plane(sc, 3.1, 2.85, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2, map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#d8352a'; c.fillRect(0, 0, w, h);
      for (const x0 of [8, 132]) { c.fillStyle = '#f4efe2'; c.fillRect(x0, 8, 116, 240); const g = c.createLinearGradient(x0, 20, x0 + 100, 190); g.addColorStop(0, '#bfe0f8'); g.addColorStop(0.6, '#5f9ad0'); g.addColorStop(1, '#3a70ac'); c.fillStyle = g; c.fillRect(x0 + 12, 20, 92, 150); c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.moveTo(x0 + 18, 20); c.lineTo(x0 + 52, 20); c.lineTo(x0 + 18, 100); c.fill();
        c.fillStyle = '#9aa4ae'; c.fillRect(x0 + 12, 196, 92, 40); c.fillStyle = '#c8ccd2'; c.fillRect(x0 + (x0 < 100 ? 96 : 14), 110, 6, 54); } }) }), [26, 1.45, -3.08]); block(sc, 3.8, 0.4, 0.3, mstd('#e8e0d0'), [26, 3.2, -3.1]);
    plane(sc, 9, 1.15, new THREE.MeshBasicMaterial({ map: sign('SUNRISE SCHOOL', 768, 100, '#1f3f6a', '#f4e08a', 62) }), [26, 4.6, -3.1]);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 8), mstd('#d8d8d8', { metalness: 0.7 })); pole.position.set(36, 3, -1.6); sc.add(pole); const flag = plane(sc, 1.5, 0.9, new THREE.MeshStandardMaterial({ color: '#d8352a', side: THREE.DoubleSide }), [36.8, 5.4, -1.6]); set.flag = flag;
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1.5, 0.07), mstd('#2f5a3a'), 36), M = new THREE.Matrix4(); let n = 0;
    for (let i = 0; i < 40 && n < 36; i++) { const bx = 17 + i * 0.62; if (bx > 24.6 && bx < 27.5) continue; bars.setMatrixAt(n++, M.makeTranslation(bx, 0.85, -2.2)); } sc.add(bars);
    block(sc, 7.2, 0.08, 0.08, mstd('#2f5a3a'), [20.6, 1.5, -2.2]); block(sc, 7.2, 0.08, 0.08, mstd('#2f5a3a'), [20.6, 0.3, -2.2]); block(sc, 12.4, 0.08, 0.08, mstd('#2f5a3a'), [33.8, 1.5, -2.2]); block(sc, 12.4, 0.08, 0.08, mstd('#2f5a3a'), [33.8, 0.3, -2.2]); }
  // park (x 40..): grass behind a low hedge, a path, trees, a bench
  { const gr = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#6fa84a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 1200; i++) { c.fillStyle = `rgba(${40 + rnd() * 40 | 0},${110 + rnd() * 60 | 0},${30 + rnd() * 30 | 0},.35)`; c.fillRect(rnd() * w, rnd() * h, 2, 6 + rnd() * 6); } }); gr.wrapS = gr.wrapT = THREE.RepeatWrapping; gr.repeat.set(12, 12);
    plane(sc, 60, 60, new THREE.MeshStandardMaterial({ map: gr, roughness: 1 }), [70, 0.02, -26], [-Math.PI / 2, 0, 0]); block(sc, 60, 0.7, 0.5, mstd('#3f8a3f', { roughness: 1 }), [70, 0.35, -2.7]);
    for (const [x, z, h] of [[44, -8, 4.4], [50, -12, 5.2], [58, -7, 4.6], [64, -14, 5.6], [72, -9, 4.8]]) { const t = treeMesh(h, '#4a9a46'); t.position.set(x, 0, z); t.scale.setScalar(1.5); sc.add(t); } }
  // street trees at the kerb, lamps, cars, bench, bin, hydrant
  for (const [x, h, hue] of [[-44, 3.6, '#4f9a4a'], [-27, 3.4, '#5aa24c'], [-7, 3.8, '#4f9a4a'], [-16.5, 3.4, '#5aa24c'], [15.2, 3.6, '#4a9a46'], [39, 3.8, '#5aa24c'], [-60, 3.4, '#4f9a4a'], [48, 3.6, '#4f9a4a']]) { const t = treeMesh(h, hue); t.position.set(x, 0, -2.4); t.scale.setScalar(1.15); sc.add(t); block(sc, 0.9, 0.1, 0.9, mstd('#8a7a68'), [x, 0.03, -2.4]); }
  for (const x of [-38, -22, 9.5, 19, 36, 52]) if (MODELS.street_lamp_02) { halo(sc, [x, 3.95, -2.6], 2.4, '#ffc878', 0.7); prop('street_lamp_02', sc, x, -2.6, 4.2, 0).traverse(o => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.metalness = 0.6; m.roughness = 0.36; m.userData.keep = true; if (m.map) m.color.set('#7a8088').multiplyScalar(1.6); if (/bulb|glass/.test(m.name)) { m.emissive = new THREE.Color('#ffd89a'); m.emissiveIntensity = 1.4; m.metalness = 0; m.roughness = 0.1; } }); }); }
  for (const [x, c] of [[-33, '#c8402a'], [-19, '#f0c040'], [29.2, '#3a78c8'], [52, '#e8e4d8']]) { const car = carMesh(c); car.position.set(x, 0, 4.1); sc.add(car); }
  prop('painted_wooden_bench', sc, 44, -1.4, 1.15, 0); prop('painted_wooden_bench', sc, -26, -2.3, 1.15, 0.1);
  shine(prop('metal_trash_can', sc, 14.6, -2.55, 1.25, 0.4), { metalness: 0.8, roughness: 0.3 }); shine(prop('fire_hydrant', sc, -22, 1.7, 1.0, 0.3), { metalness: 0.45, roughness: 0.26 }); shine(prop('fire_hydrant', sc, 17.6, 1.8, 1.0, -0.4), { metalness: 0.45, roughness: 0.26 }); prop('water_manhole_cover', sc, 3.5, 5.4, 0.09); prop('water_manhole_cover', sc, -20, 6.2, 0.09); prop('water_manhole_cover', sc, 41, 5.0, 0.09);

  // shrubs, tufts along the walls, the payphone, the bakery window with cakes
  for (const x of [24.0, 28.2]) prop('shrub_02', sc, x, -2.85, 1.35, rnd() * 6);
  for (const x of [41.5, 48, 54]) prop('shrub_02', sc, x, -2.9, 1.5, rnd() * 6);
  shine(prop('korean_public_payphone_01', sc, 17.35, -3.0, 1.0, 0), { metalness: 0.55, roughness: 0.32 });
  { const gl = new THREE.MeshStandardMaterial({ color: '#9ec8e8', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.3, depthWrite: false }), warm = canvasTex(64, 128, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fff0c8'); g.addColorStop(1, '#f0b870'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
    for (const x of [11.05, 14.95]) { plane(sc, 1.5, 2.0, new THREE.MeshBasicMaterial({ map: warm }), [x, 1.55, -3.19]); plane(sc, 1.5, 2.0, gl, [x, 1.55, -3.02]);
      for (const [bw, bh, bx, by] of [[1.74, 0.12, 0, 0.62], [1.74, 0.12, 0, -0.62], [0.12, 2.36, -0.81, 0], [0.12, 2.36, 0.81, 0]]) block(sc, bw, bh, 0.16, mstd('#f8f0dc', { roughness: 0.6 }), [x + bx, 1.55 + by * 1.6, -3.1]);
      [0.95, 1.55, 2.1].forEach((y, k) => { block(sc, 1.4, 0.05, 0.4, mstd('#a8683a', { roughness: 0.6 }), [x, y, -3.0]);
        const names = ['carrot_cake', 'strawberry_chocolate_cake', 'croissant']; for (let j = 0; j < 3; j++) prop(names[(j + k) % 3], sc, x - 0.45 + j * 0.45, -3.0, 0.2 + (names[(j + k) % 3] === 'croissant' ? 0 : 0.05), rnd() * 6, y + 0.025); }); } }

  // park lawn: instanced grass blades and wild flowers over the green plane
  { const blades = [], dots = [[], [], []]; 
    for (let i = 0; i < 260; i++) dots[i % 3].push([0.07, 0.07, 0.07, 38 + rnd() * 62, 0.34 + rnd() * 0.1, -2.6 + rnd() * 6.2]);
    { // thin leaning blades in four greens (instance colour), not a field of cones
      const N = 11000, im = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 3), mstd('#ffffff', { roughness: 0.85 }), N), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), Sc = new THREE.Vector3(), Pp = new THREE.Vector3(), col = new THREE.Color();
      for (let i = 0; i < N; i++) { const hgt = 0.12 + rnd() * 0.3, w = 0.016 + rnd() * 0.012; e.set((rnd() - 0.5) * 0.6, rnd() * 6.3, (rnd() - 0.5) * 0.6); q.setFromEuler(e);
        im.setMatrixAt(i, M.compose(Pp.set(38 + rnd() * 62, hgt / 2, -2.6 + rnd() * 6.2), q, Sc.set(w, hgt, w))); col.set(['#4f9a2c', '#6ab23a', '#3d8a28', '#8abb40'][i % 4]).offsetHSL(0, 0, (rnd() - 0.5) * 0.08); im.setColorAt(i, col); }
      im.receiveShadow = true; sc.add(im); }
    ['#ffe14a', '#ffffff', '#ff7aa8'].forEach((col, k) => inst(sc, new THREE.IcosahedronGeometry(1, 0), mstd(col, { roughness: 0.6 }), dots[k], false)); }
  // the far end of the street and the skyline behind the buildings
  for (const [x, h, w, c] of [[-60, 30, 9, '#aebccc'], [-30, 36, 10, '#b4c0d0'], [0, 40, 12, '#a8b8cc'], [34, 34, 10, '#b4c4d4'], [66, 38, 11, '#aebccc'], [90, 30, 9, '#b4c0d0']]) block(sc, w, h, 8, mstd(c, { roughness: 0.9 }), [x, h / 2, -44]);
  // the moving car (shot 0) and the big phone for the last shot
  set.car = carMesh('#e8e4d8'); set.car.position.set(-300, 0, 6.2); sc.add(set.car);
  set.phone = new THREE.Group(); { const body = mstd('#15161b', { roughness: 0.25, metalness: 0.5 }), bx = new THREE.Mesh(new RoundedBoxGeometry(1.5, 3.0, 0.16, 4, 0.14), body); bx.castShadow = true; set.phone.add(bx);
    const scr = canvasTex(512, 1024, (c, w, h, T = 0) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1b2a44'); g.addColorStop(1, '#0a0f1c'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = '#9fb4d8'; c.font = `600 34px ${SANS}`; c.textAlign = 'center'; c.fillText('incoming call', w / 2, 90);
      const r = 8 * Math.sin(T * 14); c.strokeStyle = 'rgba(120,200,255,.35)'; c.lineWidth = 5; for (const k of [0, 1]) { c.beginPath(); c.arc(w / 2, 250, 120 + k * 36 + r, 0, TAU); c.stroke(); }
      c.fillStyle = '#e8b848'; c.beginPath(); c.arc(w / 2, 250, 104, 0, TAU); c.fill(); c.fillStyle = '#7a4a28'; c.beginPath(); c.arc(w / 2, 220, 40, 0, TAU); c.fill(); c.beginPath(); c.ellipse(w / 2, 330, 70, 52, 0, Math.PI, TAU); c.fill();
      c.fillStyle = '#ffffff'; c.font = `900 96px ${SANS}`; c.fillText('MY SON', w / 2, 470); c.fillStyle = '#9fb4d8'; c.font = `500 36px ${SANS}`; c.fillText('mobile', w / 2, 530);
      c.fillStyle = '#e8403a'; c.beginPath(); c.arc(130, 880, 70, 0, TAU); c.fill(); c.fillStyle = '#3acf6a'; c.beginPath(); c.arc(w - 130, 880, 70, 0, TAU); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 10; c.lineCap = 'round'; c.beginPath(); c.moveTo(w - 160, 910); c.quadraticCurveTo(w - 160, 850, w - 100, 850); c.stroke(); c.beginPath(); c.moveTo(100, 880); c.lineTo(160, 880); c.stroke(); });
    set.phoneScreen = scr; const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 2.72), new THREE.MeshBasicMaterial({ map: scr, color: C3('#ffffff').multiplyScalar(1.15) })); sm.position.z = 0.085; set.phone.add(sm); set.phone.visible = false; set.phone.position.set(60, 2.2, 1.5); sc.add(set.phone); }
  set.key = new THREE.Vector3(-26, 32, 16); set.tint = C3('#ffffff');
  set.warmK = 0;
  set.warm = k => { set.warmK = k; sun.color.set('#ffdfae').lerp(C3('#ffb060'), k); sun.intensity = 4.9 - 0.7 * k; hemi.color.set('#a8ccff').lerp(C3('#ffd0a0'), k); hemi.intensity = 1.5 - 0.2 * k; set.tint = C3('#ffffff').lerp(C3('#fff0dc'), k); set.sky.material.uniforms.uSun.value.set(-0.45 + 0.4 * k, 0.6 - 0.3 * k, -0.25).normalize(); };
  { // dust drifting in the sunlight: the one thing that is always moving in the air
    const N = 70, arr = new Float32Array(N * 3), seed = Array.from({ length: N }, () => [rnd(), rnd(), rnd(), 0.3 + rnd() * 0.7]), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const dot = canvasTex(64, 64, (c, w, h) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.06, map: dot, color: '#fff0c8', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); pts.frustumCulled = false; sc.add(pts); set.motes = { arr, seed, geo };
  }
  set.extras = [];
  const lamps = [-38, -22, 9.5, 19, 36, 52], pl = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight('#ffb866', 0, 16, 2); sc.add(l); return l; });
  set.halos = []; sc.traverse(o => { if (o.isSprite && o.material.blending === THREE.AdditiveBlending && o.scale.x > 2) set.halos.push(o); });
  set.nightK = 0;
  set.night = k => {   // dusk to night: moon-blue key, dim sky and fog, windows and lamps carry the street
    set.nightK = k; if (k <= 0) { set.halos.forEach(h => { h.material.opacity = 0.55; h.scale.setScalar(2.4); }); pl.forEach(l => l.intensity = 0); set.sky.material.uniforms.uNight.value = 0; sc.environmentIntensity = 0.9; sc.fog.color.set('#b4d2f4'); sc.background = C3('#9cc4f0'); hemi.groundColor.set('#9a8a68'); _winMats.forEach((m, i) => m.emissiveIntensity = i === 1 ? 0.25 : 0.55); return; }
    sun.color.lerp(C3('#8fa8ff'), k); sun.intensity *= 1 - 0.78 * k; hemi.color.lerp(C3('#3a4a8a'), k); hemi.groundColor.lerp(C3('#2a2a3a'), k); hemi.intensity *= 1 - 0.68 * k;
    sc.environmentIntensity = 0.9 * (1 - 0.8 * k); sc.fog.color.set('#b4d2f4').lerp(C3('#0f1830'), k); sc.background = C3('#9cc4f0').lerp(C3('#0a1226'), k);
    set.sky.material.uniforms.uNight.value = k; set.tint = set.tint.clone().lerp(C3('#8397d0'), k);
    _winMats.forEach((m, i) => m.emissiveIntensity = (i === 1 ? 0.25 : 0.55) + 2.2 * k); set.halos.forEach(h => { h.material.opacity = 0.55 + 0.1 * k; h.scale.setScalar(2.4 + 0.5 * k); });
    const near = lamps.slice().sort((a, b) => Math.abs(a - set.focus) - Math.abs(b - set.focus)); pl.forEach((l, i) => { l.position.set(near[i], 3.8, -1.6); l.intensity = 28 * k; });
  };
  set.reset = () => { set.night(0); set.car.position.x = -300; set.phone.visible = false; Object.values(set.cast || {}).forEach(g => g.visible = false); set.warm(0); };
  set.frame = T => { const k = set.warmK; sun.position.set(set.focus - 26 + 40 * k, 32 - 12 * k, 16 - 6 * k); sun.target.position.set(set.focus, 0, 0); set.key.copy(sun.position);
    { const m = set.motes; for (let i = 0; i < m.seed.length; i++) { const [a, b, c, v] = m.seed[i]; m.arr[i * 3] = set.focus + (a - 0.5) * 26 + Math.sin(T * 0.35 * v + c * 9) * 0.7; m.arr[i * 3 + 1] = 0.3 + b * 5.5 + Math.sin(T * 0.5 * v + a * 7) * 0.35; m.arr[i * 3 + 2] = -1.5 + c * 9 + Math.cos(T * 0.3 * v + b * 6) * 0.6; } m.geo.attributes.position.needsUpdate = true; }
    set.sky.material.uniforms.uTime.value = T * 0.6; set.flag.rotation.y = Math.sin(T * 2.2) * 0.15; set.flag.scale.x = 0.92 + 0.08 * Math.sin(T * 3.1); set.phoneScreen.redraw(T); };
  // the cast
  const mk = (look, lod = 1) => { const g = figure(look, { lod }); sc.add(g); g.visible = false; return g; };
  set.cast = { man: mk(LOOKS.man), stranger: mk(LOOKS.stranger), neighbor: mk(LOOKS.neighbor), classmate: mk(LOOKS.classmate), waver: mk(LOOKS.waver), mother: mk(LOOKS.mother),
    e1: mk(LOOKS.e1, 0.6), e2: mk(LOOKS.e2, 0.6), e3: mk(LOOKS.e3, 0.6), e4: mk(LOOKS.e4, 0.6),
    e5: mk(LOOKS.e5, 0.6), e6: mk(LOOKS.e6, 0.6), e7: mk(LOOKS.e7, 0.6), e8: mk(LOOKS.e8, 0.6) };
});

// one material rule for every set: gentle relief, no mirror-chrome, no dead-matte plastic, so scanned props and plain primitives read as one family
for (const n of ['street']) SETS[n].scene.traverse(ob => { if (!ob.isMesh) return; for (const mt of [].concat(ob.material)) { if (!mt.isMeshStandardMaterial || mt.userData.keep) continue;   // keep: metal, glass and car paint keep their own shine
  if (mt.normalMap) mt.normalScale.multiplyScalar(0.6); if (!mt.roughnessMap) mt.roughness = Math.min(0.9, Math.max(0.45, mt.roughness)); if (!mt.metalnessMap) mt.metalness = Math.min(0.45, mt.metalness); else mt.metalness = Math.min(mt.metalness, 0.7); mt.envMapIntensity = 1; } });

// ---------------------------------------------------------------- drawing
const ease = p => 0.7 * p + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * clamp01(p)));   // near-constant speed, never at rest
const settle = p => 1 - (1 - clamp01(p)) ** 3;
const MOVE = 2.6;   // camera travel, x the from->to path (the references move about twice as fast)
const v3 = (a, b, k) => new THREE.Vector3(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
const _wp = new THREE.Vector3(), _h = new THREE.Vector3(), _k = new THREE.Vector3();
const inScene = (g, sc) => { let o = g; while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };

// background people: three of the inventory extras walk the pavement around every street shot, so the street is never empty
const CROWD = ['e5', 'e6', 'e7', 'e8'];
function crowd(set, s, i, t) {
  if (s.noCrowd || s.aim || (s.keys && s.keys[0][3] < 36)) return;   // close shots stay clean
  const c = set.cast, cx = s.keys ? (s.keys[0][2][0] + s.keys[s.keys.length - 1][2][0]) / 2 : set.focus, LANE = [-1.9, -1.6, -2.2];   // pavement lanes behind the main cast only: a figure that comes within 3.6 of the lens is hidden, and that would pop on screen
  for (let j = 0; j < 2; j++) {
    const side = (i + j) % 2 ? 1 : -1, off = side * ((s.crowdGap ?? 0) + [2.3, 3.8, 5.4][j] + 0.4 * ((i * 7 + j) % 3)), v = -side * (0.8 + 0.25 * j);
    walkTo(put(c[CROWD[(i + j) % 4]], cx + off + v * t, LANE[j]), t + j, P('idle', { dir: -side * 0.5 }), 0.95 + 0.1 * j, 0.9);
  }
}
function drawShot(i, T, target) {
  const s = SHOTS[i], set = SETS[s.set];
  const t = T - s.start, p = t / s.dur;
  set.reset();
  s.update(set, p, t, T);
  if (s.set === 'street') crowd(set, s, i, t);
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
    camera.position.x += 0.03 * hx; camera.position.y += 0.022 * hy; camera.rotateZ(0.008 * hr);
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
const AUDIO_LEN = 53.63;
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const GHOST = [null, 'ghost'];   // an empty hand: the imaginary phone
const ST = () => SETS.street.cast;
const put = (g, x, z = 0, y = 0) => { g.visible = true; g.position.set(x, y, z); return g; };
const ear = (g, k = 1, d = 0.5) => reachTo(g, 1, { rel: [d, -0.03] }, k);   // the right hand to the ear
const CALL = (o = {}) => P('idle', { dir: 0.5, face: 'neutral', hold: GHOST, arms: [null, { a: 2.2, e: 2.2 }], ...o });
const LINES = [[3.96, 4.34], [4.97, 6.23], [6.48, 7.49], [43.04, 44.72]];   // what the man says out loud
const K = (t, cx, cy, cz, lx, ly, lz, fov = 42) => [t, [cx, cy, cz], [lx, ly, lz], fov];
const SHOTS = [
  // 0 A man suddenly started talking to himself while walking down the street.
  { at: 0.0, set: 'street', crowdGap: 5.5, keys: [K(0, -23.5, 6.2, 13.5, -13, 1.7, 0, 46), K(1.5, -18, 3.6, 10.5, -11.5, 2.3, 0, 44), K(3.8, -13.2, 2.4, 8.8, -9.2, 2.7, 0, 46)],
    update(s, p, t, T) { const c = ST(); s.focus = -10; walkTo(put(c.man, -14 + 1.5 * t, 0.2), t, CALL({ dir: 0.5, face: t < 1.2 ? 'laugh' : 'smile', lean: 0.03 }), 1.3, 1.1); ear(c.man, smooth(t / 0.35)); talk(c.man.userData, T, [[1.2, 3.6]]);
      { const q = c.man.userData.pose; q.arms[0] = { a: 1.0 + 0.6 * Math.sin(T * 8), e: 1.4 + 0.5 * Math.sin(T * 8 + 1) }; q.tilt = 0.1 * Math.sin(T * 6); q.squash = 0.05 * Math.abs(Math.sin(T * 6)); }   // a big, loud, waving call from the very first frame
      walkTo(put(c.e1, -3 - 1.0 * t, -1.1), t + 1, P('idle', { dir: -0.5 }), 1.0); walkTo(put(c.e2, -20 + 1.3 * t, 1.0), t, P('idle', { dir: 0.5 }), 1.1); s.car.position.x = -26 + 20 * t; } },
  // 1 "Yeah, I'm almost there."
  { at: 3.8, cut: true, set: 'street', keys: [K(0, -9.6, 2.0, 5.0, -7.6, 1.9, 0, 32), K(2.6, -7.4, 2.0, 4.6, -5.4, 1.9, 0, 30)],
    update(s, p, t, T) { const c = ST(); s.focus = -6; const k = c.man; walkTo(put(k, -8 + 0.9 * t, 0), t, CALL({ face: 'smile' }), 0.9, 0.7); ear(k, smooth(t / 0.4)); talk(k.userData, T, LINES);
      walkTo(put(c.e1, -1 - 1.0 * t, -1.3), t + 1, P('idle', { dir: -0.5 }), 1.0); } },
  // 2 "Just give me five minutes."
  { at: 6.4, set: 'street', keys: [K(0, -6.4, 2.0, 4.0, -4.9, 1.95, 0, 30), K(1.6, -5.4, 2.05, 3.6, -3.8, 1.95, 0, 28)],
    update(s, p, t, T) { const c = ST(); s.focus = -4; const k = c.man; walkTo(put(k, -5.2 + 0.7 * t, 0), t, CALL({ face: 'smile', dir: 0.3 }), 0.8, 0.6); ear(k); talk(k.userData, T, LINES); k.userData.pose.tilt = 0.05; } },
  // 3 He wasn't wearing headphones,
  { at: 8.0, set: 'street', keys: [K(0, -2.2, 2.55, 2.5, -3.1, 2.3, 0, 26), K(1.5, -2.6, 2.5, 2.3, -3.3, 2.3, 0, 24)],
    update(s, p, t, T) { const c = ST(); s.focus = -3; const k = c.man; put(k, -3.2, 0); act(k, t, [[0, CALL({ dir: -0.5, face: 'smile' })]]); ear(k, 0.0); k.userData.pose.arms[1] = { a: 0.2, e: 0.2 }; k.userData.pose.hold = [null, null]; } },
  // 4 his phone wasn't even in his hand.
  { at: 9.5, cut: true, set: 'street', keys: [K(0, -1.2, 1.7, 3.6, -3.0, 1.6, 0, 40), K(2.0, -2.2, 1.6, 3.2, -3.0, 1.5, 0, 36)],
    update(s, p, t, T) { const c = ST(); s.focus = -3; const k = c.man; put(k, -3.1, 0); act(k, t, [[0, CALL({ dir: -0.3, face: 'smile' })], [0.5, CALL({ dir: -0.3, face: 'smile' })], [1.1, P('shrug', { dir: -0.3, face: 'smug', hold: [null, null] }), 'out']]); ear(k, 1 - smooth((t - 0.4) / 0.4)); } },
  // 5 A stranger looked at him strangely.
  { at: 11.5, set: 'street', keys: [K(0, 3.0, 2.1, 7.2, 3.6, 1.9, 0, 46), K(2.3, 3.4, 2.1, 6.6, 4.4, 1.9, 0, 42)],
    update(s, p, t, T) { const c = ST(); s.focus = 3; put(c.stranger, 5.0, 0.6); act(c.stranger, t, [[0, P('idle', { dir: 0.1, face: 'neutral', hold: [null, 'cup'], arms: [null, { a: 0.9, e: 2.0 }] })], [0.9, P('idle', { dir: -0.7, face: 'lidded', hold: [null, 'cup'], arms: [null, { a: 0.9, e: 2.0 }], tilt: -0.06 }), 'out']]);
      walkTo(put(c.man, 1.5 + 1.0 * t, -0.2), t, CALL({ dir: 0.5 }), 0.9, 0.6); ear(c.man); talk(c.man.userData, T, [[11.6, 13]]); } },
  // 6 The truth was, he had just spotted someone he knew walking toward him.
  { at: 13.7, cut: true, set: 'street', keys: [K(0, 9.0, 2.0, 4.0, 10.6, 2.0, 0, 34), K(2.1, 9.8, 2.0, 3.6, 10.9, 2.0, 0, 30)],
    update(s, p, t, T) { const c = ST(); s.focus = 10; put(c.man, 10.8, 0.2); act(c.man, t, [[0, CALL({ dir: -0.5, face: 'neutral' })], [1.1, CALL({ dir: -0.6, face: 'shock' }), 'out']]); ear(c.man); } },
  { at: 15.8, set: 'street', keys: [K(0, 13.2, 2.1, 8.6, 13.4, 1.9, 0, 40), K(1.9, 13.4, 2.1, 8.0, 13.6, 1.9, 0, 38)],
    update(s, p, t, T) { const c = ST(); s.focus = 14; put(c.man, 11.8, 0.4); act(c.man, t, [[0, CALL({ dir: 0.7, face: 'shock' })]]); ear(c.man, 0.0); c.man.userData.pose.arms[1] = { a: 0.2, e: 0.2 }; c.man.userData.pose.hold = [null, null];
      walkTo(put(c.neighbor, 16.5 - 1.5 * t, 0.2), t, P('idle', { dir: -0.7, face: 'happy' }), 1.0); } },
  // 7 He didn't feel like stopping for a conversation.
  { at: 17.7, set: 'street', keys: [K(0, 10.2, 1.9, 4.8, 11.2, 1.9, 0, 32), K(2.0, 11.2, 2.0, 4.0, 11.9, 1.9, 0, 28)],
    update(s, p, t, T) { const c = ST(); s.focus = 12; put(c.man, 11.6, 0); act(c.man, t, [[0, P('idle', { dir: 0.5, face: 'lidded' })], [0.9, CALL({ dir: 0.6, face: 'determined' }), 'out']]); ear(c.man, smooth((t - 0.8) / 0.4)); talk(c.man.userData, T, [[19.0, 19.4]]);
      walkTo(put(c.neighbor, 19.5 - 1.5 * t, -0.4), t, P('idle', { dir: -0.7, face: 'happy' }), 0.9, 0.9); } },
  // 8 The next day, he did it again,
  { at: 20.2, cut: true, place: 'NEXT DAY · SCHOOL GATE', set: 'street', keys: [K(0, 19.6, 2.1, 5.4, 21.6, 1.9, 0, 38), K(1.7, 21.8, 2.1, 5.0, 24.3, 1.9, 0, 34)],
    update(s, p, t, T) { const c = ST(); s.focus = 24; s.warm(0.8); s.night(0.4); walkTo(put(c.man, 21 + 1.6 * t, 0.3), t, CALL({ dir: 0.5, face: 'smile' }), 1.1, 0.8); ear(c.man); talk(c.man.userData, T, [[20.3, 22]]);
      walkTo(put(c.classmate, 30 - 1.4 * t, -0.6), t, P('idle', { dir: -0.5, face: 'happy' }), 1.0, 0.9); } },
  // 9 then again.
  { at: 21.9, place: 'AGAIN · THE PARK', set: 'street', keys: [K(0, 42, 2.0, 5.2, 44, 1.9, 0, 38), K(1.7, 44.4, 2.0, 4.8, 46.6, 1.9, 0, 34)],
    update(s, p, t, T) { const c = ST(); s.focus = 46; s.warm(0.3); s.night(0.8); walkTo(put(c.man, 43.5 + 1.5 * t, 0.3), t, CALL({ dir: 0.5, face: 'neutral' }), 1.1, 0.8); ear(c.man); talk(c.man.userData, T, [[22, 23.1]]);
      walkTo(put(c.e3, 53 - 1.0 * t, -0.8), t, P('idle', { dir: -0.5 }), 0.9, 0.8); } },
  // 10 Soon, he had a whole routine.
  { at: 23.6, place: 'WEEKS LATER · AFTER DARK', set: 'street', keys: [K(0, 32.4, 1.9, 6.2, 34.6, 1.9, 0, 42), K(2.1, 37.4, 1.9, 5.8, 39.8, 1.9, 0, 38)],
    update(s, p, t, T) { const c = ST(); s.focus = 38; s.warm(0.2); s.night(1); walkTo(put(c.man, 34 + 2.4 * t, 0.2), t, CALL({ dir: 0.5, face: 'smug', lean: 0.02 }), 1.35, 1.0); ear(c.man); talk(c.man.userData, T, [[23.7, 25.2]]);
      walkTo(put(c.e2, 28 + 2.2 * t, 1.2), t, P('idle', { dir: 0.5 }), 1.3, 1.0); } },
  // 11 Fake phone call whenever he saw a neighbor.
  { at: 25.7, cut: true, set: 'street', keys: [K(0, -11.4, 2.1, 6.2, -11.0, 1.9, 0, 48), K(2.3, -10.4, 2.1, 5.8, -10.0, 1.9, 0, 44)],
    update(s, p, t, T) { const c = ST(); s.focus = -10; put(c.neighbor, -9.2, -0.6); act(c.neighbor, t, [[0, P('idle', { dir: -0.4, face: 'neutral' })], [0.8, P('wave', { dir: -0.5, face: 'happy' }), 'out'], [1.6, P('wave', { dir: -0.5, face: 'happy' })]]);
      walkTo(put(c.man, -12.8 + 1.1 * t, 0.5), t, CALL({ dir: 0.5, face: 'neutral' }), 1.2, 0.9); ear(c.man); talk(c.man.userData, T, [[26, 27.6]]); } },
  // 12 Fake meeting whenever he saw a classmate.
  { at: 28.0, set: 'street', keys: [K(0, 25.8, 2.1, 6.4, 26.4, 1.9, 0, 48), K(2.2, 26.6, 2.1, 5.8, 26.8, 1.9, 0, 44)],
    update(s, p, t, T) { const c = ST(); s.focus = 25; put(c.classmate, 28.2, -0.6); act(c.classmate, t, [[0, P('idle', { dir: -0.5, face: 'happy' })], [0.7, P('wave', { dir: -0.5, face: 'happy' }), 'out']]);
      walkTo(put(c.man, 24.2 + 0.7 * t, 0.5), t, CALL({ dir: 0.5, face: 'determined' }), 1.0, 0.8); ear(c.man); if (t > 1.1) { const q = c.man.userData.pose; q.arms[0] = { a: 1.0 + 0.3 * Math.sin(T * 9), e: 2.4 }; } talk(c.man.userData, T, [[28.3, 29.9]]); } },
  // 13 Fake emergency whenever someone waved at him.
  { at: 30.2, cut: true, set: 'street', keys: [K(0, 3.0, 2.1, 6.4, 3.2, 1.9, 0, 48), K(2.7, 3.6, 2.1, 5.8, 3.6, 1.9, 0, 44)],
    update(s, p, t, T) { const c = ST(); s.focus = 2; put(c.waver, 5.2, -0.5); act(c.waver, t, [[0, P('wave', { dir: -0.4, face: 'happy' })]]);
      walkTo(put(c.man, 1.0 + 1.0 * t, 0.4), t, CALL({ dir: 0.5, face: 'shock' }), 1.5, 1.1); ear(c.man); talk(c.man.userData, T, [[30.4, 32.6]]); } },
  // 14 One afternoon, he was so busy pretending to be on a call
  { at: 32.9, place: 'ONE AFTERNOON', set: 'street', keys: [K(0, -9.2, 2.0, 5.6, -6.5, 1.9, 0, 38), K(3.6, -3.6, 2.0, 5.0, -0.8, 1.9, 0, 36)],
    update(s, p, t, T) { const c = ST(); s.focus = -3; s.warm(0.9); walkTo(put(c.man, -7 + 1.6 * t, 0.2), t, CALL({ dir: 0.5, face: 'laugh', lean: 0.02 }), 1.2, 0.9); ear(c.man); talk(c.man.userData, T, [[33.2, 36.4]]);
      const q = c.man.userData.pose; q.arms[0] = { a: 0.5 + 0.45 * Math.sin(T * 5), e: 1.5 + 0.4 * Math.sin(T * 5 + 1) };
      walkTo(put(c.e4, 8 - 1.0 * t, -1.0), t, P('idle', { dir: -0.5 }), 0.9, 0.8); } },
  // 15 that he walked straight past his own mother.
  { at: 36.5, set: 'street', keys: [K(0, -2.8, 1.9, 5.6, -1.5, 1.9, 0, 46), K(2.3, -1.6, 1.9, 5.0, 0.0, 1.9, 0, 42)],
    update(s, p, t, T) { const c = ST(); s.focus = 0; s.warm(0.9); act(put(c.mother, 0.9, 0.9), t, [[0, P('idle', { dir: 0.7, face: 'happy', hold: [null, null], arms: [{ a: 0.35, e: 0.3 }, { a: 0.5, e: 0.8 }] })], [1.6, P('idle', { dir: 0.5, face: 'worried' }), 'out']]);
      walkTo(put(c.man, -4.6 + 2.2 * t, -0.3), t, CALL({ dir: -0.5, face: 'smug' }), 1.3, 0.9); c.man.userData.pose.dir = 0.35; ear(c.man); talk(c.man.userData, T, [[36.5, 38.4]]); } },
  // 16 She called his name.
  { at: 38.8, cut: true, set: 'street', keys: [K(0, -0.4, 2.2, 3.4, 0.5, 2.1, 0, 28), K(1.2, -0.2, 2.2, 3.0, 0.5, 2.1, 0, 26)],
    update(s, p, t, T) { const c = ST(); s.focus = 0; s.warm(0.9); act(put(c.mother, 0.9, 0.2), t, [[0, P('wave', { dir: 0.5, face: 'happy', arms: [null, { a: 2.5, e: 0.9 }] })]]); talk(c.mother.userData, T, [[38.9, 39.72]]);
      walkTo(put(c.man, 5.6 + 0.6 * t, -0.6), t, CALL({ dir: 0.4, face: 'smug' }), 1.0, 0.7); ear(c.man); } },
  // 17 He panicked, held his imaginary phone closer,
  { at: 40.0, set: 'street', keys: [K(0, 3.6, 2.15, 3.4, 5.4, 2.1, 0, 28), K(2.9, 4.4, 2.15, 2.8, 5.4, 2.1, 0, 24)],
    update(s, p, t, T) { const c = ST(); s.focus = 5; s.warm(0.9); put(c.mother, 1.6, 0.6); c.mother.userData.pose = P('idle', { dir: 0.7, face: 'worried' });
      act(put(c.man, 5.4, 0), t, [[0, P('idle', { dir: -0.3, face: 'shock', hold: GHOST, arms: [null, { a: 2.2, e: 2.2 }] })], [0.8, CALL({ dir: -0.3, face: 'worried' }), 'out']]); ear(c.man, 1, 0.5 - 0.1 * smooth((t - 1.0) / 0.8)); } },
  // 18 and said: "Sorry, Mom. I'm on another call!"
  { at: 42.9, set: 'street', keys: [K(0, 3.5, 2.0, 7.0, 3.5, 1.9, 0, 50), K(2.3, 3.5, 2.0, 6.6, 3.5, 1.9, 0, 48)],
    update(s, p, t, T) { const c = ST(); s.focus = 3.5; s.warm(0.9); act(put(c.mother, 1.6, 0.4), t, [[0, P('idle', { dir: 0.7, face: 'worried', arms: [{ a: 0.35, e: 0.3 }, { a: 0.5, e: 0.8 }] })]]);
      act(put(c.man, 5.4, 0), t, [[0, CALL({ dir: -0.4, face: 'worried' })], [1.0, CALL({ dir: -0.4, face: 'laugh' }), 'out']]); ear(c.man, 1, 0.45); c.man.userData.pose.arms[0] = { a: 1.1 + 0.2 * Math.sin(T * 7), e: 1.8 }; talk(c.man.userData, T, LINES); } },
  // 19 His mother stared at him.
  { at: 45.2, cut: true, noCrowd: true, set: 'street', keys: [K(0, 1.0, 2.2, 3.4, 1.6, 2.1, 0, 28), K(1.8, 1.4, 2.2, 3.0, 1.6, 2.1, 0, 24)],
    update(s, p, t, T) { const c = ST(); s.focus = 2; s.warm(0.9); act(put(c.mother, 1.6, 0.2), t, [[0, P('idle', { dir: -0.2, face: 'lidded', arms: [{ a: 0.35, e: 0.3 }, { a: 0.35, e: 0.3 }] })], [1.2, P('crossed', { dir: -0.2, face: 'lidded' }), 'out']]); } },
  // 20 Then she slowly pulled out her phone.
  { at: 47.0, noCrowd: true, set: 'street', keys: [K(0, 0.6, 2.0, 5.2, 1.6, 1.8, 0, 36), K(2.6, 1.9, 1.7, 3.6, 2.2, 1.7, 0, 30)],
    update(s, p, t, T) { const c = ST(); s.focus = 2; s.warm(0.9); const e = smooth((t - 0.5) / 1.8); act(put(c.mother, 1.6, 0.3), t, [[0, P('idle', { dir: -0.2, face: 'lidded' })], [2.3, P('idle', { dir: -0.2, face: 'lidded', hold: [null, 'mobile'], arms: [null, { a: 0.95, e: 2.2 }] }), 'inout']]); c.mother.userData.pose.hold = e > 0.15 ? [null, 'mobile'] : [null, null]; } },
  // 21 It started ringing.
  { at: 49.6, noCrowd: true, set: 'street', keys: [K(0, 1.9, 1.7, 3.4, 2.2, 1.7, 0, 28), K(1.0, 2.0, 1.7, 3.0, 2.2, 1.7, 0, 24)],
    update(s, p, t, T) { const c = ST(); s.focus = 2; s.warm(0.9); const sh = Math.sin(T * 40) * 0.03; act(put(c.mother, 1.6, 0.3), t, [[0, P('idle', { dir: -0.2, face: 'lidded', hold: [null, 'mobile'], arms: [null, { a: 0.95, e: 2.2 }] })]]); c.mother.userData.pose.arms[1].a += sh; } },
  // 22 The caller ID said: MY SON.
  { at: 50.6, set: 'street', noCrowd: true, keys: [K(0, 60, 2.25, 7.0, 60, 2.2, 1.5, 30), K(3.0, 60, 2.25, 6.2, 60, 2.2, 1.5, 30)],
    update(s, p, t, T) { s.focus = 60; s.warm(0.9); s.phone.visible = true; s.phone.rotation.z = Math.sin(T * 38) * 0.025 * (T < 52.3 ? 1 : 0.4); s.phone.rotation.y = Math.sin(T * 1.3) * 0.05; } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
SHOTS[0].fast = true;
const DURATION = AUDIO_LEN;

const WORDS = [
  ["A", 0.12, 0.22], ["man", 0.22, 0.5], ["suddenly", 0.5, 0.98], ["started", 0.98, 1.34], ["talking", 1.34, 1.74], ["to", 1.74, 1.86], ["himself", 1.86, 2.34], ["while", 2.34, 2.62], ["walking", 2.62, 3.0], ["down", 3.0, 3.22], ["the", 3.22, 3.34], ["street.", 3.34, 3.7],
  ["Yeah,", 3.96, 4.34], ["I'm", 4.97, 5.2], ["almost", 5.2, 5.64], ["there.", 5.64, 6.23], ["Just", 6.48, 6.68], ["give", 6.68, 6.86], ["me", 6.86, 6.98], ["five", 6.98, 7.2], ["minutes.", 7.2, 7.49],
  ["He", 8.15, 8.3], ["wasn't", 8.3, 8.6], ["wearing", 8.6, 8.84], ["headphones,", 8.84, 9.4], ["his", 9.64, 9.76], ["phone", 9.76, 10.04], ["wasn't", 10.04, 10.34], ["even", 10.34, 10.5], ["in", 10.5, 10.62], ["his", 10.62, 10.78], ["hand.", 10.78, 11.22],
  ["A", 11.66, 11.74], ["stranger", 11.74, 12.12], ["looked", 12.12, 12.4], ["at", 12.4, 12.56], ["him", 12.56, 12.7], ["strangely.", 12.7, 13.3],
  ["The", 13.95, 14.1], ["truth", 14.1, 14.28], ["was,", 14.28, 14.6], ["he", 14.86, 14.96], ["had", 14.96, 15.06], ["just", 15.06, 15.24], ["spotted", 15.24, 15.6], ["someone", 15.6, 15.94], ["he", 15.94, 16.14], ["knew", 16.14, 16.4], ["walking", 16.4, 16.78], ["toward", 16.78, 17.1], ["him.", 17.1, 17.36],
  ["He", 17.76, 17.88], ["didn't", 17.88, 18.04], ["feel", 18.04, 18.22], ["like", 18.22, 18.38], ["stopping", 18.38, 18.7], ["for", 18.7, 18.92], ["a", 18.92, 19.0], ["conversation.", 19.0, 19.68],
  ["The", 20.34, 20.46], ["next", 20.46, 20.66], ["day,", 20.66, 20.92], ["he", 21.22, 21.3], ["did", 21.3, 21.44], ["it", 21.44, 21.54], ["again,", 21.54, 21.9], ["then", 22.35, 22.6], ["again.", 22.6, 23.28],
  ["Soon,", 23.68, 23.98], ["he", 24.2, 24.32], ["had", 24.32, 24.48], ["a", 24.48, 24.6], ["whole", 24.6, 24.84], ["routine.", 24.84, 25.45],
  ["Fake", 25.9, 26.06], ["phone", 26.06, 26.34], ["call", 26.34, 26.58], ["whenever", 26.58, 26.86], ["he", 26.86, 27.1], ["saw", 27.1, 27.32], ["a", 27.32, 27.46], ["neighbor.", 27.46, 27.75],
  ["Fake", 28.08, 28.26], ["meeting", 28.26, 28.6], ["whenever", 28.6, 28.92], ["he", 28.92, 29.18], ["saw", 29.18, 29.38], ["a", 29.38, 29.54], ["classmate.", 29.54, 29.97],
  ["Fake", 30.4, 30.62], ["emergency", 30.62, 31.18], ["whenever", 31.18, 31.6], ["someone", 31.6, 31.96], ["waved", 31.96, 32.34], ["at", 32.34, 32.5], ["him.", 32.5, 32.66],
  ["One", 33.08, 33.26], ["afternoon,", 33.26, 33.7], ["he", 33.72, 34.1], ["was", 34.1, 34.24], ["so", 34.24, 34.54], ["busy", 34.54, 34.84], ["pretending", 34.84, 35.26], ["to", 35.26, 35.48], ["be", 35.48, 35.6], ["on", 35.6, 35.74], ["a", 35.74, 35.82], ["call", 35.82, 36.06],
  ["that", 36.06, 36.36], ["he", 36.36, 36.48], ["walked", 36.48, 36.68], ["straight", 36.68, 37.14], ["past", 37.14, 37.48], ["his", 37.48, 37.72], ["own", 37.72, 38.04], ["mother.", 38.04, 38.58],
  ["She", 39.0, 39.1], ["called", 39.1, 39.3], ["his", 39.3, 39.52], ["name.", 39.52, 39.82],
  ["He", 40.2, 40.3], ["panicked,", 40.3, 40.8], ["held", 41.0, 41.16], ["his", 41.16, 41.3], ["imaginary", 41.3, 41.68], ["phone", 41.68, 41.98], ["closer", 41.98, 42.42], ["and", 42.42, 42.54], ["said,", 42.54, 42.8],
  ["Sorry,", 43.04, 43.46], ["Mom.", 43.46, 43.7], ["I'm", 44.0, 44.14], ["on", 44.14, 44.2], ["another", 44.2, 44.4], ["call!", 44.4, 44.88],
  ["His", 45.34, 45.54], ["mother", 45.54, 45.8], ["stared", 45.8, 46.2], ["at", 46.2, 46.44], ["him.", 46.44, 46.7],
  ["Then", 47.08, 47.24], ["she", 47.24, 47.62], ["slowly", 47.62, 48.14], ["pulled", 48.14, 48.48], ["out", 48.48, 48.68], ["her", 48.68, 48.96], ["phone.", 48.96, 49.4],
  ["It", 49.74, 49.9], ["started", 49.9, 50.16], ["ringing.", 50.16, 50.6], ["The", 50.7, 51.14], ["caller", 51.14, 51.44], ["ID", 51.44, 51.76], ["said:", 51.76, 52.3], ["MY", 52.6, 52.86], ["SON.", 52.86, 53.4],
];

const CAPTIONS = WORDS.map(([word, a, b], i) => ({ word, t0: a, t1: Math.min(WORDS[i + 1]?.[1] ?? b + 0.4, b + 0.5) }));

function shotAt(T) { let i = SHOTS.findIndex(s => T < s.start + s.dur); return i < 0 ? SHOTS.length - 1 : i; }

function drawChip(T) {
  const s = SHOTS[shotAt(T)]; if (!s.place) return;
  const a = clamp01((T - s.start) / 0.3) * clamp01((s.start + s.dur - T) / 0.25 + 0.2); cctx.save(); cctx.globalAlpha = a; cctx.translate(W / 2, H * 0.1 + (1 - a) * -14);
  cctx.font = `800 ${Math.round(30 * SCALE)}px "Arial Black", Arial, sans-serif`; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
  const w = cctx.measureText(s.place).width + 48 * SCALE, h = 56 * SCALE; cctx.fillStyle = 'rgba(15,20,40,.72)'; cctx.beginPath(); cctx.roundRect(-w / 2, -h / 2, w, h, h / 2); cctx.fill();
  cctx.fillStyle = '#fff'; cctx.fillText(s.place, 0, 2 * SCALE); cctx.restore();
}
function drawCaption(T) {
  cctx.clearRect(0, 0, W, H); drawChip(T);
  const c = CAPTIONS.find(c => T >= c.t0 && T < c.t1);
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
    mixMat.uniforms.tilt.value = T < 2.4 ? 1 - T / 2.4 : 0;
  }
  // the light drifts through each shot (the references' brightness changes inside a shot)
  { let j = i, e = i; while (SHOTS[j].cut && j > 0) j--; while (SHOTS[e + 1]?.cut) e++; const q = (T - SHOTS[j].start) / (SHOTS[e].start + SHOTS[e].dur - SHOTS[j].start); renderer.toneMappingExposure = 1.4 * (j % 2 ? 1.12 - 0.24 * ease(q) : 0.88 + 0.24 * ease(q)); }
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
  const bedGain = off.createGain(); bedGain.gain.value = 0.05;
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

