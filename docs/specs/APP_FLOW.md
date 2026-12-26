---
doc: APP_FLOW
app: JejakDuit
tier: standard
version: 1.4.3
status: current
last_updated: 2026-12-26
last_change: changes/archive/2026-12-26-v1.3.0-need-want
---

# App Flow Document — JejakDuit

JejakDuit nggak punya layar visual. "Screen" di sini = **surface** tempat Pal ketemu produk: chat Telegram (pesan bot, tombol inline, perintah) dan Google Sheet (dibaca, jarang diedit). Plus **job terjadwal** yang jalan tanpa Pal. Nama surface dan flow di bawah dipakai sama persis di kode, DESIGN_SPEC dan TECH_SPEC.

## 1. Surface inventory

| Surface | Purpose | Key elements | Access |
|---|---|---|---|
| **ChatEntry** | Pal kirim teks, voice note, atau foto | pesan bebas | chat pribadi dengan bot, hanya `ALLOWED_CHAT_ID` |
| **ConfirmCard** | Bot konfirmasi baris yang baru dicatat | ringkasan 1 baris per transaksi + tombol [Kategori] [Akun] [Undo] | balasan otomatis ke ChatEntry / hasil email batch |
| **CategoryPicker** | Ganti kategori sebuah baris | tombol grup → tombol kategori, [Batal] | tap [Kategori] di ConfirmCard atau /review |
| **AccountPicker** | Ganti akun sebuah baris | tombol Cash/BCA/BNI/Jago/Koperasi SSR, [Batal] | tap [Akun] |
| **QuestionCard** | Pertanyaan bot yang butuh jawaban (Pending) | 1 kalimat + 2–4 tombol jawaban | dari flow dedup, e-wallet, patungan, nominal aneh, self-transfer |
| **EmailBatchCard** | Laporan transaksi dari email yang baru masuk (silent notification) | daftar baris + tombol per baris | job `pollBankEmails` |
| **WeeklyRecap** | Rekap Minggu malam + permintaan mutasi + cek cash | total minggu ini, top kategori, item pending, 2 pertanyaan | job `weeklyRecap` |
| **CommandReply** | Jawaban /balance, /summary, /last, /report, /bills, /review, /help, /start | teks rapi + tombol bila relevan | perintah |
| **AlertMessage** | Peringatan sistem (email BCA berhenti, error berulang, kuota LLM) | 1–2 kalimat + langkah perbaikan | job `healthCheck` |
| **Ledger Sheet** | Sumber kebenaran data | tab Transactions, Accounts, Categories, Rules, Pending, Inbox, State, Recurring, ErrorLog | Pal buka di Google Sheets |

## 2. Navigation map

- **Primary navigation:** perintah Telegram (menu bot): /balance, /summary, /last, /report, /bills, /review, /cash, /undo, /help. Semua lain lewat chat bebas.
- **Transitions:**
  - ChatEntry → ConfirmCard (auto, setelah parse sukses)
  - ChatEntry → QuestionCard (auto, kalau ada yang ragu)
  - ConfirmCard → CategoryPicker / AccountPicker (tap) → ConfirmCard versi update (edit pesan yang sama)
  - ConfirmCard → [Undo] → ConfirmCard versi "dibatalkan" (edit pesan)
  - QuestionCard → tap jawaban → ConfirmCard (edit pesan yang sama)
  - EmailBatchCard → CategoryPicker / AccountPicker / Undo per baris
  - WeeklyRecap → Pal balas angka cash → ConfirmCard (adjustment); Pal kirim foto mutasi → flow Mutasi
  - /review → daftar QuestionCard yang masih pending + baris ber-flag
- **Auth boundary:** setiap update dicek `chat.id == ALLOWED_CHAT_ID`. Kalau beda: diam (tidak membalas), dicatat ke ErrorLog dengan kind `unauthorized`. Webhook juga wajib membawa `k=WEBHOOK_KEY` di URL; tanpa itu request diabaikan.
- **Deep linking:** tidak ada. Tombol membawa `callback_data` pendek (lihat TECH_SPEC §5).

