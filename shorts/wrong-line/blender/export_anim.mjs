// Per-frame animation data for the Blender renderer: camera, figures (pose + place), phone, mood.
// usage: PW=... node blender/export_anim.mjs OUTDIR f0 f1 [--chunk 90 --stride W --offset K]
//   frames at 30 fps. Without --chunk: one anim_<f0>_<f1>.json. With --chunk: this worker takes every W-th chunk of 90 frames (K, K+W, ...) in order and writes anim_<chunkStart>.json
//   as soon as each chunk is done, so the renderer can start on chunk 0 while the rest is still being exported.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);
import { createServer } from 'node:http'; import { existsSync } from 'node:fs'; import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'; import { extname, join } from 'node:path';
const root = process.cwd(), out = process.argv[2], f0 = +process.argv[3], f1 = +process.argv[4], FPS = 30, opt = (n, d) => process.argv.includes(n) ? +process.argv[process.argv.indexOf(n) + 1] : d, CHUNK = opt('--chunk', 0), STRIDE = opt('--stride', 1), OFFSET = opt('--offset', 0);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--num-raster-threads=2'] });
const pg = await b.newPage({ viewport: { width: 270, height: 480 } }); pg.on('pageerror', e => console.log('ERR', e.message));
pg.setDefaultTimeout(900000); await pg.goto(`http://localhost:${server.address().port}/index.html?render`, { timeout: 900000 });;   // the default 30 s is too short when several browsers load the engine at once
await pg.waitForFunction(() => window.READY === true, null, { timeout: 900000 });
await pg.evaluate(() => { window.NODRAW = true; });   // seek() updates the scene and draws the figure cards but skips the (slow) WebGL picture
await mkdir(join(out, 'phone'), { recursive: true }); await mkdir(join(out, 'cap'), { recursive: true }); await mkdir(join(out, 'scr'), { recursive: true }); await mkdir(join(out, 'card'), { recursive: true });
async function exportRange(a, bnd, file) {
const frames = [], SCRH = {}, SCRN = {}, SCRF = {};
for (let f = a; f < bnd; f++) {
  const r = await pg.evaluate(T => {
    window.seek(T); const { THREE, SETS, SHOTS, shotAt, PEOPLE, camera, UIT } = window.DBG, i = shotAt(T), s = SHOTS[i], set = SETS[s.set], sc = set.scene;
    const vis = o => { while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sv = new THREE.Vector3();
    camera.updateMatrixWorld(); camera.getWorldPosition(p); camera.getWorldQuaternion(q);
    const cam = { pos: p.toArray(), quat: q.toArray(), fov: camera.fov };
    const people = []; PEOPLE.forEach((g, id) => { if (!vis(g) || g.userData.lod < 1) return; g.getWorldPosition(p); g.getWorldScale(sv); const u = g.userData;
      const card = u.card; card.getWorldPosition(p); card.getWorldQuaternion(q); const gp = card.geometry.parameters, cw = gp.width * sv.x, rgt = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), a0 = p.clone().project(camera), a1 = p.clone().addScaledVector(rgt, cw).project(camera), onscreen = Math.abs(a1.x - a0.x) * 360, k = Math.min(1, Math.max(192, onscreen * 1.4) / u.cv.width), tmp = document.createElement('canvas'); tmp.width = Math.round(u.cv.width * k); tmp.height = Math.round(u.cv.height * k); tmp.getContext('2d').drawImage(u.cv, 0, 0, tmp.width, tmp.height);
      const px = tmp.getContext('2d').getImageData(0, 0, tmp.width, tmp.height).data, w32 = new Uint32Array(px.buffer); let h = 2166136261 ^ tmp.width; for (let i = 0; i < w32.length; i += 5) h = Math.imul(h ^ w32[i], 16777619);   // sampled FNV hash of the pixels
      const file = `c${id}_${tmp.width}_${(h >>> 0).toString(36)}.png`; window.__seen ??= new Set(); const isNew = !window.__seen.has(file); if (isNew) window.__seen.add(file);
      people.push({ id, look: u.look, pos: g.getWorldPosition(new THREE.Vector3()).toArray(), scale: sv.x, pose: u.pose, file, card: { pos: p.toArray(), quat: q.toArray(), w: gp.width * sv.x, h: gp.height * sv.x }, png: isNew ? tmp.toDataURL('image/png') : null }); });
    let phone = null; if (vis(set.phone)) { set.phone.getWorldPosition(p); set.phone.getWorldQuaternion(q); set.phone.getWorldScale(sv); phone = { pos: p.toArray(), quat: q.toArray(), scale: sv.x, glow: set.phoneLight.intensity, png: UIT.image.toDataURL('image/png') }; }
    const cap = window.DBG.capCanvas.toDataURL('image/png');
    const dyn = { mov: {}, lamps: {}, screens: {} }; const chain = o => { while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };
    if (set.mov) { const all = { ...set.mov, ...Object.fromEntries(set.items.map((b, i) => ['item' + i, b])) };
      for (const [k, o] of Object.entries(all)) { if (!chain(o)) continue; o.getWorldPosition(p); o.getWorldQuaternion(q); o.getWorldScale(sv); dyn.mov[k] = { pos: p.toArray(), quat: q.toArray(), scale: sv.toArray() }; }
      for (const [k, o] of Object.entries(set.dyn)) { if (k.startsWith('lamp')) dyn.lamps[k] = '#' + o.material.color.getHexString(); else if (o.material?.map?.image?.toDataURL) { const im = o.material.map.image, f = document.createElement('canvas'); f.width = im.width; f.height = im.height; const g = f.getContext('2d'); g.translate(0, im.height); g.scale(1, -1); g.drawImage(im, 0, 0); dyn.screens[k] = f.toDataURL('image/png'); } } }
    return { dyn, cap, shot: i, set: s.set, mood: set.moodName, hideFront: !!s.tight && s.set !== 'supermarket', topdown: !!s.topdown, cam, people, phone };
  }, f / FPS);
  await writeFile(join(out, 'cap', f + '.png'), Buffer.from(r.cap.split(',')[1], 'base64')); delete r.cap;
  if (r.phone) { await writeFile(join(out, 'phone', f + '.png'), Buffer.from(r.phone.png.split(',')[1], 'base64')); delete r.phone.png; }
  { const sc2 = {}; for (const [k, url] of Object.entries(r.dyn?.screens || {})) { const h = url.length + url.slice(-64); if (SCRH[k] !== h) { SCRH[k] = h; SCRN[k] = (SCRN[k] ?? -1) + 1; await writeFile(join(out, 'scr', `${k}_${f}.png`), Buffer.from(url.split(',')[1], 'base64')); SCRF[k] = `${k}_${f}.png`; } sc2[k] = SCRF[k]; } if (r.dyn) r.dyn.screens = sc2; }
  for (const pe of r.people) { if (pe.png) { const tmpf = join(out, 'card', pe.file + '.' + process.pid + '.tmp'); await writeFile(tmpf, Buffer.from(pe.png.split(',')[1], 'base64')); await rename(tmpf, join(out, 'card', pe.file)); } delete pe.png; }   // a card already written by this process is reused by name
  frames.push({ f, ...r });
}
await writeFile(join(out, file + '.tmp'), JSON.stringify(frames)); await rename(join(out, file + '.tmp'), join(out, file)); return frames.length;   // atomic: a renderer polling for this chunk never reads half a file
}
let n = 0;
if (!CHUNK) n = await exportRange(f0, f1, `anim_${f0}_${f1}.json`);
else for (let c = f0, i = 0; c < f1; c += CHUNK, i++) if (i % STRIDE === OFFSET) { const file = `anim_${c}.json`; if (!existsSync(join(out, file))) n += await exportRange(c, Math.min(c + CHUNK, f1), file); }
console.log('frames', n); await b.close(); server.close();
