---
change: v1.3.0-need-want
app: JejakDuit
tier: standard
bump: minor
base_version: 1.0.1
status: in-progress
date: 2026-12-22
---
# Change v1.3.0 — Label need dan want otomatis

## Why
Food, Barber dan Sport tidak punya label bawaan, jadi catatan baru di kategori itu kosong. Pal mau label terisi sendiri dan bisa dipakai lewat chat biasa.

## Scope
- In: label otomatis untuk catatan baru dari semua sumber; mengubah label lewat chat; bertanya total need/want; label terlihat di kartu.
- Out (non-goals): mengisi atau mengubah label catatan lama; need/want di rekap mingguan dan laporan bulanan; tombol khusus label.

## Decisions
- DEC-017 — Aturan yang disetujui Pal 2026-12-22: makan utama dan belanja dapur need, kopi dan jajan want, Barber need, Sport want, Other tetap kosong. Kategori lain tetap memakai `default_nature` di tab Categories.
- DEC-018 — Food dibagi dari kata-katanya, tanpa AI. Kata makan utama/dapur menang atas kata kopi/jajan ("makan siang sama kopi" = need). Tidak ada kata yang dikenal: tebakan AI kalau pesannya memang dibaca AI, lalu `default_nature`, lalu need. · Ditolak: memecah kategori Food (mengubah laporan dan catatan lama); selalu bertanya ke AI (jalur cepat, email dan mutasi tidak memakai AI).
- DEC-019 — Bawaan Barber/Sport ada di kode (`Core/Nature.js`), dan `default_nature` yang terisi di Sheet menang. · Alasan: tidak perlu menulis ke Sheet produksi sebelum cutover.
- DEC-020 — Label dari Pal ("kopi 18rb need") menang atas aturan. Mengubah label satu catatan tidak mengubah aturan untuk catatan berikutnya.
- DEC-021 — Kategori, jenis atau keterangan diganti: label otomatis dihitung ulang, label yang berbeda dari hasil otomatis dianggap pilihan Pal dan dipertahankan. · Sebelumnya: hanya diisi kalau kosong, sehingga kopi (want) yang dipindah ke Medicine tetap want.
- DEC-022 — Pertanyaan dan koreksi dicocokkan lagi dengan kata-kata Pal: label yang tidak disebut dibuang, dan pertanyaan yang sudah lengkap tidak mewarisi kategori dari pertanyaan sebelumnya. · Alasan: ditemukan di bot asli, aturan di prompt saja tidak cukup.

## Delta: PRD
### ADDED
- Label need/want otomatis dan bisa ditanya.
### MODIFIED
- None
### REMOVED
- None

## Delta: APP_FLOW
### ADDED
- Koreksi: "yang tadi want aja" mengubah label. [Balikin seperti semula] berlaku juga. Pemasukan dan transfer tidak punya label, bot bilang begitu.
- Tanya: "bulan ini want habis berapa?" menyaring label. Pengeluaran tanpa label di periode itu disebut terpisah, tidak ikut dijumlahkan.
### MODIFIED
- CategoryLearn langkah 2: DEC-021. Previously: `default_nature` kalau nature kosong.
- Tagihan rutin tanpa `nature` di tab Recurring mengikuti kategorinya. Previously: kosong.
### REMOVED
- None

## Delta: DESIGN_SPEC
### ADDED
- Baris transaksi: label setelah kategori, "− Rp18.000 Kopi · BCA · Food · want". Tanpa label: tidak ada tambahan.
- "Pengeluaran want bulan ini (1–11 Des): Rp…" dan "Belum ada label: Rp… dari n transaksi, nggak ikut dihitung."
### MODIFIED
- /help menyebut label.

## Delta: TECH_SPEC
### ADDED
- `Core/Nature.js` (murni). Schema AI: `nature` di items, edits dan queries.

## Impact checklist
- [x] Surfaces: chat
- [x] Data: kolom tidak berubah, catatan lama tidak disentuh
- [x] Breaking? Tidak. Tanpa izin dan jadwal baru, cukup tempel kode.

## Acceptance checks
- Given "makan siang 25rb", then Food need. Given "kopi 18rb", then Food want.
- Given email atau mutasi KOPI KENANGAN, then want; ALFAMART, then need.
- Given potong rambut, then need; given gym, then want; given kurir, then kosong.
- Given "yang tadi want aja", then hanya label baris itu berubah dan bisa dibalikin.
- Given "bulan ini want habis berapa?", then jumlahnya hanya baris want, dan yang tanpa label disebut terpisah.

## Catatan
- Terpasang di Sheet Dev sejak 2026-12-22, label dan total need/want sudah dites di Telegram.
- Di luar scope kode: atas permintaan Pal, label catatan lama di Sheet Dev disamakan dengan DEC-017 pada 2026-12-22. Label sebelumnya ada di tab "Label lama 22 Des", jangan dihapus karena itu cara mengembalikannya. Sheet produksi belum disentuh.
