/**
 * Flow Mutasi (APP_FLOW) + SplitRefund answers. Also used by PhotoEntry for bank-app receipts and
 * transfer proofs (mode 'photo') and by PdfEntry: each line goes through Classify + Dedup, then write or ask.
 * doc = OpenAI.parseImage result; base = {batch_id, tg_file_id, inbox_update_id, raw_input}.
 */
const Mutasi = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const CLS = () => (typeof Classify !== 'undefined' ? Classify : require('../Core/Classify.js').Classify);
  const ST = () => (typeof SelfTransfer !== 'undefined' ? SelfTransfer : require('./SelfTransfer.js').SelfTransfer);
  const MER = () => (typeof Merchant !== 'undefined' ? Merchant : require('../Core/Merchant.js').Merchant);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const BANKS = ['BCA', 'BNI', 'Jago'];
  const INCOME_CATS = ['income-split-refund', 'income-freelance', 'income-sales', 'income-others'];
  const MAX_UNREADABLE_CARDS = 3;
  const MAX_ROWS_PER_CARD = 20;
  const MAX_QUESTIONS = 5;
  /** Account/card numbers never reach the Sheet (SEC-1): long digit runs in free text are masked. */
  const mask_ = (s) => String(s || '').replace(/\d[\d -]{6,}\d/g, (m) => '••' + m.replace(/\D/g, '').slice(-3));

  /** Day/month(/year) of a line -> 'YYYY-MM-DD' or null when unclear. Year only when printed. */
  function dateOf(t, yearVisible, msgDate) {
    if (!t.day || !t.month) return D().ymd(msgDate);
    const r = D().resolve({ day: t.day, month: t.month, year: yearVisible && t.year ? t.year : undefined }, msgDate);
    return r.ask ? null : r.date;
  }

  /** Entry from PhotoEntry for doc_kind=mutasi. */
  function handle(doc, msg, deps, base) {
    const account = doc.bank || CLS().bankAccount(msg.caption);
    if (!account) {
      const options = BANKS.filter((b) => deps.store.context().accounts.indexOf(b) >= 0);
      LG().ask('mutasi_account', { doc, base, chat_id: msg.chat_id, date: msg.date, options }, msg.chat_id, deps,
        (pid) => MSG().mutasiAccount(pid, options));
      return { status: 'done' };
    }
    processDoc(doc, account, msg, deps, base, 'mutasi');
    return { status: 'done' };
  }

  /**
   * What processDoc would do with every line, without writing anything. mode:
   * 'mutasi' = statement lines (they verify what is recorded, PEND is skipped),
   * 'photo' = bank-app receipt / transfer proof, 'list' = purchases or transfers from a PDF.
   */
  function plan(doc, account, msg, deps, base, mode) {
    const ctx = deps.store.context();
    const msgDate = D().fromUnix(msg.date);
    const nowIso = D().iso(deps.now());
    const cctx = {
      categories: ctx.categories, rules: ctx.rules, locationWords: LG().parseJson(ctx.state.location_words, []),
      ownerPatterns: CLS().ownerPatterns(ctx.state.owner_name_patterns), account, batchId: base.batch_id, nowIso, fileId: base.tg_file_id,
    };
    const info = { account, mode, total: 0, verified: 0, moved: 0, fresh: 0, ask: 0, skipped: 0, unreadable: 0, from: '', to: '', in: 0, out: 0 };
    const toWrite = []; const merged = []; const questions = []; const unreadable = []; const items = [];

    (doc.transactions || []).forEach((t) => {
      info.total++;
      if (mode === 'mutasi' && t.pending) { info.skipped++; return; }
      const date = dateOf(t, doc.year_visible, msgDate);
      if (!t.readable || !Number.isInteger(t.amount) || t.amount <= 0 || !date) { info.unreadable++; unreadable.push(mask_(t.raw || t.description)); return; }
      if (!info.from || date < info.from) info.from = date;
      if (!info.to || date > info.to) info.to = date;
      info[t.direction === 'in' ? 'in' : 'out'] += t.amount;
      const line = { direction: t.direction, amount: t.amount, txn_date: date, txn_time: t.time || '', description: mask_(t.description), counterparty: mask_(t.counterparty), ref_no: t.ref_no || '' };
      const c = CLS().fromMutasiLine(line, cctx);
      const row = Object.assign(c.row, { inbox_update_id: base.inbox_update_id, raw_input: base.raw_input || c.row.raw_input });
      if (mode !== 'mutasi') Object.assign(row, { source: mode === 'photo' ? 'photo' : 'pdf', confidence: 0.85 });
      items.push({ row, ask: c.ask, probe: { account, type: t.direction === 'in' ? 'income' : 'expense', direction: t.direction, to_account: '', pair: row.type === 'transfer' ? { from: row.account, to: row.to_account } : null } });
    });

    // A PDF sent twice must not repeat its rows, also on Cash.
    const dopts = mode === 'list' ? { bankAccounts: BANKS.concat([account]) } : undefined;
    LG().matchAll(items, deps, dopts).forEach((s, i) => {
      const { row, ask } = items[i];
      if (s.kind === 'merge') { info.verified++; if (s.before.source === 'statement' && s.patch.txn_date) info.moved++; merged.push(s); return; }
      if (s.kind === 'ambiguous') { info.ask++; questions.push({ kind: 'match', row, s }); return; }
      if (ask === 'self_transfer_target' || ask === 'self_transfer_source') { info.ask++; questions.push({ kind: ask, row }); return; }
      if (ask === 'income_type') info.ask++;
      info.fresh++;
      toWrite.push({ row, ask });
    });
    return { info, toWrite, merged, questions, unreadable };
  }

  /** Carry out plan() and report. base.many (PDF): only the first questions are sent, the rest wait in /review. */
  function processDoc(doc, account, msg, deps, base, mode) {
    const { info, toWrite, merged, questions, unreadable } = plan(doc, account, msg, deps, base, mode);
    const o = LG().opts(deps.store.context(), D().ymd(deps.now()));
    // Rows first: if the run dies halfway, sending the file again recognises them.
    const written = toWrite.length ? deps.store.appendTransactions(toWrite.map((x) => x.row)) : [];
    const patches = merged.filter((s) => Object.keys(s.patch).length).map((s) => ({ id: s.row.id, patch: s.patch }));
    if (patches.length) deps.store.updateTransactions(patches);
    written.forEach((w, i) => { if (toWrite[i].ask === 'income_type') questions.push({ kind: 'income_type', row: w }); });

    if (mode === 'photo') {
      if (written.length) deps.tg.send(msg.chat_id, MSG().confirmCard(written, o));
      merged.forEach((s) => deps.tg.send(msg.chat_id, MSG().mergedCard(s.row, o)));
      if (!written.length && !merged.length && !questions.length) deps.tg.send(msg.chat_id, MSG().notTransaction());
    } else {
      // Catching up on an old month must not move "verified until" back.
      const key = 'last_verified_' + account;
      if (mode === 'mutasi' && info.to && !(String(deps.store.context().state[key] || '') > info.to)) deps.store.setState(key, info.to);
      deps.tg.send(msg.chat_id, MSG().mutasiSummary(info, written.slice(0, MAX_ROWS_PER_CARD), o));
      for (let i = MAX_ROWS_PER_CARD; i < written.length; i += MAX_ROWS_PER_CARD) deps.tg.send(msg.chat_id, MSG().mutasiRows(written.slice(i, i + MAX_ROWS_PER_CARD), o));
    }
    const now = base.many ? MAX_QUESTIONS : questions.length;
    questions.slice(0, now).forEach((q) => ask_(q, msg.chat_id, deps, o));
    // Income rows are already written with a flag that /review lists, so only the others need a Pending.
    questions.slice(now).filter((q) => q.kind !== 'income_type').forEach((q) => ask_(q, msg.chat_id, deps, o, false));
    if (questions.length > now) deps.tg.send(msg.chat_id, MSG().moreInReview(questions.length - now));
    unreadable.slice(0, MAX_UNREADABLE_CARDS).forEach((raw) => {
      LG().ask('unreadable_row', { raw: String(raw || '').slice(0, 80), account }, msg.chat_id, deps, (pid) => MSG().unreadableRow(pid, raw, account));
    });
    return { info, written };
  }

  function ask_(q, chatId, deps, o, sendOpts) {
    if (q.kind === 'match') {
      const m = LG().question(q.s, o);
      LG().ask(m.kind, m.payload, chatId, deps, m.card, sendOpts);
    } else if (q.kind === 'income_type') {
      LG().ask('income_type', { txn_id: q.row.id, sender: q.row.merchant || '' }, chatId, deps, (pid) => MSG().incomeType(pid, q.row), sendOpts);
    } else {
      ST().ask(q.row, q.kind === 'self_transfer_source' ? 'from' : 'to', chatId, deps, sendOpts);
    }
  }

  /** QuestionCard answers: mutasi_account, income_type (SplitRefund), unreadable_row. */
  function answer(pending, option, cb, deps) {
    if (['mutasi_account', 'income_type', 'unreadable_row'].indexOf(pending.kind) < 0) return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.answerCallback(cb.callback_id, '');
    if (pending.kind === 'unreadable_row') { deps.tg.edit(cb.chat_id, cb.message_id, MSG().skippedRow()); return true; }
    if (pending.kind === 'mutasi_account') {
      const account = (p.options || [])[option];
      if (!account) return true;
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().mutasiAccountPicked(account));
      processDoc(p.doc, account, { chat_id: cb.chat_id, date: p.date }, deps, p.base, 'mutasi');
      return true;
    }
    // income_type
    const row = deps.store.getTransaction(p.txn_id);
    const cat = INCOME_CATS[option];
    if (!row || row.status !== 'ok' || !cat) { deps.tg.edit(cb.chat_id, cb.message_id, MSG().skippedRow()); return true; }
    deps.store.updateTransaction(row.id, { category_id: cat, flag: '' });
    const o = LG().opts(deps.store.context(), D().ymd(deps.now()));
    deps.tg.edit(cb.chat_id, cb.message_id, MSG().incomeTypeDone(Object.assign({}, row, { category_id: cat }), option, o));
    learnSender_(p.sender, cat, String(option), pending.id, deps);
    return true;
  }

  /** Rule sender -> category only after Pal picks the same answer twice for that sender. */
  function learnSender_(sender, cat, answer, pendingId, deps) {
    const pattern = MER().normalize(sender);
    if (!pattern || cat === 'income-others') return;
    const before = deps.store.pendingByKind('income_type').filter((x) => x.id !== pendingId && x.status === 'resolved' && x.answer === answer
      && MER().normalize(LG().parseJson(x.payload_json, {}).sender) === pattern);
    if (before.length >= 1) deps.store.upsertRule({ pattern, match: 'exact', category_id: cat, nature: '', source: 'correction', now: D().iso(deps.now()) });
  }

  return { handle, plan, processDoc, answer, dateOf };
})();

if (typeof module !== 'undefined') module.exports = { Mutasi };
