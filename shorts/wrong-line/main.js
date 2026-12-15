// "The Guy Who Liked a 5-Year-Old Photo": a vertical Short in three.js, timed to audio/words.json (made from audio/voice.mp3).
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
import { imagine } from './imagine.js';
import { reach } from './ik.js';
import { products } from './store.js';
import { brickMaps } from './architect.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { RIG, roll } from './rig.js';
import { SPEC, headTexture, bodyTexture, drawDecals, rigPoints, drawCharacter, defaultPose, lerpPose, evalClip, walkPose, POSES, SHAPES as CSHAPES, LH_LOOKS, PASSENGER_LOOKS } from './character.js';

const q = new URLSearchParams(location.search);
const RENDER = q.has('render');
const SCALE = parseFloat(q.get('scale') || '1');
const W = Math.round(720 * SCALE), H = Math.round(1280 * SCALE), FPS = 30;
const DISSOLVE = 0.25;     // 6 frames, like the reference Shorts

// ---------------------------------------------------------------- renderer
const stage = document.getElementById('stage');
stage.style.setProperty('--w', W + 'px');
stage.style.setProperty('--h', H + 'px');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; RectAreaLightUniformsLib.init();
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
  uniforms: { sat: { value: 0.98 }, a: { value: null }, b: { value: null }, k: { value: 0 }, flash: { value: 0 }, whip: { value: 0 }, wdir: { value: new THREE.Vector2(1, 0) }, tilt: { value: 0 }, gain: { value: new THREE.Vector3(1, 1, 1) }, lift: { value: 0.07 }, cctv: { value: 0 }, time: { value: 0 }, dof: { value: 0 }, dofY: { value: 0.5 }, texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D a, b; uniform float k, flash, whip, tilt, lift, cctv, time, dof, dofY, sat; uniform vec3 gain; uniform vec2 texel, wdir; float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } varying vec2 vUv;
    vec4 raw(vec2 uv){ return mix(texture2D(a, uv), texture2D(b, uv), k); }
    vec4 at(vec2 o){ return raw(vUv + o * texel); }
    void main(){
      float ty = max(tilt * smoothstep(.12, .5, abs(vUv.y - .5)), dof * smoothstep(.1, .38, abs(vUv.y - dofY)));   // tilt-shift: the picture goes soft toward the top and bottom edges (aerial shots read as a miniature)
      if (whip > .001 || ty > .01) {
        vec4 m = vec4(0.);
        for (int j = 0; j < 20; j++) { float f = float(j) / 19. - .5; m += raw(vUv + wdir * whip * .17 * f + vec2(0., f * ty * .05)); }   // whip pan: a directional blur that hides the join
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
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, sat);
      c = (c - .5) * 1.02 + .5 - .03;
      vec2 v = (vUv - .5) * vec2(1., .8);
      c *= 1. - .1 * dot(v, v);
      c *= gain; c += vec3(0., .012, .04) * (1. - smoothstep(0., .55, dot(c, vec3(.3, .59, .11)))); c = c * (1. - 2. * lift) + lift;   // shadows lean blue   // lifted blacks: the references never crush shadows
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
['potted_plant_01', 'vintage_video_camera', 'vintage_electric_kettle', 'bananas', 'food_apple_01', 'wall_clock', 'dining_table', 'dining_chair_02', 'old_bed_frame', 'desk_lamp_arm_01', 'wooden_bowl_01', 'side_table_01', 'modern_ceiling_lamp_01', 'drawer_cabinet', 'painted_wooden_cabinet'].forEach(model);
Object.assign(MODELS, imagine(THREE, RoundedBoxGeometry));   // the IMAGINER's own high-poly props (imagine.js)
// a placed copy; s in world units per metre (a figure is ~2.2 units, so ~1.2 units per metre)
function place(name, parent, p, ry = 0, s = 1.25) {
  const m = MODELS[name].clone(true);
  m.position.set(...p); m.rotation.y = ry; m.scale.setScalar(s);
  m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  parent.add(m); lodReg(parent, m, name); return m;
}

// ---- distance and view culling: beyond FAR units a model is replaced by one baked picture (a sprite), and a model outside the lens is hidden
const FAR = 40, LODS = [], IMPS = {}, _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _v3 = new THREE.Vector3();
function bakeImp(name) {
  if (IMPS[name]) return IMPS[name];
  const m = MODELS[name].clone(true), b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3()), ctr = b.getCenter(new THREE.Vector3()), S = Math.max(sz.x, sz.y, sz.z) * 1.06;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight('#fff4e0', '#8a7a6a', 2.2)); const dl = new THREE.DirectionalLight('#ffffff', 2.4); dl.position.set(ctr.x + 3, ctr.y + 5, ctr.z + 6); sc.add(dl, m);
  const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 0.1, 100); cam.position.set(ctr.x, ctr.y, ctr.z + 20); cam.lookAt(ctr);
  const rt = new THREE.WebGLRenderTarget(256, 256, { samples: 4 }), old = renderer.getRenderTarget(), oc = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(old); renderer.setClearColor(oc, oa);
  return IMPS[name] = { tex: rt.texture, S, h: sz.y };
}
const PROTO_H = {};
function lodReg(parent, m, name) {
  if (!parent.isScene) return;
  m.updateWorldMatrix(true, true); const box = new THREE.Box3().setFromObject(m), h = PROTO_H[name] ??= new THREE.Box3().setFromObject(MODELS[name]).getSize(_v3).y;
  LODS.push({ sc: parent, obj: m, name, box: box.clone().expandByScalar(3), ctr: box.getCenter(new THREE.Vector3()), k: box.getSize(_v3).y / h, sprite: null });   // the box is padded: a model just outside the frame still casts its shadow in
}
function updateLOD(sc) {
  camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  for (const e of LODS) { if (e.sc !== sc) continue;
    const inV = _fr.intersectsBox(e.box), far = e.ctr.distanceTo(camera.position) > FAR; e.obj.visible = inV && !far;
    if (far && inV) { if (!e.sprite) { const im = bakeImp(e.name); e.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: im.tex, transparent: true, alphaTest: 0.04, fog: false })); e.sprite.scale.setScalar(im.S * e.k); e.sprite.position.copy(e.ctr); sc.add(e.sprite); } e.sprite.visible = true; }
    else if (e.sprite) e.sprite.visible = false; }
}
// a model scaled to a height (world units) and set down with its centre at x,z and its base at y
function prop(name, parent, x, z, h, ry = 0, y = 0) {
  const m = MODELS[name].clone(true); m.rotation.y = ry; m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m), k = h / (b.max.y - b.min.y); m.scale.setScalar(k); m.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(m); m.position.set(x - (b2.min.x + b2.max.x) / 2, y - b2.min.y, z - (b2.min.z + b2.max.z) / 2);
  m.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); parent.add(m); lodReg(parent, m, name); return m;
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
  if (window.NODRAW) T = Math.floor(T * 10) / 10;   // export mode: the idle wobble steps at 10 Hz, so a figure that is only breathing gives the same card for three frames (cards are cached by pixel hash)
  const u = g.userData, p = u.pose, ph = u.phase || 0, sp = clamp01((p.mouth || 0) / 0.4);   // sp: how hard this figure is talking right now
  u.pose = { ...p, hb: (p.hb || 0) + 0.005 * Math.sin(T * 2.3 + ph) + sp * 0.03 * Math.abs(Math.sin(T * 5.6 + ph)),   // breath, and a nod on every stressed syllable
    tilt: p.tilt + 0.012 * Math.sin(T * 0.9 + ph * 1.7) + sp * 0.04 * Math.sin(T * 3.1 + ph), lean: p.lean + 0.007 * Math.sin(T * 1.2 + ph * 0.7) + sp * 0.02 * Math.sin(T * 2.2 + ph),
    squash: p.squash + 0.004 * Math.sin(T * 1.4 + ph * 2.1),   // a slow weight shift
    arms: p.arms.map((a, i) => ({ a: a.a + 0.022 * Math.sin(T * 1.6 + ph + i * 1.9) + (a.a < 0.7 ? sp * 0.45 * Math.sin(T * 4.1 + i * 2.3 + ph) : 0), e: a.e + 0.028 * Math.sin(T * 2.1 + ph * 1.3 + i) + (a.a < 0.7 ? sp * 0.3 * Math.sin(T * 4.7 + i) : 0) })) };   // talking hands
}
function drawFigure(g, T) {
  if (window.NODRAW) T = Math.floor(T * 10) / 10;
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
  const bv = Math.min(0.035, Math.min(w, h, d) * 0.18), m = new THREE.Mesh(bv > 0.004 ? new RoundedBoxGeometry(w, h, d, 4, bv) : new THREE.BoxGeometry(w, h, d), mat); m.position.set(...p); m.rotation.set(...r); m.castShadow = m.receiveShadow = true; parent.add(m); return m;   // medium tier: every box gets a small bevel, so it catches light like the modelled props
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
const SETS = {}; let CUR = null;
function makeSet(name, build) { const scene = new THREE.Scene(); const set = { scene, winLights: [], reset() { }, frame() { } }; CUR = set; build(set, scene); SETS[name] = set; return set; }
const fitModel = (name, len) => { const m = MODELS[name]; const b = new THREE.Box3().setFromObject(m), s = new THREE.Vector3(); b.getSize(s); return len / Math.max(s.x, s.z); };
const TAU = Math.PI * 2, SANS = '"DejaVu Sans", Arial, sans-serif';
const C3 = h => new THREE.Color(h);
const mstd = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const mbas = (color, k = 1) => new THREE.MeshBasicMaterial({ color: C3(color).multiplyScalar(k) });
// ================================================================ the home: shared helpers
const k_uv = 0.26;
let TRIM, WOODTRIM;
function wallRect(parent, mat, ax, az, bx, bz, y0, y1, s0 = 0) {   // a wall piece from (ax,az) to (bx,bz); uv in world units so every piece of one wall carries the same texture scale
  const L = Math.hypot(bx - ax, bz - az), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([s0 * k_uv, y0 * k_uv, (s0 + L) * k_uv, y0 * k_uv, (s0 + L) * k_uv, y1 * k_uv, s0 * k_uv, y1 * k_uv], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; parent.add(m);
  if (y0 === 0 && L > 0.5 && y1 > 0.5) { // skirting board, and a chair rail on the tall pieces: the inward side is the one facing the room's centre line
    let nx = -(bz - az) / L, nz = (bx - ax) / L; if (nx * (0 - (ax + bx) / 2) + nz * (0 - (az + bz) / 2) < 0) { nx = -nx; nz = -nz; }
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, ry = -Math.atan2(bz - az, bx - ax);
    block(parent, L, 0.3, 0.07, TRIM, [mx + nx * 0.035, 0.15, mz + nz * 0.035], [0, ry, 0]); block(parent, L, 0.06, 0.1, TRIM, [mx + nx * 0.05, 0.32, mz + nz * 0.05], [0, ry, 0]);
    if (y1 - y0 > 3) { block(parent, L, 0.07, 0.06, TRIM, [mx + nx * 0.03, 1.15, mz + nz * 0.03], [0, ry, 0]); block(parent, L, 0.09, 0.08, TRIM, [mx + nx * 0.04, y1 - 0.05, mz + nz * 0.04], [0, ry, 0]); } }   // crown line
  return m;
}
function floorPlane(parent, mat, x0, x1, z0, z1, y = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; parent.add(m); return m;
}
function ceilingPlane(parent, color, x0, x1, z0, z1, y) {   // seen from below only; textured (tongue-and-groove boards + fine plaster noise) so it never reads as a flat void
  const w = x1 - x0, d = z1 - z0, tex = canvasTex(1024, 1024, (g, W_, H_) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W_, H_);
    for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(90,60,30,${0.05 + 0.05 * ((i * 7) % 3)})`; g.fillRect(i * 64, 0, 64, H_); g.fillStyle = 'rgba(60,40,20,0.35)'; g.fillRect(i * 64, 0, 2, H_); }
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(80,60,40,${Math.random() * 0.05})`; g.fillRect(Math.random() * W_, Math.random() * H_, 1 + Math.random() * 40, 1); }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(w / 3, d / 3); tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mstd(color, { side: THREE.BackSide, roughness: 0.9, map: tex })); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.castShadow = m.receiveShadow = true; parent.add(m);
  const cm = mstd(color, { roughness: 0.7 }), t = 0.22;   // crown moulding around the ceiling edge
  for (const [px, pz, sx, sz] of [[(x0 + x1) / 2, z0 + t / 2, w, t], [(x0 + x1) / 2, z1 - t / 2, w, t], [x0 + t / 2, (z0 + z1) / 2, t, d], [x1 - t / 2, (z0 + z1) / 2, t, d]]) { const c = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.2, sz), cm); c.position.set(px, y - 0.1, pz); parent.add(c); }
  return m;
}
const cyl = (parent, r, h, mat, p, o = {}) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(o.rt ?? r, r, h, o.seg ?? 40), mat); m.position.set(...p); if (o.r) m.rotation.set(...o.r); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
const ball = (parent, r, mat, p, s = [1, 1, 1]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), mat); m.position.set(...p); m.scale.set(...s); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
const paint = (c, o = {}) => mstd(c, { roughness: 0.62, ...o });
TRIM = paint('#f1ebdf', { roughness: 0.45 }); WOODTRIM = paint('#8a6a4a', { roughness: 0.55 });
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
  golden: { sun: ['#ffae55', 4.0, [-5, 6.2, -15]], sky: '#ffeccf', gnd: '#d9a070', hemi: 1.05, env: 0.85, exp: 1.1, tint: '#fff0d8', bgsky: 'morning', skyK: 1.5, practical: 0, gain: [1.07, 1.0, 0.9], lift: 0.06, shaft: ['#ffc070', 0.45] },
  store: { sun: ['#ffe9c2', 2.6, [-4, 9, 12]], sky: '#fff0d6', gnd: '#f0d79a', hemi: 1.1, env: 0.4, exp: 0.78, tint: '#fff6e6', bgsky: 'morning', skyK: 1.1, practical: 0, gain: [1.06, 1.02, 0.95], lift: 0.02, sat: 1.12, bloomT: 3.2, shaft: ['#ffffff', 0] },
  cool: { sun: ['#dfeeff', 2.4, [-4, 9, 12]], sky: '#e6f4ff', gnd: '#a9c7e0', hemi: 1.3, env: 0.4, exp: 0.95, tint: '#f2f8ff', bgsky: 'morning', skyK: 1.1, practical: 0, gain: [0.95, 1.0, 1.1], lift: 0.008, sat: 1.3, bloomT: 3.2, shaft: ['#ffffff', 0] },
  alarm: { sun: ['#ffd9c8', 2.4, [-4, 9, 12]], sky: '#ffd9d0', gnd: '#e0a090', hemi: 1.3, env: 0.4, exp: 0.98, tint: '#fff0ea', bgsky: 'morning', skyK: 1.1, practical: 0, gain: [1.15, 0.92, 0.88], lift: 0.008, sat: 1.35, bloomT: 3.2, shaft: ['#ffffff', 0] },
  dusk: { sun: ['#ff9a5a', 3.0, [8, 5, 10]], sky: '#c9a0e0', gnd: '#5a3a6a', hemi: 0.8, env: 0.3, exp: 0.66, tint: '#ffe8f0', bgsky: 'night', skyK: 1.2, practical: 1, gain: [1.05, 0.96, 1.08], lift: 0.04, sat: 1.4, bloomT: 2.6, shaft: ['#ffffff', 0] },
  overcast: { sun: ['#dfe8ff', 2.0, [-5, 6.2, -15]], sky: '#dfe8f5', gnd: '#9aa0a8', hemi: 1.3, env: 0.8, exp: 1.15, tint: '#eef2ff', bgsky: 'morning', skyK: 1.1, practical: 0, gain: [0.97, 1.0, 1.05], lift: 0.05, shaft: ['#dfe8ff', 0.15] },
  night: { sun: ['#86a4ff', 3.0, [6, 9, -14]], sky: '#6a84d0', gnd: '#34406a', hemi: 1.5, env: 0.5, exp: 1.6, tint: '#e2e6f6', bgsky: 'night', skyK: 1.4, practical: 1, gain: [0.94, 0.99, 1.1], lift: 0.035, shaft: ['#8aa8ff', 0.7] },
  cctv: { sun: ['#ffffff', 0, [0, 8, -10]], sky: '#d8dde0', gnd: '#8a8f92', hemi: 2.3, env: 0.4, exp: 1.3, tint: '#ffffff', bgsky: 'night', skyK: 1.0, practical: 0, gain: [1, 1, 1], lift: 0.04, shaft: ['#ffffff', 0] },
};
// give a set the sun/moon, the fill, the mood switch and the key-light vector the cut-out figures read
function addMoodLights(set, sc, win) {
  const sun = new THREE.DirectionalLight('#fff', 1); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  const fill = new THREE.DirectionalLight('#b0d4ff', 0); sc.add(fill, fill.target); set.fill = fill;
  sc.add(sun, sun.target); const hemi = new THREE.HemisphereLight('#fff', '#888', 1); sc.add(hemi);
  sc.environment = ENV();   // without an environment map every glossy surface (the floor!) reflects black at a grazing angle
  set.key = new THREE.Vector3(); set.tint = new THREE.Color('#fff'); set.sun = sun; set.hemi = hemi;
  set.setMood = name => {
    const m = MOOD[name]; set.moodName = name; set.mood = m;
    sun.color.set(m.sun[0]); sun.intensity = m.sun[1]; sun.position.set(...m.sun[2]); set.key.copy(sun.position); fill.intensity = 0.3 * m.sun[1]; fill.position.set(-m.sun[2][0], m.sun[2][1] * 0.6, -m.sun[2][2] * 0.5);
    hemi.color.set(m.sky); hemi.groundColor.set(m.gnd); hemi.intensity = m.hemi; sc.environmentIntensity = m.env; set.tint.set(m.tint);
    win.mat.map = SKY[m.bgsky]; win.mat.color.setScalar(m.skyK); win.mat.needsUpdate = true;
    sc.background = new THREE.Color(m.bgsky === 'morning' ? '#f0c28c' : '#0a1226');
    const wl = { golden: ['#ffd7a0', 3.2], overcast: ['#e4ecff', 3.0], night: ['#7f9cff', 1.8], cctv: ['#ffffff', 0] }[name] ?? ['#ffffff', 0]; for (const l of set.winLights) { l.color.set(wl[0]); l.intensity = wl[1]; }   // soft skylight from every window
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
function windowFrame(parent, cx, cy, w, h, z, { cols = 2, rows = 2, t = 0.1, d = 0.22, color = '#f4efe4', light = true } = {}) {
  const mat = paint(color, { roughness: 0.42 });
  block(parent, w + 2 * t, t, d, mat, [cx, cy - h / 2 - t / 2, z]); block(parent, w + 2 * t, t, d, mat, [cx, cy + h / 2 + t / 2, z]);
  block(parent, t, h, d, mat, [cx - w / 2 - t / 2, cy, z]); block(parent, t, h, d, mat, [cx + w / 2 + t / 2, cy, z]);
  block(parent, w + 2 * t + 0.14, t * 0.45, d * 0.55, mat, [cx, cy + h / 2 + t + t * 0.22, z + d * 0.18]);                       // the drip cap above
  const e = 0.045; block(parent, w, e, d * 0.8, mat, [cx, cy + h / 2 - e / 2, z - d * 0.25]); block(parent, w, e, d * 0.8, mat, [cx, cy - h / 2 + e / 2, z - d * 0.25]);   // the reveal: the frame sits deep in the wall
  block(parent, e, h, d * 0.8, mat, [cx - w / 2 + e / 2, cy, z - d * 0.25]); block(parent, e, h, d * 0.8, mat, [cx + w / 2 - e / 2, cy, z - d * 0.25]);
  for (let i = 1; i < cols; i++) block(parent, t * 0.55, h, d * 0.5, mat, [cx - w / 2 + (w * i) / cols, cy, z - d * 0.1]);
  for (let j = 1; j < rows; j++) block(parent, w, t * 0.55, d * 0.5, mat, [cx, cy - h / 2 + (h * j) / rows, z - d * 0.1]);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshPhysicalMaterial({ color: '#dcecff', transparent: true, opacity: 0.1, roughness: 0.03, metalness: 0, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.set(cx, cy, z - d * 0.1); parent.add(glass);
  block(parent, w + 0.5, 0.09, d + 0.3, paint('#e6dfd0', { roughness: 0.8 }), [cx, cy - h / 2 - t - 0.045, z + 0.12]); block(parent, w + 0.56, 0.04, d + 0.36, paint('#d8d0c0', { roughness: 0.8 }), [cx, cy - h / 2 - t - 0.11, z + 0.14]);   // the stone sill and its lip
  if (light && CUR) { const l = new THREE.RectAreaLight('#ffffff', 0, w, h); l.position.set(cx, cy, z + 0.05); l.lookAt(cx, cy, z + 6); parent.add(l); CUR.winLights.push(l); }
}

// ================================================================ the kitchen (x -7..7, z -4.5..4.5, ceiling 4.4)
import { LOOKS } from './looks.js';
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
    { const [cx, cz] = set.tableC, hx = (tb.max.x - tb.min.x) / 2, hz = (tb.max.z - tb.min.z) / 2; prop('dining_chair_02', sc, cx - 0.5 * hx, tb.max.z + 0.34, 1.35, 0.2); prop('dining_chair_02', sc, cx + 0.5 * hx, tb.max.z + 0.34, 1.35, -0.2); prop('dining_chair_02', sc, tb.max.x + 0.34, cz, 1.35, Math.PI / 2); }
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
  set.cast = { guy: mk(sc, LOOKS.guy), her: mk(sc, LOOKS.her), pj: mk(sc, LOOKS.pj), bro: mk(sc, LOOKS.bro) };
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
  prop('side_table_01', sc, 0.7, -3.7, 1.25, 0); prop('imag_bookshelf', sc, -5.1, -3.8, 2.7); { const tb = new THREE.Box3(); sc.traverse(o => { }); }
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
  set.cast = { guy: mk(sc, LOOKS.guy), her: mk(sc, LOOKS.her), pj: mk(sc, LOOKS.pj) };
});

// ================================================================ the restaurant (warm afternoon, friends' table with a tower of empties)
makeSet('restaurant', (set, sc) => {
  const X0 = -7, X1 = 7, Z0 = -4.5, Z1 = 4.5, H = 4.4;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 22), win.mat); back.position.set(0, 5.2, Z0 - 9); sc.add(back);
  addMoodLights(set, sc, win);
  floorPlane(sc, SURF.floorWood, X0, X1, Z0, Z1); ceilingPlane(sc, '#efe3cf', X0, X1, Z0, Z1, H);
  const W = SURF.wallBeige, wx0 = -6.2, wx1 = -0.4, wy0 = 0.7, wy1 = 3.7;
  wallRect(sc, W, X0, Z0, wx0, Z0, 0, H, 0); wallRect(sc, W, wx1, Z0, X1, Z0, 0, H, wx1 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, 0, wy0, wx0 - X0); wallRect(sc, W, wx0, Z0, wx1, Z0, wy1, H, wx0 - X0);
  wallRect(sc, W, X0, Z1, X0, Z0, 0, H, 0); wallRect(sc, W, X1, Z0, X1, Z1, 0, H, 0);
  windowFrame(sc, (wx0 + wx1) / 2, (wy0 + wy1) / 2, wx1 - wx0, wy1 - wy0, Z0 + 0.1, { cols: 3, rows: 2 });
  block(sc, X1 - X0, 0.22, 0.08, paint('#f4efe4'), [0, 0.11, Z0 + 0.04]);
  // wainscot, art, a clock
  plane(sc, 7.4, 1.3, paint('#7a4a2a', { roughness: 0.7 }), [3.5, 0.65, Z0 + 0.04]);
  for (const [x, c0, c1] of [[1.2, '#f2a65a', '#c0407a'], [2.7, '#3a7d8c', '#16213a'], [4.2, '#e8b93a', '#d8573c']]) plane(sc, 1.0, 1.3, mstd('#fff', { roughness: 0.9, map: canvasTex(200, 260, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, c0); g.addColorStop(1, c1); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(w * .5, h * .4, 40, 0, 7); c.fill(); }) }), [x, 3.0, Z0 + 0.05]);
  place('wall_clock', sc, [5.8, 3.4, Z0 + 0.1], 0, 1.5);
  // service counter in the far corner, with a back bar
  block(sc, 4.2, 1.1, 1.0, paint('#6a4026'), [4.6, 0.55, Z0 + 1.1]); block(sc, 4.4, 0.1, 1.2, paint('#d9c7a8', { roughness: 0.4 }), [4.6, 1.15, Z0 + 1.1]);
  for (let i = 0; i < 4; i++) cyl(sc, 0.22, 0.12, paint('#f1ead8'), [3.2 + i * 0.7, 1.25, Z0 + 1.1]);
  block(sc, 0.6, 0.5, 0.5, steel(), [6.0, 1.45, Z0 + 0.9]); block(sc, 4.0, 0.07, 0.35, paint('#7a5232'), [4.6, 2.5, Z0 + 0.25]);
  for (let i = 0; i < 9; i++) cyl(sc, 0.09, 0.3 + 0.08 * (i % 3), paint(['#8fcdbd', '#e8b93a', '#d8573c', '#f1ead8'][i % 4], { roughness: 0.25 }), [2.9 + i * 0.4, 2.7 + 0.04 * (i % 3), Z0 + 0.25]);
  // tables and chairs
  const T = (x, z, rot = 0) => { const tb = new THREE.Box3().setFromObject(prop('dining_table', sc, x, z, 1.0, rot)), hx = (tb.max.x - tb.min.x) / 2, hz = (tb.max.z - tb.min.z) / 2, g = 0.34; for (const [dx, dz, r] of [[-0.5 * hx, hz + g, 0.2], [0.5 * hx, hz + g, -0.2], [-0.5 * hx, -hz - g, Math.PI - 0.2], [0.5 * hx, -hz - g, Math.PI + 0.2]]) prop('dining_chair_02', sc, x + dx, z + dz, 1.35, r); };   // chairs stand just outside the table's measured footprint
  T(-1.8, 0.7); T(3.2, 1.6); T(5.0, -0.8); T(-5.2, 1.2);
  prop('potted_plant_01', sc, -6.4, -3.7, 2.0); prop('potted_plant_01', sc, 6.4, 3.6, 1.6);
  for (const x of [-4.0, -1.0, 2.5, 5.0]) { prop('modern_ceiling_lamp_01', sc, x, 0.3, 1.2, 0, 3.2); bulb(sc, [x, 3.35, 0.3], 0.18, '#ffd9a0', 2.4); halo(sc, [x, 3.3, 0.3], 1.8, '#ffc27a', 0.5); }
  // the friends' table: a tower of empty plates, four dead glasses, a bread basket, napkins
  { const tw = set.tower = new THREE.Group(); sc.add(tw); const px = -1.8, py = 1.02, pz = 0.65, ts = 1.8; tw.scale.setScalar(ts); tw.position.set(px * (1 - ts), py * (1 - ts), pz * (1 - ts)); const plate = paint('#f6f2ea', { roughness: 0.3 });
    for (let i = 0; i < 11; i++) cyl(tw, 0.3 - 0.004 * i, 0.04, plate, [px + 0.1, py + 0.02 + i * 0.045, pz], { seg: 24 });
    for (const dx of [-0.55, -0.25, 0.4, 0.7]) { const g = cyl(tw, 0.09, 0.28, glassMat(0.35), [px + dx, py + 0.15, pz + (dx > 0 ? 0.25 : -0.2)], { seg: 14 }); }
    cyl(tw, 0.22, 0.12, paint('#c89a5a'), [px - 0.2, py + 0.07, pz + 0.3], { seg: 16 }); for (let i = 0; i < 4; i++) block(tw, 0.12, 0.05, 0.1, paint('#f1ead8'), [px + 0.55 + i * 0.1, py + 0.03 + i * 0.01, pz - 0.3], [0, 0.2 * i, 0]); }
  set.shaft = lightShaft(set, sc, [-3.3, 4.0, Z0 + 0.2], [-1.0, 0, 1.0], 2.6, 9);
  set.onMood = () => { set.sun.intensity *= 0.65; set.hemi.intensity *= 0.9; win.mat.color.setScalar(0.9); set.shaft.set('#ffc880', 0.12); };
  set.setMood('golden');
  set.reset = () => { set.setMood('golden'); set.tower.visible = true; Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); };
  set.frame = T => { set.shaft.frame(T); };
  set.cast = { f1: mk(sc, LOOKS.f1), f2: mk(sc, LOOKS.f2), f3: mk(sc, LOOKS.f3), w1: mk(sc, LOOKS.w1), w2: mk(sc, LOOKS.w2), w3: mk(sc, LOOKS.w3) };
});

