import { describe, it, expect } from 'vitest';
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');

function setup(rows) {
  const h = makeDeps({ rows });
  const seen = new Set();
  Object.assign(h.deps.store, {
    inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; },
    inboxStart: () => {}, inboxFinish: () => {}, getPending: () => null,
  });
  h.deps.props = { allowedChatId: '42' };
  return h;
}
let uid = 100;
const tap = (h, data, keyboard) => Router.route({ update_id: ++uid, callback_query: {
  id: 'cq' + uid, from: { id: 42 }, data, message: { message_id: 555, chat: { id: 42 }, reply_markup: { inline_keyboard: keyboard || [] } },
} }, h.deps);
const send = (h, text) => Router.route({ update_id: ++uid, message: { message_id: 1, date: 1796994000, chat: { id: 42 }, text } }, h.deps);
const lastEdit = (h) => h.edits[h.edits.length - 1].card;

const base = { status: 'ok', type: 'expense', account: 'BCA', to_account: '', txn_date: '2026-12-11', source: 'text', inbox_update_id: '1', created_at: '2026-12-11T19:00:00+07:00', nature: '', flag: '' };
const kopi = Object.assign({}, base, { id: 'T0001', amount: 18000, note: 'kopi', category_id: 'food' });
const qris = Object.assign({}, base, { id: 'T0002', amount: 32000, note: '', merchant: 'KOPI CONTOH 49', category_id: 'others', flag: 'others_uncat', source: 'email', inbox_update_id: '' });

describe('CategoryLearn (tombol Kategori)', () => {
  it('group -> category -> row updated, rule learned, card edited back', () => {
    const h = setup([kopi, qris]);
    tap(h, 'c|T0002', [[{ callback_data: 'c|T0002' }]]);
    expect(lastEdit(h).text).toContain('Pilih grup:');
    expect(lastEdit(h).keyboard.flat().map((b) => b.text)).toEqual(['Living', 'Transport', 'Lifestyle', 'Personal', 'Other', 'System', 'Batal']);
    tap(h, 'cg|T0002|Living');
    expect(lastEdit(h).keyboard[0].map((b) => b.text)).toEqual(['Food', 'Kuota / Pulsa']);
    tap(h, 'cs|T0002|food', [[{ callback_data: 'cs|T0002|food' }]]);
    expect(h.tx[1]).toMatchObject({ category_id: 'food', flag: '' });
    expect(h.rules).toEqual([expect.objectContaining({ pattern: 'KOPI CONTOH', category_id: 'food', source: 'correction' })]);
    expect(lastEdit(h).text).toBe('Dicatat: − Rp32.000 KOPI CONTOH 49 · BCA · Food · want · email\nOke, KOPI CONTOH 49 → Food. Lain kali otomatis.');
  });
  it('the learned rule is used by the next text entry', () => {
    const h = setup([qris]);
    tap(h, 'cs|T0002|food');
    send(h, 'kopi contoh 18rb cash');
    expect(h.tx[1]).toMatchObject({ category_id: 'food' });
  });
  it('multi-row card keeps all rows after the picker', () => {
    const h = setup([kopi, Object.assign({}, kopi, { id: 'T0003', note: 'parkir', amount: 5000, category_id: 'parking-pakogah' })]);
    const kb = [[{ callback_data: 'c|T0001' }], [{ callback_data: 'c|T0003' }]];
    tap(h, 'c|T0003', kb);
    tap(h, 'cs|T0003|others', [[{ callback_data: 'cs|T0003|others' }]]);
    expect(lastEdit(h).text).toBe('Dicatat 2 transaksi:\n− Rp18.000 Kopi · BCA · Food\n− Rp5.000 Parkir · BCA · Others\nOke, Parkir → Others. Lain kali otomatis.');
  });
  it('inactive category cannot be picked', () => {
    const h = setup([Object.assign({}, kopi, { type: 'income', category_id: 'income-others' })]);
    tap(h, 'cs|T0001|income-cash');
    expect(h.tx[0].category_id).toBe('income-others');
    expect(h.answers).toContain('Tombol ini sudah nggak berlaku.');
  });
});

