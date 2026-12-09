# Why Airplane Windows Are Round

Short vertikal 60 detik (720×1280, 30 fps) yang dibuat dengan three.js, bergaya animasi penjelas: karakter stick figure dengan kepala bulat bergaris tebal, set 3D berwarna cerah, kamera yang selalu bergerak, dissolve 6 frame antar-shot, dan caption satu kata.

## Render di Chrome (tombol Export)

```bash
npm install
npm run preview
```

Halaman preview terbuka di browser. Klik **Export MP4**. Setiap frame dirender lalu di-encode langsung di browser (WebCodecs, H.264), dan hasilnya terunduh sebagai `airplane-windows_v<versi>.mp4`. Progresnya tampil di samping slider. Biarkan tab tetap terbuka dan aktif sampai selesai.

Di HP lewat Termux: jalankan `npm install` lalu `npx http-server -c-1 -p 8080`. Setelah itu buka `http://localhost:8080` di Chrome HP dan klik **Export MP4**. Termux hanya menyajikan file, sedangkan Chrome yang merender dan meng-encode.

Untuk 1080×1920, klik link **1080p** dulu, lalu klik Export. Fitur ini butuh Chrome atau Edge.

## Render lewat terminal (opsional)

Yang dibutuhkan: Node.js 18+ dan ffmpeg di PATH.

```bash
npm install
npx playwright install chromium
npm run render          # -> out/airplane-windows_v<versi>.mp4 (720x1280)
npm run render:1080     # -> out/airplane-windows_v<versi>_1.5x.mp4 (1080x1920)
```

Opsi lain: `node render.mjs --from 10 --to 15` merender sebagian saja, dan `--png` menyimpan setiap frame ke `out/frames/`.

Selain video, render juga menulis:
- `out/narration.txt`: naskah per shot beserta waktu mulainya, untuk rekaman voice-over.
- `out/captions.srt`: waktu tiap kata caption.

Nomor versi diambil dari `version` di `package.json`.

## Preview

`npm run preview` memutar video secara real-time, lengkap dengan tombol play/pause, slider, dan Export.

## Mencocokkan dengan voice-over

Semua shot ada di array `SHOTS` di `main.js`. Durasi tiap shot dihitung dari jumlah kata dengan kecepatan `WPS = 2.9` kata per detik. Kalau voice-over kamu sudah jadi, ada dua cara menyesuaikannya:
- Ubah `WPS` supaya mengikuti kecepatan bicaramu, atau
- isi `dur: <detik>` di shot tertentu supaya panjang shot itu tepat sama dengan kalimatnya.

Waktu caption otomatis mengikuti perubahan itu.

## Struktur

- `index.html`: halaman yang memuat scene.
- `main.js`: seluruh isi video, yaitu karakter, empat set (langit, kabin, panel jendela, tangki air), 15 shot, dan caption.
- `render.mjs`: membuka halaman di Chromium headless, merender frame demi frame, lalu menyalurkannya ke ffmpeg.
