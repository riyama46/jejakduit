// Plain-language chat: corrections and questions. The AI result is faked; what is tested is that the
// bot changes the right row, can put it back, and takes every figure from the rows.
import { describe, it, expect } from 'vitest';
const { Router } = require('../src/Router.js');
const { Ask } = require('../src/Core/Ask.js');
const { FastPath } = require('../src/Core/FastPath.js');
const { Messages } = require('../src/Messages.js');
const { makeDeps } = require('./helpers/fakes.js');

const row = (id, o) => Object.assign({ id, status: 'ok', type: 'expense', account: 'BCA', to_account: '', txn_date: '2026-12-11', txn_time: '', source: 'text', inbox_update_id: '1',
  created_at: '2026-12-11T19:00:00+07:00', nature: '', flag: '', merchant: '', category_id: 'food', note: 'kopi', amount: 18000 }, o);
const edit = (o) => Object.assign({ row: 1, action: 'update', amount: null, type: null, account: null, to_account: null, category_id: null, note: null, date_text: null, day: null, month: null }, o);
const query = (o) => Object.assign({ metric: 'spent', period: 'this_month', from: null, to: null, compare_to: null, compare_from: null, compare_to_date: null, category_ids: [], search: null, account: null }, o);
function chat(ai, opts = {}) {
  const h = makeDeps(Object.assign({ aiResult: Object.assign({ items: [], edits: [], queries: [], reply: null }, ai) }, opts));
  const seen = new Set();
  Object.assign(h.deps.store, { inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; }, inboxStart: () => {} });
  let uid = 7000;
  h.say = (text, replyTo) => Router.route({ update_id: ++uid, message: { message_id: 1, date: 1796994000, chat: { id: 42 }, text,
    reply_to_message: replyTo && { message_id: 5, reply_markup: { inline_keyboard: replyTo } } } }, h.deps);
  h.tap = (card, label) => Router.route({ update_id: ++uid, callback_query: { id: 'q', from: { id: 42 }, data: card.keyboard.flat().find((b) => b.text === label).callback_data,
    message: { message_id: 101, chat: { id: 42 }, text: card.text, reply_markup: { inline_keyboard: card.keyboard } } } }, h.deps);
  h.lastEdit = () => h.edits[h.edits.length - 1].card;
  return h;
}
const two = () => [row('T0001', { note: 'parkir', amount: 5000, category_id: 'parking-pakogah' }), row('T0002')];

