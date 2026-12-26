import { describe, it, expect } from 'vitest';
const { PdfDoc } = require('../src/Core/PdfDoc.js');
const { Dedup } = require('../src/Core/Dedup.js');
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');
const { makePdf, bcaPages } = require('./helpers/pdf.js');

const DATE = 1797940800; // 2026-12-22 WIB
const bytes = (s) => Array.from(Buffer.from(s));
const row = (d, m, a, extra) => Object.assign({ d, m, y: null, t: null, a, dir: 'out', desc: 'QR KOPI', who: '', ok: true }, extra);
const head = (extra) => Object.assign({ doc_kind: 'statement', bank: 'BCA', currency: 'IDR', page_count: 1, period_from: '2026-11-01', period_to: '2026-11-30', opening: null, closing: null, total_in: null, total_out: null, merchant: '', date: null, total: null, items_count: 0, items_summary: '', payment_method_hint: 'unknown' }, extra);
const known = (id, date, amount, extra) => Object.assign({ id, txn_date: date, type: 'expense', amount, account: 'BCA', to_account: '', status: 'ok', source: 'text', ref_no: '', verified: false, category_id: 'food', note: 'kopi', merchant: '' }, extra);

describe('PdfDoc', () => {
  it('recognises PDFs and password protection', () => {
    expect(PdfDoc.isPdf(bytes('%PDF-1.7'))).toBe(true);
    expect(PdfDoc.isPdf(bytes('<html>'))).toBe(false);
    expect(PdfDoc.isLocked(bytes('%PDF-1.7 trailer << /Encrypt 5 0 R >>'))).toBe(true);
    expect(PdfDoc.isLocked(bytes('%PDF-1.7 trailer << /Root 1 0 R >>'))).toBe(false);
  });
  it('the period decides the year, also across new year', () => {
    const h = head({ period_from: '2025-12-15', period_to: '2026-01-14' });
    expect(PdfDoc.lines(h, [row(20, 12, 1), row(3, 1, 1)]).map((l) => [l.year, l.month, l.day])).toEqual([[2025, 12, 20], [2026, 1, 3]]);
  });
  it('uses the printed transaction day for weekend payments', () => {
    const l = PdfDoc.lines(head(), [row(16, 11, 1, { desc: 'TRANSAKSI DEBIT TGL: 14/11 QR 014' }), row(2, 11, 1, { desc: 'TRSF E-BANKING DB 3110/FTFVA/WS95031' }), row(9, 11, 1, { desc: 'TGL: 99/99' })]);
    expect(l.map((x) => `${x.day}/${x.month}`)).toEqual(['14/11', '31/10', '9/11']);
  });
  it('a row outside the period or without a date is unreadable', () => {
    expect(PdfDoc.lines(head(), [row(5, 7, 1), row(null, null, 1), row(31, 11, 1)]).map((l) => l.readable)).toEqual([false, false, false]);
  });
  it('balance', () => {
    const rows = [row(1, 11, 30000), row(2, 11, 10000, { dir: 'in' })];
    expect(PdfDoc.balance(head({ opening: 100000, closing: 80000 }), rows).state).toBe('ok');
    expect(PdfDoc.balance(head({ opening: 100000, closing: 70000 }), rows)).toEqual({ state: 'off', diff: 10000 });
    expect(PdfDoc.balance(head({ total_in: 10000, total_out: 30000.4 }), rows).state).toBe('ok');
    expect(PdfDoc.balance(head({ total_in: 30000, total_out: 10000, opening: 100000, closing: 80000 }), rows).state).toBe('ok'); // swapped by the AI
    expect(PdfDoc.balance(head(), rows).state).toBe('unknown');
  });
  it('pack and unpack keep the rows', () => {
    const rows = [row(1, 11, 5000, { t: '10:00', who: 'A' }), row(2, 11, null, { dir: 'in', ok: false })];
    expect(PdfDoc.lines(head(), PdfDoc.unpack(PdfDoc.pack(rows)))).toEqual(PdfDoc.lines(head(), rows));
  });
});

