import { describe, it, expect } from 'vitest';
const { Classify } = require('../src/Core/Classify.js');
const categories = require('./fixtures/categories.js');

const OWNER = ['BUDI SANTOSO CONTOH', 'BUDI S.* CONTOH', 'BUDI SXXXXX.*'];
const ctx = (extra = {}) => Object.assign({
  categories, rules: [], locationWords: ['spbu'], ownerPatterns: OWNER, nowIso: '2026-12-11T20:00:00+07:00', msgId: 'm1', subject: 'Internet Transaction Journal',
}, extra);
const email = (extra) => Object.assign({
  ok: true, bank: 'BCA', kind: 'qris', txn_date: '2026-12-11', txn_time: '18:40', amount: 32000, fee: 0, ref_no: 'R1',
  merchant: "MCDONALD'S DT12345", counterparty: '', counterparty_bank: '', company: '', remarks: '', ewallet: false,
}, extra);

describe('Classify owner + bank', () => {
  it('isOwner: full name and masked pattern, case-insensitive', () => {
    expect(Classify.isOwner('Budi Santoso Contoh', OWNER)).toBe(true);
    expect(Classify.isOwner('BUDI SXXXXXX CONTOH', OWNER)).toBe(true);
    expect(Classify.isOwner('SITI CONTOH', OWNER)).toBe(false);
    expect(Classify.isOwner('x', ['('])).toBe(false);
  });
  it('patternsForName matches the full and the bank-masked name', () => {
    const p = Classify.patternsForName('BUDI CONTOH');
    expect(Classify.isOwner('Budi Contoh', p)).toBe(true);
    expect(Classify.isOwner('BUDX CONXXX', p)).toBe(true);
    expect(Classify.isOwner('BUDI CONTAH', p)).toBe(false);
    expect(Classify.patternsForName('')).toEqual([]);
    const q = Classify.patternsForName('BUDI CONTOH PRATAMA');
    expect(Classify.isOwner('R BUDXX CONXXX P', q)).toBe(true);
    expect(Classify.isOwner('BUDXX CONXXX PRAXXXX', q)).toBe(true);
    expect(Classify.mentionsOwner('SHOPEEPAY - R BUDXX CONXXX P', q)).toBe(true);
    expect(Classify.isOwner('R BUDXX SANXXX P', q)).toBe(false);
  });
  it('withdrawal email -> transfer to Cash', () => {
    const r = Classify.fromEmail({ kind: 'atm', bank: 'BCA', amount: 300000, fee: 0, txn_date: '2026-12-13', txn_time: '21:28', ref_no: 'R', merchant: '' }, { nowIso: 'x', msgId: 'm', categories: [], rules: [] });
    expect(r.ask).toBe(null);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Cash', amount: 300000, note: 'Tarik tunai' });
  });
  it('ownerPatterns tolerates bad JSON', () => {
    expect(Classify.ownerPatterns('nope')).toEqual([]);
    expect(Classify.ownerPatterns('["A"]')).toEqual(['A']);
  });
  it('bankAccount / selfTarget', () => {
    expect(Classify.bankAccount('BANK NEGARA INDONESIA')).toBe('BNI');
    expect(Classify.bankAccount('BANK JAGO')).toBe('Jago');
    expect(Classify.selfTarget('BCA', 'BCA')).toBe('');
    expect(Classify.selfTarget('BNI', 'BCA')).toBe('BNI');
    expect(Classify.selfTarget('BANK MANDIRI', 'BCA')).toBe('');
  });
});

