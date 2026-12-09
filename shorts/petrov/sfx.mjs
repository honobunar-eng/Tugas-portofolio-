// Synthesised sound-effects track for the Petrov short (no downloads, deterministic).
// usage: node sfx.mjs [out.wav]  -> 48 kHz stereo 16-bit, same length as the voice (56.84 s)
import { writeFileSync } from 'node:fs';
const SR = 48000, LEN = 56.84, N = Math.ceil(SR * LEN);
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const TAU = Math.PI * 2, sm = x => (x = Math.min(1, Math.max(0, x)), x * x * (3 - 2 * x));

// one-pole filters / biquad band-pass applied to a fresh noise stream
const noise = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rnd(); return a; };
const lp = (a, f) => { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < a.length; i++) a[i] = y += k * (a[i] - y); return a; };
const hp = (a, f) => { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] -= y; } return a; };
const bp = (a, f, q = 2) => { const w = TAU * f / SR, al = Math.sin(w) / (2 * q), b0 = al, a0 = 1 + al, a1 = -2 * Math.cos(w), a2 = 1 - al; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < a.length; i++) { const x = a[i], y = (b0 * x - b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; a[i] = y * 3; } return a; };

// mix buffer `b` at time t (s) with gain g and pan p (-1..1)
const MASTER = 0.22;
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
const thunk = (f = 120, d = 0.25, g = 1) => gen(d, (t) => (Math.sin(TAU * f * t * (1 - t * 0.6)) * 0.9 + rnd() * 0.25 * Math.exp(-t / 0.01)) * g, ad(0.001, 0.07));
const beep = (f, d = 0.12, g = 0.5) => tone(d, f, f, 'sq', (t, dd) => Math.min(1, t / 0.004) * Math.min(1, (dd - t) / 0.01) * g);
const clink = (f = 3200) => gen(0.5, (t) => (Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 2.76 * t) + 0.3 * Math.sin(TAU * f * 5.4 * t)) * Math.exp(-t / 0.09) * 0.35);
const crackle = (d, dens = 40) => gen(d, () => (rnd() > 1 - dens / SR * 20 ? rnd() * 0.9 : 0) , fade(0.05, 0.1));

// --- siren: a two-tone wail (rise/fall 1.5 s) through a small loudspeaker ---
function siren(t0, t1, g = 0.5, pan = 0) {
  const d = t1 - t0; let ph = 0, ph2 = 0;
  const a = gen(d, (t) => { const c = 0.5 - 0.5 * Math.cos(TAU * t / 1.6), f = 520 + 420 * c; ph += TAU * f / SR; ph2 += TAU * f * 2.01 / SR;
    return Math.tanh(2.2 * (Math.sin(ph) + 0.45 * Math.sin(ph2) + 0.2 * Math.sin(ph * 3))) * 0.55; }, fade(0.08, 0.12));
  bp(a, 1100, 1.2);
  const tail = new Float32Array(a.length); const dly = Math.floor(0.045 * SR);       // short room reflection
  for (let i = 0; i < a.length; i++) tail[i] = a[i] + (i > dly ? a[i - dly] * 0.35 : 0) + (i > dly * 3 ? a[i - dly * 3] * 0.18 : 0);
  put(t0, tail, g, pan);
}
const pulseBeeps = (t0, t1, g = 0.18, f = 1320, every = 0.5) => { for (let t = t0; t < t1 - 0.15; t += every) put(t, beep(f, 0.18, 1), g, 0.25); };

// ======================================================================== TIMELINE
// -- room tone: a quiet bunker hum + ventilation under the first shots and the bunker beats
const hum = gen(LEN, (t) => Math.sin(TAU * 50 * t) * 0.5 + Math.sin(TAU * 100 * t) * 0.25 + Math.sin(TAU * 150.4 * t) * 0.08);
const vent = lp(noise(Math.floor(LEN * SR)), 380);
const bunker = [[0, 11.55], [18.6, 20.9], [23.95, 28.0], [29.9, 40.9]];
const bunkerGain = t => bunker.reduce((m, [a, b]) => Math.max(m, sm((t - a) / 0.4) * sm((b - t) / 0.4)), 0);
const room = new Float32Array(N); for (let i = 0; i < N; i++) { const t = i / SR; room[i] = (hum[i] * 0.05 + vent[i] * 0.55) * (0.35 + 0.65 * bunkerGain(t)); }
// a soft continuous pad (A1 + fifth + octave, slow swell) so pauses never fall silent; about 17 dB under the voice
{ const pad = gen(LEN, (t) => (Math.sin(TAU * 55 * t) * 0.5 + Math.sin(TAU * 82.4 * t + Math.sin(t * 0.3)) * 0.32 + Math.sin(TAU * 110.3 * t) * 0.22 + Math.sin(TAU * 164.9 * t) * 0.08) * (0.75 + 0.25 * Math.sin(TAU * t / 9.5)), (t, d) => sm(t / 1.5) * sm((d - t) / 1.2));
  for (let i = 0; i < N; i++) { L[i] += pad[i] * 0.05; R[i] += pad[i] * 0.05; } }

