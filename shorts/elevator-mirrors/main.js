// "Why Elevators Have Mirrors": a 60 s vertical Short in three.js.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const q = new URLSearchParams(location.search);
const RENDER = q.has('render');
const SCALE = parseFloat(q.get('scale') || '1');
const W = Math.round(720 * SCALE), H = Math.round(1280 * SCALE), FPS = 30;
const WPS = 2.9;          // narration pace, words per second (retime SHOTS[].dur to your voice-over)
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
renderer.shadowMap.autoUpdate = false;   // drawn once per shot frame, not again for every pass and mirror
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
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .8);
      c = (c - .5) * .98 + .5 - .03;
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
const FACE_KINDS = ['lidded', 'neutral', 'smile', 'happy', 'grin', 'shock', 'worried', 'smug'];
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
function person({ shirt = pick(SHIRTS), skin = pick(SKINS), hair = pick(HAIRS), coat = false, tie = null, hat = null, stache = false } = {}) {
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
    const piv = new THREE.Group(); piv.position.set(s * 0.22, 1.5, 0); up.add(piv);
    mesh(cyl(0.026, 0.36), null, { o: null, parent: piv, p: [0, -0.18, 0], mat: inkMat });
    const el = new THREE.Group(); el.position.set(0, -0.36, 0); piv.add(el); piv.elbow = el;
    mesh(sphere(0.026), null, { o: null, parent: el, mat: inkMat });
    mesh(cyl(0.026, 0.32), null, { o: null, parent: el, p: [0, -0.16, 0], mat: inkMat });
    piv.hand = mesh(sphere(0.052), null, { o: null, parent: el, p: [0, -0.33, 0], mat: inkMat });
    return piv;
  });
  const head = new THREE.Group(); head.position.set(0, 1.97, 0); head.scale.set(1.1, 1, 1); up.add(head);
  mesh(sphere(0.42), null, { o: 'thick', parent: head, mat: toonMat(skinHi, { ratio: 0.72 }) });
  const faceMat = new THREE.MeshBasicMaterial({ map: FACES.lidded, transparent: true, depthWrite: false });
  const face = new THREE.Mesh(sphere(0.424, Math.PI / 2 - 0.8, 1.6, Math.PI / 2 - 0.75, 1.5), faceMat);
  head.add(face);
  // painted hair cap: high fringe, side locks to eye level, covers the back of the head
  if (hair !== 'bald') mesh(sphere(0.44, 0, Math.PI * 2, 0, 1.75), null, { o: 'mid', parent: head, p: [0, 0.01, -0.02], r: [-0.72, 0, 0], mat: toonMat('#ffffff', { map: hairTex(hair), ratio: 0.8 }) });
  if (hat === 'top') { mesh(cyl(0.27, 0.5, 0.29), HATS.top, { parent: head, p: [0, 0.56, -0.03] }); mesh(cyl(0.46, 0.04), HATS.top, { parent: head, p: [0, 0.32, -0.03] }); }
  if (hat === 'bowler') { mesh(sphere(0.33, 0, Math.PI * 2, 0, Math.PI / 2), HATS.bowler, { parent: head, p: [0, 0.3, -0.03] }); mesh(cyl(0.46, 0.04), HATS.bowler, { parent: head, p: [0, 0.31, -0.03] }); }
  if (hat === 'cap') { mesh(sphere(0.45, 0, Math.PI * 2, 0, 1.0), HATS.cap, { parent: head, p: [0, 0.02, -0.02], s: [1, 0.85, 1] }); mesh(box(0.42, 0.04, 0.22, 0.02), HATS.cap, { parent: head, p: [0, 0.3, 0.36], r: [0.25, 0, 0] }); }
  if (stache) for (const sx of [-1, 1]) mesh(sphere(0.06), '#4a2e1c', { o: 'thin', parent: head, p: [sx * 0.055, -0.07, 0.405], s: [1.1, 0.42, 0.45], r: [0, 0, sx * 0.3] });
  g.userData = {
    arms, legs, head, torso, body,
    face(kind) { faceMat.map = FACES[kind]; },
    rest() {
      // rest pose: forearms angled in, hands together at the belly
      arms.forEach((a, i) => { a.rotation.set(0, 0, (i ? 1 : -1) * 0.12); a.hip = false; });
      body.position.y = 0;
      legs.forEach(l => l.rotation.set(0, 0, 0));
      head.rotation.set(0, 0, 0);
      faceMat.map = FACES.lidded;
    },
    sit() { legs.forEach(l => l.rotation.x = -Math.PI / 2); body.position.y = -(LEG - 0.9) * 0.92; },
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
let haloTex;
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
function mirror(parent, w, h, p, r = [0, 0, 0]) {
  const g = new THREE.Group(); g.position.set(...p); g.rotation.set(...r); parent.add(g);
  mesh(box(w + 0.24, h + 0.24, 0.1, 0.04), null, { parent: g, p: [0, 0, -0.06], mat: surf('#c9a24a', BRASS) });
  g.add(new Reflector(new THREE.PlaneGeometry(w, h), { textureWidth: Math.round(512 * SCALE), textureHeight: Math.round(512 * SCALE * h / w), color: '#c4cdd0' }));
  return g;
}

function dial(parent, p) {
  mesh(new THREE.CircleGeometry(0.47, 32, 0, Math.PI), null, { o: null, parent, p: [p[0], p[1], p[2] - 0.005], mat: new THREE.MeshBasicMaterial({ color: INK }) });
  mesh(new THREE.CircleGeometry(0.42, 32, 0, Math.PI), '#f4ecd2', { o: null, parent, p });
  const needle = new THREE.Group(); needle.position.set(p[0], p[1], p[2] + 0.01); parent.add(needle);
  const g = box(0.04, 0.38, 0.01, 0.01); g.translate(0, 0.19, 0);
  mesh(g, INK, { o: null, parent: needle });
  return needle;
}

const halo = canvasTex(128, 128, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,240,170,0.9)'); g.addColorStop(1, 'rgba(255,240,170,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
});

// ---------------------------------------------------------------- sets
const SETS = {};

