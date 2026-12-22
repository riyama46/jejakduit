import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const { EmailIngest } = require('../src/Flows/EmailIngest.js');
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures/email', f), 'utf8');
const BCA = 'BCA <bca@bca.co.id>';
const BNI = 'wondr@bni.co.id';
const mail = (id, file, from = BCA) => ({ id, from, subject: from === BCA ? 'Internet Transaction Journal' : 'Transfer berhasil!', body: fx(file) });

function setup(msgs, opts = {}) {
  const h = makeDeps(Object.assign({ now: '2026-12-11T13:05:00Z' }, opts));
  const marks = [];
  let queue = msgs.slice();
  h.deps.gmail = { fetch: () => { const q = queue; queue = []; return q; }, mark: (id, l) => marks.push([id, l]) };
  h.push = (m) => queue.push(m);
  h.marks = marks;
  return h;
}

describe('EmailIngest', () => {
  it('QRIS + VA GoPay -> rows written, verified, one silent EmailBatchCard', () => {
    const h = setup([mail('m1', 'bca_qris.html'), mail('m2', 'bca_va_gopay.html')]);
    const r = EmailIngest.run(h.deps);
    expect(r).toMatchObject({ written: 2, merged: 0 });
    expect(h.tx[0]).toMatchObject({ source: 'email', account: 'BCA', amount: 32000, verified: true, verified_by: 'email', email_msg_id: 'm1', ref_no: 'REFQRIS0001' });
    expect(h.tx[1]).toMatchObject({ category_id: 'e-wallet-top-up', note: 'Top up GoPay' });
    expect(h.sent).toHaveLength(1);
    expect(h.sentOpts[0]).toEqual({ disable_notification: true });
    expect(h.sent[0].text).toBe("2 transaksi baru dari email:\n− Rp32.000 MCDONALD'S DT12345 · BCA · Others · 18:40\n− Rp50.000 Top up GoPay · BCA · E-wallet top-up · 5 Des · 09:12");
    expect(h.sent[0].keyboard).toEqual([[{ text: 'Ubah #1', callback_data: 'm|T0001' }, { text: 'Ubah #2', callback_data: 'm|T0002' }]]);
    expect(h.marks).toEqual([['m1', 'processed'], ['m2', 'processed']]);
    expect(h.stateSet.last_bca_email_at).toBe('2026-12-11T20:05:00+07:00');
  });

  it('same email again (label failed) -> merged by ref_no, nothing new, no card', () => {
    const h = setup([mail('m1', 'bca_qris.html')]);
    EmailIngest.run(h.deps);
    h.push(mail('m1', 'bca_qris.html'));
    expect(EmailIngest.run(h.deps)).toMatchObject({ written: 0, merged: 1 });
    expect(h.tx).toHaveLength(1);
    expect(h.sent).toHaveLength(1);
  });

  it('text entry first, then email -> merge keeps Pal category, adds ref + verified', () => {
    const textRow = { id: 'T0001', status: 'ok', type: 'expense', account: 'BCA', amount: 32000, txn_date: '2026-12-11', category_id: 'food', note: 'mcd', merchant: '', source: 'text', verified: false };
    const h = setup([mail('m1', 'bca_qris.html')], { rows: [textRow] });
    expect(EmailIngest.run(h.deps)).toMatchObject({ written: 0, merged: 1 });
    expect(h.tx[0]).toMatchObject({ category_id: 'food', ref_no: 'REFQRIS0001', verified: true, verified_by: 'email', txn_time: '18:40', email_msg_id: 'm1' });
  });

  it('transfer to someone else with fee -> expense + bank-fee row', () => {
    const h = setup([mail('m1', 'bca_transfer.html')]);
    EmailIngest.run(h.deps);
    expect(h.tx.map((r) => [r.type, r.amount, r.category_id])).toEqual([['expense', 700000, 'others'], ['expense', 2500, 'bank-fee']]);
  });

  it('regresi: BNI transfer to own Jago = transfer (owner pattern), fee separate', () => {
    const h = setup([mail('b1', 'bni_transfer_fee.html', BNI)], { state: { owner_name_patterns: '["BUDI CONTOH"]' } });
    EmailIngest.run(h.deps);
    expect(h.tx[0]).toMatchObject({ type: 'transfer', account: 'BNI', to_account: 'Jago', amount: 75000, category_id: '' });
    expect(h.tx[1]).toMatchObject({ amount: 2500, category_id: 'bank-fee' });
    expect(h.sent[0].text).toContain('⇄ Rp75.000 BNI → Jago · 3 Des · 09:30 · transfer ke rekening sendiri');
    expect(h.stateSet.last_bca_email_at).toBeUndefined();
  });

  it('failed status -> processed, skipped; unknown format -> unparsed + ErrorLog, never guessed', () => {
    const h = setup([mail('m1', 'bca_failed.html'), mail('m2', 'bca_unknown.html')]);
    expect(EmailIngest.run(h.deps)).toMatchObject({ written: 0, skipped: 1, unparsed: 1 });
    expect(h.marks).toEqual([['m1', 'processed'], ['m2', 'unparsed']]);
    expect(h.errors[0]).toMatchObject({ where: 'EmailIngest', kind: 'parse_email' });
    expect(h.sent).toHaveLength(0);
  });

  it('no new mail -> silent', () => {
    const h = setup([]);
    EmailIngest.run(h.deps);
    expect(h.sent).toHaveLength(0);
  });

  it('Gmail error -> ErrorLog, retried next run', () => {
    const h = setup([]);
    h.deps.gmail.fetch = () => { throw new Error('Service invoked too many times'); };
    expect(EmailIngest.run(h.deps).error).toMatch(/too many/);
    expect(h.errors[0].kind).toBe('gmail');
  });

  it('two candidate rows -> possible_duplicate QuestionCard, nothing written', () => {
    const r = (id) => ({ id, status: 'ok', type: 'expense', account: 'BCA', amount: 32000, txn_date: '2026-12-11', note: 'kopi', source: 'text' });
    const h = setup([mail('m1', 'bca_qris.html')], { rows: [r('T0001'), r('T0002')] });
    EmailIngest.run(h.deps);
    expect(h.tx).toHaveLength(2);
    expect(h.pending[0].kind).toBe('possible_duplicate');
    expect(h.sent[0].text).toMatch(/^Ada 2 transaksi Rp32\.000 di BCA/);
  });
});

