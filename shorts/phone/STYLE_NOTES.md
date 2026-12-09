# Catatan gaya Rick's Clips — hasil belajar dari referensi (jangan dilupakan)

Sumber: 6 Short Rick's Clips (cashiers, japan, mine salting, astronauts, instinct, tree WWI) + 2 referensi baru (tank ke parit, loop kereta di gunung).
PENTING: 2 referensi baru punya watermark "SEGMENT ZERO", jadi itu kanal LAIN dengan gaya mirip, bukan Rick's Clips. `ricks-clips-check` mengukur terhadap rentang Rick's Clips. Kalau alat ukur dan permintaan pengguna berbeda (kamera selalu bergerak, tanpa fade), permintaan pengguna menang; target kamera dan sambungan diambil dari `shots.csv` kedua referensi itu sendiri, bukan dari rentang Rick's Clips. Jangan menyalin watermark.
Dibaca dari frame 2 fps, frame penuh, dan pengukuran. Dipakai sebagai daftar periksa tiap render.

## 1. Kamera: bergeser, bukan ganti shot
- Hampir tidak pernah diam. Kamera terbang/mengorbit/menyelam (drone) sepanjang 2–4 detik per "adegan", lalu ikut karakter.
- Sambungan antar adegan bukan fade polos. Menurut pengukuran Rick's Clips, 113 dari 154 sambungannya memang dissolve sekitar 6 frame; yang dibuat tampil seperti "whip" adalah gerak kamera ngebut + blur arah, dengan cross-mix 6 frame tersembunyi di dalamnya. Yang dipakai: (a) kamera ngebut dan blur arah (whip) lalu mendarat di tempat baru, (b) kamera lewat di belakang benda besar (pohon, terowongan, badan kereta) lalu muncul di sisi lain, (c) zoom masuk ke benda bulat lalu keluar di adegan lain.
- Pembuka: langsung ada gerak kamera di frame 0 dan kata pertama di 0,00 s. Tidak ada judul/kartu.
- Pola: shot lebar dari atas (peta, konteks) -> turun/mendekat ke karakter -> detail close-up -> naik lagi. Penonton selalu diberi tahu "di mana" dan "seberapa besar".
- Motion blur sebenarnya dipakai di gerak cepat; tilt-shift (blur atas/bawah) di shot udara supaya dunia terlihat seperti diorama.

## 2. Skala, peta, konteks
- Karakter kecil di dunia besar. Barisan tank sampai horison, rel kereta melingkar di gunung. Karakter duduk di atas tank, bergantung di tali, memanjat tangga: skala jadi lelucon sekaligus informasi.
- "Peta" = terutama setting/lingkungan yang bisa dijelajahi kamera supaya penonton paham tempatnya. Elemen peta di dalam dunia hanya bonus:
- Peta/diagram ditaruh DI dalam dunia: jalur hologram oranye-biru berpendar (kereta melingkar), grafik kemiringan melayang ("4.5%"), panah dan marka. Bukan kartu datar.
- Satu lokasi = satu diorama utuh yang bisa dikelilingi kamera: tebing, rel, rumah kecil, hutan, parit, ladang anggur, desa di bukit.

## 3. Lingkungan: detail dan menyatu
- Poly rendah tapi PADAT: setiap permukaan punya tekstur sendiri dan ada ribuan benda kecil (batu, rumput, paku, lampu, kawat duri, tangga, kotak amunisi, jerami, es di tepi atap).
- Detail kecil di tepi: es menggantung, uap, abu, serpihan tanah terlempar, rumput beralfa, bayangan daun.
- Karakter datar (kartu 2D beroutline) berdiri di benda 3D: punya bayangan jatuh di benda itu, kena cahaya warna yang sama (rim hangat/biru), dan kadang tertutup benda depan (tali, ranting).
- Set dibuat dari kamera: tidak ada yang dibangun di luar frame; isi sisi depan, tengah, belakang (3 lapis kedalaman).

