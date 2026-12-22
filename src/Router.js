/**
 * Router: auth -> Inbox dedup (update_id) -> dispatch to a flow. Never throws.
 * deps = {store, tg, ai, now, props:{allowedChatId}}
 */
const Router = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('./Messages.js').Messages);
  const TE = () => (typeof TextEntry !== 'undefined' ? TextEntry : require('./Flows/TextEntry.js').TextEntry);
  const CMD = () => (typeof Commands !== 'undefined' ? Commands : require('./Flows/Commands.js').Commands);
  const CL = () => (typeof CategoryLearn !== 'undefined' ? CategoryLearn : require('./Flows/CategoryLearn.js').CategoryLearn);
  const AC = () => (typeof AccountChange !== 'undefined' ? AccountChange : require('./Flows/AccountChange.js').AccountChange);
  const UN = () => (typeof Undo !== 'undefined' ? Undo : require('./Flows/Undo.js').Undo);
  const CARDS = () => (typeof Cards !== 'undefined' ? Cards : require('./Flows/Cards.js').Cards);
  const ST = () => (typeof SelfTransfer !== 'undefined' ? SelfTransfer : require('./Flows/SelfTransfer.js').SelfTransfer);
  const VE = () => (typeof VoiceEntry !== 'undefined' ? VoiceEntry : require('./Flows/VoiceEntry.js').VoiceEntry);
  const PE = () => (typeof PhotoEntry !== 'undefined' ? PhotoEntry : require('./Flows/PhotoEntry.js').PhotoEntry);
  const PDF = () => (typeof PdfEntry !== 'undefined' ? PdfEntry : require('./Flows/PdfEntry.js').PdfEntry);
  const NC = () => (typeof NudgeCash !== 'undefined' ? NudgeCash : require('./Flows/NudgeCash.js').NudgeCash);
  const MUT = () => (typeof Mutasi !== 'undefined' ? Mutasi : require('./Flows/Mutasi.js').Mutasi);
  const CC = () => (typeof CashCheck !== 'undefined' ? CashCheck : require('./Flows/CashCheck.js').CashCheck);
  const RB = () => (typeof RecurringBills !== 'undefined' ? RecurringBills : require('./Flows/RecurringBills.js').RecurringBills);
  const AS = () => (typeof Assistant !== 'undefined' ? Assistant : require('./Flows/Assistant.js').Assistant);
  const RV = () => (typeof Review !== 'undefined' ? Review : require('./Flows/Review.js').Review);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./Core/DateWib.js').DateWib);

  function kindOf_(m) {
    if (m.voice) return 'voice';
    if (photoOf_(m)) return 'photo';
    if (isPdf_(m)) return 'pdf';
    return m.text ? 'text' : 'other'; // sticker, video, location, ...
  }
  const isPdf_ = (m) => !!(m && m.document) && (m.document.mime_type === 'application/pdf' || /\.pdf$/i.test(m.document.file_name || ''));
  /** Largest photo size, or an image sent as a file (uncompressed screenshot). */
  function photoOf_(m) {
    if (m && m.photo && m.photo.length) return m.photo[m.photo.length - 1];
    return m && m.document && /^image\//.test(m.document.mime_type || '') ? m.document : null;
  }

  /** Rows on the bot card Pal replied to, if any. */
  function replyIds_(m) {
    const kb = m.reply_to_message && m.reply_to_message.reply_markup;
    return kb ? CARDS().idsFromKeyboard(kb.inline_keyboard) : [];
  }

  function route(update, deps) {
    const cq = update.callback_query;
    const m = update.message || update.edited_message;
    const chatId = cq ? cq.from && cq.from.id : m && m.chat && m.chat.id;
    if (!chatId || String(chatId) !== String(deps.props.allowedChatId)) {
      deps.store.logError('Router', 'unauthorized', 'chat id not allowed', update.update_id, {});
      return 'unauthorized';
    }
    if (deps.store.inboxSeen(update.update_id)) return 'duplicate';

    const kind = cq ? 'callback' : update.edited_message ? 'edited' : kindOf_(m);
    let status = 'done'; let error = '';
    try {
      deps.store.inboxStart({
        update_id: update.update_id, chat_id: chatId, kind,
        msg_date: m ? D().iso(D().fromUnix(m.date)) : '', text: cq ? cq.data : String((m && (m.text || m.caption)) || '').slice(0, 500),
        file_id: m && m.voice ? m.voice.file_id : photoOf_(m) ? photoOf_(m).file_id : isPdf_(m) ? m.document.file_id : '',
      });
      if (kind === 'callback') status = callback_(cq, deps);
      else if (kind === 'edited') { deps.tg.send(chatId, MSG().editIgnored()); status = 'ignored'; }
      else if (kind === 'other') { deps.tg.send(chatId, MSG().unsupported()); status = 'ignored'; }
      else {
        const msg = { update_id: update.update_id, chat_id: chatId, message_id: m.message_id, date: m.date, text: m.text || '', caption: m.caption || '', reply_ids: replyIds_(m) };
        let r;
        if (kind === 'voice') r = VE().handle(Object.assign(msg, { voice: m.voice }), deps);
        else if (kind === 'photo') r = PE().handle(Object.assign(msg, { photo: photoOf_(m) }), deps);
        else if (kind === 'pdf') r = PDF().handle(Object.assign(msg, { document: m.document }), deps);
        else {
          const command = CMD().fromWords(msg.text);
          if (command) msg.text = command;
          r = /^\//.test(msg.text.trim()) ? CMD().handle(msg, deps) : TE().handle(msg, deps);
        }
        status = r.status; error = r.error || '';
      }
    } catch (e) {
      status = 'error'; error = e.message;
      deps.store.logError('Router', e.kind || 'exception', e.message, update.update_id, {});
      try {
        if (cq) deps.tg.answerCallback(cq.id, MSG().tapFailed());
        else deps.tg.send(chatId, e.kind === 'lock_timeout' ? MSG().sheetBusy() : /^openai/.test(e.kind || '') ? MSG().llmFailed() : MSG().failed());
      } catch (e2) { /* nothing else to do */ }
    }
    try { deps.store.inboxFinish(update.update_id, status, error); } catch (e) { deps.store.logError('Router', e.kind || 'exception', 'inboxFinish: ' + e.message, update.update_id, {}); }
    return status;
  }

  /** Flows that answer QuestionCards (Pending), each returns false for kinds it does not own. */
  function answerers_() { return [AS(), TE(), ST(), PE(), MUT(), NC(), CC(), RB(), PDF()]; }

  function callback_(cq, deps) {
    const parts = String(cq.data || '').split('|');
    const cb = {
      chat_id: cq.message.chat.id, message_id: cq.message.message_id, callback_id: cq.id, text: cq.message.text || '',
      keyboard: cq.message.reply_markup && cq.message.reply_markup.inline_keyboard,
    };
    const op = parts[0];
    let handled = false;
    if (op === 'p') {
      const pending = deps.store.getPending(parts[1]);
      handled = !!pending && answerers_().some((f) => f.answer(pending, Number(parts[2]), cb, deps));
    } else if (op === 'c' || op === 'cg' || op === 'cs') handled = CL().handle(parts, cb, deps);
    else if (op === 'a' || op === 'as' || op === 'x') handled = AC().handle(parts, cb, deps);
    else if (op === 'u' || op === 'ur') handled = UN().handle(parts, cb, deps);
    else if (op === 'm') handled = CARDS().menu(parts, cb, deps);
    else if (op === 'rv') handled = RV().handle(parts, cb, deps);
    if (!handled) deps.tg.answerCallback(cq.id, MSG().buttonExpired());
    return 'done';
  }

  return { route };
})();

if (typeof module !== 'undefined') module.exports = { Router };