// shot 0 (0-4.3): cup clink on the desk, a sip, paper rustle
put(1.15, clink(2900), 0.5, 0.2); put(2.45, thunk(180, 0.12, 0.4), 0.35, 0.1); put(2.55, lp(noise(Math.floor(0.35 * SR)), 2500).map((v, i, a) => v * Math.exp(-i / SR / 0.1) * 0.5), 0.3, -0.1);
put(3.5, clink(3300), 0.3, 0.2);

// shot 1-2 (6.64-11.55): alarm — siren + klaxon pulses + low sub throb
siren(6.64, 9.6, 0.14); 
put(6.55, boom(0.9, 70, 40), 0.35); 
put(6.5, whoosh(0.2, 300, 3000), 0.2);

// shot 3-4 (11.55-15.4): missiles inbound — doppler whoosh, rising rumble, then a held, tense riser
for (let k = 0; k < 5; k++) put(11.7 + k * 0.35, whoosh(2.0, 700 - k * 40, 2400 - k * 150, 1.1), 0.22, -0.6 + k * 0.3);
put(11.55, rumble(3.4, 80, fade(1.6, 1.6)), 0.7); put(14.2, tone(1.2, 120, 900, 'tri', fade(0.9, 0.2)), 0.13);


// shot 5 (15.4-18.6): war room — radio static, murmur, fist on the table at 16.6
put(15.4, hp(lp(noise(Math.floor(3.2 * SR)), 3200), 700).map((v, i) => v * 0.07 * (1 + Math.sin(i / SR * 17) * 0.4)), 1, 0.4);
put(16.62, thunk(90, 0.35, 1), 0.6, -0.2); put(16.62, crackle(0.15), 0.15);
for (let i = 0; i < 6; i++) put(15.6 + i * 0.5, crackle(0.12, 60), 0.1, 0.5);

// shot 6 (18.6-20.9): red phone — handset clunk, siren again, dial-tone
siren(18.6, 20.2, 0.08);  put(19.5, thunk(200, 0.18, 0.8), 0.5, 0.1); put(19.52, click(), 0.4, 0.1);
put(19.95, tone(0.5, 425, 425, 'sin', fade(0.02, 0.05)), 0.07);

// shot 7 (20.9-23.95): the silo — hatch grind, hydraulic hiss, ignition roar
put(20.9, whoosh(2.0, 140, 400, 3), 0.5); put(21.0, rumble(3.0, 70, fade(1.0, 1.0)), 0.9);
put(21.8, hp(noise(Math.floor(1.4 * SR)), 2500).map((v, i) => v * 0.18 * Math.exp(-i / SR / 0.55)), 0.7, -0.3);   // hydraulic hiss
put(21.9, thunk(70, 0.7, 1), 0.7); put(22.8, boom(2.0, 60, 25), 0.55); put(22.8, whoosh(3.0, 200, 2200, 0.7), 0.35);

// shot 8-9 (23.95-28): Petrov defies — heartbeat under the alarm, handset down, the siren dies
siren(23.95, 26.6, 0.08); 
put(26.9, thunk(160, 0.18, 0.9), 0.55, 0.15); put(27.2, tone(0.55, 900, 140, 'sin', ad(0.003, 0.2)), 0.22);          // siren winds down
put(27.2, beep(880, 0.1, 1), 0.12, 0.2); put(27.38, beep(660, 0.14, 1), 0.12, 0.2);

// shot 10 (28-29.9): space — a long low drone
put(27.6, tone(3.2, 55, 55, 'sin', fade(0.8, 1.0)), 0.3); put(27.6, rumble(3.2, 60, fade(0.9, 1.0)), 0.4);
put(27.9, whoosh(1.6, 4000, 300, 0.8), 0.1);

// shot 11 (29.9-34.25): five dots on the screen — soft ui beeps as each one appears
for (let i = 0; i < 5; i++) put(30.6 + i * 0.55, beep(1760 - i * 60, 0.07, 1), 0.1, 0.25);
put(34.0, whoosh(0.5, 300, 2500), 0.12);