// ================================================================ the street outside the restaurant (late afternoon, the sun low on the right)
makeSet('street', (set, sc) => {
  const X0 = -10, X1 = 10, Z0 = -4.5, Z1 = 9, H = 7;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) };
  // (no flat backdrop plane here: the sky dome and the skyline towers fill the view)
  addMoodLights(set, sc, win);
  const grey = paint('#b9b4aa', { roughness: 0.9 }), asphalt = paint('#4a4d55', { roughness: 0.95 });
  block(sc, X1 - X0, 0.05, 3.6, grey, [0, 0.0, Z0 + 1.8]); block(sc, X1 - X0, 0.22, 0.25, paint('#9a968c'), [0, 0.05, -0.85]);   // sidewalk and curb
  block(sc, X1 - X0, 0.04, 9.6, asphalt, [0, -0.02, 4.0]); for (let i = -4; i < 5; i++) block(sc, 1.2, 0.01, 0.12, paint('#e8dcb0'), [i * 2.4, 0.01, 4.0]);
  // the restaurant: a brick front, big windows with the warm room behind, a door, an awning and a readable sign
  const BR = brickMaps(THREE); const brickM = (col, rx, ry) => { const m = BR.map.clone(), b = BR.bump.clone(); for (const t of [m, b]) { t.repeat.set(rx, ry); t.needsUpdate = true; } return new THREE.MeshStandardMaterial({ color: col, map: m, bumpMap: b, bumpScale: 2.2, roughness: 0.92 }); };
  const brick = brickM('#c8644a', 4.5, 2.4); block(sc, 9.0, 4.8, 0.4, brick, [-1.0, 2.4, Z0 - 0.2]);
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf8a').multiplyScalar(1.1), toneMapped: false });
  for (const x of [-4.2, -1.6]) { plane(sc, 2.1, 2.4, glow, [x, 1.8, Z0 + 0.03]); for (let i = 0; i < 3; i++) bulb(sc, [x - 0.5 + i * 0.5, 3.0, Z0 + 0.1], 0.1, '#fff1c8', 2); block(sc, 2.3, 0.1, 0.12, paint('#f4efe4'), [x, 0.56, Z0 + 0.06]); block(sc, 2.3, 0.1, 0.12, paint('#f4efe4'), [x, 3.04, Z0 + 0.06]); block(sc, 0.1, 2.5, 0.12, paint('#f4efe4'), [x - 1.1, 1.8, Z0 + 0.06]); block(sc, 0.1, 2.5, 0.12, paint('#f4efe4'), [x + 1.1, 1.8, Z0 + 0.06]); }
  block(sc, 1.4, 2.8, 0.14, paint('#2d4a63'), [1.5, 1.45, Z0 + 0.08]); plane(sc, 1.0, 2.2, glow, [1.5, 1.45, Z0 + 0.17]); cyl(sc, 0.05, 0.3, brass(), [1.1, 1.4, Z0 + 0.25], { r: [Math.PI / 2, 0, 0] });
  block(sc, 8.4, 0.35, 1.1, paint('#c8553d'), [-1.5, 3.6, Z0 + 0.5], [0.3, 0, 0]);
  plane(sc, 4.4, 0.9, mstd('#fff', { roughness: 0.6, map: canvasTex(512, 104, (c, w, h) => { c.fillStyle = '#1d2a3a'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd25a'; c.font = '800 64px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LA TAVOLA', w / 2, h / 2 + 4); }) }), [-1.5, 4.25, Z0 + 0.07]);
  // neighbours, trees, lamps, parked cars
  for (const [x, w, h, col] of [[-8.6, 3.6, 6.0, '#d9c3a0'], [7.2, 4.6, 5.4, '#a9b4c0'], [-5.9, 2.4, 4.2, '#c9906a']]) { const zc = Z0 - 0.2 - (x < -5.5 && x > -7 ? 0.2 : 0); block(sc, w, h, 0.5, brickM(col, w / 1.6, h / 1.6), [x, h / 2, zc]); block(sc, w + 0.3, 0.24, 0.8, TRIM, [x, h + 0.1, zc + 0.1]); block(sc, w + 0.1, 0.16, 0.6, TRIM, [x, 0.08, zc + 0.05]);   // cornice and plinth
    for (let j = 0; j < 2; j++) for (let i = 0; i < Math.floor(w / 1.2); i++) { const wx = x - w / 2 + 0.8 + i * 1.2, wy = 2.2 + j * 1.7; windowFrame(sc, wx, wy, 0.7, 0.9, zc + 0.3, { cols: 2, rows: 2, t: 0.06, d: 0.1, light: false }); plane(sc, 0.7, 0.9, paint((i + j) % 3 ? '#ffd9a0' : '#35506a', { roughness: 0.3, emissive: (i + j) % 3 ? '#ffb060' : '#000000', emissiveIntensity: 0.5 }), [wx, wy, zc + 0.27]); } }
  const tree = (x, z, s = 1) => { cyl(sc, 0.12 * s, 1.6 * s, paint('#5a3a22'), [x, 0.8 * s, z]); for (const [dx, dy, r] of [[0, 2.0, 0.9], [0.5, 1.7, 0.6], [-0.5, 1.8, 0.65]]) { const f = new THREE.Mesh(new THREE.SphereGeometry(r * s, 14, 10), paint('#5f9a55', { roughness: 0.95 })); f.position.set(x + dx * s, dy * s, z); f.castShadow = true; sc.add(f); } };
  tree(-6.2, -0.4); tree(4.6, -0.4, 1.1); tree(8.4, -0.3); prop('imag_hydrant', sc, 3.6, -3.3, 0.9); prop('imag_trash_can', sc, -7.0, -3.6, 1.1); prop('imag_planter', sc, -4.2, -4.0, 1.0); prop('imag_planter', sc, -1.6, -4.0, 1.0);
  for (const x of [-3.2, 6.0]) { cyl(sc, 0.05, 3.6, paint('#2a2d33'), [x, 1.8, -0.5]); bulb(sc, [x, 3.7, -0.5], 0.16, '#fff1c8', 1.6); }
  const car = (x, col, flip = 1) => { const g = new THREE.Group(); g.position.set(x, 0, 1.9); sc.add(g); block(g, 3.0, 0.7, 1.4, paint(col, { roughness: 0.35, metalness: 0.4 }), [0, 0.62, 0]); block(g, 1.7, 0.6, 1.25, paint(col, { roughness: 0.35, metalness: 0.4 }), [-0.1 * flip, 1.2, 0]); block(g, 1.5, 0.45, 1.27, glassMat(0.5), [-0.1 * flip, 1.22, 0]); for (const [wx, wz] of [[-1.0, 0.7], [1.0, 0.7], [-1.0, -0.7], [1.0, -0.7]]) cyl(g, 0.3, 0.22, paint('#1a1c20'), [wx, 0.3, wz], { r: [Math.PI / 2, 0, 0] }); return g; };
  car(-5.2, '#d8573c'); car(6.8, '#3a7d8c', -1); car(1.0, '#e8b93a');
  set.onMood = () => { set.sun.position.set(7, 6.5, 12); set.key.copy(set.sun.position); };
  set.setMood('golden');
  set.reset = () => { set.setMood('golden'); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); };
  set.frame = () => { };
  set.cast = { guy: mk(sc, LOOKS.guy), pj: mk(sc, LOOKS.pj) };
});

// ================================================================ Mia's living room (sage walls, sofa, TV, rug)
function room(set, sc, { X0, X1, Z0, Z1, H = 4.4, floor, wall, ceil = '#efe6d4', wx0, wx1, wy0, wy1, cols = 2, rows = 2 }) {
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 22), win.mat); back.position.set((wx0 + wx1) / 2, 5.2, Z0 - 9); sc.add(back);
  addMoodLights(set, sc, win); floorPlane(sc, floor, X0, X1, Z0, Z1); ceilingPlane(sc, ceil, X0, X1, Z0, Z1, H);
  wallRect(sc, wall, X0, Z0, wx0, Z0, 0, H, 0); wallRect(sc, wall, wx1, Z0, X1, Z0, 0, H, wx1 - X0); wallRect(sc, wall, wx0, Z0, wx1, Z0, 0, wy0, wx0 - X0); wallRect(sc, wall, wx0, Z0, wx1, Z0, wy1, H, wx0 - X0);
  wallRect(sc, wall, X0, Z1, X0, Z0, 0, H, 0); wallRect(sc, wall, X1, Z0, X1, Z1, 0, H, 0);
  windowFrame(sc, (wx0 + wx1) / 2, (wy0 + wy1) / 2, wx1 - wx0, wy1 - wy0, Z0 + 0.1, { cols, rows }); block(sc, X1 - X0, 0.22, 0.08, paint('#f4efe4'), [(X0 + X1) / 2, 0.11, Z0 + 0.04]);
  return win;
}
const sofa = (sc, x, z, col, w = 3.4) => { const m = paint(col, { roughness: 0.95 }); block(sc, w, 0.55, 1.2, m, [x, 0.45, z]); block(sc, w, 0.9, 0.35, m, [x, 1.05, z - 0.45]); for (const s of [-1, 1]) block(sc, 0.32, 0.85, 1.2, m, [x + s * (w / 2 - 0.16), 0.62, z]); for (let i = 0; i < 3; i++) block(sc, (w - 0.8) / 3 - 0.04, 0.22, 0.95, paint(col, { roughness: 0.9 }), [x - (w - 0.8) / 3 + i * (w - 0.8) / 3, 0.85, z + 0.08]); block(sc, 0.5, 0.45, 0.14, paint('#e8b93a'), [x - w / 2 + 0.7, 1.15, z + 0.05], [0, 0.4, 0.2]); };
makeSet('living', (set, sc) => {
  const X0 = -7, X1 = 7, Z0 = -4.5, Z1 = 4.5;
  const win = room(set, sc, { X0, X1, Z0, Z1, floor: SURF.floorWood, wall: SURF.wallBlue, wx0: -5.8, wx1: -2.2, wy0: 1.0, wy1: 3.8, cols: 3, rows: 2 });
  drape(sc, 1.1, 3.4, paint('#c8553d', { side: THREE.DoubleSide, roughness: 0.95 }), [-6.2, 3.1, Z0 + 0.4], 0, 5, 0.09); drape(sc, 1.1, 3.4, paint('#c8553d', { side: THREE.DoubleSide, roughness: 0.95 }), [-1.8, 3.1, Z0 + 0.4], 0, 5, 0.09);
  { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.03, 40), paint('#d9b25a', { roughness: 0.95 })); r.scale.set(1.3, 1, 0.9); r.position.set(1.4, 0.02, 0.2); r.receiveShadow = true; sc.add(r); }
  sofa(sc, 1.4, -2.7, '#3a7d8c', 3.6); block(sc, 1.8, 0.1, 0.9, paint('#8a5a36'), [1.4, 0.55, -0.8]); for (const dx of [-0.75, 0.75]) for (const dz of [-0.3, 0.3]) block(sc, 0.08, 0.5, 0.08, paint('#6a4026'), [1.4 + dx, 0.27, -0.8 + dz]); cyl(sc, 0.12, 0.2, paint('#e8806a'), [1.1, 0.7, -0.8]);
  // TV on a low unit against the right wall
  block(sc, 0.5, 0.7, 3.0, paint('#5a3a22'), [X1 - 0.5, 0.35, -0.6]); block(sc, 0.08, 1.35, 2.4, paint('#14161b'), [X1 - 0.4, 1.4, -0.6]); { const t = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.25), new THREE.MeshBasicMaterial({ color: new THREE.Color('#7fb0ff').multiplyScalar(1.0), toneMapped: false })); t.position.set(X1 - 0.35, 1.4, -0.6); t.rotation.y = -Math.PI / 2; sc.add(t); set.tv = t; }
  prop('potted_plant_01', sc, X1 - 0.8, 2.0, 2.2, 0); prop('potted_plant_01', sc, -6.4, -3.6, 2.4, 0.5); prop('side_table_01', sc, 3.9, -3.6, 1.3, 0); place('wall_clock', sc, [4.6, 3.4, Z0 + 0.1], 0, 1.6); prop('imag_armchair', sc, -5.0, -0.6, 1.5, 1.0); prop('imag_floor_lamp', sc, -6.3, 3.4, 2.1); prop('imag_vase', sc, 3.9, -3.6, 0.9, 0, 1.3); prop('imag_frame', sc, 6.2, Z0 + 0.06, 1.1, 0, 1.9); { const cb = prop('painted_wooden_cabinet', sc, X0 + 0.8, 1.6, 2.3, Math.PI / 2); const cy = new THREE.Box3().setFromObject(cb).max.y; prop('potted_plant_01', sc, X0 + 0.8, 1.0, 1.3, 0.3, cy); prop('wooden_bowl_01', sc, X0 + 0.8, 2.2, 0.28, 0, cy); prop('bananas', sc, X0 + 0.8, 2.2, 0.2, 0.6, cy + 0.1); }
  for (const [x, c0, c1] of [[0.0, '#f2a65a', '#c0407a'], [1.3, '#3a7d8c', '#16213a'], [2.6, '#e8b93a', '#d8573c']]) plane(sc, 1.0, 1.4, mstd('#fff', { roughness: 0.9, map: canvasTex(200, 280, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, c0); g.addColorStop(1, c1); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(w * .5, h * .42, 44, 0, 7); c.fill(); }) }), [x, 3.0, Z0 + 0.05]);
  cyl(sc, 0.05, 3.0, paint('#2a2d33'), [-3.6, 1.5, 0.4]); { const sh = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.6, 20, 1, true), paint('#f4e2b8', { side: THREE.DoubleSide })); sh.position.set(-3.6, 3.1, 0.4); sc.add(sh); bulb(sc, [-3.6, 2.95, 0.4], 0.14, '#ffd9a0', 2.4); }
  set.shaft = lightShaft(set, sc, [-4.0, 3.9, Z0 + 0.2], [1.0, 0, 1.0], 2.6, 9);
  set.onMood = () => { set.sun.intensity *= 0.6; };
  set.setMood('golden'); set.reset = () => { set.setMood('golden'); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); }; set.frame = T => set.shaft.frame(T);
  set.cast = { f2: mk(sc, LOOKS.f2) };
});
// ================================================================ Leo's den: dark walls, a two-monitor desk, LED strips, a neon sign
makeSet('den', (set, sc) => {
  const X0 = -6, X1 = 6, Z0 = -4.5, Z1 = 4.5;
  room(set, sc, { X0, X1, Z0, Z1, floor: SURF.darkWood, wall: SURF.wallBlue, ceil: '#7a82a6', wx0: 3.2, wx1: 5.2, wy0: 1.8, wy1: 3.6 });
  const glowM = (c, k = 1.6) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
  block(sc, 3.2, 0.1, 1.5, paint('#1c1e26', { roughness: 0.5 }), [-2.0, 1.3, -3.6]); for (const dx of [-1.5, 1.5]) block(sc, 0.1, 1.3, 1.3, paint('#1c1e26'), [-2.0 + dx, 0.65, -3.6]);
  for (const dx of [-0.85, 0.85]) { block(sc, 1.5, 0.9, 0.06, paint('#0e0f14'), [-2.0 + dx, 2.0, -4.05], [0, dx * -0.12, 0]); const sc2 = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), glowM(dx < 0 ? '#5a8cff' : '#ff5ac8', 1.3)); sc2.position.set(-2.0 + dx - dx * 0.01, 2.0, -4.0); sc2.rotation.y = dx * -0.12; sc.add(sc2); }
  block(sc, 1.0, 0.1, 0.9, paint('#22242c'), [-2.0, 1.5, -3.2]); block(sc, 0.9, 0.9, 0.12, paint('#d8373a'), [-2.0, 0.95, -2.6]); block(sc, 0.9, 0.12, 0.8, paint('#d8373a'), [-2.0, 0.55, -2.3]); block(sc, 0.14, 0.55, 0.14, paint('#22242c'), [-2.0, 0.3, -2.3]);
  for (const [x, c] of [[-1.0, '#5ad1ff'], [0.2, '#ff5ac8']]) { block(sc, 0.04, 0.04, 8.0, glowM(c, 2.2), [x * 0 + 5.95 - (x < 0 ? 0 : 0), 0.15, 0], [0, 0, 0]); }
  block(sc, 8.0, 0.05, 0.05, glowM('#ff5ac8', 2.2), [0, 0.2, Z0 + 0.1]); block(sc, 8.0, 0.05, 0.05, glowM('#5ad1ff', 2.2), [0, 3.9, Z0 + 0.1]);
  plane(sc, 2.6, 1.0, new THREE.MeshBasicMaterial({ map: canvasTex(512, 200, (c, w, h) => { c.clearRect(0, 0, w, h); c.font = '900 120px "Arial Black", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ff2fa8'; c.shadowBlur = 30; c.fillStyle = '#ffd6f2'; c.fillText('GG', w / 2, h / 2); }), transparent: true, toneMapped: false }), [0.8, 3.2, Z0 + 0.06]);
  { const b = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 14), paint('#3a9d5a', { roughness: 0.9 })); b.scale.set(1, 0.62, 1); b.position.set(2.2, 0.5, 1.2); b.castShadow = b.receiveShadow = true; sc.add(b); }
  block(sc, 2.2, 0.08, 0.45, paint('#2d2f38'), [-4.3, 2.8, -4.26]); for (let i = 0; i < 7; i++) { const h = 0.3 + 0.1 * (i % 3); block(sc, 0.3, h, 0.26, paint(['#d8573c', '#5ad1ff', '#e8b93a', '#a06ae8', '#8fcdbd'][i % 5], { roughness: 0.4 }), [-5.1 + i * 0.3, 2.84 + h / 2, -4.26]); }
  prop('potted_plant_01', sc, 5.3, -3.6, 1.8, 0); prop('drawer_cabinet', sc, -5.2, 0.4, 1.8, Math.PI / 2); prop('imag_bookshelf', sc, 3.0, -3.95, 2.7); { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.03, 96), paint('#d9b25a', { roughness: 0.95 })); r.position.set(0, 0.02, 0.8); r.receiveShadow = true; sc.add(r); }   // (the lathe rug whitened the frame under GTAO)
  set.shaft = lightShaft(set, sc, [4.2, 3.7, Z0 + 0.2], [-1.0, 0, 1.0], 1.6, 8);
  set.onMood = (n) => { if (n === 'night') { set.hemi.intensity *= 1.7; set.sun.intensity *= 1.2; } else { set.sun.intensity *= 0.75; set.hemi.intensity *= 1.0; } };
  set.setMood('golden'); set.reset = () => { set.setMood('golden'); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); }; set.frame = T => set.shaft.frame(T);
  set.cast = { f3: mk(sc, LOOKS.f3) };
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

