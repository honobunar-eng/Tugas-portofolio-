// Synthesised sound-effects track for the Guy Who Liked a 5-Year-Old Photo short (no downloads, deterministic).
// usage: node sfx.mjs [out.wav]  -> 48 kHz stereo 16-bit, same length as the voice (audio/words.json duration)
import { writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
const WJ = JSON.parse(readFileSync(new URL('./audio/words.json', import.meta.url))), LINES = WJ.lines;
const A = (l, fr = 0) => LINES[l][0] + fr * (LINES[l][1] - LINES[l][0]);
const SR = 48000, LEN = WJ.duration, N = Math.ceil(SR * LEN);
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const TAU = Math.PI * 2, sm = x => (x = Math.min(1, Math.max(0, x)), x * x * (3 - 2 * x));

// one-pole filters / biquad band-pass applied to a fresh noise stream
const noise = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rnd(); return a; };
const lp = (a, f) => { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < a.length; i++) a[i] = y += k * (a[i] - y); return a; };
const hp = (a, f) => { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] -= y; } return a; };
const bp = (a, f, q = 2) => { const w = TAU * f / SR, al = Math.sin(w) / (2 * q), b0 = al, a0 = 1 + al, a1 = -2 * Math.cos(w), a2 = 1 - al; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < a.length; i++) { const x = a[i], y = (b0 * x - b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; a[i] = y * 3; } return a; };

// mix buffer `b` at time t (s) with gain g and pan p (-1..1)
const MASTER = 1.4;
function put(t, b, g = 1, p = 0) {
  g *= MASTER; p *= 0.15;   // near-mono, like the references
  const s0 = Math.floor(t * SR), gl = g * Math.cos((p + 1) * Math.PI / 4), gr = g * Math.sin((p + 1) * Math.PI / 4);
  for (let i = 0; i < b.length; i++) { const j = s0 + i; if (j < 0 || j >= N) continue; L[j] += b[i] * gl; R[j] += b[i] * gr; }
}
// generator over duration d with sample function f(t, i) and envelope env(t, d)
const gen = (d, f, env = (t, d) => 1) => { const n = Math.floor(d * SR), a = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / SR; a[i] = f(t, i) * env(t, d); } return a; };
const ad = (a, r) => (t, d) => Math.min(1, t / a) * Math.exp(-t / r) * (t > d - 0.01 ? Math.max(0, (d - t) / 0.01) : 1);
const fade = (a, r) => (t, d) => sm(t / a) * sm((d - t) / r);

// --- building blocks ------------------------------------------------------
const tone = (d, f0, f1 = f0, shape = 'sin', env) => { let ph = 0; return gen(d, (t) => { const f = f0 + (f1 - f0) * (t / d); ph += TAU * f / SR; return shape === 'sq' ? Math.tanh(4 * Math.sin(ph)) * 0.7 : shape === 'tri' ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : Math.sin(ph); }, env); };
const boom = (d, f0 = 90, f1 = 28) => {            // sub thump + filtered noise burst, long tail
  const sub = tone(d, f0, f1, 'sin', ad(0.004, d * 0.28)), nz = lp(noise(Math.floor(d * SR)), 900);
  const body = gen(d, (t, i) => nz[i] * 1.6, (t) => Math.exp(-t / (d * 0.22)) * Math.min(1, t / 0.006));
  const out = new Float32Array(sub.length); for (let i = 0; i < out.length; i++) out[i] = Math.tanh((sub[i] * 1.6 + body[i]) * 1.2); return out;
};
const rumble = (d, f = 90, env = fade(d * 0.3, d * 0.5)) => { const nz = lp(lp(noise(Math.floor(d * SR)), f), f * 1.3); return gen(d, (t, i) => nz[i] * 2.2, env); };
const whoosh = (d, f0, f1, q = 1.2) => {            // swept band-pass noise
  const n = noise(Math.floor(d * SR)), out = new Float32Array(n.length); const seg = 512;
  for (let s = 0; s < n.length; s += seg) { const t = s / n.length, f = f0 * Math.pow(f1 / f0, t), part = bp(n.slice(s, s + seg), f, q); out.set(part, s); }
  return gen(d, (t, i) => out[i] * 0.45, fade(d * 0.45, d * 0.45));
};
const click = (g = 1, f = 2200) => gen(0.05, (t, i) => rnd() * Math.exp(-t / 0.004) * g + Math.sin(TAU * f * t) * Math.exp(-t / 0.008) * 0.4 * g);
const beep = (f, d, g = 1) => tone(d, f, f, 'sin', ad(0.003, d * 0.5)).map(v => v * g);

