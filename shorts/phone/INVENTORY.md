# Inventory aset karakter (shorts/phone)

Dipakai dengan menambah field pada sebuah look di `LOOKS` (main.js). Semua digambar 2D di `character.js`, ikut menoleh dan membuka mulut.
Contoh: `{ body:'#c4402a', garment:'shirt', hair:'short', hairColor:'#5a3220', pattern:'plaid', patternColor:'#1c1a1a', beardStyle:'full', beard:'#7a4a28', mustache:'handlebar', hat:'beret', hatColor:'#c4261e' }`

## Kumis — `mustache` (+ `mustacheColor`)
handlebar (ujung melingkar), walrus (tebal, turun), pencil (tipis), chevron, toothbrush, fumanchu (dua juntai panjang), english (ujung melengkung naik)

## Jenggot — `beardStyle` (+ `beard` = warna)
full, santa (panjang), goatee, chinstrap, stubble (bintik), mutton (cambang), soul (soul patch). Mulut tetap terlihat; bisa digabung dengan kumis.

## Pola baju — `pattern` (+ `patternColor`, `pattern2`)
plaid, stripes, camo, check, dots. Topi rajut bisa berpola dengan `hatPattern: 'plaid'` + `hatColor2`.

## Perlengkapan badan
`apron` (warna), `suspenders` (warna), `belt` (warna), `badge: 1` (bintang), `bandana` (warna, berbintik putih). Yang sudah ada sebelumnya: scarf, tie, bow, collar, epaulettes, medals.

## Kepala / wajah
`goggles` (warna tali), `headset` (warna cup), `eyepatch: 1 | -1` (sisi), `monocle: 1`. Yang sudah ada: glasses, earring, freckles, blush, lashes, hband, hbow.

## Topi — `hat` (+ `hatColor`)
Baru: beret (berlencana emas), helmet (baja berbintik, tali dagu). Lama: officer, peak, top, knit, straw, bowler, cap.

## Properti tangan
`hold: [null, 'ghost']` = hologram ponsel imajiner (garis putus-putus berpendar). Lama: mobile, phone, cup, manual, paper, radio, lantern, wand.

## Cast saat ini (v0.4.1, dibuat wajar untuk konteks jalan kota)
man, stranger (jenggot tipis + kacamata), neighbor (kumis walrus), classmate, waver, mother, e1 (kemeja kotak + jenggot tipis), e3, e4 (celemek + jenggot tipis), e5 (kemeja kotak + jenggot penuh), e6 (jas + dasi), e7 (topi cap), e8 (kaus garis). Aset yang aneh (monocle, penutup mata, helm, headset, jenggot santa) tetap ada di inventory tapi tidak dipakai di cast.
