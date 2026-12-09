// ================================================================ the kitchen (x -7..7, z -4.5..4.5, ceiling 4.4)
const LOOKS = {
  guy: { body: '#2f7f86', garment: 'shirt', hair: 'side', hairColor: '#3a2a1c', brows: '#2a1e14', collar: '#f1ead8' },
  pj: { body: '#6283cf', garment: 'shirt', hair: 'side', hairColor: '#3a2a1c', brows: '#2a1e14', pattern: 'stripes', patternColor: '#eef1fb', hat: 'knit', hatColor: '#e8806a', collar: '#f1ead8' },
  bro: { body: '#e8b93a', garment: 'shirt', build: 0.62, hair: 'spiky', hairColor: '#7a4a22', brows: '#4a2e18', blush: true },
};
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
    prop('dining_chair_02', sc, 0.0, 2.3, 1.35, -2.6); prop('dining_chair_02', sc, 3.2, 2.4, 1.35, 2.8); prop('dining_chair_02', sc, 3.5, -0.3, 1.35, 1.2);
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
  set.cast = { guy: mk(sc, LOOKS.guy), pj: mk(sc, LOOKS.pj), bro: mk(sc, LOOKS.bro) };
});
