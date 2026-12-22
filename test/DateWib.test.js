import { describe, it, expect } from 'vitest';
const { DateWib } = require('../src/Core/DateWib.js');

// 2026-12-11 20:05 WIB == 13:05 UTC
const NOW = new Date('2026-12-11T13:05:00Z');

describe('DateWib basics', () => {
  it('formats in WIB regardless of host TZ', () => {
    expect(DateWib.ymd(NOW)).toBe('2026-12-11');
    expect(DateWib.hm(NOW)).toBe('20:05');
    expect(DateWib.iso(NOW)).toBe('2026-12-11T20:05:00+07:00');
  });
  it('rolls the day over at 17:00 UTC', () => {
    expect(DateWib.ymd(new Date('2026-12-11T17:30:00Z'))).toBe('2026-12-12');
  });
  it('fromUnix uses Telegram seconds', () => {
    expect(DateWib.ymd(DateWib.fromUnix(1796994300))).toBe('2026-12-11');
  });
  it('addDays works on YMD strings', () => {
    expect(DateWib.addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(DateWib.addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('diffDays', () => {
    expect(DateWib.diffDays('2026-12-11', '2026-12-09')).toBe(2);
  });
});

describe('DateWib.monthIndex', () => {
  it.each([['Dec', 12], ['Des', 12], ['Agu', 8], ['Aug', 8], ['Okt', 10], ['Oct', 10], ['Mei', 5], ['May', 5], ['januari', 1], ['Peb', 2]])(
    '%s -> %i', (s, m) => expect(DateWib.monthIndex(s)).toBe(m));
  it('unknown -> 0', () => expect(DateWib.monthIndex('xyz')).toBe(0));
});

describe('DateWib.resolve (year rule)', () => {
  it('no year -> current year', () => {
    expect(DateWib.resolve({ day: 5, month: 12 }, NOW)).toEqual({ date: '2026-12-05' });
  });
  it('tomorrow is allowed (today + 1)', () => {
    expect(DateWib.resolve({ day: 12, month: 12 }, NOW)).toEqual({ date: '2026-12-12' });
  });
  it('future beyond +1 within 60 days back last year -> last year', () => {
    const jan3 = new Date('2027-01-03T03:00:00Z');
    expect(DateWib.resolve({ day: 28, month: 12 }, jan3)).toEqual({ date: '2026-12-28' });
  });
  it('future and too old last year -> ask', () => {
    expect(DateWib.resolve({ day: 20, month: 12 }, new Date('2026-06-01T03:00:00Z'))).toEqual({ ask: true, reason: 'date_unclear' });
  });
  it('explicit year in the far future -> ask', () => {
    expect(DateWib.resolve({ day: 1, month: 1, year: 2030 }, NOW).ask).toBe(true);
  });
  it('explicit past year kept (never silently 2023 unless written)', () => {
    expect(DateWib.resolve({ day: 3, month: 12, year: 2026 }, NOW)).toEqual({ date: '2026-12-03' });
  });
  it('invalid date -> ask', () => {
    expect(DateWib.resolve({ day: 31, month: 2 }, NOW).ask).toBe(true);
  });
});

describe('DateWib.relative', () => {
  it.each([
    ['kopi 18rb', null],
    ['kemarin bensin 50rb', '2026-12-10'],
    ['kemaren makan 20rb', '2026-12-10'],
    ['kemarin lusa parkir 5rb', '2026-12-09'],
    ['tadi pagi kopi 18rb', '2026-12-11'],
    ['hari ini kopi', '2026-12-11'],
    ['tgl 5 makan 20rb', '2026-12-05'],
    ['tanggal 15 bayar 20rb', '2026-11-15'],
    ['3 des makan 25rb', '2026-12-03'],
    ['9 Dec kopi', '2026-12-09'],
    ['kopi 18 rb 3 des', '2026-12-03'],
    ['3 hari lalu', '2026-12-08'],
    ['dua hari yang lalu', '2026-12-09'],
    ['semalam nasi goreng 25rb', '2026-12-10'],
    ['senin lalu', '2026-12-07'],
    ['jumat makan 20rb', '2026-12-04'],
    ['hari minggu parkir 5rb', '2026-12-06'],
    ['nasi berkah jumat 20rb', null],
  ])('%s -> %s', (text, expected) => {
    const r = DateWib.relative(text, NOW);
    expect(r ? r.date : null).toBe(expected);
  });
  it('"minggu lalu" is no single day: ask', () => {
    expect(DateWib.relative('makan minggu lalu 20rb', NOW)).toMatchObject({ ask: true });
  });
  it('returns the matched phrase so callers can strip it', () => {
    expect(DateWib.relative('kemarin bensin 50rb', NOW).matched).toBe('kemarin');
  });
});

describe('DateWib.parseBank', () => {
  it('BCA "11 Dec 2026 18:40:37"', () => {
    expect(DateWib.parseBank('11 Dec 2026 18:40:37')).toEqual({ date: '2026-12-11', time: '18:40' });
  });
  it('BNI "3-Des-2026" + "09:30:12 WIB"', () => {
    expect(DateWib.parseBank('3-Des-2026', '09:30:12 WIB')).toEqual({ date: '2026-12-03', time: '09:30' });
  });
  it('garbage -> null', () => expect(DateWib.parseBank('kemarin')).toBeNull());
});
