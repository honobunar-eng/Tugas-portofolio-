"""python3 tts.py  -> audio/voice.mp3 + audio/words.json, when you have no recorded voice.
edge-tts (neural voice, needs internet) reads each script line; lines are joined with short pauses, so the line times are exact."""
import asyncio, json, subprocess, sys, os, re
VOICE = os.environ.get('TTS_VOICE', 'en-US-ChristopherNeural'); RATE = os.environ.get('TTS_RATE', '+4%')
def lines_text():
    src = subprocess.run(['node', '-e', "import('./script.mjs').then(m=>console.log(JSON.stringify([m.LINES,m.WORD_LINES])))"], capture_output=True, text=True, check=True).stdout
    return json.loads(src)
def speak(t):   # what the voice should say: no quotes, "5-YEAR-OLD" read out, SHOUTED words lower-cased so they are not spelled
    t = t.replace('5-YEAR-OLD', 'five year old').replace('5 MINUTES', 'five minutes').replace('5 minutes', 'five minutes').replace('"', '')
    return ' '.join(w.lower() if w.isupper() and w != 'I' else w for w in t.split())
def gap(text, i): return 0.7 if i == 0 else 0.42 if text.rstrip('"')[-1:] in '?:' else 0.3
def dur(f): return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], capture_output=True, text=True).stdout)
def assemble(files, lines, words, out_dir='audio'):
    """files: one audio file per line. Pads each with its pause, joins them, writes voice.mp3 and words.json. Returns the duration."""
    parts, t, spans, ws = [], 0.12, [], []
    lead = os.path.join(out_dir, '_lead.wav'); subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.12', lead], check=True); parts.append(lead)
    for i, f in enumerate(files):
        raw = os.path.join(out_dir, f'_r{i}.wav'); subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', f, '-ar', '44100', '-ac', '1', raw], check=True)
        d = dur(raw); g = gap(lines[i], i); p = os.path.join(out_dir, f'_p{i}.wav')   # measured on the decoded wav: mp3 headers lie by ~40 ms
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', raw, '-af', f'apad=pad_dur={g}', p], check=True); parts.append(p)
        w = words[i]; tot = sum(len(x) + 1 for x in w); a = t
        for x in w: b = a + d * (len(x) + 1) / tot; ws.append([x, round(a, 2), round(b, 2)]); a = b
        spans.append([round(t, 2), round(t + d, 2)]); t += d + g
    lst = os.path.join(out_dir, '_list.txt'); open(lst, 'w').write(''.join(f"file '{os.path.abspath(p)}'\n" for p in parts))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c:a', 'libmp3lame', '-b:a', '160k', os.path.join(out_dir, 'voice.mp3')], check=True)
    json.dump({'duration': round(t, 2), 'estimated': False, 'words': ws, 'lines': spans}, open(os.path.join(out_dir, 'words.json'), 'w'))
    return t
async def synth(lines):
    import edge_tts
    files = []
    for i, l in enumerate(lines):
        f = f'audio/_line{i}.mp3'; await edge_tts.Communicate(speak(l), VOICE, rate=RATE).save(f); files.append(f)
    return files
if __name__ == '__main__':
    lines, words = lines_text(); os.makedirs('audio', exist_ok=True)
    files = asyncio.run(synth(lines)); print('voice.mp3 + words.json:', round(assemble(files, lines, words), 1), 's')