SETS.street = (() => {
  const scene = new THREE.Scene();
  scene.add(gradientDome('#1d3a7a', '#e98a4f'));
  scene.fog = new THREE.Fog('#6a5070', 30, 140);
  lights(scene, '#ffcf9a', 1.0);
  mesh(box(200, 0.2, 200, 0.02), null, { o: null, parent: scene, p: [0, -0.1, 0], mat: surf('#ffffff', { map: panelTex('#4a4a55', '#2f2f38', 60, 60) }) });
  mesh(box(200, 0.25, 4, 0.04), '#9a958c', { o: null, parent: scene, p: [0, 0, 4] });
  seed = 41;
  const winTex = (wall, rx, ry) => {
    const t = canvasTex(128, 256, (c, w, h) => {
      c.fillStyle = wall; c.fillRect(0, 0, w, h);
      for (let y = 8; y < h - 8; y += 24) for (let x = 8; x < w - 8; x += 24) {
        c.fillStyle = rnd() < 0.45 ? '#ffd27a' : '#2b2f45'; c.fillRect(x, y, 14, 16);
        c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x, y + 16, 14, 2);
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t;
  };
  mesh(box(8, 60, 8, 0.1), null, { parent: scene, p: [0, 30, -10], mat: surf('#ffffff', { map: winTex('#8a5a44', 2, 12) }) });
  mesh(box(5, 4, 5, 0.1), '#6e4a3a', { parent: scene, p: [0, 62, -10] });
  mesh(new THREE.ConeGeometry(1.2, 9, 12), '#c9a24a', { parent: scene, p: [0, 68.5, -10] });
  for (const [x, z, h, c] of [[-12, -14, 18, '#5d6b7a'], [11, -12, 24, '#7a6b5d'], [-20, -24, 34, '#4d5566'], [21, -26, 14, '#6b5d7a'], [-6, -40, 40, '#55606e']])
    mesh(box(7, h, 7, 0.1), null, { parent: scene, p: [x, h / 2, z], mat: surf('#ffffff', { map: winTex(c, 2, h / 5) }) });
  for (const x of [-6.5, 6.5]) {
    mesh(cyl(0.08, 4.2), '#2b2f38', { parent: scene, p: [x, 2.1, 5.6] });
    lamp(scene, [x, 4.3, 5.6], '#ffcf80', 10, 10);
  }
  const car = (x, z, col) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    mesh(box(3.2, 0.7, 1.4, 0.2), null, { parent: g, p: [0, 0.75, 0], mat: surf(col, { roughness: 0.25, metalness: 0.3 }) });
    mesh(box(1.6, 0.7, 1.3, 0.15), null, { parent: g, p: [-0.2, 1.4, 0], mat: surf(col, { roughness: 0.25, metalness: 0.3 }) });
    for (const [wx, wz] of [[-1, 0.7], [1, 0.7], [-1, -0.7], [1, -0.7]]) mesh(cyl(0.35, 0.2), '#16161c', { parent: g, p: [wx, 0.35, wz], r: [Math.PI / 2, 0, 0] });
  };
  car(-9, 1.0, '#1f3a5f'); car(9.5, 0.4, '#6b1f24');
  mesh(box(7, 0.25, 1.6, 0.05), null, { parent: scene, p: [0, 3.4, -5.4], r: [0.35, 0, 0], mat: surf('#ffffff', { map: patternTex(6, 1, (c, w, h) => { c.fillStyle = '#9b1c2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#efe6d6'; c.fillRect(0, 0, w / 2, h); }) }) });
  label(scene, 'GRAND HOTEL\n42 FLOORS OF WAITING', 4.2, 1.0, [0, 4.6, -5.94], [0, 0, 0], '#1b1b22', '#f3c63c');
  mesh(new THREE.PlaneGeometry(5.6, 2.4), null, { o: null, parent: scene, p: [0, 1.4, -5.94], mat: new THREE.MeshBasicMaterial({ color: '#ffcf80' }) });
  const guy = person({ shirt: '#e2463f', hair: '#2a201b', tie: '#1d2f6b', hat: 'bowler', stache: true });
  scene.add(guy);
  return {
    scene, guy,
    reset() { guy.userData.rest(); guy.position.set(0, 0, 4); guy.rotation.set(0, 0, 0); },
    walk(t, x0, x1, p) {
      guy.position.x = lerp(x0, x1, p);
      guy.rotation.y = Math.sign(x1 - x0) * Math.PI / 2 * (1 - smooth((p - 0.5) / 0.3)) ;
      const s = Math.sin(t * 9) * 0.5 * (1 - smooth((p - 0.55) / 0.25));
      guy.userData.legs[0].rotation.x = s; guy.userData.legs[1].rotation.x = -s;
      guy.userData.arms[0].rotation.x = -s; guy.userData.arms[1].rotation.x = s;
    },
  };
})();

SETS.lobby = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2a1d16');
  const L = lights(scene, '#ffd9a0', 0.95);
  mesh(box(30, 0.2, 20, 0.02), null, { o: null, parent: scene, p: [0, -0.1, 2], mat: surf('#ffffff', { map: marbleTex('#efe6d6', '#3b2f2a', 15, 10), roughness: 0.22 }) });
  const wall = surf('#ffffff', { map: woodTex('#8a5a3c', '#4a2c18', 8, 2), roughness: 0.45 });
  const wain = surf('#ffffff', { map: woodTex('#5c3a24', '#2e1a0e', 10, 1), roughness: 0.4 });
  for (const [x, z, w, d] of [[0, -4.15, 30, 0.3], [0, 11.5, 30, 0.3], [-9, 2, 0.3, 20], [9, 2, 0.3, 20]]) {
    mesh(box(w, 8, d, 0.02), null, { o: null, parent: scene, p: [x, 4, z], mat: wall });
    mesh(box(w + (d > 1 ? 0.1 : 0), 1.2, d + (d > 1 ? 0 : 0.1), 0.02), null, { o: null, parent: scene, p: [x, 0.6, z], mat: wain });
  }
  mesh(box(30, 0.3, 20, 0.02), '#5a3a26', { o: null, parent: scene, p: [0, 6.6, 2] });
  for (let x = -8; x <= 8; x += 2) mesh(box(0.25, 0.3, 20, 0.03), '#3e2618', { o: null, parent: scene, p: [x, 6.35, 2] });
  for (let z = -3; z <= 10; z += 2) mesh(box(18, 0.3, 0.25, 0.03), '#3e2618', { o: null, parent: scene, p: [0, 6.35, z] });
  mesh(box(30, 0.25, 0.4, 0.05), '#c9a24a', { o: null, parent: scene, p: [0, 5.5, -3.95], mat: surf('#c9a24a', BRASS) });
  for (const x of [-4.1, -1.35, 1.35, 4.1]) lamp(scene, [x, 3.4, -3.7], '#ffc070', 4, 7);
  for (const [x, z] of [[-3, 1.5], [3, 1.5], [-3, 7], [3, 7]]) { lamp(scene, [x, 5.3, z], '#ffd08a', 8, 12); mesh(cyl(0.015, 1.1), INK, { o: null, parent: scene, p: [x, 5.9, z] }); }
  for (const x of [-7.6, 7.6]) plant(scene, [x, 0, -3.2]);
  const bench = new THREE.Group(); bench.position.set(-7.6, 0, 3); bench.rotation.y = Math.PI / 2; scene.add(bench);
  mesh(box(2.4, 0.12, 0.6, 0.04), null, { parent: bench, p: [0, 0.55, 0], mat: wain });
  mesh(box(2.4, 0.6, 0.1, 0.04), null, { parent: bench, p: [0, 0.95, -0.28], mat: wain });
  for (const x of [-1, 1]) mesh(box(0.1, 0.55, 0.5, 0.02), '#2b2b33', { parent: bench, p: [x, 0.27, 0] });
  // velvet rope barrier in the foreground
  const posts = [-3.6, -1.2, 1.2, 3.6];
  posts.forEach(x => { mesh(cyl(0.05, 1.0), null, { parent: scene, p: [x, 0.5, 3.6], mat: surf('#c9a24a', BRASS) }); mesh(sphere(0.09), null, { parent: scene, p: [x, 1.02, 3.6], mat: surf('#c9a24a', BRASS) }); });
  for (let i = 0; i < posts.length - 1; i++) {
    const a = posts[i], b = posts[i + 1];
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(a, 0.95, 3.6), new THREE.Vector3((a + b) / 2, 0.68, 3.6), new THREE.Vector3(b, 0.95, 3.6)]);
    mesh(new THREE.TubeGeometry(curve, 16, 0.04, 8), '#9b1c2e', { o: 'thin', parent: scene });
  }
  label(scene, 'PATIENCE\nTHIS WAY \u2192', 1.0, 0.55, [-7.6, 1.4, -3.94]);
  scene.fog = new THREE.Fog('#3a2618', 9, 26);
  // floor indicators over the doors: every lamp stuck on a high floor
  for (const x of [-2.6, 2.6]) for (let k = 0; k < 6; k++) mesh(sphere(0.06), null, { parent: scene, p: [x - 0.5 + k * 0.2, 3.95, -3.8], mat: new THREE.MeshBasicMaterial({ color: k === 5 ? '#ffb347' : '#5a4630' }) });
  // reception desk with a bell that does nothing
  const desk = new THREE.Group(); desk.position.set(6.4, 0, -0.5); desk.rotation.y = -Math.PI / 2; scene.add(desk);
  mesh(box(3.2, 1.15, 0.9, 0.05), null, { parent: desk, p: [0, 0.58, 0], mat: wain });
  mesh(box(3.4, 0.08, 1.05, 0.03), null, { parent: desk, p: [0, 1.19, 0], mat: surf('#c9a24a', BRASS) });
  mesh(sphere(0.13, 0, Math.PI * 2, 0, Math.PI / 2), null, { parent: desk, p: [0.6, 1.23, 0.1], mat: surf('#d8b65e', BRASS) });
  label(desk, 'RING FOR A\nFASTER LIFT\n(DOES NOTHING)', 1.1, 0.6, [-0.6, 0.65, 0.47]);
  // bellhop cart piled with luggage
  const cart = new THREE.Group(); cart.position.set(-5.6, 0, 1.4); cart.rotation.y = 0.5; scene.add(cart);
  mesh(box(1.4, 0.08, 0.8, 0.03), '#9b1c2e', { parent: cart, p: [0, 0.3, 0] });
  for (const x of [-0.65, 0.65]) mesh(cyl(0.035, 2.2), null, { parent: cart, p: [x, 1.35, 0], mat: surf('#c9a24a', BRASS) });
  mesh(cyl(0.035, 1.4), null, { parent: cart, p: [0, 2.45, 0], r: [0, 0, Math.PI / 2], mat: surf('#c9a24a', BRASS) });
  for (const x of [-0.6, 0.6]) for (const z of [-0.3, 0.3]) mesh(cyl(0.1, 0.06), '#1e1e24', { parent: cart, p: [x, 0.12, z], r: [Math.PI / 2, 0, 0] });
  [['#7a4b2a', 1.1, 0.5, 0.62], ['#2e5a8a', 0.9, 0.4, 1.06], ['#c0883a', 0.7, 0.35, 1.44], ['#5b2a4a', 0.5, 0.3, 1.76]].forEach(([c, w, h, y]) => {
    mesh(box(w, h, 0.5, 0.06), c, { parent: cart, p: [0, y, 0], r: [0, (y * 7) % 0.4 - 0.2, 0] });
    mesh(box(w + 0.02, 0.05, 0.52, 0.02), '#2a2018', { parent: cart, p: [0, y, 0] });
  });
  // standing ashtray and newspaper stand
  mesh(cyl(0.18, 0.9, 0.12), null, { parent: scene, p: [-4.6, 0.45, -3.2], mat: surf('#c9a24a', BRASS) });
  const news = new THREE.Group(); news.position.set(7.6, 0, 4.5); news.rotation.y = -Math.PI / 2; scene.add(news);
  mesh(box(1.2, 1.3, 0.5, 0.04), '#2a4a32', { parent: news, p: [0, 0.65, 0] });
  label(news, 'DAILY NEWS\nLIFT STILL\nCOMING', 1.0, 0.6, [0, 0.95, 0.26], [0, 0, 0], '#f1ece0');
  // framed paintings
  for (const [x, c] of [[-6.4, '#3d6a8a'], [6.4, '#8a4a3d']]) {
    mesh(box(1.4, 1.1, 0.08, 0.02), null, { parent: scene, p: [x, 3.3, -3.96], mat: surf('#c9a24a', BRASS) });
    mesh(box(1.2, 0.9, 0.05, 0.01), c, { parent: scene, p: [x, 3.3, -3.9] });
    mesh(sphere(0.22), '#f3d27a', { parent: scene, p: [x + 0.25, 3.45, -3.86], s: [1, 1, 0.2] });
  }
  // back and side walls, seen in the reverse shots: dusk windows, a revolving door, portraits
  for (const x of [-5.5, 5.5]) {
    mesh(box(2.2, 3.6, 0.15, 0.03), null, { parent: scene, p: [x, 3.2, 11.32], mat: surf('#c9a24a', BRASS) });
    mesh(box(1.9, 3.3, 0.05, 0.01), null, { o: null, parent: scene, p: [x, 3.2, 11.22], mat: new THREE.MeshBasicMaterial({ color: '#4a5d9a' }) });
    mesh(box(0.08, 3.3, 0.1, 0.01), '#2a2018', { parent: scene, p: [x, 3.2, 11.2] });
  }
  mesh(cyl(1.3, 3.2), null, { parent: scene, p: [0, 1.6, 11.2], mat: new THREE.MeshStandardMaterial({ color: '#9fb4d8', roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 }) });
  for (let k = 0; k < 4; k++) mesh(box(0.05, 3.1, 1.25, 0.01), '#c9a24a', { parent: scene, p: [Math.sin(k * Math.PI / 2) * 0.62, 1.6, 11.2 + Math.cos(k * Math.PI / 2) * 0.62], r: [0, k * Math.PI / 2, 0] });
  label(scene, 'EXIT\n(NOBODY LEAVES)', 1.4, 0.55, [0, 3.7, 11.32], [0, Math.PI, 0]);
  for (const [z, c] of [[-0.5, '#5a7a4a'], [4.5, '#7a5a8a']]) for (const x of [-8.82, 8.82]) {
    mesh(box(0.08, 1.3, 1.0, 0.02), null, { parent: scene, p: [x, 3.2, z], mat: surf('#c9a24a', BRASS) });
    mesh(box(0.05, 1.1, 0.8, 0.01), c, { parent: scene, p: [x - Math.sign(x) * 0.05, 3.2, z] });
    mesh(sphere(0.25), '#f4f0e6', { parent: scene, p: [x - Math.sign(x) * 0.08, 3.3, z], s: [0.2, 1, 1] });
  }
  // carpet runner towards the doors
  mesh(box(2.2, 0.03, 9, 0.01), '#7c1f2a', { o: null, parent: scene, p: [0, 0.015, 1.2] });
  const needles = [];
  for (const x of [-2.6, 2.6]) {
    mesh(box(2.2, 3.2, 0.2, 0.05), null, { parent: scene, p: [x, 1.6, -3.95], mat: surf('#c9a24a', BRASS) });
    for (const s of [-1, 1]) mesh(box(0.86, 2.8, 0.08, 0.02), null, { parent: scene, p: [x + s * 0.44, 1.42, -3.82], mat: surf('#d8b65e', BRASS) });
    needles.push(dial(scene, [x, 3.45, -3.83]));
  }
  label(scene, 'GOING UP\n(EVENTUALLY)', 1.8, 0.6, [0, 4.7, -3.98]);
  mesh(new THREE.CircleGeometry(0.36, 32), '#f4ecd2', { o: null, parent: scene, p: [0, 3.75, -3.97] });
  mesh(new THREE.RingGeometry(0.36, 0.42, 32), INK, { o: null, parent: scene, p: [0, 3.75, -3.97], mat: new THREE.MeshBasicMaterial({ color: INK }) });
  const hands = [0.28, 0.2].map(l => { const g = box(0.03, l, 0.01, 0.01); g.translate(0, l / 2, 0); return mesh(g, INK, { o: null, parent: scene, p: [0, 3.75, -3.96] }); });
  const mirrors = [[0, 1.6], [-5.6, 1.6], [5.6, 1.6]].map(([x, y]) => mirror(scene, 1.5, 2.6, [x, y, -3.98]));
  seed = 31;
  const crowd = [[-3.4, 0.4], [-2.2, 1.2], [-0.3, 0.0], [-1.4, 1.6], [1.6, 0.2], [2.8, 1.2], [3.6, 0.1], [-0.9, 2.6], [2.4, 2.6], [-2.9, 2.5]].map(([x, z], i) => {
    const pp = person(i === 2 ? { shirt: '#f2b632', hair: '#4a3226' } : { hat: pick([null, null, 'top', 'bowler', 'cap']), stache: rnd() < 0.35, tie: rnd() < 0.4 ? pick(['#9b1c2e', '#1d2f6b']) : null });
    pp.position.set(x, 0, z); pp.rotation.y = Math.PI + (rnd() - 0.5) * 0.5;
    pp.userData.ph = rnd() * 6; scene.add(pp); return pp;
  });
  return {
    scene, crowd, hero: crowd[2],
    reset() {
      restore(L);
      mirrors.forEach(m => { m.visible = false; m.position.y = 1.6; });
      crowd.forEach(pp => pp.userData.rest());
    },
    showMirrors(k = 1) { mirrors.forEach((m, i) => { m.visible = k > 0; m.position.y = 1.6 + (1 - smooth(k * 1.6 - i * 0.3)) * 5; }); },
    animate(t, mode) {
      this.turn = mode !== 'mirror';   // in front of the mirrors they look at themselves
      needles.forEach((n, i) => { n.rotation.z = 1.3 - ((t * 0.04 + i * 0.4) % 1.2) + Math.sin(t * 7 + i) * 0.03; });
      hands[0].rotation.z = -t * (mode === 'mirror' ? 3 : 0.6); hands[1].rotation.z = -t * (mode === 'mirror' ? 0.25 : 0.05);
      crowd.forEach((pp, i) => {
        const u = pp.userData, ph = u.ph;
        u.torso.rotation.z = Math.sin(t * 1.8 + ph) * 0.06;
        if (mode === 'mirror') {
          u.face(['smug', 'happy', 'grin', 'lidded'][i % 4]);
          u.head.rotation.set(-0.1, Math.sin(t * 2 + ph) * 0.35, Math.sin(t * 1.5 + ph) * 0.15);
          u.arms[i % 2].rotation.set(-2.5 + Math.sin(t * 6 + ph) * 0.25, 0, (i % 2 ? -1 : 1) * 0.5);
        } else {
          u.face(mode === 'angry' ? ['worried', 'shock', 'neutral'][i % 3] : ['lidded', 'worried', 'neutral'][i % 3]);
          u.head.rotation.set(-0.12 + Math.sin(t * 1.2 + ph) * 0.08, Math.sin(t * 0.9 + ph) * 0.3, 0);
          const pose = i % 4;
          // rest (hands at the belly), hands on hips, or pointing at the doors
          if (pose === 1 || pose === 3) u.arms.forEach((a, s) => { a.rotation.set(0, 0, (s ? 1 : -1) * 0.55); a.hip = true; });
          if (pose === 2) u.arms[1].rotation.set(-1.75 + Math.sin(t * 5 + ph) * 0.15, 0, 0.2);
          u.legs[1].rotation.x = -Math.max(0, Math.sin(t * (mode === 'angry' ? 14 : 9) + ph)) * 0.3;
          if (mode === 'angry' && i % 3 === 1) u.arms[1].rotation.set(-2.6 + Math.sin(t * 10 + ph) * 0.3, 0, -0.3);
        }
      });
    },
  };
})();