## 4. Material (tiap benda punya sifat sendiri)
- Logam (tank, lokomotif, kuningan): memantulkan langit/lampu, ada goresan, paku keling, karat, sorot tajam; metalness tinggi, roughness rendah.
- Kain/jaring kamuflase/karung pasir: matte, tanpa sorot, ada serat/lipatan.
- Tanah/pasir: matte, retak, jejak ban; batu: kekasaran sedang; kayu: serat dan sorot lembut.
- Salju: kebiruan di bayangan, putih hangat di kena sinar, bling kecil; es: sorot kaca.
- Kaca/lampu: halo lembut yang tidak berkedip (kecuali sebagai kejadian cerita).
- Cat mobil/tank: sedikit clearcoat; ban karet gelap matte.
- Aturan kerja: tiap prop wajib punya metalness/roughness yang sesuai bahannya (bukan satu material untuk semua).

## 5. Cahaya
- Dua keluarga: (a) jam emas: matahari rendah, bayangan panjang, oranye di kena sinar dan biru/ungu di bayangan, debu berkilau di udara; (b) biru malam/dingin dengan lampu kuning hangat sebagai titik fokus.
- Kontras hangat-dingin dalam SATU frame. Sorotan lebih hangat dari bayangan (P073).
- Lampu: halo/bloom besar, 3-4 kali radius inti. Sinar matahari: lens flare dan sinar (god rays) kadang.
- Vignette lembut, kontras tidak kasar, hitam tidak pekat (lifted blacks).

## 6. Karakter
- Kostum kaya detail gambar: jaket zaitun berkantong dan sabuk, baret berlencana, headset, neckerchief biru, sepatu bot berlidi; mackinaw kotak-kotak dengan kancing dan suspender, topi rajut kotak ber-pompom, sarung tangan; masinis: topi goggle, bandana merah, rambut putih keriting dan kumis.
- Garment punya pola (kotak, garis, kamuflase), kancing, saku, kerah, ikat pinggang. Sepatu punya sol dan tali.
- Selalu bergerak: tidak ada karakter yang diam. Napas, bahu, kepala miring, jari, tali ditarik, melambai; badan memantul saat jalan; kepala ikut bergoyang; ekspresi berganti (mata lebar, alis naik, tetes keringat).
- Grup: 4-5 karakter bertumpuk, tiap orang beda topi/rambut/ekspresi, semua bergerak sedikit berbeda waktu.
- Aksi besar sejak awal: jatuh dari kabin, bergantung di tali, melompat ke tank, menarik rantai.

## 7. Efek yang membuat penonton berhenti
- Debu/abu/serpihan terlempar, asap dan uap volumetrik, percikan, ledakan kecil, cincin kejut, kilap bintang, tetes keringat, retakan garis tipis di benda keras.
- Jalur hologram berpendar, grafik melayang, panah neon (di video pohon: panah marquee berlampu "HIT THIS TREE").
- Gerak kamera cepat dengan blur, lalu pendaratan mulus; cahaya yang tiba-tiba menyala (lampu, terowongan) sebagai kejadian cerita.
- Setiap 2-3 detik ada satu "kejutan" visual baru (benda besar muncul, kamera terbang, skala berubah).

## 8. Daftar periksa tiap render (wajib)
1. Kamera: apakah ada gerak di frame 0? ada sambungan whip/lewat-benda? tidak ada fade polos?
2. Skala/peta: ada shot lebar yang memberi konteks + ada elemen peta di dalam dunia?
3. Detail: tiap sisi frame punya benda kecil, 3 lapis kedalaman?
4. Material: logam memantul, kain matte, kaca bersinar — periksa di still besar.
5. Cahaya: ada kontras hangat-dingin, bayangan lembut, halo lampu?
6. Karakter: bergerak sepanjang shot (napas, bounce jalan, tangan), kostum punya detail?
7. Efek: minimal satu efek "stop-scroll" tiap 3 detik.
8. Ukur dengan `ricks-clips-check` dan catat hitungannya; lihat contact sheet semua shot sebelum kirim.

