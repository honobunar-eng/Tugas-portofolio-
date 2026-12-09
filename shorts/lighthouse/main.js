// "The Lighthouse": a 59 s vertical Short in three.js, timed to audio/voice.mp3.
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
import { headTexture, bodyTexture, drawDecals, rigPoints, drawCharacter, defaultPose, lerpPose, evalClip, walkPose, POSES, SHAPES as CSHAPES, LH_LOOKS, PASSENGER_LOOKS } from './character.js';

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
const model = name => LOADS.push(gltfLoader.loadAsync(`./assets/models/${name}/${name}_1k.gltf`).then(g => { MODELS[name] = g.scene; }));
['Lantern_01', 'WoodenTable_01', 'vintage_oil_lamp', 'WoodenChair_01', 'dutch_ship_medium', 'vintage_radio_transceiver', 'lifebuoy', 'wooden_crate_01', 'caged_hanging_light', 'metal_office_desk'].forEach(model);
// a placed copy; s in world units per metre (a figure is ~2.2 units, so ~1.2 units per metre)
function place(name, parent, p, ry = 0, s = 1.25) {
  const m = MODELS[name].clone(true);
  m.position.set(...p); m.rotation.y = ry; m.scale.setScalar(s);
  m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  parent.add(m); return m;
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
  const r = drawCharacter(c, u.look, u.pose, { x: cw / 2, y: ch - FOOT * px, px, T, phase: u.phase, light: u.light, noShadow: true });
  u.hands = r.hands;
  u.tex.needsUpdate = true;
  u.blob.material.opacity = u.pose.alpha;
}

// acting: P(base, overrides) builds a pose from the library; act() eases through keys [t, pose, ease?]
const P = (base, o = {}) => {
  const p = lerpPose(POSES[base] || POSES.idle, POSES[base] || POSES.idle, 0); const { arms, legs, ...r } = o; Object.assign(p, r);
  arms?.forEach((x, i) => x && (p.arms[i] = { ...p.arms[i], ...x })); legs?.forEach((x, i) => x && (p.legs[i] = { ...p.legs[i], ...x })); return p;
};
const act = (g, t, keys) => { g.userData.pose = evalClip(keys.map(([kt, pose, ease]) => ({ t: kt, pose, ease })), t); return g.userData.pose; };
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
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(...p); m.rotation.set(...r); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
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
const n3 = (x, y, z) => Math.sin(x * 1.7 + y * 2.3) * 0.5 + Math.sin(y * 2.9 + z * 1.3 + 1.7) * 0.3 + Math.sin(z * 2.1 - x * 1.1 + 4.0) * 0.2;   // cheap smooth noise
const KEEPER = 'E. HALLORAN', KEEPER_FULL = 'Elias Halloran', ISLAND = 'GULL ROCK';
const fitModel = (name, len) => { const m = MODELS[name]; const b = new THREE.Box3().setFromObject(m), s = new THREE.Vector3(); b.getSize(s); return len / Math.max(s.x, s.z); };

// painted night sky: deep blue at the top to a bright moonlit teal at the horizon, stars, soft cloud bands
const skyTex = canvasTex(2048, 1024, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#13265a'); g.addColorStop(0.35, '#2a5596'); g.addColorStop(0.5, '#6e9ec4'); g.addColorStop(0.53, '#8fb6cc'); g.addColorStop(1, '#2a4a6a');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { const y = rnd() * h * 0.46, a = 0.3 + 0.7 * rnd() * (1 - y / (h * 0.5)); c.fillStyle = `rgba(255,255,240,${a})`; c.beginPath(); c.arc(rnd() * w, y, rnd() < 0.04 ? 2.2 : 1.1, 0, 7); c.fill(); }
  for (let i = 0; i < 26; i++) { const x = rnd() * w, y = h * (0.28 + rnd() * 0.2), rw = 120 + rnd() * 260, rh = 14 + rnd() * 22;
    const cg = c.createRadialGradient(x, y, 0, x, y, rw); cg.addColorStop(0, 'rgba(190,215,240,.35)'); cg.addColorStop(1, 'rgba(190,215,240,0)'); c.fillStyle = cg; c.save(); c.translate(x, y); c.scale(1, rh / rw); c.translate(-x, -y); c.beginPath(); c.arc(x, y, rw, 0, 7); c.fill(); c.restore(); }
});
function skyDome(sc) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(230, 48, 24), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, color: new THREE.Color('#ffffff').multiplyScalar(1.05) }));
  m.userData.noAO = true; sc.add(m);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(256, 256, (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#fffbea'); g.addColorStop(0.28, '#fff4d0'); g.addColorStop(0.3, 'rgba(255,240,200,.5)'); g.addColorStop(1, 'rgba(200,220,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(200,190,160,.35)'; for (const [x, y, r] of [[110, 110, 14], [150, 140, 10], [120, 150, 8]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } }), fog: false, depthWrite: false, transparent: true }));
  moon.position.set(-60, 75, -190); moon.scale.setScalar(70); sc.add(moon);
  return m;
}
// the sea: rolling bands of colour, a moon path, foam where it meets the island; fades into the horizon
function seaMesh(sc, island = [0, -6, 11.5]) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, deep: { value: new THREE.Color('#1f5a86') }, light: { value: new THREE.Color('#4f9cc0') }, horizon: { value: new THREE.Color('#86b0c8') }, isl: { value: new THREE.Vector3(...island) } },
    vertexShader: 'varying vec3 wp; void main(){ vec4 p = modelMatrix * vec4(position, 1.); wp = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `uniform float time; uniform vec3 deep, light, horizon, isl; varying vec3 wp;
      void main(){
        float w = sin(wp.x * .35 + time * 1.1) * .5 + sin(wp.z * .52 - time * 1.4 + wp.x * .2) * .5 + sin((wp.x + wp.z) * 1.3 + time * 2.) * .25;
        vec3 c = mix(deep, light, smoothstep(-1.2, 1.4, w));
        float stripe = smoothstep(.9, 1., sin(wp.z * 1.4 + sin(wp.x * .5) * 2. - time * 1.8)) * .12; c += stripe * vec3(.7, .85, 1.);
        float path = exp(-pow(wp.x + 3. - (wp.z - cameraPosition.z) * .3, 2.) / 40.) * step(wp.z, cameraPosition.z);
        c += path * smoothstep(.55, 1., sin(wp.x * .9 + sin(wp.z * .35) * 2. + time * 1.4) * .5 + .5) * vec3(1., .95, .8) * .5;
        float r = length(wp.xz - isl.xy) - isl.z; c = mix(c, vec3(.92, .96, 1.), smoothstep(1.4, 0., r) * (.55 + .45 * sin(time * 2. + wp.x * 3.)) * step(-.5, r));
        float d = length(wp.xz - cameraPosition.xz); c = mix(c, horizon, smoothstep(25., 170., d));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), mat); m.rotation.x = -Math.PI / 2; m.position.y = -1.4; m.userData.noAO = true; sc.add(m);
  return mat;
}
// lighthouse beam: two soft additive cones turning around the lamp
function beamCone() {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { k: { value: 1 } },
    vertexShader: 'varying float v; varying vec3 n, vv; void main(){ v = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); vv = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float k; varying float v; varying vec3 n, vv; void main(){ float e = pow(abs(dot(n, vv)), 1.5); gl_FragColor = vec4(vec3(1., .93, .7) * pow(v, 1.6) * e * .45 * k, 1.); }' });
  const g = new THREE.Group();
  for (const sd of [1, -1]) { const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 42, 32, 1, true), mat); cone.rotation.z = sd * Math.PI / 2; cone.position.x = sd * 21; cone.userData.noAO = true; g.add(cone); }
  g.mat = mat; return g;
}

// ---- passengers: near ones are full cards, the far crowd is an instanced billboard atlas (back and front rows)
const PALE = new THREE.Color('#c9d8ec').multiplyScalar(1.22);
const crowdAtlas = canvasTex(2048, 1280, (c, w, h) => {
  PASSENGER_LOOKS.forEach((L, i) => [true, false].forEach((back, row) => {
    drawCharacter(c, L, P('idle', { back, face: 'neutral', dir: back ? 0 : (i % 3 - 1) * 0.2 }), { x: i * 256 + 128, y: row * 640 + 640 - 18, px: 150, T: i, noShadow: true });
  }));
});
function farCrowd(sc, spots) {
  const geo = new THREE.PlaneGeometry(256 / 150, 640 / 150); geo.translate(0, 640 / 150 / 2 - 18 / 150, 0);
  const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: crowdAtlas }, turned: { value: 0 }, tint: { value: PALE }, fogc: { value: new THREE.Color('#7fa6c0') } },
    vertexShader: `attribute float cell; uniform float turned; varying vec2 vUv; varying float vd;
      void main(){ vec4 c = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.); c.xy += position.xy; vd = -c.z;
        vUv = (uv + vec2(cell, 1. - turned)) / vec2(8., 2.); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 tint, fogc; varying vec2 vUv; varying float vd;
      void main(){ vec4 t = texture2D(map, vUv); if (t.a < .5) discard; vec3 c = t.rgb * tint; c = mix(c, fogc, smoothstep(18., 70., vd) * .6); gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }` });
  crowdAtlas.colorSpace = THREE.NoColorSpace;
  const im = new THREE.InstancedMesh(geo, mat, spots.length), cell = new Float32Array(spots.length), M = new THREE.Matrix4();
  spots.forEach(([x, y, z], i) => { im.setMatrixAt(i, M.makeTranslation(x, y, z)); cell[i] = (i * 5 + (i >> 3)) % 8; });
  geo.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 1)); im.frustumCulled = false; im.userData.noAO = true; sc.add(im);
  return mat;
}

