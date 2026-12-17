// node fetch_ph.mjs: the CC0 Poly Haven assets this film uses (https://polyhaven.com, licence CC0), 1k glTF models and 1k textures, into models/ and tex/.
import { mkdir, writeFile, access } from 'node:fs/promises'; import { dirname, join } from 'node:path';
const here = new URL('.', import.meta.url).pathname;
const MODELS = ['island_tree_01', 'island_tree_02', 'tree_small_02', 'dead_tree_trunk', 'pine_tree_01', 'grass_medium_01', 'grass_medium_02', 'fern_02', 'flower_gazania', 'flower_ursinia', 'flower_heliophila',
  'boulder_01', 'rock_moss_set_01', 'namaqualand_boulder_02', 'kite_shield', 'wooden_candlestick'];
const TEX = ['castle_wall_varriation', 'medieval_blocks_03', 'forrest_ground_01', 'leafy_grass', 'withered_grass', 'dry_ground_01', 'mossy_rock', 'rocky_terrain_02'];
const MAPS = ['Diffuse', 'nor_gl', 'Rough', 'Displacement', 'arm'];
const get = async (u, p) => { try { await access(p); return; } catch {} const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); await mkdir(dirname(p), { recursive: true }); await writeFile(p, Buffer.from(await r.arrayBuffer())); console.log('got', p.replace(here, '')); };
for (const id of MODELS) {
  const f = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json(), g = f.gltf['1k'].gltf;
  const dir = join(here, 'models', id); await get(g.url, join(dir, id + '.gltf'));
  for (const [rel, v] of Object.entries(g.include || {})) await get(v.url, join(dir, rel));
}
for (const id of TEX) {
  const f = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  for (const m of MAPS) { const e = f[m]?.['1k']; const x = e?.jpg || e?.png; if (x) await get(x.url, join(here, 'tex', id, `${id}_${m}_1k.${x.url.split('.').pop()}`)); }
}
console.log('done');
