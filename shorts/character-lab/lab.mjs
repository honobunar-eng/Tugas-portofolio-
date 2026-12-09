// Renders the character lab: node lab.mjs sheet|anim|single "<query>" out.png
// anim writes out/anim_%04d.png at 30 fps for ffmpeg.
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { join, extname, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), [mode = 'sheet', query = '', out = `out/${mode}.png`] = process.argv.slice(2);
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript' }[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); } catch { res.writeHead(404); res.end(); } }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage();
pg.on('pageerror', e => console.log('ERR', e.message));
await mkdir(join(root, 'out'), { recursive: true });
const url = `http://localhost:${server.address().port}/index.html?mode=${mode}&${query}`;
await pg.goto(url); await pg.waitForFunction(() => window.READY);
const shot = async path => { const el = await pg.$('canvas'); await el.screenshot({ path }); };
if (mode === 'anim') { const n = Math.round((await pg.evaluate(() => window.CLIP_LEN)) * 30) + 15; for (let f = 0; f < n; f++) { await pg.evaluate(t => window.drawAt(t), f / 30); await shot(join(root, `out/anim_${String(f).padStart(4, '0')}.png`)); } }
else await shot(join(root, out));
await b.close(); server.close();
