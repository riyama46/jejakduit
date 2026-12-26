import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
const { PdfFile } = require('../src/Core/PdfFile.js');
const { BcaStatement } = require('../src/Core/BcaStatement.js');
const { makePdf, bcaPages } = require('./helpers/pdf.js');

const two = [[{ x: 10, y: 700, s: 'Halaman satu (1)' }], [{ x: 10, y: 700, s: 'Halaman dua' }]];

describe('PdfFile', () => {
  it('inflate, SHA-256 and AES agree with Node', () => {
    const text = Buffer.from(Array.from({ length: 3000 }, (_, i) => `baris ${i * 7919 % 1000} `).join(''));
    [{}, { level: 0 }, { strategy: zlib.constants.Z_FIXED }].forEach((o) => expect(Buffer.from(PdfFile.inflate(zlib.deflateSync(text, o))).equals(text)).toBe(true));
    [0, 55, 56, 64, 200].forEach((n) => expect(Buffer.from(PdfFile.sha256(text.subarray(0, n))).toString('hex')).toBe(crypto.createHash('sha256').update(text.subarray(0, n)).digest('hex')));
    const key = text.subarray(0, 32); const iv = text.subarray(40, 56); const c = crypto.createCipheriv('aes-256-cbc', key, iv).setAutoPadding(false);
    expect(Buffer.from(PdfFile.aesCbc(key, iv, c.update(text.subarray(0, 160)))).equals(text.subarray(0, 160))).toBe(true);
  });
  it('reads the text of each page, also from a file locked without a password', () => {
    [makePdf(two), makePdf(two, { encrypt: true })].forEach((bytes, i) => {
      const f = PdfFile.open(bytes);
      expect([f.pages, f.encrypted]).toEqual([2, i === 1]);
      expect([f.text(1), f.text(2)]).toEqual(two);
    });
  });
  it('a real password, or no PDF at all -> null', () => {
    expect(PdfFile.open(makePdf(two, { encrypt: true, password: 'rahasia' }))).toBeNull();
    expect(PdfFile.open(Array.from(Buffer.from('%PDF-1.7')))).toBeNull();
  });
  it('onePage holds that page only', () => {
    const f = PdfFile.open(PdfFile.open(makePdf(two)).onePage(2));
    expect(f.pages).toBe(1);
    expect(f.text(1)).toEqual(two[1]);
  });
});

describe('BcaStatement', () => {
  it('rows, real transaction day, names and totals', () => {
    const r = BcaStatement.parse(bcaPages());
    expect(r.head).toMatchObject({ bank: 'BCA', period_from: '2026-11-01', period_to: '2026-11-30', opening: 1000000.55, closing: 654500.04, total_in: 25000, total_out: 370500.51 });
    expect(r.rows.map((x) => [x.d, x.a, x.dir, x.who, x.desc])).toEqual([
      [1, 300000, 'out', 'BUDI CONTOH PRATAMA', 'BI-FAST DB KE BNI BUDI CONTOH PRATAMA'],
      [1, 2500, 'out', '', 'BIAYA TRANSFER KE BNI'],
      [14, 18000, 'out', 'KOPI (CONTO', 'TRANSAKSI DEBIT KOPI (CONTO'],
      [16, 50001, 'out', 'SHOPEEPAY', 'TRSF E-BANKING DB SHOPEEPAY'],
      [17, 25000, 'in', 'SITI FIKTIF', 'TRSF E-BANKING CR patungan SITI FIKTIF'],
    ]);
  });
  it('one digit off, a missing page or another document -> null', () => {
    const p = bcaPages();
    p[0].find((t) => t.s === '18,000.00').s = '18,100.00';
    expect(BcaStatement.parse(p)).toBeNull();
    expect(BcaStatement.parse(bcaPages().slice(0, 1))).toBeNull();
    expect(BcaStatement.parse(two)).toBeNull();
  });
});
