# Deploy ke Sheet Dev — 5 langkah, tanpa install apa pun

Sheet Dev: **JejakDuit - Dev** (salinan "AI Expense Logger - Ledger"). Sheet produksi tidak disentuh sampai cutover.

1. **Bikin bot dev.** Buka [BotFather](https://t.me/BotFather) → `/newbot` → simpan token. Lalu buka bot barumu dan kirim pesan apa saja (misal "halo").
2. **Tempel kode.** Buka [Sheet Dev](https://docs.google.com/spreadsheets/d/10AfoYa-Ynb1qNmNTRduuLkB7PwPUXR9I2q7xCYYQIAI/edit) → menu **Extensions → Apps Script**. Buka [dist/JejakDuit.gs](https://github.com/riyama46/jejakduit/blob/main/dist/JejakDuit.gs) → tombol **Copy raw file** → di editor hapus isi `Code.gs`, tempel, **Save**.
3. **Isi 2 rahasia.** Di editor: ikon gear **Project Settings → Script Properties → Add script property**:
   - `TELEGRAM_BOT_TOKEN` = token dari langkah 1
   - `OPENAI_API_KEY` = dari [OpenAI API keys](https://platform.openai.com/api-keys)
4. **Deploy.** **Deploy → New deployment** → ikon gear → **Web app** → Execute as **Me**, Who has access **Anyone** → **Deploy** → izinkan akses (Advanced → Go to project → Allow).
5. **Jalankan setup.** Di editor pilih fungsi **`setup`** → **Run**. Selesai kalau bot mengirim pesan bantuan di Telegram.

`setup()` otomatis: bikin WEBHOOK_KEY, mendeteksi chat id kamu, menambah tab Rules/Pending/ErrorLog dan kolom X–AC, key State baru, kategori baru, webhook, dan menu perintah.

6. **Isi nama kamu** (supaya transfer ke rekening sendiri tidak dihitung pengeluaran). Di Sheet Dev tab **State**, baris `owner_name_patterns`, kolom value: `["NAMA LENGKAP SESUAI REKENING"]` (huruf besar, persis seperti di email bank).

**Coba:** `kopi 18rb`, `parkir 5rb, makan siang 30rb bni`, `potong rambut 59`, lalu tombol Kategori/Akun/Undo, `/last`, `/undo`. Kirim **voice note** ("tadi makan bakso dua puluh ribu cash"), **foto struk**, dan **screenshot mutasi**. Email BCA/BNI baru masuk sendiri tiap 15 menit (kartu senyap "… transaksi baru dari email").

**Email bank:** dibaca dari Gmail akun yang menjalankan script (pengirim `bca@bca.co.id`, `wondr@bni.co.id`, 7 hari terakhir). Di Dev, labelnya `jejakduit-dev/processed` dan `jejakduit-dev/unparsed` supaya nanti produksi tetap bisa membaca email yang sama.

**Kalau error:**
- "Kirim satu pesan apa saja ke bot baru" → kirim pesan ke bot, Run `setup` lagi.
- "URL Web App terbaca /dev" → Deploy → Manage deployments → salin URL Web app (…/exec) → Script Property `WEBAPP_URL` → Run `setup` lagi.
- Bot diam → lihat tab **ErrorLog** di Sheet Dev.
- Email tidak masuk → editor Apps Script → **Triggers** (ikon jam): harus ada `pollBankEmails`. Bisa juga Run `pollBankEmails` manual dan lihat log.

**Update kode nanti:** tempel ulang `dist/JejakDuit.gs` → Deploy → Manage deployments → ✏️ → Version: **New version** → Deploy (URL tetap). Kalau catatan rilis bilang "jalankan setup lagi" (misal ada izin baru seperti Gmail atau trigger baru), Run **`setup`** sekali dan izinkan akses.

**Update ke versi email + foto + voice (Des 2026):** tempel ulang kode, New version, lalu Run **`setup`** sekali: Google akan minta izin Gmail (Advanced → Go to project → Allow). Setup memasang trigger `pollBankEmails` tiap 15 menit dan label Gmail. Lalu langkah 6 di atas.

**Update ke versi rekap mingguan + cek kesehatan + nudge cash (Des 2026):** tempel ulang kode, New version, lalu Run **`installTriggers`** sekali (tidak perlu `setup` penuh). Di **Triggers** harus ada `pollBankEmails` (15 menit), `healthCheck` (harian 09:00), `nudgeCash` (harian 21:00), `weeklyRecap` (Minggu 20:00). Mau lihat rekapnya sekarang? Run `weeklyRecap` manual: bot kirim rekap minggu berjalan dan tanya uang di dompet.

Untuk developer (opsional): `npm install`, `npm test`, `npm run bundle`; atau pakai clasp (`.clasp.json.example`, rootDir `src`).