## 3. User flows (step by step)

### Flow: Catat dari teks (TextEntry)
**Entry point:** ChatEntry. **Preconditions:** chat id diizinkan.
1. Telegram kirim update ke webhook. Sistem cek `update_id` di Inbox; kalau sudah ada → stop (Telegram retry atau duplikat). Kalau baru → tulis baris Inbox `status=processing`.
2. Kalau teks diawali `/` → flow Commands.
3. Kalau ada Pending yang menunggu jawaban berupa angka (mis. cek cash) dan teks cuma angka → jawab Pending itu (flow CashCheck).
4. **Fast path tanpa AI:** kalau teks cocok pola sederhana per item `<kata-kata> <nominal>[ <akun>]`, dipisah koma / "dan" / "sama" / baris baru → parse dengan script.
5. Selain itu → kirim ke GPT mini dengan JSON schema (daftar item: amount, type, account, category_id, merchant, note, date, time). Prompt membawa daftar kategori + alias + Rules + akun + tanggal hari ini (WIB).
6. Validasi tiap item (TECH_SPEC §4 Validation): nominal integer > 0; nominal < 1.000 → QuestionCard "Maksudnya Rp59 atau Rp59.000?"; tanggal tanpa tahun → tahun berjalan; tanggal di masa depan → tahun lalu kalau masuk akal, kalau tidak tanya; akun default sesuai State `default_account` kecuali disebut ("cash", "tunai", "bni", "jago").
7. Kategori: Rules (exact/contains) → alias Categories (match terpanjang menang) → hasil LLM → `others`.
8. Dedup check (flow Dedup) untuk item ber-akun bank.
9. Tulis baris ke Transactions (`source=text`, `raw_input` = teks utuh pesan ini saja).
10. Kirim ConfirmCard. Update Inbox `status=done`.
**Success outcome:** ConfirmCard dengan semua item + tombol.
**Error paths:**
- LLM gagal/timeout → retry 2x (backoff 1s, 3s); kalau masih gagal → coba fast path; kalau tetap tak bisa → balas pesan gagal + simpan Inbox `status=error` dan ErrorLog; Pal bisa kirim ulang.
- LLM kembalikan 0 item → balas "Aku nggak nemu nominal di pesan itu" + contoh format.
- Sheet terkunci (LockService timeout 20s) → retry sekali, lalu pesan gagal.
- Pesan yang diedit Pal di Telegram (`edited_message`) → tidak diproses ulang; bot balas sekali: "Edit nggak aku proses. Pakai Undo lalu kirim ulang ya."

### Flow: Voice note (VoiceEntry)
1–2 seperti TextEntry.
3. Ambil file via `getFile`, kirim ke OpenAI transcription (bahasa id). Durasi > 120 detik → tolak dengan pesan singkat.
4. Teks hasil transkrip → TextEntry langkah 4 dst. `source=voice`, `raw_input` = transkrip, `tg_file_id` = file voice.
5. ConfirmCard menampilkan transkrip di baris pertama ("🎙 'tadi makan bakso dua puluh ribu cash'") supaya Pal bisa cek.
**Error:** transkrip kosong → "Suaranya nggak kebaca, coba ulang atau ketik aja."

