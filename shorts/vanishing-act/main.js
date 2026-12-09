// "The Vanishing Act": a 57 s vertical Short in three.js, timed to audio/voice.mp3.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
      if ((o.isSprite || o.isPoints || o.isLine || o.isReflector || o.material?.transparent) && o.visible) { o.visible = false; this._visibilityCache.push(o); }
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
      gl_FragColor = vec4(max(m.rgb + (m.rgb - blur.rgb) * 1.3, 0.), 1.);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), flash);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .72);
      c = (c - .5) * 1.12 + .5 - .05;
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
function pbr(name, rep = [1, 1], { color = '#ffffff', normal = 1, rough = 1, metal = 0, side } = {}) {
  const b = `./assets/tex/${name}_`, arm = tex(b + 'arm.jpg', { srgb: false, rep });
  return new THREE.MeshStandardMaterial({ map: tex(b + 'diff.jpg', { rep }), normalMap: tex(b + 'nor_gl.jpg', { srgb: false, rep }), normalScale: new THREE.Vector2(normal, normal),
    roughnessMap: arm, roughness: rough, metalnessMap: arm, metalness: metal, color, ...(side && { side }) });
}
const MODELS = {};
const model = name => LOADS.push(gltfLoader.loadAsync(`./assets/models/${name}/${name}_1k.gltf`).then(g => { MODELS[name] = g.scene; }));
['Lantern_01', 'wooden_bookshelf_worn', 'WoodenTable_01', 'fancy_picture_frame_01', 'book_encyclopedia_set_01', 'vintage_oil_lamp', 'WoodenChair_01', 'brass_candleholders'].forEach(model);
// a placed copy; s in world units per metre (a figure is ~2.2 units, so ~1.2 units per metre)
function place(name, parent, p, ry = 0, s = 1.25) {
  const m = MODELS[name].clone(true);
  m.position.set(...p); m.rotation.y = ry; m.scale.setScalar(s);
  m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  parent.add(m); return m;
}

// ---------------------------------------------------------------- 2D figures
// The references' people are flat drawings: a heavy dark outline, a white head wider than tall with big black oval
// eyes, tube limbs, flat hats with highlight strokes. Each figure is a camera-facing card redrawn every frame.
const FOOT = 0.12, FW = 2.8, FH = 4.2;            // card size in world units, feet FOOT above its lower edge
const LINE = '#16110f';
const PEOPLE = [], GLINTS = [];
const shade = (hex, k) => { const c = new THREE.Color(hex); return '#' + (k > 0 ? c.lerp(new THREE.Color('#ffffff'), k) : c.multiplyScalar(1 + k)).getHexString(); };
const blobTex = canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.55, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
});
const BOOST = 1.32;   // card colours go through the same exposure and grade as the set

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
  const head = new THREE.Object3D(); head.position.y = 2.25; head.scale.setScalar(0.49 / 0.42); g.add(head);
  const u = g.userData = { lod, cv, ctx: cv.getContext('2d'), tex: t, mat, card, blob, head, px, look: { skin: '#ffffff', body: '#3d7be0', legs: '#2d2a33', shoes: '#2a201c', ...look }, phase: rnd() * 10 };
  u.reset = () => { u.pose = { lean: 0, bob: 0, sit: 0, arms: [{ a: 0.12, e: 0.12 }, { a: 0.12, e: 0.12 }], legs: [{ a: 0.04, k: 0 }, { a: 0.04, k: 0 }],
    tilt: 0, dir: 0, dirY: 0, face: 'neutral', mouth: 0, brow: 0, hold: [null, null], alpha: 1, ghost: 0, hatOff: 0 }; return u.pose; };
  u.reset();
  PEOPLE.push(g);
  return g;
}

