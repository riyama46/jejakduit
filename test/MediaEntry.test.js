import { describe, it, expect } from 'vitest';
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');

const DATE = 1796994000; // 2026-12-11 20:00 WIB
function setup(opts = {}) {
  const h = makeDeps(opts);
  const seen = new Set();
  Object.assign(h.deps.store, { inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; }, inboxStart: () => {} });
  let uid = 1000;
  h.voice = (duration = 5) => Router.route({ update_id: ++uid, message: { message_id: 3, date: DATE, chat: { id: 42 }, voice: { file_id: 'VOICE1', duration } } }, h.deps);
  h.photo = (caption, unique = 'UQ1') => Router.route({ update_id: ++uid, message: { message_id: 4, date: DATE, chat: { id: 42 }, caption,
    photo: [{ file_id: 'small', file_unique_id: 's' }, { file_id: 'BIG', file_unique_id: unique }] } }, h.deps);
  h.tap = (data) => Router.route({ update_id: ++uid, callback_query: { id: 'q' + uid, from: { id: 42 }, data, message: { message_id: 101, chat: { id: 42 }, reply_markup: { inline_keyboard: [] } } } }, h.deps);
  h.lastEdit = () => h.edits[h.edits.length - 1].card;
  return h;
}
const tline = (extra) => Object.assign({ day: null, month: null, year: null, time: null, amount: 0, direction: 'out', description: '', counterparty: '', ref_no: '', pending: false, readable: true, raw: '' }, extra);
const doc = (extra) => Object.assign({ doc_kind: 'receipt', bank: null, payment_method_hint: 'cash', currency: 'IDR', year_visible: false, merchant: 'Warung Contoh', total: 87500, items_count: 3, items_summary: 'bakso, es teh, kerupuk', transactions: [tline({ amount: 87500 })] }, extra);

describe('VoiceEntry', () => {
  it('transcript -> TextEntry, source voice, transcript shown first', () => {
    const h = setup({ aiResult: 'parkir 5rb cash' });
    expect(h.voice()).toBe('done');
    expect(h.tx[0]).toMatchObject({ source: 'voice', raw_input: 'parkir 5rb cash', tg_file_id: 'VOICE1', account: 'Cash', amount: 5000 });
    expect(h.sent[0].text).toBe('🎙 "parkir 5rb cash"\nDicatat: − Rp5.000 Parkir · Cash · Parking / PakOgah · need · suara');
    expect(h.aiCalls[0].blob).toEqual({ fileId: 'VOICE1' });
  });
  it('> 2 minutes -> rejected without calling AI', () => {
    const h = setup({ aiResult: 'x' });
    h.voice(121);
    expect(h.sent[0].text).toBe('Voice note maksimal 2 menit ya. Pecah jadi beberapa.');
    expect(h.aiCalls).toHaveLength(0);
  });
  it('empty transcript', () => {
    const h = setup({ aiResult: '  ' });
    h.voice();
    expect(h.sent[0].text).toBe('Suaranya nggak kebaca, coba ulang atau ketik aja.');
  });
  it('transcription error -> llmFailed, ErrorLog', () => {
    const h = setup({ aiError: Object.assign(new Error('openai 500'), { kind: 'openai_5xx' }) });
    expect(h.voice()).toBe('error');
    expect(h.errors[0]).toMatchObject({ where: 'VoiceEntry', kind: 'openai_5xx' });
  });
});