### Flow: Foto struk / screenshot (PhotoEntry)
1–2 seperti TextEntry. Ambil foto resolusi terbesar dari `photo[]`.
3. Caption ikut dikirim sebagai konteks (mis. "bayar pakai gopay", "mutasi jago").
4. GPT mini vision dengan JSON schema: `doc_kind` (receipt | bank_app_receipt | mutasi | transfer_proof | other), `bank` (BCA/BNI/Jago/null), `payment_method_hint` (cash/qris/gopay/shopeepay/debit/unknown), `year_visible` (bool), daftar transaksi.
5. Cabang:
   - `mutasi` → flow Mutasi.
   - `receipt` dengan `payment_method_hint` gopay/shopeepay → flow EwalletReceipt.
   - `receipt` lain → 1 baris dengan total struk, `items` = jumlah item, item detail di `note` (maks 200 karakter), `receipt_total` = total. Akun: dari hint (cash → Cash, qris/debit → BCA dengan dedup), kalau `unknown` → default Cash dan QuestionCard "Bayarnya pakai apa?" [Cash] [BCA] [BNI] [Jago] [GoPay/ShopeePay].
   - `bank_app_receipt` / `transfer_proof` → baris sesuai isi + flow Dedup (sering sudah masuk dari email).
6. `year_visible=false` → tahun berjalan (aturan sama dengan langkah 6 TextEntry).
7. ConfirmCard.
**Error paths:** gambar bukan transaksi → "Ini bukan struk atau mutasi kayaknya. Kalau iya, kasih caption ya." Album (media_group_id): tiap foto diproses terpisah, satu ConfirmCard per foto; overlap antar foto ditangani flow Dedup.

### Flow: Mutasi screenshot (Mutasi)
**Entry point:** PhotoEntry dengan `doc_kind=mutasi`, biasanya setelah WeeklyRecap.
1. Tentukan akun dari `bank` + caption. Kalau tidak jelas → QuestionCard "Ini mutasi rekening mana?" [BCA] [BNI] [Jago].
2. Untuk tiap baris mutasi (DB/CR, tanggal, nominal, keterangan):
   - Baris "PEND"/pending → di-skip, dicatat di ConfirmCard sebagai "dilewati (masih pending)".
   - Jalankan flow Dedup. Cocok → tandai baris lama `verified=TRUE, verified_by=mutasi`. Tidak cocok → klasifikasi lalu tambah baris `source=statement`.
3. Klasifikasi baris baru:
   - Penerima/pengirim = nama Pal (OWNER_NAME_PATTERNS) → `transfer` (flow SelfTransfer).
   - Keterangan tarik tunai / ATM → `transfer` ke Cash (flow AtmWithdrawal).
   - Kredit dari e-wallet atas nama Pal (mis. "SHOPEEPAY - <nama Pal>") → `income`, kategori `income-ewallet-withdraw`.
   - Kredit dari orang lain → `income`, kategori sementara `income-others`, lalu QuestionCard flow SplitRefund.
   - Kredit gaji (alias `income-salary`) → `income-salary`.
   - Debit lain → `expense`, kategori lewat Rules/alias.
4. ConfirmCard ringkas: "Mutasi BCA 4–10 Des: 18 baris → 14 sudah tercatat (verified), 3 baru, 1 perlu dicek."
**Error paths:** baris terpotong / nominal tidak terbaca → masuk Pending "baris nggak kebaca" dengan potongan teksnya; tidak ditulis ke Transactions.
**Setelah selesai:** `State.last_verified_<akun>` hanya maju, tidak pernah mundur saat bulan lama disusulkan.

### Flow: Dedup (Dedup)
Dipakai oleh Text/Photo/Email/Mutasi untuk akun bank (BCA, BNI, Jago). Cash tidak di-dedup otomatis (kecuali hash foto sama persis).
1. Kalau kandidat punya `ref_no` dan ada baris ok dengan `ref_no` sama → **match pasti**.
2. Cari baris `status=ok`, akun sama, `amount` sama, tanggal sama (toleransi ±1 hari untuk sumber `statement`).
   - Untuk transfer, cocokkan juga sisi `to_account` (kredit di rekening tujuan = baris transfer yang sama).
