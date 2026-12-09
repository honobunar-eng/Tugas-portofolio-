// Export frames of the Short as scenes for Blender: node export_frames.mjs <project dir> <out dir> <t1,t2,...>
// Each frame is a GLB (geometry, materials, the figure cards as they are drawn at that moment) plus a JSON with the camera, glows, beam and far crowd.
import { chromium } from 'playwright';
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { join, extname } from 'node:path';
const [root, out, list] = process.argv.slice(2), times = list.split(',').map(Number);
await mkdir(out, { recursive: true });
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript' }[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); } catch { res.writeHead(404); res.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 720, height: 1280 } });
pg.on('pageerror', e => console.log('ERR', e.message));
await pg.goto(`http://localhost:${server.address().port}/index.html?render`); await pg.waitForFunction(() => window.READY, null, { timeout: 180000 });
for (const [n, t] of times.entries()) {
  const r = await pg.evaluate(async t => {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const { SETS, THREE, camera, SHOTS, shotAt, PEOPLE, bodyTexture, headTexture, inScene } = window.DBG;
    window.TEX = window.TEX || {};
    window.seek(t);
    const i = shotAt(t), set = SETS[SHOTS[i].set], sc = set.scene;
    const info = { set: SHOTS[i].set, cam: { p: camera.position.toArray(), q: camera.quaternion.toArray(), fov: camera.fov }, halos: [], extra: {} };
    const hide = [];
    sc.traverse(o => {
      if (!o.visible) return;
      const wp = new THREE.Vector3(); o.getWorldPosition(wp);
      if (o.isSprite) { const s = new THREE.Vector3(); o.getWorldScale(s); info.halos.push({ p: wp.toArray(), s: s.x, c: o.material.color.toArray() }); hide.push(o); }
      else if (o.isMesh && o.material?.isShaderMaterial) hide.push(o);
      else if (o.isPoints || o.isLine) hide.push(o);
    });
    info.tint = set.tint ? set.tint.toArray() : [1, 1, 1]; info.figs = [];   // the characters are flat drawings on cards (as in the references); they stay in the GLB
    hide.forEach(o => o.visible = false);
    if (set.beam) info.extra.beam = { visible: set.beam.visible && set.beam.mat.uniforms.k.value > 0.02, k: set.beam.mat.uniforms.k.value, rotY: set.beam.rotation.y, p: set.beam.getWorldPosition(new THREE.Vector3()).toArray() };
    if (set.far && set.ships.visible) { const im = set.ships.children.find(o => o.isInstancedMesh), M = new THREE.Matrix4(), v = new THREE.Vector3(); info.extra.far = { turned: set.far.uniforms.turned.value, spots: [] };
      if (im) for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, M); v.setFromMatrixPosition(M).applyMatrix4(im.matrixWorld); info.extra.far.spots.push([...v.toArray(), im.geometry.attributes.cell.array[k]]); } }
    const glb = await new GLTFExporter().parseAsync(sc, { binary: true, onlyVisible: true, maxTextureSize: 1024 });
    hide.forEach(o => o.visible = true);
    let s = ''; const u8 = new Uint8Array(glb); for (let k = 0; k < u8.length; k += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000));
    return { glb: btoa(s), info };
  }, t);
  await writeFile(join(out, `f${n}.glb`), Buffer.from(r.glb, 'base64')); await writeFile(join(out, `f${n}.json`), JSON.stringify(r.info));
  console.log(n, t, r.info.set);
}
// the painted body textures (one per look)
// the crowd atlas and the sky, painted by the page, for the Blender scene
const art = await pg.evaluate(() => { const { SETS } = window.DBG; let sky; SETS.island.scene.traverse(o => { if (o.isMesh && o.geometry.type === 'SphereGeometry' && o.geometry.parameters.radius > 100) sky = o.material.map.image; });
  return { atlas: SETS.island.far.uniforms.map.value.image.toDataURL('image/png'), sky: sky.toDataURL('image/png') }; });
for (const k of ['atlas', 'sky']) await writeFile(join(out, `${k}.png`), Buffer.from(art[k].split(',')[1], 'base64'));
await b.close(); server.close();
