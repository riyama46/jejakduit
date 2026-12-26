---
doc: PRD
app: JejakDuit
tier: standard
version: 1.3.0
status: current
last_updated: 2026-12-26
last_change: changes/archive/2026-12-26-v1.3.0-need-want
---

# PRD — JejakDuit

## Problem & users

**Problem:** Nyatat pengeluaran harian itu capek kalau semuanya diketik manual (pengalaman pakai Money Manager / MoneyKeeper). Bot n8n "AI Expense Logger" yang sekarang sudah jalan ~80%, tapi rigid dan bocor di beberapa titik: polling n8n di laptop (lag 1–3 menit, laptop harus nyala), pesan nyambung ke pesan sebelumnya sampai jadi baris dobel, screenshot yang overlap bikin baris dobel, tahun kebaca salah (2023), kategori meleset (kopi di SPBU masuk transport, transfer ke rekening sendiri jadi expense), nominal kebaca 59 padahal 59.000, plus error rate-limit dan SSL.

**Who it's for:** Satu orang: Pal (owner). Personal only, bukan produk, bukan demo Upwork. Bot hanya menjawab satu Telegram chat id.

**Goal (kata-kata Pal):** keuangan harus akurat, dan nyatatnya semudah mungkin. Sebisa mungkin otomatis, hemat token dan biaya.

**Prinsip produk:**
1. **Otomatis dulu, ketik belakangan.** Semua yang punya jejak digital (email bank) masuk sendiri tanpa AI. Pal cuma ngetik yang memang nggak punya jejak (cash).
2. **Akurat lebih penting dari cepat.** Kalau ragu (nominal aneh, kemungkinan dobel, transfer yang bisa jadi patungan), bot tanya pakai tombol, bukan nebak.
3. **Satu kejadian uang = satu baris.** Email, mutasi, chat, dan foto yang menceritakan transaksi yang sama harus ketemu dan jadi satu baris.
4. **Hemat.** AI (GPT mini) cuma dipakai untuk teks bebas, foto, dan voice note. Email bank diparse pakai script biasa.

## Scope

**MVP (build now):**
- **Catat dari chat bebas**, banyak item per pesan ("parkir 5rb, kopi 18rb" = 2 baris). Satu update Telegram = satu batch, nggak pernah digabung dengan pesan lain.
- **Voice note** ditranskrip, lalu diproses seperti chat.
- **Foto struk** dan **screenshot** (myBCA, mutasi BCA/BNI/Jago, bukti transfer). Tahun default = tahun berjalan kalau tidak terlihat di gambar.
- **Baca email bank otomatis tanpa AI** (tiap 15 menit):
  - BCA "Internet Transaction Journal" (QRIS Payment, transfer, Virtual Account) dari bca@bca.co.id. Status selain "Successful" di-skip.
  - BNI wondr "Transfer berhasil!" dari wondr@bni.co.id.
  - Email masuk ke inbox utama lewat forwarding; zona waktu WIB.
- **Anti dobel (dedup)** antar semua sumber: per akun + tanggal + nominal (+ nomor referensi kalau ada). Baris mutasi yang cocok cuma ditandai verified. Nominal sama di hari yang sama dan kandidatnya lebih dari satu → bot tanya.
- **Rekap mingguan** (Minggu 20:00 WIB): total per kategori, item yang perlu dicek, minta screenshot mutasi BCA/BNI/Jago, dan tanya "uang di dompet sekarang berapa?".
- **Akun baru Jago** di tab Accounts.
- **Lubang alur yang ditutup:**
  1. Transfer ke rekening sendiri (penerima = nama Pal, termasuk versi masking bank) dicatat sebagai `transfer` dengan `to_account`, bukan expense.
  2. Struk yang dibayar pakai GoPay/ShopeePay ditandai dan ditanya, karena top up e-wallet sudah dihitung expense. Kalau memang dari e-wallet, struk tidak dicatat ulang.
  3. Cek cash mingguan; selisih dompet masuk kategori `unrecorded-cash`. Tarik tunai ATM = transfer ke Cash; kalau setelah tarik tunai nggak ada catatan cash sama sekali, bot nudge.
  4. Kategori belajar dari koreksi: sekali Pal ganti kategori sebuah merchant, aturan `merchant → kategori` disimpan dan dipakai otomatis (termasuk nama QRIS yang aneh).
  5. Alert kalau 3 hari tidak ada email BCA sama sekali (forwarding putus).
  6. Bot n8n lama tetap di Sheet lama, terpisah, supaya tidak menulis ke Sheet ini.
  7. Transfer masuk dari orang lain → tanya "ini ganti patungan?" → `income-split-refund`.
- **Tombol inline** di setiap konfirmasi: ganti kategori, ganti akun, undo.
- **Perintah:** /start, /help, /undo, /last, /balance, /summary, /cash, /review.
- **Tagihan rutin dan laporan bulanan:** baris di tab Recurring (contoh KPR) tercatat sendiri di tanggal jatuh tempo; laporan bulan lalu dikirim tiap tanggal 1. Perintah /bills dan /report.
- **Impor PDF** (mutasi/e-statement, daftar belanja, invoice, bukti transfer) dan **email bank lama** lewat `/email [tanggal]`.
- **Label need/want otomatis** untuk catatan baru, bisa diubah dan ditanya lewat chat.
- **Ngobrol bebas:** koreksi, hapus, dan tanya dengan kalimat biasa. Angka jawaban selalu dihitung dari Sheet.
- **Error log** (tab baru) + retry otomatis untuk Telegram dan OpenAI.

