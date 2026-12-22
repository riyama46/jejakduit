---
change: v1.2.0-pdf-import
app: JejakDuit
tier: standard
bump: minor
base_version: 1.0.1
status: in-progress
date: 2026-12-22
---
# Change v1.2.0 — Impor PDF dan email lama

## Why
Pal mau mengirim PDF (mutasi atau laporan belanja) dan menyusulkan November–Desember yang belum tercatat. Bot menolak PDF, dan job email hanya membaca 7 hari terakhir.

## Scope
- In: PDF mutasi/e-statement, daftar belanja, invoice, bukti transfer; `/email [tanggal]`; pencocokan satu-lawan-satu untuk dokumen berisi banyak baris.
- Out (non-goals): membuka PDF berpassword; membaca lampiran PDF dari email; rincian per barang; bank selain BCA, BNI, Jago.

## Decisions
- DEC-012 — PDF ditampilkan ringkasannya dulu, dicatat setelah [Catat]. · Alasan: sebulan bisa puluhan baris, dan Undo hanya per baris. · Pemeriksaan: jumlah baris dibandingkan dengan total mutasi, atau saldo awal/akhir, yang tercetak. · Ditolak: langsung dicatat seperti screenshot.
- DEC-013 — Satu panggilan AI untuk gambaran dokumen, lalu satu per halaman lewat Responses API, 5 sekaligus. · Alasan: satu request Apps Script putus di sekitar 60 detik, dan daftar sebulan tidak selesai dalam satu jawaban. · `store: false`. · Ditolak: mengubah PDF jadi Google Doc (butuh izin Drive, kolom tabel berantakan).
- DEC-014 — PDF berpassword ditolak dengan petunjuk membuat salinan tanpa kunci. · Ditolak: meminta password di chat.
- DEC-015 — Satu catatan hanya boleh cocok dengan satu baris dokumen. Baris bernominal dan hari yang sama dipasangkan satu-satu; dua baris mutasi beda hari bukan transaksi yang sama. · Berlaku juga untuk screenshot mutasi. · Sebelumnya: dua kopi Rp18.000 di hari yang sama bisa hilang satu.
- DEC-016 — Email lama ditarik atas permintaan, tanpa AI. · Ditolak: memperlebar job 15 menit (membaca ulang email lama terus).

## Delta: PRD
### ADDED
- Impor PDF dan email lama masuk scope.
### MODIFIED
- None
### REMOVED
- None

## Delta: APP_FLOW
### ADDED
- **Flow: PdfEntry.** Trigger: dokumen PDF.
  1. > 8 MB, berpassword, atau > 15 halaman → ditolak dengan alasannya.
  2. "Lagi aku baca PDF-nya", lalu AI menentukan jenis: `statement`, `purchase_list`, `receipt`, `transfer_proof`, `other`.
  3. `receipt` → alur struk PhotoEntry (total saja; PDF yang sama tidak dicatat dua kali).
  4. Rekening tidak jelas → pdf_account. Daftar belanja selalu ditanya dibayar pakai apa, kecuali ada di caption. GoPay/ShopeePay → tidak dicatat (DEC-007).
  5. Tahun diambil dari periode PDF. Tanggal asli di keterangan BCA ("TGL: 14/11") dipakai kalau ada. Baris di luar periode → nggak kebaca.
  6. pdf_import: ringkasan + [Catat] [Batal]. Halaman gagal atau total selisih disebut di sini.
  7. [Catat] → Classify + Dedup seperti mutasi. Maksimal 5 pertanyaan langsung dikirim, sisanya di /review.
- **/email [tanggal].** Email BCA/BNI dari tanggal itu sampai 7 hari lalu, maksimal 60 per perintah dan 120 hari ke belakang.
### MODIFIED
- Mutasi: `last_verified_<akun>` hanya maju. Previously: selalu ditimpa. Why: menyusulkan bulan lama membuat rekap meminta mutasi yang sudah ada.
- Dedup untuk dokumen: DEC-015. Previously: tiap baris dicocokkan sendiri-sendiri.
### REMOVED
- None

## Delta: DESIGN_SPEC
### ADDED
- pdf_import: "Mutasi BCA 1–30 Nov: 84 baris.\nKeluar Rp…, masuk Rp….\n40 baru, 41 sudah tercatat, 3 perlu kamu cek.\nJumlahnya cocok dengan total di PDF ✓" [Catat] [Batal]
- pdf_account: "PDF ini dari rekening mana?" / "Belanja di PDF ini dibayar pakai apa?"
- Label sumber: `pdf`.
### MODIFIED
- Pesan "Aku cuma bisa baca…" dan /help menyebut PDF dan /email.

## Delta: TECH_SPEC
### ADDED
- `Core/PdfDoc.js`, `Flows/PdfEntry.js`, `OpenAI.parsePdfHead/parsePdfPages`, `Gmail.fetchSince`, `Dedup.matchLines`, `Ledger.matchAll`, `Store.updateTransactions`.
- `source=pdf` untuk daftar belanja dan bukti transfer; mutasi PDF tetap `statement`. Pending `kind`: `pdf_account`, `pdf_import`.
### MODIFIED
- `Mutasi.processDoc` dipisah jadi `plan` (tanpa menulis) dan pelaksanaannya.

## Impact checklist
- [x] Surfaces: chat (2 kartu tanya, 1 perintah)
- [x] Data: kolom tidak berubah
- [x] Breaking? Tidak. Tanpa izin Google baru.

## Catatan
- Terpasang di Sheet Dev sejak 2026-12-22. `/email 30 nov` sudah jalan dengan email asli: 39 email masuk, tidak ada yang dobel.
- PDF belum diuji dengan file asli. Pola "TGL: 14/11" dan "1411/FTFVA" berasal dari format e-statement BCA yang umum, belum dari file Pal.

## Acceptance checks
- Given PDF mutasi, when dikirim, then tidak ada baris baru sebelum [Catat].
- Given PDF yang sama dikirim dua kali, then baris tetap satu set.
- Given dua baris Rp18.000 di hari yang sama dan satu sudah tercatat, then satu digabung dan satu baru.
- Given jumlah baris tidak sama dengan total di PDF, then selisihnya disebut sebelum dicatat.
- Given PDF berpassword, then ditolak tanpa memanggil AI.
- Given /email 1 des dijalankan dua kali, then tidak ada baris dobel.
