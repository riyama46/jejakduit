/**
 * Recap: pure numbers for the scheduled jobs (APP_FLOW WeeklyRecap, AtmWithdrawal/nudgeCash).
 * Rows are Transactions objects; dates are YYYY-MM-DD (WIB). No IO.
 */
const Recap = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const ok_ = (r) => r.status !== 'void';
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const day_ = (r) => String(r.txn_date || '').slice(0, 10);

  /** Monday..Sunday week containing ymd. */
  function weekOf(ymd) {
    const dow = new Date(Date.parse(ymd + 'T00:00:00Z')).getUTCDay(); // 0 = Sunday
    const start = D().addDays(ymd, -((dow + 6) % 7));
    return { start, end: D().addDays(start, 6) };
  }

  /**
   * Expense stats for one week.
   * @return {{total:number, top:{category_id:string, amount:number}[], count:number, verified:number}}
   */
  function weekStats(rows, week, topN) {
    const inWeek = rows.filter((r) => ok_(r) && day_(r) >= week.start && day_(r) <= week.end);
    const exp = inWeek.filter((r) => r.type === 'expense');
    const by = {};
    exp.forEach((r) => { const k = r.category_id || 'others'; by[k] = (by[k] || 0) + Number(r.amount || 0); });
    const top = Object.keys(by).map((k) => ({ category_id: k, amount: by[k] }))
      .sort((a, b) => b.amount - a.amount || (a.category_id < b.category_id ? -1 : 1)).slice(0, topN || 5);
    return {
      total: exp.reduce((s, r) => s + Number(r.amount || 0), 0),
      top,
      count: inWeek.length,
      verified: inWeek.filter((r) => truthy_(r.verified)).length,
    };
  }

  /**
   * nudgeCash decision (APP_FLOW AtmWithdrawal step 3): latest ATM withdrawal (transfer to Cash)
   * at least 2 days old, no Cash expense since, not nudged since (lastNudge = State.last_nudge_date).
   * @return {Object|null} the withdrawal row to nudge about
   */
  function cashNudge(rows, today, lastNudge) {
    const w = rows.filter((r) => ok_(r) && r.type === 'transfer' && r.to_account === 'Cash' && r.account !== 'Cash')
      .sort((a, b) => (day_(a) + (a.txn_time || '') < day_(b) + (b.txn_time || '') ? 1 : -1))[0];
    if (!w || D().diffDays(today, day_(w)) < 2) return null;
    if (lastNudge && String(lastNudge).slice(0, 10) >= day_(w)) return null;
    const spent = rows.some((r) => ok_(r) && r.type === 'expense' && r.account === 'Cash' && day_(r) >= day_(w));
    return spent ? null : w;
  }

  return { weekOf, weekStats, cashNudge };
})();

if (typeof module !== 'undefined') module.exports = { Recap };
