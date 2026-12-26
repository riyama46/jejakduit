# Decisions

Spec decisions DEC-001…DEC-008 live in docs/specs/TECH_SPEC.md §2. Build-time notes:

- **B-001 (2026-12-11) BCA transfer email format verified** from a real Gmail sample: fields `Transfer Type`, `Beneficiary Name`, `Beneficiary Bank`, `Beneficiary Account No.` (ignored), `Amount`, `Fee`, `Transfer Method`, `Remarks`, `Reference No.`. TECH_SPEC guessed `Transfer Amount`; parser accepts both. `Fee` > 0 becomes a separate `bank-fee` row (same as BNI admin fee).
- **B-002 BNI wondr layout verified**: Penerima name/bank on the two lines after the "Penerima" heading; `Tanggal` `11-Des-2026`, `Waktu` `18:09:46 WIB`.
- **B-003 Dedup verification**: only a bank source (email/mutasi) sets `verified=TRUE`; text-to-text merges only fill blanks.
- **B-004 (2026-12-11) Email "processed" tracked per message id, not by label.** Gmail threads bank mails with the same subject and labels are per thread, so `-label:jejakduit/processed` would hide new mails in an old thread. The query is `from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:7d`; handled message ids live in Script Property `EMAIL_SEEN_2` (10 days; renamed 2026-12-22 so mails that failed before the parser fix are read again); labels `processed`/`unparsed` are kept as a trail. Ref_no dedup makes a re-read harmless. Dev Sheet uses labels `jejakduit-dev/*` so production still sees those mails after cutover.
- **B-005 Email fee rows** get `ref_no = <ref>-FEE` so a re-read merges instead of duplicating.
- **B-006 Receipt with unknown payment method is held in Pending** (`payment_method`), not written as Cash: it could be GoPay/ShopeePay, which would double-count the top-up (DEC-007). Answering writes the row (with Dedup) or skips it.
- **B-007 Bank-app receipts and transfer proofs reuse the Mutasi line pipeline** (Classify.fromMutasiLine + Dedup) with `source=photo`, so owner transfers, ATM and incoming money are classified the same way as in a mutasi.
- **B-008 Mutasi questions are sent right after the summary** instead of behind a [Cek n item] button (same cards, one tap less). Unreadable rows: max 3 `unreadable_row` cards per photo.
- **B-009 SplitRefund rule**: a sender Rule is saved only when Pal picks the same income type for that sender twice (resolved `income_type` Pendings); "Lainnya" never makes a Rule.
- **B-010 (2026-12-12) nudgeCash reads ATM withdrawals from Transactions** (`type=transfer`, `to_account=Cash`, latest one) instead of only `State.last_atm_withdrawal_at`, so withdrawals from mutasi, text, photo and email all count. "Sent once" = `State.last_nudge_date` is on/after the withdrawal date. No nudge while a `cash_check` Pending is open.
- **B-011 WeeklyRecap review line** follows DESIGN_SPEC ("N hal perlu dicek, buka /review.") as a count: open Pendings (except cash questions) + rows with a non-empty `flag` in the last 60 days. Verified count shown as "X dari Y transaksi sudah tercatat ✓". Accounts never verified show "belum pernah". A new recap expires the previous open `cash_check`; the Monday reminder is sent by the 21:00 `nudgeCash` run.
- **B-012 HealthCheck extra State key** `alert_llm_month` (LLM quota alert once per month). Foreign-row alert: rows created in the last 24 h with an unknown `source`, or `text`/`voice`/`photo` without `inbox_update_id`.
- **B-013 (2026-12-22) Two more real BCA formats**: `Transaction Type: e-Wallet - SHOPEEPAY` (treated as an e-wallet top up) and `Transfer Type: Cardless - Withdraw Cash` (transfer to Cash). Verified against real Gmail samples; fixtures are fictional.
- **B-014 doPost answers with HtmlService once the webhook key matches.** ContentService replies with a 302 to googleusercontent.com, which Telegram counts as a failure and redelivers (DEC-002). Because an HtmlService page can call global functions as the deploying user, requests without the key still get ContentService. Checked on the live Dev bot with JejakDuit > Cek koneksi on 2026-12-22; update_id dedup stays as the safety net.
- **B-015 Setup runs from a dialog in the Sheet** (menu JejakDuit). It saves the two secrets to Script Properties, checks them and the web app access, then runs `setup()`. Saved values are never sent back to the dialog.
- **B-016 owner_name_patterns is detected** from the greeting in bank mails, plus the masked and cut form BCA uses in mutasi (`R BUDXX CONXXX P`). A value already in State is never overwritten.
- **B-017 (2026-12-22) Sheet writes use plain-text cells for strings** and grow the tab when it is full. Without this, Sheets turns `18:40` into a time cell that reads back about 7 minutes off (Jakarta's 1899 offset is +07:07:12), and the Inbox tab (1004 rows) would stop accepting messages. `test/gasE2E.test.js` runs the whole bundle against simulated Google services (`test/helpers/gas.js`) to catch this kind of problem without a deploy.

Chat experience (2026-12-22), numbered UX so they do not clash with parallel work:

- **UX-1 Dates per item.** A date phrase counts for its own item and the ones after it; at the very end of the message it counts for all. On the AI path the model only copies the phrase (`date_text`); DateWib computes the date. An unreadable phrase asks, never "today".
- **UX-2 Lists use [Ubah #n]** (/last, cards with more than 3 items, mutasi). /last used to offer only Undo per row (APP_FLOW); Undo is now one tap further, next to Kategori and Akun.
- **UX-3 [Bukan, catat baru] on a merged card** for a second purchase of the same amount on the same day. Its Pending (`merge_check`) is created already resolved, because the merge stands unless Pal says otherwise; same for `edit_undo` and `edit_target`.
- **UX-4 possible_duplicate buttons** carry the position in `match_ids`; 99 = new transaction, 98 = cancel.
- **UX-5 /cash without a number** opens a `cash_check`, because tapping a command in Telegram's menu sends it at once.

Additions beyond spec v1.0, each in its own commit:

- **UX-6 Rules are learned from typed and spoken entries too** (from the note, when there is no merchant).
- **UX-7 Typed entries paid with GoPay/ShopeePay/OVO/DANA are asked first**, like receipts (DEC-007).
- **UX-8 Plain words** saldo, undo/batal, rekap, bantuan, cek cash = the command, only as the whole message.
- **UX-9 Plain-language chat (Flows/Assistant, Core/Ask).** One AI call per message returns items, edits, queries and a reply. Every figure in an answer is computed from the Sheet; a chat reply that contains a figure is dropped. Edits show before/after with [Balikin seperti semula]. The prompt now includes the last 8 transactions (date, amount, account, category, note) so "yang tadi" can be resolved; balances are never sent. The last question is kept for 30 minutes in CacheService for follow-ups.

v1.1.0 (2026-12-22), reasons and rejected alternatives in docs/changes/archive/2026-12-26-v1.1.0-recurring-monthly-report/CHANGE.md:

- **DEC-009 A recurring bill is written on its due date** and confirmed by the bank later.
- **DEC-010 An unconfirmed recurring row matches bank data up to 5 days away.** Same amount and category merges and takes the bank's date; a similar amount or unclear category is asked. Ordinary rows keep the normal Dedup rules.
- **DEC-011 Bills more than 7 days late are asked first**, at most the 3 latest due dates per bill.

v1.2.0 (2026-12-22), reasons and rejected alternatives in docs/changes/archive/2026-12-26-v1.2.0-pdf-import/CHANGE.md:

- **DEC-012 A PDF is previewed before anything is written**, with its rows added up against the totals it prints.
- **DEC-013 PDFs are read page by page through OpenAI's Responses API** (`store: false`), because one UrlFetch request ends at about 60 seconds.
- **DEC-014 Password-protected PDFs are refused**; Pal never types a bank password into the chat.
- **DEC-015 One recorded row answers at most one document line** (`Dedup.matchLines`), for screenshots too.
- **DEC-016 Older bank mails are read on request with /email**, not by widening the 15-minute job.

v1.3.0 (2026-12-22), reasons and rejected alternatives in docs/changes/archive/2026-12-26-v1.3.0-need-want/CHANGE.md:

- **DEC-017 Need/want rules approved by Pal**: main meals and groceries need, coffee and snacks want, Barber need, Sport want, Other empty.
- **DEC-018 Food is split by its words** (`Core/Nature.js`), so it also works for emails, mutasi and the fast path.
- **DEC-019 Built-in defaults for Barber and Sport**; a filled `default_nature` in the Sheet wins.
- **DEC-020 A label Pal names wins, for that row only.**
- **DEC-021 A changed category, type or note recomputes an automatic label** and keeps one Pal picked.
- **DEC-022 A question is checked against Pal's own words** (`Ask.ground`). On the live bot the model kept Food from an earlier question and read "makan" as need, and a prompt rule alone did not stop it. A label or category that is neither in the message nor carried by a real follow-up is dropped.

v1.3.0 release (2026-12-26):

- **DEC-023 The Dev Sheet became the live Sheet** (Pal's choice), renamed to "JejakDuit". Every row of the old Sheet was already in it, the bot needed no reinstall, and the n8n workflow keeps writing only to the old Sheet. Rejected: copying the data into the old Sheet, where n8n could still write the monthly KPR row.

v1.3.1 (2026-12-26):

- **DEC-024 A leftover screenshot row inside a statement's period is probably misdated.** Screenshots without a visible date were saved with the day they were read. A statement lists every line of its days, so an unconfirmed row that no line claims is paired with an unmatched line of the same amount up to 7 days away: same name and one way to pair merges and takes the bank's date, anything else is asked. Rows at the first and last day are left out, because a statement or screenshot can start mid-day. Rejected: a wider date tolerance for every line (two real purchases would merge).

v1.4.0 (2026-12-26), reasons and rejected alternatives in docs/changes/2026-12-26-v1.4.0-jago-email/CHANGE.md:

- **DEC-025 A Jago mail is dated by when it arrived and identified by its message id**, because it prints no date, reference or shop.
- **DEC-026 Reference numbers are only compared within one bank.** Both banks report a transfer between Pal's accounts, each with its own number.
- **DEC-027 A move between own accounts is never silently merged with an expense or income of the same amount**; the bot asks, and "same" turns that row into the transfer.

v1.4.1 (2026-12-26):

- **DEC-028 The AI gets a file with one page, not the whole PDF plus a page number.** On the first real statement (8 pages) every request copied nearly the whole month: rows came back up to three times, amounts were misread, and 4-5 pages ran out of time. `PdfFile.onePage` adds an update to the file that leaves one page in its page list. A PDF of several pages that cannot be split is refused instead of read twice. Changes DEC-013.
- **DEC-029 A BCA e-statement is read from its own text, without AI** (`PdfFile`, `BcaStatement`). It is accepted only when the rows reproduce the printed totals, counts and every balance to the cent; anything else goes to the AI as before. BCA locks these files against editing but they open without a password, so the original is accepted. DEC-014 stands for files that need one. Rejected: a stronger model (still guesses amounts), Drive's PDF-to-Doc conversion (new permission, loses the columns).

v1.4.2 (2026-12-26):

- **DEC-030 A statement whose rows do not match the printed totals or balances is refused**, not shown with a warning. A printed copy of the November statement came back with 61 of 85 rows right and [Catat] was still offered. Changes DEC-012 for statements; documents without totals keep the preview.

v1.4.3 (2026-12-26):

- **DEC-031 Chat corrections check the AI's choice of row against Pal's words.** The AI only saw the 8 newest rows, so naming the sender of an older one made it cancel an unrelated row. Older rows named in the message are now listed too, a row other than the named ones is asked about, and a row is cancelled only when the message asks for that.
