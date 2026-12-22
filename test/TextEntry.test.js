import { describe, it, expect } from 'vitest';
const { TextEntry } = require('../src/Flows/TextEntry.js');
const { makeDeps, msg } = require('./helpers/fakes.js');

describe('TextEntry fast path', () => {
  it('happy path: "parkir 5rb, kopi 18rb" -> 2 rows, 1 ConfirmCard, no AI', () => {
    const h = makeDeps();
    expect(TextEntry.handle(msg('parkir 5rb, kopi 18rb cash'), h.deps)).toEqual({ status: 'done' });
    expect(h.aiCalls).toHaveLength(0);
    expect(h.tx.map((r) => [r.id, r.amount, r.account, r.category_id, r.source, r.batch_id, r.txn_date])).toEqual([
      ['T0001', 5000, 'BCA', 'parking-pakogah', 'text', 'B900001', '2026-12-11'],
      ['T0002', 18000, 'Cash', 'food', 'text', 'B900001', '2026-12-11'],
    ]);
    expect(h.tx[0].raw_input).toBe('parkir 5rb, kopi 18rb cash');
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].text).toBe('Dicatat 2 transaksi:\n− Rp5.000 Parkir · BCA · Parking / PakOgah · need\n− Rp18.000 Kopi · Cash · Food · want');
  });
  it('relative date from message.date: kemarin', () => {
    const h = makeDeps();
    TextEntry.handle(msg('kemarin bensin 50rb cash'), h.deps);
    expect(h.tx[0]).toMatchObject({ txn_date: '2026-12-10', txn_time: '', category_id: 'transport-ojol-bensin', account: 'Cash' });
    expect(h.sent[0].text).toBe('Dicatat: − Rp50.000 Bensin · Cash · Transport / ojol / bensin · need · kemarin');
  });
  it('regresi: kopi di SPBU = Food', () => {
    const h = makeDeps();
    TextEntry.handle(msg('kopi spbu 18rb cash'), h.deps);
    expect(h.tx[0].category_id).toBe('food');
  });
  it('regresi: "potong rambut 59" asks, writes nothing, then answer Rp59.000 writes', () => {
    const h = makeDeps();
    TextEntry.handle(msg('potong rambut 59'), h.deps);
    expect(h.tx).toHaveLength(0);
    expect(h.pending[0]).toMatchObject({ id: 'P0001', kind: 'amount_suspicious', tg_message_id: 101 });
    expect(h.sent[0].text).toBe('Rp59 kecil banget. Maksudnya Rp59.000?');
    TextEntry.answer(h.pending[0], 0, { chat_id: 42, message_id: 101, callback_id: 'cb1' }, h.deps);
    expect(h.tx[0]).toMatchObject({ amount: 59000, category_id: 'barber-selfcare' });
    expect(h.edits[0].card.text).toBe('Dicatat: − Rp59.000 Potong rambut · BCA · Barber / selfcare · need');
    expect(h.pending[0].status).toBe('resolved');
  });
  it('double tap on an answered card is idempotent', () => {
    const h = makeDeps();
    TextEntry.handle(msg('potong rambut 59'), h.deps);
    const cb = { chat_id: 42, message_id: 101, callback_id: 'cb1' };
    TextEntry.answer(h.pending[0], 1, cb, h.deps);
    TextEntry.answer(h.pending[0], 1, cb, h.deps);
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0].amount).toBe(59);
    expect(h.answers).toContain('Sudah diproses');
  });
  it('Batal writes nothing', () => {
    const h = makeDeps();
    TextEntry.handle(msg('potong rambut 59'), h.deps);
    TextEntry.answer(h.pending[0], 2, { chat_id: 42, message_id: 101, callback_id: 'x' }, h.deps);
    expect(h.tx).toHaveLength(0);
    expect(h.edits[0].card.text).toBe('Oke, nggak jadi dicatat.');
  });
});

describe('TextEntry dedup', () => {
  const emailRow = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', amount: 32000, txn_date: '2026-12-11', txn_time: '12:15',
    merchant: "McDonald's", category_id: 'food', note: '', source: 'email', ref_no: 'R1', verified: true, verified_by: 'email', email_msg_id: 'm1' };
  it('EmailIngest row then same manual text -> merge, no new row', () => {
    const h = makeDeps({ rows: [emailRow] });
    TextEntry.handle(msg('mcd 32rb'), h.deps);
    expect(h.tx).toHaveLength(1);
    expect(h.sent[0].text).toMatch(/^Sudah ada dari email BCA, jadi nggak aku catat dua kali\./);
  });
  it('cash is not deduped', () => {
    const h = makeDeps({ rows: [Object.assign({}, emailRow, { account: 'Cash', ref_no: '' })] });
    TextEntry.handle(msg('mcd 32rb cash'), h.deps);
    expect(h.tx).toHaveLength(2);
  });
  it('two candidates -> possible_duplicate, pick "Transaksi baru" writes', () => {
    const a = Object.assign({}, emailRow, { id: 'T0001', ref_no: 'R1', txn_time: '12:05', note: 'kopi' });
    const b = Object.assign({}, emailRow, { id: 'T0002', ref_no: 'R2', txn_time: '16:30', note: 'kopi' });
    const h = makeDeps({ rows: [a, b] });
    TextEntry.handle(msg('kopi 32rb'), h.deps);
    expect(h.tx).toHaveLength(2);
    expect(h.pending[0].kind).toBe('possible_duplicate');
    expect(h.sent[0].text).toBe('Ada 2 transaksi Rp32.000 di BCA hari ini. Yang ini ("Kopi") sama dengan yang mana?');
    expect(h.sent[0].keyboard.flat().map((k) => k.text)).toEqual(['12:05 Kopi', '16:30 Kopi', 'Transaksi baru']);
    TextEntry.answer(h.pending[0], 99, { chat_id: 42, message_id: 101, callback_id: 'x' }, h.deps);
    expect(h.tx).toHaveLength(3);
  });
  it('possible_duplicate: picking an existing row merges', () => {
    const a = Object.assign({}, emailRow, { id: 'T0001', ref_no: 'R1' });
    const b = Object.assign({}, emailRow, { id: 'T0002', ref_no: 'R2' });
    const h = makeDeps({ rows: [a, b] });
    TextEntry.handle(msg('kopi 32rb'), h.deps);
    TextEntry.answer(h.pending[0], 1, { chat_id: 42, message_id: 101, callback_id: 'x' }, h.deps);
    expect(h.tx).toHaveLength(2);
    expect(h.edits[0].card.text).toMatch(/^Sudah ada dari email BCA/);
  });
});

