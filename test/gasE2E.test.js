import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const { makePdf } = require('./helpers/pdf.js');
const { PdfFile } = require('../src/Core/PdfFile.js');
const { makeGas } = require('./helpers/gas.js');
const categories = require('./fixtures/categories.js');

const TX = ['id', 'inbox_update_id', 'batch_id', 'created_at', 'txn_date', 'txn_time', 'type', 'amount', 'account', 'to_account', 'category_id', 'nature', 'merchant', 'note', 'items', 'receipt_total', 'irregular', 'source', 'recurring_id', 'raw_input', 'tg_file_id', 'confidence', 'status'];
const CAT = ['id', 'group', 'name', 'type', 'default_nature', 'aliases', 'active'];
const tabs = () => ({
  Inbox: [['update_id', 'received_at', 'msg_date', 'chat_id', 'kind', 'text', 'file_id', 'status', 'error', 'processed_at']],
  Transactions: [TX, ['T0001', 1, 'B1', '2026-11-16T04:04:13+07:00', '2026-11-16', '04:02', 'expense', 15000, 'BNI', '', 'others', '', '', '', 0, '', false, 'text', '', 'x', '', 0.9, 'ok']],
  Accounts: [['account', 'opening_balance', 'opening_date', 'liquid', 'is_default', 'balance'], ['Cash', 200000, '2026-10-28', true, false, 200000], ['BCA', 1000000, '2026-10-28', true, true, 1000000], ['BNI', 50000, '2026-10-28', true, false, 50000]],
  Categories: [CAT].concat(categories.filter((c) => c.id !== 'income-ewallet-withdraw').map((c) => CAT.map((k) => c[k]))),
  State: [['key', 'value'], ['llm_model', 'gpt-4o-mini'], ['last_nudge_date', '2026-12-05']],
});
const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures/email', f), 'utf8');
const mail = (id, f, from = 'BCA <bca@bca.co.id>') => ({ id, from, subject: 'Internet Transaction Journal', body: fx(f) });
const mails = [mail('m1', 'bca_qris.html'), mail('m2', 'bca_ewallet.html'), mail('m3', 'bca_withdraw.html'), mail('m4', 'bca_transfer.html'), mail('m5', 'bni_transfer_fee.html', 'wondr@bni.co.id'), mail('m6', 'jago_card.html', 'Jago <noreply@jago.com>'), mail('m7', 'jago_fee.html', 'Jago <noreply@jago.com>'), mail('m8', 'jago_notice.html', 'Jago <noreply@jago.com>')];

let g;
beforeEach(() => {
  g = makeGas({ tabs: tabs(), mails });
  const r = g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
  expect(r).toEqual({ ok: true, text: g.js('Messages.setupUi.done'), link: 'https://t.me/dev_bot' });
});
const errors = () => g.rows('ErrorLog');