// ---- canvases for the inserts
const tallyTex = canvasTex(1024, 1024, (c, w, h, n = 30, year = 1964) => {
  c.fillStyle = '#e6dcc6'; c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(120,100,70,.08)'; for (let i = 0; i < 400; i++) c.fillRect(rnd() * w, rnd() * h, 3, 3);
  c.strokeStyle = 'rgba(60,45,30,.25)'; c.lineWidth = 2; for (let i = 0; i < 1400; i++) { const x = 40 + (i % 70) * 13.5, y = 40 + Math.floor(i / 70) * 46; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 2, y + 22); c.stroke(); }   // every night, small
  c.strokeStyle = '#2a1e14'; c.lineWidth = 9; c.lineCap = 'round';   // every year, big
  for (let i = 0; i < n; i++) { const gI = Math.floor(i / 5), k = i % 5, gx = 90 + (gI % 3) * 290, gy = 300 + Math.floor(gI / 3) * 260;
    if (k < 4) { c.beginPath(); c.moveTo(gx + k * 46, gy); c.lineTo(gx + k * 46 + 8, gy + 150); c.stroke(); } else { c.beginPath(); c.moveTo(gx - 20, gy + 120); c.lineTo(gx + 190, gy + 30); c.stroke(); } }
  c.fillStyle = '#f6efe0'; c.fillRect(640, 40, 300, 220); c.strokeStyle = '#8a7a60'; c.lineWidth = 3; c.strokeRect(640, 40, 300, 220);
  c.fillStyle = '#b8342a'; c.fillRect(640, 40, 300, 60); c.fillStyle = '#fff'; c.font = '700 40px Georgia'; c.textAlign = 'center'; c.fillText('SEPTEMBER', 790, 84);
  c.fillStyle = '#2a2018'; c.font = '700 110px Georgia'; c.fillText(String(year), 790, 220);
  c.fillStyle = '#2a2018'; c.font = '700 54px Caveat'; c.textAlign = 'left'; c.fillText('ships arrived:', 70, 120); c.fillStyle = '#b8342a'; c.font = '700 96px Caveat'; c.fillText('0', 420, 130);
});
const recordTex = canvasTex(1024, 640, (c, w, h) => {
  c.fillStyle = '#efe6cf'; c.fillRect(0, 0, w, h); c.strokeStyle = '#9a8a6a'; c.lineWidth = 6; c.strokeRect(14, 14, w - 28, h - 28);
  c.fillStyle = '#2a2a3a'; c.font = '700 54px Georgia'; c.fillText('COASTAL LIGHT REGISTER', 60, 100);
  c.font = '400 40px Georgia'; [['Station', `${ISLAND} LIGHT`], ['Keeper', '—'], ['Last signal', 'Sept. 1964'], ['Status', '']].forEach(([a, b], i) => { c.fillStyle = '#6a6050'; c.fillText(a + ':', 60, 200 + i * 80); c.fillStyle = '#1a1a2a'; c.fillText(b, 330, 200 + i * 80); });
  c.save(); c.translate(640, 500); c.rotate(-0.16); c.strokeStyle = '#c0302a'; c.lineWidth = 10; c.strokeRect(-250, -70, 500, 140); c.fillStyle = '#c0302a'; c.font = '900 92px Georgia'; c.textAlign = 'center'; c.fillText('ABANDONED', 0, 34); c.restore();
});
const deathTex = canvasTex(1024, 1024, (c, w, h) => {
  c.fillStyle = '#efe4c8'; c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(140,110,60,.12)'; for (let i = 0; i < 300; i++) { c.beginPath(); c.arc(rnd() * w, rnd() * h, 2 + rnd() * 8, 0, 7); c.fill(); }
  c.fillStyle = '#3a2a1a'; c.font = '700 56px Georgia'; c.textAlign = 'center'; c.fillText(`${ISLAND} · RECORD OF DEATHS`, w / 2, 90);
  c.strokeStyle = '#a89878'; c.lineWidth = 2; for (let y = 150; y < h - 40; y += 64) { c.beginPath(); c.moveTo(50, y); c.lineTo(w - 50, y); c.stroke(); }
  c.textAlign = 'left'; c.font = '400 40px Caveat';
  const rows = [['1949', 'T. Mercer — fisherman'], ['1953', 'A. Doyle — ferryman'], ['1958', 'M. Quill — cook'], ['1964', '']];
  rows.forEach(([y, n], i) => { c.fillStyle = '#4a3a2a'; c.fillText(y, 70, 205 + i * 64); c.fillText(n, 220, 205 + i * 64); });
  c.fillStyle = '#1a1210'; c.font = '700 60px Caveat'; c.fillText(`${KEEPER_FULL} — Keeper`, 220, 400);
  c.font = '400 40px Caveat'; c.fillStyle = '#4a3a2a'; c.fillText('lost with the light, Sept. 1964', 220, 460);
  // the keeper's photograph pinned to the page, sepia
  c.save(); c.translate(690, 640); c.rotate(0.05); c.fillStyle = '#f8f2e4'; c.fillRect(-170, -210, 340, 420); c.fillStyle = '#b8a07a'; c.fillRect(-150, -190, 300, 330);
  c.save(); c.beginPath(); c.rect(-150, -190, 300, 330); c.clip(); c.filter = 'sepia(1) contrast(.9)'; drawCharacter(c, LH_LOOKS.keeper, P('idle', { face: 'neutral' }), { x: 0, y: 330, px: 170, T: 0.5, noShadow: true }); c.restore();
  c.fillStyle = '#4a3a2a'; c.font = '400 34px Caveat'; c.textAlign = 'center'; c.fillText('E. Halloran, 1963', 0, 190); c.restore();
  c.fillStyle = '#9a9a9a'; c.beginPath(); c.arc(690, 440, 12, 0, 7); c.fill();
});
const mapTex = canvasTex(1024, 768, (c, w, h) => {
  c.fillStyle = '#cfe0e6'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8dcb8'; c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.42, 0); c.bezierCurveTo(w * 0.35, h * 0.3, w * 0.5, h * 0.5, w * 0.3, h); c.lineTo(0, h); c.fill();
  c.strokeStyle = '#7a8a90'; c.lineWidth = 1; for (let x = 0; x < w; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y < h; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  c.fillStyle = '#e8dcb8'; c.beginPath(); c.arc(w * 0.74, h * 0.44, 26, 0, 7); c.fill(); c.strokeStyle = '#c0302a'; c.lineWidth = 6; c.beginPath(); c.arc(w * 0.74, h * 0.44, 60, 0, 7); c.stroke();
  c.fillStyle = '#2a3a4a'; c.font = '700 36px Georgia'; c.fillText(ISLAND, w * 0.66, h * 0.58); c.font = '700 30px Georgia'; c.fillText('MAINLAND', 40, 60);
  c.fillStyle = '#c0302a'; c.font = '700 44px Caveat'; c.fillText('closed 1964?', w * 0.62, h * 0.32);
});
const consoleTex = canvasTex(1024, 512, (c, w, h, k = 0) => {
  c.fillStyle = '#4a5450'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2a302e'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
  for (let i = 0; i < 3; i++) { const x = 140 + i * 300, y = 170; c.fillStyle = '#f2ecd6'; c.beginPath(); c.arc(x, y, 95, Math.PI, 0); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 4; c.stroke();
    c.strokeStyle = '#333'; c.lineWidth = 2; for (let a = 0; a <= 10; a++) { const t = Math.PI + a / 10 * Math.PI; c.beginPath(); c.moveTo(x + Math.cos(t) * 80, y + Math.sin(t) * 80); c.lineTo(x + Math.cos(t) * 92, y + Math.sin(t) * 92); c.stroke(); }
    const t = Math.PI * (1.2 + 0.6 * ((i * 0.37 + k) % 1)); c.strokeStyle = '#c0302a'; c.lineWidth = 5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(t) * 85, y + Math.sin(t) * 85); c.stroke(); }
  for (let i = 0; i < 12; i++) { c.fillStyle = i % 3 ? '#2a2a2a' : '#c9a23a'; c.beginPath(); c.arc(90 + i * 75, 340, 22, 0, 7); c.fill(); }
  c.fillStyle = '#9fffc0'; c.fillRect(80, 410, 860, 50); c.fillStyle = '#1a3a2a'; c.font = '700 36px monospace'; c.fillText('CH 16  ·  GULL ROCK  ·  RECEIVING', 110, 448);
});
const viewTex = canvasTex(1024, 1280, (c, w, h, ships = 0) => {   // what the keeper sees through the window: the harbour, empty or full
  const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1d3a72'); g.addColorStop(0.5, '#7aa6c8'); g.addColorStop(0.52, '#3f7aa2'); g.addColorStop(1, '#1d4a70'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff8e0'; c.beginPath(); c.arc(w * 0.75, h * 0.18, 40, 0, 7); c.fill();
  c.fillStyle = '#5a4a3a'; c.fillRect(w * 0.45, h * 0.6, 70, h * 0.4);   // the pier
  for (let i = 0; i < 8; i++) { c.fillStyle = 'rgba(255,220,150,.9)'; c.beginPath(); c.arc(w * 0.47 + (i % 2) * 40, h * (0.62 + i * 0.045), 6, 0, 7); c.fill(); }
  if (ships) for (let i = 0; i < 9; i++) {
    const x = w * (0.08 + (i % 5) * 0.21) + (i > 4 ? 60 : 0), y = h * (0.5 + (i > 4 ? 0.1 : 0.02)), s = i > 4 ? 1.3 : 0.8;
    c.globalAlpha = ships; c.fillStyle = '#2a2a38'; c.beginPath(); c.moveTo(x - 90 * s, y); c.lineTo(x + 90 * s, y); c.lineTo(x + 70 * s, y + 30 * s); c.lineTo(x - 70 * s, y + 30 * s); c.fill();
    c.fillRect(x - 3, y - 150 * s, 6, 150 * s); c.fillStyle = '#d8dcec'; c.beginPath(); c.moveTo(x + 4, y - 140 * s); c.lineTo(x + 70 * s, y - 40 * s); c.lineTo(x + 4, y - 40 * s); c.fill();
    c.fillStyle = '#ffe6a0'; for (const dx of [-60, 0, 60]) { c.beginPath(); c.arc(x + dx * s, y - 8 * s, 6 * s, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(220,235,255,.85)'; for (let k = 0; k < 14; k++) c.fillRect(w * 0.45 - 30 + (k % 7) * 18, h * 0.62 + Math.floor(k / 7) * 50 + k * 14, 8, 22);   // figures on the pier
    c.globalAlpha = 1;
  }
});

// ---------------------------------------------------------------- the island: lighthouse, keeper's cottage, the pier and the harbour
makeSet('island', (set, sc) => {
  sc.background = new THREE.Color('#2a5596'); sc.fog = new THREE.Fog('#7fa6c0', 45, 200);
  sc.environment = ENV(); sc.environmentIntensity = 0.35;
  skyDome(sc); set.sea = seaMesh(sc, [0, -6, -100]);   // the shore foam is a ribbon that follows the beach
  sc.add(new THREE.HemisphereLight('#b4ccf0', '#4a5868', 1.15));
  const moon = new THREE.DirectionalLight('#dce8ff', 2.8); moon.position.set(-18, 22, 44); moon.target.position.set(0, 0, 6); sc.add(moon, moon.target);   // from the front and a little left, low: the flat figures throw long shadows back across the ground, as in the references
  moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 120 }); moon.shadow.bias = -0.0006;
  set.key = moon.position.clone(); set.tint = new THREE.Color('#ecf1ff');
  // ---- island: a terrain with grass, a sand beach and a wet-rock shore; clean colour fields, detail only where the eye goes
  const ISLX = 0, ISLZ = -6, TAU = Math.PI * 2;
  const sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const shoreRf = a => 10.0 + 0.9 * Math.sin(3 * a + 0.5) + 0.5 * Math.sin(7 * a + 2) + 2.2 * Math.exp(-((a - Math.PI / 2) ** 2) / 0.18);   // plateau radius; reaches the pier side
  const hgt = (x, z) => { const dx = x - ISLX, dz = z - ISLZ, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx), R = shoreRf(a); return -2.5 * sm(R, R + 2.8, r); };
  const C = hex => new THREE.Color(hex), cTmp = new THREE.Color();
  const grassA = C('#4f8559'), grassB = C('#3f7557'), grassC = C('#6a9c6c'), sandA = C('#dccb9c'), sandB = C('#b6a679'), wet = C('#44566a');
  const tcol = (x, z, h) => {
    const n = n3(x * 0.35, 0, z * 0.35) * 0.5 + 0.5, n2 = n3(x * 0.9 + 3, 1, z * 0.9) * 0.5 + 0.5;
    cTmp.copy(grassA).lerp(grassB, clamp01(n * 1.3 - 0.2)).lerp(grassC, clamp01(n2 * 1.4 - 0.75));
    if (h < -0.1) cTmp.lerp(sandA, sm(-0.1, -0.35, h));
    if (h < -0.75) cTmp.lerp(sandB, sm(-0.75, -1.2, h));
    if (h < -1.3) cTmp.lerp(wet, sm(-1.3, -1.7, h));
    return cTmp;
  };
  {
    const NR = 64, NS = 140, Rmax = 17, pos = [], col = [], idx = [];
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= NS; j++) { const r = Rmax * i / NR, a = j / NS * TAU, x = ISLX + Math.cos(a) * r, z = ISLZ + Math.sin(a) * r, h = hgt(x, z), c = tcol(x, z, h); pos.push(x, h, z); col.push(c.r, c.g, c.b); }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) { const a = i * (NS + 1) + j, b = a + NS + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const land = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 })); land.receiveShadow = true; sc.add(land);
  }
  // foam where the sea meets the beach: a ribbon that follows the waterline
  {
    const NS = 160, pos = [], col = [], idx = [], K = [[-0.3, 0.9], [0.35, 0.55], [1.1, 0]];
    for (let j = 0; j <= NS; j++) { const a = j / NS * TAU, ca = Math.cos(a), sa = Math.sin(a); let r0 = shoreRf(a); while (r0 < shoreRf(a) + 2.8 && hgt(ISLX + ca * r0, ISLZ + sa * r0) > -1.4) r0 += 0.02;
      for (const [dr, al] of K) { pos.push(ISLX + ca * (r0 + dr), -1.36, ISLZ + sa * (r0 + dr)); col.push(1, 1, 1, al); } }
    for (let j = 0; j < NS; j++) for (let k = 0; k < 2; k++) { const a = j * 3 + k, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx);
    set.foam = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); set.foam.renderOrder = 1; set.foam.userData.noAO = true; sc.add(set.foam);
  }
  // rounded boulders: smooth, mossy on top, shaded by vertex colour (no texture)
  const rockM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 });
  const boulder = (rad, sq = 0.62, sd = 0, tone = '#8d96a2') => {
    let g = new THREE.IcosahedronGeometry(rad, 3); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
    const p = g.attributes.position, v = new THREE.Vector3(), cols = [], base = C(tone);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.2 * n3(v.x * 2 + sd, v.y * 2, v.z * 2 + sd * 1.3) + 0.05 * n3(v.x * 7, v.y * 7 + sd, v.z * 7);
      v.multiplyScalar(k); v.y = v.y > 0 ? v.y * sq : v.y * sq * 0.6; p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals(); const nr = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { const up = nr.getY(i), y = p.getY(i) / rad, n = n3(p.getX(i) * 3, p.getY(i) * 3, p.getZ(i) * 3) * 0.5 + 0.5;
      cTmp.copy(base).multiplyScalar(0.78 + 0.3 * n + 0.12 * y); if (up > 0.72) cTmp.lerp(C('#6f9a62'), clamp01((up - 0.72) * 2.2) * 0.65); cols.push(cTmp.r, cTmp.g, cTmp.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const m = new THREE.Mesh(g, rockM); m.castShadow = m.receiveShadow = true; return m;
  };
  const foamTex = canvasTex(128, 128, (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0.3, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  const putRock = (x, z, rad, sq, sd, tone, sink = 0.3, foam = true) => {
    const m = boulder(rad, sq, sd, tone), h = Math.max(hgt(x, z), -1.4); m.position.set(x, h - rad * sink, z); m.rotation.y = sd * 1.7; sc.add(m);
    if (foam && h < -0.5) { const f = new THREE.Mesh(new THREE.PlaneGeometry(rad * 3.4, rad * 3.4), new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, opacity: 0.8, fog: false })); f.rotation.x = -Math.PI / 2; f.position.set(x, -1.355, z); f.userData.noAO = true; sc.add(f); }
    return m;
  };
  for (let i = 0; i < 30; i++) { const a = i / 30 * TAU + rnd() * 0.12; if (Math.abs(a - Math.PI / 2) < 0.42 || Math.abs(a - Math.PI / 2 - TAU) < 0.42) continue;
    const r = shoreRf(a) + 0.5 + rnd() * 1.7; putRock(ISLX + Math.cos(a) * r, ISLZ + Math.sin(a) * r, 0.55 + rnd() * 0.85, 0.55 + rnd() * 0.3, i + 1, i % 3 ? '#8d96a2' : '#9a9486', 0.32); }
  [[-26, 10, 3.0], [24, 8, 2.4], [-31, -14, 3.6], [29, -12, 2.8], [10, -36, 4.0], [-14, -32, 3.2], [26, 66, 2.6], [-22, 60, 2.2]].forEach(([x, z, r], i) => putRock(x, z, r, 0.95 + (i % 3) * 0.15, 40 + i, '#7f8a98', 0.3));   // sea stacks
  for (let i = 0; i < 6; i++) { const a = 3.6 + i * 0.55; putRock(-3.5 + Math.cos(a) * (3.0 + (i % 2) * 0.5), -9 + Math.sin(a) * (3.0 + (i % 2) * 0.5), 0.45 + (i % 3) * 0.18, 0.7, 70 + i, '#98a0aa', 0.25, false); }   // at the lighthouse foot
  // grass tufts and flowers (instanced), kept off the buildings and the paths
  const okSpot = (x, z) => !(Math.hypot(x + 3.5, z + 9) < 3.9 || (x > -0.2 && x < 8.8 && z > -11.8 && z < -3.0) || (Math.abs(x) < 2.3 && z > -1.5) || Math.hypot(x - 1.2, z + 0.2) < 1.2);
  {
    const blade = (rot, dx) => { const g = new THREE.ConeGeometry(0.055, 0.55, 3); g.translate(0, 0.275, 0); g.rotateZ(rot); g.translate(dx, 0, 0); return g; };
    const tuft = mergeGeometries([blade(0.25, -0.05), blade(-0.2, 0.05), blade(0.05, 0)]), tp = tuft.attributes.position, tc = [];
    for (let i = 0; i < tp.count; i++) { const k = clamp01(tp.getY(i) / 0.55); cTmp.copy(C('#35684a')).lerp(C('#86b890'), k); tc.push(cTmp.r, cTmp.g, cTmp.b); }
    tuft.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
    const N = 760, im = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), N), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3();
    let n = 0; while (n < N) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * (shoreRf(a) - 0.6), x = ISLX + Math.cos(a) * r, z = ISLZ + Math.sin(a) * r; if (!okSpot(x, z) || hgt(x, z) < -0.05) continue;
      const s = 0.5 + rnd() * 0.55; e.set(0, rnd() * 6, 0); q.setFromEuler(e); im.setMatrixAt(n, M.compose(sv.set(x, 0, z), q, new THREE.Vector3(s, s * (0.55 + rnd() * 0.4), s))); im.setColorAt(n, cTmp.setHSL(0.27 + rnd() * 0.05, 0.3, 0.75 + rnd() * 0.3)); n++; }
    im.receiveShadow = true; sc.add(im);
    const FN = 110, fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.075, 0), new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: '#331a1a' }), FN); n = 0; const pal = ['#f4a7c0', '#ffffff', '#ffd75a', '#c8a0f0'];
    while (n < FN) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * (shoreRf(a) - 1.2), x = ISLX + Math.cos(a) * r, z = ISLZ + Math.sin(a) * r; if (!okSpot(x, z) || hgt(x, z) < -0.05) continue;
      fl.setMatrixAt(n, M.compose(sv.set(x, 0.3 + rnd() * 0.2, z), q.identity(), new THREE.Vector3(1, 1, 1))); fl.setColorAt(n, C(pal[n % 4])); n++; }
    sc.add(fl);
  }
  // stepping stones: the cottage door to the gate, and the lighthouse door to the path
  {
    const stoneM = new THREE.MeshStandardMaterial({ color: '#c3bdb0', roughness: 0.9 }), walk = [[2.4, -5.0], [2.0, -3.4], [1.3, -1.6], [0.7, 0.2], [0.3, 2.0], [0.1, 3.8], [-3.5, -6.0], [-3.0, -4.4], [-2.2, -2.9], [-1.1, -1.4]];
    walk.forEach(([x, z], i) => { const s = 0.46 + (i % 3) * 0.05, m = new THREE.Mesh(new THREE.CylinderGeometry(s, s * 1.08, 0.1, 9), stoneM); m.scale.set(1.15, 1, 0.85); m.position.set(x + Math.sin(i * 2.1) * 0.08, 0.03, z); m.rotation.y = i * 1.3; m.castShadow = m.receiveShadow = true; sc.add(m); });
  }
  // ---- the lighthouse: whitewashed tower with red bands on a stone plinth, a corbelled gallery, a glass lantern room with a brass lens
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2a30', metalness: 0.6, roughness: 0.45 }), brass = new THREE.MeshStandardMaterial({ color: '#c9a23a', metalness: 0.85, roughness: 0.3 });
  const plasterTex = canvasTex(256, 512, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '90,100,120' : '255,255,255'},${0.03 + rnd() * 0.05})`; c.fillRect(rnd() * w, 0, 1 + rnd() * 5, h); }
    const g = c.createLinearGradient(0, h * 0.7, 0, h); g.addColorStop(0, 'rgba(80,90,70,0)'); g.addColorStop(1, 'rgba(80,90,70,.18)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  plasterTex.wrapS = THREE.RepeatWrapping; plasterTex.repeat.set(5, 1);
  const LH = new THREE.Group(); LH.position.set(-3.5, 0, -9); LH.scale.setScalar(1.5); sc.add(LH); set.lh = LH;
  const paint = new THREE.MeshStandardMaterial({ map: plasterTex, color: '#f6f3ec', roughness: 0.85 }), redP = new THREE.MeshStandardMaterial({ map: plasterTex, color: '#cf3b30', roughness: 0.7 });
  const stoneB = pbr('castle_brick_02_white', [9, 1.4], { color: '#a9a69e' });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.45, 0.8, 48), stoneB); plinth.position.y = 0.4; plinth.castShadow = plinth.receiveShadow = true; LH.add(plinth);
  const ring0 = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 2.05, 0.18, 48), new THREE.MeshStandardMaterial({ color: '#c8c4bb', roughness: 0.8 })); ring0.position.y = 0.88; LH.add(ring0);
  const rAt = y => lerp(1.72, 1.15, (y - 0.8) / 10.2);
  const tower = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(1.72, 0.8), new THREE.Vector2(1.15, 11.0)], 48), paint); tower.castShadow = tower.receiveShadow = true; LH.add(tower);
  for (const [y0, y1] of [[3.4, 4.9], [7.3, 8.8]]) { const b = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(rAt(y0) + 0.025, y0), new THREE.Vector2(rAt(y1) + 0.025, y1)], 48), redP); b.castShadow = true; LH.add(b);
    for (const y of [y0, y1]) { const t = new THREE.Mesh(new THREE.TorusGeometry(rAt(y) + 0.03, 0.035, 6, 48), new THREE.MeshStandardMaterial({ color: '#e9e5dc', roughness: 0.7 })); t.rotation.x = Math.PI / 2; t.position.y = y; LH.add(t); } }
  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.2, 0.3, 40), new THREE.MeshStandardMaterial({ color: '#b9b5ac', roughness: 0.8 })); cornice.position.y = 10.95; LH.add(cornice);
  for (let i = 0; i < 18; i++) { const a = i / 18 * TAU, c = block(LH, 0.16, 0.34, 0.5, new THREE.MeshStandardMaterial({ color: '#b9b5ac', roughness: 0.8 }), [Math.cos(a) * 1.5, 10.8, Math.sin(a) * 1.5]); c.rotation.y = -a; }
  const gal = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.95, 0.28, 40), dark); gal.position.y = 11.1; gal.castShadow = true; LH.add(gal);
  for (const [y, r] of [[11.95, 1.95], [11.55, 1.95]]) { const rail = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 6, 48), dark); rail.rotation.x = Math.PI / 2; rail.position.y = y; LH.add(rail); }
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, p = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.8), dark); p.position.set(Math.cos(a) * 1.95, 11.64, Math.sin(a) * 1.95); LH.add(p); }
  const lbase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.2, 0.35, 32), new THREE.MeshStandardMaterial({ color: '#25252b', metalness: 0.5, roughness: 0.5 })); lbase.position.y = 11.4; LH.add(lbase);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.5, 32, 1, true), glassMat(0.08)); lantern.position.y = 12.18; LH.add(lantern);
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.5, 0.06), dark); p.position.set(Math.cos(a) * 1.05, 12.18, Math.sin(a) * 1.05); LH.add(p); }
  for (let i = 0; i < 7; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.32 + 0.05 * Math.sin(i * 0.9), 0.022, 6, 20), brass); t.rotation.x = Math.PI / 2; t.position.y = 11.8 + i * 0.1; LH.add(t); }   // the lens, as a stack of brass rings
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.2, 32, 12, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c93a2e', roughness: 0.45, metalness: 0.25 })); dome.position.y = 12.93; dome.castShadow = true; LH.add(dome);
  const dring = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.12, 32), brass); dring.position.y = 12.93; LH.add(dring);
  const vent = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), brass); vent.position.y = 14.15; LH.add(vent);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6), dark); rod.position.y = 14.65; LH.add(rod); block(LH, 0.5, 0.05, 0.02, dark, [0.2, 14.95, 0]);
  // door: stone surround, a teal plank door with an arched head, brass handle, two steps
  const doorM = pbr('brown_planks_05', [1, 2], { color: '#4f8795' }), stoneS = new THREE.MeshStandardMaterial({ color: '#b3afa5', roughness: 0.85 });
  block(LH, 1.35, 2.25, 0.16, stoneS, [0, 1.95, rAt(1.95) + 0.02]);
  block(LH, 1.05, 1.9, 0.1, doorM, [0, 1.9, rAt(1.9) + 0.1]);
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.525, 0.525, 0.1, 20, 1, false, 0, Math.PI), doorM); arch.rotation.x = Math.PI / 2; arch.position.set(0, 2.85, rAt(2.8) + 0.1); LH.add(arch);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), brass); knob.position.set(0.38, 1.85, rAt(1.9) + 0.17); LH.add(knob);
  block(LH, 1.7, 0.18, 0.7, stoneS, [0, 0.99, 2.0]); block(LH, 2.0, 0.2, 0.55, stoneS, [0, 0.9, 2.45]);
  // arched windows between the bands, warm inside
  const winGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd28a').multiplyScalar(1.7) });
  for (const y of [2.6, 6.0, 9.7]) { const z = rAt(y) + 0.02;
    block(LH, 0.62, 0.95, 0.1, stoneS, [0, y, z]); const top = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.1, 14, 1, false, 0, Math.PI), stoneS); top.rotation.x = Math.PI / 2; top.position.set(0, y + 0.47, z); LH.add(top);
    block(LH, 0.44, 0.8, 0.12, winGlow, [0, y, z + 0.02]); const tg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12, 1, false, 0, Math.PI), winGlow); tg.rotation.x = Math.PI / 2; tg.position.set(0, y + 0.4, z + 0.02); LH.add(tg);
    block(LH, 0.04, 0.8, 0.14, dark, [0, y, z + 0.03]); halo(LH, [0, y, z + 0.2], 1.1, '#ffbf70', 0.55); }
  set.lamp = bulb(LH, [0, 12.1, 0], 0.28, '#fff2c8', 4); set.lampHalo = halo(LH, [0, 12.1, 0], 5, '#ffe2a0', 1.2); set.lampLight = plight(LH, [0, 12.1, 0], '#ffe6b0', 30, 40);
  set.beam = beamCone(); set.beam.position.set(0, 12.1, 0); LH.add(set.beam);
  // ---- the keeper's cottage: whitewash over a stone base, a tiled gable roof with a chimney and smoke, shuttered windows, a picket fence
  const wallM = new THREE.MeshStandardMaterial({ map: plasterTex, color: '#f1e7d3', roughness: 0.9 }), trim = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.7 });
  const tileTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); for (let r = 0; r < 8; r++) for (let x = -1; x < 9; x++) { const px = (x + (r % 2) * 0.5) * 32, py = r * 32; c.fillStyle = `rgba(0,0,0,${0.05 + 0.06 * rnd()})`; c.beginPath(); c.arc(px + 16, py + 4, 17, 0, Math.PI); c.fill(); c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 2; c.stroke(); } });
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping; tileTex.repeat.set(3, 1.5);
  const roofM = new THREE.MeshStandardMaterial({ map: tileTex, color: '#c4593f', roughness: 0.72 }), woodM = new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.85 });
  const cot = new THREE.Group(); cot.position.set(4.2, 0, -8.5); cot.scale.setScalar(1.5); sc.add(cot);
  block(cot, 5.2, 2.8, 3.6, wallM, [0, 1.4, 0]); block(cot, 5.34, 0.5, 3.74, stoneB, [0, 0.25, 0]);
  for (const sd of [1, -1]) { const slab = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.12, 2.42), roofM); slab.position.set(0, 3.4, sd * 1.05); slab.rotation.x = sd * 0.52; slab.castShadow = slab.receiveShadow = true; cot.add(slab);
    block(cot, 5.95, 0.08, 0.08, trim, [0, 2.74, sd * 2.1]); }
  block(cot, 5.95, 0.14, 0.2, new THREE.MeshStandardMaterial({ color: '#8f3f2e', roughness: 0.7 }), [0, 4.04, 0]);
  const gshape = new THREE.Shape(); gshape.moveTo(-1.8, 0); gshape.lineTo(1.8, 0); gshape.lineTo(0, 1.2);
  for (const sd of [1, -1]) { const gm = new THREE.Mesh(new THREE.ShapeGeometry(gshape), wallM); gm.material.side = THREE.DoubleSide; gm.rotation.y = sd * Math.PI / 2; gm.position.set(sd * 2.6, 2.8, 0); cot.add(gm); }
  block(cot, 0.6, 2.2, 0.6, stoneB, [1.6, 4.0, -0.6]); block(cot, 0.76, 0.1, 0.76, new THREE.MeshStandardMaterial({ color: '#555a62', roughness: 0.8 }), [1.6, 5.12, -0.6]);
  set.smoke = Array.from({ length: 6 }, (_, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SMOKE(), color: '#e6edf8', transparent: true, depthWrite: false, opacity: 0.4 })); s.userData.noAO = true; cot.add(s); return s; });
  // door (teal planks, white frame, brass knob, stone step), a wall shelf with a lantern
  const cdoor = new THREE.MeshStandardMaterial({ map: doorM.map, color: '#4f8795', roughness: 0.7 });
  for (const sx of [-1.7, -0.7]) block(cot, 0.1, 2.05, 0.14, trim, [sx, 1.02, 1.83]); block(cot, 1.1, 0.1, 0.14, trim, [-1.2, 2.05, 1.83]);
  block(cot, 0.95, 1.95, 0.07, cdoor, [-1.2, 0.98, 1.82]); const ck = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), brass); ck.position.set(-0.88, 0.98, 1.9); cot.add(ck);
  block(cot, 1.5, 0.16, 0.6, stoneS, [-1.2, 0.08, 2.1]);
  block(cot, 0.4, 0.05, 0.34, woodM, [-0.2, 1.55, 1.98]); place('Lantern_01', cot, [-0.2, 1.575, 1.98], 0.3, 1.1); bulb(cot, [-0.2, 1.9, 1.98], 0.05, '#ffd890', 5); halo(cot, [-0.2, 1.9, 2.05], 1.8, '#ffb860', 0.9); plight(cot, [-0.2, 2.0, 2.3], '#ffbe78', 6, 8);
  // windows: white frame, cross bars, warm glass, blue shutters, a flower box
  for (const x of [0.7, 1.95]) {
    block(cot, 0.9, 0.9, 0.06, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf88').multiplyScalar(1.5) }), [x, 1.7, 1.81]); halo(cot, [x, 1.7, 1.95], 1.7, '#ffb860', 0.7);
    for (const sx of [-0.47, 0.47]) block(cot, 0.07, 1.0, 0.1, trim, [x + sx, 1.7, 1.83]); for (const sy of [-0.47, 0.47]) block(cot, 1.0, 0.07, 0.1, trim, [x, 1.7 + sy, 1.83]);
    block(cot, 0.04, 0.9, 0.1, trim, [x, 1.7, 1.84]); block(cot, 0.9, 0.04, 0.1, trim, [x, 1.7, 1.84]);
    for (const sx of [-0.78, 0.78]) block(cot, 0.34, 1.0, 0.05, new THREE.MeshStandardMaterial({ color: '#3f6c8a', roughness: 0.7 }), [x + sx, 1.7, 1.83]);
    block(cot, 1.1, 0.2, 0.3, woodM, [x, 1.12, 1.98]); for (let k = 0; k < 6; k++) { const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 0), new THREE.MeshStandardMaterial({ color: ['#f4a7c0', '#ffd75a', '#ffffff'][k % 3], roughness: 0.7 })); f.position.set(x - 0.4 + k * 0.16, 1.3 + (k % 2) * 0.04, 1.98); cot.add(f); }
  }
  plight(cot, [1.3, 1.8, 2.8], '#ffbe78', 5, 8);
  // picket fence along the front, with a gap for the path
  { const pk = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.75, 0.04), trim, 26), M = new THREE.Matrix4(); let n = 0;
    for (let i = 0; i < 28 && n < 26; i++) { const x = -3.4 + i * 0.27; if (x > -1.95 && x < -0.45) continue; pk.setMatrixAt(n++, M.makeTranslation(x, 0.38, 3.3)); } pk.count = n; pk.castShadow = true; cot.add(pk);
    for (const [a, b] of [[-3.45, -1.95], [-0.45, 3.45]]) block(cot, b - a, 0.06, 0.05, trim, [(a + b) / 2, 0.55, 3.28]); }
  // a water barrel, a woodpile, a crate
  { const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.8, 18), woodM); bar.position.set(2.6, 0.4, 2.0); bar.castShadow = true; cot.add(bar);
    for (const y of [0.15, 0.4, 0.65]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.018, 6, 20), dark); h.rotation.x = Math.PI / 2; h.position.set(2.6, y, 2.0); cot.add(h); }
    const logs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 8), new THREE.MeshStandardMaterial({ color: '#8c6a43', roughness: 0.9 }), 10), M = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)); let n = 0;
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4 - r; k++) logs.setMatrixAt(n++, M.compose(new THREE.Vector3(-2.35 - 0.0 + (k + r * 0.5) * 0.21, 0.1 + r * 0.18, 1.5), q, new THREE.Vector3(1, 1, 1))); logs.castShadow = true; cot.add(logs); }
  set.cotDoor = [4.2 - 1.2 * 1.5, 0, -8.5 + 2.1 * 1.5];
  // distant headlands on the horizon: soft silhouettes that sell the depth
  [[-80, -110, 26, 0.28], [70, -130, 34, 0.3], [-10, -160, 48, 0.22]].forEach(([x, z, r, k], i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 12), new THREE.MeshBasicMaterial({ color: i === 1 ? '#34568a' : '#2e4f80' })); m.scale.y = k; m.position.set(x, -1.4, z); m.userData.noAO = true; sc.add(m); });
  // ---- the pier: crooked weathered planks (instanced, one grain texture), stringers and braced piles, rope rails, bollards, barrels, iron lamp posts
  const grain = canvasTex(256, 32, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); for (let i = 0; i < 26; i++) { c.fillStyle = `rgba(70,45,20,${0.05 + rnd() * 0.08})`; c.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 120, 1 + rnd() * 1.5); }
    for (let k = 0; k < 2; k++) { c.fillStyle = 'rgba(60,38,18,.32)'; c.beginPath(); c.ellipse(20 + rnd() * 216, 6 + rnd() * 20, 5 + rnd() * 5, 2 + rnd() * 2, 0, 0, 7); c.fill(); } });
  { const NPL = 66, deck = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 0.16, 0.36), new THREE.MeshStandardMaterial({ map: grain, roughness: 0.92 }), NPL), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pal = ['#c2a37a', '#b08f68', '#cdb088', '#9d805c', '#b99a72'];
    for (let i = 0; i < NPL; i++) { e.set(0, (rnd() - 0.5) * 0.018, 0); q.setFromEuler(e); deck.setMatrixAt(i, M.compose(sv.set((rnd() - 0.5) * 0.08, -0.08 + (rnd() - 0.5) * 0.012, 4.2 + i * 0.4), q, new THREE.Vector3(0.97 + rnd() * 0.05, 1, 1))); deck.setColorAt(i, C(pal[i % 5]).multiplyScalar(0.88 + rnd() * 0.22)); }
    deck.castShadow = deck.receiveShadow = true; sc.add(deck); }
  const postM = pbr('dark_wooden_planks', [0.3, 2]);
  for (const x of [-1.15, 0, 1.15]) block(sc, 0.2, 0.2, 26, new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.9 }), [x, -0.3, 17]);
  const ropeM = new THREE.MeshStandardMaterial({ color: '#cdb68a', roughness: 0.95 });
  for (let z = 5; z <= 30; z += 3) for (const x of [-1.5, 1.5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 3.4, 10), postM); p.position.set(x, -1.5, z + (rnd() - 0.5) * 0.1); p.castShadow = true; sc.add(p); }
  for (let z = 8; z <= 29; z += 3.5) block(sc, 3.1, 0.14, 0.16, new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.9 }), [0, -0.34, z]);
  for (const sd of [-1, 1]) { const zs = []; for (let z = 8; z <= 29; z += 3.5) zs.push(z);
    zs.forEach((z, i) => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 1.1, 8), postM); p.position.set(sd * 1.55, 0.55, z); p.castShadow = true; sc.add(p);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), woodM); cap.position.set(sd * 1.55, 1.12, z); sc.add(cap);
      if (i) { const a = new THREE.Vector3(sd * 1.55, 0.98, zs[i - 1]), b = new THREE.Vector3(sd * 1.55, 0.98, z), m = a.clone().lerp(b, 0.5); m.y -= 0.14; const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, m, b]), 12, 0.03, 5), ropeM); t.castShadow = true; sc.add(t); } }); }
  for (const [x, z] of [[1.3, 7], [-1.3, 13], [1.3, 19], [-1.3, 25]]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.5, 12), dark); b.position.set(x, 0.25, z); b.castShadow = true; sc.add(b);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.1, 12), dark); c.position.set(x, 0.55, z); sc.add(c); const r = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 6, 16), ropeM); r.rotation.x = Math.PI / 2; r.position.set(x, 0.32, z); sc.add(r); }
  for (const [x, z] of [[-1.2, 10.5], [1.1, 22.5]]) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.8, 18), woodM); bar.position.set(x, 0.4, z); bar.castShadow = true; sc.add(bar);
    for (const y of [0.15, 0.4, 0.65]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.018, 6, 20), dark); h.rotation.x = Math.PI / 2; h.position.set(x, y, z); sc.add(h); } }
  set.lamps = [];
  for (const z of [8, 14, 20, 26]) for (const x of [-1.8, 1.8]) { if ((z / 6 | 0) % 2 === (x > 0 ? 1 : 0)) continue; const sg = Math.sign(x);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.5, 12), dark); base.position.set(x, 0.25, z); sc.add(base);
    const po = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 4.1, 10), dark); po.position.set(x, 2.5, z); po.castShadow = true; sc.add(po);
    for (const y of [0.9, 3.6]) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.028, 6, 14), dark); t.rotation.x = Math.PI / 2; t.position.set(x, y, z); sc.add(t); }
    const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x, 4.45, z), new THREE.Vector3(x - sg * 0.18, 4.72, z), new THREE.Vector3(x - sg * 0.55, 4.4, z)]), 14, 0.035, 6), dark); sc.add(arm);
    place('Lantern_01', sc, [x - sg * 0.5, 3.55, z], 0, 1.55); bulb(sc, [x - sg * 0.5, 3.8, z], 0.07, '#ffd890', 5); set.lamps.push(halo(sc, [x - sg * 0.5, 3.8, z], 2.0, '#ffc070', 0.9)); plight(sc, [x - sg * 0.5, 3.6, z], '#ffc27a', 9, 12); }
  // the gate sign: GULL ROCK on an iron bar between the stone piers
  { const signTex = canvasTex(1024, 192, (c, w, h) => { c.fillStyle = '#2f5a4a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d9b35a'; c.lineWidth = 10; c.strokeRect(14, 14, w - 28, h - 28); c.fillStyle = '#f2e6bc'; c.font = '90px Rye, Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ISLAND, w / 2, h / 2 + 6); });
    const sg = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 0.08), [woodM, woodM, woodM, woodM, new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8 }), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8 })]); sg.position.set(0, 2.95, 5.2); sg.castShadow = true; sc.add(sg);
    block(sc, 3.5, 0.08, 0.08, dark, [0, 3.35, 5.2]); for (const x of [-1.1, 1.1]) block(sc, 0.03, 0.4, 0.03, dark, [x, 3.17, 5.2]); }
  // gate: two stone piers and an iron double gate with a padlocked chain
  const stone = pbr('castle_brick_02_white', [0.6, 1.2], { color: '#bdb6aa' });
  block(sc, 0.7, 3.4, 0.7, stone, [-1.95, 1.7, 5.2]); block(sc, 0.7, 3.4, 0.7, stone, [1.95, 1.7, 5.2]);
  set.gates = [-1, 1].map(sd => { const g = new THREE.Group(); g.position.set(sd * 1.65, 0, 5.2); sc.add(g);
    for (let k = 0; k < 7; k++) block(g, 0.05, 2.7, 0.05, dark, [-sd * (0.1 + k * 0.23), 1.45, 0]);
    for (const y of [0.25, 1.4, 2.65]) block(g, 1.62, 0.07, 0.06, dark, [-sd * 0.81, y, 0]); return g; });
  set.lock = new THREE.Group(); set.lock.position.set(0, 1.45, 5.28); sc.add(set.lock);
  block(set.lock, 0.16, 0.18, 0.07, new THREE.MeshStandardMaterial({ color: '#b8902e', metalness: 0.8, roughness: 0.35 }), [0, 0, 0]);
  set.shackle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 16, Math.PI), new THREE.MeshStandardMaterial({ color: '#aaa', metalness: 0.9, roughness: 0.3 })); set.shackle.position.y = 0.09; set.lock.add(set.shackle);
  place('wooden_crate_01', sc, [-2.7, 0, 6.8], 0.4, 1.55); place('wooden_crate_01', sc, [-2.5, 0.74, 6.7], 1.1, 1.2); place('lifebuoy', sc, [2.0, 1.7, 9.0], -Math.PI / 2, 1.55);
  // ships: one model cloned, moored around the pier and out to sea (hidden until the harbour fills)
  set.ships = new THREE.Group(); sc.add(set.ships);
  const ss = fitModel('dutch_ship_medium', 32);   // a real ship next to people this size
  [[-15, 20, 0.12], [15.5, 27, -0.15], [-16, 44, -0.08], [16.5, 52, 0.2], [-1, 70, 1.4], [-36, 34, 0.4], [36, 42, -0.5], [-30, 76, 0.9], [28, 84, -0.8]].forEach(([x, z, r], i) => {
    const sh = place('dutch_ship_medium', set.ships, [x, -1.8, z], r + Math.PI / 2 * (x < 0 ? 1 : -1), ss);
    for (const [dx, dy] of [[-11, 5.5], [0, 16], [11, 6.5]]) { const p = new THREE.Vector3(dx, dy, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), sh.rotation.y).add(sh.position); halo(set.ships, p.toArray(), 1.6, '#cfe0ff', 0.8); }
  });
  // passengers: near cards on the pier, and the far crowd along the pier and on the decks
  set.crowd = [];
  for (let i = 0; i < 14; i++) { const g = figure(PASSENGER_LOOKS[i % 8], { lod: 0.5 }); g.userData.mat.color.copy(PALE); g.userData.spot = [(i % 2 ? 0.75 : -0.75) + (rnd() - 0.5) * 0.3, 12 + i * 0.95]; set.crowd.push(g); sc.add(g); }
  const spots = [];
  for (let i = 0; i < 40; i++) spots.push([(i % 4 - 1.5) * 0.7 + (rnd() - 0.5) * 0.2, 0, 25 + Math.floor(i / 4) * 0.55]);
  set.ships.children.filter(o => o.isGroup || o.isObject3D).forEach(sh => { if (!sh.isMesh && !sh.isSprite && sh.children.length) for (let k = 0; k < 16; k++) { const p = new THREE.Vector3(-9 + k * 1.1, 3.4, (k % 2) * 1.2 - 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), sh.rotation.y).add(sh.position); spots.push(p.toArray()); } });
  set.far = farCrowd(set.ships, spots);
  set.keeper = figure(LH_LOOKS.keeper, { lod: 1.6 }); sc.add(set.keeper);
  set.reset = () => {
    set.keeper.visible = true; set.keeper.userData.reset(); set.keeper.position.set(0, 0, 9);
    set.ships.visible = false; set.far.uniforms.turned.value = 0;
    set.crowd.forEach(g => { g.visible = false; g.userData.reset(); g.position.set(g.userData.spot[0], 0, g.userData.spot[1]); });
    set.gates.forEach(g => g.rotation.y = 0); set.lock.visible = true; set.shackle.position.y = 0.09;
    set.beam.visible = true; set.beam.mat.uniforms.k.value = 1; set.lamp.visible = set.lampHalo.visible = true; set.lampLight.intensity = 30; set.lampHalo.scale.setScalar(5);
  };
  set.frame = T => { set.sea.uniforms.time.value = T; set.beam.rotation.y = T * 1.1; set.foam.material.opacity = 0.8 + 0.2 * Math.sin(T * 1.6);
    set.smoke.forEach((sp, i) => { const q = (T * 0.22 + i / 6) % 1; sp.position.set(1.6 + q * 1.1 + Math.sin(q * 6 + i) * 0.1, 5.4 + q * 2.6, -0.6); sp.scale.setScalar(0.5 + q * 1.5); sp.material.opacity = 0.42 * Math.sin(Math.PI * q); }); if (T > 10.4) { set.gates[0].rotation.y = 1.5; set.gates[1].rotation.y = -1.5; set.lock.visible = false; } };
});

// ---------------------------------------------------------------- the watch room: a round room under the lamp, the radio desk, the tally wall, the window
makeSet('room', (set, sc) => {
  sc.background = new THREE.Color('#2a1e18'); sc.environment = ENV(); sc.environmentIntensity = 0.3;
  sc.add(new THREE.HemisphereLight('#ffe8cc', '#6a4a34', 1.0));
  const wallM = pbr('plaster_brick_01', [6, 2], { color: '#efe2c8', side: THREE.BackSide });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.3, 4.6, 48, 1, true), wallM); wall.position.y = 2.3; wall.receiveShadow = true; sc.add(wall);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4.3, 48), pbr('dark_wooden_planks', [3, 3])); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
  const ceil = new THREE.Mesh(new THREE.CircleGeometry(4.3, 48), pbr('dark_wooden_planks', [3, 3], { color: '#8a6a50' })); ceil.rotation.x = Math.PI / 2; ceil.position.y = 4.6; sc.add(ceil);
  for (let i = 0; i < 4; i++) block(sc, 8.6, 0.25, 0.3, pbr('dark_wooden_planks', [3, 0.2]), [0, 4.45, -3 + i * 2]);
  block(sc, 0.1, 0.5, 0.1, new THREE.MeshStandardMaterial({ color: '#8a6a40' }), [0, 0.25, 0]).visible = false;
  // wainscot band
  const wains = new THREE.Mesh(new THREE.CylinderGeometry(4.28, 4.28, 1.1, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#5a6a5a', roughness: 0.8, side: THREE.BackSide })); wains.position.y = 0.55; sc.add(wains);
  // the radio desk against the back wall
  const tbl = place('WoodenTable_01', sc, [0, 0, -3.15], 0, 1.55); { const b = new THREE.Box3().setFromObject(tbl); set.deskY = b.max.y; }
  const rs = fitModel('vintage_radio_transceiver', 1.3); set.radio = place('vintage_radio_transceiver', sc, [-0.2, set.deskY, -3.35], 0, rs);
  { const b = new THREE.Box3().setFromObject(set.radio); set.radioTop = b.max.y; set.radioFront = b.max.z; }
  set.dial = bulb(sc, [0.1, set.deskY + (set.radioTop - set.deskY) * 0.6, set.radioFront + 0.02], 0.05, '#ffcf6a', 3); set.dialHalo = halo(sc, [0.1, set.deskY + (set.radioTop - set.deskY) * 0.6, set.radioFront + 0.05], 0.8, '#ffb850', 0.8);
  place('vintage_oil_lamp', sc, [1.0, set.deskY, -3.1], 0, 1.55); set.oilBulb = bulb(sc, [1.0, set.deskY + 0.55, -3.1], 0.05, '#ffd9a0', 5); set.oilHalo = halo(sc, [1.0, set.deskY + 0.55, -3.05], 1.5, '#ffb060', 0.9);
  set.lampL = plight(sc, [1.0, set.deskY + 0.8, -2.7], '#ffb36a', 10, 12, true);
  plight(sc, [0, 3.2, 1.5], '#ffdcb0', 3, 10);
  const log = plane(sc, 0.7, 0.5, new THREE.MeshStandardMaterial({ map: canvasTex(512, 360, (c, w, h) => { c.fillStyle = '#f2e8d0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#a89a80'; for (let y = 40; y < h; y += 28) { c.beginPath(); c.moveTo(20, y); c.lineTo(w - 20, y); c.stroke(); }
    c.fillStyle = '#2a2018'; c.font = '28px Caveat'; for (let k = 0; k < 10; k++) c.fillText(`Sept ${k + 1}: no ship.`, 30, 66 + k * 28); }), roughness: 0.9 }), [-1.0, set.deskY + 0.012, -2.9], [-Math.PI / 2, 0, 0.1]);
  place('WoodenChair_01', sc, [2.5, 0, -2.6], -Math.PI * 0.75, 1.55);
  // tally wall: a flat painted panel on the wall left of the desk
  set.tally = plane(sc, 2.4, 2.4, new THREE.MeshStandardMaterial({ map: tallyTex, roughness: 0.95 }), [-2.6, 2.3, -3.2], [0, 0.68, 0]);
  // the window on the right wall: the harbour outside, empty or full of ships
  set.view = plane(sc, 1.6, 2.0, new THREE.MeshBasicMaterial({ map: viewTex, color: new THREE.Color('#ffffff').multiplyScalar(1.15) }), [4.15, 2.35, 0.3], [0, -Math.PI / 2, 0]);
  const frameM = new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.6 });
  for (const [w, h, y, z] of [[0.12, 2.2, 2.35, -0.55], [0.12, 2.2, 2.35, 1.15], [0.12, 0.12, 3.4, 0.3], [0.3, 0.14, 1.3, 0.3], [0.08, 2.0, 2.35, 0.3], [0.08, 0.08, 2.35, 0.3]]) block(sc, 0.18, h, z === 0.3 && h < 0.2 ? 1.8 : w, frameM, [4.1, y, z]);
  plight(sc, [3.2, 2.6, 0.3], '#a8c8ff', 3, 7);
  place('lifebuoy', sc, [-3.95, 2.2, 1.4], Math.PI / 2 + 0.3, 1.55);
  const stair = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 30 }, (_, i) => new THREE.Vector3(-3.2 + Math.cos(i * 0.4) * 0.7, i * 0.16, 2.0 + Math.sin(i * 0.4) * 0.7))), 80, 0.04, 6), new THREE.MeshStandardMaterial({ color: '#2a2a30', metalness: 0.7, roughness: 0.4 })); sc.add(stair);
  set.keeper = figure(LH_LOOKS.keeper, { lod: 1.6 }); sc.add(set.keeper);
  set.key = new THREE.Vector3(1.0, set.deskY + 0.8, -2.7); set.tint = new THREE.Color('#fff3e4');
  set.reset = () => { set.oilHalo.visible = set.oilBulb.visible = true; set.keeper.visible = true; set.keeper.userData.reset(); set.keeper.position.set(0.1, 0, -2.2); set.dial.scale.setScalar(1); set.dialHalo.scale.setScalar(0.8); set.radio.position.x = -0.2; };
});

// ---------------------------------------------------------------- the mainland radio office: console, map, the register card, the death records
makeSet('office', (set, sc) => {
  sc.background = new THREE.Color('#2a2a2a'); sc.environment = ENV(); sc.environmentIntensity = 0.35;
  sc.add(new THREE.HemisphereLight('#eef2ff', '#6a6050', 1.0));
  const upper = new THREE.MeshStandardMaterial({ color: '#d6dcc8', roughness: 0.9 }), lower = new THREE.MeshStandardMaterial({ color: '#5e7a6a', roughness: 0.8 });
  block(sc, 11, 2.2, 0.3, upper, [0, 3.5, -4]); block(sc, 11, 1.4, 0.3, lower, [0, 0.7, -4]);
  for (const sd of [-1, 1]) { block(sc, 0.3, 2.2, 9, upper, [sd * 5.5, 3.5, 0.5]); block(sc, 0.3, 1.4, 9, lower, [sd * 5.5, 0.7, 0.5]); }
  const lino = canvasTex(512, 512, (c, w, h) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { c.fillStyle = (x + y) % 2 ? '#c8c0aa' : '#7a6a5a'; c.fillRect(x * 64, y * 64, 64, 64); } }); lino.wrapS = lino.wrapT = THREE.RepeatWrapping; lino.repeat.set(3, 3);
  plane(sc, 11, 9, new THREE.MeshStandardMaterial({ map: lino, roughness: 0.6 }), [0, 0, 0.5], [-Math.PI / 2, 0, 0]);
  plane(sc, 11, 9, new THREE.MeshStandardMaterial({ color: '#e8e4da', roughness: 0.9 }), [0, 4.6, 0.5], [Math.PI / 2, 0, 0]);
  // radio console along the back wall
  block(sc, 4.2, 1.4, 0.9, new THREE.MeshStandardMaterial({ color: '#56605a', roughness: 0.6, metalness: 0.3 }), [0, 0.7, -3.4]);
  set.console = plane(sc, 4.0, 1.8, new THREE.MeshStandardMaterial({ map: consoleTex, roughness: 0.6, emissive: '#ffffff', emissiveMap: consoleTex, emissiveIntensity: 0.25 }), [0, 2.4, -3.82]);
  for (let i = 0; i < 6; i++) bulb(sc, [-1.6 + i * 0.64, 1.48, -3.0], 0.035, i % 2 ? '#7fff9a' : '#ffcf5a', 4);
  halo(sc, [0, 1.5, -3.6], 3, '#9fffc0', 0.35); plight(sc, [0, 1.8, -2.6], '#b8ffd0', 2, 6);
  const mic = new THREE.Group(); mic.position.set(0.7, 1.4, -3.1); sc.add(mic); block(mic, 0.05, 0.4, 0.05, new THREE.MeshStandardMaterial({ color: '#333', metalness: 0.8 }), [0, 0.2, 0]);
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.12, 4, 12), new THREE.MeshStandardMaterial({ color: '#2a2a2e', metalness: 0.6, roughness: 0.4 })); head.position.y = 0.48; mic.add(head);
  // desk with the register card and the death records, front left
  const ds = fitModel('metal_office_desk', 2.6); set.desk = place('metal_office_desk', sc, [-2.6, 0, -1.2], Math.PI / 2 + 0.25, ds); { const b = new THREE.Box3().setFromObject(set.desk); set.deskY = b.max.y; }
  set.card = plane(sc, 0.85, 0.53, new THREE.MeshStandardMaterial({ map: recordTex, roughness: 0.9, color: '#d6cfbf' }), [-2.45, set.deskY + 0.01, -0.35], [-Math.PI / 2, 0, 0.2]);
  set.records = plane(sc, 1.0, 1.0, new THREE.MeshStandardMaterial({ map: deathTex, roughness: 0.9, color: '#d6cfbf' }), [-2.95, set.deskY + 0.012, -2.0], [-Math.PI / 2, 0, -0.15]);
  block(sc, 1.1, 0.14, 1.1, new THREE.MeshStandardMaterial({ color: '#5a2a1e', roughness: 0.8 }), [-3.0, set.deskY + 0.003 - 0.07 + 0.006, -1.6], [0, -0.15, 0]).visible = false;
  // wall map, clock, filing cabinets, lamp
  plane(sc, 2.4, 1.8, new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.9 }), [3.1, 3.0, -3.84]);
  plane(sc, 0.7, 0.7, new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(128, 128, 120, 0, 7); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 10; c.stroke();
    c.lineWidth = 8; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + 60 * Math.cos(-1.2), 128 + 60 * Math.sin(-1.2)); c.moveTo(128, 128); c.lineTo(128 + 90 * Math.cos(-2.6), 128 + 90 * Math.sin(-2.6)); c.stroke(); }), roughness: 0.8, transparent: true }), [-3.1, 3.4, -3.84]);
  for (let i = 0; i < 2; i++) { block(sc, 0.9, 2.0, 0.8, new THREE.MeshStandardMaterial({ color: '#7a8478', metalness: 0.4, roughness: 0.5 }), [4.6, 1.0, -2.6 + i * 1.0]); for (let k = 0; k < 3; k++) block(sc, 0.06, 0.06, 0.2, new THREE.MeshStandardMaterial({ color: '#ccc', metalness: 0.9 }), [4.13, 0.5 + k * 0.6, -2.6 + i * 1.0]); }
  const lamp = place('caged_hanging_light', sc, [0, 4.6, -1.0], 0, 1.4); { const b = new THREE.Box3().setFromObject(lamp); lamp.position.y += 4.6 - b.max.y; }
  bulb(sc, [0, 3.85, -1.0], 0.09, '#fff0d0', 5); halo(sc, [0, 3.85, -1.0], 2.2, '#ffe0b0', 0.8); set.lampL = plight(sc, [0, 3.7, -0.8], '#ffe6c0', 12, 16, true);
  set.op = figure(LH_LOOKS.operator, { lod: 1.4 }); sc.add(set.op);
  set.key = new THREE.Vector3(0, 3.7, -0.8); set.tint = new THREE.Color('#f4f6ec');
  set.reset = () => { set.op.visible = true; set.op.userData.reset(); set.op.position.set(-0.2, 0, -2.2); };
  set.frame = T => { if (Math.floor(T * 6) !== set.ck) { set.ck = Math.floor(T * 6); consoleTex.redraw(T * 0.4); } };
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
  camera.updateMatrixWorld();
  camera.getWorldDirection(_h); const camYaw = Math.atan2(-_h.x, -_h.z);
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
  const K = s.keys; let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const [t0, p0, l0, f0] = K[i], [t1, p1, l1, f1] = K[i + 1], k = smooth((t - t0) / Math.max(t1 - t0, 1e-3));
  camera.position.copy(v3(p0, p1, k)); camera.position.x += Math.sin(T * 1.7) * 0.04; camera.position.y += Math.sin(T * 2.3) * 0.03;
  camera.fov = lerp(f0, f1, k); camera.updateProjectionMatrix(); camera.lookAt(v3(l0, l1, k));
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
const AUDIO_LEN = 58.75;
const LHP = [-3.5, 0, -9];   // lighthouse base
const speak = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };   // only quoted lines move a mouth
const radioTalk = (T, spans) => spans.some(([a, b]) => T > a && T < b) ? 0.5 + 0.5 * Math.abs(Math.sin(T * 17)) : 0;
const LH = (x, y, z) => [LHP[0] + x * 1.5, y * 1.5, LHP[2] + z * 1.5];   // a point on the lighthouse (built at 1.5x)
// keys: [t (s into the shot), camera position, look-at, fov]; the camera travels between framings instead of cutting
const SHOTS = [
  // For thirty years, a lighthouse keeper
  { at: 0.0, set: 'island', cam: [[13, 2.6, 42], [8.5, 4.8, 29], [-3.5, 10, -9], [-3.5, 12.5, -9], 50],
    update(s, p, t) { const k = s.keeper; k.position.set(...LH(1.2, 11.24, 1.4)); act(k, t, [[0, P('idle', { hold: [null, 'lantern'], arms: [null, { a: 0.4, e: 0.4 }] })]]); } },
  // received the same radio message every night. "Ship approaching. Prepare the harbor."  (keeper -> down to the radio)
  { at: 2.15, set: 'room', keys: [[0, [2.6, 2.55, 2.4], [0.2, 1.8, -2.4], 50], [1.1, [2.35, 2.5, 1.9], [0.25, 1.85, -2.5], 50], [1.55, [2.35, 2.5, 1.9], [0.25, 1.85, -2.5], 50], [2.2, [-0.5, 1.85, -1.25], [-0.25, 1.25, -3.0], 44], [5.8, [-0.38, 1.72, -1.68], [-0.22, 1.25, -3.0], 42]],
    update(s, p, t, T) { const k = s.keeper; k.position.set(0.45, 0, -2.2);
      act(k, t, [[0, P('idle', { dir: -0.55, face: 'neutral', arms: [{ a: 0.5, e: 1.2 }] })], [0.6, P('think', { dir: -0.6, face: 'lidded' }), 'back'], [5.8, P('think', { dir: -0.5, face: 'lidded', tilt: 0.05 })]]);
      if (t > 1.5) s.oilHalo.visible = s.oilBulb.visible = false;
      const v = radioTalk(T, [[5.6, 7.6]]); s.dial.scale.setScalar(1 + 0.8 * v + 0.2 * Math.sin(t * 9)); s.dialHalo.scale.setScalar(0.25 + 0.35 * v); s.radio.position.x = -0.2 + Math.sin(T * 60) * 0.004 * v; } },
  // He would light the beacon,
  { at: 7.95, set: 'island', cam: [[2.8, 19.2, -0.2], [1.3, 18.6, -2.2], [-3.5, 18.1, -9], [-3.4, 18.3, -9], 50], move: 1.6,
    update(s, p, t) { const k = s.keeper; k.position.set(...LH(1.2, 11.24, 1.35));
      act(k, t, [[0, P('idle', { dir: -0.7, face: 'determined', hold: ['lantern', null] })], [0.25, P('idle', { dir: -0.7, squash: 0.04, arms: [null, { a: 0.3, e: 0.6 }], hold: ['lantern', null] }), 'out'], [0.55, P('point', { dir: -0.8, face: 'determined', hold: ['lantern', null], arms: [null, { a: 1.35, e: 0.3 }] }), 'back']]);
      const on = smooth((p - 0.38) / 0.2); s.lampLight.intensity = 30 * on; s.lamp.visible = on > 0.02; s.lampHalo.scale.setScalar(0.1 + on * 5 + Math.sin(Math.PI * clamp01((p - 0.38) / 0.3)) * 4); s.beam.mat.uniforms.k.value = on; } },
  // unlock the gates,
  { at: 9.25, set: 'island', keys: [[0, [0.8, 2.5, 9.6], [0.15, 1.6, 4.6], 48], [1.2, [0.6, 2.3, 8.8], [0.15, 1.5, 4.8], 48]],
    update(s, p, t) { const k = s.keeper; k.position.set(0.25, 0, 4.4);
      act(k, t, [[0, P('idle', { dir: 0.2, face: 'neutral', hold: [null, 'key'], arms: [null, { a: 0.7, e: 1.4 }] })], [0.4, P('idle', { dir: 0.1, face: 'determined', hold: [null, 'key'], arms: [null, { a: 0.95, e: 1.75 }], lean: 0.05 }), 'back']]);
      const pop = smooth((t - 0.3) / 0.15); s.shackle.position.y = 0.09 + pop * 0.08; if (t > 0.55) s.lock.visible = false;
      const o = smooth((t - 0.55) / 0.6) * 1.5; s.gates[0].rotation.y = o; s.gates[1].rotation.y = -o; } },   // swing in, toward the island
  // and wait.
  { at: 10.45, set: 'island', cam: [[3.4, 3.6, 25.5], [6.8, 7.2, 18.5], [0, 2.0, 29], [0, 1.6, 32], 48], settle: true,
    update(s, p, t) { const k = s.keeper; k.position.set(0.2, 0, 29.2); act(k, t, [[0, P('idle', { back: true, hold: [null, 'lantern'], arms: [null, { a: 0.55, e: 0.5 }] })]]); } },
  // Not once did a ship arrive. One night, he finally contacted the mainland and demanded  (tally wall -> swing to the keeper at the radio)
  { at: 11.8, set: 'room', keys: [[0, [-0.8, 2.45, -0.94], [-2.6, 2.45, -3.2], 46], [2.3, [-1.1, 2.38, -1.33], [-2.6, 2.42, -3.2], 46], [3.0, [2.6, 2.55, 2.2], [0.2, 1.8, -2.3], 50], [5.5, [2.3, 2.5, 1.7], [0.25, 1.85, -2.3], 50]], shake: p => p > 0.86 && p < 0.95 ? 0.03 : 0,
    update(s, p, t) { const n = Math.round(lerp(8, 30, smooth(t / 2.3))), y = 1934 + n; if (s.n !== n) { s.n = n; tallyTex.redraw(n, y); }
      const k = s.keeper; k.position.set(0.3, 0, -2.25); const u = t - 2.75;
      act(k, u, [[0, P('idle', { dir: -0.5, face: 'worried', hold: [null, 'mic'], arms: [null, { a: 0.6, e: 2.2 }] })], [1.0, P('idle', { dir: -0.35, face: 'determined', hold: [null, 'mic'], arms: [{ a: 0.4, e: 0.4 }, { a: 0.65, e: 2.5 }] })],
        [1.5, P('fists', { dir: -0.2, face: 'angry', hold: [null, 'mic'], squash: 0.04, lean: -0.04 }), 'out'], [1.85, P('fists', { dir: -0.1, face: 'angry', hold: [null, 'mic'], lean: 0.08, arms: [{ a: 0.8, e: 2.6 }] }), 'back']]);
      s.dial.scale.setScalar(1 + 0.4 * Math.abs(Math.sin(t * 7))); } },
  // an explanation. The operator went silent. "Sir, what island are you talking about?"  (wide -> medium -> closer as he speaks)
  { at: 17.3, set: 'office', keys: [[0, [2.3, 2.75, 3.8], [-0.2, 2.1, -2.2], 48], [1.8, [1.6, 2.6, 2.2], [-0.2, 2.0, -2.2], 48], [3.85, [1.3, 2.55, 1.7], [-0.2, 2.05, -2.2], 48], [6.55, [1.15, 2.5, 1.4], [-0.2, 2.05, -2.2], 48]],
    update(s, p, t, T) { const o = s.op;
      act(o, t, [[0, P('idle', { dir: 0.25, face: 'neutral', arms: [{ a: 0.5, e: 1.6 }, { a: 0.3, e: 0.5 }] })], [1.2, P('think', { dir: 0.2, face: 'worried' })], [1.95, P('idle', { dir: 0.0, face: 'shock', arms: [{ a: 0.5, e: 1.6 }, { a: 0.45, e: 1.2 }] }), 'back'],
        [3.7, P('idle', { dir: 0.0, face: 'shock', arms: [{ a: 0.5, e: 1.6 }, { a: 0.45, e: 1.2 }] })], [4.4, P('shrug', { dir: 0.3, face: 'worried' }), 'back'], [6.5, P('shrug', { dir: 0.25, face: 'worried' })]]);
      speak(o.userData, T, [[21.26, 21.8], [22.0, 23.4]]); } },
  // "That lighthouse was abandoned sixty years ago."
  { at: 23.85, set: 'office', cam: [[-1.95, 2.15, 0.45], [-2.3, 1.75, -0.05], [-2.45, 1.03, -0.35], [-2.45, 1.02, -0.36], 40], move: 1.5,
    update(s, p, t) { s.op.visible = false; } },
  // The keeper stared through the window.
  { at: 26.85, set: 'room', cam: [[0.0, 2.75, 2.4], [1.0, 2.6, 1.6], [4.1, 2.3, 0.3], [4.1, 2.25, 0.3], 48],
    update(s, p, t) { const k = s.keeper; k.position.set(3.05, 0, 0.0); act(k, t, [[0, P('idle', { back: true, arms: [{ a: 0.3, e: 0.4 }, { a: 0.3, e: 0.4 }] })]]);
      const v = Math.round(smooth((p - 0.2) / 0.6) * 10) / 10; if (s.v !== v) { s.v = v; viewTex.redraw(v); } } },
  // The harbor was full of ships. Hundreds of passengers stood along the docks, watching him.  (crane up over the harbour -> down to their faces)
  { at: 28.9, set: 'island', keys: [[0, [-6, 3.6, -1.5], [0, 1.0, 24], 52], [1.9, [-8, 10.5, -5.5], [0, 0.5, 30], 52], [2.8, [-0.5, 2.3, 6.0], [0.3, 2.0, 16], 50], [5.35, [-0.4, 2.2, 6.8], [0.3, 2.0, 16], 50]],
    update(s, p, t) { s.keeper.visible = false; s.ships.visible = true;
      s.crowd.forEach((g, i) => { g.visible = true; act(g, t, [[0, P('idle', { face: i % 3 ? 'neutral' : 'lidded', dirY: 0.6, dir: Math.sin(i) * 0.15, blink: 0 })]]); }); } },
  // He rushed outside. Every passenger turned toward him at exactly the same time.  (follow him from the door onto the pier, behind him as they turn)
  { at: 34.25, set: 'island', keys: [[0, [7.5, 3.0, 1.5], [2.2, 1.9, -4.2], 48], [1.2, [3.2, 3.2, 1.0], [0.5, 1.8, 3.0], 48], [1.85, [-0.9, 2.65, 5.7], [0.2, 2.0, 20], 46], [4.35, [-0.75, 2.5, 6.4], [0.2, 2.1, 20], 46]],
    update(s, p, t, T) { const k = s.keeper, d = s.cotDoor; s.ships.visible = true;
      if (t < 1.7) { const q = t / 1.7; k.position.set(lerp(d[0], 0.3, q), 0, lerp(d[2] + 0.4, 6.5, q)); walkTo(k, t, P('idle', { dir: -0.4, face: 'worried', lean: 0.06 }), 1.8, 1.25); }
      else { const q = smooth((t - 1.7) / 0.6); k.position.set(lerp(0.3, -0.1, q), 0, lerp(6.5, 10.0, q)); act(k, t, [[0, P('idle', { back: true })]]); if (q < 1) walkTo(k, t, P('idle', { back: true }), 1.4, 0.8); }
      const turned = T >= 36.24; s.far.uniforms.turned.value = turned ? 1 : 0;
      s.crowd.forEach((g, i) => { g.visible = true; act(g, t, [[0, P('idle', { back: !turned, face: 'neutral', blink: 0 })]]); }); } },
  // His radio crackled. "Final departure confirmed. One passenger remaining."
  { at: 38.6, set: 'island', aim: { who: 'keeper', d: [5.4, 4.3], yaw: [-0.35, -0.1], pitch: [0.05, 0.02], off: [0.15, -0.1, 0] },
    update(s, p, t, T) { const k = s.keeper; k.position.set(0.1, 0, 9.0); s.ships.visible = true; s.far.uniforms.turned.value = 1;
      act(k, t, [[0, P('idle', { dir: 0.2, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.45, e: 2.3 }] })], [0.9, P('idle', { dir: 0.35, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.55, e: 2.65 }], tilt: 0.06 }), 'back'],
        [3.6, P('idle', { dir: 0.3, face: 'shock', hold: [null, 'radio'], arms: [null, { a: 0.55, e: 2.65 }] })]]); } },   // the near crowd stands behind the lens here
  // He looked down at his uniform. A name tag was pinned to his chest.  (face -> tilt down to the tag)
  { at: 43.55, set: 'island', aim: { who: 'keeper', d: [4.4, 2.1], yaw: [0.15, 0.02], pitch: [0.06, 0.2], off: [0, 0, 0], offTo: [-0.2, -0.62, 0] },
    update(s, p, t) { const k = s.keeper; k.position.set(0.1, 0, 9.0); s.ships.visible = true; s.far.uniforms.turned.value = 1;
      act(k, t, [[0, P('idle', { dir: 0.1, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.4, e: 1.2 }] })], [0.7, P('idle', { dir: 0.05, dirY: -1, tilt: -0.08, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.3, e: 0.6 }] }), 'back'], [3.8, P('idle', { dir: 0.0, dirY: -1, tilt: -0.1, face: 'shock' })]]); } },
  // It carried the same name as the lighthouse keeper listed in the island's death records.
  { at: 47.4, set: 'office', cam: [[-2.25, 2.25, -1.05], [-2.7, 1.62, -1.55], [-2.95, 1.03, -2.0], [-2.9, 1.02, -2.02], 40], move: 1.4,
    update(s, p, t) { s.op.visible = false; } },
  // Then the radio delivered its final message: "Welcome aboard. You've been waiting for yourself."
  { at: 52.05, set: 'island', cam: [[1.8, 4.6, 8.4], [-14, 15, -22], [0, 1.6, 12], [0, 1.0, 26], 50], settle: true,
    update(s, p, t, T) { const k = s.keeper; k.position.set(0, 0, 10); s.ships.visible = true; s.far.uniforms.turned.value = 1;
      const go = smooth((T - 56.5) / 1.6);
      act(k, t, [[0, P('idle', { dir: 0.1, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.45, e: 2.4 }] })], [3.2, P('idle', { dir: 0.1, face: 'worried', hold: [null, 'radio'], arms: [null, { a: 0.45, e: 2.4 }] })], [4.6, P('idle', { back: true, face: 'neutral' })]]);
      k.position.z = 10 + go * 2.5; k.userData.pose.alpha = 1 - 0.55 * go;
      s.crowd.forEach((g, i) => { g.visible = true; act(g, t, [[0, P('idle', { face: 'neutral', blink: 0 })]]); g.position.x = g.userData.spot[0] * 1.6; });
      const off = 1 - smooth((T - 56.8) / 1.5); s.beam.mat.uniforms.k.value = off; s.lampLight.intensity = 30 * off; s.lampHalo.scale.setScalar(0.1 + 4.9 * off); } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;

const WORDS = [
  ["For", 0.00, 0.22],
  ["thirty", 0.22, 0.68],
  ["years,", 0.68, 1.20],
  ["a", 1.50, 1.56],
  ["lighthouse", 1.56, 1.86],
  ["keeper", 1.86, 2.24],
  ["received", 2.24, 2.62],
  ["the", 2.62, 2.90],
  ["same", 2.90, 3.26],
  ["radio", 3.26, 3.68],
  ["message", 3.68, 4.02],
  ["every", 4.02, 4.54],
  ["night.", 4.54, 4.92],
  ["Ship", 5.60, 5.78],
  ["approaching,", 5.78, 6.22],
  ["prepare", 6.68, 6.88],
  ["the", 6.88, 7.14],
  ["harbor.", 7.14, 7.40],
  ["He", 8.10, 8.24],
  ["would", 8.24, 8.36],
  ["light", 8.36, 8.52],
  ["the", 8.52, 8.70],
  ["beacon,", 8.70, 8.96],
  ["unlock", 9.36, 9.58],
  ["the", 9.58, 9.84],
  ["gates,", 9.84, 10.00],
  ["and", 10.56, 10.64],
  ["wait.", 10.64, 10.90],
  ["Not", 11.92, 12.56],
  ["once", 12.56, 13.14],
  ["did", 13.14, 13.32],
  ["a", 13.32, 13.40],
  ["ship", 13.40, 13.56],
  ["arrive.", 13.56, 13.92],
  ["One", 14.68, 14.92],
  ["night,", 14.92, 15.18],
  ["he", 15.42, 15.52],
  ["finally", 15.52, 16.00],
  ["contacted", 16.00, 16.52],
  ["the", 16.52, 16.76],
  ["mainland", 16.76, 17.08],
  ["and", 17.08, 17.40],
  ["demanded", 17.40, 17.88],
  ["an", 17.88, 18.06],
  ["explanation.", 18.06, 18.64],
  ["The", 19.26, 19.38],
  ["operator", 19.38, 19.82],
  ["went", 19.82, 20.12],
  ["silent.", 20.12, 20.60],
  ["Sir,", 21.26, 21.50],
  ["what", 22.02, 22.18],
  ["island", 22.18, 22.56],
  ["are", 22.56, 22.72],
  ["you", 22.72, 22.82],
  ["talking", 22.82, 23.16],
  ["about?", 23.16, 23.56],
  ["That", 23.98, 24.14],
  ["lighthouse", 24.14, 24.50],
  ["was", 24.50, 24.70],
  ["abandoned", 24.70, 25.10],
  ["sixty", 25.10, 25.64],
  ["years", 25.64, 25.98],
  ["ago.", 25.98, 26.36],
  ["The", 26.94, 27.10],
  ["keeper", 27.10, 27.40],
  ["stared", 27.40, 27.76],
  ["through", 27.76, 28.06],
  ["the", 28.06, 28.18],
  ["window.", 28.18, 28.48],
  ["The", 29.00, 29.12],
  ["harbor", 29.12, 29.42],
  ["was", 29.42, 29.70],
  ["full", 29.70, 30.08],
  ["of", 30.08, 30.26],
  ["ships.", 30.26, 30.58],
  ["Hundreds", 31.06, 31.38],
  ["of", 31.38, 31.62],
  ["passengers", 31.62, 32.04],
  ["stood", 32.04, 32.32],
  ["along", 32.32, 32.56],
  ["the", 32.56, 32.72],
  ["docks,", 32.72, 33.16],
  ["watching", 33.38, 33.74],
  ["him.", 33.74, 33.96],
  ["He", 34.34, 34.52],
  ["rushed", 34.52, 34.72],
  ["outside.", 34.72, 35.22],
  ["Every", 35.60, 35.82],
  ["passenger", 35.82, 36.24],
  ["turned", 36.24, 36.50],
  ["toward", 36.50, 36.84],
  ["him", 36.84, 37.02],
  ["at", 37.02, 37.14],
  ["exactly", 37.14, 37.62],
  ["the", 37.62, 37.80],
  ["same", 37.80, 38.04],
  ["time.", 38.04, 38.30],
  ["His", 38.70, 39.22],
  ["radio", 39.22, 39.56],
  ["crackled.", 39.56, 40.08],
  ["Final", 40.48, 40.74],
  ["departure", 40.74, 41.04],
  ["confirmed.", 41.04, 41.62],
  ["One", 42.08, 42.22],
  ["passenger", 42.22, 42.70],
  ["remaining.", 42.70, 43.08],
  ["He", 43.66, 43.82],
  ["looked", 43.82, 43.94],
  ["down", 43.94, 44.18],
  ["at", 44.18, 44.36],
  ["his", 44.36, 44.50],
  ["uniform.", 44.50, 44.86],
  ["A", 45.42, 45.52],
  ["name", 45.52, 45.72],
  ["tag", 45.72, 46.00],
  ["was", 46.00, 46.20],
  ["pinned", 46.20, 46.40],
  ["to", 46.40, 46.60],
  ["his", 46.60, 46.74],
  ["chest.", 46.74, 47.14],
  ["It", 47.50, 47.58],
  ["carried", 47.58, 47.86],
  ["the", 47.86, 48.06],
  ["same", 48.06, 48.36],
  ["name", 48.36, 48.62],
  ["as", 48.62, 48.80],
  ["the", 48.80, 48.92],
  ["lighthouse", 48.92, 49.20],
  ["keeper", 49.20, 49.58],
  ["listed", 49.58, 49.96],
  ["in", 49.96, 50.16],
  ["the", 50.16, 50.26],
  ["island's", 50.26, 50.70],
  ["death", 50.70, 50.86],
  ["records.", 50.86, 51.20],
  ["Then", 52.16, 52.50],
  ["the", 52.50, 52.88],
  ["radio", 52.88, 53.24],
  ["delivered", 53.24, 53.66],
  ["its", 53.66, 53.96],
  ["final", 53.96, 54.34],
  ["message.", 54.34, 54.86],
  ["Welcome", 55.46, 55.66],
  ["aboard.", 55.66, 56.06],
  ["You've", 56.74, 56.92],
  ["been", 56.92, 57.02],
  ["waiting", 57.02, 57.32],
  ["for", 57.32, 57.88],
  ["yourself.", 57.88, 58.32],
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
  const a0 = s.dur * 0.74; if (i % 2 && t >= a0 && t < a0 + 0.27) return s.start + a0;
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
  { const q = (T - s.start) / s.dur; renderer.toneMappingExposure = 1.4 * (i % 2 ? 1.12 - 0.24 * ease(q) : 0.88 + 0.24 * ease(q)); }
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
  drawCaption(Tc);
}

window.SHORT = {
  fps: FPS, width: W, height: H, duration: DURATION,
  captions: CAPTIONS,
  shots: SHOTS.map(s => ({ start: s.start, dur: s.dur, text: s.text })),
};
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