3. Hasil:
   - 0 kandidat → baris baru.
   - 1 kandidat → **merge**: baris lama dipertahankan (kategori/note buatan Pal menang), isi kolom yang kosong (`ref_no`, `merchant`, `txn_time`, `email_msg_id`), `verified=TRUE`, `verified_by=<sumber>`. Tidak ada baris baru.
   - ≥2 kandidat atau kandidat beda arah/akun meragukan → **jangan tulis**; buat Pending `kind=possible_duplicate` + QuestionCard "Ada 2 transaksi Rp18.000 di BCA tanggal 11 Des. Ini yang mana?" [Baris A] [Baris B] [Transaksi baru].
4. Foto yang sama dikirim dua kali (hash `file_unique_id` sama) → "Foto ini sudah pernah aku catat" + tidak ada baris baru.
5. **Dokumen berisi banyak baris (mutasi, PDF):** satu catatan hanya boleh cocok dengan satu baris dokumen. Baris bernominal dan hari yang sama dipasangkan satu-satu; dua baris mutasi beda hari bukan transaksi yang sama.
   - **Catatan screenshot yang tanggalnya salah:** baris `statement` yang belum verified, berada di dalam periode dokumen, dan tidak punya pasangan di hari itu dicocokkan dengan baris dokumen bernominal sama sampai ±7 hari. Nama mirip dan pasangannya cuma satu → digabung, tanggal dan jam ikut mutasi. Selain itu → QuestionCard `possible_duplicate`.
6. **Baris `recurring` yang belum verified** dicocokkan sampai ±5 hari. Nominal sama dan kategori cocok → digabung dan `txn_date` ikut tanggal bank. Nominal sama tapi kategori lain, atau nominal mirip → QuestionCard `bill_match`.
7. Kartu hasil penggabungan punya tombol [Bukan, catat baru] untuk pembelian kedua dengan nominal sama di hari yang sama.

### Flow: Email bank (EmailIngest)
**Trigger:** job `pollBankEmails` tiap 15 menit. Tidak pakai AI.
1. Gmail search: `from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:7d`, lewati pesan yang sudah diproses (per message id).
2. Tiap pesan: parse tabel key-value (TECH_SPEC §5). `Status` ≠ Successful → label processed, skip.
3. Bentuk kandidat: akun BCA/BNI, tanggal+jam WIB, nominal, `ref_no`, merchant/penerima, jenis.
   - BCA QRIS Payment → `expense`, merchant = "Payment to".
   - BCA Transfer ke penerima nama Pal → flow SelfTransfer.
   - BCA Virtual Account dengan Company/Product berisi GOPAY/SHOPEEPAY/OVO/DANA → `expense`, kategori `e-wallet-top-up`.
   - BCA Virtual Account lain (mis. marketplace) → `expense`, kategori via Rules/alias.
   - BNI transfer → `expense` atau SelfTransfer; Biaya admin > 0 → baris terpisah `bank-fee`.
4. Flow Dedup (ref_no dulu). Tulis/merge. Pasang label `jejakduit/processed`. Simpan `State.last_bca_email_at`.
5. Kirim satu EmailBatchCard per run (silent) kalau ada baris baru. Tidak ada baris baru → tidak kirim apa-apa.
**Error paths:** format tidak dikenal (field wajib tidak ketemu) → label `jejakduit/unparsed`, ErrorLog, dan masuk /review "Email BCA format baru, belum bisa aku baca". Gmail quota error → ErrorLog, coba lagi run berikutnya.

### Flow: Transfer ke rekening sendiri (SelfTransfer)
1. Terdeteksi kalau penerima/pengirim cocok `OWNER_NAME_PATTERNS` (nama lengkap + pola masking bank, mis. huruf diganti X).
2. Tentukan `to_account` dari bank tujuan (BNI → BNI, Jago → Jago, BCA lain → tanya). Tidak jelas → QuestionCard "Transfer ke rekening kamu yang mana?" [BNI] [Jago] [Koperasi SSR] [Bukan punyaku].
3. Tulis `type=transfer`, `category_id` kosong. [Bukan punyaku] → ubah jadi `expense` kategori `others` + CategoryPicker.
4. Sisi kredit yang muncul belakangan (mutasi rekening tujuan) di-merge oleh Dedup, bukan dicatat sebagai income.

