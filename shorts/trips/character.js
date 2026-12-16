// Character rig for the shorts: a 2D skeleton drawn with Canvas 2D, built to the proportions measured
// on the reference Shorts (ratios to head width W, medians of frontal full-body crops):
//   head h/W 0.90 · outline 0.033 W · limb line 0.048 W · hand dot r 0.06 W · body 0.78 W wide, 0.94 W tall
//   legs 1.15 W · eyes 0.07 x 0.10 W, 0.30 W apart · brows 0.16 W long, 0.034 W thick · mouth 0.14 W
// World units (head W = 0.96), ground at y = 0, so the same pose drives the 3D cards in the shorts.
// No dependencies: import { drawCharacter, defaultPose, lerpPose, evalClip, walkPose, POSES, LOOKS }.

export const W = 0.96;
export const SPEC = {
  RX: 0.48, RY: 0.43,          // head radii
  OL: 0.027, OL_SHADOW: 0.026,                  // outline width (the 40-frame head-outline measure puts theirs at ~0.05 W)
  LIMB: 0.046,                 // arm and leg line width (one dark line, no fill)
  HAND: 0.058,                 // hand dot radius
  HIP: 1.1, SIT_HIP: 0.62,     // hip height standing / seated
  THIGH: 0.55, SHIN: 0.55,
  BODY_H: 0.90, BODY_W: 0.37,  // bean height above hip-0.1, half width at the widest (0.78 W, the median)
  UPPER: 0.36, FORE: 0.36,
  HEAD_UP: 1.17,               // head centre above the hip (the head overlaps the collar, no neck)
  EYE_RX: 0.034, EYE_RY: 0.048, EYE_DX: 0.145, EYE_Y: 0.05,
  BROW_L: 0.17, BROW_W: 0.04,
};
export const LINE = '#1a1412';
// body shapes: top, middle and bottom half-widths (x BODY_W) and height (x BODY_H). Their cast ranges from slim to very wide.
export const SHAPES = {
  bean: { t: 0.6, m: 1.02, b: 1.0, h: 1.0, leg: 1 }, wide: { t: 1.0, m: 1.55, b: 1.6, h: 0.95, leg: 0.85 }, pear: { t: 0.5, m: 1.05, b: 1.6, h: 1.0, leg: 0.95 },
  tall: { t: 0.55, m: 0.75, b: 0.75, h: 1.3, leg: 1.1 }, round: { t: 0.78, m: 1.65, b: 1.2, h: 1.02, leg: 0.85 },
};

const shade = (hex, k) => {   // k > 0 lighter, k < 0 darker
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k));
  return '#' + ((1 << 24) | (f(r) << 16) | (f(g) << 8) | f(b)).toString(16).slice(1);
};
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = x => Math.max(0, Math.min(1, x));

// ---------------------------------------------------------------- looks
export const LOOKS = {
  boss: { body: '#1d2a52', build: 1.0, garment: 'suit', tie: '#d8372a', collar: '#f4f0e6', hair: 'short', hairColor: '#9a9aa0', brows: '#16110f', blush: true },
  magician: { body: '#22202a', build: 0.9, garment: 'tailcoat', shirt: '#f4f1ea', vest: '#8a1622', bow: '#c3202e', hat: 'top', band: '#b3202c',
    cape: '#a3162a', stache: true, hair: 'slick', hairColor: '#161214', brows: '#161214', rose: '#d22a3a' },
  rival: { body: '#7c5636', build: 1.0, garment: 'coat', hat: 'cap', hatColor: '#5d6b4c', scarf: '#b4462c', hair: 'short', hairColor: '#4a2c18', brows: '#3a1f10' },
  stranger: { body: '#e8bb3c', build: 0.92, garment: 'dress', collar: '#ffffff', hair: 'bun', hairColor: '#5a3220', brows: '#4a2a18', blush: true, shoes: '#8a2a2a' },
};
// "The Lighthouse": the keeper, the mainland radio operator, the waiting passengers (pale, old-fashioned travel clothes)
export const LH_LOOKS = {
  keeper: { body: '#2c3d5c', build: 1.0, shape: 'bean', garment: 'coat', hat: 'peak', hatColor: '#24324d', hair: 'short', hairColor: '#b9b9bd', brows: '#8a8a90', beard: '#c9c9cd', nametag: 'E. HALLORAN' },
  operator: { body: '#9fc0dc', build: 0.95, shape: 'tall', garment: 'shirt', tie: '#8a2a2a', hair: 'short', hairColor: '#3a2618', brows: '#2a1a10', glasses: '#2a2a30', headset: true },
};
export const PASSENGER_LOOKS = [
  { body: '#6d7f8f', garment: 'coat', hat: 'bowler', hair: 'long', hairColor: '#3a3a40' }, { body: '#8a7a9a', garment: 'dress', shape: 'pear', hair: 'bun', hairColor: '#5a4a40' },
  { body: '#5f7a72', garment: 'coat', shape: 'wide', hat: 'cap', hatColor: '#5a5a62', hair: 'short', hairColor: '#2a2a2a', stache: true },
  { body: '#9a8a6a', garment: 'dress', hair: 'curly', hairColor: '#4a3a30' }, { body: '#556070', garment: 'coat', shape: 'tall', hat: 'top', band: '#444', hair: 'long', hairColor: '#222' },
  { body: '#7a6a5a', garment: 'shirt', shape: 'round', hat: 'straw', hatColor: '#c8b07a', hair: 'side', hairColor: '#4a3226' },
  { body: '#6a8098', garment: 'dress', shape: 'tall', hair: 'curly', hairColor: '#2a2018', blush: true }, { body: '#806a70', garment: 'coat', hat: 'knit', hatColor: '#6a7a8a', hair: 'long', hairColor: '#aaaaaa' },
];
export const CROWD_LOOKS = [
  { body: '#3d6fc4', garment: 'shirt', hair: 'spiky', hairColor: '#2a201b' },
  { body: '#9a3a3a', garment: 'shirt', shape: 'wide', hat: 'cap', hatColor: '#5a5a62', hair: 'bowl', hairColor: '#151515', stache: true },
  { body: '#4f8a52', garment: 'dress', shape: 'pear', hair: 'bun', hairColor: '#7a4b2a' },
  { body: '#6a4a8a', garment: 'shirt', shape: 'tall', hat: 'knit', hatColor: '#c8402a', hair: 'side', hairColor: '#b8b8b8' },
  { body: '#c4782f', garment: 'dress', shape: 'round', hair: 'curly', hairColor: '#3a2416', blush: true },
  { body: '#2f6d74', garment: 'shirt', hat: 'straw', hatColor: '#d9b45a', hair: 'short', hairColor: '#4a3226' },
  { body: '#8a6a3a', garment: 'coat', shape: 'wide', hat: 'bowler', hair: 'side', hairColor: '#151515' },
  { body: '#b04a6a', garment: 'dress', shape: 'tall', hair: 'curly', hairColor: '#7a4b2a' },
  { body: '#55606e', garment: 'shirt', shape: 'round', stache: true, hair: 'spiky', hairColor: '#2a201b', hat: 'knit', hatColor: '#3a5a8a' },
  { body: '#7a3a22', garment: 'coat', shape: 'pear', hair: 'curly', hairColor: '#1a1210' },
];

// ---------------------------------------------------------------- poses
// arms[i] = { a: shoulder angle out from hanging down (PI = straight up), e: elbow bend }, i = 0 screen-left, 1 screen-right
// legs[i] = { a: swing out from straight down, k: knee bend }. dir: head turn -1..1 (3/4 view), dirY: look up/down.
export const defaultPose = () => ({
  lean: 0, bob: 0, sit: 0, squash: 0, tilt: 0, dir: 0, dirY: 0,
  arms: [{ a: 0.16, e: 0.18 }, { a: 0.16, e: 0.18 }], legs: [{ a: 0.04, k: 0 }, { a: 0.04, k: 0 }],
  face: 'neutral', mouth: 0, brow: 0, blink: 0, hold: [null, null], alpha: 1, back: false, hatOff: 0,
});
const NUM = ['lean', 'bob', 'sit', 'squash', 'tilt', 'dir', 'dirY', 'mouth', 'brow', 'blink', 'alpha', 'hatOff'];
export function lerpPose(A, B, k) {   // angles blend in angle space, so hands travel on arcs
  const P = defaultPose();
  for (const n of NUM) P[n] = lerp(A[n] ?? P[n], B[n] ?? P[n], k);
  for (let i = 0; i < 2; i++) {
    P.arms[i] = { a: lerp(A.arms[i].a, B.arms[i].a, k), e: lerp(A.arms[i].e, B.arms[i].e, k) };
    P.legs[i] = { a: lerp(A.legs[i].a, B.legs[i].a, k), k: lerp(A.legs[i].k, B.legs[i].k, k) };
    P.hold[i] = k < 0.5 ? A.hold[i] : B.hold[i];
  }
  for (const n of ['face', 'back']) P[n] = k < 0.5 ? A[n] : B[n];
  if (A.face !== B.face) {   // expressions never snap: the brows go first, the mouth follows, the eyes change inside a blink
    P.faceB = k < 0.25 ? A.face : B.face; P.faceM = k < 0.5 ? A.face : B.face; P.faceE = k < 0.62 ? A.face : B.face;
    if (k > 0.5 && k < 0.74) P.blink = 1;
  }
  return P;
}
const pose = (o = {}) => { const P = defaultPose(); for (const k in o) if (k !== 'arms' && k !== 'legs') P[k] = o[k];
  if (o.arms) o.arms.forEach((a, i) => a && (P.arms[i] = { ...P.arms[i], ...a })); if (o.legs) o.legs.forEach((l, i) => l && (P.legs[i] = { ...P.legs[i], ...l })); return P; };
export const POSES = {
  idle: pose(),
  present: pose({ arms: [{ a: 0.35, e: 0.3 }, { a: 1.3, e: 0.5 }], face: 'smile', dir: 0.2 }),
  point: pose({ arms: [{ a: 0.2, e: 0.25 }, { a: 1.55, e: 0.04 }], face: 'determined', dir: 0.5 }),
  akimbo: pose({ arms: [{ a: 0.8, e: -1.5 }, { a: 0.8, e: -1.5 }], face: 'laugh', lean: -0.04 }),
  think: pose({ arms: [{ a: 0.3, e: 3.6 }, { a: 0.35, e: 3.15 }], face: 'smug', dir: -0.3, tilt: 0.06 }),
  shrug: pose({ arms: [{ a: 0.45, e: 1.7 }, { a: 0.45, e: 1.7 }], face: 'worried', tilt: -0.08, squash: 0.03 }),
  cheer: pose({ arms: [{ a: 2.65, e: 0.35 }, { a: 2.65, e: 0.35 }], face: 'happy', bob: 0.04 }),
  handsUp: pose({ arms: [{ a: 2.2, e: 0.7 }, { a: 2.2, e: 0.7 }], face: 'shock' }),
  fists: pose({ arms: [{ a: 0.55, e: 2.85 }, { a: 0.55, e: 2.85 }], face: 'angry', lean: 0.05 }),
  wave: pose({ arms: [{ a: 0.16, e: 0.18 }, { a: 2.5, e: 0.9 }], face: 'happy', dir: 0.3 }),
  crossed: pose({ arms: [{ a: 0.35, e: 4.3 }, { a: 0.3, e: 4.45 }], face: 'lidded', dir: -0.2 }),
  sit: pose({ sit: 1, legs: [{ a: 0.3, k: 0.25 }, { a: 0.3, k: 0.25 }], arms: [{ a: 0.35, e: 0.9 }, { a: 0.35, e: 0.9 }] }),
};

// ---------------------------------------------------------------- timing
export const EASE = {
  linear: k => k,
  inout: k => k * k * (3 - 2 * k),
  in: k => k * k, out: k => 1 - (1 - k) * (1 - k),
  back: k => { const s = 1.4; k -= 1; return 1 + k * k * ((s + 1) * k + s); },   // settles with a small overshoot
  hold: () => 0,
};
// keys: [{ t, pose, ease }] sorted by t. Between keys the pose is eased; the head and the forearms trail the body
// by `lag` seconds (overlap and follow-through), so the 1/4, 2/4, 3/4 in-betweens never move as one stiff block.
export function evalClip(keys, t, lag = 0.07) {
  const at = tt => {
    if (tt <= keys[0].t) return keys[0].pose;
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (tt < b.t) return lerpPose(a.pose, b.pose, (EASE[b.ease || 'inout'])((tt - a.t) / (b.t - a.t)));
    }
    return keys[keys.length - 1].pose;
  };
  const P = at(t), L = at(t - lag), L2 = at(t - lag * 1.6);
  P.tilt = L.tilt; P.dir = L.dir; P.dirY = L.dirY;              // head follows
  for (let i = 0; i < 2; i++) P.arms[i].e = L2.arms[i].e;       // forearms follow the upper arms
  return P;
}
// four-key walk: contact, down, passing, up (then the same with the other leg). phase 0..1 per two steps.
const WALK = [
  { legs: [{ a: 0.42, k: 0.05 }, { a: -0.36, k: 0.15 }], arms: [-0.3, 0.45], bob: 0.0, lean: 0.02 },   // contact
  { legs: [{ a: 0.26, k: 0.25 }, { a: -0.22, k: 0.45 }], arms: [-0.2, 0.35], bob: -0.045, lean: 0.03 }, // down
  { legs: [{ a: 0.02, k: 0.05 }, { a: 0.1, k: 0.85 }], arms: [0.05, 0.1], bob: 0.0, lean: 0.03 },       // passing
  { legs: [{ a: -0.18, k: 0.0 }, { a: 0.3, k: 0.4 }], arms: [0.25, -0.15], bob: 0.03, lean: 0.02 },      // up
];
export function walkPose(phase, base = POSES.idle, stride = 1, ds = Math.sign(base.dir) || 1) {
  // WALK holds screen-space angles in the walking direction (forward > 0) for the leading leg j = 0 and the trailing leg j = 1;
  // the leading leg alternates every step, and each limb is mirrored into the rig's per-side angles here.
  const step = (((phase % 1) + 1) % 1) * 2, side = step < 1 ? 0 : 1, s = step % 1;   // a dissolve can ask for a time before the shot starts
  const i = Math.floor(s * 4), k = EASE.inout(s * 4 - i), A = WALK[i];
  const B = i === 3 ? { legs: [WALK[0].legs[1], WALK[0].legs[0]], arms: [WALK[0].arms[1], WALK[0].arms[0]], bob: WALK[0].bob, lean: WALK[0].lean } : WALK[i + 1];
  const P = lerpPose(base, base, 0);
  for (let j = 0; j < 2; j++) {
    const limb = side ? 1 - j : j, sd = limb ? 1 : -1;
    const th = lerp(A.legs[j].a, B.legs[j].a, k) * stride, kk = lerp(A.legs[j].k, B.legs[j].k, k);
    P.legs[limb] = { a: sd * ds * th, k: sd * ds * kk };
    if (!base.hold[limb]) { const ta = lerp(A.arms[j], B.arms[j], k) * stride; P.arms[limb] = { a: 0.14 + sd * ds * ta, e: sd * ds * (0.2 + Math.max(0, ta) * 0.5) }; }
  }
  const ph = ((phase % 1) + 1) % 1, st = ph * 2 * Math.PI * 2;   // st: one cycle per step
  P.bob = lerp(A.bob, B.bob, k) * stride * 1.6; P.lean = base.lean + ds * lerp(A.lean, B.lean, k);
  P.hb = (base.hb || 0) + 0.034 * Math.sin(st - 0.95) * stride;          // the head overshoots the body's bounce, a beat late
  P.tilt = (base.tilt || 0) + 0.055 * Math.sin(st / 2 + 0.4) * stride;   // and rolls a little towards the leading foot each step
  return P;
}