// ---- sparse effects only (no continuous bed): a soft swish on each cut, phone sounds, typing, the throw
const step = (g = 1) => gen(0.09, (t, i) => rnd() * Math.exp(-t / 0.012) * g * 0.6 + Math.sin(TAU * 90 * t) * Math.exp(-t / 0.03) * 0.5 * g);
const ding = (g = 1) => { const a = beep(1318, 0.14, g), b = beep(1760, 0.3, g), o = new Float32Array(Math.floor(0.46 * SR)); o.set(a, 0); for (let i = 0; i < b.length; i++) o[i + Math.floor(0.12 * SR)] += b[i]; return o; };
const buzz = () => gen(0.16, (t) => Math.tanh(4 * Math.sin(TAU * 150 * t)) * 0.5, (t, d) => Math.min(1, t / 0.01) * Math.min(1, (d - t) / 0.02));
const pop = () => tone(0.12, 520, 1100, 'sin', ad(0.004, 0.05));
const typing = (t0, t1, n) => { for (let k = 0; k < n; k++) put(t0 + (t1 - t0) * k / Math.max(n - 1, 1), click(0.8, 1700 + 500 * rnd()), 0.1, 0.1 * rnd()); };
for (let l = 1; l < LINES.length; l++) put(LINES[l][0] - 0.08, whoosh(0.26, 600, 2400, 1.2), 0.06, (l % 2 ? 1 : -1) * 0.2);   // every cut
put(0.45, whoosh(0.5, 300, 1800, 1.2), 0.12); put(1.0, boom(0.35, 120, 45), 0.14); put(1.3, boom(0.3, 150, 60), 0.12);   // the throw, the dive, the bounce
for (let t = 0.5; t < 1.0; t += 0.14) put(t, step(1), 0.07, -0.2 + 0.4 * rnd());                         // running to the bed
put(A(1, 0.56), boom(0.4, 110, 50), 0.05);                                                              // the cut to the empty plates
typing(A(2, 0.45), A(3, 0.2), 14); put(A(3, 0.28), whoosh(0.2, 800, 2600, 1.4), 0.08); put(A(3, 0.28), click(1, 2800), 0.1);
put(A(3, 0.95), ding(), 0.14); put(A(4, 0.2), whoosh(0.2, 800, 2600, 1.4), 0.07); put(A(5, 0.25), whoosh(0.2, 800, 2600, 1.4), 0.07);
put(A(4, 0.55), click(1, 1500), 0.06); put(A(5, 0.5), boom(0.2, 160, 80), 0.03);
put(A(6, 0.5), pop(), 0.1); put(A(6, 0.95), whoosh(0.25, 800, 2600, 1.4), 0.08); put(A(8, 0.5), boom(0.3, 140, 50), 0.14); put(A(8, 0.5), click(1, 900), 0.12);   // the stamp
put(A(9, 0.3), ding(), 0.12);
for (let k = 0; k < 4; k++) put(A(10, 0) + k * 0.5 - 0.1, tone(0.35, 880, 880, 'sin', ad(0.01, 0.25)).map(v => v * 0.5), 0.06);   // the phone rings
put(A(11, 0.05), click(1, 1800), 0.1); put(A(18, 0.05), pop(), 0.05);
put(A(15, 0.05), boom(0.5, 70, 30), 0.12); put(A(15, 0.1), whoosh(0.8, 200, 1000, 1), 0.05);          // he goes silent
put(A(19, 0.02), boom(0.4, 90, 40), 0.08); put(A(21, 0.0), pop(), 0.1);
put(A(23, 0.0), pop(), 0.06); put(A(23, 0.33), pop(), 0.06); put(A(23, 0.66), pop(), 0.06);
put(A(24, 0.3), boom(0.6, 60, 28), 0.1);                                                                // the pause
typing(A(25, 0.1), A(25, 0.9), 6); put(A(26, 0.05), ding(), 0.2); put(A(26, 0.07), buzz(), 0.2);        // the final message
put(A(27, 0.0), boom(0.5, 100, 40), 0.1); put(A(27, 0.34), pop(), 0.05); put(A(27, 0.62), pop(), 0.05);
let peak = 0; for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i] * 0.9); R[i] = Math.tanh(R[i] * 0.9); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const out = Buffer.alloc(44 + N * 4);
out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { out.writeInt16LE(Math.round(L[i] * 32767), 44 + i * 4); out.writeInt16LE(Math.round(R[i] * 32767), 46 + i * 4); }
writeFileSync(process.argv[2] || 'audio/sfx.wav', out);
console.log('sfx.wav', (out.length / 1048576).toFixed(1), 'MB, peak', peak.toFixed(2));
