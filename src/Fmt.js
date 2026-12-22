/** Fmt: Rupiah, short dates and HTML escaping for Telegram (DESIGN_SPEC §2). Pure. */
const Fmt = (() => {
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  /** 18000 -> "Rp18.000" (never negative, never decimals). */
  function rupiah(n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    return 'Rp' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  /** 'hari ini' | 'kemarin' | '9 Des' | '28 Des 2025' relative to today (YYYY-MM-DD). */
  function dateShort(ymd, today) {
    const s = String(ymd || '').slice(0, 10);
    if (s === today) return 'hari ini';
    const d = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    if (s === d) return 'kemarin';
    const [y, m, dd] = s.split('-').map(Number);
    return `${dd} ${MON[m - 1]}` + (String(y) !== today.slice(0, 4) ? ` ${y}` : '');
  }
  /** '9 Des' (or '28 Des 2025' in another year), never 'hari ini'/'kemarin'. */
  function dayMonth(ymd, today) {
    const [y, m, dd] = String(ymd || '').slice(0, 10).split('-').map(Number);
    return `${dd} ${MON[m - 1]}` + (String(y) !== String(today || '').slice(0, 4) ? ` ${y}` : '');
  }
  /** Escape dynamic text for Telegram HTML parse mode. */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  /** "makan siang" -> "Makan siang". */
  function cap(s) { s = String(s || '').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  return { rupiah, dateShort, dayMonth, esc, cap };
})();

if (typeof module !== 'undefined') module.exports = { Fmt };
