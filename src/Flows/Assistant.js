/**
 * Assistant (beyond spec v1.0): the parts of a message that are not a new entry.
 * edits   "yang tadi harusnya 25rb", "hapus yang kopi"  -> row changed, one tap puts it back
 * queries "minggu ini habis berapa buat makan?"          -> answered from the Sheet by Core/Ask
 * reply   small talk                                     -> short text, never with figures in it
 * The AI (OpenAI.parseText) only says what is meant; this file checks it and does the work.
 */
const Assistant = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const LG = () => (typeof Ledger !== 'undefined' ? Ledger : require('./Ledger.js').Ledger);
  const CL = () => (typeof CategoryLearn !== 'undefined' ? CategoryLearn : require('./CategoryLearn.js').CategoryLearn);
  const RV = () => (typeof Review !== 'undefined' ? Review : require('./Review.js').Review);
  const RP = () => (typeof Report !== 'undefined' ? Report : require('../Core/Report.js').Report);
  const CAT = () => (typeof Categorize !== 'undefined' ? Categorize : require('../Core/Categorize.js').Categorize);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('../Core/Nature.js').Nature);
  const ASK = () => (typeof Ask !== 'undefined' ? Ask : require('../Core/Ask.js').Ask);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const RECENT = 8;
  const MAX_LIST = 8;
  const MAX_NAMED = 8;
  const FILLER = new Set(('yang yg itu ini tadi barusan terakhir kemarin dari untuk buat dan sama dengan atau aja saja nya dong deh sih kan udah sudah lagi masih ada aku kamu mau tolong coba bisa '
    + 'harusnya seharusnya jadi jadiin bukan salah benar ganti gantiin ubah ubahin edit koreksi pindah pindahin masuk masukin catat catatan dicatat pakai pake bayar beli tanggal tgl jam hari minggu bulan tahun '
    + 'hapus hapusin apus batal batalin batalkan cancel undo delete dobel double semua dua tiga transaksi transfer debit kredit trsf banking switching interchange fast biaya uang duit need want '
    + 'januari februari maret april mei juni juli agustus september oktober november desember').split(' '));
  const CANCEL = /\b((di)?(hapus|apus|batal|hilang|buang)(in|kan|lah)?|cancel|undo|delete|remove|void|del|salah|jangan|dobel|double|duplikat|((ng|g|en)?ga?k?|tidak) jadi)\b/i;
  const JUST_NOW = /\b(tadi|barusan|terakhir)\b/i;
  const CHANGES = /\b(harusnya|seharusnya|jadi|jadiin|bukan|salah|ganti\w*|ubah\w*|koreksi|cuma|ternyata)\b/i;
  const words_ = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d/.test(w));
  const num_ = (r) => Number(String(r.id).slice(1)) || 0;

  /** Rows Pal can mean: those on the card he replied to first, then the newest, then older ones named in the message. */
  function recent(msg, deps) {
    const ok = deps.store.transactionsSince('0000-00-00').filter((r) => r.status === 'ok').sort((a, b) => num_(b) - num_(a));
    const replied = (msg.reply_ids || []).map((id) => ok.find((r) => r.id === id)).filter(Boolean);
    const rows = replied.concat(ok.filter((r) => replied.indexOf(r) < 0)).slice(0, Math.max(RECENT, replied.length));
    return rows.concat(named_(msg.text, ok, []).filter((r) => rows.indexOf(r) < 0).slice(0, MAX_NAMED));
  }

  /** Rows whose merchant or note holds a word from the message, in the order given. */
  function named_(text, rows, skip) {
    const wanted = words_(text).filter((w) => !FILLER.has(w) && skip.indexOf(w) < 0);
    if (!wanted.length) return [];
    return rows.filter((r) => {
      const has = words_(r.merchant + ' ' + r.note);
      return wanted.some((w) => has.some((h) => h === w || (w.length >= 4 && h.indexOf(w) === 0)));
    });
  }

  /** The same rows as prompt lines, numbered from 1. */
  function describe(rows, msg) {
    const replied = msg.reply_ids || [];
    return rows.map((r, i) => [`${i + 1}.`, r.txn_date, r.type, r.amount, r.account + (r.to_account ? '>' + r.to_account : ''), r.category_id || '-',
      JSON.stringify(String(r.note || r.merchant || '').slice(0, 40)), replied.indexOf(r.id) >= 0 ? '(pesan yang dibalas Pal)' : ''].join(' ').trim());
  }

  /** @return {boolean} true when something was answered */
  function handle(parsed, rows, msg, ctx, deps, opts) {
    const named = NT().stated(msg.text); // a label Pal did not name is the AI's guess, never a correction
    const edits = (parsed.edits || []).slice(0, RECENT).map((e) => (named ? e : Object.assign({}, e, { nature: null })));
    const queries = (parsed.queries || []).slice(0, 3);
    if (edits.length) edit_(edits, rows, msg, ctx, deps, opts);
    if (queries.length) query_(queries, msg, ctx, deps, opts);
    return edits.length + queries.length > 0;
  }

  // ---- edits ----
  function edit_(edits, rows, msg, ctx, deps, opts) {
    const voided = [];
    // A category or account name ("masukin ke bensin") says what to change, not which row.
    const skip = words_(ctx.accounts.concat(ctx.categories.map((c) => `${c.id} ${c.name} ${c.aliases || ''}`)).join(' '));
    const ok = deps.store.transactionsSince('0000-00-00').filter((r) => r.status === 'ok').sort((a, b) => num_(b) - num_(a));
    const named = (msg.reply_ids || []).length || JUST_NOW.test(msg.text) ? [] : named_(msg.text, ok, skip);
    edits.forEach((e0) => {
      const row = rows[Number(e0.row) - 1];
      // Only Pal's own words cancel a row; the AI also answers "undo" to a sentence it does not get.
      if (e0.action === 'undo' && !CANCEL.test(msg.text)) { deps.tg.send(msg.chat_id, MSG().editUnclear()); return; }
      const target = row || named[0];
      // "yang 9jt dari Maju Jaya itu gaji": the rounded amount points at the row, it is not a new amount.
      const pointing = target && e0.amount && !CHANGES.test(msg.text) && Math.abs(e0.amount - Number(target.amount)) <= Number(target.amount) * 0.05;
      const e = pointing ? Object.assign({}, e0, { amount: null }) : e0;
      if (!row) { askTarget_(e, (named.length ? named : rows).slice(0, 5), msg, deps, opts); return; }
      if (named.length && !named.some((n) => n.id === row.id)) { askTarget_(e, named.slice(0, 4).concat(row), msg, deps, opts); return; }
      if (e.action === 'undo') { voided.push(void_(row, deps)); return; }
      deps.tg.send(msg.chat_id, change_(row, e, D().fromUnix(msg.date), ctx, deps, opts));
    });
    if (voided.length) deps.tg.send(msg.chat_id, MSG().confirmCard(voided, opts));
  }

  function void_(row, deps) {
    deps.store.updateTransaction(row.id, { status: 'void' });
    deps.store.markVoided(row.id);
    return Object.assign({}, row, { status: 'void' });
  }

  /** Apply one change and return its card. Anything doubtful changes nothing and says why. */
  function change_(target, e, msgDate, ctx, deps, opts) {
    const row = Object.assign({}, target); // the "before" must survive the update
    const patch = {};
    let cat = null;
    if (Number.isInteger(e.amount) && e.amount > 0 && e.amount !== Number(row.amount)) {
      if (e.amount < 1000) return MSG().editSmall(e.amount);
      patch.amount = e.amount;
    }
    if (e.note && e.note !== row.note) patch.note = String(e.note).slice(0, 200);
    if (e.account && ctx.accounts.indexOf(e.account) >= 0 && e.account !== row.account && e.account !== row.to_account) patch.account = e.account;
    if (row.type === 'transfer') {
      if (e.to_account && ctx.accounts.indexOf(e.to_account) >= 0 && e.to_account !== row.to_account && e.to_account !== (patch.account || row.account)) patch.to_account = e.to_account;
    } else {
      const type = ['expense', 'income'].indexOf(e.type) >= 0 ? e.type : row.type;
      cat = ctx.categories.find((c) => c.id === e.category_id && c.active && (c.type === 'both' || c.type === type)) || null;
      if (type !== row.type) {
        patch.type = type;
        if (!cat) { // the old category belongs to the other type
          const g = CAT().categorize({ text: row.note, merchant: row.merchant, type }, { categories: ctx.categories, rules: [], locationWords: [] });
          Object.assign(patch, { category_id: g.category_id, flag: g.flag });
        }
      }
      if (cat && cat.id === row.category_id) cat = null;
      if (cat) Object.assign(patch, { category_id: cat.id, flag: '' });
    }
    if ((e.day && e.month) || e.date_text) {
      const r = e.day && e.month ? D().resolve({ day: e.day, month: e.month }, msgDate) : D().relative(e.date_text, msgDate);
      if (!r || r.ask) return MSG().dateUnclear(row.note || row.merchant || '', true);
      if (r.date !== String(row.txn_date).slice(0, 10)) Object.assign(patch, { txn_date: r.date, txn_time: '' });
    }
    const next = Object.assign({}, row, patch);
    const label = NT().valid(e.nature);
    if (label && next.type !== 'expense' && !Object.keys(patch).length) return MSG().editNoLabel(row, opts);
    const relabel = ['type', 'category_id', 'note'].some((k) => patch[k] !== undefined);
    const nature = label && next.type === 'expense' ? label : relabel ? NT().after(row, next, ctx.categories) : row.nature || '';
    if (nature !== (row.nature || '')) patch.nature = nature;
    if (!Object.keys(patch).length) return MSG().editNothing(row, opts);

    const prev = {};
    Object.keys(patch).forEach((k) => { prev[k] = row[k] === undefined ? '' : row[k]; });
    deps.store.updateTransaction(row.id, patch);
    const after = Object.assign({}, row, patch);
    const note = cat ? CL().learn(after, cat, deps) : '';
    const pid = deps.store.addPending({
      kind: 'edit_undo', txn_id: row.id, status: 'resolved', answer: 'edited',
      payload_json: JSON.stringify({ txn_id: row.id, prev }), created_at: D().iso(deps.now()),
    });
    return MSG().editedCard(row, after, pid, opts, note);
  }

  /** "Which one?": born resolved like merge_check, so an ignored question never piles up in /review. */
  function askTarget_(e, rows, msg, deps, opts) {
    if (!rows.length) { deps.tg.send(msg.chat_id, MSG().lastList([], opts)); return; }
    const pid = deps.store.addPending({
      kind: 'edit_target', status: 'resolved', answer: 'asked', created_at: D().iso(deps.now()),
      payload_json: JSON.stringify({ edit: e, ids: rows.map((r) => r.id), date: msg.date }),
    });
    deps.store.setPendingMessage(pid, deps.tg.send(msg.chat_id, MSG().editTarget(pid, rows, opts)));
  }

  /** A bare number as a reply to a card with one row: the new amount, no AI needed. */
  function replyAmount(amount, msg, ctx, deps, opts) {
    const ids = msg.reply_ids || [];
    const row = ids.length === 1 && deps.store.getTransaction(ids[0]);
    if (!row || row.status !== 'ok') return false;
    deps.tg.send(msg.chat_id, change_(row, { amount }, D().fromUnix(msg.date), ctx, deps, opts));
    return true;
  }

  function answer(pending, option, cb, deps) {
    if (pending.kind !== 'edit_undo' && pending.kind !== 'edit_target') return false;
    if (pending.answer !== 'edited' && pending.answer !== 'asked') { deps.tg.answerCallback(cb.callback_id, MSG().alreadyProcessed()); return true; }
    const p = LG().parseJson(pending.payload_json, {});
    const ctx = deps.store.context();
    const opts = LG().opts(ctx, D().ymd(deps.now()));
    const row = deps.store.getTransaction(pending.kind === 'edit_undo' ? p.txn_id : (p.ids || [])[option]);
    let card;
    if (pending.kind === 'edit_target' && !(p.ids || [])[option]) card = MSG().editCancelled();
    else if (!row || row.status !== 'ok') { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
    else if (pending.kind === 'edit_undo') {
      deps.store.updateTransaction(row.id, p.prev);
      card = MSG().confirmCard([Object.assign({}, row, p.prev)], opts);
    } else if (p.edit.action === 'undo') card = MSG().confirmCard([void_(row, deps)], opts);
    else card = change_(row, p.edit, D().fromUnix(p.date), ctx, deps, opts);
    deps.store.resolvePending(pending.id, String(option));
    deps.tg.edit(cb.chat_id, cb.message_id, card);
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  // ---- questions ----
  function query_(queries, msg, ctx, deps, opts) {
    const answered = [];
    const last = deps.store.recallAsk();
    queries.forEach((q0) => {
      const raw = ASK().ground(q0, msg.text, last);
      const q = ASK().normalize(raw, ctx, opts.today);
      if (!q) { deps.tg.send(msg.chat_id, MSG().askUnclear()); return; }
      answered.push(raw);
      if (q.metric === 'review') { RV().command(msg, deps); return; }
      if (q.metric === 'balance') {
        const accounts = deps.store.balances().filter((a) => !q.account || String(a.account) === q.account);
        deps.tg.send(msg.chat_id, q.account ? MSG().balanceOne(accounts[0]) : MSG().balanceCard(RP().balances(accounts)));
        return;
      }
      const from = q.compare && q.compare.from < q.range.from ? q.compare.from : q.range.from;
      deps.tg.send(msg.chat_id, MSG().askAnswer(q, ASK().run(deps.store.transactionsSince(from), q), opts, MAX_LIST));
    });
    if (answered.length) deps.store.rememberAsk({ text: String(msg.text).slice(0, 200), queries: answered });
  }

  return { recent, describe, handle, replyAmount, answer };
})();

if (typeof module !== 'undefined') module.exports = { Assistant };