// all drawing below is in figure units (y up from the feet), converted to canvas pixels here
function drawFigure(g, T) {
  const u = g.userData, P = u.pose, L = u.look, c = u.ctx, px = u.px, cw = u.cv.width, ch = u.cv.height;
  const ol = 0.021 * px, X = x => cw / 2 + x * px, Y = y => ch - (y + FOOT) * px;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cw, ch);
  c.lineCap = c.lineJoin = 'round';
  const w = T * 2.2 + u.phase, breath = Math.sin(w * 1.6);
  const hipY = (P.sit ? 0.62 : 1.05) + P.bob, lean = P.lean + Math.sin(T * 0.9 + u.phase) * 0.008;   // posed holds, not a constant sway
  const rot = (x, y, cx = 0, cy = hipY, a = lean) => { const dx = x - cx, dy = y - cy, cs = Math.cos(a), sn = Math.sin(a); return [cx + dx * cs - dy * sn, cy + dx * sn + dy * cs]; };
  const dir = (a, sd) => [sd * Math.sin(a), -Math.cos(a)];
  const tube = (pts, width, color) => {
    c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)));
    c.strokeStyle = LINE; c.lineWidth = width * px + 2 * ol; c.stroke();
    c.strokeStyle = color; c.lineWidth = width * px; c.stroke();
  };
  const ink = (fill, lw = 2) => { if (fill) { c.fillStyle = fill; c.fill(); } c.strokeStyle = LINE; c.lineWidth = lw * ol; c.stroke(); };
  const ell = (x, y, rx, ry, a = 0) => { c.beginPath(); c.ellipse(X(x), Y(y), rx * px, ry * px, -a, 0, Math.PI * 2); };
  c.globalAlpha = P.alpha;
  if (P.face === 'shock') c.translate(Math.sin(T * 97) * 0.012 * px, Math.sin(T * 83) * 0.008 * px);   // startle jitter
  const dirX = P.dir;   // -1 .. 1: where the face looks (screen left .. right)

  // cape behind everything
  const sh = [rot(-0.19, hipY + 0.74), rot(0.19, hipY + 0.74)];
  if (L.cape) {
    const sway = Math.sin(T * 1.3 + u.phase) * 0.04;
    c.beginPath(); c.moveTo(X(sh[0][0]), Y(sh[0][1] + 0.04));
    c.quadraticCurveTo(X(-0.5 + sway), Y(hipY), X(-0.46 + sway), Y(hipY - 0.55));
    c.quadraticCurveTo(X(0), Y(hipY - 0.65), X(0.46 + sway), Y(hipY - 0.55));
    c.quadraticCurveTo(X(0.5 + sway), Y(hipY), X(sh[1][0]), Y(sh[1][1] + 0.04)); c.closePath();
    ink(L.capeIn || '#9e1b25');
  }
  // legs (a: swing out from straight down, k: knee bend, fore: thigh pointing at the lens when seated)
  P.legs.forEach((l, i) => {
    const sd = i ? 1 : -1, h = [sd * 0.1, hipY + 0.04];
    const thigh = P.sit ? 0.08 : 0.5, d1 = dir(l.a, sd), kn = [h[0] + d1[0] * thigh + (P.sit ? sd * 0.03 : 0), h[1] + d1[1] * thigh];
    const d2 = dir(l.a - l.k, sd), ft = [kn[0] + d2[0] * 0.5, kn[1] + d2[1] * 0.5];
    tube([h, kn, ft], 0.04, LINE);
    ell(ft[0] + 0.04 * (dirX || sd * 0.4), ft[1] + 0.01, 0.075, 0.04); ink(LINE);
  });
  // dress or coat skirt
  if (L.skirt) {
    const a = rot(-0.3, hipY + 0.2), b = rot(0.3, hipY + 0.2);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(-0.44), Y(hipY - 0.42)); c.quadraticCurveTo(X(0), Y(hipY - 0.5), X(0.44), Y(hipY - 0.42)); c.lineTo(X(b[0]), Y(b[1])); c.closePath();
    const gr = c.createLinearGradient(X(-0.4), 0, X(0.4), 0); gr.addColorStop(0, shade(L.skirt, 0.12)); gr.addColorStop(1, shade(L.skirt, -0.18)); ink(gr);
  }
  if (L.tails) {   // tailcoat flaps between the legs
    const a = rot(-0.22, hipY + 0.05), b = rot(0.22, hipY + 0.05);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(-0.25), Y(hipY - 0.48)); c.lineTo(X(-0.05), Y(hipY - 0.4)); c.lineTo(X(0), Y(hipY - 0.1));
    c.lineTo(X(0.05), Y(hipY - 0.4)); c.lineTo(X(0.25), Y(hipY - 0.48)); c.lineTo(X(b[0]), Y(b[1])); c.closePath(); ink(shade(L.body, -0.2));
  }
  // body: a soft bean, narrow at the shoulders, wide at the hips, breathing
  const bw = 1 + breath * 0.02, top = hipY + 0.84 - breath * 0.008;
  const B = [[-0.18 * bw, top], [-0.3 * bw, hipY + 0.45], [-0.31 * bw, hipY - 0.02], [0, hipY - 0.1], [0.31 * bw, hipY - 0.02], [0.3 * bw, hipY + 0.45], [0.18 * bw, top], [0, top + 0.04]].map(([x, y]) => rot(x, y));
  c.beginPath(); c.moveTo(X(B[0][0]), Y(B[0][1]));
  c.bezierCurveTo(X(B[1][0]), Y(B[1][1]), X(B[2][0]), Y(B[2][1] + 0.05), X(B[2][0] + 0.06), Y(B[2][1]));
  c.quadraticCurveTo(X(B[3][0]), Y(B[3][1]), X(B[4][0] - 0.06), Y(B[4][1]));
  c.bezierCurveTo(X(B[4][0]), Y(B[4][1] + 0.05), X(B[5][0]), Y(B[5][1]), X(B[6][0]), Y(B[6][1]));
  c.quadraticCurveTo(X(B[7][0]), Y(B[7][1]), X(B[0][0]), Y(B[0][1])); c.closePath();
  const gr = c.createLinearGradient(X(-0.4), Y(top), X(0.45), Y(hipY - 0.1));
  gr.addColorStop(0, shade(L.body, 0.1)); gr.addColorStop(0.5, L.body); gr.addColorStop(1, L.body);
  c.save(); ink(gr);
  // garment details, clipped to the body
  c.clip();
  { const sp = rot(0.4, hipY + 0.38); c.shadowColor = shade(L.body, -0.3); c.shadowBlur = 0.03 * px; c.fillStyle = shade(L.body, -0.3); c.beginPath(); c.ellipse(X(sp[0]), Y(sp[1]), 0.2 * px, 0.72 * px, -lean, 0, 7); c.fill(); c.shadowBlur = 0; }   // cel-shaded far side
  if (L.shirt) {   // open jacket: a white shirt V with a bow tie or tie
    const a = rot(-0.13, top + 0.02), b = rot(0.13, top + 0.02), v = rot(0, hipY + 0.3);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(v[0]), Y(v[1])); c.lineTo(X(b[0]), Y(b[1])); c.closePath(); ink(L.shirt, 1.4);
    if (L.vest) { const p = rot(0, hipY + 0.32); c.beginPath(); c.moveTo(X(a[0] + 0.06), Y(a[1] - 0.12)); c.lineTo(X(v[0]), Y(v[1] - 0.06)); c.lineTo(X(b[0] - 0.06), Y(b[1] - 0.12)); c.lineTo(X(p[0] + 0.1), Y(hipY + 0.05)); c.lineTo(X(p[0] - 0.1), Y(hipY + 0.05)); c.closePath(); ink(L.vest, 1.2); }
  }
  if (L.pockets) for (const sd of [-1, 1]) { const a = rot(sd * 0.17, hipY + 0.2); c.beginPath(); c.moveTo(X(a[0] - 0.09), Y(a[1])); c.lineTo(X(a[0] + 0.09), Y(a[1])); c.lineTo(X(a[0] + 0.08), Y(a[1] - 0.06)); c.lineTo(X(a[0] - 0.08), Y(a[1] - 0.06)); c.closePath(); ink(shade(L.body, -0.12), 0.8); }
  if (L.stitch) { c.setLineDash([0.025 * px, 0.02 * px]); c.strokeStyle = shade(L.body, 0.35); c.lineWidth = 0.008 * px; const a = rot(-0.06, top - 0.05), b = rot(-0.06, hipY - 0.05); c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(b[0]), Y(b[1])); c.stroke(); c.setLineDash([]); }
  if (L.buttons) for (let k = 0; k < 3; k++) { const p = rot(L.shirt ? 0.06 : 0, hipY + 0.06 + k * 0.13); ell(p[0], p[1], 0.022, 0.022); ink(shade(L.body, -0.45), 0.6); }
  if (L.belt) { const a = rot(-0.4, hipY + 0.1), b = rot(0.4, hipY + 0.1); tube([a, b], 0.06, L.belt); }
  c.restore();
  if (L.bow) {
    const p = rot(0, top - 0.02);
    c.beginPath(); c.moveTo(X(p[0]), Y(p[1])); c.lineTo(X(p[0] - 0.11), Y(p[1] + 0.06)); c.lineTo(X(p[0] - 0.11), Y(p[1] - 0.06)); c.closePath();
    c.moveTo(X(p[0]), Y(p[1])); c.lineTo(X(p[0] + 0.11), Y(p[1] + 0.06)); c.lineTo(X(p[0] + 0.11), Y(p[1] - 0.06)); c.closePath(); ink(L.bow, 1.4);
    ell(p[0], p[1], 0.03, 0.03); ink(L.bow, 1.2);
  }
  if (L.scarf) { const a = rot(-0.22, top - 0.02), b = rot(0.22, top - 0.02); tube([a, b], 0.1, L.scarf); const e = rot(0.12, top - 0.05); tube([e, [e[0] + 0.05, e[1] - 0.3]], 0.09, L.scarf); }
  if (L.rose) { const p = rot(-0.2, top - 0.14); ell(p[0], p[1], 0.04, 0.04); ink('#d8283a', 1); }

  // arms: a: angle out from hanging down (PI = straight up), e: elbow bend, from the shoulder outwards
  const hands = [];
  P.arms.forEach((a, i) => {
    const sd = i ? 1 : -1, s0 = sh[i];
    const d1 = dir(a.a + lean * sd, sd), el = [s0[0] + d1[0] * 0.38, s0[1] + d1[1] * 0.38];
    const fa = a.a + a.e + lean * sd, d2 = dir(fa, sd), hd = [el[0] + d2[0] * 0.36, el[1] + d2[1] * 0.36];
    tube([s0, el, hd], 0.035, LINE);   // stick arms, as in the references
    hands[i] = { p: hd, ang: fa, sd };
  });
  // hand props (wand, lantern, crowbar, paper)
  const prop = (h, kind) => {
    const [x, y] = h.p, d = dir(h.ang, h.sd);
    if (kind === 'wand') { const e = [x + d[0] * 0.5 - d[1] * 0.0, y + d[1] * 0.5]; tube([[x - d[0] * 0.08, y - d[1] * 0.08], e], 0.045, '#141414'); const tip = [x + d[0] * 0.43, y + d[1] * 0.43]; tube([tip, e], 0.05, '#f4f4f0'); }
    if (kind === 'crowbar') { tube([[x - d[0] * 0.15, y - d[1] * 0.15], [x + d[0] * 0.5, y + d[1] * 0.5], [x + d[0] * 0.5 + h.sd * 0.1, y + d[1] * 0.5 + 0.08]], 0.05, '#c23a2a'); }
    if (kind === 'paper') { c.save(); c.translate(X(x), Y(y + 0.12)); c.rotate(-0.1 * h.sd); c.beginPath(); c.rect(-0.16 * px, -0.2 * px, 0.32 * px, 0.4 * px); ink('#f3ead2', 1.2);
      c.strokeStyle = '#8a7a66'; c.lineWidth = 0.012 * px; for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(-0.11 * px, (-0.13 + k * 0.055) * px); c.lineTo((0.11 - (k % 3) * 0.03) * px, (-0.13 + k * 0.055) * px); c.stroke(); } c.restore(); }
    if (kind === 'lantern') { tube([[x, y], [x, y - 0.12]], 0.02, LINE); c.beginPath(); c.rect(X(x - 0.09), Y(y - 0.12), 0.18 * px, 0.26 * px); ink('#ffd77a', 1.3);
      c.fillStyle = '#fff6c8'; ell(x, y - 0.25, 0.04, 0.07); c.fill(); c.beginPath(); c.rect(X(x - 0.11), Y(y - 0.38), 0.22 * px, 0.04 * px); ink('#3a2a1c', 1); }
  };
  hands.forEach((h, i) => { if (P.hold[i] && P.hold[i] !== 'bell') prop(h, P.hold[i]); });
  hands.forEach(h => { ell(h.p[0], h.p[1], 0.058, 0.058); ink(LINE); });
  u.hands = hands;

  // head: white, wider than tall, the lightest thing in the frame, with a faint soft shade at the lower edge
  const hc = rot(0, hipY + 1.2 + breath * 0.006), ha = lean + P.tilt + Math.sin(w) * 0.01;
  c.save(); c.translate(X(hc[0]), Y(hc[1])); c.rotate(-ha); c.translate(-X(0), -Y(0));
  u.headAt = hc;
  const hx = 0, hy = 0, RX = 0.48, RY = 0.43, fx = dirX * 0.2;   // 3/4 turn: features slide toward the side the head faces
  if (L.hairBack) { ell(hx, hy - 0.08, RX * 1.03, RY * 1.08); ink(L.hairBack); }
  if (L.bun) { ell(hx + 0.0, hy + RY * 0.98, 0.17, 0.14); ink(L.hair); }
  ell(hx, hy, RX, RY); c.fillStyle = shade(L.skin, -0.1); c.fill();   // shade colour, then the lit face over it: a thin soft crescent low-right
  c.save(); ell(hx, hy, RX, RY); c.clip();
  c.shadowColor = L.skin; c.shadowBlur = 0.09 * px; ell(hx - 0.035, hy + 0.06, RX * 1.0, RY * 0.99); c.fillStyle = L.skin; c.fill();
  c.restore(); ell(hx, hy, RX, RY); ink(null, 2.1);
  // hair cap on top of the head
  if (L.hair && !L.bald) {
    c.save(); ell(hx, hy, RX, RY); c.clip();
    c.beginPath(); c.moveTo(X(hx - RX - 0.05), Y(hy + 0.02)); c.quadraticCurveTo(X(hx - 0.25 + fx), Y(hy + 0.3), X(hx + 0.05 + fx), Y(hy + 0.22));
    c.quadraticCurveTo(X(hx + 0.32 + fx), Y(hy + 0.28), X(hx + RX + 0.05), Y(hy + 0.0)); c.lineTo(X(hx + RX + 0.1), Y(hy + 0.6)); c.lineTo(X(hx - RX - 0.1), Y(hy + 0.6)); c.closePath();
    ink(L.hair, 1.6);
    c.strokeStyle = shade(L.hair, 0.35); c.lineWidth = 0.018 * px;
    for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(X(hx - 0.2 + k * 0.12), Y(hy + 0.36)); c.quadraticCurveTo(X(hx - 0.12 + k * 0.12), Y(hy + 0.31), X(hx - 0.06 + k * 0.13), Y(hy + 0.33)); c.stroke(); }
    c.restore(); ell(hx, hy, RX, RY); c.strokeStyle = LINE; c.lineWidth = 2.1 * ol; c.stroke();
  }
  if (P.back) { ell(hx, hy, RX, RY); ink(L.hair || L.skin, 2.1); } else drawFace(c, P, L, X, Y, px, ol, fx, T, u);
  // hats sit on the crown
  const hatY = hy + RY * 0.72 + P.hatOff;
  if (L.hat === 'top') {
    c.save(); c.translate(X(hx + fx * 0.3), Y(hatY)); c.rotate(-0.06 * Math.sign(dirX || 1)); c.scale(1.2, 1.2);
    const Q = (x, y) => [x * px, -y * px];
    c.beginPath(); c.moveTo(...Q(-0.22, 0.04)); c.lineTo(...Q(-0.25, 0.62)); c.quadraticCurveTo(...Q(0, 0.67), ...Q(0.25, 0.62)); c.lineTo(...Q(0.22, 0.04)); c.closePath();
    const tg = c.createLinearGradient(-0.25 * px, 0, 0.25 * px, 0); tg.addColorStop(0, '#3a3740'); tg.addColorStop(0.4, '#1d1b22'); tg.addColorStop(1, '#0d0c10'); c.fillStyle = tg; c.fill(); c.strokeStyle = LINE; c.lineWidth = 2 * ol; c.stroke();
    c.beginPath(); c.rect(-0.225 * px, -0.2 * px, 0.45 * px, 0.11 * px); c.fillStyle = L.band || '#b3202c'; c.fill(); c.stroke();
    c.beginPath(); c.ellipse(0, 0, 0.42 * px, 0.075 * px, 0, 0, Math.PI * 2); c.fillStyle = '#1b1a20'; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 0.02 * px; c.beginPath(); c.moveTo(-0.15 * px, -0.56 * px); c.lineTo(-0.13 * px, -0.26 * px); c.stroke();
    c.beginPath(); c.moveTo(-0.3 * px, -0.03 * px); c.quadraticCurveTo(-0.1 * px, -0.075 * px, 0.08 * px, -0.06 * px); c.stroke();
    c.restore();
  }
  if (L.hat === 'cap') {   // flat newsboy cap
    c.save(); c.translate(X(hx + fx * 0.3), Y(hatY + 0.02));   // brows stay visible under the brim
    c.beginPath(); c.moveTo(-0.46 * px, 0); c.quadraticCurveTo(-0.45 * px, -0.36 * px, 0.02 * px, -0.34 * px); c.quadraticCurveTo(0.48 * px, -0.32 * px, 0.47 * px, 0); c.closePath();
    const cg = c.createLinearGradient(0, -0.35 * px, 0, 0); cg.addColorStop(0, shade(L.hatColor, 0.15)); cg.addColorStop(1, shade(L.hatColor, -0.15)); c.fillStyle = cg; c.fill(); c.strokeStyle = LINE; c.lineWidth = 2 * ol; c.stroke();
    c.save(); c.beginPath(); c.moveTo(-0.46 * px, 0); c.quadraticCurveTo(-0.45 * px, -0.36 * px, 0.02 * px, -0.34 * px); c.quadraticCurveTo(0.48 * px, -0.32 * px, 0.47 * px, 0); c.closePath(); c.clip();
    c.fillStyle = shade(L.hatColor, -0.28); c.beginPath(); c.ellipse(0.3 * px, -0.02 * px, 0.3 * px, 0.3 * px, 0, 0, 7); c.fill();   // shaded side
    c.strokeStyle = shade(L.hatColor, -0.4); c.lineWidth = 0.012 * px; for (const x of [-0.2, 0.22]) { c.beginPath(); c.moveTo(0.02 * px, -0.33 * px); c.quadraticCurveTo(x * px, -0.2 * px, x * 1.4 * px, -0.04 * px); c.stroke(); }
    c.restore();
    c.beginPath(); c.moveTo(-0.46 * px, 0); c.quadraticCurveTo(-0.45 * px, -0.36 * px, 0.02 * px, -0.34 * px); c.quadraticCurveTo(0.48 * px, -0.32 * px, 0.47 * px, 0); c.closePath(); c.strokeStyle = LINE; c.lineWidth = 2 * ol; c.stroke();
    c.beginPath(); c.ellipse((dirX * 0.18) * px, 0.01 * px, 0.34 * px, 0.07 * px, 0, 0, Math.PI * 2); c.fillStyle = shade(L.hatColor, -0.3); c.fill(); c.stroke();
    c.beginPath(); c.arc(0.02 * px, -0.33 * px, 0.04 * px, 0, Math.PI * 2); c.fillStyle = L.hatColor; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 0.025 * px; c.beginPath(); c.moveTo(-0.32 * px, -0.2 * px); c.quadraticCurveTo(-0.2 * px, -0.3 * px, -0.05 * px, -0.31 * px); c.stroke();
    c.restore();
  }
  c.restore();
  c.globalAlpha = 1;
  u.tex.needsUpdate = true;
  u.mat.opacity = 1;
  u.blob.material.opacity = P.alpha;
}