// shot 12 (34.25-37.7): "good little soldier" — dry sip, clock
put(35.2, clink(3000), 0.35, 0.2); for (let t = 34.4; t < 37.6; t += 1) put(t, click(0.5, 1500), 0.14, -0.3);

// shot 13 (37.7-40.9): the map — radar ping every 0.9 s that gets faster + alarm returns
siren(37.7, 39.8, 0.07); let tp = 37.9, gap = 0.9; while (tp < 40.7) { put(tp, tone(0.45, 1500, 1500, 'sin', ad(0.003, 0.12)), 0.18, 0.3); tp += gap; gap = Math.max(0.35, gap * 0.82); }
put(40.2, tone(0.7, 200, 800, 'tri', fade(0.6, 0.1)), 0.1);

// shot 14 (40.9-44.6): war room — the keys, stacked boom, then a low sustained rumble
put(41.3, thunk(110, 0.3, 1), 0.5, -0.2); put(42.7, click(1.2, 1800), 0.4, 0.2); put(42.78, click(1.2, 1400), 0.4, 0.2);
put(43.0, rumble(1.8, 70, fade(0.6, 1.0)), 0.6); put(43.8, tone(0.9, 80, 40, 'sin', fade(0.05, 0.3)), 0.35);

// shot 15 (44.6-48.75): three detonations seen from orbit — muffled thud, long rumble, glass shimmer
for (const [t0, g, p] of [[45.2, 0.9, -0.5], [46.7, 0.9, 0], [48.1, 1.0, 0.5]]) {
  put(t0, boom(3.2, 85, 24), g, p); put(t0 + 0.05, rumble(3.0, 60, ad(0.05, 1.1)), g * 0.5, p);
  put(t0 + 0.15, whoosh(1.6, 2500, 200, 0.6), g * 0.18, p);
}

// shot 16 (48.75-51.2): breakfast — kettle, clock, birds-free quiet; a small wail on top
const kettle = gen(2.6, (t) => { const f = 2400 + 120 * Math.sin(TAU * 6 * t); return (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 2 * t)) * 0.08; }, fade(0.5, 1.2));
put(48.9, kettle, 0.35, 0.4); for (let t = 48.9; t < 51.1; t += 1) put(t, click(0.7, 1300), 0.16, -0.35);
put(48.75, lp(noise(Math.floor(2.4 * SR)), 1800).map((v, i) => v * 0.1 * (0.6 + 0.4 * Math.sin(i / SR * 9))), 0.5);   // pan simmer

// shot 17 (51.2-53.9): sunlight on the clouds — glass shimmer riser
const shimmer = gen(2.7, (t) => { let s = 0; for (const f of [2093, 2637, 3136, 4186]) s += Math.sin(TAU * f * t + Math.sin(TAU * 5 * t)) * (0.5 + 0.5 * Math.sin(TAU * (f / 1000) * t)); return s * 0.07; }, fade(1.6, 0.8));
put(51.2, shimmer, 0.6, -0.2); put(51.2, tone(2.7, 120, 480, 'tri', fade(1.8, 0.5)), 0.08);

// shot 18 (53.9-56.84): the satellite glitches — digital stutter, static, the final dull beep
for (let i = 0; i < 18; i++) { const t0 = 54.4 + i * 0.12 + Math.abs(rnd()) * 0.05; put(t0, beep(300 + Math.abs(rnd()) * 3000, 0.04 + Math.abs(rnd()) * 0.04, 1), 0.07 + i * 0.004, rnd() * 0.5); }
put(54.7, hp(noise(Math.floor(1.6 * SR)), 1500).map((v, i) => v * 0.12 * sm(i / SR / 0.6) * (rnd() > 0 ? 1 : 0.3)), 0.6);
put(56.0, tone(0.7, 440, 440, 'sin', fade(0.01, 0.25)), 0.1); put(56.2, boom(0.6, 70, 35), 0.25);

// ======================================================================== output
// soft limit, then 16-bit WAV
let peak = 0; for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i] * 0.9); R[i] = Math.tanh(R[i] * 0.9); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const out = Buffer.alloc(44 + N * 4);
out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { out.writeInt16LE(Math.round(L[i] * 32767), 44 + i * 4); out.writeInt16LE(Math.round(R[i] * 32767), 46 + i * 4); }
writeFileSync(process.argv[2] || 'audio/sfx.wav', out);
console.log('sfx.wav', (out.length / 1048576).toFixed(1), 'MB, peak', peak.toFixed(2));