describe('SelfTransfer QuestionCard (email to own account at unclear bank)', () => {
  function withRouter(h) {
    const seen = new Set();
    Object.assign(h.deps.store, { inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; }, inboxStart: () => {}, inboxFinish: () => {} });
    let uid = 500;
    return (data) => Router.route({ update_id: ++uid, callback_query: { id: 'cq' + uid, from: { id: 42 }, data, message: { message_id: 101, chat: { id: 42 }, reply_markup: { inline_keyboard: [] } } } }, h.deps);
  }
  it('asks, then [BNI] writes a transfer and edits the card', () => {
    const h = setup([mail('m1', 'bca_transfer.html')], { state: { owner_name_patterns: '["PERUMAHAN CONTOH"]' } });
    EmailIngest.run(h.deps);
    expect(h.pending[0].kind).toBe('self_transfer_target');
    expect(h.sent[0].text).toBe('Rp700.000 dari BCA ke rekening atas nama kamu. Masuk ke rekening yang mana?');
    expect(h.sent[0].keyboard.flat().map((b) => b.text)).toEqual(['BNI', 'Jago', 'Koperasi SSR', 'Bukan punyaku']);
    expect(h.tx.map((r) => r.category_id)).toEqual(['bank-fee']);
    const tap = withRouter(h);
    tap('p|P0001|0');
    expect(h.tx[1]).toMatchObject({ type: 'transfer', account: 'BCA', to_account: 'BNI', amount: 700000 });
    expect(h.edits[0].card.text).toContain('⇄ Rp700.000 BCA → BNI');
    tap('p|P0001|1');
    expect(h.tx).toHaveLength(2);
  });
  it('[Bukan punyaku] -> expense + CategoryPicker', () => {
    const h = setup([mail('m1', 'bca_transfer.html')], { state: { owner_name_patterns: '["PERUMAHAN CONTOH"]' } });
    EmailIngest.run(h.deps);
    withRouter(h)('p|P0001|3');
    expect(h.tx[1]).toMatchObject({ type: 'expense', to_account: '', category_id: 'others' });
    expect(h.edits[0].card.text).toContain('Pilih grup:');
  });
});

describe('EmailBatchCard buttons', () => {
  it('[Ubah #2] -> row menu; Kategori -> pick -> batch card restored with note', () => {
    const h = setup([mail('m1', 'bca_qris.html'), mail('m2', 'bca_va_marketplace.html')]);
    EmailIngest.run(h.deps);
    const kb = h.sent[0].keyboard;
    const seen = new Set();
    Object.assign(h.deps.store, { inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; }, inboxStart: () => {}, inboxFinish: () => {} });
    let uid = 700;
    let keyboard = kb;
    const tap = (data) => {
      Router.route({ update_id: ++uid, callback_query: { id: 'q', from: { id: 42 }, data, message: { message_id: 101, chat: { id: 42 }, reply_markup: { inline_keyboard: keyboard } } } }, h.deps);
      keyboard = h.edits[h.edits.length - 1].card.keyboard || [];
    };
    tap('m|T0001');
    expect(h.edits[0].card.text).toBe("Ubah:\n− Rp32.000 MCDONALD'S DT12345 · BCA · Others · 18:40 · email ✓");
    tap('c|T0001');
    tap('cg|T0001|Living');
    tap('cs|T0001|food');
    const last = h.edits[h.edits.length - 1].card;
    expect(last.text).toMatch(/^2 transaksi baru dari email:\n− Rp32\.000 MCDONALD'S DT12345 · BCA · Food · need · 18:40\n/);
    expect(last.text).toMatch(/Lain kali otomatis\.$/);
    expect(last.keyboard[0].map((b) => b.text)).toEqual(['Ubah #1', 'Ubah #2']);
  });
});
