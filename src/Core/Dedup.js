/**
 * Dedup: decide whether a candidate transaction is new, the same as one existing row
 * (merge), or ambiguous (ask Pal). Implements APP_FLOW "Flow: Dedup". Pure module.
 */
const Dedup = (() => {
  const RC = () => (typeof Recurring !== 'undefined' ? Recurring : require('./Recurring.js').Recurring);
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const STRAY_DAYS = 7;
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

  /** Both sides of a move between Pal's own accounts, when the candidate is one. pair = set by Mutasi, whose line is seen from one side. */
  function pairOf_(c) { return c.pair || (c.type === 'transfer' ? { from: c.account || '', to: c.to_account || '' } : null); }

  /** Which bank issued the row's ref_no: a transfer is reported by both banks, each with its own number (DEC-026). */
  function refBank_(r) {
    if (r.type !== 'transfer' || r.email_msg_id) return r.account; // bank mails only report money going out
    return /^transfer dari /i.test(String(r.note || '')) ? r.to_account : r.account;
  }
  const otherSide_ = (c, r) => r.type === 'transfer' && refBank_(r) !== refBank_(c);

  /**
   * Can candidate and row be the same money? 'no' | 'ok' | 'ask'. Amount and date are checked by the caller.
   * A move between own accounts is not a purchase of the same amount, and two moves need the same two accounts.
   */
  function fit_(c, r) {
    if (c.email_msg_id && r.email_msg_id && c.email_msg_id !== r.email_msg_id) return 'no'; // every bank mail is its own transaction
    if (c.ref_no && r.ref_no && String(c.ref_no) !== String(r.ref_no) && !otherSide_(c, r)) return 'no';
    const pair = pairOf_(c);
    const sure = truthy_(r.verified) || r.source === 'statement';
    if (r.type === 'transfer') {
      if (pair) {
        const differs = (a, b) => a && b && a !== b;
        if (differs(pair.from, r.account) || differs(pair.to, r.to_account)) return sure ? 'no' : 'ask';
        return 'ok';
      }
      const wrongWay = directionOn_(r, c.account) !== (c.direction || (c.type === 'income' ? 'in' : 'out'));
      return wrongWay && sure && (c.source === 'email' || c.source === 'statement') ? 'no' : 'ok';
    }
    if (!pair || !pair.from || !pair.to) return 'ok';
    return directionOn_(r, pair.from) === 'out' || directionOn_(r, pair.to) === 'in' ? 'ask' : 'no';
  }

  /**
   * @param {Object} c candidate {account, to_account?, type, amount, txn_date, ref_no?, source?, direction?, email_msg_id?, pair?}
   * @param {Object[]} rows Transactions rows (objects by header)
   * @return {{kind:'new'|'merge'|'ambiguous', matches:Object[], bill?:boolean}} bill = "is this that bill?" (Ledger.question)
   */
  function findMatches(c, rows, opts) {
    const banks = (opts && opts.bankAccounts) || BANK_ACCOUNTS;
    const ok = (rows || []).filter((r) => r.status === 'ok');
    if (c.ref_no) {
      const exact = ok.find((r) => r.ref_no && String(r.ref_no) === String(c.ref_no));
      if (exact) return { kind: 'merge', matches: [exact] };
    } else if (c.email_msg_id) { // Jago mails carry no reference: the mail itself is the reference
      const again = ok.find((r) => r.email_msg_id === c.email_msg_id && Number(r.amount) === Number(c.amount));
      if (again) return { kind: 'merge', matches: [again] };
    }
    if (banks.indexOf(c.account) < 0) return { kind: 'new', matches: [] };

    const tol = c.source === 'statement' ? 1 : 0;
    const cDate = ymd_(c.txn_date);
    const cDir = c.direction || (c.type === 'income' ? 'in' : 'out');
    const pair = pairOf_(c) || {};
    const sides = [c.account, pair.from, pair.to].filter((a, i, all) => a && all.indexOf(a) === i);

    const matches = ok.filter((r) => {
      if (Number(r.amount) !== Number(c.amount)) return false;
      if (dayDiff_(ymd_(r.txn_date), cDate) > tol) return false;
      // Two statement lines on different days are two transactions; ±1 day is for email and typed rows.
      if (c.source === 'statement' && ymd_(r.txn_date) !== cDate && !otherSide_(c, r) && (r.source === 'statement' || r.verified_by === 'mutasi')) return false;
      return sides.some((acc) => directionOn_(r, acc) !== null) && fit_(c, r) !== 'no';
    });
    if (matches.length === 0) return matchBill_(c, ok, cDate, cDir, sides);
    if (matches.length > 1) return { kind: 'ambiguous', matches };
    if (fit_(c, matches[0]) === 'ask') return { kind: 'ambiguous', matches };
    const dir = directionOn_(matches[0], c.account);
    if (dir && dir !== cDir) return { kind: 'ambiguous', matches };
    return { kind: 'merge', matches };
  }

  /**
   * All lines of one document at once, so that one row is never the answer to two lines: a statement with
   * two Rp18.000 on a day and one of them recorded gives one merge and one new row.
   * @return {{kind, matches, bill?}[]} same order as cands
   */
  function matchLines(cands, rows, opts) {
    const banks = (opts && opts.bankAccounts) || BANK_ACCOUNTS;
    const out = cands.map(() => null);
    const taken = {};
    const free = () => (rows || []).filter((r) => !taken[r.id]);
    const take = (i, res) => { out[i] = res; if (res.kind === 'merge') taken[res.matches[0].id] = true; };
    const dirOf = (c) => c.direction || (c.type === 'income' ? 'in' : 'out');
    // Same reference first, then same day + amount + direction when every such row has its own line.
    cands.forEach((c, i) => {
      const hit = c.ref_no && free().find((r) => r.status === 'ok' && String(r.ref_no || '') === String(c.ref_no));
      if (hit) take(i, { kind: 'merge', matches: [hit] });
    });
    const groups = {};
    cands.forEach((c, i) => {
      if (!out[i] && banks.indexOf(c.account) >= 0) { const k = [c.account, ymd_(c.txn_date), dirOf(c), Number(c.amount)].join('|'); (groups[k] = groups[k] || []).push(i); }
    });
    Object.keys(groups).forEach((k) => {
      const c = cands[groups[k][0]];
      const same = free().filter((r) => r.status === 'ok' && Number(r.amount) === Number(c.amount) && ymd_(r.txn_date) === ymd_(c.txn_date)
        && directionOn_(r, c.account) === dirOf(c) && groups[k].some((i) => fit_(cands[i], r) === 'ok'));
      if (same.length > groups[k].length) return;
      // A move between own accounts goes to a transfer row first, a purchase to a purchase row.
      const pick = (r, alike) => groups[k].find((i) => !out[i] && fit_(cands[i], r) === 'ok' && (!alike || !!pairOf_(cands[i]) === (r.type === 'transfer')));
      [true, false].forEach((alike) => same.filter((r) => !taken[r.id]).forEach((r) => {
        const i = pick(r, alike);
        if (i !== undefined) take(i, { kind: 'merge', matches: [r] });
      }));
    });
    cands.forEach((c, i) => { if (!out[i]) take(i, findMatches(c, free(), opts)); });
    matchStrays_(cands, out, free);
    return out;
  }

  /**
   * Rows read from a screenshot can carry a wrong date (it showed none). A statement lists every line of its
   * days, so such a row strictly inside its period that no line claimed is probably the same transaction as an
   * unmatched line of that amount a few days off. Same name and only one way to pair them: merge, else ask (DEC-024).
   */
  function matchStrays_(cands, out, free) {
    const days = cands.filter((c) => c.source === 'statement').map((c) => ymd_(c.txn_date)).sort();
    if (!days.length) return;
    const strays = free().filter((r) => isStray_(r) && ymd_(r.txn_date) > days[0] && ymd_(r.txn_date) < days[days.length - 1]);
    const open = [];
    cands.forEach((c, i) => {
      if (out[i].kind !== 'new' || c.source !== 'statement') return;
      const dir = c.direction || (c.type === 'income' ? 'in' : 'out');
      const near = strays.filter((r) => Number(r.amount) === Number(c.amount) && directionOn_(r, c.account) === dir
        && dayDiff_(ymd_(r.txn_date), ymd_(c.txn_date)) <= STRAY_DAYS);
      if (near.length) open.push({ i, near, named: near.filter((r) => sameName_(c, r)) });
    });
    const claims = (r) => open.filter((o) => o.named.indexOf(r) >= 0).length;
    const merged = open.filter((o) => o.named.length === 1 && claims(o.named[0]) === 1);
    const used = merged.map((o) => o.named[0]);
    merged.forEach((o) => { out[o.i] = { kind: 'merge', matches: o.named }; });
    open.filter((o) => merged.indexOf(o) < 0).forEach((o) => {
      const left = o.near.filter((r) => used.indexOf(r) < 0);
      if (left.length) out[o.i] = { kind: 'ambiguous', matches: left };
    });
  }

  /** Read from a screenshot and never confirmed by the bank, so its date may be a guess. */
  const isStray_ = (r) => r.status === 'ok' && r.source === 'statement' && !truthy_(r.verified);

  /** At least half of the row's name words appear in the statement line; one wrong letter is a misread. */
  function sameName_(c, r) {
    const words = (s) => String(s || '').toUpperCase().replace(/['’`]/g, '').split(/[^A-Z0-9]+/).filter((w) => w.length > 2 && /[A-Z]/.test(w));
    const line = words([c.merchant, c.note].filter(Boolean).join(' '));
    const name = words(r.merchant || r.note);
    return name.length > 0 && name.filter((w) => line.some((x) => alike_(w, x))).length * 2 >= name.length;
  }
  function alike_(a, b) {
    if (a === b) return true;
    if (a.length < 5 || a.length !== b.length) return false;
    return a.split('').filter((ch, i) => ch !== b[i]).length === 1;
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
    // Pal said this expense/income is the move between his accounts: it becomes that move (findMatches always asks first).
    if (cand.type === 'transfer' && cand.account && cand.to_account && existing.type !== 'transfer' && existing.source !== 'recurring') {
      Object.assign(patch, { type: 'transfer', account: cand.account, to_account: cand.to_account, category_id: '', nature: '', flag: '' });
    }
    // The sending bank's mail owns the reference, also when the receiving bank's statement came first.
    if (cand.email_msg_id && !blank_(cand.ref_no) && !blank_(existing.ref_no) && blank_(existing.email_msg_id) && otherSide_(cand, existing)) patch.ref_no = cand.ref_no;
    const verifiedBy = source === 'statement' ? 'mutasi' : source;
    const alreadyVerified = truthy_(existing.verified);
    // Only a second *bank* source verifies a row (verified_by enum: email | mutasi | manual).
    if (!alreadyVerified && (verifiedBy === 'email' || verifiedBy === 'mutasi')) {
      Object.assign(patch, { verified: true, verified_by: verifiedBy, verified_at: nowIso });
      // Our due date was a plan; the bank's date is what happened (and what the next mutasi will show).
      if (existing.source === 'recurring' && !blank_(cand.txn_date) && ymd_(existing.txn_date) !== ymd_(cand.txn_date)) patch.txn_date = ymd_(cand.txn_date);
    }
    if (source === 'statement' && isStray_(existing) && !blank_(cand.txn_date) && ymd_(existing.txn_date) !== ymd_(cand.txn_date)) {
      Object.assign(patch, { txn_date: ymd_(cand.txn_date), txn_time: cand.txn_time || '' });
    }
    return patch;
  }

  /** Same Telegram photo sent twice (batch_id S<file_unique_id>). Undone rows don't count, so Pal can retry a misread photo. */
  function samePhoto(fileUniqueId, rows) {
    return (rows || []).some((r) => r.status !== 'void' && r.batch_id === 'S' + fileUniqueId);
  }

  return { findMatches, matchLines, mergePatch, samePhoto, BANK_ACCOUNTS };
})();

if (typeof module !== 'undefined') module.exports = { Dedup };
