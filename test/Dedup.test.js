import { describe, it, expect } from 'vitest';
const { Dedup } = require('../src/Core/Dedup.js');

const row = (o) => Object.assign({ id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', to_account: '', amount: 18000, txn_date: '2026-12-11', ref_no: '' }, o);

describe('Dedup.findMatches', () => {
  it('no rows -> new', () => {
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, [])).toEqual({ kind: 'new', matches: [] });
  });
  it('cash is never auto-deduped', () => {
    const rows = [row({ account: 'Cash' })];
    expect(Dedup.findMatches({ account: 'Cash', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows).kind).toBe('new');
  });
  it('same ref_no -> certain merge, even if amount/date differ', () => {
    const rows = [row({ id: 'T0009', ref_no: 'REF1', amount: 1 })];
    const r = Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', ref_no: 'REF1', type: 'expense' }, rows);
    expect(r.kind).toBe('merge');
    expect(r.matches[0].id).toBe('T0009');
  });
  it('one match on account+amount+date -> merge (email then manual text)', () => {
    const rows = [row({ id: 'T0005', ref_no: 'REF1' })];
    const r = Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows);
    expect(r).toMatchObject({ kind: 'merge' });
  });
  it('void rows ignored', () => {
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, [row({ status: 'void' })]).kind).toBe('new');
  });
  it('different ref_no on both sides -> not the same transaction', () => {
    const r = Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', ref_no: 'B', type: 'expense' }, [row({ ref_no: 'A' })]);
    expect(r.kind).toBe('new');
  });
  it('two matches -> ambiguous', () => {
    const rows = [row({ id: 'T1' }), row({ id: 'T2' })];
    const r = Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows);
    expect(r.kind).toBe('ambiguous');
    expect(r.matches.map((m) => m.id)).toEqual(['T1', 'T2']);
  });
  it('date tolerance ±1 day only for statement source', () => {
    const rows = [row({ txn_date: '2026-12-10' })];
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows).kind).toBe('new');
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense', source: 'statement' }, rows).kind).toBe('merge');
  });
  it('transfer credit side merges into the transfer row (to_account)', () => {
    const rows = [row({ id: 'T7', type: 'transfer', account: 'BCA', to_account: 'Jago', amount: 250000 })];
    const r = Dedup.findMatches({ account: 'Jago', amount: 250000, txn_date: '2026-12-11', type: 'income', direction: 'in', source: 'statement' }, rows);
    expect(r).toMatchObject({ kind: 'merge' });
  });
  it('single candidate in the opposite direction -> ambiguous', () => {
    const rows = [row({ type: 'income' })];
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows).kind).toBe('ambiguous');
  });
  it('handles Date objects and string amounts from Sheets', () => {
    const rows = [row({ amount: '18000', txn_date: new Date('2026-12-11T00:00:00+07:00') })];
    expect(Dedup.findMatches({ account: 'BCA', amount: 18000, txn_date: '2026-12-11', type: 'expense' }, rows).kind).toBe('merge');
  });
});

describe('Dedup.mergePatch', () => {
  it('fills only empty fields and marks verified; Pal’s category/note win', () => {
    const existing = row({ merchant: '', txn_time: '', note: 'kopi pagi', category_id: 'food', ref_no: '' });
    const cand = { merchant: "MCDONALD'S", txn_time: '12:15', ref_no: 'R1', email_msg_id: 'm1', note: 'x', category_id: 'others' };
    const p = Dedup.mergePatch(existing, cand, 'email', '2026-12-11T20:00:00+07:00');
    expect(p).toEqual({ merchant: "MCDONALD'S", txn_time: '12:15', ref_no: 'R1', email_msg_id: 'm1', verified: true, verified_by: 'email', verified_at: '2026-12-11T20:00:00+07:00' });
  });
  it('a text entry merging into an email row does not mark it verified again', () => {
    const existing = row({ verified: true, verified_by: 'email', merchant: 'X' });
    expect(Dedup.mergePatch(existing, { merchant: 'Y' }, 'text', 'now')).toEqual({});
  });
});

describe('Dedup.mergePatch (text)', () => {
  it('text merging into an unverified row only fills blanks', () => {
    expect(Dedup.mergePatch(row({ merchant: '' }), { merchant: 'Kopi' }, 'text', 'now')).toEqual({ merchant: 'Kopi' });
  });
});

describe('Dedup.samePhoto', () => {
  it('detects same file_unique_id via batch_id', () => {
    expect(Dedup.samePhoto('AQAD1', [row({ batch_id: 'SAQAD1' })])).toBe(true);
    expect(Dedup.samePhoto('AQAD2', [row({ batch_id: 'SAQAD1' })])).toBe(false);
  });
});