## 9. Angka dari dua referensi baru (diukur dengan ricks-clips-check, daftar shot otomatis)
| | Tank ke parit | Loop di gunung | Catatan |
|---|---|---|---|
| Durasi | 54,8 s | 63,5 s | |
| Jumlah shot | 11 | 10 | 9,5–12 shot/menit, lebih sedikit dari Rick's Clips (10,7–21,6). Shot panjang dengan kamera bergerak terus |
| Median panjang shot | 3,25 s | 5,1 s | |
| Sambungan | 7 hard cut, 3 dissolve | 1 hard cut, 8 dissolve | dissolve ±0,21 s. Gerak kamera tetap berjalan melewati sambungan |
| Kamera bergerak | 91 % waktu | 95 % waktu | hampir tidak pernah diam |
| Kecepatan kamera (median) | 24,9 % lebar/s | dalam rentang | |
| Kontras (p95-p05) | 139 Y' | 201 Y' | tank lebih datar, loop kontras keras |
| Kecerahan | 92 | 132 | |
| Saturasi (HSV S) | 0,45 | 0,34 | jangan melebihi ±0,57 |
Pelajaran: bukan potongan cepat, tapi kamera yang tak pernah berhenti di adegan 3–5 detik dan sambungan yang tersembunyi di gerak. Ritme "satu kejutan tiap 2–3 detik" datang dari isi adegan (benda besar, skala, efek), bukan dari banyaknya potongan.

## 10. Inventory aset karakter (kode: `character.js`, daftar pakai: `INVENTORY.md`)
Kumis (7), jenggot (7), pola baju (5), perlengkapan badan (5), perlengkapan kepala/wajah (4), topi baru (3), properti tangan ghost-phone. Dipakai lewat field di `LOOKS` pada `main.js`. Delapan figuran + tokoh utama memakai kombinasinya; 4 figuran baru (e5–e8) berjalan di latar tiap shot jalan.

## 11. Log evaluasi
- phone v0.3.0 (segmen 0-8 s): 21 dari 24 pemeriksaan dalam rentang. Kurang: detail halus, ritme potongan, gerak kamera (sampel 8 s).
- phone v0.4.0 (segmen 0-8 s, render CPU tanpa audio, 3 shot, build final): 17 dari 22 pemeriksaan dalam rentang (22 karena loudness tidak terukur tanpa audio). Di luar rentang tipis: gambar baru per detik 17,4 (18,7–25,5), kecepatan kamera 46,1 % lebar/s (12,0–41,4), ketajaman 290 (527–2499; v0.3.0: 689), dan dua lainnya (shot/menit, kamera bergerak 100 %). Cahaya dan warna dalam rentang. Penyebab turunnya ketajaman BELUM dibuktikan (kandidat: blur whip/tilt-shift, partikel debu, kompresi); frame mentah di T=5 s bernilai 693. Pola "shot panjang", "akhir video tenang", "still tertahan" tidak berlaku pada sampel 8 s.
- Biaya per frame CPU swiftshader: 1,65 s (v0.3.0: 1,34 s). READY 2,1 s. Belum dites di GPU T4.
- Diperiksa dengan strip frame: sambungan 3,8 s dan 6,4 s pada build 9-tap (build 20-tap belum dilihat ulang), pembuka dari frame 0, hologram ponsel. Dicek otomatis: tidak ada figuran yang muncul/hilang di tengah shot (sampel tiap 0,2 s, semua shot jalan).
- Belum dikerjakan: debu langkah, uap, percikan, cincin kejut, burung, god rays/lens flare, kamera lewat di belakang benda besar, siluet langit (gedung jauh masih balok polos).