describe('corrections', () => {
  it.each(['yang tadi harusnya 25rb', 'kopi jadi 25rb', 'salah, 25rb', 'kopi bukan 18rb', 'makan berapa 7rb?'])('%j is never a new fast-path entry', (t) => {
    expect(FastPath.parse(t)).toBeNull();
  });
  it('changes the newest row, shows before and after, and can be put back', () => {
    const h = chat({ edits: [edit({ amount: 25000 })] }, { rows: two() });
    h.say('yang tadi harusnya 25rb');
    expect(h.tx).toHaveLength(2);
    expect(h.tx[1].amount).toBe(25000);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].text).toBe('Diubah: − Rp25.000 Kopi · BCA · Food\n<s>− Rp18.000 Kopi · BCA · Food</s>');
    h.tap(h.sent[0], 'Balikin seperti semula');
    expect(h.tx[1].amount).toBe(18000);
    expect(h.lastEdit().text).toBe('Dicatat: − Rp18.000 Kopi · BCA · Food');
    h.tap(h.sent[0], 'Balikin seperti semula');
    expect(h.answers).toContain('Sudah diproses');
  });
  it('the AI sees the newest rows numbered, without balances', () => {
    const h = chat({ reply: 'ok' }, { rows: two(), balances: [{ account: 'BCA', balance: 987654321, liquid: true }] });
    h.say('hmm gimana ya');
    expect(h.aiCalls[0].ctx.recent).toEqual(['1. 2026-12-11 expense 18000 BCA food "kopi"', '2. 2026-12-11 expense 5000 BCA parking-pakogah "parkir"']);
    expect(JSON.stringify(h.aiCalls[0].ctx)).not.toContain('987654321');
  });
  it('account, date and category; the category is learned', () => {
    const h = chat({ edits: [edit({ row: 2, account: 'Cash', date_text: 'kemarin', category_id: 'others' })] }, { rows: two() });
    h.say('yang parkir pakai cash, kemarin, masukin others');
    expect(h.tx[0]).toMatchObject({ account: 'Cash', txn_date: '2026-12-10', category_id: 'others' });
    expect(h.rules[0]).toMatchObject({ pattern: 'PARKIR', category_id: 'others' });
  });
  describe('a row older than the newest ones', () => {
    const old = () => [row('T0001', { type: 'income', category_id: 'income-others', merchant: 'MAJU JAYA IND', note: 'TRSF E-BANKING CR MAJU JAYA IND', amount: 9120450, source: 'statement' })]
      .concat(Array.from({ length: 10 }, (_, i) => row('T00' + (10 + i), { note: 'parkir', amount: 5000 })));
    it('is listed for the AI when named, and a rounded amount only points at it', () => {
      const h = chat({ edits: [edit({ row: 9, amount: 9000000, type: 'income', category_id: 'income-salary' })] }, { rows: old() });
      h.say('yang 9jt dari maju jaya itu salary');
      expect(h.aiCalls[0].ctx.recent).toHaveLength(9);
      expect(h.aiCalls[0].ctx.recent[8]).toContain('MAJU JAYA');
      expect(h.tx[0]).toMatchObject({ amount: 9120450, category_id: 'income-salary' });
    });
    it.each([[3], [0]])('AI picks row %i instead: asks, offering the named one first', (n) => {
      const h = chat({ edits: [edit({ row: n, action: 'undo' })] }, { rows: old() });
      h.say('hapus yang maju jaya');
      expect(h.tx.every((r) => r.status === 'ok')).toBe(true);
      expect(h.sent[0].keyboard[0][0].text).toBe('MAJU JAYA IND Rp9.120.450, hari ini');
      h.tap(h.sent[0], 'MAJU JAYA IND Rp9.120.450, hari ini');
      expect(h.tx.filter((r) => r.status === 'void').map((r) => r.id)).toEqual(['T0001']);
    });
    it('nothing is cancelled unless Pal asks for it', () => {
      const h = chat({ edits: [edit({ row: 3, action: 'undo' })] }, { rows: old() });
      h.say('yang dari MAJU JAYA IND.');
      expect(h.tx.every((r) => r.status === 'ok')).toBe(true);
      expect(h.sent[0].text).toMatch(/^Aku belum nangkep/);
    });
    it('"yang tadi" and a category name do not cause a question', () => {
      const rows = () => [row('T0001', { note: 'nasi uduk' })].concat(old().slice(1));
      const a = chat({ edits: [edit({ note: 'nasi goreng' })] }, { rows: rows() });
      a.say('yang tadi harusnya nasi goreng');
      expect(a.tx[10].note).toBe('nasi goreng');
      const b = chat({ edits: [edit({ category_id: 'food' })] }, { rows: [row('T0001', { note: 'food court' })].concat(old().slice(1).map((r) => Object.assign(r, { category_id: 'others' }))) });
      b.say('masukin ke food');
      expect(b.tx[10].category_id).toBe('food');
    });
  });
  it('undo by asking, with Balikin', () => {
    const h = chat({ edits: [edit({ action: 'undo' }), edit({ row: 2, action: 'undo' })] }, { rows: two() });
    h.say('hapus dua yang terakhir');
    expect(h.tx.map((r) => r.status)).toEqual(['void', 'void']);
    expect(h.sent[0].text).toMatch(/^Dibatalkan 2 transaksi:/);
    h.tap(h.sent[0], 'Balikin #1');
    expect(h.tx[1].status).toBe('ok');
  });
  it('unclear which one -> asks with buttons, changes nothing yet, stays out of /review', () => {
    const h = chat({ edits: [edit({ row: 0, amount: 25000 })] }, { rows: two() });
    h.say('ganti jadi 25rb');
    expect(h.tx.map((r) => r.amount)).toEqual([5000, 18000]);
    expect(h.sent[0].keyboard.flat().map((b) => b.text)).toEqual(['Kopi Rp18.000, hari ini', 'Parkir Rp5.000, hari ini', 'Batal']);
    expect(h.deps.store.openPending()).toHaveLength(0);
    h.tap(h.sent[0], 'Parkir Rp5.000, hari ini');
    expect(h.tx[0].amount).toBe(25000);
  });
  it.each([
    [{ amount: 25 }, /^Rp25 kecil banget, jadi belum aku ubah/],
    [{ date_text: 'waktu itu' }, /nggak jelas, jadi belum aku ubah/],
    [{ category_id: 'tidak-ada' }, /nggak ada yang aku ubah/],
    [{ account: 'Mandiri' }, /nggak ada yang aku ubah/],
  ])('doubtful change %j changes nothing', (e, text) => {
    const h = chat({ edits: [edit(e)] }, { rows: two() });
    const before = JSON.stringify(h.tx);
    h.say('ubah yang tadi');
    expect(JSON.stringify(h.tx)).toBe(before);
    expect(h.sent[0].text).toMatch(text);
  });
  it('replying to a card with just a number corrects that row, without AI', () => {
    const h = chat({}, { rows: two() });
    h.say('7rb', [[{ text: 'Undo', callback_data: 'u|T0001' }]]);
    expect(h.tx.map((r) => r.amount)).toEqual([7000, 18000]);
    expect(h.aiCalls).toHaveLength(0);
  });
  it('a reply puts that row first for the AI', () => {
    const h = chat({ edits: [edit({ account: 'Cash' })] }, { rows: two() });
    h.say('ini pakai cash', [[{ text: 'Undo', callback_data: 'u|T0001' }]]);
    expect(h.tx.map((r) => r.account)).toEqual(['Cash', 'BCA']);
  });
  it('one message can record, correct and ask', () => {
    const h = chat({ items: [{ amount: 10000, type: 'expense', account: 'Cash', note: 'roti' }], edits: [edit({ amount: 20000 })], queries: [query({ period: 'today' })] }, { rows: two() });
    h.say('roti 10rb cash, yang kopi tadi harusnya 20rb. hari ini total berapa?');
    expect(h.sent.map((c) => c.text.split('\n')[0])).toEqual([
      'Dicatat: − Rp10.000 Roti · Cash · Others', 'Diubah: − Rp20.000 Kopi · BCA · Food', 'Pengeluaran hari ini: Rp35.000 dari 3 transaksi.']);
  });
});

