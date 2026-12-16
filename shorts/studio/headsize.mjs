// node headsize.mjs <project-dir>: head width as a fraction of the frame width, per shot (middle of the shot).
// The references sit near 0.22 (close-ups up to ~0.45). FAIL when the median is above 0.35 or a non-insert shot is above 0.5.
import { createRequire } from 'node:module'; import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright'), root = resolve(process.argv[2] || '.');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)), b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), pg = await b.newPage({ viewport: { width: 180, height: 320 } });
pg.setDefaultTimeout(900000); await pg.goto(`http://localhost:${server.address().port}/index.html?render`); await pg.waitForFunction(() => window.READY === true);
const rows = await pg.evaluate(() => window.DBG.SHOTS.map((s, i) => { window.seek(s.start + s.dur * 0.5); const h = window.headFrac(); return [i, s.set, +(h.w || 0).toFixed(2)]; }));
await b.close(); server.close();
const ws = rows.filter(r => r[2] > 0).map(r => r[2]).sort((a, c) => a - c), med = ws.length ? ws[ws.length >> 1] : 0, big = rows.filter(r => r[2] > 0.5);
console.log(rows.map(r => `shot${r[0]} ${r[1]} ${r[2]}`).join('\n'));
console.log(`median head width ${med} (reference ~0.22); shots above 0.5: ${big.length}`);
const ok = med <= 0.35 && big.length === 0; console.log(ok ? 'PASS head size' : 'FAIL head size'); process.exit(ok ? 0 : 1);
