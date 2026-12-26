---
doc: TECH_SPEC
app: JejakDuit
tier: standard
version: 1.3.0
status: current
last_updated: 2026-12-26
last_change: changes/archive/2026-12-26-v1.3.0-need-want
---

# Tech Spec — JejakDuit

## 1. Stack & tools

- **Runtime:** Google Apps Script (V8), **container-bound** ke Sheet "AI Expense Logger - Ledger" (id `14_iY1o9q_2ophKdPAv_sA7x-2WxeXDqitd34ZdCyV3E`). Gratis, jalan 24/7 tanpa laptop, akses Gmail dan Sheet native. Script baru dibuat dari Sheet itu (Extensions → Apps Script); "Untitled project" Nov 13 di root Drive tidak dipakai.
- **Bahasa:** JavaScript (Apps Script V8). Tidak pakai TypeScript supaya tidak ada build step.
- **Bot:** Telegram Bot API, **bot baru** (BotFather), mode **webhook** ke Apps Script Web App.
- **AI:** OpenAI API (berbayar, pilihan Pal). Model dari `State.llm_model` (saat ini `gpt-4o-mini`; builder cek model "mini" terbaru yang mendukung vision + structured outputs saat build, lalu update State). Transkripsi voice: model transcribe mini OpenAI (nama model di `State.stt_model`, dicek saat build). Data API OpenAI tidak dipakai untuk training secara default.
- **Dev tooling:** `clasp` (push/pull ke Apps Script), Node 20 + `vitest` untuk unit test modul murni, git repo lokal.
- **AI coding tool:** Claude Code dengan skill `vibe-coding-builder` (Pal sudah pakai; enak untuk repo + clasp + test).
- **Skills/MCP berguna:** Google Sheets connector untuk cek data saat build; tidak perlu MCP tambahan.
- **Sengaja TIDAK dipakai:** n8n (lag, butuh laptop), Cloud Run/Firebase (overkill untuk satu user), library Telegram pihak ketiga (cukup UrlFetchApp), AI untuk parse email bank (format tetap, script lebih murah dan pasti).

## 2. Architecture

```mermaid
flowchart LR
  TG[Telegram] -- webhook POST ?k=KEY --> WA[Apps Script doPost]
  WA --> R[Router]
  R --> P[Parsers: fastpath / LLM text / vision / voice]
  P --> OAI[(OpenAI API)]
  R --> D[Dedup + Classifier + Rules]
  D --> SH[(Sheet: Transactions, Pending, Rules...)]
  R --> TGOUT[Telegram sendMessage/editMessage]
  CRON[Time triggers] --> EM[pollBankEmails]
  EM --> GM[(Gmail)]
  EM --> D
  CRON --> JOBS[weeklyRecap / healthCheck / nudgeCash]
  JOBS --> SH
  JOBS --> TGOUT
```

- **Runtime model:** satu Web App (`doPost`) untuk Telegram + time-driven triggers untuk job. Semua logika di Apps Script; Sheet = database; formula saldo tetap di tab Accounts.
- **Auth:** single user. (1) URL webhook membawa `?k=<WEBHOOK_KEY>` (Apps Script `doPost` tidak bisa membaca header `X-Telegram-Bot-Api-Secret-Token`, jadi pakai query param). (2) `chat.id` / `callback_query.from.id` harus sama dengan `ALLOWED_CHAT_ID`. Gagal salah satu → return 200 kosong, catat ErrorLog `unauthorized` (tanpa isi pesan).
- **Web App deploy:** Execute as **Me**, access **Anyone** (wajib supaya Telegram bisa POST). Keamanan dari WEBHOOK_KEY + chat id.