SETS.office = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1e2a22');
  lights(scene, '#ffe2b0', 0.95);
  mesh(box(20, 0.2, 14, 0.02), null, { o: null, parent: scene, p: [0, -0.1, 0], mat: surf('#ffffff', { map: patternTex(10, 7, (c, w, h) => {
    c.fillStyle = '#9a6a42'; c.fillRect(0, 0, w, h); c.strokeStyle = '#6e4a2c'; c.lineWidth = 3;
    for (let y = 0; y <= h; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  }) }) });
  mesh(box(20, 8, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 4, -3], mat: surf('#ffffff', { map: patternTex(14, 6, (c, w, h) => {
    c.fillStyle = '#3f6b4f'; c.fillRect(0, 0, w, h); c.fillStyle = '#4d7d5e'; for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 14, h);
  }) }) });
  label(scene, 'COMPLAINTS\nDEPARTMENT', 2.2, 0.8, [-2.2, 3.6, -2.83]);
  const city = canvasTex(256, 192, (c, w, h) => {
    seed = 3; const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#1b2a5a'); gr.addColorStop(1, '#e0844a');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 28) { const bh = lerp(60, 170, rnd()); c.fillStyle = '#20243a'; c.fillRect(x, h - bh, 24, bh);
      for (let y = h - bh + 8; y < h - 6; y += 14) for (let xx = x + 4; xx < x + 22; xx += 8) if (rnd() < 0.5) { c.fillStyle = '#ffd27a'; c.fillRect(xx, y, 4, 6); } }
  });
  mesh(box(1.9, 1.4, 0.12, 0.03), '#5c3820', { parent: scene, p: [2.4, 3.0, -2.84] });
  mesh(new THREE.PlaneGeometry(1.7, 1.2), null, { o: null, parent: scene, p: [2.4, 3.0, -2.77], mat: new THREE.MeshBasicMaterial({ map: city }) });
  const shelf = new THREE.Group(); shelf.position.set(-3.6, 0, -2.5); scene.add(shelf);
  const shelfWood = surf('#ffffff', { map: woodTex('#6e4424', '#3a200e', 1, 2) });
  mesh(box(2.2, 3.4, 0.6, 0.04), null, { parent: shelf, p: [0, 1.7, 0], mat: shelfWood });
  seed = 17;
  for (let r = 0; r < 4; r++) for (let x = -0.95; x < 0.9;) {
    const bw = lerp(0.08, 0.16, rnd()), bh = lerp(0.45, 0.62, rnd());
    mesh(box(bw, bh, 0.42, 0.01), pick(['#8e2a2a', '#2a4e8e', '#3f6b3a', '#c9a24a', '#5a3a6e', '#d8cfb8']), { o: 'thin', parent: shelf, p: [x + bw / 2, 0.35 + r * 0.8 + bh / 2, 0.12] });
    x += bw + 0.01;
  }
  const cabinet = mesh(box(0.9, 1.6, 0.7, 0.04), '#7d8592', { parent: scene, p: [3.9, 0.8, -2.3], mat: surf('#7d8592', { metalness: 0.5, roughness: 0.4 }) });
  for (const y of [-0.45, 0.05, 0.55]) mesh(box(0.3, 0.05, 0.05, 0.02), '#c9ccd2', { o: 'thin', parent: cabinet, p: [0, y, 0.37] });
  mesh(cyl(0.12, 0.04), '#2b2b33', { parent: scene, p: [1.3, 1.05, -0.2] });
  mesh(cyl(0.015, 0.45), '#c9a24a', { parent: scene, p: [1.3, 1.28, -0.2], mat: surf('#c9a24a', BRASS) });
  mesh(sphere(0.2, 0, Math.PI * 2, 0, Math.PI / 2), '#2f7a4a', { parent: scene, p: [1.3, 1.45, -0.1], s: [1.4, 0.7, 1], r: [0.3, 0, 0] });
  lamp(scene, [1.3, 1.38, -0.06], '#ffd08a', 3, 5);
  lamp(scene, [0, 4.6, 1], '#ffe2b0', 6, 10);
  mesh(box(1.6, 1.1, 0.1, 0.03), '#9fd0f0', { parent: scene, p: [2.4, 3.0, -2.82] });
  mesh(box(3.0, 0.15, 1.4, 0.04), '#7a4b2a', { parent: scene, p: [0, 0.95, 0] });
  for (const [x, z] of [[-1.35, -0.55], [1.35, -0.55], [-1.35, 0.55], [1.35, 0.55]]) mesh(box(0.12, 0.9, 0.12, 0.03), '#5c3820', { parent: scene, p: [x, 0.45, z] });
  mesh(box(0.8, 0.08, 0.7, 0.03), '#5c3820', { parent: scene, p: [0.4, 0.55, -1.0] });
  mesh(box(0.8, 1.2, 0.1, 0.03), '#5c3820', { parent: scene, p: [0.4, 1.1, -1.35] });
  const boss = person({ shirt: '#f4f6f8', hair: '#b8b8b8', tie: '#c0392b', stache: true });
  boss.userData.sit(); boss.position.set(0.4, -0.37, -0.95); scene.add(boss);
  const eng = person({ coat: true, shirt: '#3d7be0', hair: '#151515', hat: 'cap' }); eng.rotation.y = -0.6; scene.add(eng);
  const letterGeo = box(0.5, 0.025, 0.36, 0.01);
  const stack = Array.from({ length: 36 }, (_, i) => mesh(letterGeo, '#f6f1e4', { o: 'thin', parent: scene, p: [-0.75 + Math.sin(i * 2.1) * 0.05, 1.04 + i * 0.03, 0.1], r: [0, Math.sin(i * 1.7) * 0.4, 0] }));
  const falling = Array.from({ length: 10 }, () => mesh(letterGeo, '#f6f1e4', { o: 'thin', parent: scene }));
  const bulb = new THREE.Group(); bulb.position.set(0.4, 2.55, -0.95); scene.add(bulb);
  mesh(sphere(0.16), '#fff3a0', { parent: bulb, mat: new THREE.MeshBasicMaterial({ color: '#fff3a0' }) });
  mesh(cyl(0.08, 0.12), '#8a8a92', { parent: bulb, p: [0, -0.18, 0] });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false })); glow.scale.setScalar(1.3); bulb.add(glow);
  return {
    scene, boss, eng,
    reset() {
      boss.userData.rest(); boss.userData.sit(); eng.visible = false; bulb.visible = false;
      stack.forEach(m => m.visible = false); falling.forEach(m => m.visible = false);
    },
    letters(n, t, rain) {
      stack.forEach((m, i) => m.visible = i < n);
      falling.forEach((m, i) => {
        const a = (t * 0.9 + i / falling.length) % 1;
        m.visible = rain; m.position.set(-0.75 + Math.sin(i * 3) * 0.6, 4.2 - a * 3, 0.1 + Math.cos(i * 2) * 0.4);
        m.rotation.set(t * 3 + i, i, t * 2 + i);
      });
    },
    idea(k) { bulb.visible = k > 0; bulb.scale.setScalar(smooth(k * 1.5) * (1 + 0.08 * Math.sin(k * 40))); },
  };
})();

