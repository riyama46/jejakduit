/**
 * /review (APP_FLOW Flow: Commands): open Pending + rows with a flag + unparsed bank emails,
 * each shown as a QuestionCard (re-sent; the Pending keeps pointing at the newest card).
 * Callback rv|<txnId> = [Sudah benar] on a flagged row: clears the flag.
 */
const Review = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const PDF = () => (typeof PdfEntry !== 'undefined' ? PdfEntry : require('./PdfEntry.js').PdfEntry);
  const MAX_CARDS = 8;
  /** Flags that mean "already checked", not "needs a look". */
  const DONE_FLAGS = ['amount_checked'];
  const tid_ = (r) => Number(String(r.id).slice(1)) || 0;

  /** QuestionCard for an open Pending, rebuilt from its payload. null = cannot show (unknown kind / data gone). */
  function pendingCard_(p, deps, o) {
    const pl = LG().parseJson(p.payload_json, {});
    const M = MSG();
    const c = pl.candidate;
    switch (p.kind) {
      case 'amount_suspicious': return c ? M.amountSuspicious(p.id, c.amount, c.note) : null;
      case 'possible_duplicate': {
        // Keep positions: a button's option is the index in match_ids.
        const matches = (pl.match_ids || []).map((id) => deps.store.getTransaction(id)).map((r) => (r && r.status === 'ok' ? r : null));
        return c ? M.withHeading(pl.heading, M.possibleDuplicate(p.id, c, matches, o)) : null;
      }
      case 'self_transfer_target': case 'self_transfer_source':
        return c ? M.selfTransfer(p.id, c, pl.options || [], pl.side) : null;
      case 'ewallet_receipt': return !c ? null : pl.typed ? M.ewalletEntry(p.id, pl.wallet, c.note, c.amount) : M.withHeading(pl.heading, M.ewalletReceipt(p.id, pl.wallet || 'e-wallet'));
      case 'payment_method': return c ? M.withHeading(pl.heading, M.paymentMethod(p.id, c.amount, pl.options || [], pl.typed)) : null;
      case 'income_type': {
        const row = deps.store.getTransaction(pl.txn_id || p.txn_id);
        return row && row.status === 'ok' ? M.incomeType(p.id, row) : null;
      }
      case 'bill_match': return c && pl.other ? M.billMatch(p.id, pl, o.today) : null;
      case 'recurring_due': return c ? M.billDue(p.id, c, o.today) : null;
      case 'pdf_account': case 'pdf_import': return PDF().reviewCard(p, deps);
      case 'mutasi_account': return M.mutasiAccount(p.id, pl.options || []);
      case 'unreadable_row': return M.unreadableRow(p.id, pl.raw, pl.account);
      case 'cash_big_diff': return M.cashBigDiff(p.id, pl.amount);
      case 'cash_check': return M.reviewCashAsk();
      default: return null;
    }
  }

  function command(msg, deps) {
    const ctx = deps.store.context();
    const today = D().ymd(deps.now());
    const o = LG().opts(ctx, today);
    const pend = deps.store.openPending().map((p) => ({ p, card: pendingCard_(p, deps, o) })).filter((x) => x.card);
    const pendingTxn = {};
    pend.forEach((x) => { const t = x.p.txn_id || LG().parseJson(x.p.payload_json, {}).txn_id; if (t) pendingTxn[t] = true; });
    const flagged = deps.store.transactionsSince('0000-00-00')
      .filter((r) => r.status === 'ok' && r.flag && DONE_FLAGS.indexOf(r.flag) < 0 && !pendingTxn[r.id])
      .sort((a, b) => tid_(a) - tid_(b));
    const unparsed = deps.store.unparsedEmails ? deps.store.unparsedEmails() : [];

    const items = pend.length + flagged.length;
    const total = items + unparsed.length;
    if (!total) { deps.tg.send(msg.chat_id, MSG().reviewEmpty()); return { status: 'done' }; }
    const shown = Math.min(items, MAX_CARDS);
    deps.tg.send(msg.chat_id, MSG().reviewHeader(total, shown, unparsed, today));

    let left = shown;
    pend.slice(0, left).forEach((x) => {
      const mid = deps.tg.send(msg.chat_id, x.card);
      if (x.card.keyboard) deps.store.setPendingMessage(x.p.id, mid);
    });
    left -= Math.min(pend.length, left);
    flagged.slice(0, left).forEach((r) => {
      if (r.flag === 'ask_income') {
        LG().ask('income_type', { txn_id: r.id, sender: r.merchant || '' }, msg.chat_id, deps, (pid) => MSG().incomeType(pid, r));
      } else {
        deps.tg.send(msg.chat_id, MSG().reviewFlagged(r, o));
      }
    });
    return { status: 'done' };
  }

  /** rv|<txnId>: [Sudah benar]. */
  function handle(parts, cb, deps) {
    if (parts[0] !== 'rv') return false;
    const row = deps.store.getTransaction(parts[1]);
    if (!row || row.status !== 'ok' || !row.flag) { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    deps.store.updateTransaction(row.id, { flag: '' });
    const o = LG().opts(deps.store.context(), D().ymd(deps.now()));
    deps.tg.edit(cb.chat_id, cb.message_id, MSG().reviewChecked(Object.assign({}, row, { flag: '' }), o));
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  return { command, handle };
})();

if (typeof module !== 'undefined') module.exports = { Review };
