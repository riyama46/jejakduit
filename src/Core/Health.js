/**
 * Health: pure checks for job healthCheck (APP_FLOW Flow: Health check). Returns alerts to send
 * and State keys to set; the job does the IO. Times are ISO strings or Date.
 */
const Health = (() => {
  const DAY = 86400000;
  const KNOWN_SOURCES = ['text', 'voice', 'photo', 'statement', 'email', 'adjustment', 'recurring', 'pdf'];
  const ms_ = (v) => (v instanceof Date ? v.getTime() : Date.parse(String(v || '')));

  /**
   * @param {{now:Date, state:Object, errors:Object[], rows:Object[]}} input
   *   errors = ErrorLog rows; rows = recent Transactions rows.
   * @return {{alerts:{kind:string, n?:number, errKind?:string, pct?:number}[], setState:Object}}
   */
  function check(input) {
    const now = input.now.getTime();
    const st = input.state || {};
    const alerts = [];
    const setState = {};

    // 1. No BCA e-mail for > 3 days, once per outage.
    const lastBca = ms_(st.last_bca_email_at);
    if (lastBca && now - lastBca > 3 * DAY) {
      const sent = ms_(st.alert_bca_sent_at);
      if (!sent || sent < lastBca) {
        alerts.push({ kind: 'bca_email' });
        setState.alert_bca_sent_at = input.now;
      }
    }

    // 2. More than 5 of the same error in 24 h.
    const counts = {};
    (input.errors || []).forEach((e) => {
      const t = ms_(e.at);
      if (t && now - t <= DAY && e.kind) counts[e.kind] = (counts[e.kind] || 0) + 1;
    });
    Object.keys(counts).sort().forEach((k) => { if (counts[k] > 5) alerts.push({ kind: 'errors', errKind: k, n: counts[k] }); });

    // 3. LLM usage this month > 80% of the cap, once per month.
    const month = String(input.monthKey || '');
    const cap = Number(st.llm_monthly_cap || 0);
    const used = Number(st['llm_calls_' + month] || 0);
    if (cap > 0 && used > 0.8 * cap && st.alert_llm_month !== month) {
      alerts.push({ kind: 'llm_quota', pct: Math.floor((used / cap) * 100) });
      setState.alert_llm_month = month;
    }

    // 4. Rows from another writer (old n8n bot) in the last 24 h.
    const foreign = (input.rows || []).filter((r) => {
      const t = ms_(r.created_at);
      if (!t || now - t > DAY || r.status === 'void') return false;
      if (KNOWN_SOURCES.indexOf(r.source) < 0) return true;
      return ['text', 'voice', 'photo'].indexOf(r.source) >= 0 && !r.inbox_update_id;
    });
    if (foreign.length) alerts.push({ kind: 'foreign_rows', n: foreign.length });

    return { alerts, setState };
  }

  return { check };
})();

if (typeof module !== 'undefined') module.exports = { Health };
