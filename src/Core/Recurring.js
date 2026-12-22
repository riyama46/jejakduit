/**
 * Recurring: schedule and matching for the Recurring tab (APP_FLOW Flow: Tagihan rutin, DEC-009..011).
 * bill = Recurring row by header; dates are YYYY-MM-DD (WIB). Pure.
 */
const Recurring = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const LATE_DAYS = 7;
  const MAX_DUE = 3;
  /** Days between the due date and the date the bank shows (weekend, holiday). */
  const REACH_DAYS = 5;
  const CYCLES = ['daily', 'weekly', 'monthly', 'yearly'];
  const GENERIC = ['', 'others', 'income-others'];
  const pad = (n) => String(n).padStart(2, '0');
  const day_ = (v) => String(v || '').slice(0, 10);
  const isDate_ = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const cycle_ = (b) => String(b.cycle || 'monthly').trim().toLowerCase();

  /** Column that keeps this bill from running, '' when it is fine. */
  function problem(b, accounts) {
    if (['expense', 'income', 'transfer'].indexOf(b.type) < 0) return 'type';
    if (!Number.isInteger(Number(b.amount)) || Number(b.amount) <= 0) return 'amount';
    if (accounts.indexOf(b.account) < 0) return 'account';
    if (b.type === 'transfer' && (accounts.indexOf(b.to_account) < 0 || b.to_account === b.account)) return 'to_account';
    if (CYCLES.indexOf(cycle_(b)) < 0) return 'cycle';
    if (!isDate_(day_(b.start_date))) return 'start_date';
    const d = Number(b.day || 1);
    if (cycle_(b) === 'monthly' && !(Number.isInteger(d) && d >= 1 && d <= 31)) return 'day';
    if (b.end_date && !isDate_(day_(b.end_date))) return 'end_date';
    return '';
  }

  /** The k-th due date counted from start_date. */
  function nth_(b, k) {
    const start = day_(b.start_date);
    const step = Math.max(1, Math.floor(Number(b.interval) || 1)) * k;
    const cycle = cycle_(b);
    if (cycle === 'daily') return D().addDays(start, step);
    if (cycle === 'weekly') return D().addDays(start, step * 7);
    const [y, m, d] = start.split('-').map(Number);
    const months = y * 12 + (m - 1) + (cycle === 'yearly' ? step * 12 : step);
    const yy = Math.floor(months / 12); const mm = (months % 12) + 1;
    const want = cycle === 'monthly' && Number(b.day) ? Number(b.day) : d;
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    return `${yy}-${pad(mm)}-${pad(Math.min(want, last))}`;
  }

  /** Due dates in [from, to], inside start_date..end_date. */
  function between_(b, from, to) {
    const out = [];
    const start = day_(b.start_date); const end = day_(b.end_date);
    for (let k = 0; k < 20000; k++) {
      const d = nth_(b, k);
      if (d > to || (end && d > end)) break;
      if (d >= from && d >= start) out.push(d);
    }
    return out;
  }

  /**
   * Due dates not handled yet. late = more than 7 days ago (asked, not written, DEC-011).
   * Without last_run (a new bill) older ones are ignored.
   * @return {{date:string, late:boolean}[]}
   */
  function due(b, today) {
    if (!truthy_(b.active)) return [];
    const last = day_(b.last_run);
    const from = last ? D().addDays(last, 1) : D().addDays(today, -LATE_DAYS);
    return between_(b, from, today).slice(-MAX_DUE).map((date) => ({ date, late: D().diffDays(today, date) > LATE_DAYS }));
  }

  /** Next due date from today on that is not handled yet; '' when the bill has ended. */
  function next(b, today) {
    const last = day_(b.last_run);
    const from = last >= today ? D().addDays(last, 1) : today;
    const years = Math.max(1, Math.floor(Number(b.interval) || 1)) + 1;
    const start = day_(b.start_date);
    return between_(b, from, D().addDays(from > start ? from : start, 366 * years))[0] || '';
  }

  /** Days a payment may be away from the due date; short cycles must not reach the next one. */
  function reach(b) { return { daily: 0, weekly: 3 }[cycle_(b)] === undefined ? REACH_DAYS : { daily: 0, weekly: 3 }[cycle_(b)]; }

  /**
   * How alike are a payment and a bill, both rows with {type, amount, category_id}?
   * 'same' = one payment, 'maybe' = ask Pal, '' = something else.
   * sure = an unknown category is good enough when the amount is exact (the bank confirms our own row).
   */
  function likeness(payment, bill, sure) {
    const a = Number(payment.amount); const b = Number(bill.amount);
    const transfer = bill.type === 'transfer';
    const sameCat = transfer || payment.category_id === bill.category_id;
    const generic = GENERIC.indexOf(String(payment.category_id || '')) >= 0;
    if (a === b) return sameCat || (sure && generic) ? 'same' : 'maybe';
    if (transfer) return '';
    const off = Math.abs(a - b) / b;
    return (sameCat && off <= 0.25) || (generic && off <= 0.1) ? 'maybe' : '';
  }

  /**
   * What to do for one due date given the Transactions around it.
   * @return {{kind:'done'|'link'|'ask'|'new', row?:Object}}
   */
  function decide(b, date, rows) {
    const away = (r) => Math.abs(D().diffDays(day_(r.txn_date), date));
    const near = rows.filter((r) => isDate_(day_(r.txn_date)) && away(r) <= reach(b));
    if (near.some((r) => r.recurring_id === b.id)) return { kind: 'done' };
    const cands = near.filter((r) => r.status === 'ok' && !r.recurring_id && r.type === b.type && r.account === b.account
      && (b.type !== 'transfer' || r.to_account === b.to_account)).sort((x, y) => away(x) - away(y));
    const same = cands.find((r) => likeness(r, b) === 'same');
    if (same) return { kind: 'link', row: same };
    const generic = (r) => GENERIC.indexOf(String(r.category_id || '')) >= 0;
    // Same amount in another known category is just another purchase here: the bill has not been seen yet.
    const maybe = cands.find((r) => likeness(r, b) === 'maybe' && (r.category_id === b.category_id || generic(r)));
    return maybe ? { kind: 'ask', row: maybe } : { kind: 'new' };
  }

  return { problem, due, next, reach, likeness, decide, REACH_DAYS };
})();

if (typeof module !== 'undefined') module.exports = { Recurring };