describe('PhotoEntry receipt', () => {
  it('cash receipt -> one row with total, items, note; heading + card', () => {
    const h = setup({ aiResult: doc() });
    h.photo('');
    expect(h.tx[0]).toMatchObject({ amount: 87500, account: 'Cash', items: 3, receipt_total: 87500, note: 'bakso, es teh, kerupuk', merchant: 'Warung Contoh', source: 'photo', batch_id: 'SUQ1', tg_file_id: 'BIG', txn_date: '2026-12-11' });
    expect(h.sent[0].text).toBe('Struk Warung Contoh, 3 item, total Rp87.500.\nDicatat: − Rp87.500 Warung Contoh · Cash · Food · need · foto');
    expect(h.aiCalls[0].blob).toEqual({ fileId: 'BIG' });
  });
  it('regresi: same photo twice -> not recorded again', () => {
    const h = setup({ aiResult: doc() });
    h.photo('');
    h.photo('');
    expect(h.tx).toHaveLength(1);
    expect(h.sent[1].text).toBe('Foto ini sudah pernah aku catat.');
  });
  it('regresi: year not visible -> current year, never 2023', () => {
    const h = setup({ aiResult: doc({ transactions: [tline({ day: 9, month: 12, year: 2023, amount: 87500 })] }) });
    h.photo('');
    expect(h.tx[0].txn_date).toBe('2026-12-09');
  });
  it('GoPay (caption) -> EwalletReceipt: not written; [Oke] -> skipped_ewallet', () => {
    const h = setup({ aiResult: doc({ payment_method_hint: 'unknown' }) });
    h.photo('bayar pakai gopay');
    expect(h.tx).toHaveLength(0);
    expect(h.sent[0].text).toMatch(/^Struk ini dibayar pakai GoPay ya\?/);
    h.tap('p|P0001|0');
    expect(h.tx).toHaveLength(0);
    expect(h.lastEdit().text).toMatch(/^Oke, struk ini nggak aku catat/);
    expect(h.inboxDone[1001]).toBe('skipped_ewallet');
  });
  it('GoPay [Bukan, catat] -> account picker -> row written', () => {
    const h = setup({ aiResult: doc({ payment_method_hint: 'gopay' }) });
    h.photo('');
    h.tap('p|P0001|1');
    expect(h.lastEdit().keyboard.flat().map((b) => b.text)).toEqual(['Cash', 'BCA', 'BNI', 'Jago']);
    h.tap('p|P0002|0');
    expect(h.tx[0]).toMatchObject({ account: 'Cash', amount: 87500 });
    expect(h.lastEdit().text).toMatch(/^Struk Warung Contoh, 3 item, total Rp87\.500\.\nDicatat:/);
  });
  it('unknown payment -> held, asked; GoPay/ShopeePay answer -> not recorded', () => {
    const h = setup({ aiResult: doc({ payment_method_hint: 'unknown' }) });
    h.photo('');
    expect(h.sent[0].text).toBe('Struk Rp87.500 ini bayarnya pakai apa?');
    expect(h.sent[0].keyboard.flat().map((b) => b.text)).toEqual(['Cash', 'BCA', 'BNI', 'Jago', 'GoPay/ShopeePay']);
    h.tap('p|P0001|4');
    expect(h.tx).toHaveLength(0);
  });
  it('QRIS receipt -> BCA, merges with email row already there', () => {
    const email = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', amount: 87500, txn_date: '2026-12-11', category_id: 'food', source: 'email', verified: true, verified_by: 'email', email_msg_id: 'm1', merchant: 'WARUNG CONTOH', txn_time: '12:00' };
    const h = setup({ rows: [email], aiResult: doc({ payment_method_hint: 'qris' }) });
    h.photo('');
    expect(h.tx).toHaveLength(1);
    expect(h.sent[0].text).toMatch(/^Struk Warung Contoh.*\nSudah ada dari email BCA/);
  });
  it('not a transaction / not Rupiah', () => {
    const h = setup({ aiResult: doc({ doc_kind: 'other' }) });
    h.photo('');
    expect(h.sent[0].text).toMatch(/^Ini bukan struk atau mutasi/);
    const h2 = setup({ aiResult: doc({ currency: 'SGD' }) });
    h2.photo('');
    expect(h2.sent[0].text).toMatch(/bukan Rupiah/);
  });
});

