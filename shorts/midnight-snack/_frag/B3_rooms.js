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
  prop('side_table_01', sc, 0.7, -3.7, 1.25, 0); { const tb = new THREE.Box3(); sc.traverse(o => { }); }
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
  set.cast = { pj: mk(sc, LOOKS.pj) };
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
