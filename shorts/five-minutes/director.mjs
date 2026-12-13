// The director: grades the picture the way a harsh reviewer would, from the frames the engine actually draws.
//   node director.mjs [outdir]          writes outdir/director_report.md, director_sheet.png (a contact sheet) and director.json
// It samples every shot 5 times, reads what is in the frame (people, readable labels, camera) and the pixels, and scores
// eight things 0-10: shot scales, camera work, composition, light, colour, life in the figures, cut rhythm, story coverage.
// A score is the number of points left after penalties; every penalty is printed with the shot it comes from. No score is rounded up.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || 'director';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); } }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 720, height: 1280 } });
pg.on('pageerror', e => console.error('page error:', e.message));
await pg.goto(`http://localhost:${server.address().port}/index.html?render`);
await pg.waitForFunction(() => window.READY === true, null, { timeout: 240000 });
await mkdir(out, { recursive: true });
const info = await pg.evaluate(() => window.SHORT);
const SAMPLES = [0.12, 0.3, 0.5, 0.7, 0.9];

// ---- 1. sample: every shot x 5 frames: frame info + pixel statistics + a small image for the contact sheet
const frames = [];
for (let si = 0; si < info.shots.length; si++) {
  const s = info.shots[si], row = [];
  for (const q of SAMPLES) {
    const T = s.start + s.dur * q;
    const r = await pg.evaluate(T => {
      window.seek(T); const fi = window.frameInfo(), c = window.PIPE.renderer.domElement, w = 90, h = 160, t = document.createElement('canvas'); t.width = w; t.height = h;
      const g = t.getContext('2d'); g.drawImage(c, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, L = [], n = w * h;
      let sr = 0, sg = 0, sb = 0, dark = 0, bright = 0, sat = 0;
      for (let i = 0; i < n; i++) { const R = d[i * 4] / 255, G = d[i * 4 + 1] / 255, B = d[i * 4 + 2] / 255, y = 0.2126 * R + 0.7152 * G + 0.0722 * B; L.push(y); sr += R; sg += G; sb += B; if (y < 0.03) dark++; if (y > 0.98) bright++; sat += Math.max(R, G, B) - Math.min(R, G, B); }
      const idx = L.map((v, i) => i).sort((a, b) => L[a] - L[b]), p5 = L[idx[Math.floor(n * 0.05)]], p95 = L[idx[Math.floor(n * 0.95)]], mean = L.reduce((a, b) => a + b, 0) / n;
      // highlights vs shadows: the colour of the brightest fifth and the darkest two fifths (a golden or blue-hour picture has warm lights over cool shadows)
      const hi = idx.slice(Math.floor(n * 0.8)), lo = idx.slice(0, Math.floor(n * 0.4)), warm = ids => ids.reduce((a, i) => a + (d[i * 4] - d[i * 4 + 2]) / 255, 0) / ids.length;
      return { fi, mean, p5, p95, dark: dark / n, bright: bright / n, sat: sat / n, tint: [sr / n, sg / n, sb / n], hiWarm: warm(hi), loWarm: warm(lo), thumb: t.toDataURL('image/jpeg', 0.7) };
    }, T);
    row.push({ T, q, ...r });
  }
  frames.push(row);
}

// ---- 2. per-shot facts
const lerp = (a, b, k) => a + (b - a) * k;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const shots = frames.map((row, i) => {
  const s = info.shots[i], f0 = row[0].fi, f1 = row[row.length - 1].fi;
  const move = dist(f0.cam.pos, f1.cam.pos) / (s.dur * 0.76), fovChange = Math.abs(f1.cam.fov - f0.cam.fov) / f0.cam.fov;
  const turn = Math.acos(Math.max(-1, Math.min(1, f0.cam.dir[0] * f1.cam.dir[0] + f0.cam.dir[1] * f1.cam.dir[1] + f0.cam.dir[2] * f1.cam.dir[2]))) * 180 / Math.PI;
  const dy = Math.abs(f1.cam.pos[1] - f0.cam.pos[1]);
  const heads = row.map(r => r.fi.people.filter(p => !p.behind && p.hx > -0.1 && p.hx < 1.1 && p.hy > -0.1 && p.hy < 1.1).sort((a, b) => b.hw - a.hw)[0]);
  const hw = heads.filter(Boolean).map(h => h.hw), size = hw.length ? hw.reduce((a, b) => a + b, 0) / hw.length : 0;
  const scale = !hw.length ? 'insert' : size > 0.5 ? 'ECU' : size > 0.3 ? 'CU' : size > 0.16 ? 'MS' : size > 0.07 ? 'WS' : 'EWS';
  let type = 'static'; if (move > 0.3 || fovChange > 0.06 || turn > 3) { const d0 = f0.cam.pos, d1 = f1.cam.pos; type = dy > 0.9 * Math.hypot(d1[0] - d0[0], d1[2] - d0[2]) && dy > 0.8 ? 'crane' : fovChange > 0.2 && move < 1.2 ? 'zoom' : turn > 14 && move > 0.5 ? 'orbit' : move > 2.2 ? 'track' : 'push'; }
  if (info.shots[i].cctv || row[0].fi.cctv) type = fovChange > 0.12 ? 'digital zoom' : 'locked-off CCTV';
  // life: how much the main figure's pose changes between samples, in rig units (angles in radians)
  const poses = row.map(r => r.fi.people.sort((a, b) => b.hw - a.hw)[0]?.pose).filter(Boolean);
  let life = 0; for (let k = 1; k < poses.length; k++) life += poses[k].reduce((a, v, j) => a + Math.abs(v - poses[k - 1][j]), 0); life = poses.length > 1 ? life / ((poses.length - 1) * (s.dur * 0.76)) : null;
  const mains = row.map(r => r.fi.people.filter(p => !p.behind).sort((a, b) => b.hw - a.hw)[0]).filter(Boolean), mean1 = k => mains.length ? mains.reduce((a, p) => a + p[k], 0) / mains.length : null;
  let floatN = 0; for (const r of row) { const ph = r.fi.phone; if (!ph || r.fi.phoneFree) continue; const hs = r.fi.people.flatMap(p => p.hands); if (!hs.length || Math.min(...hs.map(h => dist(h, ph))) > 0.9) floatN++; }
  return { az: mean1('az'), el: mean1('el'), floatN, i, start: s.start, dur: s.dur, scale, size, type, move, fovChange, turn, heads, life, mean: avg(row, 'mean'), p5: avg(row, 'p5'), p95: avg(row, 'p95'), dark: avg(row, 'dark'), bright: avg(row, 'bright'), hiWarm: avg(row, 'hiWarm'), loWarm: avg(row, 'loWarm'), sat: avg(row, 'sat'),
    labels: Math.max(...row.map(r => Math.max(0, ...r.fi.labels.map(l => l.w)))), set: row[0].fi.set, mood: row[0].fi.mood, cctv: !!row[0].fi.cctv, people: Math.max(...row.map(r => r.fi.people.length)) };
});
function avg(row, k) { return row.reduce((a, r) => a + r[k], 0) / row.length; }

// ---- 3. judgement
const pen = {}, notes = [];
const hit = (cat, pts, shot, why) => { (pen[cat] ??= []).push({ pts, shot, why }); };
const score = cat => Math.max(0, 10 - (pen[cat] ?? []).reduce((a, p) => a + p.pts, 0));
const N = shots.length;

// scales: a spread of sizes, no three of one kind in a row, the hook is not a dead wide, enough close-ups for a voice-over short
const cnt = k => shots.filter(s => s.scale === k).length;
const closeShare = (cnt('ECU') + cnt('CU')) / N, wideShare = (cnt('WS') + cnt('EWS')) / N, insertShare = cnt('insert') / N;
// the references (P045, P075): shots start medium 39 %, wide 34 %, close 17 %, extreme wide 10 %; the head is ~22 % of the frame width (IQR 16-30 %)
if (closeShare > 0.4) hit('scale', 2, null, `${(closeShare * 100).toFixed(0)} % of the shots are close-ups; theirs start close only 17 % of the time and heads are ~22 % of the width`);
if (wideShare < 0.25) hit('scale', 1.5, null, `only ${(wideShare * 100).toFixed(0)} % wide shots (theirs 44 % wide or extreme wide at the start): the viewer never gets the room`);
if (wideShare > 0.6) hit('scale', 1.5, null, `${(wideShare * 100).toFixed(0)} % wide shots: the people are tiny`);
if (cnt('ECU') / N > 0.1) hit('scale', 2, null, `${cnt('ECU')} extreme close-ups: faces fill the frame and nothing else tells the story`);
{ const sz = shots.filter(s => s.size > 0).map(s => s.size).sort((a, b) => a - b), med = sz[Math.floor(sz.length / 2)] ?? 0;
  if (med > 0.33) hit('scale', 2, null, `the median head is ${(med * 100).toFixed(0)} % of the frame width (theirs 22 %, IQR 16-30 %): the camera is always too close`); }
for (let i = 2; i < N; i++) if (shots[i].scale === shots[i - 1].scale && shots[i].scale === shots[i - 2].scale && shots[i].scale !== 'insert') hit('scale', 1, i, `three ${shots[i].scale} shots in a row (${i - 2}-${i})`);
if (['ECU', 'insert'].includes(shots[0].scale)) hit('scale', 1, 0, 'the first frame is a tight detail: the viewer does not know where he is');

// camera: it moves, in more than one way, and it does not move the same way every time
const still = shots.filter(s => s.type === 'static' && !s.cctv);
if (still.length / N > 0.1) hit('camera', Math.min(4, 1 + still.length * 0.6), null, `${still.length} shots have a camera that does not move (${still.map(s => s.i).join(', ')}); theirs rests about 8 % of the time`);
const kinds = new Set(shots.map(s => s.type).filter(t => !t.includes('CCTV') && t !== 'static'));
if (kinds.size < 5) hit('camera', 1.5, null, `only ${kinds.size} kinds of camera move (${[...kinds].join(', ')}); a director would use at least five`);
const tally = {}; shots.forEach(s => tally[s.type] = (tally[s.type] || 0) + 1);
for (const [t, n] of Object.entries(tally)) if (n / N > 0.4 && t !== 'locked-off CCTV' && t !== 'digital zoom') hit('camera', 1.5, null, `${(n / N * 100).toFixed(0)} % of the shots are the same move (${t})`);
for (const s of shots) { if (s.move > 9) hit('camera', 1, s.i, `the camera flies ${s.move.toFixed(1)} units/s: the picture will smear`); if (s.fovChange > 0.45 && !s.cctv) hit('camera', 0.5, s.i, 'the lens changes by more than 45 % in one shot'); }

// composition: the head is in the frame, above the caption band, not glued to an edge, and big enough to read
for (const s of shots) {
  if (!s.heads.some(Boolean)) continue; const hs = s.heads.filter(Boolean);
  const cut = hs.filter(h => h.hx - h.hw / 2 < -0.02 || h.hx + h.hw / 2 > 1.02 || h.hy - h.hw * 0.56 < -0.02).length;
  if (cut >= 2) hit('composition', 1.2, s.i, `the head is cut by the frame edge in ${cut} of 5 samples`);
  const low = hs.filter(h => h.hy > 0.62 && h.hy < 0.8).length; if (low >= 2) hit('composition', 1, s.i, `the face sits in the caption band (y 62-80 %) in ${low} samples: the words will cover it`);
  const off = hs.filter(h => h.hx < 0.12 || h.hx > 0.88).length; if (off >= 3) hit('composition', 0.6, s.i, 'the head hugs the left or right edge');
  if (s.size < 0.045 && s.scale !== 'EWS') hit('composition', 0.8, s.i, `the figure is a speck (${(s.size * 100).toFixed(1)} % of the width)`);
}
for (const s of shots) if (s.scale === 'insert' && s.labels < 0.07 && !s.cctv) hit('composition', 0.8, s.i, 'no person and nothing readable: a shot of furniture');
const emptyRun = shots.map(s => s.scale === 'insert' ? 1 : 0); for (let i = 1; i < N; i++) if (emptyRun[i] && emptyRun[i - 1]) hit('composition', 0.8, i, 'two shots in a row without a person');

// light: no crushed or blown frames, enough contrast, and real variety between the places
for (const s of shots) {
  if (s.mean < 0.14) hit('light', 1.2, s.i, `too dark (mean ${s.mean.toFixed(2)}): you cannot see what is happening`);
  if (s.mean > 0.72) hit('light', 1, s.i, `blown out (mean ${s.mean.toFixed(2)})`);
  if (s.dark > 0.35) hit('light', 0.8, s.i, `${(s.dark * 100).toFixed(0)} % of the picture is pure black`);
  if (s.bright > 0.18) hit('light', 0.8, s.i, `${(s.bright * 100).toFixed(0)} % of the picture is clipped white`);
  if (s.p95 - s.p5 < 0.28) hit('light', 0.7, s.i, `flat: the brightest and darkest parts are only ${(s.p95 - s.p5).toFixed(2)} apart`);
}
const moods = new Set(shots.map(s => s.mood)); if (moods.size < 3) hit('light', 1.5, null, `only ${moods.size} lighting moods in the whole film`);

// colour: a graded look (warm lights over cool shadows in the golden and night rooms), saturation that is neither grey nor neon
for (const s of shots) {
  if (s.cctv) continue;
  if (s.sat < 0.07) hit('colour', 0.8, s.i, `grey (saturation ${s.sat.toFixed(2)})`);
  if (s.sat > 0.42) hit('colour', 0.6, s.i, `neon (saturation ${s.sat.toFixed(2)})`);
}
const gradeShots = shots.filter(s => !s.cctv && s.mood !== undefined), graded = gradeShots.filter(s => s.hiWarm - s.loWarm > 0.04);
if (graded.length / Math.max(1, gradeShots.length) < 0.5) hit('colour', 2, null, `only ${graded.length} of ${gradeShots.length} shots have warm highlights over cooler shadows; the grade is not doing the work of a golden-hour film`);
const goldens = shots.filter(s => s.mood === 'golden'); if (goldens.length && goldens.filter(s => s.mean > 0.3 && s.hiWarm > 0.1).length < goldens.length * 0.6) hit('colour', 1.5, null, 'the golden-hour shots are not golden: highlights are not warm enough or the picture is too dim');

// life: the figure in the frame must change pose; a figure that only breathes is a cut-out on a stick
for (const s of shots) {
  if (s.life == null) continue;
  if (s.life < 0.35) hit('life', 1.4, s.i, `lifeless: the figure's pose changes ${s.life.toFixed(2)} units/s (anything under 0.35 reads as a still picture)`);
  else if (s.life < 0.7) hit('life', 0.5, s.i, `stiff: only ${s.life.toFixed(2)} units/s of pose change`);
}
const faces = new Set(frames.flatMap(r => r.flatMap(x => x.fi.people.map(p => p.face)))); if (faces.size < 6) hit('life', 1.5, null, `only ${faces.size} different faces in the whole film`);

// rhythm: 1.5-3.5 s shots with a few short ones; nothing that stays longer than the voice needs
const durs = shots.map(s => s.dur), mean = durs.reduce((a, b) => a + b, 0) / N;
if (mean > 3.2) hit('rhythm', 1.5, null, `shots average ${mean.toFixed(1)} s (theirs 2.9-3.3 s median 1.8-3 s)`);
for (const s of shots) { if (s.dur > 4.4 && s.type === 'static') hit('rhythm', 1, s.i, `${s.dur.toFixed(1)} s on a camera that does not move`); if (s.dur < 0.9) hit('rhythm', 0.8, s.i, `${s.dur.toFixed(2)} s: too short to read`); }
const cv = Math.sqrt(durs.reduce((a, d) => a + (d - mean) ** 2, 0) / N) / mean; if (cv < 0.3) hit('rhythm', 1, null, `every shot is the same length (variation ${cv.toFixed(2)}); the beat is metronomic`);

// tech: a dark-and-dead frame (no picture) every 0.4 s, and a figure's feet hanging in the air (the sleep-on-the-bed bug)
{ const dead = await pg.evaluate(async D => { const o = []; for (let T = 0.1; T < D; T += 0.4) { window.seek(T); if (window.frameLuma() < 1.5) o.push(+T.toFixed(1)); } return o; }, info.duration ?? 64);
  if (dead.length) hit('rhythm', 2, null, `black frames at ${dead.slice(0, 8).join(', ')} s: a picture that goes black reads as lag`); }
// flat frame: a coloured wall/furniture filling the screen (camera inside geometry) has almost no contrast: luma spread < 12 of 255, every 0.25 s
{ const flat = await pg.evaluate(async D => { const o = []; const c = document.createElement('canvas'); c.width = 36; c.height = 64; const g = c.getContext('2d', { willReadFrequently: true });
    for (let T = 0.1; T < D; T += 0.25) { window.seek(T); g.drawImage(window.PIPE.renderer.domElement, 0, 0, 36, 64); const d = g.getImageData(0, 0, 36, 64).data; let m = 0, q = 0, n = d.length / 4; for (let i = 0; i < d.length; i += 4) { const y = (d[i] + d[i + 1] + d[i + 2]) / 3; m += y; q += y * y; } m /= n; if (Math.sqrt(q / n - m * m) < 12 && m > 3) o.push(+T.toFixed(2)); } return o; }, info.duration ?? 64);
  if (flat.length) hit('composition', 3, null, `flat frames (camera inside a wall or piece of furniture) at ${flat.slice(0, 10).join(', ')} s`); }
// story: every sentence of the voice starts a shot (the references cut on the sentence), and the place is readable
const words = info.captions; const starts = []; let sentStart = true;
for (const w of words) { if (sentStart) starts.push({ t: w.t0, word: w.word }); sentStart = /[.?!]$/.test(w.word); }
let missed = 0; for (const st of starts) { const near = info.shots.some(s => Math.abs(s.start - st.t) < 0.5); if (!near && st.t > 0.5) { missed++; hit('story', 0.6, null, `the sentence "${st.word} ..." at ${st.t.toFixed(1)} s starts in the middle of a shot`); } }
const readable = shots.filter(s => s.labels > 0.08 || s.cctv).length; if (readable / N < 0.3) hit('story', 1.5, null, `only ${readable} of ${N} shots have readable in-world text (signs, notes, the shopping list)`);

// variety: the same set / the same camera spot / the same eye-level front view again and again is what a viewer calls "the same shot"
{ const per = {}; shots.forEach(s => per[s.set] = (per[s.set] || 0) + 1); const top = Object.entries(per).sort((a, b) => b[1] - a[1])[0];
  if (top[1] / N > 0.4) hit('variety', 2.5, null, `${top[1]} of ${N} shots (${(top[1] / N * 100).toFixed(0)} %) are in the set "${top[0]}": the viewer is tired of the room; give every place its own set`);
  else if (top[1] / N > 0.3) hit('variety', 1.2, null, `${(top[1] / N * 100).toFixed(0)} % of the shots are in "${top[0]}"`);
  if (Object.keys(per).length < 4) hit('variety', 1.5, null, `only ${Object.keys(per).length} different sets in the film`);
  let run = 1; for (let i = 1; i <= N; i++) { if (i < N && shots[i].set === shots[i - 1].set) run++; else { if (run >= 7) hit('variety', 1, i - run, `${run} shots in a row in "${shots[i - 1].set}"`); run = 1; } } }
{ const withAz = shots.filter(s => s.az != null), front = withAz.filter(s => Math.abs(s.az) < 20).length / Math.max(1, withAz.length);
  if (front > 0.75) hit('variety', 2, null, `${(front * 100).toFixed(0)} % of the shots look at the figure from the front (|azimuth| < 20 deg); theirs 61 % frontal, 31 % three-quarter, 12 % profile`);
  const off = withAz.filter(s => s.el > 15 || s.el < -6).length / Math.max(1, withAz.length);
  if (off < 0.2) hit('variety', 1.5, null, `only ${(off * 100).toFixed(0)} % of the shots are above or below eye level (theirs about 40 %, and the wide ones from above)`);
  let same = 0; for (let i = 1; i < N; i++) { const a = shots[i - 1], b = shots[i]; if (a.az == null || b.az == null || a.set !== b.set) continue; if (Math.abs(a.az - b.az) < 10 && Math.abs(a.el - b.el) < 8 && Math.abs(a.size - b.size) < 0.1) { same++; if (same <= 4) hit('variety', 0.6, i, 'the camera is at the same spot and size as the shot before (a cut that changes nothing)'); } } }
// cast: every character has its own body, headwear/hair and a face mark; a phone belongs to a hand
{ const sigs = new Map(); frames.forEach(r => r.forEach(x => x.fi.people.forEach(p => sigs.set(p.who, p.sig))));
  const list = [...sigs.entries()], shapes = new Set(list.map(([, s]) => s.split('|')[0])), marks = list.filter(([, s]) => s.split('|').slice(4).some(Boolean)).length;
  if (list.length >= 3 && shapes.size < Math.min(3, list.length)) hit('cast', 2, null, `${list.length} characters share ${shapes.size} body shape(s): they read as one model in different colours`);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i][1].split('|').slice(0, 3).join() === list[j][1].split('|').slice(0, 3).join()) hit('cast', 1.2, null, `two characters (${list[i][0]}, ${list[j][0]}) have the same body, headwear and hair`);
  if (list.length >= 3 && marks / list.length < 0.3) hit('cast', 1, null, `only ${marks} of ${list.length} characters have a beard, moustache or glasses (theirs about half)`);
  for (const s of shots) if (s.floatN >= 2) hit('cast', 1.2, s.i, `the phone floats ${s.floatN} of 5 samples more than 0.9 units from any hand: put it in a hand and move the camera to it`); }
