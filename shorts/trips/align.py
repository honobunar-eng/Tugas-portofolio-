"""python3 align.py audio/voice.mp3  -> audio/words.json from the real voice (openai-whisper word times matched to script.mjs).
The script words are matched to whisper's words with difflib; words whisper missed or spelled differently are interpolated."""
import json, re, subprocess, sys, difflib
NUM = {'1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten'}
def toks(w):   # a script/whisper word -> normalised sub-tokens ("5-year-old." -> five year old)
    out = []
    for p in re.split(r'[-–—]', w.lower()):
        p = re.sub(r'[^a-z0-9]', '', p)
        if p: out.append(NUM.get(p, p))
    return out
def load_lines():
    src = subprocess.run(['node', '-e', "import('./script.mjs').then(m=>console.log(JSON.stringify(m.WORD_LINES)))"], capture_output=True, text=True, check=True).stdout
    return json.loads(src)
def align(lines, wh):
    """lines: [[word,...],...]; wh: [(word,t0,t1),...] whisper words. Returns (words, line spans)."""
    sw = [(li, w) for li, ws in enumerate(lines) for w in ws]                     # script words in order
    a, owner = [], []
    for i, (_, w) in enumerate(sw):
        for t in toks(w): a.append(t); owner.append(i)
    b, bt = [], []
    for w, t0, t1 in wh:
        ts = toks(w)
        for k, t in enumerate(ts): b.append(t); bt.append((t0 + (t1 - t0) * k / len(ts), t0 + (t1 - t0) * (k + 1) / len(ts)))
    start, end = [None] * len(sw), [None] * len(sw)
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == 'equal':
            for k in range(i2 - i1):
                o = owner[i1 + k]; s, e = bt[j1 + k]
                start[o] = s if start[o] is None else min(start[o], s); end[o] = e if end[o] is None else max(end[o], e)
    known = [i for i, s in enumerate(start) if s is not None]
    if not known: raise SystemExit('no script word matched the voice: wrong audio?')
    for i in range(len(sw)):                                                       # interpolate the unmatched words
        if start[i] is not None: continue
        p = max((k for k in known if k < i), default=None); n = min((k for k in known if k > i), default=None)
        t0 = end[p] if p is not None else 0.0; t1 = start[n] if n is not None else t0 + 0.4 * (i - (p if p is not None else -1))
        gap = max(n - p - 1, 1) if p is not None and n is not None else 1
        idx = i - (p if p is not None else i - 1) - 1
        start[i] = t0 + (t1 - t0) * idx / gap; end[i] = t0 + (t1 - t0) * (idx + 1) / gap
    words = [[w, round(start[i], 2), round(max(end[i], start[i] + 0.06), 2)] for i, (_, w) in enumerate(sw)]
    spans, i = [], 0
    for ws in lines: spans.append([words[i][1], words[i + len(ws) - 1][2]]); i += len(ws)
    return words, spans
if __name__ == '__main__':
    voice = sys.argv[1] if len(sys.argv) > 1 else 'audio/voice.mp3'
    import whisper
    m = whisper.load_model('base'); r = m.transcribe(voice, word_timestamps=True, language='en')
    wh = [(w['word'], w['start'], w['end']) for s in r['segments'] for w in s['words']]
    words, spans = align(load_lines(), wh)
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', voice], capture_output=True, text=True).stdout)
    json.dump({'duration': round(dur, 2), 'estimated': False, 'words': words, 'lines': spans}, open('audio/words.json', 'w'))
    print('words.json: %.1f s, %d words, %d whisper words' % (dur, len(words), len(wh)))
