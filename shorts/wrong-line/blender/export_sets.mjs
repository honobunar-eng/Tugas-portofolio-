// Export every set's static geometry to a GLB (plus lights/camera data to JSON) for the Blender Cycles renderer.
// usage: PW=$(npm root -g)/playwright node blender/export_sets.mjs OUTDIR [set,set...]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { extname, join } from 'node:path';
const root = process.cwd(), out = process.argv[2] || 'blender/out', only = process.argv[3]?.split(',');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 360, height: 640 } }); pg.on('pageerror', e => console.log('ERR', e.message));
pg.setDefaultTimeout(900000); await pg.goto(`http://localhost:${server.address().port}/index.html?render`, { timeout: 900000 });;   // the default 30 s is too short when several browsers load the engine at once
await pg.waitForFunction(() => window.READY === true, null, { timeout: 900000 });
await mkdir(out, { recursive: true });
const names = await pg.evaluate(() => Object.keys(window.DBG.SETS));
for (const name of names) {
  if (only && !only.includes(name)) continue;
  const r = await pg.evaluate(async name => {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const { THREE, SETS, PEOPLE } = window.DBG, set = SETS[name], sc = set.scene;
    const hide = [], show = [];
    sc.traverse(o => { if (o.isLight || o.isSprite || o.isLightProbe || PEOPLE.includes(o) || o === set.phone || o.isCamera) { if (o.visible) { hide.push(o); o.visible = false; } } });
    for (const e of window.DBG.LODS) if (e.sc === sc) { e.obj.visible = true; if (e.sprite) e.sprite.visible = false; }   // the offline render has no LOD: every model is shown
    sc.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.side === THREE.BackSide) m.side = THREE.DoubleSide; });   // the ceiling: Cycles has no culling, the exporter would drop BackSide
    const lights = []; sc.updateMatrixWorld(true);
    sc.traverse(o => { if (!o.isLight) return; const p = new THREE.Vector3(), q = new THREE.Quaternion(); o.getWorldPosition(p); o.getWorldQuaternion(q); const d = { type: o.type, color: '#' + o.color.getHexString(), intensity: o.intensity, pos: p.toArray(), quat: q.toArray() };
      if (o.isRectAreaLight) { d.w = o.width; d.h = o.height; } if (o.target) d.target = o.target.getWorldPosition(new THREE.Vector3()).toArray(); lights.push(d); });
    const movs = {}; if (set.mov) { const all = { ...set.mov, ...Object.fromEntries(set.items.map((b, i) => ['item' + i, b])) };   // moving props: one GLB each, at the origin, to be placed per frame
      for (const [k, o] of Object.entries(all)) { const keep = [o.visible, o.position.clone(), o.rotation.clone(), o.scale.clone()]; o.visible = true; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrixWorld(true);
        const g = await new Promise((res, rej) => new GLTFExporter().parse(o, g => res(g), rej, { binary: true, onlyVisible: true, maxTextureSize: 1024 }));
        const u = new Uint8Array(g); let b64 = ''; for (let i = 0; i < u.length; i += 0x8000) b64 += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); movs[k] = btoa(b64); o.visible = keep[0]; o.position.copy(keep[1]); o.rotation.copy(keep[2]); o.scale.copy(keep[3]); } }
    const bytes = await new Promise((res, rej) => new GLTFExporter().parse(sc, g => res(g), rej, { binary: true, onlyVisible: true, maxTextureSize: 2048 }));
    hide.forEach(o => o.visible = true);
    const u8 = new Uint8Array(bytes); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { glb: btoa(s), lights, mood: set.mood ?? null, movs };
  }, name).catch(e => ({ err: String(e) }));
  if (r.err) { console.log(name, 'ERR', r.err); continue; }
  await writeFile(join(out, name + '.glb'), Buffer.from(r.glb, 'base64')); for (const [k, b64] of Object.entries(r.movs || {})) await writeFile(join(out, `${name}__${k}.glb`), Buffer.from(b64, 'base64'));
  await writeFile(join(out, name + '.json'), JSON.stringify({ lights: r.lights, mood: r.mood }));
  console.log(name, (r.glb.length * 0.75 / 1e6).toFixed(1), 'MB', r.lights.length, 'lights');
}
await writeFile(join(out, 'moods.json'), JSON.stringify(await pg.evaluate(() => window.DBG.MOOD)));
await b.close(); server.close();