describe('questions', () => {
  const rows = () => [
    row('T0001', { amount: 40000, note: 'nasi padang', txn_date: '2026-12-08' }), row('T0002', { amount: 18000, note: 'kopi tuku' }),
    row('T0003', { amount: 30000, note: 'bakso', txn_date: '2026-12-02' }), row('T0004', { amount: 50000, note: 'bensin', category_id: 'transport-ojol-bensin' }),
    row('T0005', { amount: 99000, status: 'void' }), row('T0006', { type: 'transfer', to_account: 'Cash', amount: 500000, category_id: '' }),
    row('T0007', { type: 'income', amount: 5000000, category_id: 'income-salary', note: 'gaji' }),
  ];
  it('"minggu ini habis berapa buat makan?"', () => {
    const h = chat({ queries: [query({ period: 'this_week', category_ids: ['food'] })] }, { rows: rows() });
    h.say('minggu ini habis berapa buat makan?');
    expect(h.sent[0].text).toBe('Pengeluaran Food minggu ini (7–11 Des): Rp58.000 dari 2 transaksi.\nTerbesar:\n− Rp40.000 Nasi padang · BCA · Food · 8 Des\n− Rp18.000 Kopi tuku · BCA · Food');
    expect(h.tx).toHaveLength(7);
  });
  it('comparison, and the follow-up knows the question before', () => {
    const h = chat({ queries: [query({ period: 'this_week', compare_to: 'last_week', category_ids: ['food'] })] }, { rows: rows() });
    h.say('makan minggu ini dibanding minggu lalu?');
    expect(h.sent[0].text).toContain('\nMinggu lalu (30 Nov–6 Des): Rp30.000, sekarang Rp28.000 lebih banyak.');
    h.say('kalau bulan lalu?');
    expect(h.aiCalls[1].ctx.lastAsk.text).toBe('makan minggu ini dibanding minggu lalu?');
  });
  it('everything this month by category; transfers and undone rows are left out', () => {
    const h = chat({ queries: [query({})] }, { rows: rows() });
    h.say('bulan ini boros nggak?');
    expect(h.sent[0].text).toBe('Pengeluaran bulan ini (1–11 Des): Rp138.000 dari 4 transaksi.\n• Food Rp88.000\n• Transport / ojol / bensin Rp50.000');
  });
  it('keyword search and nothing found', () => {
    const h = chat({ queries: [query({ search: 'kopi' }), query({ search: 'tokopedia' })] }, { rows: rows() });
    h.say('kopi sama tokopedia habis berapa?');
    expect(h.sent.map((c) => c.text)).toEqual(['Pengeluaran "kopi" bulan ini (1–11 Des): Rp18.000 dari 1 transaksi.', 'Pengeluaran "tokopedia" bulan ini (1–11 Des): belum ada catatan.']);
  });
  it('list with [Ubah #n]', () => {
    const h = chat({ queries: [query({ metric: 'list', period: 'today' })] }, { rows: rows() });
    h.say('hari ini aku catat apa aja?');
    expect(h.sent[0].text).toMatch(/^Transaksi hari ini: ada 4\.\n4 transaksi terakhir:\n1\. \+ Rp5\.000\.000 Gaji/);
    expect(h.sent[0].keyboard.flat()).toHaveLength(4);
  });
  it('balance of one account comes from Accounts', () => {
    const h = chat({ queries: [query({ metric: 'balance', account: 'BCA' })] }, { balances: [{ account: 'BCA', balance: 1024458, liquid: true }, { account: 'Cash', balance: 1, liquid: true }] });
    h.say('uang di bca tinggal berapa?');
    expect(h.sent[0].text).toBe('Saldo BCA sekarang Rp1.024.458.');
  });
  it('unknown category or unreadable dates: says so instead of answering something else', () => {
    const h = chat({ queries: [query({ category_ids: ['ngarang'] }), query({ period: 'custom', from: 'kapan', to: null })] }, { rows: rows() });
    h.say('habis berapa buat itu?');
    expect(h.sent).toHaveLength(2);
    h.sent.forEach((c) => expect(c.text).toMatch(/^Aku belum nangkep/));
  });
  it('periods', () => {
    const r = (p, a, b) => { const x = Ask.range(p, '2027-01-03', a, b); return x && [x.from, x.to]; };
    expect(r('last_month')).toEqual(['2026-12-01', '2026-12-31']);
    expect(r('this_week')).toEqual(['2026-12-28', '2027-01-03']);
    expect(r('custom', '2026-11-01', '2026-11-30')).toEqual(['2026-11-01', '2026-11-30']);
    expect(r('custom', '2026-11-30', '2026-11-01')).toBeNull();
  });
});