SETS.shaft = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0f1218');
  lights(scene, '#cfe0ff', 0.12);
  scene.fog = new THREE.Fog('#0b0d12', 6, 22);   // the one dark shot the refs always have
  const concrete = surf('#ffffff', { map: panelTex('#6b6f78', '#4a4e57', 2, 20) });
  mesh(box(4.4, 60, 0.3, 0.02), null, { o: null, parent: scene, p: [0, 28, -1.8], mat: concrete });
  for (const x of [-2.2, 2.2]) mesh(box(0.3, 60, 3.6, 0.02), null, { o: null, parent: scene, p: [x, 28, 0], mat: concrete });
  for (const x of [-1.45, 1.45]) mesh(box(0.14, 60, 0.14, 0.02), '#2e3138', { parent: scene, p: [x, 28, -1.2] });
  for (let y = 3; y < 50; y += 6) label(scene, `FLOOR ${Math.round(y / 3)}`, 0.9, 0.3, [-1.6, y, -1.64], [0, 0, 0], '#e8e2d0');
  label(scene, 'MAX SPEED:\nTHIS', 1.2, 0.6, [1.5, 5.6, -1.64]);
  for (let y = 2; y < 40; y += 6) lamp(scene, [-1.95, y, -1.0], '#ffb060', 1.4, 5);
  const cab = new THREE.Group(); scene.add(cab);
  mesh(box(2.2, 2.6, 2.2, 0.06), null, { parent: cab, p: [0, 1.3, 0], mat: surf('#ffffff', { map: panelTex('#b88a3a', '#7c5a22', 2, 2) }) });
  mesh(box(1.0, 0.6, 0.05, 0.02), '#ffe6a0', { parent: cab, p: [0, 1.7, 1.11], mat: new THREE.MeshBasicMaterial({ color: '#ffe6a0' }) });
  for (const x of [-0.3, -0.1, 0.1, 0.3]) mesh(cyl(0.02, 60), '#1b1d22', { o: null, parent: cab, p: [x, 32.6, -0.2] });
  const eng = person({ coat: true, shirt: '#3d7be0', hair: '#151515', hat: 'cap' });
  eng.position.set(0.2, 2.6, 0.2); cab.add(eng);
  lamp(cab, [-0.8, 2.8, 0.8], '#ffd08a', 4, 6);
  const weight = mesh(box(0.7, 1.4, 0.35, 0.04), '#3a3d44', { parent: scene, p: [1.5, 8, -1.45] });
  return {
    scene, cab, eng,
    reset() { eng.userData.rest(); cab.position.y = 0; },
    animate(t, y) {
      cab.position.y = y; weight.position.y = 9 - y;
      const u = eng.userData;
      // 'sorry, no': one palm up at the camera, the other hand on the hip
      u.arms[0].rotation.set(0.3, 0, -0.7);
      u.arms[1].rotation.set(-1.7 + Math.sin(t * 6) * 0.12, 0, 0.6 + Math.sin(t * 3) * 0.1);
      u.head.rotation.set(0, Math.sin(t * 1.3) * 0.2, Math.sin(t * 2) * 0.12);
      u.torso.rotation.z = Math.sin(t * 2) * 0.05;
    },
  };
})();

