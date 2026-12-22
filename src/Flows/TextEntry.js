/**
 * Flow TextEntry (APP_FLOW §3 "Catat dari teks"), steps 4–10, plus the answers to its
 * QuestionCards (amount_suspicious, possible_duplicate).
 * Router has already done steps 1–2 (auth, Inbox dedup, commands); step 3 hands a bare number to CashCheck.
 * All IO goes through deps = {store, tg, ai, now} so the flow is testable in Node.
 */
const TextEntry = (() => {
  // Top-level const in Apps Script is NOT on globalThis, so resolve each module by typeof.
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const FP = () => (typeof FastPath !== 'undefined' ? FastPath : require('../Core/FastPath.js').FastPath);
  const CAT = () => (typeof Categorize !== 'undefined' ? Categorize : require('../Core/Categorize.js').Categorize);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('../Core/Nature.js').Nature);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const AS = () => (typeof Assistant !== 'undefined' ? Assistant : require('./Assistant.js').Assistant);
  const CC = () => (typeof CashCheck !== 'undefined' ? CashCheck : require('./CashCheck.js').CashCheck);

  const TYPES = ['expense', 'income', 'transfer'];

  const parseJson_ = (s, fallback) => LG().parseJson(s, fallback);
  const cardOpts_ = (ctx, today) => LG().opts(ctx, today);

  /** Normalise fast-path / LLM items into candidate rows (or questions). */
  function buildCandidate_(item, msg, ctx, now) {
    const msgDate = D().fromUnix(msg.date);
    const accounts = ctx.accounts;
    const defaultAccount = ctx.state.default_account || 'BCA';
    let type = TYPES.indexOf(item.type) >= 0 ? item.type : 'expense';
    const account = accounts.indexOf(item.account) >= 0 ? item.account : defaultAccount;
    let toAccount = type === 'transfer' && accounts.indexOf(item.to_account) >= 0 ? item.to_account : '';
    if (type === 'transfer' && !toAccount) type = 'expense';

    let date;
    if (item.day && item.month) {
      const r = D().resolve({ day: item.day, month: item.month, year: item.year || undefined }, msgDate);
      if (r.ask) return { question: 'date_unclear', desc: item.desc };
      date = r.date;
    } else if (item.relativeDate) {
      if (item.relativeDate.ask) return { question: 'date_unclear', desc: item.desc };
      date = item.relativeDate.date;
    } else {
      date = D().ymd(msgDate);
    }

    const cat = CAT().categorize({ text: item.desc, merchant: item.merchant, type, llmCategoryId: item.category_id, nature: item.nature, natureGuess: item.natureGuess }, {
      categories: ctx.categories, rules: ctx.rules, locationWords: parseJson_(ctx.state.location_words, []),
    });
    if (cat.type_override === 'income' || cat.type_override === 'expense') type = cat.type_override;

    return {
      row: {
        inbox_update_id: String(msg.update_id), batch_id: 'B' + msg.update_id, created_at: D().iso(now),
        txn_date: date, txn_time: item.time || (date === D().ymd(msgDate) ? D().hm(msgDate) : ''),
        type, amount: item.amount, account, to_account: toAccount,
        category_id: type === 'transfer' ? '' : cat.category_id, nature: type === 'transfer' ? '' : cat.nature,
        merchant: item.merchant || '', note: item.desc, items: 0, receipt_total: '', irregular: false,
        source: msg.source || 'text', recurring_id: '', raw_input: String(msg.text).slice(0, 500), tg_file_id: msg.file_id || '',
        confidence: item.confidence, status: 'ok', ref_no: '', verified: false, verified_at: '', verified_by: '',
        flag: cat.flag || '', email_msg_id: '',
      },
      suspicious: item.amount < 1000,
    };
  }

  const settle_ = (row, deps) => LG().settle(row, deps);

  /** @return {{items, truncated}|{quota}|{items, edits, queries, reply, recent}} the last form when the AI read it */
  function itemsFromText_(msg, ctx, deps) {
    const msgDate = D().fromUnix(msg.date);
    const fp = FP().parse(msg.text);
    if (fp) {
      return {
        truncated: fp.truncated,
        items: fp.items.map((i) => ({ desc: i.desc, amount: i.amount, account: i.account, ewallet: i.ewallet, type: 'expense', relativeDate: i.dateText ? D().relative(i.dateText, msgDate) : null, confidence: 1 })),
      };
    }
    const monthKey = 'llm_calls_' + D().ymd(deps.now()).slice(0, 7);
    if (Number(ctx.state[monthKey] || 0) >= Number(ctx.state.llm_monthly_cap || 1500)) return { quota: true };
    deps.tg.typing(msg.chat_id);
    const recent = AS().recent(msg, deps);
    const res = deps.ai.parseText(msg.text, {
      recent: AS().describe(recent, msg), lastAsk: deps.store.recallAsk(),
      today: D().ymd(msgDate), now: D().iso(msgDate), accounts: ctx.accounts, defaultAccount: ctx.state.default_account || 'BCA',
      categories: ctx.categories, rules: ctx.rules,
    });
    deps.store.bumpCounter(monthKey);
    const label = NT().stated(msg.text) ? 'nature' : 'natureGuess';
    const items = (res.items || []).filter((i) => Number.isInteger(i.amount) && i.amount > 0).map((i) => ({
      desc: i.note || i.merchant || '', merchant: i.merchant || '', amount: i.amount, type: i.type, account: i.account,
      to_account: i.to_account, category_id: i.category_id, day: i.day, month: i.month, year: i.year, time: i.time || '',
      dateText: i.date_text || '', ewallet: i.type === 'expense' ? FP().ewalletName(i.paid_with) : '', confidence: 0.9, [label]: i.nature || '',
    }));
    // Relative dates are computed here, not by the AI. No date on any item -> look in the whole message.
    const dated = items.some((i) => i.dateText || (i.day && i.month));
    items.forEach((i) => {
      if (i.day && i.month) return;
      if (i.dateText) i.relativeDate = D().relative(i.dateText, msgDate) || { ask: true };
      else if (!dated) i.relativeDate = D().relative(msg.text, msgDate);
    });
    const max = FP().MAX_ITEMS;
    return { items: items.slice(0, max), truncated: items.length > max, edits: res.edits, queries: res.queries, reply: res.reply, recent };
  }

  /**
   * @param {{update_id:number, chat_id:number, message_id:number, date:number, text:string}} msg
   * @return {{status:'done'|'error', error?:string}}
   */
  function handle(msg, deps0) {
    // Step 3: a bare number answers an open cash_check Pending (flow CashCheck). Typed text only.
    if (!msg.source && !(msg.reply_ids || []).length) {
      const cash = CC().textAnswer(msg, deps0);
      if (cash) return cash;
    }
    const deps = withHeading_(msg, deps0);
    const only = CC().parseCount(msg.text);
    if (only && AS().replyAmount(only, msg, deps.store.context(), deps, cardOpts_(deps.store.context(), D().ymd(D().fromUnix(msg.date))))) return { status: 'done' };
    if (only) { deps.tg.send(msg.chat_id, MSG().amountOnly(only)); return { status: 'done' }; }
    const ctx = deps.store.context();
    const today = D().ymd(D().fromUnix(msg.date));
    const opts = cardOpts_(ctx, today);
    let parsed;
    try {
      parsed = itemsFromText_(msg, ctx, deps);
    } catch (e) {
      deps.store.logError('TextEntry', e.kind || 'openai_error', e.message, msg.update_id, { text: String(msg.text).slice(0, 200) });
      deps.tg.send(msg.chat_id, MSG().llmFailed());
      return { status: 'error', error: e.message };
    }
    if (parsed.quota) { deps.tg.send(msg.chat_id, MSG().quotaReached()); return { status: 'done' }; }

    const toWrite = [];
    parsed.items.forEach((item) => {
      const c = buildCandidate_(item, msg, ctx, deps.now());
      if (c.question === 'date_unclear') { deps.tg.send(msg.chat_id, MSG().dateUnclear(c.desc)); return; }
      if (item.ewallet) { askEwallet_(c.row, item.ewallet, msg, deps); return; }
      if (c.suspicious) { askAmount_(c.row, msg, deps, parsed.items.length > 1); return; }
      const s = settle_(c.row, deps);
      if (s.kind === 'merge') deps.tg.send(msg.chat_id, LG().mergedCard(s, c.row, deps, opts));
      else if (s.kind === 'ambiguous') askMatch_(s, msg, deps, opts);
      else toWrite.push(c.row);
    });
    if (toWrite.length) {
      const written = deps.store.appendTransactions(toWrite);
      deps.tg.send(msg.chat_id, MSG().confirmCard(written, opts));
    }
    if (parsed.truncated) deps.tg.send(msg.chat_id, MSG().tooManyItems(FP().MAX_ITEMS));
    const did = AS().handle(parsed, parsed.recent || [], msg, ctx, deps, opts);
    if (!did && !parsed.items.length) deps.tg.send(msg.chat_id, MSG().chatReply(parsed.reply) || MSG().noAmount());
    return { status: 'done' };
  }

  /** Voice/photo put a heading line (transcript, receipt summary) above the first card sent. */
  function withHeading_(msg, deps) {
    if (!msg.heading) return deps;
    let heading = msg.heading;
    const tg = Object.assign({}, deps.tg, {
      send: (chatId, card, o) => {
        const c = heading ? Object.assign({}, card, { text: heading + '\n' + card.text }) : card;
        heading = '';
        return deps.tg.send(chatId, c, o);
      },
    });
    return Object.assign({}, deps, { tg });
  }

  /** Paid from an e-wallet whose top-up already counts as spending (DEC-007): same question as for receipts. */
  function askEwallet_(row, wallet, msg, deps) {
    LG().ask('ewallet_receipt', { candidate: row, wallet, typed: true, update_id: msg.update_id }, msg.chat_id, deps, (pid) => MSG().ewalletEntry(pid, wallet, row.note, row.amount));
  }

  function askAmount_(row, msg, deps, named) {
    LG().ask('amount_suspicious', { candidate: row }, msg.chat_id, deps, (pid) => MSG().amountSuspicious(pid, row.amount, named ? row.note : ''));
  }
  function askMatch_(s, msg, deps, opts) {
    const q = LG().question(s, opts);
    LG().ask(q.kind, q.payload, msg.chat_id, deps, q.card);
  }

  /**
   * Answer a QuestionCard created by this flow. cb = {chat_id, message_id, callback_id}.
   * @return {boolean} true when handled
   */
  function answer(pending, option, cb, deps) {
    if (pending.kind === 'merge_check') return splitMerge_(pending, cb, deps);
    if (pending.kind !== 'amount_suspicious' && pending.kind !== 'possible_duplicate') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const ctx = deps.store.context();
    const payload = parseJson_(pending.payload_json, {});
    let row = payload.candidate;
    const opts = cardOpts_(ctx, D().ymd(deps.now()));
    let card;
    if (pending.kind === 'amount_suspicious') {
      if (option === 2) card = MSG().cancelled();
      else {
        if (option === 0) row = Object.assign({}, row, { amount: row.amount * 1000 });
        const s = settle_(row, deps);
        if (s.kind === 'merge') card = LG().mergedCard(s, row, deps, opts);
        else if (s.kind === 'ambiguous') {
          deps.store.resolvePending(pending.id, String(option));
          deps.tg.answerCallback(cb.callback_id, '');
          askMatch_(s, cb, deps, opts);
          return true;
        } else card = MSG().confirmCard(deps.store.appendTransactions([row]), opts);
      }
    } else {
      const ids = payload.match_ids || [];
      const targetId = ids[option];
      if (targetId) {
        const target = deps.store.getTransaction(targetId);
        if (!target || target.status !== 'ok') { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
        const patch = DD().mergePatch(target, row, row.source, D().iso(deps.now()));
        if (Object.keys(patch).length) deps.store.updateTransaction(targetId, patch);
        card = MSG().mergedCard(Object.assign({}, target, patch), opts);
      } else if (option === MSG().DUP_CANCEL) {
        card = MSG().cancelled();
      } else {
        card = MSG().confirmCard(deps.store.appendTransactions([row]), opts);
      }
    }
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.edit(cb.chat_id, cb.message_id, card);
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  /** [Bukan, catat baru]: put back what the merge filled in on the old row and write the entry as its own row. */
  function splitMerge_(pending, cb, deps) {
    if (pending.answer !== 'merged') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = parseJson_(pending.payload_json, {});
    deps.store.resolvePending(pending.id, 'new');
    if (Object.keys(p.prev || {}).length) deps.store.updateTransaction(p.target_id, p.prev);
    const opts = cardOpts_(deps.store.context(), D().ymd(deps.now()));
    deps.tg.edit(cb.chat_id, cb.message_id, MSG().confirmCard(deps.store.appendTransactions([p.candidate]), opts));
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  return { handle, answer };
})();

if (typeof module !== 'undefined') module.exports = { TextEntry };
