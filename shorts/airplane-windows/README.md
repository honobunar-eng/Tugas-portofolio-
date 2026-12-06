# Why Airplane Windows Are Round

Short vertikal 60 detik (720×1280, 30 fps) yang dibuat dengan three.js, bergaya animasi penjelas: karakter stick figure dengan kepala bulat bergaris tebal, set 3D berwarna cerah, kamera yang selalu bergerak, dissolve 6 frame antar-shot, dan caption satu kata.

## Render

Yang dibutuhkan: Node.js 18+ dan ffmpeg di PATH.

```bash
npm install
npx playwright install chromium
npm run render          # -> out/short.mp4 (720x1280)
npm run render:1080     # -> out/short_1.5x.mp4 (1080x1920)
```

Opsi lain: `node render.mjs --from 10 --to 15` merender sebagian saja, dan `--png` menyimpan setiap frame ke `out/frames/`.

Selain video, render juga menulis:
- `out/narration.txt`: naskah per shot beserta waktu mulainya, untuk rekaman voice-over.
- `out/captions.srt`: waktu tiap kata caption.

## Preview

```bash
npm run preview
```

Halaman ini memutar video secara real-time, lengkap dengan tombol play/pause dan slider.

## Mencocokkan dengan voice-over

Semua shot ada di array `SHOTS` di `main.js`. Durasi tiap shot dihitung dari jumlah kata dengan kecepatan `WPS = 2.9` kata per detik. Kalau voice-over kamu sudah jadi, ada dua cara menyesuaikannya:
- Ubah `WPS` supaya mengikuti kecepatan bicaramu, atau
- isi `dur: <detik>` di shot tertentu supaya panjang shot itu tepat sama dengan kalimatnya.

Waktu caption otomatis mengikuti perubahan itu.

## Struktur

- `index.html`: halaman yang memuat scene.
- `main.js`: seluruh isi video, yaitu karakter, empat set (langit, kabin, panel jendela, tangki air), 15 shot, dan caption.
- `render.mjs`: membuka halaman di Chromium headless, merender frame demi frame, lalu menyalurkannya ke ffmpeg.