**Key decisions:**
- **DEC-001 Apps Script, bukan n8n/serverless lain.** Alasan: gratis, 24/7, Gmail+Sheet native, satu user. Ditolak: n8n self-host (lag polling, laptop), Cloudflare Workers (perlu OAuth Google sendiri).
- **DEC-002 Proses inline di doPost, idempotent per `update_id`.** Apps Script web app membalas Telegram lewat redirect 302; Telegram bisa menganggapnya gagal dan mengirim ulang update. Mitigasi: Inbox + CacheService dedup `update_id` sebelum apa pun; `setWebhook` dengan `max_connections=1`. Ditolak: antrean + trigger per menit (lag ≥1 menit, kembali ke masalah n8n). Builder wajib cek `getWebhookInfo` setelah deploy dan catat perilakunya di DEC ini.
- **DEC-003 GPT mini berbayar** untuk teks bebas, foto, voice (pilihan Pal; Gemini gratis ditolak karena data bisa dipakai training).
- **DEC-004 Email bank tanpa AI.** Parser key-value deterministik + fixture test.
- **DEC-005 Sheet lama dipertahankan dan diperluas**, bukan file baru, supaya saldo dan riwayat T0001… lanjut.
- **DEC-006 Bot Telegram baru.** Bot lama tetap di n8n (demo Upwork) dan dipindah ke salinan Sheet; satu bot tidak bisa webhook dan polling sekaligus.
- **DEC-007 Yang ambigu ditahan di Pending, tidak ditulis ke Transactions** (kandidat dobel, struk e-wallet, baris mutasi tak terbaca). Yang cuma ragu klasifikasi (patungan) ditulis dengan default + `flag`.
- **DEC-008 Fast path tanpa AI** untuk input sederhana dan perintah, hemat token dan lebih cepat.
- **DEC-009 dan seterusnya:** ringkasannya di `docs/decisions/DECISIONS.md`, alasan lengkapnya di `docs/changes/archive/`.

## 3. Project structure

```
jejakduit/
  docs/specs/            PRD.md, APP_FLOW.md, DESIGN_SPEC.md, TECH_SPEC.md
  src/                   semua file yang di-push clasp (rootDir)
    appsscript.json      timeZone Asia/Jakarta, runtimeVersion V8, webapp config, oauthScopes
    Main.js              doPost, doGet (health ping), setup(), installTriggers()
    Router.js            dispatch update → flow (text/voice/photo/callback/command)
    Flows/               satu file per flow APP_FLOW: TextEntry.js, VoiceEntry.js, PhotoEntry.js,
                         Mutasi.js, EmailIngest.js, SelfTransfer.js, EwalletReceipt.js,
                         CashCheck.js, SplitRefund.js, CategoryLearn.js, Undo.js, Commands.js,
                         WeeklyRecap.js, HealthCheck.js, NudgeCash.js, Assistant.js,
                         PdfEntry.js, RecurringBills.js, MonthlyReport.js
    Core/                modul MURNI (tanpa API Google), di-test di Node:
                         Amount.js, DateWib.js, FastPath.js, Merchant.js, Categorize.js,
                         Dedup.js, EmailParse.js, Classify.js, Ask.js, Nature.js,
                         PdfDoc.js, Recurring.js, Report.js
    SetupDialog.js       menu JejakDuit di Sheet: Setup bot, Cek koneksi
    Infra/               Sheets.js (repo per tab, akses by header name), Telegram.js,
                         OpenAI.js, Gmail.js, Props.js, Log.js (ErrorLog), Lock.js
    Messages.js          semua string user-facing (DESIGN_SPEC §2.1)
    Fmt.js               format Rupiah/tanggal
  test/                  vitest: *.test.js untuk Core/, fixtures/ (email & transcript fiktif)
  .clasp.json            scriptId (tidak rahasia), rootDir: src
  package.json           vitest, @google/clasp
  CLAUDE.md              dibuat builder, menunjuk ke 4 dokumen
```

- **Module boundary:** `Core/` tidak boleh memanggil `SpreadsheetApp`, `UrlFetchApp`, `GmailApp`, dll. Supaya bisa jalan di Node, tiap file Core diakhiri `if (typeof module !== 'undefined') module.exports = {...}`.
- **Akses Sheet by header name**, tidak pernah by index kolom hardcode (Pal bisa nambah kolom).
- **File rawan besar:** `Router.js` (pecah per jenis update), `Messages.js` (boleh panjang, tapi satu fungsi per template).
- **Naming:** flow = nama di APP_FLOW (PascalCase file), fungsi publik camelCase, trigger handler: `pollBankEmails`, `weeklyRecap`, `healthCheck`, `nudgeCash`.

## 4. Data model

Spreadsheet existing. **Jangan ubah urutan kolom A–W di Transactions** (formula Accounts.balance memakai kolom G, H, I, J, W). Kolom baru ditambah setelah W; grid Transactions perlu diperlebar (saat ini 26 kolom).

