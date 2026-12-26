---
doc: DESIGN_SPEC
app: JejakDuit
tier: standard
version: 1.4.2
status: current
last_updated: 2026-12-26
last_change: changes/archive/2026-12-26-v1.3.0-need-want
variant: ux-only
---

# UX Specification — JejakDuit (UX-only variant)

Tidak ada UI visual. Produk ini dirasakan lewat **pesan bot Telegram**, tombol inline, perintah, dan isi Sheet. Semua nama surface dan flow mengikuti APP_FLOW.md.

## 1. Experience context

- **Who touches it:** Pal sendiri. Developer, paham Sheet, sering buka Telegram di HP sambil jalan. Mau nyatat dalam 3 detik, nggak mau baca paragraf.
- **Touchpoints:** chat Telegram (input, konfirmasi, pertanyaan, rekap, alert), menu perintah bot, Google Sheet (lihat data, jarang edit), Gmail label `jejakduit/*` (jejak proses email).
- **Experience principles:**
  1. **Satu pesan, satu pandangan.** Konfirmasi muat di layar HP tanpa scroll: maksimal 1 baris per transaksi + tombol.
  2. **Tanya pakai tombol, bukan ketikan.** Setiap pertanyaan punya 2–4 tombol jawaban; ngetik hanya untuk angka.
  3. **Angka selalu eksplisit.** Nominal ditulis penuh dengan pemisah ribuan (Rp18.000), tanggal kalau bukan hari ini, akun selalu.
  4. **Diam kalau nggak perlu.** Email batch dikirim silent; tidak ada "Halo!" atau basa-basi; alert hanya sekali per kejadian.
  5. **Jujur saat ragu.** Bot bilang apa yang dia nggak yakin dan apa default-nya, bukan nebak diam-diam.

## 2. Interface surface design — Bot / chat

**Bahasa & tone:** Bahasa Indonesia santai (aku/kamu), istilah teknis seperlunya, kalimat pendek, tanpa tanda seru berlebihan. Default ini bisa diubah lewat `State.bot_language` (`id` | `en`) kalau Pal mau balik ke Inggris.

**Nama:** display name bot **JejakDuit**. Username Telegram harus berakhiran "bot", usul: `@jejakduit_bot` (cek ketersediaan di BotFather; alternatif `@jejakduitpal_bot`).

**Format angka & tanggal:**
- Rupiah: `Rp18.000`, `Rp1.250.000`. Tanpa desimal. Negatif tidak dipakai; arah ditunjukkan kata (keluar/masuk/pindah).
- Tanggal: "hari ini", "kemarin", atau `9 Des`; tahun hanya kalau beda tahun (`28 Des 2025`). Jam `18:40` (24 jam, WIB).
- Parse mode: HTML Telegram (lebih aman dari MarkdownV2 untuk nama merchant dengan karakter aneh). Semua teks dinamis di-escape (`&`, `<`, `>`).

**Simbol baris (konsisten, selalu dengan kata, tidak pernah emoji saja):**
- `−` keluar (expense), `+` masuk (income), `⇄` pindah (transfer).
- Label need/want setelah kategori: "− Rp18.000 Kopi · BCA · Food · want". Tanpa label: tidak ada tambahan.
- Label sumber kecil di akhir: `· email`, `· foto`, `· suara`, `· mutasi`, `· rutin`, `· pdf`. Tanda `✓` setelah baris yang sudah verified dari sumber kedua.

### 2.1 Pesan templates (message catalog)

Semua string tinggal di satu modul `Messages` (TECH_SPEC §3). Contoh di bawah pakai nilai fiktif.

**ConfirmCard (teks, 2 item):**
```
Dicatat 2 transaksi:
− Rp5.000 Parkir · Cash · Parking / PakOgah
− Rp18.000 Kopi · Cash · Food
```
Tombol (per item kalau ≤3 item, kalau lebih: satu set tombol + "pilih baris" via /last):
`[Kategori #1] [Akun #1] [Undo #1]`

**ConfirmCard (1 item, tanggal lampau):**
```
Dicatat: − Rp25.000 Makan padang · Cash · Food · kemarin
```
`[Ganti kategori] [Ganti akun] [Undo]`

**ConfirmCard (merge dengan email):**
```
Sudah ada dari email BCA, jadi nggak aku catat dua kali.
− Rp32.000 McDonald's · BCA · Food · 12:15 ✓
```

**ConfirmCard (voice):**
```
🎙 "tadi makan bakso dua puluh ribu cash"
Dicatat: − Rp20.000 Bakso · Cash · Food
```

