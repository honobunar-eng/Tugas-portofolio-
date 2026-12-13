// node estimate.mjs  -> audio/words.json with GUESSED timing (about 2.8 words/s plus pauses). For previews and stills only: align.py replaces it from the real voice.
import { writeFileSync, mkdirSync } from 'node:fs';
import { WORD_LINES } from './script.mjs';
let t = 0.15; const words = [], lines = [];
WORD_LINES.forEach((ws, li) => {
  const t0 = t;
  for (const w of ws) { const d = 0.1 + 0.045 * w.replace(/\W/g, '').length; words.push([w, +t.toFixed(2), +(t + d).toFixed(2)]); t += d + (/[,:]$/.test(w) ? 0.2 : 0.02); }
  lines.push([+t0.toFixed(2), +t.toFixed(2)]); t += li === 0 ? 0.6 : /[?:]$/.test(ws.at(-1)) ? 0.45 : 0.32;
});
mkdirSync('audio', { recursive: true });
writeFileSync('audio/words.json', JSON.stringify({ duration: +(t + 0.4).toFixed(2), estimated: true, words, lines }));
console.log('estimated duration', (t + 0.4).toFixed(1), 's,', words.length, 'words');
