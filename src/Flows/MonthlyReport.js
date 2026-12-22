/**
 * Flow MonthlyReport (CHANGE v1.1.0): job `monthlyReport`, 1st of the month 08:00 WIB, for the month
 * before; and /report [bulan]. deps = {store, tg, now, chatId}
 */
const MonthlyReport = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const RP = () => (typeof Report !== 'undefined' ? Report : require('../Core/Report.js').Report);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const RB = () => (typeof RecurringBills !== 'undefined' ? RecurringBills : require('./RecurringBills.js').RecurringBills);

  function card_(ym, deps) {
    const today = D().ymd(deps.now());
    const r = RP().monthly(deps.store.transactionsSince(RP().prevMonth(ym) + '-01'), ym, today);
    // Bills still to come this month; only useful next to a recent report.
    const thisMonth = today.slice(0, 7);
    const bills = ym === thisMonth || ym === RP().prevMonth(thisMonth)
      ? RB().list(deps).filter((b) => b.type === 'expense' && b.next.slice(0, 7) === thisMonth) : [];
    return { r, card: MSG().monthlyReport(r, bills, LG().opts(deps.store.context(), today)) };
  }

  function run(deps) {
    const ym = RP().prevMonth(D().ymd(deps.now()).slice(0, 7));
    const { r, card } = card_(ym, deps);
    if (!r.count) return { sent: false };
    deps.tg.send(deps.chatId, card);
    return { sent: true, month: ym };
  }

  function command(msg, deps) {
    const today = D().ymd(deps.now());
    const ym = RP().monthArg(String(msg.text).trim().split(/\s+/).slice(1).join(' ') || 'lalu', today);
    deps.tg.send(msg.chat_id, ym ? card_(ym, deps).card : MSG().reportBadMonth());
    return { status: 'done' };
  }

  return { run, command };
})();

if (typeof module !== 'undefined') module.exports = { MonthlyReport };
