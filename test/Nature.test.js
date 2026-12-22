// CHANGE v1.3.0: need/want labels, from every source and in chat.
import { describe, it, expect } from 'vitest';
const { Categorize } = require('../src/Core/Categorize.js');
const { Classify } = require('../src/Core/Classify.js');
const { Nature } = require('../src/Core/Nature.js');
const { FastPath } = require('../src/Core/FastPath.js');
const { Router } = require('../src/Router.js');
const { RecurringBills } = require('../src/Flows/RecurringBills.js');
const { makeDeps } = require('./helpers/fakes.js');
const categories = require('./fixtures/categories.js');

const ctx = { categories, rules: [], locationWords: ['spbu'], ownerPatterns: [], account: 'BCA', batchId: 'S1', nowIso: 'n' };
const auto = (text, o) => Categorize.categorize(Object.assign({ text, type: 'expense' }, o), ctx);

describe('automatic label', () => {
  it.each([
    ['makan siang', 'food', 'need'], ['makan padang', 'food', 'need'], ['bakso', 'food', 'need'], ['groceries', 'food', 'need'], ['ALFAMART REGULAR D', 'food', 'need'],
    ['kopi', 'food', 'want'], ['KOPI KENANGAN QR', 'food', 'want'], ['QR TOMORO COFFEE SPBU GAN', 'food', 'want'], ['jajan', 'food', 'want'],
    ['makan siang sama kopi', 'food', 'need'], ['kopi, beras alfamart', 'food', 'need'],
    ['potong rambut', 'barber-selfcare', 'need'], ['gym', 'sport', 'want'], ['steam', 'game', 'want'], ['parkir', 'parking-pakogah', 'need'],
    ['misc', 'others', ''], ['topup ovo', 'e-wallet-top-up', ''], ['barang aneh', 'others', ''],
  ])('%s -> %s, %s', (text, category_id, nature) => { expect(auto(text)).toMatchObject({ category_id, nature }); });

  it('income and transfers have none', () => {
    expect(auto('gaji', { type: 'income', nature: 'need' }).nature).toBe('');
    expect(auto('x', { type: 'transfer', nature: 'need' }).nature).toBe('');
  });
  it('the AI decides only for food without a known word; what Pal says wins', () => {
    expect(auto('cimol', { llmCategoryId: 'food', natureGuess: 'want' }).nature).toBe('want');
    expect(auto('kopi', { natureGuess: 'need' }).nature).toBe('want');
    expect(auto('parkir', { natureGuess: 'want' }).nature).toBe('need');
    expect(auto('kopi', { nature: 'need' }).nature).toBe('need');
  });
  it('default_nature in the Sheet wins over the built-in default', () => {
    expect(Nature.of({ id: 'sport', type: 'expense', default_nature: 'need' }, 'gym')).toBe('need');
  });
  it('mutasi and PDF lines', () => {
    const line = (counterparty) => Classify.fromMutasiLine({ direction: 'out', amount: 1, txn_date: '2026-12-11', description: 'QRIS', counterparty }, ctx).row.nature;
    expect(['KOPI KENANGAN', 'INDOMARET', 'BASAH'].map(line)).toEqual(['want', 'need', '']);
  });
  it('a bill without nature follows its category', () => {
    const h = makeDeps({ recurring: [{ id: 'R1', name: 'Internet', type: 'expense', amount: 300000, account: 'BCA', category_id: 'kuota-pulsa', nature: '', cycle: 'monthly', interval: 1, day: 11, start_date: '2026-12-11', mode: 'auto', last_run: '', active: true }] });
    h.deps.chatId = 42;
    RecurringBills.run(h.deps);
    expect(h.tx[0].nature).toBe('need');
  });
});

const row = (id, o) => Object.assign({ id, status: 'ok', type: 'expense', account: 'BCA', to_account: '', txn_date: '2026-12-11', txn_time: '', source: 'text', inbox_update_id: '1',
  created_at: '2026-12-11T19:00:00+07:00', nature: '', flag: '', merchant: '', category_id: 'food', note: 'kopi', amount: 18000 }, o);
const query = (o) => Object.assign({ metric: 'spent', period: 'this_month', category_ids: [], nature: null }, o);
function chat(ai, rows) {
  const h = makeDeps({ rows, aiResult: Object.assign({ items: [], edits: [], queries: [], reply: null }, ai) });
  Object.assign(h.deps.store, { inboxSeen: () => false, inboxStart: () => {} });
  let uid = 7000;
  h.say = (text) => Router.route({ update_id: ++uid, message: { message_id: 1, date: 1796994000, chat: { id: 42 }, text } }, h.deps);
  h.press = (data) => Router.route({ update_id: ++uid, callback_query: { id: 'q', from: { id: 42 }, data, message: { message_id: 101, chat: { id: 42 }, text: 'x' } } }, h.deps);
  return h;
}

