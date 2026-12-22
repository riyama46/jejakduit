import { describe, it, expect } from 'vitest';
const { Recurring } = require('../src/Core/Recurring.js');
const { Dedup } = require('../src/Core/Dedup.js');

const bill = (o) => Object.assign({ id: 'R001', name: 'KPR Contoh', type: 'expense', amount: 5000000, account: 'BCA', to_account: '', category_id: 'kpr', nature: 'need', cycle: 'monthly', interval: 1, day: 5, start_date: '2026-12-05', end_date: '', mode: 'auto', last_run: '2026-12-05', active: true }, o);
const row = (o) => Object.assign({ id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', to_account: '', amount: 5000000, txn_date: '2027-01-05', category_id: 'kpr', source: 'statement', recurring_id: '', ref_no: '' }, o);
const dates = (o, today) => Recurring.due(bill(o), today).map((x) => x.date);

describe('Recurring.due', () => {
  it('monthly: only after last_run, on the day itself', () => {
    expect(dates({}, '2027-01-04')).toEqual([]);
    expect(dates({}, '2027-01-05')).toEqual(['2027-01-05']);
    expect(dates({ last_run: '2027-01-05' }, '2027-01-31')).toEqual([]);
  });
  it('day 31 falls on the last day of short months', () => {
    expect(dates({ day: 31, start_date: '2027-01-01', last_run: '2027-01-31' }, '2027-02-28')).toEqual(['2027-02-28']);
    expect(dates({ day: 31, start_date: '2027-01-01', last_run: '2027-02-28' }, '2027-04-30')).toEqual(['2027-03-31', '2027-04-30']);
  });
  it('interval counts from start_date; weekly and yearly follow start_date', () => {
    expect(dates({ interval: 3 }, '2027-03-05')).toEqual(['2027-03-05']);
    expect(dates({ interval: 3 }, '2027-02-20')).toEqual([]);
    expect(dates({ cycle: 'weekly', start_date: '2026-12-07', last_run: '2026-12-14' }, '2026-12-22')).toEqual(['2026-12-21']);
    expect(dates({ cycle: 'yearly', day: '', start_date: '2025-03-10', last_run: '2026-03-10' }, '2027-03-12')).toEqual(['2027-03-10']);
  });
  it('end_date, inactive, future start', () => {
    expect(dates({ end_date: '2026-12-31' }, '2027-01-05')).toEqual([]);
    expect(dates({ active: 'FALSE' }, '2027-01-05')).toEqual([]);
    expect(dates({ start_date: '2027-06-05', last_run: '' }, '2027-01-05')).toEqual([]);
  });
  it('late ones are marked, at most the 3 latest', () => {
    const r = Recurring.due(bill(), '2027-05-06');
    expect(r).toEqual([{ date: '2027-03-05', late: true }, { date: '2027-04-05', late: true }, { date: '2027-05-05', late: false }]);
  });
  it('a new bill (no last_run) never digs up old months', () => {
    expect(dates({ last_run: '', start_date: '2024-01-05' }, '2027-01-08')).toEqual(['2027-01-05']);
    expect(dates({ last_run: '', start_date: '2024-01-05' }, '2027-01-20')).toEqual([]);
  });
  it('next: next date after today or the one still due', () => {
    expect(Recurring.next(bill(), '2026-12-22')).toBe('2027-01-05');
    expect(Recurring.next(bill(), '2027-01-05')).toBe('2027-01-05');
    expect(Recurring.next(bill({ last_run: '2027-01-05' }), '2027-01-05')).toBe('2027-02-05');
    expect(Recurring.next(bill({ end_date: '2026-12-31' }), '2026-12-22')).toBe('');
  });
});

describe('Recurring.problem', () => {
  const acc = ['BCA', 'Jago'];
  it('names the broken column', () => {
    expect(Recurring.problem(bill(), acc)).toBe('');
    expect(Recurring.problem(bill({ amount: '' }), acc)).toBe('amount');
    expect(Recurring.problem(bill({ account: 'XYZ' }), acc)).toBe('account');
    expect(Recurring.problem(bill({ type: 'transfer', to_account: '' }), acc)).toBe('to_account');
    expect(Recurring.problem(bill({ cycle: 'bulanan' }), acc)).toBe('cycle');
    expect(Recurring.problem(bill({ day: 40 }), acc)).toBe('day');
    expect(Recurring.problem(bill({ start_date: '' }), acc)).toBe('start_date');
    expect(Recurring.problem(bill({ type: 'foo' }), acc)).toBe('type');
  });
});

describe('Recurring.decide', () => {
  const d = (rows, o) => Recurring.decide(bill(o), '2027-01-05', rows);
  it('nothing there -> new', () => expect(d([row({ amount: 18000, category_id: 'food' })])).toEqual({ kind: 'new' }));
  it('already written for this due date, even when undone -> done', () => {
    expect(d([row({ source: 'recurring', recurring_id: 'R001' })]).kind).toBe('done');
    expect(d([row({ source: 'recurring', recurring_id: 'R001', status: 'void' })]).kind).toBe('done');
    expect(d([row({ source: 'recurring', recurring_id: 'R001', txn_date: '2026-12-05' })]).kind).toBe('new');
  });
  it('same payment already there -> link', () => {
    expect(d([row({ txn_date: '2027-01-04' })])).toMatchObject({ kind: 'link', row: { id: 'T0001' } });
    expect(d([row({ txn_date: '2026-12-29' })]).kind).toBe('new');
    expect(d([row({ status: 'void' })]).kind).toBe('new');
    expect(d([row({ account: 'BNI' })]).kind).toBe('new');
    expect(d([row({ type: 'income' })]).kind).toBe('new');
  });
  it('looks alike -> ask', () => {
    expect(d([row({ category_id: 'others' })]).kind).toBe('ask');
    expect(d([row({ amount: 5400000 })]).kind).toBe('ask');
    expect(d([row({ amount: 5400000, category_id: 'others' })]).kind).toBe('ask');
    expect(d([row({ amount: 7000000 })]).kind).toBe('new');
    expect(d([row({ amount: 5400000, category_id: 'food' })]).kind).toBe('new');
  });
  it('a row that belongs to another bill is never taken', () => {
    expect(d([row({ recurring_id: 'R002' })]).kind).toBe('new');
  });
});

describe('Dedup against an unverified recurring row', () => {
  const rec = (o) => row(Object.assign({ source: 'recurring', recurring_id: 'R001' }, o));
  const cand = (o) => Object.assign({ type: 'expense', account: 'BCA', amount: 5000000, txn_date: '2027-01-08', category_id: 'kpr', source: 'statement' }, o);
  it('bank line a few days off merges and takes the bank date', () => {
    const r = Dedup.findMatches(cand(), [rec()]);
    expect(r.kind).toBe('merge');
    expect(Dedup.mergePatch(r.matches[0], cand(), 'statement', 'now')).toEqual({ verified: true, verified_by: 'mutasi', verified_at: 'now', txn_date: '2027-01-08' });
  });
  it('out of reach, verified, or an ordinary row -> new', () => {
    expect(Dedup.findMatches(cand({ txn_date: '2027-01-11' }), [rec()]).kind).toBe('new');
    expect(Dedup.findMatches(cand(), [rec({ verified: true })]).kind).toBe('new');
    expect(Dedup.findMatches(cand(), [row()]).kind).toBe('new');
  });
  it('other amount or unsure category -> asks about the bill', () => {
    expect(Dedup.findMatches(cand({ amount: 5400000 }), [rec()])).toMatchObject({ kind: 'ambiguous', bill: true });
    expect(Dedup.findMatches(cand({ category_id: 'food' }), [rec()])).toMatchObject({ kind: 'ambiguous', bill: true });
    expect(Dedup.findMatches(cand({ category_id: 'others' }), [rec()])).toMatchObject({ kind: 'merge' });
    expect(Dedup.findMatches(cand({ amount: 400000 }), [rec()]).kind).toBe('new');
  });
  it('merging typed text leaves the date alone', () => {
    expect(Dedup.mergePatch(rec(), cand({ source: 'text' }), 'text', 'now')).toEqual({});
  });
});
