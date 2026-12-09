// Stills: node stills.mjs <out-dir> [t1,t2,...]   (default: 20 key moments). Writes s00.png... at 720x1280 and prints the time of each.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || 'stills';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); } }).listen(0);
const gpu = process.argv.includes('--gpu');
const b = await chromium.launch({ args: gpu ? ['--enable-gpu', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 720, height: 1280 } });
pg.on('pageerror', e => console.error('page error:', e.message));
await pg.goto(`http://localhost:${server.address().port}/index.html?render`);
await pg.waitForFunction(() => window.READY === true, null, { timeout: 180000 });
const info = await pg.evaluate(() => window.SHORT);
console.log('renderer:', await pg.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'), e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }));
const times = process.argv[3] ? process.argv[3].split(',').map(Number) : [...info.shots.map(s => s.start + s.dur * 0.6), 10.5].sort((a, c) => a - c);
await mkdir(out, { recursive: true });
let i = 0;
for (const t of times) { await pg.evaluate(t => window.seek(t), t); const f = `s${String(i++).padStart(2, '0')}.png`; await pg.screenshot({ path: join(out, f) }); console.log(f, t.toFixed(2) + ' s'); }
await b.close(); server.close();
