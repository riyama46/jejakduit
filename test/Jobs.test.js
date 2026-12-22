import { describe, it, expect } from 'vitest';
const { makeDeps } = require('./helpers/fakes.js');
const { Recap } = require('../src/Core/Recap.js');
const { Health } = require('../src/Core/Health.js');
const { Messages } = require('../src/Messages.js');
const { WeeklyRecap } = require('../src/Flows/WeeklyRecap.js');
const { NudgeCash } = require('../src/Flows/NudgeCash.js');
const { HealthCheck } = require('../src/Flows/HealthCheck.js');
const { Router } = require('../src/Router.js');

const SUN_20 = '2026-12-13T13:00:00Z'; // Minggu 13 Des 20:00 WIB
const MON_21 = '2026-12-14T14:00:00Z'; // Senin 14 Des 21:00 WIB
const FRI_21 = '2026-12-11T14:00:00Z'; // Jumat 11 Des 21:00 WIB
const tx = (o) => Object.assign({ type: 'expense', account: 'BCA', status: 'ok', category_id: 'food', amount: 10000, txn_date: '2026-12-10' }, o);
const jobDeps = (opts) => { const h = makeDeps(opts); h.deps.chatId = 42; return h; };

describe('Recap (Core)', () => {
  it('weekOf: Monday..Sunday containing the day', () => {
    expect(Recap.weekOf('2026-12-13')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(Recap.weekOf('2026-12-07')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(Recap.weekOf('2026-12-11')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
  });
  it('weekStats: expense only, void ignored, top N, verified count', () => {
    const rows = [
      tx({ amount: 50000, category_id: 'food', verified: true }),
      tx({ amount: 30000, category_id: 'transport-ojol-bensin' }),
      tx({ amount: 20000, category_id: 'food' }),
      tx({ amount: 99000, status: 'void' }),
      tx({ type: 'transfer', amount: 500000, to_account: 'Cash', category_id: '' }),
      tx({ type: 'income', amount: 70000, category_id: 'income-salary', verified: 'TRUE' }),
      tx({ amount: 5000, txn_date: '2026-12-06' }),
    ];
    const s = Recap.weekStats(rows, { start: '2026-12-07', end: '2026-12-13' }, 1);
    expect(s.total).toBe(100000);
    expect(s.top).toEqual([{ category_id: 'food', amount: 70000 }]);
    expect(s.count).toBe(5);
    expect(s.verified).toBe(2);
  });
  it('cashNudge: withdrawal >= 2 days old, no cash expense since, not nudged yet', () => {
    const w = tx({ id: 'T9', type: 'transfer', account: 'BCA', to_account: 'Cash', amount: 500000, txn_date: '2026-12-09', category_id: '' });
    expect(Recap.cashNudge([w], '2026-12-11', '')).toBe(w);
    expect(Recap.cashNudge([w], '2026-12-10', '')).toBeNull();
    expect(Recap.cashNudge([w], '2026-12-11', '2026-12-10')).toBeNull();
    expect(Recap.cashNudge([w], '2026-12-11', '2026-12-01')).toBe(w);
    expect(Recap.cashNudge([w, tx({ account: 'Cash', txn_date: '2026-12-10' })], '2026-12-11', '')).toBeNull();
    expect(Recap.cashNudge([w, tx({ account: 'Cash', txn_date: '2026-12-08' })], '2026-12-11', '')).toBe(w);
    expect(Recap.cashNudge([Object.assign({}, w, { status: 'void' })], '2026-12-11', '')).toBeNull();
    expect(Recap.cashNudge([], '2026-12-11', '')).toBeNull();
  });
});

describe('Health (Core)', () => {
  const now = new Date('2026-12-12T02:00:00Z');
  it('BCA e-mail silent > 3 days: alert once per outage', () => {
    const st = { last_bca_email_at: '2026-12-08T08:00:00+07:00' };
    const r = Health.check({ now, state: st });
    expect(r.alerts).toEqual([{ kind: 'bca_email' }]);
    expect(r.setState.alert_bca_sent_at).toBe(now);
    expect(Health.check({ now, state: Object.assign({ alert_bca_sent_at: '2026-12-11T09:00:00+07:00' }, st) }).alerts).toEqual([]);
    expect(Health.check({ now, state: { last_bca_email_at: '2026-12-10T08:00:00+07:00' } }).alerts).toEqual([]);
    expect(Health.check({ now, state: {} }).alerts).toEqual([]);
  });
  it('more than 5 same errors in 24h', () => {
    const e = (kind, at) => ({ kind, at: at || '2026-12-11T20:00:00+07:00' });
    const errors = [1, 2, 3, 4, 5, 6].map(() => e('openai_429')).concat([e('telegram_5xx'), e('openai_429', '2026-12-10T01:00:00+07:00')]);
    expect(Health.check({ now, state: {}, errors }).alerts).toEqual([{ kind: 'errors', errKind: 'openai_429', n: 6 }]);
    expect(Health.check({ now, state: {}, errors: errors.slice(1) }).alerts).toEqual([]);
  });
  it('LLM quota > 80%: once per month', () => {
    const st = { llm_monthly_cap: '1500', 'llm_calls_2026-12': '1230' };
    const r = Health.check({ now, state: st, monthKey: '2026-12' });
    expect(r.alerts).toEqual([{ kind: 'llm_quota', pct: 82 }]);
    expect(r.setState.alert_llm_month).toBe('2026-12');
    expect(Health.check({ now, state: Object.assign({ alert_llm_month: '2026-12' }, st), monthKey: '2026-12' }).alerts).toEqual([]);
    expect(Health.check({ now, state: { llm_monthly_cap: '1500', 'llm_calls_2026-12': '1200' }, monthKey: '2026-12' }).alerts).toEqual([]);
  });
  it('rows written by another bot in the last 24h', () => {
    const rows = [
      tx({ source: 'text', inbox_update_id: '123', created_at: '2026-12-11T20:00:00+07:00' }),
      tx({ source: 'email', created_at: '2026-12-11T20:00:00+07:00' }),
      tx({ source: 'telegram', created_at: '2026-12-11T20:00:00+07:00' }),
      tx({ source: 'text', created_at: '2026-12-11T21:00:00+07:00' }),
      tx({ source: 'telegram', created_at: '2026-12-01T20:00:00+07:00' }),
    ];
    expect(Health.check({ now, state: {}, rows }).alerts).toEqual([{ kind: 'foreign_rows', n: 2 }]);
  });
});

describe('Messages for jobs (DESIGN_SPEC §4)', () => {
  it('weeklyRecap matches the transcript', () => {
    const names = { food: 'Food', transport: 'Transport', others: 'Others' };
    const c = Messages.weeklyRecap({
      week: { start: '2026-12-04', end: '2026-12-10' }, today: '2026-12-10', prevTotal: 1100000, review: 2,
      stats: { total: 1234000, count: 0, verified: 0, top: [{ category_id: 'food', amount: 540000 }, { category_id: 'transport', amount: 300000 }, { category_id: 'others', amount: 150000 }] },
      mutasi: [{ account: 'BCA', since: '2026-12-04' }, { account: 'BNI', since: '2026-11-27' }, { account: 'Jago', since: '2026-11-27' }],
    }, { categoryName: (id) => names[id] });
    expect(c.text).toBe('Rekap minggu ini (4–10 Des)\nKeluar Rp1.234.000 (minggu lalu Rp1.100.000)\n' +
      'Food Rp540.000 · Transport Rp300.000 · Others Rp150.000\n2 hal perlu dicek, buka /review.\n\n' +
      'Biar saldonya akurat, kirim screenshot mutasi:\nBCA sejak 4 Des · BNI sejak 27 Nov · Jago sejak 27 Nov\n\n' +
      'Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
  });
  it('cashNudge matches APP_FLOW text and buttons', () => {
    const c = Messages.cashNudge('P0001', { amount: 500000, txn_date: '2026-12-09' }, '2026-12-11');
    expect(c.text).toBe('Kamu tarik tunai Rp500.000 tanggal 9 Des, tapi belum ada catatan cash. Mau cek dompet sekarang?');
    expect(c.keyboard[0].map((b) => b.text)).toEqual(['Cek dompet', 'Nanti pas rekap']);
  });
  it('alerts', () => {
    expect(Messages.alert({ kind: 'errors', errKind: 'openai_429', n: 6 }).text).toBe('OpenAI gagal 6 kali hari ini (rate limit). Pesan yang gagal belum tercatat, jadi perlu kamu kirim ulang.');
    expect(Messages.alert({ kind: 'llm_quota', pct: 82 }).text).toBe('Pemakaian AI bulan ini sudah 82% dari batas. Teks sederhana tetap jalan tanpa AI.');
    expect(Messages.alert({ kind: 'bca_email' }).text).toMatch(/^Sudah 3 hari nggak ada email transaksi BCA/);
    expect(Messages.alert({ kind: 'errors', errKind: 'weird<x>', n: 7 }).text).toBe('Error weird&lt;x&gt; 7 kali hari ini. Detailnya ada di tab ErrorLog.');
  });
});

describe('WeeklyRecap flow', () => {
  it('sends the recap and opens a cash_check Pending', () => {
    const h = jobDeps({
      now: SUN_20,
      state: { last_verified_BCA: '2026-12-04' },
      rows: [
        tx({ id: 'T1', amount: 40000, txn_date: '2026-12-08', verified: true }),
        tx({ id: 'T2', amount: 15000, category_id: 'parking-pakogah', txn_date: '2026-12-13', flag: 'others_uncat' }),
        tx({ id: 'T3', amount: 25000, txn_date: '2026-12-02' }),
      ],
    });
    h.pending.push({ id: 'P0009', kind: 'cash_check', status: 'open' }, { id: 'P0010', kind: 'income_type', status: 'open' });
    const r = WeeklyRecap.run(h.deps);
    expect(h.sent[0].text).toBe('Rekap minggu ini (7–13 Des)\nKeluar Rp55.000 (minggu lalu Rp25.000)\n' +
      'Food Rp40.000 · Parking / PakOgah Rp15.000\n1 dari 2 transaksi sudah cocok dengan bank ✓\n2 hal perlu dicek, buka /review.\n\n' +
      'Biar saldonya akurat, kirim screenshot mutasi:\nBCA sejak 4 Des · BNI belum pernah · Jago belum pernah\n\n' +
      'Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
    expect(h.pending.find((p) => p.id === 'P0009').status).toBe('expired');
    const cc = h.pending.find((p) => p.id === r.pending);
    expect(cc).toMatchObject({ kind: 'cash_check', status: 'open', tg_message_id: 101 });
    expect(JSON.parse(cc.payload_json).source).toBe('recap');
    expect(h.stateSet.recap_pending_id).toBe(r.pending);
  });
});

describe('NudgeCash flow', () => {
  const withdrawal = tx({ id: 'T5', type: 'transfer', account: 'BCA', to_account: 'Cash', amount: 500000, txn_date: '2026-12-09', category_id: '' });
  it('nudges once with [Cek dompet] [Nanti pas rekap]', () => {
    const h = jobDeps({ now: FRI_21, rows: [withdrawal] });
    expect(NudgeCash.run(h.deps)).toEqual({ nudged: true, reminded: false });
    expect(h.sent[0].text).toMatch(/^Kamu tarik tunai Rp500\.000 tanggal 9 Des/);
    expect(h.pending[0]).toMatchObject({ kind: 'cash_nudge', txn_id: 'T5', tg_message_id: 101 });
    expect(h.stateSet.last_nudge_date).toBe('2026-12-11');
    expect(NudgeCash.run(h.deps).nudged).toBe(false);
  });
  it('stays quiet while a cash question is open', () => {
    const h = jobDeps({ now: FRI_21, rows: [withdrawal] });
    h.pending.push({ id: 'P0001', kind: 'cash_check', status: 'open' });
    expect(NudgeCash.run(h.deps).nudged).toBe(false);
    expect(h.sent).toEqual([]);
  });
  it('Monday: one recap reminder while the recap cash_check is open', () => {
    const h = jobDeps({ now: MON_21, state: { recap_pending_id: 'P0001' } });
    h.pending.push({ id: 'P0001', kind: 'cash_check', status: 'open' });
    expect(NudgeCash.run(h.deps)).toEqual({ nudged: false, reminded: true });
    expect(h.sent[0].text).toBe('Pengingat rekap: uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
    h.pending[0].status = 'resolved';
    h.sent.length = 0;
    expect(NudgeCash.run(h.deps).reminded).toBe(false);
  });
  it('tap [Cek dompet] via Router -> cash_check Pending on the same message', () => {
    const h = jobDeps({ now: FRI_21, rows: [withdrawal] });
    NudgeCash.run(h.deps);
    const cq = { update_id: 5, callback_query: { id: 'cb1', from: { id: 42 }, data: 'p|P0001|0', message: { message_id: 101, chat: { id: 42 } } } };
    h.deps.store.inboxSeen = () => false;
    h.deps.store.inboxStart = () => {};
    expect(Router.route(cq, h.deps)).toBe('done');
    expect(h.pending[0].status).toBe('resolved');
    expect(h.pending[1]).toMatchObject({ kind: 'cash_check', status: 'open', tg_message_id: 101 });
    expect(h.edits[0].card.text).toBe('Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.');
    expect(Router.route(Object.assign({}, cq, { update_id: 6 }), h.deps)).toBe('done');
    expect(h.answers.pop()).toBe('Sudah diproses');
  });
  it('tap [Nanti pas rekap]', () => {
    const h = jobDeps({ now: FRI_21, rows: [withdrawal] });
    NudgeCash.run(h.deps);
    const cb = { chat_id: 42, message_id: 101, callback_id: 'x' };
    expect(NudgeCash.answer(h.pending[0], 1, cb, h.deps)).toBe(true);
    expect(h.edits[0].card.text).toBe('Oke, nanti aku tanya pas rekap Minggu.');
    expect(h.pending.length).toBe(1);
  });
});

describe('HealthCheck flow', () => {
  it('sends alerts and stores State', () => {
    const h = jobDeps({
      now: '2026-12-12T02:00:00Z',
      state: { last_bca_email_at: '2026-12-08T08:00:00+07:00', 'llm_calls_2026-12': '1300' },
      errorLog: [1, 2, 3, 4, 5, 6].map(() => ({ kind: 'telegram_5xx', at: '2026-12-11T20:00:00+07:00' })),
    });
    expect(HealthCheck.run(h.deps).alerts).toEqual(['bca_email', 'errors', 'llm_quota']);
    expect(h.sent.map((c) => c.text)[1]).toBe('Kirim ke Telegram gagal 6 kali hari ini. Detailnya ada di tab ErrorLog.');
    expect(h.stateSet.alert_bca_sent_at).toBe('2026-12-12T09:00:00+07:00');
    expect(h.stateSet.alert_llm_month).toBe('2026-12');
  });
  it('quiet when healthy', () => {
    const h = jobDeps({ now: '2026-12-12T02:00:00Z', state: { last_bca_email_at: '2026-12-11T08:00:00+07:00' } });
    expect(HealthCheck.run(h.deps).alerts).toEqual([]);
    expect(h.sent).toEqual([]);
  });
});