describe('PhotoEntry bank app receipt / transfer proof', () => {
  it('transfer proof to own Jago from BCA -> transfer row', () => {
    const h = setup({ state: { owner_name_patterns: '["BUDI CONTOH"]' }, aiResult: doc({ doc_kind: 'transfer_proof', bank: 'BCA', total: null, transactions: [tline({ amount: 250000, counterparty: 'BUDI CONTOH', description: 'Transfer ke BANK JAGO' })] }) });
    h.photo('');
    expect(h.tx[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Jago', source: 'photo' });
  });
});

describe('Mutasi', () => {
  const kopi = (id, time) => ({ id, status: 'ok', type: 'expense', account: 'BCA', amount: 18000, txn_date: '2026-12-08', txn_time: time, note: 'kopi', source: 'text' });
  const mutasi = (lines, extra) => doc(Object.assign({ doc_kind: 'mutasi', bank: 'BCA', total: null, merchant: '', items_count: 0, items_summary: '', transactions: lines }, extra));
  it('1 match (verified) + 1 new + 1 ambiguous + PEND skipped + 1 unreadable', () => {
    const known = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', amount: 32000, txn_date: '2026-12-07', note: 'mcd', source: 'text', category_id: 'food' };
    const h = setup({ rows: [known, kopi('T0002', '12:05'), kopi('T0003', '16:30')], aiResult: mutasi([
      tline({ day: 7, month: 12, amount: 32000, description: 'QR MCD' }),
      tline({ day: 8, month: 12, amount: 18000, description: 'QR KOPI' }),
      tline({ day: 9, month: 12, amount: 500000, description: 'TARIK TUNAI ATM' }),
      tline({ day: 10, month: 12, amount: 9000, description: 'QR X', pending: true }),
      tline({ day: 10, month: 12, amount: null, readable: false, raw: 'TRSF E-BANK ...' }),
    ]) });
    h.photo('');
    expect(h.tx[0]).toMatchObject({ verified: true, verified_by: 'mutasi', category_id: 'food' });
    expect(h.tx[3]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Cash', amount: 500000, source: 'statement' });
    expect(h.sent[0].text).toBe('Mutasi BCA 7–9 Des: 5 baris.\n1 sudah tercatat (✓ verified), 1 baru, 1 perlu kamu cek, 1 dilewati (masih pending), 1 nggak kebaca.\n⇄ Rp500.000 BCA → Cash · 9 Des');
    expect(h.sent[1].text).toMatch(/^Ada 2 transaksi Rp18\.000 di BCA/);
    expect(h.sent[2].text).toMatch(/^1 baris mutasi nggak kebaca: 'TRSF E-BANK \.\.\.'/);
    expect(h.stateSet.last_verified_BCA).toBe('2026-12-09');
    h.tap('p|P0002|0');
    expect(h.lastEdit().text).toBe('Oke, dilewati.');
  });
  it('bank unclear -> asks which account, then processes', () => {
    const h = setup({ aiResult: mutasi([tline({ day: 8, month: 12, amount: 35000, description: 'KARTU DEBIT CONTOH MART' })], { bank: null }) });
    h.photo('');
    expect(h.sent[0].text).toBe('Ini mutasi rekening mana?');
    expect(h.tx).toHaveLength(0);
    h.tap('p|P0001|1');
    expect(h.tx[0]).toMatchObject({ account: 'BNI', amount: 35000, source: 'statement' });
    expect(h.sent[1].text).toMatch(/^Mutasi BNI 8 Des: 1 baris\./);
  });
  it('SplitRefund: credit from a person -> income-others + question; answer twice -> Rule', () => {
    const line = (day) => tline({ day, month: 12, amount: 50000, direction: 'in', description: 'TRSF E-BANKING CR', counterparty: 'SITI CONTOH' });
    const h = setup({ aiResult: mutasi([line(8)]) });
    h.photo('', 'A');
    expect(h.tx[0]).toMatchObject({ type: 'income', category_id: 'income-others', flag: 'ask_income' });
    expect(h.sent[1].text).toBe('Rp50.000 masuk dari SITI CONTOH. Ini apa?');
    h.tap('p|P0001|0');
    expect(h.tx[0]).toMatchObject({ category_id: 'income-split-refund', flag: '' });
    expect(h.rules).toHaveLength(0);
    h.deps.ai.parseImage = () => mutasi([line(3)]);
    h.photo('', 'B');
    h.tap('p|P0002|0');
    expect(h.rules[0]).toMatchObject({ pattern: 'SITI CONTOH', category_id: 'income-split-refund' });
  });
  it('SEC-1: account numbers in mutasi text are masked', () => {
    const h = setup({ aiResult: mutasi([tline({ day: 8, month: 12, amount: 35000, description: 'TRSF KE 1234567890 TOKO' })]) });
    h.photo('');
    expect(JSON.stringify(h.tx)).not.toContain('1234567890');
    expect(h.tx[0].note).toBe('TRSF KE ••890 TOKO');
  });
});