describe('AccountPicker (tombol Akun)', () => {
  it('pick Cash updates the row', () => {
    const h = setup([kopi]);
    tap(h, 'a|T0001', [[{ callback_data: 'a|T0001' }]]);
    expect(lastEdit(h).keyboard.flat().map((b) => b.text)).toEqual(['Cash', 'BCA', 'BNI', 'Jago', 'Koperasi SSR', 'Batal']);
    tap(h, 'as|T0001|Cash');
    expect(h.tx[0].account).toBe('Cash');
    expect(lastEdit(h).text).toBe('Dicatat: − Rp18.000 Kopi · Cash · Food');
  });
  it('Batal restores the card unchanged', () => {
    const h = setup([kopi]);
    tap(h, 'x|T0001');
    expect(lastEdit(h).text).toBe('Dicatat: − Rp18.000 Kopi · BCA · Food');
  });
});

describe('Undo', () => {
  it('Undo voids (never deletes), card struck + Balikin, Balikin restores', () => {
    const h = setup([kopi]);
    tap(h, 'u|T0001', [[{ callback_data: 'u|T0001' }]]);
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0].status).toBe('void');
    expect(lastEdit(h).text).toBe('Dibatalkan: <s>− Rp18.000 Kopi · BCA · Food</s>');
    expect(lastEdit(h).keyboard[0][0]).toEqual({ text: 'Balikin', callback_data: 'ur|T0001' });
    tap(h, 'ur|T0001');
    expect(h.tx[0].status).toBe('ok');
  });
  it('Balikin after the 10-minute window is refused', () => {
    const h = setup([Object.assign({}, kopi, { status: 'void' })]);
    tap(h, 'ur|T0001');
    expect(h.tx[0].status).toBe('void');
    expect(h.answers).toContain('Tombol ini sudah nggak berlaku.');
  });
  it('double tap Undo is idempotent', () => {
    const h = setup([kopi]);
    tap(h, 'u|T0001'); tap(h, 'u|T0001');
    expect(h.answers).toContain('Sudah diproses');
  });
  it('/undo voids the newest bot row from the last 24h', () => {
    const old = Object.assign({}, kopi, { id: 'T0001', created_at: '2026-12-09T10:00:00+07:00' });
    const recent = Object.assign({}, kopi, { id: 'T0002', note: 'roti' });
    const h = setup([old, recent, qris.id === 'T0002' ? Object.assign({}, qris, { id: 'T0003' }) : qris]);
    send(h, '/undo');
    expect(h.tx.find((r) => r.id === 'T0002').status).toBe('void');
    expect(h.tx.find((r) => r.id === 'T0003').status).toBe('ok'); // email row is not bot-made
    expect(h.sent[0].text).toContain('<s>− Rp18.000 Roti');
  });
  it('/undo with nothing recent', () => {
    const h = setup([Object.assign({}, kopi, { created_at: '2026-12-01T10:00:00+07:00' })]);
    send(h, '/undo');
    expect(h.sent[0].text).toBe('Nggak ada transaksi dari 24 jam terakhir yang bisa di-Undo.');
  });
});

describe('/last', () => {
  it('lists newest first with [Ubah #n]', () => {
    const h = setup([kopi, Object.assign({}, kopi, { id: 'T0002', note: 'roti', amount: 10000 })]);
    send(h, '/last');
    expect(h.sent[0].text).toBe('2 transaksi terakhir:\n1. − Rp10.000 Roti · BCA · Food\n2. − Rp18.000 Kopi · BCA · Food');
    expect(h.sent[0].keyboard[0].map((b) => b.callback_data)).toEqual(['m|T0002|l', 'm|T0001|l']);
  });
  it('empty', () => {
    const h = setup([]);
    send(h, '/last');
    expect(h.sent[0].text).toBe('Belum ada transaksi.');
  });
});
