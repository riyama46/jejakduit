// In-memory fakes for flow tests (Store / Telegram / OpenAI).
const categories = require('../fixtures/categories.js');

function makeDeps({ errorLog = [], rows = [], rules = [], state = {}, aiResult = null, aiError = null, now = '2026-12-11T13:05:00Z', balances = [], unparsed = [], recurring = [] } = {}) {
  const tx = rows.map((r) => Object.assign({}, r));
  const pending = [];
  const sent = [];
  const sentOpts = [];
  const inboxDone = {};
  const stateSet = {};
  const edits = [];
  const answers = [];
  const errors = [];
  const counters = {};
  let nextT = tx.length + 1;
  const aiCalls = [];
  const voided = {};
  const cards = {};
  let lastAsk = null;
  const store = {
    context: () => ({
      categories, rules, accounts: ['Cash', 'BCA', 'BNI', 'Jago', 'Koperasi SSR', 'Investment'],
      state: Object.assign({ default_account: 'BCA', location_words: '["spbu","pom","mall","plaza","stasiun","rest area"]', llm_monthly_cap: '1500' }, state, counters, stateSet),
    }),
    transactionsSince: (ymd) => tx.filter((r) => String(r.txn_date) >= ymd),
    appendTransactions: (newRows) => newRows.map((r) => { const w = Object.assign({ id: 'T' + String(nextT++).padStart(4, '0') }, r); tx.push(w); return w; }),
    updateTransaction: (id, patch) => Object.assign(tx.find((r) => r.id === id), patch),
    updateTransactions: (list) => list.forEach((x) => Object.assign(tx.find((r) => r.id === x.id), x.patch)),
    getTransaction: (id) => tx.find((r) => r.id === id) || null,
    addPending: (p) => { const id = 'P' + String(pending.length + 1).padStart(4, '0'); pending.push(Object.assign({ id, status: 'open' }, p)); return id; },
    setPendingMessage: (id, mid) => { pending.find((p) => p.id === id).tg_message_id = mid; },
    resolvePending: (id, answer) => Object.assign(pending.find((p) => p.id === id), { status: 'resolved', answer }),
    logError: (where, kind, message) => errors.push({ where, kind, message }),
    setState: (k, v) => { stateSet[k] = String(v); },
    pendingByKind: (k) => pending.filter((p) => p.kind === k),
    openPending: () => pending.filter((p) => p.status === 'open'),
    expirePending: (id) => Object.assign(pending.find((p) => p.id === id), { status: 'expired' }),
    errorsSince: (iso) => errorLog.filter((e) => Date.parse(e.at) >= Date.parse(iso)),
    balances: () => balances.map((b) => Object.assign({}, b)),
    unparsedEmails: () => unparsed.slice(),
    inboxFinish: (id, status) => { inboxDone[id] = status; },
    recurring: () => recurring.map((b) => Object.assign({}, b)),
    updateRecurring: (id, patch) => Object.assign(recurring.find((b) => b.id === id), patch),
    getPending: (id) => pending.find((p) => p.id === id) || null,
    bumpCounter: (k, n = 1) => { counters[k] = String(Number(counters[k] || 0) + n); },
    upsertRule: (r) => { const i = rules.findIndex((x) => x.pattern === r.pattern); if (i >= 0) Object.assign(rules[i], r); else rules.push(Object.assign({}, r)); },
    markVoided: (id) => { voided[id] = true; },
    canRestore: (id) => !!voided[id],
    rememberAsk: (q) => { lastAsk = q; },
    recallAsk: () => lastAsk,
    rememberCard: (mid, ids) => { cards[mid] = ids; },
    cardIds: (mid) => cards[mid] || null,
  };
  let mid = 100;
  const tg = {
    send: (chatId, card, o) => { sent.push(card); sentOpts.push(o || {}); return ++mid; },
    edit: (chatId, messageId, card) => edits.push({ messageId, card }),
    answerCallback: (id, text) => answers.push(text),
    typing: () => {},
    download: (fileId) => ({ fileId }),
  };
  const ai = {
    parseText: (text, ctx) => { aiCalls.push({ text, ctx }); if (aiError) throw aiError; return aiResult; },
    parseImage: (blob, caption, ctx) => { aiCalls.push({ blob, caption, ctx }); if (aiError) throw aiError; return aiResult; },
    transcribe: (blob, ctx) => { aiCalls.push({ blob, ctx }); if (aiError) throw aiError; return aiResult; },
  };
  return { recurring, deps: { store, tg, ai, now: () => new Date(now), props: { allowedChatId: '42' } }, sentOpts, stateSet, inboxDone, rules, voided, tx, pending, sent, edits, answers, errors, aiCalls, counters };
}

// 2026-12-11 20:00 WIB
const msg = (text, extra = {}) => Object.assign({ update_id: 900001, chat_id: 42, message_id: 7, date: 1796994000, text }, extra);

module.exports = { makeDeps, msg };