### Transactions (existing + extended)
| col | field | type | catatan |
|---|---|---|---|
| A | id | string | `T` + 4+ digit, naik terus (`T0122`…). Dibuat di dalam lock dari id terbesar. |
| B | inbox_update_id | string | Telegram update_id; kosong untuk email |
| C | batch_id | string | `B<update_id>` atau `E<gmail msg id>` atau `S<file_unique_id>` |
| D | created_at | ISO+07:00 | |
| E | txn_date | YYYY-MM-DD (WIB) | |
| F | txn_time | HH:mm | opsional |
| G | type | enum | `expense` \| `income` \| `transfer` |
| H | amount | integer IDR | > 0 |
| I | account | enum | nama di Accounts |
| J | to_account | enum | hanya transfer |
| K | category_id | string | id di Categories; kosong untuk transfer |
| L | nature | enum | `need` \| `want` \| kosong |
| M | merchant | string | apa adanya dari sumber |
| N | note | string | |
| O | items | int | jumlah item struk |
| P | receipt_total | int | |
| Q | irregular | bool | |
| R | source | enum | `text` \| `voice` \| `photo` \| `statement` \| `email` \| `adjustment` \| `recurring` \| `pdf` (daftar belanja dan bukti transfer; mutasi PDF tetap `statement`) |
| S | recurring_id | string | |
| T | raw_input | string | teks pesan ini saja (maks 500 char), atau `email:<subject>` |
| U | tg_file_id | string | |
| V | confidence | 0–1 | 1 untuk email |
| W | status | enum | `ok` \| `void` (tetap dua nilai ini supaya formula aman) |
| X | ref_no | string | BCA Reference No / BNI Reference ID |
| Y | verified | bool | TRUE kalau dicocokkan sumber kedua atau berasal dari email |
| Z | verified_at | ISO | |
| AA | verified_by | enum | `email` \| `mutasi` \| `manual` |
| AB | flag | string | `ask_income`, `others_uncat`, `amount_checked`, dst. Kosong = beres |
| AC | email_msg_id | string | Gmail message id |

### Accounts (existing)
Tambah baris **Jago**: `opening_balance` dan `opening_date` diisi Pal dari aplikasi Jago saat cutover, `liquid=TRUE`, `is_default=FALSE`, `balance` = salin formula baris di atasnya. Nilai saldo tidak pernah ditulis bot.

### Categories (existing)
- Tambah: `income-ewallet-withdraw` | Income | E-wallet withdraw | income | | `tarik saldo, withdraw gopay, withdraw shopeepay` | TRUE.
- Tambah alias `food`: `coffee, coffe, tomoro, kopi kenangan, bakmi, bakso, steak`. (Builder boleh tambah alias lain dari histori, laporkan ke Pal.)
- `State.location_words` = `["spbu","pom","mall","plaza","stasiun","rest area"]`: kata lokasi ini kalah dari alias lain saat sama-sama cocok (kasus kopi di SPBU).

### Recurring (existing)
`id, name, type, amount, account, to_account, category_id, nature, cycle (daily|weekly|monthly|yearly), interval, day, start_date, end_date, mode (auto|ask), last_run, active`. Bot hanya menulis `last_run` dan `amount` (setelah [Ya, sama]). `batch_id` baris transaksi = `<id>-<jatuh tempo>`.

### Rules (baru)
`pattern` (merchant ternormalisasi) · `match` (`exact`\|`contains`) · `category_id` · `nature` · `type_override` (opsional, mis. `transfer`) · `source` (`correction`\|`seed`) · `hits` · `created_at` · `updated_at`. Unik per `pattern`.

### Pending (baru)
`id` (`P0001`) · `created_at` · `kind` (lihat DESIGN_SPEC §2.1, termasuk `bill_match`, `recurring_due`, `pdf_account`, `pdf_import`) · `txn_id` (opsional) · `payload_json` (kandidat transaksi, opsi tombol) · `tg_message_id` · `status` (`open`\|`resolved`\|`expired`) · `answer` · `resolved_at`.

### Inbox (existing)
Kolom tetap. `kind` tambah `voice`, `callback`, `edited`. `status`: `processing` \| `done` \| `error` \| `skipped_ewallet` \| `ignored`.

### ErrorLog (baru)
`at` · `where` (flow/fungsi) · `kind` (`openai_429`, `telegram_5xx`, `parse_email`, `unauthorized`, `lock_timeout`, …) · `message` · `update_id` · `context_json` (tanpa token/API key, teks user dipotong 200 char).

