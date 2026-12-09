// node make_textures.mjs jobs.json outdir [character-lab dir]
// jobs.json: { "<name>": { "look": {...}, "pose": {...}|null } }  -> tex_<name>.png/.json (body, once per look) and head_<name>.png/.json (head drawing for the pose)
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { join, extname, resolve } from 'node:path';
const [jobsFile, out, charDir = resolve('../../character-lab')] = process.argv.slice(2);
const jobs = JSON.parse(await readFile(jobsFile, 'utf8')); await mkdir(out, { recursive: true });
const server = createServer(async (req, res) => { try { const u = new URL(req.url, 'http://x').pathname; if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<canvas></canvas>'); }
  res.writeHead(200, { 'content-type': extname(u) === '.js' ? 'text/javascript' : 'application/octet-stream' }); res.end(await readFile(join(charDir, u))); } catch { res.writeHead(404); res.end(); } }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage(); await pg.goto(`http://localhost:${server.address().port}/`);
for (const [name, j] of Object.entries(jobs)) {
  const r = await pg.evaluate(async ({ L, P }) => { const m = await import('/character.js'); const o = {}; const bt = m.bodyTexture(L); o.body = bt.canvas.toDataURL('image/png'); o.bbox = bt.box;
    const pose = Object.assign(m.defaultPose(), P || {}); const ht = m.headTexture(L, pose); o.head = ht.canvas.toDataURL('image/png'); o.hbox = ht.box; return o; }, { L: j.look, P: j.pose });
  await writeFile(join(out, `tex_${name}.png`), Buffer.from(r.body.split(',')[1], 'base64')); await writeFile(join(out, `tex_${name}.json`), JSON.stringify(r.bbox));
  await writeFile(join(out, `head_${name}.png`), Buffer.from(r.head.split(',')[1], 'base64')); await writeFile(join(out, `head_${name}.json`), JSON.stringify(r.hbox));
}
await b.close(); server.close();