describe('search in a question', () => {
  it('finds a shop with an apostrophe, like Categorize and Merchant do', () => {
    const rows = [{ id: 'T0001', status: 'ok', type: 'expense', amount: 32000, txn_date: '2026-12-11', merchant: "MCDONALD'S DT12345", note: '' }];
    const q = (search) => Ask.normalize({ metric: 'spent', period: 'this_month', search }, { categories: [], accounts: [] }, '2026-12-11');
    expect(Ask.run(rows, q('mcdonalds')).total).toBe(32000);
    expect(Ask.run(rows, q("McDonald's")).total).toBe(32000);
  });
});

describe('small talk', () => {
  it('gets a normal reply', () => {
    const h = chat({ reply: 'Sama-sama! Kabari kalau ada yang mau dicatat.' });
    h.say('makasih ya');
    expect(h.sent[0].text).toBe('Sama-sama! Kabari kalau ada yang mau dicatat.');
  });
  it('a figure from the model never reaches Pal', () => {
    expect(Messages.chatReply('Bulan ini kamu habis Rp2.000.000')).toBeNull();
    expect(Messages.chatReply('sekitar 5 juta')).toBeNull();
  });
});

describe('OpenAI request', () => {
  it('strict schema: every object lists all its properties as required, and the prompt carries the context', () => {
    const vm = require('node:vm'); const fs = require('node:fs'); const path = require('node:path');
    let body;
    const out = { items: [], edits: [], queries: [], reply: 'hai' };
    const ctx = { PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'x' }) }, Utilities: { sleep: () => {} }, UrlFetchApp: { fetch: (_u, o) => { body = JSON.parse(o.payload); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }) }; } } };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/JejakDuit.gs'), 'utf8') + ';globalThis.O = OpenAI;', ctx);
    const res = ctx.O.parseText('halo', { model: 'm', today: '2026-12-11', now: 'n', accounts: ['Cash', 'BCA'], defaultAccount: 'BCA', categories: [], rules: [], recent: ['1. kopi'], lastAsk: { text: 'makan?' } });
    expect(JSON.parse(JSON.stringify(res))).toEqual(out);
    (function walk(s) {
      if (!s || typeof s !== 'object') return;
      if (s.type === 'object') { expect(s.additionalProperties).toBe(false); expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort()); }
      Object.values(s).forEach(walk);
    })(body.response_format.json_schema.schema);
    expect(body.messages[0].content).toContain('Hari ini Jumat, 2026-12-11');
    expect(body.messages[0].content).toContain('1. kopi');
    expect(body.messages[0].content).toContain('makan?');
  });
});
