// Synthesised sound effects for THE GUY WHO TRIED TO CARRY EVERYTHING IN ONE TRIP: paper-bag rustle, keys, door creak, crash, rolling bottles, egg click, phone ring (deterministic, no downloads)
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
const thud = (t, g = 0.3, hz = 70) => put(t, (x, d) => Math.sin(TAU * hz * x * (1 - 0.4 * x / d)) * Math.exp(-x * 14), 0.35, g);
const crinkle = (t, d = 0.5, g = 0.09) => put(t, (x, dd) => rnd() * (0.4 + 0.6 * Math.abs(Math.sin(TAU * 23 * x))) * Math.min(1, x / 0.02) * Math.min(1, (dd - x) / 0.15), d, g);
const jingle = (t, n = 6, g = 0.12) => { for (let k = 0; k < n; k++) put(t + k * 0.07 + 0.03 * Math.sin(k * 5), (x, d) => Math.sin(TAU * (3200 + 450 * (k % 3)) * x) * Math.exp(-x * 30), 0.25, g); };
const creak = (t, d = 1.0, g = 0.1) => put(t, (x, dd) => Math.sin(TAU * (180 + 90 * x / dd + 14 * Math.sin(TAU * 11 * x)) * x) * Math.min(1, x / 0.1) * Math.min(1, (dd - x) / 0.2), d, g);
const ring = (t, g = 0.16) => { for (let k = 0; k < 2; k++) for (let j = 0; j < 8; j++) put(t + k * 1.0 + j * 0.055, (x, d) => (Math.sin(TAU * 1250 * x) + Math.sin(TAU * 1500 * x)) * 0.5 * Math.min(1, (d - x) / 0.01), 0.05, g); };
// a soft hallway/room tone under everything
{ let y = 0; for (let i = 0; i < N; i++) { y += 0.02 * (rnd() - y); const v = y * 0.04 + Math.sin(TAU * 90 * i / SR) * 0.003; L[i] += v; R[i] += v; } }
crinkle(A(2, 0.1), 0.6); crinkle(A(2, 0.6), 0.5); crinkle(A(3, 0.2), 0.5); crinkle(A(4, 0.1), 0.6, 0.11); thud(A(4, 0.35), 0.1);   // loading up
for (let k = 0; k < 9; k++) thud(A(5, 0.05) + k * 0.42, 0.07, 55);                                                           // heavy steps down the corridor
jingle(A(7, 0.1)); jingle(A(12, 0.55), 8, 0.14); beep(A(12, 0.8), 1400, 0.05, 0.1);                                           // the keys, the lock
thud(A(8, 0.4), 0.12); thud(A(10, 0.5), 0.1, 90); crinkle(A(12, 0.05), 0.7, 0.1);                                             // elbow, teeth, leaning it all on the wall
chime(A(14, 0.1), 0.12);                                                                                                       // victory
creak(A(15, 0.45), 1.3); thud(A(16, 0.2), 0.16, 60);                                                                           // the pull door
for (const k of [0, 1, 2, 3, 4, 5]) { thud(A(17, 0.12) + k * 0.14, 0.2, 60 + 6 * k); crinkle(A(17, 0.1) + k * 0.14, 0.35, 0.1); }   // everything slides and lands
thud(A(18, 0.1), 0.24, 50); rattle(A(19, 0.0), 1.7, 0.1); beep(A(20, 0.25), 1100, 0.04, 0.12); thud(A(20, 0.1), 0.1, 90);        // bags, bottles, the egg
ring(A(22, 0.05)); ring(A(22, 0.5) + 0.8, 0.14); beep(A(23, 0.05), 900, 0.1, 0.12);                                            // the phone
buzz(A(27, 0.3), 0.45, 0.1);                                                                                                   // the last beat
let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); const k = pk > 0.9 ? 0.9 / pk : 1;
const buf = Buffer.alloc(44 + N * 4); buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * k)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * k)) * 32767), 46 + i * 4); }
writeFileSync(process.argv[2] || 'sfx.wav', buf); console.log('sfx', (N / SR).toFixed(1), 's');
