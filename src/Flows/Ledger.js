/**
 * Ledger: shared steps every entry flow uses — Dedup then write/merge (APP_FLOW Flow: Dedup),
 * QuestionCards backed by Pending, and card options. IO through deps.
 */
const Ledger = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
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
    const recent = deps.store.transactionsSince(D().addDays(String(p.txn_date).slice(0, 10), -6));
    const res = DD().findMatches(p, recent);
    if (res.kind === 'merge') {
      const target = Object.assign({}, res.matches[0]); // copy: "before" must survive the update
      const patch = DD().mergePatch(target, row, row.source, D().iso(deps.now()));
      if (Object.keys(patch).length) deps.store.updateTransaction(target.id, patch);
      return { kind: 'merge', row: Object.assign({}, target, patch), patch, before: target };
    }
    return { kind: res.kind, row, matches: res.matches, bill: res.bill };
  }

  /** The question for an ambiguous settle() result: which one is it, or "is this that bill?". @return {{kind, payload, card:function(string)}} */
  function question(s, o) {
    if (s.bill) {
      const payload = { side: 'bank', candidate: s.row, txn_id: s.matches[0].id, other: s.matches[0] };
      return { kind: 'bill_match', payload, card: (pid) => MSG().billMatch(pid, payload, o.today) };
    }
    return { kind: 'possible_duplicate', payload: { candidate: s.row, match_ids: s.matches.map((m) => m.id) }, card: (pid) => MSG().possibleDuplicate(pid, s.row, s.matches, o) };
  }

  /**
   * Card for a merge the bot decided on its own, with [Bukan, catat baru]. The merge already stands, so
   * its Pending is born resolved (never shows up in /review); it only keeps what is needed to split them.
   */
  function mergedCard(s, candidate, deps, o) {
    const prev = {};
    Object.keys(s.patch).forEach((k) => { prev[k] = s.before[k] === undefined ? '' : s.before[k]; });
    const pid = deps.store.addPending({
      kind: 'merge_check', txn_id: s.row.id, status: 'resolved', answer: 'merged',
      payload_json: JSON.stringify({ candidate, target_id: s.row.id, prev }), created_at: D().iso(deps.now()),
    });
    return MSG().mergedCard(s.row, o, pid);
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

  return { parseJson, opts, settle, question, mergedCard, ask };
})();

if (typeof module !== 'undefined') module.exports = { Ledger };