// faces: big black oval eyes, thick brows when emotive, wide mouths with teeth and tongue
function drawFace(c, P, L, X, Y, px, ol, fx, T, u) {
  const f = P.face, ey = 0.07, es = 0.15;
  const blink = f === 'blink' || ((T + u.phase * 0.83) % 3.3 < 0.1 && !['shock', 'happy', 'laugh'].includes(f));
  const ell = (x, y, rx, ry, a = 0) => { c.beginPath(); c.ellipse(X(x), Y(y), rx * px, ry * px, -a, 0, Math.PI * 2); };
  const sw = f === 'shock' ? 1.25 : 1;
  for (const sd of [-1, 1]) {
    const x = fx + sd * es, y = ey + P.dirY * 0.04;
    if (blink || f === 'laugh') { c.beginPath(); c.moveTo(X(x - 0.06), Y(y + (f === 'laugh' ? -0.01 : 0))); c.quadraticCurveTo(X(x), Y(y + (f === 'laugh' ? 0.05 : -0.02)), X(x + 0.06), Y(y)); c.strokeStyle = LINE; c.lineWidth = 0.032 * px; c.stroke(); }
    else if (f === 'smug' || f === 'lidded') { ell(x, y, 0.046, 0.064 * sw); c.fillStyle = LINE; c.fill(); c.fillStyle = L.skin; c.fillRect(X(x - 0.08), Y(y + 0.1), 0.16 * px, 0.085 * px); c.strokeStyle = LINE; c.lineWidth = 0.025 * px; c.beginPath(); c.moveTo(X(x - 0.075), Y(y + 0.017)); c.lineTo(X(x + 0.075), Y(y + 0.017)); c.stroke(); }
    else if (f === 'shock') { ell(x, y, 0.085, 0.1); c.fillStyle = '#ffffff'; c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.025 * px; c.stroke(); ell(x + fx * 0.15, y, 0.03, 0.04); c.fillStyle = LINE; c.fill(); }
    else { ell(x, y, 0.046, 0.066); c.fillStyle = LINE; c.fill(); }
    // brows
    const br = { angry: 0.35, shock: -0.25, worried: -0.4, smug: 0.15, laugh: -0.1 }[f] ?? (L.brows ? 0.05 : null);
    if (br !== null && br !== undefined) {
      const by = y + 0.12 + (f === 'shock' ? 0.04 : 0) + P.brow * 0.03;
      c.beginPath(); c.moveTo(X(x - sd * 0.08), Y(by - br * 0.07)); c.lineTo(X(x + sd * 0.08), Y(by + br * 0.05));   // inner end down = angry, up = worried
      c.strokeStyle = L.browColor || LINE; c.lineWidth = 0.045 * px; c.stroke();
    }
  }
  // mouth
  const mx = fx * 1.15, my = -0.2, open = Math.max(P.mouth, { shock: 0.9, laugh: 0.75, happy: 0.55, grin: 0.35 }[f] ?? 0);
  c.strokeStyle = LINE; c.lineWidth = 2 * ol;
  if (f === 'smug') { c.beginPath(); c.moveTo(X(mx - 0.1), Y(my + 0.01)); c.quadraticCurveTo(X(mx + 0.03), Y(my - 0.04), X(mx + 0.13), Y(my + 0.05)); c.lineWidth = 0.032 * px; c.stroke(); }
  else if ((f === 'frown' || f === 'worried' || f === 'angry') && open < 0.05) { c.beginPath(); c.moveTo(X(mx - 0.1), Y(my - 0.03)); c.quadraticCurveTo(X(mx), Y(my + 0.04), X(mx + 0.1), Y(my - 0.03)); c.lineWidth = 0.032 * px; c.stroke(); }
  else if (f === 'smile' && open < 0.05 || f === 'grin' && open < 0.4) {   // the wide toothy smile
    const wv = f === 'grin' ? 0.15 : 0.12, d = f === 'grin' ? 0.09 : 0.06;
    c.beginPath(); c.moveTo(X(mx - wv), Y(my + 0.04)); c.quadraticCurveTo(X(mx), Y(my - 0.01), X(mx + wv), Y(my + 0.04)); c.quadraticCurveTo(X(mx), Y(my - d * 2), X(mx - wv), Y(my + 0.04)); c.closePath();
    c.fillStyle = '#3a1210'; c.fill(); c.save(); c.clip();
    c.fillStyle = '#ffffff'; c.fillRect(X(mx - wv), Y(my + 0.05), 2 * wv * px, 0.07 * px);
    c.strokeStyle = '#9a9aa3'; c.lineWidth = 0.012 * px; for (let k = -3; k <= 3; k++) { c.beginPath(); c.moveTo(X(mx + k * wv / 4), Y(my + 0.05)); c.lineTo(X(mx + k * wv / 4), Y(my - 0.02)); c.stroke(); }
    c.restore(); c.beginPath(); c.moveTo(X(mx - wv), Y(my + 0.04)); c.quadraticCurveTo(X(mx), Y(my - 0.01), X(mx + wv), Y(my + 0.04)); c.quadraticCurveTo(X(mx), Y(my - d * 2), X(mx - wv), Y(my + 0.04)); c.closePath();
    c.strokeStyle = LINE; c.lineWidth = 1.6 * ol; c.stroke();
  } else if (open < 0.05) { c.beginPath(); c.moveTo(X(mx - 0.08), Y(my)); c.quadraticCurveTo(X(mx), Y(my - 0.03), X(mx + 0.08), Y(my)); c.lineWidth = 0.03 * px; c.stroke(); }
  else {   // open mouth: dark red, a row of top teeth, a tongue
    const rw = 0.08 + open * 0.05, rh = 0.025 + open * 0.1;
    c.beginPath(); c.moveTo(X(mx - rw), Y(my + 0.03)); c.quadraticCurveTo(X(mx), Y(my + 0.05), X(mx + rw), Y(my + 0.03)); c.bezierCurveTo(X(mx + rw), Y(my - rh * 1.3), X(mx - rw), Y(my - rh * 1.3), X(mx - rw), Y(my + 0.03)); c.closePath();
    c.fillStyle = '#4a1512'; c.fill(); c.save(); c.clip();
    c.fillStyle = '#ffffff'; c.fillRect(X(mx - rw), Y(my + 0.06), 2 * rw * px, 0.06 * px);
    c.fillStyle = '#e0626a'; c.beginPath(); c.ellipse(X(mx + 0.02), Y(my - rh * 1.05), rw * 0.75 * px, rh * 0.55 * px, 0, 0, Math.PI * 2); c.fill();
    c.restore(); c.beginPath(); c.moveTo(X(mx - rw), Y(my + 0.03)); c.quadraticCurveTo(X(mx), Y(my + 0.05), X(mx + rw), Y(my + 0.03)); c.bezierCurveTo(X(mx + rw), Y(my - rh * 1.3), X(mx - rw), Y(my - rh * 1.3), X(mx - rw), Y(my + 0.03)); c.closePath();
    c.strokeStyle = LINE; c.lineWidth = 1.6 * ol; c.stroke();
  }
  if (f === 'worried' || f === 'shock') {   // the light-blue sweat drop at the temple
    const x = fx + 0.36, y = 0.2 - ((T * 0.4) % 1) * 0.06;
    c.beginPath(); c.moveTo(X(x), Y(y + 0.09)); c.quadraticCurveTo(X(x + 0.06), Y(y - 0.01), X(x), Y(y - 0.03)); c.quadraticCurveTo(X(x - 0.06), Y(y - 0.01), X(x), Y(y + 0.09));
    c.fillStyle = '#a8dcff'; c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.016 * px; c.stroke();
  }
  if (L.stache) {   // curled showman's moustache
    c.save(); c.translate(X(mx), Y(my + 0.075)); c.scale(0.72, 0.72); c.fillStyle = L.hair || '#1a1a1a';
    for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(sd * 0.08 * px, -0.05 * px, sd * 0.2 * px, 0.04 * px, sd * 0.25 * px, -0.05 * px); c.bezierCurveTo(sd * 0.27 * px, -0.08 * px, sd * 0.22 * px, -0.1 * px, sd * 0.2 * px, -0.07 * px);
      c.bezierCurveTo(sd * 0.15 * px, 0.0, sd * 0.08 * px, 0.02 * px, 0, 0.035 * px); c.closePath(); c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.9 * ol; c.stroke(); }
    c.restore();
  }
  if (L.stubble) { c.fillStyle = 'rgba(90,70,60,.16)'; c.beginPath(); c.ellipse(X(mx), Y(my - 0.02), 0.26 * px, 0.14 * px, 0, 0, Math.PI * 2); c.fill(); }
  if (L.blush) { c.fillStyle = 'rgba(240,120,130,.28)'; for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(X(fx + sd * 0.3), Y(-0.1), 0.07 * px, 0.04 * px, 0, 0, Math.PI * 2); c.fill(); } }
}

await Promise.all(LOADS);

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
const BELL = (() => {
  const pts = [[0.0, 1.32], [0.08, 1.31], [0.1, 1.28], [0.06, 1.24], [0.05, 1.2], [0.22, 1.16], [0.36, 1.08], [0.44, 0.96], [0.47, 0.8], [0.48, 0.1], [0.5, 0.02], [0.5, 0]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48);
})();
function bell(parent, p, s = 1) {
  const g = new THREE.Group(); g.position.set(...p); g.scale.setScalar(s); parent.add(g);
  const m = new THREE.Mesh(BELL, glassMat()); m.renderOrder = 3; g.add(m);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshStandardMaterial(GOLD)); knob.position.y = 1.36; knob.castShadow = true; g.add(knob);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 8, 48), new THREE.MeshStandardMaterial(GOLD)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; g.add(ring);
  g.userData.glass = m;
  return g;
}
// handwritten name card
const NAMES = ['Edith Marlow', 'Arthur Penn', 'Clara Voss', 'Henry Ashdown', 'Mabel Quinn', 'Oscar Trent', 'Lydia Farrow', 'Walter Briggs', 'Ada Pemberton', 'Felix Crane',
  'Rosa Lindqvist', 'Samuel Hale', 'Iris Whitcombe', 'George Baird', 'Nora Kettle', 'Albert Moss', 'Violet Shaw', 'Frank Dunmore', 'Ellen Price', 'Thomas Reed'];
const RIVAL = 'Victor Hale';
function cardTex(name, w = 512, h = 256) {
  return canvasTex(w, h, (c, W_, H_) => {
    c.fillStyle = '#efe2c0'; c.fillRect(0, 0, W_, H_);
    const g = c.createRadialGradient(W_ / 2, H_ / 2, H_ * 0.2, W_ / 2, H_ / 2, W_ * 0.7); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(90,60,20,.35)'); c.fillStyle = g; c.fillRect(0, 0, W_, H_);
    c.strokeStyle = '#6b5130'; c.lineWidth = 6; c.strokeRect(10, 10, W_ - 20, H_ - 20);
    c.fillStyle = '#2b1a10'; c.font = `700 ${H_ * 0.42}px Caveat`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.save(); c.translate(W_ / 2, H_ / 2 + 4); c.rotate(-0.03); c.fillText(name, 0, 0); c.restore();
  });
}

// ---------------------------------------------------------------- sets
const SETS = {};
function makeSet(name, build) { const scene = new THREE.Scene(); const set = { scene, reset() { } }; build(set, scene); SETS[name] = set; return set; }

