/**
 * Ledger: shared steps every entry flow uses — Dedup then write/merge (APP_FLOW Flow: Dedup),
 * QuestionCards backed by Pending, and card options. IO through deps.
 */
const Ledger = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const DD = () => (typeof Dedup !== 'undefined' ? Dedup : require('../Core/Dedup.js').Dedup);

  function parseJson(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; } }

  function opts(ctx, today) {
    const names = {};
    ctx.categories.forEach((c) => { names[c.id] = c.name; });
    return { today, categoryName: (id) => names[id] || id };
  }

  /**
   * Run Dedup for a candidate row and merge when it is the same transaction.
   * probe (optional) = what Dedup compares (e.g. a mutasi line seen from its own account).
   * @return {{kind:'new'|'merge'|'ambiguous', row:Object, matches?:Object[]}}
   */
  function settle(row, deps, probe) {
    const p = Object.assign({}, row, probe || {});
    const recent = deps.store.transactionsSince(D().addDays(String(p.txn_date).slice(0, 10), -2));
    const res = DD().findMatches(p, recent);
    if (res.kind === 'merge') {
      const target = res.matches[0];
      const patch = DD().mergePatch(target, row, row.source, D().iso(deps.now()));
      if (Object.keys(patch).length) deps.store.updateTransaction(target.id, patch);
      return { kind: 'merge', row: Object.assign({}, target, patch), patch };
    }
    return { kind: res.kind, row, matches: res.matches };
  }

  /**
   * Create a Pending + send its QuestionCard. card = Messages card built with the pending id.
   * @param {function(string):Object} cardFor pendingId -> card
   * @return {string} pending id
   */
  function ask(kind, payload, chatId, deps, cardFor, sendOpts) {
    const pid = deps.store.addPending({ kind, txn_id: payload.txn_id || '', payload_json: JSON.stringify(payload), created_at: D().iso(deps.now()) });
    const mid = deps.tg.send(chatId, cardFor(pid), sendOpts);
    deps.store.setPendingMessage(pid, mid);
    return pid;
  }

  return { parseJson, opts, settle, ask };
})();

if (typeof module !== 'undefined') module.exports = { Ledger };
