/**
 * DateWib: all date math in Asia/Jakarta (UTC+7, no DST). Pure module.
 * Dates are passed around as 'YYYY-MM-DD' strings; instants as JS Date.
 */
const DateWib = (() => {
  const OFFSET_MS = 7 * 3600 * 1000;
  const MONTHS = {
    jan: 1, januari: 1, january: 1,
    feb: 2, peb: 2, februari: 2, february: 2, pebruari: 2,
    mar: 3, maret: 3, march: 3,
    apr: 4, april: 4,
    mei: 5, may: 5,
    jun: 6, juni: 6, june: 6,
    jul: 7, juli: 7, july: 7,
    agu: 8, agt: 8, ags: 8, aug: 8, agustus: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    okt: 10, oct: 10, oktober: 10, october: 10,
    nov: 11, nop: 11, november: 11, nopember: 11,
    des: 12, dec: 12, desember: 12, december: 12,
  };
  const pad = (n) => String(n).padStart(2, '0');

  function parts_(date) {
    const d = new Date(date.getTime() + OFFSET_MS);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds() };
  }
  /** 'YYYY-MM-DD' of an instant, in WIB. */
  function ymd(date) { const p = parts_(date); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; }
  /** 'HH:mm' of an instant, in WIB. */
  function hm(date) { const p = parts_(date); return `${pad(p.hh)}:${pad(p.mm)}`; }
  /** ISO string with +07:00 offset. */
  function iso(date) { const p = parts_(date); return `${ymd(date)}T${pad(p.hh)}:${pad(p.mm)}:${pad(p.ss)}+07:00`; }
  /** Telegram unix seconds -> Date. */
  function fromUnix(sec) { return new Date(Number(sec) * 1000); }

  function ymdToUtc_(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function addDays(s, n) {
    const t = new Date(ymdToUtc_(s) + n * 86400000);
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  /** a - b in days. */
  function diffDays(a, b) { return Math.round((ymdToUtc_(a) - ymdToUtc_(b)) / 86400000); }

  /** Month name (EN/ID, short or long) -> 1..12, 0 when unknown. */
  function monthIndex(s) { return MONTHS[String(s || '').toLowerCase().replace(/\.$/, '')] || 0; }

  function valid_(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }

  /**
   * Apply the year rule to a day/month(/year).
   * No year -> current year; if that lands after today+1, use last year when it is
   * at most 60 days back, otherwise ask. Never guesses silently.
   * @return {{date:string}|{ask:true, reason:string}}
   */
  function resolve(dm, now) {
    const today = ymd(now);
    const y0 = Number(today.slice(0, 4));
    const tomorrow = addDays(today, 1);
    if (dm.year) {
      if (!valid_(dm.year, dm.month, dm.day)) return { ask: true, reason: 'date_unclear' };
      const s = `${dm.year}-${pad(dm.month)}-${pad(dm.day)}`;
      return s > tomorrow ? { ask: true, reason: 'date_unclear' } : { date: s };
    }
    if (!valid_(y0, dm.month, dm.day)) return { ask: true, reason: 'date_unclear' };
    const cur = `${y0}-${pad(dm.month)}-${pad(dm.day)}`;
    if (cur <= tomorrow) return { date: cur };
    if (valid_(y0 - 1, dm.month, dm.day)) {
      const prev = `${y0 - 1}-${pad(dm.month)}-${pad(dm.day)}`;
      if (diffDays(today, prev) <= 60) return { date: prev };
    }
    return { ask: true, reason: 'date_unclear' };
  }

  /**
   * Find a relative/explicit date phrase in free text, relative to the message time.
   * @return {{date?:string, ask?:boolean, matched:string}|null} null = no date mentioned
   */
  function relative(text, now) {
    const t = String(text || '').toLowerCase();
    const today = ymd(now);
    let m;
    // Weekday: "senin lalu", "hari minggu", or at the start ("jumat makan 20rb"). Latest one before today.
    m = t.match(/\b(?:(hari)\s+)?(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu)(?:\s+(lalu|kemar[ei]n))?\b/);
    if (m && (m[1] || (m[2] !== 'minggu' && (m[3] || /^\s*$/.test(t.slice(0, m.index)))))) {
      const dow = { minggu: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6 }[m[2]];
      const back = (new Date(ymdToUtc_(today)).getUTCDay() - dow + 7) % 7 || 7;
      return { date: addDays(today, -back), matched: m[0] };
    }
    if ((m = t.match(/\b(minggu|pekan|bulan|tahun) (?:lalu|kemar[ei]n)\b/))) return { ask: true, reason: 'date_unclear', matched: m[0] };
    if ((m = t.match(/\b(\d{1,2}|dua|tiga|empat|lima|enam|tujuh) hari (?:yang )?lalu\b/))) {
      const n = Number(m[1]) || { dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7 }[m[1]];
      if (n) return { date: addDays(today, -n), matched: m[0] };
    }
    if ((m = t.match(/\bsemal[ae]m\b/))) return { date: addDays(today, -1), matched: m[0] };
    if ((m = t.match(/\bkemar[ei]n lusa\b/))) return { date: addDays(today, -2), matched: m[0] };
    if ((m = t.match(/\bkemar[ei]n\b/))) return { date: addDays(today, -1), matched: m[0] };
    if ((m = t.match(/\b(hari ini|tadi(?: pagi| siang| sore| malam)?)\b/))) return { date: today, matched: m[0] };
    for (const dm of t.matchAll(/\b(\d{1,2})[\s-]([a-z]{3,9})\.?(?:[\s-](\d{4}))?\b/g)) {
      const month = monthIndex(dm[2]);
      if (month) return Object.assign({ matched: dm[0] }, resolve({ day: +dm[1], month, year: dm[3] ? +dm[3] : undefined }, now));
    }
    if ((m = t.match(/\b(?:tgl|tanggal)\.?\s*(\d{1,2})\b/))) {
      const day = +m[1];
      let [y, mo] = today.split('-').map(Number);
      if (day > Number(today.slice(8, 10))) { mo -= 1; if (mo === 0) { mo = 12; y -= 1; } }
      if (!valid_(y, mo, day)) return { ask: true, reason: 'date_unclear', matched: m[0] };
      return { date: `${y}-${pad(mo)}-${pad(day)}`, matched: m[0] };
    }
    return null;
  }

  /**
   * Parse bank e-mail dates: BCA "11 Dec 2026 18:40:37", BNI "3-Des-2026" (+ "09:30:12 WIB").
   * @return {{date:string, time:string}|null}
   */
  function parseBank(dateStr, timeStr) {
    const m = String(dateStr || '').trim().match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const month = monthIndex(m[2]);
    if (!month || !valid_(+m[3], month, +m[1])) return null;
    let time = m[4] ? `${pad(m[4])}:${m[5]}` : '';
    const tm = !time && String(timeStr || '').match(/(\d{1,2}):(\d{2})/);
    if (tm) time = `${pad(tm[1])}:${tm[2]}`;
    return { date: `${m[3]}-${pad(month)}-${pad(+m[1])}`, time };
  }

  return { ymd, hm, iso, fromUnix, addDays, diffDays, monthIndex, resolve, relative, parseBank };
})();

if (typeof module !== 'undefined') module.exports = { DateWib };