SETS.cab = (() => {   // everyone in the cab faces the mirror: no turning
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#14161c');
  lights(scene, '#fff3e0', 0.95);
  const steel = surf('#ffffff', { map: panelTex('#aab3bd', '#7d8792', 2, 2) });
  mesh(box(2.5, 0.1, 2.3, 0.02), '#4a4d55', { o: null, parent: scene, p: [0, -0.05, 0] });
  mesh(box(2.5, 0.1, 2.3, 0.02), null, { o: null, parent: scene, p: [0, 2.65, 0], mat: steel });
  mesh(box(1.2, 0.04, 0.8, 0.02), '#fffbe8', { o: null, parent: scene, p: [0, 2.59, 0], mat: new THREE.MeshBasicMaterial({ color: '#fffbe8' }) });
  for (const x of [-1.25, 1.25]) mesh(box(0.1, 2.7, 2.3, 0.02), null, { o: null, parent: scene, p: [x, 1.3, 0], mat: steel });
  mesh(box(2.5, 2.7, 0.1, 0.02), null, { o: null, parent: scene, p: [0, 1.3, -1.15], mat: steel });
  mirror(scene, 2.0, 1.6, [0, 1.6, -1.07]);
  mesh(cyl(0.03, 2.2), '#d7dde3', { parent: scene, p: [0, 0.95, -0.95], r: [0, 0, Math.PI / 2] });
  const pnl = mesh(box(0.06, 0.9, 0.4, 0.02), '#2e3138', { parent: scene, p: [1.18, 1.3, 0.6] });
  for (let i = 0; i < 8; i++) mesh(new THREE.CircleGeometry(0.045, 16), i === 5 ? '#ffd24a' : '#c8ccd2', { o: null, parent: pnl, p: [-0.035, 0.32 - (i >> 1) * 0.18, (i & 1 ? 0.08 : -0.08)], r: [0, -Math.PI / 2, 0], mat: new THREE.MeshBasicMaterial({ color: i === 5 ? '#ffd24a' : '#c8ccd2' }) });
  for (const x of [-1.6, 1.6]) mesh(box(0.9, 2.8, 0.2, 0.03), '#c9ced6', { parent: scene, p: [x, 1.4, 1.2] });
  mesh(box(4.2, 0.3, 0.2, 0.03), '#c9ced6', { parent: scene, p: [0, 2.85, 1.2] });
  mesh(box(20, 0.1, 10, 0.02), null, { o: null, parent: scene, p: [0, -0.06, 6.2], mat: surf('#ffffff', { map: panelTex('#6a6f7a', '#4c515c', 10, 5) }) });
  const hall = surf('#ffffff', { map: panelTex('#d9d2c4', '#a69d8c', 4, 2) });
  for (const x of [-6.05, 6.05]) mesh(box(9.6, 6, 0.2, 0.02), null, { o: null, parent: scene, p: [x, 3, 1.35], mat: hall });
  mesh(box(2.5, 3.0, 0.2, 0.02), null, { o: null, parent: scene, p: [0, 4.5, 1.35], mat: hall });
  // hallway the open doors look onto: back wall, ceiling, props (the mirror shows it, so it must not be a void)
  mesh(box(14, 6, 0.2, 0.02), null, { o: null, parent: scene, p: [0, 3, 8.5], mat: hall });
  mesh(box(14, 0.2, 7.4, 0.02), '#e8e2d4', { o: null, parent: scene, p: [0, 4.6, 4.9] });
  mesh(box(14, 0.9, 0.24, 0.02), null, { o: null, parent: scene, p: [0, 0.45, 8.45], mat: surf('#ffffff', { map: woodTex('#6e4424', '#3a200e', 8, 1) }) });
  label(scene, 'FLOOR 42\n(FINALLY)', 1.4, 0.6, [0, 2.6, 8.38], [0, Math.PI, 0]);
  for (const x of [-2.6, 2.6]) plant(scene, [x, 0, 7.8]);
  for (const x of [-4.2, 4.2]) { mesh(box(1.1, 2.4, 0.1, 0.02), '#7a4b2a', { parent: scene, p: [x, 1.2, 8.35] }); mesh(sphere(0.05), null, { parent: scene, p: [x - 0.4, 1.2, 8.28], mat: surf('#c9a24a', BRASS) }); }
  // wheelchair with its rider, facing the mirror
  lamp(scene, [0.6, 2.5, -0.6], '#fff3e0', 4, 5);
  lamp(scene, [0, 4.2, 6.5], '#ffd08a', 10, 14);
  const wc = new THREE.Group(); scene.add(wc);
  const chair = new THREE.Group(); chair.rotation.y = Math.PI; wc.add(chair);
  mesh(box(0.62, 0.08, 0.6, 0.03), '#2b2f3a', { parent: chair, p: [0, 0.58, 0] });
  mesh(box(0.62, 0.6, 0.06, 0.03), '#2b2f3a', { parent: chair, p: [0, 0.9, -0.3] });
  const wheels = [-1, 1].map(s => mesh(new THREE.TorusGeometry(0.32, 0.035, 10, 32), '#1c1e24', { parent: chair, p: [s * 0.37, 0.34, -0.05], r: [0, Math.PI / 2, 0] }));
  wheels.forEach(w => { for (let k = 0; k < 3; k++) mesh(box(0.02, 0.6, 0.02, 0.005), '#9aa0aa', { o: null, parent: w, r: [0, 0, k * Math.PI / 3] }); });
  for (const s of [-1, 1]) mesh(sphere(0.07), '#1c1e24', { parent: chair, p: [s * 0.24, 0.07, 0.32] });
  const rider = person({ shirt: '#43b36a', hair: '#7a4b2a' });
  rider.userData.sit(); rider.position.set(0, -0.3, 0.02); chair.add(rider);
  const other = person({ shirt: '#8e5bd6', hair: '#2a201b', tie: '#1d2f6b' });
  other.position.set(-0.55, 0, -0.2); other.rotation.y = Math.PI; scene.add(other);
  return {
    scene, wc, rider, other, turn: false,
    reset() { rider.userData.rest(); rider.userData.sit(); other.userData.rest(); other.visible = false; wc.visible = true; wc.position.set(0, 0, -0.1); },
    roll(t, z, spin) {
      wc.position.z = z;
      wheels.forEach(w => w.rotation.x = spin);
      const u = rider.userData;
      u.arms.forEach((a, s) => a.rotation.set(-0.5 + Math.sin(t * 4) * 0.2, 0, (s ? 1 : -1) * 0.35));
      u.head.rotation.set(-0.05, Math.sin(t * 1.4) * 0.15, 0);
    },
  };
})();

