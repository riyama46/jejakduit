/**
 * Job `nudgeCash` (APP_FLOW AtmWithdrawal step 3), daily 21:00 WIB: one nudge per ATM withdrawal
 * with no Cash expense since. On Monday it also sends the WeeklyRecap reminder (TECH_SPEC §5).
 * deps = {store, tg, now, chatId}
 */
const NudgeCash = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const R = () => (typeof Recap !== 'undefined' ? Recap : require('../Core/Recap.js').Recap);
  const WR = () => (typeof WeeklyRecap !== 'undefined' ? WeeklyRecap : require('./WeeklyRecap.js').WeeklyRecap);

  function run(deps) {
    const today = D().ymd(deps.now());
    const out = { nudged: false, reminded: false };
    if (new Date(Date.parse(today + 'T00:00:00Z')).getUTCDay() === 1) out.reminded = WR().remind(deps);

    const askingCash = deps.store.pendingByKind('cash_check').some((p) => p.status === 'open');
    if (askingCash) return out;
    const ctx = deps.store.context();
    const w = R().cashNudge(deps.store.transactionsSince(D().addDays(today, -30)), today, ctx.state.last_nudge_date);
    if (!w) return out;
    const pid = deps.store.addPending({ kind: 'cash_nudge', txn_id: w.id, payload_json: JSON.stringify({ amount: w.amount, date: w.txn_date }), created_at: D().iso(deps.now()) });
    deps.store.setPendingMessage(pid, deps.tg.send(deps.chatId, MSG().cashNudge(pid, w, today)));
    deps.store.setState('last_nudge_date', today);
    out.nudged = true;
    return out;
  }

  /** QuestionCard answer: 0 = [Cek dompet] -> cash_check Pending on the same message; 1 = [Nanti pas rekap]. */
  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'cash_nudge') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    deps.store.resolvePending(pending.id, String(option));
    if (option === 0) {
      const pid = deps.store.addPending({ kind: 'cash_check', payload_json: JSON.stringify({ source: 'nudge' }), created_at: D().iso(deps.now()) });
      deps.store.setPendingMessage(pid, cb.message_id);
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().cashAskCard());
    } else {
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().nudgeLater());
    }
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  return { run, answer };
})();

if (typeof module !== 'undefined') module.exports = { NudgeCash };
