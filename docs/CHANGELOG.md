# Changelog

Versioning: MAJOR = direction, positioning, information architecture or breaking change; MINOR = new feature/section/page; PATCH = fix, copy, small styling.

## [Unreleased]
### Added
- Email Jago (v1.4.0): pembayaran kartu debit dan biaya saldo kurang masuk sendiri.
### Fixed
- Koreksi lewat chat (v1.4.3): catatan lama yang disebut namanya ikut dicari, bot bertanya kalau barisnya meragukan, dan tidak ada yang dibatalkan tanpa diminta.
- PDF (v1.4.2): mutasi yang jumlahnya tidak cocok dengan total di PDF ditolak, tidak bisa lagi dicatat.
- PDF (v1.4.1): e-statement BCA dibaca langsung dari teksnya, tanpa AI. Semua baris, total dan saldo harus cocok sampai sen, dan file asli dari BCA bisa dikirim tanpa Print → Save as PDF.
- PDF lain yang lebih dari satu halaman: AI menerima satu halaman per permintaan, jadi baris tidak lagi dobel dan halaman tidak lagi kehabisan waktu.
- Transfer antar rekening sendiri: email satu bank dan mutasi bank lainnya jadi satu catatan, walau nomor referensinya beda atau tanggalnya selisih sehari.
- Isi saldo Jago lalu belanja dengan nominal sama tidak lagi dianggap satu transaksi. Transfer yang terlanjur dicatat sebagai pengeluaran ditanya dulu, lalu diubah jadi transfer.

## [1.3.1] - 2026-12-26
### Fixed
- Mutasi dan PDF: catatan dari screenshot yang tanggalnya salah tidak lagi masuk dua kali. Kalau namanya cocok, tanggalnya dibetulkan; kalau ragu, bot bertanya.

