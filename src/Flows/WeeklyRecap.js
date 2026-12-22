/**
 * Flow WeeklyRecap (APP_FLOW): job `weeklyRecap`, Sunday 20:00 WIB.
 * Sends the recap, asks for mutasi per bank account and opens a cash_check Pending
 * (answered by CashCheck). deps = {store, tg, now, chatId}
 */
const WeeklyRecap = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const R = () => (typeof Recap !== 'undefined' ? Recap : require('../Core/Recap.js').Recap);
  const BANKS = ['BCA', 'BNI', 'Jago'];

  function run(deps) {
    const ctx = deps.store.context();
    const today = D().ymd(deps.now());
    const week = R().weekOf(today);
    const prev = { start: D().addDays(week.start, -7), end: D().addDays(week.start, -1) };
    const rows = deps.store.transactionsSince(prev.start);
    const stats = R().weekStats(rows, week, 5);
    const prevTotal = R().weekStats(rows, prev, 5).total;

    // Older cash questions are replaced by this one.
    deps.store.pendingByKind('cash_check').filter((p) => p.status === 'open').forEach((p) => deps.store.expirePending(p.id));
    const open = deps.store.openPending().filter((p) => p.kind !== 'cash_check' && p.kind !== 'cash_nudge');
    const flagged = deps.store.transactionsSince(D().addDays(today, -60)).filter((r) => r.status !== 'void' && r.flag);
    const mutasi = BANKS.filter((a) => ctx.accounts.indexOf(a) >= 0).map((a) => ({ account: a, since: String(ctx.state['last_verified_' + a] || '').slice(0, 10) }));

    const names = {};
    ctx.categories.forEach((c) => { names[c.id] = c.name; });
    const card = MSG().weeklyRecap({ week, stats, prevTotal, review: open.length + flagged.length, mutasi, today }, { categoryName: (id) => names[id] || id });
    const pid = deps.store.addPending({ kind: 'cash_check', payload_json: JSON.stringify({ source: 'recap', week: week.start }), created_at: D().iso(deps.now()) });
    const mid = deps.tg.send(deps.chatId, card);
    deps.store.setPendingMessage(pid, mid);
    deps.store.setState('recap_pending_id', pid);
    return { pending: pid, total: stats.total };
  }

  /** Monday reminder (sent from nudgeCash): once, only while the recap's cash_check is open. */
  function remind(deps) {
    const pid = deps.store.context().state.recap_pending_id;
    const p = pid && deps.store.getPending(pid);
    if (!p || p.status !== 'open') return false;
    deps.tg.send(deps.chatId, MSG().recapReminder());
    return true;
  }

  return { run, remind };
})();

if (typeof module !== 'undefined') module.exports = { WeeklyRecap };
