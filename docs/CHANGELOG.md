# Changelog

Versioning: MAJOR = direction, positioning, information architecture or breaking change; MINOR = new feature/section/page; PATCH = fix, copy, small styling.

## [Unreleased]
### Added
- Repo scaffold (clasp, vitest), specs v1.0.0 in docs/specs/.
- Core modules with tests: Amount, DateWib, Merchant, Categorize, Dedup, EmailParse, FastPath.
- Flow TextEntry (fast path + OpenAI structured outputs, Dedup, amount_suspicious / possible_duplicate QuestionCards), Commands /start /help.
- Router (auth by WEBHOOK_KEY + chat id, Inbox/Cache dedup per update_id), Apps Script infra (Sheets by header, Store, Telegram, OpenAI, ErrorLog, Lock), setup(), devSimulate().
- Tombol Kategori (CategoryPicker + Rules belajar dari koreksi), Akun (AccountPicker), Undo/Balikin, perintah /undo dan /last.
- Deploy tanpa clasp: dist/JejakDuit.gs (npm run bundle); setup() membuat WEBHOOK_KEY dan mendeteksi ALLOWED_CHAT_ID otomatis.
- docs/DEPLOY_DEV.md (5 langkah).
