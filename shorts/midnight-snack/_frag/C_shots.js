// ---------------------------------------------------------------- shots
const AUDIO_LEN = 64.14;
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const put = (g, x, z = 0, y = 0) => { g.visible = true; g.position.set(x, y, z); return g; };
const K = (t, cx, cy, cz, lx, ly, lz, fov = 42) => [t, [cx, cy, cz], [lx, ly, lz], fov];
const KC = () => SETS.kitchen.cast, BC = () => SETS.bedroom.cast, HC = () => SETS.hall.cast;
const LOOKAT = (p, ...rest) => RIG.hold(p, ...rest);
const SLEEP = (o = {}) => P('idle', { face: 'lidded', tilt: 0.05, lean: 0.07, arms: [{ a: 1.45, e: 0.12 }, { a: 1.5, e: 0.1 }], ...o });   // a sleepwalker: arms out in front, eyes half shut
const sleepWalk = (g, t, speed = 1) => { const q = walkTo(g, t, SLEEP(), speed, 0.55); q.arms = [{ a: 1.45, e: 0.12 }, { a: 1.5, e: 0.1 }]; return q; };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const TT = () => SETS.kitchen.tableTop;
const CAMPOS = [-5.0, 3.0, 3.4];   // where the night-vision camera stands (on the tripod)
const CCTV = (lx, ly, lz, fov0, fov1 = fov0, dur = 3) => [K(0, ...CAMPOS, lx, ly, lz, fov0), K(dur / 2, ...CAMPOS, lx, ly, lz, (fov0 + fov1) / 2), K(dur, ...CAMPOS, lx, ly, lz, fov1)];
const SHOTS = [
  // 0 "The guy who kept hiding food from himself." — a crane down into the golden kitchen; he tiptoes to the fridge and hides a slice behind the vegetables
  { at: 0.0, set: 'kitchen', dof: 0.35, dofY: 0.5, keys: [K(0, -1.5, 8.2, 10.5, -3.6, 1.3, -1.5, 38), K(1.4, -2.2, 5.2, 8.0, -4.2, 1.6, -2.0, 36), K(3.58, -2.8, 3.2, 7.4, -4.9, 1.6, -2.4, 36)],
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy, o = ramp(t, 1.9, 2.4) * (1 - ramp(t, 3.0, 3.4));
      if (t < 2.0) walkTo(put(g, -1.0 - 2.6 * ramp(t, 0, 2.0), -1.5), t, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], lean: 0.06, arms: [{ a: 0.9, e: 1.5 }, null] }), 0.9, 0.6);
      else act(put(g, -3.6, -1.5), t - 2.0, [[0, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], arms: [{ a: 0.9, e: 1.5 }, null] })], [0.5, P('idle', { dir: -0.7, face: 'smug', hold: ['slice', null], arms: [{ a: 1.4, e: 0.3 }, null] })], [1.0, P('idle', { dir: -0.4, face: 'happy', arms: [{ a: 1.4, e: 0.3 }, null] })], [1.6, P('idle', { dir: 0.3, face: 'laugh', arms: [{ a: 0.3, e: 0.3 }, { a: 2.5, e: 0.6 }] })]]);
      s.fridgeOpen(o); s.pizza.visible = true; reachTo(g, 0, [-5.4, 1.65, -2.7], ramp(t, 2.1, 2.4) * (1 - ramp(t, 2.9, 3.2))); } },
  // 1 "Every morning, a guy found his snacks missing."
  { at: 3.58, set: 'kitchen', dof: 0.3, dofY: 0.45, keys: RIG.push([-0.45, 2.9, -3.6], { az: 12, arc: -10, d0: 7.2, d1: 4.6, h0: 2.4, h1: 2.9, fov0: 38, fov1: 34, dur: 2.84 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.cab(ramp(t, 0.5, 1.1)); s.pizza.visible = false;
      act(put(g, -0.2, -2.4), t, [[0, P('idle', { dir: 0.2, face: 'lidded', arms: [{ a: 0.7, e: 2.3 }, { a: 0.5, e: 0.3 }], tilt: 0.04 })], [0.6, P('idle', { dir: 0.1, face: 'neutral', arms: [{ a: 0.7, e: 2.3 }, { a: 2.5, e: 0.2 }] })], [1.4, P('idle', { dir: 0, face: 'shock', arms: [{ a: 0.5, e: 0.3 }, { a: 2.6, e: 0.1 }] })], [2.2, P('shrug', { face: 'worried', arms: [{ a: 0.6, e: 1.6 }, { a: 0.6, e: 1.6 }] })]]); reachTo(g, 1, [-0.4, 3.0, -3.6], 0.6 * ramp(t, 0.6, 1.0) * (1 - ramp(t, 1.8, 2.2))); } },
  // 2 "His cookies, gone." — the jar
  { at: 6.42, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: RIG.push([-3.5, 1.7, -3.8], { az: -12, arc: 14, d0: 4.4, d1: 2.4, h0: 2.2, h1: 1.9, fov0: 36, fov1: 30, dur: 1.58 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.jarOpen(ramp(t, 0.2, 0.7)); s.pizza.visible = false;
      act(put(g, -2.6, -2.5), t, [[0, P('idle', { dir: -0.5, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 0.9, e: 1.0 }] })], [0.7, P('idle', { dir: -0.5, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.4 }], lean: 0.1 })], [1.3, P('idle', { dir: -0.5, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.4 }], lean: 0.12 })]]); reachTo(g, 1, [-3.2, 2.0, -3.7], ramp(t, 0.1, 0.6)); } },
  // 3 "His chocolate, gone." — the empty wrapper
  { at: 8.0, set: 'kitchen', dof: 0.55, dofY: 0.45, cut: true, keys: RIG.loom([-0.2, 2.45, -1.2], { az: -6, d0: 3.6, d1: 2.6, h: 2.1, fov: 36, dur: 1.86 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.cab(1); s.pizza.visible = false;
      act(put(g, -0.2, -1.2), t, [[0, P('idle', { face: 'happy', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.5 }] })], [0.5, P('idle', { face: 'shock', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.3 }] })], [1.2, P('idle', { face: 'worried', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 1.2 }], tilt: -0.08 })]]); } },
  // 4 "Even the emergency pizza he'd hidden behind the vegetables?" — into the fridge
  { at: 9.86, set: 'kitchen', dof: 0.3, dofY: 0.5, cut: true, keys: RIG.push([-5.5, 1.9, -3.1], { az: -6, arc: 8, d0: 7.0, d1: 3.8, h0: 2.4, h1: 2.1, fov0: 38, fov1: 32, dur: 3.56 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.fridgeOpen(ramp(t, 0.2, 0.9)); s.pizza.visible = false; s.veg.position.x = 0.9 * ramp(t, 1.8, 3.0);
      act(put(g, -3.7, -1.3), t, [[0, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.5, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.3 }] })], [3.0, P('idle', { dir: -0.6, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.3 }] })]]); reachTo(g, 1, [-5.0 + 1.1 * ramp(t, 1.8, 3.0), 1.65, -2.6], ramp(t, 1.2, 1.8)); } },
  // 5 "Gone." — the vertigo effect on the empty shelf
  { at: 13.42, set: 'kitchen', dof: 0.3, dofY: 0.5, cut: true, keys: RIG.dollyZoom([-5.5, 1.7, -3.3], { az: 4, d0: 3.6, d1: 7.2, h: 1.9, fov0: 32, dur: 1.44 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy; s.fridgeOpen(1); s.pizza.visible = false; s.veg.position.x = 0.9;
      act(put(g, -3.7, -1.3), t, [[0, P('idle', { dir: -0.6, face: 'shock', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.3 }] })], [0.7, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 6 "He blamed his little brother."
  { at: 14.86, set: 'kitchen', dof: 0.25, dofY: 0.5, keys: RIG.orbit([0.0, 1.5, -0.7], { az0: -24, az1: 20, d: 8.2, h: 2.2, fov: 40, dur: 1.64 }),
    update(s, p, t, T) { s.setMood('golden'); const g = KC().guy, b = KC().bro; s.pizza.visible = false;
      act(put(g, -1.0, -0.9), t, [[0, P('point', { dir: 0.7, face: 'angry' })], [0.8, P('point', { dir: 0.7, face: 'angry', arms: [null, { a: 1.5, e: 0.04 }] })]]);
      act(put(b, 1.0, -0.5), t, [[0, P('idle', { dir: -0.5, face: 'happy', hold: [null, 'cup'], arms: [null, { a: 0.9, e: 1.8 }] })], [0.6, P('shrug', { dir: -0.5, face: 'smile', hold: [null, 'cup'] })], [1.2, P('shrug', { dir: -0.4, face: 'happy', hold: [null, 'cup'], tilt: 0.1 })]]); } },
  // 7 "Until one night, he decided to catch the thief."
  { at: 16.5, set: 'kitchen', place: 'THAT NIGHT', dof: 0.35, dofY: 0.5, cut: true, roll: roll(7, -5), keys: RIG.orbit([1.0, 1.6, 0.6], { az0: 32, az1: -20, d: 12.5, h: 3.4, dh: 0.5, fov: 40, dur: 3.1 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj;
      act(put(g, 0.9, 0.4), t, [[0, P('idle', { dir: 0.3, face: 'neutral', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [0.7, P('think', { dir: 0.2, face: 'smug' })], [1.8, P('think', { dir: 0, face: 'determined' })], [2.6, P('fists', { dir: 0, face: 'determined', arms: [{ a: 0.4, e: 1.9 }, { a: 0.4, e: 1.9 }] })]]); } },
  // 8 "He put cookies inside a locked box."
  { at: 19.6, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: RIG.orbit([1.5, TT() + 0.9, 0.6], { az0: -38, az1: 20, d: 5.2, h: TT() + 1.5, fov: 36, dur: 2.42 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; const o = t < 0.2 ? 1 : 1 - ramp(t, 1.1, 1.4); s.boxOpen(o); s.cookies.visible = true;
      act(put(g, 1.5, -0.2), t, [[0, P('idle', { face: 'smug', hold: [null, 'cookie'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.7 }] })], [0.8, P('idle', { face: 'smug', hold: [null, 'cookie'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.1, e: 0.8 }], lean: 0.08 })], [1.4, P('idle', { face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 1.4, e: 0.4 }] })], [2.2, P('idle', { face: 'determined', arms: [{ a: 0.3, e: 0.3 }, { a: 0.4, e: 0.3 }] })]]); reachTo(g, 1, [1.5, TT() + 0.55, 0.9], ramp(t, 0.1, 0.5) * (1 - ramp(t, 1.0, 1.4))); } },
  // 9 "He hid the key."
  { at: 22.02, set: 'kitchen', dof: 0.35, dofY: 0.5, cut: true, keys: RIG.reveal([5.6, 2.0, -2.4], [6.15, 1.5, -3.7], { az: -8, d: 6.0, h: 2.5, fov: 34, dur: 1.16 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.keyProp.visible = t > 0.5;
      act(put(g, 5.5, -2.5), t, [[0, P('idle', { dir: 0.5, face: 'smug', hold: [null, 'key'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 0.5 }] })], [0.5, P('idle', { dir: 0.5, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.2, e: 0.5 }] })], [1.1, P('idle', { dir: 0.1, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 0.4, e: 0.3 }], tilt: -0.08 })]]); reachTo(g, 1, [6.0, 1.5, -3.4], ramp(t, 0.1, 0.5)); } },
  // 10 "Then he went to sleep." — the lamp goes off, he lies down; the camera cranes up
  { at: 23.18, set: 'bedroom', cut: true, dof: 0.3, dofY: 0.5, keys: RIG.crane([-2.2, 1.6, -2.5], { az: 6, d: 7.6, h0: 1.4, h1: 3.9, fov: 40, dur: 2.08 }),
    update(s, p, t, T) { s.setMood('night'); const g = BC().pj; const lamp = 1 - ramp(t, 1.0, 1.15); s.lampK(lamp); s.setClock('11:58'); const lie = ramp(t, 0.2, 1.3);
      act(put(g, -2.2, -3.0, 0.55), t, [[0, P('sit', { face: 'lidded', arms: [{ a: 0.3, e: 0.9 }, { a: 0.3, e: 0.9 }] })], [1.0, P('sit', { face: 'lidded', arms: [{ a: 0.3, e: 0.9 }, { a: 0.3, e: 0.9 }] })]]); g.userData.card.rotation.z = -1.4 * lie; g.position.y = 0.55 - 0.4 * lie; } },
  // 11 "At 2 AM, he heard a noise in the kitchen."
  { at: 25.26, set: 'bedroom', cut: true, dof: 0.3, dofY: 0.5, keys: RIG.reveal([0.3, 1.7, -3.4], [-1.6, 2.2, -3.0], { az: 4, d: 7.2, h: 2.4, fov: 40, dur: 2.6, hold: 0.42, drift: 0.4 }),
    update(s, p, t, T) { s.setMood('night'); const g = BC().pj; s.setClock('2:00'); s.lampK(0); const up = ramp(t, 0.9, 1.1);
      act(put(g, -2.2, -3.0, 0.55 - 0.4 * (1 - up)), t, [[0, P('sit', { face: 'lidded', arms: [{ a: 0.3, e: 0.9 }, { a: 0.3, e: 0.9 }] })], [1.0, P('sit', { face: 'shock', arms: [{ a: 0.3, e: 0.9 }, { a: 2.2, e: 0.7 }] })], [1.8, P('sit', { face: 'worried', arms: [{ a: 0.3, e: 0.9 }, { a: 2.2, e: 2.4 }], dir: 0.4 })]]); g.userData.card.rotation.z = -1.4 * (1 - up); } },
  // 12 "He rushed downstairs." — side-on, the camera runs with him
  { at: 27.86, set: 'hall', cut: true, dof: 0.2, dofY: 0.5, keys: RIG.track([-3.4, TOP_Y + 1.4, 0], [4.6, 1.6, 0], { az: 0, d: 6.6, h: 3.4, lead: 0.5, fov: 38, dur: 1.72 }),
    update(s, p, t, T) { s.setMood('night'); const g = HC().pj, x = -4.2 + 9.2 * ramp(t, 0.1, 1.6); walkTo(put(g, x, 0, stairY(x)), t, P('idle', { dir: 0.85, face: 'shock', lean: 0.14, arms: [{ a: 0.6, e: 0.8 }, { a: 0.6, e: 0.8 }] }), 2.6, 1.5); } },
  // 13 "The kitchen was empty."
  { at: 29.58, set: 'kitchen', cut: true, dof: 0.2, dofY: 0.5, keys: RIG.push([1.2, 1.9, -0.2], { az: 16, arc: -16, d0: 14.5, d1: 11.5, h0: 4.6, h1: 3.4, fov0: 50, fov1: 46, dur: 1.54 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; walkTo(put(g, 6.3 - 2.0 * ramp(t, 0.2, 1.5), 0.7), t, P('idle', { dir: -0.7, face: 'worried', lean: 0.05, arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] }), 1.0, 0.7); s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true; } },
  // 14 "The box was open."
  { at: 31.12, set: 'kitchen', cut: true, dof: 0.45, dofY: 0.5, keys: RIG.push([1.5, TT() + 0.4, 0.9], { az: 0, arc: -8, d0: 6.0, d1: 3.8, h0: 3.1, h1: 2.4, fov0: 36, fov1: 32, dur: 1.64 }),
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(0.4 + 0.6 * ramp(t, 0, 0.3)); s.cookies.visible = false; s.crumbs.visible = true; } },
  // 15 "The cookies were gone." — looking into the empty box, he grabs his head
  { at: 32.76, set: 'kitchen', cut: true, dof: 0.4, dofY: 0.5, keys: [K(0, 1.6, TT() + 2.5, 3.0, 1.5, TT() + 0.3, 0.9, 36), K(0.85, 1.55, TT() + 2.2, 2.7, 1.5, TT() + 0.3, 0.9, 32), K(1.68, 1.5, TT() + 1.9, 2.4, 1.5, TT() + 0.3, 0.9, 28)],
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true;
      act(put(g, 1.5, -0.6), t, [[0, P('idle', { face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [0.9, P('handsUp', { face: 'shock', arms: [{ a: 2.1, e: 2.6 }, { a: 2.1, e: 2.6 }] })]]); } },
  // 16 "But then, he noticed something terrifying." — the vertigo effect on his face
  { at: 34.44, set: 'kitchen', cut: true, dof: 0.5, dofY: 0.5, keys: RIG.dollyZoom([1.2, 2.4, 0.8], { az: -4, d0: 3.6, d1: 7.4, h: 2.4, fov0: 40, dur: 3.48 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true;
      act(put(g, 1.2, 0.8), t, [[0, P('idle', { dir: 0.2, face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.0, P('idle', { dir: -0.3, face: 'worried', tilt: -0.08 })], [1.4, P('idle', { dir: -0.5, face: 'shock', arms: [{ a: 0.8, e: 0.4 }, { a: 0.8, e: 0.4 }] })], [3.0, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 17 "There was a note beside the empty box."
  { at: 37.92, set: 'kitchen', cut: true, dof: 0.4, dofY: 0.5, keys: RIG.reveal([1.5, TT() + 0.35, 0.9], [2.0, TT() + 0.05, 1.4], { az: 6, d: 4.6, h: TT() + 1.8, fov: 34, dur: 2.82, drift: 0.8 }),
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(1); s.cookies.visible = false; s.crumbs.visible = true; s.note.visible = true; s.noteLines(4); } },
  // 18 "It said, nice try. Hide the key somewhere better next time." — the note, line by line with the voice
  { at: 40.74, set: 'kitchen', dof: 0.4, dofY: 0.5, keys: [K(0, 2.7, TT() + 2.8, 3.4, 2.0, TT(), 1.4, 36), K(2.2, 2.4, TT() + 2.4, 3.0, 2.0, TT(), 1.4, 32), K(4.56, 2.2, TT() + 2.1, 2.7, 2.0, TT(), 1.4, 28)],
    update(s, p, t, T) { s.setMood('night'); s.boxOpen(1); s.cookies.visible = false; s.note.visible = true; s.noteLines(T < 41.7 ? 0 : T < 42.9 ? 1 : T < 43.7 ? 2 : T < 44.2 ? 3 : 4); } },
  // 19 "He checked the handwriting. It looked exactly like his." — the note beside his shopping list on the fridge
  { at: 45.3, set: 'kitchen', cut: true, dof: 0.3, dofY: 0.5, keys: [K(0, -5.1, 2.4, 1.2, -5.4, 2.15, -2.4, 36), K(1.7, -5.3, 2.35, 0.3, -5.4, 2.15, -2.4, 28), K(3.62, -5.2, 2.3, 1.6, -5.4, 2.15, -2.4, 32)],
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.fridgeOpen(0); s.cmpNote.visible = true; s.noteLines(4);
      act(put(g, -3.6, -1.6), t, [[0, P('idle', { dir: -0.7, face: 'worried', arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.5 }], hold: [null, 'paper'] })], [1.7, P('idle', { dir: -0.6, face: 'shock', hold: [null, 'paper'], arms: [{ a: 0.3, e: 0.3 }, { a: 1.3, e: 0.5 }] })], [3.0, P('handsUp', { dir: -0.5, face: 'shock' })]]); } },
  // 20 "The next night, he set up a camera."
  { at: 48.92, set: 'kitchen', place: 'THE NEXT NIGHT', cut: true, dof: 0.35, dofY: 0.5, keys: RIG.orbit([-4.7, 2.0, 2.7], { az0: 30, az1: -18, d: 9.2, h: 3.0, fov: 38, dur: 1.7 }),
    update(s, p, t, T) { s.setMood('night'); const g = KC().pj; s.tripod.visible = true;
      act(put(g, -4.2, 2.9), t, [[0, P('idle', { dir: -0.7, face: 'determined', arms: [{ a: 0.3, e: 0.3 }, { a: 1.5, e: 0.5 }] })], [0.8, P('idle', { dir: -0.6, face: 'smug', arms: [{ a: 0.3, e: 0.3 }, { a: 1.6, e: 0.3 }] })], [1.3, P('cheer', { dir: -0.3, face: 'happy', arms: [{ a: 0.3, e: 0.3 }, { a: 2.6, e: 0.4 }] })]]); reachTo(g, 1, [-5.1, 2.3, 2.6], ramp(t, 0.1, 0.5) * (1 - ramp(t, 1.0, 1.3))); } },
  // 21 "At midnight, someone entered the kitchen." — night vision, a fixed wide
  { at: 50.62, set: 'kitchen', cctv: true, cut: true, keys: CCTV(2.2, 1.2, -0.3, 56, 54, 2.94),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(0); s.cookies.visible = true; if (t > 1.5) sleepWalk(put(g, 6.6 - 1.9 * ramp(t, 1.5, 2.94), 0.8), t, 0.9); } },
  // 22 "It was him. Half asleep." — a digital zoom on the face
  { at: 53.56, set: 'kitchen', cctv: true, dof: 0.0, keys: CCTV(3.4, 2.2, 0.8, 38, 28, 2.2),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(0); sleepWalk(put(g, 3.5 - 0.5 * t, 0.8), t + 2, 0.5); g.userData.pose.face = 'lidded'; } },
  // 23 "He took the cookies," — at the table: the key, the lid, a cookie
  { at: 55.92, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 1.7, 0.2, 36, 32, 1.2),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(ramp(t, 0.3, 0.6)); s.cookies.visible = t < 0.9;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ hold: [null, 'key'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.5 }] })], [0.5, SLEEP({ hold: [null, 'key'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.5 }] })], [0.9, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.3, e: 0.6 }] })], [1.2, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 1.9, e: 2.3 }] })]]); } },
  // 24 "ate them," — chewing, close
  { at: 57.12, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 2.2, -0.2, 36, 32, 0.78),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 2.1, e: 2.4 }] })], [0.4, SLEEP({ face: 'happy', hold: [null, 'cookie'], arms: [{ a: 0.4, e: 0.4 }, { a: 2.1, e: 2.4 }] })]]); g.userData.pose.mouth = 0.2 + 0.5 * Math.abs(Math.sin(T * 17)); } },
  // 25 "looked directly at the camera," — slow push, he turns to the lens
  { at: 57.9, set: 'kitchen', cctv: true, cut: true, keys: CCTV(1.5, 2.2, -0.2, 32, 26, 1.6),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ dir: 0.6, arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.0, SLEEP({ dir: -0.5, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.5, SLEEP({ dir: -0.9, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); } },
  // 26 "and whispered, you'll never catch me."
  { at: 59.5, set: 'kitchen', cctv: true, keys: CCTV(1.5, 2.2, -0.2, 24, 21, 2.6),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false;
      act(put(g, 1.5, -0.2), t, [[0, SLEEP({ dir: -0.9, face: 'lidded', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })], [1.2, SLEEP({ dir: -0.95, face: 'smug', arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); talk(g.userData, T, [[60.5, 61.7]]); } },
  // 27 "Then he walked straight into a wall."
  { at: 62.1, set: 'kitchen', cctv: true, cut: true, keys: CCTV(4.4, 1.5, -1.6, 50, 48, 2.04),
    update(s, p, t, T) { s.setMood('cctv'); const g = KC().pj; s.boxOpen(1); s.cookies.visible = false; const w = 6.55, x = Math.min(w, 3.2 + 2.6 * t), hit = x >= w - 0.001, th = Math.max(0, t - (w - 3.2) / 2.6);
      if (!hit) sleepWalk(put(g, x, -1.8), t, 1.1); else { act(put(g, w - 0.35 * Math.min(1, th * 5), -1.8), th, [[0, SLEEP({ dir: 0.8 })], [0.15, P('idle', { face: 'shock', dir: 0.8, tilt: -0.22, squash: 0.14, lean: -0.15, arms: [{ a: 1.9, e: 0.4 }, { a: 1.9, e: 0.4 }] }), 'out'], [0.7, P('idle', { face: 'lidded', dir: 0.5, tilt: 0.1, arms: [{ a: 0.4, e: 0.4 }, { a: 0.4, e: 0.4 }] })]]); } s.stars.visible = hit; s.stars.position.set(w - 0.5, 2.9, -1.7); s.stars.rotation.y = T * 5; } },
];

// ---- director pass: life, people in frame, splits
const drowsy = (g, T, k = 1) => { const q = g.userData.pose; q.tilt = (q.tilt || 0) + k * 0.13 * Math.sin(T * 2.6); q.lean = (q.lean || 0) + k * 0.1 * Math.sin(T * 1.7 + 1); if (q.arms) q.arms = q.arms.map((a, i) => a && { ...a, a: a.a + k * 0.32 * Math.sin(T * 3.3 + i * 2), e: a.e + k * 0.18 * Math.sin(T * 2.3 + i) }); };
const wrap = (i, f) => { const u = SHOTS[i].update; SHOTS[i].update = (s, p, t, T) => { u(s, p, t, T); f(s, p, t, T); }; };
[10, 21, 22, 23, 25, 26].forEach(i => wrap(i, (s, p, t, T) => { const g = (i === 10 ? BC() : KC()).pj; if (g.visible) drowsy(g, T, 1.2); }));
const alive2 = (i, k = 0.8) => wrap(i, (s, p, t, T) => { for (const g of [KC().guy, KC().pj, KC().bro, BC().pj]) if (g && g.visible) drowsy(g, T + i, k); });
[0, 1, 2, 3, 4, 6, 7, 8, 9, 11, 16, 19, 20, 27].forEach(i => alive2(i, 1.1));
// people in the insert chain (14, 17, 18): he stands at the table in the far side
const standBy = (i, x, z, face) => wrap(i, (s, p, t, T) => { const g = KC().pj; act(put(g, x, z), t, [[0, P('idle', { dir: 0.0, face, lean: 0.05, arms: [{ a: 0.3, e: 0.3 }, { a: 0.3, e: 0.3 }] })], [1.2, P('idle', { dir: 0.1, face, lean: 0.1, arms: [{ a: 0.5, e: 0.5 }, { a: 1.3, e: 0.4 }] })]]); drowsy(g, T, 0.7); });
standBy(14, 2.0, -1.6, 'worried'); standBy(17, 2.4, -0.8, 'shock'); standBy(18, 2.4, -0.8, 'shock'); standBy(13, 4.0, 0.2, 'worried');
// split the shots that swallow a sentence start; the clone keeps the acting running
const split = (i, at, keys) => { const o = SHOTS[i], c = { ...o, at, keys, cut: true, place: undefined, update: (s, p, t, T) => o.update(s, p, t + (at - o.at), T) }; SHOTS.splice(i + 1, 0, c); };
split(22, 54.8, CCTV(3.0, 2.0, 0.8, 30, 26, 1.1));
split(19, 46.8, [K(0, -2.2, 3.4, 4.2, -4.6, 1.8, -2.2, 42), K(2.5, -2.8, 3.2, 3.6, -4.6, 1.8, -2.2, 38)]);
split(18, 42.9, [K(0, 4.2, TT() + 2.3, 3.4, 2.0, TT(), 1.4, 36), K(2.4, 3.6, TT() + 2.0, 3.0, 2.0, TT(), 1.4, 30)]);
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;

const WORDS = [
  ["The", 0.00, 0.22], ["guy", 0.22, 0.46], ["who", 0.46, 0.70], ["kept", 0.70, 0.90], ["hiding", 0.90, 1.18], ["food", 1.18, 1.70],
  ["from", 1.70, 1.92], ["himself.", 1.92, 2.44], ["Every", 3.58, 3.80], ["morning,", 3.80, 4.20], ["a", 4.46, 4.52], ["guy", 4.52, 4.70],
  ["found", 4.70, 4.98], ["his", 4.98, 5.16], ["snacks", 5.16, 5.46], ["missing.", 5.46, 5.86], ["His", 6.42, 6.54], ["cookies,", 6.54, 6.80],
  ["gone.", 7.24, 7.44], ["His", 8.00, 8.12], ["chocolate,", 8.12, 8.50], ["gone.", 8.88, 9.16], ["Even", 9.86, 10.08], ["the", 10.08, 10.20],
  ["emergency", 10.20, 10.56], ["pizza", 10.56, 11.06], ["he'd", 11.06, 11.34], ["hidden", 11.34, 11.52], ["behind", 11.52, 11.76], ["the", 11.76, 11.92],
  ["vegetables?", 11.92, 12.30], ["Gone.", 13.42, 13.98], ["He", 14.86, 15.06], ["blamed", 15.06, 15.30], ["his", 15.30, 15.46], ["little", 15.46, 15.64],
  ["brother.", 15.64, 15.98], ["Until", 16.50, 16.80], ["one", 16.80, 17.10], ["night,", 17.10, 17.36], ["he", 17.62, 17.74], ["decided", 17.74, 17.98],
  ["to", 17.98, 18.26], ["catch", 18.26, 18.54], ["the", 18.54, 18.82], ["thief.", 18.82, 19.00], ["He", 19.60, 19.76], ["put", 19.76, 19.94],
  ["cookies", 19.94, 20.28], ["inside", 20.28, 20.68], ["a", 20.68, 20.84], ["locked", 20.84, 21.12], ["box.", 21.12, 21.52], ["He", 22.02, 22.16],
  ["hid", 22.16, 22.32], ["the", 22.32, 22.50], ["key.", 22.50, 22.68], ["Then", 23.18, 23.48], ["he", 23.48, 23.86], ["went", 23.86, 24.02],
  ["to", 24.02, 24.18], ["sleep.", 24.18, 24.44], ["At", 25.26, 25.36], ["2 AM,", 25.36, 25.90], ["he", 26.24, 26.32], ["heard", 26.32, 26.48],
  ["a", 26.48, 26.60], ["noise", 26.60, 26.86], ["in", 26.86, 27.04], ["the", 27.04, 27.14], ["kitchen.", 27.14, 27.40], ["He", 27.86, 28.06],
  ["rushed", 28.06, 28.36], ["downstairs.", 28.36, 28.90], ["The", 29.58, 29.68], ["kitchen", 29.68, 29.94], ["was", 29.94, 30.16], ["empty.", 30.16, 30.56],
  ["The", 31.12, 31.20], ["box", 31.20, 31.52], ["was", 31.52, 31.82], ["open.", 31.82, 32.22], ["The", 32.76, 32.86], ["cookies", 32.86, 33.20],
  ["were", 33.20, 33.50], ["gone.", 33.50, 33.88], ["But", 34.44, 34.60], ["then,", 34.60, 34.92], ["he", 35.18, 35.38], ["noticed", 35.38, 35.64],
  ["something", 35.64, 36.08], ["terrifying.", 36.08, 36.76], ["There", 37.92, 38.44], ["was", 38.44, 38.60], ["a", 38.60, 38.70], ["note", 38.70, 39.00],
  ["beside", 39.00, 39.36], ["the", 39.36, 39.56], ["empty", 39.56, 39.80], ["box.", 39.80, 40.16], ["It", 40.74, 40.84], ["said,", 40.84, 41.10],
  ["nice", 41.70, 41.86], ["try.", 41.86, 42.24], ["Hide", 42.86, 43.06], ["the", 43.06, 43.20], ["key", 43.20, 43.36], ["somewhere", 43.36, 43.66],
  ["better", 43.66, 44.04], ["next", 44.04, 44.36], ["time.", 44.36, 44.62], ["He", 45.30, 45.52], ["checked", 45.52, 45.72], ["the", 45.72, 45.92],
  ["handwriting.", 45.92, 46.22], ["It", 46.80, 46.92], ["looked", 46.92, 47.10], ["exactly", 47.10, 47.68], ["like", 47.68, 48.04], ["his.", 48.04, 48.28],
  ["The", 48.92, 49.10], ["next", 49.10, 49.32], ["night,", 49.32, 49.58], ["he", 49.76, 49.90], ["set", 49.90, 50.06], ["up", 50.06, 50.20],
  ["a", 50.20, 50.28], ["camera.", 50.28, 50.62], ["At", 50.62, 51.20], ["midnight,", 51.20, 51.58], ["someone", 51.58, 52.26], ["entered", 52.26, 52.60],
  ["the", 52.60, 52.78], ["kitchen.", 52.78, 53.08], ["It", 53.56, 53.68], ["was", 53.68, 53.86], ["him.", 53.86, 54.16], ["Half", 54.76, 54.92],
  ["asleep.", 54.92, 55.32], ["He", 55.92, 56.02], ["took", 56.02, 56.18], ["the", 56.18, 56.34], ["cookies,", 56.34, 56.58], ["ate", 57.12, 57.22],
  ["them,", 57.22, 57.56], ["looked", 57.90, 58.02], ["directly", 58.02, 58.46], ["at", 58.46, 58.70], ["the", 58.70, 58.78], ["camera,", 58.78, 59.14],
  ["and", 59.50, 59.74], ["whispered,", 59.74, 60.24], ["you'll", 60.48, 60.76], ["never", 60.76, 61.10], ["catch", 61.10, 61.42], ["me.", 61.42, 61.68],
  ["Then", 62.10, 62.46], ["he", 62.46, 62.82], ["walked", 62.82, 63.02], ["straight", 63.02, 63.46], ["into", 63.46, 63.76], ["a", 63.76, 63.88],
  ["wall.", 63.88, 64.14],
];
// debug view: window.view('kitchen', 'night', [cx,cy,cz], [lx,ly,lz], fov, setupFn) draws one frame from any camera
window.view = (setName, mood, c, l, fov = 40, fn) => {
  const s = { at: 0, set: setName, dur: 2, start: 0, keys: [K(0, ...c, ...l, fov), K(2, ...c, ...l, fov)], update(set) { set.setMood(mood); fn?.(set); } };
  SHOTS.push(s); const i = SHOTS.length - 1; drawShot(i, 0.5, rtA); SHOTS.pop();
  mixMat.uniforms.a.value = rtA.readBuffer.texture; mixMat.uniforms.b.value = rtB.readBuffer.texture; mixMat.uniforms.k.value = 0; mixMat.uniforms.whip.value = 0; mixMat.uniforms.tilt.value = 0;
  renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
};