// people
const LOOKS = {
  magician: { body: '#1d1c24', legs: '#16151b', shirt: '#f4f1ea', vest: '#7b1420', bow: '#c3202e', hat: 'top', band: '#b3202c', cape: true, capeIn: '#a3162a', tails: true, gloves: '#ffffff', stache: true, hair: '#141214', brows: true, browColor: '#141214', rose: false },
  rival: { body: '#7a5534', sleeve: '#7a5534', legs: '#3a3a44', hat: 'cap', hatColor: '#5d6b4c', scarf: '#b2442c', buttons: true, pockets: true, stitch: true, hair: '#4a2c18', brows: true, browColor: '#3a1f10' },
  stranger: { body: '#e5b93a', sleeve: '#e5b93a', skirt: '#e0aa2a', legs: '#ffffff', shoes: '#8a2a2a', hair: '#5a3220', bun: true, blush: true },
};
const CROWD_LOOKS = [
  { body: '#3d6fc4', hair: '#2a201b' }, { body: '#9a3a3a', hair: '#151515', hat: 'cap', hatColor: '#4a4a52' }, { body: '#4f8a52', hair: '#7a4b2a', bun: true },
  { body: '#6a4a8a', hair: '#b8b8b8' }, { body: '#c4782f', hair: '#2a201b', bun: true, blush: true }, { body: '#2f6d74', hair: '#4a3226' }, { body: '#8a6a3a', hair: '#151515', hat: 'top', band: '#333' },
  { body: '#b04a6a', hair: '#7a4b2a', bun: true }, { body: '#55606e', hair: '#2a201b', stache: true }, { body: '#7a3a22', hair: '#4a3226' },
];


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
function poster(c, x, y, w, h, rot, title, sub) {
  c.save(); c.translate(x, y); c.rotate(rot);
  c.fillStyle = '#e9d9b0'; c.fillRect(-w / 2, -h / 2, w, h); c.strokeStyle = '#5a1a14'; c.lineWidth = 8; c.strokeRect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20);
  c.fillStyle = '#8e1a22'; c.textAlign = 'center'; c.font = `${h * 0.11}px Rye`; c.fillText(title, 0, -h * 0.3);
  // the magician's silhouette: top hat over a round head
  c.fillStyle = '#1b1a20'; c.fillRect(-w * 0.12, -h * 0.2, w * 0.24, h * 0.18); c.fillRect(-w * 0.2, -h * 0.03, w * 0.4, h * 0.03);
  c.fillStyle = '#fff'; c.strokeStyle = '#1b1a20'; c.lineWidth = 6; c.beginPath(); c.ellipse(0, h * 0.1, w * 0.17, h * 0.11, 0, 0, 7); c.fill(); c.stroke();
  c.fillStyle = '#1b1a20'; c.beginPath(); c.ellipse(-w * 0.06, h * 0.09, 6, 10, 0, 0, 7); c.ellipse(w * 0.06, h * 0.09, 6, 10, 0, 0, 7); c.fill();
  c.fillStyle = '#8e1a22'; c.font = `${h * 0.07}px Rye`; c.fillText(sub, 0, h * 0.36);
  c.restore();
  c.fillStyle = '#c22'; c.beginPath(); c.arc(x, y - h / 2 + 14, 9, 0, 7); c.fill();
}
function note(c, x, y, w, h, rot, lines, sketch) {
  c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = '#f4efe2'; c.fillRect(-w / 2, -h / 2, w, h);
  c.fillStyle = '#2b2a40'; c.font = `700 ${Math.round(h * 0.15)}px Caveat`; c.textAlign = 'left';
  lines.forEach((l, i) => c.fillText(l, -w / 2 + 14, -h / 2 + h * 0.22 + i * h * 0.17));
  if (sketch) { c.strokeStyle = '#2b2a40'; c.lineWidth = 4; c.beginPath(); c.moveTo(-w * 0.15, h * 0.4); c.lineTo(-w * 0.15, h * 0.05); c.quadraticCurveTo(0, -h * 0.15, w * 0.15, h * 0.05); c.lineTo(w * 0.15, h * 0.4); c.stroke();
    c.strokeStyle = '#c0242a'; c.lineWidth = 7; c.beginPath(); c.moveTo(-w * 0.3, -h * 0.1); c.lineTo(w * 0.3, h * 0.42); c.moveTo(w * 0.3, -h * 0.1); c.lineTo(-w * 0.3, h * 0.42); c.stroke(); }
  c.restore(); c.fillStyle = '#2a6ad0'; c.beginPath(); c.arc(x, y - h / 2 + 10, 8, 0, 7); c.fill();
}
const boardTex = () => canvasTex(1600, 1100, (c, w, h) => {
  c.fillStyle = '#a7774a'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '70,40,20' : '220,180,130'},${0.15 + rnd() * 0.2})`; c.fillRect(rnd() * w, rnd() * h, 3, 3); }
  c.strokeStyle = '#5a3a1e'; c.lineWidth = 36; c.strokeRect(0, 0, w, h);
  const pins = [[330, 330], [800, 300], [1270, 330], [330, 800], [800, 790], [1270, 790]];
  poster(c, 800, 330, 380, 520, 0.02, 'MORVANE', 'THE VANISHING BELL');
  note(c, 330, 330, 360, 280, -0.06, ['Trapdoor?', 'checked - NO'], true);
  note(c, 1270, 330, 360, 280, 0.05, ['Mirrors?', 'NO'], true);
  note(c, 330, 800, 360, 280, 0.04, ['Plants in the', 'audience? NO'], false);
  poster(c, 800, 800, 300, 400, -0.04, 'TONIGHT', 'ONE NIGHT ONLY');
  note(c, 1270, 800, 360, 280, -0.03, ['HOW??', 'the bell never', 'moves...'], false);
  c.strokeStyle = '#c0242a'; c.lineWidth = 5;
  for (const [a, b] of [[0, 1], [1, 2], [1, 4], [3, 4], [4, 5], [0, 4], [2, 4]]) { c.beginPath(); c.moveTo(pins[a][0], pins[a][1] - 120); c.quadraticCurveTo((pins[a][0] + pins[b][0]) / 2, (pins[a][1] + pins[b][1]) / 2 - 60, pins[b][0], pins[b][1] - 120); c.stroke(); }
});
// sepia photograph of an audience; each person can fade out of it
const PHOTO = { fade: new Array(18).fill(0) };
const photoTex = canvasTex(1024, 768, (c, w, h) => {
  c.fillStyle = '#d8c39a'; c.fillRect(0, 0, w, h);
  const g = c.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7); g.addColorStop(0, 'rgba(255,240,210,.2)'); g.addColorStop(1, 'rgba(60,35,15,.6)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(110,40,40,.35)'; for (let r = 0; r < 3; r++) c.fillRect(40, 300 + r * 160, w - 80, 70);
  for (let i = 0; i < 18; i++) {
    const r = Math.floor(i / 6), x = 120 + (i % 6) * 156 + (r % 2) * 40, y = 250 + r * 160, a = 1 - PHOTO.fade[i];
    if (a <= 0.01) continue;
    c.globalAlpha = a;
    c.fillStyle = '#6a5038'; c.strokeStyle = '#2a1a10'; c.lineWidth = 6; c.beginPath(); c.ellipse(x, y + 95, 52, 60, 0, 0, 7); c.fill(); c.stroke();
    c.fillStyle = '#f2e6cc'; c.beginPath(); c.ellipse(x, y, 58, 50, 0, 0, 7); c.fill(); c.stroke();
    c.fillStyle = '#2a1a10'; c.beginPath(); c.ellipse(x - 18, y, 7, 11, 0, 0, 7); c.ellipse(x + 18, y, 7, 11, 0, 0, 7); c.fill();
    c.lineWidth = 4; c.beginPath(); c.arc(x, y + 16, 16, 0.2, Math.PI - 0.2); c.stroke();
    if (i % 3 === 0) { c.fillStyle = '#2a1a10'; c.fillRect(x - 34, y - 88, 68, 50); c.fillRect(x - 54, y - 42, 108, 10); }
    c.globalAlpha = 1;
  }
  c.fillStyle = 'rgba(40,20,10,.8)'; c.font = '700 40px Caveat'; c.fillText('Opening night - the Royal Theatre', 60, h - 40);
  c.strokeStyle = '#f3ead6'; c.lineWidth = 26; c.strokeRect(0, 0, w, h);
});
// the box-office ledger: names in a column, each can be erased
const LEDGER = { fade: new Array(9).fill(0) };
const ledgerTex = canvasTex(1024, 720, (c, w, h) => {
  c.fillStyle = '#efe4c8'; c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(w / 2 - 6, 0, 12, h);
  c.strokeStyle = 'rgba(70,110,170,.4)'; c.lineWidth = 2; for (let y = 90; y < h; y += 64) { c.beginPath(); c.moveTo(30, y); c.lineTo(w - 30, y); c.stroke(); }
  c.fillStyle = '#7a1a1a'; c.font = '700 46px Caveat'; c.fillText('Tickets - Sat 12th', 60, 70); c.fillText('Seat', 600, 70);
  c.font = '600 50px Caveat';
  NAMES.slice(0, 9).forEach((n, i) => { c.globalAlpha = 1 - LEDGER.fade[i]; c.fillStyle = '#20202e'; c.fillText(n, 70, 145 + i * 64); c.fillText(`Row ${1 + (i % 5)}  No.${3 + i * 2}`, 580, 145 + i * 64); });
  c.globalAlpha = 1;
});
const calTex = canvasTex(256, 320, (c, w, h, year = 1889) => {
  c.fillStyle = '#f2ece0'; c.fillRect(0, 0, w, h); c.fillStyle = '#b3202c'; c.fillRect(0, 0, w, 80);
  c.fillStyle = '#fff'; c.font = '700 54px Rye'; c.textAlign = 'center'; c.fillText('YEAR', w / 2, 62);
  c.fillStyle = '#1b1a20'; c.font = '700 96px Rye'; c.fillText(String(year), w / 2, 220);
  c.strokeStyle = '#999'; c.lineWidth = 3; for (let x = 30; x < w; x += 49) { c.beginPath(); c.arc(x, 8, 7, 0, 7); c.stroke(); }
});

makeSet('study', (set, sc) => {
  sc.background = new THREE.Color('#3a2c20'); sc.environment = ENV(); sc.environmentIntensity = 0.8;
  sc.add(new THREE.HemisphereLight('#ffe7c8', '#6a5038', 1.4));
  const floor = pbr('old_wood_floor', [4, 4]); plane(sc, 16, 16, floor, [0, 0, 0], [-Math.PI / 2, 0, 0]);
  const wp = new THREE.MeshStandardMaterial({ map: wallpaper('#5f7a58', '#58714f'), roughness: 0.85 }); wp.map.repeat.set(5, 2);
  plane(sc, 16, 7, wp, [0, 3.5, -3]); plane(sc, 12, 7, wp, [-6, 3.5, 2], [0, Math.PI / 2, 0]); plane(sc, 12, 7, wp, [6, 3.5, 2], [0, -Math.PI / 2, 0]);
  const wains = pbr('brown_planks_05', [6, 1], { color: '#a07850' }); block(sc, 16, 1.3, 0.12, wains, [0, 0.65, -2.94]);
  block(sc, 16, 0.12, 0.2, new THREE.MeshStandardMaterial({ color: '#4a2e1a', roughness: 0.6 }), [0, 1.32, -2.88]);
  plane(sc, 4.4, 3, new THREE.MeshStandardMaterial({ map: boardTex(), roughness: 0.9 }), [-0.6, 3.2, -2.9]);
  set.cal = plane(sc, 0.8, 1.0, new THREE.MeshStandardMaterial({ map: calTex, roughness: 0.9 }), [2.6, 3.3, -2.9]);
  // window: night blue with a frame
  plane(sc, 1.6, 2, new THREE.MeshBasicMaterial({ color: new THREE.Color('#2a4a8a').multiplyScalar(0.9) }), [4.3, 3.2, -2.92]);
  for (const [w, h, x, y] of [[1.8, 0.12, 4.3, 4.2], [1.8, 0.12, 4.3, 2.2], [0.12, 2.1, 3.4, 3.2], [0.12, 2.1, 5.2, 3.2], [1.7, 0.06, 4.3, 3.2], [0.06, 2, 4.3, 3.2]]) block(sc, w, h, 0.12, new THREE.MeshStandardMaterial({ color: '#3a2414' }), [x, y, -2.86]);
  place('wooden_bookshelf_worn', sc, [-4.4, 0, -2.5], 0, 1.35);
  place('WoodenTable_01', sc, [0, 0, -1.1], 0, 1.9);
  const lamp = place('vintage_oil_lamp', sc, [-1.1, 1.04, -1.2], 0, 1.3);
  bulb(sc, [-1.1, 1.04 + 0.78, -1.2], 0.05, '#ffd9a0', 5); halo(sc, [-1.1, 1.85, -1.15], 1.4, '#ffb060', 0.9);
  plight(sc, [-1.1, 2.0, -0.8], '#ffb36a', 3.5, 9, true);
  place('book_encyclopedia_set_01', sc, [1.2, 1.04, -1.3], Math.PI / 2, 1.4);
  // papers on the desk and crumpled balls on the floor
  const paperMat = new THREE.MeshStandardMaterial({ color: '#f1ebdc', roughness: 0.9 });
  for (let i = 0; i < 9; i++) { const m = plane(sc, 0.42, 0.56, paperMat, [-0.8 + rnd() * 0.2, 1.062 + i * 0.002, -1.6 + rnd() * 0.1], [-Math.PI / 2, 0, rnd() * 1.2 - 0.6]); m.castShadow = true; }
  for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), paperMat); m.position.set(-2.5 + rnd() * 5, 0.1, 0.2 + rnd() * 2); m.rotation.set(rnd() * 3, rnd() * 3, 0); m.castShadow = true; sc.add(m); }
  // the photograph (in a gilt frame) and the ledger, for the close-ups
  const frame = place('fancy_picture_frame_01', sc, [0.15, 1.06, -1.0], 0, 1.4); frame.rotation.x = -Math.PI / 2;   // lies flat on the desk
  { frame.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(frame); frame.position.y += 1.047 - bb.min.y; }
  frame.traverse(o => { if (o.isMesh && o.material.name.includes('canvas')) { o.material = new THREE.MeshStandardMaterial({ map: photoTex, roughness: 0.9, color: '#a8a098' }); } });
  set.ledger = plane(sc, 1.2, 0.84, new THREE.MeshStandardMaterial({ map: ledgerTex, roughness: 0.9, color: '#c8c0b4' }), [1.25, 1.05, -1.0], [-Math.PI / 2, 0, -0.08]);
  set.rival = figure(LOOKS.rival); sc.add(set.rival);
  set.reset = () => { set.rival.visible = true; set.rival.userData.reset(); set.rival.position.set(0.3, 0, 0.1); };
});

// the theatre's back alley at night: brick wall, stage door, a wall lantern, a painted street behind
makeSet('street', (set, sc) => {
  const bg = tex('./assets/street_bg.jpg'); bg.mapping = THREE.EquirectangularReflectionMapping;
  const sky = new GroundedSkybox(bg, 2.4, 60); sky.position.y = 2.4 - 0.01; sky.rotation.y = 0.6; sc.add(sky);
  sc.environment = ENV(); sc.environmentIntensity = 0.7; sc.background = new THREE.Color('#1c2c58');
  sc.add(new THREE.HemisphereLight('#9fb8f0', '#4a4058', 1.5));
  const moon = new THREE.DirectionalLight('#9fb6ff', 0.8); moon.position.set(-8, 14, 10); sc.add(moon);
  const brick = new THREE.MeshStandardMaterial({ map: tex('./assets/tex/plaster_brick_01_diff.jpg', { rep: [3, 2] }), normalMap: tex('./assets/tex/plaster_brick_01_nor_gl.jpg', { srgb: false, rep: [3, 2] }), roughness: 0.9, color: '#e8d6c0' });
  block(sc, 14, 9, 1, brick, [0, 4.5, -3.5]);
  const door = pbr('brown_planks_05', [1, 1.5], { color: '#8a5a3a' }); block(sc, 1.7, 2.9, 0.2, door, [0, 1.45, -2.95]);
  block(sc, 2.0, 0.22, 0.3, new THREE.MeshStandardMaterial({ color: '#3a3430', roughness: 0.7 }), [0, 3.0, -2.9]);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshStandardMaterial(GOLD)); knob.position.set(0.6, 1.4, -2.8); sc.add(knob);
  plane(sc, 1.6, 0.45, new THREE.MeshStandardMaterial({ map: canvasTex(512, 144, (c, w, h) => { c.fillStyle = '#1d2a22'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d9b25a'; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16); c.fillStyle = '#e9d9b0'; c.font = '64px Rye'; c.textAlign = 'center'; c.fillText('STAGE DOOR', w / 2, 96); }) }), [0, 3.35, -2.98]);
  const pm = new THREE.MeshStandardMaterial({ map: canvasTex(600, 820, (c, w, h) => poster(c, w / 2, h / 2, w - 20, h - 20, 0, 'MORVANE', 'THE VANISHING BELL')), roughness: 0.9 });
  plane(sc, 1.3, 1.8, pm, [-2.6, 2.2, -2.98], [0, 0, 0.04]); plane(sc, 1.3, 1.8, pm, [2.6, 2.0, -2.98], [0, 0, -0.03]);
  // wall lantern on a bracket
  block(sc, 0.08, 0.08, 0.6, new THREE.MeshStandardMaterial({ color: '#222' }), [-1.25, 3.3, -2.75]);
  place('Lantern_01', sc, [-1.25, 2.9, -2.5], 0, 1.6);
  bulb(sc, [-1.25, 3.13, -2.5], 0.05, '#ffd9a0', 5); halo(sc, [-1.25, 3.15, -2.45], 1.6, '#ffa040', 1);
  plight(sc, [-1.2, 3.1, -2.1], '#ffaa55', 12, 10, true);
  for (let i = 0; i < 3; i++) block(sc, 0.8, 0.8, 0.8, pbr('brown_planks_05', [0.5, 0.5], { color: '#a07a55' }), [3.6 + (i % 2) * 0.3, 0.4 + Math.floor(i / 2) * 0.8, -2.4 + i * 0.1], [0, 0.2 * i, 0]);
  set.rival = figure(LOOKS.rival); sc.add(set.rival);
  set.reset = () => { set.rival.visible = true; set.rival.userData.reset(); set.rival.position.set(0.4, 0, -2.3); };
});

// the hidden room: an aisle between tall shelves of small glass bells, each over a handwritten name card
const FIRST = ['Edith', 'Arthur', 'Clara', 'Henry', 'Mabel', 'Oscar', 'Lydia', 'Walter', 'Ada', 'Felix', 'Rosa', 'Samuel', 'Iris', 'George', 'Nora', 'Albert'];
const LAST = ['Marlow', 'Penn', 'Voss', 'Ashdown', 'Quinn', 'Trent', 'Farrow', 'Briggs'];
const atlas = canvasTex(2048, 2048, (c, w, h) => {
  for (let i = 0; i < 128; i++) {
    const x = (i % 8) * 256, y = Math.floor(i / 8) * 128;
    c.fillStyle = ['#efe2c0', '#f3e9d2', '#e8d6b0'][i % 3]; c.fillRect(x + 4, y + 4, 248, 120); c.strokeStyle = '#6b5130'; c.lineWidth = 4; c.strokeRect(x + 12, y + 12, 232, 104);
    c.fillStyle = '#2b1a10'; c.font = '700 46px Caveat'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`${FIRST[i % 16]} ${LAST[(i * 5 + Math.floor(i / 16)) % 8]}`, x + 128, y + 66);
  }
});
makeSet('vault', (set, sc) => {
  sc.background = new THREE.Color('#4a3424'); sc.environment = ENV(); sc.environmentIntensity = 0.9;
  sc.fog = new THREE.Fog('#6a4a30', 12, 34);
  sc.add(new THREE.HemisphereLight('#ffd9a8', '#5a4030', 1.4));
  plane(sc, 12, 40, pbr('old_wood_floor', [3, 10]), [0, 0, -10], [-Math.PI / 2, 0, 0]);
  const planks = pbr('dark_wooden_planks', [6, 2]);
  plane(sc, 40, 7, planks, [-3.4, 3.5, -10], [0, Math.PI / 2, 0]); plane(sc, 40, 7, planks, [3.4, 3.5, -10], [0, -Math.PI / 2, 0]); plane(sc, 7, 7, planks, [0, 3.5, -26]); plane(sc, 7, 40, planks, [0, 4.6, -10], [Math.PI / 2, 0, 0]);
  for (let z = -2; z > -24; z -= 6) { bulb(sc, [0, 4.4, z], 0.07, '#ffcf90', 4); halo(sc, [0, 4.35, z], 1.2, '#ffa050', 0.7); plight(sc, [0, 4.1, z], '#ffb070', 3, 7); }
  const shelfMat = pbr('dark_wooden_planks', [8, 0.2], { color: '#c09070' });
  const bells = [], cards = [];
  for (const sd of [-1, 1]) for (let tier = 0; tier < 6; tier++) {
    const y = 0.35 + tier * 0.62;
    block(sc, 0.62, 0.06, 30, shelfMat, [sd * 2.9, y, -12]);
    for (let z = 1.5; z > -25; z -= 0.5) bells.push([sd * 2.85, y + 0.03, z + (tier % 2) * 0.25, sd]);
  }
  for (let z = 2; z > -26; z -= 3) for (const sd of [-1, 1]) block(sc, 0.7, 4.0, 0.1, shelfMat, [sd * 2.9, 2, z]);
  const inst = new THREE.InstancedMesh(BELL, glassMat(0.05), bells.length); inst.renderOrder = 3;
  const knobs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshStandardMaterial(GOLD), bells.length);
  const M = new THREE.Matrix4(), S = 0.42;
  const geos = [];
  bells.forEach(([x, y, z, sd], i) => {
    inst.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(S, S, S)));
    knobs.setMatrixAt(i, M.makeTranslation(x, y + 1.36 * S, z));
    const g = new THREE.PlaneGeometry(0.3, 0.15); g.rotateY(-sd * Math.PI / 2); g.translate(x, y + 0.1, z);
    const cell = (i * 37) % 128, u0 = (cell % 8) / 8, v0 = 1 - (Math.floor(cell / 8) + 1) / 16, uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / 8, v0 + uv.getY(k) / 16);
    geos.push(g);
  });
  sc.add(inst, knobs);
  const cardMesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.9, side: THREE.DoubleSide })); sc.add(cardMesh);
  for (let i = 0; i < 40; i++) { const b = bells[Math.floor(rnd() * bells.length)]; glint(sc, [b[0] - b[3] * 0.18, b[1] + 0.3, b[2]], 0.22); }
  // dust in the lantern light
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 900 }, (_, i) => i % 3 === 0 ? (rnd() - 0.5) * 5 : i % 3 === 1 ? rnd() * 4 : -rnd() * 14 + 2), 3)),
    new THREE.PointsMaterial({ color: '#ffe0b0', size: 0.03, transparent: true, opacity: 0.6, depthWrite: false })); sc.add(dust); set.dust = dust;
  // the newest bell at the end of the aisle, on its own pedestal, lit from above
  block(sc, 0.8, 1.2, 0.8, pbr('dark_wooden_planks', [0.5, 0.5]), [0, 0.6, -6]);
  set.newBell = bell(sc, [0, 1.2, -6], 0.5);
  set.newCard = plane(sc, 0.36, 0.18, new THREE.MeshStandardMaterial({ map: cardTex(NAMES[2]), roughness: 0.9 }), [0, 1.3, -6.02]);
  const top = new THREE.SpotLight('#ffe2b0', 25, 12, 0.35, 0.6, 1.2); top.position.set(0, 6, -5.5); top.target.position.set(0, 1.2, -6); sc.add(top, top.target);
  set.lantern = plight(sc, [0, 2, 0], '#ffb060', 14, 9, true);
  set.lanternHalo = halo(sc, [0, 2, 0], 1.6, '#ffa040', 1);
  set.rival = figure(LOOKS.rival); sc.add(set.rival);
  set.reset = () => { set.rival.visible = true; set.rival.userData.reset(); set.rival.position.set(0, 0, 0); };
});

makeSet('theatre', (set, sc) => {
  sc.background = new THREE.Color('#120a09');
  sc.environment = ENV(); sc.environmentIntensity = 0.35;
  sc.add(new THREE.HemisphereLight('#dfe8ff', '#7a5a40', 1.5));
  const velvet = pbr('velour_velvet', [3, 3], { color: '#ff8a7a', normal: 0.8 });
  const velvetDeep = pbr('velour_velvet', [4, 4], { color: '#c06058' });
  const boards = pbr('old_wood_floor', [5, 3]);
  const darkWood = pbr('dark_wooden_planks', [2, 1]);
  // stage: boards on top, dark panelled front with a gold lip
  const st = new THREE.Mesh(new THREE.BoxGeometry(19, 1.1, 8), [darkWood, darkWood, boards, darkWood, darkWood, darkWood]); st.position.set(0, 0.55, -4); st.receiveShadow = st.castShadow = true; sc.add(st);
  boards.map.repeat.set(4, 2); boards.normalMap.repeat.set(4, 2); boards.roughnessMap.repeat.set(4, 2);
  block(sc, 19.2, 0.12, 0.2, new THREE.MeshStandardMaterial(GOLD), [0, 1.08, 0.02]);
  // the hall floor
  plane(sc, 40, 40, pbr('dark_wooden_planks', [10, 10]), [0, 0, 10], [-Math.PI / 2, 0, 0]);
  // back curtain (closed), side drapes swept to the sides, scalloped valance, all red velvet
  const sky = canvasTex(2048, 1024, (c, w, h) => {   // painted night-sky backdrop of the act
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2a4a8e'); g.addColorStop(0.6, '#4f78c4'); g.addColorStop(1, '#86a8dc'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(255,250,220,${0.4 + rnd() * 0.6})`; c.beginPath(); c.arc(rnd() * w, rnd() * h * 0.75, 1 + rnd() * 3, 0, 7); c.fill(); }
    c.fillStyle = '#f6eccb'; c.beginPath(); c.arc(w * 0.72, h * 0.25, 110, 0, 7); c.fill(); c.fillStyle = '#16285c'; c.beginPath(); c.arc(w * 0.72 + 45, h * 0.25 - 20, 100, 0, 7); c.fill();
    c.fillStyle = 'rgba(200,215,255,.25)'; for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(rnd() * w, h * (0.55 + rnd() * 0.35), 160 + rnd() * 200, 40 + rnd() * 30, 0, 0, 7); c.fill(); }
    // painted town skyline with lit windows along the bottom of the backdrop
    let x = 0; while (x < w) { const bw = 70 + rnd() * 120, bh = 120 + rnd() * 260; c.fillStyle = ['#2b3f72', '#334a82', '#263866'][Math.floor(rnd() * 3)]; c.fillRect(x, h - bh, bw, bh);
      c.strokeStyle = '#1a2650'; c.lineWidth = 5; c.strokeRect(x, h - bh, bw, bh);
      if (rnd() < 0.4) { c.beginPath(); c.moveTo(x - 8, h - bh); c.lineTo(x + bw / 2, h - bh - 50 - rnd() * 40); c.lineTo(x + bw + 8, h - bh); c.fillStyle = '#1e2c5c'; c.fill(); c.stroke(); }
      for (let wy = h - bh + 24; wy < h - 30; wy += 46) for (let wx = x + 14; wx < x + bw - 22; wx += 34) { c.fillStyle = rnd() < 0.55 ? '#ffd97a' : '#1b2448'; c.fillRect(wx, wy, 16, 22); }
      x += bw + 6; }
    // the act's name in gilt lettering
    c.font = '150px Rye'; c.textAlign = 'center'; c.lineWidth = 14; c.strokeStyle = '#5a2a10'; c.strokeText('MORVANE', w / 2, 260); c.fillStyle = '#f2c654'; c.fillText('MORVANE', w / 2, 260);
    c.font = '64px Rye'; c.strokeText('THE VANISHING BELL', w / 2, 350); c.fillStyle = '#fff1c8'; c.fillText('THE VANISHING BELL', w / 2, 350);
    for (let i = 0; i < 26; i++) { const a = Math.PI * (0.1 + 0.8 * i / 25); c.fillStyle = i % 2 ? '#ffe9a0' : '#ff9a60'; c.beginPath(); c.arc(w / 2 - Math.cos(a) * 620, 330 - Math.sin(a) * 250, 12, 0, 7); c.fill(); }   // marquee bulbs
    c.strokeStyle = '#d9a94a'; c.lineWidth = 18; c.strokeRect(40, 30, w - 80, h - 60);
  });
  drape(sc, 19, 9, new THREE.MeshStandardMaterial({ map: sky, normalMap: velvet.normalMap, roughness: 0.9 }), [0, 1.1 + 4.5, -7.6], 0, 2.6, 0.3);
  drape(sc, 3.6, 9.4, velvet, [-7.6, 1.1 + 4.6, -0.9], 0, 3.2, 0.25, -0.6);
  drape(sc, 3.6, 9.4, velvet, [7.6, 1.1 + 4.6, -0.9], 0, 3.2, 0.25, 0.6);
  drape(sc, 19, 1.8, velvet, [0, 9.4, -0.7], 0, 3.0, 0.2);
  block(sc, 19.5, 0.1, 0.12, new THREE.MeshStandardMaterial(GOLD), [0, 8.5, -0.55]);   // gold fringe bar
  // proscenium: cream plaster walls with gilded edges
  const wall = new THREE.MeshStandardMaterial({ color: '#e7d6bb', roughness: 0.8 });
  block(sc, 4, 14, 1, wall, [-11.5, 7, -0.2]); block(sc, 4, 14, 1, wall, [11.5, 7, -0.2]); block(sc, 27, 4, 1, wall, [0, 12, -0.2]);
  block(sc, 0.35, 10, 1.15, new THREE.MeshStandardMaterial(GOLD), [-9.5, 5, -0.2]); block(sc, 0.35, 10, 1.15, new THREE.MeshStandardMaterial(GOLD), [9.5, 5, -0.2]); block(sc, 19.4, 0.35, 1.15, new THREE.MeshStandardMaterial(GOLD), [0, 10.05, -0.2]);
  // back of house: red damask wall, a gilt balcony, exit doors, ceiling and a chandelier
  const damask = new THREE.MeshStandardMaterial({ map: wallpaper('#6a1c22', '#5a161c'), roughness: 0.85 }); damask.map.repeat.set(10, 4);
  block(sc, 27, 14, 1, damask, [0, 7, 21]); block(sc, 1, 14, 22, damask, [-13.4, 7, 10]); block(sc, 1, 14, 22, damask, [13.4, 7, 10]);
  block(sc, 27, 1.0, 3.5, pbr('dark_wooden_planks', [6, 1]), [0, 6.2, 19]); block(sc, 27, 0.18, 0.2, new THREE.MeshStandardMaterial(GOLD), [0, 6.75, 17.25]); block(sc, 27, 0.18, 0.2, new THREE.MeshStandardMaterial(GOLD), [0, 5.7, 17.25]);
  for (const sd of [-1, 1]) { block(sc, 1.6, 2.8, 0.1, new THREE.MeshStandardMaterial({ color: '#3a2418', roughness: 0.7 }), [sd * 9.5, 3.4, 20.45]); block(sc, 0.9, 0.32, 0.1, new THREE.MeshBasicMaterial({ color: '#4dff8a' }), [sd * 9.5, 5.1, 20.4]); halo(sc, [sd * 9.5, 5.1, 20.3], 1.2, '#40ff80', 0.6); }
  block(sc, 27, 0.4, 23, new THREE.MeshStandardMaterial({ color: '#2a1714', roughness: 0.9 }), [0, 14, 9.5]);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; bulb(sc, [Math.cos(a) * 1.2, 11.6, 9 + Math.sin(a) * 1.2], 0.1, '#ffe2a8', 5); }
  halo(sc, [0, 11.6, 9], 4, '#ffc070', 0.8); plight(sc, [0, 11, 9], '#ffc080', 6, 16);
  for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) { const z = 2 + k * 4.5; bulb(sc, [sd * 12.9, 5.2, z], 0.12, '#ffd9a0', 4); halo(sc, [sd * 12.85, 5.2, z], 1.6, '#ffb060', 0.8); plight(sc, [sd * 12.2, 5.2, z], '#ffb36a', 2.2, 7); }
  // footlights along the lip
  for (let x = -8.5; x <= 8.5; x += 1.0) { block(sc, 0.5, 0.18, 0.25, new THREE.MeshStandardMaterial(GOLD), [x, 1.17, -0.25]); bulb(sc, [x, 1.25, -0.35], 0.05, '#fff0c0', 5); halo(sc, [x, 1.28, -0.4], 0.5, '#ffcf80', 0.9); }
  plight(sc, [0, 1.6, 0.4], '#ffc47a', 5, 9);
  // key: a warm follow-spot from the balcony, and a cooler fill from above
  const spot = new THREE.SpotLight('#ffe6c0', 70, 40, 0.3, 0.55, 1.2); spot.position.set(2, 14, 14); spot.target.position.set(0, 1.1, -3); sc.add(spot, spot.target);
  spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0005; set.spot = spot;
  const fill = new THREE.DirectionalLight('#ffd2a8', 0.6); fill.position.set(-6, 12, 6); sc.add(fill);
  plight(sc, [0, 8, -3], '#ff9a7a', 3, 14);
  // the seats: rows of red velvet chairs with wooden arms, a centre aisle
  const rows = [], seatXs = [];
  for (let r = 0; r < 11; r++) for (let x = -8.4; x <= 8.4; x += 0.95) if (Math.abs(x) > 0.9) rows.push([x, 3.2 + r * 1.35, r]);
  const back = new THREE.InstancedMesh(new RoundedBoxGeometry(0.82, 1.0, 0.16, 3, 0.07), velvetDeep, rows.length);
  const cush = new THREE.InstancedMesh(new RoundedBoxGeometry(0.8, 0.18, 0.62, 3, 0.06), velvetDeep, rows.length);
  const arm = new THREE.InstancedMesh(new RoundedBoxGeometry(0.08, 0.5, 0.6, 2, 0.03), pbr('dark_wooden_planks', [0.3, 0.3]), rows.length);
  const M = new THREE.Matrix4();
  rows.forEach(([x, z, r], i) => {
    const y = r * 0.16;
    back.setMatrixAt(i, M.makeTranslation(x, 0.95 + y, z + 0.34)); cush.setMatrixAt(i, M.makeTranslation(x, 0.5 + y, z)); arm.setMatrixAt(i, M.makeTranslation(x + 0.45, 0.5 + y, z + 0.05));
  });
  for (const m of [back, cush, arm]) { m.castShadow = m.receiveShadow = true; sc.add(m); }
  for (let r = 0; r < 11; r++) block(sc, 17.5, r * 0.16 + 0.02, 1.35, pbr('dark_wooden_planks', [4, 0.4]), [0, (r * 0.16 + 0.02) / 2, 3.2 + r * 1.35]);   // raked risers
  set.seat = (x, r) => [x, r * 0.16 + 0.02, 3.2 + r * 1.35 - 0.05];
  set.seatXs = rows;
  // the big bell, hung from the flies on a chain, and the side table with the small bell and its card
  set.bigBell = bell(sc, [0, 1.1, -3.2], 2.3);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 12, 6), new THREE.MeshStandardMaterial({ color: '#555', metalness: 0.9, roughness: 0.4 })); chain.position.y = 1.36 + 6 / 2.3; chain.scale.setScalar(1 / 2.3); set.bigBell.add(chain);
  const table = new THREE.Group(); table.position.set(3.4, 1.1, -2.2); sc.add(table);
  block(table, 0.12, 1.1, 0.12, new THREE.MeshStandardMaterial(GOLD), [0, 0.55, 0]);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 32), new THREE.MeshStandardMaterial(GOLD)); top.position.y = 1.12; top.castShadow = true; table.add(top);
  const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.74, 0.5, 32, 1, true), velvet); cloth.position.y = 0.92; table.add(cloth);
  set.smallBell = bell(table, [0, 1.16, 0], 0.62);
  set.card = plane(table, 0.5, 0.25, new THREE.MeshStandardMaterial({ map: cardTex(RIVAL), roughness: 0.9 }), [0, 1.168, 0.05], [-Math.PI / 2, 0, 0]);
  set.table = table;
  // people
  set.mag = figure(LOOKS.magician); set.rival = figure(LOOKS.rival); set.stranger = figure(LOOKS.stranger);
  sc.add(set.mag, set.rival, set.stranger);
  for (const sd of [-1, 1]) { place('brass_candleholders', sc, [sd * 6.2, 1.1, -4.5], 0, 2.4); for (const dx of [-0.48, 0, 0.48]) { bulb(sc, [sd * 6.2 + dx * 2.4 / 1.25 * 0.5, 1.1 + 2.05, -4.5], 0.035, '#ffd9a0', 6); halo(sc, [sd * 6.2 + dx * 0.96, 3.2, -4.45], 0.7, '#ffb060', 0.9); } }
  set.burst = new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR(), color: new THREE.Color('#fff2c0').multiplyScalar(2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); set.burst.scale.setScalar(0.001); sc.add(set.burst);
  const truss = new THREE.MeshStandardMaterial({ color: '#2a2a30', metalness: 0.7, roughness: 0.4 });
  block(sc, 18, 0.18, 0.18, truss, [0, 8.2, -1.6]); block(sc, 18, 0.18, 0.18, truss, [0, 8.6, -1.6]);
  for (let x = -7.5; x <= 7.5; x += 1.5) { const can = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.6, 16), truss); can.position.set(x, 7.85, -1.5); can.rotation.x = 0.6; can.castShadow = true; sc.add(can);
    bulb(sc, [x, 7.6, -1.3], 0.12, '#fff0c8', 4); halo(sc, [x, 7.6, -1.25], 1.2, '#ffd890', 0.8); }
  set.smoke = smoke(sc); set.smoke.position.set(0, 1.1, -3.4);
  for (let i = 0; i < 6; i++) glint(sc, [(rnd() - 0.5) * 1.6, 1.4 + rnd() * 2.2, -3.4 + (rnd() - 0.5) * 1.6], 0.28);
  set.crowd = [];
  const taken = [[-1.35, 0], [1.4, 0], [-3.25, 0], [2.35, 1], [-2.3, 1], [-4.2, 1], [3.3, 1], [-1.35, 2], [1.4, 2], [4.25, 2], [-3.25, 3], [2.35, 3], [-5.15, 3], [-1.35, 4], [3.3, 4], [1.4, 5], [-2.3, 5]];
  taken.forEach(([x, r], i) => { const g = figure(CROWD_LOOKS[i % CROWD_LOOKS.length], { lod: 0.5 }); g.userData.seat = [x, r]; set.crowd.push(g); sc.add(g); });
  // the forgotten: faint figures in the empty seats, seen only when the magician points them out
  set.ghosts = [[-2.3, 0], [3.3, 0], [-1.35, 1], [1.4, 1], [-3.25, 2], [2.35, 2], [-2.3, 3], [1.4, 3], [-4.2, 4], [2.35, 4]].map(([x, r], i) => { const g = figure({ ...CROWD_LOOKS[(i + 3) % CROWD_LOOKS.length], body: '#cfe4ff', hair: '#cfe4ff' }, { lod: 0.5 }); g.userData.seat = [x, r]; sc.add(g); return g; });
  set.reset = () => {
    for (const g of [set.mag, set.rival, set.stranger, ...set.crowd]) { g.visible = true; g.userData.reset(); g.rotation.set(0, 0, 0); }
    set.mag.position.set(-1.5, 1.1, -2.6); set.rival.position.set(1.8, 1.1, -1.8); set.stranger.position.set(0, 1.1, -3.2);
    for (const g of [...set.crowd, ...set.ghosts]) { g.visible = true; g.userData.reset(); const [x, r] = g.userData.seat; g.position.set(...set.seat(x, r)); g.userData.pose.sit = 1; }
    set.ghosts.forEach(g => g.visible = false);
    set.smoke.update(0); set.spot.angle = 0.3; set.burst.scale.setScalar(0.001); set.table.visible = true;
    set.bigBell.position.set(0, 6.5, -3.4); set.bigBell.visible = true; set.smallBell.position.set(0, 1.16, 0); set.smallBell.visible = true;
    set.spot.target.position.set(0, 1.1, -3);
  };
});


