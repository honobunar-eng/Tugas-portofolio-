// "The Man Who Saved the World" (Petrov): a 57 s vertical Short in three.js, timed to audio/voice.mp3.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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
  c.ao = new GTAOPass(null, camera, W, H, undefined, { radius: 0.5, distanceExponent: 1.5, thickness: 1, scale: 1.2, samples: 4 });
  c.ao.updatePdMaterial({ samples: 4 });   // AO was ~45 % of a frame; 8 GTAO + 4 denoise taps look the same at half res
  c.ao.blendIntensity = 0.85; c.addPass(c.ao);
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
  uniforms: { a: { value: null }, b: { value: null }, k: { value: 0 }, flash: { value: 0 }, texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D a, b; uniform float k, flash; uniform vec2 texel; varying vec2 vUv;
    vec4 at(vec2 o){ return mix(texture2D(a, vUv + o * texel), texture2D(b, vUv + o * texel), k); }
    void main(){
      vec4 m = at(vec2(0.));
      // unsharp mask: the references are much crisper than a plain WebGL render
      vec4 blur = (at(vec2(1., 0.)) + at(vec2(-1., 0.)) + at(vec2(0., 1.)) + at(vec2(0., -1.))) * .25;
      gl_FragColor = vec4(max(m.rgb + (m.rgb - blur.rgb) * 0.8, 0.), 1.);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), flash);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86);
      c = (c - .5) * 1.26 + .5 - .05;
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
const TRI_BUDGET = 14000;   // the medium tier: no prop in a room is modelled much finer than another
const simplifier = new SimplifyModifier();
async function toBudget(root) {
  const list = []; root.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3; if (tris <= TRI_BUDGET) continue;
    try { o.geometry = await simplifier.modify(g, Math.floor(g.attributes.position.count * (1 - TRI_BUDGET / tris))); } catch (e) { console.warn('simplify failed', e.message); } }
}
const model = name => LOADS.push(gltfLoader.loadAsync(`./assets/models/${name}/${name}_1k.gltf`).then(async g => { await toBudget(g.scene); MODELS[name] = g.scene; }));
['WoodenTable_01', 'caged_hanging_light', 'metal_office_desk', 'metal_stool_02', 'industrial_wall_lamp', 'modular_industrial_pipes_01', 'old_military_crate', 'korean_fire_extinguisher_01', 'vintage_cabinet_01', 'wall_clock', 'desk_lamp_arm_01', 'hanging_industrial_lamp', 'vintage_grandfather_clock_01', 'wooden_bookshelf_worn', 'dining_chair_02', 'vintage_electric_kettle', 'alarm_clock_01', 'fancy_picture_frame_02', 'street_lamp_02'].forEach(model);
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
    _rt.set(p[0] - _wp.x, p[1] - _wp.y, p[2] - _wp.z);
    const tx = _rt.dot(camRight), ty = _rt.y;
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
const TAU = Math.PI * 2, SANS = 'bold "DejaVu Sans", Arial, sans-serif';
const C3 = h => new THREE.Color(h);
const mstd = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const mbas = (color, k = 1) => new THREE.MeshBasicMaterial({ color: C3(color).multiplyScalar(k) });

// ---- looks (character-lab format)
const LOOKS = {
  petrov: { body: '#5f6e4c', garment: 'coat', hat: 'officer', hatColor: '#3f4d36', hair: 'side', hairColor: '#4a3a2a', brows: '#2a1e14', stache: true, epaulettes: '#b8902e', medals: 3, nametag: 'PETROV' },
  general: { body: '#4a5640', shape: 'wide', garment: 'coat', hat: 'officer', hatColor: '#3a4630', hair: 'short', hairColor: '#b8b8b8', brows: '#9a9a9a', epaulettes: '#d9b84a', medals: 4 },
  officer: { body: '#56624a', garment: 'coat', hat: 'officer', hatColor: '#3f4d36', hair: 'bowl', hairColor: '#3a2e22', brows: '#2a1e14', epaulettes: '#8a7430', medals: 1 },
  officer2: { body: '#6a6e5a', shape: 'tall', garment: 'coat', hat: 'officer', hatColor: '#4a4e3e', hair: 'spiky', hairColor: '#7a6a4a', brows: '#4a3a2a', epaulettes: '#8a7430' },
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
    uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(...sun).normalize() }, uCov: { value: cover } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vD; uniform float uTime, uCov; uniform vec3 uSun;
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

// ================================================================ the bunker
makeSet('bunker', (set, sc) => {
  sc.background = C3('#1a221c'); sc.environment = ENV(); sc.environmentIntensity = 0.3;
  sc.add(new THREE.HemisphereLight('#fff6e0', '#8a8a6a', 2.0));
  const wallLo = new THREE.MeshStandardMaterial({ map: concrete('#3da596', '#2c8579'), roughness: 0.95 }), wallHi = new THREE.MeshStandardMaterial({ map: concrete('#f6ecc6', '#e6d8a8', 6), roughness: 0.95 });
  wallLo.map.repeat.set(3, 1); wallHi.map.repeat.set(3, 1);
  const floor = new THREE.MeshStandardMaterial({ map: concrete('#bdb594', '#a39a78', 6), roughness: 0.9 }); floor.map.repeat.set(3, 3);
  plane(sc, 16, 12, floor, [0, 0, -2], [-Math.PI / 2, 0, 0]); plane(sc, 16, 12, mstd('#efe8cc'), [0, 5.4, -2], [Math.PI / 2, 0, 0]);
  for (const [x, z, ry, w] of [[0, -6, 0, 16], [-8, -2, Math.PI / 2, 12], [8, -2, -Math.PI / 2, 12]]) { plane(sc, w, 2.1, wallLo, [x + Math.sin(ry) * 0, 1.05, z], [0, ry, 0]); plane(sc, w, 3.3, wallHi, [x, 3.75, z], [0, ry, 0]); }
  block(sc, 16, 0.1, 0.12, mstd('#2f3a30'), [0, 2.12, -5.97]);   // dado rail
  for (let i = 0; i < 3; i++) { const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 15.5, 10), mstd(['#8a8a82', '#b04a3a', '#8a8a82'][i], { metalness: 0.4, roughness: 0.5 })); pipe.rotation.z = Math.PI / 2; pipe.position.set(0, 5.1 - i * 0.18, -5.5 + i * 0.12); sc.add(pipe); }
  // the big screen and its frame
  block(sc, 5.9, 3.3, 0.35, mstd('#262c28', { metalness: 0.3 }), [0, 3.5, -5.9]);
  set.screen = plane(sc, 5.5, 3.0, new THREE.MeshBasicMaterial({ map: screenTex, color: C3('#ffffff').multiplyScalar(1.15) }), [0, 3.5, -5.71]); screenTex.redraw('idle', 0);
  // side consoles with dials and blinking lights
  const dials = canvasTex(512, 256, (c, w, h) => { c.fillStyle = '#4a554c'; c.fillRect(0, 0, w, h); for (let i = 0; i < 3; i++) { const x = 90 + i * 165; c.fillStyle = '#f4efd8'; c.beginPath(); c.arc(x, 100, 62, 0, TAU); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 5; c.stroke(); c.strokeStyle = '#c0302a'; c.lineWidth = 5; c.beginPath(); c.moveTo(x, 100); c.lineTo(x + 40 * Math.cos(-0.6 - i), 100 + 40 * Math.sin(-0.6 - i)); c.stroke(); }
    for (let i = 0; i < 9; i++) { c.fillStyle = i % 3 ? '#2a2a2a' : '#d9b84a'; c.beginPath(); c.arc(40 + i * 55, 214, 15, 0, TAU); c.fill(); } });
  set.lamps = [];
  for (const sx of [-1, 1]) { block(sc, 2.4, 1.2, 1.3, mstd('#58645a', { metalness: 0.3 }), [sx * 4.6, 0.6, -5.2]); plane(sc, 2.3, 1.15, new THREE.MeshStandardMaterial({ map: dials, roughness: 0.7, emissive: '#ffffff', emissiveMap: dials, emissiveIntensity: 0.18 }), [sx * 4.6, 1.5, -4.55], [-0.5, 0, 0]);
    for (let i = 0; i < 4; i++) set.lamps.push(bulb(sc, [sx * 4.6 - 0.8 + i * 0.5, 1.22, -4.5], 0.05, i % 2 ? '#7fff9a' : '#ffcf5a', 4)); }
  // wall clock, signs, hanging lamp
  plane(sc, 0.9, 0.9, new THREE.MeshBasicMaterial({ map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#f4f1e6'; c.beginPath(); c.arc(128, 128, 120, 0, TAU); c.fill(); c.strokeStyle = '#1a1a1a'; c.lineWidth = 10; c.stroke(); c.lineWidth = 8; c.beginPath(); c.moveTo(128, 128); c.lineTo(128, 52); c.moveTo(128, 128); c.lineTo(170, 150); c.stroke(); }) }), [-6.2, 4.3, -5.97]);
  plane(sc, 2.0, 0.7, new THREE.MeshBasicMaterial({ map: sign('SECRET', 512, 180, '#a82020', '#ffffff', 96, 'СЕКРЕТНО') }), [6.0, 4.1, -5.97]);
  plane(sc, 2.4, 0.6, new THREE.MeshBasicMaterial({ map: sign('PROTOCOL: REPORT ALL LAUNCHES', 768, 150, '#e8d9a0', '#2a1a0a', 42) }), [-5.6, 3.0, -5.97]);
  const lamp = place('caged_hanging_light', sc, [0.4, 5.4, -2.2], 0, 1.5); { const b = new THREE.Box3().setFromObject(lamp); lamp.position.y += 5.4 - b.max.y; }
  bulb(sc, [0.4, 4.55, -2.2], 0.1, '#fff0d0', 5); halo(sc, [0.4, 4.55, -2.2], 2.6, '#ffe0b0', 0.9); plight(sc, [0.4, 4.4, -1.6], '#ffe2b8', 14, 20, true);
  // the red alarm beacon: a glowing dome on the ceiling, a pulsing red light
  const bea = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 10, 0, TAU, 0, Math.PI / 2), mbas('#ff3b30', 1.6)); bea.position.set(-2.6, 5.32, -3.2); bea.rotation.x = Math.PI; sc.add(bea);
  set.beaHalo = halo(sc, [-2.6, 5.0, -3.2], 4.5, '#ff2a1a', 1.5); set.beaLight = plight(sc, [-2.6, 4.7, -3.0], '#ff2a1a', 0, 16); set.beaMesh = bea;
  // the desk: the metal desk with the cup, the red phone, the manual
  const ds = fitModel('metal_office_desk', 3.6); set.desk = place('metal_office_desk', sc, [0, 0, -2.5], 0, ds);
  { const b = new THREE.Box3().setFromObject(set.desk), sz = new THREE.Vector3(); b.getSize(sz); if (sz.z > sz.x) { set.desk.rotation.y = Math.PI / 2; set.desk.scale.setScalar(ds * 1.0); } set.desk.updateMatrixWorld(true); const b2 = new THREE.Box3().setFromObject(set.desk); set.deskY = b2.max.y; set.deskBox = b2; }
  set.desk.rotation.y += Math.PI; set.desk.updateMatrixWorld(true); set.deskTop = set.deskY;
  const cup = new THREE.Group(); const cb = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.22, 16), mstd('#f4f1ea')); cb.position.y = 0.11; cup.add(cb); const cf = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 16), mstd('#4a2c18')); cf.position.y = 0.215; cup.add(cf);
  const hd = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 6, 12, Math.PI), mstd('#f4f1ea')); hd.position.set(0.17, 0.11, 0); hd.rotation.z = -Math.PI / 2; cup.add(hd); cup.position.set(1.1, set.deskTop, -2.4); cup.scale.setScalar(1.3); sc.add(cup); set.cup = cup;
  const ph = new THREE.Group(); const pb = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.46), mstd('#c4261e', { roughness: 0.4 })); pb.position.y = 0.08; ph.add(pb); const hs = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.5, 4, 10), mstd('#d92e24', { roughness: 0.4 })); hs.rotation.z = Math.PI / 2; hs.position.y = 0.22; ph.add(hs); set.handset = hs;
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 16), mstd('#e8e2cc')); dial.position.set(0, 0.17, 0.1); ph.add(dial); ph.position.set(-0.9, set.deskTop, -2.35); ph.scale.setScalar(1.25); sc.add(ph); set.phone = ph;
  const man = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.46), mstd('#7a1f1a')); man.position.set(-1.8, set.deskTop + 0.07, -2.6); man.rotation.y = 0.3; sc.add(man); set.manual = man;
  const man2 = plane(sc, 0.5, 0.2, new THREE.MeshBasicMaterial({ map: sign('PROTOCOL', 256, 100, '#7a1f1a', '#e8c860', 44) }), [-1.8, set.deskTop + 0.145, -2.6], [-Math.PI / 2, 0, 0.3]);
  { const paper = mstd('#f4efe0', { roughness: 1 }); for (let i = 0; i < 4; i++) { const pp = block(sc, 0.5, 0.012, 0.36, paper, [0.1 + i * 0.03, set.deskTop + 0.006 + i * 0.012, -2.3 + i * 0.02]); pp.rotation.y = 0.1 + i * 0.12; }
    const stamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 10), mstd('#2a1a10')); stamp.position.set(0.7, set.deskTop + 0.08, -2.35); sc.add(stamp);
    const tray = block(sc, 0.5, 0.05, 0.36, mstd('#8a8a90', { metalness: 0.6 }), [-0.1, set.deskTop + 0.025, -2.75]); const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.16, 10), mstd('#3a4a3a')); mug.position.set(-0.4, set.deskTop + 0.08, -2.7); sc.add(mug);
    plane(sc, 1.1, 0.5, new THREE.MeshBasicMaterial({ map: sign('★ СССР ★', 384, 180, '#5a1a18', '#e8c860', 72) }), [0, set.deskTop - 0.7, -1.86]); }   // brass plate on the desk front
  // ---- detail: the lived-in bunker
  const stripe = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#e8b830'; c.fillRect(0, 0, w, h); c.fillStyle = '#1a1a1a'; for (let x = -h; x < w + h; x += 48) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + 24, h); c.lineTo(x + 24 + h, 0); c.lineTo(x + h, 0); c.fill(); } });
  plane(sc, 9, 0.5, new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.8 }), [0, 0.011, -1.4], [-Math.PI / 2, 0, 0]);   // hazard line on the floor
  plane(sc, 7, 3.6, new THREE.MeshStandardMaterial({ color: '#c0392e', roughness: 1, map: wallpaper('#c0392e', '#a8302a') }), [0, 0.008, -2.7], [-Math.PI / 2, 0, 0]);   // the rug under the desk
  const stain = canvasTex(256, 512, (c, w, h) => { for (let i = 0; i < 9; i++) { const x = rnd() * w, g = c.createLinearGradient(x, 0, x, h); g.addColorStop(0, 'rgba(30,24,10,.0)'); g.addColorStop(0.15, 'rgba(30,24,10,.35)'); g.addColorStop(1, 'rgba(30,24,10,0)'); c.fillStyle = g; c.fillRect(x - 3 - rnd() * 8, 0, 4 + rnd() * 14, h * (0.5 + rnd() * 0.5)); } });
  for (const x of [-7, -3.1, 3.1, 7]) plane(sc, 2.4, 4.8, new THREE.MeshBasicMaterial({ map: stain, transparent: true, depthWrite: false, opacity: 0.8 }), [x, 3.0, -5.95]);   // water streaks down the wall
  prop('modular_industrial_pipes_01', sc, -7.4, -5.2, 5.2); prop('modular_industrial_pipes_01', sc, 7.6, -5.4, 5.2, Math.PI);
  prop('korean_fire_extinguisher_01', sc, -2.9, -5.7, 1.0, 0, 1.4);
  plane(sc, 0.7, 0.35, new THREE.MeshBasicMaterial({ map: sign('FIRE', 256, 128, '#c4261e', '#ffffff', 64) }), [-2.9, 2.75, -5.96]);
  prop('vintage_cabinet_01', sc, 6.4, -5.1, 3.0); prop('old_military_crate', sc, -6.2, -4.6, 1.1); prop('old_military_crate', sc, -5.0, -4.9, 0.9); prop('old_military_crate', sc, -5.9, -4.8, 0.9, 0.4, 1.1);
  prop('metal_stool_02', sc, -1.5, -3.6, 1.35, 0.4); prop('metal_stool_02', sc, -2.8, 0.9, 1.3, 2.0); prop('old_military_crate', sc, 5.6, 1.0, 0.8, 0.5); prop('old_military_crate', sc, -1.0, 1.4, 0.7, 0.2);   // low foreground pieces at the frame corners   // the chair he has just pushed back from
  prop('desk_lamp_arm_01', sc, 1.9, -2.7, 0.9, 2.6, set.deskTop); const dl = bulb(sc, [1.45, set.deskTop + 0.78, -2.9], 0.05, '#ffe8b0', 4); plight(sc, [1.5, set.deskTop + 0.7, -2.8], '#ffd890', 4, 6);
  for (const x of [-6.2, 2.2, 6.2]) { prop('industrial_wall_lamp', sc, x, -5.85, 0.7, 0, 3.4); halo(sc, [x, 3.7, -5.6], 1.8, '#ffcf80', 0.7); }
  const wc = prop('wall_clock', sc, -6.6, -5.9, 0.95, 0, 4.1);
  const door = new THREE.Group(); door.position.set(7.2, 1.45, -5.92);   // the round blast door with its wheel
  { const fr = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.14, 8, 40), mstd('#3a423c', { metalness: 0.6, roughness: 0.4 })); door.add(fr); const di = new THREE.Mesh(new THREE.CircleGeometry(1.2, 40), mstd('#56625a', { metalness: 0.5, roughness: 0.5 })); di.position.z = 0.02; door.add(di);
    const wh = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 6, 24), mstd('#c8302a', { metalness: 0.4 })); wh.position.z = 0.16; door.add(wh); for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 5), mstd('#c8302a')); sp.rotation.z = i / 6 * Math.PI; sp.position.z = 0.16; door.add(sp); }
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, bt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 6), mstd('#2a2f2c', { metalness: 0.7 })); bt.rotation.x = Math.PI / 2; bt.position.set(Math.cos(a) * 1.02, Math.sin(a) * 1.02, 0.06); door.add(bt); } sc.add(door); }
  plane(sc, 1.0, 0.36, new THREE.MeshBasicMaterial({ map: sign('ВЫХОД', 320, 120, '#0f5a2a', '#c8ffd8', 62) }), [7.2, 3.15, -5.95]); halo(sc, [7.2, 3.15, -5.7], 1.6, '#4aff8a', 0.55);
  plane(sc, 1.1, 1.4, new THREE.MeshBasicMaterial({ map: canvasTex(256, 320, (c, w, h) => { c.fillStyle = '#e8d9a0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2a1a0a'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16); c.fillStyle = '#b01818'; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 26 : 62; c.lineTo(w / 2 + Math.cos(a) * r, 100 + Math.sin(a) * r); } c.fill(); c.fillStyle = '#2a1a0a'; c.font = `900 26px ${SANS}`; c.textAlign = 'center'; for (let i = 0; i < 5; i++) c.fillRect(30, 190 + i * 22, w - 60 - (i % 2) * 40, 8); }) }), [-4.2, 2.9, -5.96]);
  { const dust = []; for (let i = 0; i < 46; i++) { const d = halo(sc, [(rnd() - 0.5) * 8, rnd() * 5, -1 - rnd() * 4], 0.09, '#fff0d0', 0.6); d.userData.o = rnd() * 10; d.userData.b = d.position.clone(); dust.push(d); } set.dust = dust; }
  { const sh = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5.2, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe0b0', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); sh.position.set(0.4, 2.7, -2.2); sh.userData.noAO = true; sc.add(sh); set.shaft = sh; }
  set.petrov = figure(LOOKS.petrov, { lod: 1.5 }); sc.add(set.petrov);
  set.key = new THREE.Vector3(0.4, 4.4, -1.6); set.tint = C3('#fff3e0');
  set.alarm = 0; set.cardLight = T => ({ key: set.alarm > 0.05 ? { c: [1, 0.18, 0.1], a: 0.55 * set.alarm } : { c: [1, 0.88, 0.62], a: 0.2 }, fill: { c: [0.45, 0.62, 0.95], a: 0.16 } });
  set.reset = () => { set.petrov.visible = true; set.petrov.userData.reset(); set.petrov.position.set(...PET); set.alarm = 0; set.screenState = 'idle'; set.screenK = 0; set.cup.visible = true; set.handset.visible = true; set.manual.visible = true; };
  set.frame = T => { set.dust.forEach(d => { d.position.set(d.userData.b.x + Math.sin(T * 0.4 + d.userData.o) * 0.3, d.userData.b.y + Math.sin(T * 0.3 + d.userData.o * 2) * 0.25, d.userData.b.z); }); set.shaft.material.opacity = 0.035 * (1 - 0.7 * set.alarm); const a = set.alarm, f = a * (0.55 + 0.45 * Math.sin(T * 14)); set.beaHalo.visible = a > 0.02; set.beaHalo.scale.setScalar(2 + 5 * f); set.beaLight.intensity = 22 * f; set.beaMesh.material.color.setRGB(1.2 * (0.35 + 0.65 * (a > 0.02 ? 1 : 0.2)), 0.1, 0.08);
    sc.children[0].intensity = 2.0 - 0.8 * a; for (let i = 0; i < set.lamps.length; i++) set.lamps[i].visible = ((T * 3 + i * 0.7) % 2) < 1.4;
    if (T - (set.lastDraw ?? -1) > 0.04) { set.lastDraw = T; screenTex.redraw(set.screenState, set.screenState === 'alarm' ? T : set.screenK); } };
});