### State (existing key-value)
Pakai key lama (`timezone`, `llm_provider`, `llm_model`, `last_nudge_date`) + key baru: `stt_model`, `default_account` (BCA), `bot_language` (id), `owner_name_patterns` (JSON array regex nama Pal termasuk versi masking bank, mis. huruf diganti X), `location_words`, `llm_monthly_cap` (default 1500 panggilan), `llm_calls_<YYYY-MM>`, `last_bca_email_at`, `alert_bca_sent_at`, `last_verified_<Akun>`, `last_atm_withdrawal_at`, `recap_pending_id`, `alert_bill_<id>`.

### Validation & normalisasi (Core)
- **Amount.js:** terima `18rb`, `18k`, `18.000`, `18,5rb`, `1,2jt`, `Rp 18.000,00`, `IDR 32,000.00`. Output integer. Aturan: `rb/k` ×1.000, `jt` ×1.000.000; pemisah ribuan dideteksi dari pola (dua format bank berbeda: BCA koma-ribuan titik-desimal, BNI titik-ribuan). Hasil < 1.000 → `amount_suspicious`.
- **DateWib.js:** tanggal relatif dari `message.date` (WIB). Tanpa tahun → tahun berjalan; hasil > hari ini + 1 → tahun lalu kalau ≤ 60 hari ke belakang dari hari ini, selain itu tanya. Bulan Inggris (`Dec`) dan Indonesia (`Des`, `Agu`, `Okt`, `Mei`).
- **Merchant.js normalize:** uppercase, hapus prefix `QR `, apostrof dan tanda baca, kode angka/terminal di akhir (`DT12345`, ` 49`), spasi ganda. Contoh: `MCDONALD'S DT12345` → `MCDONALDS`.
- **Categorize.js:** urutan Rules exact → Rules contains (pattern terpanjang) → alias Categories (token match, alias terpanjang, kata di `location_words` kalah) → saran LLM (kalau ada) → `others` + `flag=others_uncat`.
- **Dedup.js:** fungsi murni `findMatches(candidate, rows)` sesuai APP_FLOW flow Dedup; mengembalikan `{kind: 'new'|'merge'|'ambiguous', matches}`.
  - `matchLines` memasangkan baris dokumen satu-lawan-satu (DEC-015). Baris `recurring` yang belum verified dicocokkan ±5 hari dan mengikuti tanggal bank saat digabung (DEC-010).
- **Nature.js:** label need/want. Makan utama dan belanja dapur need, kopi dan jajan want, Barber need, Sport want, Other kosong; kategori lain memakai `default_nature`, dan `default_nature` yang terisi di Sheet menang. Food dibagi dari kata-katanya: kata makan utama/dapur menang atas kopi/jajan; tidak ada kata yang dikenal → tebakan AI kalau pesannya memang dibaca AI → `default_nature` → need. Label yang disebut Pal menang, hanya untuk baris itu.

## 5. API & integrations

### Telegram
- Webhook: `setWebhook(url=<webapp>/exec?k=<WEBHOOK_KEY>, allowed_updates=["message","edited_message","callback_query"], max_connections=1, drop_pending_updates=true)` dipanggil dari fungsi `setup()`.
- `doPost` dengan key benar return `HtmlService` kosong (200 langsung); key salah return `ContentService` kosong. Halaman HtmlService bisa memanggil fungsi global project, jadi jangan pernah dikembalikan sebelum key dicek (B-014). Error ditangkap semua (jangan sampai throw ke Telegram).
- Kirim: `sendMessage` (parse_mode HTML, `disable_notification=true` untuk EmailBatchCard), `editMessageText`, `answerCallbackQuery`, `sendChatAction`, `getFile` + download file.
- **callback_data** (≤64 byte): `c|<txnId>` (CategoryPicker), `cg|<txnId>|<group>`, `cs|<txnId>|<catId>`, `a|<txnId>`, `as|<txnId>|<account>`, `u|<txnId>`, `ur|<txnId>` (balikin), `p|<pendingId>|<optionIndex>`.
- Retry: 429 → tunggu `retry_after`; 5xx/timeout → 2 retry (1s, 3s). Gagal → ErrorLog.

