// node checks.mjs [step=0.2]: seeks through the film and flags what a viewer would call "wrong": props through the floor or walls,
// the camera outside the room, a figure off the floor, two figures on top of each other. Needs playwright; prints PASS/FAIL.
import { createRequire } from 'node:module'; import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright'), root = new URL('.', import.meta.url).pathname, step = +process.argv[2] || 0.2;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)), b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), pg = await b.newPage({ viewport: { width: 180, height: 320 } });
pg.setDefaultTimeout(900000); await pg.goto(`http://localhost:${server.address().port}/index.html?render`); await pg.waitForFunction(() => window.READY === true);
const out = await pg.evaluate(step => {
  const { SHOTS, SETS, THREE, camera } = window.DBG, res = {}, add = (k, m) => (res[k] ??= []).push(m), BOX = { hall: [-4.4, 4.4, -7.9, 7.9], lot: [-30, 30, -4.5, 20] };
  for (let t = 0.1; t < window.SHORT.duration - 0.1; t += step) {
    window.seek(t); const i = SHOTS.findIndex(s => t >= s.start && t < s.start + s.dur), s = SHOTS[i]; if (!s) continue; if (t - s.start < 0.2 || s.start + s.dur - t < 0.2) continue; const set = SETS[s.set], tag = `t=${t.toFixed(1)} shot${i} ${s.set}`;
    const room = BOX[s.set]; if (room && (camera.position.x < room[0] || camera.position.x > room[1] || camera.position.z < room[2] || camera.position.z > room[3] || camera.position.y > 4.3 && s.set === 'hall')) add('camera outside the room', tag);
    const fig = []; for (const [k, g] of Object.entries(set.cast || {})) if (g.visible) { const p = new THREE.Vector3(); g.getWorldPosition(p); if (Math.abs(p.y) > 0.02) add('figure off the floor', `${tag} ${k} y=${p.y.toFixed(2)}`); fig.push([k, p]); }
    for (let a = 0; a < fig.length; a++) for (let c = a + 1; c < fig.length; c++) if (fig[a][1].distanceTo(fig[c][1]) < 0.75) add('figures overlap', `${tag} ${fig[a][0]}-${fig[c][0]}`);
    if (set.door) { const dp = new THREE.Box3().setFromObject(set.door, true); for (const [k, p] of fig) if (k === 'hero' && dp.min.y < 0.5 && dp.distanceToPoint(new THREE.Vector3(p.x, 1.0, p.z)) < 0.35) add('door through a figure', `${tag} ${k}`); }
    const C = set.carry; if (C) for (const [gi, g] of [...C.bags, C.pack, C.bread, C.carton, C.keys, ...C.bottles].entries()) if (g.visible) { const bb = new THREE.Box3().setFromObject(g, true); if (bb.min.y < -0.04) add('prop through the floor', `${tag} item${gi} y=${bb.min.y.toFixed(2)}`); if (room && (bb.min.x < room[0] - 0.1 || bb.max.x > room[1] + 0.1 || bb.min.z < room[2] - 0.1)) add('prop through a wall', tag); }
  }
  return res;
}, step);
let bad = 0; for (const [k, v] of Object.entries(out)) { bad += v.length; console.log(`FAIL ${k}: ${v.length}x, e.g. ${v.slice(0, 3).join(' | ')}`); }
console.log(bad ? `${bad} problems` : 'PASS: nothing through the floor or walls, camera inside, figures on the floor');
await b.close(); server.close(); process.exit(bad ? 1 : 0);
