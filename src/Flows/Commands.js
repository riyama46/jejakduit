/** Flow Commands (APP_FLOW). This build: /start, /help, /undo, /last. Others answer "not yet" until their flows land. */
const Commands = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const UNDO = () => (typeof Undo !== 'undefined' ? Undo : require('./Undo.js').Undo);
  const KNOWN = ['balance', 'summary', 'review', 'cash'];

  function handle(msg, deps) {
    const cmd = String(msg.text).trim().split(/\s+/)[0].slice(1).replace(/@.*$/, '').toLowerCase();
    if (cmd === 'start') {
      const ctx = deps.store.context();
      let owner = [];
      try { owner = JSON.parse(ctx.state.owner_name_patterns || '[]'); } catch (e) { owner = []; }
      deps.tg.send(msg.chat_id, MSG().start(MSG().setupChecks({
        email: !!ctx.state.last_bca_email_at, owner: owner.length > 0, jago: ctx.accounts.indexOf('Jago') >= 0,
      })));
    } else if (cmd === 'undo') {
      return UNDO().command(msg, deps);
    } else if (cmd === 'last') {
      return UNDO().last(msg, deps, Number(String(msg.text).trim().split(/\s+/)[1]) || 5);
    } else if (cmd === 'help') {
      deps.tg.send(msg.chat_id, MSG().help());
    } else if (KNOWN.indexOf(cmd) >= 0) {
      deps.tg.send(msg.chat_id, { text: MSG().notYet() });
    } else {
      deps.tg.send(msg.chat_id, MSG().unknownCommand());
    }
    return { status: 'done' };
  }
  return { handle };
})();

if (typeof module !== 'undefined') module.exports = { Commands };
