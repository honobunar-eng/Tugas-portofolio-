// "Why Airplane Windows Are Round" — a 60 s vertical Short in three.js.
// Open index.html for a preview, or ?render to drive it frame by frame (see render.mjs).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
stage.appendChild(renderer.domElement);
const capCanvas = document.createElement('canvas');
capCanvas.width = W; capCanvas.height = H;
stage.appendChild(capCanvas);
const cctx = capCanvas.getContext('2d');

const rtA = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
const rtB = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
const mixMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: rtA.texture }, b: { value: rtB.texture }, k: { value: 0 }, flash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D a, b; uniform float k, flash; varying vec2 vUv;
    void main(){
      gl_FragColor = mix(texture2D(a, vUv), texture2D(b, vUv), k);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), flash);
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.0);
      c = (c - .5) * 1.22 + .5 - .08;
      vec2 v = (vUv - .5) * vec2(1., .8);
      c *= 1. - .4 * dot(v, v);
      gl_FragColor.rgb = clamp(c, 0., 1.);
    }`,
  depthTest: false, depthWrite: false,
});
const quadScene = new THREE.Scene();
quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mixMat));
const quadCam = new THREE.Camera();
const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 500);

// ---------------------------------------------------------------- materials & helpers
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = a => a[Math.floor(rnd() * a.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };

const grad = new THREE.DataTexture(new Uint8Array([45, 45, 45, 255, 150, 150, 150, 255, 255, 255, 255, 255]), 3, 1);
grad.minFilter = grad.magFilter = THREE.NearestFilter;
grad.needsUpdate = true;
let CLEAN = false;   // true while building characters: flat fill, not relit by the set
const toon = (color, extra = {}) => CLEAN ? new THREE.MeshBasicMaterial({ color, ...extra }) : new THREE.MeshToonMaterial({ color, gradientMap: grad, ...(CLEAN || extra.side ? {} : { map: GRAIN() }), ...extra });
const INK = '#17171f';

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
  fragmentShader: 'void main(){ gl_FragColor = vec4(0.0085, 0.0085, 0.013, 1.); }',
});
const OUT = { thin: outlineMat(2.6), mid: outlineMat(4.2), thick: outlineMat(6) };

function mesh(geo, color, { o = 'mid', parent, p, r, s, mat } = {}) {
  const m = new THREE.Mesh(geo, mat || toon(color));
  if (o) m.add(new THREE.Mesh(geo, OUT[o]));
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

const RR = new Map();
function roundRect(w, h, r) {
  const key = [w, h, r].map(v => v.toFixed(3)).join();
  if (RR.has(key)) return RR.get(key);
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  r = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  const geo = new THREE.ShapeGeometry(s, 10); RR.set(key, geo); return geo;
}

// A flat window: ink rim, bezel, glass. setRadius() reshapes it (square -> round).
function flatWindow(w, h, glassMat, bezel = null) {
  const g = new THREE.Group();
  const ink = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ color: INK }));
  const bz = bezel ? new THREE.Mesh(undefined, toon(bezel)) : null;
  const glass = new THREE.Mesh(undefined, glassMat);
  const pad = bezel ? 0.09 : 0;
  if (bz) { bz.position.z = 0.004; g.add(bz); }
  ink.position.z = 0.002; glass.position.z = 0.008;
  g.add(ink, glass);
  g.setRadius = r => {
    if (bz) { bz.geometry = roundRect(w + pad * 2 + 0.05, h + pad * 2 + 0.05, r + pad); }
    for (const [m, ww, hh, rr] of [[ink, w + 0.05, h + 0.05, r + 0.025], [glass, w, h, r]]) {
      m.geometry = roundRect(ww, hh, rr);
    }
    if (bz) { ink.position.z = 0.006; glass.position.z = 0.01; }
  };
  g.setRadius(0.03);
  return g;
}

// ---------------------------------------------------------------- faces
const FACE_KINDS = ['lidded', 'neutral', 'smile', 'happy', 'grin', 'shock', 'worried', 'smug'];
function drawFace(ctx, w, h, kind) {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = ctx.fillStyle = '#16161c';
  ctx.lineCap = ctx.lineJoin = 'round';
  const L = [96, 118], R = [160, 118];
  const dotEyes = (ry = 15) => { for (const [x, y] of [L, R]) { ctx.beginPath(); ctx.ellipse(x, y, 10, ry, 0, 0, 7); ctx.fill(); } };
  const brow = (dy, tilt) => {
    ctx.lineWidth = 6;
    for (const [x, y, s] of [[...L, -1], [...R, 1]]) { ctx.beginPath(); ctx.moveTo(x - 14, y - 30 + dy - s * tilt); ctx.lineTo(x + 14, y - 30 + dy + s * tilt); ctx.stroke(); }
  };
  ctx.lineWidth = 6;
  if (kind === 'neutral') { dotEyes(); ctx.beginPath(); ctx.moveTo(110, 172); ctx.lineTo(146, 172); ctx.stroke(); }
  if (kind === 'smile') { dotEyes(); ctx.beginPath(); ctx.arc(128, 150, 30, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke(); }
  if (kind === 'happy') {
    for (const [x, y] of [L, R]) { ctx.beginPath(); ctx.arc(x, y + 6, 13, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(98, 158); ctx.quadraticCurveTo(128, 206, 158, 158); ctx.closePath();
    ctx.fill(); ctx.fillStyle = '#e8586a'; ctx.beginPath(); ctx.ellipse(128, 180, 14, 7, 0, 0, 7); ctx.fill();
  }
  if (kind === 'grin') {
    dotEyes();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(94, 156, 68, 30, 12); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(96, 171); ctx.lineTo(160, 171);
    for (const x of [111, 128, 145]) { ctx.moveTo(x, 157); ctx.lineTo(x, 185); }
    ctx.stroke();
  }
  if (kind === 'shock') {
    for (const [x, y] of [L, R]) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 17, 0, 7); ctx.fill(); ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = '#16161c'; ctx.beginPath(); ctx.arc(x, y + 2, 6, 0, 7); ctx.fill();
    }
    brow(-6, -5);
    ctx.beginPath(); ctx.ellipse(128, 178, 15, 21, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8586a'; ctx.beginPath(); ctx.ellipse(128, 190, 9, 6, 0, 0, 7); ctx.fill();
  }
  const sweat = () => {
    ctx.save(); ctx.fillStyle = '#8fd3ff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(206, 58); ctx.quadraticCurveTo(222, 92, 206, 98); ctx.quadraticCurveTo(190, 92, 206, 58);
    ctx.fill(); ctx.stroke(); ctx.restore();
  };
  if (kind === 'lidded') {
    for (const [x, y] of [L, R]) {
      ctx.beginPath(); ctx.ellipse(x, y + 4, 10, 10, 0, 0, Math.PI); ctx.fill();
      ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x - 14, y + 2); ctx.lineTo(x + 14, y + 2); ctx.stroke();
    }
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(112, 170); ctx.quadraticCurveTo(128, 178, 144, 170); ctx.stroke();
  }
  if (kind === 'shock' || kind === 'worried') sweat();
  if (kind === 'worried') {
    dotEyes(13); brow(0, -6);
    ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(104, 176);
    for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(104 + i * 12 - 6, 176 + (i % 2 ? -7 : 7), 104 + i * 12, 176);
    ctx.stroke();
  }
  if (kind === 'smug') {
    for (const [x, y] of [L, R]) {
      ctx.beginPath(); ctx.ellipse(x, y + 3, 10, 11, 0, 0, Math.PI); ctx.fill();
      ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x - 14, y + 1); ctx.lineTo(x + 14, y + 1); ctx.stroke();
    }
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(108, 168); ctx.quadraticCurveTo(136, 180, 156, 158); ctx.stroke();
  }
}
const FACES = Object.fromEntries(FACE_KINDS.map(k => [k, canvasTex(256, 256, (c, w, h) => drawFace(c, w, h, k))]));

// ---------------------------------------------------------------- characters
const SKINS = ['#fbf8f2', '#f9f1e4', '#f6eadb'];
const SHIRTS = ['#3d7be0', '#e2463f', '#f2b632', '#43b36a', '#8e5bd6', '#f07c2b', '#2bb3b8', '#e65fa1'];
const HAIRS = ['#2a201b', '#4a3226', '#151515', '#7a4b2a', '#b8b8b8'];

function person({ shirt = pick(SHIRTS), skin = pick(SKINS), hair = pick(HAIRS), coat = false, tie = null } = {}) {
  CLEAN = true;
  const g = new THREE.Group();
  const legs = [-1, 1].map(s => {
    const piv = new THREE.Group(); piv.position.set(s * 0.09, 0.92, 0); g.add(piv);
    mesh(cyl(0.035, 0.9), INK, { o: null, parent: piv, p: [0, -0.45, 0] });
    mesh(box(0.13, 0.08, 0.24, 0.04), '#2b2b33', { o: 'thin', parent: piv, p: [0, -0.9, 0.05] });
    return piv;
  });
  mesh(cyl(0.035, 0.2), INK, { o: null, parent: g, p: [0, 1.6, 0] });
  const torso = mesh(new THREE.CapsuleGeometry(0.2, 0.42, 6, 16), coat ? '#f4f6f8' : shirt, { parent: g, p: [0, 1.2, 0] });
  if (tie) mesh(box(0.07, 0.34, 0.04, 0.02), tie, { o: 'thin', parent: torso, p: [0, 0.06, 0.2] });
  if (coat) mesh(box(0.12, 0.3, 0.04, 0.02), shirt, { o: 'thin', parent: torso, p: [0, 0.12, 0.19] });
  const arms = [-1, 1].map(s => {
    const piv = new THREE.Group(); piv.position.set(s * 0.21, 1.42, 0); g.add(piv);
    mesh(cyl(0.032, 0.62), INK, { o: null, parent: piv, p: [0, -0.31, 0] });
    piv.hand = mesh(sphere(0.065), skin, { o: 'thin', parent: piv, p: [0, -0.64, 0] });
    return piv;
  });
  const head = new THREE.Group(); head.position.set(0, 2.05, 0); g.add(head);
  mesh(sphere(0.42), skin, { o: 'thick', parent: head });
  const faceMat = new THREE.MeshBasicMaterial({ map: FACES.lidded, transparent: true, depthWrite: false });
  const face = new THREE.Mesh(sphere(0.424, Math.PI / 2 - 0.8, 1.6, Math.PI / 2 - 0.75, 1.5), faceMat);
  head.add(face);
  if (hair !== 'bald') mesh(sphere(0.435, 0, Math.PI * 2, 0, 0.85), hair, { o: 'mid', parent: head, p: [0, 0.01, -0.03], r: [-0.18, 0, 0] });
  g.userData = {
    arms, legs, head, torso,
    face(kind) { faceMat.map = FACES[kind]; },
    rest() {
      arms.forEach((a, i) => a.rotation.set(0, 0, (i ? 1 : -1) * 0.12));
      legs.forEach(l => l.rotation.set(0, 0, 0));
      head.rotation.set(0, 0, 0);
      faceMat.map = FACES.lidded;
    },
    sit() { legs.forEach(l => l.rotation.x = -Math.PI / 2); },
  };
  g.userData.rest();
  CLEAN = false;
  return g;
}

// ---------------------------------------------------------------- props
function makePlane() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  mesh(new THREE.CapsuleGeometry(1, 9, 10, 28), null, { parent: body, r: [0, 0, Math.PI / 2], mat: toon('#f5f5f1', { map: panelTex('#ffffff', '#b4b4ac', 6, 10) }) });
  for (const s of [1, -1]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.008, 1.008, 9.4, 28, 1, true, s > 0 ? Math.PI * 0.42 : Math.PI * 1.42, 0.22), toon('#1f4fa8', { side: THREE.DoubleSide }));
    band.rotation.z = Math.PI / 2; band.position.y = -0.02; body.add(band);
  }
  const nose = new THREE.Mesh(sphere(0.62, 0, Math.PI * 2, 0, 0.9), toon('#1f4fa8'));
  nose.rotation.z = -Math.PI / 2; nose.position.x = 5.0; nose.scale.setScalar(0.92); body.add(nose);
  for (const s of [1, -1]) {
    const cw = flatWindow(0.34, 0.2, new THREE.MeshBasicMaterial({ color: '#203559' }));
    cw.setRadius(0.05); cw.position.set(5.05, 0.5, s * 0.72); cw.rotation.set(0, s > 0 ? 0.75 : Math.PI - 0.75, 0); body.add(cw);
  }
  const wingMat = '#d9dbd7';
  for (const s of [1, -1]) {
    mesh(box(2.4, 0.16, 6.2, 0.07), wingMat, { parent: g, p: [0.2, -0.5, s * 3.6], r: [0, s * 0.32, 0] });
    mesh(cyl(0.34, 1.6), '#c9ccd2', { parent: g, p: [0.9, -0.5, s * 1.45], r: [0, 0, Math.PI / 2] });
    mesh(cyl(0.22, 0.05), INK, { o: null, parent: g, p: [1.72, -0.5, s * 1.45], r: [0, 0, Math.PI / 2] });
    mesh(box(1.3, 0.1, 2.2, 0.04), wingMat, { parent: g, p: [-4.9, 0.35, s * 1.5], r: [0, s * 0.35, 0] });
  }
  mesh(box(1.9, 2.1, 0.14, 0.06), wingMat, { parent: g, p: [-4.6, 1.6, 0], r: [0, 0, -0.45] });
  mesh(box(1.2, 0.4, 0.16, 0.06), '#1f4fa8', { o: null, parent: g, p: [-4.95, 2.35, 0], r: [0, 0, -0.45] });
  const winMat = new THREE.MeshBasicMaterial({ color: '#1b2c4d' });
  const windows = [];
  for (let i = 0; i < 13; i++) for (const s of [1, -1]) {
    const w = flatWindow(0.3, 0.38, winMat);
    w.position.set(-3.6 + i * 0.6, 0.28, s * 0.962);
    w.rotation.set(s * -0.28, s > 0 ? 0 : Math.PI, 0);
    body.add(w); windows.push(w);
  }
  g.userData = { body, setWindows: r => windows.forEach(w => w.setRadius(r)) };
  return g;
}

function cloud(parent, p, s) {
  const g = new THREE.Group(); g.position.set(...p); g.scale.setScalar(s); parent.add(g);
  for (const [x, y, z, r] of [[0, 0, 0, 1.2], [1.2, -0.2, 0.2, 0.9], [-1.2, -0.25, 0.1, 0.85], [0.5, 0.55, -0.2, 0.85], [-0.5, 0.4, 0.3, 0.75]])
    mesh(sphere(r), '#ffffff', { o: 'mid', parent: g, p: [x, y, z] });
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

function lights(scene, warm = '#fff3e0', k = 1) {
  const h = new THREE.HemisphereLight('#ffffff', '#5a6078', 0.9 * k);
  const d = new THREE.DirectionalLight(warm, 2.6 * k); d.position.set(4, 8, 6);
  scene.add(h, d);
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
const patternTex = (rx, ry, draw) => { const t = canvasTex(128, 128, draw); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t; };
const FABRIC = () => patternTex(4, 4, (c, w, h) => {
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#b8c4dc'; c.lineWidth = 3;
  for (let i = -w; i < w * 2; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.moveTo(i + h, 0); c.lineTo(i, h); c.stroke(); }
});

// Flat surfaces get panel seams and rivets, so they are not empty.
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


// ---------------------------------------------------------------- sets
const SETS = {};

SETS.sky = (() => {
  const scene = new THREE.Scene();
  scene.add(gradientDome('#1a4590', '#5fa3e2'));
  lights(scene, '#ffe6c8', 1.0);
  const plane = makePlane(); scene.add(plane);
  const clouds = [];
  seed = 11;
  const sea = patternTex(40, 40, (c, w, h) => {
    c.fillStyle = '#1d4f8f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3f7cc0'; c.lineWidth = 4;
    for (let y = 10; y < h; y += 32) { c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x / 10 + y) * 4); c.stroke(); }
  });
  mesh(new THREE.PlaneGeometry(600, 600), null, { o: null, parent: scene, p: [0, -45, 0], r: [-Math.PI / 2, 0, 0], mat: new THREE.MeshBasicMaterial({ map: sea }) });
  for (let i = 0; i < 44; i++) {
    const c = cloud(scene, [lerp(-60, 60, rnd()), lerp(-14, 6, rnd()), lerp(-45, -8, rnd()) * (i % 4 === 0 ? -0.35 : 1)], lerp(1.2, 3.2, rnd()));
    c.userData.x0 = c.position.x; clouds.push(c);
  }
  const smoke = [];
  for (let i = 0; i < 18; i++) smoke.push(mesh(sphere(0.5), '#5d5d66', { o: 'thin', parent: scene }));
  return {
    scene, plane, clouds, smoke,
    reset() {
      plane.position.set(0, 0, 0); plane.rotation.set(0, 0, 0);
      plane.userData.body.scale.set(1, 1, 1); plane.userData.setWindows(0.04);
      smoke.forEach(s => s.visible = false);
    },
    drift(t, speed = 7) { clouds.forEach(c => { c.position.x = ((c.userData.x0 - t * speed + 60) % 120 + 120) % 120 - 60; }); },
    smokeTrail(t, amount) {
      smoke.forEach((s, i) => {
        const age = ((t * 2.2 + i / smoke.length) % 1);
        s.visible = amount > 0.05;
        s.position.set(-5.5 - age * 9, 0.4 + age * 1.8, 0.4 + Math.sin(i * 3) * 0.5);
        s.position.applyEuler(plane.rotation); s.position.add(plane.position);
        s.scale.setScalar((0.4 + age * 1.8) * amount);
      });
    },
  };
})();

SETS.cabin = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1c1915');
  const L = lights(scene, '#ffd9a8', 0.85);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 18, 48, 1, true), toon('#ffffff', { side: THREE.BackSide, emissive: '#2a251c', map: panelTex('#e6dcc6', '#a99d84', 12, 3) }));
  tube.rotation.x = Math.PI / 2; scene.add(tube);
  label(scene, 'PLEASE REMAIN\nCALM-ISH', 1.8, 0.7, [0, 0.9, 8.95], [0, Math.PI, 0]);
  for (const z of [-9, 9]) mesh(new THREE.CircleGeometry(2.3, 48), null, { o: null, parent: scene, p: [0, 0, z], r: [0, z > 0 ? Math.PI : 0, 0], mat: toon('#ffffff', { map: panelTex('#d8cdb4', '#a99d84', 3, 3) }) });
  mesh(box(3.6, 0.1, 18, 0.02), null, { o: null, parent: scene, p: [0, -1.33, 0], mat: toon('#34477e', { map: patternTex(6, 30, (c, w, h) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#9aa6c8';
    for (let y = 8; y < h; y += 32) for (let x = 8; x < w; x += 32) { c.beginPath(); c.arc(x + (y % 64 ? 16 : 0), y, 6, 0, 7); c.fill(); }
  }) }) });
  mesh(box(0.55, 0.02, 18, 0.01), '#c34a4a', { o: null, parent: scene, p: [0, -1.27, 0] });
  for (const s of [1, -1]) {
    mesh(box(0.95, 0.5, 17.6, 0.08), '#f7f3ea', { parent: scene, p: [s * 1.6, 1.32, 0], r: [0, 0, s * 0.35] });
    mesh(box(0.06, 0.05, 17.6, 0.02), '#fff6c8', { o: null, parent: scene, p: [s * 1.13, 1.07, 0], mat: new THREE.MeshBasicMaterial({ color: '#fff6c8' }) });
  }
  const sky = canvasTex(128, 192, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#3e8fe6'); gr.addColorStop(1, '#cdefff');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff';
    for (const [x, y, r] of [[30, 130, 22], [55, 120, 26], [85, 132, 20], [100, 60, 14], [115, 66, 12]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  });
  const glassMat = new THREE.MeshBasicMaterial({ map: sky });
  const seatMat = toon('#2c63c4', { map: FABRIC() });
  const windows = [];
  const passengers = [];
  seed = 5;
  for (let row = 0; row < 12; row++) {
    const z = -7.2 + row * 1.25;
    for (const s of [1, -1]) {
      const w = flatWindow(0.4, 0.54, glassMat, '#ddd5c3');
      w.position.set(s * 2.235, 0.2, z + 0.1); w.rotation.y = -s * Math.PI / 2;
      scene.add(w); windows.push(w);
      for (const x of [0.92, 1.48]) {
        const seat = new THREE.Group(); seat.position.set(s * x, 0, z); scene.add(seat);
        mesh(box(0.52, 0.15, 0.52, 0.06), null, { parent: seat, p: [0, -0.84, 0], mat: seatMat });
        mesh(box(0.52, 0.82, 0.15, 0.07), null, { parent: seat, p: [0, -0.38, 0.26], mat: seatMat });
        mesh(box(0.34, 0.03, 0.22, 0.01), '#d9d2c2', { o: 'thin', parent: seat, p: [0, -0.48, 0.17], r: [0.15, 0, 0] });
        mesh(box(0.4, 0.2, 0.03, 0.01), '#f4f4f4', { o: null, parent: seat, p: [0, -0.07, 0.17] });
        if (rnd() < 0.62 && !(s < 0 && (row === 3 || (row === 4 && x > 1)))) {
          const pp = person(); pp.userData.sit();
          pp.scale.setScalar(0.62); pp.position.set(s * x, -1.36, z + 0.03);
          pp.rotation.y = Math.PI; scene.add(pp); passengers.push(pp);
          pp.userData.phase = rnd() * 6;
        }
      }
    }
  }
  // the hero: left window seat, row 4
  const hero = person({ shirt: '#f2b632', skin: SKINS[0], hair: '#4a3226' }); hero.userData.sit();
  hero.scale.setScalar(0.62); hero.position.set(-1.48, -1.36, -7.2 + 4 * 1.25 + 0.03); hero.rotation.y = Math.PI;
  scene.add(hero);
  return {
    scene, hero, passengers,
    emergency(k) { L.h.color.set('#ff5a4a'); L.d.color.set('#ff3b30'); L.h.intensity *= 1 - 0.75 * k; L.d.intensity *= 1 - 0.6 * k; },
    reset() {
      restore(L);
      windows.forEach(w => w.setRadius(0.035));
      for (const pp of [...passengers, hero]) { pp.userData.rest(); pp.userData.sit(); }
      hero.rotation.set(0, Math.PI, 0);
    },
    setWindows(r) { windows.forEach(w => w.setRadius(r)); },
    animate(t, mood) {
      for (const pp of passengers) {
        const ph = pp.userData.phase;
        pp.userData.face(typeof mood === 'function' ? mood(pp) : mood === 'smile' && ph > 3 ? 'lidded' : mood);
        pp.userData.head.rotation.set(Math.sin(t * 2.1 + ph) * 0.15, Math.sin(t * 1.6 + ph) * 0.4, Math.sin(t * 1.2 + ph) * 0.1);
        pp.userData.arms[0].rotation.x = -0.9 + Math.sin(t * 3 + ph) * 0.35;
        pp.userData.arms[1].rotation.x = -0.9 + Math.sin(t * 3.4 + ph) * 0.35;
        pp.userData.torso.rotation.z = Math.sin(t * 1.7 + ph) * 0.08;
      }
    },
  };
})();

SETS.panel = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1b2a50');
  lights(scene, '#ffffff', 1.0);
  const bp = patternTex(5, 3, (c, w, h) => {
    c.fillStyle = '#1b2d5c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3a5a9a'; c.lineWidth = 1;
    for (let i = 0; i <= w; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); }
    c.strokeStyle = '#7fa6e6'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(64, 64, 40, 14, 0, 0, 7); c.moveTo(24, 64); c.lineTo(104, 64); c.stroke();
    c.beginPath(); c.arc(40, 30, 10, 0, 7); c.moveTo(80, 100); c.lineTo(120, 100); c.lineTo(120, 88); c.stroke();
    c.fillStyle = '#7fa6e6'; c.font = '10px monospace'; c.fillText('SEC B-B', 70, 22); c.fillText('R 0.25', 8, 118);
  });
  mesh(new THREE.PlaneGeometry(90, 60), null, { o: null, parent: scene, p: [0, 0, -1.2], mat: new THREE.MeshBasicMaterial({ map: bp }) });
  const uniforms = { uR: { value: 0.04 }, uK: { value: 1 }, uT: { value: 0 }, uHeat: { value: 0 } };
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(6, 8), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float uR, uK, uT, uHeat; varying vec2 vUv;
      float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
      vec3 ramp(float x){ x = clamp(x, 0., 1.);
        return x < .5 ? mix(vec3(.2, .5, .95), vec3(1., .86, .2), x * 2.) : mix(vec3(1., .86, .2), vec3(.95, .16, .1), x * 2. - 1.); }
      void main(){
        vec2 p = (vUv - .5) * vec2(6., 8.), b = vec2(1., 1.35);
        float d = sdRR(p, b, uR);
        vec3 col = vec3(.64, .68, .74) - .05 * (vUv.y - .5);
        vec2 sm = abs(fract(p / vec2(1.5, 2.) + .5) - .5) * vec2(1.5, 2.);
        col *= 1. - .45 * smoothstep(.03, .0, min(sm.x, sm.y)) * step(.3, d);
        vec2 g = fract(p * 1.25) - .5;
        col = mix(col, vec3(.6, .64, .7), smoothstep(.09, .06, length(g)) * step(.3, d));
        float corner = exp(-length(abs(p) - b) * 3.2);
        float conc = .32 / (uR + .1);
        float s = (exp(-max(d, 0.) * 1.6) * .45 + corner * conc * .6) * uK;
        s += .09 * sin(d * 22. - uT * 9.) * exp(-max(d, 0.) * 1.4) * uK;
        col = mix(col, ramp(s), clamp(uHeat * (.2 + s), 0., .92));
        if (d < 0.) {
          vec2 gp = p / b;
          col = mix(vec3(.3, .6, .95), vec3(.68, .87, 1.), .5 + .5 * gp.y);
          col = mix(col, vec3(1.), smoothstep(.06, 0., abs(gp.x + gp.y * .6 - .25)) * .45);
        }
        float aa = fwidth(d) * 1.5;
        col = mix(col, vec3(.08), 1. - smoothstep(.04, .04 + aa, abs(d)));
        float e = max(abs(p.x) - 2.96, abs(p.y) - 3.96);
        col = mix(col, vec3(.08), smoothstep(-.02, 0., e));
        gl_FragColor = vec4(pow(col, vec3(2.2)), 1.);
      }`,
  }));
  scene.add(panel);
  label(scene, 'CORNERS:\nNOT GREAT', 1.3, 0.65, [-1.25, 2.15, 0.02], [0, 0, 0.06], '#e8e2d0');
  // crack: jagged ink segments growing out of the top-right corner
  const pts = [[1, 1.35], [1.24, 1.6], [1.33, 1.92], [1.66, 2.14], [1.8, 2.55], [2.18, 2.8], [2.3, 3.25], [2.62, 3.5]].map(([x, y]) => new THREE.Vector2(x, y));
  const crack = new THREE.Group(); crack.position.z = 0.03; scene.add(crack);
  const V = (x, y) => new THREE.Vector2(x, y);
  const lines = pts.slice(1).map((b, i) => [pts[i], b, i, 0.07 - i * 0.006]);
  for (const [a, b, order] of [[pts[0], V(1.45, 1.22), 0.3], [pts[0], V(0.9, 1.72), 0.6], [pts[1], V(1.55, 1.5), 1.4],
    [pts[2], V(1.08, 2.25), 2.5], [pts[3], V(1.98, 1.98), 3.4], [pts[4], V(2.25, 2.45), 4.5], [pts[5], V(2.0, 3.15), 5.5]])
    lines.push([a, b, order, 0.035]);
  const segs = lines.map(([a, b, order, w]) => {
    const len = a.distanceTo(b), geo = new THREE.PlaneGeometry(len, w); geo.translate(len / 2, 0, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: INK }));
    m.position.set(a.x, a.y, 0); m.rotation.z = Math.atan2(b.y - a.y, b.x - a.x); m.order = order;
    crack.add(m); return m;
  });
  const eng = person({ coat: true, shirt: '#3d7be0', skin: SKINS[2], hair: '#b8b8b8' });
  eng.scale.setScalar(2); eng.position.set(3.7, -4.6, 1.4); eng.rotation.y = -0.35; scene.add(eng);
  const glass = new THREE.Group(); eng.userData.arms[0].hand.add(glass);
  mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 24), INK, { o: null, parent: glass, p: [0, -0.18, 0.05] });
  mesh(cyl(0.022, 0.18), '#7a4b2a', { o: 'thin', parent: glass, p: [0, -0.02, 0.05] });
  return {
    scene, uniforms, eng,
    reset() { uniforms.uR.value = 0.04; uniforms.uK.value = 1; uniforms.uHeat.value = 0; this.crack(0); eng.visible = false; eng.userData.rest(); },
    crack(f) {
      const n = pts.length * clamp01(f);
      segs.forEach(s => { s.visible = n > s.order; s.scale.x = clamp01(n - s.order); });
    },
  };
})();