describe('Dedup.matchLines', () => {
  const line = (date, extra) => Object.assign({ account: 'BCA', type: 'expense', direction: 'out', amount: 18000, txn_date: date, source: 'statement' }, extra);
  const kinds = (cands, rows) => Dedup.matchLines(cands, rows).map((r) => (r.kind === 'merge' ? r.matches[0].id : r.kind));
  it('two equal lines, one recorded -> one merge, one new', () => {
    expect(kinds([line('2026-11-23'), line('2026-11-23')], [known('T1', '2026-11-23', 18000)])).toEqual(['T1', 'new']);
  });
  it('the same amount every day pairs by day instead of asking', () => {
    expect(kinds([line('2026-11-23'), line('2026-11-24')], [known('T1', '2026-11-24', 18000), known('T2', '2026-11-23', 18000)])).toEqual(['T2', 'T1']);
  });
  it('more recorded than printed -> asked', () => {
    expect(kinds([line('2026-11-23')], [known('T1', '2026-11-23', 18000), known('T2', '2026-11-23', 18000)])).toEqual(['ambiguous']);
  });
  it('yesterday\'s statement line is not today\'s', () => {
    const old = [known('T1', '2026-11-21', 18000, { source: 'statement' })];
    expect(kinds([line('2026-11-22')], old)).toEqual(['new']);
    expect(kinds([line('2026-11-22')], [known('T1', '2026-11-21', 18000, { source: 'email' })])).toEqual(['T1']);
  });
  describe('a screenshot row with a wrong date', () => {
    const shot = (id, date, amount, merchant, extra) => known(id, date, amount, Object.assign({ source: 'statement', merchant, note: '' }, extra));
    const doc = (...lines) => [line('2026-11-01', { amount: 1 }), ...lines, line('2026-11-30', { amount: 2 })];
    const mid = (cands, rows) => kinds(cands, rows).slice(1, -1);
    it('same name -> merged, also with one misread letter', () => {
      expect(mid(doc(line('2026-11-12', { merchant: 'IDM INDOMARET D' })), [shot('T1', '2026-11-14', 18000, 'IDM INDONARET D')])).toEqual(['T1']);
      expect(mid(doc(line('2026-11-12', { note: 'TRANSAKSI DEBIT QR 014 APOTEK K24' })), [shot('T1', '2026-11-14', 18000, 'APOTEK K24 PEKAPURAN')])).toEqual(['T1']);
    });
    it('other name, or two lines for one row -> asked', () => {
      expect(mid(doc(line('2026-11-12', { merchant: 'TOKO A' })), [shot('T1', '2026-11-14', 18000, 'WARUNG B')])).toEqual(['ambiguous']);
      expect(mid(doc(line('2026-11-12', { merchant: 'TOKO ABADI' }), line('2026-11-16', { merchant: 'TOKO ABADI' })), [shot('T1', '2026-11-14', 18000, 'TOKO ABADI')])).toEqual(['ambiguous', 'ambiguous']);
    });
    it('a row with its own line, at the edge of the period, confirmed, or far away is left alone', () => {
      const l = line('2026-11-12', { merchant: 'TOKO ABADI' });
      expect(mid(doc(l, line('2026-11-14', { merchant: 'TOKO ABADI' })), [shot('T1', '2026-11-14', 18000, 'TOKO ABADI')])).toEqual(['new', 'T1']);
      expect(kinds([l, line('2026-11-14', { amount: 5 })], [shot('T1', '2026-11-14', 18000, 'TOKO ABADI')])).toEqual(['new', 'new']);
      expect(mid(doc(l), [shot('T1', '2026-11-14', 18000, 'TOKO ABADI', { verified: true })])).toEqual(['new']);
      expect(mid(doc(l), [shot('T1', '2026-11-25', 18000, 'TOKO ABADI')])).toEqual(['new']);
    });
  });
});

