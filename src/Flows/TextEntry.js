/**
 * Flow TextEntry (APP_FLOW §3 "Catat dari teks"), steps 4–10, plus the answers to its
 * QuestionCards (amount_suspicious, possible_duplicate).
 * Router has already done steps 1–3 (auth, Inbox dedup, commands).
 * All IO goes through deps = {store, tg, ai, now} so the flow is testable in Node.
 */
const TextEntry = (() => {
  // Top-level const in Apps Script is NOT on globalThis, so resolve each module by typeof.
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const FP = () => (typeof FastPath !== 'undefined' ? FastPath : require('../Core/FastPath.js').FastPath);
  const CAT = () => (typeof Categorize !== 'undefined' ? Categorize : require('../Core/Categorize.js').Categorize);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);

  const TYPES = ['expense', 'income', 'transfer'];

  function parseJson_(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; } }

  function cardOpts_(ctx, today) {
    const names = {};
    ctx.categories.forEach((c) => { names[c.id] = c.name; });
    return { today, categoryName: (id) => names[id] || id };
  }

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

    const cat = CAT().categorize({ text: item.desc, merchant: item.merchant, type, llmCategoryId: item.category_id }, {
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

  /** Run Dedup, then write/merge. Returns {kind:'new'|'merge'|'ambiguous', row, matches}. */
  function settle_(row, deps) {
    const recent = deps.store.transactionsSince(D().addDays(row.txn_date, -2));
    const res = DD().findMatches(row, recent);
    if (res.kind === 'merge') {
      const target = res.matches[0];
      const patch = DD().mergePatch(target, row, row.source, D().iso(deps.now()));
      if (Object.keys(patch).length) deps.store.updateTransaction(target.id, patch);
      return { kind: 'merge', row: Object.assign({}, target, patch) };
    }
    return { kind: res.kind, row, matches: res.matches };
  }

  function itemsFromText_(msg, ctx, deps) {
    const msgDate = D().fromUnix(msg.date);
    const fp = FP().parse(msg.text);
    if (fp) {
      const rel = D().relative(msg.text, msgDate);
      return {
        truncated: fp.truncated,
        items: fp.items.map((i) => ({ desc: i.desc, amount: i.amount, account: i.account, type: 'expense', relativeDate: rel, confidence: 1 })),
      };
    }
    const monthKey = 'llm_calls_' + D().ymd(deps.now()).slice(0, 7);
    if (Number(ctx.state[monthKey] || 0) >= Number(ctx.state.llm_monthly_cap || 1500)) return { quota: true };
    deps.tg.typing(msg.chat_id);
    const res = deps.ai.parseText(msg.text, {
      today: D().ymd(msgDate), now: D().iso(msgDate), accounts: ctx.accounts, defaultAccount: ctx.state.default_account || 'BCA',
      categories: ctx.categories, rules: ctx.rules,
    });
    deps.store.bumpCounter(monthKey);
    const items = (res.items || []).filter((i) => Number.isInteger(i.amount) && i.amount > 0).map((i) => ({
      desc: i.note || i.merchant || '', merchant: i.merchant || '', amount: i.amount, type: i.type, account: i.account,
      to_account: i.to_account, category_id: i.category_id, day: i.day, month: i.month, year: i.year, time: i.time || '',
      confidence: 0.9,
    }));
    const max = FP().MAX_ITEMS;
    return { items: items.slice(0, max), truncated: items.length > max };
  }

  /**
   * @param {{update_id:number, chat_id:number, message_id:number, date:number, text:string}} msg
   * @return {{status:'done'|'error', error?:string}}
   */
  function handle(msg, deps) {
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
    if (!parsed.items.length) { deps.tg.send(msg.chat_id, MSG().noAmount()); return { status: 'done' }; }

    const toWrite = [];
    parsed.items.forEach((item) => {
      const c = buildCandidate_(item, msg, ctx, deps.now());
      if (c.question === 'date_unclear') { deps.tg.send(msg.chat_id, MSG().dateUnclear(c.desc)); return; }
      if (c.suspicious) { ask_('amount_suspicious', c.row, [], msg, deps, opts); return; }
      const s = settle_(c.row, deps);
      if (s.kind === 'merge') deps.tg.send(msg.chat_id, MSG().mergedCard(s.row, opts));
      else if (s.kind === 'ambiguous') ask_('possible_duplicate', c.row, s.matches, msg, deps, opts);
      else toWrite.push(c.row);
    });
    if (toWrite.length) {
      const written = deps.store.appendTransactions(toWrite);
      deps.tg.send(msg.chat_id, MSG().confirmCard(written, opts));
    }
    if (parsed.truncated) deps.tg.send(msg.chat_id, MSG().tooManyItems(FP().MAX_ITEMS));
    return { status: 'done' };
  }

  function ask_(kind, row, matches, msg, deps, opts) {
    const payload = { candidate: row, match_ids: matches.map((m) => m.id) };
    const pid = deps.store.addPending({ kind, payload_json: JSON.stringify(payload), created_at: D().iso(deps.now()) });
    const card = kind === 'amount_suspicious' ? MSG().amountSuspicious(pid, row.amount) : MSG().possibleDuplicate(pid, row, matches, opts);
    const mid = deps.tg.send(msg.chat_id, card);
    deps.store.setPendingMessage(pid, mid);
  }

  /**
   * Answer a QuestionCard created by this flow. cb = {chat_id, message_id, callback_id}.
   * @return {boolean} true when handled
   */
  function answer(pending, option, cb, deps) {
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
        if (s.kind === 'merge') card = MSG().mergedCard(s.row, opts);
        else if (s.kind === 'ambiguous') {
          deps.store.resolvePending(pending.id, String(option));
          deps.tg.answerCallback(cb.callback_id, '');
          ask_('possible_duplicate', row, s.matches, cb, deps, opts);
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
      } else {
        card = MSG().confirmCard(deps.store.appendTransactions([row]), opts);
      }
    }
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.edit(cb.chat_id, cb.message_id, card);
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  return { handle, answer };
})();

if (typeof module !== 'undefined') module.exports = { TextEntry };
