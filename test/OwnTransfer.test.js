import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const { Dedup } = require('../src/Core/Dedup.js');
const { EmailParse } = require('../src/Core/EmailParse.js');
const { EmailIngest } = require('../src/Flows/EmailIngest.js');
const { Mutasi } = require('../src/Flows/Mutasi.js');
const { SelfTransfer } = require('../src/Flows/SelfTransfer.js');
const { TextEntry } = require('../src/Flows/TextEntry.js');
const { makeDeps } = require('./helpers/fakes.js');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures/email', f), 'utf8');
const at = Date.parse('2026-12-11T18:05:00Z'); // 12 Dec 01:05 WIB
const jago = (id, f) => ({ id, from: 'Jago <noreply@jago.com>', subject: 'x', body: fx(f), at });
const OWNER = { owner_name_patterns: '["BUDI CONTOH PRATAMA"]' };
const cb = { chat_id: 42, message_id: 101, callback_id: 'c' };

function setup(mails, opts) {
  const h = makeDeps(Object.assign({ state: OWNER, now: '2026-12-12T03:00:00Z' }, opts));
  h.deps.gmail = { fetch: () => mails, mark: () => {} };
  return h;
}
const tr = (o) => Object.assign({ id: 'T0001', status: 'ok', type: 'transfer', account: 'BCA', to_account: 'Jago', amount: 50000, txn_date: '2026-12-11', source: 'email', email_msg_id: 'm1', ref_no: 'BCA1', verified: true, verified_by: 'email', note: 'Transfer ke rekening sendiri' }, o);
const line = (o) => Object.assign({ day: 11, month: 12, year: 2026, time: '', amount: 50000, direction: 'in', description: 'Transfer masuk BCA', counterparty: 'BUDI CONTOH PRATAMA', ref_no: '', pending: false, readable: true, raw: '' }, o);
const statement = (h, bank, lines) => Mutasi.processDoc({ bank, year_visible: true, transactions: lines }, bank, { chat_id: 42, date: 1797044400 }, h.deps, { batch_id: 'S1', tg_file_id: '', inbox_update_id: '1', raw_input: '' }, 'mutasi').info;

describe('Jago mails', () => {
  it('card and fee: date and time from when the mail arrived, WIB', () => {
    expect(EmailParse.parse(jago('a', 'jago_card.html'))).toMatchObject({ ok: true, bank: 'Jago', kind: 'card', amount: 150500, txn_date: '2026-12-12', txn_time: '01:05' });
    expect(EmailParse.parse(jago('a', 'jago_fee.html'))).toMatchObject({ ok: true, kind: 'fee', amount: 5000, remarks: 'Toko*Contoh MemberDublin IE' });
  });
  it('notice is skipped, an unknown mail with an amount is reported', () => {
    expect(EmailParse.parse(jago('a', 'jago_notice.html')).reason).toBe('not_transaction');
    expect(EmailParse.parse({ from: 'noreply@jago.com', at, body: 'You sent Rp50.000 to someone' }).reason).toBe('unknown_format');
  });
  it('three equal fees on one day are three rows; reading them again adds none; the statement confirms all', () => {
    const h = setup([jago('a', 'jago_fee.html'), jago('b', 'jago_fee.html'), jago('c', 'jago_fee.html'), jago('d', 'jago_card.html'), jago('e', 'jago_notice.html')]);
    expect(EmailIngest.run(h.deps)).toMatchObject({ written: 4, unparsed: 0, skipped: 1 });
    expect(EmailIngest.run(h.deps)).toMatchObject({ written: 0, merged: 4 });
    expect(h.tx.map((r) => r.category_id)).toEqual(['bank-fee', 'bank-fee', 'bank-fee', 'others']);
    const fee = (n) => line({ day: 12, amount: 5000, direction: 'out', description: 'Fee', counterparty: '', ref_no: 'J' + n });
    expect(statement(h, 'Jago', [fee(1), fee(2), fee(3)])).toMatchObject({ verified: 3, fresh: 0, ask: 0 });
  });
});

