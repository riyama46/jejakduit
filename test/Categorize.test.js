import { describe, it, expect } from 'vitest';
const { Categorize } = require('../src/Core/Categorize.js');
const categories = require('./fixtures/categories.js');

const ctx = (extra = {}) => Object.assign({
  categories,
  rules: [],
  locationWords: ['spbu', 'pom', 'mall', 'plaza', 'stasiun', 'rest area'],
}, extra);

describe('Categorize.categorize', () => {
  it('alias match: kopi -> food', () => {
    const r = Categorize.categorize({ text: 'kopi', type: 'expense' }, ctx());
    expect(r).toMatchObject({ category_id: 'food', source: 'alias', flag: '' });
  });
  it('regresi: kopi di SPBU = Food (location word loses)', () => {
    expect(Categorize.categorize({ text: 'kopi di spbu', type: 'expense' }, ctx()).category_id).toBe('food');
    expect(Categorize.categorize({ text: 'tomoro spbu rest area', type: 'expense' }, ctx()).category_id).toBe('food');
  });
  it('location word still wins when it is the only match', () => {
    expect(Categorize.categorize({ text: 'spbu', type: 'expense' }, ctx()).category_id).toBe('transport-ojol-bensin');
  });
  it('longest alias wins (multi-word phrase)', () => {
    expect(Categorize.categorize({ text: 'potong rambut', type: 'expense' }, ctx()).category_id).toBe('barber-selfcare');
    expect(Categorize.categorize({ text: 'top up gopay', type: 'expense' }, ctx()).category_id).toBe('e-wallet-top-up');
  });
  it('token match only (no substring hits)', () => {
    expect(Categorize.categorize({ text: 'danau', type: 'expense' }, ctx()).category_id).toBe('others');
  });
  it('nature comes from default_nature', () => {
    expect(Categorize.categorize({ text: 'parkir', type: 'expense' }, ctx()).nature).toBe('need');
  });
  it('rule exact beats alias', () => {
    const rules = [{ pattern: 'KOPI', match: 'exact', category_id: 'others', nature: 'want' }];
    const r = Categorize.categorize({ text: 'kopi', type: 'expense' }, ctx({ rules }));
    expect(r).toMatchObject({ category_id: 'others', nature: 'want', source: 'rule' });
  });
  it('rule matches normalized merchant', () => {
    const rules = [{ pattern: 'MCDONALDS', match: 'exact', category_id: 'food', nature: '' }];
    expect(Categorize.categorize({ merchant: "MCDONALD'S DT12345", type: 'expense' }, ctx({ rules })).source).toBe('rule');
  });
  it('rule contains: longest pattern wins', () => {
    const rules = [
      { pattern: 'SHOPEE', match: 'contains', category_id: 'others', nature: '' },
      { pattern: 'SHOPEEPAY', match: 'contains', category_id: 'e-wallet-top-up', nature: '' },
    ];
    expect(Categorize.categorize({ merchant: 'TOPUP SHOPEEPAY 0812', type: 'expense' }, ctx({ rules })).category_id).toBe('e-wallet-top-up');
  });
  it('rule type_override is returned', () => {
    const rules = [{ pattern: 'KOPERASI SSR', match: 'exact', category_id: '', nature: '', type_override: 'transfer' }];
    expect(Categorize.categorize({ merchant: 'Koperasi SSR', type: 'expense' }, ctx({ rules })).type_override).toBe('transfer');
  });
  it('llm suggestion used when no rule/alias', () => {
    const r = Categorize.categorize({ text: 'warung xyz', type: 'expense', llmCategoryId: 'food' }, ctx());
    expect(r).toMatchObject({ category_id: 'food', source: 'llm' });
  });
  it('llm suggestion ignored when inactive/unknown/wrong type', () => {
    expect(Categorize.categorize({ text: 'x', type: 'expense', llmCategoryId: 'income-cash' }, ctx()).category_id).toBe('others');
    expect(Categorize.categorize({ text: 'x', type: 'expense', llmCategoryId: 'nope' }, ctx()).category_id).toBe('others');
    expect(Categorize.categorize({ text: 'x', type: 'expense', llmCategoryId: 'income-salary' }, ctx()).category_id).toBe('others');
  });
  it('fallback others + flag', () => {
    expect(Categorize.categorize({ text: 'barang aneh', type: 'expense' }, ctx())).toMatchObject({ category_id: 'others', flag: 'others_uncat', source: 'fallback' });
  });
  it('income uses income categories and income-others fallback', () => {
    expect(Categorize.categorize({ text: 'gaji desember', type: 'income' }, ctx()).category_id).toBe('income-salary');
    expect(Categorize.categorize({ text: 'kopi', type: 'income' }, ctx()).category_id).toBe('income-others');
  });
  it('inactive categories never auto-picked', () => {
    expect(Categorize.categorize({ text: 'cash', type: 'income' }, ctx()).category_id).toBe('income-others');
  });
  it('transfer -> no category', () => {
    expect(Categorize.categorize({ text: 'tarik tunai', type: 'transfer' }, ctx())).toMatchObject({ category_id: '', source: 'transfer' });
  });
});
