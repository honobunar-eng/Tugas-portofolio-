// The IMAGINER critic: builds every procedural model in imagine.js, measures it, draws a contact sheet.
// node imagine.mjs <out-dir>   (PW=$(npm root -g)/playwright)  -> imagine_sheet.png, imagine_report.md ; exit 1 on a failed check
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http'; import { readFile, mkdir, writeFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || 'imagine_out', MIN_TRIS = 6000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = createServer(async (q, s) => { try { const p = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const b = await readFile(p); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1600, height: 1260 } }); let err = 0; pg.on('pageerror', e => { err++; console.error('page error:', e.message); });
await pg.goto(`http://localhost:${server.address().port}/imagine.html`); await pg.waitForFunction(() => window.DONE, null, { timeout: 120000 });
const stats = await pg.evaluate(() => window.STATS); await mkdir(out, { recursive: true }); await pg.locator('canvas').screenshot({ path: join(out, 'imagine_sheet.png') });
const fails = []; const rows = stats.map(s => { const f = []; if (s.tris < MIN_TRIS) f.push(`only ${s.tris} triangles (< ${MIN_TRIS}): not high-poly`); if (Math.abs(s.baseY) > 0.02) f.push(`base at y=${s.baseY}: floats or sinks`); if (s.bad) f.push('NaN vertices'); if ((s.h < 0.15 && !s.name.includes('rug')) || s.h > 4.5) f.push(`height ${s.h} m is implausible`); if (f.length) fails.push(`${s.name}: ${f.join('; ')}`); return `| ${s.name} | ${s.tris} | ${s.meshes} | ${s.w}×${s.h}×${s.d} | ${f.length ? 'FAIL: ' + f.join('; ') : 'ok'} |`; });
const total = stats.reduce((a, s) => a + s.tris, 0);
await writeFile(join(out, 'imagine_report.md'), `# Imaginer report\n\n${stats.length} models, ${total} triangles in total. ${fails.length ? fails.length + ' failed' : 'all checks passed'}.\n\n| model | triangles | meshes | w×h×d (m) | check |\n|---|---|---|---|---|\n${rows.join('\n')}\n\nThe critic sees size, polygon count, base on the floor and broken vertices. It cannot judge taste: look at imagine_sheet.png.\n`);
console.log(`${stats.length} models, ${total} tris, ${fails.length} failed`); fails.forEach(f => console.log(' -', f)); await b.close(); server.close(); process.exit(fails.length || err ? 1 : 0);
