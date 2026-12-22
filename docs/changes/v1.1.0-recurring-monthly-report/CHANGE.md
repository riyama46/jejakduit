---
change: v1.1.0-recurring-monthly-report
app: JejakDuit
tier: standard
bump: minor
base_version: 1.0.1
status: in-progress
date: 2026-12-22
---
# Change v1.1.0 — Tagihan rutin dan laporan bulanan

## Why
PRD Phase 2. Setelah n8n dipindah ke salinan Sheet, tidak ada lagi yang mencatat KPR tepat waktu; cicilan baru muncul saat Pal mengirim mutasi. Pal juga belum punya gambaran per bulan tanpa bertanya.

## Scope
- In: tagihan dari tab Recurring tercatat sendiri; satu tagihan tetap satu baris walau bank juga melaporkannya; `/bills`; laporan bulanan otomatis dan `/report`.
- Out (non-goals): menambah atau mengubah tagihan lewat chat (tetap di tab Recurring); BCA e-Statement (Pal belum terdaftar untuk Tahapan); budget dan grafik (Phase 3).

## Decisions
- DEC-009 — Tagihan ditulis pada tanggal jatuh tempo, lalu dicocokkan dengan bank belakangan. · Ditolak: menunggu bukti bank (KPR baru terlihat saat mutasi dikirim). · Akibat: baris `recurring` berstatus belum verified sampai ada email/mutasi.
- DEC-010 — Pencocokan baris `recurring` yang belum verified lebih longgar dari Dedup biasa: ±5 hari. Nominal sama dan kategori cocok → digabung, tanggal ikut bank. Nominal sama tapi kategori lain, atau nominal mirip → ditanya. · Alasan: autodebit bergeser di akhir pekan/libur dan cicilan KPR bisa berubah; salah hitung sekali saja jutaan rupiah. · Ditolak: melonggarkan toleransi untuk semua baris (belanja biasa jadi salah gabung).
- DEC-011 — Tagihan yang telat lebih dari 7 hari (bot sempat mati) ditanya dulu, tidak ditulis diam-diam; maksimal 3 jatuh tempo terakhir per tagihan.

## Delta: PRD
### ADDED
- Tagihan rutin dari tab Recurring dan laporan bulanan masuk scope yang berjalan.
### MODIFIED
- Phase 2: tinggal parse BCA e-Statement. Previously: transaksi rutin, laporan bulanan, e-Statement. Why: dua yang pertama dibangun di sini.
### REMOVED
- Catatan "sampai Phase 2 jalan, KPR ketangkap lewat mutasi". Why: tidak berlaku lagi.

## Delta: APP_FLOW
### ADDED
- **Flow: Tagihan rutin (RecurringBills).** Trigger: harian 07:00 WIB.
  1. Tiap baris Recurring yang `active`: hitung jatuh tempo setelah `last_run` sampai hari ini (`start_date`, `end_date`, `cycle` × `interval`, `day`; tanggal 31 jatuh di hari terakhir bulan pendek).
  2. Sudah ada baris dengan `recurring_id` itu di sekitar jatuh tempo (termasuk yang di-Undo) → tidak ditulis lagi.
  3. Transaksi yang sama sudah ada (akun, arah, nominal, dan kategori sama, ±5 hari) → baris itu ditandai `recurring_id`, tidak ada baris baru, tidak ada pesan.
  4. Ada transaksi yang mirip (nominal mirip, atau nominal sama tanpa kategori) → QuestionCard `bill_match`.
  5. `mode=auto` → tulis baris `source=recurring`, kirim ConfirmCard. `mode` lain atau telat > 7 hari → QuestionCard `recurring_due`.
  6. Simpan `last_run`. `last_run` kosong → jatuh tempo lebih dari 7 hari lalu diabaikan.
  - Baris tidak lengkap (nominal, akun, cycle) → satu AlertMessage per masalah dan tanda di /bills.
- **Bank datang belakangan:** Dedup mencocokkan baris `recurring` yang belum verified sesuai DEC-010.
- **bill_match:** [Ya, sama] → satu baris dengan nominal bank, `Recurring.amount` ikut diperbarui. [Bukan] → jadi baris sendiri.
- **recurring_due:** [Sudah, catat] → langkah 2–5 dijalankan lagi lalu tulis. [Lewati] → tidak dicatat.
- **Flow: Laporan bulanan (MonthlyReport).** Trigger: tanggal 1, 08:00 WIB, untuk bulan sebelumnya. Bulan tanpa transaksi → tidak kirim.
- **/report [bulan]** → laporan bulan lalu, atau bulan yang disebut. Bulan berjalan dibandingkan dengan tanggal yang sama bulan sebelumnya. **/bills** → daftar tagihan rutin dan jatuh tempo berikutnya.
- Kata biasa: "laporan", "laporan bulan lalu", "laporan bulan ini", "tagihan", "tagihan rutin".
### MODIFIED
- Surface CommandReply: tambah /report dan /bills. Previously: /balance, /summary, /last, /review, /help, /start. Why: fitur baru.

