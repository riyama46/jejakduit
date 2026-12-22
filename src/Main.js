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

/** Scheduled jobs (installTriggers). Each logs its result and never throws past ErrorLog. */
function runJob_(name, flow) {
  try {
    const r = flow.run(Object.assign(deps_(), { chatId: Number(Props.get('ALLOWED_CHAT_ID')) }));
    console.log(name, JSON.stringify(r));
    return r;
  } catch (err) {
    Log.error(name, err.kind || 'exception', err && err.message, '', {});
    return null;
  }
}
/** Job: Sunday 20:00 WIB. */
function weeklyRecap() { return runJob_('weeklyRecap', WeeklyRecap); }
/** Job: daily 09:00 WIB. */
function healthCheck() { return runJob_('healthCheck', HealthCheck); }
/** Job: daily 07:00 WIB. Bills from the Recurring tab. */
function recurringBills() { return runJob_('recurringBills', RecurringBills); }
/** Job: 1st of the month 08:00 WIB, report on the month before. */
function monthlyReport() { return runJob_('monthlyReport', MonthlyReport); }
/** Job: daily 21:00 WIB (also the Monday recap reminder). */
function nudgeCash() { return runJob_('nudgeCash', NudgeCash); }

/**
 * Telegram webhook. Never throws back to Telegram.
 * ContentService answers with a 302, which Telegram treats as a failure and redelivers; HtmlService
 * answers 200 directly (DECISIONS B-014). An HtmlService page can call this project's global
 * functions, so it is returned ONLY after the webhook key matched.
 */
function doPost(e) {
  const key = e && e.parameter && e.parameter.k;
  if (!key || key !== Props.get('WEBHOOK_KEY')) {
    try { Log.error('doPost', 'unauthorized', 'bad webhook key', '', {}); } catch (err) { /* still answer */ }
    return ContentService.createTextOutput('');
  }
  try {
    Router.route(JSON.parse(e.postData.contents), deps_());
  } catch (err) {
    Log.error('doPost', 'exception', err && err.message, '', {});
  }
  return HtmlService.createHtmlOutput('');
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
