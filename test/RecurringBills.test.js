import { describe, it, expect } from 'vitest';
const { makeDeps, msg } = require('./helpers/fakes.js');
const { RecurringBills } = require('../src/Flows/RecurringBills.js');
const { MonthlyReport } = require('../src/Flows/MonthlyReport.js');
const { Mutasi } = require('../src/Flows/Mutasi.js');
const { Router } = require('../src/Router.js');
const { Commands } = require('../src/Flows/Commands.js');
const { Report } = require('../src/Core/Report.js');

const JAN5 = '2027-01-05T00:00:00Z'; // 07:00 WIB
const bill = (o) => Object.assign({ id: 'R001', name: 'Kos Contoh', type: 'expense', amount: 1500000, account: 'BCA', to_account: '', category_id: 'kuota-pulsa', nature: 'need', cycle: 'monthly', interval: 1, day: 5, start_date: '2026-12-05', end_date: '', mode: 'auto', last_run: '2026-12-05', active: true }, o);
const tx = (o) => Object.assign({ id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', to_account: '', amount: 1500000, txn_date: '2027-01-05', category_id: 'kuota-pulsa', source: 'statement', recurring_id: '', ref_no: '', merchant: 'KOS CONTOH', note: '' }, o);
const setup = (o) => { const h = makeDeps(Object.assign({ now: JAN5, recurring: [bill()] }, o)); h.deps.chatId = 42; h.deps.store.inboxSeen = () => false; h.deps.store.inboxStart = () => {}; return h; };
const tap = (h, pid, opt) => Router.route({ update_id: 5000 + opt, callback_query: { id: 'cb', from: { id: 42 }, data: `p|${pid}|${opt}`, message: { message_id: 101, chat: { id: 42 } } } }, h.deps);
const mutasi = (h, t) => Mutasi.processDoc({ year_visible: false, transactions: [Object.assign({ direction: 'out', amount: 1500000, day: 7, month: 1, description: 'KOS CONTOH', counterparty: '', readable: true, pending: false }, t)] }, 'BCA',
  { chat_id: 42, date: Date.parse('2027-01-08T05:00:00Z') / 1000 }, h.deps, { batch_id: 'S1', inbox_update_id: '1' }, 'mutasi');
const live = (h) => h.tx.filter((r) => r.status === 'ok');

describe('RecurringBills', () => {
  it('writes the bill once and says so', () => {
    const h = setup();
    expect(RecurringBills.run(h.deps)).toMatchObject({ written: 1 });
    expect(h.tx[0]).toMatchObject({ source: 'recurring', recurring_id: 'R001', batch_id: 'R001-2027-01-05', txn_date: '2027-01-05', amount: 1500000, verified: false });
    expect(h.sent[0].text).toBe('Tagihan rutin hari ini\nDicatat: − Rp1.500.000 Kos Contoh · BCA · Kuota / Pulsa · need · rutin');
    expect(h.recurring[0].last_run).toBe('2027-01-05');
    RecurringBills.run(h.deps);
    h.recurring[0].last_run = '2026-12-05'; // crash before last_run was saved
    RecurringBills.run(h.deps);
    expect(h.tx).toHaveLength(1);
    expect(h.sent).toHaveLength(1);
  });
  it('an undone bill is not written again', () => {
    const h = setup();
    RecurringBills.run(h.deps);
    h.tx[0].status = 'void'; h.recurring[0].last_run = '2026-12-05';
    RecurringBills.run(h.deps);
    expect(h.tx).toHaveLength(1);
  });
  it('bank shows it two days later, twice: still one row', () => {
    const h = setup();
    RecurringBills.run(h.deps);
    mutasi(h); mutasi(h);
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ verified: true, verified_by: 'mutasi', txn_date: '2027-01-07', category_id: 'kuota-pulsa' });
  });
  it('bank shows another amount: ask, [Ya, sama] keeps one row and the new amount', () => {
    const h = setup();
    RecurringBills.run(h.deps);
    mutasi(h, { amount: 1600000 });
    expect(h.tx).toHaveLength(1);
    expect(h.sent.at(-1).text).toBe('Rp1.600.000 keluar dari BCA 7 Jan ("KOS CONTOH"). Ini tagihan Kos Contoh yang biasanya Rp1.500.000?');
    tap(h, h.pending.at(-1).id, 0);
    expect(live(h)).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ amount: 1600000, verified: true, txn_date: '2027-01-07' });
    expect(h.recurring[0].amount).toBe(1600000);
    expect(h.edits.at(-1).card.text).toMatch(/^Oke, dihitung satu kali\. Berikutnya aku pakai Rp1\.600\.000\.\nDicatat: − Rp1\.600\.000/);
    tap(h, h.pending.at(-1).id, 0);
    expect(h.answers.at(-1)).toBe('Sudah diproses');
  });
  it('[Bukan] writes the payment as its own row', () => {
    const h = setup();
    RecurringBills.run(h.deps);
    mutasi(h, { amount: 1600000 });
    tap(h, h.pending.at(-1).id, 1);
    expect(live(h).map((r) => r.amount)).toEqual([1500000, 1600000]);
    expect(h.recurring[0].amount).toBe(1500000);
  });
  it('payment already in the Sheet: linked quietly', () => {
    const h = setup({ rows: [tx({ txn_date: '2027-01-04' })] });
    expect(RecurringBills.run(h.deps)).toMatchObject({ linked: 1, written: 0 });
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0].recurring_id).toBe('R001');
    expect(h.sent).toHaveLength(0);
  });
  it('payment there but uncategorised: ask, [Ya, sama] takes the bill category', () => {
    const h = setup({ rows: [tx({ category_id: 'others', flag: 'others_uncat', amount: 1550000 })] });
    expect(RecurringBills.run(h.deps)).toMatchObject({ asked: 1 });
    tap(h, h.pending[0].id, 0);
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ category_id: 'kuota-pulsa', recurring_id: 'R001', flag: '', amount: 1550000 });
    expect(h.recurring[0].amount).toBe(1550000);
  });
  it('mode ask and late bills are asked; the bank row that came meanwhile wins', () => {
    const h = setup({ recurring: [bill({ mode: 'ask' })] });
    RecurringBills.run(h.deps);
    expect(h.sent[0].text).toBe('Kos Contoh Rp1.500.000 jatuh tempo hari ini. Sudah dibayar?');
    expect(h.tx).toHaveLength(0);
    mutasi(h, { day: 5 });
    tap(h, h.pending[0].id, 0);
    expect(live(h)).toHaveLength(1);
    const late = setup({ now: '2027-01-20T00:00:00Z' });
    RecurringBills.run(late.deps);
    expect(late.sent[0].text).toContain('jatuh tempo 5 Jan');
    tap(late, late.pending[0].id, 0);
    expect(late.tx[0].txn_date).toBe('2027-01-05');
    const skip = setup({ recurring: [bill({ mode: 'ask' })] });
    RecurringBills.run(skip.deps); tap(skip, skip.pending[0].id, 1);
    expect(skip.tx).toHaveLength(0);
  });
  it('a broken bill alerts once and does not stop the others', () => {
    const h = setup({ recurring: [bill({ id: 'R002', name: 'Rusak', account: 'XYZ' }), bill()] });
    RecurringBills.run(h.deps); RecurringBills.run(h.deps);
    expect(h.sent.filter((c) => c.text.includes('belum bisa jalan'))).toHaveLength(1);
    expect(h.tx).toHaveLength(1);
  });
  it('/bills, /review and plain words', () => {
    const h = setup({ now: '2026-12-22T05:00:00Z', recurring: [bill(), bill({ id: 'R2', name: 'Rusak', amount: '' })] });
    expect(Commands.fromWords('Tagihan?')).toBe('/bills');
    Commands.handle(msg('/bills'), h.deps);
    expect(h.sent[0].text).toBe('Tagihan rutin\n• Kos Contoh Rp1.500.000 · BCA · 5 Jan 2027\n• Rusak: belum bisa jalan, amount harus angka lebih dari 0\nTambah atau ubah di tab Recurring di Sheet.');
    const r = setup({ recurring: [bill({ mode: 'ask' })] });
    RecurringBills.run(r.deps);
    Commands.handle(msg('/review'), r.deps);
    expect(r.sent.at(-1).text).toContain('Sudah dibayar?');
  });
});