// ---------------------------------------------------------------- shots
// Each shot: set, narration line, camera move (always moving), and what happens.
// cam: [fromPos, toPos, fromLook, toLook, fov]
const SHOTS = [
  { set: 'street', text: 'In the 1900s, buildings suddenly got tall. Really tall.',
    cam: [[4.5, 1.4, 11], [2.2, 1.0, 8.6], [0, 4, -10], [0, 26, -10], 50],
    update(s, p, t) {
      s.walk(t, -3, 0.8, Math.min(1, p * 1.4));
      const u = s.guy.userData;
      u.face(p < 0.5 ? 'lidded' : 'shock');
      u.head.rotation.x = -0.7 * smooth((p - 0.45) / 0.3);
    } },
  { set: 'lobby', text: 'Which meant waiting for the elevator. A lot of waiting. People started complaining that the elevators were way too slow.',
    move: 1.3,
    cam: [[0, 3.4, 8.5], [0, 2.5, 4.4], [0, 2.2, -4], [0, 1.9, -4], 46],
    update(s, p, t) { s.animate(t, p < 0.45 ? 'wait' : 'angry'); } },
  { set: 'office', text: 'Building owners got so many angry letters, they called in the engineers.',
    cam: [[3.0, 2.4, 4.6], [1.4, 2.0, 3.4], [0, 1.5, -0.5], [0.3, 1.6, -0.5], 40],
    update(s, p, t) {
      s.letters(Math.round(36 * smooth(p * 1.3)), t, true);
      const u = s.boss.userData; u.face(p < 0.6 ? 'worried' : 'shock');
      u.arms.forEach((a, i) => a.rotation.set(-1.2 + Math.sin(t * 5 + i) * 0.4, 0, (i ? 1 : -1) * 0.6));
      const e = s.eng; e.visible = p > 0.55; e.position.set(lerp(4.5, 1.9, smooth((p - 0.55) / 0.35)), 0, 0.9);
      e.userData.face('grin');
    } },
  { set: 'shaft', text: 'But the engineers said: sorry, it cannot go any faster. Not safely.',
    cam: [[0.8, 0.8, 7.5], [-0.5, 3.0, 6.2], [0, 2.8, 0], [0, 4.8, 0], 48],
    update(s, p, t) { s.animate(t, p * 2.4); s.eng.userData.face(p < 0.55 ? 'lidded' : 'grin'); } },
  { set: 'office', text: 'Then somebody had a strange idea.',
    cam: [[1.6, 2.0, 2.6], [1.0, 1.95, 2.0], [0.4, 1.7, -0.95], [0.4, 1.85, -0.95], 44],
    update(s, p, t) {
      s.letters(36, t, false);
      const u = s.boss.userData; u.face(p < 0.4 ? 'lidded' : 'happy');
      u.head.rotation.x = -0.25 * smooth((p - 0.35) / 0.2);
      u.arms[1].rotation.set(-2.7 * smooth((p - 0.4) / 0.2), 0, -0.2);
      s.idea(clamp01((p - 0.4) / 0.6));
    } },
  { set: 'lobby', text: 'Put mirrors next to the elevators. People started fixing their hair, checking their teeth, judging their outfits.',
    move: 1.3,
    cam: [[-3.2, 3.3, 7.6], [0.4, 3.2, 4.9], [0, 2.4, -4], [0, 1.9, -4], 46],
    update(s, p, t) { s.showMirrors(clamp01(p * 3)); s.animate(t, p < 0.3 ? 'wait' : 'mirror'); } },
  { set: 'lobby', text: 'And the complaints almost stopped.', turn: true,   // mirrors are behind this camera
    cam: [[2.6, 2.3, -2.5], [0.6, 2.1, -2.3], [0, 1.9, 1.2], [-0.8, 1.9, 1.2], 50],
    update(s, p, t) { s.showMirrors(); s.animate(t, 'mirror'); } },
  { set: 'lobby', text: 'The elevator was not any faster. People were just busy looking at themselves.',
    cam: [[0, 2.9, 5.6], [0, 3.4, 8.2], [0, 2.0, -4], [0, 2.3, -4], 46],
    update(s, p, t) { s.showMirrors(); s.animate(t, 'mirror'); } },
  { set: 'cab', text: 'Today, the mirror inside the elevator also has a real job.', cut: true,
    cam: [[0.9, 1.9, 4.4], [0.3, 1.75, 3.2], [0, 1.4, -1], [0, 1.45, -1], 46],
    update(s, p, t) { s.roll(t, -0.1, 0); s.rider.userData.face('lidded'); } },
  { set: 'cab', text: 'If you use a wheelchair, it lets you see behind you as you back out.',
    cam: [[1.4, 1.8, 4.6], [2.1, 1.9, 5.4], [0, 1.4, -0.6], [0, 1.3, 0.6], 46],
    update(s, p, t) { const z = lerp(-0.1, 2.0, smooth(p * 1.2)); s.roll(t, z, z / 0.32); s.rider.userData.face('smile'); } },
  { set: 'cab', text: 'It also makes a tiny metal box feel twice as big.',
    cam: [[0.2, 1.9, 3.6], [0.7, 1.8, 2.6], [-0.2, 1.6, -1], [-0.3, 1.6, -1], 46],
    update(s, p, t) {
      s.wc.visible = false; const o = s.other; o.visible = true;
      o.userData.face('smug'); o.userData.head.rotation.set(-0.05, Math.sin(t * 2) * 0.3, Math.sin(t * 1.4) * 0.1);
      o.userData.arms[1].rotation.set(-2.5 + Math.sin(t * 5) * 0.2, 0, -0.4);
    } },
  { set: 'lobby', text: 'So next time you check yourself in an elevator mirror… it’s working.', settle: true,
    cam: [[1.6, 2.3, 2.8], [0.7, 2.15, 1.6], [-0.2, 1.95, -4], [-0.2, 1.95, -4], 40],
    update(s, p, t) {
      s.showMirrors(); s.animate(t, 'mirror');
      const u = s.hero.userData; u.face('smug');
      u.head.rotation.set(-0.05, 0.15 * Math.sin(t * 1.5) * (1 - p), 0);
    } },
];

