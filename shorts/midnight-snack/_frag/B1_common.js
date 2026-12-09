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