// ================================================================ Moscow at night: the Kremlin, the missiles
makeSet('moscow', (set, sc) => {
  // ---- Red Square by day, rebuilt: a raymarched sky, a real brick wall with swallow-tail merlons, spruces, St Basil's, GUM, a low sun from the left
  sc.background = C3('#8db6ee'); sc.fog = new THREE.Fog('#c4d8f2', 110, 430); sc.environmentIntensity = 0.7;
  set.sky = skyShader(sc);
  sc.add(new THREE.HemisphereLight('#cfe2ff', '#a89478', 1.7));
  const sun = new THREE.DirectionalLight('#ffe4b8', 3.8); sun.position.set(-38, 24, 8); sun.target.position.set(0, 0, -10); sc.add(sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 34, bottom: -30, near: 1, far: 130 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  // paving: grey-pink granite setts laid in fans, dark joints
  const sq = canvasTex(1024, 1024, (c, w, h) => { c.fillStyle = '#4a4650'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) for (let x = -(y / 32 % 2) * 16; x < w; x += 32) { const v = 118 + rnd() * 46 | 0; c.fillStyle = `rgb(${v + 14},${v + 4},${v + 6})`; c.beginPath(); c.roundRect(x + 2, y + 2, 28, 28, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.10)'; c.fillRect(x + 5, y + 4, 18, 3); }
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(30,24,30,${0.05 + rnd() * 0.08})`; c.beginPath(); c.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 60, 6 + rnd() * 22, rnd() * 3, 0, TAU); c.fill(); } });
  sq.wrapS = sq.wrapT = THREE.RepeatWrapping; sq.repeat.set(24, 24); sq.anisotropy = 8;
  plane(sc, 320, 320, new THREE.MeshStandardMaterial({ map: sq, roughness: 0.62, metalness: 0.05 }), [0, 0, 0], [-Math.PI / 2, 0, 0]);
  const brickT = pbr('castle_brick_02_white', [34, 2], { color: '#cf6a48', normal: 0.8 }), brickS = pbr('castle_brick_02_white', [3, 3], { color: '#c4603f', normal: 0.8 });
  const stone = mstd('#efe6d2', { roughness: 0.75 }), green = mstd('#2a8a6a', { roughness: 0.38, metalness: 0.35 }), gold = mstd('#f0c040', { roughness: 0.25, metalness: 0.9 });
  const lit = () => new THREE.MeshBasicMaterial({ color: C3('#ffd890').multiplyScalar(1.1) }), dark = mstd('#2a2420', { roughness: 0.9 });
  const M = new THREE.Matrix4();
  // the Kremlin wall: brick body, white stone band, a shadowed walkway, and 90 swallow-tail merlons
  block(sc, 92, 6.2, 2.2, brickT, [0, 3.1, -20]); block(sc, 92, 0.3, 2.6, stone, [0, 6.3, -20]); block(sc, 92, 0.35, 2.7, stone, [0, 0.18, -20]);
  { const sh = new THREE.Shape(); sh.moveTo(-0.5, 0); sh.lineTo(0.5, 0); sh.lineTo(0.5, 1.5); sh.lineTo(0, 1.05); sh.lineTo(-0.5, 1.5); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 1.4, bevelEnabled: false }); g.translate(0, 0, -0.7); const mer = new THREE.InstancedMesh(g, brickS, 92); mer.castShadow = mer.receiveShadow = true;
    for (let i = 0; i < 92; i++) mer.setMatrixAt(i, M.makeTranslation(-45.5 + i, 6.45, -20)); sc.add(mer);
    const arch = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 1.5, 0.12), dark, 46); for (let i = 0; i < 46; i++) arch.setMatrixAt(i, M.makeTranslation(-45 + i * 2, 3.2, -18.86)); sc.add(arch); }
  // Spasskaya tower: brick shaft with stone trim, a clock, tiered green roof, a ruby star
  const spas = new THREE.Group(); spas.position.set(6, 0, -22);
  { const sh = new THREE.Mesh(new THREE.BoxGeometry(4.2, 15, 4.2), brickS); sh.position.y = 7.5; sh.castShadow = true; spas.add(sh);
    for (const y of [4, 9.5, 14.7]) { const b = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, 4.6), stone); b.position.y = y; spas.add(b); }
    const cb = new THREE.Mesh(new THREE.BoxGeometry(3.7, 4.4, 3.7), brickS); cb.position.y = 17.4; cb.castShadow = true; spas.add(cb);
    const clock = canvasTex(256, 256, c => { c.fillStyle = '#f4ecd4'; c.beginPath(); c.arc(128, 128, 124, 0, TAU); c.fill(); c.strokeStyle = '#b8902c'; c.lineWidth = 10; c.stroke(); c.fillStyle = '#1a1a2a'; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; c.fillRect(128 + Math.sin(a) * 100 - 5, 128 - Math.cos(a) * 100 - 5, 10, 10); } c.strokeStyle = '#1a1a2a'; c.lineWidth = 9; c.beginPath(); c.moveTo(128, 128); c.lineTo(128, 50); c.moveTo(128, 128); c.lineTo(190, 150); c.stroke(); });
    const face = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32), new THREE.MeshBasicMaterial({ map: clock })); face.position.set(0, 17.4, 1.86); spas.add(face); const bk = face.clone(); bk.position.set(0, 17.4, -1.86); bk.rotation.y = Math.PI; spas.add(bk);
    let y = 19.8, w = 3.2; for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(w, 1.3, w), i % 2 ? green : brickS); t.position.y = y + 0.65; t.castShadow = true; spas.add(t); const q = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 0.8, 4), green); q.rotation.y = Math.PI / 4; q.position.y = y + 1.6; spas.add(q); y += 1.5; w -= 0.45; }
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.95, 6.5, 4), green); sp.rotation.y = Math.PI / 4; sp.position.y = y + 3.4; sp.castShadow = true; spas.add(sp);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color: C3('#ff3b30').multiplyScalar(1.5) })); star.scale.set(1, 1.3, 0.3); star.position.y = y + 7; spas.add(star); set.star0 = halo(spas, [0, y + 7, 0.3], 3.2, '#ff3b30', 1.3); sc.add(spas); }
  // lesser towers
  [[-32, 12], [-15, 9.5], [24, 11], [40, 9]].forEach(([x, h], i) => { block(sc, 3.0, h, 3.0, brickS, [x, h / 2, -21]); block(sc, 3.5, 0.3, 3.5, stone, [x, h, -21]); const rf = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5, 4), green); rf.rotation.y = Math.PI / 4; rf.position.set(x, h + 2.7, -21); rf.castShadow = true; sc.add(rf); set['star' + (i + 1)] = halo(sc, [x, h + 5.6, -20.6], 1.2, '#ff3b30', 1.3); });
  // Saint Basil's: eight patterned domes round a tall tent roof
  { const cat = new THREE.Group(); cat.position.set(-16, 0, -26);
    block(cat, 11, 5, 8, brickS, [0, 2.5, 0]); block(cat, 11.4, 0.4, 8.4, stone, [0, 5.1, 0]);
    [[0, 0, 12, 2.2, '#d63a2a', '#f4e8c8'], [-4.2, 1.5, 8, 1.7, '#2e9a58', '#f0d040'], [4.2, 1.5, 7.6, 1.7, '#3a5ac8', '#f4f4f4'], [-2.2, -2.4, 6.8, 1.5, '#f0a82a', '#c0302a'], [2.2, -2.4, 6.8, 1.5, '#7a3ac8', '#f0f0f0'], [-5.4, -1, 6, 1.3, '#d63a2a', '#2e9a58'], [5.4, -1, 6, 1.3, '#2e9a58', '#d63a2a'], [0, 3.4, 6.2, 1.4, '#e8d030', '#3a5ac8']].forEach(([dx, dz, hy, r, a, b]) => { const dr = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.8, hy - 4, 16), stone); dr.position.set(dx, 4 + (hy - 4) / 2, dz); dr.castShadow = true; cat.add(dr);
      const dm = onion(a, b, r); dm.position.set(dx, hy, dz); dm.castShadow = true; cat.add(dm); const cr = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 5), gold); cr.position.set(dx, hy + r * 2.1 + 0.3, dz); cat.add(cr);
      for (let k = 0; k < 4; k++) { const wn = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.8), dark); const aa = k / 4 * TAU + 0.4; wn.position.set(dx + Math.sin(aa) * r * 0.8, hy - 1.2, dz + Math.cos(aa) * r * 0.8); wn.lookAt(wn.position.clone().multiplyScalar(2)); cat.add(wn); } });
    const arc = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.8, 1.5), dark, 7); for (let k = 0; k < 7; k++) arc.setMatrixAt(k, M.makeTranslation(-4.5 + k * 1.5, 2.4, 4.02)); cat.add(arc); sc.add(cat); }
  // GUM (right) and the History Museum (left): arcaded facades, turrets, pitched roofs
  { const wall = pbr('plaster_brick_01', [20, 2], { color: '#e0b08c', normal: 0.5 }), wall2 = pbr('plaster_brick_01', [12, 2], { color: '#c46a50', normal: 0.5 });
    block(sc, 70, 14, 9, wall, [60, 7, -46]); block(sc, 70.5, 1.0, 9.6, stone, [60, 14.2, -46]);
    const arc = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 3.6, 0.3), dark, 33), up = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 2.2, 0.3), dark, 33);
    for (let i = 0; i < 33; i++) { arc.setMatrixAt(i, M.makeTranslation(26 + i * 2.1, 2.2, -41.4)); up.setMatrixAt(i, M.makeTranslation(26 + i * 2.1, 8.4, -41.4)); } sc.add(arc, up);
    [30, 60, 90].forEach(x => { block(sc, 5.4, 19, 5.4, wall, [x, 9.5, -46]); const r = new THREE.Mesh(new THREE.ConeGeometry(4.2, 7, 4), green); r.rotation.y = Math.PI / 4; r.position.set(x, 22.5, -46); sc.add(r); });
    block(sc, 36, 15, 10, wall2, [-60, 7.5, -42]); block(sc, 36.5, 1, 10.6, stone, [-60, 15.2, -42]);
    [-72, -60, -48].forEach(x => { block(sc, 4.8, 20, 4.8, wall2, [x, 10, -42]); const r = new THREE.Mesh(new THREE.ConeGeometry(3.8, 10, 4), mstd('#f0e8d4', { roughness: 0.5 })); r.rotation.y = Math.PI / 4; r.position.set(x, 25, -42); sc.add(r); });
    const mw = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1.8, 0.3), dark, 24); for (let i = 0; i < 24; i++) mw.setMatrixAt(i, M.makeTranslation(-75 + (i % 12) * 2.7, i < 12 ? 4 : 10, -36.8)); sc.add(mw);
    // far skyline: stepped tower and blocks in haze
    const hz = mstd('#a8b8d4', { roughness: 1 }), inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), hz, 60);
    for (let i = 0; i < 60; i++) { const h = 8 + rnd() * 24, w = 4 + rnd() * 6; inst.setMatrixAt(i, M.compose(new THREE.Vector3(-110 + i * 3.8 + (rnd() - 0.5) * 2, h / 2, -95 - rnd() * 20), new THREE.Quaternion(), new THREE.Vector3(w, h, w))); } sc.add(inst);
    [[0, 30, 8], [-6, 20, 5], [6, 20, 5], [0, 42, 4.4], [0, 52, 2.6]].forEach(([dx, h, w]) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), hz); b.position.set(40 + dx, h / 2, -100); sc.add(b); }); }
  // blue spruces along the wall, in two rows, and a few birches up front
  { const sp1 = mstd('#2c5e58', { roughness: 0.9 }), sp2 = mstd('#3a7a72', { roughness: 0.9 }), cone = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 9), sp1, 600), trunkM = mstd('#4a3022'); let n = 0;
    for (let i = 0; i < 18; i++) { const x = -44 + i * 5 + (rnd() - 0.5) * 1.6, z = -16.6 - (i % 2) * 1.4, H = 4.6 + rnd() * 2.6, tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, H * 0.3, 6), trunkM); tr.position.set(x, H * 0.15, z); sc.add(tr);
      for (let k = 0; k < 6; k++) { const q = k / 6, rr = (1 - q) * H * 0.15 + 0.2, hh = H * 0.3; cone.setMatrixAt(n++, M.compose(new THREE.Vector3(x, H * 0.22 + q * H * 0.7, z), new THREE.Quaternion(), new THREE.Vector3(rr * 1.7, hh, rr * 1.7))); } }
    cone.count = n; cone.castShadow = true; sc.add(cone);
    const bark = mstd('#e4e0d6', { roughness: 0.95 }), leaf = mstd('#9ac040', { roughness: 0.9 });
    [[-30, -4, 8.2], [-38, 2, 7.2], [31, -6, 8.4], [38, 0, 7.2]].forEach(([x, z, h], i) => { const t = new THREE.Group(); t.position.set(x, 0, z); const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, h, 6), bark); tr.position.y = h / 2; tr.castShadow = true; t.add(tr);
      for (let k = 0; k < 9; k++) { const a = k * 2.4 + i, f = new THREE.Mesh(new THREE.SphereGeometry(0.9 + (k % 3) * 0.3, 8, 6), leaf); f.scale.set(1.3, 0.7, 1.3); f.position.set(Math.cos(a) * 1.3, h * (0.62 + (k % 4) * 0.08), Math.sin(a) * 1.3); t.add(f); } sc.add(t); }); }
  // red banners, waving
  set.flags = []; [[-27, -14], [-19, -15], [21, -15], [29, -14]].forEach(([x, z], i) => { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 9, 6), mstd('#2a2a30', { metalness: 0.6, roughness: 0.4 })); pole.position.set(x, 4.5, z); sc.add(pole);
    const g = new THREE.PlaneGeometry(2.4, 1.5, 14, 6), f = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: canvasTex(256, 160, (c, w, h) => { c.fillStyle = '#c4261e'; c.fillRect(0, 0, w, h); c.fillStyle = '#f0c048'; c.font = `900 64px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('★', w * 0.2, h * 0.28); c.fillRect(0, h * 0.86, w, h * 0.06); }), roughness: 0.8, side: THREE.DoubleSide }));
    f.position.set(x + 1.5, 7.8, z); f.userData.ph = i; sc.add(f); set.flags.push(f); });
  set.mist = [];   // (kept as an empty list; the haze comes from the fog)
  for (let i = 0; i < 7; i++) { const x = -30 + i * 10; prop('street_lamp_02', sc, x, -10, 6.2, i % 2 ? 0 : Math.PI); }
  // missiles across the sky, and the silo complex up front
  set.missiles = Array.from({ length: 5 }, () => { const m = mkMissile(1.0); m.userData.noAO = true; sc.add(m); return m; });
  { const conc = mstd('#7a7e86', { roughness: 0.9 }), hatch = mstd('#3a403c', { metalness: 0.5, roughness: 0.5 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.8, 0.5, 8), conc); pad.position.set(8, 0.25, 8); pad.receiveShadow = true; sc.add(pad);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.2, 6, 28), mstd('#e8b830')); ring.rotation.x = Math.PI / 2; ring.position.set(8, 0.55, 8); sc.add(ring);
    const pit = new THREE.Mesh(new THREE.CircleGeometry(3.4, 28), mstd('#0a0a0e')); pit.rotation.x = -Math.PI / 2; pit.position.set(8, 0.52, 8); sc.add(pit);
    set.hatchL = block(sc, 3.4, 0.3, 6.6, hatch, [6.3, 0.62, 8]); set.hatchR = block(sc, 3.4, 0.3, 6.6, hatch, [9.7, 0.62, 8]);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; bulb(sc, [8 + Math.cos(a) * 5.4, 1.0, 8 + Math.sin(a) * 5.4], 0.12, '#ff3b30', 4); halo(sc, [8 + Math.cos(a) * 5.4, 1.0, 8 + Math.sin(a) * 5.4], 1.2, '#ff3b30', 1.0); }
    for (let i = 0; i < 14; i++) { const a = i / 14 * TAU * 0.8 + 0.4, pst = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 5), mstd('#3a3a40')); pst.position.set(8 + Math.cos(a) * 9, 0.9, 8 + Math.sin(a) * 9); sc.add(pst); }
    plane(sc, 2.6, 0.9, new THREE.MeshBasicMaterial({ map: sign('ВНИМАНИЕ', 512, 180, '#c4261e', '#ffffff', 72) }), [8, 1.4, 14.2]); }
  set.silo = mkMissile(1.5); set.silo.userData.noAO = true; sc.add(set.silo);
  set.glowRed = plight(sc, [0, 10, -10], '#ff2a1a', 0, 60);
  set.key = new THREE.Vector3(-38, 24, 8); set.tint = C3('#fff6e6'); set.cardLight = T => ({ key: { c: [1, 0.88, 0.62], a: 0.2 }, fill: { c: [0.55, 0.72, 1], a: 0.14 } });
  set.mode = 'streak'; set.k = 0;
  set.reset = () => { set.k = 0; set.glowRed.intensity = 0; set.silo.visible = false; set.hatchL.position.x = 6.3; set.hatchR.position.x = 9.7; set.missiles.forEach(m => m.visible = false); };
  set.frame = T => { set.sky.material.uniforms.uTime.value = T; for (let i = 0; i < 5; i++) set['star' + i].scale.setScalar(1.6 + 0.4 * Math.sin(T * 3 + i));
    set.flags.forEach(f => { const p = f.geometry.attributes.position; for (let k = 0; k < p.count; k++) { const u = (p.getX(k) + 1.2) / 2.4; p.setZ(k, Math.sin(u * 6 - T * 3.2 + f.userData.ph) * 0.28 * u); } p.needsUpdate = true; }); };
});