**ConfirmCard (struk):**
```
Struk Warung Contoh, 3 item, total Rp87.500.
Dicatat: − Rp87.500 Warung Contoh · Cash · Food
```

**EmailBatchCard (silent):**
```
3 transaksi baru dari email:
− Rp32.000 McDonald's DT · BCA · Food · 12:15
⇄ Rp250.000 BCA → BNI · transfer ke rekening sendiri
− Rp50.000 Top up GoPay · BCA · E-wallet top-up
```
Tombol: `[Ubah #1] [Ubah #2] [Ubah #3]` → membuka menu baris (Kategori / Akun / Undo).

**Mutasi summary:**
```
Mutasi BCA 4–10 Des: 18 baris.
14 sudah tercatat (✓ verified), 3 baru, 1 perlu kamu cek.
+ Rp2.000.000 Gaji · BCA · Salary
⇄ Rp500.000 BCA → Cash · tarik tunai
− Rp35.000 Kartu debit Contoh Mart · BCA · Others
```
`[Cek 1 item]` (membuka QuestionCard).

**QuestionCard templates:**
| kind | Teks | Tombol |
|---|---|---|
| `amount_suspicious` | "Rp59 kecil banget. Maksudnya Rp59.000?" | [Rp59.000] [Rp59] [Batal] |
| `possible_duplicate` | "Ada 2 transaksi Rp18.000 di BCA tanggal 11 Des. Yang dari mutasi ini sama dengan yang mana?" | [18:40 Kopi] [20:15 Kopi] [Transaksi baru] |
| `ewallet_receipt` | "Struk ini dibayar pakai GoPay ya? Top up GoPay sudah dihitung pengeluaran, jadi struk ini nggak aku catat lagi biar nggak dobel." | [Oke, jangan dicatat] [Bukan, catat] |
| `payment_method` | "Struk Rp87.500 ini bayarnya pakai apa?" | [Cash] [BCA] [BNI] [Jago] [GoPay/ShopeePay] |
| `self_transfer_target` | "Rp250.000 ke rekening atas nama kamu. Masuk ke rekening yang mana?" | [BNI] [Jago] [Koperasi SSR] [Bukan punyaku] |
| `income_type` | "Rp50.000 masuk dari Budi. Ini apa?" | [Ganti patungan] [Freelance] [Jual barang] [Lainnya] |
| `mutasi_account` | "Ini mutasi rekening mana?" | [BCA] [BNI] [Jago] |
| `cash_big_diff` | "Selisih cash Rp350.000, lumayan besar. Ada tarik tunai atau belanja besar yang belum dicatat?" | [Catat sebagai selisih] [Aku catat dulu] |
| `unreadable_row` | "1 baris mutasi nggak kebaca: '…TRSF E-BANK…'. Ketik nominal dan keterangannya, atau lewati." | [Lewati] |
| `bill_match` | "Rp5.100.000 keluar dari BCA 7 Jan. Ini tagihan KPR Contoh yang biasanya Rp5.000.000?" | [Ya, sama] [Bukan] |
| `recurring_due` | "KPR Contoh Rp5.000.000 jatuh tempo hari ini. Sudah dibayar?" | [Sudah, catat] [Lewati] |
| `pdf_account` | "PDF ini dari rekening mana?" / "Belanja di PDF ini dibayar pakai apa?" | akun / cara bayar |
| `pdf_import` | "Mutasi BCA 1–30 Nov: 84 baris. Keluar Rp…, masuk Rp…. 40 baru, 41 sudah tercatat, 3 perlu kamu cek. Jumlahnya cocok dengan total di PDF ✓". Kalau tidak cocok: "Hasil bacaku selisih Rp… dari total di PDF, jadi nggak ada yang aku catat. Kirim file asli dari bank, …" tanpa tombol | [Catat] [Batal] |

Setelah dijawab, kartu yang sama di-edit jadi hasilnya (tanpa tombol): "Oke, dicatat sebagai ganti patungan: + Rp50.000 · BCA · Split refund".

**CategoryPicker:** langkah 1 grup (`Living`, `Transport`, `Lifestyle`, `Personal`, `Growth`, `Other`, `System`, `Income`), langkah 2 kategori aktif di grup itu, 2 kolom, plus [← Grup] [Batal]. Hasil: "Oke, Kopi Contoh → Food. Lain kali otomatis."

