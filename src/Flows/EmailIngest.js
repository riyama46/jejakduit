/**
 * Flow EmailIngest (APP_FLOW): job pollBankEmails every 15 min. No AI (DEC-004).
 * deps = {store, tg, gmail, now, props:{allowedChatId}}; gmail = {fetch() -> [{id, from, subject, body}], mark(id, 'processed'|'unparsed')}.
 */
const EmailIngest = (() => {
  const EP = () => (typeof EmailParse !== 'undefined' ? EmailParse : require('../Core/EmailParse.js').EmailParse);
  const CLS = () => (typeof Classify !== 'undefined' ? Classify : require('../Core/Classify.js').Classify);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const ST = () => (typeof SelfTransfer !== 'undefined' ? SelfTransfer : require('./SelfTransfer.js').SelfTransfer);
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const MAX_PER_CARD = 10;
  const SILENT = { disable_notification: true };

  const MAX_BACKFILL = 60; // about 2 seconds each; Apps Script stops at 6 minutes
  const MAX_BACK_DAYS = 120;

  /** /email 30 nov: bank mails older than the 7 days the job reads. */
  function command(msg, deps) {
    const say = (card) => { deps.tg.send(msg.chat_id, card); return { status: 'done' }; };
    const today = D().ymd(deps.now());
    const arg = D().relative(String(msg.text).trim().split(/\s+/).slice(1).join(' '), deps.now());
    if (!arg || !arg.date) return say(MSG().emailHow());
    if (D().diffDays(today, arg.date) < 7) return say(MSG().emailAuto());
    if (D().diffDays(today, arg.date) > MAX_BACK_DAYS) return say(MSG().emailTooOld(MAX_BACK_DAYS));
    deps.tg.typing(msg.chat_id);
    const r = run(deps, { since: arg.date });
    if (r.error) { deps.tg.send(msg.chat_id, MSG().emailFailed()); return { status: 'error', error: r.error }; }
    return say(MSG().emailDone(r, arg.date, today));
  }

  /**
   * @param {{since:string}} [back] read older mails from this date instead of the last 7 days
   * @return {{written:number, merged:number, asked:number, unparsed:number, skipped:number, left?:number, error?:string}}
   */
  function run(deps, back) {
    const out = { written: 0, merged: 0, asked: 0, unparsed: 0, skipped: 0 };
    let msgs;
    try {
      if (back) { const r = deps.gmail.fetchSince(back.since, MAX_BACKFILL); msgs = r.msgs; out.left = r.left; } else msgs = deps.gmail.fetch();
    } catch (e) {
      deps.store.logError('EmailIngest', 'gmail', e.message, '', {});
      return Object.assign(out, { error: e.message });
    }
    if (!msgs.length) return out;
    const chatId = deps.props.allowedChatId;
    const ctx = deps.store.context();
    const nowIso = D().iso(deps.now());
    const base = {
      categories: ctx.categories, rules: ctx.rules, locationWords: LG().parseJson(ctx.state.location_words, []),
      ownerPatterns: CLS().ownerPatterns(ctx.state.owner_name_patterns), nowIso,
    };
    const fresh = [];
    let sawBca = false;

    msgs.forEach((m) => {
      try {
        const p = EP().parse(m);
        if (!p.ok) {
          if (p.reason === 'not_successful' || p.reason === 'not_transaction') { out.skipped++; deps.gmail.mark(m.id, 'processed'); return; }
          out.unparsed++;
          deps.store.logError('EmailIngest', 'parse_email', `${p.bank || 'unknown'} ${p.reason}`, '', { subject: String(m.subject || '').slice(0, 100) });
          deps.gmail.mark(m.id, 'unparsed');
          return;
        }
        if (p.bank === 'BCA') sawBca = true;
        const c = CLS().fromEmail(p, Object.assign({ msgId: m.id, subject: m.subject }, base));
        const toWrite = [];
        c.rows.forEach((row) => {
          const s = LG().settle(row, deps);
          if (s.kind === 'merge') out.merged++;
          else if (s.kind === 'ambiguous') {
            out.asked++;
            const o = LG().opts(ctx, D().ymd(deps.now()));
            const q = LG().question(s, o);
            LG().ask(q.kind, q.payload, chatId, deps, q.card, SILENT);
          } else toWrite.push(row);
        });
        if (c.ask) { out.asked++; ST().ask(c.ask.row, 'to', chatId, deps, SILENT); }
        if (toWrite.length) fresh.push.apply(fresh, deps.store.appendTransactions(toWrite));
        deps.gmail.mark(m.id, 'processed');
      } catch (e) {
        deps.store.logError('EmailIngest', e.kind || 'exception', e.message, '', { subject: String(m.subject || '').slice(0, 100) });
      }
    });

    if (sawBca && !back) deps.store.setState('last_bca_email_at', nowIso);
    out.written = fresh.length;
    if (fresh.length) {
      const o = LG().opts(ctx, D().ymd(deps.now()));
      // A first run can bring in a week of mail: keep each card readable and under Telegram's 4096 characters.
      for (let i = 0; i < fresh.length; i += MAX_PER_CARD) deps.tg.send(chatId, MSG().emailBatchCard(fresh.slice(i, i + MAX_PER_CARD), o), SILENT);
    }
    return out;
  }

  return { run, command };
})();

if (typeof module !== 'undefined') module.exports = { EmailIngest };