// ================================================================ the Kremlin war room
makeSet('warroom', (set, sc) => {
  sc.background = C3('#2a1410'); sc.environment = ENV(); sc.environmentIntensity = 0.3;
  sc.add(new THREE.HemisphereLight('#ffe8d0', '#7a4a38', 1.45));
  const wood = pbr('dark_wooden_planks', [3, 2], { color: '#b08a6a' });
  plane(sc, 18, 14, mstd('#7a1a1e', { roughness: 0.95 }), [0, 0, -3], [-Math.PI / 2, 0, 0]); plane(sc, 18, 14, mstd('#d8c8a8'), [0, 6.2, -3], [Math.PI / 2, 0, 0]);
  for (const [x, z, ry, w] of [[0, -8, 0, 18], [-9, -3, Math.PI / 2, 14], [9, -3, -Math.PI / 2, 14]]) plane(sc, w, 6.2, wood, [x, 3.1, z], [0, ry, 0]);
  const flag = canvasTex(512, 320, (c, w, h) => { c.fillStyle = '#b01818'; c.fillRect(0, 0, w, h); c.fillStyle = '#f2c230'; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 40 : 100; i ? c.lineTo(110 + Math.cos(a) * r, 120 + Math.sin(a) * r) : c.moveTo(110 + Math.cos(a) * r, 120 + Math.sin(a) * r); } c.closePath(); c.fill(); c.strokeStyle = '#f2c230'; c.lineWidth = 14; c.strokeRect(10, 10, w - 20, h - 20); });
  plane(sc, 6, 3.75, new THREE.MeshStandardMaterial({ map: flag, roughness: 0.8 }), [0, 3.6, -7.95]);
  const wall = canvasTex(512, 280, (c, w, h) => { c.fillStyle = '#0a1a3a'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(90,150,255,.4)'; for (const poly of MAPPOLY) { c.beginPath(); poly.forEach(([x, y], i) => i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)); c.closePath(); c.fill(); } c.strokeStyle = 'rgba(160,200,255,.5)'; c.lineWidth = 2; for (let x = 0; x < w; x += 48) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } });
  plane(sc, 3.4, 1.9, new THREE.MeshBasicMaterial({ map: wall, color: C3('#ffffff').multiplyScalar(1.2) }), [-6.2, 3.4, -7.9]); plane(sc, 3.4, 1.9, new THREE.MeshBasicMaterial({ map: sign('СТРАТЕГИЧЕСКИЕ СИЛЫ', 512, 190, '#1a2a4a', '#9ec4ff', 34, 'STRATEGIC FORCES') }), [6.2, 3.4, -7.9]);
  // the table: green baize, a map, the red button under a glass dome
  block(sc, 5.0, 0.35, 3.0, wood, [-1.75, 1.0, -3.6]); plane(sc, 4.6, 2.6, mstd('#1f5a3a', { roughness: 0.95 }), [-1.75, 1.19, -3.6], [-Math.PI / 2, 0, 0]);
  { const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.2, 20), mstd('#5c6a60', { metalness: 0.45, roughness: 0.45 })); pod.position.set(1.6, 0.6, -3.6); sc.add(pod); const hz = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 20), new THREE.MeshStandardMaterial({ map: canvasTex(256, 32, (c, w, h) => { for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#1c1c1c' : '#e8b830'; c.fillRect(i * 16, 0, 16, h); } }), roughness: 0.6 })); hz.position.set(1.6, 0.08, -3.6); sc.add(hz); const pn = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.04), mstd('#2a2e2a')); pn.position.set(1.6, 0.78, -3.07); sc.add(pn); for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mbas(['#ff4a3a', '#ffd84a', '#5aff7a'][i], 1.5)); l.position.set(1.5 + i * 0.1, 0.78, -3.04); sc.add(l); } }   // the console stands free on the floor
  const tmap = plane(sc, 3.0, 1.7, new THREE.MeshBasicMaterial({ map: wall, color: C3('#ffffff').multiplyScalar(0.9) }), [-2.4, 1.2, -3.6], [-Math.PI / 2, 0, 0.1]);
  const bb = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.22, 20), mstd('#2a2a2e', { metalness: 0.5 })); bb.position.set(1.6, 1.3, -3.6); sc.add(bb);
  set.button = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 20), mstd('#e02a20', { emissive: '#ff2a1a', emissiveIntensity: 0.6, roughness: 0.3 })); set.button.position.set(1.6, 1.46, -3.6); sc.add(set.button);
  set.dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 10, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.35, roughness: 0.05 })); set.dome.position.set(1.6, 1.4, -3.6); sc.add(set.dome);
  set.btnHalo = halo(sc, [1.6, 1.7, -3.6], 2.0, '#ff2a1a', 0.0);
  for (let i = 0; i < 4; i++) { const x = -3.2 + i * 2.1; bulb(sc, [x, 5.3, -3.5], 0.12, '#ffe0b0', 5); halo(sc, [x, 5.3, -3.5], 2.2, '#ffcf90', 0.8); }
  plight(sc, [0, 4.8, -2.5], '#ffe4c0', 14, 20, true); plight(sc, [0, 2.5, 0], '#ff6a50', 4, 12);
  // ---- detail: the Kremlin war room
  { const rug = canvasTex(512, 384, (c, w, h) => { c.fillStyle = '#6a1218'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d8b44a'; c.lineWidth = 10; c.strokeRect(14, 14, w - 28, h - 28); c.lineWidth = 3; c.strokeRect(34, 34, w - 68, h - 68); c.fillStyle = 'rgba(216,180,74,.5)'; for (let x = 70; x < w - 50; x += 54) for (let y = 70; y < h - 50; y += 54) { c.beginPath(); c.moveTo(x, y - 14); c.lineTo(x + 14, y); c.lineTo(x, y + 14); c.lineTo(x - 14, y); c.fill(); } });
    plane(sc, 11, 8, new THREE.MeshStandardMaterial({ map: rug, roughness: 1 }), [0, 0.012, -3.2], [-Math.PI / 2, 0, 0]); }
  const gilt = mstd('#d8b44a', { metalness: 0.8, roughness: 0.3 });
  for (const x of [-8.9, 8.9]) for (const z of [-7.9, -1]) block(sc, 0.5, 6.2, 0.5, mstd('#e8dcc0', { roughness: 0.5 }), [x * 0.95, 3.1, z]);
  block(sc, 18, 0.3, 0.3, gilt, [0, 5.7, -7.85]); block(sc, 18, 0.18, 0.2, gilt, [0, 0.4, -7.88]);
  for (const sx of [-1, 1]) { const wx = sx * 8.85;   // tall windows on the side walls: night over the Kremlin, with velvet drapes
    plane(sc, 2.8, 4.2, new THREE.MeshBasicMaterial({ map: skyGrad([[0, '#0a1030'], [0.6, '#3a3a78'], [1, '#e0804a']], 80), color: C3('#ffffff').multiplyScalar(1.1) }), [wx, 3.1, -4.6], [0, -sx * Math.PI / 2, 0]);
    for (const dz of [-6.2, -3.0]) drape(sc, 1.5, 4.8, mstd('#8a1620', { roughness: 0.9, side: THREE.DoubleSide }), [wx - sx * 0.12, 3.4, dz], -sx * Math.PI / 2, 5, 0.12);
    block(sc, 0.1, 0.12, 3.4, gilt, [wx - sx * 0.1, 5.5, -4.6]); }
  prop('vintage_grandfather_clock_01', sc, -7.3, -7.3, 4.4); prop('wooden_bookshelf_worn', sc, 7.2, -7.5, 4.2);
  for (const [x, y, w, h, who] of [[-3.6, 3.6, 1.6, 2.1, 0], [3.6, 3.6, 1.6, 2.1, 1]]) { block(sc, w + 0.3, h + 0.3, 0.1, gilt, [x, y, -7.9]); plane(sc, w, h, new THREE.MeshBasicMaterial({ map: canvasTex(256, 330, (c, W, H) => { c.fillStyle = who ? '#3a3a2a' : '#2a323a'; c.fillRect(0, 0, W, H); c.fillStyle = '#e8d0b0'; c.beginPath(); c.ellipse(W / 2, 120, 52, 62, 0, 0, TAU); c.fill(); c.fillStyle = who ? '#5a5a3a' : '#4a5a3a'; c.beginPath(); c.roundRect(34, 190, W - 68, 150, 30); c.fill(); c.fillStyle = '#d8b44a'; c.fillRect(54, 200, 30, 10); c.fillRect(W - 84, 200, 30, 10); c.fillStyle = '#2a1a10'; c.beginPath(); c.ellipse(W / 2, 80, 54, 32, 0, Math.PI, 0); c.fill(); c.fillRect(W / 2 - 24, 140, 48, 8); }), color: C3('#ffffff').multiplyScalar(0.8) }), [x, y, -7.82]); }
  { const ch = new THREE.Group(); ch.position.set(0, 4.7, -3.6);   // the chandelier: gilded rings, candle bulbs
    for (const [r, y] of [[1.7, 0], [1.1, 0.5], [0.55, 1.0]]) { const tr = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 8, 40), gilt); tr.rotation.x = Math.PI / 2; tr.position.y = y; ch.add(tr); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; bulb(ch, [Math.cos(a) * r, y + 0.18, Math.sin(a) * r], 0.06, '#fff0c0', 4); } }
    const ro = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), gilt); ro.position.y = 1.5; ch.add(ro); halo(ch, [0, 0.3, 0], 6, '#ffe0a8', 0.8); sc.add(ch); }
  prop('dining_chair_02', sc, -4.9, -3.6, 1.9, -Math.PI / 2); prop('dining_chair_02', sc, 4.9, -3.6, 1.9, Math.PI / 2); prop('dining_chair_02', sc, -3.2, -5.6, 1.9, 0.2); prop('dining_chair_02', sc, 3.0, -5.6, 1.9, -0.2);
  for (const [x, z] of [[-3.2, -3.4], [0.2, -3.9]]) { const mk = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.4, 8), mstd('#e8e8ee')); mk.position.set(x, 1.4, z); sc.add(mk); const mk2 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.4, 8), mstd('#c4261e')); mk2.position.set(x + 0.3, 1.4, z + 0.3); mk2.rotation.z = 0.5; sc.add(mk2); }
  { const ph = new THREE.Group(); const pb = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.46), mstd('#222')); pb.position.y = 0.08; ph.add(pb); const hs = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.4, 4, 8), mstd('#222')); hs.rotation.z = Math.PI / 2; hs.position.y = 0.2; ph.add(hs); ph.position.set(3.2, 1.19, -3.2); sc.add(ph); }
  set.general = figure(LOOKS.general, { lod: 1.4 }); set.o1 = figure(LOOKS.officer, { lod: 1.3 }); set.o2 = figure(LOOKS.officer2, { lod: 1.3 }); set.o3 = figure(LOOKS.officer, { lod: 1.1 });
  for (const f of [set.general, set.o1, set.o2, set.o3]) sc.add(f);
  set.key = new THREE.Vector3(0, 4.8, -2.5); set.tint = C3('#fff0e0'); set.cardLight = T => ({ key: { c: [1, 0.8, 0.55], a: 0.22 }, fill: { c: [0.9, 0.3, 0.25], a: 0.2 } });
  set.press = 0;
  set.reset = () => { [set.general, set.o1, set.o2, set.o3].forEach(f => { f.visible = true; f.userData.reset(); }); set.general.position.set(1.2, 0, -5.4); set.o1.position.set(-1.8, 0, -5.4); set.o2.position.set(-4.4, 0, -5.0); set.o3.position.set(4.0, 0, -5.2); set.press = 0; };
  set.frame = T => { const p = set.press; set.dome.visible = p < 0.2; set.dome.rotation.x = -1.4 * smooth(p * 2.5); set.dome.position.y = 1.4 + 0.3 * smooth(p * 2.5); set.button.position.y = 1.46 - 0.1 * smooth((p - 0.4) * 5); set.btnHalo.material.opacity = 1; set.btnHalo.scale.setScalar(0.1 + 3.2 * smooth((p - 0.4) * 4) * (0.7 + 0.3 * Math.sin(T * 20))); };
});


