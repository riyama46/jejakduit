/**
 * setup(): idempotent. Adds tabs/columns/State keys/categories from TECH_SPEC §4,
 * then registers the webhook and bot commands. Never writes balances, never reorders A–W.
 */
const SETUP_TABS = {
  Rules: ['pattern', 'match', 'category_id', 'nature', 'type_override', 'source', 'hits', 'created_at', 'updated_at'],
  Pending: ['id', 'created_at', 'kind', 'txn_id', 'payload_json', 'tg_message_id', 'status', 'answer', 'resolved_at'],
  Recurring: ['id', 'name', 'type', 'amount', 'account', 'to_account', 'category_id', 'nature', 'cycle', 'interval', 'day', 'start_date', 'end_date', 'mode', 'last_run', 'active'],
  ErrorLog: ['at', 'where', 'kind', 'message', 'update_id', 'context_json'],
};
const SETUP_TX_EXTRA = ['ref_no', 'verified', 'verified_at', 'verified_by', 'flag', 'email_msg_id'];
const SETUP_STATE = {
  stt_model: 'gpt-4o-mini-transcribe', default_account: 'BCA', bot_language: 'id', owner_name_patterns: '[]',
  location_words: '["spbu","pom","mall","plaza","stasiun","rest area"]', llm_monthly_cap: '1500',
};

function setup() {
  const need = ['TELEGRAM_BOT_TOKEN', 'OPENAI_API_KEY'].filter((k) => !Props.get(k));
  if (need.length) throw new Error(Messages.setupUi.missing(need));
  if (!Props.get('WEBHOOK_KEY')) Props.set('WEBHOOK_KEY', Utilities.getUuid().replace(/-/g, ''));
  if (!Props.get('ALLOWED_CHAT_ID')) Props.set('ALLOWED_CHAT_ID', detectChatId_());
  setupSheet_();
  setupOwner_();
  setupWebhook_();
  Gmail.ensureLabels();
  installTriggers();
  Telegram.send(Number(Props.get('ALLOWED_CHAT_ID')), Messages.help());
  console.log('setup selesai. Cek Telegram: bot sudah kirim pesan bantuan.');
}

/** ALLOWED_CHAT_ID from the private chat that last messaged the bot (needs webhook off). */
function detectChatId_() {
  Telegram.api('deleteWebhook', { drop_pending_updates: false });
  const updates = Telegram.api('getUpdates', { limit: 100 });
  const ids = {};
  updates.forEach((u) => {
    const m = u.message || u.edited_message;
    if (m && m.chat && m.chat.type === 'private') ids[m.chat.id] = true;
  });
  const list = Object.keys(ids);
  if (list.length !== 1) {
    throw new Error(list.length ? Messages.setupUi.manyChats : Messages.setupUi.sayHi);
  }
  return list[0];
}

/** State.owner_name_patterns from the greeting in bank mails; never overwrites a value Pal filled in. */
function setupOwner_() {
  const row = Sheets.readAll('State').find((r) => r.key === 'owner_name_patterns');
  if (row && Classify.ownerPatterns(row.value).length) return;
  const patterns = Classify.patternsForName(Gmail.ownerName());
  if (patterns.length) Store.setState('owner_name_patterns', JSON.stringify(patterns));
}

