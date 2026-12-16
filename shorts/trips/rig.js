// Camera rigs: small moves a cinematographer would name. Each returns keys for keyCamera:
//   [t, [camera x, y, z], [look-at x, y, z], fov]
// p is the point the camera looks at, az the angle around it in degrees (0 = camera on the +z side, + goes to the right),
// d the distance, h the camera height. A move is always at least three keys, so the path is a curve and never a straight slide.
const R = Math.PI / 180;
const on = (p, az, d, h) => [p[0] + Math.sin(az * R) * d, h, p[2] + Math.cos(az * R) * d];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const lerp = (a, b, k) => a + (b - a) * k;
const ease = k => k * k * (3 - 2 * k);
const keys = (dur, n, f) => Array.from({ length: n }, (_, i) => { const k = i / (n - 1); return f(k, dur * k); });

export const RIG = {
  // a tiny breathing hold (never a dead still)
  hold: (p, { az = 0, d = 4, h = 2, fov = 34, dur = 2 } = {}) =>
    keys(dur, 3, (k, t) => [t, on(p, az + 1.5 * Math.sin(k * 3), d * (1 - 0.015 * k), h + 0.03 * k), mix(p, [p[0], p[1] + 0.02, p[2]], k), fov * (1 - 0.01 * k)]),
  // dolly in (or out): distance, height and fov travel together, with an optional sideways arc
  push: (p, { az = 0, arc = 0, d0 = 6, d1 = 3.4, h0 = 2.2, h1 = 2, fov0 = 36, fov1 = 30, dur = 2.4, look1 = p } = {}) =>
    keys(dur, 3, (k, t) => [t, on(p, az + arc * ease(k), lerp(d0, d1, ease(k)), lerp(h0, h1, ease(k))), mix(p, look1, ease(k)), lerp(fov0, fov1, ease(k))]),
  pull: (p, o = {}) => RIG.push(p, { ...o, d0: o.d1 ?? 3.4, d1: o.d0 ?? 6, h0: o.h1 ?? 2, h1: o.h0 ?? 2.2, fov0: o.fov1 ?? 30, fov1: o.fov0 ?? 36 }),
  // go around the subject
  orbit: (p, { az0 = -40, az1 = 30, d = 4, h = 2, dh = 0, fov = 34, dur = 2.6 } = {}) =>
    keys(dur, 4, (k, t) => [t, on(p, lerp(az0, az0 + (az1 - az0) * 0.6, ease(k)), d, h + dh * ease(k)), p, fov]),
  // rise or sink while the subject stays in the frame
  crane: (p, { az = 0, d = 5, h0 = 0.6, h1 = 4, fov = 36, dur = 2.8 } = {}) =>
    keys(dur, 4, (k, t) => [t, on(p, az + 8 * k, d, lerp(h0, h1, ease(k))), mix(p, [p[0], p[1] + 0.3, p[2]], k), fov]),
  // the vertigo effect: the camera walks back and the lens zooms in so the subject keeps its size and the room stretches behind it
  dollyZoom: (p, { az = 0, d0 = 3, d1 = 7, h = 2, fov0 = 50, dur = 2.2 } = {}) =>
    keys(dur, 4, (k, t) => { const d = lerp(d0, d1, ease(k)); return [t, on(p, az, d, h), p, 2 / R * Math.atan(Math.tan(fov0 * R / 2) * d0 / d)]; }),
  // beside a walking subject, the look-at a little ahead of it
  track: (p0, p1, { az = 0, d = 4, h = 2, lead = 0.5, fov = 34, dur = 2.4, dz = 0 } = {}) =>
    keys(dur, 4, (k, t) => { const q = mix(p0, p1, ease(k)); return [t, on(q, az, d + dz * k, h), mix(q, p1, lead * k), fov]; }),
  // the look-at swings from one thing to another while the camera drifts: the reveal
  reveal: (pa, pb, { az = 0, d = 5, h = 2, drift = 0.6, fov = 34, dur = 2.4, hold = 0.35 } = {}) =>
    [0, hold * dur, dur].map((t, i) => [t, on(mix(pa, pb, i / 2), az + 6 * (i - 1), d - drift * i, h), mix(pa, pb, i === 0 ? 0 : i === 1 ? 0.08 : 1), fov]),
  // close and a little under: the subject looms
  loom: (p, { az = 0, d0 = 3.2, d1 = 2.4, h = 0.9, fov = 40, dur = 2.2 } = {}) =>
    keys(dur, 3, (k, t) => [t, on(p, az - 6 * k, lerp(d0, d1, ease(k)), h + 0.5 * k), [p[0], p[1] + 0.12 * k, p[2]], fov]),
};
// a roll (dutch tilt) in degrees, eased from a to b over the shot
export const roll = (a, b = a) => p => (a + (b - a) * p) * R;
