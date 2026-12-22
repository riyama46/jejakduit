import { describe, it, expect } from 'vitest';
const { FastPath } = require('../src/Core/FastPath.js');

describe('FastPath.parse', () => {
  it('single item', () => {
    expect(FastPath.parse('kopi 18rb')).toEqual({ items: [{ desc: 'kopi', amount: 18000, suspicious: false, account: null, dateText: '' }], truncated: false });
  });
  it('multi item with comma and per-item account (DESIGN_SPEC /help example)', () => {
    expect(FastPath.parse('parkir 5rb, makan siang 30rb bni').items).toEqual([
      { desc: 'parkir', amount: 5000, suspicious: false, account: null, dateText: '' },
      { desc: 'makan siang', amount: 30000, suspicious: false, account: 'BNI', dateText: '' },
    ]);
  });
  it('splits on dan / sama / newline / semicolon but not decimal comma', () => {
    const r = FastPath.parse('kopi 18,5rb dan roti 10rb\nbensin 50rb cash; parkir 2rb sama tol 15rb');
    expect(r.items.map((i) => [i.desc, i.amount, i.account])).toEqual([
      ['kopi', 18500, null], ['roti', 10000, null], ['bensin', 50000, 'Cash'], ['parkir', 2000, null], ['tol', 15000, null],
    ]);
  });
  it('accepts "18 rb", "Rp 18.000", "pakai cash", "tunai", "jago", "koperasi ssr"', () => {
    expect(FastPath.parse('kopi 18 rb').items[0].amount).toBe(18000);
    expect(FastPath.parse('kopi Rp 18.000').items[0].amount).toBe(18000);
    expect(FastPath.parse('kopi 18rb pakai cash').items[0].account).toBe('Cash');
    expect(FastPath.parse('kopi 18rb tunai').items[0].account).toBe('Cash');
    expect(FastPath.parse('kopi 18rb jago').items[0].account).toBe('Jago');
    expect(FastPath.parse('iuran 100rb koperasi ssr').items[0].account).toBe('Koperasi SSR');
  });
  it('strips date phrase (caller resolves date separately)', () => {
    expect(FastPath.parse('kemarin bensin 50rb cash').items[0]).toMatchObject({ desc: 'bensin', account: 'Cash' });
    expect(FastPath.parse('tadi pagi kopi 18rb').items[0].desc).toBe('kopi');
  });
  it('flags tiny amounts (regresi: 59 ditanya)', () => {
    expect(FastPath.parse('potong rambut 59').items[0]).toMatchObject({ amount: 59, suspicious: true });
  });
  it('returns null when any segment is not simple -> LLM', () => {
    expect(FastPath.parse('tadi makan bakso dua puluh ribu cash')).toBeNull();
    expect(FastPath.parse('kopi 18rb, terus apa ya')).toBeNull();
    expect(FastPath.parse('18rb')).toBeNull();
    expect(FastPath.parse('')).toBeNull();
  });
  it('income / transfer words go to LLM (fast path is expense-only)', () => {
    expect(FastPath.parse('gaji 5jt')).toBeNull();
    expect(FastPath.parse('tarik tunai 500rb')).toBeNull();
    expect(FastPath.parse('transfer ke jago 1jt')).toBeNull();
    expect(FastPath.parse('dapat refund 20rb')).toBeNull();
  });
  it('caps at 15 items and reports truncation', () => {
    const text = Array.from({ length: 17 }, (_, i) => `item${i} ${i + 1}rb`).join(', ');
    const r = FastPath.parse(text);
    expect(r.items).toHaveLength(15);
    expect(r.truncated).toBe(true);
  });
});

describe('FastPath.detectAccount', () => {
  it.each([['bayar pakai bni', 'BNI'], ['cash', 'Cash'], ['lewat BCA', 'BCA'], ['kopi', null]])('%s -> %s', (t, a) => expect(FastPath.detectAccount(t)).toBe(a));
});
