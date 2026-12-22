import { describe, it, expect } from 'vitest';
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');

const ACCOUNTS = [
  { account: 'Cash', balance: 200000, liquid: 'TRUE' },
  { account: 'BCA', balance: 1024458, liquid: 'TRUE' },
  { account: 'Investment', balance: 55191777, liquid: 'FALSE' },
];
function setup(opts = {}) {
  const h = makeDeps(Object.assign({ balances: ACCOUNTS }, opts));
  const seen = new Set();
  Object.assign(h.deps.store, {
    inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; },
    inboxStart: () => {}, inboxFinish: () => {},
  });
  return h;
}
let uid = 5000;
// 2026-12-11 20:00 WIB
const send = (h, text) => Router.route({ update_id: ++uid, message: { message_id: 1, date: 1796994000, chat: { id: 42 }, text } }, h.deps);
const tap = (h, data) => Router.route({ update_id: ++uid, callback_query: {
  id: 'cq' + uid, from: { id: 42 }, data, message: { message_id: 777, chat: { id: 42 }, reply_markup: { inline_keyboard: [] } },
} }, h.deps);
const lastSent = (h) => h.sent[h.sent.length - 1];
const lastEdit = (h) => h.edits[h.edits.length - 1].card;
const base = { status: 'ok', type: 'expense', account: 'BCA', to_account: '', txn_date: '2026-12-05', source: 'text', inbox_update_id: '1', created_at: '2026-12-05T19:00:00+07:00', nature: '', flag: '', merchant: '' };
const row = (o) => Object.assign({}, base, o);

describe('/balance', () => {
  it('lists liquid and non-liquid accounts from Accounts', () => {
    const h = setup();
    send(h, '/balance');
    expect(lastSent(h).text).toBe('Saldo sekarang\nLiquid: Rp1.224.458\n• Cash Rp200.000\n• BCA Rp1.024.458\nNon-liquid: Rp55.191.777\n• Investment Rp55.191.777');
  });
  it('shows a negative balance with a minus sign', () => {
    const h = setup({ balances: [{ account: 'Cash', balance: -5000, liquid: true }] });
    send(h, '/balance');
    expect(lastSent(h).text).toBe('Saldo sekarang\nLiquid: −Rp5.000\n• Cash −Rp5.000');
  });
});

describe('/summary', () => {
  const rows = [
    row({ id: 'T0001', amount: 18000, category_id: 'food' }),
    row({ id: 'T0002', amount: 50000, category_id: 'transport-ojol-bensin' }),
    row({ id: 'T0003', type: 'income', amount: 5000000, category_id: 'income-salary' }),
    row({ id: 'T0004', amount: 30000, category_id: 'food', txn_date: '2026-11-20' }),
  ];
  it('this month by category with totals', () => {
    const h = setup({ rows });
    send(h, '/summary');
    expect(lastSent(h).text).toBe('Ringkasan Desember 2026\nKeluar Rp68.000 · Masuk Rp5.000.000\n• Transport / ojol / bensin Rp50.000\n• Food Rp18.000');
  });
  it('another month by argument', () => {
    const h = setup({ rows });
    send(h, '/summary 2026-11');
    expect(lastSent(h).text).toBe('Ringkasan November 2026\nKeluar Rp30.000 · Masuk Rp0\n• Food Rp30.000');
  });
  it('empty month and bad argument', () => {
    const h = setup({ rows });
    send(h, '/summary 2025-01');
    expect(lastSent(h).text).toBe('Belum ada transaksi di Januari 2025.');
    send(h, '/summary kemarin');
    expect(lastSent(h).text).toBe('Bulannya nggak kebaca. Contoh: /summary nov atau /summary 2026-11.');
  });
});

