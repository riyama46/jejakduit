import { describe, it, expect } from 'vitest';
const { Report } = require('../src/Core/Report.js');

const r = (o) => Object.assign({ status: 'ok', type: 'expense', amount: 0, category_id: 'food', txn_date: '2026-12-05' }, o);

describe('Report.monthArg', () => {
  it('defaults to the current month', () => expect(Report.monthArg('', '2026-12-12')).toBe('2026-12'));
  it('accepts YYYY-MM', () => expect(Report.monthArg('2026-11', '2026-12-12')).toBe('2026-11'));
  it('accepts YYYY-M', () => expect(Report.monthArg('2026-3', '2026-12-12')).toBe('2026-03'));
  it.each([['nov', '2026-11'], ['November 2025', '2025-11'], ['bulan lalu', '2026-11'], ['lalu', '2026-11'], ['bulan ini', '2026-12']])('%s -> %s', (a, e) => {
    expect(Report.monthArg(a, '2026-12-12')).toBe(e);
  });
  it('a month name later than today means last year; last month crosses the year', () => {
    expect(Report.monthArg('des', '2027-01-03')).toBe('2026-12');
    expect(Report.monthArg('bulan lalu', '2027-01-03')).toBe('2026-12');
  });
  it('rejects junk and bad months', () => {
    expect(Report.monthArg('kemarin', '2026-12-12')).toBeNull();
    expect(Report.monthArg('2026-13', '2026-12-12')).toBeNull();
  });
});

describe('Report.summarize', () => {
  it('totals income and expense of ok rows in the month, transfers and void excluded', () => {
    const rows = [
      r({ amount: 18000 }), r({ amount: 2000, category_id: 'food' }),
      r({ amount: 50000, category_id: 'transport-ojol-bensin' }),
      r({ type: 'income', amount: 5000000, category_id: 'income-salary' }),
      r({ type: 'transfer', amount: 250000, category_id: '' }),
      r({ amount: 99000, status: 'void' }),
      r({ amount: 7000, txn_date: '2026-11-30' }),
    ];
    const s = Report.summarize(rows, '2026-12');
    expect(s.expense).toBe(70000);
    expect(s.income).toBe(5000000);
    expect(s.byCategory).toEqual([{ category_id: 'transport-ojol-bensin', amount: 50000 }, { category_id: 'food', amount: 20000 }]);
    expect(s.rest).toEqual({ count: 0, amount: 0 });
    expect(s.count).toBe(4);
  });
  it('keeps top 8 categories and folds the rest', () => {
    const rows = [];
    for (let i = 1; i <= 10; i++) rows.push(r({ category_id: 'c' + i, amount: i * 1000 }));
    const s = Report.summarize(rows, '2026-12');
    expect(s.byCategory).toHaveLength(8);
    expect(s.byCategory[0]).toEqual({ category_id: 'c10', amount: 10000 });
    expect(s.rest).toEqual({ count: 2, amount: 3000 });
  });
  it('handles Date-like txn_date strings with time and string amounts', () => {
    const s = Report.summarize([r({ amount: '15000', txn_date: '2026-12-01T00:00:00+07:00' })], '2026-12');
    expect(s.expense).toBe(15000);
  });
});

describe('Report.balances', () => {
  it('splits liquid and non-liquid with totals', () => {
    const b = Report.balances([
      { account: 'Cash', balance: 246400, liquid: 'TRUE' },
      { account: 'BCA', balance: '1024458', liquid: true },
      { account: 'Investment', balance: 55191777, liquid: 'FALSE' },
      { account: '', balance: 5, liquid: true },
    ]);
    expect(b.liquid.map((a) => a.account)).toEqual(['Cash', 'BCA']);
    expect(b.liquidTotal).toBe(1270858);
    expect(b.nonLiquid).toEqual([{ account: 'Investment', balance: 55191777 }]);
    expect(b.nonLiquidTotal).toBe(55191777);
  });
});

describe('Report.cashDiff', () => {
  it('zero diff', () => expect(Report.cashDiff(150000, 150000)).toEqual({ diff: 0, type: null, amount: 0, big: false }));
  it('wallet has less than recorded -> expense', () => expect(Report.cashDiff(200000, 150000)).toEqual({ diff: 50000, type: 'expense', amount: 50000, big: false }));
  it('wallet has more -> income', () => expect(Report.cashDiff(100000, 150000)).toEqual({ diff: -50000, type: 'income', amount: 50000, big: false }));
  it('over Rp200.000 is big', () => {
    expect(Report.cashDiff(550000, 200000).big).toBe(true);
    expect(Report.cashDiff(400000, 200000).big).toBe(false);
  });
});