// ---------------------------------------------------------------- drawing
// ctx: 2D context; o.x, o.y: canvas position of the ground point under the character; o.px: pixels per world unit;
// o.T: time in seconds (blinks, breath); o.phase: per-character offset.
function drawCharacterInner(c, L, P, o) {
  const { px, T = 0, phase = 0 } = o, ox = o.x, oy = o.y;
  const S = SPEC, ol = S.OL * px;
  const X = x => ox + x * px, Y = y => oy - y * px;
  c.save(); c.lineCap = c.lineJoin = 'round'; c.globalAlpha = P.alpha;
  if (P.face === 'shock') c.translate(Math.sin(T * 97) * 0.01 * px, Math.sin(T * 83) * 0.007 * px);   // startle jitter
  const breath = Math.sin(T * 2.6 + phase) * 0.5 + 0.5, build = L.build ?? 1;
  const SHl = (SHAPES[L.shape || 'bean'] || SHAPES.bean).leg, hip = lerp(S.HIP * SHl, S.SIT_HIP, P.sit) + P.bob, lean = P.lean;
  const sq = P.squash + breath * 0.006;   // squash: wider, shorter body
  const rot = (x, y, cx = 0, cy = hip, a = lean) => { const dx = x - cx, dy = y - cy, cs = Math.cos(a), sn = Math.sin(a); return [cx + dx * cs + dy * sn, cy - dx * sn + dy * cs]; };
  const dirv = (a, sd) => [sd * Math.sin(a), -Math.cos(a)];
  const path = pts => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); };
  const fillStroke = (fill, w = 1) => { if (fill) { c.fillStyle = fill; c.fill(); } c.strokeStyle = LINE; c.lineWidth = ol * w; c.stroke(); };
  const ell = (x, y, rx, ry, a = 0) => { c.beginPath(); c.ellipse(X(x), Y(y), Math.max(0.001, rx * px), Math.max(0.001, ry * px), -a, 0, Math.PI * 2); };
  const turn = P.dir * 0.45, back = P.back, sy = Math.abs(turn), SH = SHAPES[L.shape || 'bean'];
  const lx = o.light?.[0] ?? -0.6, ly = o.light?.[1] ?? 0.8, far = lx < 0 ? 1 : -1;   // light direction on screen; `far` is the shaded side
  const bodyTop = hip + S.BODY_H * SH.h * (1 - sq) - 0.1, bw = S.BODY_W * build * (1 + sq * 1.5) * (1 - 0.2 * sy);   // turning narrows the body
  const shY = hip + 0.6 * SH.h * (1 - sq), shx = bw * (SH.t * 0.55 + SH.m * 0.45) * 0.95 * (1 - 0.45 * sy);
  const shoulders = [rot(-shx + turn * 0.05, shY), rot(shx + turn * 0.05, shY)];
  // soft contact shadow on the ground, pushed away from the light
  if (!o.noShadow) { c.save(); c.shadowColor = 'rgba(0,0,0,.25)'; c.shadowBlur = 0.06 * px; ell(-lx * 0.15, 0.0, 0.36 * bw / 0.37 * Math.max(SH.b, 1), 0.05); c.fillStyle = 'rgba(0,0,0,.16)'; c.fill(); c.restore(); }

  // cape behind everything
  if (L.cape) {
    const sw = Math.sin(T * 1.3 + phase) * 0.03, a = rot(-bw * 0.6, bodyTop - 0.06), b = rot(bw * 0.6, bodyTop - 0.06);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1]));
    c.quadraticCurveTo(X(-bw * 1.5 + sw), Y(hip + 0.2), X(-bw * 1.35 + sw), Y(hip - 0.55));
    c.quadraticCurveTo(X(0), Y(hip - 0.64), X(bw * 1.35 + sw), Y(hip - 0.55));
    c.quadraticCurveTo(X(bw * 1.5 + sw), Y(hip + 0.2), X(b[0]), Y(b[1])); c.closePath();
    const g = c.createLinearGradient(X(-bw * 1.4), 0, X(bw * 1.4), 0); g.addColorStop(0, shade(L.cape, 0.1)); g.addColorStop(1, shade(L.cape, -0.3)); fillStroke(g);
  }
  // legs: one dark line each, an angular knee only when bent, small rounded shoes
  const feet = [];
  P.legs.forEach((l, i) => {
    const sd = i ? 1 : -1, h = [sd * bw * 0.36 * Math.min(SH.b, 1.15) * (1 - 0.55 * sy), hip];
    const th = S.THIGH * SHl * (1 - 0.82 * P.sit), d1 = dirv(l.a, sd), kn = [h[0] + d1[0] * th, h[1] + d1[1] * th];   // seated: the thigh points at the lens
    const d2 = dirv(l.a - l.k, sd), ft = [kn[0] + d2[0] * S.SHIN * SHl, kn[1] + d2[1] * S.SHIN * SHl];
    path([h, kn, ft]); c.strokeStyle = LINE; c.lineWidth = S.LIMB * px; c.stroke();
    feet.push(ft);
    const fd = turn ? Math.sign(turn) : sd * 0.6;
    ell(ft[0] + fd * 0.035, ft[1] + 0.02, 0.07, 0.035); c.fillStyle = L.shoes || LINE; c.fill(); if (L.shoes) { c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke(); }
  });
  // dress skirt / coat tails between body and legs
  if (L.garment === 'dress') {
    const a = rot(-bw * 0.9, hip + 0.18), b = rot(bw * 0.9, hip + 0.18);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.quadraticCurveTo(X(-bw * 1.3), Y(hip - 0.2), X(-bw * 1.28), Y(hip - 0.38));
    c.quadraticCurveTo(X(0), Y(hip - 0.46), X(bw * 1.28), Y(hip - 0.38)); c.quadraticCurveTo(X(bw * 1.3), Y(hip - 0.2), X(b[0]), Y(b[1])); c.closePath();
    const g = c.createLinearGradient(X(-bw * 1.3), 0, X(bw * 1.3), 0); g.addColorStop(0, shade(L.body, 0.12)); g.addColorStop(0.55, L.body); g.addColorStop(1, shade(L.body, -0.25)); fillStroke(g);
    c.strokeStyle = shade(L.body, -0.22); c.lineWidth = 0.01 * px;
    for (const x of [-0.5, 0, 0.5]) { c.beginPath(); c.moveTo(X(x * bw * 0.8), Y(hip + 0.05)); c.quadraticCurveTo(X(x * bw * 1.1), Y(hip - 0.2), X(x * bw * 1.25), Y(hip - 0.4)); c.stroke(); }
  }
  if (L.garment === 'tailcoat') {
    const a = rot(-bw * 0.7, hip + 0.02), b = rot(bw * 0.7, hip + 0.02);
    path([a, [-bw * 0.85, hip - 0.5], [-0.05, hip - 0.4], [0, hip - 0.08], [0.05, hip - 0.4], [bw * 0.85, hip - 0.5], b]); c.closePath(); fillStroke(shade(L.body, -0.15));
  }

  // body: a CAPSULE. Straight sides all the way down, a round bottom, and above the chest it narrows a little up to the neck.
  const bot = hip - 0.1, wm = bw * SH.m, wb = Math.min(bw * SH.b, wm * 1.18), nw = wm * 0.72, ys = bodyTop - 0.5, mid = bot + 0.34;
  const R = (x, y) => { const p = rot(x, y); return [X(p[0]), Y(p[1])]; };
  const bodyPath = () => {
    c.beginPath(); c.moveTo(...R(-nw, bodyTop + 0.05));
    c.bezierCurveTo(...R(-nw, bodyTop - 0.14), ...R(-wm, ys + 0.26), ...R(-wm, ys)); c.lineTo(...R(-wm, mid)); c.lineTo(...R(-wb, bot + 0.3));
    c.bezierCurveTo(...R(-wb, bot + 0.02), ...R(-wb * 0.5, bot - 0.035), ...R(0, bot - 0.035)); c.bezierCurveTo(...R(wb * 0.5, bot - 0.035), ...R(wb, bot + 0.02), ...R(wb, bot + 0.3));
    c.lineTo(...R(wm, mid)); c.lineTo(...R(wm, ys)); c.bezierCurveTo(...R(wm, ys + 0.26), ...R(nw, bodyTop - 0.14), ...R(nw, bodyTop + 0.05)); c.closePath();
  };
  // the ink is thicker on the shadow side (away from the light): a black copy of the shape sits behind, pushed toward the shadow
  const inkShadow = (pathFn, d) => { return; c.save(); c.translate(far * d * px, d * px * 0.85); pathFn(); c.fillStyle = LINE; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke(); c.restore(); };
  inkShadow(bodyPath, 0.032);
  bodyPath();
  // painted shading: a lit side, a clearly darker shadow side, a darker hem, a thin highlight line along the lit edge
  const bg = c.createLinearGradient(X(-far * wm), 0, X(far * wm), 0);
  bg.addColorStop(0, shade(L.body, 0.1)); bg.addColorStop(0.45, L.body); bg.addColorStop(1, shade(L.body, -0.3));
  c.fillStyle = bg; c.fill();
  c.save(); bodyPath(); c.clip();
  { const rim = c.createLinearGradient(X(-wm), 0, X(wm), 0); rim.addColorStop(0, 'rgba(0,0,0,.16)'); rim.addColorStop(0.2, 'rgba(0,0,0,0)'); rim.addColorStop(0.8, 'rgba(0,0,0,0)'); rim.addColorStop(1, 'rgba(0,0,0,.16)'); c.fillStyle = rim; c.fillRect(0, 0, c.canvas.width, c.canvas.height); }   // the body turns away at both edges, like a cylinder
  const hg = c.createLinearGradient(0, Y(bot + 0.5), 0, Y(bot - 0.04)); hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,.22)'); c.fillStyle = hg; c.fillRect(0, Y(bot + 0.5), c.canvas.width, 0.6 * px);
  { const ln = Math.hypot(lx, ly) || 1, cx0 = -lx / ln * 0.1, cy0 = bodyTop + 0.0 - ly / ln * 0.08;   // the head's shadow on the chest falls away from the light
    const hs = c.createRadialGradient(X(cx0), Y(cy0), 0.02 * px, X(cx0), Y(cy0), 0.6 * px); hs.addColorStop(0, 'rgba(0,0,0,.4)'); hs.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = hs; c.fillRect(0, Y(bodyTop + 0.7), c.canvas.width, 1.5 * px); }
  c.save(); c.translate(far * 0.05 * px, 0); bodyPath(); c.lineWidth = 0.03 * px; c.strokeStyle = 'rgba(255,255,255,.4)'; c.stroke(); c.restore();   // highlight along the lit edge
  if (!back && L.pattern) bodyPattern(c, L, { X, Y, px, wm, hip, bodyTop, bot, lean });
  if (!back) garment(c, L, P, { X, Y, px, ol, rot, hip, bodyTop, bw, bot, turn, ell, path, fillStroke, SH });
  else { c.strokeStyle = shade(L.body, -0.25); c.lineWidth = 0.01 * px; path([rot(0, bodyTop), rot(0, bot + 0.1)]); c.stroke(); }
  c.restore();
  bodyPath(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
  // collar pieces and ties sit over the body outline
  if (!back) overGarment(c, L, P, { X, Y, px, ol, rot, bodyTop, bw, turn, ell, fillStroke, hip, bot });
  if (!back && L.nametag) {   // a small brass-edged name tag pinned on the chest, on the near side
    const p = rot(-0.15 + turn * 0.16, bodyTop - 0.24), w = 0.2 * (1 - Math.abs(turn) * 0.3), h = 0.075;
    c.save(); c.translate(X(p[0]), Y(p[1])); c.rotate(-lean);
    c.beginPath(); c.roundRect(-w / 2 * px, -h / 2 * px, w * px, h * px, 0.012 * px); c.fillStyle = '#f2ead6'; c.fill(); c.strokeStyle = '#b8902e'; c.lineWidth = 0.012 * px; c.stroke();
    c.fillStyle = '#2a2018'; c.font = `700 ${0.042 * px}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(L.nametag, 0, 0.004 * px, w * 0.9 * px);
    c.restore();
  }

  // arms: soft noodles, shoulder -> elbow -> hand as one smooth curve, a dark dot for the hand
  const hands = [];
  P.arms.forEach((a, i) => {
    const sd = i ? 1 : -1, s0 = shoulders[i];
    const d1 = dirv(a.a + lean * sd, sd), el = [s0[0] + d1[0] * S.UPPER, s0[1] + d1[1] * S.UPPER];
    const fa = a.a + a.e + lean * sd, d2 = dirv(fa, sd), hd = [el[0] + d2[0] * S.FORE, el[1] + d2[1] * S.FORE];
    const cx = 2 * el[0] - (s0[0] + hd[0]) / 2, cy = 2 * el[1] - (s0[1] + hd[1]) / 2;   // control point so the curve passes the elbow
    c.beginPath(); c.moveTo(X(s0[0]), Y(s0[1])); c.quadraticCurveTo(X(cx), Y(cy), X(hd[0]), Y(hd[1]));
    c.strokeStyle = LINE; c.lineWidth = S.LIMB * px; c.stroke();
    hands[i] = { p: hd, ang: fa, sd };
  });
  hands.forEach((h, i) => { if (P.hold[i]) prop(c, h, P.hold[i], { X, Y, px, ol, ell, T }); });
  hands.forEach(h => { ell(h.p[0], h.p[1], S.HAND, S.HAND); c.fillStyle = LINE; c.fill(); });

  // head: white, a thin soft grey crescent low right, one outline
  const hc = rot(0, bodyTop + 0.37 + breath * 0.004 + (P.hb || 0)), ha = lean + P.tilt;
  c.save(); c.translate(X(hc[0]), Y(hc[1])); c.rotate(-ha); c.translate(-X(0), -Y(0));
  const RX = S.RX, RY = S.RY, fx = turn * 0.3;
  const eggPath = () => {   // hand-drawn egg: a bit wider at the cheeks, a flatter crown, slightly lopsided
    c.beginPath(); for (let i = 0; i <= 96; i++) { const th = i / 96 * Math.PI * 2, st = Math.sin(th), k = 1 + 0.032 * Math.sin(th + 0.7) + 0.02 * Math.cos(2 * th + 0.4);
      const x = RX * Math.cos(th) * k * (1 + 0.045 * (-st)) + 0.02 * st * RX, y = RY * st * k * (st > 0 ? 0.955 : 1.03); i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)); } c.closePath(); };
  if (L.hair === 'bun') { ell(0, RY * 0.95, 0.16, 0.13); fillStroke(L.hairColor); ell(-0.03, RY * 1.0, 0.05, 0.03, 0.4); c.fillStyle = shade(L.hairColor, 0.25); c.fill(); }
  { const tl = (HAIR[L.hair] || {}).tail; if (tl && L.hairColor && !back) for (const sd of tl === 2 ? [-1, 1] : [turn >= 0 ? -1 : 1]) { const bx = tl === 3 ? sd * RX * 0.35 : sd * (tl === 2 ? RX * 1.0 : RX * 0.78 + 0.05), by = tl === 3 ? RY * 0.92 : tl === 2 ? 0.02 : 0.2;   // ponytail / pigtails hang behind the head
      if (tl === 3) c.beginPath(), c.moveTo(X(bx), Y(by)), c.bezierCurveTo(X(bx + sd * 0.36), Y(by + 0.14), X(bx + sd * 0.5), Y(by - 0.35), X(bx + sd * 0.2), Y(by - 0.55)), c.bezierCurveTo(X(bx + sd * 0.12), Y(by - 0.3), X(bx + sd * 0.02), Y(by - 0.1), X(bx), Y(by));
      else { c.beginPath(); c.moveTo(X(bx), Y(by)); c.bezierCurveTo(X(bx + sd * 0.34), Y(by - 0.05), X(bx + sd * 0.34), Y(by - 0.5), X(bx + sd * 0.08), Y(by - 0.62)); c.bezierCurveTo(X(bx + sd * 0.02), Y(by - 0.4), X(bx - sd * 0.04), Y(by - 0.2), X(bx), Y(by)); }
      c.closePath();
      c.fillStyle = shade(L.hairColor, -0.08); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke(); } }
  if (L.hair === 'twinbuns' && L.hairColor && !back) for (const sd of [-1, 1]) { ell(sd * RX * 0.62, RY * 0.9, 0.12, 0.11); fillStroke(L.hairColor); ell(sd * RX * 0.62 - 0.03, RY * 0.93, 0.045, 0.03, 0.4); c.fillStyle = shade(L.hairColor, 0.25); c.fill(); }
  { const cl = (HAIR[L.hair] || {}).curtains; if (cl && L.hairColor && !back) { const bt = -0.5 * cl - 0.02, w = RX * 1.1, f2 = fx * 0.2;   // long hair falls behind the head and shoulders
      c.beginPath(); c.moveTo(X(-w + f2), Y(0.12)); c.bezierCurveTo(X(-w - 0.06 + f2), Y(-0.1), X(-w - 0.04 + f2), Y(bt + 0.1), X(-w + 0.08 + f2), Y(bt)); c.quadraticCurveTo(X(f2), Y(bt - 0.07), X(w - 0.08 + f2), Y(bt)); c.bezierCurveTo(X(w + 0.04 + f2), Y(bt + 0.1), X(w + 0.06 + f2), Y(-0.1), X(w + f2), Y(0.12)); c.closePath();
      const bg = c.createLinearGradient(X(-w), 0, X(w), 0); bg.addColorStop(0, shade(L.hairColor, -0.05)); bg.addColorStop(1, shade(L.hairColor, -0.3)); c.fillStyle = bg; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke(); } }
  inkShadow(eggPath, 0.03);
  eggPath(); c.fillStyle = '#b9c1d0'; c.fill();   // cool shade colour, then the lit face over it: a crescent on the side away from the light
  c.save(); eggPath(); c.clip();
  c.shadowColor = '#ffffff'; c.shadowBlur = 0.05 * px; ell(lx * 0.12, ly * 0.08, RX * 0.97, RY * 0.97); c.fillStyle = '#ffffff'; c.fill(); c.shadowBlur = 0;
  if (back) { ell(0, 0.02, RX * 1.02, RY * 1.02); c.fillStyle = L.hairColor || '#ffffff'; if (L.hairColor) c.fill(); }
  else hair(c, L, P, { X, Y, px, fx, RX, RY, turn, lx });
  c.restore();
  eggPath(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke();
  if (!back) hairMass(c, L, P, { X, Y, px, ol, fx, RX, RY, turn, lx });
  if (!back) hairAcc(c, L, { X, Y, px, ol, fx, RX, RY, turn });
  if (L.hair === 'curly' && L.hat !== 'top') curls(c, L, P, { X, Y, px, ol, fx, RX, RY, lx, back, turn });
  if (!back) face(c, L, P, { X, Y, px, ol, fx, T, phase, ell, sy });
  if (L.hat && !back) { c.save(); eggPath(); c.clip(); const hy = RY * 0.72 + P.hatOff, g2 = c.createLinearGradient(0, Y(hy), 0, Y(hy - 0.4)); g2.addColorStop(0, 'rgba(25,25,50,.3)'); g2.addColorStop(0.5, 'rgba(25,25,50,.1)'); g2.addColorStop(1, 'rgba(25,25,50,0)'); c.fillStyle = g2; c.fillRect(0, Y(hy + 0.3), c.canvas.width, 0.7 * px);  c.restore(); }   // the hat's shadow on the brow
  hat(c, L, P, { X, Y, px, ol, fx, RX, RY, turn, lx, far });
  c.restore();
  c.restore();
  return { hands, head: hc };
}

function garment(c, L, P, g) {
  const { X, Y, px, ol, rot, hip, bodyTop, bw, bot, turn, ell, path, fillStroke } = g, mx = turn * 0.2;
  const line = (pts, col, w) => { path(pts.map(([x, y]) => rot(x, y))); c.strokeStyle = col; c.lineWidth = w * px; c.stroke(); };
  if (L.garment === 'tailcoat') {
    // white shirt V, red vest with buttons, satin lapels
    const v = [[mx - 0.16, bodyTop + 0.02], [mx, hip + 0.18], [mx + 0.16, bodyTop + 0.02]].map(([x, y]) => rot(x, y));
    path(v); c.closePath(); fillStroke(L.shirt, 0.8);
    const vest = [[mx - 0.12, bodyTop - 0.12], [mx, hip + 0.22], [mx + 0.12, bodyTop - 0.12], [mx + 0.13, hip + 0.02], [mx, hip - 0.04], [mx - 0.13, hip + 0.02]].map(([x, y]) => rot(x, y));
    path(vest); c.closePath(); fillStroke(L.vest, 0.8);
    for (let k = 0; k < 3; k++) { const p = rot(mx, hip + 0.16 - k * 0.075); ell(p[0], p[1], 0.016, 0.016); c.fillStyle = '#e8c45a'; c.fill(); }
    for (const sd of [-1, 1]) { const l = [[mx + sd * 0.17, bodyTop + 0.01], [mx + sd * 0.05, hip + 0.16], [mx + sd * 0.2, hip + 0.42]].map(([x, y]) => rot(x, y));
      path(l); c.closePath(); fillStroke(shade(L.body, 0.22), 0.8); }
    const r = L.rose && rot(-0.2 + mx * 0.5, bodyTop - 0.14); if (r) { ell(r[0], r[1], 0.035, 0.035); fillStroke(L.rose, 0.6); }
  } else if (L.garment === 'suit') {   // a business suit: lapels, one button, no pockets (as in the references)
    for (const sd of [-1, 1]) { const a0 = rot(mx + sd * 0.02, bodyTop + 0.0), a1 = rot(mx + sd * 0.21, bodyTop - 0.03), a2 = rot(mx + sd * 0.06, hip + 0.5); path([a0, a1, a2]); c.strokeStyle = shade(L.body, -0.6); c.lineWidth = 0.015 * px; c.stroke(); }
    const bp = rot(mx, hip + 0.3); ell(bp[0], bp[1], 0.026, 0.026); c.fillStyle = shade(L.body, -0.6); c.fill();
  } else if (L.garment === 'coat') {
    if (L.tie) for (const sd of [-1, 1]) { const a0 = rot(mx + sd * 0.02, bodyTop + 0.0), a1 = rot(mx + sd * 0.2, bodyTop - 0.02), a2 = rot(mx + sd * 0.07, hip + 0.45); path([a0, a1, a2]); c.strokeStyle = shade(L.body, -0.55); c.lineWidth = 0.014 * px; c.stroke(); }   // suit lapels
    // buttoned placket with stitching, two pocket flaps, a collar
    line([[mx - 0.035, bodyTop - 0.02], [mx - 0.035, bot + 0.04]], shade(L.body, -0.3), 0.008);
    c.setLineDash([0.022 * px, 0.016 * px]); line([[mx - 0.06, bodyTop - 0.05], [mx - 0.06, bot + 0.05]], shade(L.body, 0.4), 0.006); c.setLineDash([]);
    for (const cx of [-0.11, 0.11]) for (let k = 0; k < 3; k++) { const p = rot(mx + cx, hip + 0.4 - k * 0.15); ell(p[0], p[1], 0.032, 0.032); c.fillStyle = '#16110f'; c.fill(); ell(p[0] - 0.008, p[1] + 0.01, 0.008, 0.007); c.fillStyle = 'rgba(255,255,255,.55)'; c.fill(); }   // double-breasted, big black buttons
    for (const sd of [-1, 1]) {
      if (sd * turn < -0.55) continue;   // the far pocket turns out of view
      const a = [mx + sd * 0.17 * (1 - Math.abs(turn) * (sd * turn < 0 ? 0.5 : 0.1)), hip + 0.12];
      path([[a[0] - 0.08, a[1]], [a[0] + 0.08, a[1]], [a[0] + 0.07, a[1] - 0.055], [a[0] - 0.07, a[1] - 0.055]].map(([x, y]) => rot(x, y))); c.closePath(); fillStroke(shade(L.body, -0.12), 0.6);
      c.setLineDash([0.018 * px, 0.014 * px]); line([[a[0] - 0.065, a[1] - 0.012], [a[0] + 0.065, a[1] - 0.012]], shade(L.body, 0.4), 0.005); c.setLineDash([]);
    }
  } else if (L.garment === 'dress') {
    // waist seam and a row of small buttons
    line([[-bw, hip + 0.18], [0, hip + 0.15], [bw, hip + 0.18]], shade(L.body, -0.28), 0.009);
    for (let k = 0; k < 3; k++) { const p = rot(mx, hip + 0.5 - k * 0.1); ell(p[0], p[1], 0.014, 0.014); c.fillStyle = '#ffffff'; c.fill(); }
  } else {   // shirt: placket and a breast pocket
    line([[mx, bodyTop - 0.02], [mx, bot + 0.06]], shade(L.body, -0.28), 0.008);
    for (let k = 0; k < 3; k++) { const p = rot(mx + 0.025, hip + 0.42 - k * 0.14); ell(p[0], p[1], 0.014, 0.014); c.fillStyle = shade(L.body, 0.45); c.fill(); }
    path([[mx - 0.2, hip + 0.48], [mx - 0.08, hip + 0.48], [mx - 0.08, hip + 0.36], [mx - 0.2, hip + 0.36]].map(([x, y]) => rot(x, y))); c.closePath(); c.strokeStyle = shade(L.body, -0.25); c.lineWidth = 0.007 * px; c.stroke();
  }
}
function overGarment(c, L, P, g) {
  const { X, Y, px, ol, rot, bodyTop, bw, turn, ell, fillStroke } = g, mx = turn * 0.2;
  bodyGear(c, L, P, g);
  if (L.epaulettes) for (const sd of [-1, 1]) { const p = rot(sd * bw * 0.62 + mx * 0.3, bodyTop - 0.1); c.save(); c.translate(X(p[0]), Y(p[1])); c.rotate(sd * 0.35);
    c.beginPath(); c.roundRect(-0.075 * px, -0.03 * px, 0.15 * px, 0.06 * px, 0.01 * px); c.fillStyle = L.epaulettes; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.5; c.stroke();
    c.fillStyle = '#d9b84a'; c.fillRect(-0.02 * px, -0.03 * px, 0.016 * px, 0.06 * px); c.fillRect(0.012 * px, -0.03 * px, 0.016 * px, 0.06 * px); c.restore(); }
  if (L.medals) for (let k = 0; k < L.medals; k++) { const p = rot(0.1 + mx * 0.2 + k * 0.075, bodyTop - 0.3 - (k % 2) * 0.02); ell(p[0], p[1], 0.027, 0.027); fillStroke(['#d9b84a', '#c0392b', '#d9b84a', '#3a6ea5'][k % 4], 0.5);
    c.beginPath(); c.moveTo(X(p[0] - 0.012), Y(p[1] + 0.025)); c.lineTo(X(p[0]), Y(p[1] + 0.07)); c.lineTo(X(p[0] + 0.012), Y(p[1] + 0.025)); c.fillStyle = ['#c0392b', '#2a5a3a'][k % 2]; c.fill(); }
  if (L.bow) {
    const p = rot(mx, bodyTop - 0.03);
    c.beginPath(); c.moveTo(X(p[0]), Y(p[1])); c.lineTo(X(p[0] - 0.1), Y(p[1] + 0.05)); c.lineTo(X(p[0] - 0.1), Y(p[1] - 0.05)); c.closePath();
    c.moveTo(X(p[0]), Y(p[1])); c.lineTo(X(p[0] + 0.1), Y(p[1] + 0.05)); c.lineTo(X(p[0] + 0.1), Y(p[1] - 0.05)); c.closePath(); fillStroke(L.bow, 0.8);
    ell(p[0], p[1], 0.026, 0.026); fillStroke(shade(L.bow, -0.15), 0.7);
  }
  if (L.scarf) {
    const a = rot(-bw * 0.62, bodyTop - 0.02), b = rot(bw * 0.62, bodyTop - 0.02);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.quadraticCurveTo(X(mx), Y(bodyTop - 0.1), X(b[0]), Y(b[1])); c.lineTo(X(b[0]), Y(b[1] - 0.07)); c.quadraticCurveTo(X(mx), Y(bodyTop - 0.17), X(a[0]), Y(a[1] - 0.07)); c.closePath(); fillStroke(L.scarf, 0.8);
    const e = rot(mx + 0.12, bodyTop - 0.1); c.beginPath(); c.moveTo(X(e[0] - 0.04), Y(e[1])); c.lineTo(X(e[0] + 0.05), Y(e[1])); c.lineTo(X(e[0] + 0.08), Y(e[1] - 0.3)); c.lineTo(X(e[0] - 0.01), Y(e[1] - 0.28)); c.closePath(); fillStroke(L.scarf, 0.8);
    c.strokeStyle = shade(L.scarf, -0.3); c.lineWidth = 0.008 * px; for (const k of [0.1, 0.2]) { c.beginPath(); c.moveTo(X(e[0] - 0.01 + k * 0.15), Y(e[1] - k * 1.2)); c.lineTo(X(e[0] + 0.07 + k * 0.05), Y(e[1] - k * 1.2)); c.stroke(); }
  }
  if (L.tie) {   // a long tie under the collar
    const a = rot(mx, bodyTop - 0.06), b = rot(mx - 0.035, bodyTop - 0.13), d = rot(mx - 0.05, bodyTop - 0.42), e = rot(mx, bodyTop - 0.48), f = rot(mx + 0.05, bodyTop - 0.42), h = rot(mx + 0.035, bodyTop - 0.13);
    c.beginPath(); [a, b, d, e, f, h].forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); c.closePath(); fillStroke(L.tie, 0.7);
    c.strokeStyle = shade(L.tie, -0.3); c.lineWidth = 0.012 * px; for (const k of [0.2, 0.3, 0.4]) { const u = rot(mx - 0.04, bodyTop - k), v = rot(mx + 0.04, bodyTop - k + 0.04); c.beginPath(); c.moveTo(X(u[0]), Y(u[1])); c.lineTo(X(v[0]), Y(v[1])); c.stroke(); }
  }
  if (L.collar || L.garment === 'shirt' || L.garment === 'coat' || L.garment === 'suit') {
    const col = L.collar || (L.garment === 'coat' ? shade(L.body, -0.12) : shade(L.body, 0.15));
    if (!L.scarf) for (const sd of [-1, 1]) { const a = rot(mx + sd * 0.01, bodyTop - 0.02), b = rot(mx + sd * 0.15, bodyTop + 0.0), d = rot(mx + sd * 0.1, bodyTop - 0.12);
      c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(b[0]), Y(b[1])); c.lineTo(X(d[0]), Y(d[1])); c.closePath(); fillStroke(col, 0.7); }
  }
}
function hair(c, L, P, g) {
  const { X, Y, px, fx, RX, RY, turn, lx } = g;
  if (!L.hairColor || L.hat === 'top' || L.hair === 'curly') return;
  if (Math.abs(turn) > 0.45) {   // turned well away: the hair mass shows on the back of the head
    const sb = -Math.sign(turn), k = (Math.abs(turn) - 0.45) / 0.55; c.beginPath(); c.ellipse(X(sb * RX * 0.9), Y(0.08), k * 0.3 * px, RY * 1.0 * px, 0, 0, 7); c.fillStyle = shade(L.hairColor, -0.1); c.fill();
  }
}
// hair as the references draw it: one opaque mass that follows the head outline, a fringe of locks, strand lines, a darker underside and the head's own thick outline.
// L.hair picks the cut: short (default), side (a swoop), spiky, bowl, long (curtains beside the face), old (bald crown, grey side wisps), bun / curly are drawn elsewhere
const HAIR = {   // tips: the hairline from the right temple to the left, as [x / RX, y]
  short: { tips: [[0.92, 0.12], [0.62, 0.33], [0.29, 0.2], [-0.12, 0.34], [-0.46, 0.19], [-0.94, 0.14]] },
  side: { tips: [[0.92, 0.14], [0.55, 0.33], [0.1, 0.27], [-0.3, 0.22], [-0.65, 0.2], [-0.94, 0.12]], swoop: 1 },
  spiky: { tips: [[0.92, 0.16], [0.6, 0.35], [0.2, 0.31], [-0.2, 0.35], [-0.6, 0.31], [-0.94, 0.16]], spikes: 7 },
  bowl: { tips: [[1.0, 0.04], [0.94, 0.3], [0.5, 0.34], [0, 0.31], [-0.5, 0.34], [-0.94, 0.3], [-1.0, 0.04]] },
  long: { tips: [[0.92, 0.28], [0.5, 0.35], [0.0, 0.3], [-0.5, 0.35], [-0.94, 0.28]], curtains: 1 },
  old: { bald: 1 },
  slick: { tips: [[0.9, 0.1], [0.55, 0.27], [0.1, 0.3], [-0.35, 0.28], [-0.7, 0.24], [-0.92, 0.1]], swoop: 1 },   // slicked back, a high clean hairline
  receding: { tips: [[0.9, 0.1], [0.62, 0.3], [0.38, 0.4], [0.1, 0.27], [-0.38, 0.4], [-0.62, 0.3], [-0.9, 0.1]], swoop: 1 },   // an M hairline
  buzz: { tips: [[0.9, 0.14], [0.5, 0.3], [0, 0.32], [-0.5, 0.3], [-0.9, 0.14]], swoop: 1 },   // cropped close
  bob: { tips: [[0.92, 0.1], [0.55, 0.32], [0.0, 0.3], [-0.55, 0.32], [-0.92, 0.1]], curtains: 0.8 },
  pony: { tips: [[0.92, 0.22], [0.55, 0.3], [0.05, 0.27], [-0.5, 0.3], [-0.92, 0.22]], swoop: 1, tail: 1 },
  quiff: { tips: [[0.9, 0.14], [0.6, 0.3], [0.2, 0.3], [-0.3, 0.26], [-0.65, 0.22], [-0.92, 0.14]], swoop: 1, quiff: 1 },   // a pompadour front
  flat: { tips: [[0.9, 0.2], [0.5, 0.3], [0, 0.32], [-0.5, 0.3], [-0.9, 0.2]], swoop: 1, flat: 1 },   // flat top
  pixie: { tips: [[0.9, 0.18], [0.5, 0.3], [0.05, 0.22], [-0.4, 0.3], [-0.9, 0.16]], swoop: 1, spikes: 5, amp: 0.05 },
  bangs: { tips: [[0.92, 0.1], [0.5, 0.17], [0, 0.17], [-0.5, 0.17], [-0.92, 0.1]], curtains: 1.25 },   // long, straight fringe
  twinbuns: { tips: [[0.92, 0.2], [0.5, 0.3], [0.05, 0.27], [-0.5, 0.3], [-0.92, 0.2]], swoop: 1, buns: 1 },
  highpony: { tips: [[0.92, 0.18], [0.5, 0.28], [0.05, 0.25], [-0.5, 0.28], [-0.92, 0.18]], swoop: 1, tail: 3 },
  pig: { tips: [[0.92, 0.18], [0.5, 0.31], [0.0, 0.28], [-0.5, 0.31], [-0.92, 0.18]], swoop: 1, tail: 2 },
};
function hairMass(c, L, P, g) {
  const { X, Y, px, ol, fx, RX, RY, turn, lx } = g;
  if (!L.hairColor || L.hat === 'top' || L.hair === 'curly') return;
  const col = L.hairColor, st = HAIR[L.hair] || HAIR.short, lo = L.hat ? (['knit', 'bowler', 'straw'].includes(L.hat) ? -0.1 : -0.045) : 0, sw = -turn * 0.12;
  const tips = (st.tips || []).map(([f, y], i, A) => [f * RX + fx * 0.3 + sw * (f > 0 ? 0.6 : 1), y + (i && i < A.length - 1 && y > 0.1 ? lo : 0)]);
  const arc = (a0, a1, n) => { for (let i = 0; i <= n; i++) { const th = a0 + (a1 - a0) * i / n, sn = Math.sin(th), k = 1 + 0.032 * Math.sin(th + 0.7) + 0.02 * Math.cos(2 * th + 0.4), G = 1 + 0.03 * Math.max(0, sn);   // the head's own egg formula, a hair's breadth bigger, so the hair sits on the head
      let x = RX * Math.cos(th) * k * (1 + 0.045 * (-sn)) + 0.02 * sn * RX, y = RY * sn * k * (sn > 0 ? 0.955 : 1.03);
      x *= G; y *= G; if (st.quiff) y += 0.2 * Math.exp(-(((th - 0.9) / 0.4) ** 2)) * sn; if (st.flat && sn > 0.55) y = Math.min(y, RY * 0.8) + 0.12 * Math.min(1, (sn - 0.55) * 3); if (st.spikes) y += (st.amp || 0.12) * (1 - Math.abs(((th * st.spikes / Math.PI) % 1) * 2 - 1)) * Math.max(0, (sn - 0.74) / 0.26); c.lineTo(X(x), Y(y)); } };
  const tA = tips.length ? Math.asin(Math.min(0.95, tips[0][1] / RY)) : 0, tB = tips.length ? Math.asin(Math.min(0.95, tips[tips.length - 1][1] / RY)) : 0;   // the hair starts where the hairline meets the head, never lower: no side walls
  const ex = th => RX * (1 + 0.03 * Math.max(0, Math.sin(th))) * (Math.cos(th) * (1 + 0.032 * Math.sin(th + 0.7) + 0.02 * Math.cos(2 * th + 0.4)) * (1 - 0.045 * Math.sin(th)) + 0.02 * Math.sin(th));
  const ey = th => { const sn = Math.sin(th); return RY * sn * (1 + 0.032 * Math.sin(th + 0.7) + 0.02 * Math.cos(2 * th + 0.4)) * 0.955 * (1 + 0.03 * Math.max(0, sn)); };
  if (tips.length) { tips[0][0] = ex(tA); tips[0][1] = ey(tA); tips[tips.length - 1][0] = ex(Math.PI - tB); tips[tips.length - 1][1] = ey(Math.PI - tB); }
  const path = () => { c.beginPath(); arc(Math.PI - tB, tA, 56);
    c.lineTo(X(tips[0][0]), Y(tips[0][1]));
    for (let i = 1; i < tips.length; i++) { const [x, y] = tips[i], [x0, y0] = tips[i - 1]; if (i === 1 || i === tips.length - 1) c.lineTo(X(x), Y(y)); else if (i % 2 && !st.swoop) c.quadraticCurveTo(X((x + x0) / 2 + 0.03), Y(Math.max(y, y0) + 0.05), X(x), Y(y)); else if (st.swoop) c.quadraticCurveTo(X((x + x0) / 2), Y(Math.max(y, y0) + 0.04), X(x), Y(y)); else c.lineTo(X(x), Y(y)); }
    c.closePath(); };
  if (st.bald) {   // an old man: nothing on top, a grey crescent of hair over each ear, inside the head outline
    for (const sd of [-1, 1]) { c.beginPath(); for (let i = 0; i <= 14; i++) { const a = -0.25 + 0.95 * i / 14; c.lineTo(X(sd * RX * 1.02 * Math.cos(a)), Y(0.02 + RY * Math.sin(a))); } for (let i = 14; i >= 0; i--) { const a = -0.25 + 0.95 * i / 14; c.lineTo(X(sd * RX * 0.84 * Math.cos(a)), Y(0.02 + RY * 0.86 * Math.sin(a))); } c.closePath();
      c.fillStyle = col; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.85; c.lineJoin = 'round'; c.stroke(); } return; }
  if (L.tuft) { c.beginPath(); const tx = fx * 0.25 + 0.04, ty = RY + 0.03; c.moveTo(X(tx - 0.08), Y(ty)); c.bezierCurveTo(X(tx - 0.12), Y(ty + 0.2), X(tx + 0.1), Y(ty + 0.26), X(tx + 0.17), Y(ty + 0.12)); c.bezierCurveTo(X(tx + 0.07), Y(ty + 0.17), X(tx + 0.02), Y(ty + 0.08), X(tx + 0.08), Y(ty)); c.closePath();
    c.fillStyle = col; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke(); }
  path(); c.fillStyle = shade(col, -0.1); c.fill(); path(); const hg = c.createLinearGradient(X(lx * RX * 0.6), Y(RY + 0.1), X(-lx * RX * 0.4), Y(0.05)); hg.addColorStop(0, shade(col, 0.1)); hg.addColorStop(0.6, col); hg.addColorStop(1, shade(col, -0.2)); c.fillStyle = hg; c.fill();
  c.save(); path(); c.clip(); c.lineCap = 'round';
  const n = 8; for (let i = 0; i < n; i++) { const u = i / (n - 1), x1 = (-0.42 + u * 0.84) * RX + fx * 0.25, tt = tips[Math.min(tips.length - 1, Math.round((1 - u) * (tips.length - 1)))], xe = tt[0], ye = tt[1] + 0.01;   // strand lines from the crown to the hairline
    c.strokeStyle = i % 2 ? shade(col, 0.16) : shade(col, -0.3); c.lineWidth = (i % 2 ? 0.011 : 0.009) * px; c.beginPath(); c.moveTo(X(x1 * 0.7), Y(RY + 0.02)); c.bezierCurveTo(X(x1 * 1.15), Y(0.5), X(xe + 0.04), Y(0.42), X(xe), Y(ye)); c.stroke(); }
  c.restore();
  path(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke();
}
// curly hair: a scalloped mass of bumps over the crown, drawn over the head outline, each bump shaded and with a curl
function curls(c, L, P, g) {
  const { X, Y, px, ol, fx, RX, RY, lx, back, turn } = g, N = 11, R = 0.115;
  const pts = [];
  for (let i = 0; i < N; i++) { const a = Math.PI * (1.08 - 1.16 * i / (N - 1)); pts.push([Math.cos(a) * RX * 0.95 + fx * 0.15 * (1 - Math.abs(Math.cos(a))), Math.sin(a) * RY * 0.88 + 0.08 + (i % 2) * 0.02]); }
  if (!back) for (let i = 1; i < N - 1; i++) pts.push([pts[i][0] * 0.65 + fx * 0.2, pts[i][1] * 0.75 + 0.08]);
  else for (let x = -0.3; x <= 0.3; x += 0.15) for (let y = -0.25; y <= 0.15; y += 0.15) pts.push([x, y]);
  if (Math.abs(turn) > 0.2) { const sb = -Math.sign(turn); for (let y = -0.2; y <= 0.2; y += 0.13) pts.push([sb * RX * 0.8, y]); }
  pts.forEach(([x, y]) => { c.beginPath(); c.arc(X(x), Y(y), (R + 0.016) * px, 0, 7); c.fillStyle = LINE; c.fill(); });   // outline: a slightly larger dark bump under each
  pts.forEach(([x, y], i) => { const gr = c.createRadialGradient(X(x + lx * 0.04), Y(y + 0.05), 0.01 * px, X(x), Y(y), R * px);
    gr.addColorStop(0, shade(L.hairColor, 0.3)); gr.addColorStop(1, shade(L.hairColor, -0.2)); c.beginPath(); c.arc(X(x), Y(y), R * px, 0, 7); c.fillStyle = gr; c.fill(); });
  c.strokeStyle = shade(L.hairColor, -0.45); c.lineWidth = 0.01 * px;
  pts.forEach(([x, y], i) => { c.beginPath(); c.arc(X(x + 0.01), Y(y - 0.01), R * 0.5 * px, 0.6 + i, 3.4 + i); c.stroke(); });
}
// head accessories: a hair ribbon, a headband, earrings
function hairAcc(c, L, g) {
  const { X, Y, px, ol, fx, RX, RY, turn } = g, sd = turn > 0.2 ? -1 : 1;
  if (L.hband) { c.lineCap = 'round'; c.beginPath(); c.ellipse(X(fx * 0.2), Y(0.02), RX * 1.0 * px, RY * 1.0 * px, 0, Math.PI * 1.12, Math.PI * 1.88); c.strokeStyle = LINE; c.lineWidth = 0.05 * px + ol; c.stroke(); c.strokeStyle = L.hband; c.lineWidth = 0.05 * px; c.stroke(); }
  if (L.hbow) { const x = fx * 0.3 + RX * 0.5 * sd, y = RY * 0.82; c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x + 0.17), Y(y + 0.1)); c.lineTo(X(x + 0.17), Y(y - 0.09)); c.closePath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x - 0.17), Y(y + 0.1)); c.lineTo(X(x - 0.17), Y(y - 0.09)); c.closePath(); c.fillStyle = L.hbow; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.8; c.lineJoin = 'round'; c.stroke(); c.beginPath(); c.arc(X(x), Y(y), 0.04 * px, 0, 7); c.fillStyle = shade(L.hbow, -0.2); c.fill(); c.stroke(); }
  if (L.earring) for (const e of [-1, 1]) { if (e * turn > 0.55) continue; const x = e * RX * (1 - Math.abs(turn) * 0.2) + fx * 0.2, y = -0.14; c.beginPath(); c.arc(X(x), Y(y), 0.03 * px, 0, 7); c.fillStyle = L.earring; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke(); }
}
function hat(c, L, P, g) {
  const { X, Y, px, ol, fx, RX, RY, turn, lx, far } = g;
  const y0 = RY * 0.7 + P.hatOff + (L.hairColor && L.hair !== 'curly' && L.hat !== 'top' ? 0.02 : 0);
  if (L.hat === 'officer') {   // Soviet-style service cap: a flat flaring crown, a band, a gold-piped edge, a red-star cockade, a glossy visor
    c.save(); c.translate(X(fx * 0.3), Y(y0 + 0.005));
    const crown = () => { c.beginPath(); c.moveTo(-0.4 * px, -0.1 * px); c.lineTo(-0.5 * px, -0.27 * px); c.quadraticCurveTo(0, -0.34 * px, 0.5 * px, -0.27 * px); c.lineTo(0.4 * px, -0.1 * px); c.closePath(); };
    crown(); const cg = c.createLinearGradient(lx * 0.5 * px, -0.3 * px, -lx * 0.5 * px, -0.05 * px); cg.addColorStop(0, shade(L.hatColor, 0.28)); cg.addColorStop(1, shade(L.hatColor, -0.3)); c.fillStyle = cg; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.lineJoin = 'round'; c.stroke();
    c.beginPath(); c.ellipse(0, -0.275 * px, 0.5 * px, 0.045 * px, 0, 0, 7); c.fillStyle = shade(L.hatColor, 0.2); c.fill(); c.stroke();   // the flat top
    c.strokeStyle = '#d8b44a'; c.lineWidth = 0.012 * px; c.beginPath(); c.moveTo(-0.495 * px, -0.268 * px); c.quadraticCurveTo(0, -0.325 * px, 0.495 * px, -0.268 * px); c.stroke();
    c.beginPath(); c.roundRect(-0.4 * px, -0.115 * px, 0.8 * px, 0.115 * px, 0.015 * px); c.fillStyle = shade(L.hatColor, -0.45); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.beginPath(); c.moveTo((-0.4 + turn * 0.1) * px, -0.005 * px); c.quadraticCurveTo(turn * 0.15 * px, 0.085 * px, (0.4 + turn * 0.1) * px, -0.005 * px); c.closePath(); c.fillStyle = '#121014'; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 0.014 * px; c.beginPath(); c.moveTo((-0.25 + turn * 0.1) * px, 0.03 * px); c.quadraticCurveTo(turn * 0.12 * px, 0.065 * px, (0.15 + turn * 0.1) * px, 0.035 * px); c.stroke();
    c.beginPath(); c.ellipse(fx * 0.2 * px, -0.06 * px, 0.055 * px, 0.05 * px, 0, 0, 7); c.fillStyle = '#d8b44a'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke();
    c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.02 : 0.045; const x = fx * 0.2 * px + Math.cos(a) * r * px, y = -0.06 * px + Math.sin(a) * r * px; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); c.fillStyle = '#c4261e'; c.fill();
    c.restore();
  }
  if (L.hat === 'peak') {   // keeper's peaked cap: a soft crown, a band with a brass badge, a glossy black visor
    c.save(); c.translate(X(fx * 0.3), Y(y0 + 0.01));
    const crown = () => { c.beginPath(); c.moveTo(-0.42 * px, -0.04 * px); c.bezierCurveTo(-0.5 * px, -0.34 * px, 0.5 * px, -0.36 * px, 0.44 * px, -0.04 * px); c.closePath(); };
    crown(); const cg = c.createLinearGradient(lx * 0.4 * px, -0.34 * px, -lx * 0.4 * px, 0); cg.addColorStop(0, shade(L.hatColor, 0.22)); cg.addColorStop(1, shade(L.hatColor, -0.25)); c.fillStyle = cg; c.fill();
    c.save(); crown(); c.clip(); c.strokeStyle = shade(L.hatColor, -0.35); c.lineWidth = 0.008 * px; for (const x of [-0.18, 0.18]) { c.beginPath(); c.moveTo(x * 0.3 * px, -0.31 * px); c.quadraticCurveTo(x * px, -0.2 * px, x * 1.5 * px, -0.04 * px); c.stroke(); } c.restore();
    crown(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.beginPath(); c.roundRect(-0.43 * px, -0.12 * px, 0.86 * px, 0.11 * px, 0.02 * px); c.fillStyle = shade(L.hatColor, -0.35); c.fill(); c.stroke();
    c.beginPath(); c.moveTo((-0.4 + turn * 0.1) * px, -0.01 * px); c.quadraticCurveTo(turn * 0.15 * px, 0.11 * px, (0.4 + turn * 0.1) * px, -0.01 * px); c.closePath(); c.fillStyle = '#141216'; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 0.014 * px; c.beginPath(); c.moveTo((-0.25 + turn * 0.1) * px, 0.025 * px); c.quadraticCurveTo(turn * 0.12 * px, 0.06 * px, (0.15 + turn * 0.1) * px, 0.03 * px); c.stroke();
    c.beginPath(); c.ellipse(fx * 0.2 * px, -0.07 * px, 0.05 * px, 0.045 * px, 0, 0, 7); c.fillStyle = '#e2b84a'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 0.02 * px; c.beginPath(); c.moveTo(-0.3 * px, -0.2 * px); c.quadraticCurveTo(-0.18 * px, -0.29 * px, 0, -0.3 * px); c.stroke();
    c.restore();
  }
  if (L.headset) {   // operator's headset: a band over the crown, ear cups, a mic arm
    const sd = turn >= 0 ? -1 : 1;
    c.strokeStyle = '#2a2a30'; c.lineWidth = 0.035 * px; c.beginPath(); c.ellipse(X(fx * 0.2), Y(0.02), RX * 1.02 * px, RY * 1.02 * px, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
    for (const e of [-1, 1]) { if (e * turn > 0.6) continue; c.beginPath(); c.ellipse(X(e * RX * (1 - Math.abs(turn) * 0.3)), Y(-0.02), 0.07 * px, 0.11 * px, 0, 0, 7); c.fillStyle = '#34343c'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.8; c.stroke(); }
    c.strokeStyle = '#2a2a30'; c.lineWidth = 0.02 * px; c.beginPath(); c.moveTo(X(sd * RX * 0.95), Y(-0.08)); c.quadraticCurveTo(X(sd * 0.35), Y(-0.3), X(fx + sd * 0.12), Y(-0.24)); c.stroke();
    c.beginPath(); c.arc(X(fx + sd * 0.11), Y(-0.24), 0.03 * px, 0, 7); c.fillStyle = '#1a1a1e'; c.fill();
  }
  if (L.hat === 'top') {
    c.save(); c.translate(X(fx * 0.3), Y(y0)); c.rotate(-0.05 * Math.sign(turn || 1)); c.scale(1.18, 1.18);
    const Q = (x, y) => [x * px, -y * px];
    c.beginPath(); c.moveTo(...Q(-0.22, 0.04)); c.lineTo(...Q(-0.245, 0.6)); c.quadraticCurveTo(...Q(0, 0.65), ...Q(0.245, 0.6)); c.lineTo(...Q(0.22, 0.04)); c.closePath();
    const tg = c.createLinearGradient(-0.25 * px, 0, 0.25 * px, 0); tg.addColorStop(0, '#45424d'); tg.addColorStop(0.35, '#22202a'); tg.addColorStop(1, '#0f0e13');
    c.fillStyle = tg; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol / 1.18; c.stroke();
    c.beginPath(); c.rect(-0.228 * px, -0.19 * px, 0.456 * px, 0.1 * px); c.fillStyle = L.band || '#b3202c'; c.fill(); c.stroke();
    c.beginPath(); c.ellipse(0, -0.6 * px, 0.245 * px, 0.04 * px, 0, 0, 7); c.fillStyle = '#2c2a34'; c.fill(); c.stroke();
    c.beginPath(); c.ellipse(0, 0, 0.4 * px, 0.07 * px, 0, 0, 7); c.fillStyle = '#1b1a20'; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.32)'; c.lineWidth = 0.022 * px; c.beginPath(); c.moveTo(-0.15 * px, -0.54 * px); c.lineTo(-0.135 * px, -0.24 * px); c.stroke();
    c.beginPath(); c.moveTo(-0.3 * px, -0.025 * px); c.quadraticCurveTo(-0.1 * px, -0.07 * px, 0.1 * px, -0.055 * px); c.stroke();
    c.restore();
  }
  const weave = (clip, col, step, a1, a2) => { c.save(); clip(); c.clip(); c.strokeStyle = col; c.lineWidth = 0.006 * px;
    for (const a of [a1, a2]) for (let k = -30; k <= 30; k++) { const d = k * step; c.beginPath(); c.moveTo((d - Math.cos(a) * 0.8) * px, (-Math.sin(a) * 0.8) * px); c.lineTo((d + Math.cos(a) * 0.8) * px, (Math.sin(a) * 0.8) * px); c.stroke(); } c.restore(); };
  if (L.hat === 'knit') {   // knit beanie: ribbed dome, folded cuff, a pompom
    c.save(); c.translate(X(fx * 0.3), Y(RY * 0.55 + P.hatOff));
    const dome = () => { c.beginPath(); c.moveTo(-0.47 * px, 0); c.bezierCurveTo(-0.48 * px, -0.5 * px, 0.48 * px, -0.5 * px, 0.47 * px, 0); c.closePath(); };
    dome(); const dg = c.createLinearGradient(lx * 0.4 * px, -0.4 * px, -lx * 0.4 * px, 0); dg.addColorStop(0, shade(L.hatColor, 0.2)); dg.addColorStop(1, shade(L.hatColor, -0.25)); c.fillStyle = dg; c.fill();
    c.save(); dome(); c.clip(); c.strokeStyle = shade(L.hatColor, -0.3); c.lineWidth = 0.008 * px;
    for (let k = -8; k <= 8; k++) { c.beginPath(); c.moveTo(k * 0.012 * px, -0.38 * px); c.quadraticCurveTo(k * 0.045 * px, -0.25 * px, k * 0.058 * px, 0); c.stroke(); }
    if (L.hatPattern) patternFill(c, L.hatPattern, -0.5 * px, -0.5 * px, 0.5 * px, 0.1 * px, L.hatColor, L.hatColor2 || '#1a1412', '#f0e8d8', 0.11 * px); c.restore();
    dome(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.beginPath(); c.roundRect(-0.5 * px, -0.05 * px, 1.0 * px, 0.13 * px, 0.05 * px); c.fillStyle = shade(L.hatColor, -0.08); c.fill(); c.stroke();
    c.save(); c.beginPath(); c.roundRect(-0.5 * px, -0.05 * px, 1.0 * px, 0.13 * px, 0.05 * px); c.clip(); c.strokeStyle = shade(L.hatColor, -0.35); c.lineWidth = 0.009 * px; for (let x = -0.48; x < 0.5; x += 0.04) { c.beginPath(); c.moveTo(x * px, -0.05 * px); c.lineTo(x * px, 0.08 * px); c.stroke(); } c.restore();
    c.beginPath(); c.arc(0, -0.42 * px, 0.08 * px, 0, 7); c.fillStyle = shade(L.hatColor, 0.15); c.fill(); c.stroke();
    c.restore();
  }
  if (L.hat === 'straw') {   // woven straw hat: a low crown and a wide brim, the weave shows as a fine cross-hatch
    c.save(); c.translate(X(fx * 0.3), Y(RY * 0.62 + P.hatOff));
    const brim = () => { c.beginPath(); c.ellipse(0, 0, 0.66 * px, 0.11 * px, 0, 0, 7); };
    const crown = () => { c.beginPath(); c.moveTo(-0.33 * px, -0.02 * px); c.bezierCurveTo(-0.34 * px, -0.36 * px, 0.34 * px, -0.36 * px, 0.33 * px, -0.02 * px); c.closePath(); };
    brim(); c.fillStyle = shade(L.hatColor, -0.05); c.fill(); weave(brim, shade(L.hatColor, -0.3), 0.03, 0.5, -0.5); brim(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    crown(); const cg = c.createLinearGradient(lx * 0.3 * px, -0.3 * px, -lx * 0.3 * px, 0); cg.addColorStop(0, shade(L.hatColor, 0.18)); cg.addColorStop(1, shade(L.hatColor, -0.2)); c.fillStyle = cg; c.fill();
    weave(crown, shade(L.hatColor, -0.32), 0.028, 0.7, -0.7); crown(); c.stroke();
    c.beginPath(); c.rect(-0.335 * px, -0.1 * px, 0.67 * px, 0.07 * px); c.fillStyle = L.band || '#7a2a1a'; c.fill(); c.stroke();
    c.restore();
  }
  if (L.hat === 'bowler') {   // bowler: a round satin dome, a curled brim
    c.save(); c.translate(X(fx * 0.3), Y(RY * 0.62 + P.hatOff));
    c.beginPath(); c.ellipse(0, 0, 0.52 * px, 0.08 * px, 0, 0, 7); c.fillStyle = '#1e1c22'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.beginPath(); c.moveTo(-0.36 * px, -0.02 * px); c.bezierCurveTo(-0.38 * px, -0.48 * px, 0.38 * px, -0.48 * px, 0.36 * px, -0.02 * px); c.closePath();
    const bg = c.createRadialGradient(lx * 0.15 * px, -0.3 * px, 0.02 * px, 0, -0.15 * px, 0.4 * px); bg.addColorStop(0, '#5a5662'); bg.addColorStop(0.5, '#25232b'); bg.addColorStop(1, '#121116'); c.fillStyle = bg; c.fill(); c.stroke();
    c.beginPath(); c.rect(-0.36 * px, -0.11 * px, 0.72 * px, 0.07 * px); c.fillStyle = '#3a3640'; c.fill(); c.stroke();
    c.restore();
  }
  if (L.hat === 'cap') {   // newsboy cap: panels, a shaded far side, a dark brim, a button on top
    c.save(); c.translate(X(fx * 0.3), Y(y0 + 0.02));
    const crown = () => { c.beginPath(); c.moveTo(-0.46 * px, 0); c.quadraticCurveTo(-0.45 * px, -0.36 * px, 0.02 * px, -0.34 * px); c.quadraticCurveTo(0.48 * px, -0.32 * px, 0.47 * px, 0); c.closePath(); };
    crown(); const cg = c.createLinearGradient(0, -0.35 * px, 0, 0); cg.addColorStop(0, shade(L.hatColor, 0.18)); cg.addColorStop(1, shade(L.hatColor, -0.1)); c.fillStyle = cg; c.fill();
    c.save(); crown(); c.clip();
    c.shadowColor = shade(L.hatColor, -0.3); c.shadowBlur = 0.03 * px; c.fillStyle = shade(L.hatColor, -0.3); c.beginPath(); c.ellipse(far * 0.34 * px, -0.02 * px, 0.28 * px, 0.32 * px, 0, 0, 7); c.fill(); c.shadowBlur = 0;
    c.fillStyle = shade(L.hatColor, -0.2);   // tweed: a herringbone of small dashes
    for (let i = -14; i <= 14; i++) for (let j = 0; j < 11; j++) { const x = i * 0.034, y = -j * 0.034, d = i % 2 ? 1 : -1; c.save(); c.translate(x * px, y * px); c.rotate(d * 0.7); c.fillRect(-0.011 * px, -0.003 * px, 0.022 * px, 0.006 * px); c.restore(); }
    c.strokeStyle = shade(L.hatColor, -0.42); c.lineWidth = 0.01 * px; for (const x of [-0.22, 0.24]) { c.beginPath(); c.moveTo(0.02 * px, -0.33 * px); c.quadraticCurveTo(x * px, -0.2 * px, x * 1.4 * px, -0.03 * px); c.stroke(); }
    c.restore();
    crown(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.beginPath(); c.ellipse(turn * 0.16 * px, 0.01 * px, 0.34 * px, 0.065 * px, 0, 0, 7); c.fillStyle = shade(L.hatColor, -0.3); c.fill(); c.stroke();
    c.beginPath(); c.arc(0.02 * px, -0.335 * px, 0.035 * px, 0, 7); c.fillStyle = L.hatColor; c.fill(); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.42)'; c.lineWidth = 0.022 * px; c.beginPath(); c.moveTo(-0.32 * px, -0.2 * px); c.quadraticCurveTo(-0.2 * px, -0.3 * px, -0.05 * px, -0.31 * px); c.stroke();
    c.restore();
  }
  hatExtra(c, L, P, g);
}
// faces: small black oval eyes set wide, short thick brows, small mouths; open mouths dark red with a tongue,
// gritted teeth as a white bar with a grid
function face(c, L, P, g) {
  const { X, Y, px, ol, fx, T, phase, ell, sy } = g, S = SPEC, fe = P.faceE || P.face, fb = P.faceB || P.face, fm = P.faceM || P.face;
  let f = fe;
  const blink = P.blink > 0.5 || ((T + phase * 0.83) % 3.3 < 0.1 && !['shock', 'happy', 'laugh'].includes(f));
  const gy = P.dirY * 0.03, gx = fx * 0.15;
  for (const sd of [-1, 1]) {
    f = fe;
    const x = fx + sd * S.EYE_DX * (1 - sy * 0.45), y = S.EYE_Y + gy;   // the far eye closes in on a turn and hides near profile
    const er = S.EYE_RX * (sd * fx < 0 ? Math.max(0, 1 - sy * 1.15) : 1);
    if (er < 0.004) continue;
    if (blink || f === 'laugh' || f === 'happy' || f === 'grin') {
      c.beginPath(); c.moveTo(X(x - 0.062), Y(y - 0.012)); c.quadraticCurveTo(X(x), Y(y + (blink ? -0.02 : 0.06)), X(x + 0.062), Y(y - 0.012)); c.strokeStyle = LINE; c.lineWidth = 0.034 * px; c.stroke();
    } else if (f === 'shock') {
      ell(x, y, 0.06, 0.07); c.fillStyle = '#ffffff'; c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.022 * px; c.stroke(); ell(x + gx, y + gy, 0.022, 0.03); c.fillStyle = LINE; c.fill();
    } else {
      const lid = f === 'smug' || f === 'lidded'; ell(x + gx, y, er * (lid ? 1.4 : 1), S.EYE_RY); c.fillStyle = LINE; c.fill();
      if (f === 'smug' || f === 'lidded') { c.fillStyle = '#ffffff'; c.fillRect(X(x - 0.06), Y(y + 0.07), 0.12 * px, 0.068 * px); c.strokeStyle = LINE; c.lineWidth = 0.022 * px; c.beginPath(); c.moveTo(X(x - 0.055), Y(y + 0.004)); c.lineTo(X(x + 0.055), Y(y + 0.004)); c.stroke(); }
      ell(x + gx - 0.012, y + 0.018, 0.009, 0.011); c.fillStyle = '#ffffff'; c.fill();   // catch light
    }
    f = fb;   // brows: inner end down = angry, up = worried
    const br = { angry: 0.45, determined: 0.25, shock: -0.3, worried: -0.45, smug: 0.12, laugh: -0.1, happy: -0.05, lidded: 0.05 }[f] ?? 0;
    if (L.brows || f !== 'neutral') {
      const by = y + 0.11 + (f === 'shock' ? 0.045 : 0) + P.brow * 0.03;
      c.beginPath(); c.moveTo(X(x - sd * S.BROW_L / 2), Y(by - br * 0.07)); c.quadraticCurveTo(X(x), Y(by + 0.014), X(x + sd * S.BROW_L / 2), Y(by + br * 0.05));
      c.strokeStyle = L.brows || LINE; c.lineWidth = S.BROW_W * px; c.stroke();
    }
  }
  if (L.glasses) for (const sd of [-1, 1]) {   // round wire glasses
    const x = fx + sd * S.EYE_DX * (1 - sy * 0.45), y = S.EYE_Y + gy;
    if (sd * fx < 0 && sy > 0.8) continue;
    c.beginPath(); c.ellipse(X(x), Y(y), 0.085 * px * (sd * fx < 0 ? 1 - sy * 0.6 : 1), 0.08 * px, 0, 0, 7); c.fillStyle = 'rgba(220,235,255,.18)'; c.fill(); c.strokeStyle = L.glasses; c.lineWidth = 0.016 * px; c.stroke();
    if (sd === 1) { c.beginPath(); c.moveTo(X(fx - S.EYE_DX * (1 - sy * 0.45) + 0.085), Y(y + 0.01)); c.quadraticCurveTo(X(fx), Y(y + 0.04), X(x - 0.085), Y(y + 0.01)); c.stroke(); }
  }
  if (L.lashes) for (const sd of [-1, 1]) { const x = fx + sd * S.EYE_DX * (1 - sy * 0.45), er = sd * fx < 0 ? 1 - sy * 1.15 : 1; if (er < 0.2) continue; c.strokeStyle = LINE; c.lineWidth = 0.02 * px; c.lineCap = 'round'; c.beginPath(); c.moveTo(X(x + sd * 0.03), Y(S.EYE_Y + gy + 0.06)); c.quadraticCurveTo(X(x + sd * 0.065), Y(S.EYE_Y + gy + 0.06), X(x + sd * 0.085), Y(S.EYE_Y + gy + 0.07)); c.stroke(); }
  if (L.eyepatch) { const sd = L.eyepatch > 0 ? 1 : -1, x = fx + sd * SPEC.EYE_DX * (1 - sy * 0.45), y = SPEC.EYE_Y + gy;
    c.beginPath(); c.moveTo(X(-SPEC.RX * 0.98), Y(0.28)); c.lineTo(X(x), Y(y + 0.06)); c.lineTo(X(SPEC.RX * 0.98), Y(-0.12)); c.strokeStyle = '#1a1412'; c.lineWidth = 0.022 * px; c.stroke();
    if (!(sd * fx < 0 && sy > 0.8)) { ell(x, y, 0.1, 0.085); c.fillStyle = '#17141a'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke(); ell(x - 0.025, y + 0.03, 0.025, 0.014); c.fillStyle = 'rgba(255,255,255,.25)'; c.fill(); } }
  if (L.monocle) { const x = fx - S.EYE_DX * (1 - sy * 0.45), y = S.EYE_Y + gy; if (!(fx > 0 && sy > 0.8)) { ell(x, y, 0.1, 0.095); c.fillStyle = 'rgba(220,235,255,.2)'; c.fill(); c.strokeStyle = '#c9a23a'; c.lineWidth = 0.02 * px; c.stroke();
      c.beginPath(); c.moveTo(X(x - 0.07), Y(y - 0.08)); c.quadraticCurveTo(X(x - 0.2), Y(y - 0.3), X(x - 0.14), Y(y - 0.5)); c.lineWidth = 0.008 * px; c.stroke(); } }
  if (L.freckles) { c.fillStyle = shade('#c4782f', -0.1); for (const sd of [-1, 1]) for (const [dx, dy] of [[0.17, -0.02], [0.23, -0.05], [0.2, -0.09], [0.28, -0.1]]) { c.beginPath(); c.arc(X(fx + sd * dx), Y(dy), 0.007 * px, 0, 7); c.fill(); } }
  if (L.blush) for (const sd of [-1, 1]) { ell(fx + sd * 0.25, -0.07, 0.06, 0.035); c.fillStyle = 'rgba(240,130,120,.22)'; c.fill(); }
  { const mx = fx * 1.1, my = -0.17;
  if (L.beard && !L.beardStyle) {   // a short beard along the jaw, clipped to the head, the mouth showing through a notch
    c.save(); ell(0, 0, SPEC.RX, SPEC.RY); c.clip();
    const bp = () => { c.beginPath(); c.moveTo(X(fx - 0.5), Y(-0.17)); c.quadraticCurveTo(X(fx - 0.2), Y(-0.2), X(mx - 0.11), Y(my + 0.035));
      c.quadraticCurveTo(X(mx), Y(my + 0.07), X(mx + 0.11), Y(my + 0.035)); c.quadraticCurveTo(X(fx + 0.2), Y(-0.2), X(fx + 0.5), Y(-0.17)); c.lineTo(X(fx + 0.5), Y(-0.6)); c.lineTo(X(fx - 0.5), Y(-0.6)); c.closePath(); };
    bp(); const bg = c.createLinearGradient(X(-0.4), 0, X(0.4), 0); bg.addColorStop(0, shade(L.beard, 0.12)); bg.addColorStop(1, shade(L.beard, -0.22)); c.fillStyle = bg; c.fill();
    c.save(); bp(); c.clip(); c.strokeStyle = shade(L.beard, -0.32); c.lineWidth = 0.008 * px; for (let k = 0; k < 16; k++) { const x = -0.38 + k * 0.05; c.beginPath(); c.moveTo(X(x + fx * 0.5), Y(-0.16 - Math.abs(x) * 0.05)); c.lineTo(X(x * 0.92 + fx * 0.5), Y(-0.36)); c.stroke(); } c.restore();
    c.beginPath(); c.moveTo(X(fx - 0.5), Y(-0.17)); c.quadraticCurveTo(X(fx - 0.2), Y(-0.2), X(mx - 0.11), Y(my + 0.035)); c.quadraticCurveTo(X(mx), Y(my + 0.07), X(mx + 0.11), Y(my + 0.035)); c.quadraticCurveTo(X(fx + 0.2), Y(-0.2), X(fx + 0.5), Y(-0.17));
    c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke();
    c.restore();
    ell(0, 0, SPEC.RX, SPEC.RY); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
  }
  }
  f = fm;   // mouth
  const mx = fx * 1.1, my = -0.17, open = Math.max(P.mouth, { shock: 0.6, laugh: 0.8, happy: 0.55 }[f] ?? 0);
  if (L.beardStyle) beardStyled(c, L, { X, Y, px, ol, fx, mx, my, sy, ell });
  c.strokeStyle = LINE; c.lineWidth = 0.026 * px;
  if (f === 'grit' || f === 'grin') {
    const w = 0.088, h = 0.04; c.beginPath(); c.roundRect(X(mx - w), Y(my + h), 2 * w * px, 2 * h * px, 0.02 * px); c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = ol * 0.8; c.stroke();
    c.lineWidth = 0.008 * px; c.beginPath(); c.moveTo(X(mx - w), Y(my)); c.lineTo(X(mx + w), Y(my)); for (let k = 1; k < 5; k++) { c.moveTo(X(mx - w + k * w / 2.5), Y(my + h)); c.lineTo(X(mx - w + k * w / 2.5), Y(my - h)); } c.stroke();
  } else if (open > 0.05) {
    const rw = 0.06 + open * 0.1, rh = 0.02 + open * 0.1;
    const m = () => { c.beginPath(); c.moveTo(X(mx - rw), Y(my + 0.02)); c.quadraticCurveTo(X(mx), Y(my + 0.035), X(mx + rw), Y(my + 0.02)); c.bezierCurveTo(X(mx + rw), Y(my - rh * 1.3), X(mx - rw), Y(my - rh * 1.3), X(mx - rw), Y(my + 0.02)); c.closePath(); };
    m(); c.fillStyle = '#4a1512'; c.fill(); c.save(); m(); c.clip();
    c.fillStyle = '#ffffff'; c.fillRect(X(mx - rw), Y(my + 0.05), 2 * rw * px, 0.04 * px);
    c.fillStyle = '#e0626a'; c.beginPath(); c.ellipse(X(mx + 0.01), Y(my - rh * 1.0), rw * 0.7 * px, rh * 0.5 * px, 0, 0, 7); c.fill(); c.restore();
    m(); c.lineWidth = ol * 0.8; c.stroke();
  } else if (f === 'smile' || f === 'smug') { c.beginPath(); c.moveTo(X(mx - 0.075), Y(my + 0.02)); c.quadraticCurveTo(X(mx + (f === 'smug' ? 0.03 : 0)), Y(my - 0.04), X(mx + 0.08), Y(my + (f === 'smug' ? 0.04 : 0.02))); c.stroke(); }
  else if (f === 'worried' || f === 'angry' || f === 'frown') { c.beginPath(); c.moveTo(X(mx - 0.065), Y(my - 0.02)); c.quadraticCurveTo(X(mx), Y(my + 0.03), X(mx + 0.065), Y(my - 0.02)); c.stroke(); }
  else { c.beginPath(); c.moveTo(X(mx - 0.05), Y(my)); c.quadraticCurveTo(X(mx), Y(my - 0.012), X(mx + 0.05), Y(my)); c.stroke(); }
  if (f === 'worried' || f === 'shock') {   // light-blue sweat drop at the temple
    const x = fx + 0.33, y = 0.18 - ((T * 0.4) % 1) * 0.05;
    c.beginPath(); c.moveTo(X(x), Y(y + 0.08)); c.quadraticCurveTo(X(x + 0.05), Y(y - 0.01), X(x), Y(y - 0.03)); c.quadraticCurveTo(X(x - 0.05), Y(y - 0.01), X(x), Y(y + 0.08));
    c.fillStyle = '#a8dcff'; c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.013 * px; c.stroke();
  }
  if (L.stache) {   // a full moustache: tapered, outlined, shaded, with hair lines and a curled tip
    const K = L.hat === 'officer' ? 0.9 : 0.72, col = L.hairColor || '#1a1a1a';
    c.save(); c.translate(X(mx), Y(my + 0.07)); c.scale(K, K); c.lineJoin = 'round'; c.lineCap = 'round';
    const half = sd => { c.beginPath(); c.moveTo(0, -0.045 * px); c.bezierCurveTo(sd * 0.06 * px, -0.075 * px, sd * 0.16 * px, -0.06 * px, sd * 0.25 * px, -0.1 * px);   // top edge sweeps out and up
      c.bezierCurveTo(sd * 0.3 * px, -0.12 * px, sd * 0.31 * px, -0.05 * px, sd * 0.26 * px, -0.03 * px); c.bezierCurveTo(sd * 0.2 * px, 0.02 * px, sd * 0.1 * px, 0.06 * px, 0, 0.045 * px); c.closePath(); };   // underside droops back to the centre
    for (const sd of [-1, 1]) { half(sd); const g = c.createLinearGradient(0, -0.1 * px, 0, 0.06 * px); g.addColorStop(0, shade(col, 0.16)); g.addColorStop(1, shade(col, -0.22)); c.fillStyle = g; c.fill();
      c.save(); half(sd); c.clip(); c.strokeStyle = shade(col, -0.4); c.lineWidth = 0.007 * px; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(sd * 0.02 * px, (-0.02 + i * 0.01) * px); c.quadraticCurveTo(sd * 0.14 * px, (-0.06 + i * 0.016) * px, sd * (0.27 - i * 0.012) * px, (-0.09 + i * 0.012) * px); c.stroke(); }
      c.strokeStyle = shade(col, 0.45); c.lineWidth = 0.009 * px; c.beginPath(); c.moveTo(sd * 0.05 * px, -0.05 * px); c.quadraticCurveTo(sd * 0.15 * px, -0.07 * px, sd * 0.23 * px, -0.085 * px); c.stroke(); c.restore();
      half(sd); c.strokeStyle = LINE; c.lineWidth = 0.013 * px; c.stroke(); }
    c.restore();
  }
  if (L.mustache) stacheStyled(c, L, { X, Y, px, ol, mx, my, sy });
}
function prop(c, h, kind, g) {   // held things are about one head tall in the references (P176), so they are drawn a little over real size
  const K = { cup: 1.5, phone: 1.5, mobile: 1.5, ghost: 1.5, manual: 1.5, paper: 1.4, cookie: 1.4, slice: 1.5, lockbox: 1.4, radio: 1.3, lantern: 1.2 }[kind] ?? 1, { X: X0, Y: Y0 } = g, [px0, py0] = h.p;
  c.save(); c.translate(X0(px0), Y0(py0)); c.scale(K, K); c.translate(-X0(px0), -Y0(py0)); propRaw(c, h, kind, g); c.restore();
}
function propRaw(c, h, kind, g) {
  const { X, Y, px, ol, ell } = g, [x, y] = h.p, a = h.ang, sd = h.sd;
  const dx = sd * Math.sin(a), dy = -Math.cos(a);
  if (kind === 'mobile') { c.save(); c.translate(X(x), Y(y + 0.2)); c.rotate(0.12 * sd); const w = 0.17 * px, h = 0.3 * px;   // a smartphone: dark body, a lit screen with a ringing glow
    c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 0.03 * px); c.fillStyle = '#1b1c22'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.8; c.stroke();
    const rg = 0.5 + 0.5 * Math.sin((g.T || 0) * 16); c.beginPath(); c.roundRect(-w / 2 + 0.014 * px, -h / 2 + 0.02 * px, w - 0.028 * px, h - 0.04 * px, 0.02 * px); c.fillStyle = `rgb(${70 + 60 * rg | 0},${130 + 60 * rg | 0},${230})`; c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, -0.04 * px, 0.028 * px, 0, 7); c.fill(); c.fillRect(-0.05 * px, 0.0 * px, 0.1 * px, 0.016 * px); c.fillStyle = '#3acf6a'; c.beginPath(); c.arc(0.04 * px, 0.1 * px, 0.016 * px, 0, 7); c.fill(); c.fillStyle = '#e8403a'; c.beginPath(); c.arc(-0.04 * px, 0.1 * px, 0.016 * px, 0, 7); c.fill(); c.restore(); }
  if (kind === 'ghost') { c.save(); c.translate(X(x), Y(y + 0.2)); c.rotate(0.12 * sd); const w = 0.17 * px, h = 0.3 * px, tt = g.T || 0;   // the imaginary phone: a dashed hologram outline that flickers
    c.shadowColor = '#7ff0ff'; c.shadowBlur = 0.07 * px; c.setLineDash([0.045 * px, 0.03 * px]); c.lineDashOffset = -tt * 0.25 * px; c.lineWidth = 0.014 * px; c.strokeStyle = `rgba(150,245,255,${0.7 + 0.25 * Math.sin(tt * 23)})`;
    c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 0.03 * px); c.fillStyle = 'rgba(120,230,255,.13)'; c.fill(); c.stroke(); c.setLineDash([]); c.shadowBlur = 0; c.fillStyle = 'rgba(180,250,255,.6)'; c.fillRect(-0.04 * px, -0.1 * px, 0.08 * px, 0.012 * px); c.beginPath(); c.arc(0, 0.1 * px, 0.012 * px, 0, 7); c.fill(); c.restore(); }
  if (kind === 'phone') { c.save(); c.translate(X(x), Y(y + 0.04)); c.rotate(0.55 * sd); c.fillStyle = '#c4261e'; c.beginPath(); c.roundRect(-0.045 * px, -0.2 * px, 0.09 * px, 0.4 * px, 0.04 * px); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke();
    c.fillStyle = '#e8453a'; c.beginPath(); c.roundRect(-0.07 * px, -0.22 * px, 0.14 * px, 0.1 * px, 0.04 * px); c.fill(); c.stroke(); c.beginPath(); c.roundRect(-0.07 * px, 0.12 * px, 0.14 * px, 0.1 * px, 0.04 * px); c.fill(); c.stroke(); c.restore(); }
  if (kind === 'cup') { c.save(); c.translate(X(x), Y(y + 0.02)); c.fillStyle = '#f4f1ea'; c.beginPath(); c.moveTo(-0.07 * px, -0.08 * px); c.lineTo(0.07 * px, -0.08 * px); c.lineTo(0.05 * px, 0.07 * px); c.lineTo(-0.05 * px, 0.07 * px); c.closePath(); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke();
    c.beginPath(); c.ellipse(0, -0.08 * px, 0.07 * px, 0.022 * px, 0, 0, 7); c.fillStyle = '#4a2c18'; c.fill(); c.stroke(); c.beginPath(); c.arc(0.085 * px, -0.01 * px, 0.035 * px, -1.2, 1.2); c.stroke(); c.restore(); }
  if (kind === 'manual') { c.save(); c.translate(X(x), Y(y + 0.05)); c.rotate(0.12 * sd); c.fillStyle = '#7a1f1a'; c.fillRect(-0.15 * px, -0.2 * px, 0.3 * px, 0.4 * px); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.strokeRect(-0.15 * px, -0.2 * px, 0.3 * px, 0.4 * px);
    c.fillStyle = '#d9b84a'; c.fillRect(-0.09 * px, -0.12 * px, 0.18 * px, 0.04 * px); c.fillRect(-0.07 * px, -0.04 * px, 0.14 * px, 0.025 * px); c.restore(); }
  if (kind === 'wand') { c.save(); c.translate(X(x), Y(y)); c.rotate(-Math.atan2(dy, dx)); c.fillStyle = '#141214'; c.fillRect(0, -0.018 * px, 0.42 * px, 0.036 * px); c.fillStyle = '#ffffff'; c.fillRect(0.34 * px, -0.018 * px, 0.08 * px, 0.036 * px); c.strokeStyle = LINE; c.lineWidth = ol * 0.5; c.strokeRect(0, -0.018 * px, 0.42 * px, 0.036 * px); c.restore(); }
  if (kind === 'paper') { c.save(); c.translate(X(x), Y(y + 0.06)); c.rotate(0.1 * sd); c.fillStyle = '#f6f0e0'; c.fillRect(-0.12 * px, -0.16 * px, 0.24 * px, 0.32 * px); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.strokeRect(-0.12 * px, -0.16 * px, 0.24 * px, 0.32 * px);
    c.strokeStyle = '#8a8070'; c.lineWidth = 0.008 * px; for (let k = 0; k < 5; k++) { c.beginPath(); c.moveTo(-0.08 * px, (-0.1 + k * 0.05) * px); c.lineTo(0.08 * px, (-0.1 + k * 0.05) * px); c.stroke(); } c.restore(); }
  if (kind === 'lantern') { c.save(); c.translate(X(x), Y(y - 0.2)); c.fillStyle = '#2a2420'; c.fillRect(-0.075 * px, -0.12 * px, 0.15 * px, 0.24 * px); c.fillStyle = '#ffe6a0'; c.fillRect(-0.055 * px, -0.08 * px, 0.11 * px, 0.16 * px); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.strokeRect(-0.075 * px, -0.12 * px, 0.15 * px, 0.24 * px);
    c.beginPath(); c.moveTo(0, -0.12 * px); c.lineTo(0, -0.2 * px); c.stroke(); c.restore(); }
  if (kind === 'radio') { c.save(); c.translate(X(x), Y(y + 0.05)); c.rotate(0.15 * sd); c.fillStyle = '#3a3a34'; c.beginPath(); c.roundRect(-0.07 * px, -0.12 * px, 0.14 * px, 0.24 * px, 0.02 * px); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke();
    c.fillStyle = '#1e1e1a'; for (let k = 0; k < 4; k++) c.fillRect(-0.045 * px, (-0.06 + k * 0.03) * px, 0.09 * px, 0.012 * px); c.fillStyle = '#ffcf5a'; c.beginPath(); c.arc(0.04 * px, -0.09 * px, 0.012 * px, 0, 7); c.fill();
    c.strokeStyle = '#222'; c.lineWidth = 0.012 * px; c.beginPath(); c.moveTo(-0.04 * px, -0.12 * px); c.lineTo(-0.06 * px, -0.3 * px); c.stroke(); c.restore(); }
  if (kind === 'cookie') { c.save(); c.translate(X(x), Y(y + 0.06)); c.beginPath(); c.arc(0, 0, 0.09 * px, 0, 7); c.fillStyle = '#d9a25a'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke();
    c.fillStyle = '#4a2c18'; for (const [cx, cy] of [[-0.03, -0.03], [0.04, -0.01], [-0.01, 0.04], [0.04, 0.045]]) { c.beginPath(); c.arc(cx * px, cy * px, 0.014 * px, 0, 7); c.fill(); } c.restore(); }
  if (kind === 'slice') { c.save(); c.translate(X(x), Y(y + 0.05)); c.rotate(0.2 * sd); c.beginPath(); c.moveTo(-0.1 * px, -0.08 * px); c.lineTo(0.1 * px, -0.08 * px); c.lineTo(0, 0.12 * px); c.closePath(); c.fillStyle = '#f0b64a'; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke();
    c.fillStyle = '#c4301c'; for (const [cx, cy] of [[-0.04, -0.03], [0.04, -0.04], [0, 0.04]]) { c.beginPath(); c.arc(cx * px, cy * px, 0.02 * px, 0, 7); c.fill(); } c.restore(); }
  if (kind === 'lockbox') { c.save(); c.translate(X(x), Y(y + 0.05)); c.fillStyle = '#6a7684'; c.beginPath(); c.roundRect(-0.13 * px, -0.07 * px, 0.26 * px, 0.15 * px, 0.015 * px); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.8; c.stroke();
    c.fillStyle = '#8a96a4'; c.fillRect(-0.13 * px, -0.07 * px, 0.26 * px, 0.05 * px); c.strokeRect(-0.13 * px, -0.07 * px, 0.26 * px, 0.05 * px);
    c.fillStyle = '#e0b43a'; c.fillRect(-0.03 * px, -0.01 * px, 0.06 * px, 0.06 * px); c.beginPath(); c.arc(0, -0.01 * px, 0.03 * px, Math.PI, 0); c.lineWidth = ol; c.stroke(); c.restore(); }
  if (kind === 'key') { c.save(); c.translate(X(x), Y(y)); c.rotate(-Math.atan2(dy, dx)); c.strokeStyle = '#c9a23a'; c.lineWidth = 0.02 * px; c.beginPath(); c.arc(0.04 * px, 0, 0.035 * px, 0, 7); c.moveTo(0.075 * px, 0); c.lineTo(0.2 * px, 0); c.lineTo(0.2 * px, 0.03 * px); c.moveTo(0.16 * px, 0); c.lineTo(0.16 * px, 0.025 * px); c.stroke(); c.restore(); }
  if (kind === 'mic') { c.save(); c.translate(X(x), Y(y + 0.04)); c.fillStyle = '#2c2c30'; c.beginPath(); c.roundRect(-0.05 * px, -0.1 * px, 0.1 * px, 0.16 * px, 0.04 * px); c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.6; c.stroke();
    c.strokeStyle = '#888'; c.lineWidth = 0.006 * px; for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(-0.035 * px, (-0.07 + k * 0.03) * px); c.lineTo(0.035 * px, (-0.07 + k * 0.03) * px); c.stroke(); }
    c.strokeStyle = '#222'; c.lineWidth = 0.012 * px; c.beginPath(); c.moveTo(0, 0.06 * px); c.quadraticCurveTo(0.1 * px, 0.3 * px, 0.25 * px, 0.4 * px); c.stroke(); c.restore(); }
  if (kind === 'crowbar') { c.save(); c.translate(X(x), Y(y)); c.rotate(-Math.atan2(dy, dx) + 0.4 * sd); c.strokeStyle = '#b23a2a'; c.lineWidth = 0.035 * px; c.beginPath(); c.moveTo(-0.15 * px, 0); c.lineTo(0.45 * px, 0); c.quadraticCurveTo(0.53 * px, 0, 0.52 * px, -0.08 * px); c.stroke(); c.restore(); }
}

// ---------------------------------------------------------------- 3D export (for Blender)
// rigPoints: every joint of the skeleton in the figure's own plane (x right, y up, ground at 0), plus the body numbers. A 3D tool builds the
// body, head, noodle limbs and hands from these and gets the same pose the 2D drawing has.
export function rigPoints(L, P) {
  const S = SPEC, build = L.build ?? 1, SH = SHAPES[L.shape || 'bean'], SHl = SH.leg;
  const hip = lerp(S.HIP * SHl, S.SIT_HIP, P.sit) + P.bob, lean = P.lean, sq = P.squash;
  const rot = (x, y) => { const dy = y - hip, cs = Math.cos(lean), sn = Math.sin(lean); return [x * cs + dy * sn, hip - x * sn + dy * cs]; };
  const dirv = (a, sd) => [sd * Math.sin(a), -Math.cos(a)];
  const bw = S.BODY_W * build * (1 + sq * 1.5), bodyTop = hip + S.BODY_H * SH.h * (1 - sq) - 0.1, bot = hip - 0.1;
  const shY = hip + 0.6 * SH.h * (1 - sq), shx = bw * (SH.t * 0.55 + SH.m * 0.45) * 0.95;
  const arms = [0, 1].map(i => { const sd = i ? 1 : -1, a = P.arms[i], s0 = rot(sd * shx, shY);
    const d1 = dirv(a.a + lean * sd, sd), el = [s0[0] + d1[0] * S.UPPER, s0[1] + d1[1] * S.UPPER];
    const fa = a.a + a.e + lean * sd, d2 = dirv(fa, sd), hd = [el[0] + d2[0] * S.FORE, el[1] + d2[1] * S.FORE];
    return { s: s0, e: el, h: hd, ang: fa, sd }; });
  const legs = [0, 1].map(i => { const sd = i ? 1 : -1, l = P.legs[i], h = [sd * bw * 0.36 * Math.min(SH.b, 1.15), hip];
    const th = S.THIGH * SHl * (1 - 0.82 * P.sit), d1 = dirv(l.a, sd), kn = [h[0] + d1[0] * th, h[1] + d1[1] * th];
    const d2 = dirv(l.a - l.k, sd), ft = [kn[0] + d2[0] * S.SHIN * SHl, kn[1] + d2[1] * S.SHIN * SHl]; return { h, k: kn, f: ft, sd }; });
  const head = rot(0, bodyTop + 0.37);
  return { hip, bot, bodyTop, bw, SH, lean, tilt: lean + P.tilt, squash: sq, arms, legs, head, dress: L.garment === 'dress', build, RX: S.RX, RY: S.RY, LIMB: S.LIMB, HAND: S.HAND, OL: S.OL };
}
// drawDecals: the flat parts of the drawing on their own transparent canvases (the 3D mesh supplies the shapes and the shading).
// head: face, brows, hair, hat, beard, glasses, headset, centred 0.55 above the bottom, 1.9 x 2.1 world units.
// body: coat/shirt details, ties, scarves, name tag, 1.7 x ~1.9 units, with the hip at 0.4 + (hip - bottom) above the bottom (see bodyBox).
export function drawDecals(L, P, o = {}) {
  const px = o.px ?? 320, T = o.T ?? 1.0, phase = o.phase ?? 0, S = SPEC, ol = S.OL * px, SH = SHAPES[L.shape || 'bean'], build = L.build ?? 1, sq = P.squash;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w * px); c.height = Math.round(h * px); const g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round'; return [c, g]; };
  const mkctx = (c, X, Y) => {
    const path = pts => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); };
    const fillStroke = (fill, w = 1) => { if (fill) { c.fillStyle = fill; c.fill(); } c.strokeStyle = LINE; c.lineWidth = ol * w; c.stroke(); };
    const ell = (x, y, rx, ry, a = 0) => { c.beginPath(); c.ellipse(X(x), Y(y), Math.max(0.001, rx * px), Math.max(0.001, ry * px), -a, 0, Math.PI * 2); };
    return { path, fillStroke, ell };
  };
  // ---- head
  const HW = 1.9, HH = 2.1, HC = 0.55, [hc, h] = mk(HW, HH), HX = x => hc.width / 2 + x * px, HY = y => hc.height - (y + HC) * px, hk = mkctx(h, HX, HY);
  const RX = S.RX, RY = S.RY, turn = (P.dir || 0) * 0.45, fx = turn * 0.3, sy = Math.abs(turn), back = P.back;
  h.globalAlpha = P.alpha;
  if (L.hair === 'bun') { hk.ell(0, RY * 0.95, 0.16, 0.13); hk.fillStroke(L.hairColor); hk.ell(-0.03, RY * 1.0, 0.05, 0.03, 0.4); h.fillStyle = shade(L.hairColor, 0.25); h.fill(); }
  h.save(); hk.ell(0, 0, RX, RY); h.clip();
  if (back) { hk.ell(0, 0.02, RX * 1.02, RY * 1.02); h.fillStyle = L.hairColor || '#ffffff'; if (L.hairColor) h.fill(); }
  else hair(h, L, P, { X: HX, Y: HY, px, fx, RX, RY, turn, lx: o.light?.[0] ?? -0.6 });
  h.restore();
  if (L.hair === 'curly' && L.hat !== 'top') curls(h, L, P, { X: HX, Y: HY, px, ol, fx, RX, RY, lx: o.light?.[0] ?? -0.6, back, turn });
  if (!back) face(h, L, P, { X: HX, Y: HY, px, ol, fx, T, phase, ell: hk.ell, sy });
  hat(h, L, P, { X: HX, Y: HY, px, ol, fx, RX, RY, turn, lx: o.light?.[0] ?? -0.6, far: 1 });
  // ---- body
  const BW = 1.7, hipRef = 0, bw = S.BODY_W * build * (1 + sq * 1.5), bodyTop = S.BODY_H * SH.h * (1 - sq) - 0.1, bot = -0.1, BB = 0.5, BH = bodyTop - bot + BB + 0.45;
  const [bc, b] = mk(BW, BH), BX = x => bc.width / 2 + x * px, BY = y => bc.height - (y - bot + BB) * px, bk = mkctx(b, BX, BY), rot = (x, y) => [x, y];
  b.globalAlpha = P.alpha;
  if (!back) {
    const g = { X: BX, Y: BY, px, ol, rot, hip: 0, bodyTop, bw, bot, turn: 0, ell: bk.ell, path: bk.path, fillStroke: bk.fillStroke, SH };
    garment(b, L, P, g); overGarment(b, L, P, g);
    if (L.nametag) { const p = [-0.15, bodyTop - 0.24], w = 0.2, hh = 0.075; b.save(); b.translate(BX(p[0]), BY(p[1]));
      b.beginPath(); b.roundRect(-w / 2 * px, -hh / 2 * px, w * px, hh * px, 0.012 * px); b.fillStyle = '#f2ead6'; b.fill(); b.strokeStyle = '#b8902e'; b.lineWidth = 0.012 * px; b.stroke();
      b.fillStyle = '#2a2018'; b.font = `700 ${0.042 * px}px Georgia, serif`; b.textAlign = 'center'; b.textBaseline = 'middle'; b.fillText(L.nametag, 0, 0.004 * px, w * 0.9 * px); b.restore(); }
  }
  return { head: hc, body: bc, headBox: [HW, HH, HC], bodyBox: [BW, BH, BB, bot, bodyTop] };
}

// bodyTexture: the garment painted on a texture that wraps all the way round the body (u = angle round the body, v = height).
// The painting is drawn like the front view (arc length = x), so buttons, pockets, ties, scarves and the name tag turn with the body.
export function bodyTexture(L, px = 360) { const d = drawDecals(L, defaultPose(), { px }); return { canvas: d.body, box: d.bodyBox }; }

// headTexture: the head drawing (face, brows, hair, hat, beard, glasses, headset) as a transparent image for a pose; the 3D head is only a white ball under it.
export function headTexture(L, P, px = 300) { const d = drawDecals(L, P, { px }); return { canvas: d.head, box: d.headBox }; }

// ---------------------------------------------------------------- the outline follows the light
// The whole figure (body, head, hair, hat, props) is painted with a thin ink line first. Then its black silhouette is smeared a little way AWAY from
// the light behind it. The ink stays thin on the side that faces the light and grows smoothly thicker toward the side that faces away, by the same rule
// for every part, so a hat or a lock of hair is inked exactly like the head. Everything is opaque black.
const _cv = {};
const _layer = (name, w, h) => { let l = _cv[name]; if (!l || l.width !== w || l.height !== h) { l = _cv[name] = document.createElement('canvas'); l.width = w; l.height = h; } const g = l.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h); return l; };
export function drawCharacter(c, L, P, o) {
  const w = c.canvas.width, h = c.canvas.height, A = _layer('fig', w, h), B = _layer('sil', w, h);
  const r = drawCharacterInner(A.getContext('2d'), L, P, o);
  if (o.key || o.fill) {   // the room's coloured light lands on the drawing: a key colour on the lit side, a fill colour on the other, only on the figure's own pixels
    const a = A.getContext('2d'), lx0 = o.light?.[0] ?? -0.6, ly0 = o.light?.[1] ?? 0.8, n0 = Math.hypot(lx0, ly0) || 1, R = 0.55 * Math.min(w, h * 0.7), cx = w / 2, cy = h * 0.58;
    const gr = a.createLinearGradient(cx + lx0 / n0 * R, cy - ly0 / n0 * R, cx - lx0 / n0 * R, cy + ly0 / n0 * R);
    const rgba = (c, al) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${al})`;
    if (o.key) { gr.addColorStop(0, rgba(o.key.c, o.key.a)); gr.addColorStop(0.62, rgba(o.key.c, 0)); } else gr.addColorStop(0, 'rgba(0,0,0,0)');
    if (o.fill) { gr.addColorStop(0.62, rgba(o.fill.c, 0)); gr.addColorStop(1, rgba(o.fill.c, o.fill.a)); } else gr.addColorStop(1, 'rgba(0,0,0,0)');
    a.save(); a.globalCompositeOperation = 'source-atop'; a.fillStyle = gr; a.fillRect(0, 0, w, h); a.restore();
  }
  { // rim light from the key on the lit edge (a band just inside the outline) and darker toward the ground, so the figure sits in the room
    const a = A.getContext('2d'), lx1 = o.light?.[0] ?? -0.6, ly1 = o.light?.[1] ?? 0.8, n1 = Math.hypot(lx1, ly1) || 1, ux = -lx1 / n1, uy = ly1 / n1, d1 = 0.035 * o.px, d2 = 0.085 * o.px, C = _layer('rim', w, h), cc = C.getContext('2d');
    cc.drawImage(A, ux * d1, uy * d1); cc.globalCompositeOperation = 'destination-out'; cc.drawImage(A, ux * d2, uy * d2); cc.globalCompositeOperation = 'source-in';
    const kc = o.key?.c ?? [1, 0.9, 0.7]; cc.fillStyle = `rgb(${Math.round(kc[0] * 255)},${Math.round(kc[1] * 255)},${Math.round(kc[2] * 255)})`; cc.fillRect(0, 0, w, h);
    a.save(); a.globalCompositeOperation = 'source-atop'; a.globalAlpha = 0.16; a.drawImage(C, 0, 0); a.globalAlpha = 1;
    const gy = a.createLinearGradient(0, o.y - 1.4 * o.px, 0, o.y); gy.addColorStop(0, 'rgba(10,6,16,0)'); gy.addColorStop(1, 'rgba(10,6,16,0.3)'); a.fillStyle = gy; a.fillRect(0, o.y - 1.4 * o.px, w, 1.4 * o.px + 4); a.restore();
  }
  const g = B.getContext('2d'); g.drawImage(A, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = LINE; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
  const lx = o.light?.[0] ?? -0.6, ly = o.light?.[1] ?? 0.8, n = Math.hypot(lx, ly) || 1, d = SPEC.OL_SHADOW * o.px, sx = -lx / n * d, sy = ly / n * d;
  const steps = Math.max(6, Math.round(d / 1.5));
  for (let k = steps; k >= 1; k--) c.drawImage(B, sx * k / steps, sy * k / steps);
  c.drawImage(A, 0, 0);
  return r;
}


// ================================================================ INVENTORY: facial hair, body patterns, gear, hats
// Looks take: mustache (one of STACHES), beardStyle (one of BEARDS) with beard = colour, pattern (one of PATTERNS) with patternColor / pattern2,
// apron, suspenders, belt, badge, bandana (colours), goggles, headset, eyepatch (+1 / -1 = side), monocle, hat 'beret' | 'helmet', hatPattern ('plaid').
export const STACHES = ['handlebar', 'walrus', 'pencil', 'chevron', 'toothbrush', 'fumanchu', 'english'];
export const BEARDS = ['full', 'goatee', 'chinstrap', 'stubble', 'mutton', 'soul', 'santa'];
export const PATTERNS = ['plaid', 'stripes', 'camo', 'check', 'dots'];
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ST = {   // half width, thickness, tip lift (+up), tip droop (+down), curled tip, hanging tendril
  handlebar: { w: 0.27, th: 0.085, lift: 0.07, curl: 1 }, walrus: { w: 0.25, th: 0.15, droop: 0.12 }, pencil: { w: 0.19, th: 0.03 }, chevron: { w: 0.22, th: 0.1 },
  toothbrush: { w: 0.1, th: 0.07 }, fumanchu: { w: 0.2, th: 0.05, droop: 0.04, tendril: 0.4 }, english: { w: 0.3, th: 0.07, lift: 0.07, curl: 1 },
};
function stacheStyled(c, L, g) {
  const { X, Y, px, ol, mx, my, sy } = g, s = ST[L.mustache]; if (!s) return;
  const col = L.mustacheColor || L.beard || L.hairColor || '#2a201b', k = 1 - sy * 0.3;
  c.save(); c.translate(X(mx), Y(my + 0.075)); c.lineJoin = c.lineCap = 'round';
  for (const sd of [-1, 1]) {
    const w = s.w * k * px, th = s.th * px, tx = sd * w, ty = ((s.droop || 0) - (s.lift || 0)) * px;
    const half = () => { c.beginPath(); c.moveTo(0, -th * 0.55); c.bezierCurveTo(sd * w * 0.3, -th * 0.95, sd * w * 0.7, -th * 0.5 + ty * 0.5, tx, ty); c.bezierCurveTo(sd * w * 0.78, th * 0.4 + ty * 0.5, sd * w * 0.3, th * 0.95, 0, th * 0.55); c.closePath(); };
    half(); const gr = c.createLinearGradient(0, -th, 0, th); gr.addColorStop(0, shade(col, 0.16)); gr.addColorStop(1, shade(col, -0.22)); c.fillStyle = gr; c.fill();
    c.save(); half(); c.clip(); c.strokeStyle = shade(col, -0.4); c.lineWidth = 0.007 * px; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(sd * w * 0.06, (-0.4 + i * 0.16) * th); c.quadraticCurveTo(sd * w * 0.5, (-0.45 + i * 0.16) * th + ty * 0.4, tx, ty + (i - 2.5) * th * 0.06); c.stroke(); } c.restore();
    half(); c.strokeStyle = LINE; c.lineWidth = ol * 0.55; c.stroke();
    if (s.curl) { c.beginPath(); c.moveTo(tx, ty); c.bezierCurveTo(tx + sd * 0.06 * px, ty - 0.02 * px, tx + sd * 0.09 * px, ty - 0.1 * px, tx + sd * 0.03 * px, ty - 0.13 * px); c.bezierCurveTo(tx - sd * 0.01 * px, ty - 0.14 * px, tx - sd * 0.02 * px, ty - 0.09 * px, tx + sd * 0.015 * px, ty - 0.08 * px);
      c.strokeStyle = LINE; c.lineWidth = th * 0.5 + ol * 0.8; c.stroke(); c.strokeStyle = col; c.lineWidth = th * 0.5; c.stroke(); }
    if (s.tendril) { c.beginPath(); c.moveTo(tx, ty); c.bezierCurveTo(tx + sd * 0.03 * px, ty + s.tendril * 0.3 * px, tx - sd * 0.01 * px, ty + s.tendril * 0.7 * px, tx + sd * 0.01 * px, ty + s.tendril * px);
      c.strokeStyle = LINE; c.lineWidth = 0.036 * px; c.stroke(); c.strokeStyle = col; c.lineWidth = 0.022 * px; c.stroke(); }
  }
  c.restore();
}
function beardStyled(c, L, g) {
  const { X, Y, px, ol, fx, mx, my, sy, ell } = g, st = L.beardStyle, col = L.beard || L.hairColor || '#2a201b', k = 1 - sy * 0.3, RX = SPEC.RX, RY = SPEC.RY;
  const paint = (build, { hole = false, clipHead = false, bottom = -0.7 } = {}) => {
    c.save(); if (clipHead) { ell(0, 0, RX, RY); c.clip(); }
    const path = () => { c.beginPath(); build(); if (hole) { c.moveTo(X(mx + 0.085 * k), Y(my - 0.01)); c.ellipse(X(mx), Y(my - 0.01), 0.085 * k * px, 0.036 * px, 0, 0, Math.PI * 2, true); } };
    path(); const gr = c.createLinearGradient(0, Y(0), 0, Y(bottom)); gr.addColorStop(0, shade(col, 0.14)); gr.addColorStop(1, shade(col, -0.25)); c.fillStyle = gr; c.fill('evenodd');
    c.save(); path(); c.clip('evenodd'); c.strokeStyle = shade(col, -0.34); c.lineWidth = 0.008 * px; const r = rng(7);
    for (let i = 0; i < 26; i++) { const x = fx * 0.5 + (r() - 0.5) * 1.0 * k, y0 = -0.1 - r() * 0.15; c.beginPath(); c.moveTo(X(x), Y(y0)); c.quadraticCurveTo(X(x * 1.04 + (r() - 0.5) * 0.04), Y((y0 + bottom) / 2), X(x * 0.9), Y(bottom + r() * 0.08)); c.stroke(); }
    c.strokeStyle = shade(col, 0.4); c.lineWidth = 0.009 * px; for (let i = 0; i < 6; i++) { const x = fx * 0.5 + (r() - 0.5) * 0.7 * k; c.beginPath(); c.moveTo(X(x), Y(-0.2)); c.lineTo(X(x * 0.97), Y(-0.4 - r() * 0.2)); c.stroke(); }
    c.restore(); path(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke(); c.restore();
  };
  const cx = fx * 0.5, bz = (x, y) => [X(cx + x * k), Y(y)];
  if (st === 'full' || st === 'santa') { const big = st === 'santa', w = big ? 0.54 : 0.47, b = big ? -0.95 : -0.66;
    paint(() => { c.moveTo(...bz(-w * 0.98, -0.01)); c.bezierCurveTo(...bz(-w * 1.15, -0.3), ...bz(-w * 0.8, b * 0.8), ...bz(-w * 0.35, b * 0.95)); if (big) { c.quadraticCurveTo(...bz(-w * 0.2, b * 1.12), ...bz(0, b)); c.quadraticCurveTo(...bz(w * 0.2, b * 1.12), ...bz(w * 0.35, b * 0.95)); } else c.quadraticCurveTo(...bz(0, b * 1.08), ...bz(w * 0.35, b * 0.95));
      c.bezierCurveTo(...bz(w * 0.8, b * 0.8), ...bz(w * 1.15, -0.3), ...bz(w * 0.98, -0.01)); c.bezierCurveTo(...bz(w * 0.8, -0.1), ...bz(w * 0.5, -0.1), ...bz(w * 0.3, -0.115)); c.quadraticCurveTo(...bz(0, -0.095), ...bz(-w * 0.3, -0.115)); c.bezierCurveTo(...bz(-w * 0.5, -0.1), ...bz(-w * 0.8, -0.1), ...bz(-w * 0.98, -0.01)); c.closePath(); }, { hole: true, bottom: b });
  } else if (st === 'goatee') paint(() => { c.moveTo(X(mx - 0.13 * k), Y(my - 0.045)); c.bezierCurveTo(X(mx - 0.16 * k), Y(-0.42), X(mx - 0.09 * k), Y(-0.6), X(mx), Y(-0.66)); c.bezierCurveTo(X(mx + 0.09 * k), Y(-0.6), X(mx + 0.16 * k), Y(-0.42), X(mx + 0.13 * k), Y(my - 0.045)); c.quadraticCurveTo(X(mx), Y(my - 0.02), X(mx - 0.13 * k), Y(my - 0.045)); c.closePath(); }, { bottom: -0.66 });
  else if (st === 'chinstrap') paint(() => { const n = 14; for (let i = 0; i <= n; i++) { const a = Math.PI * (1.1 + 0.8 * i / n); c[i ? 'lineTo' : 'moveTo'](X(cx + Math.cos(a) * (RX * 1.04) * k), Y(Math.sin(a) * RY * 1.06)); }
      for (let i = n; i >= 0; i--) { const a = Math.PI * (1.1 + 0.8 * i / n); c.lineTo(X(cx + Math.cos(a) * (RX * 0.76) * k), Y(Math.sin(a) * RY * 0.7 - 0.01)); } c.closePath(); }, { bottom: -0.45 });
  else if (st === 'mutton') for (const sd of [-1, 1]) { if (sd * (fx > 0 ? 1 : -1) < 0 && sy > 0.75) continue; paint(() => { c.moveTo(X(cx + sd * RX * 1.05 * k), Y(0.22)); c.quadraticCurveTo(X(cx + sd * 0.43 * k), Y(0.2), X(cx + sd * 0.4 * k), Y(0.0)); c.bezierCurveTo(X(cx + sd * 0.39 * k), Y(-0.12), X(cx + sd * 0.34 * k), Y(-0.2), X(cx + sd * 0.31 * k), Y(-0.3)); c.quadraticCurveTo(X(cx + sd * 0.4 * k), Y(-0.4), X(cx + sd * 0.56 * k), Y(-0.3)); c.lineTo(X(cx + sd * RX * 1.05 * k), Y(-0.1)); c.closePath(); }, { clipHead: true, bottom: -0.4 }); }
  else if (st === 'soul') paint(() => { c.ellipse(X(mx), Y(-0.285), 0.04 * px * k, 0.05 * px, 0, 0, Math.PI * 2); }, { bottom: -0.34 });
  else if (st === 'stubble') { c.save(); ell(0, 0, RX, RY); c.clip(); const r = rng(11); c.fillStyle = shade(col, 0.0);
    for (let i = 0; i < 360; i++) { const a = Math.PI * (1.02 + 0.96 * r()), d = 0.6 + 0.4 * r(), x = cx + Math.cos(a) * RX * d * k, y = Math.sin(a) * RY * d * 1.0 + (r() - 0.3) * 0.12; if (y > -0.1 || (Math.abs(x - mx) < 0.1 * k && Math.abs(y - my) < 0.055)) continue; c.globalAlpha = 0.35 + 0.4 * r(); c.fillRect(X(x), Y(y), 0.007 * px, 0.012 * px); }
    c.globalAlpha = 1; c.restore(); }
}
// ---- body patterns, drawn inside the torso clip
function patternFill(c, kind, x0, y0, x1, y1, base, col, col2, step) {
  c.save();
  if (kind === 'plaid') { c.globalAlpha = 0.38; c.fillStyle = col; for (let x = x0; x < x1; x += step) c.fillRect(x, y0, step * 0.42, y1 - y0); for (let y = y0; y < y1; y += step) c.fillRect(x0, y, x1 - x0, step * 0.42);
    c.globalAlpha = 0.55; c.fillStyle = col2; for (let x = x0 + step * 0.7; x < x1; x += step) c.fillRect(x, y0, step * 0.07, y1 - y0); for (let y = y0 + step * 0.7; y < y1; y += step) c.fillRect(x0, y, x1 - x0, step * 0.07); }
  else if (kind === 'stripes') { c.globalAlpha = 0.85; c.fillStyle = col; for (let y = y0; y < y1; y += step) c.fillRect(x0, y, x1 - x0, step * 0.45); }
  else if (kind === 'check') { c.globalAlpha = 0.28; c.fillStyle = col; for (let y = 0, j = 0; y0 + y < y1; y += step * 0.5, j++) for (let x = 0, i = 0; x0 + x < x1; x += step * 0.5, i++) if ((i + j) % 2) c.fillRect(x0 + x, y0 + y, step * 0.5, step * 0.5); }
  else if (kind === 'dots') { c.globalAlpha = 0.8; c.fillStyle = col2; for (let y = y0, j = 0; y < y1; y += step * 0.55, j++) for (let x = x0 + (j % 2) * step * 0.3; x < x1; x += step * 0.6) { c.beginPath(); c.arc(x, y, step * 0.1, 0, Math.PI * 2); c.fill(); } }
  else if (kind === 'camo') { const r = rng(5), tints = [shade(base, -0.38), shade(base, 0.22), '#3a3222']; for (let i = 0; i < 34; i++) { c.globalAlpha = 0.8; c.fillStyle = tints[i % 3]; c.beginPath(); c.ellipse(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), step * (0.35 + r() * 0.5), step * (0.2 + r() * 0.3), r() * 3, 0, Math.PI * 2); c.fill(); } }
  c.restore();
}
function bodyPattern(c, L, g) {
  const { X, Y, px, wm, hip, bodyTop, bot, lean } = g;
  c.save(); c.translate(X(0), Y(hip)); c.rotate(lean);   // same direction as the body's own lean, or the stripes tilt against the garment
  patternFill(c, L.pattern, -wm * 1.3 * px, -(bodyTop - hip + 0.1) * px, wm * 1.3 * px, (hip - bot + 0.2) * px, L.body, L.patternColor || shade(L.body, -0.45), L.pattern2 || '#f0e8d8', 0.13 * px);
  c.restore();
}
// ---- gear on the body: apron, suspenders, belt, badge, bandana
function bodyGear(c, L, P, g) {
  const { X, Y, px, ol, rot, bodyTop, bw, turn, ell, fillStroke } = g, mx = turn * 0.2, hip = g.hip ?? bodyTop - 0.7, bot = g.bot ?? hip - 0.1;
  const poly = (pts, fill, w = 0.7) => { c.beginPath(); pts.map(([x, y]) => rot(x, y)).forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); c.closePath(); fillStroke(fill, w); };
  if (L.apron) { const w = bw * 0.82;
    poly([[mx - 0.17, bodyTop - 0.1], [mx + 0.17, bodyTop - 0.1], [mx + w, hip + 0.05], [mx + w * 1.02, bot + 0.0], [mx - w * 1.02, bot + 0.0], [mx - w, hip + 0.05]], L.apron);
    poly([[mx - 0.13, hip + 0.1], [mx + 0.13, hip + 0.1], [mx + 0.12, hip - 0.04], [mx - 0.12, hip - 0.04]], shade(L.apron, -0.14), 0.5);
    for (const sd of [-1, 1]) { c.beginPath(); const a = rot(mx + sd * 0.15, bodyTop - 0.1), b = rot(mx + sd * 0.11, bodyTop + 0.06); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(b[0]), Y(b[1])); c.strokeStyle = shade(L.apron, -0.3); c.lineWidth = 0.03 * px; c.stroke(); } }
  if (L.suspenders) for (const sd of [-1, 1]) { const x = mx + sd * 0.15; poly([[x - 0.022, bodyTop + 0.03], [x + 0.022, bodyTop + 0.03], [x + 0.022, bot + 0.04], [x - 0.022, bot + 0.04]], L.suspenders, 0.5); const p = rot(x, hip + 0.1); ell(p[0], p[1], 0.022, 0.016); c.fillStyle = '#d9b84a'; c.fill(); }
  if (L.belt) { const y = hip + 0.1; poly([[-bw * 1.02, y + 0.035], [bw * 1.02, y + 0.035], [bw * 1.02, y - 0.035], [-bw * 1.02, y - 0.035]], L.belt, 0.6); poly([[mx - 0.045, y + 0.045], [mx + 0.045, y + 0.045], [mx + 0.045, y - 0.045], [mx - 0.045, y - 0.045]], '#d9b84a', 0.6); }
  if (L.badge) { const p = rot(mx + 0.14, bodyTop - 0.26); c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? 0.032 : 0.07); c[i ? 'lineTo' : 'moveTo'](X(p[0] + Math.cos(a) * r), Y(p[1] - Math.sin(a) * r)); } c.closePath(); fillStroke('#e2c04a', 0.5); }
  if (L.bandana) { const a = rot(-bw * 0.6, bodyTop - 0.0), b = rot(bw * 0.6, bodyTop - 0.0), t = rot(mx, bodyTop - 0.34);
    c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.quadraticCurveTo(X(mx - 0.05), Y(bodyTop - 0.12), X(b[0]), Y(b[1])); c.lineTo(X(t[0]), Y(t[1])); c.closePath(); fillStroke(L.bandana, 0.8);
    c.save(); c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.quadraticCurveTo(X(mx - 0.05), Y(bodyTop - 0.12), X(b[0]), Y(b[1])); c.lineTo(X(t[0]), Y(t[1])); c.closePath(); c.clip(); c.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 9; i++) { const q = rot(mx - 0.2 + (i % 3) * 0.2 + (Math.floor(i / 3) % 2) * 0.05, bodyTop - 0.06 - Math.floor(i / 3) * 0.1); c.beginPath(); c.arc(X(q[0]), Y(q[1]), 0.011 * px, 0, 7); c.fill(); } c.restore(); }
}
// ---- head gear and extra hats
function hatExtra(c, L, P, g) {
  const { X, Y, px, ol, fx, RX, RY, turn, lx, far } = g;
  if (L.hat === 'beret') { c.save(); c.translate(X(fx * 0.3), Y(RY * 0.62 + P.hatOff));
    const crown = () => { c.beginPath(); c.moveTo(-0.46 * px, 0.01 * px); c.bezierCurveTo(-0.62 * px, -0.1 * px, -0.4 * px, -0.34 * px, 0.06 * px, -0.34 * px); c.bezierCurveTo(0.56 * px, -0.34 * px, 0.6 * px, -0.1 * px, 0.46 * px, 0.01 * px); c.closePath(); };
    crown(); const cg = c.createLinearGradient(lx * 0.5 * px, -0.34 * px, -lx * 0.5 * px, 0); cg.addColorStop(0, shade(L.hatColor, 0.22)); cg.addColorStop(1, shade(L.hatColor, -0.32)); c.fillStyle = cg; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    c.save(); crown(); c.clip(); c.strokeStyle = shade(L.hatColor, -0.3); c.lineWidth = 0.007 * px; for (let k = -6; k <= 6; k++) { c.beginPath(); c.moveTo(0.06 * px, -0.32 * px); c.quadraticCurveTo(k * 0.05 * px, -0.15 * px, k * 0.1 * px, 0); c.stroke(); } c.restore();
    c.beginPath(); c.roundRect(-0.43 * px, -0.03 * px, 0.86 * px, 0.06 * px, 0.02 * px); c.fillStyle = shade(L.hatColor, -0.4); c.fill(); c.stroke();
    c.beginPath(); c.arc(0.06 * px, -0.345 * px, 0.022 * px, 0, 7); c.fillStyle = shade(L.hatColor, -0.1); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(-0.3 * px, -0.1 * px); c.lineTo(-0.2 * px, -0.1 * px); c.lineTo(-0.2 * px, -0.03 * px); c.lineTo(-0.25 * px, 0.0); c.lineTo(-0.3 * px, -0.03 * px); c.closePath(); c.fillStyle = '#d9b84a'; c.fill(); c.lineWidth = ol * 0.5; c.stroke(); c.restore(); }
  if (L.hat === 'helmet') { c.save(); c.translate(X(fx * 0.3), Y(RY * 0.55 + P.hatOff));
    const dome = () => { c.beginPath(); c.moveTo(-0.52 * px, 0.04 * px); c.bezierCurveTo(-0.54 * px, -0.46 * px, 0.54 * px, -0.46 * px, 0.52 * px, 0.04 * px); c.closePath(); };
    dome(); const hg = c.createRadialGradient(lx * 0.25 * px, -0.34 * px, 0.02 * px, 0, -0.16 * px, 0.55 * px); hg.addColorStop(0, shade(L.hatColor, 0.34)); hg.addColorStop(0.5, L.hatColor); hg.addColorStop(1, shade(L.hatColor, -0.38)); c.fillStyle = hg; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol; c.stroke();
    const r = rng(3); c.save(); dome(); c.clip(); c.fillStyle = 'rgba(30,40,20,.35)'; for (let i = 0; i < 40; i++) { c.beginPath(); c.arc((r() - 0.5) * 1.0 * px, -r() * 0.42 * px, 0.012 * px, 0, 7); c.fill(); } c.restore();
    c.beginPath(); c.ellipse(0, 0.04 * px, 0.6 * px, 0.075 * px, 0, 0, 7); c.fillStyle = shade(L.hatColor, -0.2); c.fill(); c.stroke();
    c.strokeStyle = shade(L.hatColor, -0.55); c.lineWidth = 0.02 * px; for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(sd * 0.5 * px, 0.08 * px); c.quadraticCurveTo(sd * 0.56 * px, 0.3 * px, sd * 0.4 * px, 0.52 * px); c.stroke(); } c.restore(); }
  if (L.goggles) { const y = RY * 0.74, w = RX * (1 - Math.abs(turn) * 0.15);
    c.beginPath(); c.moveTo(X(-w), Y(y - 0.02)); c.quadraticCurveTo(X(0), Y(y + 0.06), X(w), Y(y - 0.02)); c.strokeStyle = LINE; c.lineWidth = 0.068 * px; c.stroke(); c.strokeStyle = L.goggles; c.lineWidth = 0.05 * px; c.stroke();
    for (const sd of [-1, 1]) { const x = fx * 0.4 + sd * 0.2 * (1 - Math.abs(turn) * 0.3); c.beginPath(); c.ellipse(X(x), Y(y + 0.03), 0.14 * px, 0.115 * px, 0, 0, 7); c.fillStyle = '#9ed0e8'; c.fill(); c.strokeStyle = '#b8902e'; c.lineWidth = 0.034 * px; c.stroke(); c.strokeStyle = LINE; c.lineWidth = ol * 0.5; c.stroke();
      c.beginPath(); c.ellipse(X(x - 0.04), Y(y + 0.06), 0.04 * px, 0.025 * px, -0.5, 0, 7); c.fillStyle = 'rgba(255,255,255,.7)'; c.fill(); } }
  if (L.headset) { c.beginPath(); c.ellipse(X(fx * 0.2), Y(0.02), RX * 1.03 * px, RY * 1.06 * px, 0, Math.PI * 1.04, Math.PI * 1.96); c.strokeStyle = LINE; c.lineWidth = 0.062 * px; c.stroke(); c.strokeStyle = '#34343c'; c.lineWidth = 0.042 * px; c.stroke();
    for (const sd of [-1, 1]) { if (sd * turn > 0.5) continue; const x = fx * 0.2 + sd * RX * 1.0 * (1 - Math.abs(turn) * 0.2); c.beginPath(); c.roundRect(X(x) - 0.06 * px, Y(0.04), 0.12 * px, 0.2 * px, 0.045 * px); c.fillStyle = L.headset; c.fill(); c.strokeStyle = LINE; c.lineWidth = ol * 0.7; c.stroke(); } }
}
