// Detailed supermarket products, built procedurally (cans, bottles, cartons, cereal boxes, chip bags, jars, bread, fruit) with printed label textures.
// products(THREE, RoundedBoxGeometry, mergeGeometries) -> { kinds: [{ name, h, w, d, geo, mats: [Material, ...] }], fruit: [...] }
// A "kind" has several colourways (mats); main.js places them with InstancedMesh, so a few thousand products cost a few dozen draw calls.
const PAL = [['#e24a3b', '#ffe27a'], ['#2f7fd1', '#ffffff'], ['#3fa56b', '#fff3b0'], ['#f2a12b', '#7a1f1f'], ['#8a4fc0', '#ffd6f0'], ['#17a3a3', '#fff'], ['#d63a7a', '#fff1f5'], ['#2b2f3a', '#ffcf3a']];
const BRANDS = ['FIZZ', 'KORN', 'MOOS', 'CRUNCH', 'BERRY', 'ZEST', 'BOLT', 'DELI', 'PURE', 'YUM', 'MAX', 'SUN', 'NOVA', 'TOPO'];

function label(THREE, kind, i) {
  const [c0, c1] = PAL[(i * 3 + kind.length) % PAL.length], br = BRANDS[(i * 5 + kind.length * 3) % BRANDS.length];
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const g = cv.getContext('2d');
  g.fillStyle = c0; g.fillRect(0, 0, 256, 256);
  g.fillStyle = c1; g.fillRect(0, 86, 256, 84);                                  // the band with the name
  g.fillStyle = c0; g.font = '900 54px Arial Black, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(br, 128, 130);
  g.fillStyle = c1; g.beginPath(); g.arc(128, 36, 22, 0, 7); g.fill(); g.fillStyle = c0; g.beginPath(); g.arc(128, 36, 11, 0, 7); g.fill();   // a logo dot
  g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(40, 196, 176, 10); g.fillRect(70, 216, 116, 8);                                           // small print
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 6; g.strokeRect(0, 0, 256, 256);
  if (kind === 'can' || kind === 'jar') { g.fillStyle = '#c9ced4'; g.fillRect(0, 0, 256, 14); g.fillRect(0, 242, 256, 14); }   // metal rims
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function products(THREE, RoundedBoxGeometry, merge) {
  const mat = (kind, i, o = {}) => new THREE.MeshStandardMaterial({ map: label(THREE, kind, i), roughness: kind === 'can' ? 0.35 : 0.6, metalness: kind === 'can' ? 0.5 : 0, ...o });
  const lathe = pts => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const kinds = [];
  const add = (name, w, h, d, geo, n = 4, o = {}) => { geo.computeBoundingBox(); kinds.push({ name, w, h, d, geo, mats: Array.from({ length: n }, (_, i) => mat(name, i, o)) }); };
  // can: a lathe with rolled rims
  add('can', 0.14, 0.13, 0.14, lathe([[0, 0], [0.062, 0], [0.07, 0.008], [0.07, 0.122], [0.062, 0.13], [0, 0.13]]));
  // bottle: body, shoulder, neck, cap
  add('bottle', 0.1, 0.3, 0.1, merge([lathe([[0, 0], [0.04, 0], [0.047, 0.012], [0.047, 0.16], [0.04, 0.2], [0.02, 0.23], [0.018, 0.27], [0, 0.27]]), new THREE.CylinderGeometry(0.021, 0.021, 0.035, 20).translate(0, 0.285, 0)]), 5, { roughness: 0.25 });
  // milk carton: body and a gable roof
  { const body = new RoundedBoxGeometry(0.1, 0.19, 0.075, 2, 0.006).translate(0, 0.095, 0), roof = new THREE.CylinderGeometry(0.0, 0.0, 0.0, 3);
    const gable = new THREE.ExtrudeGeometry((() => { const s = new THREE.Shape(); s.moveTo(-0.05, 0); s.lineTo(0.05, 0); s.lineTo(0.0, 0.05); s.closePath(); return s; })(), { depth: 0.075, bevelEnabled: false }).translate(0, 0.19, -0.0375);
    add('carton', 0.1, 0.24, 0.075, merge([body, gable]), 4); }
  // cereal box and a flat tin box
  add('cereal', 0.2, 0.3, 0.07, new RoundedBoxGeometry(0.2, 0.3, 0.07, 2, 0.006).translate(0, 0.15, 0), 6);
  add('tin', 0.16, 0.05, 0.12, new RoundedBoxGeometry(0.16, 0.05, 0.12, 2, 0.006).translate(0, 0.025, 0), 3);
  // chip bag: a pillow with crimped ends
  { const pillow = new THREE.SphereGeometry(0.5, 24, 16).scale(0.22, 0.34, 0.07).translate(0, 0.17, 0), top = new THREE.BoxGeometry(0.22, 0.02, 0.02).translate(0, 0.335, 0), bot = new THREE.BoxGeometry(0.22, 0.02, 0.02).translate(0, 0.005, 0);
    add('bag', 0.22, 0.34, 0.07, merge([pillow, top, bot]), 5); }
  // jar with a lid
  add('jar', 0.11, 0.14, 0.11, merge([lathe([[0, 0], [0.05, 0], [0.055, 0.012], [0.055, 0.105], [0.05, 0.115], [0, 0.115]]), new THREE.CylinderGeometry(0.048, 0.048, 0.025, 20).translate(0, 0.127, 0)]), 4);
  // loaf of bread (label texture reads as a wrapper)
  add('bread', 0.3, 0.12, 0.12, merge([new THREE.SphereGeometry(0.5, 24, 14).scale(0.3, 0.13, 0.12).translate(0, 0.06, 0)]), 3, { roughness: 0.8 });
  // fruit: no label, coloured by instance (see `fruit`)
  const fruit = [
    { name: 'apple', geo: merge([new THREE.SphereGeometry(0.045, 20, 14).translate(0, 0.045, 0), new THREE.CylinderGeometry(0.003, 0.003, 0.02, 6).translate(0, 0.095, 0)]), colors: ['#d63a2f', '#c92a2a', '#6bbf4a', '#e8d03a'] },
    { name: 'orange', geo: new THREE.SphereGeometry(0.05, 20, 14).translate(0, 0.05, 0), colors: ['#f08a24', '#f39a2e'] },
    { name: 'lemon', geo: new THREE.SphereGeometry(0.045, 18, 12).scale(1.25, 0.9, 0.9).translate(0, 0.04, 0), colors: ['#f2d62b'] }];
  return { kinds, fruit };
}