## Delta: DESIGN_SPEC
### ADDED
- Kartu tagihan: heading "Tagihan rutin hari ini", lalu ConfirmCard biasa. Label sumber: `rutin`.
- bill_match: "Rp5.100.000 keluar dari BCA 7 Jan. Ini tagihan KPR Contoh yang biasanya Rp5.000.000?" [Ya, sama] [Bukan]
- recurring_due: "KPR Contoh Rp5.000.000 jatuh tempo hari ini. Sudah dibayar?" [Sudah, catat] [Lewati]
- MonthlyReport: total, selisih dengan bulan sebelumnya, 5 kategori terbesar, yang paling naik/turun, porsi tagihan rutin, 3 pengeluaran terbesar di luar tagihan rutin, tagihan bulan berjalan.
- Menu BotFather: `report - laporan bulanan`, `bills - tagihan rutin`.

## Delta: TECH_SPEC
### ADDED
- `Core/Recurring.js` (jadwal dan keputusan, murni), `Flows/RecurringBills.js`, `Flows/MonthlyReport.js`.
- Trigger `recurringBills` harian 07:00 dan `monthlyReport` tanggal 1 08:00.
- Pending `kind`: `bill_match`, `recurring_due`. State: `alert_bill_<id>`.
- Tab Recurring (existing): `id, name, type, amount, account, to_account, category_id, nature, cycle (daily|weekly|monthly|yearly), interval, day, start_date, end_date, mode (auto|ask), last_run, active`. Bot hanya menulis `last_run` dan `amount` (setelah [Ya, sama]). `batch_id` baris = `<id>-<jatuh tempo>`.
### MODIFIED
- Dedup: aturan tambahan DEC-010, dan `txn_date` baris recurring ikut tanggal bank saat digabung. Previously: tanggal sama, ±1 hari untuk mutasi. Why: autodebit bergeser.

## Impact checklist
- [x] Surfaces: chat (2 kartu tanya, 2 perintah, 1 laporan), tab Recurring
- [x] Data: kolom tidak berubah
- [x] Breaking? Tidak. Setelah tempel kode, klik **Hubungkan** sekali supaya jadwal baru terpasang.

## Catatan
- Dibangun dengan mode autopilot Pal, lalu Pal menyetujui merge PR #6 pada 2026-12-22. Kode ada di main.
- Status tetap `in-progress`: sudah terpasang di Sheet Dev sejak 2026-12-22, tapi tagihan otomatis dan laporan bulanan belum terlihat jalan di jadwalnya sendiri. Delta baru digabung ke `docs/specs/` dan folder ini diarsipkan setelah Pal memastikan bot jalan (rilis).

## Already implemented
Sudah ada di main (PR #1–#5) tapi belum ada di `docs/specs/`. Ikut digabung waktu rilis; rinciannya di `docs/decisions/DECISIONS.md`.
- APP_FLOW: ngobrol bebas untuk koreksi, hapus, dan tanya (UX-9); tanggal per item (UX-1); [Ubah #n] di daftar (UX-2); [Bukan, catat baru] di kartu gabungan (UX-3); `/cash` tanpa angka (UX-5); belajar kategori dari ketikan dan suara (UX-6); ketikan yang dibayar e-wallet ditanya dulu (UX-7); kata biasa sebagai perintah (UX-8).
- TECH_SPEC: `Flows/Assistant.js`, `Core/Ask.js`, `SetupDialog.js` dan pemasangan lewat dialog (B-015); email ditandai per pesan (B-004); sel teks di Sheet (B-017).

## Acceptance checks
- Given KPR jatuh tempo tanggal 5, when job jalan dua kali, then tepat satu baris.
- Given baris KPR tanggal 5, when mutasi menunjukkan nominal sama tanggal 7, then tetap satu baris, verified, tanggal 7; mutasi yang sama dikirim lagi tetap satu baris.
- Given cicilan berubah, when bank melaporkan nominal lain, then ditanya, dan [Ya, sama] membuat satu baris dengan nominal bank.
- Given KPR sudah masuk dari mutasi/ketikan, when job jalan, then tidak ada baris baru.
- Given baris tagihan di-Undo, when job jalan lagi, then tidak ditulis ulang.
- Given tanggal 1, then laporan bulan lalu terkirim dengan angka yang sama seperti /summary.
