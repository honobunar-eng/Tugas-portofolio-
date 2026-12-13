# builds render_cycles.ipynb from render.ipynb's setup cells + the Cycles cells. run: python3 blender/make_notebook.py
import json
nb = json.load(open('render.ipynb')); C = lambda i: ''.join(nb['cells'][i]['source'])
md = lambda s: {'cell_type': 'markdown', 'metadata': {}, 'source': s.splitlines(True)}
code = lambda s: {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.splitlines(True)}
cells = [md("""# five-minutes (The Guy Who Was Always 5 Minutes Away) v@VER@ — Blender **Cycles** di GPU L4 (Colab)
Runtime → Change runtime type → **L4 GPU** (lalu *Run all*). Upload `five-minutes_v@VER@-<serial>.zip` ke `/content`.
Alur: sel 4 mengekspor set dan animasi dari mesin three.js (CPU, ±10 menit), sel 5 memasang Blender (`bpy 5.3.1`), sel 6 mengetes GPU, sel 7 merender frame (bisa dilanjutkan: frame yang sudah ada dilewati), sel 8 menggabung frame + teks + suara jadi mp4.
Hasil di `Drive/Claude(2.5D)/v@VER@-<serial>/` : `frames/` (PNG), `five-minutes_..._cycles.mp4`. Atur kualitas di sel 7 (`SPP`, `SCALE`)."""),
         code(C(1)), code(C(2)), code(C(3)),
         code("""# 3) ekspor set (GLB) + animasi per frame dari mesin three.js. Chromium CPU cukup; 3 proses paralel.
import subprocess, os, glob, math, json
P = '/content/five-minutes'; BL = '/content/bl'; os.makedirs(BL, exist_ok=True)
DUR = json.load(open(P + '/audio/words.json'))['duration']; NF = math.ceil(DUR * 30)
env = {**os.environ, 'PW': P + '/node_modules/playwright-core'}
if not os.path.exists(BL + '/moods.json'):
    subprocess.run(['node', 'blender/export_sets.mjs', BL], cwd=P, env=env, check=True)
procs = []
n = 2; per = math.ceil(NF / n)   # two Chromium processes: three starved a small Colab CPU and timed out
for k in range(n):
    a, b = k * per, min(NF, (k + 1) * per)
    if os.path.exists(f'{BL}/anim_{a}_{b}.json'): continue
    procs.append((k, subprocess.Popen(['node', 'blender/export_anim.mjs', BL, str(a), str(b)], cwd=P, env=env, stdout=open(f'{BL}/anim{k}.log', 'w'), stderr=subprocess.STDOUT)))
for k, p in procs:
    if p.wait() != 0: print(open(f'{BL}/anim{k}.log').read()[-2500:]); raise AssertionError('ekspor animasi gagal: salin log di atas ke Claude')
print('data siap:', len(glob.glob(BL + '/*.glb')), 'set,', len(glob.glob(BL + '/anim_*.json')), 'berkas animasi,', len(glob.glob(BL + '/cap/*.png')), 'teks')"""),
         code("""# 4) Blender sebagai modul Python (versi yang sama dengan yang saya tes): Python 3.13 lewat uv
import subprocess
def sh(c):
    r = subprocess.run(c, shell=True, capture_output=True, text=True); print('$', c, '->', r.returncode); print((r.stdout + r.stderr)[-700:]); assert r.returncode == 0; return r
sh('pip install -q uv')
sh('uv venv /content/bpyenv --python 3.13 -q && uv pip install -q --python /content/bpyenv/bin/python bpy==5.3.1 numpy')
sh('/content/bpyenv/bin/python -c "import bpy; print(bpy.app.version_string)"')"""),
         code("""# 5) tes GPU: harus ada perangkat OPTIX/CUDA (NVIDIA L4)
t = '''
import bpy
p = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA'):
    try: p.compute_device_type = t; p.get_devices(); print(t, [(d.name, d.type) for d in p.devices]); break
    except Exception as e: print(t, 'gagal', e)
'''
r = subprocess.run(['/content/bpyenv/bin/python', '-c', t], capture_output=True, text=True); print(r.stdout[-1500:], r.stderr[-800:])
assert 'L4' in r.stdout or 'NVIDIA' in r.stdout, 'GPU NVIDIA tidak terlihat oleh Blender: ganti runtime ke L4 lalu Run all'"""),
         code("""# 6) render frame Cycles (dilanjutkan otomatis: frame yang sudah ada di Drive dilewati)
import time
SPP, SCALE, CH = 96, 1.0, 60   # sampel per piksel, skala (1.0 = 720x1280), frame per panggilan
F0, F1 = 0, NF   # untuk tes cepat: render sebagian saja, mis. F0, F1 = 600, 840 (detik 20-28); sel 7 lalu hanya menggabung bagian itu
FR = OUTDIR + '/frames'; os.makedirs(FR, exist_ok=True)
t0 = time.time()
for a in range(F0, F1, CH):
    b = min(F1, a + CH)
    if all(os.path.exists(f'{FR}/f{f:05d}.png') for f in range(a, b)): continue
    r = subprocess.run(['/content/bpyenv/bin/python', 'blender/bl_render.py', BL, FR, str(a), str(b), '--spp', str(SPP), '--scale', str(SCALE), '--gpu'], cwd=P, capture_output=True, text=True)
    print(f'frame {a}-{b} selesai, total {(time.time()-t0)/60:.1f} menit, {len(glob.glob(FR + "/f*.png"))}/{NF}', flush=True)
    if r.returncode: print(r.stdout[-1500:], r.stderr[-1500:]); raise SystemExit('render gagal (salin output ke Claude)')"""),
         code("""# 7) frame + teks (overlay dari mesin) + suara -> mp4
subprocess.run(['node', 'sfx.mjs', '/content/sfx.wav'], cwd=P, check=True)
OUT = f'{OUTDIR}/five-minutes_{VER}_cycles.mp4'
fc = "[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[v];[2:a]acompressor=threshold=0.03:ratio=6:attack=4:release=200,aresample=48000,asplit=2[vo][vs];[3:a]volume=0.35[s0];[s0][vs]sidechaincompress=threshold=0.012:ratio=8:attack=10:release=450[sd];[vo][sd]amix=inputs=2:duration=first:normalize=0,acompressor=threshold=0.06:ratio=3:attack=20:release=400,loudnorm=I=-14:TP=-2.5:LRA=2.8[a]"
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', '30', '-start_number', str(F0), '-i', FR + '/f%05d.png', '-framerate', '30', '-start_number', str(F0), '-i', BL + '/cap/%d.png', '-ss', str(F0 / 30), '-i', P + '/audio/voice.mp3', '-ss', str(F0 / 30), '-i', '/content/sfx.wav', '-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-c:a', 'aac', '-b:a', '160k', '-t', str((F1 - F0) / 30), '-movflags', '+faststart', OUT], check=True)
print('SELESAI:', OUT, os.path.getsize(OUT) // 1024 // 1024, 'MB')
KECIL = OUT.replace('.mp4', '_kecil.mp4')
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', OUT, '-vf', 'scale=540:-2', '-r', '24', '-c:v', 'libx264', '-b:v', '1000k', '-maxrate', '1200k', '-bufsize', '2M', '-c:a', 'aac', '-b:a', '64k', KECIL], check=True)
print('KECIL:', KECIL, round(os.path.getsize(KECIL) / 1024 / 1024, 1), 'MB')""")]
json.dump({'cells': cells, 'metadata': {'colab': {'name': 'five_minutes_cycles.ipynb', 'gpuType': 'L4'}, 'accelerator': 'GPU', 'kernelspec': {'name': 'python3', 'display_name': 'Python 3'}}, 'nbformat': 4, 'nbformat_minor': 0}, open('render_cycles.ipynb', 'w'), indent=1)
print('ok', len(cells))