function setup(h0, pages, opts = {}) {
  const h = makeDeps(Object.assign({ now: '2026-12-22T12:00:00Z' }, opts));
  let uid = 5000;
  h.ai = [];
  Object.assign(h.deps.store, { inboxSeen: () => false, inboxStart: () => {} });
  h.deps.tg.download = () => ({ getBytes: () => opts.bytes || bytes(opts.file || '%PDF-1.7') });
  h.deps.ai.parsePdfHead = (b, caption) => { h.ai.push('head'); return h0; };
  h.deps.ai.parsePdfPages = () => { h.ai.push('pages'); return pages; };
  h.pdf = (caption = '', extra = {}) => Router.route({ update_id: ++uid, message: { message_id: 4, date: DATE, chat: { id: 42 }, caption, document: Object.assign({ file_id: 'D1', file_unique_id: 'DU1', mime_type: 'application/pdf', file_size: 1000 }, extra) } }, h.deps);
  h.tap = (data) => Router.route({ update_id: ++uid, callback_query: { id: 'q', from: { id: 42 }, data, message: { message_id: 101, chat: { id: 42 }, reply_markup: { inline_keyboard: [] } } } }, h.deps);
  h.last = () => h.sent[h.sent.length - 1];
  h.lastEdit = () => h.edits[h.edits.length - 1].card;
  return h;
}

