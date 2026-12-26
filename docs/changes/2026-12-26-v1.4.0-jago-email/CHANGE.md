---
change: v1.4.0-jago-email
app: JejakDuit
tier: standard
bump: minor
base_version: 1.3.1
status: built
date: 2026-12-26
---
# Change v1.4.0 — Email Jago dan transfer antar rekening sendiri

## Why
Pal: "yang jago dan bni setup juga ya biar kebaca" dan "kadang aku tf antar bank ku, agak tricky itu". BNI sudah terbaca sejak v1.0; Jago belum. Transfer yang dilaporkan dua bank bisa tercatat dua kali.

## Scope
- In: email Jago kartu debit dan biaya saldo kurang; pencocokan transfer antar rekening sendiri.
- Out: uang masuk dan transfer Jago lewat email (belum ada contoh emailnya di inbox Pal). Itu tetap lewat mutasi.

## Decisions
- DEC-025 — Jam email masuk dipakai sebagai tanggal dan jam transaksi Jago; id email jadi pengenalnya. · Alasan: email Jago tidak mencetak tanggal, nomor referensi, atau nama toko. · Dua email berbeda = dua transaksi, juga kalau nominalnya sama.
- DEC-026 — Nomor referensi hanya dibandingkan antar data dari bank yang sama. · Alasan: satu transfer punya nomor sendiri di tiap bank, jadi sebelumnya dianggap dua transaksi. · Yang disimpan: nomor dari email bank pengirim.
- DEC-027 — Transfer antar rekening sendiri yang nominalnya sama dengan pengeluaran/pemasukan biasa ditanya, tidak digabung diam-diam. · Dijawab sama → catatan itu berubah jadi transfer. · Ditolak: otomatis mengubah (bisa menghapus belanja yang nominalnya kebetulan sama).

## Delta: PRD
### MODIFIED
- Email bank juga mencakup Jago (noreply@jago.com): kartu debit dan biaya saldo kurang.

## Delta: APP_FLOW
### MODIFIED
- **EmailIngest.** Kartu debit Jago → `expense`, kategori `others` + flag, note "Kartu debit Jago". Biaya saldo kurang → `expense` `bank-fee`, note "Biaya saldo kurang · <toko>". Email pemberitahuan tanpa nominal → dilewati. Email Jago bernominal dengan format lain → `unparsed`.
- **Dedup.** Transfer cocok hanya kalau kedua rekeningnya sama. Transfer yang datang dari bank lain boleh beda ±1 hari dan beda nomor referensi (DEC-026). Isi saldo lalu belanja dengan nominal sama = dua catatan. Transfer lawan pengeluaran/pemasukan biasa → `possible_duplicate` (DEC-027).

## Delta: DESIGN_SPEC
### MODIFIED
- /help: "Transaksi BCA, BNI, dan kartu Jago masuk sendiri dari email."

## Delta: TECH_SPEC
### MODIFIED
- Query Gmail: tambah `noreply@jago.com`. Parser Jago membaca kalimat, bukan tabel: "made a transaction of Rp… using your Jago debit card" dan "charged a fee of Rp Rp… because the balance … insufficient for Visa transactions at <toko>".
