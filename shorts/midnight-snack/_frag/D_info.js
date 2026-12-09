
// what is in the frame just drawn (for the director): people, readable labels, the camera
window.frameInfo = () => {
  const i = shotAt(window.lastT ?? 0), s = SHOTS[i], set = SETS[s.set], sc = set.scene, c = new THREE.Vector3(), f = new THREE.Vector3(), e = new THREE.Vector3(), ws = new THREE.Vector3();
  const vis = o => { while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };
  const people = [];
  for (const g of PEOPLE) {
    if (!vis(g)) continue;
    g.userData.head.getWorldPosition(c); g.userData.head.getWorldScale(ws); g.getWorldPosition(f);
    const a = c.clone().project(camera); e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.42 * ws.x).add(c); const b = e.clone().project(camera), ft = f.clone().project(camera), P = g.userData.pose;
    people.push({ who: g.userData.look.body, hx: (a.x + 1) / 2, hy: (1 - a.y) / 2, hw: Math.abs(b.x - a.x), fy: (1 - ft.y) / 2, behind: a.z > 1,
      pose: [...P.arms.flatMap(r => [r.a, r.e]), P.hb || 0, P.tilt, P.lean, P.mouth, P.bob, P.squash, P.dir || 0], face: P.face });
  }
  const labels = [];
  for (const m of set.labels ?? []) { if (!vis(m)) continue; m.getWorldPosition(c); const q = c.clone().project(camera); if (q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
    const w = m.geometry.parameters.width * m.getWorldScale(ws).x; e.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(w / 2).add(c); labels.push({ x: (q.x + 1) / 2, y: (1 - q.y) / 2, w: Math.abs(e.project(camera).x - q.x) }); }
  const d = camera.getWorldDirection(new THREE.Vector3());
  return { shot: i, set: s.set, mood: set.moodName, cctv: !!s.cctv, people, labels, cam: { pos: camera.position.toArray(), dir: d.toArray(), fov: camera.fov } };
};