describe('/cash (CashCheck)', () => {
  it('/cash from the menu asks, and the next bare number answers', () => {
    const h = setup();
    send(h, '/cash');
    expect(lastSent(h).text).toBe('Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
    send(h, '/cash'); // asked twice: still one open question
    expect(h.pending).toHaveLength(1);
    send(h, '150rb');
    expect(h.tx[0]).toMatchObject({ type: 'expense', amount: 50000, category_id: 'unrecorded-cash' });
    expect(h.pending[0].status).toBe('resolved');
  });
  it('"150" is not taken as Rp150; "Rp150" is', () => {
    const h = setup();
    send(h, '/cash 150');
    expect(h.tx).toHaveLength(0);
    expect(lastSent(h).text).toBe('Rp150 kecil banget. Kalau maksudnya Rp150.000, kirim 150rb. Kalau memang segitu, kirim Rp150.');
    send(h, '/cash Rp150');
    expect(h.tx[0]).toMatchObject({ amount: 199850 });
  });
  it('unreadable number -> usage', () => {
    const h = setup();
    send(h, '/cash banyak');
    expect(lastSent(h).text).toBe('Tulis uang di dompet sekarang, contoh /cash 150rb.');
  });
  it('same amount -> Pas', () => {
    const h = setup();
    send(h, '/cash 200rb');
    expect(lastSent(h).text).toBe('Pas! Saldo cash sudah sesuai.');
    expect(h.tx).toHaveLength(0);
  });
  it('less in wallet -> expense adjustment unrecorded-cash', () => {
    const h = setup();
    send(h, '/cash 150rb');
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ type: 'expense', amount: 50000, account: 'Cash', category_id: 'unrecorded-cash', source: 'adjustment', note: 'Cash count adjustment', status: 'ok', txn_date: '2026-12-11' });
    expect(lastSent(h).text).toBe('Cash tercatat Rp200.000, di dompet Rp150.000.\nDicatat: − Rp50.000 Cash count adjustment · Cash · Unrecorded cash');
    expect(lastSent(h).keyboard[0].map((b) => b.text)).toEqual(['Ganti kategori', 'Ganti akun', 'Undo']);
  });
  it('more in wallet -> income adjustment', () => {
    const h = setup();
    send(h, '/cash 260.000');
    expect(h.tx[0]).toMatchObject({ type: 'income', amount: 60000, category_id: 'unrecorded-cash' });
  });
  it('/cash 0 means an empty wallet', () => {
    const h = setup();
    send(h, '/cash 0');
    expect(h.tx[0]).toMatchObject({ type: 'expense', amount: 200000 });
  });
  it('difference over Rp200.000 asks first; [Catat sebagai selisih] writes it', () => {
    const h = setup({ balances: [{ account: 'Cash', balance: 500000, liquid: true }] });
    send(h, '/cash 150rb');
    expect(h.tx).toHaveLength(0);
    expect(h.pending[0]).toMatchObject({ kind: 'cash_big_diff', status: 'open' });
    expect(lastSent(h).text).toBe('Selisih cash Rp350.000, lumayan besar. Ada tarik tunai atau belanja besar yang belum dicatat?');
    expect(lastSent(h).keyboard[0].map((b) => b.callback_data)).toEqual(['p|P0001|0', 'p|P0001|1']);
    tap(h, 'p|P0001|0');
    expect(h.tx[0]).toMatchObject({ type: 'expense', amount: 350000, category_id: 'unrecorded-cash' });
    expect(lastEdit(h).text).toContain('Dicatat: − Rp350.000 Cash count adjustment · Cash · Unrecorded cash');
    expect(h.pending[0].status).toBe('resolved');
  });
  it('[Aku catat dulu] writes nothing', () => {
    const h = setup({ balances: [{ account: 'Cash', balance: 500000, liquid: true }] });
    send(h, '/cash 150rb');
    tap(h, 'p|P0001|1');
    expect(h.tx).toHaveLength(0);
    expect(lastEdit(h).text).toBe('Oke, catat dulu yang lupa, nanti kirim /cash lagi.');
  });
  it('a bare number answers an open cash_check (WeeklyRecap) and resolves it', () => {
    const h = setup();
    h.deps.store.addPending({ kind: 'cash_check', payload_json: '{"source":"recap"}' });
    send(h, '150rb');
    expect(h.tx[0]).toMatchObject({ type: 'expense', amount: 50000, category_id: 'unrecorded-cash' });
    expect(h.pending[0]).toMatchObject({ status: 'resolved', answer: '150000' });
    expect(h.aiCalls).toHaveLength(0);
  });
  it('/cash also resolves an open cash_check', () => {
    const h = setup();
    h.deps.store.addPending({ kind: 'cash_check', payload_json: '{"source":"nudge"}' });
    send(h, '/cash 200rb');
    expect(h.pending[0].status).toBe('resolved');
  });
});