**Later phases (urut kasar):**
1. **Phase 2:** parse BCA e-Statement bulanan (saat ini Pal baru menerima e-Statement untuk rekening RDN, perlu daftar juga untuk Tahapan).
2. **Phase 3:** budget per kategori + peringatan; grafik ringkas di Sheet.

## User stories

- Sebagai Pal, aku ketik "parkir 5rb, kopi 18rb", jadi dua baris tercatat dengan kategori yang benar dalam beberapa detik.
- Sebagai Pal, aku kirim voice note "tadi makan bakso dua puluh ribu cash", jadi tercatat tanpa ngetik.
- Sebagai Pal, aku kirim foto struk, jadi totalnya tercatat dan item-itemnya tersimpan di kolom items.
- Sebagai Pal, aku bayar QRIS lewat myBCA dan nggak ngapa-ngapain, transaksinya tetap masuk sendiri dari email BCA.
- Sebagai Pal, aku kirim screenshot mutasi mingguan, jadi transaksi yang belum ada (uang masuk, kartu debit, ATM, BNI, Jago) ditambah dan yang sudah ada cuma ditandai verified.
- Sebagai Pal, aku transfer BCA ke rekening Jago-ku sendiri, jadi tercatat sebagai pindah akun, bukan belanja.
- Sebagai Pal, aku kirim struk yang dibayar pakai GoPay, jadi bot tanya dulu supaya top up GoPay nggak terhitung dua kali.
- Sebagai Pal, aku jawab "uang di dompet 150rb" saat rekap, jadi selisih cash yang lupa dicatat masuk `unrecorded-cash` dan saldo Cash pas lagi.
- Sebagai Pal, aku koreksi kategori sekali, jadi merchant yang sama otomatis benar seterusnya.
- Sebagai Pal, aku dapat peringatan kalau email BCA berhenti masuk 3 hari, jadi aku tahu forwarding putus sebelum datanya bolong.
- Sebagai Pal, aku terima transfer dari teman, jadi bot tanya apakah itu ganti patungan.
- Sebagai Pal, aku pencet Undo atau /undo, jadi baris terakhir di-void.
- Sebagai Pal, aku ketik /balance, /summary, /last, /review untuk lihat saldo, ringkasan, transaksi terakhir, dan item yang perlu dicek.

## Data model (rough)

Sheet "JejakDuit", salinan dari "AI Expense Logger - Ledger". Skema lama dipertahankan, cuma diperluas. Detail di TECH_SPEC.md §4.

- **Transactions** (existing): id `T0001…`, txn_date, txn_time, type (expense/income/transfer), amount, account, to_account, category_id, nature (need/want), merchant, note, items, source, raw_input, tg_file_id, confidence, status (ok/void). Tambahan kolom di belakang: `ref_no`, `verified`, `verified_at`, `verified_by`, `flag`, `email_msg_id`.
- **Accounts** (existing): Cash, BCA, BNI, Koperasi SSR, Investment. Tambah **Jago**.
- **Categories** (existing): id, group, name, type, default_nature, aliases, active. Tambah alias brand kopi dan satu kategori baru untuk tarik saldo e-wallet ke bank.
- **Inbox** (existing): log setiap update Telegram (dedup per update_id).
- **State** (existing): key-value settings (timezone, llm_model, dst.).
- **Recurring** (existing): daftar tagihan rutin.
- **Rules** (baru): aturan merchant → kategori yang dipelajari dari koreksi.
- **Pending** (baru): pertanyaan bot yang belum dijawab (kandidat dobel, struk e-wallet, dll.).
- **ErrorLog** (baru): error dan retry.

## Reference material

- Sheet "AI Expense Logger - Ledger" (skema dan kategori yang berlaku).
- Contoh format email BCA "Internet Transaction Journal" (QRIS, Virtual Account, transfer) dan BNI wondr "Transfer berhasil!" di inbox Pal. Field-nya dirangkum di TECH_SPEC.md §5 (nilai contoh di dokumen ini fiktif).
- Workflow n8n lama (di laptop Pal) sebagai referensi perilaku, bukan untuk diport.
- Referensi pola Apps Script + Telegram webhook: repo R3D4NG3L/PersonalExpenseReport (Apache-2.0), hanya sebagai contoh pola, bukan basis kode.
- BRIEF_SPEC.md AI Expense Logger (Nov 1, 2026) untuk konteks sejarah.

## Success criteria

- 2 minggu pemakaian: 0 baris dobel di Transactions (dicek lewat /review dan rekap).
- Saldo BCA dan Cash di tab Accounts sama dengan saldo asli (selisih Rp0 setelah cek cash mingguan dan mutasi).
- ≥80% transaksi BCA masuk otomatis dari email tanpa Pal ngetik apa pun.
- Waktu dari kirim pesan sampai konfirmasi < 10 detik untuk teks, < 20 detik untuk foto.
- Biaya OpenAI < Rp50.000/bulan (target, dipantau dari counter pemakaian di State).