describe('MonthlyReport', () => {
  const rows = [
    tx({ id: 'T1', txn_date: '2026-12-05', source: 'recurring', recurring_id: 'R001', verified: true, note: 'Kos Contoh', merchant: '' }),
    tx({ id: 'T2', txn_date: '2026-12-10', amount: 400000, category_id: 'food', merchant: 'WARUNG' }),
    tx({ id: 'T3', txn_date: '2026-12-25', type: 'income', amount: 5000000, category_id: 'income-salary' }),
    tx({ id: 'T4', txn_date: '2026-12-11', status: 'void' }),
    tx({ id: 'T5', txn_date: '2026-12-11', type: 'transfer', to_account: 'BNI', category_id: '' }),
    tx({ id: 'T6', txn_date: '2026-11-20', amount: 100000, category_id: 'food' }),
    tx({ id: 'T7', txn_date: '2026-11-21', amount: 300000, category_id: 'others' }),
  ];
  it('job on the 1st: last month, same totals as /summary', () => {
    const h = setup({ now: '2027-01-01T01:00:00Z', rows });
    expect(MonthlyReport.run(h.deps)).toEqual({ sent: true, month: '2026-12' });
    const s = Report.summarize(rows, '2026-12');
    expect(s).toMatchObject({ expense: 1900000, income: 5000000 });
    expect(h.sent[0].text).toBe([
      'Laporan Desember 2026', 'Keluar Rp1.900.000 · Masuk Rp5.000.000', 'Sisa Rp3.100.000', 'Pengeluaran Rp1.500.000 lebih banyak dari November', '',
      'Terbesar per kategori:', '• Kuota / Pulsa Rp1.500.000 (79%)', '• Food Rp400.000 (21%)', 'Paling naik: Kuota / Pulsa, +Rp1.500.000', 'Paling turun: Others, −Rp300.000', '',
      'Tagihan rutin Rp1.500.000, di luar itu Rp400.000', '', 'Pengeluaran terbesar di luar tagihan rutin:', '− Rp400.000 WARUNG · BCA · Food · 10 Des 2026 · mutasi', '',
      '1 dari 4 transaksi sudah cocok dengan bank ✓', 'Tagihan yang akan datang bulan ini: Kos Contoh Rp1.500.000 (5 Jan)',
    ].join('\n'));
  });
  it('nothing recorded -> nothing sent', () => {
    const h = setup({ now: '2027-01-01T01:00:00Z' });
    expect(MonthlyReport.run(h.deps)).toEqual({ sent: false });
    expect(h.sent).toHaveLength(0);
  });
  it('/report: last month by default, the running month against the same days', () => {
    const h = setup({ now: '2026-12-20T05:00:00Z', rows });
    const say = (t) => { Commands.handle(msg(Commands.fromWords(t) || t), h.deps); return h.sent.at(-1).text; };
    expect(say('laporan')).toContain('Laporan November 2026');
    const cur = say('laporan bulan ini');
    expect(cur).toContain('Laporan Desember 2026 (sampai tanggal 20)');
    expect(cur).toContain('lebih banyak dari November di tanggal yang sama');
    expect(cur).toContain('Masuk Rp0');
    expect(say('/report 2026-08')).toBe('Belum ada transaksi di Agustus 2026.');
    expect(say('/report xx')).toContain('Bulannya nggak kebaca');
  });
});
