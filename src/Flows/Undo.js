/**
 * Flow Undo (APP_FLOW): [Undo] or /undo -> status=void (never delete) -> card edited
 * (struck through, "Dibatalkan") with [Balikin] valid 10 minutes.
 */
const Undo = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const CARDS = () => (typeof Cards !== 'undefined' ? Cards : require('./Cards.js').Cards);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);

  /** Callback u|id or ur|id. */
  function handle(parts, cb, deps) {
    const [op, id] = parts;
    const row = deps.store.getTransaction(id);
    if (op === 'u') {
      if (!row || row.status !== 'ok') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
      CARDS().remember(cb, deps);
      deps.store.updateTransaction(id, { status: 'void' });
      deps.store.markVoided(id);
    } else if (op === 'ur') {
      if (!row || row.status !== 'void' || !deps.store.canRestore(id)) { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
      deps.store.updateTransaction(id, { status: 'ok' });
    } else {
      return false;
    }
    CARDS().restore(cb, id, deps);
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  /** Bot-made rows (have inbox_update_id), newest first. */
  function botRows_(deps, status) {
    return deps.store.transactionsSince('0000-00-00')
      .filter((r) => r.inbox_update_id && (!status || r.status === status))
      .sort((a, b) => Number(String(b.id).slice(1)) - Number(String(a.id).slice(1)));
  }

  /** /undo: last row created by the bot in the past 24h with status ok. */
  function command(msg, deps) {
    const since = D().iso(new Date(deps.now().getTime() - 86400000));
    const row = botRows_(deps, 'ok').find((r) => String(r.created_at) >= since);
    if (!row) { deps.tg.send(msg.chat_id, MSG().nothingToUndo()); return { status: 'done' }; }
    deps.store.updateTransaction(row.id, { status: 'void' });
    deps.store.markVoided(row.id);
    const o = CARDS().opts(deps.store.context(), deps);
    deps.tg.send(msg.chat_id, MSG().confirmCard([Object.assign({}, row, { status: 'void' })], o));
    return { status: 'done' };
  }

  /** /last [n] (default 5). */
  function last(msg, deps, n) {
    const rows = deps.store.transactionsSince('0000-00-00').filter((r) => r.status === 'ok')
      .sort((a, b) => Number(String(b.id).slice(1)) - Number(String(a.id).slice(1))).slice(0, Math.min(Math.max(n || 5, 1), 8));
    deps.tg.send(msg.chat_id, MSG().lastList(rows, CARDS().opts(deps.store.context(), deps)));
    return { status: 'done' };
  }

  return { handle, command, last };
})();

if (typeof module !== 'undefined') module.exports = { Undo };
