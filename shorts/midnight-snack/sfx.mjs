// Synthesised sound-effects track for the The Guy Who Kept Hiding Food From Himself short (no downloads, deterministic).
// usage: node sfx.mjs [out.wav]  -> 48 kHz stereo 16-bit, same length as the voice (64.14 s)
import { writeFileSync } from 'node:fs';
const SR = 48000, LEN = 64.14, N = Math.ceil(SR * LEN);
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

// ---- sparse effects only (no continuous bed, no birds): cut swishes, the fridge, the lock, footsteps, the crunch, the bonk
const step = (g = 1) => gen(0.09, (t, i) => rnd() * Math.exp(-t / 0.012) * g * 0.6 + Math.sin(TAU * 90 * t) * Math.exp(-t / 0.03) * 0.5 * g);
const crunch = () => gen(0.12, (t) => rnd() * Math.exp(-t / 0.02), (t, d) => Math.min(1, t / 0.002));
for (const t of [3.58, 8.0, 9.86, 13.42, 16.5, 22.02, 23.18, 25.26, 27.86, 29.58, 31.12, 32.76, 34.44, 37.92, 45.3, 48.92, 50.62, 55.92, 57.12, 57.9, 62.1]) put(t - 0.1, whoosh(0.28, 500, 2400, 1), 0.06);   // a soft swish at every hard cut
for (const t of [1.9, 10.05]) put(t, click(0.9, 900), 0.12);                                   // the fridge door
put(21.3, click(1, 3000), 0.12); put(56.2, click(1, 2600), 0.12);                             // the padlock shuts, the padlock opens
for (const t of [22.45, 56.0]) for (let k = 0; k < 3; k++) put(t + k * 0.07, beep(3600 + 300 * k, 0.06, 0.5), 0.05);   // the key
put(26.2, boom(0.5, 110, 40), 0.12);                                                          // the noise from the kitchen
for (let t = 27.95; t < 29.5; t += 0.17) put(t, step(1), 0.07, -0.2 + 0.4 * rnd());           // running down the stairs
put(45.4, whoosh(0.4, 1500, 4500, 2), 0.05);                                                  // paper
put(49.8, beep(1800, 0.12, 1), 0.06); put(49.95, beep(2400, 0.18, 1), 0.06);                  // the camera starts
for (let k = 0; k < 5; k++) put(57.15 + k * 0.14, crunch(), 0.09 + 0.03 * rnd());              // the crunch
put(63.25, boom(0.45, 160, 55), 0.3); put(63.3, beep(1200, 0.5, 1), 0.04);                     // the bonk and the little stars
let peak = 0; for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i] * 0.9); R[i] = Math.tanh(R[i] * 0.9); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const out = Buffer.alloc(44 + N * 4);
out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { out.writeInt16LE(Math.round(L[i] * 32767), 44 + i * 4); out.writeInt16LE(Math.round(R[i] * 32767), 46 + i * 4); }
writeFileSync(process.argv[2] || 'audio/sfx.wav', out);
console.log('sfx.wav', (out.length / 1048576).toFixed(1), 'MB, peak', peak.toFixed(2));
