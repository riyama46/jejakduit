/**
 * Dedup: decide whether a candidate transaction is new, the same as one existing row
 * (merge), or ambiguous (ask Pal). Implements APP_FLOW "Flow: Dedup". Pure module.
 */
const Dedup = (() => {
  const RC = () => (typeof Recurring !== 'undefined' ? Recurring : require('./Recurring.js').Recurring);
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const BANK_ACCOUNTS = ['BCA', 'BNI', 'Jago'];
  const pad = (n) => String(n).padStart(2, '0');

  function ymd_(v) {
    if (v instanceof Date) {
      const d = new Date(v.getTime() + 7 * 3600 * 1000);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    }
    return String(v || '').slice(0, 10);
  }
  function dayDiff_(a, b) { return Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000; }

  /** Direction of money on `account` for a row: 'out' | 'in' | null. */
  function directionOn_(r, account) {
    if (r.type === 'transfer') return r.account === account ? 'out' : r.to_account === account ? 'in' : null;
    if (r.account !== account) return null;
    return r.type === 'income' ? 'in' : 'out';
  }

  /**
   * @param {Object} c candidate {account, to_account?, type, amount, txn_date, ref_no?, source?, direction?}
   * @param {Object[]} rows Transactions rows (objects by header)
   * @return {{kind:'new'|'merge'|'ambiguous', matches:Object[], bill?:boolean}} bill = "is this that bill?" (Ledger.question)
   */
  function findMatches(c, rows, opts) {
    const banks = (opts && opts.bankAccounts) || BANK_ACCOUNTS;
    const ok = (rows || []).filter((r) => r.status === 'ok');
    if (c.ref_no) {
      const exact = ok.find((r) => r.ref_no && String(r.ref_no) === String(c.ref_no));
      if (exact) return { kind: 'merge', matches: [exact] };
    }
    if (banks.indexOf(c.account) < 0) return { kind: 'new', matches: [] };

    const tol = c.source === 'statement' ? 1 : 0;
    const cDate = ymd_(c.txn_date);
    const cDir = c.direction || (c.type === 'income' ? 'in' : 'out');
    const sides = [c.account].concat(c.type === 'transfer' && c.to_account ? [c.to_account] : []);

    const matches = ok.filter((r) => {
      if (Number(r.amount) !== Number(c.amount)) return false;
      if (dayDiff_(ymd_(r.txn_date), cDate) > tol) return false;
      if (c.ref_no && r.ref_no && String(r.ref_no) !== String(c.ref_no)) return false;
      return sides.some((acc) => directionOn_(r, acc) !== null);
    });
    if (matches.length === 0) return matchBill_(c, ok, cDate, cDir, sides);
    if (matches.length > 1) return { kind: 'ambiguous', matches };
    const dir = directionOn_(matches[0], c.account);
    if (dir && dir !== cDir) return { kind: 'ambiguous', matches };
    return { kind: 'merge', matches };
  }

  /** A bill written on its due date and not seen by the bank yet may show up some days off (DEC-010). */
  function matchBill_(c, ok, cDate, cDir, sides) {
    const near = ok.filter((r) => r.source === 'recurring' && !truthy_(r.verified) && dayDiff_(ymd_(r.txn_date), cDate) <= RC().REACH_DAYS
      && sides.some((acc) => directionOn_(r, acc) === (acc === c.account ? cDir : 'in')))
      .sort((a, b) => dayDiff_(ymd_(a.txn_date), cDate) - dayDiff_(ymd_(b.txn_date), cDate));
    const like = (kind) => near.filter((r) => RC().likeness(c, r, true) === kind);
    const same = like('same');
    if (same.length) return { kind: same.length > 1 ? 'ambiguous' : 'merge', matches: same };
    const maybe = like('maybe').slice(0, 1);
    return maybe.length ? { kind: 'ambiguous', matches: maybe, bill: true } : { kind: 'new', matches: [] };
  }

  const blank_ = (v) => v === '' || v === null || v === undefined;

  /**
   * Fields to write on the existing row when merging. Existing values (Pal's category,
   * note) always win; only empty ref_no/merchant/txn_time/email_msg_id are filled.
   * @param {string} source 'email' | 'mutasi' | 'text' | ...
   */
  function mergePatch(existing, cand, source, nowIso) {
    const patch = {};
    ['merchant', 'txn_time', 'ref_no', 'email_msg_id'].forEach((k) => {
      if (blank_(existing[k]) && !blank_(cand[k])) patch[k] = cand[k];
    });
    const verifiedBy = source === 'statement' ? 'mutasi' : source;
    const alreadyVerified = truthy_(existing.verified);
    // Only a second *bank* source verifies a row (verified_by enum: email | mutasi | manual).
    if (!alreadyVerified && (verifiedBy === 'email' || verifiedBy === 'mutasi')) {
      Object.assign(patch, { verified: true, verified_by: verifiedBy, verified_at: nowIso });
      // Our due date was a plan; the bank's date is what happened (and what the next mutasi will show).
      if (existing.source === 'recurring' && !blank_(cand.txn_date) && ymd_(existing.txn_date) !== ymd_(cand.txn_date)) patch.txn_date = ymd_(cand.txn_date);
    }
    return patch;
  }

  /** Same Telegram photo sent twice (batch_id S<file_unique_id>). Undone rows don't count, so Pal can retry a misread photo. */
  function samePhoto(fileUniqueId, rows) {
    return (rows || []).some((r) => r.status !== 'void' && r.batch_id === 'S' + fileUniqueId);
  }

  return { findMatches, mergePatch, samePhoto, BANK_ACCOUNTS };
})();

if (typeof module !== 'undefined') module.exports = { Dedup };
