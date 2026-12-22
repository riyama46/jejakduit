import { describe, it, expect } from 'vitest';
const { Messages } = require('../src/Messages.js');
const { Fmt } = require('../src/Fmt.js');

const names = { food: 'Food', 'parking-pakogah': 'Parking / PakOgah', 'barber-selfcare': 'Barber / selfcare' };
const opts = { today: '2026-12-11', categoryName: (id) => names[id] || id };
const r = (o) => Object.assign({ id: 'T0001', type: 'expense', account: 'Cash', category_id: 'food', txn_date: '2026-12-11', source: 'text' }, o);

describe('Fmt', () => {
  it('rupiah', () => { expect(Fmt.rupiah(18000)).toBe('Rp18.000'); expect(Fmt.rupiah(1250000)).toBe('Rp1.250.000'); expect(Fmt.rupiah(59)).toBe('Rp59'); });
  it('dateShort', () => {
    expect(Fmt.dateShort('2026-12-10', '2026-12-11')).toBe('kemarin');
    expect(Fmt.dateShort('2026-12-09', '2026-12-11')).toBe('9 Des');
    expect(Fmt.dateShort('2025-12-28', '2026-01-02')).toBe('28 Des 2025');
  });
  it('esc', () => expect(Fmt.esc('A&W <b>')).toBe('A&amp;W &lt;b&gt;'));
});

describe('Messages.confirmCard (DESIGN_SPEC transcripts)', () => {
  it('happy path: parkir 5rb, kopi 18rb', () => {
    const c = Messages.confirmCard([
      r({ id: 'T1', amount: 5000, note: 'parkir', category_id: 'parking-pakogah' }),
      r({ id: 'T2', amount: 18000, note: 'kopi' }),
    ], opts);
    expect(c.text).toBe('Dicatat 2 transaksi:\n− Rp5.000 Parkir · Cash · Parking / PakOgah\n− Rp18.000 Kopi · Cash · Food');
    expect(c.keyboard[0].map((b) => b.text)).toEqual(['Kategori #1', 'Akun #1', 'Undo #1']);
    expect(c.keyboard[1][2].callback_data).toBe('u|T2');
  });
  it('1 item past date', () => {
    const c = Messages.confirmCard([r({ amount: 25000, note: 'makan padang', txn_date: '2026-12-10' })], opts);
    expect(c.text).toBe('Dicatat: − Rp25.000 Makan padang · Cash · Food · kemarin');
    expect(c.keyboard[0].map((b) => b.text)).toEqual(['Ganti kategori', 'Ganti akun', 'Undo']);
  });
  it('more than 3 items -> numbered lines with [Ubah #n]', () => {
    const rows = [1, 2, 3, 4].map((i) => r({ id: 'T' + i, amount: 1000 * i, note: 'x' }));
    const c = Messages.confirmCard(rows, opts);
    expect(c.text).toContain('\n4. − Rp4.000 X');
    expect(c.keyboard.flat().map((b) => b.callback_data)).toEqual(['m|T1|c', 'm|T2|c', 'm|T3|c', 'm|T4|c']);
  });
  it('merged with email', () => {
    const c = Messages.mergedCard(r({ amount: 32000, account: 'BCA', merchant: "McDonald's", note: '', txn_time: '12:15', verified: true, verified_by: 'email', source: 'email' }), opts);
    expect(c.text).toBe("Sudah ada dari email BCA, jadi nggak aku catat dua kali.\n− Rp32.000 McDonald's · BCA · Food · 12:15 · email ✓");
  });
  it('amount suspicious', () => {
    const q = Messages.amountSuspicious('P0001', 59);
    expect(q.text).toBe('Rp59 kecil banget. Maksudnya Rp59.000?');
    expect(q.keyboard[0].map((b) => b.text)).toEqual(['Rp59.000', 'Rp59', 'Batal']);
  });
  it('escapes merchant HTML', () => {
    expect(Messages.line(r({ amount: 1000, note: 'a<b>' }), opts)).toContain('A&lt;b&gt;');
  });
});
