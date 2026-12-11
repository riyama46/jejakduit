# Decisions

Spec decisions DEC-001…DEC-008 live in docs/specs/TECH_SPEC.md §2. Build-time notes:

- **B-001 (2026-12-11) BCA transfer email format verified** from a real Gmail sample: fields `Transfer Type`, `Beneficiary Name`, `Beneficiary Bank`, `Beneficiary Account No.` (ignored), `Amount`, `Fee`, `Transfer Method`, `Remarks`, `Reference No.`. TECH_SPEC guessed `Transfer Amount`; parser accepts both. `Fee` > 0 becomes a separate `bank-fee` row (same as BNI admin fee).
- **B-002 BNI wondr layout verified**: Penerima name/bank on the two lines after the "Penerima" heading; `Tanggal` `11-Des-2026`, `Waktu` `18:09:46 WIB`.
- **B-003 Dedup verification**: only a bank source (email/mutasi) sets `verified=TRUE`; text-to-text merges only fill blanks.