/** Sheet part only (safe to run before the bot exists). */
function setupSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SETUP_TABS).forEach((name) => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastColumn() === 0) { sh.getRange(1, 1, 1, SETUP_TABS[name].length).setValues([SETUP_TABS[name]]); sh.setFrozenRows(1); }
  });

  // Transactions: append X–AC after the existing columns (A–W untouched).
  const tx = ss.getSheetByName('Transactions');
  const hs = Sheets.headers('Transactions');
  if (hs.indexOf('status') !== 22) throw new Error('Transactions kolom W bukan "status"; berhenti supaya formula Accounts aman.');
  const add = SETUP_TX_EXTRA.filter((h) => hs.indexOf(h) < 0);
  if (add.length) {
    const need = hs.length + add.length - tx.getMaxColumns();
    if (need > 0) tx.insertColumnsAfter(tx.getMaxColumns(), need);
    tx.getRange(1, hs.length + 1, 1, add.length).setValues([add]);
  }

  // State keys (only when missing; never overwrite Pal's values).
  const state = {};
  Sheets.readAll('State').forEach((r) => { state[r.key] = true; });
  const newKeys = Object.keys(SETUP_STATE).filter((k) => !state[k]).map((k) => ({ key: k, value: SETUP_STATE[k] }));
  Sheets.append('State', newKeys);

  // Categories: new category + food aliases.
  const cats = Sheets.readAll('Categories');
  if (!cats.some((c) => c.id === 'income-ewallet-withdraw')) {
    Sheets.append('Categories', [{ id: 'income-ewallet-withdraw', group: 'Income', name: 'E-wallet withdraw', type: 'income', default_nature: '', aliases: 'tarik saldo, withdraw gopay, withdraw shopeepay', active: true }]);
  }
  const food = cats.find((c) => c.id === 'food');
  if (food) {
    const have = String(food.aliases || '').split(',').map((a) => a.trim().toLowerCase());
    const extra = ['mcdonalds', 'warkop', 'bubur', 'coffee', 'coffe', 'tomoro', 'kopi kenangan', 'bakmi', 'bakso', 'steak'].filter((a) => have.indexOf(a) < 0);
    if (extra.length) Sheets.updateBy('Categories', 'id', 'food', { aliases: [food.aliases].concat(extra).filter(Boolean).join(', ') });
  }
}

function setupWebhook_() {
  const url = Props.get('WEBAPP_URL');
  if (!url) throw new Error('URL Web app belum diisi. Salin dari Deploy > Manage deployments (berakhiran /exec), lalu isi di menu JejakDuit > Setup bot.');
  if (/\/dev$/.test(url)) throw new Error('URL Web App terbaca /dev. Salin URL Web app (berakhiran /exec) dari Deploy > Manage deployments ke Script Property WEBAPP_URL, lalu jalankan setup lagi.');
  Telegram.api('setWebhook', {
    url: url + '?k=' + Props.get('WEBHOOK_KEY'),
    allowed_updates: ['message', 'edited_message', 'callback_query'], max_connections: 1, drop_pending_updates: true,
  });
  Telegram.api('setMyCommands', { commands: [
    { command: 'last', description: '5 transaksi terakhir' },
    { command: 'balance', description: 'saldo semua akun' },
    { command: 'summary', description: 'ringkasan bulan ini' },
    { command: 'report', description: 'laporan bulanan' },
    { command: 'bills', description: 'tagihan rutin' },
    { command: 'review', description: 'yang perlu kamu cek' },
    { command: 'cash', description: 'cek uang di dompet, contoh /cash 150rb' },
    { command: 'undo', description: 'batalkan transaksi terakhir' },
    { command: 'help', description: 'cara pakai' },
  ] });
  const info = Telegram.api('getWebhookInfo', {});
  console.log('getWebhookInfo', JSON.stringify(Object.assign({}, info, { url: '[hidden]' })));
  if (info.last_error_message) console.warn('Webhook error dari Telegram: ' + info.last_error_message);
}

/** Time-driven jobs (TECH_SPEC §5 Triggers). Idempotent: replaces this project's own triggers. */
const JOB_TRIGGERS = ['pollBankEmails', 'weeklyRecap', 'healthCheck', 'nudgeCash', 'recurringBills', 'monthlyReport'];
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (JOB_TRIGGERS.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('pollBankEmails').timeBased().everyMinutes(15).create();
  // Hours follow appsscript.json timeZone (Asia/Jakarta = WIB).
  ScriptApp.newTrigger('weeklyRecap').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(20).nearMinute(0).create();
  ScriptApp.newTrigger('healthCheck').timeBased().everyDays(1).atHour(9).nearMinute(0).create();
  ScriptApp.newTrigger('nudgeCash').timeBased().everyDays(1).atHour(21).nearMinute(0).create();
  ScriptApp.newTrigger('recurringBills').timeBased().everyDays(1).atHour(7).nearMinute(0).create();
  ScriptApp.newTrigger('monthlyReport').timeBased().onMonthDay(1).atHour(8).nearMinute(0).create();
  console.log('Trigger aktif: pollBankEmails tiap 15 menit, recurringBills 07:00, monthlyReport tanggal 1 08:00, healthCheck 09:00, nudgeCash 21:00, weeklyRecap Minggu 20:00.');
}
