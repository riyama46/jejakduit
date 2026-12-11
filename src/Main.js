/**
 * Entry points: doPost (Telegram webhook), doGet (health ping), setup(), devSimulate().
 */

function deps_() {
  return { store: Store, tg: Telegram, ai: OpenAI, now: () => new Date(), props: { allowedChatId: Props.get('ALLOWED_CHAT_ID') } };
}

/** Job: every 15 min (installTriggers). Bank e-mails -> Transactions, one silent EmailBatchCard. */
function pollBankEmails() {
  const deps = Object.assign(deps_(), { gmail: Gmail });
  const r = EmailIngest.run(deps);
  console.log('pollBankEmails', JSON.stringify(r));
  return r;
}

/** Telegram webhook. Always returns empty 200; never throws back to Telegram. */
function doPost(e) {
  try {
    const key = e && e.parameter && e.parameter.k;
    if (!key || key !== Props.get('WEBHOOK_KEY')) {
      Log.error('doPost', 'unauthorized', 'bad webhook key', '', {});
    } else {
      Router.route(JSON.parse(e.postData.contents), deps_());
    }
  } catch (err) {
    Log.error('doPost', 'exception', err && err.message, '', {});
  }
  return ContentService.createTextOutput('');
}

/** Health ping only. Never exposes data (SEC-1). */
function doGet() {
  return ContentService.createTextOutput('ok');
}

/**
 * Dev harness (TECH_SPEC TST-2): run one fake update through the real Router against
 * the Dev Sheet. Edit the text and run from the Apps Script editor.
 */
function devSimulate(updateJson) {
  const chatId = Number(Props.get('ALLOWED_CHAT_ID'));
  const update = updateJson || {
    update_id: Math.floor(Date.now() / 1000),
    message: { message_id: 1, date: Math.floor(Date.now() / 1000), chat: { id: chatId }, text: 'parkir 5rb, kopi 18rb' },
  };
  const result = Router.route(update, deps_());
  console.log('devSimulate ->', result);
  return result;
}
