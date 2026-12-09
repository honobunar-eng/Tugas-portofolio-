// Fast MP4 render (no GPU needed). Parallel browsers, repeated pictures are not re-rendered, JPEG frames go straight into ffmpeg.
//   node render_fast.mjs                         -> out/petrov_v<version>.mp4, 720x1280 30 fps, with audio
//   node render_fast.mjs --workers 3 --scale 1.5 -> 1080x1920 with 3 browsers
//   node render_fast.mjs --from 10 --to 20       -> a part only
//   node render_fast.mjs --gpu                   -> try the GPU (Colab T4); prints the renderer, falls back to CPU if it is software
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { MODES, isSoftware, launchOpts } from './gpu_modes.mjs';
const root = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const scale = Number(arg('scale', 1)), workers = Number(arg('workers', Math.min(3, Math.max(1, cpus().length - 1)))), mode = arg('mode', 'cpu'), needGpu = process.argv.includes('--require-gpu');
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const outFile = arg('out', join(root, 'out', `${name}_v${version}${scale === 1 ? '' : `_${scale}x`}.mp4`));
const parts = join(root, 'out', 'parts');
await rm(parts, { recursive: true, force: true }); await mkdir(parts, { recursive: true }); await mkdir(dirname(outFile), { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); } }).listen(0);
const port = server.address().port;
const opts = mode === 'cpu' ? { args: MODES.cpu } : launchOpts(mode);
async function open() {
  const browser = await chromium.launch(opts), page = await browser.newPage({ viewport: { width: Math.round(720 * scale), height: Math.round(1280 * scale) } });
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(`http://localhost:${port}/index.html?render&scale=${scale}`); await page.waitForFunction(() => window.READY === true, null, { timeout: 240000 });
  return { browser, page };
}
const first = await open(), info = await first.page.evaluate(() => window.SHORT);
const gl = await first.page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'), e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
console.log('renderer:', gl, '| mode:', mode, '| workers:', workers);
if (needGpu && isSoftware(gl)) { console.error('GPU required but the renderer is software: ' + gl); process.exit(3); }
const from = Number(arg('from', 0)), to = Math.min(Number(arg('to', info.duration)), info.duration);
const f0 = Math.round(from * info.fps), f1 = Math.floor(to * info.fps);
const chunk = Math.ceil((f1 - f0) / workers / 5) * 5, jobs = [];
for (let w = 0; w < workers; w++) { const a = f0 + w * chunk, b = Math.min(f1, a + chunk); if (a < b) jobs.push([w, a, b]); }
const started = Date.now(); let done = 0, rendered = 0;
await Promise.all(jobs.map(async ([w, a, b]) => {
  const { browser, page } = w === 0 ? first : await open();
  const out = join(parts, `p${w}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(info.fps), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-g', '60', '-bf', '2', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  let lastKey = null, buf = null;
  for (let f = a; f < b; f++) {
    const t = f / info.fps, key = await page.evaluate(t => window.frameKey(t), t);
    if (key !== lastKey) { let bad = false; for (let n = 0; n < 5; n++) { await page.evaluate(([t, n]) => { window.safeMode(n >= 2); window.seek(t + n * 0.002); }, [t, n]); if (await page.evaluate(() => window.frameLuma()) > 1.5) break; await page.waitForTimeout(80 * (n + 1)); if (n === 4) bad = true; if (n === 4) console.warn(`\nframe ${f}: still blank after 5 tries`); }   // a GPU hiccup now and then gives a black frame: draw it again
      await page.evaluate(() => window.safeMode(false));
      if (!(bad && buf)) buf = await page.screenshot({ type: 'jpeg', quality: 96, clip: { x: 0, y: 0, width: info.width, height: info.height } }); lastKey = key; rendered++; }
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (++done % 60 === 0) process.stdout.write(`\r${done}/${f1 - f0} frames (${rendered} rendered)  ${((Date.now() - started) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); await browser.close();
}));
server.close();
await writeFile(join(parts, 'list.txt'), jobs.map(([w]) => `file 'p${w}.mp4'`).join('\n'));
if (process.argv.includes('--noaudio')) {   // video only: the notebook joins the segments and adds the voice once
  const cat = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(parts, 'list.txt'), '-c:v', 'copy', outFile], { stdio: 'inherit' });
  await rm(parts, { recursive: true, force: true });
  console.log(`\nsegment ${outFile}: ${f1 - f0} frames, ${rendered} rendered, ${((Date.now() - started) / 1000).toFixed(0)} s`); process.exit(cat.status ?? 0);
}
// the voice: compressed and levelled to about -14 LUFS over a quiet low wind bed, like the references
const dur = (f1 - f0) / info.fps;
const mux = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(parts, 'list.txt'), '-ss', String(from), '-t', String(dur), '-i', join(root, 'audio', 'voice.mp3'),
  '-filter_complex', `[1:a]acompressor=threshold=0.03:ratio=6:attack=4:release=200,aresample=48000[v];anoisesrc=color=brown:amplitude=0.05:r=48000,lowpass=f=700,volume=0.35[n];[v][n]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[a]`,
  '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-t', String(dur), '-movflags', '+faststart', outFile], { stdio: 'inherit' });
if (mux.status !== 0) { console.error('ffmpeg mux failed'); process.exit(1); }
await rm(parts, { recursive: true, force: true });
console.log(`\ndone: ${outFile} | ${f1 - f0} frames, ${rendered} rendered, ${((Date.now() - started) / 1000).toFixed(0)} s`);