**WeeklyRecap:**
```
Rekap minggu ini (4–10 Des)
Keluar Rp1.234.000 (minggu lalu Rp1.100.000)
Food Rp540.000 · Transport Rp300.000 · Others Rp150.000
2 hal perlu dicek, buka /review.

Biar saldonya akurat, kirim screenshot mutasi:
BCA sejak 4 Des · BNI sejak 27 Nov · Jago sejak 27 Nov

Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.
```

**Kartu tagihan rutin:** heading "Tagihan rutin hari ini", lalu ConfirmCard biasa.

**MonthlyReport:** total, selisih dengan bulan sebelumnya, 5 kategori terbesar, yang paling naik/turun, porsi tagihan rutin, 3 pengeluaran terbesar di luar tagihan rutin, tagihan bulan berjalan.

**Jawaban need/want:** "Pengeluaran want bulan ini (1–11 Des): Rp…" dan "Belum ada label: Rp… dari n transaksi, nggak ikut dihitung."

**AlertMessage:**
- BCA email: "Sudah 3 hari nggak ada email transaksi BCA. Mungkin forwarding dari Gmail yang terima email BCA putus. Cek Settings → Forwarding di akun itu. Sementara, transaksi BCA bisa lewat screenshot mutasi."
- Error berulang: "OpenAI gagal 6 kali hari ini (rate limit). Pesan yang gagal ada di /review, bisa kamu kirim ulang."
- Kuota: "Pemakaian AI bulan ini sudah 82% dari batas. Teks sederhana tetap jalan tanpa AI."

**Commands (menu BotFather, urutan ini):**
```
last - 5 transaksi terakhir
balance - saldo semua akun
summary - ringkasan bulan ini
report - laporan bulanan
bills - tagihan rutin
review - yang perlu kamu cek
cash - cek uang di dompet, contoh /cash 150rb
undo - batalkan transaksi terakhir
help - cara pakai
```

**/help:**
```
Ketik aja seperti chat:
• kopi 18rb
• parkir 5rb, makan siang 30rb bni
• kemarin bensin 50rb cash
Kirim foto struk atau screenshot mutasi, atau voice note.
Transaksi myBCA masuk sendiri dari email.
```
/help juga menyebut PDF, `/email`, dan label need/want. Teks lengkapnya di `Messages.help`.

**Unknown input / no amount:** "Aku nggak nemu nominal di situ. Contoh: kopi 18rb atau makan 25rb cash."

## 3. Onboarding & first-run experience

- **Time-to-first-success:** < 1 menit setelah deploy: /start → ketik "kopi 18rb" → ConfirmCard.
- **/start** = /help + baris status setup: "Setup: email BCA ✓ · nama pemilik ✓ · akun Jago ✓". Item yang belum siap ditulis apa yang harus diisi dan di mana (tab State / Script Properties).
- **Defaults zero-config:** akun default BCA (State `default_account`), timezone Asia/Jakarta, nature dari kategori, tahun berjalan.

## 4. Feedback, errors & states

- **Typing indicator:** kirim `sendChatAction typing` (teks) atau `upload_photo`-style `typing` (foto/voice) sebelum panggil LLM.
- **Error template:** apa yang terjadi + kenapa (kalau tahu) + apa yang bisa Pal lakukan.
  - LLM gagal: "Gagal baca pesan ini (AI lagi error). Pesanmu aman di log, kirim ulang aja beberapa menit lagi."
  - Foto bukan transaksi: "Ini bukan struk atau mutasi kayaknya. Kalau iya, kirim ulang dengan caption, misal 'struk cash'."
  - Voice terlalu panjang: "Voice note maksimal 2 menit ya. Pecah jadi beberapa."
  - Edit pesan: "Edit pesan nggak aku proses. Pakai Undo lalu kirim ulang."
  - Tombol kedaluwarsa: answerCallbackQuery "Tombol ini sudah nggak berlaku."
  - Sheet sibuk: "Sheet lagi sibuk, aku coba sekali lagi gagal. Kirim ulang ya."
- **Empty results:** /last tanpa data: "Belum ada transaksi." /review kosong: "Nggak ada yang perlu dicek. Aman."
- **Verbosity:** normal saja di chat. Detail teknis (stack, response OpenAI mentah) hanya di ErrorLog.

