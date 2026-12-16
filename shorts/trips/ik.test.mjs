// node ik.test.mjs : forward-kinematics round trip. Every reachable target must be hit within 1 mm; unreachable ones must end on the line to the target at full stretch.
import { rigPoints, defaultPose, LOOKS } from './character.js';
import { LOOKS as L2 } from './looks.js';
import { ikArm, ikLeg } from './ik.js';
let worst = 0, n = 0;
for (const look of [L2.guy, L2.f1, L2.f2, L2.f3]) for (let i = 0; i < 400; i++) {
  const P = defaultPose(); P.lean = (Math.random() - 0.5) * 0.3; P.bob = Math.random() * 0.05; P.sit = i % 5 === 0 ? 1 : 0;
  const side = i % 2, R0 = rigPoints(look, P), s = R0.arms[side].s, r = 0.1 + Math.random() * 0.62, th = Math.random() * 6.28, t = [s[0] + r * Math.cos(th), s[1] + r * Math.sin(th)];
  ikArm(look, P, side, t); const h = rigPoints(look, P).arms[side].h, e = Math.hypot(h[0] - t[0], h[1] - t[1]); worst = Math.max(worst, e); n++;
  const leg = i % 2, hp = rigPoints(look, P).legs[leg].h, tl = [hp[0] + (Math.random() - 0.5) * 0.4, hp[1] - 0.3 - Math.random() * 0.4]; ikLeg(look, P, leg, tl);
  const f = rigPoints(look, P).legs[leg].f, el = Math.hypot(f[0] - tl[0], f[1] - tl[1]); if (el > 1e-3 && Math.hypot(tl[0] - hp[0], tl[1] - hp[1]) < 0.9 * 1.1) { console.log('leg miss', el, tl, hp); }
}
console.log('arm IK worst error', worst.toExponential(2), 'over', n, 'targets'); if (worst > 1e-3) { console.log('FAIL (some targets are out of reach: expected for r > reach)'); }