let t0 = 0;
const CAPTIONS = [];
for (const s of SHOTS) {
  const words = s.text.split(/\s+/);
  s.dur ??= Math.max(2.2, words.length / WPS + 0.45);
  s.start = t0;
  const span = s.dur - 0.4, weights = words.map(w => w.length + 2), total = weights.reduce((a, b) => a + b, 0);
  let wt = t0 + 0.15;
  words.forEach((w, i) => { const d = span * weights[i] / total; CAPTIONS.push({ t0: wt, t1: wt + d, word: w }); wt += d; });
  t0 += s.dur;
}
const DURATION = t0;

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
  for (const g of PEOPLE) {   // breathing + head bob, on top of the shot's acting
    const u = g.userData, w = T * 2.2 + u.phase;
    u.head.rotation.z += Math.sin(w) * 0.05; u.head.rotation.x += Math.sin(w * 1.3) * 0.03;
    u.torso.scale.set(1 + Math.sin(w * 1.6) * 0.025, 1 - Math.sin(w * 1.6) * 0.02, 1);
    u.arms.forEach((a, k) => {
      const sd = k ? 1 : -1, down = Math.abs(a.rotation.x) < 0.35 && Math.abs(a.rotation.z) < 0.35;
      a.elbow.rotation.set(a.hip ? 0 : down ? -1.05 : -0.25, 0, a.hip ? -sd * 2.0 : down ? -sd * 0.75 : 0);
      a.rotation.x += Math.sin(w * 1.1 + k) * 0.06;
    });
  }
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

// ---------------------------------------------------------------- preview
if (!RENDER) {
  document.body.classList.add('preview');
  const fit = () => { stage.style.zoom = Math.min(1, (innerHeight - 60) / H); };
  fit(); addEventListener('resize', fit);
  const scrub = document.getElementById('scrub'), label = document.getElementById('time');
  let playing = true, T = 0, last = performance.now(), exporting = false;
  document.getElementById('play').onclick = () => { playing = !playing; };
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
      const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: FPS }, fastStart: 'in-memory' });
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
  scrub.oninput = () => { T = scrub.value * DURATION; };
  const loop = now => {
    if (playing) T = (T + (now - last) / 1000) % DURATION;
    last = now;
    if (!exporting) { seek(T); scrub.value = T / DURATION; label.textContent = T.toFixed(2) + ' / ' + DURATION.toFixed(2); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
} else {
  seek(0);
}
window.READY = true;
