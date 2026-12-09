// Render the Short to MP4, frame by frame.
//   node render.mjs                     -> out/<name>_v<package.json version>.mp4 (720x1280, 30 fps, with audio/voice.mp3)
//   node render.mjs --scale 1.5         -> 1080x1920
//   node render.mjs --from 10 --to 15   -> only part of it (seconds)
//   node render.mjs --png               -> also keep out/frames/*.png
// Needs: playwright (with Chromium) and ffmpeg on PATH.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const scale = Number(arg('scale', 1));
const keepPng = process.argv.includes('--png');
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const outFile = arg('out', join(root, 'out', `${name}_v${version}${scale === 1 ? '' : `_${scale}x`}.mp4`));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const path = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Math.round(720 * scale), height: Math.round(1280 * scale) } });
page.on('pageerror', e => console.error('page error:', e.message));
await page.goto(`http://localhost:${port}/index.html?render&scale=${scale}`);
await page.waitForFunction(() => window.READY === true, null, { timeout: 120000 });
const info = await page.evaluate(() => window.SHORT);

const from = Number(arg('from', 0)), to = Math.min(Number(arg('to', info.duration)), info.duration);
const frames = Math.floor((to - from) * info.fps);
await mkdir(dirname(outFile), { recursive: true });
if (keepPng) await mkdir(join(root, 'out', 'frames'), { recursive: true });

const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(info.fps), '-i', '-',
  '-ss', String(from), '-i', join(root, 'audio', 'voice.mp3'), '-map', '0:v', '-map', '1:a', '-shortest',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outFile],
  { stdio: ['pipe', 'inherit', 'inherit'] });

const started = Date.now();
for (let f = 0; f < frames; f++) {
  await page.evaluate(t => window.seek(t), from + f / info.fps);
  const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: info.width, height: info.height } });
  if (keepPng) await writeFile(join(root, 'out', 'frames', `${String(f).padStart(5, '0')}.png`), png);
  if (!ff.stdin.write(png)) await new Promise(r => ff.stdin.once('drain', r));
  if (f % 30 === 0) process.stdout.write(`\rframe ${f}/${frames}  ${((Date.now() - started) / 1000).toFixed(0)}s`);
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await browser.close();
server.close();

// captions + narration script, to line up your voice-over
const srtTime = s => new Date(s * 1000).toISOString().slice(11, 23).replace('.', ',');
await writeFile(join(root, 'out', 'captions.srt'),
  info.captions.map((c, i) => `${i + 1}\n${srtTime(c.t0)} --> ${srtTime(c.t1)}\n${c.word}\n`).join('\n'));
await writeFile(join(root, 'out', 'narration.txt'),
  info.shots.map((s, i) => `[${String(i + 1).padStart(2, '0')}] ${s.start.toFixed(2)}s  ${s.text}`).join('\n') + '\n');
console.log(`\ndone: ${outFile} (${frames} frames, ${((Date.now() - started) / 1000).toFixed(0)}s)`);