describe('PdfEntry', () => {
  it('statement: preview, then [Catat]; an old month does not move last_verified back', () => {
    const h = setup(head(), [{ page: 1, rows: [row(23, 11, 18000), row(24, 11, 50000, { desc: 'TARIK TUNAI ATM' })] }],
      { rows: [known('T0001', '2026-11-23', 18000)], state: { last_verified_BCA: '2026-12-20' } });
    expect(h.pdf()).toBe('done');
    expect(h.tx).toHaveLength(1);
    expect(h.last().text).toBe('Mutasi BCA 23–24 Nov: 2 baris.\nKeluar Rp68.000.\n1 baru, 1 sudah tercatat.');
    h.tap('p|P0001|0');
    expect(h.tx[0]).toMatchObject({ verified: true, verified_by: 'mutasi', category_id: 'food' });
    expect(h.tx[1]).toMatchObject({ type: 'transfer', to_account: 'Cash', amount: 50000, inbox_update_id: '5001' });
    expect(h.stateSet.last_verified_BCA).toBeUndefined();
    h.tap('p|P0001|0');
    expect(h.tx).toHaveLength(2);
    expect(h.counters['llm_calls_2026-12']).toBe('2');
  });
  it('a screenshot row with a wrong date gets the date of the statement, once', () => {
    const shot = (id, merchant, amount) => known(id, '2026-11-14', amount, { source: 'statement', merchant, note: '', txn_time: '09:29' });
    const pages = [{ page: 1, rows: [row(2, 11, 1000), row(12, 11, 13900, { who: 'ALFAMART REGULAR D' }), row(13, 11, 20000, { who: 'MYTELKOMSEL' }), row(28, 11, 2000)] }];
    const h = setup(head(), pages, { rows: [shot('T0001', 'ALFAMART REGULAR D', 13900), shot('T0002', 'Pulsa', 20000)] });
    h.pdf();
    expect(h.last().text).toContain('2 baru, 1 sudah tercatat, 1 perlu kamu cek.\n1 catatan lama tanggalnya salah, nanti aku betulkan sesuai mutasi.');
    h.tap('p|P0001|0');
    expect(h.tx).toHaveLength(4);
    expect(h.tx[0]).toMatchObject({ txn_date: '2026-11-12', txn_time: '', verified: true, category_id: 'food' });
    expect(h.last().text).toContain('ada 1 catatan dengan nominal sama di tanggal lain');
    expect(h.last().keyboard[0][0].text).toContain('14 Nov');
    h.tap('p|P0002|0');
    expect(h.tx[1]).toMatchObject({ txn_date: '2026-11-13', verified: true });
    h.pdf();
    expect(h.last().text).toContain('0 baru, 4 sudah tercatat.');
  });
  it('BCA e-statement is read without the AI, even though the file is encrypted', () => {
    const h = setup(head(), [], { bytes: makePdf(bcaPages(), { encrypt: true }), state: { owner_name_patterns: '["BUDI CONTOH PRATAMA"]' } });
    h.pdf();
    expect(h.ai).toEqual([]);
    expect(h.last().text).toContain('Mutasi BCA 1–17 Nov: 5 baris.');
    expect(h.last().text).toContain('Jumlahnya cocok dengan total di PDF ✓');
    h.tap('p|P0001|0');
    expect(h.tx.map((t) => [t.txn_date, t.type, t.amount, t.category_id])).toEqual(expect.arrayContaining([
      ['2026-11-01', 'transfer', 300000, ''], ['2026-11-14', 'expense', 18000, 'food'], ['2026-11-01', 'expense', 2500, 'bank-fee'], ['2026-11-16', 'expense', 50001, 'e-wallet-top-up']]));
  });
  it('an encrypted file that is not a BCA e-statement is still refused', () => {
    const h = setup(head(), [], { bytes: makePdf([[{ x: 1, y: 1, s: 'x' }]], { encrypt: true }) });
    h.pdf();
    expect(h.last().text).toMatch(/^PDF ini dikunci password/);
    expect(h.ai).toEqual([]);
  });
  it('[Batal] writes nothing', () => {
    const h = setup(head(), [{ page: 1, rows: [row(23, 11, 18000)] }]);
    h.pdf(); h.tap('p|P0001|1');
    expect(h.tx).toHaveLength(0);
    expect(h.lastEdit().text).toBe('Oke, PDF ini nggak aku catat.');
  });
  it('a statement that does not add up is refused, also from an older preview', () => {
    const off = head({ total_in: 0, total_out: 30000 });
    const h = setup(off, [{ page: 1, rows: [row(23, 11, 18000)] }]);
    h.pdf();
    expect(h.last().text).toMatch(/^Hasil bacaku selisih Rp12\.000 dari total di PDF, jadi nggak ada yang aku catat\.\nKirim file asli/);
    expect(h.last().keyboard).toBeUndefined();
    expect(h.pending).toHaveLength(0);
    h.deps.store.addPending({ kind: 'pdf_import', payload_json: JSON.stringify({ head: off, rows: PdfDoc.pack([row(23, 11, 18000)]), failed: [], base: { batch_id: 'S1' }, date: DATE, account: 'BCA' }) });
    h.tap('p|P0001|0');
    expect(h.lastEdit().text).toMatch(/^Hasil bacaku selisih/);
    expect(h.tx).toHaveLength(0);
  });
  it('names the pages that failed', () => {
    const f = setup(head({ page_count: 2 }), [{ page: 1, rows: [row(23, 11, 18000)] }, { page: 2, error: 'x' }]);
    f.pdf();
    expect(f.last().text).toContain('Halaman 2 gagal dibaca');
  });
  it('locked, too big, too long, not a PDF: said plainly, without the AI', () => {
    const locked = setup(head(), [], { file: '%PDF-1.7 /Encrypt' });
    locked.pdf();
    expect(locked.last().text).toMatch(/^PDF ini dikunci password/);
    const big = setup(head(), []);
    big.pdf('', { file_size: 9e6 });
    expect(big.last().text).toMatch(/^PDF-nya terlalu besar/);
    expect(locked.ai.concat(big.ai)).toEqual([]);
    const long = setup(head({ page_count: 40 }), []);
    long.pdf();
    expect(long.last().text).toMatch(/maksimal 15 halaman/);
    expect(long.ai).toEqual(['head']);
  });
  it('purchases: asks how they were paid, matches the bank row, and Cash is not repeated', () => {
    const list = head({ doc_kind: 'purchase_list', bank: null });
    const pages = [{ page: 1, rows: [row(23, 11, 18000, { who: 'TOKO A', desc: 'kaos' }), row(25, 11, 40000, { who: 'TOKO B', desc: 'sabun' })] }];
    const h = setup(list, pages, { rows: [known('T0001', '2026-11-23', 18000)] });
    h.pdf();
    expect(h.last().text).toBe('Belanja di PDF ini dibayar pakai apa?');
    h.tap('p|P0001|1'); // BCA
    expect(h.lastEdit().text).toContain('Transaksi PDF BCA 23–25 Nov: 2 baris.');
    h.tap('p|P0002|0');
    expect(h.tx).toHaveLength(2);
    expect(h.tx[0]).toMatchObject({ merchant: 'TOKO A', verified: false });
    expect(h.tx[1]).toMatchObject({ source: 'pdf', merchant: 'TOKO B', account: 'BCA' });
    const c = setup(list, pages);
    c.pdf('cash'); c.tap('p|P0001|0'); c.pdf('cash');
    expect(c.last().text).toContain('0 baru, 2 sudah tercatat');
  });
  it('purchases paid by e-wallet are not recorded', () => {
    const h = setup(head({ doc_kind: 'purchase_list', bank: null }), [{ page: 1, rows: [row(23, 11, 18000)] }]);
    h.pdf('belanja shopeepay');
    expect(h.last().text).toMatch(/^Oke, nggak aku catat/);
    expect(h.pending).toHaveLength(0);
  });
  it('invoice goes the way of a receipt, once', () => {
    const h = setup(head({ doc_kind: 'receipt', bank: null, merchant: 'Toko C', total: 75000, date: '2026-11-25', items_count: 1, items_summary: 'buku', payment_method_hint: 'debit' }), []);
    h.pdf('bca'); h.pdf('bca');
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ amount: 75000, txn_date: '2026-11-25', account: 'BCA' });
    expect(h.last().text).toBe('PDF ini sudah pernah aku catat.');
  });
  it('many questions: five now, the rest in /review', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(i + 1, 11, 10000 + i, { dir: 'in', desc: 'TRSF', who: 'ORANG ' + i }));
    const h = setup(head(), [{ page: 1, rows }]);
    h.pdf(); h.tap('p|P0001|0');
    expect(h.tx).toHaveLength(8);
    expect(h.pending.filter((p) => p.kind === 'income_type')).toHaveLength(5);
    expect(h.last().text).toBe('Masih ada 3 lagi yang perlu kamu cek. Buka /review kapan aja.');
    expect(h.tx.filter((t) => t.flag === 'ask_income')).toHaveLength(8);
  });
  it('writing fails halfway -> says to send it again', () => {
    const h = setup(head(), [{ page: 1, rows: [row(23, 11, 18000)] }]);
    h.deps.store.appendTransactions = () => { throw new Error('boom'); };
    h.pdf(); h.tap('p|P0001|0');
    expect(h.lastEdit().text).toMatch(/^Berhenti di tengah jalan/);
    expect(h.errors[0].message).toBe('boom');
  });
  it('AI error -> nothing recorded, says so', () => {
    const h = setup(head(), []);
    h.deps.ai.parsePdfHead = () => { throw Object.assign(new Error('openai 500'), { kind: 'openai_5xx' }); };
    expect(h.pdf()).toBe('error');
    expect(h.last().text).toMatch(/^PDF-nya gagal aku baca/);
  });
});

describe('/email', () => {
  it('explains itself without a date, or with a recent or very old one', () => {
    const h = setup(head(), []);
    const say = (text) => { Router.route({ update_id: 1, message: { message_id: 1, date: DATE, chat: { id: 42 }, text } }, h.deps); return h.last().text; };
    expect(say('/email')).toMatch(/Contoh: \/email 30 nov/);
    expect(say('/email kemarin')).toMatch(/^Email 7 hari terakhir sudah masuk sendiri/);
    expect(say('/email 1 jan')).toMatch(/120 hari/);
  });
});
