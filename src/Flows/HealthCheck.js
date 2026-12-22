/**
 * Job `healthCheck` (APP_FLOW Flow: Health check), daily 09:00 WIB. Sends AlertMessages.
 * deps = {store, tg, now, chatId}
 */
const HealthCheck = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const H = () => (typeof Health !== 'undefined' ? Health : require('../Core/Health.js').Health);

  function run(deps) {
    const now = deps.now();
    const today = D().ymd(now);
    const res = H().check({
      now, state: deps.store.context().state, monthKey: today.slice(0, 7),
      errors: deps.store.errorsSince(D().iso(new Date(now.getTime() - 86400000))),
      rows: deps.store.transactionsSince(D().addDays(today, -7)),
    });
    res.alerts.forEach((a) => deps.tg.send(deps.chatId, MSG().alert(a)));
    Object.keys(res.setState).forEach((k) => {
      const v = res.setState[k];
      deps.store.setState(k, v instanceof Date ? D().iso(v) : v);
    });
    return { alerts: res.alerts.map((a) => a.kind) };
  }

  return { run };
})();

if (typeof module !== 'undefined') module.exports = { HealthCheck };