describe('Classify.fromEmail', () => {
  it('QRIS -> expense, verified by email, category via alias', () => {
    const r = Classify.fromEmail(email(), ctx());
    expect(r.ask).toBeNull();
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      type: 'expense', account: 'BCA', amount: 32000, category_id: 'others', source: 'email', verified: true, verified_by: 'email',
      ref_no: 'R1', email_msg_id: 'm1', batch_id: 'Em1', txn_time: '18:40', raw_input: 'email:Internet Transaction Journal',
    });
  });
  it('QRIS merchant learned by Rule', () => {
    const r = Classify.fromEmail(email(), ctx({ rules: [{ pattern: 'MCDONALDS', match: 'exact', category_id: 'food' }] }));
    expect(r.rows[0].category_id).toBe('food');
  });
  it('VA to GoPay -> e-wallet-top-up', () => {
    const r = Classify.fromEmail(email({ kind: 'va', company: 'GOPAY CUSTOMER', merchant: 'GOPAY CUSTOMER', ewallet: true, amount: 50000 }), ctx());
    expect(r.rows[0]).toMatchObject({ category_id: 'e-wallet-top-up', note: 'Top up GoPay' });
  });
  it('regresi: transfer to own BNI = transfer, not expense; fee as bank-fee row', () => {
    const r = Classify.fromEmail(email({ kind: 'transfer', counterparty: 'BUDI SANTOSO CONTOH', counterparty_bank: 'BNI', amount: 250000, fee: 2500 }), ctx());
    expect(r.ask).toBeNull();
    expect(r.rows[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'BNI', category_id: '' });
    expect(r.rows[1]).toMatchObject({ type: 'expense', amount: 2500, category_id: 'bank-fee', ref_no: 'R1-FEE' });
  });
  it('transfer to own account at unknown bank -> ask, fee still written', () => {
    const r = Classify.fromEmail(email({ kind: 'transfer', counterparty: 'BUDI SANTOSO CONTOH', counterparty_bank: 'BANK MANDIRI', amount: 250000, fee: 2500 }), ctx());
    expect(r.ask.kind).toBe('self_transfer_target');
    expect(r.ask.row.type).toBe('transfer');
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].category_id).toBe('bank-fee');
  });
  it('transfer to someone else -> expense with note', () => {
    const r = Classify.fromEmail(email({ kind: 'transfer', counterparty: 'PERUMAHAN CONTOH', counterparty_bank: 'BANK MANDIRI', remarks: 'IPL', amount: 700000 }), ctx());
    expect(r.rows[0]).toMatchObject({ type: 'expense', note: 'Transfer ke PERUMAHAN CONTOH · IPL' });
  });
});

describe('Classify.fromMutasiLine', () => {
  const mctx = (extra) => ctx(Object.assign({ account: 'BCA', batchId: 'Sabc' }, extra));
  const line = (extra) => Object.assign({ direction: 'out', amount: 35000, txn_date: '2026-12-08', description: 'KARTU DEBIT CONTOH MART', counterparty: '' }, extra);
  it('debit -> expense, source statement', () => {
    expect(Classify.fromMutasiLine(line(), mctx())).toMatchObject({ ask: null, row: { type: 'expense', account: 'BCA', source: 'statement', category_id: 'others' } });
  });
  it('ATM -> transfer to Cash', () => {
    expect(Classify.fromMutasiLine(line({ description: 'TARIK TUNAI ATM' }), mctx()).row).toMatchObject({ type: 'transfer', to_account: 'Cash' });
  });
  it('to own account at BNI -> transfer', () => {
    expect(Classify.fromMutasiLine(line({ description: 'TRSF E-BANKING BNI', counterparty: 'BUDI SANTOSO CONTOH' }), mctx()).row).toMatchObject({ type: 'transfer', to_account: 'BNI' });
  });
  it('credit from e-wallet in Pal name -> income-ewallet-withdraw', () => {
    const r = Classify.fromMutasiLine(line({ direction: 'in', description: 'SHOPEEPAY - BUDI SANTOSO CONTOH' }), mctx());
    expect(r.row).toMatchObject({ type: 'income', category_id: 'income-ewallet-withdraw' });
  });
  it('salary -> income-salary', () => {
    expect(Classify.fromMutasiLine(line({ direction: 'in', description: 'GAJI DES PT CONTOH' }), mctx()).row.category_id).toBe('income-salary');
  });
  it('credit from another person -> income-others + ask_income', () => {
    const r = Classify.fromMutasiLine(line({ direction: 'in', description: 'TRSF E-BANKING', counterparty: 'SITI CONTOH' }), mctx());
    expect(r).toMatchObject({ ask: 'income_type', row: { type: 'income', category_id: 'income-others', flag: 'ask_income' } });
  });
  it('credit from own account at unknown bank -> ask source', () => {
    const r = Classify.fromMutasiLine(line({ direction: 'in', description: 'TRSF', counterparty: 'BUDI SANTOSO CONTOH' }), mctx());
    expect(r.ask).toBe('self_transfer_source');
    expect(r.row).toMatchObject({ type: 'transfer', to_account: 'BCA', account: '' });
  });
});