SETS.tank = (() => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1d2130');
  lights(scene, '#fff1d8', 0.85);
  mesh(box(60, 0.4, 40, 0.05), null, { o: null, parent: scene, p: [0, -0.2, 0], mat: toon('#666c7a', { map: panelTex('#ffffff', '#8d93a0', 30, 20) }) });
  for (const y of [3.2, 4.0, 6.5]) mesh(cyl(0.16, 60), '#7d8696', { parent: scene, p: [0, y, -8.4], r: [0, 0, Math.PI / 2] });
  for (const [x, z, h] of [[-11, -5, 1.2], [-9.6, -5.4, 0.8], [-10.2, -3.8, 1.0], [12, -4, 1.4], [13.3, -5.2, 0.9]])
    mesh(box(1.3, h, 1.3, 0.05), '#b0854f', { parent: scene, p: [x, h / 2, z], r: [0, x * 0.3, 0] });
  const sign = canvasTex(1024, 256, (c, w, h) => {
    c.fillStyle = '#f3c63c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1b1b22'; c.fillRect(0, 0, w, 18); c.fillRect(0, h - 18, w, 18);
    c.font = 'bold 120px Arial, Helvetica, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('WATER TANK 1954', w / 2, h / 2 + 6);
  });
  mesh(box(60, 20, 0.4, 0.05), null, { o: null, parent: scene, p: [0, 10, -9], mat: toon('#ffffff', { map: panelTex('#4b5266', '#2c3140', 14, 5) }) });
  mesh(new THREE.PlaneGeometry(10, 2.5), null, { o: null, parent: scene, p: [0, 8.6, -8.75], mat: new THREE.MeshBasicMaterial({ map: sign }) });
  label(scene, 'DO NOT\nSWIM', 1.6, 0.9, [-4.5, 3.6, 2.76], [0, 0, -0.05]);
  const water = new THREE.Mesh(box(15, 5, 5.4, 0.1), toon('#3fa3ff', { transparent: true, opacity: 0.42, depthWrite: false }));
  water.position.set(0, 2.7, 0); water.renderOrder = 2; scene.add(water);
  for (const [x, y, z, w, h, d] of [
    [0, 0.2, 2.75, 15.4, 0.3, 0.3], [0, 0.2, -2.75, 15.4, 0.3, 0.3], [0, 5.3, 2.75, 15.4, 0.3, 0.3], [0, 5.3, -2.75, 15.4, 0.3, 0.3],
    [7.6, 2.75, 2.75, 0.3, 5.4, 0.3], [-7.6, 2.75, 2.75, 0.3, 5.4, 0.3], [7.6, 2.75, -2.75, 0.3, 5.4, 0.3], [-7.6, 2.75, -2.75, 0.3, 5.4, 0.3],
    [0, 2.75, 2.75, 0.3, 5.4, 0.3], [0, 2.75, -2.75, 0.3, 5.4, 0.3],
    [7.6, 5.3, 0, 0.3, 0.3, 5.8], [-7.6, 5.3, 0, 0.3, 0.3, 5.8], [7.6, 0.2, 0, 0.3, 0.3, 5.8], [-7.6, 0.2, 0, 0.3, 0.3, 5.8],
  ]) mesh(box(w, h, d, 0.06), '#5b6678', { parent: scene, p: [x, y, z] });
  const plane = makePlane(); plane.scale.setScalar(0.58); plane.position.set(0, 2.7, 0); plane.rotation.y = 0.15; scene.add(plane);
  const bubbles = [];
  seed = 3;
  for (let i = 0; i < 26; i++) {
    const b = mesh(sphere(0.07), '#d8f1ff', { o: 'thin', parent: scene });
    b.userData = { x: lerp(-6.5, 6.5, rnd()), z: lerp(-2, 2.2, rnd()), ph: rnd() }; bubbles.push(b);
  }
  // pump with a cycle counter
  const pump = new THREE.Group(); pump.position.set(9.6, 0, 2.2); scene.add(pump);
  mesh(box(2.2, 2.6, 1.6, 0.12), '#d2493f', { parent: pump, p: [0, 1.3, 0] });
  let shown = -1;
  const counter = canvasTex(512, 256, (c, w, h, n = 0) => {
    c.fillStyle = '#121418'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7dff8a'; c.font = 'bold 54px Arial, Helvetica, sans-serif'; c.textAlign = 'center';
    c.fillText('CYCLES', w / 2, 80);
    c.font = 'bold 110px "Courier New", monospace'; c.fillText(String(n).padStart(5, '0'), w / 2, 200);
  });
  mesh(new THREE.PlaneGeometry(1.7, 0.85), null, { o: null, parent: pump, p: [0, 1.8, 0.81], mat: new THREE.MeshBasicMaterial({ map: counter }) });
  const needle = mesh(box(0.05, 0.45, 0.02, 0.01), INK, { o: null, parent: pump, p: [0, 0.75, 0.83] });
  mesh(new THREE.CircleGeometry(0.34, 32), '#f4f4f4', { o: null, parent: pump, p: [0, 0.75, 0.815] });
  mesh(cyl(0.18, 2.6), '#5b6678', { parent: scene, p: [8.3, 1.2, 2.2], r: [0, 0, Math.PI / 2] });
  const engs = [
    person({ coat: true, shirt: '#e2463f', skin: SKINS[1], hair: '#2a201b' }),
    person({ coat: true, shirt: '#43b36a', skin: SKINS[3], hair: '#151515' }),
  ];
  engs[0].position.set(-3.2, 0, 4.4); engs[0].rotation.y = 0.35;
  engs[1].position.set(4.6, 0, 4.6); engs[1].rotation.y = -0.4;
  engs.forEach(e => { e.scale.setScalar(1.15); scene.add(e); });
  const board = mesh(box(0.34, 0.46, 0.03, 0.02), '#c79a5b', { o: 'thin', parent: engs[0].userData.arms[1].hand, p: [0, -0.1, 0.12], r: [0.4, 0, 0] });
  mesh(new THREE.PlaneGeometry(0.26, 0.34), '#ffffff', { o: null, parent: board, p: [0, -0.02, 0.02] });
  return {
    scene, plane, engs,
    reset() { plane.userData.body.scale.set(1, 1, 1); plane.userData.setWindows(0.04); engs.forEach(e => e.userData.rest()); },
    animate(t, cycles) {
      const n = Math.floor(cycles);
      if (n !== shown) { shown = n; counter.redraw(n); }
      needle.rotation.z = Math.sin(t * 6) * 1.1;
      bubbles.forEach(b => { const a = (t * 0.25 + b.userData.ph) % 1; b.position.set(b.userData.x + Math.sin(t * 3 + b.userData.ph * 9) * 0.1, 0.4 + a * 4.6, b.userData.z); });
      engs.forEach((e, i) => { e.userData.head.rotation.set(Math.sin(t * 2.2 + i) * 0.12, Math.sin(t * 1.4 + i) * 0.35, 0); e.position.y = Math.abs(Math.sin(t * 3 + i)) * 0.06; e.userData.torso.rotation.z = Math.sin(t * 1.8 + i) * 0.1; });
    },
  };
})();

