import { describe, it, expect } from 'vitest';
const { Merchant } = require('../src/Core/Merchant.js');

describe('Merchant.normalize', () => {
  it.each([
    ["MCDONALD'S DT12345", 'MCDONALDS'],
    ["MCDONALD'S DT38901", 'MCDONALDS'],
    ['QR KOPI KENANGAN 49', 'KOPI KENANGAN'],
    ['  tomoro   coffee  ', 'TOMORO COFFEE'],
    ['INDOMARET T123 4567', 'INDOMARET'],
    ['PT. Warung-Contoh, Tbk.', 'PT WARUNG CONTOH TBK'],
    ['7 ELEVEN', '7 ELEVEN'],
    ['12345', '12345'],
    ['', ''],
    [null, ''],
  ])('%s -> %s', (input, out) => expect(Merchant.normalize(input)).toBe(out));
});
