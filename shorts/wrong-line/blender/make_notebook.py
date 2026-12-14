# builds render_cycles.ipynb from render.ipynb's setup cells + the Cycles cells. run: python3 blender/make_notebook.py
import json
nb = json.load(open('render.ipynb')); C = lambda i: ''.join(nb['cells'][i]['source'])
md = lambda s: {'cell_type': 'markdown', 'metadata': {}, 'source': s.splitlines(True)}
code = lambda s: {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.splitlines(True)}
cells = [md("""# wrong-line (The Guy Who Always Picks the Wrong Line) v@VER@ — Blender **Cycles** di GPU L4 (Colab)
Runtime → Change runtime type → **L4 GPU** (lalu *Run all*). Upload `wrong-line_v@VER@-<serial>.zip` ke `/content`.
Mesin render: **EEVEE** (cepat, GPU L4); kalau tes GPU di sel 5 gagal, otomatis memakai Cycles. Alur: sel 1 sampai 2 menyiapkan zip, suara, Node dan Chromium; sel 3 mengekspor set (detik) lalu memulai ekspor animasi di latar belakang (potongan 90 frame; render menunggu potongan yang dibutuhkan); sel 4 memasang Blender (`bpy 5.3.1`, cache `uv` disimpan di Drive); sel 5 mengetes GPU; sel 6 merender frame (bisa dilanjutkan, ditulis dulu ke SSD lokal lalu disalin ke Drive); sel 7 menggabung frame + teks + suara jadi mp4 (encoder NVENC bila ada).
Hasil di `Drive/Claude(2.5D)/v@VER@-<serial>/` : `frames/` (PNG), `wrong-line_..._cycles.mp4`. Atur kualitas di sel 7 (`SPP`, `SCALE`)."""),
         code(C(1)), code(C(2)), code(C(3).replace("sh('npm install --no-audit --no-fund')", "sh('[ -d node_modules/three ] || npm install --no-audit --no-fund')").replace("sh('npx playwright install-deps chromium', must=False)\nsh('npx playwright install chromium')", "import os\nif not os.path.isdir(os.path.expanduser('~/.cache/ms-playwright')):\n    sh('npx playwright install-deps chromium', must=False)\n    sh('npx playwright install chromium')")),
         code("""# 3) ekspor set (GLB) lalu animasi per potongan 90 frame di LATAR BELAKANG: sel ini selesai dalam hitungan detik, sel 4-6 berjalan sambil ekspor lanjut
import subprocess, os, glob, math, json, shutil, time
P = '/content/wrong-line'; BL = '/content/bl'; os.makedirs(BL, exist_ok=True)
DUR = json.load(open(P + '/audio/words.json'))['duration']; NF = math.ceil(DUR * 30); CH = 90; NCH = math.ceil(NF / CH)
ram_gb = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30
W = max(1, min((os.cpu_count() or 4) // 2, int(ram_gb // 4), 8))   # one browser per physical core (vCPUs are hyper-threads); ten at once on 12 vCPUs was ~8x slower per frame than one
print(f'CPU {os.cpu_count()}, RAM {ram_gb:.0f} GB -> {W} proses ekspor')
env = {**os.environ, 'PW': P + '/node_modules/playwright-core', 'NODE_OPTIONS': '--max-old-space-size=4096'}
CACHE = f'{OUTDIR}/data'   # a finished export is kept on Drive: a new session restores it instead of repeating the work
if not os.path.exists(BL + '/moods.json') and os.path.exists(CACHE + '/moods.json'):
    subprocess.run(f'cp -r "{CACHE}"/. {BL}/', shell=True); print('data dipulihkan dari Drive')
t0 = time.time()
if not os.path.exists(BL + '/moods.json'):
    r = subprocess.run(['node', 'blender/export_sets.mjs', BL, 'supermarket'], cwd=P, env=env, capture_output=True, text=True)
    assert r.returncode == 0, 'ekspor set gagal:\\n' + (r.stdout + r.stderr)[-2500:]
print(f'Waktu ekspor SET: {time.time() - t0:.1f} detik')
def chunks_done(): return len(glob.glob(BL + '/anim_[0-9]*.json')) - len(glob.glob(BL + '/anim_*_*.json'))
EXP = []
if chunks_done() < NCH:
    for k in range(W):   # worker k takes chunks k, k+W, ...: the early chunks finish first, so rendering can begin at once
        lf = open(f'{BL}/anim{k}.log', 'w')
        EXP.append((k, subprocess.Popen(['node', 'blender/export_anim.mjs', BL, '0', str(NF), '--chunk', str(CH), '--stride', str(W), '--offset', str(k)], cwd=P, env=env, stdout=lf, stderr=subprocess.STDOUT), lf)); time.sleep(2)
def export_check():
    for k, p, lf in EXP:
        if p.poll() not in (None, 0): lf.flush(); print(open(f'{BL}/anim{k}.log').read()[-2500:]); raise AssertionError(f'ekspor animasi gagal pada proses {k}: salin log di atas ke Claude')
print(f'Ekspor animasi berjalan di latar belakang ({W} proses, {chunks_done()}/{NCH} potongan sudah ada). Lanjut ke sel berikutnya.')"""),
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
         code("""# 6) render. Proses Blender berbagi satu L4 dan mengambil potongan 90 frame bergiliran; mereka menunggu potongan yang belum selesai diekspor
import time
DRAFT = False   # True = pratinjau cepat (360x640, sampel separuh): ±4x lebih cepat, untuk memeriksa kamera dan akting sebelum render akhir
SPP = 16 if ENGINE == 'eevee' else 64   # sampel per piksel: EEVEE 12 sudah nyaris sama, 16 menjaga tepi kontur dan blur gerak bersih; Cycles memakai denoiser OIDN
SCALE = 1.0
if DRAFT: SCALE, SPP = 0.5, max(6, SPP // 2)
WORKERS = 3 if ENGINE == 'eevee' else 2
F0, F1 = 0, NF   # untuk tes cepat: render sebagian saja, mis. F0, F1 = 600, 840 (detik 20-28); sel 7 lalu hanya menggabung bagian itu
FRD = OUTDIR + '/frames'; FR = '/content/frames'; os.makedirs(FRD, exist_ok=True); os.makedirs(FR, exist_ok=True)
subprocess.run(f'find "{FRD}" "{FR}" -name "f*.png" -size -2k -delete 2>/dev/null', shell=True)   # frames cut off by a dropped session are discarded, the rest restored from Drive
subprocess.run(f'cp -n "{FRD}"/f*.png "{FR}"/ 2>/dev/null', shell=True)
BACKUP = f'find "{FR}" -name "f*.png" -size +2k -not -newermt "3 seconds ago" -exec cp -n {{}} "{FRD}"/ \\\\; 2>/dev/null'   # skips a file that is still being written
existing = len(glob.glob(f'{FR}/f*.png')); total = F1 - F0; print(f'Target {total} frame ({existing} sudah ada) | {ENGINE.upper()} | SPP {SPP} | {WORKERS} proses')
t0 = time.time(); procs, logs = [], []
try:
    for k in range(WORKERS):
        lf = open(f'{BL}/render{k}.log', 'w'); logs.append(lf)
        procs.append((k, subprocess.Popen(['/content/bpyenv/bin/python', 'blender/bl_render.py', BL, FR, str(F0), str(F1), '--spp', str(SPP), '--scale', str(SCALE), '--engine', ENGINE, '--gpu', '--wait', '--chunk', str(CH), '--stride', str(WORKERS), '--offset', str(k), '--total', str(NF)], cwd=P, stdout=lf, stderr=subprocess.STDOUT))); time.sleep(1.5)
    while any(p.poll() is None for _, p in procs):
        time.sleep(60); subprocess.run(BACKUP, shell=True); export_check()   # a 60 s interval keeps Drive I/O low
        n = len(glob.glob(f'{FR}/f*.png')); new = max(1, n - existing); el = time.time() - t0
        print(f'{n}/{NF} frame | {el / new:.2f} dtk/frame | berjalan {el / 60:.1f} mnt | sisa ±{max(0, F1 - F0 - (n - existing)) * el / new / 60:.1f} mnt | ekspor {chunks_done()}/{NCH}', flush=True)
finally:
    for lf in logs: lf.close()
subprocess.run(BACKUP.replace(' -not -newermt "3 seconds ago"', ''), shell=True)
for k, p in procs:
    if p.returncode: print(open(f'{BL}/render{k}.log').read()[-2500:]); raise SystemExit(f'render gagal pada proses {k} (salin output ke Claude)')
for k, p, lf in EXP: p.wait(); lf.close()
subprocess.run(f'mkdir -p "{CACHE}" && ' + ('rsync -a --exclude="*.log" "' + BL + '/" "' + CACHE + '/"' if shutil.which('rsync') else f'cp -ru {BL}/. "{CACHE}"/'), shell=True)   # keep the export on Drive for the next session
print('selesai', len(glob.glob(FR + '/f*.png')), 'frame dalam', round((time.time() - t0) / 60, 1), 'menit')"""),
         code("""# 7) frame + teks (overlay dari mesin) + suara -> mp4
subprocess.run(['node', 'sfx.mjs', '/content/sfx.wav'], cwd=P, check=True)
OUT = f'{OUTDIR}/wrong-line_{VER}_cycles.mp4'
fc = f"[1:v]scale={round(720 * SCALE)}:{round(1280 * SCALE)}[cap];[0:v][cap]" + "overlay=0:0:format=auto,format=yuv420p[v];[2:a]acompressor=threshold=0.03:ratio=6:attack=4:release=200,aresample=48000,asplit=2[vo][vs];[3:a]volume=0.35[s0];[s0][vs]sidechaincompress=threshold=0.012:ratio=8:attack=10:release=450[sd];[vo][sd]amix=inputs=2:duration=first:normalize=0,acompressor=threshold=0.06:ratio=3:attack=20:release=400,loudnorm=I=-14:TP=-2.5:LRA=2.8[a]"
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