const cats = ['scale', 'camera', 'composition', 'light', 'colour', 'life', 'rhythm', 'story', 'variety', 'cast'];
const sc = Object.fromEntries(cats.map(c => [c, score(c)])), total = cats.reduce((a, c) => a + sc[c], 0) / cats.length;
const grade = total >= 9 ? 'A' : total >= 8 ? 'B' : total >= 7 ? 'C' : total >= 6 ? 'D' : 'F';

// ---- 4. the report
let md = `# Director's report\n\n**Overall ${total.toFixed(1)} / 10 — grade ${grade}.** ${N} shots, ${info.duration.toFixed(1)} s.\n\n| category | score |\n|---|---|\n` + cats.map(c => `| ${c} | ${sc[c].toFixed(1)} |`).join('\n') + '\n\n';
md += `Scale mix: ${['ECU', 'CU', 'MS', 'WS', 'EWS', 'insert'].map(k => `${k} ${cnt(k)}`).join(', ')}. Camera: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ')}.\n\n`;
md += '## What is wrong, worst first\n\n';
const all = cats.flatMap(c => (pen[c] ?? []).map(p => ({ c, ...p }))).sort((a, b) => b.pts - a.pts);
md += all.length ? all.map(p => `- **${p.c}** (−${p.pts.toFixed(1)})${p.shot != null ? ` shot ${p.shot} (${shots[p.shot].start.toFixed(1)} s)` : ''}: ${p.why}`).join('\n') : '- nothing the numbers can find. That does not mean it is good: they do not see drawing, acting or taste.';
md += '\n\n## Per shot\n\n| # | start | dur | set/mood | scale | camera | az/el | head % | life | mean | p5-p95 | warm hi/lo |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n';
md += shots.map(s => `| ${s.i} | ${s.start.toFixed(1)} | ${s.dur.toFixed(1)} | ${s.set}/${s.mood} | ${s.scale} | ${s.type} | ${s.az == null ? '-' : s.az.toFixed(0) + '/' + s.el.toFixed(0)} | ${(s.size * 100).toFixed(0)} | ${s.life == null ? '-' : s.life.toFixed(2)} | ${s.mean.toFixed(2)} | ${s.p5.toFixed(2)}-${s.p95.toFixed(2)} | ${s.hiWarm.toFixed(2)}/${s.loWarm.toFixed(2)} |`).join('\n');
md += '\n\n## What this cannot see\n\nDrawing quality, whether a gag is funny, whether a set looks lived-in (it only counts how often a set is used), whether two faces look alike beyond shape/hat/hair/marks, whether the acting reads, the sound. Look at `director_sheet.png` yourself before believing the grade.\n';
await writeFile(join(out, 'director_report.md'), md);
await writeFile(join(out, 'director.json'), JSON.stringify({ total, grade, scores: sc, shots: shots.map(({ heads, ...r }) => r), penalties: pen }, null, 1));

// contact sheet: 5 samples per shot, one row per shot, 8 shots a sheet
const sheet = await pg.evaluate(async ({ rows }) => {
  const W = 90, H = 160, cols = rows[0].length, c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows.length; const g = c.getContext('2d');
  for (let r = 0; r < rows.length; r++) for (let k = 0; k < cols; k++) { const im = new Image(); im.src = rows[r][k]; await im.decode(); g.drawImage(im, k * W, r * H); g.fillStyle = '#fff'; g.font = '12px sans-serif'; if (k === 0) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, r * H, 22, 16); g.fillStyle = '#fff'; g.fillText(String(r), 4, r * H + 12); } }
  return c.toDataURL('image/png');
}, { rows: frames.map(r => r.map(x => x.thumb)) });
await writeFile(join(out, 'director_sheet.png'), Buffer.from(sheet.split(',')[1], 'base64'));
console.log(md.split('## Per shot')[0]);
await b.close(); server.close();