// ---------------------------------------------------------------- drawing
const ease = p => 0.7 * p + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * clamp01(p)));   // near-constant speed, never at rest
const settle = p => 1 - (1 - clamp01(p)) ** 3;
const MOVE = 2.6;   // camera travel, x the from->to path (the references move about twice as fast)
const v3 = (a, b, k) => new THREE.Vector3(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
const _wp = new THREE.Vector3(), _h = new THREE.Vector3();
const inScene = (g, sc) => { let o = g; while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };

function drawShot(i, T, target) {
  const s = SHOTS[i], set = SETS[s.set];
  const t = T - s.start, p = t / s.dur;
  set.reset();
  s.update(set, p, t, T);
  const live = PEOPLE.filter(g => inScene(g, set.scene));
  for (const g of live) { const P = g.userData.pose; g.userData.head.position.set(0, (P.sit ? 0.62 : 1.05) + P.bob + 1.2, 0); g.userData.blob.visible = !P.sit; }
  set.scene.updateMatrixWorld(true);
  if (s.aim) aimCamera(s, set, p, T); else pathCamera(s, i, p, T);
  for (const g of live) if (g.userData.lod < 1 && g.userData.head.getWorldPosition(_wp).distanceTo(camera.position) < 3.6) g.visible = false;   // no crowd heads in the lens
  camera.getWorldDirection(_h); const camYaw = Math.atan2(-_h.x, -_h.z);
  for (const g of live) {   // cards turn to the lens around their vertical axis, then are drawn for this frame
    if (!g.visible) continue;
    g.getWorldPosition(_wp);
    g.rotation.y = camYaw - (g.parent.rotation?.y ?? 0);   // parallel to the image plane: two cards never cut through each other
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

// Camera locked on a figure's head: distance sets the head size, the head sits a little above mid-height;
// yaw/pitch/distance travel through the shot.
function aimCamera(s, set, p, T) {
  const a = s.aim, k = ease(p), fig = typeof a.who === 'function' ? a.who(set) : set[a.who];
  fig.userData.head.getWorldPosition(_h);
  if (a.off) _h.add(new THREE.Vector3(...a.off));
  const d = 1.18 * lerp(a.d[0], a.d[1], 0.5 + (k - 0.5) * 1.7), yaw = lerp(a.yaw[0], a.yaw[1], k), pitch = lerp(...(a.pitch ?? [0.1, 0.1]), k), fov = a.fov ?? 45;
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(_h.x + Math.sin(yaw) * Math.cos(pitch) * d, _h.y + Math.sin(pitch) * d, _h.z + Math.cos(yaw) * Math.cos(pitch) * d);
  camera.position.x += Math.sin(T * 1.7) * 0.05; camera.position.y += Math.sin(T * 2.3) * 0.04;
  camera.lookAt(_h.x + (a.lx ?? 0), _h.y - d * Math.tan(fov * Math.PI / 360) * 0.18 + (a.ly ? lerp(a.ly[0], a.ly[1], k) : 0), _h.z);
}

// ---------------------------------------------------------------- acting (2D poses)
const A = (u, i, a, e) => { u.pose.arms[i].a = a; u.pose.arms[i].e = e; };
function walk(u, t, k = 1, f = 7) {
  const s = Math.sin(t * f) * 0.32 * k, P = u.pose;
  P.legs[0].a = 0.05 + s; P.legs[1].a = 0.05 - s; P.legs[0].k = Math.max(0, -s) * 0.8; P.legs[1].k = Math.max(0, s) * 0.8;
  P.arms[0].a = 0.15 - s * 0.6; P.arms[1].a = 0.15 + s * 0.6;
  P.bob = Math.abs(Math.cos(t * f)) * 0.05 * k;
}
function talk(u, t, arm = 1, k = 1) {   // a hand beating with the speech, mouth flapping
  const b = 0.5 + 0.5 * Math.sin(t * 4.6 + Math.sin(t * 1.7) * 2);
  A(u, arm, 0.5 + 0.3 * b * k, 1.3 - 0.3 * b);
}
function present(u, t, arm = 1) { A(u, arm, 1.25 + Math.sin(t * 3) * 0.04, 0.55); }   // open palm, elbow bent
function pointAt(u, arm = 1, lift = 0) { A(u, arm, 1.5 + lift, 0.05); }
function cheer(u, t) { A(u, 0, 2.6 + Math.sin(t * 9) * 0.2, 0.3); A(u, 1, 2.6 + Math.sin(t * 9 + 1) * 0.2, 0.3); u.pose.bob = Math.abs(Math.sin(t * 9)) * 0.06; }
function clap(u, t, ph = 0) { const q = Math.abs(Math.sin(t * 11 + ph)); A(u, 0, 0.9, 1.4 + q * 0.4); A(u, 1, 0.9, 1.4 + q * 0.4); u.pose.face = 'happy'; }
function handsUp(u, k = 1) { A(u, 0, 2.2 * k + 0.1, 0.6 * k); A(u, 1, 2.2 * k + 0.1, 0.6 * k); }
function fists(u, t) { A(u, 0, 0.5, 2.3 + Math.sin(t * 8) * 0.15); A(u, 1, 0.5, 2.3 + Math.sin(t * 8 + 1) * 0.15); }

// ---------------------------------------------------------------- shots
const AUDIO_LEN = 57.47;
const crowdLook = (s, t, k = 0) => s.crowd.forEach((g, i) => { const P = g.userData.pose; P.dir = Math.sin(i * 2.3) * 0.5 + k; if (i % 3 === 0) P.face = 'smile'; });
const SHOTS = [
  // 0 The magician's greatest trick was simple.
  { at: 0.0, set: 'theatre', aim: { who: 'mag', d: [6.0, 4.0], yaw: [0.3, 0.05], pitch: [0.06, 0.02] },
    update(s, p, t) { const u = s.mag.userData; s.mag.position.set(0, 1.1, -1.6); present(u, t, 1); A(u, 0, 1.1 + Math.sin(t * 2) * 0.1, 0.7); u.pose.hold[0] = 'wand'; u.pose.face = p < 0.5 ? 'smug' : 'grin'; u.pose.dir = 0.2; const b = clamp01((t - 0.35) / 0.5); s.burst.position.set(-1.25, 3.05, -1.55); s.burst.scale.setScalar(b > 0 && b < 1 ? 1.6 * Math.sin(Math.PI * b) : 0.001);
      s.stranger.visible = s.rival.visible = false; s.bigBell.position.set(0, 6.5, -3.4); } },
  // 1 Every night, he invited a stranger onstage,
  { at: 2.7, set: 'theatre', cam: [[0.1, 3.1, 9.8], [0.2, 3.0, 7.6], [0.4, 2.4, -1.5], [0.6, 2.3, -1.5], 44],
    update(s, p, t) { const u = s.mag.userData; s.mag.position.set(-0.4, 1.1, -0.9); talk(u, t, 0); A(u, 1, 1.2, 1.2 + Math.sin(t * 6) * 0.3); u.pose.dir = 0.6; u.pose.face = 'grin';
      s.rival.visible = false; s.bigBell.position.set(0, 6.5, -3.4);
      const v = s.stranger.userData, up = smooth((p - 0.35) / 0.3); s.stranger.position.set(1.4, 0.02 + up * 0.08, 3.15); v.pose.sit = up < 0.5 ? 1 : 0; v.pose.face = up > 0.5 ? 'happy' : 'shock'; v.pose.dir = -0.4; if (up > 0.5) A(v, 1, 2.3, 0.4);
      crowdLook(s, t, 0.3); s.crowd.forEach(g => { if (Math.abs(g.position.x - 1.4) < 0.1 && g.position.z < 4) g.visible = false; }); } },
  // 2 placed a glass bell over them,
  { at: 5.6, set: 'theatre', aim: { who: 'stranger', d: [7.0, 8.6], yaw: [-0.25, -0.05], pitch: [0.12, 0.08], ly: [1.0, 0.5] },
    update(s, p, t) { s.rival.visible = false; const v = s.stranger.userData; v.pose.face = 'smile'; v.pose.dir = -0.3; s.stranger.position.set(0, 1.1, -3.4);
      const u = s.mag.userData; s.mag.position.set(-2.0, 1.1, -3.0); A(u, 1, 2.3 + Math.sin(t * 5) * 0.08, 0.3); u.pose.hold[1] = 'wand'; A(u, 0, 0.5, 0.8); u.pose.face = 'smug'; u.pose.dir = 0.6;
      s.bigBell.position.set(0, lerp(5.6, 1.1, smooth(p / 0.85)), -3.4); } },
  // 3 and made them disappear.
  { at: 7.4, set: 'theatre', cam: [[2.4, 2.3, 5.4], [1.7, 2.6, 3.8], [0.2, 2.4, -3.2], [0, 2.6, -3.4], 44], flash: p => p > 0.12 && p < 0.3 ? 0.6 * (1 - (p - 0.12) / 0.18) : 0,
    update(s, p, t) { s.rival.visible = false; const v = s.stranger.userData; s.stranger.position.set(0, 1.1, -3.4); v.pose.face = 'shock'; handsUp(v, 0.6); v.pose.alpha = 1 - smooth((p - 0.12) / 0.12);
      const u = s.mag.userData; s.mag.position.set(-2.0, 1.1, -3.0); A(u, 1, 2.6, 0.2); u.pose.hold[1] = 'wand'; handsUp(u, 1); u.pose.hold[1] = 'wand'; u.pose.face = 'grin';
      s.smoke.update(clamp01((p - 0.1) * 1.6)); s.bigBell.position.y = 1.1; crowdLook(s, t); s.crowd.forEach((g, i) => { const P = g.userData.pose; P.face = p > 0.25 ? (i % 2 ? 'shock' : 'happy') : 'neutral'; if (p > 0.3 && i % 4 === 0) handsUp(g.userData, 0.8); }); } },
  // 5 His rival spent years searching for the method.
  { at: 11.3, set: 'study', aim: { who: 'rival', d: [3.3, 2.7], yaw: [0.55, 0.35], pitch: [0.04, 0.02], off: [-0.25, 0, 0] },
    update(s, p, t) { const u = s.rival.userData; s.rival.position.set(1.4, 0, -0.1); u.pose.face = p < 0.5 ? 'worried' : 'angry'; u.pose.dir = -0.7; u.pose.hold[1] = 'paper'; A(u, 1, 0.9, 1.0); A(u, 0, 2.6, 1.6 + Math.sin(t * 9) * 0.25);
      const y = 1889 + Math.min(7, Math.floor(p * 8)); if (s.year !== y) { s.year = y; calTex.redraw(y); } } },
  // 6 One night, he broke into the theater
  { at: 14.2, set: 'street', aim: { who: 'rival', d: [6.6, 5.2], yaw: [-0.55, -0.25], pitch: [0.1, 0.06] },
    update(s, p, t) { const u = s.rival.userData; s.rival.position.set(lerp(2.6, 0.7, smooth(p / 0.6)), 0, -2.2); if (p < 0.6) walk(u, t, 0.8, 9); u.pose.dir = p < 0.6 ? Math.sin(t * 5) : 0.3; u.pose.face = p < 0.6 ? 'worried' : 'angry';
      u.pose.hold[1] = 'crowbar'; A(u, 1, p < 0.6 ? 0.4 : 1.2, p < 0.6 ? 0.6 : 0.9 + Math.sin(t * 16) * 0.15); u.pose.lean = -0.05; } },
  // 7 and found a hidden room. Hundreds of glass bells,
  { at: 16.4, set: 'vault', cam: [[0.9, 2.7, 5.0], [0.4, 3.8, 6.2], [0.3, 2.4, -2], [0, 2.1, -12], 46], move: 1.6,
    update(s, p, t) { const u = s.rival.userData; s.rival.position.set(0, 0, -0.6); u.pose.back = true; u.pose.hold[1] = 'lantern'; A(u, 1, 1.0, -0.9); A(u, 0, 0.5, 0.3);
      s.lantern.position.set(0.55, 2.0, -0.4); s.lanternHalo.position.copy(s.lantern.position); } },
  // 9 He recognized them.
  { at: 21.6, set: 'vault', aim: { who: 'rival', d: [3.1, 2.5], yaw: [-0.7, -0.45], pitch: [0.0, 0.03] },
    update(s, p, t) { const u = s.rival.userData; s.rival.position.set(0.4, 0, -3); u.pose.face = 'worried'; u.pose.dir = 0.8; u.pose.hold[0] = 'lantern'; A(u, 0, 1.0, -0.9); u.pose.hold[1] = 'paper'; A(u, 1, 0.8, 1.2); u.pose.brow = 0.5;
      s.lantern.position.set(-0.2, 2.1, -2.6); s.lanternHalo.position.copy(s.lantern.position); } },
  // 11 and then vanished from every photograph, record, and memory.
  { at: 23.3, set: 'study', cam: [[0.45, 2.95, -0.3], [1.25, 2.6, -0.5], [0.15, 1.25, -1.0], [1.25, 1.05, -1.0], 40], move: 1.1,
    update(s, p, t) { s.rival.visible = false;
      PHOTO.fade.forEach((_, i) => PHOTO.fade[i] = smooth(((p - 0.4) * 3.2 - ((i * 7) % 18) / 18 * 0.9) / 0.25)); photoTex.redraw();
      LEDGER.fade.forEach((_, i) => LEDGER.fade[i] = smooth(((p - 0.7) * 5 - i * 0.12) / 0.3)); ledgerTex.redraw(); } },
  // 12 The rival confronted the magician before the final performance.
  { at: 30.0, set: 'theatre', aim: { who: 'rival', d: [7.4, 4.0], yaw: [0.55, 0.2], pitch: [0.05, 0.0], off: [-0.9, 0, 0] }, shake: p => p > 0.6 && p < 0.8 ? 0.03 : 0,
    update(s, p, t) { s.stranger.visible = false; s.bigBell.position.set(0, 6.5, -3.4); s.crowd.forEach(g => { if (g.userData.seat[1] < 2) g.visible = false; });   // front rows would poke into the lens
      const u = s.rival.userData; s.rival.position.set(lerp(-1.2, -3.4, smooth(p / 0.6)), 1.1, -2.6); if (p < 0.6) walk(u, t, 1, 10); u.pose.face = 'angry'; u.pose.dir = -0.8; if (p >= 0.6) { u.pose.mouth = 0.5 + 0.5 * Math.abs(Math.sin(t * 12)); if (p < 0.75) fists(u, t); else pointAt(u, 0, 0.15); }
      const v = s.mag.userData; s.mag.position.set(-5.0, 1.1, -3.0); v.pose.dir = 0.6; v.pose.face = p < 0.5 ? 'neutral' : 'smug'; A(v, 1, 0.6 + Math.sin(t * 3) * 0.05, -2.0); A(v, 0, 0.6, -1.9); } },
  // 14 The magician pointed to the empty seats.
  { at: 35.5, set: 'theatre', aim: { who: 'mag', d: [6.0, 5.0], yaw: [Math.PI - 0.55, Math.PI - 0.3], pitch: [0.1, 0.12] },
    update(s, p, t) { s.stranger.visible = false; s.rival.visible = false; const u = s.mag.userData; s.mag.position.set(0.5, 1.1, -0.9); pointAt(u, 1, -0.4 + Math.sin(t * 2) * 0.03); u.pose.dir = 0.8; u.pose.face = 'smug'; A(u, 0, 0.3, -1.0); crowdLook(s, t); } },
  // 15 "They're still here. You just can't see them."
  { at: 37.9, set: 'theatre', aim: { who: 'mag', d: [5.6, 4.6], yaw: [Math.PI - 0.7, Math.PI - 0.4], pitch: [0.08, 0.1], lx: 0 },
    update(s, p, t, T) { s.stranger.visible = s.rival.visible = false; const u = s.mag.userData; s.mag.position.set(-1.6, 1.1, -0.6); u.pose.face = 'smug'; u.pose.dir = 0.5; pointAt(u, 1, -0.3); A(u, 0, 0.4, -1.4);
      if ((T > 38.06 && T < 38.66) || (T > 39.26 && T < 40.2)) u.pose.mouth = 0.2 + 0.45 * Math.abs(Math.sin(t * 13 + Math.sin(t * 5)));
      crowdLook(s, t); s.ghosts.forEach((g, i) => { g.visible = true; const P = g.userData.pose; P.alpha = 0.3 + 0.15 * Math.sin(t * 3 + i) ** 2; P.face = 'neutral'; P.dir = Math.sin(i) * 0.4; }); } },
  // 16 The rival laughed,
  { at: 40.8, set: 'theatre', aim: { who: 'rival', d: [3.4, 2.6], yaw: [-0.15, 0.1], pitch: [0.05, 0.03], off: [0.15, 0, 0] },
    update(s, p, t) { s.stranger.visible = false; s.bigBell.position.set(0, 6.5, -3.4); const u = s.rival.userData; s.rival.position.set(2.2, 1.1, -1.9); u.pose.face = 'laugh'; A(u, 0, 0.5, -2.0 + Math.sin(t * 14) * 0.1); A(u, 1, 0.5, -2.0 + Math.sin(t * 14 + 1) * 0.1); u.pose.bob = Math.abs(Math.sin(t * 14)) * 0.04; u.pose.lean = Math.sin(t * 7) * 0.05; u.pose.mouth = 0.6 + 0.3 * Math.abs(Math.sin(t * 14));
      s.mag.position.set(5.0, 1.1, -3.2); s.mag.userData.pose.face = 'smug'; s.mag.userData.pose.dir = -0.6; } },
  // 17 until he noticed his own name beneath the newest bell.
  { at: 43.0, set: 'theatre', cam: [[4.1, 3.2, -0.4], [3.6, 2.85, -1.25], [3.4, 2.4, -2.2], [3.4, 2.3, -2.2], 40], move: 1.5,
    update(s, p, t) { s.stranger.visible = false; s.bigBell.position.set(0, 6.5, -3.4); s.mag.visible = false; const u = s.rival.userData; s.rival.position.set(2.3, 1.1, -1.4); u.pose.face = 'shock'; u.pose.dir = 0.8; } },
  // 18 The magician lifted it,
  { at: 45.0, set: 'theatre', aim: { who: 'rival', d: [7.0, 6.0], yaw: [0.2, 0.05], pitch: [0.08, 0.06], off: [1.0, -0.2, 0] },
    update(s, p, t) { s.stranger.visible = false; s.bigBell.position.set(0, 6.5, -3.4); const lift = smooth((p - 0.25) / 0.45);
      const v = s.mag.userData; s.mag.position.set(4.3, 1.1, -2.4); A(v, 0, 1.75 + lift * 0.6, 0.1); A(v, 1, 0.5, -1.8); v.pose.face = 'smug'; v.pose.dir = -0.6; s.smallBell.position.y = 1.16 + lift * 0.62;
      const u = s.rival.userData; s.rival.position.set(2.0, 1.1, -1.9); u.pose.face = 'shock'; u.pose.dir = 0.7; handsUp(u, 0.4); u.pose.alpha = 1 - 0.35 * lift; u.pose.hatOff = 0.35 * Math.sin(Math.PI * clamp01(p / 0.18)); } },
  // 19 the audience applauded,
  { at: 47.4, set: 'theatre', cam: [[-1.4, 3.4, -0.9], [1.2, 3.2, -0.4], [-0.6, 1.3, 7.0], [0.8, 1.2, 7.0], 46],
    update(s, p, t) { s.stranger.visible = s.rival.visible = s.mag.visible = false; s.crowd.forEach((g, i) => clap(g.userData, t, i)); crowdLook(s, t); s.crowd.forEach(g => g.userData.pose.face = 'happy'); } },
  // 20 and the rival finally understood.
  { at: 49.1, set: 'theatre', aim: { who: 'rival', d: [2.7, 3.2], yaw: [0.25, 0.05], pitch: [0.04, 0.02] },
    update(s, p, t) { s.stranger.visible = false; s.bigBell.position.set(0, 6.5, -3.4); s.mag.visible = false; const u = s.rival.userData; s.rival.position.set(1.6, 1.1, -1.9); u.pose.face = 'worried'; u.pose.dir = -0.2; u.pose.dirY = -0.5;
      A(u, 0, 0.7, 1.6); A(u, 1, 0.7, 1.6); u.pose.alpha = lerp(0.65, 0.2, p); } },
  // 21 The magician never made anyone disappear.
  { at: 51.4, set: 'theatre', aim: { who: 'mag', d: [3.6, 2.7], yaw: [-0.3, -0.05], pitch: [0.05, 0.03] },
    update(s, p, t) { s.stranger.visible = s.rival.visible = false; s.bigBell.position.set(0, 6.5, -3.4); const u = s.mag.userData; s.mag.position.set(0.3, 1.1, -1.4); u.pose.face = p < 0.4 ? 'smug' : 'grin'; u.pose.dir = 0.3;
      const tip = Math.sin(Math.PI * clamp01((p - 0.35) / 0.5)); A(u, 1, 2.6 * tip + 0.2, 1.2 * tip); u.pose.hatOff = tip * 0.12; A(u, 0, 0.5, -1.6); } },
  // 22 He made the world forget they had ever existed.
  { at: 53.9, set: 'theatre', cam: [[0.3, 3.0, 4.5], [0.4, 5.2, 14.5], [0, 2.3, -1.8], [0, 2.4, -3], 46], settle: true,
    update(s, p, t) { s.stranger.visible = s.rival.visible = false; s.bigBell.position.set(0, 1.1, -3.4); const u = s.mag.userData; s.mag.position.set(-1.6, 1.1, -1.4); u.pose.face = 'smug'; u.pose.lean = -0.25 * Math.sin(Math.PI * clamp01(p * 1.4)); A(u, 1, 1.4, 0.4); A(u, 0, 0.4, -1.4);
      s.crowd.forEach((g, i) => clap(g.userData, t, i)); s.ghosts.forEach((g, i) => { g.visible = true; g.userData.pose.alpha = 0.22; });
      s.spot.angle = lerp(0.3, 0.14, p); } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;

// One word on screen at a time, exactly when it is spoken (whisper timings of audio/voice.mp3)
const WORDS = [
  ["The", 0.00, 0.18],
  ["magician's", 0.18, 0.74],
  ["greatest", 0.74, 1.12],
  ["trick", 1.12, 1.44],
  ["was", 1.44, 1.72],
  ["simple.", 1.72, 2.10],
  ["Every", 2.78, 2.98],
  ["night,", 2.98, 3.22],
  ["he", 3.58, 3.70],
  ["invited", 3.70, 4.02],
  ["a", 4.02, 4.22],
  ["stranger", 4.22, 4.52],
  ["onstage,", 4.52, 5.28],
  ["placed", 5.74, 5.88],
  ["a", 5.88, 6.04],
  ["glass", 6.04, 6.28],
  ["bell", 6.28, 6.64],
  ["over", 6.64, 6.94],
  ["them,", 6.94, 7.14],
  ["and", 7.46, 7.60],
  ["made", 7.60, 7.80],
  ["them", 7.80, 8.02],
  ["disappear.", 8.02, 8.58],
  ["The", 9.36, 9.62],
  ["bell", 9.62, 9.92],
  ["never", 9.92, 10.34],
  ["moved.", 10.34, 10.70],
  ["His", 11.38, 11.54],
  ["rival", 11.54, 11.84],
  ["spent", 11.84, 12.20],
  ["years", 12.20, 12.68],
  ["searching", 12.68, 13.12],
  ["for", 13.12, 13.32],
  ["the", 13.32, 13.42],
  ["method.", 13.42, 13.70],
  ["One", 14.32, 14.52],
  ["night,", 14.52, 14.74],
  ["he", 15.06, 15.18],
  ["broke", 15.18, 15.44],
  ["into", 15.44, 15.70],
  ["the", 15.70, 15.84],
  ["theater", 15.84, 16.12],
  ["and", 16.12, 16.34],
  ["found", 16.34, 16.58],
  ["a", 16.58, 16.76],
  ["hidden", 16.76, 17.04],
  ["room.", 17.04, 17.34],
  ["Hundreds", 17.96, 18.38],
  ["of", 18.38, 18.60],
  ["glass", 18.60, 18.84],
  ["bells,", 18.84, 19.26],
  ["each", 19.66, 19.86],
  ["holding", 19.86, 20.18],
  ["a", 20.18, 20.40],
  ["handwritten", 20.40, 20.88],
  ["name.", 20.88, 21.26],
  ["He", 21.72, 21.94],
  ["recognized", 21.94, 22.40],
  ["them.", 22.40, 22.76],
  ["They", 23.32, 23.52],
  ["belonged", 23.52, 23.76],
  ["to", 23.76, 24.04],
  ["people", 24.04, 24.30],
  ["who", 24.30, 24.52],
  ["had", 24.52, 24.62],
  ["attended", 24.62, 24.90],
  ["the", 24.90, 25.16],
  ["show,", 25.16, 25.46],
  ["and", 25.46, 26.02],
  ["then", 26.02, 26.14],
  ["vanished", 26.14, 26.60],
  ["from", 26.60, 26.84],
  ["every", 26.84, 27.26],
  ["photograph,", 27.26, 27.80],
  ["record,", 28.26, 28.48],
  ["and", 28.76, 28.86],
  ["memory.", 28.86, 29.28],
  ["The", 30.08, 30.14],
  ["rival", 30.14, 30.40],
  ["confronted", 30.40, 30.98],
  ["the", 30.98, 31.12],
  ["magician", 31.12, 31.38],
  ["before", 31.38, 31.82],
  ["the", 31.82, 32.04],
  ["final", 32.04, 32.34],
  ["performance.", 32.34, 32.80],
  ["Where", 33.34, 33.58],
  ["are", 33.58, 33.84],
  ["they?", 33.84, 34.12],
  ["He", 34.54, 34.64],
  ["demanded.", 34.64, 35.00],
  ["The", 35.64, 35.76],
  ["magician", 35.76, 36.08],
  ["pointed", 36.08, 36.48],
  ["to", 36.48, 36.68],
  ["the", 36.68, 36.82],
  ["empty", 36.82, 37.04],
  ["seats.", 37.04, 37.44],
  ["They're", 38.06, 38.20],
  ["still", 38.20, 38.40],
  ["here.", 38.40, 38.66],
  ["You", 39.26, 39.38],
  ["just", 39.38, 39.56],
  ["can't", 39.56, 39.82],
  ["see", 39.82, 40.02],
  ["them.", 40.02, 40.20],
  ["The", 40.90, 40.96],
  ["rival", 40.96, 41.30],
  ["laughed", 41.30, 41.70],
  ["until", 41.70, 42.44],
  ["he", 42.44, 42.62],
  ["noticed", 42.62, 42.86],
  ["his", 42.86, 43.10],
  ["own", 43.10, 43.44],
  ["name", 43.44, 43.70],
  ["beneath", 43.70, 44.00],
  ["the", 44.00, 44.20],
  ["newest", 44.20, 44.52],
  ["bell.", 44.52, 44.82],
  ["The", 46.16, 46.32],
  ["magician", 46.32, 46.66],
  ["lifted", 46.66, 47.02],
  ["it,", 47.02, 47.26],
  ["the", 47.68, 47.80],
  ["audience", 47.80, 48.20],
  ["applauded,", 48.20, 49.02],
  ["and", 49.24, 49.48],
  ["the", 49.48, 49.60],
  ["rival", 49.60, 49.94],
  ["finally", 49.94, 50.52],
  ["understood.", 50.52, 51.08],
  ["The", 51.48, 51.82],
  ["magician", 51.82, 52.22],
  ["never", 52.22, 52.62],
  ["made", 52.62, 52.86],
  ["anyone", 52.86, 53.38],
  ["disappear.", 53.38, 53.88],
  ["He", 53.88, 54.70],
  ["made", 54.70, 54.86],
  ["the", 54.86, 55.06],
  ["world", 55.06, 55.32],
  ["forget", 55.32, 55.82],
  ["they", 55.82, 56.08],
  ["had", 56.08, 56.20],
  ["ever", 56.20, 56.54],
  ["existed.", 56.54, 57.10],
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
window.seek = seek;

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
        const c = { codec, width: W, height: H, bitrate: Math.round(3.5e6 * SCALE * SCALE), framerate: FPS };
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