describe('Transfer between own accounts', () => {
  it('BCA mail, then the Jago statement with its own reference and a day later: one row', () => {
    const h = setup([], { rows: [tr()] });
    expect(statement(h, 'Jago', [line({ day: 12, ref_no: 'JAGO9' })])).toMatchObject({ verified: 1, fresh: 0, ask: 0 });
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0].ref_no).toBe('BCA1');
  });
  it('both statements, no mail, a day apart: one row', () => {
    const h = setup([]);
    statement(h, 'BCA', [line({ direction: 'out', description: 'TRSF KE BANK JAGO', ref_no: 'B1' })]);
    expect(h.tx[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Jago' });
    expect(statement(h, 'Jago', [line({ day: 12, ref_no: 'J1' })])).toMatchObject({ verified: 1, fresh: 0 });
    expect(h.tx).toHaveLength(1);
  });
  it('Jago statement first, then the BCA mail, then both again: one row that keeps the BCA reference', () => {
    const own = { account: 'BCA', to_account: 'Jago', type: 'transfer', amount: 50000, txn_date: '2026-12-11', email_msg_id: 'm1', ref_no: 'BCA1', source: 'email' };
    const row = tr({ source: 'statement', email_msg_id: '', ref_no: 'JAGO9', note: 'Transfer dari rekening sendiri', verified: false });
    expect(Dedup.findMatches(own, [row]).kind).toBe('merge');
    Object.assign(row, Dedup.mergePatch(row, own, 'email', 'now'));
    expect(row).toMatchObject({ ref_no: 'BCA1', email_msg_id: 'm1' });
    expect(Dedup.findMatches(own, [row]).kind).toBe('merge');
    expect(Dedup.findMatches({ account: 'Jago', type: 'income', direction: 'in', amount: 50000, txn_date: '2026-12-11', ref_no: 'JAGO9', source: 'statement', pair: { from: 'BCA', to: 'Jago' } }, [row]).kind).toBe('merge');
  });
  it('two equal transfers on one day stay two', () => {
    const h = setup([], { rows: [tr(), tr({ id: 'T0002', email_msg_id: 'm2', ref_no: 'BCA2' })] });
    expect(Dedup.findMatches(tr({ email_msg_id: 'm3', ref_no: 'BCA3' }), h.tx).kind).toBe('new');
    expect(statement(h, 'Jago', [line({ ref_no: 'J1' }), line({ ref_no: 'J2' })])).toMatchObject({ verified: 2, fresh: 0, ask: 0 });
  });
  it('top up Jago and spend the same amount there: two rows, no question, either order', () => {
    const card = { account: 'Jago', type: 'expense', amount: 50000, txn_date: '2026-12-11', email_msg_id: 'j1', source: 'email' };
    expect(Dedup.findMatches(card, [tr()]).kind).toBe('new');
    expect(Dedup.findMatches(tr(), [Object.assign({ id: 'T9', status: 'ok', verified: true }, card)]).kind).toBe('new');
  });
  it('same amount to BNI is not the transfer to Jago', () => {
    expect(Dedup.findMatches(tr({ to_account: 'BNI', email_msg_id: '', ref_no: '' }), [tr()]).kind).toBe('new');
  });
  it('typed as an expense: asked, and [that one] turns it into a transfer', () => {
    const typed = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', to_account: '', amount: 50000, txn_date: '2026-12-11', category_id: 'others', flag: 'others_uncat', note: 'isi jago', source: 'text' };
    const h = setup([], { rows: [typed] });
    expect(statement(h, 'Jago', [line()])).toMatchObject({ ask: 1, fresh: 0 });
    TextEntry.answer(h.pending[0], 0, cb, h.deps);
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'Jago', category_id: '', flag: '', note: 'isi jago' });
  });
  it('unknown sending bank: after Pal picks it, a matching expense is asked about instead of written twice', () => {
    const typed = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', to_account: '', amount: 50000, txn_date: '2026-12-11', note: 'isi jago', source: 'text' };
    const h = setup([], { rows: [typed] });
    statement(h, 'Jago', [line({ description: 'Transfer masuk' })]);
    expect(h.pending[0].kind).toBe('self_transfer_source');
    SelfTransfer.answer(h.pending[0], 0, cb, h.deps);
    expect(h.tx).toHaveLength(1);
    expect(h.pending[1].kind).toBe('possible_duplicate');
  });
});