### OpenAI
- Satu wrapper `OpenAI.js`: `parseText(text, ctx)`, `parseImage(blob, caption, ctx)`, `transcribe(blob)`. Semua pakai **structured outputs (JSON schema strict)** supaya tidak ada JSON rusak.
- Gambar dikirim sebagai **base64 data URL dari blob yang sudah diunduh**. Jangan pernah kirim URL file Telegram ke OpenAI (URL itu mengandung bot token).
- Prompt konteks: tanggal hari ini WIB, akun valid, kategori aktif (id + name + alias ringkas), 50 Rules teratas, default account, aturan tahun. Instruksi: jangan menebak tahun kalau tidak terlihat; `amount` integer rupiah.
- Retry 429/5xx: 2x backoff (1s, 3s), timeout UrlFetch default. Tiap panggilan menaikkan `llm_calls_<YYYY-MM>`; lewat `llm_monthly_cap` → hanya fast path + pesan kuota.
- Schema teks punya `items`, `edits`, `queries`, dan balasan; `nature` ada di ketiganya. `Ask.ground` mencocokkan pertanyaan dan koreksi dengan kata-kata Pal (DEC-022).
- PDF: `parsePdfHead` untuk gambaran dokumen, lalu `parsePdfPages` satu panggilan per halaman lewat Responses API, 5 sekaligus, `store: false` (DEC-013).

### Gmail (EmailIngest, tanpa AI)
- Query: `from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:7d`. Email yang sudah diproses ditandai per message id di Script Property `EMAIL_SEEN_2` (B-004). `/email` memakai `Gmail.fetchSince`. Label (hanya jejak) dibuat di `setup()`: `jejakduit/processed`, `jejakduit/unparsed`.
- Ambil `getBody()` (HTML) → ubah tabel jadi baris `label | value` → parse key-value case-insensitive, toleran ada/tidaknya kolom `:`.
- **BCA "Internet Transaction Journal"** (field yang terlihat di email asli, nilai di sini fiktif):
  - Umum: `Status` (`Successful`), `Transaction Date` (`3 Dec 2026 12:15:08`, WIB), `Reference No.`, `Total Payment` (`IDR 32,000.00`).
  - QRIS: `Transaction Type = QRIS Payment`, `Payment to`, `Merchant Location`.
  - Virtual Account: `Transfer Type = Transfer to BCA Virtual Account`, `Name`, `Company/Product Name`, `Bill Total`, `Total Payment`. Company berisi GOPAY/SHOPEEPAY/OVO/DANA → `e-wallet-top-up`.
  - Transfer ke rekening lain: field diperkirakan `Transfer Type`, `Beneficiary Name`, `Beneficiary Bank`, `Transfer Amount`, `Reference No.`. **Belum dicek di email asli**: builder wajib ambil satu contoh nyata dari Gmail sebelum menulis parser ini, simpan versi fiktifnya sebagai fixture.
  - e-Wallet: `Transaction Type = e-Wallet - SHOPEEPAY`, `Amount`, `Admin Fee` → `e-wallet-top-up`. Field `Name` dan `Phone No.` berisi nomor HP; jangan disimpan.
  - Tarik tunai tanpa kartu (subject "Cash Withdrawal Successful"): `Transfer Type = Cardless - Withdraw Cash`, `Amount` → `transfer` ke Cash.
  - Abaikan field nomor kartu/rekening (Source of Fund, Customer PAN, Merchant PAN); jangan disimpan.
- **BNI wondr "Transfer berhasil!":** `Penerima` (nama di baris berikutnya, lalu `BANK • nomor`), `Tanggal` (`3-Des-2026`), `Waktu` (`09:30:12 WIB`), `Nominal` (`Rp75.000`), `Biaya admin`, `Total`, `Reference ID`. Biaya admin > 0 → baris `bank-fee` terpisah.
- Format tak dikenal → label `unparsed`, ErrorLog, item di /review. Tidak pernah menebak.

### Triggers (installTriggers)
| handler | jadwal (WIB) |
|---|---|
| `pollBankEmails` | tiap 15 menit |
| `healthCheck` | harian 09:00 |
| `nudgeCash` | harian 21:00 (juga kirim pengingat rekap Senin 20:00–21:00 kalau cash_check masih open) |
| `weeklyRecap` | Minggu 20:00 |
| `recurringBills` | harian 07:00 |
| `monthlyReport` | tanggal 1, 08:00 |

Semua handler pakai `LockService.getScriptLock().waitLock(20000)` saat menulis Sheet.

## 6. Environments, deployment & versioning