// ================================================================ the empty breakfast table
makeSet('breakfast', (set, sc) => {
  sc.background = C3('#e8c09a'); sc.environment = ENV(); sc.environmentIntensity = 0.3;
  sc.add(new THREE.HemisphereLight('#fff0d8', '#9a7a58', 1.6));
  plane(sc, 14, 12, pbr('old_wood_floor', [4, 4], { color: '#d8b890' }), [0, 0, -2], [-Math.PI / 2, 0, 0]); plane(sc, 14, 12, mstd('#f4ead8'), [0, 5, -2], [Math.PI / 2, 0, 0]);
  plane(sc, 14, 5, new THREE.MeshStandardMaterial({ map: wallpaper('#e8d8b0', '#e0cca0'), roughness: 0.9 }), [0, 2.5, -7], [0, 0, 0]);
  // the window: dawn over a glass skyline
  const view = canvasTex(512, 640, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f0a060'); g.addColorStop(0.5, '#ffd090'); g.addColorStop(1, '#a8603a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fff0c0'; c.beginPath(); c.arc(0.7 * w, 0.5 * h, 56, 0, TAU); c.fill(); c.fillStyle = 'rgba(90,200,110,.7)'; for (let i = 0; i < 14; i++) c.fillRect(20 + i * 34, h - 70 - rnd() * 150, 24, 300); });
  plane(sc, 3.4, 3.4, new THREE.MeshBasicMaterial({ map: view, color: C3('#ffffff').multiplyScalar(1.1) }), [-3.4, 2.9, -6.96]); const fm = mstd('#f4efe4'); for (const [w, h, x, y] of [[3.6, 0.15, -3.4, 4.65], [3.6, 0.15, -3.4, 1.15], [0.15, 3.6, -5.2, 2.9], [0.15, 3.6, -1.6, 2.9], [0.1, 3.4, -3.4, 2.9], [3.4, 0.1, -3.4, 2.9]]) block(sc, w, h, 0.12, fm, [x, y, -6.9]);
  const tbl = place('WoodenTable_01', sc, [0.6, 0, -3.2], 0, 1.9); { const b = new THREE.Box3().setFromObject(tbl); set.tY = b.max.y; set.tBox = b; }
  const ty = set.tY, cx = (set.tBox.min.x + set.tBox.max.x) / 2, cz = (set.tBox.min.z + set.tBox.max.z) / 2;
  set.steam = [];
  for (let i = 0; i < 4; i++) { const px = cx + (i % 2 ? 0.8 : -0.8) * (i < 2 ? 1 : 0.9), pz = cz + (i < 2 ? 0.55 : -0.55);
    const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 0.04, 20), mstd('#f4f1ea')); pl.position.set(px, ty + 0.02, pz); sc.add(pl);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.2, 14), mstd('#f4f1ea')); cup.position.set(px + 0.38, ty + 0.1, pz - 0.05); sc.add(cup); const cof = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.01, 14), mstd('#4a2c18')); cof.position.set(px + 0.38, ty + 0.2, pz - 0.05); sc.add(cof);
    const egg = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mstd('#f8f4ea')); egg.position.set(px - 0.08, ty + 0.08, pz); egg.scale.y = 0.6; sc.add(egg);
    for (let k = 0; k < 3; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SMOKE(), color: '#ffffff', transparent: true, depthWrite: false, opacity: 0.4 })); s.userData = { x: px + 0.38, z: pz - 0.05, o: k / 3 }; s.position.set(px + 0.38, ty + 0.3, pz - 0.05); sc.add(s); set.steam.push(s); }
    if (i < 2) { continue; } prop('dining_chair_02', sc, px, pz - 1.25, 1.9, 0); continue; const ch = new THREE.Group(); const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.7), mstd('#8a5a3a')); seat.position.y = 1.0; ch.add(seat); const back = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.1), mstd('#8a5a3a')); back.position.set(0, 1.6, -0.35); ch.add(back);
    for (const [lx, lz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { const lg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), mstd('#6a4a2a')); lg.position.set(lx, 0.5, lz); ch.add(lg); } ch.position.set(px, 0, pz + (i < 2 ? 1.2 : -1.2)); ch.rotation.y = 0; sc.add(ch); }
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, TAU, Math.PI / 2, Math.PI / 2), mstd('#c47a3a')); bowl.position.set(cx, ty + 0.3, cz); sc.add(bowl);
  plane(sc, 1.2, 0.55, new THREE.MeshBasicMaterial({ map: sign('7:00 AM', 384, 170, '#2a2a2a', '#ff6a3a', 84) }), [3.6, 3.6, -6.95]);
  const lamp = place('caged_hanging_light', sc, [cx, 5, cz], 0, 1.5); { const b = new THREE.Box3().setFromObject(lamp); lamp.position.y += 5 - b.max.y; } bulb(sc, [cx, 4.2, cz], 0.1, '#fff0d0', 5); halo(sc, [cx, 4.2, cz], 2.4, '#ffe0b0', 0.9);
  plight(sc, [cx, 4.0, cz + 0.5], '#ffe4c0', 12, 16, true); plight(sc, [-3.4, 3.0, -4.5], '#ffb070', 8, 14);
  // ---- detail: a kitchen that has just been left
  { const cabs = prop('vintage_cabinet_01', sc, 5.6, -6.2, 3.4); prop('vintage_electric_kettle', sc, 5.6, -6.2, 0.7, 0.3, 1.6);
    prop('alarm_clock_01', sc, cx - 0.9, cz, 0.5, 0.3, ty); prop('wall_clock', sc, 0.2, -6.92, 1.0, 0, 3.8); prop('fancy_picture_frame_02', sc, 2.9, -6.9, 1.4, 0, 3.2);
    plane(sc, 3.0, 4.4, new THREE.MeshStandardMaterial({ map: canvasTex(256, 380, (c, w, h) => { c.fillStyle = '#d8c090'; c.fillRect(0, 0, w, h); c.fillStyle = '#2a1a0a'; c.font = `900 38px ${SANS}`; c.textAlign = 'center'; c.fillText('ALL', w / 2, 120); c.fillText('CLEAR', w / 2, 170); for (let i = 0; i < 9; i++) c.fillRect(24, 210 + i * 16, w - 48 - (i % 3) * 30, 6); }), roughness: 1, transparent: true, opacity: 0 }), [0, 0, 0]).visible = false;
    for (const dz of [-1.0, 1.0]) drape(sc, 1.2, 4.2, mstd('#e8b868', { roughness: 0.9, side: THREE.DoubleSide }), [-3.4 + dz * 2.5, 3.0, -6.8], 0, 5, 0.1);
    block(sc, 7, 0.1, 0.1, mstd('#6a4a2a'), [-3.4, 5.15, -6.8]);
    plane(sc, 5, 3.4, new THREE.MeshStandardMaterial({ map: canvasTex(256, 192, (c, w, h) => { c.fillStyle = '#8a3a2a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e8c878'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16); c.lineWidth = 2; for (let x = 24; x < w - 20; x += 22) { c.beginPath(); c.moveTo(x, 20); c.lineTo(x + 8, h - 20); c.stroke(); } }), roughness: 1 }), [cx, 0.013, cz], [-Math.PI / 2, 0, 0]);
    const sh = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe8b8', transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); sh.position.set(-1.8, 3.2, -4.2); sh.rotation.z = -0.5; sh.userData.noAO = true; sc.add(sh);
    for (const [px, pz, pw] of [[5.8, -3.6, 0.55], [-6.4, -2.2, 0.5]]) { const pot = new THREE.Mesh(new THREE.CylinderGeometry(pw * 0.55, pw * 0.4, pw * 0.8, 10), mstd('#b8643a')); pot.position.set(px, pw * 0.4, pz); sc.add(pot); for (let k = 0; k < 7; k++) { const lf = new THREE.Mesh(new THREE.SphereGeometry(pw * 0.55, 8, 6), mstd('#3f8a4a')); lf.scale.set(0.5, 1.3, 0.2); lf.position.set(px, pw * 1.1, pz); lf.rotation.set((rnd() - 0.5) * 1.2, rnd() * 3, (rnd() - 0.5) * 1.2); lf.translateY(pw * 0.5); sc.add(lf); } } }
  set.key = new THREE.Vector3(-3.4, 3.2, -5); set.tint = C3('#fff2e0'); set.cardLight = () => null;
  set.reset = () => { }; set.frame = T => { set.steam.forEach(s => { const q = (T * 0.35 + s.userData.o) % 1; s.position.y = set.tY + 0.25 + q * 0.9; s.position.x = s.userData.x + Math.sin(T * 2 + s.userData.o * 6) * 0.05; s.scale.setScalar(0.18 + q * 0.3); s.material.opacity = 0.22 * Math.sin(Math.PI * q); }); };
});