### Flow: Struk dibayar e-wallet (EwalletReceipt)
1. Struk/screenshot terdeteksi dibayar GoPay/ShopeePay (hint gambar atau caption).
2. Jangan tulis ke Transactions. Buat Pending `kind=ewallet_receipt`, QuestionCard: "Struk ini dibayar pakai GoPay ya? Top up GoPay sudah aku hitung sebagai pengeluaran, jadi struk ini nggak aku catat lagi biar nggak dobel." [Oke, jangan dicatat] [Bukan, catat (Cash/BCA)].
3. [Oke] → Inbox `status=skipped_ewallet`, Pending resolved. [Bukan] → AccountPicker → tulis baris normal.
4. Tidak dijawab 24 jam → tetap tidak dicatat (aman dari dobel), muncul di /review dan WeeklyRecap.

### Flow: Tarik tunai ATM (AtmWithdrawal)
1. Dari mutasi/teks ("tarik tunai 500rb") → `type=transfer`, `account` bank, `to_account=Cash`.
2. Simpan `State.last_atm_withdrawal_at`.
3. Job `nudgeCash` (harian 21:00): kalau ada tarik tunai ≥ 2 hari lalu dan sejak itu tidak ada satu pun baris expense akun Cash → kirim nudge sekali: "Kamu tarik tunai Rp500.000 tanggal 9 Des, tapi belum ada catatan cash. Mau cek dompet sekarang?" [Cek dompet] [Nanti pas rekap].

### Flow: Cek cash (CashCheck)
**Entry:** /cash `<angka>`, tombol [Cek dompet], atau pertanyaan di WeeklyRecap.
1. Ambil saldo Cash di Accounts (formula). Hitung selisih = saldo tercatat − uang di dompet.
2. Selisih 0 → "Pas! Saldo cash sudah sesuai."
3. Selisih > 0 → baris `expense` akun Cash kategori `unrecorded-cash`, `source=adjustment`, note "Cash count adjustment". Selisih < 0 → `income` kategori `unrecorded-cash`.
4. Selisih > Rp200.000 → QuestionCard dulu: "Selisihnya Rp350.000, lumayan besar. Ada tarik tunai atau pengeluaran besar yang belum dicatat?" [Catat sebagai selisih] [Aku catat dulu yang lupa].

### Flow: Patungan / transfer masuk (SplitRefund)
1. Transfer masuk dari nama orang (bukan Pal, bukan instansi gaji).
2. Tulis `income` kategori `income-others` dengan `flag=ask_income`, lalu QuestionCard: "Rp50.000 masuk dari Budi. Ini apa?" [Ganti patungan] [Freelance] [Jual barang] [Lainnya].
3. Jawaban → ubah `category_id` (`income-split-refund` / `income-freelance` / `income-sales` / tetap). Simpan Rule pengirim → kategori hanya kalau Pal memilih yang sama 2x untuk pengirim itu.

### Flow: Koreksi kategori & belajar (CategoryLearn)
1. Pal tap [Kategori] → CategoryPicker (grup dulu, lalu kategori).
2. Update `category_id`. Kategori, jenis atau keterangan yang diganti membuat label need/want otomatis dihitung ulang; label yang berbeda dari hasil otomatis dianggap pilihan Pal dan dipertahankan. Edit ConfirmCard.
3. Upsert Rules: `pattern` = merchant ternormalisasi (TECH_SPEC §4), atau keterangan kalau entri ketikan/suara tidak punya merchant, `category_id` baru. Konfirmasi: "Oke, MCDONALD'S DT12345 → Food. Lain kali otomatis."
4. Rules dipakai di semua sumber berikutnya, sebelum alias.

### Flow: Undo
1. [Undo] di kartu atau /undo (baris terakhir yang dibuat bot dalam 24 jam, `status=ok`).
2. Set `status=void` (tidak dihapus). Kalau baris itu hasil merge (verified dari sumber lain) → hanya kembalikan kolom yang diisi merge, bukan void.
3. Edit kartu: coret dan "Dibatalkan". Tombol [Balikin] berlaku 10 menit.

