/** Flow Commands (APP_FLOW): /start, /help, /undo, /last, /balance, /summary, /report, /bills, /review, /cash, /email. */
const Commands = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const UNDO = () => (typeof Undo !== 'undefined' ? Undo : require('./Undo.js').Undo);
  const RV = () => (typeof Review !== 'undefined' ? Review : require('./Review.js').Review);
  const CC = () => (typeof CashCheck !== 'undefined' ? CashCheck : require('./CashCheck.js').CashCheck);
  const RB = () => (typeof RecurringBills !== 'undefined' ? RecurringBills : require('./RecurringBills.js').RecurringBills);
  const MR = () => (typeof MonthlyReport !== 'undefined' ? MonthlyReport : require('./MonthlyReport.js').MonthlyReport);
  const EI = () => (typeof EmailIngest !== 'undefined' ? EmailIngest : require('./EmailIngest.js').EmailIngest);
  const RP = () => (typeof Report !== 'undefined' ? Report : require('../Core/Report.js').Report);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);

  function summary_(msg, deps) {
    const today = D().ymd(deps.now());
    const ym = RP().monthArg(String(msg.text).trim().split(/\s+/).slice(1).join(' '), today);
    if (!ym) { deps.tg.send(msg.chat_id, MSG().summaryBadMonth()); return { status: 'done' }; }
    const s = RP().summarize(deps.store.transactionsSince(ym + '-01'), ym);
    deps.tg.send(msg.chat_id, MSG().summaryCard(ym, s, LG().opts(deps.store.context(), today)));
    return { status: 'done' };
  }

  /** Whole messages that mean a command, for typing without the slash. */
  const WORDS = {
    saldo: 'balance', 'cek saldo': 'balance', undo: 'undo', batal: 'undo', batalin: 'undo', batalkan: 'undo',
    rekap: 'summary', ringkasan: 'summary', help: 'help', bantuan: 'help', menu: 'help', 'cek cash': 'cash', 'cek dompet': 'cash',
    laporan: 'report', 'laporan bulanan': 'report', 'laporan bulan lalu': 'report', 'laporan bulan ini': 'report bulan ini', tagihan: 'bills', 'tagihan rutin': 'bills',
  };
  /** "Saldo?" -> "/balance"; null when the text is not one of the words above. */
  function fromWords(text) {
    const c = WORDS[String(text || '').toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim()];
    return c ? '/' + c : null;
  }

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
    } else if (cmd === 'balance') {
      deps.tg.send(msg.chat_id, MSG().balanceCard(RP().balances(deps.store.balances())));
    } else if (cmd === 'summary') {
      return summary_(msg, deps);
    } else if (cmd === 'report') {
      return MR().command(msg, deps);
    } else if (cmd === 'bills') {
      return RB().command(msg, deps);
    } else if (cmd === 'review') {
      return RV().command(msg, deps);
    } else if (cmd === 'email') {
      return EI().command(msg, deps);
    } else if (cmd === 'cash') {
      return CC().command(msg, deps);
    } else {
      deps.tg.send(msg.chat_id, MSG().unknownCommand());
    }
    return { status: 'done' };
  }
  return { handle, fromWords };
})();

if (typeof module !== 'undefined') module.exports = { Commands };
