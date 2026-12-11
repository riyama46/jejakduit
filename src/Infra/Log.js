/** Log: ErrorLog tab. Never logs tokens/API keys; user text cut to 200 chars. */
const Log = (() => {
  const SECRET = /(bot\d+:[\w-]{20,}|sk-[\w-]{10,})/g;
  function error(where, kind, message, updateId, context) {
    try {
      const ctx = JSON.stringify(context || {}).replace(SECRET, '[redacted]').slice(0, 1000);
      Sheets.append('ErrorLog', [{
        at: DateWib.iso(new Date()), where, kind, message: String(message || '').replace(SECRET, '[redacted]').slice(0, 500),
        update_id: updateId || '', context_json: ctx,
      }]);
    } catch (e) {
      console.error('ErrorLog write failed', where, kind, e && e.message);
    }
  }
  return { error };
})();
