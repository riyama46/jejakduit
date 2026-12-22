# JejakDuit - Handoff

Bot Telegram pencatat keuangan pribadi. Pakai pribadi saja.

## Isi folder
- PRD.md: tujuan, masalah, fitur MVP dan fase 2
- APP_FLOW.md: 17 alur (teks, foto struk, voice, email BCA/BNI, mutasi mingguan, dedup, rekap)
- DESIGN_SPEC.md: gaya balasan bot, tombol, pesan
- TECH_SPEC.md: Apps Script, skema Sheet, format email BCA/BNI, urutan migrasi

## Cara mulai build
1. Buka Claude Code, bikin repo baru (misal `jejakduit`).
2. Taruh 4 file spec di `docs/specs/` di repo itu.
3. Pilih model Sonnet 5.5, lalu tempel prompt pembuka di bawah.

## Prompt pembuka
```
Pakai vibe-coding-builder. Build JejakDuit (bot Telegram pencatat keuangan pribadi) dari spec di docs/specs/ (PRD.md, APP_FLOW.md, DESIGN_SPEC.md, TECH_SPEC.md). Stack: Google Apps Script bound ke Sheet "AI Expense Logger - Ledger", clasp, vitest untuk modul Core. Mulai dari setup repo + modul Core (Amount, DateWib, Merchant, Categorize, Dedup, EmailParse) test-first, lalu flow TextEntry. Pakai Sheet Dev (salinan) dulu sebelum produksi. Jangan sentuh bot n8n lama.
```

## Catatan sebelum build
- Belum ada contoh email BCA untuk transfer antar bank. Ambil satu contoh dulu sebelum menulis parser-nya.
- Cicilan KPR sekarang dicatat oleh n8n. Setelah bot n8n pindah ke salinan Sheet, cicilan itu tertangkap lewat mutasi mingguan sampai fitur transaksi rutin (fase 2) jadi.
- Default yang dipilih: balasan bot bahasa Indonesia, cek email tiap 15 menit, rekap Minggu 20:00, struk yang dibayar GoPay/ShopeePay tidak dicatat ulang.
