/** AccountPicker: [Akun] -> pick account -> row updated -> ConfirmCard edited in place. */
const AccountChange = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const CARDS = () => (typeof Cards !== 'undefined' ? Cards : require('./Cards.js').Cards);
  const PICKER = ['Cash', 'BCA', 'BNI', 'Jago', 'Koperasi SSR'];

  function handle(parts, cb, deps) {
    const [op, id, arg] = parts;
    const row = deps.store.getTransaction(id);
    if (!row || row.status !== 'ok') { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
    const ctx = deps.store.context();
    const accounts = PICKER.filter((a) => ctx.accounts.indexOf(a) >= 0 && a !== row.to_account);
    if (op === 'a') {
      CARDS().remember(cb, deps);
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().accountList(row, accounts, CARDS().opts(ctx, deps)));
    } else if (op === 'as') {
      if (accounts.indexOf(arg) < 0) { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
      if (arg !== row.account) deps.store.updateTransaction(id, { account: arg });
      CARDS().restore(cb, id, deps);
    } else if (op === 'x') {
      CARDS().restore(cb, id, deps);
    } else {
      return false;
    }
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }
  return { handle };
})();

if (typeof module !== 'undefined') module.exports = { AccountChange };
