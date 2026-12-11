/**
 * setup(): idempotent. Adds tabs/columns/State keys/categories from TECH_SPEC §4,
 * then registers the webhook and bot commands. Never writes balances, never reorders A–W.
 */
const SETUP_TABS = {
  Rules: ['pattern', 'match', 'category_id', 'nature', 'type_override', 'source', 'hits', 'created_at', 'updated_at'],
  Pending: ['id', 'created_at', 'kind', 'txn_id', 'payload_json', 'tg_message_id', 'status', 'answer', 'resolved_at'],
  ErrorLog: ['at', 'where', 'kind', 'message', 'update_id', 'context_json'],
};
const SETUP_TX_EXTRA = ['ref_no', 'verified', 'verified_at', 'verified_by', 'flag', 'email_msg_id'];
const SETUP_STATE = {
  stt_model: 'gpt-4o-mini-transcribe', default_account: 'BCA', bot_language: 'id', owner_name_patterns: '[]',
  location_words: '["spbu","pom","mall","plaza","stasiun","rest area"]', llm_monthly_cap: '1500',
};

function setup() {
  const missing = Props.missing();
  if (missing.length) throw new Error('Isi Script Properties dulu: ' + missing.join(', '));
  setupSheet_();
  setupWebhook_();
  console.log('setup selesai');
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
    const extra = ['coffee', 'coffe', 'tomoro', 'kopi kenangan', 'bakmi', 'bakso', 'steak'].filter((a) => have.indexOf(a) < 0);
    if (extra.length) Sheets.updateBy('Categories', 'id', 'food', { aliases: [food.aliases].concat(extra).filter(Boolean).join(', ') });
  }
}

function setupWebhook_() {
  const url = ScriptApp.getService().getUrl();
  if (!url) throw new Error('Deploy dulu sebagai Web App (Deploy > New deployment > Web app).');
  Telegram.api('setWebhook', {
    url: url + '?k=' + Props.get('WEBHOOK_KEY'),
    allowed_updates: ['message', 'edited_message', 'callback_query'], max_connections: 1, drop_pending_updates: true,
  });
  Telegram.api('setMyCommands', { commands: [
    { command: 'last', description: '5 transaksi terakhir' },
    { command: 'balance', description: 'saldo semua akun' },
    { command: 'summary', description: 'ringkasan bulan ini' },
    { command: 'review', description: 'yang perlu kamu cek' },
    { command: 'cash', description: 'cek uang di dompet, contoh /cash 150rb' },
    { command: 'undo', description: 'batalkan transaksi terakhir' },
    { command: 'help', description: 'cara pakai' },
  ] });
  const info = Telegram.api('getWebhookInfo', {});
  console.log('getWebhookInfo', JSON.stringify(Object.assign({}, info, { url: '[hidden]' })));
}
