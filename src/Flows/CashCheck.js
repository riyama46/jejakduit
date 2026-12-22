/**
 * Flow CashCheck (APP_FLOW): /cash <angka>, a bare number answering an open cash_check Pending
 * (WeeklyRecap / [Cek dompet]), and the cash_big_diff QuestionCard.
 * diff = Cash balance in Accounts (formula) − money in the wallet; > 0 expense, < 0 income,
 * category unrecorded-cash, source adjustment. |diff| > Rp200.000 asks first.
 */
const CashCheck = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const RP = () => (typeof Report !== 'undefined' ? Report : require('../Core/Report.js').Report);
  const AM = () => (typeof Amount !== 'undefined' ? Amount : require('../Core/Amount.js').Amount);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const CASH = 'Cash';

  /** "150rb" -> 150000, "0" -> 0, anything else -> null. */
  function parseCount(text) {
    const s = String(text || '').trim();
    if (/^(rp\.?\s*)?0+$/i.test(s)) return 0;
    const r = AM().parse(s);
    return r ? r.amount : null;
  }

  function recordedCash_(deps) {
    const acc = deps.store.balances().find((a) => String(a.account) === CASH);
    return acc ? Math.round(Number(acc.balance) || 0) : null;
  }

  function adjustmentRow_(d, src, deps) {
    const now = deps.now();
    return {
      inbox_update_id: src.update_id ? String(src.update_id) : '', batch_id: src.update_id ? 'B' + src.update_id : '',
      created_at: D().iso(now), txn_date: D().ymd(now), txn_time: D().hm(now),
      type: d.type, amount: d.amount, account: CASH, to_account: '', category_id: 'unrecorded-cash', nature: '',
      merchant: '', note: MSG().cashAdjustmentNote(), items: 0, receipt_total: '', irregular: false,
      source: 'adjustment', recurring_id: '', raw_input: String(src.text || '').slice(0, 500), tg_file_id: '',
      confidence: 1, status: 'ok', ref_no: '', verified: false, verified_at: '', verified_by: '', flag: '', email_msg_id: '',
    };
  }

  /** Write the adjustment and return the card (heading + ConfirmCard), or Pas when diff is 0. */
  function write_(recorded, counted, src, deps) {
    const d = RP().cashDiff(recorded, counted);
    if (!d.type) return MSG().cashMatch();
    const written = deps.store.appendTransactions([adjustmentRow_(d, src, deps)]);
    const o = LG().opts(deps.store.context(), D().ymd(deps.now()));
    return MSG().withHeading(MSG().cashHeading(recorded, counted), MSG().confirmCard(written, o));
  }

  /**
   * Compare the wallet with the recorded Cash balance. src = {update_id, text} of the message.
   * Resolves every open cash_check Pending with answer = counted.
   */
  function check(counted, chatId, deps, src) {
    // "150" almost always means 150rb. "Rp150" is taken literally.
    if (counted > 0 && counted < 1000 && !/rp/i.test((src && src.text) || '')) {
      deps.tg.send(chatId, MSG().cashSmall(counted));
      return { status: 'done' };
    }
    deps.store.openPending().filter((p) => p.kind === 'cash_check').forEach((p) => deps.store.resolvePending(p.id, String(counted)));
    const recorded = recordedCash_(deps);
    if (recorded === null) { deps.tg.send(chatId, MSG().cashNoAccount()); return { status: 'done' }; }
    const d = RP().cashDiff(recorded, counted);
    if (d.big) {
      LG().ask('cash_big_diff', { counted, recorded, amount: d.amount, update_id: (src && src.update_id) || '', text: (src && src.text) || '' }, chatId, deps,
        (pid) => MSG().cashBigDiff(pid, d.amount));
      return { status: 'done' };
    }
    deps.tg.send(chatId, write_(recorded, counted, src || {}, deps));
    return { status: 'done' };
  }

  /** /cash <angka> */
  function command(msg, deps) {
    const arg = String(msg.text).trim().split(/\s+/).slice(1).join(' ');
    if (!arg) { // tapped from the menu: ask, the next bare number answers it
      const open = deps.store.openPending().find((p) => p.kind === 'cash_check');
      const pid = open ? open.id : deps.store.addPending({ kind: 'cash_check', payload_json: JSON.stringify({ source: 'command' }), created_at: D().iso(deps.now()) });
      deps.store.setPendingMessage(pid, deps.tg.send(msg.chat_id, MSG().reviewCashAsk()));
      return { status: 'done' };
    }
    const counted = parseCount(arg);
    if (counted === null) { deps.tg.send(msg.chat_id, MSG().cashUsage()); return { status: 'done' }; }
    return check(counted, msg.chat_id, deps, msg);
  }

  /** TextEntry step 3: a bare number while a cash_check Pending is open. @return result or null */
  function textAnswer(msg, deps) {
    const counted = parseCount(msg.text);
    if (counted === null) return null;
    if (!deps.store.openPending().some((p) => p.kind === 'cash_check')) return null;
    return check(counted, msg.chat_id, deps, msg);
  }

  /** cash_big_diff: 0 = record as difference (recomputed against the current balance), 1 = record the missing ones first. */
  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'cash_big_diff') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.answerCallback(cb.callback_id, '');
    if (option !== 0) { deps.tg.edit(cb.chat_id, cb.message_id, MSG().cashLater()); return true; }
    const recorded = recordedCash_(deps);
    if (recorded === null) { deps.tg.edit(cb.chat_id, cb.message_id, MSG().cashNoAccount()); return true; }
    deps.tg.edit(cb.chat_id, cb.message_id, write_(recorded, Number(p.counted) || 0, { update_id: p.update_id, text: p.text }, deps));
    return true;
  }

  return { parseCount, check, command, textAnswer, answer };
})();

if (typeof module !== 'undefined') module.exports = { CashCheck };