- **Script Properties (nama saja, nilai diisi manual):** `TELEGRAM_BOT_TOKEN` (secret), `OPENAI_API_KEY` (secret), `WEBHOOK_KEY` (secret, random 32 char), `ALLOWED_CHAT_ID`, `WEBAPP_URL`. Token, API key dan URL diisi lewat dialog Setup di Sheet, sisanya otomatis (B-015). Tidak ada secret di kode, State, ErrorLog, atau repo.
- **Environments:** satu production (Sheet asli). Untuk uji coba awal: salinan Sheet "JejakDuit - Dev" dengan script terpisah dan bot dev opsional; builder boleh pakai Dev dulu lalu pindah.
- **Deploy:** `clasp push` → Deploy → Manage deployments → edit deployment Web App yang sama (URL tetap) → jalankan `setup()` sekali (tab, kolom, label, triggers, setWebhook, setMyCommands).
- **Migrasi / cutover (urut):**
  1. Buat salinan Sheet untuk n8n (File → Make a copy), arahkan workflow n8n + Recurring n8n ke salinan itu. Pastikan n8n tidak lagi punya akses tulis ke Sheet asli.
  2. Tambah baris Accounts **Jago** (saldo awal dari aplikasi Jago, tanggal cutover).
  3. `setup()`: tambah kolom X–AC, tab Rules/Pending/ErrorLog, key State baru, alias/kategori baru.
  4. Opsional: seed Rules dari histori Transactions status ok yang kategorinya bukan `others`.
  5. Buat bot di BotFather, isi Script Properties, deploy, `setup()`.
  6. Uji 5 transcript di DESIGN_SPEC §4 + satu email BCA nyata.
- **Versioning:** repo git, spesifikasi di `docs/specs/` jadi sumber kebenaran; rilis di-tag `vX.Y.Z`; PATCH langsung ke builder, MINOR/MAJOR lewat CHANGE.md di `docs/changes/`.

## 7. Code standards (default, Pal belum menetapkan)

- JS V8, `const/let`, tanpa `var`; fungsi kecil; JSDoc singkat untuk fungsi publik Core.
- Semua angka uang integer rupiah.
- Semua waktu dihitung di Asia/Jakarta lewat `DateWib`.
- Tidak ada string user-facing di luar `Messages.js`.
- Format: Prettier default (2 spasi, single quote).

## 8. Testing & security scope

- **TST-1 (test-first):** `Amount`, `DateWib`, `Merchant.normalize`, `Categorize`, `Dedup.findMatches`, `EmailParse` (fixtures BCA QRIS, BCA VA, BCA transfer, BNI transfer, email non-Successful, format tak dikenal), `FastPath`.
- **TST-2 (end-to-end, manual harness `devSimulate(updateJson)` di Apps Script terhadap Sheet Dev):** TextEntry multi-item, VoiceEntry, PhotoEntry struk, Mutasi dengan 1 match + 1 baru + 1 ambigu, EmailIngest → lalu teks manual yang sama (harus merge), SelfTransfer BCA→BNI, EwalletReceipt, CashCheck, SplitRefund, Undo, duplicate update_id.
- Regresi lama wajib punya test: pesan tidak tergabung, foto overlap tidak dobel, tahun tidak 2023, kopi di SPBU = Food, transfer ke diri sendiri = transfer, `59` ditanya.
- **SEC-1 (audit sebelum rilis):** WEBHOOK_KEY + chat id check di setiap jalur (termasuk callback), tidak ada token di log/URL ke OpenAI, Sheet tetap private, Web App tidak membocorkan data lewat `doGet` (hanya "ok"), field nomor rekening/kartu dari email tidak disimpan.

## 9. Project rules for the coding AI

- **Standing references:** APP_FLOW.md (perilaku, ikuti flow persis), DESIGN_SPEC.md (semua teks bot, format angka, tombol), TECH_SPEC.md ini (struktur, skema). Cek skema Sheet asli lewat Google Sheets connector sebelum mengubah tab.
- **Jangan:**
  - Mengubah urutan/arti kolom A–W Transactions atau formula Accounts.
  - Menambah nilai `status` selain `ok`/`void`.
  - Menulis ke Transactions sebelum Dedup jalan untuk akun bank.
  - Menggabungkan teks dari update Telegram berbeda.
  - Memakai AI untuk email bank.
  - Menebak tahun atau nominal; kalau ragu → Pending/QuestionCard.
  - Menyimpan saldo, token, nomor rekening/kartu di State, ErrorLog, log, atau repo.
  - Menulis string user-facing di luar `Messages.js`.
  - Menghapus baris; selalu void.
  - Menyentuh bot lama atau workflow n8n.
