/**
 * Flow PdfEntry (v1.2.0): bank statement, list of purchases, invoice or transfer proof as a PDF.
 * A BCA e-statement is read from its text, without AI (BcaStatement). For anything else one AI call
 * reads the document as a whole, then one per page reads its rows. Nothing is written
 * until Pal taps [Catat] on the preview; writing goes through Mutasi.processDoc (Classify + Dedup).
 */
const PdfEntry = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const MUT = () => (typeof Mutasi !== 'undefined' ? Mutasi : require('./Mutasi.js').Mutasi);
  const PE = () => (typeof PhotoEntry !== 'undefined' ? PhotoEntry : require('./PhotoEntry.js').PhotoEntry);
  const PD = () => (typeof PdfDoc !== 'undefined' ? PdfDoc : require('../Core/PdfDoc.js').PdfDoc);
  const PF = () => (typeof PdfFile !== 'undefined' ? PdfFile : require('../Core/PdfFile.js').PdfFile);
  const BCA = () => (typeof BcaStatement !== 'undefined' ? BcaStatement : require('../Core/BcaStatement.js').BcaStatement);
  const CLS = () => (typeof Classify !== 'undefined' ? Classify : require('../Core/Classify.js').Classify);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const BANKS = ['BCA', 'BNI', 'Jago'];
  const EWALLET_OPTION = 'GoPay/ShopeePay';
  const MAX_PAYLOAD = 45000; // a Sheet cell holds 50.000 characters

  /** msg = {update_id, chat_id, date, caption, document:{file_id, file_unique_id, file_size}} */
  function handle(msg, deps) {
    const f = msg.document;
    const say = (card) => { deps.tg.send(msg.chat_id, card); return { status: 'done' }; };
    if (Number(f.file_size) > PD().MAX_BYTES) return say(MSG().pdfTooBig());
    const ctx = deps.store.context();
    const monthKey = 'llm_calls_' + D().ymd(deps.now()).slice(0, 7);
    if (Number(ctx.state[monthKey] || 0) >= Number(ctx.state.llm_monthly_cap || 1500)) return say(MSG().quotaReached());

    const today = D().ymd(D().fromUnix(msg.date));
    const aiCtx = { today, model: ctx.state.llm_model };
    let head; let pages = [];
    try {
      const blob = deps.tg.download(f.file_id);
      const bytes = blob.getBytes();
      if (!PD().isPdf(bytes)) return say(MSG().unsupported());
      const file = PF().open(bytes);
      const bca = readBca_(file);
      if (!bca && PD().isLocked(bytes)) return say(MSG().pdfLocked());
      if (bca) {
        head = bca.head; pages = [{ page: 1, rows: bca.rows }];
      } else {
        deps.tg.send(msg.chat_id, MSG().pdfReading());
        deps.tg.typing(msg.chat_id);
        head = deps.ai.parsePdfHead(blob, msg.caption || '', aiCtx);
        deps.store.bumpCounter(monthKey);
        if (head && file) head.page_count = file.pages; // counted, not estimated
      }
      if (!head || head.doc_kind === 'other') return say(MSG().pdfNotTransaction());
      if (head.currency && String(head.currency).toUpperCase() !== 'IDR') return say(MSG().notRupiah());
      if (!bca && head.doc_kind !== 'receipt') {
        if (head.page_count > PD().MAX_PAGES) return say(MSG().pdfTooLong(PD().MAX_PAGES));
        pages = deps.ai.parsePdfPages(blob, head, aiCtx);
        deps.store.bumpCounter(monthKey, pages.length);
      }
    } catch (e) {
      deps.store.logError('PdfEntry', e.kind || 'openai_error', e.message, msg.update_id, {});
      deps.tg.send(msg.chat_id, MSG().pdfFailed());
      return { status: 'error', error: e.message };
    }

    const base = {
      batch_id: 'S' + f.file_unique_id, tg_file_id: f.file_id, inbox_update_id: String(msg.update_id),
      raw_input: String(msg.caption || '[pdf]').slice(0, 500),
    };
    if (head.doc_kind === 'receipt') {
      if (DD().samePhoto(f.file_unique_id, deps.store.transactionsSince('0000-00-00'))) return say(MSG().pdfSeen());
      return PE().fromDoc(asReceipt_(head), msg, deps, base, ctx);
    }
    const failed = pages.filter((p) => p.error).map((p) => p.page);
    if (failed.length) deps.store.logError('PdfEntry', 'pdf_page', pages.find((p) => p.error).error, msg.update_id, { pages: failed });
    const rows = pages.reduce((all, p) => all.concat(p.rows || []), []);
    if (!rows.length) return say(failed.length ? MSG().pdfFailed() : MSG().pdfNotTransaction());

    const pl = { head, rows: PD().pack(rows), failed, base, date: msg.date, account: accountOf_(head, msg.caption, ctx) };
    if (JSON.stringify(pl).length > MAX_PAYLOAD) return say(MSG().pdfTooLong(PD().MAX_PAGES));
    const check = check_(pl);
    if (check.state === 'off') return say(MSG().pdfMismatch(check.diff, failed));
    if (pl.account === EWALLET_OPTION) return say(MSG().pdfEwallet());
    if (!pl.account) {
      pl.options = (head.doc_kind === 'statement' ? BANKS : ['Cash'].concat(BANKS)).filter((a) => ctx.accounts.indexOf(a) >= 0)
        .concat(head.doc_kind === 'purchase_list' ? [EWALLET_OPTION] : []);
      LG().ask('pdf_account', pl, msg.chat_id, deps, (pid) => MSG().pdfAccount(pid, head.doc_kind, pl.options));
      return { status: 'done' };
    }
    LG().ask('pdf_import', pl, msg.chat_id, deps, preview_(pl, msg.chat_id, deps));
    return { status: 'done' };
  }

  /** Text of an unusual PDF can fail to decode: then the AI reads it. */
  function readBca_(file) {
    if (!file) return null;
    try { return BCA().parse(Array.from({ length: file.pages }, (_, i) => file.text(i + 1))); } catch (e) { return null; }
  }

  function accountOf_(head, caption, ctx) {
    const c = String(caption || '');
    if (head.doc_kind === 'purchase_list') {
      if (/gopay|shopee ?pay|\bovo\b|\bdana\b/i.test(c)) return EWALLET_OPTION;
      if (/\b(cash|tunai)\b/i.test(c)) return 'Cash';
      return CLS().bankAccount(c);
    }
    const a = head.bank || CLS().bankAccount(c);
    return a && ctx.accounts.indexOf(a) >= 0 ? a : '';
  }

  /** The shape PhotoEntry expects from a receipt photo. */
  function asReceipt_(h) {
    const [y, m, d] = String(h.date || '').split('-').map(Number);
    return {
      doc_kind: 'receipt', bank: null, currency: 'IDR', payment_method_hint: h.payment_method_hint, merchant: h.merchant, total: h.total,
      items_count: h.items_count, items_summary: h.items_summary, year_visible: !!y, transactions: [{ day: d || null, month: m || null, year: y || null, time: '' }],
    };
  }

  const MODE = { statement: 'mutasi', purchase_list: 'list', transfer_proof: 'list' };
  function docOf_(pl) { return { bank: pl.account, year_visible: true, transactions: PD().lines(pl.head, PD().unpack(pl.rows)) }; }

  /** Only a statement prints totals to check against. */
  function check_(pl) { return pl.head.doc_kind === 'statement' ? PD().balance(pl.head, PD().unpack(pl.rows)) : { state: 'unknown', diff: 0 }; }

  /** Card builder for the preview: counts come from the same plan that [Catat] will carry out. */
  function preview_(pl, chatId, deps) {
    const plan = MUT().plan(docOf_(pl), pl.account, { chat_id: chatId, date: pl.date }, deps, pl.base, MODE[pl.head.doc_kind]);
    const today = D().ymd(deps.now());
    return (pid) => MSG().pdfPreview(pid, plan.info, { check: check_(pl), failed: pl.failed, today });
  }

  /** QuestionCard answers: pdf_account, pdf_import ([Catat] = 0, [Batal] = 1). */
  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'pdf_account' && pending.kind !== 'pdf_import') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const pl = LG().parseJson(pending.payload_json, {});
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.answerCallback(cb.callback_id, '');
    const show = (card) => deps.tg.edit(cb.chat_id, cb.message_id, card);
    if (pending.kind === 'pdf_account') {
      const account = (pl.options || [])[option];
      if (!account) return true;
      if (account === EWALLET_OPTION) { show(MSG().pdfEwallet()); return true; }
      const next = Object.assign({}, pl, { account });
      delete next.options;
      const pid = deps.store.addPending({ kind: 'pdf_import', payload_json: JSON.stringify(next), created_at: D().iso(deps.now()) });
      deps.store.setPendingMessage(pid, cb.message_id);
      show(preview_(next, cb.chat_id, deps)(pid));
      return true;
    }
    if (option !== 0) { show(MSG().pdfCancelled()); return true; }
    const check = check_(pl); // previews from before v1.4.2 can still be open
    if (check.state === 'off') { show(MSG().pdfMismatch(check.diff, pl.failed)); return true; }
    show(MSG().pdfWriting());
    try {
      MUT().processDoc(docOf_(pl), pl.account, { chat_id: cb.chat_id, date: pl.date }, deps, Object.assign({ many: true }, pl.base), MODE[pl.head.doc_kind]);
    } catch (e) {
      deps.store.logError('PdfEntry', e.kind || 'exception', e.message, '', {});
      show(MSG().pdfStopped());
    }
    return true;
  }

  /** For /review: the open question again. */
  function reviewCard(pending, deps) {
    const pl = LG().parseJson(pending.payload_json, null);
    if (!pl || !pl.head) return null;
    return pending.kind === 'pdf_account' ? MSG().pdfAccount(pending.id, pl.head.doc_kind, pl.options || []) : preview_(pl, 0, deps)(pending.id);
  }

  return { handle, answer, reviewCard };
})();

if (typeof module !== 'undefined') module.exports = { PdfEntry };