### Flow: Commands
- **/start, /help** → pesan bantuan (DESIGN_SPEC §2).
- **/last [n]** → n baris terakhir (default 5) + tombol [Ubah #n] per baris (Kategori / Akun / Undo). Kartu dengan lebih dari 3 item dan mutasi juga memakai [Ubah #n].
- **/balance** → saldo semua akun dari tab Accounts, liquid dan non-liquid dipisah.
- **/summary [YYYY-MM]** → pengeluaran bulan berjalan per kategori (top 8), total income, total expense; argumen opsional bulan lain.
- **/cash <angka>** → flow CashCheck. Tanpa angka → bot menanyakan uang di dompet (Pending `cash_check`).
- **/report [bulan]** → laporan bulan lalu, atau bulan yang disebut. Bulan berjalan dibandingkan dengan tanggal yang sama bulan sebelumnya.
- **/bills** → daftar tagihan rutin dan jatuh tempo berikutnya.
- **/email [tanggal]** → email BCA/BNI dari tanggal itu sampai 7 hari lalu, maksimal 60 per perintah dan 120 hari ke belakang.
- **Kata biasa** sebagai seluruh isi pesan = perintahnya: saldo, undo/batal, rekap, bantuan, cek cash, "laporan", "laporan bulan lalu", "laporan bulan ini", "tagihan", "tagihan rutin".
- **/review** → Pending terbuka + baris `flag` tidak kosong + email `unparsed`; tiap item tampil sebagai QuestionCard.
- **/undo** → flow Undo.
- Perintah tidak dikenal → "Perintah itu nggak ada. Coba /help."

### Flow: Ngobrol bebas (Assistant)
1. Pesan yang bukan perintah dan tidak lolos fast path → satu panggilan AI yang mengembalikan item baru, koreksi, pertanyaan, dan balasan. Prompt membawa 8 transaksi terakhir supaya "yang tadi" bisa dikenali, ditambah catatan lama yang namanya disebut di pesan. Kalau AI memilih baris lain dari yang disebut, bot bertanya dulu; pembatalan hanya jalan kalau Pal memintanya (DEC-031); saldo tidak pernah dikirim.
2. **Koreksi dan hapus:** "yang tadi harusnya 25rb", "yang tadi want aja", "hapus yang parkir", atau balas kartu dengan angka → bot menampilkan sebelum/sesudah + [Balikin seperti semula]. Pemasukan dan transfer tidak punya label need/want, bot bilang begitu.
3. **Tanya:** "minggu ini habis berapa buat makan?", lanjut "kalau bulan lalu?" (konteks 30 menit), "bulan ini want habis berapa?". Semua angka dihitung dari Sheet; balasan AI yang berisi angka dibuang. Pengeluaran tanpa label di periode itu disebut terpisah, tidak ikut dijumlahkan.
4. Label atau kategori yang tidak disebut Pal dan tidak dibawa oleh pertanyaan lanjutan dibuang. Pertanyaan yang sudah lengkap tidak mewarisi kategori dari pertanyaan sebelumnya.
5. Kata tanggal berlaku untuk item itu dan item sesudahnya; di akhir pesan berlaku untuk semua. Kata tanggal yang tidak terbaca ditanya, tidak dianggap hari ini.
6. Ketikan yang dibayar GoPay/ShopeePay/OVO/DANA ditanya dulu, seperti struk (flow EwalletReceipt).

### Flow: Impor PDF (PdfEntry)
**Trigger:** dokumen PDF di chat.
1. > 8 MB, berpassword, atau > 15 halaman → ditolak dengan alasannya. PDF berpassword ditolak tanpa memanggil AI, dengan petunjuk membuat salinan tanpa kunci. E-statement BCA yang terbuka tanpa password tetap diterima, dan langsung ke langkah 5 tanpa AI (DEC-029).
2. "Lagi aku baca PDF-nya", lalu AI menentukan jenis: `statement`, `purchase_list`, `receipt`, `transfer_proof`, `other`.
3. `receipt` → alur struk PhotoEntry (total saja; PDF yang sama tidak dicatat dua kali).
4. Rekening tidak jelas → QuestionCard `pdf_account`. Daftar belanja selalu ditanya dibayar pakai apa, kecuali ada di caption. GoPay/ShopeePay → tidak dicatat (DEC-007).
5. Tahun diambil dari periode PDF. Tanggal asli di keterangan BCA ("TGL: 14/11") dipakai kalau ada. Baris di luar periode → tidak terbaca.
6. QuestionCard `pdf_import`: ringkasan + [Catat] [Batal]. Halaman gagal disebut di sini. Mutasi yang jumlahnya tidak cocok dengan total tercetak ditolak tanpa tombol [Catat] (DEC-030). Tidak ada yang ditulis sebelum [Catat].
7. [Catat] → Classify + Dedup seperti mutasi. Maksimal 5 pertanyaan langsung dikirim, sisanya di /review.

### Flow: Tagihan rutin (RecurringBills)
**Trigger:** harian 07:00 WIB.
1. Tiap baris Recurring yang `active`: hitung jatuh tempo setelah `last_run` sampai hari ini (`start_date`, `end_date`, `cycle` × `interval`, `day`; tanggal 31 jatuh di hari terakhir bulan pendek).
2. Sudah ada baris dengan `recurring_id` itu di sekitar jatuh tempo (termasuk yang di-Undo) → tidak ditulis lagi.
3. Transaksi yang sama sudah ada (akun, arah, nominal, dan kategori sama, ±5 hari) → baris itu ditandai `recurring_id`, tidak ada baris baru, tidak ada pesan.
4. Ada transaksi yang mirip (nominal mirip, atau nominal sama tanpa kategori) → QuestionCard `bill_match`. [Ya, sama] → satu baris dengan nominal bank, `Recurring.amount` ikut diperbarui. [Bukan] → jadi baris sendiri.
5. `mode=auto` → tulis baris `source=recurring`, kirim ConfirmCard. `mode` lain atau telat > 7 hari → QuestionCard `recurring_due`. [Sudah, catat] → langkah 2–5 dijalankan lagi lalu tulis. [Lewati] → tidak dicatat. Maksimal 3 jatuh tempo terakhir per tagihan.
6. Simpan `last_run`. `last_run` kosong → jatuh tempo lebih dari 7 hari lalu diabaikan.
7. Tagihan tanpa `nature` mengikuti kategorinya.
- Baris tidak lengkap (nominal, akun, cycle) → satu AlertMessage per masalah dan tanda di /bills.

### Flow: Laporan bulanan (MonthlyReport)
**Trigger:** tanggal 1, 08:00 WIB, untuk bulan sebelumnya. Bulan tanpa transaksi → tidak kirim. Angkanya sama dengan /summary.

### Flow: Rekap mingguan (WeeklyRecap)
**Trigger:** Minggu 20:00 WIB.
1. Hitung minggu Senin–Minggu: total expense, top 5 kategori, beda dengan minggu lalu, jumlah baris verified vs belum.
2. Sebut item Pending terbuka (maks 3, sisanya "dan N lagi di /review").
3. Minta screenshot mutasi BCA, BNI, Jago sejak tanggal verified terakhir masing-masing akun (`State.last_verified_<akun>`).
4. Tanya "Uang di dompet sekarang berapa?" → buat Pending `kind=cash_check` (jawaban angka di chat).
5. Tidak dijawab sampai Senin 20:00 → satu pengingat; setelah itu diam sampai rekap berikutnya.

### Flow: Health check (HealthCheck)
**Trigger:** harian 09:00 WIB.
1. `now − State.last_bca_email_at > 3 hari` → AlertMessage sekali per kejadian (simpan `State.alert_bca_sent_at`): "Sudah 3 hari nggak ada email BCA. Mungkin forwarding dari akun email BCA-mu putus. Cek Settings → Forwarding di Gmail itu."
2. ErrorLog > 5 error sama dalam 24 jam → AlertMessage ringkas.
3. Counter pemakaian LLM bulan ini > 80% dari `State.llm_monthly_cap` → AlertMessage.

## 4. State management

- **Global:** satu user. Setting di tab State dan Script Properties. Tidak ada sesi login.
- **Per-update state:** Inbox `status`: processing → done | error | skipped_ewallet | ignored.
- **Pending state:** Pending `status`: open → resolved | expired. Satu Pending = satu QuestionCard (`tg_message_id` disimpan supaya kartu bisa diedit).
- **Data dependencies:** Accounts.balance adalah formula dari Transactions (status ≠ void). Setiap tulis/void langsung tercermin; bot membaca saldo dari Accounts, tidak menghitung sendiri.
- **Confirmed, bukan optimistic:** bot mengirim ConfirmCard hanya setelah baris tertulis di Sheet.

## 5. Edge cases & empty states

- **Pertama kali (/start):** pesan sambutan + 3 contoh input. Kalau State belum lengkap (OWNER_NAME_PATTERNS kosong) → bot sebut setting yang belum diisi.
- **Double tap tombol:** callback diproses idempotent (cek status baris/Pending sebelum ubah); jawab `answerCallbackQuery` "Sudah diproses".
- **Telegram kirim ulang update:** dedup `update_id` di Inbox + CacheService 6 jam.
- **Dua pesan cepat berturut-turut:** tiap update diproses terpisah dengan LockService; tidak pernah digabung.
- **Teks sangat panjang (> 1.000 karakter) / > 15 item:** proses maksimal 15 item, sisanya minta dikirim terpisah.
- **Nominal format:** "18rb", "18k", "18.000", "18,5rb", "1,2jt", "Rp 18.000,00", "dua puluh ribu" (via LLM). Hasil wajib integer rupiah.
- **Tanggal relatif:** "kemarin", "tadi pagi", "tgl 5" → dihitung dari tanggal WIB saat pesan dikirim (`message.date`), bukan saat diproses.
- **Kategori nonaktif:** tidak pernah dipilih otomatis; tidak muncul di CategoryPicker.
- **Merchant QRIS aneh:** dinormalisasi; kalau kategori jatuh ke `others`, ConfirmCard menonjolkan tombol [Kategori].
- **Struk di luar Rupiah:** tidak didukung MVP → QuestionCard minta nominal Rupiah.
- **Sheet diedit manual oleh Pal:** bot selalu membaca ulang sebelum update baris (by id, bukan by row number).
- **Bot n8n lama masih nulis ke Sheet ini:** dicegah lewat langkah migrasi (TECH_SPEC §6); kalau ada baris baru dengan `source` lama tanpa `inbox_update_id` dari Inbox bot baru, HealthCheck memberi alert.

## 6. Data contract per surface

- **ChatEntry / ConfirmCard:** Reads Categories, Rules, Accounts, State. Writes Inbox, Transactions, Pending, Rules. External: Telegram `getFile`, OpenAI (teks/vision/transkrip), Telegram `sendMessage`.
- **CategoryPicker / AccountPicker / QuestionCard:** Reads baris Transactions/Pending by id. Writes Transactions (category_id, account, status, flag), Pending, Rules. Telegram `editMessageText`, `answerCallbackQuery`.
- **EmailBatchCard:** Reads Gmail. Writes Transactions, State, label Gmail.
- **WeeklyRecap / CommandReply:** Reads Transactions, Accounts, Pending, State. Writes Pending (cash_check).
- **AlertMessage:** Reads State, ErrorLog.
- **Real-time:** webhook Telegram (push); email via polling 15 menit.
