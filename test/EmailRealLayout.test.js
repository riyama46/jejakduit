import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const { EmailParse } = require('../src/Core/EmailParse.js');
const { Classify } = require('../src/Core/Classify.js');
const parse = (f) => EmailParse.parse({ from: 'BCA <bca@bca.co.id>', body: fs.readFileSync(path.join(__dirname, 'fixtures/email', f), 'utf8') });

describe('BCA mail as it really arrives: every table cell on its own line', () => {
  it('transfer to a BCA account', () => {
    expect(parse('bca_multiline_transfer.html')).toMatchObject({ ok: true, kind: 'transfer', amount: 20000, txn_date: '2026-12-21', txn_time: '19:47', counterparty: 'SITI CONTOH', remarks: 'grab', ref_no: 'REFML0001' });
  });
  it('transfer to Pal\'s own Jago account, whose name lost a space, is a transfer and not spending', () => {
    const p = parse('bca_multiline_jago.html');
    expect(p).toMatchObject({ ok: true, amount: 250000, fee: 2500, counterparty_bank: 'BANK JAGO', ref_no: 'REFML0002' });
    const c = Classify.fromEmail(p, { categories: [], rules: [], locationWords: [], ownerPatterns: Classify.patternsForName('BUDI CONTOH PRATAMA'), nowIso: '', msgId: 'm' });
    expect(c.rows[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Jago', amount: 250000 });
  });
});