describe('whole bundle on simulated Google services', () => {
  it('setup fills the Sheet and can run twice', () => {
    expect(JSON.parse(g.rows('State').find((r) => r.key === 'owner_name_patterns').value)[0]).toBe('BUDI CONTOH');
    expect(g.triggers.map((t) => t.getHandlerFunction()).sort()).toEqual(['healthCheck', 'monthlyReport', 'nudgeCash', 'pollBankEmails', 'recurringBills', 'weeklyRecap']);
    const cats = g.rows('Categories').length;
    expect(g.ctx.setupSubmit({}).ok).toBe(true);
    expect(g.rows('Categories')).toHaveLength(cats);
    expect(g.triggers).toHaveLength(6);
  });
  it('text entry stores plain text dates and times', () => {
    const r = g.say('parkir 5rb, kopi 18rb bni');
    expect(r.via).toBe('html');
    expect(r.last.text).toContain('Kopi');
    const [a, b] = g.rows('Transactions').slice(-2);
    expect(a).toMatchObject({ id: 'T0002', txn_date: '2026-12-22', txn_time: '12:00', amount: 5000, account: 'BCA' });
    expect(b).toMatchObject({ id: 'T0003', amount: 18000, account: 'BNI' });
    expect(errors()).toEqual([]);
  });
  it('a time typed by hand in the Sheet reads back unchanged', () => {
    g.sheets.Transactions.getRange(2, 6).setValue('18:40');
    expect(g.js('Sheets.readAll("Transactions")[0].txn_time')).toBe('18:40');
  });
  it('text that looks like a formula stays text', () => {
    g.js('Sheets.append("ErrorLog", [{ message: "=1+1" }])');
    expect(errors()[0].message).toBe('=1+1');
  });
  it('keeps working past the bottom of the grid', () => {
    for (let i = 0; i < 12; i++) g.say(`kopi ${i + 10}rb`);
    expect(g.rows('Inbox').filter((r) => r.status === 'done')).toHaveLength(12);
    expect(errors()).toEqual([]);
  });
  it('buttons: undo, restore, category, account', () => {
    const card = g.say('kopi 18rb').last;
    const undone = g.tap(card, 'Undo');
    expect(g.rows('Transactions').at(-1).status).toBe('void');
    g.tap(undone.tg.find((m) => m.method === 'editMessageText'), 'Balikin');
    expect(g.rows('Transactions').at(-1).status).toBe('ok');
    const acc = g.tap(card, 'akun').tg.find((m) => m.method.startsWith('editMessage'));
    g.tap(acc, 'BNI');
    expect(g.rows('Transactions').at(-1).account).toBe('BNI');
    expect(g.tap(card, 'kategori').tg.some((m) => m.method.startsWith('editMessage'))).toBe(true);
    expect(errors()).toEqual([]);
  });
  it('all commands answer', () => {
    g.say('kopi 18rb');
    ['/start', '/help', '/last', '/balance', '/summary', '/report', '/bills', '/review', '/cash 150rb', '/cash 200rb', '/undo'].forEach((c) => {
      const r = g.say(c);
      expect(r.tg.some((m) => m.method === 'sendMessage'), c).toBe(true);
    });
    expect(errors()).toEqual([]);
  });
  it('bank emails: every known format is written once', () => {
    const n = g.rows('Transactions').length;
    const a = g.run('pollBankEmails');
    expect(a.r).toMatchObject({ unparsed: 0 });
    const rows = g.rows('Transactions').slice(n);
    expect(rows.find((r) => r.note === 'Tarik tunai')).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Cash', amount: 300000 });
    expect(rows.find((r) => r.ref_no === 'REFEW0001')).toMatchObject({ category_id: 'e-wallet-top-up', amount: 100000 });
    expect(rows.find((r) => r.ref_no === 'REFQRIS0001')).toMatchObject({ txn_time: '18:40', category_id: 'food' });
    expect(rows.filter((r) => r.account === 'Jago').map((r) => [r.amount, r.category_id])).toEqual([[150500, 'others'], [5000, 'bank-fee']]);
    const total = g.rows('Transactions').length;
    g.run('pollBankEmails');
    expect(g.rows('Transactions')).toHaveLength(total);
    expect(errors()).toEqual([]);
  });
  it('jobs run', () => {
    g.run('pollBankEmails');
    expect(g.run('weeklyRecap').tg.some((m) => m.method === 'sendMessage')).toBe(true);
    g.say('190rb');
    g.run('healthCheck'); g.run('nudgeCash');
    expect(errors()).toEqual([]);
  });
  it('bills: written once from real Sheet cells, then matched by the bank', () => {
    const H = ['id', 'name', 'type', 'amount', 'account', 'to_account', 'category_id', 'nature', 'cycle', 'interval', 'day', 'start_date', 'end_date', 'mode', 'last_run', 'active'];
    const line = { day: 22, month: 12, year: null, time: '', amount: 750000, direction: 'out', description: 'KOS CONTOH', counterparty: '', ref_no: '', pending: false, readable: true, raw: '' };
    const doc = { doc_kind: 'mutasi', bank: 'BCA', payment_method_hint: 'unknown', currency: 'IDR', year_visible: false, merchant: '', total: 0, items_count: 0, items_summary: '', transactions: [line] };
    g = makeGas({ tabs: Object.assign(tabs(), { Recurring: [H, ['R001', 'Kos Contoh', 'expense', 750000, 'BCA', '', 'others', 'need', 'monthly', 1, 20, '', '', 'auto', '', true]] }), ai: { image: doc } });
    g.sheets.Recurring.getRange(2, 12).setValue('2026-11-20'); // typed by hand: becomes a Date cell
    g.sheets.Recurring.getRange(2, 15).setValue('2026-11-20');
    g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
    const n = g.rows('Transactions').length;
    expect(g.run('recurringBills').r).toMatchObject({ written: 1 });
    expect(g.run('recurringBills').r).toMatchObject({ written: 0 });
    expect(g.rows('Recurring')[0].last_run).toBe('2026-12-20');
    g.photo('mutasi bca');
    const rows = g.rows('Transactions').slice(n);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'recurring', recurring_id: 'R001', verified: true, txn_date: '2026-12-22', amount: 750000 });
    expect(g.run('monthlyReport').tg[0].text).toContain('Laporan November 2026');
    expect(errors()).toEqual([]);
  });
  it('PDF statement: nothing written before [Catat], the same PDF again adds nothing', () => {
    const r = (d, a, desc, extra) => Object.assign({ d, m: 11, y: null, t: null, a, dir: 'out', desc, who: '', ok: true }, extra);
    const head = { doc_kind: 'statement', bank: 'BCA', currency: 'IDR', page_count: 2, period_from: '2026-11-01', period_to: '2026-11-30', opening: 1000000, closing: 953000, total_in: null, total_out: null, merchant: '', date: null, total: null, items_count: 0, items_summary: '', payment_method_hint: 'unknown' };
    const pages = [[r(23, 18000, 'QR KOPI'), r(23, 18000, 'QR KOPI')], [r(24, 11000, 'QR WARUNG')]];
    const pdf = { head, pages, bytes: makePdf([[{ x: 1, y: 1, s: 'satu' }], [{ x: 1, y: 1, s: 'dua' }]]) };
    g = makeGas({ tabs: tabs(), ai: { pdf } });
    g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
    const n = g.rows('Transactions').length;
    const card = g.pdf('').last;
    const texts = pdf.sent.slice(1).map((d) => { const f = PdfFile.open(Array.from(Buffer.from(d.split(',')[1], 'base64'))); return Array.from({ length: f.pages }, (_, i) => f.text(i + 1)[0].s); });
    expect(texts).toEqual([['satu'], ['dua']]); // one page per request
    expect(card.text).toBe('Mutasi BCA 23–24 Nov: 3 baris.\nKeluar Rp47.000.\n3 baru, 0 sudah tercatat.\nJumlahnya cocok dengan total di PDF ✓');
    expect(g.rows('Transactions')).toHaveLength(n);
    g.tap(card, 'Catat');
    expect(g.rows('Transactions').slice(n).map((x) => [x.txn_date, x.amount, x.source])).toEqual([['2026-11-23', 18000, 'statement'], ['2026-11-23', 18000, 'statement'], ['2026-11-24', 11000, 'statement']]);
    const again = g.pdf('').last;
    expect(again.text).toContain('0 baru, 3 sudah tercatat');
    g.tap(again, 'Catat');
    expect(g.rows('Transactions')).toHaveLength(n + 3);
    expect(g.rows('Transactions').at(-1)).toMatchObject({ verified: true, verified_by: 'mutasi' });
    expect(errors()).toEqual([]);
  });
  it('/email reads mails older than a week, once', () => {
    const old = mails.map((m) => Object.assign({ at: '2026-12-11T05:00:00Z' }, m)).concat([Object.assign(mail('new', 'bca_qris.html'), { at: '2026-12-21T05:00:00Z' })]);
    g = makeGas({ tabs: tabs(), mails: old });
    g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
    const n = g.rows('Transactions').length;
    expect(g.say('/email 1 des').last.text).toMatch(/^Email bank sejak 1 Des: \d+ baru/);
    const total = g.rows('Transactions').length;
    expect(total).toBeGreaterThan(n);
    expect(g.props.EMAIL_SEEN_2).not.toContain('"new"');
    expect(g.say('/email 1 des').last.text).toBe('Nggak ada email bank baru sejak 1 Des.');
    expect(g.rows('Transactions')).toHaveLength(total);
    expect(errors()).toEqual([]);
  });
  it('voice and photo', () => {
    const doc = { doc_kind: 'receipt', bank: null, payment_method_hint: 'cash', currency: 'IDR', year_visible: true, merchant: 'WARUNG CONTOH', total: 27000, items_count: 2, items_summary: 'nasi, teh', transactions: [{ day: 21, month: 12, year: 2026, time: '19:05', amount: 27000, direction: 'out', description: '', counterparty: '', ref_no: '', pending: false, readable: true, raw: '' }] };
    g = makeGas({ tabs: tabs(), ai: { voice: 'bakso 20rb cash', image: doc } });
    g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
    expect(g.voice().last.text).toContain('Rp20.000');
    expect(g.photo('').last.text).toContain('Rp27.000');
    expect(g.rows('Transactions').at(-1)).toMatchObject({ txn_date: '2026-12-21', txn_time: '19:05', account: 'Cash' });
    expect(errors()).toEqual([]);
  });
  it('plain-language chat: correct, put back, ask, follow up', () => {
    const none = { items: [], edits: [], queries: [], reply: null };
    const ai = { text: none };
    g = makeGas({ tabs: tabs(), ai });
    g.ctx.setupSubmit({ token: '1:t', key: 'k', url: 'https://script.google.com/macros/s/I/exec' });
    g.say('kopi 18rb');
    ai.text = Object.assign({}, none, { edits: [{ row: 1, action: 'update', amount: 25000, type: null, account: null, to_account: null, category_id: null, note: null, date_text: null, day: null, month: null }] });
    const card = g.say('yang tadi harusnya 25rb').last;
    expect(card.text).toMatch(/^Diubah: − Rp25\.000 Kopi/);
    expect(g.rows('Transactions').at(-1).amount).toBe(25000);
    const q = { metric: 'spent', period: 'today', from: null, to: null, compare_to: null, compare_from: null, compare_to_date: null, category_ids: ['food'], search: null, account: null };
    ai.text = Object.assign({}, none, { queries: [q] });
    expect(g.say('hari ini habis berapa buat makan?').last.text).toBe('Pengeluaran Food hari ini: Rp25.000 dari 1 transaksi.');
    expect(g.js('Store.recallAsk().text')).toBe('hari ini habis berapa buat makan?');
    g.tap(card, 'Balikin');
    expect(g.rows('Transactions').at(-1).amount).toBe(18000);
    ai.text = Object.assign({}, none, { reply: 'Sama-sama!' });
    expect(g.say('makasih').last.text).toBe('Sama-sama!');
    expect(errors()).toEqual([]);
  });
});
