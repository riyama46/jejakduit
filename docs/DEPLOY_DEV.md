# Pasang JejakDuit di Sheet Dev

Sheet Dev: **JejakDuit - Dev** (salinan "AI Expense Logger - Ledger"). Sheet produksi tidak disentuh sampai cutover.

## Siapkan

- **Bot baru:** [BotFather](https://t.me/BotFather) → `/newbot` → salin token. Buka bot barumu dan tekan **Start**.
- **API key:** [OpenAI API keys](https://platform.openai.com/api-keys) → Create new secret key → salin.

## Pasang

1. **Tempel kode.** Buka [Sheet Dev](https://docs.google.com/spreadsheets/d/10AfoYa-Ynb1qNmNTRduuLkB7PwPUXR9I2q7xCYYQIAI/edit) → **Extensions → Apps Script**. Buka [dist/JejakDuit.gs](https://github.com/riyama46/jejakduit/blob/main/dist/JejakDuit.gs) → **Copy raw file** → ganti seluruh isi `Code.gs` → **Save**. Di **Project Settings**, centang *Show "appsscript.json"*, lalu samakan isinya dengan [src/appsscript.json](https://github.com/riyama46/jejakduit/blob/main/src/appsscript.json) (tanpa izin `script.container.ui`, dialog Setup tidak bisa dibuka).
2. **Deploy.** **Deploy → New deployment** → ikon gear → **Web app** → Execute as **Me**, Who has access **Anyone** → **Deploy** → izinkan akses (Advanced → Go to project → Allow). Salin **URL Web app** yang muncul (berakhiran `/exec`).
3. **Hubungkan.** Muat ulang Sheet Dev → menu **JejakDuit → Setup bot** → isi token, API key, dan URL → **Hubungkan**.

Selesai kalau bot mengirim pesan bantuan di Telegram. Kalau ada yang salah, dialognya bilang apa yang perlu diperbaiki, dan isian yang sudah tersimpan tidak perlu diketik lagi.

Yang diurus otomatis: WEBHOOK_KEY, chat id, tab dan kolom baru, webhook, menu perintah, label Gmail, semua jadwal (email 15 menit, cek kesehatan 09:00, tagihan rutin 07:00, laporan bulanan tanggal 1 08:00, nudge cash 21:00, rekap Minggu 20:00), dan nama pemilik rekening (dibaca dari sapaan di email bank, disimpan di tab State baris `owner_name_patterns`, bisa kamu ubah).

## Coba

`kopi 18rb` · `parkir 5rb, makan siang 30rb bni` · `potong rambut 59` · tombol Kategori/Akun/Undo · `/last` · `/balance` · `/summary` · `/report` · `/bills` · `/review` · `/cash 150rb`. Lalu voice note, foto struk, dan screenshot mutasi. Email BCA/BNI 7 hari terakhir masuk sendiri dalam 15 menit pertama.

Coba juga ngobrol biasa: `yang tadi harusnya 25rb` · `hapus yang parkir` · `minggu ini habis berapa buat makan?` · `kalau bulan lalu?`

## Kalau ada masalah

- **Bot diam:** menu **JejakDuit → Cek koneksi** menampilkan error terakhir dari Telegram. Error lain ada di tab **ErrorLog**.
- **Menu JejakDuit tidak muncul:** muat ulang Sheet dan tunggu beberapa detik.
- **Email tidak masuk:** editor Apps Script → **Triggers** (ikon jam) harus berisi `pollBankEmails`. Kalau kosong, klik **Hubungkan** lagi di dialog.

## Update kode nanti

Tempel ulang `dist/JejakDuit.gs` → **Deploy → Manage deployments** → ✏️ → Version: **New version** → **Deploy** (URL tetap). Kalau catatan rilis menyebut izin atau jadwal baru, buka **JejakDuit → Setup bot** dan klik **Hubungkan** tanpa mengisi apa pun.

Di Dev, label Gmail memakai `jejakduit-dev/*` supaya produksi nanti tetap bisa membaca email yang sama.

Untuk developer (opsional): `npm install`, `npm test`, `npm run bundle`; atau pakai clasp (`.clasp.json.example`, rootDir `src`).