describe('TextEntry LLM path', () => {
  it('free text goes to AI with context, items validated', () => {
    const h = makeDeps({ aiResult: { items: [
      { amount: 20000, type: 'expense', account: 'Cash', category_id: null, merchant: '', note: 'makan bakso', day: null, month: null, year: null, time: null },
    ] } });
    TextEntry.handle(msg('tadi makan bakso dua puluh ribu cash'), h.deps);
    expect(h.aiCalls).toHaveLength(1);
    expect(h.aiCalls[0].ctx).toMatchObject({ today: '2026-12-11', defaultAccount: 'BCA' });
    expect(h.tx[0]).toMatchObject({ amount: 20000, account: 'Cash', category_id: 'food', confidence: 0.9 });
    expect(h.counters['llm_calls_2026-12']).toBe('1');
  });
  it('LLM day/month without year uses year rule (regresi: tahun tidak 2023)', () => {
    const h = makeDeps({ aiResult: { items: [{ amount: 25000, type: 'expense', account: null, note: 'makan', day: 3, month: 12, year: null }] } });
    TextEntry.handle(msg('makan tanggal tiga desember dua lima ribu'), h.deps);
    expect(h.tx[0].txn_date).toBe('2026-12-03');
    expect(h.tx[0].account).toBe('BCA');
  });
  it('unknown account / bad type from LLM fall back safely', () => {
    const h = makeDeps({ aiResult: { items: [{ amount: 10000, type: 'weird', account: 'Mandiri', note: 'x' }] } });
    TextEntry.handle(msg('sesuatu sepuluh ribu'), h.deps);
    expect(h.tx[0]).toMatchObject({ type: 'expense', account: 'BCA', category_id: 'others', flag: 'others_uncat' });
  });
  it('transfer with valid to_account', () => {
    const h = makeDeps({ aiResult: { items: [{ amount: 500000, type: 'transfer', account: 'BCA', to_account: 'Cash', note: 'tarik tunai' }] } });
    TextEntry.handle(msg('tarik tunai 500rb'), h.deps);
    expect(h.tx[0]).toMatchObject({ type: 'transfer', to_account: 'Cash', category_id: '' });
    expect(h.sent[0].text).toBe('Dicatat: ⇄ Rp500.000 BCA → Cash');
  });
  it('0 items -> no-amount message', () => {
    const h = makeDeps({ aiResult: { items: [] } });
    TextEntry.handle(msg('halo bot'), h.deps);
    expect(h.sent[0].text).toBe('Aku nggak nemu nominal di situ. Contoh: kopi 18rb atau makan 25rb cash.');
    expect(h.tx).toHaveLength(0);
  });
  it('AI failure -> error status, ErrorLog, failure message', () => {
    const h = makeDeps({ aiError: Object.assign(new Error('429'), { kind: 'openai_429' }) });
    expect(TextEntry.handle(msg('bakso sama teh dua puluh ribu'), h.deps).status).toBe('error');
    expect(h.errors[0]).toMatchObject({ where: 'TextEntry', kind: 'openai_429' });
    expect(h.sent[0].text).toMatch(/^Gagal baca pesan ini/);
  });
  it('monthly cap reached -> no AI call', () => {
    const h = makeDeps({ state: { 'llm_calls_2026-12': '1500' } });
    TextEntry.handle(msg('bakso sama teh dua puluh ribu'), h.deps);
    expect(h.aiCalls).toHaveLength(0);
    expect(h.sent[0].text).toMatch(/^Kuota AI/);
  });
  it('more than 15 items -> first 15 + note', () => {
    const text = Array.from({ length: 16 }, (_, i) => `item ${i + 1}rb`).join(', ');
    const h = makeDeps();
    TextEntry.handle(msg(text), h.deps);
    expect(h.tx).toHaveLength(15);
    expect(h.sent[1].text).toBe('Aku catat 15 item pertama aja. Sisanya kirim di pesan terpisah ya.');
  });
});
