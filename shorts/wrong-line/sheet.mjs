// node sheet.mjs [out.png]  — renders sheet.html (the cast of this film) to a PNG
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, extname, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || 'character_sheet.png', types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); } catch { res.writeHead(404); res.end(); } }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage(); pg.on('pageerror', e => console.log('ERR', e.message));
await pg.goto(`http://localhost:${server.address().port}/sheet.html`); await pg.waitForFunction(() => window.READY);
await (await pg.$('canvas')).screenshot({ path: out }); await b.close(); server.close(); console.log('wrote', out);
