/**
 * Flow PhotoEntry (APP_FLOW): largest photo -> GPT mini vision (structured) -> branch:
 * mutasi -> Mutasi; receipt paid by e-wallet -> EwalletReceipt; receipt -> one row (total);
 * bank_app_receipt / transfer_proof -> rows via Mutasi.processDoc(mode 'photo') + Dedup.
 */
const PhotoEntry = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const MUT = () => (typeof Mutasi !== 'undefined' ? Mutasi : require('./Mutasi.js').Mutasi);
  const CLS = () => (typeof Classify !== 'undefined' ? Classify : require('../Core/Classify.js').Classify);
  const CAT = () => (typeof Categorize !== 'undefined' ? Categorize : require('../Core/Categorize.js').Categorize);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const PAY_ACCOUNTS = ['Cash', 'BCA', 'BNI', 'Jago'];
  const EWALLET_OPTION = 'GoPay/ShopeePay';

  /** Caption beats the image hint ("bayar pakai gopay", "cash"). */
  function hint_(caption, docHint) {
    const c = String(caption || '').toLowerCase();
    if (/gopay/.test(c)) return 'gopay';
    if (/shopee ?pay/.test(c)) return 'shopeepay';
    if (/\b(cash|tunai)\b/.test(c)) return 'cash';
    if (/\b(qris|debit|bca)\b/.test(c)) return 'qris';
    return docHint || 'unknown';
  }

  /** msg = {update_id, chat_id, message_id, date, caption, photo:{file_id, file_unique_id}} */
  function handle(msg, deps) {
    const ph = msg.photo;
    const today = D().ymd(D().fromUnix(msg.date));
    if (DD().samePhoto(ph.file_unique_id, deps.store.transactionsSince(D().addDays(today, -60)))) {
      deps.tg.send(msg.chat_id, MSG().photoSeen());
      return { status: 'done' };
    }
    const ctx = deps.store.context();
    const monthKey = 'llm_calls_' + D().ymd(deps.now()).slice(0, 7);
    if (Number(ctx.state[monthKey] || 0) >= Number(ctx.state.llm_monthly_cap || 1500)) { deps.tg.send(msg.chat_id, MSG().quotaReached()); return { status: 'done' }; }
    let doc;
    try {
      deps.tg.typing(msg.chat_id);
      doc = deps.ai.parseImage(deps.tg.download(ph.file_id), msg.caption || '', { today, model: ctx.state.llm_model });
      deps.store.bumpCounter(monthKey);
    } catch (e) {
      deps.store.logError('PhotoEntry', e.kind || 'openai_error', e.message, msg.update_id, {});
      deps.tg.send(msg.chat_id, MSG().llmFailed());
      return { status: 'error', error: e.message };
    }
    const base = {
      batch_id: 'S' + ph.file_unique_id, tg_file_id: ph.file_id, inbox_update_id: String(msg.update_id),
      raw_input: String(msg.caption || '[foto]').slice(0, 500),
    };
    return fromDoc(doc, msg, deps, base, ctx);
  }

  /** Route a parsed document; PdfEntry uses it for invoices. */
  function fromDoc(doc, msg, deps, base, ctx) {
    if (!doc || doc.doc_kind === 'other') { deps.tg.send(msg.chat_id, MSG().notTransaction()); return { status: 'done' }; }
    if (doc.currency && String(doc.currency).toUpperCase() !== 'IDR') { deps.tg.send(msg.chat_id, MSG().notRupiah()); return { status: 'done' }; }
    if (doc.doc_kind === 'mutasi') return MUT().handle(doc, msg, deps, base);
    if (doc.doc_kind === 'receipt') return receipt_(doc, msg, deps, base, ctx);
    const account = doc.bank || CLS().bankAccount(msg.caption) || ctx.state.default_account || 'BCA';
    MUT().processDoc(doc, account, msg, deps, base, 'photo');
    return { status: 'done' };
  }

  function receipt_(doc, msg, deps, base, ctx) {
    const t = (doc.transactions || [])[0] || {};
    const amount = Number.isInteger(doc.total) && doc.total > 0 ? doc.total : t.amount;
    if (!Number.isInteger(amount) || amount <= 0) { deps.tg.send(msg.chat_id, MSG().noAmount()); return { status: 'done' }; }
    const date = MUT().dateOf(t, doc.year_visible, D().fromUnix(msg.date));
    if (!date) { deps.tg.send(msg.chat_id, MSG().dateUnclear(doc.merchant || 'struk')); return { status: 'done' }; }
    const summary = String(doc.items_summary || '').slice(0, 200);
    const cat = CAT().categorize({ text: [doc.merchant, summary].join(' '), merchant: doc.merchant, type: 'expense' }, {
      categories: ctx.categories, rules: ctx.rules, locationWords: LG().parseJson(ctx.state.location_words, []),
    });
    const row = Object.assign(CLS().blankRow(), base, {
      created_at: D().iso(deps.now()), txn_date: date, txn_time: t.time || '', amount, merchant: doc.merchant || '',
      note: summary || doc.merchant || 'struk', items: Number(doc.items_count) || 0, receipt_total: amount,
      category_id: cat.category_id, nature: cat.nature, flag: cat.flag || '', source: 'photo', confidence: 0.85,
    });
    const heading = MSG().receiptHeading(doc.merchant, row.items, amount).text;
    const hint = hint_(msg.caption, doc.payment_method_hint);
    const pl = { candidate: row, heading, update_id: msg.update_id };
    if (hint === 'gopay' || hint === 'shopeepay') {
      LG().ask('ewallet_receipt', pl, msg.chat_id, deps, (pid) => MSG().ewalletReceipt(pid, hint === 'gopay' ? 'GoPay' : 'ShopeePay'));
      return { status: 'done' };
    }
    if (hint === 'unknown') {
      const options = PAY_ACCOUNTS.filter((a) => ctx.accounts.indexOf(a) >= 0).concat([EWALLET_OPTION]);
      LG().ask('payment_method', Object.assign(pl, { options }), msg.chat_id, deps, (pid) => MSG().paymentMethod(pid, amount, options));
      return { status: 'done' };
    }
    row.account = hint === 'cash' ? 'Cash' : 'BCA';
    const r = settleCard_(row, heading, deps);
    const mid = deps.tg.send(msg.chat_id, r.card);
    if (r.pid) deps.store.setPendingMessage(r.pid, mid);
    return { status: 'done' };
  }

  /**
   * Dedup + write. @return {{card:Object, pid?:string}} card = heading + ConfirmCard / mergedCard /
   * possible_duplicate question (pid set: caller stores the message id once sent or edited).
   */
  function settleCard_(row, heading, deps) {
    const o = LG().opts(deps.store.context(), D().ymd(deps.now()));
    const s = LG().settle(row, deps);
    let card; let pid;
    if (s.kind === 'merge') card = LG().mergedCard(s, row, deps, o);
    else if (s.kind === 'ambiguous') {
      const q = LG().question(s, o);
      pid = deps.store.addPending({ kind: q.kind, payload_json: JSON.stringify(q.payload), created_at: D().iso(deps.now()) });
      card = q.card(pid);
    } else card = MSG().confirmCard(deps.store.appendTransactions([row]), o);
    return { card: MSG().withHeading(heading, card), pid };
  }

  /** QuestionCard answers: ewallet_receipt, payment_method. */
  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'ewallet_receipt' && pending.kind !== 'payment_method') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.answerCallback(cb.callback_id, '');
    const skip = () => {
      if (p.update_id) deps.store.inboxFinish(p.update_id, 'skipped_ewallet', '');
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().ewalletSkipped(p.typed));
    };
    if (pending.kind === 'ewallet_receipt') {
      if (option === 0) { skip(); return true; }
      const options = PAY_ACCOUNTS.filter((a) => deps.store.context().accounts.indexOf(a) >= 0);
      const pid = deps.store.addPending({ kind: 'payment_method', payload_json: JSON.stringify(Object.assign({}, p, { options })), created_at: D().iso(deps.now()) });
      deps.store.setPendingMessage(pid, cb.message_id);
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().paymentMethod(pid, p.candidate.amount, options, p.typed));
      return true;
    }
    const picked = (p.options || [])[option];
    if (!picked || picked === EWALLET_OPTION) { skip(); return true; }
    const r = settleCard_(Object.assign({}, p.candidate, { account: picked }), p.heading, deps);
    if (r.pid) deps.store.setPendingMessage(r.pid, cb.message_id);
    deps.tg.edit(cb.chat_id, cb.message_id, r.card);
    return true;
  }

  return { handle, fromDoc, answer };
})();

if (typeof module !== 'undefined') module.exports = { PhotoEntry };
