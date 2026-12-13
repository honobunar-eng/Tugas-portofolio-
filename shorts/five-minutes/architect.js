// ARCHITECT: procedural HD building surfaces. brickMaps(THREE) -> { map, bump } (2048 px, neutral grey bricks + mortar; tint with material.color).
export function brickMaps(THREE) {
  let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, N = 2048;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; }, a = mk(), b = mk(), g = a.getContext('2d'), h = b.getContext('2d');
  g.fillStyle = '#9d968b'; g.fillRect(0, 0, N, N); h.fillStyle = '#202020'; h.fillRect(0, 0, N, N);
  const rows = 26, bh = N / rows, bw = bh * 2.6, gap = 7;
  for (let r = 0; r < rows; r++) for (let x = -(r % 2) * bw / 2; x < N; x += bw) {
    const v = 0.82 + rnd() * 0.26, l = Math.round(205 * v); g.fillStyle = `rgb(${l},${Math.round(l * 0.97)},${Math.round(l * 0.92)})`; g.fillRect(x + gap / 2, r * bh + gap / 2, bw - gap, bh - gap);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.07})`; g.fillRect(x + gap + rnd() * (bw - 2 * gap), r * bh + gap + rnd() * (bh - 2 * gap), 4 + rnd() * 18, 3 + rnd() * 8); }
    h.fillStyle = `rgb(${200 + Math.round(rnd() * 40)},${200},${200})`; h.fillRect(x + gap / 2, r * bh + gap / 2, bw - gap, bh - gap); }
  const mkT = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  return { map: mkT(a, true), bump: mkT(b, false) };
}
