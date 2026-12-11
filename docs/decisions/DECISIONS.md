# Decisions

Spec decisions DEC-001…DEC-008 live in docs/specs/TECH_SPEC.md §2. Build-time notes:

- **B-001 (2026-12-11) BCA transfer email format verified** from a real Gmail sample: fields `Transfer Type`, `Beneficiary Name`, `Beneficiary Bank`, `Beneficiary Account No.` (ignored), `Amount`, `Fee`, `Transfer Method`, `Remarks`, `Reference No.`. TECH_SPEC guessed `Transfer Amount`; parser accepts both. `Fee` > 0 becomes a separate `bank-fee` row (same as BNI admin fee).
- **B-002 BNI wondr layout verified**: Penerima name/bank on the two lines after the "Penerima" heading; `Tanggal` `11-Des-2026`, `Waktu` `18:09:46 WIB`.
- **B-003 Dedup verification**: only a bank source (email/mutasi) sets `verified=TRUE`; text-to-text merges only fill blanks.
- **B-004 (2026-12-11) Email "processed" tracked per message id, not by label.** Gmail threads bank mails with the same subject and labels are per thread, so `-label:jejakduit/processed` would hide new mails in an old thread. The query is `from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:7d`; handled message ids live in Script Property `EMAIL_SEEN` (10 days); labels `processed`/`unparsed` are kept as a trail. Ref_no dedup makes a re-read harmless. Dev Sheet uses labels `jejakduit-dev/*` so production still sees those mails after cutover.
- **B-005 Email fee rows** get `ref_no = <ref>-FEE` so a re-read merges instead of duplicating.
- **B-006 Receipt with unknown payment method is held in Pending** (`payment_method`), not written as Cash: it could be GoPay/ShopeePay, which would double-count the top-up (DEC-007). Answering writes the row (with Dedup) or skips it.
- **B-007 Bank-app receipts and transfer proofs reuse the Mutasi line pipeline** (Classify.fromMutasiLine + Dedup) with `source=photo`, so owner transfers, ATM and incoming money are classified the same way as in a mutasi.
- **B-008 Mutasi questions are sent right after the summary** instead of behind a [Cek n item] button (same cards, one tap less). Unreadable rows: max 3 `unreadable_row` cards per photo.
- **B-009 SplitRefund rule**: a sender Rule is saved only when Pal picks the same income type for that sender twice (resolved `income_type` Pendings); "Lainnya" never makes a Rule.
