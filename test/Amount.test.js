import { describe, it, expect } from 'vitest';
const { Amount } = require('../src/Core/Amount.js');

describe('Amount.parse', () => {
  const cases = [
    ['18rb', 18000], ['18k', 18000], ['18K', 18000], ['18.000', 18000],
    ['18,5rb', 18500], ['1,2jt', 1200000], ['1.5jt', 1500000], ['2jt', 2000000],
    ['Rp 18.000,00', 18000], ['IDR 32,000.00', 32000], ['Rp75.000', 75000],
    ['IDR 700,000.00', 700000], ['1.250.000', 1250000], ['18000', 18000],
    ['20 ribu', 20000], ['1 juta', 1000000], ['rp 5.000', 5000], ['18 rb', 18000],
    ['IDR 2,500.00', 2500], ['Rp1.250.000', 1250000],
  ];
  it.each(cases)('%s -> %i', (input, expected) => {
    expect(Amount.parse(input).amount).toBe(expected);
  });

  it('flags amounts below 1000 as suspicious (regresi: 59 ditanya)', () => {
    const r = Amount.parse('59');
    expect(r.amount).toBe(59);
    expect(r.suspicious).toBe(true);
  });
  it('does not flag normal amounts', () => {
    expect(Amount.parse('18rb').suspicious).toBe(false);
  });
  it('returns null for non-amounts', () => {
    expect(Amount.parse('kopi')).toBeNull();
    expect(Amount.parse('')).toBeNull();
    expect(Amount.parse(null)).toBeNull();
    expect(Amount.parse('0')).toBeNull();
  });
  it('isAmountToken recognises amount-looking tokens only', () => {
    expect(Amount.isAmountToken('18rb')).toBe(true);
    expect(Amount.isAmountToken('Rp18.000')).toBe(true);
    expect(Amount.isAmountToken('kopi')).toBe(false);
    expect(Amount.isAmountToken('7-eleven')).toBe(false);
  });
});
