// Inverse kinematics for the 2D rig (character.js): given where a hand (or foot) must be, find the pose angles.
//   arm  : pose.arms[i] = { a: upper-arm angle, e: elbow bend }.  rigPoints puts the elbow at   s + UPPER * [sd sin(a + lean sd), -cos(a + lean sd)]
//          and the hand at                                      elbow + FORE * [sd sin(a + e + lean sd), -cos(...)],   sd = -1 (left) / +1 (right)
//   leg  : pose.legs[i] = { a: thigh angle, k: knee bend }: knee = hip + THIGH [sd sin a, -cos a], foot = knee + SHIN [sd sin(a - k), -cos(a - k)]
// Two-bone analytic solve (law of cosines). The elbow/knee always takes the more natural side (elbow low and back, knee forward). Targets out of reach are clamped to the
// arm's reach, so the hand goes as far as it can in the right direction instead of breaking.
import { rigPoints, SPEC } from './character.js';
const ang = (v, sd) => Math.atan2(sd * v[0], -v[1]);                    // direction vector -> the rig's angle (0 = straight down, positive = outward)
function twoBone(s, t, l1, l2, sd, pick) {
  const dx = t[0] - s[0], dy = t[1] - s[1], d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4), base = ang([dx, dy], sd);
  const al = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const c = [base - al, base + al].map(p1 => { const el = [s[0] + l1 * sd * Math.sin(p1), s[1] - l1 * Math.cos(p1)]; return { p1, el }; });
  const best = c.reduce((a, b) => (pick(b.el, a.el) ? b : a));
  const reach = [s[0] + dx / (Math.hypot(dx, dy) || 1) * d, s[1] + dy / (Math.hypot(dx, dy) || 1) * d];
  return { p1: best.p1, p2: ang([reach[0] - best.el[0], reach[1] - best.el[1]], sd) };
}
// arm: target is in the figure's own space (x right, y up, origin at the feet)
export function ikArm(look, pose, side, target) {
  const R = rigPoints(look, pose), a = R.arms[side], sd = a.sd;
  const { p1, p2 } = twoBone(a.s, target, SPEC.UPPER, SPEC.FORE, sd, (e1, e0) => e1[1] < e0[1]);        // the lower elbow
  pose.arms[side] = { ...pose.arms[side], a: p1 - R.lean * sd, e: p2 - p1 };
  return pose;
}
export function ikLeg(look, pose, side, target) {
  const R = rigPoints(look, pose), l = R.legs[side], sd = l.sd, SHl = R.SH.leg, th = SPEC.THIGH * SHl * (1 - 0.82 * pose.sit), sh = SPEC.SHIN * SHl;
  const { p1, p2 } = twoBone(l.h, target, th, sh, sd, (k1, k0) => sd * k1[0] > sd * k0[0]);              // the knee points forward (outward in this view)
  pose.legs[side] = { a: p1, k: p1 - p2 };
  return pose;
}
// world version: the figure group g stands at g.position; target = [x, y, z] in world space (z is ignored: the rig is planar)
export const reach = (g, side, [x, y]) => ikArm(g.userData.look, g.userData.pose, side, [(x - g.position.x) / (g.scale?.x || 1), (y - g.position.y) / (g.scale?.y || 1)]);