// ================================================================ low orbit: the Earth at dusk, three mushroom clouds, the satellite
makeSet('space', (set, sc) => {
  sc.background = C3('#02030a'); sc.environment = ENV(); sc.environmentIntensity = 0.15;
  skyDome(sc, skyGrad([[0, '#02030a'], [1, '#060c1c']], 1800), 400);
  sc.add(new THREE.HemisphereLight('#8fa8ff', '#10182c', 0.7));
  const SUN = new THREE.Vector3(0.3, 0.42, -0.85).normalize();
  const sun = new THREE.DirectionalLight('#fff0d8', 2.2); sun.position.copy(SUN).multiplyScalar(100); sc.add(sun, sun.target);
  const R = 60, C = new THREE.Vector3(0, -75, -50);
  // simplified continents (lon, lat)
  const LAND = [
    [[-168, 66], [-140, 70], [-120, 72], [-95, 72], [-80, 68], [-62, 60], [-55, 50], [-67, 45], [-76, 35], [-81, 25], [-90, 29], [-97, 26], [-105, 20], [-96, 16], [-87, 14], [-78, 8], [-83, 10], [-92, 16], [-105, 22], [-117, 32], [-124, 40], [-125, 49], [-135, 58], [-150, 60], [-165, 62]],
    [[-55, 60], [-45, 60], [-20, 70], [-20, 80], [-50, 82], [-70, 78], [-60, 68]],
    [[-78, 8], [-60, 10], [-50, 0], [-35, -6], [-40, -22], [-55, -35], [-65, -45], [-73, -52], [-75, -40], [-71, -20], [-81, -5]],
    [[-10, 36], [-9, 43], [-5, 48], [-2, 51], [5, 53], [10, 57], [20, 60], [30, 70], [60, 70], [100, 76], [140, 72], [170, 68], [160, 60], [145, 50], [140, 38], [125, 35], [120, 25], [108, 18], [105, 10], [98, 8], [80, 8], [72, 20], [58, 24], [50, 30], [36, 36], [27, 37], [10, 38]],
    [[-5, 50], [1, 51], [1.5, 53], [-1, 57], [-3, 59], [-6, 57], [-3, 54], [-5, 52]], [[-10, 52], [-6, 52], [-6, 55], [-10, 54]], [[5, 58], [10, 63], [20, 70], [28, 71], [30, 62], [22, 56], [12, 56]],
    [[-17, 15], [-10, 35], [10, 37], [32, 31], [43, 12], [51, 12], [40, -5], [35, -25], [20, -35], [12, -20], [8, 0], [-8, 5]], [[35, 30], [50, 30], [58, 22], [52, 13], [43, 13], [35, 25]], [[114, -22], [130, -12], [142, -11], [153, -26], [146, -38], [130, -32], [115, -34]]];
  const TW = 2048, TH = 1024, X = lon => (lon + 180) / 360 * TW, Yv = lat => (90 - lat) / 180 * TH;
  const trace = c => { for (const poly of LAND) { c.beginPath(); poly.forEach(([lo, la], i) => i ? c.lineTo(X(lo), Yv(la)) : c.moveTo(X(lo), Yv(la))); c.closePath(); } };
  const day = canvasTex(TW, TH, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1f5cb0'); g.addColorStop(0.5, '#0f3f9a'); g.addColorStop(1, '#1f5cb0'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (const poly of LAND) { c.beginPath(); poly.forEach(([lo, la], i) => i ? c.lineTo(X(lo), Yv(la)) : c.moveTo(X(lo), Yv(la))); c.closePath(); c.lineJoin = 'round'; c.strokeStyle = 'rgba(120,200,190,.5)'; c.lineWidth = 16; c.stroke(); c.fillStyle = '#4f8a52'; c.fill(); }
    c.save(); trace(c); c.clip(); for (let i = 0; i < 900; i++) { c.fillStyle = ['rgba(150,130,80,.35)', 'rgba(60,110,60,.4)', 'rgba(210,200,160,.25)', 'rgba(40,90,50,.35)'][i % 4]; c.beginPath(); c.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 40, 4 + rnd() * 22, rnd() * 3, 0, TAU); c.fill(); } c.restore();
    c.fillStyle = '#eef4ff'; c.fillRect(0, 0, w, 40); c.fillRect(0, h - 48, w, 48); });
  const mask = document.createElement('canvas'); mask.width = TW; mask.height = TH; { const c = mask.getContext('2d'); c.fillStyle = '#fff'; trace(c); c.fill(); }
  const md = mask.getContext('2d').getImageData(0, 0, TW, TH).data;
  const night = canvasTex(TW, TH, (c, w, h) => { c.fillStyle = '#04060f'; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'lighter';
    const city = (lo, la, n, sp) => { for (let i = 0; i < n; i++) { const x = X(lo) + (rnd() - 0.5) * sp * (1 + rnd()), y = Yv(la) + (rnd() - 0.5) * sp * 0.6 * (1 + rnd()); c.fillStyle = `rgba(255,${190 + rnd() * 50 | 0},${90 + rnd() * 60 | 0},${0.35 + rnd() * 0.55})`; c.fillRect(x, y, 2 + rnd() * 2, 2); } };
    for (let i = 0; i < 9000; i++) { const x = rnd() * w, y = rnd() * h * 0.82 + h * 0.06; if (md[((y | 0) * TW + (x | 0)) * 4] > 128 && rnd() < 0.22) { c.fillStyle = `rgba(255,${200 + rnd() * 40 | 0},${110 + rnd() * 60 | 0},${0.25 + rnd() * 0.5})`; c.fillRect(x, y, 2, 2); } }
    city(-74, 40.7, 600, 22); city(0, 51.5, 600, 22); city(37.6, 55.7, 500, 22); city(-87, 41.8, 200, 14); city(2.3, 48.8, 220, 12); city(13, 52.5, 180, 12); });
  const cloudT = canvasTex(TW, TH, (c, w, h) => { c.clearRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { const x = rnd() * w, y = 60 + rnd() * (h - 120), r = 4 + rnd() * 20; c.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.22})`; for (let k = 0; k < 4; k++) { c.beginPath(); c.ellipse(x + (rnd() - 0.5) * r * 3, y + (rnd() - 0.5) * r, r * (1 + rnd()), r * 0.5 * (0.6 + rnd()), 0, 0, TAU); c.fill(); } } });
  const earthMat = new THREE.ShaderMaterial({ uniforms: { dayMap: { value: day }, nightMap: { value: night }, sunDir: { value: SUN } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 wp = modelMatrix * vec4(position, 1.); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: 'uniform sampler2D dayMap, nightMap; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float d = dot(normalize(vN), normalize(sunDir)); float k = smoothstep(-0.12, 0.22, d); vec3 dayC = texture2D(dayMap, vUv).rgb * (0.15 + 1.05 * max(d, 0.)); vec3 nightC = texture2D(nightMap, vUv).rgb * 1.5 + texture2D(dayMap, vUv).rgb * 0.16 + vec3(0.015, 0.025, 0.06); vec3 c = mix(nightC, dayC, k); float tw = smoothstep(-0.15, 0.1, d) * (1. - smoothstep(0.1, 0.4, d)); c += vec3(1., 0.45, 0.2) * tw * 0.18; float f = pow(1. - max(dot(normalize(vN), vV), 0.), 3.); c += vec3(0.25, 0.5, 1.) * f * (0.35 + 0.9 * k); float lu = dot(c, vec3(.3, .59, .11)); c = mix(vec3(lu), c, 1.3); gl_FragColor = vec4(c, 1.); }' });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), earthMat); earth.position.copy(C); sc.add(earth); set.earth = earth;
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.008, 96, 64), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: cloudT }, sunDir: { value: SUN } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN; void main(){ float d = dot(normalize(vN), normalize(sunDir)); float a = texture2D(map, vUv).a; float l = 0.14 + 1.0 * smoothstep(-0.1, 0.5, d); gl_FragColor = vec4(vec3(0.82, 0.88, 1.) * l, a * 0.55); }' })); clouds.position.copy(C); sc.add(clouds); set.clouds = clouds;
  const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.055, 64, 48), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: { sunDir: { value: SUN } }, vertexShader: 'varying vec3 n, v; void main(){ n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); v = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }', fragmentShader: 'varying vec3 n, v; void main(){ float f = pow(1. - abs(dot(n, v)), 2.6); gl_FragColor = vec4(vec3(.25, .55, 1.) * f * 1.5, 1.); }' })); atm.position.copy(C); atm.userData.noAO = true; sc.add(atm);
  // texture space -> world: east along +x, up through (48N, 20W), north away from the camera
  const nv = (lat, lon) => { const ph = (lon + 180) * Math.PI / 180, th = (90 - lat) * Math.PI / 180; return new THREE.Vector3(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)); };
  const n0 = nv(48, -20), e0 = nv(48, -19).sub(nv(48, -21)).normalize(), s0 = new THREE.Vector3().crossVectors(e0, n0).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(e0, n0, s0).transpose()); earth.quaternion.copy(q); clouds.quaternion.copy(q);
  const nw = (lat, lon) => nv(lat, lon).applyQuaternion(q);
  set.surf = (lat, lon, h = 0) => nw(lat, lon).multiplyScalar(R + h).add(C);
  // mushroom clouds: a glowing stem, a rolling cap with a vortex ring, a fireball, a shock ring
  const mush = (lat, lon, sz = 1) => {
    const g = new THREE.Group(), nrm = nw(lat, lon); g.position.copy(set.surf(lat, lon, 0.2)); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm); g.scale.setScalar(sz);
    const colorize = (geo, h0, h1) => { const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c0 = new THREE.Color('#ffd070'), c1 = new THREE.Color('#e8641c'), c2 = new THREE.Color('#7a2a18'), c3 = new THREE.Color('#3a2420'), t = new THREE.Color(); for (let i = 0; i < pos.count; i++) { const k = clamp01((pos.getY(i) - h0) / (h1 - h0)); k < 0.4 ? t.lerpColors(c0, c1, k / 0.4) : k < 0.75 ? t.lerpColors(c1, c2, (k - 0.4) / 0.35) : t.lerpColors(c2, c3, (k - 0.75) / 0.25); col[i * 3] = t.r; col[i * 3 + 1] = t.g; col[i * 3 + 2] = t.b; } geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); return geo; };
    const bump = (geo, a) => { const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), k = 1 + a * (Math.sin(x * 2.3 + y * 1.7) * Math.sin(z * 2.1 + y * 2.9) + 0.5 * Math.sin(y * 4.1 + x * 3.3)); pos.setXYZ(i, x * k, y, z * k); } geo.computeVertexNormals(); return geo; };
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    const stem = new THREE.Mesh(bump(colorize(new THREE.LatheGeometry([[0.9, 0], [0.7, 1.4], [0.55, 3.4], [0.62, 5.4], [0.85, 7], [0.01, 7.2]].map(([x, y]) => new THREE.Vector2(x, y)), 18, 0, TAU), 0, 8.5), 0.16), mat); g.add(stem);
    const cap = new THREE.Mesh(bump(colorize(new THREE.SphereGeometry(2.8, 24, 16), -3, 3), 0.14), mat); cap.scale.set(1.2, 0.95, 1.2); cap.position.y = 8.2; g.add(cap);
    for (let i = 0; i < 22; i++) { const a = rnd() * TAU, b = (rnd() * 0.9 + 0.05) * Math.PI / 2, rr = 1.1 + rnd() * 0.9, c1 = i % 3 ? '#e8641c' : '#c0481a'; const pf = new THREE.Mesh(new THREE.SphereGeometry(rr, 10, 8), new THREE.MeshBasicMaterial({ color: C3(c1).multiplyScalar(0.55 + 0.6 * Math.cos(b)), fog: false })); pf.position.set(Math.cos(a) * Math.sin(b) * 2.8, Math.cos(b) * 2.8, Math.sin(a) * Math.sin(b) * 2.8); cap.add(pf); }
  const ring = new THREE.Mesh(colorize(new THREE.TorusGeometry(2.7, 0.8, 10, 28), -1, 1), mat); ring.rotation.x = Math.PI / 2; ring.position.y = 7.3; g.add(ring);
    const skirt = new THREE.Mesh(colorize(new THREE.ConeGeometry(2.6, 1.6, 20, 1, true), -1, 1), mat); skirt.position.y = 0.7; skirt.scale.set(1, 1, 1); g.add(skirt);
    const fire = halo(g, [0, 1.2, 0], 7, '#ff9a30', 1.7); const glow = halo(g, [0, 8.2, 0], 12, '#ff7a28', 0.9);
    const shock = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.0, 64), new THREE.MeshBasicMaterial({ color: '#ffe0b0', transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); shock.rotation.x = -Math.PI / 2; shock.position.y = 0.2; g.add(shock);
    const burn = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: '#ff6a18', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })); burn.rotation.x = -Math.PI / 2; burn.position.y = 0.12; g.add(burn);
    const L = new THREE.PointLight('#ff8a40', 0, 40, 1.4); L.position.set(0, 4, 0); g.add(L);
    g.userData = { stem, cap, ring, fire, glow, shock, burn, L, skirt }; g.userData.noAO = true; sc.add(g); return g;
  };
  set.mush = [mush(40.7, -74, 1), mush(51.5, 0, 1), mush(55.7, 37.6, 1)];
  set.grow = [0, 0, 0];
  const setGrow = (m, k) => { const u = m.userData, e = smooth(k), r = smooth(k * 1.2); m.visible = k > 0.002; u.stem.scale.set(0.3 + 0.7 * e, e, 0.3 + 0.7 * e); u.cap.scale.set(1.2 * r, 0.95 * r, 1.2 * r); u.cap.position.y = 1 + 7.2 * e; u.ring.scale.setScalar(Math.max(r, 0.01)); u.ring.position.y = 0.5 + 6.8 * e; u.skirt.scale.set(e, e, e); u.fire.scale.setScalar(1.5 + 5 * Math.sin(Math.PI * clamp01(k * 1.4)) + 2 * k); u.glow.scale.setScalar(3 + 6 * k); u.glow.position.y = 1 + 7.2 * e;
    const sw = clamp01(k * 1.5); u.shock.scale.setScalar(0.5 + 11 * sw); u.shock.material.opacity = 0.8 * (1 - sw); u.burn.scale.setScalar(1.5 + 3 * k); u.L.intensity = 14 * Math.sin(Math.PI * clamp01(k)) + 6 * k; };
  set.setGrow = setGrow;
  set.glint = glint(sc, [0, 0, 0], 6); set.glint.position.copy(set.surf(46, -12, 0.4));
  // the satellite
  const sat = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.7, 1.7), new THREE.MeshStandardMaterial({ map: goldFoil, roughness: 0.35, metalness: 0.6 })); body.castShadow = true; sat.add(body);
  for (const sd of [-1, 1]) { const pan = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 1.6), new THREE.MeshStandardMaterial({ map: solarTex, roughness: 0.3, metalness: 0.4, emissive: '#1b3a8a', emissiveIntensity: 0.25 })); pan.position.set(sd * 3.1, 0, 0); sat.add(pan); const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6), mstd('#aaa', { metalness: 0.7 })); arm.rotation.z = Math.PI / 2; arm.position.set(sd * 1.5, 0, 0); sat.add(arm); }
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 18, 10, 0, TAU, 0, Math.PI / 2.4), mstd('#e8e8ee', { metalness: 0.5, roughness: 0.3 })); dish.rotation.x = -Math.PI / 2.4; dish.position.set(0, 0.2, 1.3); sat.add(dish);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6), mstd('#ccc')); ant.position.set(0.6, 1.5, 0); sat.add(ant); set.blink = halo(sat, [0.6, 2.3, 0], 0.9, '#ff3b30', 1.6);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 16), mstd('#1a1a22', { metalness: 0.6 })); lens.rotation.x = Math.PI / 2; lens.position.set(0, -0.1, -1.0); sat.add(lens);
  sat.position.set(0, 0, 0); sc.add(sat); set.sat = sat;
  set.warn = plane(sc, 3.6, 1.1, new THREE.MeshBasicMaterial({ map: sign('FALSE POSITIVE?', 640, 200, '#2a0a0a', '#ff8a7a', 84), transparent: true }), [0, 3.6, 0]);
  set.key = new THREE.Vector3(60, 40, 60); set.tint = C3('#f0f4ff'); set.cardLight = () => null;
  set.glitch = 0; set.reset = () => { set.glitch = 0; set.sat.position.set(0, 0, 0); set.sat.rotation.set(0.25, 0.6, 0.1); set.warn.visible = false; set.mush.forEach(m => m.visible = false); set.sat.visible = true; };
  set.frame = T => { set.clouds.rotation.y = 0; set.blink.visible = ((T * 2) % 1) < 0.5; set.glint.visible = set.glint.visible !== false; set.mush.forEach((m, i) => setGrow(m, set.grow[i])); if (set.glitch > 0) { const j = set.glitch; set.sat.position.x += (Math.sin(T * 91) * 0.25) * j; set.sat.visible = ((T * 20) % 1) > 0.15 * j; set.warn.visible = ((T * 6) % 1) < 0.7; set.warn.position.set(0 + Math.sin(T * 50) * 0.08 * j, 3.2, 0.6); } };
});

// ---------------------------------------------------------------- set dressing: every wall, the floor and the ceiling carry a few things that belong there ("dense, but just enough")
const poster = (w, h, draw) => new THREE.MeshBasicMaterial({ map: canvasTex(w, h, draw), color: C3('#ffffff').multiplyScalar(0.95) });
const textBlock = (c, x, y, w, n, col = '#3a3a34') => { c.fillStyle = col; for (let i = 0; i < n; i++) c.fillRect(x, y + i * 14, w * (0.55 + rnd() * 0.45), 5); };
function dressBunker(sc) {
  const grey = mstd('#6f7a70', { roughness: 0.6, metalness: 0.3 }), dk = mstd('#2a2e2a', { roughness: 0.7 }), paper = mstd('#f2ecd8', { roughness: 1 });
  // left wall: a locker bank with door seams, vents and name cards
  const lock = canvasTex(256, 512, (c, w, h) => { c.fillStyle = '#5d6e62'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2f3a32'; c.lineWidth = 5; c.strokeRect(3, 3, w - 6, h - 6); for (let i = 0; i < 6; i++) { c.fillStyle = '#3c4a40'; c.fillRect(60, 40 + i * 12, 136, 5); } c.fillStyle = '#e8dcb0'; c.fillRect(80, 170, 96, 44); c.fillStyle = '#2a2a2a'; c.fillRect(90, 180, 76, 5); c.fillRect(90, 192, 50, 5); c.fillStyle = '#2a2a2a'; c.fillRect(196, 280, 12, 50); });
  for (let i = 0; i < 5; i++) plane(sc, 0.95, 2.3, new THREE.MeshStandardMaterial({ map: lock, roughness: 0.55, metalness: 0.3 }), [-7.93, 1.2, -4.6 + i * 0.97 + 0.0], [0, Math.PI / 2, 0]);
  // right wall: shelving with binders and boxes, a notice board
  block(sc, 0.5, 2.4, 3.6, mstd('#5a4a38', { roughness: 0.8 }), [7.7, 1.2, -3.2]); for (const y of [0.75, 1.5, 2.2]) block(sc, 0.62, 0.06, 3.7, mstd('#7a6448'), [7.66, y, -3.2]);
  [['#8a2a22', 0.9], ['#2a4a7a', 0.7], ['#d8c890', 0.5], ['#3a6a4a', 0.8]].forEach(([col, w], k) => { for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) block(sc, 0.4, 0.34 + (i % 3) * 0.04, 0.09, mstd(['#8a2a22', '#2a4a7a', '#d8c890', '#3a6a4a', '#5a5a5a'][(i + r + k) % 5], { roughness: 0.9 }), [7.64, [0.95, 1.72, 2.42][r], -4.9 + i * 0.38 + k * 0.0]); });
  plane(sc, 1.5, 1.0, poster(384, 256, (c, w, h) => { c.fillStyle = '#9a7a4a'; c.fillRect(0, 0, w, h); c.fillStyle = '#f4efe0'; for (const [x, y, a] of [[30, 28, 0.1], [160, 20, -0.05], [270, 34, 0.08], [60, 140, -0.07], [200, 130, 0.06]]) { c.save(); c.translate(x + 40, y + 40); c.rotate(a); c.fillRect(-40, -40, 80, 100); textBlock(c, -30, -30, 60, 5); c.restore(); } c.fillStyle = '#c0302a'; for (const [x, y] of [[100, 40], [250, 150], [50, 180]]) { c.beginPath(); c.arc(x, y, 8, 0, TAU); c.fill(); } }), [7.96, 2.9, -1.2], [0, -Math.PI / 2, 0]);
  // back wall: posters, a valve wheel on a pipe, wall switch boxes, a fire extinguisher
  plane(sc, 0.9, 1.3, poster(256, 370, (c, w, h) => { c.fillStyle = '#f2e6b8'; c.fillRect(0, 0, w, h); c.fillStyle = '#c0302a'; c.fillRect(0, 0, w, 70); c.fillStyle = '#fff'; c.font = '900 44px sans-serif'; c.fillText('ВНИМАНИЕ', 20, 52); c.strokeStyle = '#2a2a2a'; c.lineWidth = 5; c.beginPath(); c.arc(128, 170, 54, 0, TAU); c.moveTo(128, 120); c.lineTo(128, 170); c.lineTo(160, 190); c.stroke(); textBlock(c, 24, 260, 200, 6); }), [-3.1, 3.2, -5.96]);
  plane(sc, 1.2, 0.9, poster(320, 240, (c, w, h) => { c.fillStyle = '#d8e6f0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2a4a7a'; c.lineWidth = 4; c.strokeRect(10, 10, w - 20, h - 20); for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(30, 50 + i * 40); c.lineTo(w - 30, 50 + i * 40); c.stroke(); } c.fillStyle = '#c0302a'; c.beginPath(); c.arc(w * 0.7, 120, 26, 0, TAU); c.fill(); }), [3.4, 3.3, -5.96]);
  { const v = new THREE.Group(); v.position.set(-0.4, 0.0, -5.7); const vp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.6, 10), mstd('#9a3a2e', { metalness: 0.4, roughness: 0.5 })); vp.position.y = 2.3; v.add(vp);
    const wh = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 6, 20), mstd('#c8a040', { metalness: 0.7, roughness: 0.3 })); wh.position.set(0, 1.5, 0.15); v.add(wh); for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 4), mstd('#c8a040')); sp.position.set(0, 1.5, 0.15); sp.rotation.z = i * Math.PI / 4; v.add(sp); } sc.add(v); }
  for (let i = 0; i < 3; i++) { block(sc, 0.5, 0.65, 0.18, grey, [2.4 + i * 0.7, 2.6, -5.9]); for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 8), mstd(['#c0302a', '#d8b838', '#4a9a5a'][k], { emissive: ['#c0302a', '#d8b838', '#4a9a5a'][k], emissiveIntensity: 0.5 })); b.rotation.x = Math.PI / 2; b.position.set(2.4 + i * 0.7 - 0.13 + k * 0.13, 2.6, -5.78); sc.add(b); } }
  prop('korean_fire_extinguisher_01', sc, -6.6, -5.6, 1.4);
  // ceiling: a cable tray, a duct and two more strip lights
  block(sc, 0.5, 0.12, 11, mstd('#5a5e58', { metalness: 0.5 }), [-3.6, 5.3, -1.4]); for (let i = 0; i < 20; i++) block(sc, 0.5, 0.15, 0.03, dk, [-3.6, 5.29, -6.4 + i * 0.55]);
  block(sc, 0.9, 0.7, 10, mstd('#9aa098', { metalness: 0.35, roughness: 0.55 }), [4.8, 5.0, -1.8]); for (let i = 0; i < 6; i++) block(sc, 0.95, 0.74, 0.06, mstd('#707870'), [4.8, 5.0, -5.5 + i * 1.8]);
  for (const z of [-4.2, 1.2]) { block(sc, 0.3, 0.1, 2.6, mbas('#fff4d8', 1.3), [-1.6, 5.34, z]); }
  // floor: cables snaking to the desk, a drain grate, a bucket and strewn paper
  { const cv = new THREE.CatmullRomCurve3([new THREE.Vector3(-6, 0.04, -5), new THREE.Vector3(-4, 0.04, -3.4), new THREE.Vector3(-2.4, 0.04, -3.1), new THREE.Vector3(-0.8, 0.04, -2.4)]); sc.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 30, 0.05, 6), dk));
    const cv2 = new THREE.CatmullRomCurve3([new THREE.Vector3(5.5, 0.04, -5), new THREE.Vector3(3.8, 0.04, -3.6), new THREE.Vector3(1.6, 0.04, -2.9)]); sc.add(new THREE.Mesh(new THREE.TubeGeometry(cv2, 24, 0.045, 6), mstd('#8a2a22'))); }
  plane(sc, 1.0, 1.0, poster(256, 256, (c, w, h) => { c.fillStyle = '#3a3e3a'; c.fillRect(0, 0, w, h); c.fillStyle = '#16181a'; for (let i = 0; i < 8; i++) c.fillRect(14, 14 + i * 29, w - 28, 14); }), [-5, 0.02, 1.4], [-Math.PI / 2, 0, 0]);
  { const bk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 0.45, 14), mstd('#9a9aa0', { metalness: 0.6, roughness: 0.4 })); bk.position.set(6.2, 0.23, 1.4); sc.add(bk); const mp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), mstd('#b8905a')); mp.position.set(6.45, 0.7, 1.3); mp.rotation.z = -0.25; sc.add(mp);
    for (let i = 0; i < 6; i++) { const p = block(sc, 0.35, 0.006, 0.26, paper, [-3.8 + rnd() * 7, 0.012 + i * 0.001, -1 + rnd() * 3]); p.rotation.y = rnd() * 3; } }
  plane(sc, 3.4, 2.2, poster(512, 330, (c, w, h) => { c.fillStyle = '#7a2a24'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d8b858'; c.lineWidth = 8; c.strokeRect(14, 14, w - 28, h - 28); c.lineWidth = 3; c.strokeRect(32, 32, w - 64, h - 64); }), [4.4, 0.016, 0.2], [-Math.PI / 2, 0, 0]);
  for (const [x, z, r] of [[-3.2, 2.2, 0], [-2.55, 2.55, 0.3], [-3.5, 2.9, 0.1]]) { const bl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 16), mstd(['#4a6a3a', '#8a3a2a', '#4a6a3a'][Math.round(r * 5) % 3], { metalness: 0.5, roughness: 0.5 })); bl.position.set(x, 0.45, z); sc.add(bl); for (const y of [0.2, 0.7]) { const rb = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.015, 4, 20), mstd('#2a2a2a')); rb.rotation.x = Math.PI / 2; rb.position.set(x, y, z); sc.add(rb); } }
  for (const [x, y, z, w, h, d, r] of [[0.6, 0.25, 2.6, 0.9, 0.5, 0.7, 0.2], [0.55, 0.72, 2.55, 0.7, 0.44, 0.6, -0.15], [6.6, 0.3, -0.6, 0.9, 0.6, 0.7, 0.1]]) { const bx = block(sc, w, h, d, mstd('#b8935a', { roughness: 0.9 }), [x, y, z]); bx.rotation.y = r; block(sc, w * 0.98, 0.04, 0.12, mstd('#8a6a3a'), [x, y + h / 2 + 0.002, z]).rotation.y = r; }
  // a second work table with a radio and a typewriter, against the left wall
  block(sc, 1.2, 0.08, 2.4, mstd('#6a5238'), [-7.0, 1.05, 0.4]); for (const [x, z] of [[-7.5, -0.7], [-7.5, 1.5], [-6.5, -0.7], [-6.5, 1.5]]) block(sc, 0.08, 1.05, 0.08, mstd('#3a3a3a'), [x, 0.52, z]);
  block(sc, 0.6, 0.3, 0.4, mstd('#2a3a2a'), [-7.0, 1.24, 0.0]); plane(sc, 0.4, 0.14, poster(128, 48, (c, w, h) => { c.fillStyle = '#d8c890'; c.fillRect(0, 0, w, h); c.fillStyle = '#c0302a'; c.fillRect(w * 0.4, 0, 4, h); }), [-6.7, 1.28, 0.0], [0, 0, 0]);
  block(sc, 0.42, 0.14, 0.34, mstd('#303438'), [-7.0, 1.16, 0.8]); block(sc, 0.3, 0.05, 0.1, mstd('#d8d8d0'), [-7.0, 1.26, 0.8]);
}
function dressWarroom(sc) {
  const wood = mstd('#4a2e1e', { roughness: 0.6 }), brass = mstd('#d8b44a', { metalness: 0.8, roughness: 0.3 }), blk = mstd('#1c1c20', { roughness: 0.5 }), paper = mstd('#f2ecd8', { roughness: 1 });
  // the table: phones, papers, carafes, nameplates, a pair of microphones
  const top = 1.2;
  for (const [x, z, c] of [[-3.4, -4.6, '#1c1c20'], [-0.6, -4.7, '#e8e0cc'], [0.3, -2.6, '#1c1c20']]) { block(sc, 0.5, 0.12, 0.4, mstd(c, { roughness: 0.4 }), [x, top + 0.06, z]); const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.34, 4, 8), mstd(c)); h.rotation.z = Math.PI / 2; h.position.set(x, top + 0.17, z); sc.add(h); }
  for (let i = 0; i < 9; i++) { const p = block(sc, 0.34, 0.008, 0.25, paper, [-4 + rnd() * 4.4, top + 0.006 + (i % 3) * 0.008, -4.8 + rnd() * 2.4]); p.rotation.y = rnd() * 3; }
  for (const x of [-3.9, -2.8, -1.2]) { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.28, 12), new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.45, roughness: 0.1 })); g.position.set(x, top + 0.14, -2.4); sc.add(g); }
  for (const [x, z] of [[-3.0, -3.2], [-1.6, -3.0], [0.2, -4.3]]) { block(sc, 0.3, 0.09, 0.1, brass, [x, top + 0.05, z]); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 6), blk); st.position.set(x + 0.3, top + 0.2, z - 0.05); sc.add(st); const mc = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), blk); mc.position.set(x + 0.3, top + 0.42, z - 0.05); sc.add(mc); }
  // side walls: map boards, framed portraits, brass sconces, radiators, a globe on a stand
  for (const sx of [-1, 1]) { const wx = sx * 8.92;
    plane(sc, 2.2, 1.5, poster(512, 340, (c, w, h) => { c.fillStyle = '#d8c89a'; c.fillRect(0, 0, w, h); c.fillStyle = '#9aa88a'; for (const [x, y, r] of [[120, 120, 70], [300, 160, 90], [420, 90, 50], [190, 250, 50]]) { c.beginPath(); c.ellipse(x, y, r * 1.3, r, 0.4, 0, TAU); c.fill(); } c.strokeStyle = '#a82a22'; c.lineWidth = 5; c.beginPath(); c.moveTo(60, 280); c.quadraticCurveTo(240, 40, 460, 220); c.stroke(); c.fillStyle = '#a82a22'; for (const [x, y] of [[60, 280], [460, 220]]) { c.beginPath(); c.arc(x, y, 9, 0, TAU); c.fill(); } }), [wx, 2.9, -7.6], [0, -sx * Math.PI / 2, 0]);
    block(sc, 2.4, 1.7, 0.08, wood, [wx + sx * 0.0, 2.9, -7.55 + 0.0]).visible = false;
    for (const z of [-1.4, -5.6]) { const sg = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 10, 1, true), new THREE.MeshStandardMaterial({ color: '#f4e6c0', emissive: '#ffd890', emissiveIntensity: 1.3, side: THREE.DoubleSide })); sg.position.set(wx - sx * 0.2, 3.5, z); sg.rotation.x = Math.PI; sc.add(sg); block(sc, 0.08, 0.28, 0.08, brass, [wx - sx * 0.1, 3.3, z]); halo(sc, [wx - sx * 0.2, 3.5, z], 1.6, '#ffd890', 0.7); }
    for (const z of [-1.4, -6.4]) { const rd = block(sc, 0.18, 0.9, 1.6, mstd('#cfc8b4', { roughness: 0.6 }), [wx - sx * 0.12, 0.55, z]); for (let i = 0; i < 9; i++) block(sc, 0.2, 0.86, 0.025, mstd('#a8a290'), [wx - sx * 0.12, 0.55, z - 0.7 + i * 0.175]); } }
  { const gl = new THREE.Group(); gl.position.set(7.0, 0, -0.2); const gs = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshStandardMaterial({ map: canvasTex(512, 256, (c, w, h) => { c.fillStyle = '#3a6aa8'; c.fillRect(0, 0, w, h); c.fillStyle = '#7aa05a'; for (const [x, y, r] of [[120, 100, 60], [300, 90, 80], [420, 150, 40], [200, 190, 36]]) { c.beginPath(); c.ellipse(x, y, r * 1.3, r, 0.3, 0, TAU); c.fill(); } }), roughness: 0.5 })); gs.position.y = 1.55; gs.rotation.z = 0.4; gl.add(gs);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.025, 6, 28), brass); ring.position.y = 1.55; ring.rotation.y = Math.PI / 2; gl.add(ring); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8), brass); st.position.y = 0.6; gl.add(st); const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.12, 14), brass); bs.position.y = 0.06; gl.add(bs); sc.add(gl); }
  // back wall: three time-zone clocks, flag poles in the corners, a sideboard with a samovar
  ['МОСКВА', 'ВАШИНГТОН', 'ЛОНДОН'].forEach((nm, i) => { plane(sc, 0.8, 0.8, poster(256, 256, (c, w, h) => { c.fillStyle = '#f4f0e4'; c.beginPath(); c.arc(128, 128, 120, 0, TAU); c.fill(); c.strokeStyle = '#1a1a1a'; c.lineWidth = 9; c.stroke(); for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; c.fillRect(128 + Math.sin(a) * 100 - 3, 128 - Math.cos(a) * 100 - 3, 6, 6); } c.lineWidth = 8; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + Math.sin(i * 2.1) * 56, 128 - Math.cos(i * 2.1) * 56); c.moveTo(128, 128); c.lineTo(128 + Math.sin(i + 1) * 80, 128 - Math.cos(i + 1) * 80); c.stroke(); }), [-2.2 + i * 2.2, 5.15, -7.94]); plane(sc, 0.9, 0.22, sign(nm, 256, 64, '#1a2a4a', '#e8d8a0', 30), [-2.2 + i * 2.2, 4.55, -7.94]); });
  for (const sx of [-1, 1]) { const x = sx * 7.6; const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 5.4, 6), brass); pole.position.set(x, 2.7, -7.5); sc.add(pole); const fg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0, 8, 4), new THREE.MeshStandardMaterial({ color: '#b01818', roughness: 0.8, side: THREE.DoubleSide })); fg.position.set(x - sx * 0.85, 4.8, -7.5); sc.add(fg); const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.1, 10), brass); bs.position.set(x, 0.05, -7.5); sc.add(bs); }
  block(sc, 3.4, 0.9, 0.7, wood, [4.6, 0.45, -7.5]); block(sc, 3.5, 0.06, 0.78, mstd('#6a4430'), [4.6, 0.93, -7.5]);
  { const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 14), brass); sm.position.set(5.2, 1.22, -7.5); sc.add(sm); const sl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), brass); sl.position.set(5.2, 1.55, -7.5); sc.add(sl);
    for (let i = 0; i < 3; i++) { const cp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.1, 10), mstd('#f4f0e6')); cp.position.set(4.0 + i * 0.3, 1.02, -7.45); sc.add(cp); } }
  // ceiling: a coffered grid and crown moulding
  for (let i = -3; i <= 3; i++) block(sc, 0.12, 0.14, 14, mstd('#c8b890', { roughness: 0.8 }), [i * 2.6, 6.1, -3]); for (let j = 0; j < 6; j++) block(sc, 18, 0.14, 0.12, mstd('#c8b890', { roughness: 0.8 }), [0, 6.1, -9 + j * 2.4]);
  block(sc, 18, 0.2, 0.2, brass, [0, 6.1, -7.9]);
  // a long runner on the carpet and potted palms by the doors
  for (const x of [-8, 8]) { const pt = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.55, 12), mstd('#8a5a3a')); pt.position.set(x, 0.28, 0.6); sc.add(pt); for (let k = 0; k < 7; k++) { const lf = new THREE.Mesh(new THREE.ConeGeometry(0.1, 1.2, 4), mstd('#3a7a3a', { roughness: 0.8 })); const a = k / 7 * TAU; lf.position.set(x + Math.cos(a) * 0.3, 1.1, 0.6 + Math.sin(a) * 0.3); lf.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6); sc.add(lf); } }
}
dressBunker(SETS.bunker.scene); dressWarroom(SETS.warroom.scene);
// one material rule for every set: gentle relief, no mirror-chrome, no dead-matte plastic, so scanned props and plain primitives read as one family
for (const n of ['bunker', 'warroom', 'breakfast', 'moscow']) SETS[n].scene.traverse(ob => { if (!ob.isMesh) return; for (const mt of [].concat(ob.material)) { if (!mt.isMeshStandardMaterial) continue;
  if (mt.normalMap) mt.normalScale.multiplyScalar(0.6); if (!mt.roughnessMap) mt.roughness = Math.min(0.9, Math.max(0.45, mt.roughness)); if (!mt.metalnessMap) mt.metalness = Math.min(0.45, mt.metalness); else mt.metalness = Math.min(mt.metalness, 0.7); mt.envMapIntensity = 1; } });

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
  camera.updateMatrixWorld();
  camera.getWorldDirection(_h); const camYaw = Math.atan2(-_h.x, -_h.z);
  for (const g of live) g.userData.cl = set.cardLight?.(T) ?? null;
  for (const g of live) if (set.key) {   // shading on each card follows the set's key light, as seen from this camera
    g.userData.head.getWorldPosition(_wp); _k.copy(set.key).sub(_wp).transformDirection(camera.matrixWorldInverse);
    const l = Math.hypot(_k.x, _k.y) || 1; g.userData.light = [_k.x / l, Math.max(0.2, _k.y / l)];
  }
  for (const g of live) {   // cards turn to the lens around their vertical axis, then are drawn for this frame
    if (!g.visible) continue;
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
const AUDIO_LEN = 56.84;
const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
// the five American missiles: from the left edge of the sky, arcing toward the Kremlin; k 0..1
function flyMissiles(s, k, from = [-34, 30, -26], to = [-2, 9, -22]) {
  s.missiles.forEach((m, i) => { const q = clamp01(k * 1.2 - i * 0.045), a = [from[0], from[1] + i * 3.2, from[2] - i * 4], b = [to[0] + (i - 2) * 3.2, to[1], to[2]];
    m.visible = q > 0 && q < 1.01; const x = lerp(a[0], b[0], q), y = lerp(a[1], b[1], q) - Math.sin(q * Math.PI) * -6 - 4 * q * q, z = lerp(a[2], b[2], q);
    m.position.set(x, y, z); _d.set(b[0] - a[0], (b[1] - a[1]) - 4 * q * 2 + 6 * Math.cos(q * Math.PI) * 1.2, b[2] - a[2]).normalize(); m.quaternion.setFromUnitVectors(_up, _d); m.scale.setScalar(1.5); });
}
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const CUP = [null, 'cup'];
const siren = T => smooth((T - 6.64) / 0.25);   // the alarm comes on with the word "sirens"
const SP = (la, lo, h) => { const v = SETS.space.surf(la, lo, h); return [v.x, v.y, v.z]; };
// Petrov now stands full-length beside the console, so his legs and the room read; cameras orbit him: OK(t, yaw, dist, camHeight, fov, lookY)
const PET = [2.4, 0, -2.3];
const OK = (t, yaw, d, h = 2.1, fov = 44, ly = 1.75) => [t, [PET[0] + Math.sin(yaw) * d * 1.1, h, PET[2] + Math.cos(yaw) * d * 1.1], [PET[0] - Math.sin(yaw) * 0.25, ly, PET[2]], fov];
const SHOTS = [
  // 0 Russian officer Stanislav Petrov is nursing a cup of lukewarm coffee
  { at: 0.0, set: 'bunker', keys: [OK(0, 0.5, 9.4, 2.6, 46), OK(4.3, 0.18, 7.4, 2.1, 42)],
    update(s, p, t, T) { const k = s.petrov; k.position.set(...PET); s.cup.visible = false; act(k, t, [[0, P('idle', { dir: -0.2, face: 'lidded', hold: CUP, arms: [null, { a: 0.55, e: 2.0 }] })], [2.2, P('idle', { dir: -0.15, face: 'smug', hold: CUP, arms: [null, { a: 0.75, e: 2.6 }], tilt: 0.04 }), 'inout'], [3.0, P('idle', { dir: -0.2, face: 'lidded', hold: CUP, arms: [null, { a: 0.5, e: 2.0 }] }), 'inout']]); } },
  // 1 inside a secret nuclear bunker when sirens scream and
  { at: 4.3, cut: true, set: 'bunker', keys: [OK(0, 0.18, 7.4, 2.1, 42), OK(2.34, 0.05, 6.8, 2.0, 40), OK(3.6, -0.18, 6.2, 1.95, 38)],
    update(s, p, t, T) { const k = s.petrov; s.cup.visible = false; const a = siren(T); s.alarm = a; if (a > 0.1) { s.screenState = 'alarm'; }
      k.position.set(...PET); act(k, t, [[0, P('idle', { dir: -0.3, face: 'lidded', hold: CUP, arms: [null, { a: 0.55, e: 2.0 }] })], [2.34, P('idle', { dir: -0.2, face: 'lidded', hold: CUP, arms: [null, { a: 0.55, e: 2.0 }] })], [2.9, P('shock', { dir: 0, hold: CUP, arms: [null, { a: 0.9, e: 1.2 }], squash: -0.03 }), 'back']]); } },
  // 2 his screen flashes blood red. LAUNCH!
  { at: 7.9, set: 'bunker', keys: [OK(0, 0.3, 6.9, 2.3, 44, 2.0), OK(3.65, -0.02, 6.0, 2.2, 42, 2.0)], shake: p => 0.012,
    update(s, p, t, T) { s.alarm = 1; s.screenState = 'alarm'; s.cup.visible = false; const k = s.petrov; k.position.set(...PET); talk(k.userData, T, []); act(k, t, [[0, P('handsUp', { dir: 0.1, face: 'shock', arms: [{ a: 1.6, e: 0.5 }, { a: 1.7, e: 0.5 }] })], [1.4, P('handsUp', { dir: 0.05, face: 'shock', arms: [{ a: 2.0, e: 0.4 }, { a: 2.0, e: 0.4 }], squash: -0.05 }), 'back']]); } },
  // 3 Five American missiles are streaking straight toward
  { at: 11.55, set: 'moscow', keys: [[0, [-8, 4.5, 24], [-14, 17, -22], 62], [2.65, [-4, 5.5, 22], [-10, 15, -22], 60]],
    update(s, p, t, T) { s.silo.visible = false; flyMissiles(s, smooth(p) * 0.82); s.glowRed.intensity = 0; } },
  // 4 Moscow.
  { at: 14.2, set: 'moscow', keys: [[0, [-4, 6, 20], [-2, 10, -21], 50], [1.2, [-2, 7, 18], [-2, 10, -21], 46]],
    update(s, p, t, T) { s.silo.visible = false; flyMissiles(s, 0.82 + smooth(p) * 0.2); s.glowRed.intensity = 60 * smooth(p - 0.4); } },
  // 5 Soviet protocol leaves zero room for common sense.
  { at: 15.4, set: 'warroom', keys: [[0, [-6.5, 3.2, 3.2], [0, 2.4, -4.6], 52], [3.2, [-1.8, 2.8, 1.8], [0.6, 2.3, -4.6], 48]],
    update(s, p, t, T) { s.press = 0; act(s.general, t, [[0, P('idle', { dir: -0.2, face: 'angry', arms: [{ a: 0.7, e: 1.4 }, { a: 1.2, e: 0.5 }] })], [1.6, P('point', { dir: -0.3, face: 'angry' }), 'back']]); act(s.o1, t, [[0, P('idle', { dir: 0.3, face: 'worried' })]]); act(s.o2, t, [[0, P('idle', { dir: 0.4, face: 'neutral', arms: [{ a: 0.4, e: 3.4 }, null] })]]); act(s.o3, t, [[0, P('idle', { dir: -0.4, face: 'determined' })]]); } },
  // 6 Pick up the red phone, report the attack,
  { at: 18.6, set: 'bunker', keys: [OK(0, 0.45, 8.2, 2.4, 46), OK(1.2, 0.2, 7.2, 2.2, 44), OK(2.3, -0.05, 6.6, 2.1, 42)],
    update(s, p, t, T) { s.alarm = 1; s.screenState = 'alarm'; s.cup.visible = false; const k = s.petrov; k.position.set(...PET); s.handset.visible = t < 0.9; act(k, t, [[0, P('idle', { dir: 0.15, face: 'worried', arms: [{ a: 0.3, e: 0.4 }, { a: 0.4, e: 0.3 }] })], [0.8, P('idle', { dir: 0.1, face: 'worried', hold: [null, 'phone'], arms: [null, { a: 0.9, e: 1.0 }] }), 'out'], [1.4, P('think', { dir: -0.15, face: 'worried', hold: [null, 'phone'], arms: [null, { a: 0.7, e: 3.3 }] }), 'back']]); talk(k.userData, T, [[19.9, 20.9]]); } },
  // 7 and unleash total retaliation before impact.
  { at: 20.9, set: 'moscow', keys: [[0, [19, 3.0, 28], [8, 7, 8], 50], [3.0, [16, 3.5, 24], [8, 11, 8], 48]],
    update(s, p, t, T) { s.missiles.forEach(m => m.visible = false); s.silo.visible = true; const o = smooth(t / 0.7), rise = smooth((t - 0.9) / 2.0); s.hatchL.position.x = 6.3 - 3.2 * o; s.hatchR.position.x = 9.7 + 3.2 * o; s.silo.position.set(8, 0.5 + rise * 22, 8); s.silo.userData.noAO = true; s.silo.rotation.set(0, 0, 0); s.glowRed.intensity = 30 * o; } },
  // 8 Petrov defies his orders,
  { at: 23.95, set: 'bunker', keys: [OK(0, -0.45, 6.8, 2.2, 44, 2.0), OK(2.15, -0.12, 5.8, 2.1, 42, 2.0)],
    update(s, p, t, T) { s.alarm = 1; s.screenState = 'alarm'; s.cup.visible = false; const k = s.petrov; k.position.set(...PET); act(k, t, [[0, P('idle', { dir: 0, face: 'worried', hold: [null, 'phone'], arms: [null, { a: 0.7, e: 3.3 }] })], [0.7, P('fists', { dir: -0.2, face: 'grit', squash: 0.04 }), 'out'], [1.1, P('fists', { dir: -0.1, face: 'determined', lean: 0.08 }), 'back']]); } },
  // 9 hanging up to call it a false alarm and
  { at: 26.1, set: 'bunker', keys: [OK(0, 0.35, 7.2, 2.2, 44), OK(1.9, -0.05, 6.3, 2.1, 42)],
    update(s, p, t, T) { const f = T > 27.2; s.alarm = f ? 0 : 1; s.screenState = f ? 'false' : 'alarm'; s.cup.visible = false; s.handset.visible = false; const k = s.petrov; k.position.set(...PET); act(k, t, [[0, P('think', { dir: -0.2, face: 'determined', hold: [null, 'phone'], arms: [null, { a: 0.7, e: 3.3 }] })], [0.5, P('idle', { dir: 0, face: 'determined', arms: [null, { a: 0.5, e: 0.8 }] }), 'back'], [1.2, P('shrug', { dir: 0.1, face: 'smug' })]]); } },
  // 10 gambling every life on Earth that
  { at: 28.0, set: 'space', keys: [[0, [3, 8, 40], [0, -14, -45], 46], [1.9, [1.5, 6, 32], [0, -16, -45], 46]],
    update(s, p, t, T) { s.sat.visible = false; s.warn.visible = false; s.glint.visible = false; s.grow = [0, 0, 0]; } },
  // 11 nobody starts World War 3 with just five warheads.
  { at: 29.9, set: 'bunker', keys: [OK(0, 0.38, 7.6, 2.2, 44), OK(2.2, 0.0, 7.2, 2.1, 43), OK(4.35, -0.36, 6.9, 2.0, 42)],
    update(s, p, t, T) { s.alarm = 0; s.screenState = 'five'; s.screenK = clamp01(t / 3.5); s.cup.visible = false; const k = s.petrov; k.position.set(...PET); act(k, t, [[0, P('idle', { dir: 0, face: 'worried', arms: [{ a: 0.45, e: 1.1 }, { a: 0.45, e: 1.1 }] })], [2.2, P('idle', { dir: 0, face: 'smug', arms: [{ a: 0.5, e: 1.3 }, { a: 0.5, e: 1.3 }] }), 'inout'], [4.0, P('shrug', { dir: 0.1, face: 'smug' })]]); } },
  // 12 Now imagine if Petrov had been a good little soldier and
  { at: 34.25, set: 'bunker', keys: [OK(0, -0.42, 8.8, 2.4, 44), OK(3.4, -0.02, 7.4, 2.1, 40)],
    update(s, p, t, T) { s.alarm = 0; s.screenState = 'idle'; s.cup.visible = true; const k = s.petrov; k.position.set(...PET); act(k, t, [[0, P('idle', { dir: -0.2, face: 'smug' })], [1.4, P('present', { dir: -0.1, face: 'smile', arms: [{ a: 0.9, e: 0.2 }, { a: 0.3, e: 0.3 }] }), 'out']]); k.userData.pose.hatOff = 0; } },
  // 13 obeyed the manual. He confirms the strike,
  { at: 37.7, cut: true, set: 'bunker', keys: [OK(0, -0.4, 8.8, 2.4, 44), OK(3.2, 0.42, 6.4, 2.0, 38)],
    update(s, p, t, T) { s.alarm = 1; s.screenState = 'map'; s.screenK = clamp01(t / 3); s.cup.visible = false; s.handset.visible = false; const k = s.petrov; k.position.set(...PET); act(k, t, [[0, P('idle', { dir: 0.1, face: 'neutral', hold: [null, 'manual'], arms: [null, { a: 0.5, e: 1.6 }] })], [1.2, P('think', { dir: -0.15, face: 'grit', hold: [null, 'phone'], arms: [null, { a: 0.7, e: 3.3 }] }), 'out'], [2.4, P('think', { dir: -0.2, face: 'determined', hold: [null, 'phone'], arms: [null, { a: 0.75, e: 3.3 }] })]]); } },
  // 14 the Kremlin launches thousands of nukes and within 30 minutes,
  { at: 40.9, set: 'warroom', keys: [[0, [4.6, 3.4, 1.6], [1.6, 1.6, -3.8], 46], [2.0, [3.8, 3.0, 0.8], [1.6, 1.6, -3.8], 42], [3.7, [-4, 3.2, 2.8], [0, 2.4, -4.6], 52]],
    update(s, p, t, T) { const G = s.general, ph = t < 1.0 ? 0 : t < 1.5 ? 0.4 * smooth((t - 1.0) / 0.5) : t < 2.0 ? 0.4 : t < 2.25 ? 0.4 + 0.2 * smooth((t - 2.0) / 0.25) : 0.6 + 0.4 * smooth((t - 2.25) / 0.8); s.press = ph;
      G.position.set(2.5 + 0.8 * (1 - smooth(t / 0.9)), 0, -2.85);   // walks up on the floor to the free-standing console; nothing is in his way
      const hz = [1.6, 1.88, -3.6], hb = [1.6, 1.62 - 0.1 * smooth((t - 2.0) / 0.15) * (t < 2.3 ? 1 : 1 - smooth((t - 2.3) / 0.3)), -3.6];
      act(G, t, [[0, P('idle', { dir: -0.4, face: 'angry', lean: -0.03 })], [1.0, P('point', { dir: -0.5, face: 'determined', lean: -0.06 }), 'out'], [2.2, P('point', { dir: -0.5, face: 'angry', lean: -0.09 }), 'out'], [2.8, P('idle', { dir: -0.2, face: 'angry', lean: -0.03 }), 'back']]);
      reachTo(G, 0, t < 1.2 ? hz : hb, smooth((t - 0.35) / 0.55) * (1 - smooth((t - 2.5) / 0.5)));
      act(s.o1, t, [[0, P('idle', { dir: 0.3, face: 'shock' })]]); act(s.o2, t, [[0, P('handsUp', { dir: 0.3, face: 'shock' })]]); act(s.o3, t, [[0, P('idle', { dir: -0.3, face: 'worried' })]]); } },
  // 15 New York, London and Moscow turn into radioactive glass.
  { at: 44.6, set: 'space', keys: [[0, SP(21, -78, 16), SP(39, -74, 4), 50], [1.3, SP(22, -70, 15), SP(39, -72, 4), 50], [2.0, SP(33, -9, 16), SP(50, 0, 4), 50], [2.8, SP(33, 8, 15), SP(50, 3, 4), 50], [3.3, SP(36, 30, 16), SP(54, 37, 4), 50], [4.15, SP(38, 40, 15), SP(54, 39, 4), 50]],
    update(s, p, t, T) { s.sat.visible = false; s.warn.visible = false; s.glint.visible = false; s.grow = [smooth((t - 0.15) / 1.7), smooth((t - 1.6) / 1.7), smooth((t - 3.0) / 1.2)]; } },
  // 16 Billions vanish before breakfast,
  { at: 48.75, set: 'breakfast', keys: [[0, [4.2, 3.6, 3.4], [0.6, 1.3, -3.4], 46], [2.45, [2.2, 3.0, 1.6], [0.6, 1.3, -3.4], 42]],
    update(s, p, t, T) { } },
  // 17 all because sunlight bounced off high clouds at the exact
  { at: 51.2, set: 'space', keys: [[0, [-12, 2, 20], [8, -9, -34], 48], [2.7, [-4, 0, 18], [6, -8, -34], 42]],
    update(s, p, t, T) { s.grow = [0, 0, 0]; s.sat.visible = false; s.warn.visible = false; s.glint.visible = true; s.glint.scale.setScalar(6 + 5 * smooth(p)); s.glint.userData.size = 6 + 5 * smooth(p); } },
  // 18 angle to fool a glitchy satellite.
  { at: 53.9, cut: true, set: 'space', keys: [[0, [-4, 6, 22], [0, 2, 0], 44], [2.94, [-2, 4, 14], [0, 2, 0], 38]],
    update(s, p, t, T) { s.grow = [0, 0, 0]; const tf = Math.min(t, 2.39); s.glitch = smooth(tf / 2.94 * 2); s.sat.position.set(0, 0, 0); s.sat.rotation.set(0.25, 0.6 + tf * 0.15, 0.1); s.glint.visible = false; } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
// ---- structure tuned against the reference measures
// 1) three long takes (0-7.9 s, 34.25-40.9 s, 51.2-56.84 s): the shot after the join starts where the camera of the one before stopped, with no dissolve
SHOTS.forEach((s, i) => { if (s.cut && s.keys && SHOTS[i - 1]?.keys) s.keys[0] = [0, ...SHOTS[i - 1].keys.at(-1).slice(1)]; });
// 2) pull-backs: not every shot may push in (the references push in on about seven shots in ten)
SHOTS.forEach(s => { if (s.keys && [11.55, 15.4, 28.0, 40.9, 48.75].includes(s.at)) { const K = s.keys, r = K.map(k => k.slice(1)).reverse(); s.keys = K.map((k, j) => [k[0], ...r[j]]); } });
// 3) the opening already moves fast on frame 0
SHOTS[0].fast = true;
const DURATION = AUDIO_LEN;

const WORDS = [
  ["Russian", 0.00, 0.40],
  ["officer", 0.40, 0.88],
  ["Stanislav", 0.88, 1.58],
  ["Petrov", 1.58, 2.02],
  ["is", 2.02, 2.40],
  ["nursing", 2.40, 2.66],
  ["a", 2.66, 2.90],
  ["cup", 2.90, 3.08],
  ["of", 3.08, 3.30],
  ["lukewarm", 3.30, 3.80],
  ["coffee", 3.80, 4.28],
  ["inside", 4.28, 4.66],
  ["a", 4.66, 4.86],
  ["secret", 4.86, 5.20],
  ["nuclear", 5.20, 5.62],
  ["bunker", 5.62, 6.10],
  ["when", 6.10, 6.64],
  ["sirens", 6.64, 7.12],
  ["scream", 7.12, 7.66],
  ["and", 7.66, 8.06],
  ["his", 8.06, 8.18],
  ["screen", 8.18, 8.58],
  ["flashes", 8.58, 9.04],
  ["blood", 9.04, 9.46],
  ["red.", 9.46, 9.88],
  ["LAUNCH!", 10.38, 10.74],
  ["Five", 11.58, 11.92],
  ["American", 11.92, 12.46],
  ["missiles", 12.46, 12.78],
  ["are", 12.78, 13.02],
  ["streaking", 13.02, 13.44],
  ["straight", 13.44, 13.90],
  ["toward", 13.90, 14.26],
  ["Moscow.", 14.26, 14.66],
  ["Soviet", 15.42, 15.68],
  ["protocol", 15.68, 16.18],
  ["leaves", 16.18, 16.46],
  ["zero", 16.46, 16.90],
  ["room", 16.90, 17.24],
  ["for", 17.24, 17.42],
  ["common", 17.42, 17.70],
  ["sense.", 17.70, 18.10],
  ["Pick", 18.64, 18.76],
  ["up", 18.76, 18.88],
  ["the", 18.88, 19.02],
  ["red", 19.02, 19.14],
  ["phone,", 19.14, 19.50],
  ["report", 19.74, 19.98],
  ["the", 19.98, 20.22],
  ["attack,", 20.22, 20.52],
  ["and", 20.86, 20.98],
  ["unleash", 20.98, 21.30],
  ["total", 21.30, 21.76],
  ["retaliation", 21.76, 22.58],
  ["before", 22.58, 22.92],
  ["impact.", 22.92, 23.42],
  ["Petrov", 23.98, 24.44],
  ["defies", 24.44, 25.02],
  ["his", 25.02, 25.32],
  ["orders,", 25.32, 25.64],
  ["hanging", 26.16, 26.36],
  ["up", 26.36, 26.58],
  ["to", 26.58, 26.72],
  ["call", 26.72, 26.94],
  ["it", 26.94, 27.06],
  ["a", 27.06, 27.14],
  ["false", 27.14, 27.36],
  ["alarm", 27.36, 27.72],
  ["and", 27.72, 28.08],
  ["gambling", 28.08, 28.44],
  ["every", 28.44, 28.94],
  ["life", 28.94, 29.32],
  ["on", 29.32, 29.42],
  ["Earth", 29.42, 29.72],
  ["that", 29.72, 29.94],
  ["nobody", 29.94, 30.40],
  ["starts", 30.40, 30.76],
  ["World", 30.76, 31.10],
  ["War", 31.10, 31.26],
  ["3", 31.26, 31.60],
  ["with", 31.60, 31.88],
  ["just", 31.88, 32.06],
  ["five", 32.06, 32.56],
  ["warheads.", 32.56, 33.08],
  ["Now", 34.28, 34.98],
  ["imagine", 34.98, 35.40],
  ["if", 35.40, 35.62],
  ["Petrov", 35.62, 36.02],
  ["had", 36.02, 36.20],
  ["been", 36.20, 36.32],
  ["a", 36.32, 36.46],
  ["good", 36.46, 36.72],
  ["little", 36.72, 37.00],
  ["soldier", 37.00, 37.38],
  ["and", 37.38, 37.72],
  ["obeyed", 37.72, 38.22],
  ["the", 38.22, 38.28],
  ["manual.", 38.28, 38.68],
  ["He", 39.38, 39.52],
  ["confirms", 39.52, 39.94],
  ["the", 39.94, 40.14],
  ["strike,", 40.14, 40.46],
  ["the", 40.86, 40.92],
  ["Kremlin", 40.92, 41.22],
  ["launches", 41.22, 41.60],
  ["thousands", 41.60, 42.16],
  ["of", 42.16, 42.42],
  ["nukes", 42.42, 42.82],
  ["and", 42.82, 43.16],
  ["within", 43.16, 43.36],
  ["30", 43.36, 43.80],
  ["minutes,", 43.80, 44.16],
  ["New", 44.56, 44.74],
  ["York,", 44.74, 45.04],
  ["London", 45.44, 45.58],
  ["and", 45.58, 45.96],
  ["Moscow", 45.96, 46.36],
  ["turn", 46.36, 46.72],
  ["into", 46.72, 46.92],
  ["radioactive", 46.92, 47.50],
  ["glass.", 47.50, 48.12],
  ["Billions", 48.76, 49.36],
  ["vanish", 49.36, 49.74],
  ["before", 49.74, 50.14],
  ["breakfast,", 50.14, 50.60],
  ["all", 51.16, 51.32],
  ["because", 51.32, 51.58],
  ["sunlight", 51.58, 52.10],
  ["bounced", 52.10, 52.50],
  ["off", 52.50, 52.78],
  ["high", 52.78, 53.02],
  ["clouds", 53.02, 53.44],
  ["at", 53.44, 53.64],
  ["the", 53.64, 53.78],
  ["exact", 53.78, 54.16],
  ["angle", 54.16, 54.72],
  ["to", 54.72, 54.90],
  ["fool", 54.90, 55.24],
  ["a", 55.24, 55.44],
  ["glitchy", 55.44, 55.88],
  ["satellite.", 55.88, 56.32],
];
const CAPTIONS = WORDS.map(([word, a, b], i) => ({ word, t0: a, t1: Math.min(WORDS[i + 1]?.[1] ?? b + 0.4, b + 0.5) }));

function shotAt(T) { let i = SHOTS.findIndex(s => T < s.start + s.dur); return i < 0 ? SHOTS.length - 1 : i; }

function drawCaption(T) {
  cctx.clearRect(0, 0, W, H);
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