**Contoh transcript, happy path:**
```
Pal:  parkir 5rb, kopi 18rb
Bot:  Dicatat 2 transaksi:
      − Rp5.000 Parkir · Cash · Parking / PakOgah
      − Rp18.000 Kopi · Cash · Food
      [Kategori #1] [Akun #1] [Undo #1] …
```
**Failure 1 (nominal aneh):**
```
Pal:  potong rambut 59
Bot:  Rp59 kecil banget. Maksudnya Rp59.000?  [Rp59.000] [Rp59] [Batal]
Pal:  (tap Rp59.000)
Bot:  (kartu diedit) Dicatat: − Rp59.000 Potong rambut · BCA · Barber / selfcare
```
**Failure 2 (kemungkinan dobel):**
```
Pal:  (kirim screenshot mutasi BCA)
Bot:  Mutasi BCA 4–10 Des: 18 baris. 16 sudah tercatat ✓, 1 baru, 1 perlu kamu cek.
      [Cek 1 item]
Bot:  Ada 2 transaksi Rp18.000 di BCA tanggal 8 Des. Yang ini sama dengan yang mana?
      [12:05 Kopi] [16:30 Kopi] [Transaksi baru]
```
**Failure 3 (struk GoPay):**
```
Pal:  (foto struk, caption "gopay")
Bot:  Struk ini dibayar pakai GoPay ya? Top up GoPay sudah dihitung pengeluaran, jadi struk ini nggak aku catat lagi biar nggak dobel.
      [Oke, jangan dicatat] [Bukan, catat]
```

## 5. Consistency & vocabulary

| Konsep | Kata di bot | Nilai di Sheet |
|---|---|---|
| expense | keluar / pengeluaran | `type=expense` |
| income | masuk / pemasukan | `type=income` |
| transfer antar akun sendiri | pindah / transfer ke rekening sendiri | `type=transfer` |
| batalkan | Undo / batalkan | `status=void` |
| sudah dicocokkan sumber kedua | ✓ / sudah tercatat | `verified=TRUE` |
| pertanyaan terbuka | perlu dicek | Pending `status=open` |
| tarik tunai | tarik tunai | transfer ke `Cash` |
| selisih dompet | selisih cash | `unrecorded-cash` |

- Satu kata per aksi: selalu **Undo**/"dibatalkan", jangan campur "hapus" atau "delete".
- Nama kategori di chat pakai `Categories.name` (mis. "Food", "Transport / ojol / bensin"), bukan id.
- Nama akun persis seperti tab Accounts.

## 6. Usability review (Nielsen, diadaptasi)

- **Visibility of status:** typing indicator, ConfirmCard selalu setelah tulis berhasil, label sumber + ✓.
- **Error prevention:** nominal < 1.000 ditanya; dedup sebelum tulis; struk e-wallet ditahan; edit pesan tidak diproses diam-diam.
- **Recovery:** Undo di setiap kartu, [Balikin] 10 menit, void bukan delete.
- **Recognition over recall:** tombol untuk kategori/akun, menu perintah di BotFather.
- **Efficiency:** multi-item per pesan, fast path tanpa AI, email otomatis.
- **3 titik paling mungkin bikin macet & mitigasinya:**
  1. Lupa format nominal → LLM menerima bahasa bebas; fast path hanya optimasi.
  2. Lupa kirim mutasi → WeeklyRecap menyebut tanggal "sejak" per akun, pengingat sekali.
  3. Kategori salah terus untuk merchant aneh → CategoryLearn menyimpan Rule sekali koreksi.

## 7. Accessibility & inclusion

- Makna tidak pernah hanya dari emoji/simbol: `−/+/⇄` selalu disertai nama akun dan kategori; ✓ disertai teks "sudah tercatat" di ringkasan.
- Kalimat pendek dan polos, cocok dibaca sekilas di HP.
- Tombol berisi kata kerja/jawaban jelas, maksimal ~20 karakter supaya tidak terpotong.

## 8. Anti-generic review

- Tidak ada "Transaction recorded successfully!", "An error occurred", atau "Invalid input". Setiap pesan menyebut nominal, akun, kategori, atau langkah konkret.
- Tidak ada sapaan pembuka atau penutup basa-basi di setiap balasan.

## 9. Handoff notes for the coding AI

- Semua string di `Messages.js` (satu fungsi per template, parameter eksplisit). Tidak ada string user-facing di modul lain.
- Format Rupiah dan tanggal lewat satu helper (`fmt.rupiah`, `fmt.dateShort`).
- Setiap QuestionCard `kind` di tabel §2.1 wajib ada handler callback-nya; contoh transcript di §4 jadi test.
- Kartu yang sudah dijawab selalu di-edit (bukan kirim pesan baru) supaya chat tetap bersih.
