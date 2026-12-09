// "What If Ancient Egypt Never Fell": a 55 s vertical Short in three.js, timed to audio/voice.mp3.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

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
renderer.toneMappingExposure = 0.74;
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
  c.ao._overrideVisibility = function () {
    this.scene.traverse(o => { if ((o.isSprite || o.isPoints || o.isLine || o.isReflector || o.material?.transparent) && o.visible) { o.visible = false; this._visibilityCache.push(o); } });
  };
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
      gl_FragColor = vec4(max(m.rgb + (m.rgb - blur.rgb) * 1.9, 0.), 1.);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), flash);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86);
      c = (c - .5) * 1.12 + .5 - .05;
      vec2 v = (vUv - .5) * vec2(1., .8);
      c *= 1. - .4 * dot(v, v);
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

let CLEAN = false;   // true while building characters: flat fill, not relit by the set
// sets: physically based surfaces with grain; characters: flat fill
function toonMat(color, { map = null, ratio = 0.83 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, map: { value: map }, useMap: { value: map ? 1 : 0 }, ratio: { value: ratio } },
    vertexShader: `varying vec3 vN, vP; varying vec2 vUv;
      void main(){ vN = normalize(normalMatrix * normal); vP = position; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform vec3 color; uniform sampler2D map; uniform float useMap, ratio; varying vec3 vN, vP; varying vec2 vUv;
      void main(){
        vec3 c = color;
        if (useMap > .5) c *= texture2D(map, vUv).rgb;
        vec3 n = normalize(vN);
        float brush = sin(vP.y * 37. + vP.x * 21.) * .05 + sin(vP.x * 63. - vP.y * 11.) * .03;
        float lit = dot(n, normalize(vec3(-.55, .6, .58))) + brush;
        c *= mix(ratio, 1., smoothstep(-.06, -.02, lit));      // shade crescent on the side away from the key
        c *= mix(.85, 1., smoothstep(.12, .3, n.z));            // thin grey edge
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}
const surf = (color, extra = {}) => CLEAN ? toonMat(color, extra) : new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...(extra.side ? {} : { map: GRAIN() }), ...extra });
const BRASS = { metalness: 0.85, roughness: 0.32 };
const INK = '#2a1a12';   // one warm dark brown ink (stickman-characters style rules)

// Inverted hull with a constant on-screen thickness: the hand-drawn outline of the reference style.
const outlineMat = px => new THREE.ShaderMaterial({
  uniforms: { px: { value: px * SCALE }, res: { value: new THREE.Vector2(W, H) } },
  side: THREE.BackSide,
  vertexShader: `uniform float px; uniform vec2 res;
    void main(){
      vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      vec3 n = normalize(normalMatrix * normal);
      vec2 d = (projectionMatrix * vec4(n, 0.)).xy;
      d = length(d) > 1e-5 ? normalize(d) : vec2(0.);
      c.xy += d * px * 2. / res * c.w;
      gl_Position = c;
    }`,
  fragmentShader: 'void main(){ gl_FragColor = vec4(0.023, 0.010, 0.006, 1.); }',
});
const OUT = { thin: outlineMat(3.2), mid: outlineMat(5.5), thick: outlineMat(8) };

function mesh(geo, color, { o = 'mid', parent, p, r, s, mat } = {}) {
  const m = new THREE.Mesh(geo, mat || surf(color));
  geo.boundingBox ?? geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(new THREE.Vector3());
  m.castShadow = Math.max(size.x, size.y, size.z) < 12;   // floors, walls and ceilings only receive
  m.receiveShadow = true;
  if (o && CLEAN) m.add(new THREE.Mesh(geo, OUT[o]));   // ink outlines on characters only; sets are plain 3D
  if (p) m.position.set(...p);
  if (r) m.rotation.set(...r);
  if (s !== undefined) typeof s === 'number' ? m.scale.setScalar(s) : m.scale.set(...s);
  if (parent) parent.add(m);
  return m;
}
const box = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const sphere = (r, ...a) => new THREE.SphereGeometry(r, 32, 20, ...a);
const cyl = (r, h, r2 = r) => new THREE.CylinderGeometry(r2, r, h, 18);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.redraw = (...a) => { draw(c.getContext('2d'), w, h, ...a); tex.needsUpdate = true; };
  tex.redraw();
  return tex;
}

// ---------------------------------------------------------------- faces
const FACE_KINDS = ['lidded', 'neutral', 'smile', 'happy', 'grin', 'shock', 'worried', 'smug', 'blink'];
function drawFace(ctx, w, h, kind) {
  ctx.clearRect(0, 0, w, h);
  ctx.translate(128, 128); ctx.scale(1.25, 1.25); ctx.translate(-128, -128);
  const ink = '#2a1a12';
  ctx.strokeStyle = ctx.fillStyle = ink; ctx.lineCap = ctx.lineJoin = 'round';
  const L = [100, 122], R = [156, 122];
  // tapered stroke: thick in the middle, thin at the ends
  const taper = (x0, y0, cx, cy, x1, y1, wmax) => {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy - wmax / 2, x1, y1); ctx.quadraticCurveTo(cx, cy + wmax / 2, x0, y0); ctx.fill();
  };
  const brows = (lift = 0, tilt = 0, raiseR = 0) => {
    for (const [x, y, sd] of [[...L, -1], [...R, 1]]) {
      const yy = y - 30 - lift - (sd > 0 ? raiseR : 0);
      taper(x - 13, yy + 3 + sd * tilt, x, yy - 4, x + 13, yy + 3 - sd * tilt, 6);
    }
  };
  const dots = (r = 7, ry = 9) => { for (const [x, y] of [L, R]) { ctx.beginPath(); ctx.ellipse(x, y, r, ry, 0, 0, 7); ctx.fill(); } };
  const lids = () => { for (const [x, y] of [L, R]) { ctx.beginPath(); ctx.ellipse(x, y + 2, 7, 7, 0, 0, Math.PI); ctx.fill(); taper(x - 12, y + 1, x, y - 1, x + 12, y + 1, 5); } };
  const closed = () => { ctx.lineWidth = 4.5; for (const [x, y] of [L, R]) { ctx.beginPath(); ctx.arc(x, y + 6, 10, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); } };
  const wide = () => { for (const [x, y] of [L, R]) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.fill(); ctx.lineWidth = 3.5; ctx.stroke(); ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); } };
  const dash = (wd = 22, y = 168) => taper(128 - wd / 2, y, 128, y, 128 + wd / 2, y, 6);
  const beam = () => taper(110, 162, 128, 178, 146, 162, 6);
  const smirk = () => taper(114, 168, 134, 170, 148, 158, 6);
  const teeth = (y = 160, wd = 44, ht = 14) => {
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(128 - wd / 2, y, wd, ht, 6); ctx.fill(); ctx.lineWidth = 3; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(128 - wd / 2 + 2, y + ht / 2); ctx.lineTo(128 + wd / 2 - 2, y + ht / 2);
    for (let x = 128 - wd / 2 + wd / 6; x < 128 + wd / 2 - 1; x += wd / 6) { ctx.moveTo(x, y + 1); ctx.lineTo(x, y + ht - 1); }
    ctx.stroke(); ctx.fillStyle = ink;
  };
  const sweat = () => {
    ctx.save(); ctx.fillStyle = '#7fc4f0'; ctx.strokeStyle = ink; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(196, 70); ctx.quadraticCurveTo(210, 98, 196, 104); ctx.quadraticCurveTo(182, 98, 196, 70); ctx.fill(); ctx.stroke(); ctx.restore();
  };
  if (kind === 'lidded') { brows(-2, -2); lids(); dash(); }                       // annoyed
  if (kind === 'neutral') { brows(); dots(); dash(18); }
  if (kind === 'blink') { brows(-1); for (const [x, y] of [L, R]) taper(x - 11, y + 2, x, y + 3, x + 11, y + 2, 5); dash(); }
  if (kind === 'smile') { brows(1); dots(); beam(); }                             // happy
  if (kind === 'happy') { brows(3); closed(); teeth(160, 40, 12); }                // joy
  if (kind === 'grin') { brows(2, 2); dots(); teeth(); }
  if (kind === 'smug') { brows(-2, 0, 5); lids(); smirk(); }
  if (kind === 'shock') {
    brows(8, -3); wide();
    ctx.beginPath(); ctx.ellipse(128, 172, 12, 15, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#c8434b'; ctx.beginPath(); ctx.ellipse(128, 180, 7, 5, 0, 0, 7); ctx.fill(); sweat();
  }
  if (kind === 'worried') {
    brows(6, -5); wide();
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(110, 170);
    for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(110 + i * 9 - 4.5, 170 + (i % 2 ? -5 : 5), 110 + i * 9, 170);
    ctx.stroke(); sweat();
  }
}
const FACES = Object.fromEntries(FACE_KINDS.map(k => [k, canvasTex(256, 256, (c, w, h) => drawFace(c, w, h, k))]));

// ---------------------------------------------------------------- characters
const SKINS = ['#ffffff', '#fffcf6', '#fff8ee'];   // head is the lightest surface on screen
const SHIRTS = ['#3d7be0', '#e2463f', '#f2b632', '#43b36a', '#8e5bd6', '#f07c2b', '#2bb3b8', '#e65fa1'];
const HAIRS = ['#2a201b', '#4a3226', '#151515', '#7a4b2a', '#b8b8b8'];

const HATS = { top: '#1c1c22', bowler: '#2b2320', cap: '#6b5a48' };
const PEOPLE = [];
const HAIR_TEX = {};
// hair as a glossy cap: base colour with a few lighter comb strokes
const hairTex = c => HAIR_TEX[c] ??= canvasTex(256, 128, (x, w, h) => {
  x.fillStyle = c; x.fillRect(0, 0, w, h);
  x.strokeStyle = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.28).getStyle(); x.lineWidth = 5; x.lineCap = 'round';
  for (const u of [40, 62, 84, 108]) { x.beginPath(); x.moveTo(u, 20); x.quadraticCurveTo(u + 14, 55, u + 4, 85); x.stroke(); }
  x.fillStyle = new THREE.Color(c).multiplyScalar(0.6).getStyle(); x.fillRect(0, h - 14, w, 14);   // darker fringe edge
});
function person({ shirt = pick(SHIRTS), skin = pick(SKINS), hair = pick(HAIRS), coat = false, tie = null, hat = null, stache = false, collar = false, beard = false, hold = null } = {}) {
  CLEAN = true;
  const g = new THREE.Group();
  const skinHi = new THREE.Color(skin).multiplyScalar(1.3);
  const inkMat = new THREE.MeshBasicMaterial({ color: INK });
  // thin legs close together, each ending in a short L-shaped foot stroke
  // ~3.4 heads tall (style rules: 3.5-4); a body group so sit() can drop the hips onto a seat
  const LEG = 1.25, body = new THREE.Group(); body.scale.setScalar(0.92); g.add(body);
  const up = new THREE.Group(); up.position.y = LEG - 0.9; body.add(up);
  const legs = [-1, 1].map(s => {
    const piv = new THREE.Group(); piv.position.set(s * 0.075, LEG, 0); body.add(piv);
    mesh(cyl(0.027, LEG), null, { o: null, parent: piv, p: [0, -LEG / 2, 0], mat: inkMat });
    mesh(cyl(0.027, 0.17), null, { o: null, parent: piv, p: [s * 0.01, -LEG + 0.015, 0.07], r: [Math.PI / 2, 0, 0], mat: inkMat });
    mesh(sphere(0.027), null, { o: null, parent: piv, p: [0, -LEG, 0], mat: inkMat });
    return piv;
  });
  // straight pill torso, ~0.6x head width, about as tall as the head
  const pill = new THREE.LatheGeometry([[0, 0], [0.14, 0.008], [0.225, 0.055], [0.262, 0.15], [0.27, 0.3], [0.27, 0.5], [0.255, 0.65], [0.19, 0.76], [0.1, 0.8], [0, 0.81]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
  pill.translate(0, -0.4, 0);
  const torso = mesh(pill, coat ? '#f4f6f8' : shirt, { o: 'thick', parent: up, p: [0, 1.22, 0] });
  for (const y of [0.0, 0.14]) mesh(sphere(0.02), '#f4f6f8', { o: 'thin', parent: torso, p: [0, y, 0.268] });
  for (const sd of [-1, 1]) mesh(new THREE.ConeGeometry(0.06, 0.11, 3), coat ? shirt : new THREE.Color(shirt).multiplyScalar(0.9), { o: 'thin', parent: torso, p: [sd * 0.06, 0.3, 0.205], r: [0.35, 0, sd * 2.6] });   // polo collar points
  if (tie) mesh(box(0.07, 0.34, 0.03, 0.015), tie, { o: 'thin', parent: torso, p: [0, 0.08, 0.27] });
  if (coat) mesh(box(0.13, 0.3, 0.03, 0.015), shirt, { o: 'thin', parent: torso, p: [0, 0.14, 0.26] });
  // thin ink arms from the torso's top corners, elbow, small ink ball hands
  const arms = [-1, 1].map(s => {
    const piv = new THREE.Group(); piv.position.set(s * 0.255, 1.5, 0); up.add(piv);
    mesh(cyl(0.026, 0.36), null, { o: null, parent: piv, p: [0, -0.18, 0], mat: inkMat });
    const el = new THREE.Group(); el.position.set(0, -0.36, 0); piv.add(el); piv.elbow = el;
    mesh(sphere(0.026), null, { o: null, parent: el, mat: inkMat });
    mesh(cyl(0.026, 0.32), null, { o: null, parent: el, p: [0, -0.16, 0], mat: inkMat });
    piv.hand = mesh(sphere(0.052), null, { o: null, parent: el, p: [0, -0.33, 0], mat: inkMat });
    return piv;
  });
  const head = new THREE.Group(); head.position.set(0, 1.97, 0); head.scale.set(1.1, 1, 1); up.add(head);
  const hatG = new THREE.Group(); head.add(hatG);
  mesh(sphere(0.42), null, { o: 'thick', parent: head, mat: toonMat(skinHi, { ratio: 0.72 }) });
  const faceMat = new THREE.MeshBasicMaterial({ map: FACES.lidded, transparent: true, depthWrite: false });
  const face = new THREE.Mesh(sphere(0.424, Math.PI / 2 - 0.8, 1.6, Math.PI / 2 - 0.75, 1.5), faceMat);
  head.add(face);
  // painted hair cap: high fringe, side locks to eye level, covers the back of the head
  if (hair !== 'bald') mesh(sphere(0.44, 0, Math.PI * 2, 0, 1.75), null, { o: 'mid', parent: head, p: [0, 0.01, -0.02], r: [-0.72, 0, 0], mat: toonMat('#ffffff', { map: hairTex(hair), ratio: 0.8 }) });
  if (hat === 'top') { mesh(cyl(0.27, 0.5, 0.29), HATS.top, { parent: head, p: [0, 0.56, -0.03] }); mesh(cyl(0.46, 0.04), HATS.top, { parent: head, p: [0, 0.32, -0.03] }); }
  if (hat === 'bowler') { mesh(sphere(0.33, 0, Math.PI * 2, 0, Math.PI / 2), HATS.bowler, { parent: head, p: [0, 0.3, -0.03] }); mesh(cyl(0.46, 0.04), HATS.bowler, { parent: head, p: [0, 0.31, -0.03] }); }
  if (hat === 'cap') { mesh(sphere(0.45, 0, Math.PI * 2, 0, 1.0), HATS.cap, { parent: head, p: [0, 0.02, -0.02], s: [1, 0.85, 1] }); mesh(box(0.42, 0.04, 0.22, 0.02), HATS.cap, { parent: head, p: [0, 0.3, 0.36], r: [0.25, 0, 0] }); }
  if (hat === 'nemes' || hat === 'pharaoh') {   // striped royal headcloth with lappets
    const nm = toonMat('#ffffff', { map: nemesTex() });
    mesh(sphere(0.46, 0, Math.PI * 2, 0, 1.55), null, { o: 'mid', parent: head, p: [0, 0.02, -0.02], r: [-0.45, 0, 0], mat: nm });
    for (const sd of [-1, 1]) mesh(box(0.17, 0.55, 0.12, 0.05), null, { o: 'thin', parent: head, p: [sd * 0.4, -0.3, 0.02], mat: nm });
    mesh(cyl(0.465, 0.07), GOLD, { o: 'thin', parent: head, p: [0, 0.2, 0], r: [-0.45, 0, 0] });
    if (hat === 'pharaoh') { glint(head, [0.06, 0.55, 0.42], 0.3); mesh(new THREE.ConeGeometry(0.06, 0.2, 8), GOLD, { o: 'thin', parent: head, p: [0, 0.4, 0.37], r: [0.4, 0, 0] }); mesh(cyl(0.3, 0.12, 0.2), '#c0392b', { o: 'thin', parent: head, p: [0, 0.47, -0.05], r: [-0.2, 0, 0] }); }
  }
  if (hat === 'roman') {   // legionary helmet with a red crest and cheek guards
    mesh(sphere(0.47, 0, Math.PI * 2, 0, 1.25), '#b9bec6', { parent: hatG, p: [0, 0.02, -0.02], r: [-0.15, 0, 0] });
    mesh(box(0.1, 0.24, 0.75, 0.05), '#c0392b', { o: 'thin', parent: hatG, p: [0, 0.55, -0.04] });
    for (const sd of [-1, 1]) mesh(box(0.06, 0.3, 0.22, 0.03), '#a8adb5', { o: 'thin', parent: hatG, p: [sd * 0.43, -0.12, 0.12] });
  }
  if (collar) mesh(cyl(0.32, 0.08, 0.27), GOLD, { o: 'thin', parent: torso, p: [0, 0.34, 0] });
  if (beard) mesh(cyl(0.04, 0.2, 0.055), GOLD, { o: 'thin', parent: head, p: [0, -0.47, 0.3], r: [0.35, 0, 0] });
  // held props ride on the forearm, so they follow every pose
  const hand = k => ({ parent: arms[k].elbow, p: [0, -0.33, 0.04] });
  const before = arms.map(a => a.elbow.children.length);
  if (hold === 'spear') { mesh(cyl(0.022, 2.8), '#6b4a2b', { o: 'thin', ...hand(1) }); mesh(new THREE.ConeGeometry(0.06, 0.22, 8), '#c8ccd2', { o: 'thin', parent: arms[1].elbow, p: [0, 1.1, 0.04] }); }
  if (hold === 'shield') { mesh(box(0.55, 0.8, 0.08, 0.04), '#a8262b', { o: 'mid', parent: arms[0].elbow, p: [-0.05, -0.3, 0.16] }); mesh(sphere(0.08), GOLD, { o: 'thin', parent: arms[0].elbow, p: [-0.05, -0.3, 0.22] }); }
  if (hold === 'scroll') mesh(cyl(0.05, 0.42), '#f1e6cc', { o: 'thin', ...hand(0), r: [0, 0, Math.PI / 2] });
  if (hold === 'stick') mesh(cyl(0.015, 0.9), '#6b4a2b', { o: 'thin', parent: arms[1].elbow, p: [0, -0.6, 0.06] });
  if (hold === 'wrench') mesh(box(0.08, 0.42, 0.04, 0.02), '#9aa3ad', { o: 'thin', parent: arms[1].elbow, p: [0, -0.48, 0.05] });
  if (hold === 'hammer') { mesh(cyl(0.025, 0.5), '#6b4a2b', { o: 'thin', parent: arms[1].elbow, p: [0, -0.5, 0.05] }); mesh(box(0.28, 0.13, 0.13, 0.03), '#8a8f98', { o: 'thin', parent: arms[1].elbow, p: [0, -0.74, 0.05] }); }
  if (hold === 'bag') mesh(sphere(0.16), '#b88a3a', { o: 'thin', ...hand(1) });
  if (hold === 'camera') mesh(box(0.22, 0.15, 0.12, 0.03), '#2a2a30', { o: 'thin', ...hand(1) });
  // hand props are drawn about one head tall, whatever their real size (references: median 0.94 head)
  if (['hammer', 'wrench', 'scroll', 'bag', 'camera'].includes(hold)) arms.forEach((a, k) => a.elbow.children.slice(before[k]).forEach(c => {
    c.position.set(c.position.x * 1.9, -0.33 + (c.position.y + 0.33) * 1.9, c.position.z * 1.9); c.scale.multiplyScalar(1.9);
  }));
  if (stache) for (const sx of [-1, 1]) mesh(sphere(0.06), '#4a2e1c', { o: 'thin', parent: head, p: [sx * 0.055, -0.07, 0.405], s: [1.1, 0.42, 0.45], r: [0, 0, sx * 0.3] });
  g.userData = {
    arms, legs, head, torso, body, up, hatG, cur: 'lidded',
    face(kind) { faceMat.map = FACES[kind]; this.cur = kind; },
    blink() { faceMat.map = FACES.blink; },
    rest() {
      // rest pose: arms hang beside the body, slightly out, elbows soft
      arms.forEach((a, i) => { a.rotation.set(0, 0, (i ? 1 : -1) * 0.26); a.hip = false; a.bend = null; });
      body.position.y = 0; body.rotation.set(0, 0, 0); up.rotation.set(0, 0, 0); hatG.position.set(0, 0, 0); hatG.rotation.set(0, 0, 0);
      legs.forEach(l => l.rotation.set(0, 0, 0));
      head.rotation.set(0, 0, 0); head.position.x = 0;
      faceMat.map = FACES.lidded; g.userData.cur = 'lidded';
    },
    sit() { legs.forEach(l => l.rotation.x = -Math.PI / 2); body.position.y = 0.02 - LEG * 0.92; },   // hips on the person's origin: put it on the seat
  };
  g.userData.rest();
  g.userData.phase = PEOPLE.length * 1.7;
  PEOPLE.push(g);
  CLEAN = false;
  return g;
}

function gradientDome(top, bottom) {
  return new THREE.Mesh(new THREE.SphereGeometry(200, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top, bottom; varying vec3 vP; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(-0.2, 0.6, vP.y)), 1.); }',
  }));
}

let env;
const ENV = () => env ??= new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

// A practical light: warm point light, glowing bulb and a soft halo around it.
function lamp(parent, p, color = '#ffc070', power = 6, dist = 8) {
  const g = new THREE.Group(); g.position.set(...p); parent.add(g);
  const l = new THREE.PointLight(color, power, dist, 1.6); g.add(l);
  mesh(sphere(0.11), null, { o: 'thin', parent: g, mat: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4d6').multiplyScalar(5) }) });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(1.1); g.add(glow);
  return g;
}
let haloTex, starTex;
// Flat four-point star glint on gold and glass (references: white, thin rays, flickers in size, never rotates)
const GLINTS = [];
function glint(parent, p, size = 0.5) {
  starTex ??= canvasTex(128, 128, (c, w, h) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 18); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(64, 2); c.lineTo(69, 59); c.lineTo(126, 64); c.lineTo(69, 69); c.lineTo(64, 126); c.lineTo(59, 69); c.lineTo(2, 64); c.lineTo(59, 59); c.fill();
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, depthWrite: false, fog: false }));
  sp.position.set(...p); sp.userData = { size, phase: GLINTS.length * 2.3 }; parent.add(sp); GLINTS.push(sp);
  return sp;
}
// Soft unoutlined dust puffs (tan, semi-transparent): marching feet, falling stone
function puffs(scene, n, color = '#d9c39a') {
  return Array.from({ length: n }, () => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color, transparent: true, depthWrite: false, opacity: 0 })); scene.add(sp); return sp; });
}
const HALO = () => haloTex ??= canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.25, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
});

function lights(scene, warm = '#fff3e0', k = 1) {
  const h = new THREE.HemisphereLight('#dfe8ff', '#4a3a30', 0.55 * k);
  const d = new THREE.DirectionalLight(warm, 2.4 * k); d.position.set(4, 8, 6);
  d.castShadow = true; d.shadow.mapSize.set(1536, 1536); d.shadow.radius = 6;
  d.shadow.bias = -0.0004; d.shadow.normalBias = 0.03;
  Object.assign(d.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.5, far: 40 });
  scene.add(h, d);
  scene.environment = ENV(); scene.environmentIntensity = 0.35 * k;
  return { h, d, base: [h.color.clone(), h.intensity, d.color.clone(), d.intensity] };
}
const restore = L => { L.h.color.copy(L.base[0]); L.h.intensity = L.base[1]; L.d.color.copy(L.base[2]); L.d.intensity = L.base[3]; };

// Hand-painted grain: speckles and short strokes, so set surfaces are never empty.
let grain;
function GRAIN() {
  return grain ??= (() => {
    seed = 99;
    const t = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const v = Math.round(lerp(205, 245, rnd()));
        c.fillStyle = c.strokeStyle = `rgb(${v},${v},${v})`;
        const x = rnd() * w, y = rnd() * h;
        if (i % 3) { c.fillRect(x, y, 2 + rnd() * 3, 2 + rnd() * 3); }
        else { c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 6 + rnd() * 10, y + rnd() * 4 - 2); c.stroke(); }
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
    return t;
  })();
}
const patternTex = (rx, ry, draw, size = 128) => { const t = canvasTex(size, size, draw); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t; };
const FABRIC = () => patternTex(4, 4, (c, w, h) => {
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#b8c4dc'; c.lineWidth = 3;
  for (let i = -w; i < w * 2; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.moveTo(i + h, 0); c.lineTo(i, h); c.stroke(); }
});

// Flat surfaces get panel seams and rivets, so they are not empty.
// Wood: streaky grain with knots.
const woodTex = (base, dark, rx = 1, ry = 1) => patternTex(rx, ry, (c, w, h) => {
  seed = 77; c.fillStyle = base; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const y = rnd() * h, a = lerp(0.12, 0.5, rnd());
    c.strokeStyle = dark; c.globalAlpha = a; c.lineWidth = lerp(0.8, 3, rnd());
    c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x / lerp(20, 60, rnd()) + i) * 3); c.stroke();
  }
  c.globalAlpha = 0.5; c.fillStyle = dark;
  for (let i = 0; i < 3; i++) { c.beginPath(); c.ellipse(rnd() * w, rnd() * h, 10, 4, 0, 0, 7); c.fill(); }
  c.globalAlpha = 1;
}, 256);
// Marble tiles: checker with soft veins.
const marbleTex = (a, b, rx, ry) => patternTex(rx, ry, (c, w, h) => {
  seed = 13;
  for (const [x, y, col] of [[0, 0, b], [w / 2, 0, a], [0, h / 2, a], [w / 2, h / 2, b]]) {
    c.fillStyle = col; c.fillRect(x, y, w / 2, h / 2);
    c.strokeStyle = col === a ? 'rgba(120,110,100,.35)' : 'rgba(255,255,255,.18)'; c.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { c.beginPath(); let px = x + rnd() * w / 2, py = y; c.moveTo(px, py); while (py < y + h / 2) { px += lerp(-10, 10, rnd()); py += 10; c.lineTo(px, py); } c.stroke(); }
  }
  c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h); c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
}, 256);

function plant(parent, p, s = 1) {
  const g = new THREE.Group(); g.position.set(...p); g.scale.setScalar(s); parent.add(g);
  mesh(cyl(0.32, 0.7, 0.42), '#8a4a2c', { parent: g, p: [0, 0.35, 0] });
  for (const [x, y, z, r] of [[0, 1.1, 0, 0.42], [0.25, 1.45, 0.1, 0.32], [-0.22, 1.4, -0.1, 0.34], [0.05, 1.75, 0, 0.28], [-0.1, 0.95, 0.25, 0.3]])
    mesh(sphere(r), '#3f8a4a', { parent: g, p: [x, y, z] });
  return g;
}

const panelTex = (base, line, rx = 1, ry = 1) => {
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    c.strokeStyle = line; c.lineWidth = 4; c.strokeRect(2, 2, w - 4, h - 4);
    c.fillStyle = line;
    for (let i = 16; i < w; i += 32) for (const y of [12, h - 12]) { c.beginPath(); c.arc(i, y, 3.5, 0, 7); c.fill(); }
    c.globalAlpha = 0.25; c.lineWidth = 2;
    for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(30 + i * 37, 60 + (i * 53) % 120); c.lineTo(60 + i * 37, 70 + (i * 53) % 120); c.stroke(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  return t;
};

function label(parent, text, w, h, p, r = [0, 0, 0], bg = '#f3c63c', fg = '#1b1b22') {
  const tex = canvasTex(512, Math.round(512 * h / w), (c, cw, ch) => {
    c.fillStyle = bg; c.fillRect(0, 0, cw, ch); c.strokeStyle = fg; c.lineWidth = 10; c.strokeRect(5, 5, cw - 10, ch - 10);
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    const rows = text.split('\n'); const fs = Math.min(ch / (rows.length + 0.6), cw / Math.max(...rows.map(t => t.length)) * 1.7);
    c.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
    rows.forEach((t, i) => c.fillText(t, cw / 2, ch / 2 + (i - (rows.length - 1) / 2) * fs * 1.05));
  });
  return mesh(new THREE.PlaneGeometry(w, h), null, { o: null, parent, p, r, mat: new THREE.MeshBasicMaterial({ map: tex }) });
}




// ---------------------------------------------------------------- props
const SAND = '#d9b77a', STONE = '#cfa86a', GOLD = '#e2b13c', LAPIS = '#2f4fa8';
// sandstone blocks with a few carved glyph rows
const stoneTex = (rx, ry, glyphs = false) => patternTex(rx, ry, (c, w, h) => {
  seed = 5; c.fillStyle = '#e3c38c'; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(120,80,40,.55)'; c.lineWidth = 2;
  for (let y = 0; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); for (let x = (y / 32 % 2) * 32; x < w; x += 64) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 32); c.stroke(); } }
  c.fillStyle = 'rgba(150,100,50,.25)'; for (let i = 0; i < 60; i++) c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 4, 2 + rnd() * 3);
  if (glyphs) {
    c.strokeStyle = 'rgba(70,45,25,.8)'; c.lineWidth = 3;
    for (let y = 40; y < h - 20; y += 56) for (let x = 22; x < w - 16; x += 36) {
      const k = Math.floor(rnd() * 5); c.beginPath();
      if (k === 0) { c.ellipse(x, y, 10, 6, 0, 0, 7); c.moveTo(x - 3, y); c.arc(x, y, 3, 0, 7); }            // eye
      if (k === 1) { c.moveTo(x - 10, y + 10); c.lineTo(x, y - 12); c.lineTo(x + 10, y + 10); }            // pyramid
      if (k === 2) { c.moveTo(x - 8, y + 10); c.quadraticCurveTo(x - 10, y - 12, x + 4, y - 8); c.lineTo(x + 10, y - 2); c.moveTo(x - 2, y + 10); c.lineTo(x - 2, y + 2); }   // bird
      if (k === 3) { c.arc(x, y - 6, 6, 0, 7); c.moveTo(x, y); c.lineTo(x, y + 12); c.moveTo(x - 7, y + 3); c.lineTo(x + 7, y + 3); }   // ankh
      if (k === 4) { for (let i = -1; i <= 1; i++) { c.moveTo(x + i * 7, y - 10); c.lineTo(x + i * 7, y + 10); } }   // reeds
      c.stroke();
    }
  }
}, 256);
const sandTex = rep => patternTex(rep, rep, (c, w, h) => {
  seed = 9; c.fillStyle = '#e2c189'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { c.fillStyle = rnd() < 0.5 ? 'rgba(160,110,60,.3)' : 'rgba(255,240,200,.35)'; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
  c.strokeStyle = 'rgba(170,120,70,.35)'; c.lineWidth = 2;
  for (let i = 0; i < 8; i++) { const y = rnd() * h; c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x / 20 + i) * 4); c.stroke(); }
}, 256);
const nemesTex = () => NEMES ??= patternTex(1, 1, (c, w, h) => { for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? GOLD : LAPIS; c.fillRect(i * w / 16, 0, w / 16, h); } c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(0, 0, w, h * 0.1); }, 128);
let NEMES;

function sky(scene, top = '#2f7fd6', bottom = '#bfe4ff') {
  scene.add(gradientDome(top, bottom));
  seed = 3;
  for (let i = 0; i < 14; i++) {   // white cumulus
    const g = new THREE.Group(), a = rnd() * Math.PI * 2, d = 70 + rnd() * 40;
    g.position.set(Math.cos(a) * d, 22 + rnd() * 22, Math.sin(a) * d); scene.add(g);
    for (let k = 0; k < 5; k++) mesh(sphere(4 + rnd() * 4), null, { o: null, parent: g, p: [k * 5 - 10, rnd() * 3, rnd() * 4], s: [1, 0.6, 1], mat: new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }) });
  }
}
function ground(scene, tex, size = 300, color = '#ffffff') { return mesh(box(size, 0.2, size, 0.02), null, { o: null, parent: scene, p: [0, -0.1, 0], mat: surf(color, { map: tex, roughness: 0.95 }) }); }
function pyramid(parent, p, r, h) {
  const g = new THREE.ConeGeometry(r, h, 4, 1); g.rotateY(Math.PI / 4);
  const m = mesh(g, null, { o: null, parent, p: [p[0], p[1] + h / 2, p[2]], mat: surf('#ffffff', { map: stoneTex(r / 2, h / 3), roughness: 0.9 }) });
  return m;
}
function palm(parent, p, s = 1) {
  const g = new THREE.Group(); g.position.set(...p); g.scale.setScalar(s); parent.add(g);
  for (let i = 0; i < 6; i++) mesh(cyl(0.16 - i * 0.012, 0.6, 0.17 - i * 0.012), '#8a6238', { parent: g, p: [Math.sin(i * 0.4) * 0.1 * i, 0.3 + i * 0.55, 0], r: [0, 0, -0.04 * i] });
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; const f = mesh(box(1.8, 0.05, 0.4, 0.02), '#4f9a3f', { parent: g, p: [Math.cos(a) * 0.8 + 0.3, 3.35, Math.sin(a) * 0.8], r: [0, -a, -0.45] }); f.scale.y = 1; }
  return g;
}
function obelisk(parent, p, h = 6) {
  mesh(cyl(0.5, h, 0.75), null, { o: null, parent, p: [p[0], p[1] + h / 2, p[2]], mat: surf('#ffffff', { map: stoneTex(1, 4, true) }) }).geometry.rotateY(Math.PI / 4);
  mesh(new THREE.ConeGeometry(0.55, 0.8, 4), null, { o: null, parent, p: [p[0], p[1] + h + 0.4, p[2]], r: [0, Math.PI / 4, 0], mat: surf(GOLD, BRASS) });
}
function statue(parent, p, ry = 0, s = 1) {   // seated colossus
  const g = new THREE.Group(); g.position.set(...p); g.rotation.y = ry; g.scale.setScalar(s); parent.add(g);
  const st = surf('#ffffff', { map: stoneTex(1, 1) });
  mesh(box(2.2, 1.4, 2.4, 0.1), null, { parent: g, p: [0, 0.7, 0], mat: st });
  mesh(box(1.6, 2.4, 1.2, 0.3), null, { parent: g, p: [0, 2.6, -0.4], mat: st });
  mesh(box(1.5, 0.4, 1.6, 0.1), null, { parent: g, p: [0, 1.6, 0.4], mat: st });
  mesh(sphere(0.75), null, { parent: g, p: [0, 4.3, -0.3], mat: st });
  mesh(sphere(0.82, 0, Math.PI * 2, 0, 1.5), null, { parent: g, p: [0, 4.32, -0.35], r: [-0.35, 0, 0], mat: surf('#ffffff', { map: nemesTex() }) });
  for (const sd of [-1, 1]) mesh(box(0.35, 1.2, 0.25, 0.08), null, { parent: g, p: [sd * 0.7, 3.6, -0.15], mat: surf('#ffffff', { map: nemesTex() }) });
  return g;
}
// hanging cloth banner on a wall: stripes and a gold rod
function banner(parent, p, h = 3, a = '#a8262b', b = GOLD) {
  const t = canvasTex(64, 256, (c, w, hh) => { c.fillStyle = a; c.fillRect(0, 0, w, hh); c.fillStyle = b; c.fillRect(0, 20, w, 10); c.fillRect(0, hh - 46, w, 10); c.fillRect(w / 2 - 4, 40, 8, hh - 96);
    c.beginPath(); c.moveTo(0, hh); c.lineTo(w / 2, hh - 24); c.lineTo(w, hh); c.fillStyle = '#00000000'; c.globalCompositeOperation = 'destination-out'; c.fill(); });
  mesh(cyl(0.04, 1.3), GOLD, { parent, p: [p[0], p[1] + h / 2 + 0.05, p[2]], r: [0, 0, Math.PI / 2] });
  return mesh(new THREE.PlaneGeometry(1.1, h), null, { o: null, parent, p, mat: new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.5, roughness: 0.9 }) });
}
// wooden shelf of scrolls and jars against a wall
function shelf(parent, p, ry = 0) {
  const g = new THREE.Group(); g.position.set(...p); g.rotation.y = ry; parent.add(g);
  for (const y of [0.05, 1.0, 1.95]) mesh(box(2.2, 0.08, 0.6, 0.02), '#6b4426', { parent: g, p: [0, y, 0] });
  for (const x of [-1.05, 1.05]) mesh(box(0.08, 2.9, 0.6, 0.02), '#5c3a24', { parent: g, p: [x, 1.45, 0] });
  seed = 51;
  for (const y of [0.1, 1.05]) for (let i = 0; i < 6; i++) rnd() < 0.6 ? mesh(cyl(0.08, 0.5), '#f1e6cc', { parent: g, p: [-0.8 + i * 0.32, y + 0.08, 0.05], r: [0, 0, Math.PI / 2 + (rnd() - 0.5) * 0.3] }) : mesh(cyl(0.11, 0.32, 0.08), ['#c2662a', LAPIS, '#3f8a6a'][i % 3], { parent: g, p: [-0.8 + i * 0.32, y + 0.2, 0.05] });
  return g;
}
function water(scene, size, color = '#2a7fb8', y = 0) {
  const t = patternTex(size / 6, size / 6, (c, w, h) => { c.fillStyle = color; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 3; seed = 21; for (let i = 0; i < 40; i++) { const x = rnd() * w, y = rnd() * h; c.lineWidth = 1 + rnd() * 3; c.strokeStyle = rnd() < 0.7 ? 'rgba(255,255,255,.4)' : 'rgba(10,40,80,.35)'; c.beginPath(); c.arc(x, y, 5 + rnd() * 9, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); } }, 128);
  const m = mesh(new THREE.PlaneGeometry(size, size), null, { o: null, parent: scene, p: [0, y, 0], r: [-Math.PI / 2, 0, 0], mat: new THREE.MeshStandardMaterial({ map: t, roughness: 0.15, metalness: 0.2 }) });
  m.tex = t; return m;
}
function boat(parent, p, s = 1, sailTex = null) {
  const g = new THREE.Group(); g.position.set(...p); g.scale.setScalar(s); parent.add(g);
  const hull = new THREE.LatheGeometry([[0, -2.4], [0.5, -2.0], [0.75, -1], [0.8, 0], [0.75, 1], [0.5, 2.0], [0, 2.5]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
  hull.rotateX(Math.PI / 2); hull.scale(1, 0.6, 1);
  mesh(hull, null, { parent: g, p: [0, 0.2, 0], mat: surf('#ffffff', { map: woodTex('#9a6334', '#5e3a1c', 2, 1) }) });
  mesh(box(1.2, 0.06, 4.0, 0.02), '#b07a44', { o: null, parent: g, p: [0, 0.5, 0] });
  for (const sd of [-1, 1]) mesh(cyl(0.12, 0.8, 0.05), '#c8873a', { parent: g, p: [0, 0.75, sd * 2.45], r: [sd * -0.6, 0, 0] });
  mesh(cyl(0.06, 4), '#6b4a2b', { parent: g, p: [0, 2.3, 0] });
  const sail = mesh(new THREE.PlaneGeometry(2.6, 2.6), null, { o: null, parent: g, p: [0, 2.8, 0.05], r: [0, Math.PI / 2, 0], mat: new THREE.MeshStandardMaterial({ color: '#f4ead2', map: sailTex, side: THREE.DoubleSide, roughness: 0.8 }) });
  return { g, sail };
}
const EYE_SAIL = () => canvasTex(256, 256, (c, w, h) => {
  c.fillStyle = '#f4ead2'; c.fillRect(0, 0, w, h); c.fillStyle = '#c0392b'; c.fillRect(0, 0, w, 26); c.fillRect(0, h - 26, w, 26);
  c.strokeStyle = '#1e3a8a'; c.fillStyle = '#1e3a8a'; c.lineWidth = 10; c.lineCap = 'round';
  c.beginPath(); c.ellipse(128, 120, 70, 34, 0, 0, 7); c.stroke(); c.beginPath(); c.arc(128, 120, 22, 0, 7); c.fill();
  c.beginPath(); c.moveTo(60, 92); c.quadraticCurveTo(128, 60, 200, 88); c.stroke();
  c.beginPath(); c.moveTo(120, 154); c.lineTo(110, 200); c.quadraticCurveTo(100, 220, 80, 210); c.moveTo(150, 154); c.lineTo(190, 210); c.stroke();
});
function gear(parent, p, r, teeth, color = '#b88a3a') {
  const g = new THREE.Group(); g.position.set(...p); parent.add(g);
  const m = surf(color, BRASS);
  mesh(cyl(r, 0.25), null, { parent: g, r: [Math.PI / 2, 0, 0], mat: m });
  mesh(cyl(r * 0.25, 0.32), '#3a2a1a', { parent: g, r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < teeth; i++) { const a = i / teeth * Math.PI * 2; mesh(box(0.22, 0.26, 0.24, 0.03), null, { parent: g, p: [Math.cos(a) * (r + 0.08), Math.sin(a) * (r + 0.08), 0], r: [0, 0, a], mat: m }); }
  return g;
}
const soldier = (kind, o = {}) => person(kind === 'roman'
  ? { shirt: '#b3262b', hat: 'roman', hold: 'shield', ...o }
  : { shirt: '#f2efe8', hat: 'nemes', collar: true, hold: 'spear', ...o });

// ---------------------------------------------------------------- sets
const SETS = {};

// Gates of Thebes: twin pylon towers, colossi, banners, two armies
SETS.gates = (() => {
  const scene = new THREE.Scene();
  sky(scene); scene.fog = new THREE.Fog('#d8e6f2', 40, 160);
  const L = lights(scene, '#fff7ea', 1.15);
  ground(scene, sandTex(60));
  const st = surf('#ffffff', { map: stoneTex(3, 3, true), roughness: 0.9 });
  for (const sd of [-1, 1]) {
    const py = new THREE.CylinderGeometry(2.6, 3.6, 11, 4, 1); py.rotateY(Math.PI / 4); py.scale(1.4, 1, 0.6);
    mesh(py, null, { o: null, parent: scene, p: [sd * 5.2, 5.5, -6], mat: st });
    mesh(box(5.6, 0.5, 2.6, 0.05), LAPIS, { o: null, parent: scene, p: [sd * 5.2, 10.6, -6] });
    mesh(cyl(0.12, 14), '#6b4a2b', { parent: scene, p: [sd * 7.6, 7, -4.2] });
    mesh(box(0.05, 3, 1.4, 0.01), sd > 0 ? '#c0392b' : LAPIS, { parent: scene, p: [sd * 7.6, 12, -3.5] });
    statue(scene, [sd * 3.0, 0, -3.6], 0, 0.95);
  }
  mesh(box(4.6, 9, 1.6, 0.05), null, { o: null, parent: scene, p: [0, 7.5, -6.1], mat: st });
  mesh(box(4.6, 1, 1.9, 0.05), GOLD, { o: null, parent: scene, p: [0, 7.2, -5.6], mat: surf(GOLD, BRASS) });
  mesh(box(3.2, 6.8, 0.3, 0.05), '#7a4b2a', { o: null, parent: scene, p: [0, 3.4, -5.4] });
  mesh(sphere(0.6), null, { o: null, parent: scene, p: [0, 9.3, -5.2], s: [1.6, 1, 0.3], mat: surf(GOLD, BRASS) });   // winged sun disc
  label(scene, 'THEBES\nEST. 3200 BC\n(STILL OPEN)', 2.4, 1.2, [-4.8, 3.2, -4.4], [0, 0.25, 0], '#f1e2bd');
  for (const x of [-12, -9, 9, 12, 15]) palm(scene, [x, 0, -8 + (x % 3)], 1.2);
  pyramid(scene, [-30, 0, -60], 14, 18); pyramid(scene, [20, 0, -70], 18, 22);
  seed = 61;
  const guards = [-5.8, -4.4, 4.4, 5.8].map((x, i) => { const g = soldier('egypt', { stache: i === 2 }); g.position.set(x, 10.85, -6); scene.add(g); return g; });
  const egyptRows = []; for (let r = 0; r < 2; r++) for (let i = 0; i < 7; i++) { const g = soldier('egypt'); g.position.set(-4.8 + i * 1.6 + r * 0.8, 0, -1.5 + r * 1.4); scene.add(g); egyptRows.push(g); }
  const romans = []; for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) { const g = soldier('roman', { stache: rnd() < 0.3 }); g.position.set(-4 + i * 1.6 + (r % 2) * 0.8, 0, 6 + r * 1.6); g.rotation.y = Math.PI; scene.add(g); romans.push(g); }
  const lead = romans[2];
  glint(scene, [0.7, 9.7, -4.8], 1.6);
  const dust = puffs(scene, 10);
  return {
    scene, guards, romans, lead, egyptRows,
    reset() { restore(L); egyptRows.forEach(g => { g.visible = false; g.userData.rest(); }); guards.forEach(g => g.userData.rest()); romans.forEach(g => { g.visible = true; g.rotation.y = Math.PI; g.userData.rest(); }); },
    march(t, k) {   // Romans step forward
      romans.forEach((g, i) => { walk(g.userData, t + i * 0.37, k, 8); g.position.z = 6 + Math.floor(i / 6) * 1.6 - t * 0.9 * k; g.userData.face('lidded'); });
      dust.forEach((d, i) => { const u = (t * 0.6 + i / 10) % 1; d.position.set(-4.4 + i * 1.0, 0.25 + u * 0.5, 6.6 + (i % 3) * 1.6 - t * 0.9 * k + u * 0.8); d.scale.setScalar(0.8 + u * 1.6); d.material.opacity = 0.45 * (1 - u) * Math.min(1, k * 2); });
    },
    defend(t) { dust.forEach(d => d.material.opacity = 0); const beat = Math.max(0, Math.sin(t * 4.2)) ** 3; egyptRows.forEach((g, i) => { g.visible = true; const v = g.userData; v.face(beat > 0.5 ? 'grin' : i % 3 ? 'smug' : 'lidded'); v.arms[1].rotation.set(-0.5 - 0.9 * beat, 0, 0.2); v.arms[1].bend = -0.4; v.legs[0].rotation.x = -0.5 * beat; v.body.position.y = 0.05 * beat; }); romans.forEach(g => { g.visible = false; }); },
  };
})();

// The Nile: river, palms, pyramids, sailing boats, a riverside town growing
SETS.nile = (() => {
  const scene = new THREE.Scene();
  sky(scene); scene.fog = new THREE.Fog('#d8e6f2', 50, 190);
  const L = lights(scene, '#fff0d0', 1.2);
  ground(scene, sandTex(60));
  const river = water(scene, 300, '#2b86c4', 0.05); river.scale.set(1, 0.08, 1); river.position.set(0, 0.06, -6); river.rotation.z = 0.25;
  mesh(box(300, 0.12, 4, 0.02), '#5d9e45', { o: null, parent: scene, p: [0, 0.05, 6], r: [0, 0.25, 0] });
  pyramid(scene, [-14, 0, -40], 16, 20); pyramid(scene, [8, 0, -48], 22, 28); pyramid(scene, [26, 0, -36], 9, 12);
  seed = 11;
  for (let i = 0; i < 14; i++) palm(scene, [-24 + i * 3.6 + rnd(), 0, 5 + rnd() * 3], 0.9 + rnd() * 0.4);
  const boats = [[-6, -4], [4, -7], [14, -2]].map(([x, z], i) => boat(scene, [x, 0.1, z], 0.9 - i * 0.1, i === 0 ? EYE_SAIL() : null));
  boats.forEach(b => b.g.rotation.y = 0.25 + Math.PI / 2);
  const town = []; for (let i = 0; i < 14; i++) { const h = 1 + rnd() * 3; const b = mesh(box(1.8, h, 1.8, 0.08), null, { parent: scene, p: [-18 + i * 2.6, h / 2, -15 - rnd() * 4], mat: surf(['#e8d3a8', '#d9b77a', '#f1e6cc'][i % 3]) }); town.push(b); }
  obelisk(scene, [-3, 0, -12], 7); obelisk(scene, [3, 0, -12], 7);
  const guide = person({ shirt: '#f2efe8', hat: 'nemes', collar: true, hold: 'scroll' }); guide.position.set(1.2, 0, 9.5); scene.add(guide);
  return {
    scene, guide,
    reset() { restore(L); guide.visible = true; guide.userData.rest(); guide.userData.face('smug'); },
    animate(t, grow = 0) {
      river.tex.offset.x = t * 0.05;
      boats.forEach((b, i) => { b.g.position.x += 0; b.g.position.y = 0.1 + Math.sin(t * 2 + i) * 0.06; b.g.rotation.z = Math.sin(t * 1.5 + i) * 0.04; });
      town.forEach((b, i) => { b.scale.y = 0.4 + 0.6 * smooth(grow * 1.6 - i * 0.05) + smooth(grow * 2 - 1 - i * 0.03) * (i % 3); });
    },
  };
})();

// Throne hall: columns, braziers, the pharaoh on a gold throne, traders
SETS.throne = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#2a1a10'); scene.fog = new THREE.Fog('#2a1a10', 12, 30);
  const L = lights(scene, '#ffe9cc', 0.8);
  ground(scene, stoneTex(20, 20));
  const st = surf('#ffffff', { map: stoneTex(1, 3, true) });
  for (const x of [-4.5, -2.5, 2.5, 4.5]) for (const z of [-6, -1, 4]) {
    mesh(cyl(0.45, 7, 0.5), null, { parent: scene, p: [x, 3.5, z], mat: st });
    mesh(cyl(0.75, 0.6, 0.45), '#3f8a6a', { parent: scene, p: [x, 7.2, z] });
  }
  mesh(box(16, 0.4, 16, 0.02), '#3a2618', { o: null, parent: scene, p: [0, 7.6, -1] });
  mesh(box(14, 8, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 4, -8], mat: surf('#ffffff', { map: stoneTex(8, 4, true) }) });
  for (const x of [-3.2, 3.2]) { mesh(cyl(0.4, 1.2, 0.25), null, { parent: scene, p: [x, 0.6, -3.2], mat: surf(GOLD, BRASS) }); lamp(scene, [x, 1.6, -3.2], '#ffb050', 8, 10); }
  mesh(box(4, 0.6, 3, 0.05), '#7a3434', { o: null, parent: scene, p: [0, 0.3, -5.5] });
  mesh(box(1.8, 0.02, 9, 0.01), '#8a4040', { o: null, parent: scene, p: [0, 0.01, 0] });
  for (const x of [-1.9, 1.9]) banner(scene, [x, 4.6, -7.8], 3.4, x < 0 ? LAPIS : '#a8262b');
  for (const x of [-3.6, 3.6]) plant(scene, [x, 0, -1], 1.3);
  const throne = new THREE.Group(); throne.position.set(0, 0.6, -5.6); scene.add(throne);
  mesh(box(1.6, 0.25, 1.2, 0.05), null, { parent: throne, p: [0, 0.75, 0], mat: surf(GOLD, BRASS) });
  mesh(box(1.6, 2.2, 0.2, 0.08), null, { parent: throne, p: [0, 1.9, -0.55], mat: surf(GOLD, BRASS) });
  for (const sd of [-1, 1]) mesh(box(0.2, 0.9, 1.1, 0.06), LAPIS, { parent: throne, p: [sd * 0.8, 1.1, 0] });
  const king = person({ shirt: '#f2efe8', hat: 'pharaoh', collar: true, beard: true, hair: 'bald' });
  king.userData.sit(); king.position.set(0, 0.875, 0.1); throne.add(king);
  seed = 71;
  const traders = [[-1.8, -2.2, 0.5], [1.9, -1.8, -0.5]].map(([x, z, ry], i) => { const g = person({ shirt: i ? '#3f8a6a' : '#c2662a', hat: i ? 'cap' : null, hold: 'bag' }); g.position.set(x, 0, z); g.rotation.y = Math.PI + ry; scene.add(g); return g; });
  const chest = mesh(box(0.9, 0.6, 0.6, 0.06), '#7a4b2a', { parent: scene, p: [0, 0.3, -3.4] });
  const coins = []; for (let i = 0; i < 10; i++) coins.push(mesh(cyl(0.1, 0.03), null, { o: null, parent: scene, p: [(i % 5) * 0.14 - 0.28, 0.64 + Math.floor(i / 5) * 0.04, -3.4], mat: surf(GOLD, BRASS) }));
  glint(scene, [0.15, 0.95, -3.25], 0.45);
  return {
    scene, king, traders, turn: true,
    reset() { restore(L); king.userData.rest(); king.userData.sit(); traders.forEach(g => g.userData.rest()); },
    animate(t, p) {
      const u = king.userData;
      u.face(p < 0.3 ? 'smug' : p < 0.6 ? 'grin' : 'lidded');
      if (p < 0.55) talk(u, t, 1); else { u.arms[1].rotation.set(-0.4, 0, 2.5 + Math.sin(t * 14) * 0.08); u.arms[1].bend = -0.3; }   // 'fought': fist up
      u.arms[0].rotation.set(-0.5, 0, -0.5); u.arms[0].bend = -0.9;   // forearm on the armrest
      traders.forEach((g, i) => {
        const v = g.userData, inn = smooth(p / 0.35);
        g.position.z = (i ? -1.8 : -2.2) + (1 - inn) * 0.6; g.position.x = (i ? 1.9 : -1.8) * (1 + (1 - inn) * 0.8); if (inn < 1) walk(v, t + i, 1 - inn);
        v.face(i ? 'grin' : 'smile');
        const bow = smooth((p - 0.35) / 0.12) * (1 - smooth((p - 0.7) / 0.12)); v.up.rotation.x = 0.45 * bow;
        v.arms[1].rotation.set(-1.2 - 0.3 * bow, 0, 0.2); v.arms[1].bend = -0.5;
      });
      coins.forEach((c, i) => { c.position.y = 0.64 + Math.floor(i / 5) * 0.04 + Math.abs(Math.sin(t * 6 + i)) * 0.15 * smooth((p - 0.25) / 0.2) * (1 - smooth((p - 0.5) / 0.1)); });
    },
  };
})();

// Europe: a green hill with a stone castle; a tower that falls apart
SETS.castle = (() => {
  const scene = new THREE.Scene();
  sky(scene, '#3a6cb4', '#cfe0ee'); scene.fog = new THREE.Fog('#d7e4ee', 30, 140);
  const L = lights(scene, '#f2f0e6', 0.88);
  ground(scene, patternTex(60, 60, (c, w, h) => { seed = 4; c.fillStyle = '#7a8a4a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++) { c.fillStyle = ['#4f6e34', '#93a85a', '#a89a62', '#5d7a3c', '#c8b878'][i % 5]; const x = rnd() * w, y = rnd() * h; c.fillRect(x, y, 2, 3 + rnd() * 5); if (i % 37 === 0) { c.fillStyle = '#e8e2d0'; c.beginPath(); c.arc(x, y, 2, 0, 7); c.fill(); } } }, 128));
  const hill = mesh(sphere(14, 0, Math.PI * 2, 0, Math.PI / 2), '#7a8a4a', { o: null, parent: scene, p: [0, -9, -12], s: [1.4, 1, 1] });
  const grey = surf('#ffffff', { map: panelTex('#9a968c', '#6d6a62', 2, 3) });
  const castle = new THREE.Group(); castle.position.set(0, 4.6, -12); scene.add(castle);
  mesh(box(8, 3.5, 5, 0.05), null, { parent: castle, p: [0, 1.75, 0], mat: grey });
  const blocks = [];
  for (const [x, z, h] of [[-4, 2.5, 6], [4, 2.5, 6], [-4, -2.5, 6], [4, -2.5, 6], [0, 0, 8.5]]) {
    const tw = new THREE.Group(); tw.position.set(x, 0, z); castle.add(tw);
    for (let y = 0; y < h; y += 1) blocks.push({ m: mesh(cyl(1.1, 1, 1.1), null, { parent: tw, p: [0, y + 0.5, 0], mat: grey }), y, tower: x === 0 });
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; blocks.push({ m: mesh(box(0.45, 0.5, 0.45, 0.04), null, { parent: tw, p: [Math.cos(a) * 1.0, h + 0.25, Math.sin(a) * 1.0], mat: grey }), y: h, tower: x === 0 }); }
    const roof = mesh(new THREE.ConeGeometry(1.35, 2, 16), '#3f5f9a', { parent: tw, p: [0, h + 1.5, 0] }); blocks.push({ m: roof, y: h + 1, tower: x === 0 });
    if (x === 0) { mesh(cyl(0.04, 1.6), '#3a2a1a', { parent: tw, p: [0, h + 3.2, 0] }); blocks.push({ m: mesh(box(0.05, 0.6, 0.9, 0.01), '#c0392b', { parent: tw, p: [0, h + 3.6, 0.45] }), y: h + 3, tower: true }); }
  }
  blocks.forEach(b => { b.home = b.m.position.clone(); b.rot = b.m.rotation.clone(); b.dir = new THREE.Vector3(rnd() - 0.5, 0, rnd() - 0.5).normalize(); });
  label(scene, 'BUILT 1215\nFALLEN 1216', 1.8, 0.8, [3.2, 1.0, -4], [0, -0.3, 0], '#e8e2d0');
  seed = 33;
  const fall = puffs(scene, 8, '#cfc8b8'), chip = puffs(scene, 3, '#d8d2c4');
  const stone = mesh(box(0.9, 0.55, 0.6, 0.06), null, { parent: scene, p: [-1.55, 0.27, 3.15], mat: grey });
  // impact bundle: a white flash on the contact frame, chips a few frames later, crack lines that stay
  const crackMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, map: canvasTex(128, 128, (c, w, h) => {
    c.strokeStyle = '#2a2520'; c.lineWidth = 3; c.lineCap = 'round'; seed = 77;
    for (let i = 0; i < 6; i++) { let x = 64, y = 30, a = Math.PI / 2 + (i - 2.5) * 0.45; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 4; k++) { a += (rnd() - 0.5) * 0.8; x += Math.cos(a) * 14; y += Math.sin(a) * 14; c.lineTo(x, y); } c.stroke(); }
  }) });
  mesh(new THREE.PlaneGeometry(0.7, 0.45), null, { o: null, parent: scene, p: [-1.55, 0.3, 3.456], mat: crackMat });
  const hitFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color: new THREE.Color('#ffffff').multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  hitFlash.position.set(-1.45, 0.62, 3.5); hitFlash.scale.setScalar(0.8); scene.add(hitFlash);
  mesh(box(0.9, 0.55, 0.6, 0.06), null, { parent: scene, p: [-2.6, 0.27, 3.5], r: [0, 0.4, 0], mat: grey });
  mesh(box(1.6, 0.03, 30, 0.01), '#a8875a', { o: null, parent: scene, p: [1.2, 0.02, 4], r: [0, 0.15, 0] });   // dirt path
  seed = 37; for (let i = 0; i < 14; i++) mesh(sphere(0.2 + rnd() * 0.35), rnd() < 0.5 ? '#8a8578' : '#6f6a5e', { parent: scene, p: [-7 + rnd() * 14, 0.05, -2 + rnd() * 9], s: [1.3, 0.6, 1] });
  for (let i = 0; i < 6; i++) mesh(sphere(0.5 + rnd() * 0.4), '#4f6e34', { parent: scene, p: [(i % 2 ? 1 : -1) * (4 + rnd() * 3), 0.35, -1 + rnd() * 6] });
  for (let i = 0; i < 6; i++) { mesh(cyl(0.05, 0.9), '#6b4a2b', { parent: scene, p: [-7 + i * 1.2, 0.45, 0.6] }); } mesh(box(6.2, 0.06, 0.06, 0.02), '#6b4a2b', { parent: scene, p: [-4, 0.7, 0.6] });
  const knight = person({ shirt: '#9aa3ad', hat: 'roman', hold: 'hammer' }); knight.position.set(-2.2, 0, 2.6); scene.add(knight);
  for (const x of [-9, 8, 11]) mesh(sphere(1.6), '#3f7a3a', { parent: scene, p: [x, 1.3, -6 + (x % 4)] });
  return {
    scene, knight,
    reset() { restore(L); blocks.forEach(b => { b.m.position.copy(b.home); b.m.rotation.copy(b.rot); }); knight.userData.rest(); knight.position.z = 2.6; fall.forEach(d => d.material.opacity = 0); chip.forEach(d => d.material.opacity = 0); hitFlash.material.opacity = 0; crackMat.opacity = 0; },
    build(t) {   // builds: hammer strikes on the block, a puff and chips on each contact
      const u = knight.userData, st = strike(t + 0.3, 0.9);
      u.face(st.hit >= 0 && st.hit < 0.3 ? 'grin' : 'lidded');
      u.arms[1].rotation.set(st.ang, 0, 0.15); u.arms[1].bend = -0.25; u.up.rotation.x = st.hit >= 0 ? 0.12 : -0.05;
      u.arms[0].rotation.set(-0.6, 0, -0.3); u.arms[0].bend = -0.9;
      hitFlash.material.opacity = st.hit >= 0 && st.hit < 0.08 ? 1 : 0; crackMat.opacity = Math.min(1, Math.floor((t + 0.3) / 0.9) * 0.4);
      chip.forEach((d, i) => { const h = st.hit - 0.06; d.material.opacity = h >= 0 ? 0.7 * (1 - h) : 0; d.position.set(-1.55 + (i - 1) * 0.25 * (0.3 + h), 0.6 + h * 0.5, 3.4); d.scale.setScalar(0.25 + h * 0.6); });
    },
    collapse(k, t) {   // the keep's top tumbles, block by block
      fall.forEach((d, i) => { const u = (t * 0.5 + i / 8) % 1; d.position.set(-3 + i * 0.9, 5 + u * 2.5, -9); d.scale.setScalar(2 + u * 3); d.material.opacity = 0.55 * (1 - u) * smooth(k * 4); });
      blocks.forEach((b, i) => {
        if (!b.tower) return;
        const d = clamp01(k * 1.6 - (12 - b.y) * 0.05); if (d <= 0) return;
        b.m.position.set(b.home.x + b.dir.x * d * 3, b.home.y - d * d * (b.y + 2), b.home.z + b.dir.z * d * 3);
        b.m.rotation.set(d * 3 * b.dir.x, 0, d * 3 * b.dir.z);
      });
      const u = knight.userData, f = smooth(k * 3);
      if (k > 0) {   // shock: steps back, both arms up trembling, the helmet jumps off his head
        u.face(k > 0.15 ? 'shock' : 'worried');
        knight.position.z = 2.6 + 0.6 * f;
        u.arms.forEach((a, i) => { a.rotation.set(0, 0, (i ? 1 : -1) * (0.3 + 2.2 * f) + Math.sin(t * 40 + i) * 0.04); a.bend = -0.6; });
        const h = clamp01((k - 0.12) * 2.5); u.hatG.position.set(0.3 * h, 1.2 * Math.sin(Math.PI * Math.min(h, 1)) + 0.4 * h, -0.2 * h); u.hatG.rotation.set(0, 0, -4 * h);
        u.head.position.x = Math.sin(t * 45) * 0.012;
      }
    },
  };
})();

// University of Thebes: lotus columns, chalkboard, scholars with scrolls
SETS.uni = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#3a2a1c');
  const L = lights(scene, '#fff0d8', 1.0);
  ground(scene, stoneTex(16, 16));
  const st = surf('#ffffff', { map: stoneTex(1, 3, true) });
  mesh(box(16, 8, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 4, -5], mat: surf('#ffffff', { map: stoneTex(8, 4, true) }) });
  for (const x of [-5.5, 5.5]) { mesh(cyl(0.5, 7, 0.55), null, { parent: scene, p: [x, 3.5, -3.5], mat: st }); mesh(cyl(0.8, 0.6, 0.5), '#3f8a6a', { parent: scene, p: [x, 7.2, -3.5] }); }
  const board = canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#20382c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#efe9d8'; c.fillStyle = '#efe9d8'; c.lineWidth = 4; c.font = 'bold 34px Arial';
    c.fillText('a² + b² = c²', 30, 60); c.fillText('π ≈ 3.14159', 30, 120); c.fillText('HOMEWORK:', 290, 60); c.fillText('BUILD 1 PYRAMID', 260, 110);
    c.beginPath(); c.moveTo(60, 230); c.lineTo(150, 150); c.lineTo(240, 230); c.closePath(); c.stroke();
    c.beginPath(); c.arc(400, 190, 40, 0, 7); c.stroke(); c.beginPath(); c.moveTo(360, 190); c.lineTo(440, 190); c.stroke();
  });
  mesh(box(5.4, 2.7, 0.12, 0.03), '#5c3a24', { parent: scene, p: [0, 2.9, -4.75] });
  mesh(new THREE.PlaneGeometry(5.1, 2.45), null, { o: null, parent: scene, p: [0, 2.9, -4.68], mat: new THREE.MeshStandardMaterial({ map: board, roughness: 0.9 }) });
  label(scene, 'UNIVERSITY OF THEBES\nEST. 1400 BC', 4.2, 0.9, [0, 5.4, -4.82], [0, 0, 0], '#e2b13c');
  for (const x of [-6.5, 6.5]) lamp(scene, [x, 3.2, -4.6], '#ffb050', 6, 9);
  shelf(scene, [-4.2, 0, -4.5]); shelf(scene, [4.2, 0, -4.5]);
  for (const x of [-2.9, 2.9]) banner(scene, [x, 5.6, -4.8], 1.6, LAPIS);
  plant(scene, [-6.2, 0, -2.5], 1.2); plant(scene, [6.2, 0, -2.5], 1.2);
  seed = 81;
  const prof = person({ shirt: '#f2efe8', hat: 'nemes', collar: true, beard: true, hold: 'stick' }); prof.position.set(2.3, 0, -3.6); prof.rotation.y = -0.4; scene.add(prof);
  const pupils = [];
  for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) {
    const x = -3.6 + i * 2.4, z = -0.6 + r * 2.2;
    mesh(box(1.6, 0.12, 0.8, 0.04), '#7a4b2a', { parent: scene, p: [x, 1.0, z - 0.45] });
    for (const sx of [-0.7, 0.7]) mesh(box(0.1, 1.0, 0.7, 0.03), '#5c3a24', { parent: scene, p: [x + sx, 0.5, z - 0.45] });
    const g = person({ shirt: pick(['#3f8a6a', '#c2662a', '#2f4fa8', '#8e5bd6', '#e2463f']), hat: rnd() < 0.4 ? 'nemes' : null, hold: 'scroll' });
    g.userData.sit(); g.position.set(x, 0.53, z + 0.15); g.rotation.y = Math.PI; scene.add(g); pupils.push(g);
    mesh(box(0.9, 0.5, 0.5, 0.05), '#5c3a24', { parent: scene, p: [x, 0.28, z + 0.15] });
  }
  return {
    scene, prof, pupils,
    reset() { restore(L); prof.userData.rest(); pupils.forEach(g => { g.userData.rest(); g.userData.sit(); }); },
    animate(t) {
      const u = prof.userData, tap = strike(t, 0.6); u.face('smug');
      u.arms[1].rotation.set(-1.5 + (tap.ang + 0.6) * 0.18, 0, 0.9); u.arms[1].bend = -0.15; talk(u, t, 0, 0.7);
      pupils.forEach((g, i) => {
        const v = g.userData; v.face(['happy', 'neutral', 'smile', 'lidded'][i % 4]);
        if (i === 5) wave(v, t, 1); else { v.arms[i % 2].rotation.set(-1.1, 0, (i % 2 ? 1 : -1) * 0.2); v.arms[i % 2].bend = -0.6 + Math.sin(t * 7 + i) * 0.15; v.head.rotation.x = 0.15 + Math.sin(t * 3 + i) * 0.12; }
      });
    },
  };
})();

// Engineering workshop: spinning gears, a steam engine, an engineer with a wrench
SETS.workshop = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#2a1c12');
  const L = lights(scene, '#f4f2ee', 0.9);
  ground(scene, woodTex('#6e5a46', '#463628', 20, 20));
  mesh(box(16, 8, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 4, -4], mat: surf('#ffffff', { map: stoneTex(8, 4, true) }) });
  const gears = [[-2.6, 3.4, 1.2, 14], [-0.7, 4.6, 0.8, 10], [1.0, 3.3, 1.0, 12], [2.9, 4.4, 0.7, 9]].map(([x, y, r, n], i) => ({ g: gear(scene, [x, y, -3.6], r, n, i % 2 ? '#b8a06a' : '#9a7e5a'), dir: i % 2 ? 1 : -1, r }));
  const boiler = mesh(cyl(0.8, 2.2), null, { parent: scene, p: [-2.2, 1.1, -1.8], mat: surf('#7e6a58', BRASS) });
  mesh(cyl(0.15, 1.6), '#3a2a1a', { parent: scene, p: [-2.2, 3.0, -1.8] });
  const piston = mesh(cyl(0.18, 1.2), null, { parent: scene, p: [-0.8, 1.4, -1.8], r: [0, 0, Math.PI / 2], mat: surf('#c8ccd2', BRASS) });
  const wheel = gear(scene, [0.6, 1.4, -1.8], 0.8, 8, '#8a6a3a');
  const sphinx = new THREE.Group(); sphinx.position.set(2.6, 0, -2); scene.add(sphinx);
  glint(sphinx, [0.95, 1.4, 0.35], 0.6);
  mesh(box(1.6, 0.8, 0.8, 0.2), null, { parent: sphinx, p: [0, 0.4, 0], mat: surf(GOLD, BRASS) });
  mesh(sphere(0.38), null, { parent: sphinx, p: [0.8, 1.05, 0], mat: surf(GOLD, BRASS) });
  label(scene, 'PATENT PENDING\n(SINCE 900 BC)', 2.6, 0.9, [-0.2, 6.4, -3.82]);
  for (const x of [-5, 5]) lamp(scene, [x, 3.0, -3.6], '#ffb050', 7, 9);
  shelf(scene, [4.6, 0, -3.4]);
  for (const [x, z, sz] of [[-4.2, -1.2, 0.8], [-3.5, -0.6, 0.6], [-4.0, -1.0, 0.5]]) mesh(box(sz, sz, sz, 0.03), null, { parent: scene, p: [x, sz / 2 + (sz === 0.5 ? 0.8 : 0), z], mat: surf('#ffffff', { map: woodTex('#a0703f', '#6a4424', 1, 1) }) });
  label(scene, 'STEAM ENGINE\nMK. XXVII', 1.6, 0.7, [-2.2, 2.2, -0.98], [0, 0, 0], '#e8d8b0');
  const steam = []; for (let i = 0; i < 6; i++) steam.push(mesh(sphere(0.25), null, { o: null, parent: scene, p: [-2.2, 3.8, -1.8], mat: new THREE.MeshBasicMaterial({ color: '#f2f2f2', transparent: true, opacity: 0.6 }) }));
  seed = 91;
  const eng = person({ shirt: '#c2662a', hat: 'cap', stache: true, hold: 'wrench' }); eng.position.set(0.6, 0, 0.4); scene.add(eng);
  // the machine he is fixing: a bolted brass housing in front of him
  mesh(box(1.1, 1.1, 0.8, 0.08), null, { parent: scene, p: [-0.05, 0.55, 1.15], mat: surf('#b07a3a', BRASS) });
  for (const [x, y] of [[-0.35, 0.85], [0.25, 0.85], [-0.35, 0.3], [0.25, 0.3]]) mesh(cyl(0.05, 0.06), '#5a4a3a', { parent: scene, p: [x, y, 1.56], r: [Math.PI / 2, 0, 0] });
  const sparks = Array.from({ length: 5 }, () => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color: new THREE.Color('#ffb040').multiplyScalar(3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(sp); return sp; });
  return {
    scene, eng,
    reset() { restore(L); eng.userData.rest(); },
    animate(t) {
      gears.forEach(o => o.g.rotation.z = o.dir * t * 1.6 / o.r);
      wheel.rotation.z = -t * 3; piston.position.x = -0.8 + Math.sin(t * 3) * 0.3;
      steam.forEach((m, i) => { const k = (t * 0.8 + i / 6) % 1; m.position.set(-2.2 + k * 0.6, 3.8 + k * 2.4, -1.8); m.scale.setScalar(0.6 + k * 2); m.material.opacity = 0.6 * (1 - k); });
      const u = eng.userData, end = t > 1.35; u.face(end ? 'happy' : 'grin');
      if (!end) { u.arms[1].rotation.set(-1.3 + Math.sin(t * 9) * 0.3, 0, 0.5 + Math.cos(t * 9) * 0.3); u.arms[1].bend = -0.7; u.up.rotation.x = 0.1; }
      else { u.arms[0].rotation.set(-0.3, 0, -2.3); u.arms[0].bend = -1.6; u.arms[1].hip = true; u.arms[1].rotation.set(0, 0, 0.7); }
      sparks.forEach((sp, i) => { const q = (t * 3 + i / 5) % 1; sp.visible = !end; sp.position.set(-0.05 + Math.cos(i * 2.1) * q * 0.7, 1.55 + q * 0.4 - q * q * 1.2, 1.0 + Math.sin(i * 2.1) * q * 0.4); sp.scale.setScalar(0.18 * (1 - q)); });
    },
  };
})();

// Ocean crossing: a reed-prowed ship with the eye of Horus on its sail
SETS.ocean = (() => {
  const scene = new THREE.Scene();
  sky(scene, '#2a6fc8', '#cfe9ff'); scene.fog = new THREE.Fog('#cfe9ff', 40, 180);
  const L = lights(scene, '#fff3dc', 1.2);
  const sea = water(scene, 400, '#1f6fae');
  const ship = boat(scene, [0, 0, 0], 2.2, EYE_SAIL());
  ship.g.rotation.y = Math.PI / 2;
  seed = 101;
  const crew = [-1.2, 0.4, 1.8].map((z, i) => { const g = person({ shirt: ['#f2efe8', '#2f4fa8', '#c2662a'][i], hat: i === 1 ? 'nemes' : null, stache: i === 2 }); g.scale.setScalar(0.45); g.position.set(0, 0.55, z); ship.g.add(g); return g; });
  const gulls = []; for (let i = 0; i < 3; i++) { const g = new THREE.Group(); scene.add(g); for (const sd of [-1, 1]) mesh(box(0.6, 0.04, 0.15, 0.02), '#ffffff', { o: 'thin', parent: g, p: [sd * 0.3, 0, 0], r: [0, 0, sd * 0.3] }); gulls.push(g); }
  label(ship.g, 'NEXT STOP:\nTHE AMERICAS', 1.4, 0.6, [0.82, 0.9, 0], [0, Math.PI / 2, 0], '#f1e2bd');
  return {
    scene, ship, crew,
    reset() { restore(L); crew.forEach(g => g.userData.rest()); },
    animate(t) {
      sea.tex.offset.set(t * 0.04, t * 0.02);
      ship.g.position.y = Math.sin(t * 1.6) * 0.25; ship.g.rotation.z = Math.sin(t * 1.2) * 0.05; ship.g.rotation.x = Math.sin(t * 1.6 + 1) * 0.04;
      ship.g.position.x = -t * 0.6;
      crew.forEach((g, i) => { const v = g.userData; v.face(['happy', 'grin', 'smug'][i]); if (i === 0) wave(v, t, 0); else if (i === 1) point(v, 1, 0.15, 0.1); else shieldEyes(v); });
      gulls.forEach((g, i) => { g.position.set(-6 + i * 4 + Math.sin(t + i) - t * 0.6, 8 + i + Math.sin(t * 2 + i) * 0.5, -4 - i * 3); g.children.forEach((w, k) => w.rotation.z = (k ? 1 : -1) * (0.3 + Math.sin(t * 9 + i) * 0.4)); });
    },
  };
})();

// Modern Cairo: glass towers beside pyramids, the sphinx, cars, jets and flags
SETS.cairo = (() => {
  const scene = new THREE.Scene();
  sky(scene, '#2f7fd6', '#e8f2ff'); scene.fog = new THREE.Fog('#e8eef4', 60, 220);
  const L = lights(scene, '#fff3dc', 1.2);
  ground(scene, sandTex(60));
  mesh(box(300, 0.12, 6, 0.02), '#3a3a42', { o: null, parent: scene, p: [0, 0.03, 6] });
  for (let x = -60; x < 60; x += 4) mesh(box(1.6, 0.02, 0.2, 0.01), '#f2f2f2', { o: null, parent: scene, p: [x, 0.1, 6] });
  const glass = canvasTex(128, 256, (c, w, h) => { c.fillStyle = '#5f9ad0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2a4a6a'; c.lineWidth = 3; for (let y = 0; y < h; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } for (let x = 0; x < w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.6, 0); c.lineTo(0, h * 0.6); c.fill(); });
  glass.wrapS = glass.wrapT = THREE.RepeatWrapping;
  seed = 121;
  const towers = [];
  for (let i = 0; i < 12; i++) {
    const h = 18 + rnd() * 30, x = -40 + i * 7.5 + rnd() * 2, z = -30 - rnd() * 20;
    const t = glass.clone(); t.repeat.set(2, h / 6); t.needsUpdate = true;
    towers.push(mesh(box(5, h, 5, 0.1), null, { o: null, parent: scene, p: [x, h / 2, z], mat: new THREE.MeshStandardMaterial({ map: t, roughness: 0.12, metalness: 0.5, envMapIntensity: 1.2 }) }));
  }
  const pyrs = [pyramid(scene, [-10, 0, -14], 9, 12), pyramid(scene, [6, 0, -18], 12, 16)];
  const cap = mesh(new THREE.ConeGeometry(1.2, 1.6, 4), null, { o: null, parent: scene, p: [6, 16.2, -18], r: [0, Math.PI / 4, 0], mat: new THREE.MeshStandardMaterial({ color: GOLD, emissive: '#ffcf5a', emissiveIntensity: 0, metalness: 0.8, roughness: 0.25 }) });
  glint(scene, [6.4, 17.3, -17.2], 3);
  const sphinx = new THREE.Group(); sphinx.position.set(-3, 0, -4); sphinx.rotation.y = 0.3; scene.add(sphinx);
  const sst = surf('#ffffff', { map: stoneTex(1, 1) });
  mesh(box(5, 1.6, 1.8, 0.4), null, { parent: sphinx, p: [0, 0.8, 0], mat: sst });
  for (const sd of [-1, 1]) mesh(box(2.2, 0.5, 0.5, 0.2), null, { parent: sphinx, p: [2.6, 0.25, sd * 0.6], mat: sst });
  mesh(box(1.4, 2.2, 1.4, 0.3), null, { parent: sphinx, p: [2.2, 2.2, 0], mat: sst });
  mesh(sphere(0.8), null, { parent: sphinx, p: [2.6, 3.6, 0], mat: sst });
  mesh(sphere(0.88, 0, Math.PI * 2, 0, 1.5), null, { parent: sphinx, p: [2.55, 3.65, 0], r: [0, 0, 0.35], mat: surf('#ffffff', { map: nemesTex() }) });
  label(scene, 'VISIT CAIRO\nOPEN SINCE 3100 BC', 3.4, 1.4, [5.5, 2.6, -3.5], [0, -0.3, 0], '#f3c63c');
  mesh(cyl(0.08, 2.6), '#333', { parent: scene, p: [5.5, 1.0, -3.6] });
  const cars = []; for (let i = 0; i < 5; i++) { const g = new THREE.Group(); g.position.set(-30 + i * 13, 0.45, 5 + (i % 2) * 2); scene.add(g); mesh(box(2.4, 0.6, 1.1, 0.2), ['#c0392b', '#f2b632', '#2f4fa8', '#f2f2f2', '#3f8a6a'][i], { parent: g }); mesh(box(1.3, 0.5, 1.0, 0.2), '#5f9ad0', { parent: g, p: [-0.1, 0.5, 0] }); cars.push(g); }
  for (const x of [-16, 14, 20]) palm(scene, [x, 0, 1], 1.3);
  const flags = [-7, 1, 9].map(x => { mesh(cyl(0.06, 6), '#d0d0d0', { parent: scene, p: [x, 3, 1.5] }); return mesh(box(0.04, 0.9, 1.5, 0.01), null, { o: null, parent: scene, p: [x, 5.5, 2.25], mat: new THREE.MeshStandardMaterial({ map: canvasTex(64, 48, (c, w, h) => { c.fillStyle = LAPIS; c.fillRect(0, 0, w, h); c.fillStyle = GOLD; c.fillRect(0, h / 3, w, h / 3); c.fillStyle = '#c0392b'; c.beginPath(); c.moveTo(w / 2 - 8, h / 2 + 7); c.lineTo(w / 2, h / 2 - 9); c.lineTo(w / 2 + 8, h / 2 + 7); c.fill(); }) }) }); });
  const jets = []; for (let i = 0; i < 3; i++) { const g = new THREE.Group(); scene.add(g); mesh(cyl(0.18, 2.4, 0.3), '#c8ccd2', { parent: g, r: [0, 0, Math.PI / 2] }); mesh(box(0.9, 0.05, 2.4, 0.02), '#c8ccd2', { parent: g }); jets.push(g); }
  seed = 131;
  const people = [[-1, 2.2, 'tourist'], [1.4, 2.8, 'local'], [3.2, 1.8, 'guard']].map(([x, z, k]) => { const g = k === 'guard' ? soldier('egypt') : person({ shirt: k === 'tourist' ? '#e65fa1' : '#2bb3b8', hat: k === 'tourist' ? 'cap' : null, hold: k === 'tourist' ? 'camera' : null }); g.position.set(x, 0, z); scene.add(g); return g; });
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO(), color: new THREE.Color('#ffffff').multiplyScalar(4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flash.position.set(0, -0.33, 0.2); flash.scale.setScalar(0.9); people[0].userData.arms[1].elbow.add(flash);
  return {
    scene, cap, people, turn: true,
    reset() { restore(L); people.forEach(g => g.userData.rest()); people[1].position.x = 1.4; people[1].rotation.y = 0; flash.material.opacity = 0; cap.material.emissiveIntensity = 0; jets.forEach(j => j.visible = false); },
    animate(t, glow = 0) {
      cars.forEach((g, i) => { g.position.x = -40 + ((i * 13 + t * (i % 2 ? -6 : 7)) % 80 + 80) % 80; g.rotation.y = i % 2 ? Math.PI : 0; });
      flags.forEach((f, i) => f.rotation.y = Math.sin(t * 3 + i) * 0.25);
      cap.material.emissiveIntensity = glow * 3;
      jets.forEach((j, i) => { j.visible = glow > 0; j.position.set(-30 + t * 14 - i * 3, 26 + i * 2, -20 - i * 2); });
      people.forEach((g, i) => {
        const u = g.userData;
        if (glow > 0.2) { u.face('shock'); shieldEyes(u); return; }
        u.face(['grin', 'smile', 'smug'][i]);
        if (i === 0) { u.arms.forEach((a, k) => { a.rotation.set(-1.55, 0, (k ? -1 : 1) * 0.35); a.bend = -1.5; }); flash.material.opacity = (t % 1.6) < 0.08 ? 1 : 0; }
        if (i === 1) { walk(u, t, 1); g.position.x = 1.4 + ((t * 0.9) % 6) - 3; g.rotation.y = Math.PI / 2; }
        if (i === 2) { const a = u.arms[0]; a.rotation.set(-2.4, 0, -0.9); a.bend = -2.1; }
      });
    },
  };
})();

// Royal palace at night: the pharaoh at a map table; the map becomes a star chart
SETS.palace = (() => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#141a2c');
  const L = lights(scene, '#ffcf90', 0.22); L.base[0].set('#5a6494');   // night: low-key, blue ambient, warm braziers
  ground(scene, marbleTex('#e8dcc2', '#2a3a5a', 12, 12));
  mesh(box(14, 8, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 4, -4], mat: surf('#ffffff', { map: stoneTex(8, 4, true) }) });
  const night = canvasTex(256, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a1030'); g.addColorStop(1, '#2a3a7a'); c.fillStyle = g; c.fillRect(0, 0, w, h); seed = 7; c.fillStyle = '#fff'; for (let i = 0; i < 80; i++) c.fillRect(rnd() * w, rnd() * h * 0.8, 2, 2); c.beginPath(); c.arc(190, 60, 22, 0, 7); c.fill(); });
  for (const x of [-3.6, 3.6]) { mesh(box(2.2, 3.6, 0.1, 0.02), null, { o: null, parent: scene, p: [x, 3.4, -3.84], mat: new THREE.MeshBasicMaterial({ map: night }) }); mesh(box(2.5, 3.9, 0.12, 0.03), null, { parent: scene, p: [x, 3.4, -3.9], mat: surf(GOLD, BRASS) }); }
  for (const x of [-6, 6]) { mesh(cyl(0.45, 1.1, 0.25), null, { parent: scene, p: [x, 0.55, -2.5], mat: surf(GOLD, BRASS) }); lamp(scene, [x, 1.5, -2.5], '#ffa040', 7, 9); }
  for (const x of [-3.6, 3.6]) for (const sd of [-1, 1]) mesh(box(0.5, 4.4, 0.15, 0.06), '#4e2a32', { parent: scene, p: [x + sd * 1.35, 3.4, -3.7] });
  for (const x of [-1.6, 1.6]) banner(scene, [x, 4.6, -3.82], 2.6, LAPIS);
  const globe = mesh(sphere(0.35), null, { parent: scene, p: [-2.4, 1.35, -1.6], mat: new THREE.MeshStandardMaterial({ color: '#1a2a6a', emissive: '#2a3a8a', emissiveIntensity: 0.4 }) }); mesh(cyl(0.05, 1.0), GOLD, { parent: scene, p: [-2.4, 0.5, -1.6] });
  const table = new THREE.Group(); table.position.set(0, 0, -0.6); scene.add(table);
  mesh(box(3.2, 0.15, 1.8, 0.04), '#5c3a24', { parent: table, p: [0, 1.05, 0] });
  for (const [x, z] of [[-1.4, -0.7], [1.4, -0.7], [-1.4, 0.7], [1.4, 0.7]]) mesh(cyl(0.08, 1.0), GOLD, { parent: table, p: [x, 0.5, z] });
  const mapEarth = canvasTex(512, 300, (c, w, h) => { c.fillStyle = '#e9d9a8'; c.fillRect(0, 0, w, h); c.fillStyle = '#7aa0b8'; c.fillRect(20, 20, w - 40, h - 40); c.fillStyle = '#c9a86a'; c.beginPath(); c.ellipse(170, 140, 90, 60, 0.4, 0, 7); c.fill(); c.beginPath(); c.ellipse(340, 180, 80, 70, -0.3, 0, 7); c.fill(); c.strokeStyle = '#7a1f24'; c.lineWidth = 4; c.setLineDash([10, 8]); c.beginPath(); c.moveTo(150, 150); c.quadraticCurveTo(260, 60, 360, 170); c.stroke(); c.fillStyle = '#3a2618'; c.font = 'bold 26px Arial'; c.fillText('THE KNOWN WORLD', 140, 270); });
  const mapStars = canvasTex(512, 300, (c, w, h) => { c.fillStyle = '#e9d9a8'; c.fillRect(0, 0, w, h); c.fillStyle = '#101a44'; c.fillRect(20, 20, w - 40, h - 40); seed = 17; c.fillStyle = '#fff'; const pts = []; for (let i = 0; i < 60; i++) { const x = 30 + rnd() * (w - 60), y = 30 + rnd() * (h - 60); pts.push([x, y]); c.fillRect(x, y, 3, 3); } c.strokeStyle = 'rgba(255,220,120,.8)'; c.lineWidth = 2; c.beginPath(); pts.slice(0, 7).forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); c.fillStyle = '#e2b13c'; c.beginPath(); c.arc(380, 120, 20, 0, 7); c.fill(); c.strokeStyle = '#e2b13c'; c.beginPath(); c.ellipse(380, 120, 34, 9, -0.3, 0, 7); c.stroke(); c.fillStyle = '#e9d9a8'; c.font = 'bold 24px Arial'; c.fillText('NEXT: MARS', 60, 270); });
  const mapMat = new THREE.MeshBasicMaterial({ map: mapEarth });
  const twinkle = [[-0.9, -0.3], [-0.2, 0.35], [0.5, -0.2], [1.0, 0.3], [0.1, -0.45]].map(([x, z], i) => glint(table, [x, 1.2, z], 0.35 + (i % 2) * 0.15));
  mesh(new THREE.PlaneGeometry(2.6, 1.5), null, { o: null, parent: table, p: [0, 1.135, 0], r: [-Math.PI / 2, 0, 0], mat: mapMat });
  const scope = new THREE.Group(); scope.position.set(2.6, 0, -2.4); scene.add(scope);
  for (const sd of [-1, 0, 1]) mesh(cyl(0.03, 1.6), '#5c3a24', { parent: scope, p: [sd * 0.3, 0.8, sd ? 0 : 0.3], r: [sd ? sd * 0.2 : -0.2, 0, 0] });
  mesh(cyl(0.12, 1.6, 0.18), null, { parent: scope, p: [0, 1.8, 0], r: [0.6, 0, 0.3], mat: surf(GOLD, BRASS) });
  seed = 141;
  const king = person({ shirt: '#f2efe8', hat: 'pharaoh', collar: true, beard: true, hair: 'bald' }); king.position.set(0, 0, -1.8); scene.add(king);
  return {
    scene, king, turn: true,
    reset() { restore(L); king.userData.rest(); mapMat.map = mapEarth; },
    animate(t, p) {
      const u = king.userData, stars = p > 0.62;
      mapMat.map = stars ? mapStars : mapEarth; twinkle.forEach(g => g.visible = stars); globe.material.emissiveIntensity = stars ? 1.2 : 0.4;
      const up = smooth((p - 0.6) / 0.12);
      u.face(stars ? 'smug' : 'lidded');
      u.up.rotation.x = 0.3 * (1 - up); u.head.rotation.x = 0.3 * (1 - up) - 0.05;   // bent over the map, then up at us
      u.arms[1].rotation.set(-1.0 - 0.2 * Math.sin(t * 1.5), 0, 0.15 + 0.15 * Math.sin(t * 0.8)); u.arms[1].bend = -0.35;   // finger travels over the map
      u.arms[0].rotation.set(-0.8, 0, -0.35); u.arms[0].bend = -0.5;   // other hand flat on the table
      if (stars) { u.arms[1].rotation.set(-0.3, 0, 0.5); u.arms[1].hip = true; }
    },
  };
})();

// ---------------------------------------------------------------- shots
// Starts come from the narration's word timings (audio/voice.mp3); each shot runs until the next one starts.
// cam: [fromPos, toPos, fromLook, toLook, fov]
const AUDIO_LEN = 54.83;
const SHOTS = [
  { at: 0.0, set: 'gates', aim: { who: 'lead', d: [8.5, 6.2], yaw: [Math.PI - 0.4, Math.PI - 0.2], pitch: [-0.06, 0.02] },
    update(s, p, t) { s.march(t, 1); s.lead.userData.face('lidded'); } },
  { at: 2.40, set: 'gates', turn: false, aim: { who: 'lead', d: [5.2, 6.4], yaw: [-0.95, -0.75], pitch: [-0.12, -0.3], ly: [0, 4.2], fov: 55 },
    update(s, p, t) {
      s.march(t, 1 - smooth(p / 0.3)); const u = s.lead.userData; u.face(p < 0.4 ? 'lidded' : 'shock'); u.head.rotation.x = -0.5 * smooth((p - 0.3) / 0.25);
      s.lead.position.z += 0.5 * smooth((p - 0.45) / 0.15) - 3.6;   // the commander walks ahead of his men
      s.lead.rotation.y = Math.PI + 1.15;   // 3/4 towards the lens, so his face reads while he looks up at the gate
      s.romans.forEach(g => { if (g.position.x < -2.5) g.visible = false; });   // the column next to the lens would block it
      if (p > 0.45) { u.arms[0].rotation.set(-1.2, 0, -0.5); u.arms[0].bend = -1.0; u.up.rotation.x = -0.15; }
      s.guards.forEach((g, i) => { const v = g.userData; v.face(i % 2 ? 'smug' : 'grin'); if (i === 1) wave(v, t, 0); else if (i === 2) { v.arms[0].hip = v.arms[1].hip = true; v.arms.forEach((a, k) => a.rotation.set(0, 0, (k ? 1 : -1) * 0.7)); } });
    } },
  { at: 7.50, set: 'nile', aim: { who: 'guide', d: [7.4, 6], yaw: [0.45, 0.15], pitch: [0.1, 0.06] },
    update(s, p, t) { s.animate(t, 0); const u = s.guide.userData; u.face(p < 0.5 ? 'smug' : 'smile'); if (p < 0.45) talk(u, t, 1); else { point(u, 0, 0.1, 0.9); u.head.rotation.y = -0.5; } } },
  { at: 10.60, set: 'throne', aim: { who: 'king', d: [7.2, 5.6], yaw: [0.3, 0.1], pitch: [0.2, 0.14] },
    update(s, p, t) { s.animate(t, p); } },
  { at: 14.95, set: 'nile', move: 1.4, cam: [[6, 3, 12], [-2, 6, 6], [0, 2, -12], [-4, 3, -16], 50],
    update(s, p, t) { s.animate(t, p); s.guide.visible = false; } },
  { at: 19.15, set: 'castle', aim: { who: 'knight', d: [7, 5.8], yaw: [0.35, 0.15], pitch: [-0.2, -0.16], fov: 52 },
    update(s, p, t) { s.collapse(0, t); s.build(t); } },
  { at: 20.90, set: 'uni', aim: { who: 'prof', d: [6.4, 5.4], yaw: [-0.2, 0.05], pitch: [0.36, 0.3] },
    update(s, p, t) { s.animate(t); } },
  { at: 22.70, set: 'castle', aim: { who: 'knight', d: [6.5, 10], yaw: [-0.45, -0.3], pitch: [-0.16, -0.06], fov: 52 },
    update(s, p, t) { s.collapse(smooth(p * 1.3), t); } },
  { at: 25.12, set: 'workshop', aim: { who: 'eng', d: [6.6, 5.4], yaw: [0.35, 0.1], pitch: [0.08, 0.08] },
    update(s, p, t) { s.animate(t); } },
  { at: 27.10, set: 'ocean', aim: { who: s => s.crew[1], d: [9, 7.5], yaw: [1.1, 0.85], pitch: [0.3, 0.24] },
    update(s, p, t) { s.animate(t); } },
  { at: 28.72, set: 'gates', aim: { who: s => s.egyptRows[10], d: [7.4, 5.8], yaw: [0.35, 0.1], pitch: [0.1, 0.04] },
    update(s, p, t) { s.defend(t); s.guards.forEach(g => g.userData.face('smug')); } },
  { at: 32.12, set: 'cairo', aim: { who: s => s.people[1], d: [5.6, 16], yaw: [0.35, -0.25], pitch: [0.04, 0.3], fov: 50 },
    update(s, p, t) { s.animate(t, 0); } },
  { at: 41.05, set: 'cairo', aim: { who: s => s.people[0], d: [7.2, 6], yaw: [-0.3, -0.1], pitch: [0.04, 0.1] },
    update(s, p, t) { s.animate(t, 0); } },
  { at: 44.78, set: 'cairo', cam: [[2, 1.4, 9], [3, 2.4, 5], [6, 10, -18], [6, 14, -18], 50], flash: p => p < 0.15 ? 0.5 * (1 - p / 0.15) : 0,
    update(s, p, t) { s.animate(t, smooth(p * 2)); } },
  { at: 47.70, set: 'palace', settle: true, cam: [[0.1, 2.9, 0.9], [0.3, 3.0, 3.1], [0, 1.15, -0.5], [0, 2.2, -1.8], 50],
    update(s, p, t) { s.animate(t, p); } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;

// One word on screen at a time, exactly when it is spoken (whisper timings of audio/voice.mp3)
const WORDS = [
  ['The', 0.00, 0.22],
  ['Roman', 0.22, 0.50],
  ['army', 0.50, 0.96],
  ['reaches', 0.96, 1.32],
  ['the', 1.32, 1.56],
  ['gates', 1.56, 1.72],
  ['of', 1.72, 1.98],
  ['Thebes', 1.98, 2.48],
  ['and', 2.48, 2.94],
  ['finds', 2.94, 3.22],
  ['them', 3.22, 3.44],
  ['guarded', 3.44, 3.76],
  ['by', 3.76, 3.98],
  ['an', 3.98, 4.18],
  ['empire', 4.18, 4.54],
  ['that', 4.54, 4.78],
  ['should', 4.78, 5.04],
  ['have', 5.04, 5.22],
  ['vanished', 5.22, 5.52],
  ['thousands', 5.52, 6.14],
  ['of', 6.14, 6.36],
  ['years', 6.36, 6.58],
  ['ago.', 6.58, 6.96],
  ['In', 7.56, 7.76],
  ['this', 7.76, 7.94],
  ['world,', 7.94, 8.28],
  ['ancient', 8.70, 8.92],
  ['Egypt', 8.92, 9.30],
  ['never', 9.30, 9.78],
  ['fell.', 9.78, 10.08],
  ['Its', 10.68, 10.86],
  ['pharaohs', 10.86, 11.30],
  ['adapted,', 11.30, 11.76],
  ['traded,', 12.18, 12.50],
  ['and', 12.76, 12.84],
  ['fought', 12.84, 13.14],
  ['their', 13.14, 13.36],
  ['way', 13.36, 13.58],
  ['through', 13.58, 13.82],
  ['every', 13.82, 14.24],
  ['age,', 14.24, 14.70],
  ['turning', 15.02, 15.20],
  ['the', 15.20, 15.38],
  ['Nile', 15.38, 15.70],
  ['into', 15.70, 15.94],
  ['the', 15.94, 16.14],
  ['heart', 16.14, 16.36],
  ['of', 16.36, 16.54],
  ['a', 16.54, 16.64],
  ['civilization', 16.64, 17.12],
  ['that', 17.12, 17.54],
  ['never', 17.54, 17.94],
  ['stopped', 17.94, 18.26],
  ['evolving.', 18.26, 18.74],
  ['While', 19.24, 19.44],
  ['Europe', 19.44, 19.72],
  ['builds', 19.72, 20.00],
  ['castles,', 20.00, 20.54],
  ['Egypt', 20.96, 21.24],
  ['builds', 21.24, 21.62],
  ['universities.', 21.62, 22.32],
  ['While', 22.78, 23.02],
  ['other', 23.02, 23.34],
  ['kingdoms', 23.34, 23.66],
  ['rise', 23.66, 24.06],
  ['and', 24.06, 24.36],
  ['collapse,', 24.36, 24.70],
  ['its', 25.20, 25.30],
  ['engineers', 25.30, 25.72],
  ['master', 25.72, 26.26],
  ['machines,', 26.26, 26.72],
  ['its', 27.18, 27.32],
  ['ships', 27.32, 27.56],
  ['cross', 27.56, 27.96],
  ['oceans,', 27.96, 28.42],
  ['and', 28.80, 28.84],
  ['its', 28.84, 29.00],
  ['armies', 29.00, 29.34],
  ['defend', 29.34, 29.68],
  ['a', 29.68, 29.86],
  ['kingdom', 29.86, 30.14],
  ['older', 30.14, 30.56],
  ['than', 30.56, 30.80],
  ['every', 30.80, 31.28],
  ['rival.', 31.28, 31.70],
  ['By', 32.20, 32.26],
  ['the', 32.26, 32.38],
  ['time', 32.38, 32.60],
  ['the', 32.60, 32.76],
  ['modern', 32.76, 33.06],
  ['world', 33.06, 33.30],
  ['arrives,', 33.30, 33.74],
  ['Cairo', 34.10, 34.36],
  ['is', 34.36, 34.54],
  ['not', 34.54, 34.84],
  ['a', 34.84, 35.00],
  ['relic', 35.00, 35.30],
  ['of', 35.30, 35.38],
  ['the', 35.38, 35.48],
  ['past.', 35.48, 35.78],
  ['It', 36.28, 36.40],
  ['is', 36.40, 36.58],
  ['a', 36.58, 36.70],
  ['global', 36.70, 37.16],
  ['capital,', 37.16, 37.76],
  ['its', 38.06, 38.18],
  ['monuments', 38.18, 38.58],
  ['standing', 38.58, 39.06],
  ['beside', 39.06, 39.38],
  ['towers', 39.38, 39.92],
  ['of', 39.92, 40.12],
  ['glass.', 40.12, 40.44],
  ['The', 41.14, 41.22],
  ['pyramids', 41.22, 41.68],
  ['are', 41.68, 41.78],
  ['no', 41.78, 41.98],
  ['longer', 41.98, 42.36],
  ['mysterious', 42.36, 42.94],
  ['tombs', 42.94, 43.46],
  ['in', 43.46, 43.56],
  ['a', 43.56, 43.62],
  ['forgotten', 43.62, 43.96],
  ['desert.', 43.96, 44.34],
  ['They', 44.86, 45.02],
  ['are', 45.02, 45.20],
  ['the', 45.20, 45.34],
  ['symbols', 45.34, 45.74],
  ['of', 45.74, 46.00],
  ['a', 46.00, 46.08],
  ['living', 46.08, 46.42],
  ['superpower.', 46.42, 47.20],
  ['And', 47.78, 48.22],
  ['somewhere', 48.22, 48.62],
  ['inside', 48.62, 49.02],
  ['its', 49.02, 49.26],
  ['royal', 49.26, 49.50],
  ['palace,', 49.50, 49.92],
  ['a', 50.36, 50.42],
  ['pharaoh', 50.42, 50.76],
  ['studies', 50.76, 51.10],
  ['a', 51.10, 51.30],
  ['map,', 51.30, 51.52],
  ['not', 52.08, 52.22],
  ['of', 52.22, 52.36],
  ['the', 52.36, 52.50],
  ['ancient', 52.50, 52.76],
  ['world,', 52.76, 53.18],
  ['but', 53.60, 53.78],
  ['of', 53.78, 53.88],
  ['the', 53.88, 54.00],
  ['stars.', 54.00, 54.38],
];
const CAPTIONS = WORDS.map(([word, a, b], i) => ({ word, t0: a, t1: Math.min(WORDS[i + 1]?.[1] ?? b + 0.4, b + 0.5) }));

// ---------------------------------------------------------------- drawing
const ease = p => 0.7 * p + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * clamp01(p)));   // near-constant speed, never at rest
const settle = p => 1 - (1 - clamp01(p)) ** 3;
const MOVE = 2.6;   // camera travel, x the from->to path (the references move about twice as fast)
const v3 = (a, b, k) => new THREE.Vector3(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));

function drawShot(i, T, target) {
  const s = SHOTS[i], set = SETS[s.set];
  const t = T - s.start, p = t / s.dur;
  set.reset();
  s.update(set, p, t);
  for (const g of GLINTS) g.scale.setScalar(g.userData.size * (0.55 + 0.45 * Math.abs(Math.sin(T * 3.1 + g.userData.phase))));
  for (const g of PEOPLE) {   // life on top of the shot's acting: breath, weight shift, looking about, blinks
    const u = g.userData, w = T * 2.2 + u.phase;
    u.head.rotation.z += Math.sin(w) * 0.06; u.head.rotation.x += Math.sin(w * 1.3) * 0.04;
    u.head.rotation.y += Math.sin(T * 0.7 + u.phase * 2.1) * 0.2 + Math.sin(T * 1.9 + u.phase) * 0.06;
    u.up.rotation.z += Math.sin(T * 0.9 + u.phase) * 0.04;
    u.torso.scale.set(1 + Math.sin(w * 1.6) * 0.03, 1 - Math.sin(w * 1.6) * 0.025, 1);
    if ((T + u.phase * 0.83) % 3.1 < 0.11 && !['shock', 'happy', 'worried'].includes(u.cur)) u.blink();
    u.arms.forEach((a, k) => {
      const sd = k ? 1 : -1, down = Math.abs(a.rotation.x) < 0.5 && Math.abs(a.rotation.z) < 0.6;
      if (a.hip) a.elbow.rotation.set(0, 0, -sd * 2.0);
      else a.elbow.rotation.set(a.bend ?? (down ? -0.22 : -0.35), 0, down && a.bend == null ? sd * 0.12 : 0);
      a.rotation.x += Math.sin(w * 1.1 + k) * 0.05;
      a.rotation.z += sd * Math.sin(w * 0.9 + k) * 0.03;
    });
  }
  if (s.aim) return aimShot(s, set, p, T, target);
  const [f0, t0_, lf, lt, fov] = s.cam, k = s.settle ? settle(p) : ease(p);
  const back = i % 3 === 2 && !s.settle && !s.cut, from = back ? t0_ : f0, to = back ? f0 : t0_;
  const m = s.settle ? 1 : s.move ?? MOVE;
  camera.position.copy(v3(from, to, 0.5 + (k - 0.5) * m));
  const sway = s.settle ? 1 - k : 1;
  camera.position.x += Math.sin(T * 1.7) * 0.07 * sway; camera.position.y += Math.sin(T * 2.3) * 0.05 * sway;
  const amp = s.shake ? s.shake(p) : 0;
  if (amp) camera.position.add(new THREE.Vector3(Math.sin(T * 61), Math.sin(T * 47), Math.sin(T * 53)).multiplyScalar(amp));
  // lens zoom: most shots push in, every third pulls out
  camera.fov = fov * (1 + (i % 3 === 2 ? 0.14 : -0.14) * (k - 0.5) * (s.settle ? 0 : 1)); camera.updateProjectionMatrix();
  camera.lookAt(v3(lf, lt, k));
  if ((s.turn ?? set.turn) !== false) faceCamera(set.scene);
  target.rp.scene = target.ao.scene = set.scene;
  renderer.shadowMap.needsUpdate = true;
  target.render();
}

for (const k of ['throne', 'uni', 'workshop', 'palace']) SETS[k].scene.traverse(o => { if (PEOPLE.some(g => g === o || g.getObjectById(o.id))) o.castShadow = false; });

// ---------------------------------------------------------------- acting
// walk cycle: legs swing, arms swing opposite, body bobs twice per cycle
function walk(u, t, k = 1, f = 7) {
  const s = Math.sin(t * f) * 0.5 * k;
  u.legs[0].rotation.x = s; u.legs[1].rotation.x = -s;
  u.arms[0].rotation.x = -s * 0.9; u.arms[1].rotation.x = s * 0.9;
  u.body.position.y = Math.abs(Math.cos(t * f)) * 0.06 * k;
}
// talking hand: forearm up, palm beats with the speech rhythm
function talk(u, t, arm = 1, k = 1) {
  const b = 0.5 + 0.5 * Math.sin(t * 4.6 + Math.sin(t * 1.7) * 2), a = u.arms[arm], sd = arm ? 1 : -1;
  a.rotation.set(-0.7 - 0.55 * b * k, 0, sd * (0.4 + 0.2 * b)); a.bend = -1.2 + 0.35 * b;
}
function point(u, arm = 1, lift = 0, side = 0.25) { const a = u.arms[arm], sd = arm ? 1 : -1; a.rotation.set(-1.45 - lift, 0, sd * side); a.bend = -0.08; }
function wave(u, t, arm = 0) { const a = u.arms[arm], sd = arm ? 1 : -1; a.rotation.set(0, 0, sd * (2.5 + Math.sin(t * 11) * 0.35)); a.bend = -0.4; }
function cheer(u, t) { u.arms.forEach((a, k) => { const sd = k ? 1 : -1; a.rotation.set(0, 0, sd * (2.7 + Math.sin(t * 9 + k) * 0.2)); a.bend = -0.2; }); u.body.position.y = Math.abs(Math.sin(t * 9)) * 0.1; }
function shieldEyes(u) { const a = u.arms[1]; a.rotation.set(-2.5, 0, 0.5); a.bend = -2.0; }
// percussive strike: held raised pose, then 2-3 frames down to contact (references: no slow wind-up)
function strike(t, period = 1.0) {
  const q = (t % period) / period;
  return { ang: q < 0.7 ? lerp(-0.6, -2.8, smooth(q / 0.7)) : q < 0.78 ? lerp(-2.8, -0.5, (q - 0.7) / 0.08) : -0.5, hit: q >= 0.78 ? (q - 0.78) / 0.22 : -1 };
}

// Camera locked on a figure's head: distance sets the head size (references: ~22-30 % of frame width),
// the head sits in the central column a little above mid-height; yaw/pitch/distance travel through the shot.
const _h = new THREE.Vector3();
function aimShot(s, set, p, T, target) {
  const a = s.aim, k = ease(p), fig = typeof a.who === 'function' ? a.who(set) : set[a.who];
  set.scene.updateMatrixWorld(true);
  fig.userData.head.getWorldPosition(_h);
  const d = lerp(a.d[0], a.d[1], 0.5 + (k - 0.5) * 1.7), yaw = lerp(a.yaw[0], a.yaw[1], k), pitch = lerp(...(a.pitch ?? [0.1, 0.1]), k), fov = a.fov ?? 45;
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(_h.x + Math.sin(yaw) * Math.cos(pitch) * d, _h.y + Math.sin(pitch) * d, _h.z + Math.cos(yaw) * Math.cos(pitch) * d);
  camera.position.x += Math.sin(T * 1.7) * 0.05; camera.position.y += Math.sin(T * 2.3) * 0.04;
  camera.lookAt(_h.x, _h.y - d * Math.tan(fov * Math.PI / 360) * 0.18 + (a.ly ? lerp(a.ly[0], a.ly[1], k) : 0), _h.z);   // head ~0.41 from the top
  if ((s.turn ?? set.turn) !== false) faceCamera(set.scene);
  target.rp.scene = target.ao.scene = set.scene;
  renderer.shadowMap.needsUpdate = true;
  target.render();
}

// 2.5D cut-out rule: figures turn towards the camera (faces stay readable), up to a 3/4 view
const _wp = new THREE.Vector3();
function faceCamera(scene) {
  for (const g of PEOPLE) {
    if (g.parent !== scene || !g.visible) continue;
    const u = g.userData;
    if (g.rotation.y !== u.turned) u.base = g.rotation.y;   // the shot re-set it this frame
    g.getWorldPosition(_wp);
    let d = Math.atan2(camera.position.x - _wp.x, camera.position.z - _wp.z) - u.base;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y = u.turned = u.base + d * 0.85;
  }
}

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

function seek(T) {
  window.lastT = T; renderer.info.reset();
  T = Math.min(Math.max(T, 0), DURATION - 1e-6);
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
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
  drawCaption(T);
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
window.READY = true;
