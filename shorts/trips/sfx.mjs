// Synthesised sound effects for THE GUY WHO ALWAYS PICKS THE WRONG LINE: store hum, scanner beeps, price-check chime, error buzz, cart rattle (deterministic, no downloads).
// usage: node sfx.mjs [out.wav]  -> 48 kHz stereo 16-bit, same length as the voice (audio/words.json duration)
import { writeFileSync, readFileSync } from 'node:fs';
const WJ = JSON.parse(readFileSync(new URL('./audio/words.json', import.meta.url))), LINES = WJ.lines, A = (l, fr = 0) => LINES[l][0] + fr * (LINES[l][1] - LINES[l][0]);
const SR = 48000, N = Math.ceil(SR * WJ.duration), L = new Float32Array(N), R = new Float32Array(N), TAU = Math.PI * 2;
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const put = (t, f, d, g = 0.3) => { const s0 = Math.floor(t * SR), n = Math.floor(d * SR); for (let i = 0; i < n; i++) { const j = s0 + i; if (j < 0 || j >= N) continue; const v = f(i / SR, d) * g; L[j] += v; R[j] += v; } };
const beep = (t, hz = 1800, d = 0.09, g = 0.22) => put(t, (x, d) => Math.sin(TAU * hz * x) * Math.min(1, x / 0.004) * Math.min(1, (d - x) / 0.01), d, g);
const buzz = (t, d = 0.7, g = 0.2) => put(t, (x, d) => (Math.sin(TAU * 110 * x) > 0 ? 1 : -1) * 0.6 * Math.min(1, (d - x) / 0.05), d, g);
const chime = (t, g = 0.18) => { for (const [k, hz] of [[0, 880], [0.16, 1175]]) put(t + k, (x, d) => Math.sin(TAU * hz * x) * Math.exp(-x * 5), 0.6, g); };
const rattle = (t, d, g = 0.08) => put(t, (x, d) => rnd() * (0.5 + 0.5 * Math.sin(TAU * 9 * x)) * Math.min(1, x / 0.1) * Math.min(1, (d - x) / 0.2), d, g);
// store hum + very soft air-conditioning noise under everything
{ let y = 0; for (let i = 0; i < N; i++) { y += 0.02 * (rnd() - y); const v = y * 0.05 + Math.sin(TAU * 100 * i / SR) * 0.004; L[i] += v; R[i] += v; } }
chime(A(5, 0.1)); for (let k = 0; k < 4; k++) beep(A(5, 0.5) + k * 0.12, 1500 + k * 120);   // price check
for (let k = 0; k < 9; k++) beep(A(10, 0.05) + k * ((A(10, 1) - A(10, 0.05)) / 9), 1900);   // coupons, one by one
rattle(A(15, 0.45), 1.6); rattle(A(28, 0.1), 3.2, 0.06);                                        // the cart sent away; the long slow push
for (let k = 0; k < 6; k++) beep(A(20, 0.1) + k * 0.7, 2000, 0.08, 0.18);                      // self-checkout scanning
buzz(A(21, 0.0), 0.55); chime(A(30, 0.2), 0.14); beep(A(34, 0.25)); beep(A(35, 0.25), 2100); buzz(A(36, 0.45), 0.9, 0.24); buzz(A(37, 0.0), 0.45, 0.16);
let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); const k = pk > 0.9 ? 0.9 / pk : 1;
const buf = Buffer.alloc(44 + N * 4); buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * k)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * k)) * 32767), 46 + i * 4); }
writeFileSync(process.argv[2] || 'sfx.wav', buf); console.log('sfx', (N / SR).toFixed(1), 's');
