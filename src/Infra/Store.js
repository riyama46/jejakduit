/**
 * Store: the Sheet-backed implementation of the store interface used by flows
 * (see test/helpers/fakes.js for the same contract in memory).
 */
const Store = (() => {
  let ctx_ = null;
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';

  function state_() {
    const out = {};
    Sheets.readAll('State').forEach((r) => { if (r.key) out[r.key] = String(r.value); });
    return out;
  }
  function context() {
    if (ctx_) return ctx_;
    ctx_ = {
      categories: Sheets.readAll('Categories').map((c) => Object.assign({}, c, { active: truthy_(c.active) })),
      rules: Sheets.readAll('Rules').map((r) => ({ pattern: String(r.pattern || ''), match: r.match || 'exact', category_id: r.category_id, nature: r.nature, type_override: r.type_override })),
      accounts: Sheets.readAll('Accounts').map((a) => String(a.account)).filter(Boolean),
      state: state_(),
    };
    return ctx_;
  }
  function setState(key, value) {
    Lock.withLock(() => {
      if (!Sheets.updateBy('State', 'key', key, { value: String(value) })) Sheets.append('State', [{ key, value: String(value) }]);
    });
    if (ctx_) ctx_.state[key] = String(value);
  }
  function bumpCounter(key, n) {
    const cur = Number((context().state[key]) || 0);
    setState(key, cur + (n === undefined ? 1 : n));
  }

  // Transactions is read several times per update; one read per execution is enough until this bot writes.
  let txRows_ = null;
  const tx_ = () => (txRows_ = txRows_ || Sheets.readAll('Transactions'));
  function transactionsSince(ymd) { return tx_().filter((r) => String(r.txn_date) >= ymd); }
  function getTransaction(id) { return tx_().find((r) => r.id === id) || null; }
  function nextId_(rows, prefix, width) {
    const max = rows.reduce((m, r) => {
      const n = Number(String(r.id || '').replace(prefix, ''));
      return r.id && String(r.id).indexOf(prefix) === 0 && n > m ? n : m;
    }, 0);
    return (i) => prefix + String(max + 1 + i).padStart(width, '0');
  }
  /** Assigns T-ids from the current max inside the lock, then appends. */
  function appendTransactions(rows) {
    return Lock.withLock(() => {
      txRows_ = null; // ids must come from the Sheet as it is inside the lock
      const next = nextId_(tx_(), 'T', 4);
      const withIds = rows.map((r, i) => Object.assign({ id: next(i) }, r));
      Sheets.append('Transactions', withIds);
      txRows_ = null;
      return withIds;
    });
  }
  function updateTransaction(id, patch) { return Lock.withLock(() => { txRows_ = null; return Sheets.updateBy('Transactions', 'id', id, patch); }); }

  /** Many rows at once: [{id, patch}], one read of the tab. */
  function updateTransactions(list) { Lock.withLock(() => { txRows_ = null; Sheets.updateMany('Transactions', 'id', list.map((x) => ({ key: x.id, patch: x.patch }))); }); }

  function addPending(p) {
    return Lock.withLock(() => {
      const id = nextId_(Sheets.readAll('Pending'), 'P', 4)(0);
      Sheets.append('Pending', [Object.assign({ id, status: 'open', txn_id: '', tg_message_id: '', answer: '', resolved_at: '' }, p)]);
      return id;
    });
  }
  function pendingByKind(kind) { return Sheets.readAll('Pending').filter((r) => r.kind === kind); }
  function openPending() { return Sheets.readAll('Pending').filter((r) => r.status === 'open'); }
  function expirePending(id) { Lock.withLock(() => Sheets.updateBy('Pending', 'id', id, { status: 'expired', resolved_at: DateWib.iso(new Date()) })); }
  function errorsSince(iso) { const t = Date.parse(iso); return Sheets.readAll('ErrorLog').filter((r) => Date.parse(String(r.at)) >= t); }
  /** Accounts rows {account, balance, liquid}; balance is the Sheet formula, never computed here. */
  function balances() { return Sheets.readAll('Accounts').map((a) => ({ account: a.account, balance: a.balance, liquid: a.liquid })); }
  /** EmailIngest parse failures (ErrorLog kind parse_email) of the last 7 days: [{bank, subject, at}]. */
  function unparsedEmails() {
    const since = DateWib.iso(new Date(Date.now() - 7 * 86400000));
    return Sheets.readAll('ErrorLog').filter((r) => r.kind === 'parse_email' && String(r.at) >= since).map((r) => {
      let c = {};
      try { c = JSON.parse(r.context_json || '{}'); } catch (e) { c = {}; }
      return { bank: String(r.message || '').split(' ')[0], subject: c.subject || '', at: String(r.at) };
    });
  }
  /** Recurring tab (bills). The bot only writes last_run and amount. */
  function recurring() { return Sheets.readAll('Recurring'); }
  function updateRecurring(id, patch) { Lock.withLock(() => Sheets.updateBy('Recurring', 'id', id, patch)); }
  function getPending(id) { return Sheets.readAll('Pending').find((r) => r.id === id) || null; }
  function setPendingMessage(id, mid) { Lock.withLock(() => Sheets.updateBy('Pending', 'id', id, { tg_message_id: mid })); }
  function resolvePending(id, answer) {
    Lock.withLock(() => Sheets.updateBy('Pending', 'id', id, { status: 'resolved', answer, resolved_at: DateWib.iso(new Date()) }));
  }

  function logError(where, kind, message, updateId, context2) { Log.error(where, kind, message, updateId, context2); }

  // Inbox: idempotency per update_id (DEC-002): CacheService 6h + Inbox tab.
  function inboxSeen(updateId) {
    const cache = CacheService.getScriptCache();
    if (cache.get('u' + updateId)) return true;
    cache.put('u' + updateId, '1', 21600);
    return Sheets.readAll('Inbox').some((r) => String(r.update_id) === String(updateId));
  }
  function inboxStart(rec) { Lock.withLock(() => Sheets.append('Inbox', [Object.assign({ status: 'processing', received_at: DateWib.iso(new Date()) }, rec)])); }
  function inboxFinish(updateId, status, error) {
    Lock.withLock(() => Sheets.updateBy('Inbox', 'update_id', updateId, { status, error: error || '', processed_at: DateWib.iso(new Date()) }));
  }

  function upsertRule(r) {
    Lock.withLock(() => {
      const patch = { match: r.match, category_id: r.category_id, nature: r.nature, source: r.source, updated_at: r.now };
      if (!Sheets.updateBy('Rules', 'pattern', r.pattern, patch)) {
        Sheets.append('Rules', [Object.assign({ pattern: r.pattern, type_override: '', hits: 0, created_at: r.now }, patch)]);
      }
    });
  }

  // Undo window (10 min) and card composition (6 h) live in CacheService.
  const cache_ = () => CacheService.getScriptCache();
  function markVoided(id) { cache_().put('void_' + id, '1', 600); }
  function canRestore(id) { return !!cache_().get('void_' + id); }
  /** Last question in plain language (30 min), so "kalau bulan lalu?" makes sense. */
  function rememberAsk(q) { cache_().put('last_ask', JSON.stringify(q), 1800); }
  function recallAsk() { try { return JSON.parse(cache_().get('last_ask') || 'null'); } catch (e) { return null; } }
  function rememberCard(mid, ids) { cache_().put('card_' + mid, ids.join(','), 21600); }
  function cardIds(mid) { const v = cache_().get('card_' + mid); return v ? v.split(',') : null; }

  return {
    rememberAsk, recallAsk, upsertRule, markVoided, canRestore, rememberCard, cardIds,
    context, setState, bumpCounter, transactionsSince, getTransaction, appendTransactions, updateTransaction, updateTransactions,
    recurring, updateRecurring, addPending, getPending, pendingByKind, openPending, expirePending, errorsSince, balances, unparsedEmails, setPendingMessage, resolvePending, logError, inboxSeen, inboxStart, inboxFinish,
  };
})();
