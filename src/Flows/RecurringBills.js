/**
 * Flow RecurringBills (CHANGE v1.1.0): job `recurringBills`, daily 07:00 WIB, /bills, and the answers to
 * bill_match ("is this that bill?") and recurring_due ("already paid?"). deps = {store, tg, now, chatId}
 */
const RecurringBills = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const RC = () => (typeof Recurring !== 'undefined' ? Recurring : require('../Core/Recurring.js').Recurring);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);
  const CLS = () => (typeof Classify !== 'undefined' ? Classify : require('../Core/Classify.js').Classify);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('../Core/Nature.js').Nature);
  const active_ = (b) => b.active === true || String(b.active).toUpperCase() === 'TRUE';
  const opts_ = (deps) => LG().opts(deps.store.context(), D().ymd(deps.now()));

  /** Recurring row + due date -> Transactions row. */
  function toRow_(b, date, deps) {
    const transfer = b.type === 'transfer';
    const row = Object.assign(CLS().blankRow(), {
      batch_id: `${b.id}-${date}`, created_at: D().iso(deps.now()), txn_date: date, type: b.type, amount: Number(b.amount),
      account: b.account, to_account: transfer ? b.to_account : '', category_id: transfer ? '' : b.category_id || (b.type === 'income' ? 'income-others' : 'others'),
      nature: transfer ? '' : b.nature || '', note: String(b.name || b.id), source: 'recurring', recurring_id: b.id, confidence: 1,
    });
    if (!row.nature) row.nature = NT().ofRow(row, deps.store.context().categories);
    return row;
  }

  /** The payment is already in the Sheet: mark it as this bill, no second row. */
  function link_(row, billRow, deps) {
    const patch = { recurring_id: billRow.recurring_id };
    if (billRow.category_id && ['', 'others', 'income-others'].indexOf(String(row.category_id || '')) >= 0) {
      Object.assign(patch, { category_id: billRow.category_id, nature: billRow.nature, flag: '' });
    }
    deps.store.updateTransaction(row.id, patch);
    return Object.assign({}, row, patch);
  }

  /** Decide one due date against what is in the Sheet now. New rows are returned, not written. */
  function settle_(b, date, deps) {
    const rows = deps.store.transactionsSince(D().addDays(date, -RC().REACH_DAYS));
    const row = toRow_(b, date, deps);
    const d = RC().decide(b, date, rows);
    if (d.kind === 'link') return { kind: 'link', row: link_(d.row, row, deps) };
    if (d.kind === 'ask') return { kind: 'ask', payload: { side: 'bill', candidate: row, txn_id: d.row.id, other: d.row } };
    return { kind: d.kind, row };
  }

  function run(deps) {
    const today = D().ymd(deps.now());
    const ctx = deps.store.context();
    const out = { written: 0, linked: 0, asked: 0, broken: 0 };
    const fresh = [];
    deps.store.recurring().filter((b) => b.id && active_(b)).forEach((b) => {
      try {
        const problem = RC().problem(b, ctx.accounts);
        const key = 'alert_bill_' + b.id;
        if (problem) {
          out.broken++;
          if (ctx.state[key] !== problem) { deps.tg.send(deps.chatId, MSG().billBroken(b, problem)); deps.store.setState(key, problem); }
          return;
        }
        if (ctx.state[key]) deps.store.setState(key, '');
        RC().due(b, today).forEach((x) => {
          const s = settle_(b, x.date, deps);
          if (s.kind === 'link') out.linked++;
          else if (s.kind === 'ask') { out.asked++; askMatch_(s.payload, deps); }
          else if (s.kind === 'new') {
            if (x.late || !/^(auto)?$/i.test(String(b.mode || '').trim())) {
              out.asked++;
              LG().ask('recurring_due', { bill_id: b.id, date: x.date, candidate: s.row }, deps.chatId, deps, (pid) => MSG().billDue(pid, s.row, today));
            } else fresh.push(deps.store.appendTransactions([s.row])[0]);
          }
          deps.store.updateRecurring(b.id, { last_run: x.date }); // after the write: a crash in between is caught by decide()
        });
      } catch (e) {
        deps.store.logError('RecurringBills', e.kind || 'exception', e.message, '', { id: b.id });
      }
    });
    out.written = fresh.length;
    if (fresh.length) deps.tg.send(deps.chatId, MSG().withHeading(MSG().billHeading(fresh, today), MSG().confirmCard(fresh, opts_(deps))));
    return out;
  }

  function askMatch_(payload, deps) {
    LG().ask('bill_match', payload, deps.chatId, deps, (pid) => MSG().billMatch(pid, payload, D().ymd(deps.now())));
  }

  /** bill_match: 0 = same payment, 1 = something else. recurring_due: 0 = paid, 1 = skip. */
  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'bill_match' && pending.kind !== 'recurring_due') return false;
    if (pending.status !== 'open') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    deps.store.resolvePending(pending.id, String(option));
    const edit = (card) => deps.tg.edit(cb.chat_id, cb.message_id, card);
    if (pending.kind === 'bill_match') edit(option === 0 ? same_(p, deps) : write_(p.candidate, deps));
    else if (option !== 0) edit(MSG().billSkipped());
    else due_(p, cb, edit, deps);
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  const write_ = (row, deps) => MSG().confirmCard(deps.store.appendTransactions([row]), opts_(deps));

  /** [Ya, sama]: one row, with the amount the payment had. The bill keeps that amount from now on. */
  function same_(p, deps) {
    const existing = Object.assign({}, deps.store.getTransaction(p.txn_id)); // copy: the old amount must survive the update
    if (existing.status !== 'ok') return write_(p.candidate, deps);
    let row; let was; let id;
    if (p.side === 'bill') {
      row = link_(existing, p.candidate, deps);
      was = Number(p.candidate.amount); id = p.candidate.recurring_id;
    } else {
      const patch = DD().mergePatch(existing, p.candidate, p.candidate.source, D().iso(deps.now()));
      if (Number(p.candidate.amount) !== Number(existing.amount)) patch.amount = Number(p.candidate.amount);
      if (Object.keys(patch).length) deps.store.updateTransaction(existing.id, patch);
      row = Object.assign({}, existing, patch);
      was = Number(existing.amount); id = existing.recurring_id;
    }
    const changed = Number(row.amount) !== was;
    if (changed) deps.store.updateRecurring(id, { amount: Number(row.amount) });
    return MSG().withHeading(MSG().billSame(changed ? row.amount : 0), MSG().confirmCard([row], opts_(deps)));
  }

  /** [Sudah, catat]: the bank may have reported it since the question was sent, so decide again. */
  function due_(p, cb, edit, deps) {
    const b = deps.store.recurring().find((x) => x.id === p.bill_id);
    const s = b ? settle_(Object.assign({}, b, { amount: p.candidate.amount }), p.date, deps) : { kind: 'new' };
    if (s.kind === 'link' || s.kind === 'done') {
      const row = s.kind === 'link' ? s.row : deps.store.transactionsSince('0000-00-00').filter((r) => r.recurring_id === p.bill_id && r.status === 'ok').pop();
      edit(row ? MSG().mergedCard(row, opts_(deps)) : MSG().billSkipped());
    } else if (s.kind === 'ask') {
      const pid = deps.store.addPending({ kind: 'bill_match', txn_id: s.payload.txn_id, payload_json: JSON.stringify(s.payload), created_at: D().iso(deps.now()) });
      deps.store.setPendingMessage(pid, cb.message_id);
      edit(MSG().billMatch(pid, s.payload, D().ymd(deps.now())));
    } else edit(write_(p.candidate, deps));
  }

  /** Active bills with their next date, soonest first; broken ones carry `problem`. */
  function list(deps) {
    const today = D().ymd(deps.now());
    const accounts = deps.store.context().accounts;
    return deps.store.recurring().filter((b) => b.id && active_(b)).map((b) => {
      const problem = RC().problem(b, accounts);
      return { name: String(b.name || b.id), type: b.type, amount: Number(b.amount) || 0, account: b.account, to_account: b.to_account, problem, next: problem ? '' : RC().next(b, today) };
    }).filter((b) => b.problem || b.next).sort((a, b) => ((a.next || '9') < (b.next || '9') ? -1 : 1));
  }

  function command(msg, deps) {
    deps.tg.send(msg.chat_id, MSG().billList(list(deps), D().ymd(deps.now())));
    return { status: 'done' };
  }

  return { run, answer, list, command };
})();

if (typeof module !== 'undefined') module.exports = { RecurringBills };
