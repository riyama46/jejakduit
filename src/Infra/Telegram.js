/** Telegram Bot API via UrlFetchApp. Retries: 429 -> retry_after; 5xx/timeout -> 2 retries (1s, 3s). */
const Telegram = (() => {
  function api(method, payload) {
    const url = 'https://api.telegram.org/bot' + Props.get('TELEGRAM_BOT_TOKEN') + '/' + method;
    const waits = [1000, 3000];
    for (let attempt = 0; ; attempt++) {
      let code = 0; let body = {};
      try {
        const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true });
        code = res.getResponseCode();
        body = JSON.parse(res.getContentText() || '{}');
      } catch (e) { code = 599; body = { description: 'fetch failed' }; }
      if (code === 200 && body.ok) return body.result;
      const retryable = code === 429 || code >= 500;
      if (!retryable || attempt >= waits.length) {
        const err = new Error(`telegram ${method} ${code}: ${body.description || ''}`);
        err.kind = code === 429 ? 'telegram_429' : code >= 500 ? 'telegram_5xx' : 'telegram_4xx';
        throw err;
      }
      const ra = body.parameters && body.parameters.retry_after;
      Utilities.sleep(code === 429 && ra ? ra * 1000 : waits[attempt]);
    }
  }
  const markup_ = (card) => (card.keyboard && card.keyboard.length ? { inline_keyboard: card.keyboard } : undefined);
  /** @return {number} message_id */
  function send(chatId, card, opts) {
    const p = Object.assign({ chat_id: chatId, text: card.text, parse_mode: 'HTML', reply_markup: markup_(card) }, opts || {});
    return api('sendMessage', p).message_id;
  }
  /** A double tap edits a card to what it already shows; Telegram answers 400 for that, which is fine here. */
  function edit(chatId, messageId, card) {
    try { return edit_(chatId, messageId, card); } catch (e) {
      if (/message is not modified/.test(e.message)) return null;
      throw e;
    }
  }
  function edit_(chatId, messageId, card) {
    return api('editMessageText', { chat_id: chatId, message_id: messageId, text: card.text, parse_mode: 'HTML', reply_markup: markup_(card) || { inline_keyboard: [] } });
  }
  function answerCallback(id, text) { try { api('answerCallbackQuery', { callback_query_id: id, text: text || '' }); } catch (e) { /* expired query */ } }
  function typing(chatId) { try { api('sendChatAction', { chat_id: chatId, action: 'typing' }); } catch (e) { /* cosmetic */ } }
  /** Download a file the bot received. The file URL holds the token: it is never logged or passed on. */
  function download(fileId) {
    const f = api('getFile', { file_id: fileId });
    const res = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + Props.get('TELEGRAM_BOT_TOKEN') + '/' + f.file_path, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) { const e = new Error('telegram download ' + res.getResponseCode()); e.kind = 'telegram_file'; throw e; }
    return res.getBlob();
  }
  return { api, send, edit, answerCallback, typing, download };
})();
