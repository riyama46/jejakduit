# Deploy ke Sheet Dev (sekali, ±15 menit)

Sheet Dev: **JejakDuit - Dev** (salinan "AI Expense Logger - Ledger"). Jangan pakai Sheet produksi sampai cutover (TECH_SPEC §6).

1. **Bot dev**: BotFather → `/newbot` → simpan token. (Bot n8n lama jangan disentuh.)
2. **Chat id**: kirim pesan apa saja ke bot baru, lalu buka `https://api.telegram.org/bot<TOKEN>/getUpdates` → `message.chat.id`.
3. **Script**: buka Sheet Dev → Extensions → Apps Script. Project Settings → salin *Script ID*.
4. **clasp** (di laptop, Node 20+):
   ```
   git clone https://github.com/riyama46/jejakduit && cd jejakduit
   npm install
   npx clasp login
   cp .clasp.json.example .clasp.json   # isi scriptId
   npx clasp push -f
   ```
5. **Script Properties** (Project Settings → Script Properties): `TELEGRAM_BOT_TOKEN`, `OPENAI_API_KEY`, `WEBHOOK_KEY` (acak 32 karakter), `ALLOWED_CHAT_ID`.
6. **Deploy** → New deployment → Web app → Execute as **Me**, access **Anyone** → Deploy, izinkan akses.
7. Di editor, jalankan **`setup`** sekali. Cek log `getWebhookInfo` (catat perilakunya di DEC-002).
8. Uji: kirim `/start`, lalu `kopi 18rb`, `parkir 5rb, makan siang 30rb bni`, `potong rambut 59`. Bisa juga jalankan `devSimulate` dari editor.

Update kode berikutnya: `npx clasp push` → Deploy → Manage deployments → edit deployment yang sama → New version (URL tetap).
