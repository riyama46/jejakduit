import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const { EmailParse } = require('../src/Core/EmailParse.js');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures/email', f), 'utf8');
const bca = (f) => EmailParse.parse({ from: 'BCA <bca@bca.co.id>', subject: 'Internet Transaction Journal', body: fx(f) });
const bni = (f) => EmailParse.parse({ from: 'wondr@bni.co.id', subject: 'Transfer berhasil!', body: fx(f) });

describe('EmailParse BCA', () => {
  it('QRIS payment', () => {
    expect(bca('bca_qris.html')).toEqual({
      ok: true, bank: 'BCA', kind: 'qris', txn_date: '2026-12-11', txn_time: '18:40', amount: 32000, fee: 0,
      ref_no: 'REFQRIS0001', merchant: "MCDONALD'S DT12345", counterparty: '', counterparty_bank: '', company: '', remarks: '', ewallet: false,
    });
  });
  it('QRIS from Gmail plain-text body', () => {
    expect(bca('bca_qris_plain.txt')).toMatchObject({ ok: true, kind: 'qris', amount: 14500, merchant: 'KOPI CONTOH 49', ref_no: 'REFQRIS0002' });
  });
  it('Virtual Account to e-wallet -> ewallet=true', () => {
    expect(bca('bca_va_gopay.html')).toMatchObject({ ok: true, kind: 'va', amount: 50000, company: 'GOPAY CUSTOMER', ewallet: true, merchant: 'GOPAY CUSTOMER', ref_no: 'REFVA0001' });
  });
  it('Virtual Account marketplace uses Total Payment', () => {
    expect(bca('bca_va_marketplace.html')).toMatchObject({ ok: true, kind: 'va', amount: 126000, ewallet: false, merchant: 'TOKOPEDIA' });
  });
  it('Transfer to another bank (real field names), fee split out', () => {
    expect(bca('bca_transfer.html')).toMatchObject({
      ok: true, kind: 'transfer', amount: 700000, fee: 2500, counterparty: 'PERUMAHAN CONTOH',
      counterparty_bank: 'BANK MANDIRI', merchant: 'PERUMAHAN CONTOH', remarks: 'IPL Contoh', ref_no: 'REFTRF0001', txn_date: '2026-12-03', txn_time: '12:10',
    });
  });
  it('e-Wallet top up from myBCA', () => {
    const r = bca('bca_ewallet.html');
    expect(r).toMatchObject({ ok: true, kind: 'va', ewallet: true, company: 'SHOPEEPAY', amount: 100000, fee: 0, ref_no: 'REFEW0001' });
    expect(JSON.stringify(r)).not.toMatch(/0800|62800/);
  });
  it('cardless cash withdrawal', () => {
    expect(bca('bca_withdraw.html')).toMatchObject({ ok: true, kind: 'atm', amount: 300000, txn_date: '2026-12-13', txn_time: '21:28', ref_no: 'REFWD0001' });
  });
  it('greetingName reads the account holder', () => {
    expect(EmailParse.greetingName(fx('bca_withdraw.html'))).toBe('BUDI CONTOH');
    expect(EmailParse.greetingName('<p>Hai, BUDI CONTOH</p><p>Terima kasih</p>')).toBe('BUDI CONTOH');
    expect(EmailParse.greetingName('<p>Hello there,</p>')).toBe('');
  });
  it('never returns account/card numbers', () => {
    const all = JSON.stringify(['bca_qris.html', 'bca_va_gopay.html', 'bca_transfer.html'].map(bca));
    ['9360000000000000001', '1234xxxx', '1234****', '1110000000001', '7000000000000001'].forEach((n) => expect(all).not.toContain(n));
  });
  it('status not Successful -> skip', () => {
    expect(bca('bca_failed.html')).toEqual({ ok: false, bank: 'BCA', reason: 'not_successful' });
  });
  it('unknown format -> unparsed, never guesses', () => {
    expect(bca('bca_unknown.html')).toEqual({ ok: false, bank: 'BCA', reason: 'unknown_format' });
  });
});

describe('EmailParse BNI wondr', () => {
  it('Transfer berhasil', () => {
    expect(bni('bni_transfer.html')).toEqual({
      ok: true, bank: 'BNI', kind: 'transfer', txn_date: '2026-12-03', txn_time: '09:30', amount: 75000, fee: 0,
      ref_no: '20261203093012000001', merchant: 'SITI CONTOH', counterparty: 'SITI CONTOH', counterparty_bank: 'BNI', company: '', remarks: '', ewallet: false,
    });
  });
  it('admin fee > 0 and other bank', () => {
    expect(bni('bni_transfer_fee.html')).toMatchObject({ fee: 2500, counterparty_bank: 'BANK JAGO', counterparty: 'BUDI CONTOH' });
  });
  it('no account numbers', () => {
    expect(JSON.stringify(bni('bni_transfer.html'))).not.toContain('1234567890');
  });
});

describe('EmailParse misc', () => {
  it('unknown sender', () => {
    expect(EmailParse.parse({ from: 'x@y.com', body: 'hi' })).toEqual({ ok: false, bank: '', reason: 'unknown_sender' });
  });
  it('htmlToLines decodes entities and drops styles', () => {
    const lines = EmailParse.htmlToLines('<style>a{b:c}</style><table><tr><td>A &amp; B</td><td>:</td><td>x&nbsp;y</td></tr></table>');
    expect(lines).toEqual([['A & B', ':', 'x y']]);
  });
});
