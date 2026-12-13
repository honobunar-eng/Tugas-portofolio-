// IMAGINER: procedural high-poly props (no downloads). imagine(THREE, RoundedBoxGeometry) -> { name: Group }.
// Every model stands on y = 0, is built in metres, and uses PBR materials with generated wood/fabric textures,
// so prop(name, parent, x, z, height) places it like a scanned model. `node imagine.mjs` critiques them.
export const IMAGINE_SERIAL = 'IM-1';
export function imagine(THREE, RBG) {
  const tex = (w, h, draw, rep = [1, 1]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(...rep); return t; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wood = (base, dark) => { const m = tex(2048, 2048, (g, w, h) => { const q = w / 512; g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++) { g.strokeStyle = dark + (0.05 + rnd() * 0.18) + ')'; g.lineWidth = (0.6 + rnd() * 2.2) * q; g.beginPath(); const y = rnd() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (rnd() - 0.5) * 18 * q, w * 0.7, y + (rnd() - 0.5) * 18 * q, w, y + (rnd() - 0.5) * 8 * q); g.stroke(); } });
    return new THREE.MeshStandardMaterial({ map: m, bumpMap: m, bumpScale: 0.6, roughness: 0.55, metalness: 0 }); };
  const fabric = (col, o = {}) => { const m = tex(1024, 1024, (g, w, h) => { const q = w / 256; g.fillStyle = col; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 3 * q) { g.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.05})`; g.fillRect(0, y, w, q); } for (let x = 0; x < w; x += 3 * q) { g.fillStyle = `rgba(255,255,255,${0.03 + rnd() * 0.04})`; g.fillRect(x, 0, q, h); } }, [3, 3]);
    return new THREE.MeshStandardMaterial({ map: m, bumpMap: m, bumpScale: 0.8, roughness: 0.95, ...o }); };
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...o });
  const add = (g, geo, m, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const rb = (w, h, d, r = 0.02, sg = 6) => new RBG(w, h, d, sg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
  const lathe = (pts, seg = 96) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const out = {};

  // ---- sofa: rounded frame, three seat cushions, three back cushions, two bolsters, turned feet
  const sofa = (col, w = 2.2) => { const g = new THREE.Group(), f = fabric(col), fw = wood('#7a5230', 'rgba(40,20,5,');
    add(g, rb(w, 0.28, 0.95, 0.06), f, [0, 0.3, 0]); add(g, rb(w, 0.62, 0.22, 0.09), f, [0, 0.6, -0.36]);
    for (const s of [-1, 1]) add(g, rb(0.22, 0.5, 0.95, 0.09), f, [s * (w / 2 - 0.11), 0.5, 0]);
    const cw = (w - 0.44) / 3; for (let i = 0; i < 3; i++) { add(g, rb(cw - 0.015, 0.17, 0.7, 0.07), f, [-w / 2 + 0.22 + cw * (i + 0.5), 0.52, 0.1]); add(g, rb(cw - 0.03, 0.42, 0.16, 0.07), f, [-w / 2 + 0.22 + cw * (i + 0.5), 0.78, -0.2], [-0.22, 0, 0]); }
    for (const s of [-1, 1]) add(g, new THREE.CapsuleGeometry(0.07, 0.3, 8, 24), fabric('#e9c46a'), [s * (w / 2 - 0.42), 0.78, 0.0], [0, 0, Math.PI / 2 * 0 + 0.4 * s]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, lathe([[0.001, 0], [0.03, 0], [0.04, 0.08], [0.05, 0.16], [0.001, 0.16]], 24), fw, [x * (w / 2 - 0.1), 0, z * 0.38]);
    return g; };
  out.imag_sofa = sofa('#d9a38f'); out.imag_sofa_teal = sofa('#6fa8a6', 2.4);
  // ---- armchair
  { const g = new THREE.Group(), f = fabric('#e4c27a'), fw = wood('#8a5a34', 'rgba(40,20,5,');
    add(g, rb(0.8, 0.26, 0.8, 0.07), f, [0, 0.3, 0]); add(g, rb(0.8, 0.6, 0.18, 0.08), f, [0, 0.6, -0.32], [-0.12, 0, 0]); for (const s of [-1, 1]) add(g, rb(0.14, 0.4, 0.8, 0.06), f, [s * 0.33, 0.48, 0]);
    add(g, rb(0.62, 0.14, 0.6, 0.06), f, [0, 0.5, 0.06]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, lathe([[0.001, 0], [0.025, 0], [0.04, 0.1], [0.05, 0.2], [0.001, 0.2]], 24), fw, [x * 0.32, 0, z * 0.32], [0, 0, 0.12 * x]);
    out.imag_armchair = g; }
  // ---- round coffee table: lathe top with a bevel, four turned legs, a lower shelf
  { const g = new THREE.Group(), fw = wood('#a06a3c', 'rgba(50,25,8,');
    add(g, lathe([[0.001, 0.4], [0.5, 0.4], [0.52, 0.41], [0.52, 0.44], [0.5, 0.455], [0.001, 0.455]], 384), fw); add(g, lathe([[0.001, 0.15], [0.4, 0.15], [0.4, 0.17], [0.001, 0.17]], 256), fw);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; add(g, lathe([[0.001, 0], [0.03, 0], [0.025, 0.1], [0.04, 0.2], [0.03, 0.3], [0.04, 0.4], [0.001, 0.4]], 96), fw, [Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36], [0.12 * Math.sin(a), 0, -0.12 * Math.cos(a)]); }
    out.imag_coffee_table = g; }
  // ---- bookshelf: carcass, 5 shelves, ~70 books of different sizes, a few leaning, small objects
  { const g = new THREE.Group(), fw = wood('#6b4426', 'rgba(25,12,3,'); const W = 1.2, H = 2.0, D = 0.34;
    for (const s of [-1, 1]) add(g, rb(0.05, H, D, 0.012), fw, [s * (W / 2 - 0.025), H / 2, 0]); add(g, rb(W, 0.04, D, 0.01), fw, [0, H - 0.02, 0]); add(g, rb(W - 0.1, H - 0.1, 0.02, 0.005), mat('#43301d', { roughness: 0.9 }), [0, H / 2, -D / 2 + 0.01]);
    const ys = [0.04, 0.42, 0.8, 1.18, 1.56]; ys.forEach((y, k) => { add(g, rb(W - 0.1, 0.035, D - 0.02, 0.008), fw, [0, y + 0.0175, 0.0]);
      let x = -W / 2 + 0.08; const end = W / 2 - 0.1; while (x < end - 0.04) { const bw = 0.025 + rnd() * 0.035, bh = 0.2 + rnd() * 0.15, bd = 0.2 + rnd() * 0.08; if (x + bw > end) break; if (k === 3 && rnd() < 0.12) { x += 0.12; continue; }
        const col = new THREE.Color().setHSL(rnd(), 0.35 + rnd() * 0.2, 0.55 + rnd() * 0.15); const lean = rnd() < 0.08 ? 0.25 : 0;
        add(g, rb(bw, bh, bd, 0.006, 3), mat(col, { roughness: 0.7 }), [x + bw / 2, y + 0.035 + bh / 2, 0.02], [0, 0, lean]); x += bw + 0.004; } });
    add(g, lathe([[0.001, 0], [0.04, 0], [0.06, 0.1], [0.04, 0.2], [0.05, 0.24], [0.001, 0.24]], 48), mat('#8fcdbd', { roughness: 0.2 }), [0.3, ys[4] + 0.035, 0.0]);
    add(g, new THREE.IcosahedronGeometry(0.07, 4), mat('#d8573c', { roughness: 0.4 }), [-0.35, ys[3] + 0.035 + 0.07, 0]);
    out.imag_bookshelf = g; }
  // ---- TV unit with doors and handles, a flat TV on a stand
  { const g = new THREE.Group(), fw = wood('#5a3a22', 'rgba(20,8,2,');
    add(g, rb(1.5, 0.5, 0.42, 0.02), fw, [0, 0.3, 0]); for (const s of [-1, 1]) { add(g, rb(0.7, 0.4, 0.02, 0.012), wood('#6a4529', 'rgba(20,8,2,'), [s * 0.36, 0.3, 0.215]); add(g, new THREE.CapsuleGeometry(0.01, 0.1, 6, 12), mat('#d9d2c0', { metalness: 0.8, roughness: 0.25 }), [s * 0.1, 0.3, 0.245], [0, 0, 0]); }
    for (const s of [-1, 1]) add(g, rb(0.05, 0.08, 0.38, 0.01), fw, [s * 0.7, 0.04, 0]);
    add(g, rb(0.5, 0.02, 0.2, 0.008), mat('#222'), [0, 0.56, 0]); add(g, rb(0.06, 0.06, 0.04, 0.01), mat('#222'), [0, 0.6, -0.02]);
    add(g, rb(1.2, 0.7, 0.05, 0.02), mat('#16181d', { roughness: 0.3, metalness: 0.4 }), [0, 0.98, -0.02]); add(g, new THREE.PlaneGeometry(1.14, 0.64), new THREE.MeshStandardMaterial({ color: '#0e1117', roughness: 0.05, metalness: 0.6 }), [0, 0.98, 0.008]);
    out.imag_tv_unit = g; }
  // ---- vase of flowers: a lathe vase (160 segments) with 9 stems, leaves and flower heads
  { const g = new THREE.Group(); add(g, lathe([[0.001, 0], [0.07, 0], [0.09, 0.05], [0.12, 0.14], [0.13, 0.22], [0.09, 0.32], [0.05, 0.38], [0.06, 0.42], [0.075, 0.44], [0.07, 0.445], [0.045, 0.43]], 160), mat('#cfe3e0', { roughness: 0.12, metalness: 0.05 }));
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, tilt = 0.18 + rnd() * 0.3, len = 0.4 + rnd() * 0.25, sx = Math.sin(a) * tilt, sz = Math.cos(a) * tilt; const st = add(g, new THREE.CylinderGeometry(0.004, 0.005, len, 8), mat('#4f8a3c'), [Math.sin(a) * tilt * len / 2, 0.42 + len / 2 * Math.cos(tilt), Math.cos(a) * tilt * len / 2], [sz, 0, -sx]);
      const col = ['#e8806a', '#f2c14e', '#f4f0e6', '#c58ad6'][i % 4], top = [Math.sin(a) * tilt * len, 0.42 + len * Math.cos(tilt), Math.cos(a) * tilt * len];
      for (let p = 0; p < 7; p++) { const pa = p / 7 * Math.PI * 2; add(g, new THREE.SphereGeometry(0.03, 10, 8), mat(col, { roughness: 0.7 }), [top[0] + Math.cos(pa) * 0.035, top[1], top[2] + Math.sin(pa) * 0.035], [0, 0, 0], [1, 0.45, 1]); }
      add(g, new THREE.SphereGeometry(0.022, 12, 10), mat('#e9b53a'), top); add(g, new THREE.SphereGeometry(0.05, 10, 8), mat('#5d9a45', { roughness: 0.8 }), [top[0] * 0.5, 0.42 + len * 0.5, top[2] * 0.5], [0, 0, 0], [1.6, 0.25, 0.8]); }
    out.imag_vase = g; }
  // ---- floor lamp: weighted base, pole, pleated shade (96 pleats)
  { const g = new THREE.Group(), br = mat('#c9a45a', { metalness: 0.85, roughness: 0.28 });
    add(g, lathe([[0.001, 0], [0.18, 0], [0.19, 0.02], [0.15, 0.04], [0.02, 0.06], [0.001, 0.06]], 64), br); add(g, new THREE.CylinderGeometry(0.014, 0.014, 1.3, 16), br, [0, 0.7, 0]);
    const pts = []; for (let i = 0; i <= 192; i++) { const t = i / 192, r = 0.17 + 0.14 * (1 - t) + (i % 2 ? 0.006 : 0); pts.push([r, t * 0.3]); } add(g, lathe(pts, 192), mat('#f4e6c2', { roughness: 0.9, side: THREE.DoubleSide, emissive: '#7a5a20', emissiveIntensity: 0.35 }), [0, 1.25, 0]);
    add(g, new THREE.SphereGeometry(0.05, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff1c8' }), [0, 1.32, 0]); out.imag_floor_lamp = g; }
  // ---- street lamp
  { const g = new THREE.Group(), m = mat('#2f3a40', { metalness: 0.7, roughness: 0.4 });
    add(g, lathe([[0.001, 0], [0.16, 0], [0.16, 0.12], [0.1, 0.22], [0.07, 0.5], [0.05, 0.8], [0.05, 3.6], [0.001, 3.6]], 512), m);
    add(g, new THREE.TorusGeometry(0.4, 0.035, 12, 32, Math.PI / 2), m, [0.4, 3.6, 0], [0, 0, Math.PI / 2]); add(g, lathe([[0.001, 0], [0.22, 0], [0.26, 0.1], [0.2, 0.22], [0.001, 0.26]], 192), m, [0.62, 3.9, 0], [0, 0, Math.PI]);
    add(g, new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff0c0' }), [0.62, 3.78, 0]); out.imag_street_lamp = g; }
  // ---- fire hydrant
  { const g = new THREE.Group(), m = mat('#d9553f', { roughness: 0.45 });
    add(g, lathe([[0.001, 0], [0.18, 0], [0.18, 0.04], [0.13, 0.06], [0.13, 0.5], [0.15, 0.54], [0.15, 0.6], [0.1, 0.66], [0.05, 0.68], [0.001, 0.7]], 512), m); for (const s of [-1, 1]) { add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.14, 96), m, [s * 0.17, 0.4, 0], [0, 0, Math.PI / 2]); add(g, new THREE.CylinderGeometry(0.065, 0.065, 0.03, 32), mat('#9a3a2a', { metalness: 0.5 }), [s * 0.25, 0.4, 0], [0, 0, Math.PI / 2]); }
    add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.08, 32), m, [0, 0.4, 0.15], [Math.PI / 2, 0, 0]); out.imag_hydrant = g; }
  // ---- trash can: ribbed lathe body, rim, domed lid, handle
  { const g = new THREE.Group(), m = mat('#8c98a0', { metalness: 0.8, roughness: 0.35 }); const pts = [[0.001, 0.0]]; for (let i = 0; i <= 40; i++) pts.push([0.26 + (i % 2 ? 0.008 : 0) + 0.02 * i / 40, 0.02 + i / 40 * 0.7]); pts.push([0.29, 0.74], [0.001, 0.74]);
    add(g, lathe(pts, 96), m); add(g, lathe([[0.001, 0.78], [0.1, 0.76], [0.28, 0.73], [0.3, 0.71], [0.3, 0.74], [0.2, 0.8], [0.001, 0.85]].reverse(), 96), m); add(g, new THREE.TorusGeometry(0.05, 0.012, 12, 24, Math.PI), m, [0, 0.85, 0]); out.imag_trash_can = g; }
  // ---- planter with a shrub of ~200 leaf blobs
  { const g = new THREE.Group(), fw = wood('#8a6a44', 'rgba(30,15,5,'); add(g, rb(1.0, 0.4, 0.4, 0.03), fw, [0, 0.2, 0]); add(g, new THREE.BoxGeometry(0.92, 0.02, 0.32), mat('#3b2a1c', { roughness: 1 }), [0, 0.39, 0]);
    for (let i = 0; i < 220; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.42, x = Math.cos(a) * r * 1.1, z = Math.sin(a) * r * 0.3, y = 0.42 + rnd() * 0.45 * (1 - r / 0.55); add(g, new THREE.IcosahedronGeometry(0.06 + rnd() * 0.05, 2), mat(new THREE.Color().setHSL(0.27 + rnd() * 0.06, 0.45, 0.32 + rnd() * 0.14), { roughness: 0.85 }), [x, y, z], [rnd() * 3, rnd() * 3, 0], [1, 0.6, 1]); }
    out.imag_planter = g; }
  // ---- stove: body, 4 burner rings + cast grates, knobs, oven door with a window and handle
  { const g = new THREE.Group(), steel = mat('#d7dbde', { metalness: 0.75, roughness: 0.3 }), blk = mat('#1b1d21', { roughness: 0.5 });
    add(g, rb(0.76, 0.9, 0.66, 0.015), steel, [0, 0.45, 0]); add(g, rb(0.74, 0.03, 0.64, 0.01), blk, [0, 0.915, 0]);
    for (const [x, z, r] of [[-0.18, -0.15, 0.09], [0.18, -0.15, 0.07], [-0.18, 0.15, 0.07], [0.18, 0.15, 0.1]]) { add(g, new THREE.TorusGeometry(r, 0.012, 12, 48), mat('#444'), [x, 0.945, z], [Math.PI / 2, 0, 0]); add(g, new THREE.TorusGeometry(r * 0.55, 0.008, 10, 36), mat('#333'), [x, 0.945, z], [Math.PI / 2, 0, 0]); for (let k = 0; k < 4; k++) add(g, new THREE.BoxGeometry(r * 2.6, 0.012, 0.012), mat('#222'), [x, 0.965, z], [0, k * Math.PI / 4, 0]); }
    for (let i = 0; i < 5; i++) add(g, lathe([[0.001, 0], [0.025, 0], [0.028, 0.025], [0.001, 0.03]], 32), blk, [-0.24 + i * 0.12, 0.8, 0.335], [Math.PI / 2, 0, 0]);
    add(g, rb(0.62, 0.5, 0.03, 0.012), blk, [0, 0.4, 0.335]); add(g, new THREE.PlaneGeometry(0.46, 0.3), new THREE.MeshStandardMaterial({ color: '#2a2f3a', roughness: 0.05, metalness: 0.6 }), [0, 0.38, 0.352]); add(g, new THREE.CylinderGeometry(0.012, 0.012, 0.56, 16), steel, [0, 0.68, 0.37], [0, 0, Math.PI / 2]);
    out.imag_stove = g; }
  // ---- picture frame: four bevelled rails, mat, and a painted abstract (own texture)
  { const g = new THREE.Group(), fw = wood('#b08a4c', 'rgba(50,30,8,'), W = 0.8, H = 0.6, t = 0.05;
    add(g, rb(W, t, 0.04, 0.012), fw, [0, H / 2 - t / 2, 0]); add(g, rb(W, t, 0.04, 0.012), fw, [0, -H / 2 + t / 2, 0]); for (const s of [-1, 1]) add(g, rb(t, H - 2 * t, 0.04, 0.012), fw, [s * (W / 2 - t / 2), 0, 0]);
    add(g, new THREE.PlaneGeometry(W - 2 * t, H - 2 * t), mat('#f4efe4'), [0, 0, -0.005]);
    const art = new THREE.MeshStandardMaterial({ map: tex(256, 192, (c, w, h) => { const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#f2a65a'); gr.addColorStop(1, '#4a8a92'); c.fillStyle = gr; c.fillRect(0, 0, w, h); c.fillStyle = '#f4efe4'; c.beginPath(); c.arc(w * 0.68, h * 0.35, h * 0.16, 0, 7); c.fill(); c.fillStyle = '#2f4a52'; c.beginPath(); c.moveTo(0, h); c.lineTo(w * 0.35, h * 0.5); c.lineTo(w * 0.7, h); c.fill(); }), roughness: 0.8 });
    add(g, new THREE.PlaneGeometry(W - 0.2, H - 0.2), art, [0, 0, 0.006]); g.position.y = 0; g.children.forEach(o => o.position.y += H / 2); out.imag_frame = g; }
  // ---- rug: flat disc with a woven pattern
  { const g = new THREE.Group(); const m = tex(2048, 2048, (c, w, h) => { const q = w / 512; c.fillStyle = '#d9b25a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 6; i++) { c.strokeStyle = ['#3a7d8c', '#e8806a', '#f4efe4'][i % 3]; c.lineWidth = 14 * q; c.beginPath(); c.arc(w / 2, h / 2, (40 + i * 38) * q, 0, 7); c.stroke(); } for (let y = 0; y < h; y += 2 * q) { c.fillStyle = 'rgba(0,0,0,.05)'; c.fillRect(0, y, w, q); } });
    add(g, lathe([[0.001, 0.025], [0.95, 0.025], [0.985, 0.018], [1, 0.01], [0.985, 0.002], [0.001, 0.002]], 1100), new THREE.MeshStandardMaterial({ map: m, roughness: 1, bumpMap: m, bumpScale: 0.5 })); out.imag_rug = g; }
  for (const [k, g] of Object.entries(out)) { g.name = k; g.userData.imagined = true; }
  return out;
}
