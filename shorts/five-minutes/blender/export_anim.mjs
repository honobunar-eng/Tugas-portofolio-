// Per-frame animation data for the Blender renderer: camera, figures (pose + place), phone, mood.
// usage: PW=... node blender/export_anim.mjs OUTDIR f0 f1   (frames at 30 fps; writes anim_<f0>_<f1>.json and phone/<frame>.png)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { extname, join } from 'node:path';
const root = process.cwd(), out = process.argv[2], f0 = +process.argv[3], f1 = +process.argv[4], FPS = 30;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 270, height: 480 } }); pg.on('pageerror', e => console.log('ERR', e.message));
await pg.goto(`http://localhost:${server.address().port}/index.html?render`); await pg.waitForFunction(() => window.READY === true, null, { timeout: 180000 });
await mkdir(join(out, 'phone'), { recursive: true }); await mkdir(join(out, 'cap'), { recursive: true });
const frames = [];
for (let f = f0; f < f1; f++) {
  const r = await pg.evaluate(T => {
    window.seek(T); const { THREE, SETS, SHOTS, shotAt, PEOPLE, camera, UIT } = window.DBG, i = shotAt(T), s = SHOTS[i], set = SETS[s.set], sc = set.scene;
    const vis = o => { while (o) { if (!o.visible) return false; if (o === sc) return true; o = o.parent; } return false; };
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sv = new THREE.Vector3();
    camera.updateMatrixWorld(); camera.getWorldPosition(p); camera.getWorldQuaternion(q);
    const cam = { pos: p.toArray(), quat: q.toArray(), fov: camera.fov };
    const people = []; PEOPLE.forEach((g, id) => { if (!vis(g) || g.userData.lod < 1) return; g.getWorldPosition(p); g.getWorldScale(sv); const u = g.userData;
      people.push({ id, look: u.look, pos: p.toArray(), scale: sv.x, pose: u.pose }); });
    let phone = null; if (vis(set.phone)) { set.phone.getWorldPosition(p); set.phone.getWorldQuaternion(q); set.phone.getWorldScale(sv); phone = { pos: p.toArray(), quat: q.toArray(), scale: sv.x, glow: set.phoneLight.intensity, png: UIT.image.toDataURL('image/png') }; }
    const cap = window.DBG.capCanvas.toDataURL('image/png');
    return { cap, shot: i, set: s.set, mood: set.moodName, hideFront: !!s.tight, cam, people, phone };
  }, f / FPS);
  await writeFile(join(out, 'cap', f + '.png'), Buffer.from(r.cap.split(',')[1], 'base64')); delete r.cap;
  if (r.phone) { await writeFile(join(out, 'phone', f + '.png'), Buffer.from(r.phone.png.split(',')[1], 'base64')); delete r.phone.png; }
  frames.push({ f, ...r });
}
await writeFile(join(out, `anim_${f0}_${f1}.json`), JSON.stringify(frames));
console.log('frames', frames.length); await b.close(); server.close();