// ---------------------------------------------------------------- the world around each set: nothing in the frame is ever empty void
// ================================================================ the supermarket: three checkout lanes, two self-checkouts, shelves, a ceiling of light panels
const LX = { A: -6, B: -2.2, C: 1.6 }, KX = [5.6, 8.0];   // lane x, self-checkout x
let SCR_STATE = { txt: '', col: '#2a8a4a' };
makeSet('supermarket', (set, sc) => {
  const X0 = -10, X1 = 10, Z0 = -6.5, Z1 = 15, H = 4.6;
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) };
  addMoodLights(set, sc, win);
  { const t = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#f4e4b8'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8c97e'; c.fillRect(0, 0, w / 2, h / 2); c.fillRect(w / 2, h / 2, w / 2, h / 2); c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 3; c.strokeRect(0, 0, w, h); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set((X1 - X0) / 2.4, (Z1 - Z0) / 2.4); t.anisotropy = 8; const fl = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), mstd('#fff', { map: t, roughness: 0.55, metalness: 0 })); fl.rotation.x = -Math.PI / 2; fl.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2); fl.receiveShadow = true; sc.add(fl); }
  ceilingPlane(sc, '#f1f0ec', X0, X1, Z0, Z1, H);
  const wall = paint('#ece7da', { roughness: 0.9 });
  wallRect(sc, SURF.wallBeige, X0, Z0, X1, Z0, 0, H, 0); wallRect(sc, SURF.wallBeige, X0, Z1, X0, Z0, 0, H, 0); wallRect(sc, SURF.wallBeige, X1, Z0, X1, Z1, 0, H, 0); wallRect(sc, SURF.wallBeige, X1, Z1, X0, Z1, 0, H, 0);
  { const teal = paint('#22a39b', { roughness: 0.7 }), yel = paint('#f5c230', { roughness: 0.6 }), cream = paint('#fff1d0', { roughness: 0.9 });   // colour blocks like the references: bold wainscot, stripe, cream above
    const wall4 = [[0, Z0 + 0.04, X1 - X0, 0.08, 0], [0, Z1 - 0.04, X1 - X0, 0.08, 0], [X0 + 0.04, (Z0 + Z1) / 2, 0.08, Z1 - Z0, 0], [X1 - 0.04, (Z0 + Z1) / 2, 0.08, Z1 - Z0, 0]];
    for (const [x, z, w, d] of wall4) { block(sc, w, 1.5, d, teal, [x, 0.75, z]); block(sc, w + 0.02, 0.2, d + 0.02, yel, [x, 1.6, z]); block(sc, w, 2.9, d - 0.01, cream, [x, 3.15, z]); } }
  // ceiling light panels (they light the room in Cycles) and a red sale banner on the back wall
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) block(sc, 2.4, 0.06, 0.7, paint('#fff', { emissive: '#fffbe8', emissiveIntensity: 3 }), [-7.5 + i * 5, H - 0.04, -4 + j * 4.8]);
  block(sc, 9, 0.9, 0.08, paint('#d63a2f'), [0, 3.5, Z0 + 0.06]);
  { const t = canvasTex(1024, 128, (c, w, h) => { c.fillStyle = '#d63a2f'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 84px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('FRESH  •  SALE  •  FRESH', w / 2, h / 2 + 4); }); plane(sc, 9, 0.9, mstd('#fff', { map: t, roughness: 0.8 }), [0, 3.5, Z0 + 0.12]); }
  // shelves: back wall (two rows) and both side walls, packed with coloured products
  let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, COLS = ['#e24a3b', '#f2b134', '#3d8fd1', '#4fb36b', '#f4f0e0', '#9b5fc0', '#e9772e', '#2b2f3a'];
  // shelves: a thin steel frame with planks, price-tag rails and real products (cans, bottles, cartons, cereal boxes, bags, jars, bread), placed as instances
  const PR = products(THREE, RoundedBoxGeometry, mergeGeometries), inst = PR.kinds.map(k => k.mats.map(() => [])), mtmp = new THREE.Matrix4(), mq = new THREE.Quaternion(), mv = new THREE.Vector3(), mone = new THREE.Vector3(1, 1, 1);
  const steelM = paint('#cfd3d8', { roughness: 0.5, metalness: 0.3 }), plankM = paint('#9aa1a8', { metalness: 0.4, roughness: 0.4 });
  const tagM = mstd('#fff', { roughness: 0.6, map: (() => { const t = canvasTex(512, 32, (c, w, h) => { c.fillStyle = '#fffdf0'; c.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { c.fillStyle = i % 3 ? '#e24a3b' : '#f2c230'; c.fillRect(i * 42 + 6, 4, 36, 24); c.fillStyle = '#fff'; c.font = '800 16px Arial'; c.textAlign = 'center'; c.fillText('$' + (1 + i % 5) + '.' + (9 + i % 90), i * 42 + 24, 22); } }); t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); return t; })() });
  const shelf = (x, z, w, ry, h = 3.0) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; sc.add(g); g.updateMatrixWorld(true);
    block(g, w, h, 0.05, steelM, [0, h / 2, -0.26]); block(g, 0.05, h, 0.55, steelM, [-w / 2 + 0.025, h / 2, 0]); block(g, 0.05, h, 0.55, steelM, [w / 2 - 0.025, h / 2, 0]); block(g, w, 0.12, 0.55, steelM, [0, 0.06, 0]);
    for (let k = 0; k < 5; k++) { const y = 0.3 + k * ((h - 0.5) / 4.2); block(g, w - 0.05, 0.04, 0.54, plankM, [0, y, 0]); block(g, w - 0.1, 0.05, 0.012, tagM, [0, y - 0.005, 0.277]);
      for (let xx = -w / 2 + 0.1; xx < w / 2 - 0.12;) { const ki = (rnd() * PR.kinds.length) | 0, kd = PR.kinds[ki], vi = (rnd() * kd.mats.length) | 0, run = 2 + ((rnd() * 5) | 0);
        for (let r = 0; r < run && xx < w / 2 - 0.12; r++) { const px = xx + kd.w / 2; for (const pz of [0.14, -0.06]) { mq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (rnd() - 0.5) * 0.12); mtmp.compose(mv.set(px, y + 0.02, pz), mq, mone).premultiply(g.matrixWorld); inst[ki][vi].push(mtmp.clone()); } xx += kd.w * 1.04; } } }
    return g; };
  for (let x = -8.4; x < 9; x += 2.4) { shelf(x, Z0 + 0.4, 2.3, 0); }
  for (let z = -4; z < 4; z += 2.4) { shelf(X0 + 0.4, z, 2.3, Math.PI / 2); shelf(X1 - 0.4, z, 2.3, -Math.PI / 2); }
  PR.kinds.forEach((kd, ki) => kd.mats.forEach((mt, vi) => { const L = inst[ki][vi]; if (!L.length) return; const im = new THREE.InstancedMesh(kd.geo, mt, L.length); L.forEach((q, n) => im.setMatrixAt(n, q)); im.castShadow = true; im.receiveShadow = true; im.userData.noOutline = true; sc.add(im); }));
  // the entrance wall: sliding glass doors, a welcome sign, cart bay
  { block(sc, 5, 3.2, 0.12, paint('#9fc6e6', { roughness: 0.1 }), [0, 1.6, Z1 - 0.08]); block(sc, 0.14, 3.2, 0.2, paint('#c9ced4', { metalness: 0.6, roughness: 0.35 }), [0, 1.6, Z1 - 0.1]); block(sc, 5.2, 0.2, 0.2, paint('#c9ced4', { metalness: 0.6, roughness: 0.35 }), [0, 3.3, Z1 - 0.1]); const wt = canvasTex(512, 96, (c, w, h) => { c.fillStyle = '#17a350'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 60px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('WELCOME  •  EXIT', w / 2, h / 2 + 3); }); plane(sc, 3.2, 0.6, mstd('#fff', { map: wt }), [0, 3.75, Z1 - 0.2], [0, Math.PI, 0]); }
  // lanes: belt, register, cashier's counter, a pole sign with the lane number, a lamp
  set.dyn = {}; const belt = paint('#25272c', { roughness: 0.8 }), steel = paint('#c9ced4', { roughness: 0.35, metalness: 0.6 });
  for (const [k, L] of Object.entries(LX)) {
    block(sc, 0.95, 0.9, 3.2, belt, [L, 0.45, 0.9]); block(sc, 0.8, 0.02, 3.0, paint('#0e0f12'), [L, 0.92, 0.9]); block(sc, 0.12, 0.94, 3.2, steel, [L - 0.5, 0.47, 0.9]); block(sc, 0.12, 0.94, 3.2, steel, [L + 0.5, 0.47, 0.9]);
    block(sc, 1.0, 1.05, 1.1, paint('#e8e6df', { roughness: 0.6 }), [L + 1.15, 0.52, -0.3]); block(sc, 1.0, 0.05, 1.1, paint('#7a7f86'), [L + 1.15, 1.07, -0.3]);   // the counter and its top
    const regScr = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.38), new THREE.MeshBasicMaterial({ map: canvasTex(256, 160, (c, w, h) => { c.fillStyle = '#183d5c'; c.fillRect(0, 0, w, h); c.fillStyle = '#9fe0ff'; c.font = '700 26px Arial'; c.fillText('LANE ' + { A: 1, B: 2, C: 3 }[k], 14, 40); c.fillText('TOTAL 0.00', 14, 90); }), toneMapped: false })); regScr.name = 'SCR_scr' + k; regScr.position.set(L + 1.15, 1.45, -0.45); regScr.rotation.x = -0.25; sc.add(regScr); set.dyn['scr' + k] = regScr;
    block(sc, 0.7, 0.9, 0.12, paint('#2b2f36'), [L + 1.15, 1.35, -0.5]);   // register body behind the screen
    cyl(sc, 0.05, 4.2, steel, [L, 2.3, -1.4]); const sign = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.2), paint('#1e4f8c')); sign.position.set(L, 4.0, -1.4); sc.add(sign);
    plane(sc, 1.0, 0.8, mstd('#fff', { roughness: 0.6, map: canvasTex(128, 104, (c, w, h) => { c.fillStyle = '#1e4f8c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 84px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText({ A: '1', B: '2', C: '3' }[k], w / 2, h / 2 + 4); }) }), [L, 4.0, -1.29]);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshStandardMaterial({ color: '#2fd56b', emissive: '#2fd56b', emissiveIntensity: 1.4 })); lamp.name = 'LAMP_' + k; lamp.position.set(L + 1.75, 2.2, -0.2); sc.add(lamp); set.dyn['lamp' + k] = lamp; cyl(sc, 0.03, 1.1, steel, [L + 1.75, 1.65, -0.2]);
    block(sc, 1.1, 0.5, 0.35, paint('#8c9096'), [L, 0.2, 2.75]);   // the lane divider stands at the queue end
  }
  // self-checkouts
  for (const [i, x] of KX.entries()) {
    block(sc, 1.2, 1.1, 0.9, paint('#e9e7e1'), [x, 0.55, 0.2]); block(sc, 0.9, 0.06, 0.8, steel, [x, 1.13, 0.2]); block(sc, 0.5, 0.9, 0.12, paint('#2b2f36'), [x + 0.55, 1.5, 0.0]);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.5), new THREE.MeshBasicMaterial({ map: canvasTex(330, 250, (c, w, h) => { c.fillStyle = '#14522c'; c.fillRect(0, 0, w, h); c.fillStyle = '#d7ffe3'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 40px Arial'; c.fillText('WELCOME', w / 2, h / 2); }), toneMapped: false })); scr.name = 'SCR_kscr' + i; scr.position.set(x + 0.55, 1.78, 0.16); scr.rotation.x = -0.2; sc.add(scr); set.dyn['kscr' + i] = scr;
    block(sc, 0.9, 0.7, 0.7, paint('#cfd3d8'), [x - 1.3, 0.35, 0.9]); block(sc, 0.8, 0.04, 0.6, paint('#4a4f56'), [x - 1.3, 0.72, 0.9]);   // the bagging area
  }
  { const t = canvasTex(1024, 160, (c, w, h) => { c.fillStyle = '#e6a21a'; c.fillRect(0, 0, w, h); c.fillStyle = '#1c1c1c'; c.font = '900 92px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SELF CHECKOUT', w / 2, h / 2 + 4); }); block(sc, 4.4, 0.7, 0.15, paint('#e6a21a'), [6.8, 4.0, -1.3]); plane(sc, 4.4, 0.7, mstd('#fff', { map: t, roughness: 0.7 }), [6.8, 4.0, -1.21]); cyl(sc, 0.05, 3.6, steel, [4.8, 2.2, -1.3]); cyl(sc, 0.05, 3.6, steel, [8.8, 2.2, -1.3]); }
  { const t = canvasTex(512, 96, (c, w, h) => { c.fillStyle = '#2b6cb0'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 56px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ATTENDANT', w / 2, h / 2 + 3); });
    block(sc, 1.6, 1.0, 0.8, paint('#8a7a66'), [8.4, 0.5, 3.4]); block(sc, 1.7, 0.06, 0.9, paint('#5b4a38'), [8.4, 1.03, 3.4]); plane(sc, 1.6, 0.3, mstd('#fff', { map: t }), [8.4, 1.4, 2.98]); }   // the attendant's desk: empty
  // a shopping cart builder (the carts move: they are groups kept in set.dyn)
  const cart = (full) => { const g = new THREE.Group(), m = paint('#b9bec6', { metalness: 0.7, roughness: 0.3 });
    block(g, 0.8, 0.05, 1.1, m, [0, 0.55, 0]); for (const sx of [-1, 1]) block(g, 0.04, 0.5, 1.1, m, [sx * 0.4, 0.82, 0]); for (const sz of [-1, 1]) block(g, 0.8, 0.5, 0.04, m, [0, 0.82, sz * 0.55]);
    for (let i = 0; i < 6; i++) block(g, 0.78, 0.015, 0.015, m, [0, 0.62 + i * 0.07, 0.55]);
    block(g, 0.9, 0.05, 0.05, paint('#d63a2f'), [0, 1.1, 0.62]); for (const sx of [-1, 1]) cyl(g, 0.025, 0.6, m, [sx * 0.42, 0.85, 0.6]);
    for (const [x, z] of [[-0.3, -0.45], [0.3, -0.45], [-0.3, 0.45], [0.3, 0.45]]) cyl(g, 0.07, 0.05, paint('#222'), [x, 0.07, z], { r: [0, 0, Math.PI / 2] });
    if (full) for (let i = 0; i < 7; i++) block(g, 0.22 + (i % 3) * 0.05, 0.3 + (i % 2) * 0.12, 0.2, paint(COLS[i % COLS.length]), [-0.22 + (i % 3) * 0.22, 0.75 + (i % 2) * 0.05, -0.3 + ((i / 3) | 0) * 0.3]);
    g.visible = false; sc.add(g); return g; };
  const fg = new THREE.Group(); { const t = canvasTex(256, 360, (c, w, h) => { c.fillStyle = '#e8503a'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd23a'; c.beginPath(); c.arc(w / 2, h * 0.42, w * 0.3, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = '900 52px Arial Black, Arial'; c.textAlign = 'center'; c.fillText('CRUNCH', w / 2, h * 0.9); });
    block(fg, 0.5, 0.7, 0.16, mstd('#fff', { map: t, roughness: 0.6 }), [0, 0, 0]); } fg.traverse(o => { o.userData.noOutline = true; }); fg.visible = false; sc.add(fg);
  set.mov = { fg, heroCart: cart(true), custCart: cart(true), basket: cart(false), cartC: cart(true) };
  // coupons: a fat stack of paper, and a row of grocery items for the belts
  set.mov.coupons = new THREE.Group(); for (let i = 0; i < 24; i++) block(set.mov.coupons, 0.34, 0.012, 0.22, paint(i % 2 ? '#fff6c8' : '#ffd86b'), [0, 0.01 + i * 0.012, 0], [0, 0.05 * Math.sin(i), 0]); set.mov.coupons.visible = false; sc.add(set.mov.coupons);
  set.items = []; for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3 + (i % 3) * 0.08, 0.22), paint(COLS[i % COLS.length])); b.visible = false; b.castShadow = true; sc.add(b); set.items.push(b); }
  // ---- dressing: signage, produce, freezers, ducts, racks, a corral of carts: the set must look lived-in, never plain boxes
  const poster = (txt, sub, c0, c1, w, h, pos, ry = 0) => { const t = canvasTex(256, Math.round(256 * h / w), (c, W_, H_) => { const g = c.createLinearGradient(0, 0, W_, H_); g.addColorStop(0, c0); g.addColorStop(1, c1); c.fillStyle = g; c.fillRect(0, 0, W_, H_); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 ${Math.round(W_ * 0.2)}px Arial Black, Arial`; c.fillText(txt, W_ / 2, H_ * 0.42); c.font = `700 ${Math.round(W_ * 0.09)}px Arial`; c.fillText(sub, W_ / 2, H_ * 0.7); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(8, 8, W_ - 16, H_ - 16); });
    const g = new THREE.Group(); g.position.set(...pos); g.rotation.y = ry; sc.add(g); block(g, w + 0.1, h + 0.1, 0.05, paint('#2b2b30'), [0, 0, 0]); plane(g, w, h, mstd('#fff', { map: t, roughness: 0.7 }), [0, 0, 0.03]); return g; };
  poster('2 FOR 1', 'FRESH BREAD', '#e08a2b', '#b8481f', 1.4, 1.9, [-8.2, 2.1, Z0 + 0.1]); poster('MILK', 'ONLY 0.99', '#2b7fd0', '#1b3f8a', 1.4, 1.9, [8.2, 2.1, Z0 + 0.1]); poster('FRESH', 'FRUIT & VEG', '#3fa35a', '#1f6b3c', 1.8, 1.2, [X0 + 0.1, 3.3, 5.5], Math.PI / 2); poster('SALE', 'EVERYTHING MUST GO', '#d63a2f', '#7a1a14', 1.8, 1.2, [X1 - 0.1, 3.3, 5.5], -Math.PI / 2);
  for (const [x, z, t1, c0] of [[-5, -3.5, 'AISLE 4', '#1e4f8c'], [0, -3.5, 'AISLE 5', '#1e8c5a'], [5, -3.5, 'AISLE 6', '#8c1e5a']]) { const g = new THREE.Group(); g.position.set(x, 3.8, z); sc.add(g); cyl(g, 0.02, 0.8, steel, [-0.7, 0.4, 0]); cyl(g, 0.02, 0.8, steel, [0.7, 0.4, 0]); poster(t1, 'DAIRY • SNACKS', c0, '#101830', 1.6, 0.7, [x, 3.7, z]); }
  for (let i = 0; i < 3; i++) cyl(sc, 0.16, 20, paint('#9aa1a8', { metalness: 0.6, roughness: 0.4 }), [0, 4.25 - i * 0.02, -3 + i * 3.6], { r: [0, 0, Math.PI / 2] });   // air ducts along the ceiling
  cyl(sc, 0.06, 20, paint('#c9a23a', { metalness: 0.5 }), [0, 4.45, 1.2], { r: [0, 0, Math.PI / 2] });
  // freezer cases along the right wall: a body, glass doors, rows of frozen goods, a glowing sign
  for (let i = 0; i < 2; i++) { const z = -4.6 + i * 2.5, g = new THREE.Group(); g.position.set(X1 - 1.0, 0, z); sc.add(g); block(g, 0.9, 2.2, 2.4, paint('#dfe6ee', { roughness: 0.4 }), [0, 1.1, 0]);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.9, 2.2), new THREE.MeshStandardMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1 })); glass.position.set(-0.45, 1.15, 0); g.add(glass);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 7; j++) block(g, 0.3, 0.26, 0.24, paint(COLS[(i + k + j) % COLS.length]), [-0.18, 0.4 + k * 0.45, -1.0 + j * 0.33]);
    block(g, 0.5, 0.25, 2.3, paint('#fff', { emissive: '#dff3ff', emissiveIntensity: 2 }), [-0.2, 2.25, 0]); }
  // produce stand: wooden crates with fruit
  for (const [x, z] of [[-8.0, 5.8], [-8.0, 4.4], [-6.7, 6.8]]) { block(sc, 1.1, 0.5, 0.9, paint('#9c6a3a', { roughness: 0.9 }), [x, 0.25, z]); for (let i = 0; i < 14; i++) ball(sc, 0.12, paint(['#d63a2f', '#f2a12b', '#6bbf4a', '#e8d03a'][(i + (x < -7 ? 0 : 2)) % 4], { roughness: 0.4 }), [x - 0.4 + (i % 5) * 0.2, 0.62 + (i > 9 ? 0.15 : 0), z - 0.25 + ((i / 5) | 0) * 0.25]); }
  // flowers, trash bins, a security mirror, exit sign, basket stacks, magazine racks at the lanes, a corral of carts by the door
  for (let i = 0; i < 6; i++) { cyl(sc, 0.12, 0.4, paint('#c9d3de'), [6.2 + i * 0.28, 0.2, 6.8]); ball(sc, 0.2, paint(['#e8457a', '#f2c230', '#8a5fd0', '#ff7a3a', '#fff', '#e8457a'][i], { roughness: 0.6 }), [6.2 + i * 0.28, 0.55, 6.8]); }
  for (const x of [-9.3, 9.3]) cyl(sc, 0.3, 0.8, paint('#4a4f56'), [x, 0.4, 7.2]);
  ball(sc, 0.5, paint('#aab6c4', { metalness: 0.9, roughness: 0.08 }), [9.2, 3.9, -5.6], [1, 1, 0.6]); block(sc, 1.2, 0.35, 0.1, paint('#17c964', { emissive: '#17c964', emissiveIntensity: 2.5 }), [0, 4.1, Z1 - 0.1]);
  for (const L of Object.values(LX)) { for (let i = 0; i < 4; i++) block(sc, 0.4, 0.07, 0.3, paint(['#d63a2f', '#2b7fd0'][i % 2]), [L - 1.2, 0.84 + i * 0.075, 2.5]); for (let i = 0; i < 6; i++) block(sc, 0.1, 0.4, 0.28, paint(COLS[(i + 2) % COLS.length]), [L + 0.62, 0.6 + (i % 2) * 0.01, 1.9 + i * 0.12]); }
  for (let i = 0; i < 5; i++) { const c = cart(true); c.visible = true; c.position.set(-8.6, 0, -4.2 + i * 0.5); c.rotation.y = Math.PI / 2 + 0.03 * i; }
  for (let i = 0; i < 8; i++) block(sc, 2.2, 0.01, 0.12, paint('#f2c230'), [-2 + (i % 4) * 4.2, 0.012, 4.2 + ((i / 4) | 0) * 1.0]);   // yellow floor tape
  set.cast = {}; const mkc = (k, look) => set.cast[k] = mk(sc, look);
  mkc('hero', { ...LOOKS.guy, shape: 'bean' }); mkc('cA', { ...LOOKS.w1, shape: 'pear' }); mkc('cB', LOOKS.w2); mkc('cC', LOOKS.w3); mkc('a1', LOOKS.f1); mkc('a2', LOOKS.f2); mkc('a3', LOOKS.f3);
  mkc('b1', { ...LOOKS.f2, body: '#d9677a', hair: 'curly' }); mkc('c1', { ...LOOKS.f1, body: '#6a8f4e', beard: false }); mkc('c2', { ...LOOKS.f3, body: '#8f6ad0', hat: undefined, hair: 'short' }); mkc('k1', { ...LOOKS.w1, body: '#e0b84a' });
  for (const [k, v] of Object.entries(set.mov)) v.name = 'MOV_' + k; set.items.forEach((b, i) => b.name = 'ITEM_' + i);
  const r0 = set.reset; set.reset = () => { r0(); Object.values(set.cast).forEach(g => { g.visible = false; g.userData.card.rotation.z = 0; }); for (const v of Object.values(set.mov)) v.visible = false; set.items.forEach(b => b.visible = false); };
  for (const k of ['lampA', 'lampB', 'lampC']) set.dyn[k].material = set.dyn[k].material.clone();
  // lamps are lit green unless a shot says otherwise; the register and kiosk screens are redrawn by SCR()
  set.onMood = () => {};
});
// Rick's-Clips look: a thin dark outline around every prop. A black back-face copy of the mesh, scaled up a little about its centre (robust on boxes with hard normals).
function outlineProps(root, t = 0.035) {
  const mat = new THREE.MeshBasicMaterial({ color: '#17120f', side: THREE.BackSide, fog: false }), list = [], ws = new THREE.Vector3(), sz = new THREE.Vector3(), ct = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isMesh && o.geometry && !o.userData.noOutline && o.material?.isMeshStandardMaterial && !o.material.transparent) list.push(o); });
  for (const o of list) {
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox; bb.getSize(sz); bb.getCenter(ct); o.getWorldScale(ws);
    const wd = [sz.x * ws.x, sz.y * ws.y, sz.z * ws.z]; if (Math.max(...wd) > 5 || Math.max(...wd) < 0.12 || Math.min(...wd) < 1e-3) continue;
    const s = [0, 1, 2].map(i => Math.min(1.6, 1 + 2 * t / wd[i])), ol = new THREE.Mesh(o.geometry, mat);
    ol.scale.set(...s); ol.position.set(ct.x * (1 - s[0]), ct.y * (1 - s[1]), ct.z * (1 - s[2])); ol.castShadow = ol.receiveShadow = false; ol.raycast = () => {}; ol.userData.noOutline = true; ol.renderOrder = -1; o.add(ol); (root.userData.hulls ??= []).push(ol);
  }
}
outlineProps(SETS.supermarket.scene);
// four-point star glints on shiny things (the references mark metal, glass and gold with them), flickering for a few frames at a time
{ const t = canvasTex(128, 128, (c, w, h) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 56); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(64, 2); c.lineTo(69, 59); c.lineTo(126, 64); c.lineTo(69, 69); c.lineTo(64, 126); c.lineTo(59, 69); c.lineTo(2, 64); c.lineTo(59, 59); c.closePath(); c.fill(); });
  const set = SETS.supermarket; set.glints = []; const pts = [[-6, 3.3, -1.4], [-2.2, 3.3, -1.4], [1.6, 3.3, -1.4], [-6, 1.1, 0.9], [-2.2, 1.1, 0.9], [1.6, 1.1, 0.9], [5.6, 2.1, 0.5], [8.0, 2.1, 0.5], [9.0, 2.4, -2.2], [9.0, 2.4, -4.6], [-4.8, 1.1, -0.2], [-1.0, 1.1, -0.2], [2.8, 1.1, -0.2], [9.2, 3.9, -5.6]];
  pts.forEach((p, i) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, fog: false })); sp.position.set(...p); sp.userData.ph = i * 1.7; set.scene.add(sp); set.glints.push(sp); });
  set.frame = T => { for (const sp of set.glints) { const k = (T * 1.3 + sp.userData.ph) % 3, s2 = k < 0.4 ? Math.sin(Math.PI * k / 0.4) : 0; sp.scale.setScalar(0.05 + 0.5 * s2); sp.visible = s2 > 0.02; } }; }
SETS.supermarket.ceilObjs = []; SETS.supermarket.scene.updateMatrixWorld(true); { const bb = new THREE.Box3(); SETS.supermarket.scene.children.forEach(o => { bb.setFromObject(o); if (bb.min.y > 4.2 && bb.max.y < 5) SETS.supermarket.ceilObjs.push(o); }); }   // ceiling + light panels: hidden in top-down shots
// ================================================================ the floor plan: a diagram of the store with the shopper's trail, in the references' "explain it with a map" manner
const PLAN_LANES = { A: -2.6, B: 0, C: 2.6 };
makeSet('plan', (set, sc) => {
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) }; addMoodLights(set, sc, win);
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), mstd('#1f9d94', { roughness: 0.9 })); bg.rotation.x = -Math.PI / 2; bg.position.y = -0.2; bg.receiveShadow = true; sc.add(bg);
  const tex = canvasTex(900, 1300, () => {}); const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 13), mstd('#fff', { map: tex, roughness: 0.8 })); board.rotation.x = -Math.PI / 2; board.receiveShadow = true; sc.add(board);
  block(sc, 9.3, 0.25, 13.3, paint('#1d1d1d'), [0, -0.13, 0]);
  set.cast = {}; set.redraw = (st = {}) => { drawPlan(tex.image.getContext('2d'), 900, 1300, st); tex.needsUpdate = true; }; set.redraw({});
});
function drawPlan(c, w, h, st) {
  const X = x => 450 + x * 100, Z = z => 650 + z * 100, ink = '#1d1d1d', cream = '#fff1d0';
  c.fillStyle = cream; c.fillRect(0, 0, w, h); c.lineJoin = c.lineCap = 'round';
  const box = (x, z, bw, bh, fill, lw = 8) => { c.fillStyle = fill; c.strokeStyle = ink; c.lineWidth = lw; c.beginPath(); c.roundRect(X(x) - bw / 2, Z(z) - bh / 2, bw, bh, 14); c.fill(); c.stroke(); };
  c.strokeStyle = ink; c.lineWidth = 16; c.strokeRect(30, 30, w - 60, h - 60);
  for (let i = 0; i < 7; i++) box(-3.6 + i * 1.2, -5.6, 90, 54, ['#e24a3b', '#f2b134', '#3d8fd1', '#4fb36b', '#9b5fc0', '#e9772e', '#17a3a3'][i]);   // shelves along the back wall
  box(3.6, 1.6, 150, 200, '#f5c230'); c.fillStyle = ink; c.font = '900 34px Arial Black, Arial'; c.textAlign = 'center'; c.fillText('SELF', X(3.6), Z(1.6) - 6); c.fillText('CHECKOUT', X(3.6), Z(1.6) + 34);
  box(-3.5, 4.6, 190, 80, '#3d8fd1'); c.fillStyle = '#fff'; c.font = '800 26px Arial'; c.fillText('ATTENDANT', X(-3.5), Z(4.6) + 9);
  box(0, 6.1, 360, 70, '#4fb36b'); c.fillStyle = '#fff'; c.font = '900 34px Arial Black, Arial'; c.fillText('ENTRANCE', X(0), Z(6.1) + 12);
  for (const [k, lx] of Object.entries(PLAN_LANES)) {
    const hot = st.hot === k, n = st.counts?.[k] ?? 0;
    box(lx, -0.7, 120, 300, hot ? '#ffe27a' : '#e9e4d6', hot ? 14 : 8); box(lx + 0.9, -1.9, 70, 70, '#8c9096');
    c.fillStyle = '#1e4f8c'; c.strokeStyle = ink; c.lineWidth = 8; c.beginPath(); c.arc(X(lx), Z(-3.4) + 10, 38, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.font = '900 48px Arial Black, Arial'; c.fillText({ A: '1', B: '2', C: '3' }[k], X(lx), Z(-3.4) + 27);
    for (let i = 0; i < n; i++) { const px = X(lx), pz = Z(1.4 + i * 0.95); c.fillStyle = ['#a98cd6', '#70b788', '#eaa066'][i % 3]; c.strokeStyle = ink; c.lineWidth = 7; c.beginPath(); c.arc(px, pz, 28, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff1d0'; c.beginPath(); c.arc(px, pz - 34, 22, 0, 7); c.fill(); c.stroke(); }   // the queue: a coloured body and a pale head each
    if (st.badge?.[k] !== undefined) { const bx = X(lx) + 80, bz = Z(0.6); c.fillStyle = st.badge[k] === 0 ? '#4fb36b' : '#e24a3b'; c.strokeStyle = ink; c.lineWidth = 8; c.beginPath(); c.arc(bx, bz, 52, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.font = '900 64px Arial Black, Arial'; c.fillText(String(st.badge[k]), bx, bz + 22); }
  }
  if (st.trail?.length > 1) { c.strokeStyle = '#d63a2f'; c.lineWidth = 14; c.setLineDash([26, 22]); c.beginPath(); st.trail.forEach(([x, z], i) => i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))); c.stroke(); c.setLineDash([]); }
  if (st.hero) { const [hx, hz] = st.hero; c.fillStyle = '#2f7f86'; c.strokeStyle = ink; c.lineWidth = 8; c.beginPath(); c.arc(X(hx), Z(hz), 36, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff1d0'; c.beginPath(); c.arc(X(hx), Z(hz) - 44, 28, 0, 7); c.fill(); c.stroke(); c.fillStyle = ink; c.beginPath(); c.arc(X(hx) - 9, Z(hz) - 48, 4, 0, 7); c.arc(X(hx) + 9, Z(hz) - 48, 4, 0, 7); c.fill(); }
}
// ================================================================ the prop-insert stage: a prop close-up on a bold coloured backdrop (the references cut to these for every idea)
makeSet('insert', (set, sc) => {
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.morning }) }; addMoodLights(set, sc, win);
  const dots = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.13)'; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { c.beginPath(); c.arc(x * 16 + 8 + (y % 2) * 8, y * 16 + 8, 3.2, 0, 7); c.fill(); } }); dots.wrapS = dots.wrapT = THREE.RepeatWrapping; dots.repeat.set(6, 4);
  const bgMat = new THREE.MeshStandardMaterial({ color: '#f2b134', map: dots, roughness: 1 }); const bg = new THREE.Mesh(new THREE.PlaneGeometry(40, 26), bgMat); bg.position.set(0, 6, -7); sc.add(bg);
  const floorMat = new THREE.MeshStandardMaterial({ color: '#fff1d0', roughness: 0.9 }); const fl = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.3, 64), floorMat); fl.position.y = -0.15; fl.receiveShadow = true; sc.add(fl);
  set.bgMat = bgMat; set.floorMat = floorMat; set.cast = {}; set.groups = {}; const G = n => { const g = new THREE.Group(); g.visible = false; sc.add(g); set.groups[n] = g; return g; };
  const steel = paint('#c9ced4', { metalness: 0.6, roughness: 0.35 }), dark = paint('#2b2f36', { roughness: 0.6 });
  const tx = (w, h, fn) => mstd('#fff', { map: canvasTex(w, h, fn), roughness: 0.7 });
  // price-check lamp: a pole with a big red bulb, a sign, a hand scanner
  { const g = G('lamp'); cyl(g, 0.12, 3.4, steel, [0, 1.7, 0]); cyl(g, 0.7, 0.2, dark, [0, 0.1, 0]); const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.75, 32, 24), new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff3b2f', emissiveIntensity: 2.2, roughness: 0.3 })); bulb.position.y = 3.9; g.add(bulb); set.bulb = bulb;
    cyl(g, 0.3, 0.4, steel, [0, 3.35, 0]); block(g, 2.8, 0.9, 0.14, dark, [0, 5.0, 0]); plane(g, 2.6, 0.75, tx(512, 150, (c, w, h) => { c.fillStyle = '#ffd23a'; c.fillRect(0, 0, w, h); c.fillStyle = '#1d1d1d'; c.font = '900 84px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PRICE CHECK', w / 2, h / 2 + 6); }), [0, 5.0, 0.09]);
    const gun = new THREE.Group(); gun.position.set(1.8, 0.9, 0.5); g.add(gun); block(gun, 0.5, 0.9, 0.35, paint('#e24a3b'), [0, 0.45, 0]); block(gun, 0.45, 0.28, 0.7, dark, [0, 1.0, 0.1]); plane(gun, 0.4, 0.18, new THREE.MeshBasicMaterial({ color: '#ff3b2f' }), [0, 1.0, 0.46]); }
  // coupons: a fat stack of printed paper
  { const g = G('coupons'), ct = mstd('#fff', { roughness: 0.8, map: canvasTex(256, 128, (c, w, h) => { c.fillStyle = '#fff6c8'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d63a2f'; c.lineWidth = 6; c.setLineDash([14, 10]); c.strokeRect(8, 8, w - 16, h - 16); c.setLineDash([]); c.fillStyle = '#d63a2f'; c.font = '900 44px Arial Black, Arial'; c.textAlign = 'center'; c.fillText('SAVE 20¢', w / 2, 62); c.fillStyle = '#1d1d1d'; c.font = '700 20px Arial'; c.fillText('ON ANY TWO ITEMS', w / 2, 96); }) });
    for (let i = 0; i < 90; i++) block(g, 2.2, 0.025, 1.1, i % 7 === 0 ? paint('#ffd86b') : ct, [Math.sin(i * 1.7) * 0.05, 0.02 + i * 0.026, Math.cos(i * 2.3) * 0.04], [0, Math.sin(i * 0.9) * 0.05, 0]);
    set.fly = []; for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.02, 1.1), ct); p.userData.k = i; g.add(p); set.fly.push(p); } }
  // self-checkout kiosk with a big screen
  { const g = G('kiosk'); block(g, 2.6, 3.6, 1.4, paint('#e9e7e1', { roughness: 0.5 }), [0, 1.8, 0]); block(g, 2.2, 0.3, 1.6, steel, [0, 3.75, 0.0]);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.5), new THREE.MeshBasicMaterial({ map: canvasTex(400, 300, () => {}), toneMapped: false })); scr.position.set(0, 2.7, 0.72); scr.rotation.x = -0.1; g.add(scr); set.kscr = scr;
    block(g, 2.2, 0.12, 1.0, dark, [0, 1.3, 0.75]); plane(g, 1.9, 0.7, new THREE.MeshBasicMaterial({ color: '#2a2f38' }), [0, 1.37, 0.76], [-Math.PI / 2, 0, 0]); plane(g, 1.7, 0.03, new THREE.MeshBasicMaterial({ color: '#ff3b2f' }), [0, 1.38, 0.76], [-Math.PI / 2, 0, 0]);
    for (let i = 0; i < 12; i++) block(g, 0.28, 0.1, 0.28, paint('#5a606a'), [-0.5 + (i % 3) * 0.5, 0.75, 0.75 + 0.0], [0, 0, 0]).position.set(-0.5 + (i % 3) * 0.5, 0.95 + Math.floor(i / 3) * 0.0, 0.75 + (Math.floor(i / 3) - 1.5) * 0.0);
    block(g, 0.8, 0.5, 0.2, paint('#17a3a3'), [-0.8, 0.5, 0.75]); block(g, 0.9, 0.04, 0.4, dark, [0.7, 0.5, 0.8]); }
  // register: counter, screen, scanner window, key grid, receipt
  { const g = G('register'); block(g, 4.0, 1.2, 1.8, paint('#e8e6df', { roughness: 0.6 }), [0, 0.6, 0]); block(g, 4.0, 0.08, 1.8, steel, [0, 1.24, 0]);
    block(g, 1.5, 1.2, 0.18, dark, [0.5, 2.1, -0.3]); const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.95), new THREE.MeshBasicMaterial({ map: canvasTex(400, 290, () => {}), toneMapped: false })); scr.position.set(0.5, 2.1, -0.2); g.add(scr); set.rscr = scr;
    block(g, 0.8, 0.05, 0.6, dark, [-1.2, 1.3, 0.1]); plane(g, 0.6, 0.4, new THREE.MeshBasicMaterial({ color: '#7fe0ff' }), [-1.2, 1.335, 0.1], [-Math.PI / 2, 0, 0]);
    for (let i = 0; i < 20; i++) block(g, 0.16, 0.05, 0.12, paint(i % 5 === 4 ? '#e24a3b' : '#5a606a'), [0.0 + (i % 5) * 0.2, 1.3, 0.55 + Math.floor(i / 5) * 0.16]);
    block(g, 0.5, 0.35, 0.4, dark, [1.6, 1.45, 0.2]); const rc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.4, 20), mstd('#fffdf0')); rc.rotation.z = Math.PI / 2; rc.position.set(1.6, 1.9, 0.2); g.add(rc); block(g, 0.4, 0.9, 0.02, mstd('#fffdf0'), [1.6, 1.8, 0.5], [-0.3, 0, 0]); }
  set.show = (name, bg, floor = '#fff1d0') => { for (const [k, g] of Object.entries(set.groups)) g.visible = k === name; bgMat.color.set(bg); floorMat.color.set(floor); };
  set.reset = ((r0) => () => { r0(); for (const g of Object.values(set.groups)) g.visible = false; })(set.reset);
});
outlineProps(SETS.insert.scene);
// ================================================================ the car park at dusk: where the film starts
makeSet('lot', (set, sc) => {
  const win = { mat: new THREE.MeshBasicMaterial({ map: SKY.night }) }; addMoodLights(set, sc, win);
  const sky = canvasTex(1024, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3a2a7a'); g.addColorStop(0.3, '#a24a9a'); g.addColorStop(0.45, '#ff8a5a'); g.addColorStop(0.5, '#ffc27a'); g.addColorStop(1, '#2a1f40'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,230,200,.6)'; for (let i = 0; i < 18; i++) { c.beginPath(); c.ellipse(Math.random() * w, 60 + Math.random() * 130, 80 + Math.random() * 90, 14 + Math.random() * 12, 0, 0, 7); c.fill(); } });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 40, 20), new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false })); dome.renderOrder = -10; sc.add(dome);
  const asph = mstd('#3a3d4a', { roughness: 0.95 }); const gr = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), asph); gr.rotation.x = -Math.PI / 2; gr.receiveShadow = true; sc.add(gr);
  for (let i = 0; i < 9; i++) block(sc, 0.14, 0.02, 3.6, paint('#f5f0e0'), [-9 + i * 2.8, 0.015, 3.5]);   // bay lines
  // the shop front
  block(sc, 26, 7.5, 7, paint('#e9d9b0'), [0, 3.75, -9]); block(sc, 26.2, 1.6, 7.2, paint('#d63a2f'), [0, 6.7, -9]); block(sc, 26.2, 0.3, 7.3, paint('#fff1d0'), [0, 5.7, -9]);
  plane(sc, 13, 1.7, new THREE.MeshBasicMaterial({ map: canvasTex(1024, 134, (c, w, h) => { c.fillStyle = '#d63a2f'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 104px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SUPER  MART', w / 2, h / 2 + 6); }), toneMapped: false }), [0, 6.7, -5.38]);
  for (const x of [-6, 6]) block(sc, 6, 3.6, 0.15, new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#ffcf70', emissiveIntensity: 1.4 }), [x, 2.4, -5.45]);   // lit windows
  for (const x of [-1.2, 1.2]) block(sc, 2.2, 3.4, 0.15, new THREE.MeshStandardMaterial({ color: '#cfeaff', emissive: '#9fd8ff', emissiveIntensity: 1.0, roughness: 0.1 }), [x, 1.9, -5.4]);   // the doors
  block(sc, 6, 0.3, 2.2, paint('#d63a2f'), [0, 3.9, -4.4]);   // the canopy over the doors
  for (const x of [-10, -3, 4, 11]) { cyl(sc, 0.1, 6.5, paint('#3a3d4a'), [x, 3.25, 1]); block(sc, 1.5, 0.15, 0.4, paint('#3a3d4a'), [x + 0.55, 6.5, 1]); block(sc, 0.9, 0.1, 0.3, new THREE.MeshStandardMaterial({ color: '#fff3c0', emissive: '#ffd070', emissiveIntensity: 3 }), [x + 0.7, 6.42, 1]); }
  // cars
  const car = (x, z, ry, col) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; sc.add(g); const body = paint(col, { roughness: 0.35, metalness: 0.3 });
    const b = new THREE.Mesh(new RoundedBoxGeometry(4.2, 1.0, 1.9, 4, 0.18), body); b.position.y = 0.85; b.castShadow = true; g.add(b); const cab = new THREE.Mesh(new RoundedBoxGeometry(2.3, 0.85, 1.7, 4, 0.2), body); cab.position.set(-0.2, 1.65, 0); cab.castShadow = true; g.add(cab);
    plane(g, 2.0, 0.55, new THREE.MeshStandardMaterial({ color: '#cfeaff', roughness: 0.05, metalness: 0.4 }), [-0.2, 1.68, 0.86]); plane(g, 2.0, 0.55, new THREE.MeshStandardMaterial({ color: '#cfeaff', roughness: 0.05, metalness: 0.4 }), [-0.2, 1.68, -0.86], [0, Math.PI, 0]);
    for (const [wx, wz] of [[-1.3, 0.95], [1.3, 0.95], [-1.3, -0.95], [1.3, -0.95]]) { cyl(g, 0.42, 0.3, paint('#17171a'), [wx, 0.42, wz], { r: [Math.PI / 2, 0, 0] }); cyl(g, 0.22, 0.32, paint('#c9ced4', { metalness: 0.8 }), [wx, 0.42, wz], { r: [Math.PI / 2, 0, 0] }); }
    for (const z2 of [-0.6, 0.6]) block(g, 0.1, 0.2, 0.4, new THREE.MeshStandardMaterial({ color: '#fff3c0', emissive: '#ffe08a', emissiveIntensity: 2 }), [2.1, 0.95, z2]); return g; };
  car(-11, -1, 0.1, '#2f7fd1'); car(-8, 1.5, 0.15, '#e24a3b'); car(9, 0.5, -0.1, '#4fb36b'); car(12.5, -1.5, 0.05, '#f2b134');   // parked off to the sides, the walk to the doors stays clear
  // cart corral
  for (let i = 0; i < 5; i++) { const g = new THREE.Group(); g.position.set(5 + i * 0.4, 0, -2.4); g.rotation.y = 0.1; sc.add(g); const m = paint('#b9bec6', { metalness: 0.7, roughness: 0.3 }); block(g, 0.8, 0.05, 1.1, m, [0, 0.55, 0]); for (const sx of [-1, 1]) block(g, 0.04, 0.5, 1.1, m, [sx * 0.4, 0.82, 0]); for (const sz of [-1, 1]) block(g, 0.8, 0.5, 0.04, m, [0, 0.82, sz * 0.55]); block(g, 0.9, 0.05, 0.05, paint('#d63a2f'), [0, 1.1, 0.62]); }
  set.cast = { hero: mk(sc, LOOKS.guy) };
});
outlineProps(SETS.lot.scene);
const SCR = (m, lines, bg = '#183d5c', fg = '#9fe0ff', big = false) => { const t = m.material.map, c = t.image.getContext('2d'), w = t.image.width, h = t.image.height; c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; lines.forEach((l, i) => { c.font = `800 ${big ? Math.round(h * 0.2) : Math.round(h * 0.14)}px Arial`; c.fillText(l, w / 2, h * (0.5 + (i - (lines.length - 1) / 2) * (big ? 0.28 : 0.2))); }); t.needsUpdate = true; };
const LAMP = (m, col) => { m.material.color.set(col); m.material.emissive.set(col); };

const ROOMB = { bedroom: [-6, 6, -4.5, 4.5], restaurant: [-7, 7, -4.5, 4.5], kitchen: [-7, 7, -4.5, 4.5], living: [-7, 7, -4.5, 4.5], den: [-5.5, 5.5, -4.5, 4.5], street: [-10, 10, -4.5, 9], hall: [-9, 9, -3.2, 3.2], supermarket: [-10, 10, -6.5, 15] };
const FILL = { imag_sofa: 1.4, imag_sofa_teal: 1.4, imag_armchair: 1.5, imag_coffee_table: 0.9, imag_bookshelf: 2.7, imag_tv_unit: 1.4, imag_vase: 0.9, imag_floor_lamp: 2.1, imag_planter: 1.0, imag_stove: 1.5, imag_hydrant: 0.9, imag_trash_can: 1.1, imag_street_lamp: 4.5, potted_plant_01: 2.0, drawer_cabinet: 1.8, painted_wooden_cabinet: 2.0, dining_table: 1.0, dining_chair_02: 1.35 };
function fillVoid(name, sc) {
  const [x0, x1, z0, z1] = ROOMB[name], out = name === 'street', names = Object.keys(FILL).filter(n => MODELS[n] && (out || (n !== 'imag_street_lamp' && n !== 'imag_hydrant')));
  floorPlane(sc, paint(out ? '#454850' : '#4a3a2c', { roughness: 1 }), -160, 160, -160, 160, -0.04);   // ground to the horizon under and around the set
  let sd = name.length * 977; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647; let n = 0;
  for (let i = 0; i < 160 && n < 56; i++) { const r = 10 + rnd() * 70, a = rnd() * Math.PI * 2, x = (x0 + x1) / 2 + Math.cos(a) * r * 1.4, z = (z0 + z1) / 2 + Math.sin(a) * r; if (x > x0 - 2.5 && x < x1 + 2.5 && z > z0 - 2.5 && z < z1 + 2.5) continue;
    const k = names[Math.floor(rnd() * names.length)], m = prop(k, sc, x, z, FILL[k] * (1.5 + rnd() * 1.2), rnd() * Math.PI * 2); m.traverse(o => { if (o.isMesh) o.castShadow = false; }); n++; }
}
// every room gets its fourth wall: the camera may stand anywhere inside, so the "front" is a dressed wall, never an opening onto nothing
const WALLM = { kitchen: SURF.wallBlue, bedroom: SURF.wallBeige, restaurant: SURF.wallBeige, living: SURF.wallBlue, den: SURF.wallBlue, supermarket: SURF.wallBeige };
function enclose(name, set) {
  const [x0, x1, z0, z1] = ROOMB[name], H = 4.4, cx = (x0 + x1) / 2, sc = set.front = new THREE.Group(); sc.name = 'FRONT'; set.scene.add(sc);   // grouped, so a close-up that stands outside can hide it { const fm = WALLM[name].clone(); fm.side = THREE.FrontSide; wallRect(sc, fm, x1, z1, x0, z1, 0, H, 0); }   // one-sided: a close-up camera that sits outside it sees through, not a wall's back
  const dx = name === 'den' ? 2.8 : -3.4, dm = paint('#8a5a36', { roughness: 0.5 });   // a door, framed, with a brass handle
  block(sc, 1.5, 3.2, 0.08, dm, [dx, 1.6, z1 - 0.06]); block(sc, 1.7, 0.12, 0.16, TRIM, [dx, 3.28, z1 - 0.08]); for (const s of [-1, 1]) block(sc, 0.1, 3.3, 0.16, TRIM, [dx + s * 0.8, 1.65, z1 - 0.08]); cyl(sc, 0.05, 0.1, brass(), [dx + 0.55, 1.5, z1 - 0.14], { r: [Math.PI / 2, 0, 0] });
  prop('imag_frame', sc, cx + 1.8, z1 - 0.05, 1.1, Math.PI, 1.9); prop('imag_frame', sc, cx + 3.2, z1 - 0.05, 0.9, Math.PI, 2.0);
  prop('imag_bookshelf', sc, cx - 0.2, z1 - 0.3, 2.5, Math.PI); prop('potted_plant_01', sc, dx + 1.6, z1 - 0.6, 1.8, 0.5); prop('imag_floor_lamp', sc, cx + 4.4, z1 - 0.5, 2.0);
}
for (const [name, set] of Object.entries(SETS)) if (ROOMB[name]) { if (name === 'supermarket') continue; if (WALLM[name]) enclose(name, set); fillVoid(name, set.scene); }
// sky dome for the street: warm gradient, sun glow, soft clouds, a haze of far hills (no more flat colour above the buildings)
{ const tex = canvasTex(1024, 512, (g, W_, H_) => {
    const gr = g.createLinearGradient(0, 0, 0, H_); gr.addColorStop(0, '#2f68c0'); gr.addColorStop(0.36, '#6f9fdc'); gr.addColorStop(0.45, '#cfd6e4'); gr.addColorStop(0.5, '#f6b070'); gr.addColorStop(1, '#c47f55'); g.fillStyle = gr; g.fillRect(0, 0, W_, H_);
    const sg = g.createRadialGradient(W_ * 0.3, H_ * 0.46, 4, W_ * 0.3, H_ * 0.46, 150); sg.addColorStop(0, 'rgba(255,240,200,1)'); sg.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = sg; g.fillRect(0, 0, W_, H_);
    let r = 7; const rn = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) { const cx = rn() * W_, cy = H_ * (0.22 + rn() * 0.24), n = 7 + (rn() * 7 | 0); for (let j = 0; j < n; j++) { const rr = 14 + rn() * 34; g.fillStyle = `rgba(255,${240 + (rn() * 15 | 0)},${225 + (rn() * 30 | 0)},0.55)`; g.beginPath(); g.ellipse(cx + (j - n / 2) * 24, cy + rn() * 10, rr * 1.8, rr * 0.7, 0, 0, 7); g.fill(); } }
    g.fillStyle = 'rgba(150,130,150,0.55)'; g.beginPath(); g.moveTo(0, H_); for (let x = 0; x <= W_; x += 16) g.lineTo(x, H_ * 0.5 - 26 * Math.abs(Math.sin(x * 0.011)) - 12 * Math.sin(x * 0.05)); g.lineTo(W_, H_); g.fill();
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(420, 48, 24), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false })); dome.renderOrder = -10;  SETS.street.scene.add(dome); SETS.street.sky = dome; }
// the city: both sides of the street are lined with buildings, a skyline stands behind them
{ const sc = SETS.street.scene, [, , z0] = ROOMB.street, BR2 = brickMaps(THREE); let sd = 91; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const win = new THREE.MeshStandardMaterial({ color: '#2f4458', roughness: 0.25, metalness: 0.2 }), lit = new THREE.MeshStandardMaterial({ color: '#ffe2a8', emissive: '#ffb860', emissiveIntensity: 1.2, roughness: 0.4 });
  const bm = (col, rx, ry) => { const m = BR2.map.clone(), b = BR2.bump.clone(); for (const t of [m, b]) { t.repeat.set(rx, ry); t.needsUpdate = true; } return new THREE.MeshStandardMaterial({ color: col, map: m, bumpMap: b, bumpScale: 2, roughness: 0.92 }); };
  const COLS = ['#c9906a', '#d9c3a0', '#a9b4c0', '#c8644a', '#b8a58a', '#9fb0a0', '#d4a8a0'];
  const bld = (cx, cz, w, d, h, face) => { const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = { '+z': 0, '-z': Math.PI, '+x': Math.PI / 2, '-x': -Math.PI / 2 }[face]; sc.add(g);   // local +z is the street face
    const col = COLS[Math.floor(rnd() * COLS.length)]; block(g, w, h, d, bm(col, w / 1.6, h / 1.6), [0, h / 2, 0]); block(g, w + 0.3, 0.26, d + 0.3, TRIM, [0, h + 0.1, 0]); block(g, w + 0.1, 0.5, d + 0.1, paint('#3a3f48', { roughness: 0.7 }), [0, 0.25, 0]);
    const cols = Math.max(1, Math.floor(w / 1.5)), fl = Math.max(2, Math.floor((h - 1.2) / 1.7)); for (let f = 0; f < fl; f++) for (let c = 0; c < cols; c++) { const x = -w / 2 + (c + 0.5) * w / cols, y = f === 0 ? 1.3 : 1.2 + f * 1.7, on = rnd() < 0.45;
      block(g, 0.95, 1.15, 0.1, TRIM, [x, y, d / 2 + 0.02]); const p = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.95), on ? lit : win); p.position.set(x, y, d / 2 + 0.085); g.add(p); block(g, 1.1, 0.07, 0.22, TRIM, [x, y - 0.62, d / 2 + 0.1]); }
    if (rnd() < 0.6) block(g, 1.2, 0.8, 1.0, paint('#7a7f86', { roughness: 0.8 }), [(rnd() - 0.5) * w * 0.5, h + 0.62, 0]); return g; };
  for (let x = 12; x < 44; x += 5.2) for (const sg of [-1, 1]) bld(sg * (x + rnd()), z0 - 2.3, 4.6 + rnd() * 1.2, 4, 6 + rnd() * 9, '+z');   // the restaurant's side of the street, further out
  for (let x = -40; x < 42; x += 5.6) bld(x + rnd(), 17, 5 + rnd(), 4, 6 + rnd() * 10, '-z');   // the far side of the street, behind the camera
  const tower = new THREE.MeshStandardMaterial({ color: '#8f9db0', roughness: 0.5, emissive: '#ffcf80', emissiveIntensity: 0.25, emissiveMap: canvasTex(256, 512, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); for (let y = 8; y < h; y += 22) for (let x = 8; x < w; x += 28) if (Math.abs(Math.sin(x * 7.1 + y * 3.3)) > 0.45) { c.fillStyle = '#ffd890'; c.fillRect(x, y, 14, 12); } }) });
  for (let i = 0; i < 9; i++) block(sc, 6 + rnd() * 4, 16 + rnd() * 14, 6, tower, [-48 + i * 12 + rnd() * 4, 12, z0 - 24 - rnd() * 8]);
  const road = paint('#4a4d55', { roughness: 0.95 }), walk = paint('#b9b4aa', { roughness: 0.9 }); block(sc, 90, 0.04, 8.4, road, [0, -0.02, 8.6]); block(sc, 90, 0.05, 2.8, walk, [0, 0, 14.2]); block(sc, 60, 0.05, 3.6, walk, [-40, 0, z0 + 1.8]); block(sc, 60, 0.05, 3.6, walk, [40, 0, z0 + 1.8]); block(sc, 60, 0.04, 9.6, road, [-40, -0.02, 4.0]); block(sc, 60, 0.04, 9.6, road, [40, -0.02, 4.0]);
  for (const x of [-9, -4, 3, 8]) prop('imag_street_lamp', sc, x, 13.2, 4.5);
}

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
    camera.position.x += 0.004 * hx; camera.position.y += 0.003 * hy; camera.rotateZ(0.002 * hr); if (s.roll) camera.rotateZ(s.roll(p));
    camera.fov *= 1 - 0.07 * smooth(p) + 0; camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();
  { // framing rule: a head whose centre rides near or beyond the top edge is brought back (the camera rises, then the lens widens). A close-up that holds the face is left alone.
    const hv = new THREE.Vector3(), ws = new THREE.Vector3(); let guard = 0, worst;
    do { worst = -9; for (const g of live) { if (!g.visible) continue; const u = g.userData; u.head.getWorldPosition(hv); hv.project(camera); if (hv.z < 1 && Math.abs(hv.x) < 1.2) worst = Math.max(worst, hv.y); }
      if (worst > 0.8 && worst < 9) { camera.position.y += 0.14; if (guard % 6 === 5) { camera.fov = Math.min(camera.fov * 1.05, 70); camera.updateProjectionMatrix(); } camera.updateMatrixWorld(); } else break; } while (++guard < 48);
  }
  if (set.mov?.fg && s.fg) { const f = set.mov.fg, d = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3(); camera.getWorldDirection(d); r.setFromMatrixColumn(camera.matrixWorld, 0); u.setFromMatrixColumn(camera.matrixWorld, 1);
    f.visible = true; f.position.copy(camera.position).addScaledVector(d, 1.15).addScaledVector(r, s.fg[0]).addScaledVector(u, s.fg[1]); f.quaternion.copy(camera.quaternion); f.rotateZ(s.fg[2] ?? 0.35); f.rotateY(0.4); f.updateMatrixWorld(true); }
  camera.getWorldDirection(_h); const camYaw = Math.atan2(-_h.x, -_h.z);
  for (const g of live) g.userData.cl = set.cardLight?.(T) ?? null;
  for (const g of live) if (set.key) {   // shading on each card follows the set's key light, as seen from this camera
    g.userData.head.getWorldPosition(_wp); _k.copy(set.key).sub(_wp).transformDirection(camera.matrixWorldInverse);
    const l = Math.hypot(_k.x, _k.y) || 1; g.userData.light = window.NODRAW ? [-0.6, 0.8] : [_k.x / l, Math.max(0.2, _k.y / l)];   // Cycles/EEVEE light the cards themselves: a fixed baked light makes the card depend on the pose only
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
  if (set.front) set.front.visible = !s.tight;
  if (set.ceilObjs) for (const o of set.ceilObjs) o.visible = !s.topdown;
  { const hs = set.scene.userData.hulls; if (hs) { const cp = camera.position, wp = new THREE.Vector3(); for (const h of hs) { h.getWorldPosition(wp); h.visible = wp.distanceToSquared(cp) > 1.4; } } }   // a hull seen from inside would black out the lens
  updateLOD(set.scene);
  target.rp.scene = target.ao.scene = set.scene;
  renderer.shadowMap.needsUpdate = true;
  if (!window.NODRAW) target.render();   // the Cycles export only needs the scene state, not a GPU/SwiftShader picture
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

// ---------------------------------------------------------------- timing: audio/words.json (align.py from the real voice; estimate.mjs for previews)
const WJ = await fetch('./audio/words.json').then(r => r.json());
const DURATION = WJ.duration, LINES_T = WJ.lines;
const A = (line, fr = 0) => LINES_T[line][0] + fr * (LINES_T[line][1] - LINES_T[line][0]);   // a point inside a script line
const typed = (str, t0, t1, T) => str.slice(0, Math.round(str.length * clamp01((T - t0) / Math.max(t1 - t0, 0.01))));

// ---------------------------------------------------------------- the phone: a prop with a live screen
const APP = 'gramr', ME = 'ben_92', HER = 'maya.l';
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
function avatar(c, x, y, r, col, ring = 0, pulse = 0) {
  if (ring) { const g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, '#feda75'); g.addColorStop(.5, '#d62976'); g.addColorStop(1, '#4f5bd5'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r + 4 + 2 * pulse, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r + 1.5, 0, 7); c.fill(); }
  c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.arc(x, y - r * .18, r * .34, 0, 7); c.fill(); c.beginPath(); c.arc(x, y + r * .72, r * .58, Math.PI, 0); c.fill();
}
function heart(c, x, y, s, fill, line) {
  c.save(); c.translate(x, y); c.scale(s, s); c.beginPath(); c.moveTo(0, 6); c.bezierCurveTo(-14, -4, -8, -16, 0, -8); c.bezierCurveTo(8, -16, 14, -4, 0, 6); c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = 1.6 / s * s; c.stroke(); } c.restore();
}
function photo(c, x, y, w, h, old) {   // the five-year-old photo: a sunset beach with a figure on it (drawn, never a real picture)
  const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, old ? '#f0b774' : '#7ec8ee'); g.addColorStop(.55, old ? '#f26f5e' : '#c9ecff'); g.addColorStop(.56, old ? '#5b3b66' : '#3d9ab8'); g.addColorStop(1, old ? '#2c2142' : '#1f6f8c');
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillStyle = g; c.fillRect(x, y, w, h);
  c.fillStyle = old ? '#ffe9a8' : '#fff7d6'; c.beginPath(); c.arc(x + w * .68, y + h * .5, 24, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,230,160,.5)'; for (let i = 0; i < 6; i++) c.fillRect(x + w * .68 - 20 + i * 2, y + h * .58 + i * 12, 40 - i * 4, 3);
  c.fillStyle = old ? '#1e1530' : '#164a5e'; c.beginPath(); c.arc(x + w * .3, y + h * .62, 11, 0, 7); c.fill(); rr(c, x + w * .3 - 9, y + h * .62 + 8, 18, 44, 8); c.fill();
  if (old) { c.fillStyle = 'rgba(120,70,30,.18)'; c.fillRect(x, y, w, h); }
  c.restore();
}
function drawUI(c, w, h, st = {}) {
  c.save(); c.scale(w / 360, h / 720); const S = '"DejaVu Sans", Arial, sans-serif', B = (sz, wt = 700) => `${wt} ${sz}px ${S}`;
  const txt = (s, x, y, f, col = '#111', al = 'left') => { c.font = f; c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); };
  const bar = (dark) => { txt('9:41', 22, 18, B(13), dark ? '#fff' : '#111'); rr(c, 308, 12, 24, 11, 3); c.strokeStyle = dark ? '#fff' : '#111'; c.lineWidth = 1.2; c.stroke(); c.fillStyle = dark ? '#fff' : '#111'; c.fillRect(310, 14, 17, 7); };
  const nav = () => { c.fillStyle = '#fff'; c.fillRect(0, 668, 360, 52); c.fillStyle = '#ddd'; c.fillRect(0, 668, 360, 1); for (let i = 0; i < 5; i++) { c.fillStyle = i === 0 ? '#111' : '#9a9a9a'; if (i === 3) { c.beginPath(); c.arc(36 + i * 72, 694, 9, 0, 7); c.fill(); } else rr(c, 28 + i * 72, 686, 16, 16, 4), c.fill(); } };
  const tap = () => { if (st.tap) { const k = st.tap.k; if (k > 0 && k < 1) { c.strokeStyle = `rgba(255,255,255,${1 - k})`; c.fillStyle = `rgba(120,150,255,${.35 * (1 - k)})`; c.lineWidth = 3; c.beginPath(); c.arc(st.tap.x, st.tap.y, 10 + 34 * k, 0, 7); c.fill(); c.stroke(); } } };
  const banner = (k, text, who = APP) => { if (k <= 0) return; const y = -80 + 150 * Math.min(1, k); c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 16; rr(c, 14, y, 332, 74, 20); c.fillStyle = 'rgba(250,250,252,.97)'; c.fill(); c.shadowBlur = 0; rr(c, 26, y + 14, 44, 44, 11); const g = c.createLinearGradient(26, y + 14, 70, y + 58); g.addColorStop(0, '#feda75'); g.addColorStop(.5, '#d62976'); g.addColorStop(1, '#4f5bd5'); c.fillStyle = g; c.fill(); heart(c, 48, y + 40, 1.3, '#fff'); txt(who + '  now', 82, y + 24, B(11, 600), '#666'); txt(text, 82, y + 47, B(15), '#111'); c.restore(); };
  const sc = st.screen || 'feed';
  if (sc === 'feed' || sc === 'closing') {
    const home = sc === 'closing', k = st.k ?? 0;
    if (home) { drawHome(c, txt, B); c.save(); const s = 1 - 0.55 * k; c.translate(180 * (1 - s) + 0, 300 * (1 - s)); c.translate(0, -k * 120); c.scale(s, s); c.globalAlpha = 1 - 0.5 * k; rr(c, 0, 0, 360, 720, 26 * k); c.clip(); }
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar();
    txt(APP, 20, 52, `italic 800 30px ${S}`, '#111'); heart(c, 300, 52, 1.5, null, '#111'); rr(c, 322, 44, 16, 16, 4); c.strokeStyle = '#111'; c.lineWidth = 1.6; c.stroke();
    ['you', HER, 'sam', 'ola', 'jun'].forEach((n, i) => { const x = 40 + i * 70, hl = n === HER && st.newStory; avatar(c, x, 112, 24, ['#8aa', '#e8768a', '#6a9', '#e8b93a', '#79c'][i], hl ? 1 : (i ? 1 : 0), hl ? Math.sin((st.T || 0) * 8) : 0); txt(n, x, 152, B(10, 500), '#333', 'center'); });
    c.fillStyle = '#eee'; c.fillRect(0, 170, 360, 1);
    const sy = -(st.scroll || 0), user = st.user || HER;
    c.save(); c.beginPath(); c.rect(0, 171, 360, 497); c.clip(); c.translate(0, sy);
    avatar(c, 34, 204, 17, '#e8768a'); txt(user, 62, 198, B(14), '#111'); txt(st.old ? 'Beach, Aug 2021' : 'Home', 62, 216, B(11, 500), '#777');
    photo(c, 0, 230, 360, 340, st.old);
    if (st.old) { rr(c, 220, 244, 124, 28, 14); c.fillStyle = 'rgba(0,0,0,.6)'; c.fill(); txt('5 YEARS AGO', 282, 258, B(13), '#fff', 'center'); }
    const pop = st.pop ?? 0, hs = 2.2 * (1 + 0.5 * Math.sin(Math.PI * clamp01(pop)));
    heart(c, 34, 596, hs, st.liked ? '#ff2d55' : null, st.liked ? '#ff2d55' : '#111'); c.strokeStyle = '#111'; c.lineWidth = 2; c.beginPath(); c.arc(80, 596, 11, 0, 7); c.stroke(); c.beginPath(); c.moveTo(118, 604); c.lineTo(142, 590); c.lineTo(122, 590); c.closePath(); c.stroke();
    txt(st.liked ? '1,205 likes' : '1,204 likes', 20, 630, B(14), '#111'); txt(user + '  golden hour', 20, 652, B(13, 500), '#333');
    c.restore(); nav(); tap();
    if (home) c.restore();
    if (st.banner) banner(st.banner.k, st.banner.text, st.banner.who);
  } else if (sc === 'home') { drawHome(c, txt, B); bar(true); tap(); }
  else if (sc === 'splash') { const g = c.createLinearGradient(0, 0, 360, 720); g.addColorStop(0, '#feda75'); g.addColorStop(.5, '#d62976'); g.addColorStop(1, '#4f5bd5'); c.fillStyle = g; c.fillRect(0, 0, 360, 720); txt(APP, 180, 340, `italic 800 54px ${S}`, '#fff', 'center'); }
  else if (sc === 'notifs') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar(); txt('Notifications', 20, 62, B(24, 800), '#111');
    if (st.list) st.list.forEach((r, i) => { const y = 110 + i * 78; avatar(c, 40, y + 28, 22, '#e8768a'); txt(r[0], 74, y + 20, B(14, 600), '#111'); txt(r[1], 74, y + 42, B(12, 500), '#777'); if (r[2]) { rr(c, 252, y + 14, 92, 34, 8); c.fillStyle = '#3a7bff'; c.fill(); txt('Follow back', 298, y + 31, B(12), '#fff', 'center'); } });
    else { c.strokeStyle = '#bbb'; c.lineWidth = 4; c.beginPath(); c.arc(180, 330, 40, Math.PI, 0); c.lineTo(220, 372); c.lineTo(140, 372); c.closePath(); c.stroke(); c.beginPath(); c.arc(180, 386, 8, 0, Math.PI); c.stroke(); txt('No new notifications', 180, 440, B(18, 600), '#555', 'center'); txt('Check back later', 180, 470, B(13, 500), '#aaa', 'center'); }
    nav(); tap(); if (st.banner) banner(st.banner.k, st.banner.text, st.banner.who);
  } else if (sc === 'lock') {
    const g = c.createLinearGradient(0, 0, 0, 720); g.addColorStop(0, '#1b2a55'); g.addColorStop(1, '#3a2d62'); c.fillStyle = g; c.fillRect(0, 0, 360, 720); bar(true); txt('Tuesday 14', 180, 110, B(16, 500), '#cfd6ff', 'center'); txt('9:41', 180, 170, B(78, 300), '#fff', 'center');
    banner(st.k ?? 1, st.text || 'Someone liked your photo!');
  } else if (sc === 'block') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar(); avatar(c, 70, 120, 44, '#e8768a'); txt(HER, 140, 104, B(20, 800), '#111'); txt('1,204 posts   9.8k followers', 140, 132, B(12, 500), '#777'); photo(c, 0, 220, 360, 200, true);
    const k = st.k ?? 0; c.fillStyle = `rgba(0,0,0,${.45 * Math.min(1, k * 3)})`; c.fillRect(0, 0, 360, 720);
    if (k > 0) { const y = 720 - 280 * Math.min(1, k * 3); rr(c, 0, y, 360, 300, 24); c.fillStyle = '#fff'; c.fill(); txt('Block ' + HER + '?', 180, y + 44, B(20, 800), '#111', 'center'); txt('They will not know you blocked them.', 180, y + 76, B(12, 500), '#777', 'center'); rr(c, 30, y + 112, 300, 52, 14); c.fillStyle = k > .75 ? '#a30019' : '#ff3b30'; c.fill(); txt(k > .75 ? 'Blocked' : 'Block', 180, y + 138, B(18), '#fff', 'center'); txt('Cancel', 180, y + 200, B(16, 600), '#3a7bff', 'center'); }
    tap();
  } else if (sc === 'username') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar(); txt('Edit profile', 180, 62, B(18, 800), '#111', 'center'); avatar(c, 180, 150, 44, '#79c'); txt('Username', 28, 260, B(12, 600), '#888'); rr(c, 24, 276, 312, 48, 12); c.strokeStyle = '#ccc'; c.lineWidth = 1.5; c.stroke();
    const t = st.text ?? ME; txt(t, 40, 300, B(18, 600), '#111'); if (((st.T || 0) * 2) % 1 < .6) { c.fillStyle = '#3a7bff'; c.fillRect(42 + c.measureText(t).width, 286, 2, 28); }
    rr(c, 24, 360, 312, 48, 12); c.fillStyle = '#3a7bff'; c.fill(); txt('Done', 180, 384, B(17), '#fff', 'center'); tap();
  } else if (sc === 'story') {
    const g = c.createLinearGradient(0, 0, 360, 720); g.addColorStop(0, '#3a2a6a'); g.addColorStop(1, '#c0407a'); c.fillStyle = g; c.fillRect(0, 0, 360, 720); bar(true);
    c.fillStyle = 'rgba(255,255,255,.35)'; rr(c, 14, 36, 332, 3, 2); c.fill(); c.fillStyle = '#fff'; rr(c, 14, 36, 332 * (st.prog ?? .3), 3, 2); c.fill(); avatar(c, 36, 66, 15, '#e8768a'); txt(HER, 60, 62, B(13), '#fff'); txt('2m', 60, 80, B(10, 500), '#ddd');
    c.save(); c.translate(180, 330); c.rotate(-0.04); c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 20; rr(c, -150, -200, 300, 400, 18); c.fillStyle = '#fff'; c.fill(); c.shadowBlur = 0;
    avatar(c, -90, -148, 28, '#79c'); txt(ME, -50, -158, B(17, 800), '#111'); txt('scrolling since 2019', -50, -134, B(11, 500), '#777'); for (let i = 0; i < 9; i++) { const x = -138 + (i % 3) * 94, y = -92 + Math.floor(i / 3) * 94; if (i === 8) photo(c, x, y, 88, 88, true); else { c.fillStyle = ['#cfe3ee', '#e9d8c4', '#cfd8c0'][i % 3]; c.fillRect(x, y, 88, 88); } }
    c.strokeStyle = '#ff2d55'; c.lineWidth = 3; c.beginPath(); c.arc(-138 + 2 * 94 + 44, -92 + 2 * 94 + 44, 54, 0, 7); c.stroke(); c.restore();
    if (st.msg !== undefined) { const m = 'Imagine scrolling this far and NOT saying hello.', shown = m.slice(0, Math.round(m.length * clamp01(st.msg))); const lines = []; let cur = ''; for (const wd of shown.split(' ')) { if ((cur + ' ' + wd).length > 22) { lines.push(cur); cur = wd; } else cur = cur ? cur + ' ' + wd : wd; } lines.push(cur);
      const bh = 26 + lines.length * 30; rr(c, 30, 560 - bh / 2, 300, bh, 16); c.fillStyle = 'rgba(255,255,255,.95)'; c.fill(); lines.forEach((l, i) => txt(l, 180, 560 - bh / 2 + 28 + i * 30, B(19, 800), '#111', 'center')); }
  } else if (sc === 'gchat') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar(); c.fillStyle = '#f3f3f3'; c.fillRect(0, 36, 360, 60);
    ['#e8873a', '#9b59d0', '#3a9d5a'].forEach((col, i) => avatar(c, 34 + i * 16, 66, 13, col)); txt('Dinner crew', 96, 58, B(16, 800), '#111'); txt('Dan, Mia, Leo, You', 96, 78, B(11, 500), '#888');
    const all = st.msgs || []; const rows = []; let hh = 0; for (let i = all.length - 1; i >= 0; i--) { const r = all[i].me ? 48 : 62; if (hh + r > 410) break; hh += r; rows.unshift(all[i]); }
    let y = 112; for (const m of rows) { c.font = B(15, 500); const w = Math.min(270, c.measureText(m.text).width + 28), x = m.me ? 340 - w : 20, unk = m.who === '???';
      if (!m.me) { txt(m.who, x + 6, y + 4, B(11, 700), m.col || '#888'); y += 14; }
      c.save(); if (unk && st.hl) { c.shadowColor = '#ff3b30'; c.shadowBlur = 14 * st.hl; } rr(c, x, y, w, 36, 18); c.fillStyle = m.me ? '#3a7bff' : unk ? '#2a2a2e' : '#ececf0'; c.fill(); c.restore();
      txt(m.text, x + 14, y + 19, B(15, 500), m.me || unk ? '#fff' : '#111'); y += 48; }
    if (st.dots) { rr(c, 20, y, 64, 36, 18); c.fillStyle = '#ececf0'; c.fill(); for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(90,90,100,${.35 + .65 * Math.max(0, Math.sin((st.T || 0) * 8 - i))})`; c.beginPath(); c.arc(40 + i * 14, y + 18, 5, 0, 7); c.fill(); } }
    rr(c, 14, 640, 270, 44, 22); c.strokeStyle = '#ccc'; c.lineWidth = 1.5; c.stroke(); const ty = st.typed ?? ''; txt(ty || 'Message...', 30, 662, B(15, 500), ty ? '#111' : '#aaa');
    c.beginPath(); c.arc(318, 662, 20, 0, 7); c.fillStyle = ty ? '#3a7bff' : '#bcd0ff'; c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(310, 668); c.lineTo(310, 656); c.lineTo(326, 662); c.closePath(); c.fill(); tap();
  } else if (sc === 'call') {
    const g = c.createLinearGradient(0, 0, 0, 720); g.addColorStop(0, '#2a3350'); g.addColorStop(1, '#0e1220'); c.fillStyle = g; c.fillRect(0, 0, 360, 720); bar(true);
    avatar(c, 180, 190, 62, st.col || '#e8873a'); txt(st.name || 'Dan', 180, 292, B(30, 800), '#fff', 'center'); txt(st.active ? (st.timer || '00:07') : 'incoming call...', 180, 330, B(16, 500), '#b8c4e8', 'center');
    if (st.active) { c.fillStyle = '#ff3b30'; c.beginPath(); c.arc(180, 600, 34, 0, 7); c.fill(); c.fillStyle = '#fff'; rr(c, 164, 595, 32, 10, 5); c.fill(); }
    else { const p = 1 + 0.08 * Math.sin((st.T || 0) * 10); c.fillStyle = '#ff3b30'; c.beginPath(); c.arc(90, 600, 34, 0, 7); c.fill(); c.fillStyle = '#34c759'; c.beginPath(); c.arc(270, 600, 34 * p, 0, 7); c.fill(); c.fillStyle = '#fff'; rr(c, 74, 595, 32, 10, 5); c.fill(); rr(c, 258, 588, 24, 24, 12); c.fill(); }
    tap();
  } else if (sc === 'pic') {
    c.fillStyle = '#111'; c.fillRect(0, 0, 360, 720); bar(true); txt('Ben  to  Dinner crew', 180, 62, B(14, 700), '#fff', 'center');
    c.save(); c.beginPath(); c.rect(0, 100, 360, 480); c.clip(); const sg = c.createLinearGradient(0, 100, 0, 580); sg.addColorStop(0, '#f6c98a'); sg.addColorStop(1, '#fbe6bf'); c.fillStyle = sg; c.fillRect(0, 100, 360, 480);
    c.fillStyle = '#a85a40'; c.fillRect(0, 180, 360, 400); c.fillStyle = '#c8553d'; c.fillRect(0, 160, 360, 26); c.fillStyle = '#1d2a3a'; rr(c, 60, 196, 240, 44, 6); c.fill(); txt('LA TAVOLA', 180, 219, B(26, 900), '#ffd25a', 'center');
    c.fillStyle = '#ffcf8a'; c.fillRect(18, 262, 100, 170); c.fillRect(242, 262, 100, 170); c.fillStyle = '#2d4a63'; c.fillRect(140, 262, 80, 220); c.fillStyle = '#ffcf8a'; c.fillRect(148, 270, 64, 160); c.fillStyle = '#8a8478'; c.fillRect(0, 482, 360, 100);
    c.fillStyle = '#2f7f86'; rr(c, 150, 380, 60, 100, 14); c.fill(); c.fillStyle = '#f2c9a0'; c.beginPath(); c.arc(180, 350, 26, 0, 7); c.fill(); c.fillStyle = '#3a2a1c'; c.beginPath(); c.arc(180, 340, 26, Math.PI, 0); c.fill();
    c.fillStyle = '#2f7f86'; rr(c, 206, 372, 16, 52, 8); c.fill(); c.fillStyle = '#f2c9a0'; rr(c, 208, 356, 13, 24, 6); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(184, 346, 3, 0, 7); c.fill(); c.fillStyle = '#111'; c.beginPath(); c.arc(185, 346, 1.5, 0, 7); c.fill(); c.strokeStyle = '#a0522d'; c.lineWidth = 2; c.beginPath(); c.arc(180, 354, 9, 0.2, 2.9); c.stroke();
    c.restore(); if (st.stamp) { const k = clamp01(st.stamp); c.save(); c.translate(180, 520); c.rotate(-0.14); c.scale(1 + (1 - k) * 0.8, 1 + (1 - k) * 0.8); c.globalAlpha = k; rr(c, -150, -30, 300, 60, 8); c.fillStyle = 'rgba(200,30,30,.92)'; c.fill(); txt('LAST WEEKEND', 0, 2, B(30, 900), '#fff', 'center'); c.restore(); }
    c.fillStyle = '#3a7bff'; rr(c, 24, 630, 312, 48, 24); c.fill(); txt('Send', 180, 655, B(18, 800), '#fff', 'center'); tap();
  } else if (sc === 'chat') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 360, 720); bar(); c.fillStyle = '#f3f3f3'; c.fillRect(0, 36, 360, 56); avatar(c, 40, 64, 16, '#e8768a'); txt(HER, 68, 58, B(15, 800), '#111'); txt('Active now', 68, 76, B(10, 500), '#2a9d4a');
    let y = 120; for (const m of st.msgs || []) { c.font = B(15, 500); const w = Math.min(250, c.measureText(m.text).width + 28); const x = m.me ? 340 - w : 20; rr(c, x, y, w, 38, 19); c.fillStyle = m.me ? '#3a7bff' : '#ececf0'; c.fill(); txt(m.text, x + 14, y + 20, B(15, 500), m.me ? '#fff' : '#111'); y += 52; }
    if (st.dots) { rr(c, 20, y, 64, 38, 19); c.fillStyle = '#ececf0'; c.fill(); for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(90,90,100,${.35 + .65 * Math.max(0, Math.sin((st.T || 0) * 8 - i))})`; c.beginPath(); c.arc(40 + i * 14, y + 19, 4, 0, 7); c.fill(); } }
    rr(c, 14, 540, 270, 44, 22); c.strokeStyle = '#ccc'; c.lineWidth = 1.5; c.stroke(); const ty = st.typed ?? ''; txt(ty || 'Message...', 30, 562, B(15, 500), ty ? '#111' : '#aaa'); if (ty && ((st.T || 0) * 2) % 1 < .6) { c.font = B(15, 500); c.fillStyle = '#3a7bff'; c.fillRect(32 + c.measureText(ty).width, 550, 2, 24); }
    c.beginPath(); c.arc(318, 562, 20, 0, 7); c.fillStyle = ty ? '#3a7bff' : '#bcd0ff'; c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(310, 568); c.lineTo(310, 556); c.lineTo(326, 562); c.closePath(); c.fill(); tap();
  }
  c.restore();
}
function drawHome(c, txt, B) {
  const g = c.createLinearGradient(0, 0, 0, 720); g.addColorStop(0, '#2a4a8a'); g.addColorStop(1, '#8a4a7a'); c.fillStyle = g; c.fillRect(0, 0, 360, 720);
  const cols = ['#4ac26b', '#3a7bff', '#ff9f0a', '#af52de', '#ff453a', '#30b0c7', '#ffd60a', '#8e8e93', '#34c759', '#5e5ce6', '#ff6482', '#64d2ff'];
  for (let i = 0; i < 16; i++) { const x = 30 + (i % 4) * 82, y = 90 + Math.floor(i / 4) * 100; if (i === 5) { const gg = c.createLinearGradient(x, y, x + 60, y + 60); gg.addColorStop(0, '#feda75'); gg.addColorStop(.5, '#d62976'); gg.addColorStop(1, '#4f5bd5'); c.fillStyle = gg; } else c.fillStyle = cols[i % 12]; rr(c, x, y, 60, 60, 15); c.fill(); if (i === 5) heart(c, x + 30, y + 33, 1.6, '#fff'); txt(i === 5 ? APP : '', x + 30, y + 74, B(10, 500), '#fff', 'center'); }
}
const UIT = canvasTex(540, 1080, (c, w, h, st) => drawUI(c, w, h, st));
function makePhone(sc, set) {
  const g = new THREE.Group(); g.visible = false; sc.add(g);
  const body = block(g, 0.6, 1.22, 0.06, paint('#15171c', { roughness: 0.35 }), [0, 0, 0]);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 1.08), new THREE.MeshBasicMaterial({ map: UIT, toneMapped: false })); scr.position.set(0, 0, 0.032); scr.material.color.setScalar(1.15); g.add(scr); (set.labels ??= []).push(scr);
  const skin = new THREE.MeshStandardMaterial({ color: '#f4d9b4', roughness: 0.7 }), ink = new THREE.MeshBasicMaterial({ color: '#1a1412', side: THREE.BackSide });   // a cartoon fist: cream with a dark outline, gripping the phone's lower edge
  const blob = (r, p, sc) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), skin), o = new THREE.Mesh(m.geometry, ink); o.scale.setScalar(1.12); m.add(o); m.position.set(...p); m.scale.set(...sc); g.add(m); return m; };
  blob(0.2, [0, -0.46, 0.09], [1.05, 0.85, 0.7]); blob(0.07, [0.27, -0.42, 0.04], [1, 1.5, 1]); blob(0.07, [0.27, -0.28, 0.04], [1, 1.3, 1]); blob(0.07, [-0.27, -0.4, 0.04], [1, 1.5, 1]); blob(0.075, [-0.1, -0.28, 0.12], [1.4, 0.8, 0.9]);
  const light = plight(g, [0, 0, 0.5], '#c8dcff', 0, 5, false); set.phoneLight = light;
  const hearts = []; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: HEART(), transparent: true, toneMapped: false, depthWrite: false })); m.visible = false; g.add(m); hearts.push(m); } set.hearts = hearts;
  return g;
}
let heartTex; const HEART = () => heartTex ??= canvasTex(64, 64, (c, w, h) => heart(c, 32, 34, 2.1, '#ff3b6a', '#fff'));
// place the hero phone in the current set: pos, rot (x, y, z), scale, glow, and what the screen shows
function PH(s, o, st) {
  const g = s.phone; g.visible = true; g.position.set(...o.pos); g.rotation.set(...(o.rot ?? [0, 0, 0])); g.scale.setScalar(o.sc ?? 1.3); s.phoneLight.intensity = o.glow ?? 0; UIT.redraw(st);
  s.hearts.forEach((m, i) => { const k = o.hearts ? ((o.hearts + i / s.hearts.length) % 1) : -1; m.visible = k >= 0; if (k >= 0) { m.position.set(Math.sin(i * 2.4) * 0.55, 0.5 + k * 1.2, 0.25); m.scale.setScalar(Math.max(0.01, 1.4 * (1 - k))); } });
}
const hand = (T, t0, k = 0.5) => ({ k: clamp01((T - t0) / k) });

for (const set of Object.values(SETS)) { set.phone = makePhone(set.scene, set); const r0 = set.reset; set.reset = () => { r0(); set.phone.visible = false; set.hearts.forEach(m => m.visible = false); set.phoneLight.intensity = 0; for (const k of ['box', 'cookies', 'crumbs', 'keyProp', 'pizza', 'note', 'cmpNote', 'tripod', 'stars']) if (set[k]) set[k].visible = false; }; }

// ---------------------------------------------------------------- dressing: a lived-in room (desk, shelf, fairy lights, art) and a warmer kitchen
(function decor() {
  const bs = SETS.bedroom.scene, ks = SETS.kitchen.scene, art = (c0, c1, shape) => mstd('#fff', { roughness: 0.9, map: canvasTex(200, 280, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, c0); g.addColorStop(1, c1); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.75)'; if (shape === 0) { c.beginPath(); c.arc(w / 2, h * .42, 46, 0, 7); c.fill(); } else if (shape === 1) { c.beginPath(); c.moveTo(0, h); c.lineTo(w * .4, h * .35); c.lineTo(w * .7, h * .7); c.lineTo(w * .85, h * .5); c.lineTo(w, h); c.fill(); } else { for (let i = 0; i < 4; i++) c.fillRect(30 + i * 36, 60 + i * 20, 22, 110 - i * 12); } }) });
  // fairy lights along the back wall
  for (let i = 0; i < 26; i++) { const x = -5.8 + i * 0.3, y = 4.0 - 0.28 * Math.abs(Math.sin((i / 26) * Math.PI * 3)) , z = -4.36; bulb(bs, [x, y, z], 0.045, i % 3 ? '#ffd9a0' : '#ffb7a0', 3.2); if (i % 3 === 0) halo(bs, [x, y, z + 0.02], 0.45, '#ffcf8a', 0.7); }
  // desk, laptop, mug, lamp, chair on the left wall
  const wood = paint('#8a5a36'), dark = paint('#2b2d33');
  block(bs, 0.9, 0.07, 2.0, wood, [-5.35, 1.3, -1.6]); for (const [dx, dz] of [[-0.38, -0.9], [0.38, -0.9], [-0.38, 0.9], [0.38, 0.9]]) block(bs, 0.07, 1.3, 0.07, wood, [-5.35 + dx, 0.65, -1.6 + dz]);
  block(bs, 0.5, 0.035, 0.7, dark, [-5.3, 1.36, -1.6]); block(bs, 0.03, 0.46, 0.7, dark, [-5.58, 1.58, -1.6], [0, 0, -0.18]);
  { const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.38), new THREE.MeshBasicMaterial({ color: new THREE.Color('#9ec4ff').multiplyScalar(1.4), toneMapped: false })); scr.position.set(-5.55, 1.58, -1.6); scr.rotation.set(0, Math.PI / 2, 0); scr.rotateX(0.0); bs.add(scr); halo(bs, [-5.3, 1.6, -1.6], 1.6, '#8fb6ff', 0.35); }
  cyl(bs, 0.07, 0.14, paint('#e8806a'), [-5.2, 1.44, -0.8]); prop('desk_lamp_arm_01', bs, -5.6, -2.4, 1.0, 0.9, 1.34); prop('dining_chair_02', bs, -4.35, -1.3, 1.9, -1.45);
  // a wall shelf with books and a plant, art above the bed and the desk
  block(bs, 2.2, 0.08, 0.45, paint('#7a5232'), [-4.2, 2.8, -4.26]);
  for (let i = 0; i < 9; i++) { const h = 0.34 + 0.12 * ((i * 7) % 4), cols = ['#d8573c', '#3a7d8c', '#e8b93a', '#5a6fae', '#8fcdbd']; block(bs, 0.11, h, 0.3, paint(cols[i % 5]), [-5.05 + i * 0.125, 2.84 + h / 2, -4.26]); }
  prop('potted_plant_01', bs, -3.3, -4.2, 0.95, 0, 2.84);
  plane(bs, 1.0, 1.4, art('#f2a65a', '#c0407a', 0), [-2.9, 3.2, -4.46]); plane(bs, 0.8, 1.1, art('#3a7d8c', '#16213a', 1), [-1.7, 3.35, -4.46]); plane(bs, 0.7, 0.9, art('#e8b93a', '#d8573c', 2), [-0.7, 3.05, -4.46]);
  plane(bs, 0.9, 1.2, art('#6a9', '#234', 1), [-5.97, 3.0, -2.4], [0, Math.PI / 2, 0]);
  { const b = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), paint('#e8806a', { roughness: 0.9 })); b.scale.set(1, 0.62, 1); b.position.set(-4.7, 0.46, 2.2); b.castShadow = b.receiveShadow = true; bs.add(b); }
  // kitchen: a rug, a cabinet with a plant, a clock, a shelf of jars
  { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.03, 40), paint('#c8553d', { roughness: 0.95 })); r.scale.set(1.25, 1, 0.8); r.position.set(1.6, 0.02, 0.9); r.receiveShadow = true; ks.add(r); }
  prop('painted_wooden_cabinet', ks, 5.7, -3.9, 2.0, 0); prop('potted_plant_01', ks, 5.7, -3.9, 1.0, 0, 2.0); place('wall_clock', ks, [4.6, 3.6, -4.42], 0, 1.4);
  block(ks, 2.0, 0.07, 0.4, paint('#7a5232'), [-2.3, 3.0, -4.3]); for (let i = 0; i < 6; i++) { const c = ['#e8b93a', '#d8573c', '#8fcdbd', '#f1ead8', '#b98a5a', '#5a6fae'][i]; cyl(ks, 0.13, 0.36 + 0.06 * (i % 3), paint(c, { roughness: 0.3 }), [-3.1 + i * 0.32, 3.07 + 0.18 + 0.03 * (i % 3), -4.3]); }
})();
// ---------------------------------------------------------------- shots (each starts on its line of the script, so any voice timing works)
// lip-sync: the quoted lines are spoken by a character (line index -> cast key); the mouth opens once per syllable inside each word and closes between words
const SPK = { 30: ['cA'] };
const SPW = {}; for (const li of Object.keys(SPK)) { const [a, b] = WJ.lines[li]; SPW[li] = WJ.words.filter(w => w[1] >= a - 0.03 && w[2] <= b + 0.08); }
function lipsync(set, T) { for (const g of Object.values(set.cast)) g.scale.y = 1; for (const [li, keys] of Object.entries(SPK)) for (const key of keys) { const g = set.cast[key]; if (!g || !g.visible) continue; const w = SPW[li].find(w => T >= w[1] && T <= w[2]); if (!w) continue;
  const k = (T - w[1]) / Math.max(0.06, w[2] - w[1]), syl = Math.max(1, Math.round(w[0].length / 3)); g.userData.pose.mouth = 0.3 + 0.65 * Math.abs(Math.sin(Math.PI * syl * k)); g.scale.y = 1 + 0.06 * Math.abs(Math.sin(Math.PI * T * 30 / 7)); } }   // talking bounce: a 6% hop every ~7 frames
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const put = (g, x, z = 0, y = 0) => { g.visible = true; g.position.set(x, y, z); return g; };
const K = (t, cx, cy, cz, lx, ly, lz, fov = 42) => [t, [cx, cy, cz], [lx, ly, lz], fov];
const ramp = (t, a, b) => smooth((t - a) / (b - a));
// S(line, fraction of the line, set, mood, camera(dur), acting(set, p, t, T, cast), extras)
const wiggle = (g, T, k = 1) => { const q = g.userData.pose; q.tilt = (q.tilt || 0) + k * 0.1 * Math.sin(T * 2.6); q.lean = (q.lean || 0) + k * 0.08 * Math.sin(T * 1.7 + 1); if (q.arms) q.arms = q.arms.map((a, i) => a && { ...a, a: a.a + k * 0.22 * Math.sin(T * 3.3 + i * 2), e: a.e + k * 0.12 * Math.sin(T * 2.3 + i) }); };
const S = (line, fr, set, mood, cam, fn, ex = {}) => ({ at: A(line, fr), set, keysF: cam, cut: false, usesPhone: /PH\(s|HP\(/.test(fn.toString()), dof: 0, dofY: 0.5, ...ex, update(s, p, t, T) { s.setMood(this.mood ?? mood); fn(s, p, t, T, s.cast); lipsync(s, T); for (const g of Object.values(s.cast)) if (g.visible && g.userData.pose.dir !== 0.9) wiggle(g, T, 1.9); } });
const HOLD = (g, a, b = null) => { g.userData.pose.hold = [a, b]; };
const IN_BED = [-2.2, -2.6, 0.55], PHONE_BED = { pos: [-2.0, 2.35, -1.3], rot: [0, 0.12, 0], sc: 0.88 };
const IN_K = { pos: [1.5, 2.2, 0.8], rot: [0, -0.1, 0], sc: 0.88 };
const GW = [-1.3, 0.6], BED_SIT = P('sit', { face: 'happy', hold: [null, 'mobile'], arms: [{ a: 0.3, e: 0.9 }, { a: 1.2, e: 1.4 }] });
const fly = (from, to, k, arc) => [lerp(from[0], to[0], k), lerp(from[1], to[1], k) + arc * Math.sin(Math.PI * clamp01(k)), lerp(from[2], to[2], k)];
// the group chat, as the phone shows it at time T (the voice decides when each message lands)
const MS = [
  { who: 'Dan', text: 'where ARE you??', t: -9, col: '#e8873a' }, { who: 'Mia', text: 'we got your seat lol', t: -8, col: '#9b59d0' },
  { who: 'Ben', me: true, text: '5 minutes away.', t: A(3, 0.25) }, { who: 'Leo', text: 'you said that already', t: A(3, 0.95), col: '#3a9d5a' },
  { who: 'Ben', me: true, text: 'stuck in traffic', t: A(4, 0.2) }, { who: 'Ben', me: true, text: "can't find parking", t: A(5, 0.25) },
  { who: 'Leo', text: 'that is last weekend...', t: A(9, 0.3), col: '#3a9d5a' },
  { who: '???', text: "Guys, I'm 5 minutes away.", t: A(26, 0.05) },
];
const GC = (T, o = {}) => ({ screen: 'gchat', T, msgs: MS.filter(m => T >= m.t), ...o });
const onp = (p, az, d, h) => [p[0] + Math.sin(az * Math.PI / 180) * d, h, p[2] + Math.cos(az * Math.PI / 180) * d];
// a long take: the camera travels through several framings; each stop is [fraction of the shot, target, azimuth, distance, height, fov]
const CH = pts => dur => pts.map(([f, p, az, d, h, fov = 36]) => [f * dur, onp(p, az, d, h), p, fov]);
const DIN = (c, t, T) => { act(put(c.w1, 3.4, 0.9, 0.25), t, [[0, SIT('smile', { dir: 0.2, arms: [{ a: 0.3, e: 1.2 }, { a: 0.3, e: 1.2 }] })], [1.2, SIT('happy', { dir: 0.2 })]]); act(put(c.w2, 5.0, -1.5, 0.25), t, [[0, SIT('neutral', { dir: -0.3 })], [1.5, SIT('lidded', { dir: -0.3 })]]); act(put(c.w3, -5.2, 0.5, 0.25), t, [[0, SIT('neutral', { dir: 0.3 })], [1.0, SIT('smile', { dir: 0.3 })]]); };
for (const k of ['f1', 'f2', 'f3']) delete SETS.kitchen.cast[k]; SETS.kitchen.cast.f1 = mk(SETS.kitchen.scene, LOOKS.f1);
const BEDG = (c, t, keys) => act(put(c.pj, -2.2, -2.6, 0.55), t, keys);
const BP = (face, o = {}) => P('sit', { face, arms: [{ a: 0.3, e: 0.9 }, { a: 1.3, e: 1.4 }], ...o });
const SIT = (face, o = {}) => P('sit', { face, ...o });
const FR = { f1: [-2.7, -0.1], f2: [-1.8, -0.2], f3: [-0.9, -0.1] };
const seat = (g, k, t, keys) => act(put(g, FR[k][0], FR[k][1], 0.25), t, keys);
const PB = { pos: [-2.0, 2.35, -1.3], rot: [0, 0.12, 0], sc: 0.88 };
const PHAND = { pos: [-1.75, 2.3, -2.1], rot: [0, 0.2, -0.1], sc: 0.55 };     // the phone in his hand, seen from afar
// the phone lives in a hand: HP follows the figure's hand (rigPoints), handW gives the same spot to aim the camera at
const HP = (s, g, st, o = {}) => { const u = g.userData, h = rigPoints(u.look, u.pose).arms[o.hand ?? 1].h, k = o.sc ?? 0.6; PH(s, { pos: [g.position.x + h[0], g.position.y + h[1] + 0.46 * k, g.position.z + 0.14], rot: [0, o.yaw ?? 0, 0], sc: k, glow: o.glow ?? 0 }, st); };
const handW = (look, pose, pos, o = {}) => { const h = rigPoints(look, pose).arms[o.hand ?? 1].h; return [pos[0] + h[0], pos[1] + h[1] + 0.45 * (o.sc ?? 0.6), pos[2] + 0.12]; };
const EAR = [{ a: 0.3, e: 0.9 }, { a: 2.4, e: 2.5 }], CHEST = [{ a: 0.3, e: 0.9 }, { a: 1.3, e: 1.4 }];
const BC = (face, o = {}) => BP(face, { arms: EAR, ...o });                      // Ben with the phone at his ear
const HW_BEN = handW(LOOKS.pj, BP('smug'), [-2.2, 0.55, -2.6], { sc: 0.9 }), F1CH = SIT('smug', { arms: CHEST }), HW_F1 = handW(LOOKS.f1, F1CH, [-2.7, 0.25, -0.1], { sc: 1.2 });
const RT = [-1.8, 1.7, 0.5], BEDP = [-2.2, 2.0, -2.4];
const DAN = [1.6, -0.5], MIA = [-0.2, -2.0], LEO = [-2.0, -2.3];
const danK = (face, t, T, ph = true) => act(put(SETS.kitchen.cast.f1, DAN[0], DAN[1]), t, [[0, P('idle', { face, hold: [null, 'mobile'], arms: [{ a: 0.3, e: 0.3 }, { a: 2.4, e: 2.5 }] })]]);
const SETB = { bedroom: [5.5, 4.2], restaurant: [6.5, 4.2], kitchen: [6.5, 4.2], living: [6.5, 4.2], den: [5.5, 4.2], street: [9.4, 8.6], hall: [8, 3] };   // the camera stays inside the walls (the cut-away looks like a diorama)
SETS.street.cast.w1 = mk(SETS.street.scene, LOOKS.w1);
const QZ = i => 2.9 + i * 1.25, FACE = (face, o = {}) => P('idle', { face, ...o });
const stand = (g, x, z, t, face, o = {}) => act(put(g, x, z), t, [[0, FACE(face, o)], [1.5, FACE(face, { ...o, tilt: (o.tilt || 0) + 0.05 })]]);
const cashier = (c, k, t, face, o) => stand(c['c' + k], LX[k] + 1.15, -1.05, t, face, o);
const walkBetween = (g, t, [x0, z0], [x1, z1], t0, t1, face, o = {}) => { const k = ramp(t, t0, t1), dx = x1 - x0; if (k >= 1) { stand(g, x1, z1, t, face, o); return; } walkTo(put(g, lerp(x0, x1, k), lerp(z0, z1, k)), t, FACE(face, { dir: Math.sign(dx) * 0.8, lean: -0.05 * Math.sign(dx), ...o }), 2.6, 1.2); };
const pushCart = (s, g, key = 'heroCart') => { const m = s.mov[key]; m.visible = true; m.position.set(g.position.x + 0.0, 0, g.position.z - 0.95); m.rotation.y = 0; reach(g, 0, [g.position.x - 0.42, 1.12]); reach(g, 1, [g.position.x + 0.42, 1.12]); };   // inverse kinematics: both hands on the handle
const BELT = (s, L, n, t0 = 0, t = 99) => { for (let i = 0; i < n; i++) { const b = s.items[i]; b.visible = true; b.position.set(LX[L] - 0.2 + (i % 2) * 0.35, 1.05, 0.2 + i * 0.32); } };
const SM = (line, fr, cam, fn, ex = {}) => S(line, fr, 'supermarket', 'store', cam, (s, p, t, T, c) => { for (const k of 'ABC') LAMP(s.dyn['lamp' + k], '#2fd56b'); fn(s, p, t, T, c); }, ex);
const ctr = (x, z, y = 1.5) => [x, y, z];
const SHOTS = [
  SM(0, 0, d => RIG.crane(ctr(0, 2), { az: -14, d: 13, h0: 1.8, h1: 5.2, fov: 44, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [9, 7], [3.6, 6.4], 0, 2, 'smile'); pushCart(s, c.hero); cashier(c, 'A', t, 'neutral'); cashier(c, 'B', t, 'neutral'); cashier(c, 'C', t, 'neutral'); }, { place: 'THE GUY WHO ALWAYS PICKS THE WRONG LINE' }),
  SM(1, 0, d => RIG.track(ctr(7, 6.2), ctr(0, 5.4), { az: 18, d: 6.5, h: 1.6, lead: 0.4, fov: 38, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [7, 6.2], [0.5, 5.6], 0, 2.7, 'determined', { lean: -0.05 }); pushCart(s, c.hero); cashier(c, 'A', t, 'neutral'); cashier(c, 'B', t, 'neutral'); cashier(c, 'C', t, 'neutral'); stand(c.a1, LX.A, QZ(0), t, 'neutral'); stand(c.b1, LX.B, QZ(0), t, 'neutral'); }),
  SM(2, 0, d => RIG.orbit(ctr(2.2, 5.6, 1.7), { az0: 30, az1: -25, d: 4.2, h: 1.8, fov: 34, dur: d }), (s, p, t, T, c) => { stand(c.hero, 2.2, 5.6, t, 'shrug', { arms: [{ a: 0.45, e: 1.7 }, { a: 0.45, e: 1.7 }] }); pushCart(s, c.hero); }),
  SM(3, 0, d => RIG.push(ctr(LX.A, 4.6, 0.3), { az: 20, arc: -40, d0: 2.6, d1: 1.0, h0: 4.3, h1: 4.3, fov0: 62, fov1: 54, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'neutral'); stand(c.a1, LX.A, QZ(0), t, 'neutral'); stand(c.a2, LX.A, QZ(1), t, 'lidded'); stand(c.a3, LX.A, QZ(2), t, 'neutral'); walkBetween(c.hero, t, [LX.A + 3.2, QZ(3) + 0.8], [LX.A, QZ(3)], 0, 1.4, 'smile'); pushCart(s, c.hero); BELT(s, 'A', 3); }),
  SM(4, 0, d => RIG.hold(ctr(LX.A, QZ(3), 2.8), { az: -18, d: 3.4, h: 1.7, fov: 30, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.A, QZ(3), t, 'smug', { arms: [{ a: 0.3, e: 3.6 }, { a: 0.35, e: 3.15 }] }); stand(c.a3, LX.A, QZ(2), t, 'neutral'); }),
  SM(5, 0, d => RIG.push(ctr(LX.A + 1.15, -1.0, 1.8), { az: 14, d0: 7, d1: 4.2, h0: 2.6, h1: 2.0, fov0: 40, fov1: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'worried', { arms: [{ a: 0.3, e: 0.3 }, { a: 2.7, e: 0.4 }] }); LAMP(s.dyn.lampA, t % 0.5 < 0.25 ? '#ff3b2f' : '#661611'); stand(c.a1, LX.A, QZ(0), t, 'lidded'); stand(c.a2, LX.A, QZ(1), t, 'worried'); stand(c.a3, LX.A, QZ(2), t, 'neutral'); stand(c.hero, LX.A, QZ(3), t, 'neutral'); BELT(s, 'A', 3); SCR(s.dyn.scrA, ['PRICE', 'CHECK'], '#7a1a14', '#ffd9d4', true); }),
  SM(6, 0, d => RIG.reveal(ctr(LX.A, QZ(3)), ctr(LX.B, QZ(1)), { az: 28, d: 5.2, h: 1.9, fov: 36, dur: d }), (s, p, t, T, c) => { LAMP(s.dyn.lampA, '#ff3b2f'); stand(c.hero, LX.A, QZ(3), t, 'lidded', { dir: -0.9 }); stand(c.a3, LX.A, QZ(2), t, 'neutral'); cashier(c, 'B', t, 'neutral'); stand(c.b1, LX.B, QZ(0), t, 'neutral'); }),
  SM(7, 0, d => RIG.track(ctr(LX.B - 1.5, 2.2, 1.3), ctr(LX.B + 0.5, 1.8, 1.3), { az: -28, d: 4.6, h: 2.2, lead: 0.3, fov: 38, dur: d }), (s, p, t, T, c) => { cashier(c, 'B', t, 'smile', { arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 1.0 }] }); stand(c.b1, LX.B, QZ(0) - ramp(t, 0.2, 1.0) * 1.9 + 0.0, t, 'neutral'); BELT(s, 'B', 4); SCR(s.dyn.scrB, ['TOTAL', '24.90'], '#183d5c', '#9fe0ff', true); }),
  SM(8, 0, d => RIG.track(ctr(LX.A, QZ(3)), ctr(LX.B, QZ(1)), { az: -22, d: 6, h: 1.6, lead: 0.5, fov: 36, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [LX.A, QZ(3)], [LX.B, QZ(1)], 0.1, 0.95, 'determined'); pushCart(s, c.hero); cashier(c, 'B', t, 'neutral'); stand(c.b1, LX.B, QZ(0), t, 'neutral'); cashier(c, 'A', t, 'worried'); LAMP(s.dyn.lampA, '#ff3b2f'); }),
  SM(9, 0, d => RIG.loom(ctr(LX.B, QZ(0), 1.4), { az: 14, d0: 4.2, d1: 2.8, h: 1.2, fov: 40, dur: d }), (s, p, t, T, c) => { const k = ramp(t, 0.1, 1.2); stand(c.b1, LX.B, QZ(0), t, 'happy', { arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 1.2 }] }); const cp = s.mov.coupons; cp.visible = true; cp.position.set(LX.B + 0.25, 2.0 + k * 0.4, QZ(0) - 0.3); cp.scale.setScalar(1 + k * 4.2); stand(c.hero, LX.B, QZ(1), t, 'shock'); cashier(c, 'B', t, 'neutral'); }),
  SM(10, 0, d => RIG.orbit(ctr(LX.B + 1.15, -0.2, 1.5), { az0: -40, az1: 25, d: 4.6, h: 1.9, fov: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'B', t, 'lidded'); reach(c.cB, 0, [LX.B + 0.1, 1.2 + 0.06 * Math.sin(t * 8)]); stand(c.b1, LX.B, QZ(0), t, 'smile'); BELT(s, 'B', Math.min(8, 2 + Math.floor(t * 3))); s.mov.coupons.visible = true; s.mov.coupons.position.set(LX.B + 1.2, 1.12, -0.6); s.mov.coupons.scale.setScalar(2.4); SCR(s.dyn.scrB, ['COUPON ' + (1 + Math.floor(t * 4)), 'SCAN...'], '#183d5c', '#9fe0ff'); }),
  SM(11, 0, d => RIG.reveal(ctr(LX.B, QZ(1)), ctr(LX.C, QZ(2)), { az: -18, d: 6.5, h: 2.3, fov: 38, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.B, QZ(1), t, 'lidded', { dir: 0.9 }); cashier(c, 'B', t, 'worried'); stand(c.b1, LX.B, QZ(0), t, 'smile'); cashier(c, 'C', t, 'neutral'); stand(c.c1, LX.C, QZ(0), t, 'neutral'); stand(c.c2, LX.C, QZ(1), t, 'neutral'); s.mov.coupons.visible = true; s.mov.coupons.position.set(LX.B + 1.2, 1.12, -0.6); s.mov.coupons.scale.setScalar(2.4); }),
  SM(12, 0, d => RIG.push(ctr(LX.C, 2.6, 1.6), { az: 28, d0: 7.5, d1: 4.6, h0: 0.55, h1: 0.9, fov0: 40, fov1: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'C', t, 'smile'); stand(c.c1, LX.C, QZ(0), t, 'neutral'); stand(c.c2, LX.C, QZ(1), t, 'neutral'); BELT(s, 'C', 3); }),
  SM(13, 0, d => RIG.hold(ctr(LX.C, QZ(0.6), 1.6), { az: -14, d: 4.8, h: 1.8, fov: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'C', t, 'smile'); stand(c.c1, LX.C, QZ(0), t, 'neutral'); stand(c.c2, LX.C, QZ(1), t, 'neutral'); BELT(s, 'C', 3); }),
  SM(14, 0, d => RIG.track(ctr(LX.B, QZ(1)), ctr(LX.C, QZ(2)), { az: 20, d: 6, h: 1.7, lead: 0.4, fov: 36, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [LX.B, QZ(1)], [LX.C, QZ(2)], 0.05, 0.9, 'determined'); pushCart(s, c.hero); cashier(c, 'C', t, 'smile'); stand(c.c1, LX.C, QZ(0), t, 'neutral'); stand(c.c2, LX.C, QZ(1), t, 'neutral'); }),
  SM(15, 0, d => CH([[0, ctr(LX.C, QZ(0)), 20, 7, 2.6, 40], [0.5, ctr(LX.C + 1, QZ(0) + 1), -25, 6, 2.2, 38], [1, ctr(LX.C + 2.4, QZ(3)), -10, 7, 2.4, 36]])(d), (s, p, t, T, c) => { const k = ramp(t, 1.2, 3.2); stand(c.c1, LX.C, QZ(0), t, t < 1.2 ? 'worried' : 'shock', { arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.2 }] }); const m = s.mov.cartC; m.visible = true; m.position.set(LX.C + 0.7 + k * 2.2, 0, QZ(0) + 0.2 + k * 4.8); m.rotation.y = 0.5; stand(c.c2, LX.C, QZ(1), t, 'lidded'); stand(c.hero, LX.C, QZ(2), t, 'neutral'); pushCart(s, c.hero); cashier(c, 'C', t, 'worried'); BELT(s, 'C', 4); }),
  SM(16, 0, d => RIG.loom(ctr(LX.C, QZ(2), 2.75), { az: -12, d0: 3.6, d1: 2.6, h: 1.1, fov: 42, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.C, QZ(2), t, 'shock', { arms: [{ a: 2.2, e: 0.7 }, { a: 2.2, e: 0.7 }] }); }),
  SM(17, 0, d => RIG.reveal(ctr(LX.C, QZ(2)), ctr(6.8, 1.0), { az: -8, d: 7, h: 2.2, fov: 38, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.C, QZ(2), t, 'happy', { dir: 1 }); stand(c.k1, KX[0] - 1.3, 2.0, t, 'neutral'); s.mov.basket.visible = true; s.mov.basket.position.set(KX[0] - 1.3, 0, 1.0); }),
  SM(18, 0, d => RIG.push(ctr(6.4, 1.2), { az: 16, d0: 9, d1: 5, h0: 3, h1: 2, fov0: 40, fov1: 32, dur: d }), (s, p, t, T, c) => { stand(c.k1, KX[0] - 1.3, 2.0, t, 'neutral', { arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 1.0 }] }); s.mov.basket.visible = true; s.mov.basket.position.set(KX[0] - 1.3, 0, 1.0); SCR(s.dyn.kscr0, ['SCAN ITEM'], '#14522c', '#d7ffe3', true); SCR(s.dyn.kscr1, ['WELCOME'], '#14522c', '#d7ffe3', true); }),
  SM(19, 0, d => RIG.track(ctr(LX.C, QZ(2)), ctr(KX[1] - 1.4, 2.4), { az: 24, d: 6.5, h: 1.7, lead: 0.4, fov: 36, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [LX.C, QZ(2)], [KX[1] - 1.5, 2.4], 0.05, 1.7, 'happy'); pushCart(s, c.hero); stand(c.k1, KX[0] - 1.3, 2.0, t, 'neutral'); s.mov.basket.visible = true; s.mov.basket.position.set(KX[0] - 1.3, 0, 1.0); }),
  SM(20, 0, d => CH([[0, ctr(KX[1] - 1.4, 1.4), -20, 5.5, 2.2, 38], [0.6, ctr(KX[1] - 0.2, 0.6, 1.6), 10, 3.6, 1.9, 32], [1, ctr(KX[1] + 0.55, 0.1, 1.7), 0, 2.4, 1.8, 28]])(d), (s, p, t, T, c) => { stand(c.hero, KX[1] - 0.75, 1.8, t, 'smile'); if (t > 2.6) reach(c.hero, 1, [lerp(KX[1] - 0.3, KX[1] + 0.45, ramp(t, 2.6, 3.6)), lerp(1.2, 1.75, ramp(t, 2.6, 3.6))]); const n = Math.min(8, Math.floor(t * 2.2)); for (let i = 0; i < n; i++) { const b = s.items[i]; b.visible = true; b.position.set(KX[1] - 1.3 + (i % 3) * 0.2, 0.8, 0.9); } SCR(s.dyn.kscr1, ['TOTAL', '31.40', 'TAP TO PAY'], '#14522c', '#d7ffe3'); }),
  SM(21, 0, d => RIG.push(ctr(KX[1] + 0.55, 0.1, 1.8), { az: 8, d0: 3.2, d1: 1.7, h0: 1.9, h1: 1.8, fov0: 34, fov1: 26, dur: d }), (s, p, t, T, c) => { stand(c.hero, KX[1] - 1.5, 1.8, t, 'neutral'); SCR(s.dyn.kscr1, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }, { tight: true }),
  SM(22, 0, d => RIG.orbit(ctr(KX[1] - 1.5, 1.9, 1.7), { az0: 30, az1: -60, d: 4, h: 1.9, fov: 36, dur: d }), (s, p, t, T, c) => { stand(c.hero, KX[1] - 1.5, 1.8, t, 'worried', { dir: Math.sin(t * 3) * 0.9 }); SCR(s.dyn.kscr1, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }),
  SM(23, 0, d => RIG.push(ctr(8.4, 3.4, 1.4), { az: -20, d0: 9, d1: 5.5, h0: 2.8, h1: 2.0, fov0: 38, fov1: 34, dur: d }), (s, p, t, T, c) => { stand(c.hero, KX[1] - 1.5, 1.8, t, 'lidded', { dir: 0.5 }); SCR(s.dyn.kscr1, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }),
  SM(24, 0, d => RIG.dollyZoom(ctr(6.2, 2.0, 1.7), { az: 40, d0: 3, d1: 9, h: 2, fov0: 46, dur: d }), (s, p, t, T, c) => { stand(c.hero, KX[1] - 1.5, 1.8, t, 'shock', { dir: -0.9 }); cashier(c, 'A', t, 'lidded'); LAMP(s.dyn.lampA, '#2fd56b'); }),
  SM(25, 0, d => RIG.push(ctr(LX.A + 0.5, 1.5, 1.7), { az: -6, d0: 15, d1: 8, h0: 3.4, h1: 2.4, fov0: 36, fov1: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'neutral'); LAMP(s.dyn.lampA, '#2fd56b'); SCR(s.dyn.scrA, ['LANE 1', 'OPEN'], '#14522c', '#d7ffe3', true); }),
  SM(26, 0, d => RIG.hold(ctr(LX.A + 0.6, 2.4, 1.7), { az: 20, d: 7.5, h: 2.4, fov: 34, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'lidded', { arms: [{ a: 0.3, e: 0.3 }, { a: 0.8, e: 1.9 }] }); LAMP(s.dyn.lampA, '#2fd56b'); }),
  SM(27, 0, d => RIG.loom(ctr(KX[1] - 1.5, 1.8, 2.75), { az: 16, d0: 3.8, d1: 2.7, h: 1.2, fov: 40, dur: d }), (s, p, t, T, c) => { stand(c.hero, KX[1] - 1.5, 1.8, t, 'lidded', { arms: [{ a: 0.16, e: 0.18 }, { a: 0.16, e: 0.18 }] }); }),
  SM(28, 0, d => RIG.track(ctr(KX[1] - 1.5, 3.0), ctr(LX.A + 3, 5.2), { az: 14, d: 7, h: 1.8, lead: 0.3, fov: 36, dur: d }), (s, p, t, T, c) => { walkBetween(c.hero, t, [KX[1] - 1.5, 2.6], [LX.A + 3.2, 5.6], 0.2, 3.3, 'lidded'); pushCart(s, c.hero); cashier(c, 'A', t, 'neutral'); }),
  SM(29, 0, d => RIG.loom(ctr(LX.A + 1.15, -1.05, 1.6), { az: 10, d0: 4.2, d1: 3.0, h: 1.0, fov: 40, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, t > 0.6 ? 'happy' : 'lidded', { tilt: t > 0.6 ? 0.1 : 0 }); }),
  SM(30, 0, d => RIG.push(ctr(LX.A + 1.15, -1.05, 1.7), { az: -12, d0: 4.4, d1: 3.0, h0: 1.9, h1: 1.7, fov0: 34, fov1: 30, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'happy', { arms: [{ a: 0.3, e: 0.3 }, { a: 2.3, e: 0.6 }] }); }),
  SM(31, 0, d => RIG.hold(ctr(LX.A, 3.9, 2.75), { az: 18, d: 3.4, h: 1.8, fov: 30, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.A, 3.9, t, 'smile'); pushCart(s, c.hero); }),
  SM(32, 0, d => RIG.orbit(ctr(LX.A, 3.5, 2.7), { az0: -30, az1: 35, d: 3.8, h: 1.7, fov: 32, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.A, 3.5, t, 'happy', { arms: [{ a: 0.3, e: 0.3 }, { a: 2.3, e: 0.5 }] }); pushCart(s, c.hero); }),
  SM(33, 0, d => RIG.track(ctr(LX.A, 3.5, 1.4), ctr(LX.A, 0.6, 1.4), { az: -26, d: 5.5, h: 2.2, lead: 0.3, fov: 36, dur: d }), (s, p, t, T, c) => { stand(c.hero, LX.A, 3.2, t, 'smile'); pushCart(s, c.hero); reach(c.hero, 1, [LX.A + 0.25, 1.35 - 0.1 * Math.sin(t * 6)]); cashier(c, 'A', t, 'smile'); const n = Math.min(8, 1 + Math.floor(t * 3)); for (let i = 0; i < n; i++) { const b = s.items[i]; b.visible = true; b.position.set(LX.A - 0.2 + (i % 2) * 0.35, 1.05, 0.1 + i * 0.3); } }),
  SM(34, 0, d => RIG.push(ctr(LX.A + 1.15, -0.4, 1.5), { az: 25, d0: 5.4, d1: 3.4, h0: 2.2, h1: 1.9, fov0: 36, fov1: 30, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'neutral'); reach(c.cA, 0, [LX.A + 0.1, 1.2 + 0.05 * Math.sin(t * 9)]); BELT(s, 'A', 6); SCR(s.dyn.scrA, ['ITEM 1', '2.49'], '#183d5c', '#9fe0ff', true); }),
  SM(35, 0, d => RIG.push(ctr(LX.A + 1.15, -0.4, 1.5), { az: -20, d0: 5.0, d1: 3.2, h0: 2.0, h1: 1.8, fov0: 36, fov1: 30, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'neutral'); reach(c.cA, 0, [LX.A + 0.1, 1.2 + 0.05 * Math.sin(t * 9)]); BELT(s, 'A', 5); SCR(s.dyn.scrA, ['ITEM 2', '5.99'], '#183d5c', '#9fe0ff', true); }),
  SM(36, 0, d => RIG.dollyZoom(ctr(LX.A + 1.15, -0.45, 1.5), { az: -14, d0: 3.4, d1: 6.5, h: 1.9, fov0: 44, dur: d }), (s, p, t, T, c) => { cashier(c, 'A', t, 'shock'); BELT(s, 'A', 5); LAMP(s.dyn.lampA, '#ff3b2f'); SCR(s.dyn.scrA, ['ERROR', 'FROZEN'], '#7a1a14', '#fff', true); }),
  SM(37, 0, d => CH([[0, ctr(LX.A + 1.15, -0.45, 1.7), 8, 2.6, 1.8, 26], [0.7, ctr(LX.A + 1.15, -0.45, 1.7), 8, 2.1, 1.75, 22], [1, ctr(LX.A, 2.2, 1.5), 0, 11, 3.2, 40]])(d), (s, p, t, T, c) => { cashier(c, 'A', t, 'worried', { arms: [{ a: 0.45, e: 1.7 }, { a: 0.45, e: 1.7 }] }); stand(c.hero, LX.A, 3.5, t, 'lidded'); pushCart(s, c.hero); BELT(s, 'A', 5); LAMP(s.dyn.lampA, '#ff3b2f'); SCR(s.dyn.scrA, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }),
];


// the two plan shots (the voice describes a situation: the store is drawn as a diagram, like the references do)
const along = (pts, k) => { const L = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), tot = L.reduce((a, b) => a + b, 0); let d = clamp01(k) * tot; for (let i = 0; i < L.length; i++) { if (d <= L[i] || i === L.length - 1) { const f = L[i] ? d / L[i] : 0; return [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f), i + 1]; } d -= L[i]; } };
const PLAN_CAM = d => RIG.push([0, 0, 0], { az: 0, d0: 0.6, d1: 0.2, h0: 25, h1: 21, fov0: 40, fov1: 36, dur: d });
const planShot = (line, lineEnd, route, hot, counts, badgeLane, badgeVal) => S(line, 0, 'plan', 'store', PLAN_CAM, (s, p, t, T) => { const k = clamp01((T - A(line, 0)) / (A(lineEnd, 0) - A(line, 0))), [hx, hz, n] = along(route, k);
  s.redraw({ hot, counts, hero: [hx, hz], trail: [...route.slice(0, n), [hx, hz]], badge: k > 0.45 ? { [badgeLane]: badgeVal } : {} }); }, { pull: 1, dof: 0 });
for (const l of [12, 13, 25, 26]) SHOTS.splice(SHOTS.findIndex(s => Math.abs(s.at - A(l, 0)) < 1e-6), 1);
SHOTS.push(planShot(12, 14, [[0, 2.7], [0, 3.7], [2.6, 3.7], [2.6, 2.6]], 'C', { A: 3, B: 1, C: 2 }, 'C', 2));
SHOTS.push(planShot(25, 27, [[4.0, 3.2], [4.0, 4.2], [-2.6, 4.2], [-2.6, 1.6]], 'A', { A: 0, B: 1, C: 2 }, 'A', 0));

// prop inserts and the car park: the references cut to a close-up of the idea (or a new place) instead of staying in one room
const insertShot = (line, kind, bg, floor, cam, fn, ex = {}) => S(line, 0, 'insert', 'store', cam, (s, p, t, T) => { s.show(kind, bg, floor); fn(s, p, t, T); }, { pull: 1, ...ex });
for (const l of [0, 1, 5, 9, 10, 21, 36, 37]) SHOTS.splice(SHOTS.findIndex(s => Math.abs(s.at - A(l, 0)) < 1e-6), 1);
SHOTS.push(S(0, 0, 'lot', 'dusk', d => CH([[0, [0, 2.2, 1], -16, 19, 2.0, 52], [0.09, [0, 2.2, 1], -16, 13.5, 2.4, 46], [1, [0, 2.2, 1], -16, 12, 6.5, 44]])(d), (s, p, t, T, c) => { walkBetween(c.hero, t, [-5.5, 6.5], [-1.6, -1.2], 0.3, 6.2, 'smile'); }, { place: 'THE GUY WHO ALWAYS PICKS THE WRONG LINE', pull: 1 }));
SHOTS.push(insertShot(5, 'lamp', '#e24a3b', '#ffe0d0', d => RIG.orbit([0, 2.9, 0], { az0: -30, az1: 20, d: 13, h: 3.0, fov: 40, dur: d }), (s, p, t) => { s.bulb.material.emissiveIntensity = t % 0.5 < 0.25 ? 3 : 0.8; }));
SHOTS.push(insertShot(9, 'coupons', '#ffd23a', '#fff1d0', d => RIG.push([0, 1.3, 0], { az: 20, arc: -50, d0: 10, d1: 6, h0: 3.4, h1: 2.4, fov0: 40, fov1: 34, dur: d }), (s, p, t, T) => { s.fly.forEach((q, i) => { const k = (T * 0.7 + i * 0.5) % 3; q.position.set(Math.sin(T * 1.3 + i * 2) * 2.2, 1.6 + k * 1.1, Math.cos(T * 1.1 + i * 3) * 1.4); q.rotation.set(T * 1.5 + i, T + i * 2, T * 0.7); }); }));
SHOTS.push(insertShot(21, 'kiosk', '#e24a3b', '#ffe0d0', d => RIG.push([0, 2.6, 0.7], { az: 8, d0: 15, d1: 10, h0: 3.4, h1: 3.0, fov0: 40, fov1: 36, dur: d }), (s) => { SCR(s.kscr, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }, { dof: 0.15 }));
SHOTS.push(insertShot(36, 'register', '#d63a2f', '#ffd9d0', d => RIG.dollyZoom([0, 2.1, 0], { az: -14, d0: 4.2, d1: 8.5, h: 2.4, fov0: 44, dur: d }), (s, p, t, T) => { SCR(s.rscr, t < 1.6 ? ['ERROR', 'FROZEN'] : ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#7a1a14', '#fff', true); }, { dof: 0.1 }));
for (const l of [17, 18, 19, 20, 22, 23]) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).mood = 'cool';   // the self-checkout corner is lit cold
for (const l of [34, 35]) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).mood = 'alarm';

// four real long takes: the same people stay on screen while the camera travels through several framings (the references' long takes), instead of fused sentence shots whose casts pop in and out
for (const l of [14, 15, 16, 17, 18, 19, 22, 23, 24, 31, 32, 33]) SHOTS.splice(SHOTS.findIndex(s => Math.abs(s.at - A(l, 0)) < 1e-6), 1);
const LT = (line, cam, fn, ex = {}) => S(line, 0, 'supermarket', 'store', cam, (s, p, t, T, c) => { for (const k of 'ABC') LAMP(s.dyn['lamp' + k], '#2fd56b'); fn(s, p, t, T, c); }, { pull: 1, ...ex });
SHOTS.push(LT(14, d => CH([[0, ctr(LX.B + 1, QZ(1)), -22, 7.5, 2.3, 40], [0.3, ctr(LX.C, QZ(1)), 25, 6.5, 2.2, 38], [0.62, ctr(LX.C + 1.2, QZ(2)), -15, 6, 2.4, 36], [1, ctr(LX.C, QZ(2), 2.7), -8, 3.8, 2.2, 32]])(d), (s, p, t, T, c) => {
  walkBetween(c.hero, t, [LX.B, QZ(1)], [LX.C, QZ(2)], 0.2, 1.9, t > 5.4 ? 'shock' : 'determined', t > 5.4 ? { arms: [{ a: 2.2, e: 0.7 }, { a: 2.2, e: 0.7 }] } : {}); if (t < 5.4) pushCart(s, c.hero);
  cashier(c, 'B', t, 'neutral'); stand(c.b1, LX.B, QZ(0), t, 'smile'); cashier(c, 'C', t, t > 5 ? 'worried' : 'smile'); BELT(s, 'C', 4); LAMP(s.dyn.lampA, '#ff3b2f');
  const k = ramp(t, 3.6, 6.4); stand(c.c1, LX.C, QZ(0), t, t < 3.6 ? 'neutral' : 'shock', { arms: t < 3.6 ? undefined : [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.2 }] }); const cm = s.mov.cartC; cm.visible = true; cm.position.set(LX.C + 0.7 + k * 2.4, 0, QZ(0) + 0.2 + k * 5.2); cm.rotation.y = 0.5; stand(c.c2, LX.C, QZ(1), t, 'lidded'); }));
SHOTS.push(LT(17, d => CH([[0, ctr(LX.C, QZ(2), 2.5), -10, 4.4, 2.3, 36], [0.28, ctr(KX[0], 1.0, 1.8), 14, 8.5, 2.5, 40], [0.58, ctr(KX[0] - 1.3, 2.0, 1.6), 18, 5.5, 2.0, 34], [1, ctr(KX[1] - 1.5, 2.2, 2.2), 25, 5.8, 2.0, 34]])(d), (s, p, t, T, c) => {
  walkBetween(c.hero, t, [LX.C, QZ(2)], [KX[1] - 1.5, 2.4], 2.4, 6.4, t < 2.4 ? 'lidded' : 'happy', t < 2.4 ? { dir: 1 } : {}); pushCart(s, c.hero);
  stand(c.k1, KX[0] - 1.3, 2.0, t, 'neutral', { arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 1.0 }] }); s.mov.basket.visible = true; s.mov.basket.position.set(KX[0] - 1.3, 0, 1.0); SCR(s.dyn.kscr0, ['SCAN ITEM'], '#14522c', '#d7ffe3', true); SCR(s.dyn.kscr1, ['WELCOME'], '#14522c', '#d7ffe3', true); }, { mood: 'cool' }));
SHOTS.push(LT(22, d => CH([[0, ctr(KX[1] - 1.5, 1.9, 1.9), 30, 4.2, 1.9, 36], [0.34, ctr(8.4, 3.4, 1.4), -20, 7, 2.2, 36], [0.66, ctr(KX[1] - 1.5, 1.8, 1.8), 25, 6, 2.0, 36], [1, ctr(-2, 2.0, 1.7), 20, 15, 2.6, 40]])(d), (s, p, t, T, c) => {
  stand(c.hero, KX[1] - 1.5, 1.8, t, t < 5.4 ? (t < 2.6 ? 'worried' : 'lidded') : 'shock', { dir: t < 2.6 ? Math.sin(t * 3) * 0.9 : t < 5.4 ? 0.5 : -0.9 }); cashier(c, 'A', t, 'lidded'); SCR(s.dyn.kscr1, ['PLEASE WAIT', 'FOR AN', 'ATTENDANT'], '#b3261e', '#fff', true); }, { mood: 'cool' }));
SHOTS.push(LT(31, d => CH([[0, ctr(LX.A, 3.6, 2.7), 18, 3.6, 2.0, 30], [0.45, ctr(LX.A, 3.5, 2.5), -30, 4.2, 1.9, 32], [1, ctr(LX.A + 0.4, 1.4, 1.5), -22, 6, 2.2, 36]])(d), (s, p, t, T, c) => {
  stand(c.hero, LX.A, 3.3, t, t < 1.8 ? 'smile' : 'happy'); pushCart(s, c.hero); if (t > 2.2) reach(c.hero, 1, [LX.A + 0.25, 1.35 - 0.1 * Math.sin(t * 6)]); cashier(c, 'A', t, 'smile'); const n = Math.min(8, Math.max(0, Math.floor((t - 2.4) * 3))); for (let i = 0; i < n; i++) { const b = s.items[i]; b.visible = true; b.position.set(LX.A - 0.2 + (i % 2) * 0.35, 1.05, 0.1 + i * 0.3); } }));
SHOTS.forEach(s => { s.tight = true; }); for (const l of [4, 16, 21, 27, 29, 30, 31, 32, 36]) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).pull = 1;   // deliberate close-ups; every other shot is pulled back to show the world
for (const [l, fg] of []) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).fg = fg;   // out-of-focus foreground, the reference's depth cue
for (const [l, r] of [[6, 0.07], [11, -0.06], [17, 0.08], [24, -0.07], [29, 0.05]]) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).roll = p => r * Math.sin(p * 3);
for (const l of [3]) (SHOTS.find(s => Math.abs(s.at - A(l, 0)) < 1e-6) ?? {}).topdown = true;   // the cameras of this film are authored: no automatic pull-back, clamp or yaw
SHOTS.sort((a, b) => a.at - b.at);
// long takes: the reference holds 10-22 shots a minute and lets the camera travel through several framings. Neighbouring sentence shots are fused: the camera of the first runs on, a slow glide carries it to the framing of the next, the acting of each part stays its own.
for (const grp of [[2, 3, 4], [6, 7, 8], [27, 28], [29, 30], [34, 35]]) {
  const i0 = SHOTS.findIndex(s => Math.abs(s.at - A(grp[0], 0)) < 1e-6); if (i0 < 0 || grp.length < 2) continue;
  const parts = grp.map((l, k) => SHOTS[i0 + k]); if (parts.some((p, k) => !p || Math.abs(p.at - A(grp[k], 0)) > 1e-6)) continue;
  const end = SHOTS[i0 + grp.length]?.at ?? DURATION, a1 = parts[0], GLIDE = 1.6, starts = parts.map(p => p.at), durs = parts.map((p, k) => (parts[k + 1]?.at ?? end) - p.at);
  SHOTS.splice(i0, grp.length, { ...a1, keysF: d => parts.flatMap((p, k) => { const t0 = starts[k] - a1.at, ks = p.keysF(Math.max(0.6, durs[k] - (k ? GLIDE : 0))); return ks.map(q => [t0 + (k ? GLIDE : 0) + q[0] - (k ? 0 : 0), q[1], q[2], q[3]]); }),
    update(s, p, t, T) { let k = starts.length - 1; while (k > 0 && T < starts[k]) k--; const tl = T - starts[k]; parts[k].update(s, tl / durs[k], tl, T); }, pull: Math.max(...parts.map(q => q.pull ?? 1.5)), fg: parts.find(q => q.fg)?.fg, roll: parts.find(q => q.roll)?.roll, topdown: parts.some(q => q.topdown), tight: true });
}
SHOTS.forEach((s, i) => { s.cut = i % 5 === 3; });   // about one join in five is a hard cut, the rest are short cross-dissolves
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = Math.max(0.3, (SHOTS[i + 1]?.at ?? DURATION) - s.at); s.keys = s.keysF(s.dur); if (!s.tight) { const Z = s.zoom ?? 1.3; const B = SETB[s.set], R = WALLM[s.set] && ROOMB[s.set], cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)); const YAWS = [0, -62, 48, 75, -40, 70, -75, 35, -70, 20], yw0 = YAWS[i % YAWS.length], yaw = (!R ? yw0 * 0.25 : Math.abs(yw0) > 100 && s.usesPhone ? yw0 * 0.4 : yw0) * Math.PI / 180, cy = Math.cos(yaw), sy = Math.sin(yaw);   // the camera goes round the subject (sides, three-quarter, reverse), not only from the front
    s.keys = s.keys.map(([t, p, l, f]) => { const q = [l[0] + (p[0] - l[0]) * Z, l[1] + (p[1] - l[1]) * Z, l[2] + (p[2] - l[2]) * Z]; { const dx = q[0] - l[0], dz = q[2] - l[2]; q[0] = l[0] + dx * cy + dz * sy; q[2] = l[2] - dx * sy + dz * cy; }
      if (R) return [t, [cl(q[0], R[0] + 1.7, R[1] - 1.7), cl(q[1], 0.7, 3.2), cl(q[2], R[2] + 1.7, R[3] - 1.7)], l, Math.min(68, f * (Z > 1.5 ? 1.6 : 1.35))];   // always inside the walls and under the ceiling
      return [t, [cl(q[0], -B[0], B[0]), q[1], Math.min(q[2], B[1] + 3)], l, Math.min(68, f * (Z > 1.5 ? 1.6 : 1.35))]; }); } s.keys[s.keys.length - 1][0] = Math.max(s.keys[s.keys.length - 1][0], s.dur); });
SHOTS.forEach(s => { const R = ROOMB[s.set], cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), Z = s.pull ?? 1.5; if (R) s.keys = s.keys.map(([t, p0, l, f]) => { const p = [l[0] + (p0[0] - l[0]) * Z, l[1] + (p0[1] - l[1]) * Z, l[2] + (p0[2] - l[2]) * Z]; return [t, [cl(p[0], R[0] + 0.7, R[1] - 0.7), cl(p[1], 0.45, s.topdown ? 4.3 : 4.0), cl(p[2], R[2] + 0.7, R[3] - 0.7)], l, f]; }); });   // authored cameras, only kept inside the room
const WORDS = WJ.words;

const CAPTIONS = WORDS.map(([word, a, b], i) => ({ word, t0: a, t1: Math.min(WORDS[i + 1]?.[1] ?? b + 0.4, b + 0.5) }));

function shotAt(T) { let i = SHOTS.findIndex(s => T < s.start + s.dur); return i < 0 ? SHOTS.length - 1 : i; }

function drawChip(T) {
  const s = SHOTS[shotAt(T)], place = typeof s.place === 'function' ? s.place(T - s.start, s.dur) : s.place; if (!place) return;
  const a = clamp01((T - s.start) / 0.3) * clamp01((s.start + s.dur - T) / 0.25 + 0.2); cctx.save(); cctx.globalAlpha = a; cctx.translate(W / 2, H * 0.1 + (1 - a) * -14);
  let fs = Math.round(30 * SCALE); cctx.font = `800 ${fs}px "Arial Black", Arial, sans-serif`; while (cctx.measureText(place).width > W - 120 * SCALE && fs > 12) { fs -= 2; cctx.font = `800 ${fs}px "Arial Black", Arial, sans-serif`; }   // a long title shrinks to fit the frame
  cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
  const w = cctx.measureText(place).width + 48 * SCALE, h = 56 * SCALE; cctx.fillStyle = 'rgba(15,20,40,.72)'; cctx.beginPath(); cctx.roundRect(-w / 2, -h / 2, w, h, h / 2); cctx.fill();
  cctx.fillStyle = '#fff'; cctx.fillText(place, 0, 2 * SCALE); cctx.restore();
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
  if (i > 0 && i % 3 !== 2 && s.dur > 2.0 && T > s.start + s.dur - 0.45) return s.start + s.dur - 0.45;   // late stills: camera and figures rest for a moment before the join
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
    const W = 1e-6, toNext = SHOTS[i + 1] ? SHOTS[i + 1].start - T : 9, fromStart = i > 0 ? T - s.start : 9, d = Math.min(toNext, fromStart), j = toNext < fromStart ? i + 1 : i;
    const w = clamp01(1 - d / W); mixMat.uniforms.whip.value = w * w * (3 - 2 * w);
    mixMat.uniforms.wdir.value.set(j % 2 ? 1 : -1, j % 3 === 0 ? 0.18 : -0.08);
    mixMat.uniforms.tilt.value = 0;
  }
  // the light drifts through each shot (the references' brightness changes inside a shot)
  { const m = SETS[SHOTS[i].set].mood; renderer.toneMappingExposure = (m?.exp ?? 1.3) * (0.97 + 0.06 * clamp01((T - s.start) / s.dur));
    for (const c of [rtA, rtB]) c.bloom.threshold = m?.bloomT ?? 1.6; mixMat.uniforms.sat.value = m?.sat ?? 0.98; mixMat.uniforms.gain.value.set(...(m?.gain ?? [1, 1, 1])); mixMat.uniforms.lift.value = m?.lift ?? 0.07; mixMat.uniforms.cctv.value = s.cctv ? 1 : 0; mixMat.uniforms.time.value = (T * 7.3) % 50;
    mixMat.uniforms.dof.value = s.dof ?? 0; mixMat.uniforms.dofY.value = s.dofY ?? 0.5; }
  renderer.setRenderTarget(null);
  if (!window.NODRAW) renderer.render(quadScene, quadCam);
  drawCaption(Tc);
}

window.SHORT = {
  fps: FPS, width: W, height: H, duration: DURATION,
  captions: CAPTIONS,
  shots: SHOTS.map(s => ({ start: s.start, dur: s.dur, text: s.text })),
};
window.frameKey = T => { T = Math.min(Math.max(T, 0), DURATION - 1e-6); return holdT(T) + '|' + CAPTIONS.findIndex(c => T >= c.t0 && T < c.t1); };   // two frames with the same key are the same picture
window.frameLuma = () => { const c = document.createElement('canvas'); c.width = 24; c.height = 40; const g = c.getContext('2d'); g.drawImage(renderer.domElement, 0, 0, 24, 40); const d = g.getImageData(0, 0, 24, 40).data; let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i] + d[i + 1] + d[i + 2]; return m / (d.length / 4 * 3); };   // a blank frame reads ~0: the renderer retries it
window.seek = seek; window.DBG = { SETS, THREE, camera, SHOTS, shotAt, PEOPLE, LODS, UIT, MOOD, capCanvas, bodyTexture, headTexture, inScene };   // used by colab/export_frames.mjs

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
    const cp = camera.position, dx = cp.x - c.x, dz = cp.z - c.z, L = g.userData.look; const hands = rigPoints(L, P).arms.map(r => [g.position.x + r.h[0], g.position.y + r.h[1], g.position.z]);
    people.push({ who: g.userData.look.body, az: Math.atan2(dx, dz) * 180 / Math.PI, el: Math.atan2(cp.y - c.y, Math.hypot(dx, dz)) * 180 / Math.PI, hands, sig: [L.shape || 'bean', L.hat || '-', L.hair || '-', L.garment, L.beard ? 'b' : '', L.glasses ? 'g' : '', L.stache ? 'm' : ''].join('|'), hx: (a.x + 1) / 2, hy: (1 - a.y) / 2, hw: Math.abs(b.x - a.x), fy: (1 - ft.y) / 2, behind: a.z > 1,
      pose: [...P.arms.flatMap(r => [r.a, r.e]), P.hb || 0, P.tilt, P.lean, P.mouth, P.bob, P.squash, P.dir || 0], face: P.face });
  }
  const labels = [];
  for (const m of set.labels ?? []) { if (!vis(m)) continue; m.getWorldPosition(c); const q = c.clone().project(camera); if (q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
    const w = m.geometry.parameters.width * m.getWorldScale(ws).x; e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(w / 2).add(c); labels.push({ x: (q.x + 1) / 2, y: (1 - q.y) / 2, w: Math.abs(e.project(camera).x - q.x) }); }
  const d = camera.getWorldDirection(new THREE.Vector3());
  const ph = vis(set.phone) ? set.phone.getWorldPosition(new THREE.Vector3()).toArray() : null;
  return { phone: ph, phoneFree: !!s.phoneFree, shot: i, set: s.set, mood: set.moodName, cctv: !!s.cctv, people, labels, cam: { pos: camera.position.toArray(), dir: d.toArray(), fov: camera.fov } };
};