## [1.3.0] - 2026-12-26
Rilis pertama. Isinya v1.0 sampai v1.3.0.
### Added
- Label need/want (v1.3.0) terisi sendiri untuk catatan baru dan terlihat di kartu. Ubah dengan "yang tadi want aja", tanya dengan "bulan ini want habis berapa?".
- PDF (v1.2.0): mutasi/e-statement, daftar belanja, invoice, dan bukti transfer. Bot menampilkan ringkasan dan mencocokkan totalnya dulu; baru dicatat setelah [Catat].
- `/email 30 nov` (v1.2.0): tarik email bank yang lebih lama dari 7 hari.
### Fixed
- Email BCA: semua email asli gagal dibaca karena tiap sel tabelnya di baris sendiri. Email 7 hari terakhir dibaca ulang otomatis setelah update.
- Nama pemilik rekening yang kehilangan spasi ("BUDICONTOH PRATAMA") tetap dikenali, jadi transfer ke rekening sendiri tidak dihitung pengeluaran.
- Mutasi: dua baris bernominal sama di hari yang sama tidak lagi digabung ke satu catatan, dan baris mutasi kemarin tidak dianggap sama dengan baris hari ini.
- Mutasi bulan lama tidak memundurkan tanggal "mutasi terakhir" di rekap.
### Added (v1.1.0 dan sebelumnya)
- Tagihan rutin (v1.1.0): baris di tab Recurring tercatat sendiri jam 07:00 di tanggal jatuh tempo, lalu dicocokkan dengan email/mutasi bank (±5 hari) supaya tetap satu baris. Nominal beda ditanya dulu, `/bills` menampilkan daftarnya.
- Laporan bulanan (v1.1.0): otomatis tanggal 1 jam 08:00, atau `/report [bulan]`.
- Ngobrol bebas: koreksi ("yang tadi harusnya 25rb", balas kartu dengan angka), hapus, dan tanya ("minggu ini habis berapa buat makan?", lanjut "kalau bulan lalu?"). Angka selalu dari Sheet.
- Belajar kategori dari koreksi entri ketikan dan suara; "kopi 18rb gopay" ditanya dulu; "saldo", "undo", "rekap" jalan tanpa garis miring.
- [Ubah #n] di /last, kartu > 3 item dan mutasi; [Bukan, catat baru] di kartu yang digabung; screenshot yang dikirim sebagai file dibaca seperti foto.
- Repo scaffold (clasp, vitest), specs v1.0.0 in docs/specs/.
- Core modules with tests: Amount, DateWib, Merchant, Categorize, Dedup, EmailParse, FastPath.
- Flow TextEntry (fast path + OpenAI structured outputs, Dedup, amount_suspicious / possible_duplicate QuestionCards), Commands /start /help.
- Router (auth by WEBHOOK_KEY + chat id, Inbox/Cache dedup per update_id), Apps Script infra (Sheets by header, Store, Telegram, OpenAI, ErrorLog, Lock), setup(), devSimulate().
- Tombol Kategori (CategoryPicker + Rules belajar dari koreksi), Akun (AccountPicker), Undo/Balikin, perintah /undo dan /last.
- Deploy tanpa clasp: dist/JejakDuit.gs (npm run bundle); setup() membuat WEBHOOK_KEY dan mendeteksi ALLOWED_CHAT_ID otomatis.
- docs/DEPLOY.md (5 langkah).
- EmailIngest: email BCA (QRIS, Virtual Account, transfer) dan BNI wondr masuk otomatis tiap 15 menit (trigger `pollBankEmails`), tanpa AI; biaya admin jadi baris `bank-fee`; Dedup by ref_no; EmailBatchCard senyap dengan tombol [Ubah #n]; format tak dikenal -> label unparsed + ErrorLog.
- SelfTransfer: transfer ke rekening atas nama Pal (owner_name_patterns) jadi `transfer`; bank tujuan tidak jelas -> QuestionCard.
- VoiceEntry: voice note -> transkrip OpenAI (stt_model) -> alur teks, transkrip tampil di kartu, maks 2 menit.
- PhotoEntry: struk (total, item, e-wallet ditahan, metode bayar ditanya), bukti transfer/aplikasi bank, foto sama tidak dicatat dua kali.
- Mutasi: screenshot mutasi -> verified/baru/perlu dicek, PEND dilewati, baris tak terbaca ditanya, tarik tunai, gaji, tarik saldo e-wallet, SplitRefund (income_type) dengan Rule setelah 2x jawaban sama.
- Job terjadwal (dipasang `installTriggers`): WeeklyRecap Minggu 20:00 (total minggu ini vs minggu lalu, top 5 kategori, jumlah yang perlu dicek, minta mutasi per bank sejak tanggal verified terakhir, tanya uang di dompet -> Pending `cash_check`, satu pengingat Senin malam); HealthCheck harian 09:00 (email BCA diam > 3 hari, error sama > 5x/24 jam, kuota AI > 80%, baris dari bot lain); nudgeCash harian 21:00 (tarik tunai >= 2 hari tanpa catatan cash -> [Cek dompet] [Nanti pas rekap]).
- Perintah /balance (saldo dari tab Accounts, liquid dan non-liquid), /summary [YYYY-MM] (top 8 kategori, total masuk/keluar), /review (Pending terbuka, baris ber-flag dengan [Sudah benar], email unparsed 7 hari) dan /cash (CashCheck: selisih jadi `unrecorded-cash`, > Rp200.000 ditanya dulu; angka saja menjawab Pending `cash_check`).
- Setup lewat dialog di Sheet (menu JejakDuit): isi token, API key, dan URL sekali, sisanya otomatis termasuk nama pemilik rekening. Menu "Cek koneksi" menampilkan error terakhir dari Telegram.
- EmailIngest: email BCA e-Wallet dan tarik tunai tanpa kartu sekarang terbaca.
- Webhook menjawab 200 langsung supaya Telegram tidak mengirim ulang pesan.
- Tanggal dan jam di Sheet disimpan sebagai teks (jam tidak bergeser), tab yang penuh bertambah sendiri, dan nama pemilik yang disamarkan BCA di mutasi dikenali.
- Uji end-to-end seluruh bot terhadap layanan Google tiruan.
