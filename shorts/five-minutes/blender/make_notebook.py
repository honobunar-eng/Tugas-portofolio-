# builds render_cycles.ipynb from render.ipynb's setup cells + the Cycles cells. run: python3 blender/make_notebook.py
import json
nb = json.load(open('render.ipynb')); C = lambda i: ''.join(nb['cells'][i]['source'])
md = lambda s: {'cell_type': 'markdown', 'metadata': {}, 'source': s.splitlines(True)}
code = lambda s: {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.splitlines(True)}
cells = [md("""# five-minutes (The Guy Who Was Always 5 Minutes Away) v@VER@ — Blender **Cycles** di GPU L4 (Colab)
Runtime → Change runtime type → **L4 GPU** (lalu *Run all*). Upload `five-minutes_v@VER@-<serial>.zip` ke `/content`.
Mesin render: **EEVEE** (cepat, GPU L4); kalau tes GPU di sel 5 gagal, otomatis memakai Cycles. Alur: sel 1 sampai 2 menyiapkan zip, suara, Node dan Chromium; sel 3 mengekspor set dan animasi dari mesin three.js (CPU, ±10 menit); sel 4 memasang Blender (`bpy 5.3.1`, cache `uv` disimpan di Drive); sel 5 mengetes GPU; sel 6 merender frame (bisa dilanjutkan, ditulis dulu ke SSD lokal lalu disalin ke Drive); sel 7 menggabung frame + teks + suara jadi mp4 (encoder NVENC bila ada).
Hasil di `Drive/Claude(2.5D)/v@VER@-<serial>/` : `frames/` (PNG), `five-minutes_..._cycles.mp4`. Atur kualitas di sel 7 (`SPP`, `SCALE`)."""),
         code(C(1)), code(C(2)), code(C(3).replace("sh('npm install --no-audit --no-fund')", "sh('[ -d node_modules/three ] || npm install --no-audit --no-fund')").replace("sh('npx playwright install-deps chromium', must=False)\nsh('npx playwright install chromium')", "import os\nif not os.path.isdir(os.path.expanduser('~/.cache/ms-playwright')):\n    sh('npx playwright install-deps chromium', must=False)\n    sh('npx playwright install chromium')")),
         code("""# 3) ekspor set (GLB) + animasi per frame dari mesin three.js. Tanpa menggambar (NODRAW), jadi cepat; proses paralel sesuai CPU dan RAM.
import subprocess, os, glob, math, json, shutil, time
P = '/content/five-minutes'; BL = '/content/bl'; os.makedirs(BL, exist_ok=True)
DUR = json.load(open(P + '/audio/words.json'))['duration']; NF = math.ceil(DUR * 30)
ram_gb = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30
W = max(1, min(os.cpu_count() or 2, int(ram_gb // 4), 6)); print(f'CPU {os.cpu_count()}, RAM {ram_gb:.0f} GB -> {W} proses')
env = {**os.environ, 'PW': P + '/node_modules/playwright-core'}
CACHE = f'{OUTDIR}/data'   # a finished export is kept on Drive: a new session restores it instead of repeating the work
if not os.path.exists(BL + '/moods.json') and os.path.exists(CACHE + '/moods.json'):
    subprocess.run(f'cp -r "{CACHE}"/. {BL}/', shell=True); print('data dipulihkan dari Drive')
def run_all(jobs, tag):
    ps = []
    for k, j in enumerate(jobs):   # start the browsers a few seconds apart: loading the engine all at once starves the CPU
        ps.append((k, subprocess.Popen(j, cwd=P, env=env, stdout=open(f'{BL}/{tag}{k}.log', 'w'), stderr=subprocess.STDOUT))); time.sleep(5)
    for k, p in ps:
        if p.wait() != 0: print(open(f'{BL}/{tag}{k}.log').read()[-2500:]); raise AssertionError(f'ekspor {tag} gagal: salin log di atas ke Claude')
if not os.path.exists(BL + '/moods.json'):
    allsets = ['kitchen', 'bedroom', 'restaurant', 'street', 'living', 'den', 'hall']   # only the sets the film uses
    groups = [allsets[k::W] for k in range(W) if allsets[k::W]]
    run_all([['node', 'blender/export_sets.mjs', BL, ','.join(g)] for g in groups], 'sets')
per = math.ceil(NF / W); jobs = []
for k in range(W):
    a, b = k * per, min(NF, (k + 1) * per)
    if a < b and not os.path.exists(f'{BL}/anim_{a}_{b}.json'): jobs.append(['node', 'blender/export_anim.mjs', BL, str(a), str(b)])
run_all(jobs, 'anim')
subprocess.run(f'mkdir -p "{CACHE}" && cp -ru {BL}/. "{CACHE}"/', shell=True)
print('data siap:', len(glob.glob(BL + '/*.glb')), 'GLB,', len(glob.glob(BL + '/anim_*.json')), 'berkas animasi,', len(glob.glob(BL + '/card/*.png')), 'kartu')"""),
         code("""# 4) Blender sebagai modul Python (versi yang sama dengan yang saya tes): Python 3.13 lewat uv
import subprocess
def sh(c):
    r = subprocess.run(c, shell=True, capture_output=True, text=True); print('$', c, '->', r.returncode); print((r.stdout + r.stderr)[-700:]); assert r.returncode == 0; return r
import os
os.environ['UV_CACHE_DIR'] = '/content/.uv-cache'; os.environ['UV_LINK_MODE'] = 'copy'   # local disk: uv cannot use Google Drive as a cache (no hard links, failed renames)
if subprocess.run('/content/bpyenv/bin/python -c "import bpy"', shell=True, capture_output=True).returncode != 0:
    sh('pip install -q uv')
    sh('rm -rf /content/bpyenv && uv venv /content/bpyenv --python 3.13 --python-preference managed && uv pip install --python /content/bpyenv/bin/python bpy==5.3.1 numpy')
subprocess.run('apt-get -qq update && apt-get -qq install -y libegl1 libgl1 libgles2 libglvnd0 libgbm1 libxi6 libxrender1 libxkbcommon0 libsm6 libxxf86vm1 libxfixes3 > /dev/null 2>&1', shell=True)   # OpenGL/EGL for EEVEE without a screen
vv = subprocess.run('nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1 | cut -d. -f1', shell=True, capture_output=True, text=True).stdout.strip()
for pk in (f'libnvidia-gl-{vv}', f'libnvidia-gl-{vv}-server'):
    if subprocess.run(f'apt-get -qq install -y {pk} > /dev/null 2>&1', shell=True).returncode == 0: print('terpasang', pk); break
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
assert 'L4' in r.stdout or 'NVIDIA' in r.stdout, 'GPU NVIDIA tidak terlihat oleh Blender: ganti runtime ke L4 lalu Run all'
tp = '''
import bpy, gpu\nsc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x = sc.render.resolution_y = 64\nbpy.ops.mesh.primitive_cube_add(); bpy.ops.render.render(write_still=False)\nprint('GL', gpu.platform.renderer_get(), gpu.platform.backend_type_get())\n'''
re_ = subprocess.run(['/content/bpyenv/bin/python', '-c', tp], capture_output=True, text=True)
ENGINE = 'eevee' if ('GL' in re_.stdout and 'NVIDIA' in re_.stdout.upper()) else 'cycles'
print(re_.stdout[-300:], re_.stderr[-300:] if ENGINE == 'cycles' else '', '-> mesin render:', ENGINE)"""),
         code("""# 6) render frame Cycles. Dua proses Blender berbagi satu L4 (CPU satu proses bekerja saat GPU proses lain menggambar), tiap proses satu rentang panjang
import time
SPP, SCALE, WORKERS = (32 if ENGINE == 'eevee' else 64), 1.0, 2   # sampel per piksel (denoiser OIDN menutup noise), skala (1.0 = 720x1280), proses paralel
F0, F1 = 0, NF   # untuk tes cepat: render sebagian saja, mis. F0, F1 = 600, 840 (detik 20-28); sel 7 lalu hanya menggabung bagian itu
FRD = OUTDIR + '/frames'; FR = '/content/frames'; os.makedirs(FRD, exist_ok=True); os.makedirs(FR, exist_ok=True)
subprocess.run(f'cp -n "{FRD}"/f*.png {FR}/ 2>/dev/null', shell=True)   # resume: bring back what is already on Drive
t0 = time.time(); per = math.ceil((F1 - F0) / WORKERS)
procs = [subprocess.Popen(['/content/bpyenv/bin/python', 'blender/bl_render.py', BL, FR, str(a), str(min(F1, a + per)), '--spp', str(SPP), '--scale', str(SCALE), '--engine', ENGINE, '--gpu'], cwd=P, stdout=open(f'{BL}/render{k}.log', 'w'), stderr=subprocess.STDOUT) for k, a in enumerate(range(F0, F1, per))]
while any(p.poll() is None for p in procs):
    time.sleep(60); subprocess.run(f'cp -n {FR}/f*.png "{FRD}"/ 2>/dev/null', shell=True)   # bulk copy to Drive every minute (frame-by-frame writes to Drive are slow)
    n = len(glob.glob(FR + '/f*.png')); print(f'{n}/{NF} frame, {(time.time() - t0) / 60:.1f} menit', flush=True)
subprocess.run(f'cp -n {FR}/f*.png "{FRD}"/ 2>/dev/null', shell=True)
for k, p in enumerate(procs):
    if p.returncode: print(open(f'{BL}/render{k}.log').read()[-2500:]); raise SystemExit('render gagal (salin output ke Claude)')
print('selesai', len(glob.glob(FR + '/f*.png')), 'frame')"""),
         code("""# 7) frame + teks (overlay dari mesin) + suara -> mp4
subprocess.run(['node', 'sfx.mjs', '/content/sfx.wav'], cwd=P, check=True)
OUT = f'{OUTDIR}/five-minutes_{VER}_cycles.mp4'
fc = "[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[v];[2:a]acompressor=threshold=0.03:ratio=6:attack=4:release=200,aresample=48000,asplit=2[vo][vs];[3:a]volume=0.35[s0];[s0][vs]sidechaincompress=threshold=0.012:ratio=8:attack=10:release=450[sd];[vo][sd]amix=inputs=2:duration=first:normalize=0,acompressor=threshold=0.06:ratio=3:attack=20:release=400,loudnorm=I=-14:TP=-2.5:LRA=2.8[a]"
nv = 'h264_nvenc' in subprocess.run(['ffmpeg', '-hide_banner', '-encoders'], capture_output=True, text=True).stdout
enc = ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '18'] if nv else ['-c:v', 'libx264', '-crf', '17', '-preset', 'medium']
KECIL = OUT.replace('.mp4', '_kecil.mp4'); print('encoder:', 'NVENC (GPU)' if nv else 'libx264 (CPU)')
# one run, two outputs: the master (full size) and the small copy (< 10 MB) share the decode, so the PNGs are read once
fc2 = fc.replace('format=yuv420p[v]', 'format=yuv420p,split=2[v][vb];[vb]scale=540:-2,fps=24[vsm]') + ';[a]asplit=2[a1][a2]'
dur = str((F1 - F0) / 30)
def _enc(e):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', '30', '-start_number', str(F0), '-i', FR + '/f%05d.png', '-framerate', '30', '-start_number', str(F0), '-i', BL + '/cap/%d.png', '-ss', str(F0 / 30), '-i', P + '/audio/voice.mp3', '-ss', str(F0 / 30), '-i', '/content/sfx.wav', '-filter_complex', fc2,
    '-map', '[v]', '-map', '[a1]', *e, '-c:a', 'aac', '-b:a', '160k', '-t', dur, '-movflags', '+faststart', OUT,
    '-map', '[vsm]', '-map', '[a2]', '-c:v', 'libx264', '-b:v', '1000k', '-maxrate', '1200k', '-bufsize', '2M', '-c:a', 'aac', '-b:a', '64k', '-t', dur, KECIL], check=True)
try: _enc(enc)
except subprocess.CalledProcessError:   # NVENC listed but no usable GPU encoder: fall back to the CPU
    print('NVENC gagal, pakai libx264'); _enc(['-c:v', 'libx264', '-crf', '17', '-preset', 'medium'])
print('SELESAI:', OUT, os.path.getsize(OUT) // 1024 // 1024, 'MB'); print('KECIL:', KECIL, round(os.path.getsize(KECIL) / 1024 / 1024, 1), 'MB')""")]
json.dump({'cells': cells, 'metadata': {'colab': {'name': 'five_minutes_cycles.ipynb', 'gpuType': 'L4'}, 'accelerator': 'GPU', 'kernelspec': {'name': 'python3', 'display_name': 'Python 3'}}, 'nbformat': 4, 'nbformat_minor': 0}, open('render_cycles.ipynb', 'w'), indent=1)
print('ok', len(cells))
