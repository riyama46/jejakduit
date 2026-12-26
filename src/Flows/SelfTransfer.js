/**
 * Flow SelfTransfer (APP_FLOW): which of Pal's accounts a transfer went to (or came from).
 * QuestionCard kinds self_transfer_target (side 'to') and self_transfer_source (side 'from').
 * [Bukan punyaku] -> expense/income + CategoryPicker.
 */
const SelfTransfer = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const CL = () => (typeof CategoryLearn !== 'undefined' ? CategoryLearn : require('./CategoryLearn.js').CategoryLearn);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const OWN = ['BCA', 'BNI', 'Jago', 'Koperasi SSR'];
  const KINDS = ['self_transfer_target', 'self_transfer_source'];

  /** Accounts Pal can pick: his own, existing in Accounts, not the known side. */
  function options(row, side, accounts) {
    const known = side === 'from' ? row.to_account : row.account;
    return OWN.filter((a) => accounts.indexOf(a) >= 0 && a !== known);
  }

  /** Hold the row in Pending and ask. */
  function ask(row, side, chatId, deps, sendOpts) {
    const opts = options(row, side, deps.store.context().accounts);
    const kind = side === 'from' ? 'self_transfer_source' : 'self_transfer_target';
    return LG().ask(kind, { candidate: row, side, options: opts }, chatId, deps, (pid) => MSG().selfTransfer(pid, row, opts, side), sendOpts);
  }

  function answer(pending, option, cb, deps) {
    if (KINDS.indexOf(pending.kind) < 0) return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    const cand = p.candidate;
    const ctx = deps.store.context();
    const o = LG().opts(ctx, D().ymd(deps.now()));
    deps.store.resolvePending(pending.id, String(option));
    const picked = (p.options || [])[option];
    if (picked) {
      const row = Object.assign({}, cand, p.side === 'from' ? { account: picked } : { to_account: picked });
      const s = LG().settle(row, deps);
      if (s.kind === 'ambiguous') { // the other bank's side may already be there as a plain expense or income
        const q = LG().question(s, o);
        const pid = deps.store.addPending({ kind: q.kind, txn_id: q.payload.txn_id || '', payload_json: JSON.stringify(q.payload), created_at: D().iso(deps.now()) });
        deps.store.setPendingMessage(pid, cb.message_id);
        deps.tg.edit(cb.chat_id, cb.message_id, q.card(pid));
        deps.tg.answerCallback(cb.callback_id, '');
        return true;
      }
      const card = s.kind === 'merge' ? MSG().mergedCard(s.row, o) : MSG().confirmCard(deps.store.appendTransactions([row]), o);
      deps.tg.edit(cb.chat_id, cb.message_id, card);
      deps.tg.answerCallback(cb.callback_id, '');
      return true;
    }
    // Not Pal's own account: a normal expense (money out) or income (money in), then pick a category.
    const incoming = p.side === 'from';
    const row = Object.assign({}, cand, {
      type: incoming ? 'income' : 'expense', account: incoming ? cand.to_account : cand.account, to_account: '',
      category_id: incoming ? 'income-others' : 'others', flag: 'others_uncat', note: '',
    });
    const written = deps.store.appendTransactions([row])[0];
    return CL().handle(['c', written.id], Object.assign({}, cb, { keyboard: [] }), deps);
  }

  return { ask, answer, options, KINDS };
})();

if (typeof module !== 'undefined') module.exports = { SelfTransfer };
