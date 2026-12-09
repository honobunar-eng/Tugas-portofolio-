// ---------------------------------------------------------------- shots
const AUDIO_LEN = 64.14;
const talk = (u, T, spans) => { if (spans.some(([a, b]) => T > a && T < b)) u.pose.mouth = 0.25 + 0.45 * Math.abs(Math.sin(T * 13 + Math.sin(T * 5))); };
const put = (g, x, z = 0, y = 0) => { g.visible = true; g.position.set(x, y, z); return g; };
const K = (t, cx, cy, cz, lx, ly, lz, fov = 42) => [t, [cx, cy, cz], [lx, ly, lz], fov];
const SHOTS = [
  { at: 0, set: 'kitchen', keys: [K(0, 0, 3, 9, 0, 2, 0, 40), K(2, 0, 3, 8.5, 0, 2, 0, 40)], update(s, p, t, T) { s.mood = 'golden'; } },
];
SHOTS.forEach((s, i) => { s.start = s.at; s.dur = (SHOTS[i + 1]?.at ?? AUDIO_LEN) - s.at; });
const DURATION = AUDIO_LEN;
const WORDS = [["test", 0, 1]];
// debug view: window.view('kitchen', 'night', [cx,cy,cz], [lx,ly,lz], fov, setupFn) draws one frame from any camera
window.view = (setName, mood, c, l, fov = 40, fn) => {
  const s = { at: 0, set: setName, dur: 2, start: 0, keys: [K(0, ...c, ...l, fov), K(2, ...c, ...l, fov)], update(set) { set.setMood(mood); fn?.(set); } };
  SHOTS.push(s); const i = SHOTS.length - 1; drawShot(i, 0.5, rtA); SHOTS.pop();
  mixMat.uniforms.a.value = rtA.readBuffer.texture; mixMat.uniforms.b.value = rtB.readBuffer.texture; mixMat.uniforms.k.value = 0; mixMat.uniforms.whip.value = 0; mixMat.uniforms.tilt.value = 0;
  renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
};