// ---------------------------------------------------------------- shots
// Each shot: set, narration line, camera move (always moving), and what happens.
// cam: [fromPos, toPos, fromLook, toLook, fov]
const SHOTS = [
  { set: 'sky', text: 'In 1954, the world’s first jet airliners started falling out of the sky.',
    cam: [[13, 3.5, 17], [7, 1.6, 12.5], [0, 0, 0], [0.5, -0.4, 0], 42],
    update(s, p, t) {
      s.drift(t, 8);
      const fall = smooth((p - 0.55) / 0.45);
      s.plane.position.set(fall * 1.2, Math.sin(t * 1.4) * 0.12 - fall * 2.2, 0);
      s.plane.rotation.set(0.05 * Math.sin(t), 0, -0.32 * fall);
      s.smokeTrail(t, fall);
    } },
  { set: 'cabin', text: 'It was fast, quiet, and it had big, almost square windows.',
    cam: [[0, 0.12, -8.6], [0, 0.02, -7.6], [0, -0.3, 0], [-0.2, -0.3, 0], 50],
    update(s, p, t) { s.animate(t, 'smile'); s.hero.userData.face('happy'); } },
  { set: 'cabin', text: 'Passengers loved the view.',
    move: 1.6,
    cam: [[-0.3, 0.05, -3.4], [-0.5, -0.02, -3.05], [-1.4, -0.2, -2.2], [-1.6, -0.12, -2.1], 46],
    update(s, p, t) {
      s.animate(t, 'smile');
      const h = s.hero.userData; h.face('happy');
      h.head.rotation.y = lerp(0.2, -0.75, smooth(p * 1.4));
      h.arms[0].rotation.set(-1.2, 0, -0.6);
    } },
  { set: 'sky', text: 'But up high, the cabin gets pumped full of air so you can breathe.',
    cam: [[2.2, 1.1, 5.4], [-0.8, 0.7, 4.4], [0.6, 0.1, 0], [-0.4, 0.15, 0], 44],
    update(s, p, t) {
      s.drift(t, 9);
      const k = 1 + 0.07 * smooth(p * 1.2);
      s.plane.userData.body.scale.set(1, k, k);
      s.plane.position.y = Math.sin(t * 1.4) * 0.05;
    } },
  { set: 'sky', text: 'That pushes the walls out like a balloon, and on landing, it lets go.',
    cam: [[-2, 2.2, 13.5], [2.5, 1.3, 11], [0, 0, 0], [0.4, 0, 0], 44],
    update(s, p, t) {
      s.drift(t, 7);
      const k = 1 + 0.09 * Math.max(0, Math.sin(t * 3.2)) ** 0.6;
      s.plane.userData.body.scale.set(1, k, k);
      s.plane.position.y = Math.sin(t * 1.4) * 0.1;
    } },
  { set: 'panel', text: 'Every single flight, the metal bends a tiny bit.',
    move: 1.6,
    cam: [[-0.9, -0.3, 10.2], [0.6, 0.3, 9.6], [0, 0, 0], [0.2, 0.2, 0], 42],
    update(s, p, t) { s.uniforms.uT.value = t; s.uniforms.uHeat.value = 0.25 + 0.35 * p; s.uniforms.uK.value = 0.6 + 0.4 * Math.sin(t * 5); } },
  { set: 'panel', text: 'And stress loves sharp corners.',
    cam: [[2.4, 2.6, 6.5], [1.5, 1.8, 4.2], [0.7, 1.0, 0], [1, 1.35, 0], 40],
    update(s, p, t) { s.uniforms.uT.value = t; s.uniforms.uHeat.value = 1; s.uniforms.uK.value = 0.85 + 0.25 * Math.sin(t * 6); } },
  { set: 'panel', text: 'The force piles up right at the tip, until a tiny crack starts to grow.',
    move: 3.4,
    cam: [[1.2, 1.5, 3.4], [2.0, 2.3, 3.9], [1, 1.35, 0], [1.7, 2.3, 0], 40],
    update(s, p, t) { s.uniforms.uT.value = t; s.uniforms.uHeat.value = 1; s.uniforms.uK.value = 1 + 0.2 * Math.sin(t * 7); s.crack(smooth((p - 0.35) / 0.6)); } },
  { set: 'cabin', text: 'Then one day, the crack wins.', cut: true,
    cam: [[0, 0.45, -7.8], [0, 0.4, -7.1], [-0.3, -0.1, 0], [-0.3, -0.1, 0], 52],
    shake: p => p < 0.45 ? 0 : 0.12 * (1 - (p - 0.45) * 0.6),
    flash: p => p < 0.62 ? 0 : 0.6 * (1 - (p - 0.62) / 0.38),
    update(s, p, t) {
      s.emergency(smooth((p - 0.4) / 0.15));
      s.animate(t, p < 0.45 ? 'neutral' : 'shock');
      s.hero.userData.face(p < 0.45 ? 'worried' : 'shock');
      if (p > 0.45) s.passengers.forEach(pp => { pp.userData.arms.forEach((a, i) => a.rotation.set(0, 0, (i ? 1 : -1) * 2.4)); });
    } },
  { set: 'tank', text: 'So engineers put a whole plane in a giant water tank,', cut: true,
    cam: [[-11, 6.2, 19], [-6.5, 4.6, 15.5], [0, 2.2, 0], [0.8, 2.4, 0], 44],
    update(s, p, t) {
      s.animate(t, 0);
      s.engs[0].userData.face('lidded'); s.engs[1].userData.face('smile');
      s.engs[0].userData.arms[1].rotation.set(-1.0, 0, 0.2);
    } },
  { set: 'tank', text: 'and pumped it up and down thousands of times.',
    cam: [[7.5, 3.2, 10], [4.2, 2.8, 8], [2.5, 2.2, 0], [1.2, 2.4, 0], 42],
    update(s, p, t) {
      s.animate(t, Math.round(3000 * p ** 1.6));
      const k = 1 + 0.07 * Math.max(0, Math.sin(t * 7));
      s.plane.userData.body.scale.set(1, k, k);
      s.engs[1].userData.face('grin'); s.engs[1].userData.arms[0].rotation.set(-1.3, 0, -0.3);
      s.engs[0].userData.face('lidded'); s.engs[0].userData.arms[1].rotation.set(-1.0, 0, 0.2);
    } },
  { set: 'panel', text: 'The cracks started at the window corners.',
    cam: [[5.2, -0.6, 9], [4.1, 0.1, 7.6], [1.6, 0.4, 0], [1.4, 1.1, 0], 44],
    update(s, p, t) {
      s.uniforms.uT.value = t; s.uniforms.uHeat.value = 0.7; s.crack(1);
      const e = s.eng; e.visible = true; e.userData.face('shock');
      e.userData.arms[0].rotation.set(-1.0, 0, -1.25);
      e.userData.head.rotation.y = 0.5 - 0.3 * smooth(p);
    } },
  { set: 'panel', text: 'So they rounded them off. A curve has no corner, so the stress flows smoothly around it.',
    move: 3.4,
    cam: [[-0.8, -0.3, 11.5], [0.6, 0.3, 9.6], [0, 0, 0], [0.1, 0.1, 0], 42],
    update(s, p, t) {
      s.uniforms.uT.value = t; s.uniforms.uK.value = 0.8 + 0.2 * Math.sin(t * 5);
      s.uniforms.uR.value = lerp(0.04, 0.95, smooth((p - 0.08) / 0.4));
      s.uniforms.uHeat.value = 0.9;
    } },
  { set: 'cabin', text: 'That’s why every plane window you’ve ever looked out of is round.',
    move: 1.6,
    cam: [[-0.25, 0.1, -3.45], [-0.55, 0.0, -3.0], [-1.45, -0.15, -2.2], [-1.75, -0.05, -2.05], 48],
    update(s, p, t) {
      s.setWindows(0.2); s.animate(t, 'smile');
      const h = s.hero.userData; h.face('smug');
      h.arms.forEach((a, i) => a.rotation.set(0, 0, (i ? 1 : -1) * 2.7));
      h.head.rotation.y = Math.sin(t * 0.8) * 0.12 - 0.15;
    } },
  { set: 'panel', text: 'Well… rounded. Please don’t tell the engineers.',
    settle: true,
    cam: [[1.4, -0.8, 7.6], [2.4, -0.5, 5.4], [3.0, -1.0, 1.4], [3.5, -0.8, 1.4], 42],
    update(s, p, t) {
      s.uniforms.uR.value = 0.95; s.uniforms.uHeat.value = 0.5; s.uniforms.uT.value = t;
      const e = s.eng; e.visible = true; e.rotation.y = -0.5;
      e.userData.face(p < 0.45 ? 'worried' : 'smug');
      e.userData.head.rotation.set(0, 0.15, p < 0.45 ? 0.15 : -0.1);
      e.userData.arms[0].rotation.set(-0.3, 0, -0.4);
    } },
];

// timing: each shot lasts as long as its line takes to say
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
  renderer.setRenderTarget(target);
  renderer.render(set.scene, camera);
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
        const c = { codec, width: W, height: H, bitrate: Math.round(2.5e6 * SCALE * SCALE), framerate: FPS };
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