describe('in chat', () => {
  it('"kopi 18rb need" goes to the AI and keeps the label Pal named', () => {
    expect(FastPath.parse('need kopi 18rb')).toBeNull();
    const h = chat({ items: [{ amount: 18000, type: 'expense', note: 'kopi', nature: 'need' }] });
    h.say('kopi 18rb need');
    expect(h.tx[0]).toMatchObject({ nature: 'need', note: 'kopi' });
  });
  it('"yang tadi want aja" changes only the label, can be put back, teaches nothing', () => {
    const h = chat({ edits: [{ row: 1, action: 'update', nature: 'want' }] }, [row('T0001', { note: 'makan siang', nature: 'need' })]);
    h.say('yang tadi want aja');
    expect(h.tx[0].nature).toBe('want');
    expect(h.sent[0].text).toBe('Diubah: − Rp18.000 Makan siang · BCA · Food · want\n<s>− Rp18.000 Makan siang · BCA · Food · need</s>');
    expect(h.rules).toEqual([]);
    h.press(h.sent[0].keyboard.flat().find((b) => b.text === 'Balikin seperti semula').callback_data);
    expect(h.tx[0].nature).toBe('need');
  });
  it('income has no label and says so; an amount correction leaves an old empty label alone', () => {
    const h = chat({ edits: [{ row: 1, action: 'update', nature: 'want' }] }, [row('T0001', { type: 'income', category_id: 'income-others' })]);
    h.say('yang tadi want aja');
    expect(h.sent[0].text).toMatch(/^Label need\/want cuma buat pengeluaran/);
    const old = chat({ edits: [{ row: 1, action: 'update', amount: 20000 }] }, [row('T0001', {})]);
    old.say('yang tadi harusnya 20rb');
    expect(old.tx[0]).toMatchObject({ amount: 20000, nature: '' });
  });
  it('a new category brings its own label, unless Pal had picked one', () => {
    const h = chat({}, [row('T0001', { nature: 'want' }), row('T0002', { nature: 'need' })]);
    h.press('cs|T0001|parking-pakogah');
    h.press('cs|T0002|game');
    expect(h.tx.map((r) => r.nature)).toEqual(['need', 'need']);
    expect(h.rules[0].nature).toBe('need'); // last Rule for "kopi": the label Pal picked
    h.press('cs|T0001|others');
    expect(h.tx[0].nature).toBe('');
  });
  it('"bulan ini want habis berapa?" counts want only and names what has no label', () => {
    const h = chat({ queries: [query({ nature: 'want' })] }, [row('T0001', { nature: 'want' }), row('T0002', { nature: 'need', amount: 50000 }), row('T0003', { amount: 7000 }),
      row('T0004', { type: 'income', amount: 900000 }), row('T0005', { nature: 'want', amount: 1, status: 'void' })]);
    h.say('bulan ini want habis berapa?');
    expect(h.sent[0].text).toBe('Pengeluaran want bulan ini (1–11 Des): Rp18.000 dari 1 transaksi.\nBelum ada label: Rp7.000 dari 1 transaksi, nggak ikut dihitung.');
  });
});

describe('the question is held against the words Pal wrote (seen live with the real model)', () => {
  const { Ask } = require('../src/Core/Ask.js');
  const food = (nature) => query({ period: 'last_month', category_ids: ['food'], nature });
  const last = { queries: [food('want')] };
  it.each([
    ['bulan lalu want habis berapa?', 'want', [], 'want'],
    ['bulan ini habis berapa?', null, [], null],
    ['november want abis brp', 'want', [], 'want'],
    ['bulan lalu habis berapa buat makan?', 'need', ['food'], null],
    ['bulan lalu want buat makan habis berapa?', 'want', ['food'], 'want'],
    ['kalau yang need?', 'need', ['food'], 'need'],
    ['yang want aja berapa?', 'want', ['food'], 'want'],
    ['kalau bulan ini berapa?', 'want', ['food'], 'want'],
    ['kalau bulan ini berapa?', 'need', ['food'], null],
  ])('%s', (text, guessed, category_ids, nature) => {
    expect(Ask.ground(food(guessed), text, last)).toMatchObject({ category_ids, nature });
  });
  it('a correction without a label keeps the label', () => {
    const h = chat({ edits: [{ row: 1, action: 'update', amount: 25000, nature: 'need' }] }, [row('T0001', { nature: 'want' })]);
    h.say('yang tadi harusnya 25rb');
    expect(h.tx[0]).toMatchObject({ amount: 25000, nature: 'want' });
  });
});