describe('/review', () => {
  it('nothing open -> Aman', () => {
    const h = setup({ rows: [row({ id: 'T0001', amount: 18000, category_id: 'food' })] });
    send(h, '/review');
    expect(lastSent(h).text).toBe('Nggak ada yang perlu dicek. Aman.');
  });
  it('re-sends open QuestionCards, flagged rows and unparsed emails', () => {
    const rows = [
      row({ id: 'T0001', amount: 32000, merchant: 'KOPI CONTOH 49', source: 'email', category_id: 'others', flag: 'others_uncat' }),
      row({ id: 'T0002', type: 'income', amount: 50000, merchant: 'BUDI', source: 'email', category_id: 'income-others', flag: 'ask_income' }),
      row({ id: 'T0003', amount: 59000, category_id: 'food', flag: 'amount_checked' }),
      row({ id: 'T0004', amount: 18000, category_id: 'others', flag: 'others_uncat', status: 'void' }),
    ];
    const h = setup({ rows, unparsed: [{ bank: 'BCA', subject: 'Internet Transaction Journal', at: '2026-12-09T10:00:00+07:00' }] });
    h.deps.store.addPending({ kind: 'amount_suspicious', payload_json: JSON.stringify({ candidate: row({ amount: 59, note: 'potong rambut' }) }) });
    send(h, '/review');
    const texts = h.sent.map((c) => c.text);
    expect(texts[0]).toBe('Ada 4 hal perlu dicek:\n• Email BCA format baru, belum bisa aku baca: "Internet Transaction Journal" (9 Des). Catat manual kalau perlu.');
    expect(texts[1]).toBe('Rp59 untuk "potong rambut" kecil banget. Maksudnya Rp59.000?');
    expect(h.pending[0].tg_message_id).toBe(102);
    expect(texts[2]).toBe('Kategorinya belum pasti:\n− Rp32.000 KOPI CONTOH 49 · BCA · Others · 5 Des · email');
    expect(h.sent[2].keyboard[0].map((b) => b.callback_data)).toEqual(['c|T0001', 'rv|T0001']);
    expect(texts[3]).toBe('Rp50.000 masuk dari BUDI. Ini apa?');
    expect(h.pending[1]).toMatchObject({ kind: 'income_type', txn_id: 'T0002' });
    expect(h.sent).toHaveLength(4);
  });
  it('a flagged row with an open income_type card is not shown twice', () => {
    const h = setup({ rows: [row({ id: 'T0002', type: 'income', amount: 50000, merchant: 'BUDI', category_id: 'income-others', flag: 'ask_income' })] });
    h.deps.store.addPending({ kind: 'income_type', txn_id: 'T0002', payload_json: JSON.stringify({ txn_id: 'T0002', sender: 'BUDI' }) });
    send(h, '/review');
    expect(h.sent.map((c) => c.text)).toEqual(['Ada 1 hal perlu dicek:', 'Rp50.000 masuk dari BUDI. Ini apa?']);
    expect(h.pending).toHaveLength(1);
  });
  it('renders the other pending kinds', () => {
    const h = setup({ rows: [row({ id: 'T0001', amount: 18000, note: 'kopi', txn_time: '18:40', txn_date: '2026-12-11' })] });
    const s = h.deps.store;
    s.addPending({ kind: 'possible_duplicate', payload_json: JSON.stringify({ candidate: row({ amount: 18000, txn_date: '2026-12-11' }), match_ids: ['T0001'] }) });
    s.addPending({ kind: 'self_transfer_target', payload_json: JSON.stringify({ candidate: row({ type: 'transfer', amount: 250000 }), side: 'to', options: ['BNI', 'Jago'] }) });
    s.addPending({ kind: 'ewallet_receipt', payload_json: JSON.stringify({ candidate: row({ amount: 87500 }), heading: 'Struk Warung Contoh, total Rp87.500.' }) });
    s.addPending({ kind: 'payment_method', payload_json: JSON.stringify({ candidate: row({ amount: 87500 }), heading: 'Struk Warung Contoh.', options: ['Cash', 'BCA'] }) });
    s.addPending({ kind: 'mutasi_account', payload_json: JSON.stringify({ options: ['BCA', 'BNI', 'Jago'] }) });
    s.addPending({ kind: 'unreadable_row', payload_json: JSON.stringify({ raw: 'TRSF E-BANK' }) });
    s.addPending({ kind: 'cash_check', payload_json: '{"source":"recap"}' });
    s.addPending({ kind: 'cash_big_diff', payload_json: JSON.stringify({ counted: 150000, amount: 350000 }) });
    send(h, '/review');
    const texts = h.sent.map((c) => c.text);
    expect(texts[0]).toBe('Ada 8 hal perlu dicek:');
    expect(texts[1]).toBe('Ada 1 transaksi Rp18.000 di BCA hari ini. Yang ini sama dengan yang mana?');
    expect(texts[2]).toBe('Rp250.000 dari BCA ke rekening atas nama kamu. Masuk ke rekening yang mana?');
    expect(texts[3]).toBe('Struk Warung Contoh, total Rp87.500.\nStruk ini dibayar pakai e-wallet ya? Top up e-wallet sudah dihitung pengeluaran, jadi struk ini nggak aku catat lagi biar nggak dobel.');
    expect(texts[4]).toBe('Struk Warung Contoh.\nStruk Rp87.500 ini bayarnya pakai apa?');
    expect(texts[5]).toBe('Ini mutasi rekening mana?');
    expect(texts[6]).toContain("1 baris mutasi nggak kebaca: 'TRSF E-BANK'");
    expect(texts[7]).toBe('Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
    expect(texts[8]).toBe('Selisih cash Rp350.000, lumayan besar. Ada tarik tunai atau belanja besar yang belum dicatat?');
  });
  it('shows at most 8 cards', () => {
    const rows = [];
    for (let i = 1; i <= 10; i++) rows.push(row({ id: 'T' + String(i).padStart(4, '0'), amount: 1000 * i, category_id: 'others', flag: 'others_uncat' }));
    const h = setup({ rows });
    send(h, '/review');
    expect(h.sent[0].text).toBe('Ada 10 hal perlu dicek:\nAku tampilkan 8 dulu. Sisanya muncul lagi di /review setelah ini beres.');
    expect(h.sent).toHaveLength(9);
  });
  it('[Sudah benar] clears the flag and edits the card', () => {
    const h = setup({ rows: [row({ id: 'T0001', amount: 32000, merchant: 'KOPI CONTOH 49', source: 'email', category_id: 'others', flag: 'others_uncat' })] });
    tap(h, 'rv|T0001');
    expect(h.tx[0].flag).toBe('');
    expect(lastEdit(h).text).toBe('Oke, sudah dicek: − Rp32.000 KOPI CONTOH 49 · BCA · Others · 5 Des · email');
    tap(h, 'rv|T0001');
    expect(h.answers[h.answers.length - 1]).toBe('Sudah diproses');
  });
});
