/**
 * Sheets: tab access by header name (never by hardcoded column index, TECH_SPEC §3).
 */
const Sheets = (() => {
  const DATE_ONLY = ['txn_date', 'opening_date', 'start_date', 'end_date', 'last_run'];

  function sheet_(name) {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (!sh) throw new Error('Tab not found: ' + name + ' (run setup())');
    return sh;
  }
  function headers(name) {
    const sh = sheet_(name);
    const lastCol = sh.getLastColumn();
    return lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  }
  function cell_(h, v) {
    if (!(v instanceof Date)) return v;
    // Time-only cells are dated 1899, when Jakarta was +07:07:12; formatDate knows that offset, DateWib does not.
    if (h === 'txn_time') return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'HH:mm');
    return DATE_ONLY.indexOf(h) >= 0 ? DateWib.ymd(v) : DateWib.iso(v);
  }
  /** All rows as objects; each has _row (1-based sheet row). */
  function readAll(name) {
    const all = sheet_(name).getDataRange().getValues(); // one call for headers + rows
    const hs = all[0].map(String);
    return all.slice(1).map((vals, i) => {
      const o = { _row: i + 2 };
      hs.forEach((h, j) => { if (h) o[h] = cell_(h, vals[j]); });
      return o;
    });
  }
  function toCell_(v) {
    if (v === true) return true;
    if (v === false) return false;
    if (v === null || v === undefined) return '';
    return typeof v === 'string' && v[0] === '=' ? "'" + v : v; // never a formula
  }
  /** Strings go into plain-text cells, so "2026-12-22" and "18:40" are not turned into Date cells. */
  const format_ = (v) => (typeof v === 'string' && v !== '' ? '@' : 'General');
  /** Append objects in header order (unknown keys ignored). */
  function append(name, objs) {
    if (!objs.length) return;
    const sh = sheet_(name);
    const hs = headers(name);
    const values = objs.map((o) => hs.map((h) => toCell_(o[h])));
    const first = sh.getLastRow() + 1;
    const short = first + values.length - 1 - sh.getMaxRows();
    if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short + 200);
    sh.getRange(first, 1, values.length, hs.length).setNumberFormats(values.map((r) => r.map(format_))).setValues(values);
  }
  /** Set fields on the rows whose keyCol == key (re-reads, so manual edits are respected). list = [{key, patch}]; @return the rows, null where missing */
  function updateMany(name, keyCol, list) {
    const rows = readAll(name);
    const sh = sheet_(name);
    const hs = headers(name);
    return list.map(({ key, patch }) => {
      const row = rows.find((r) => String(r[keyCol]) === String(key));
      if (!row) return null;
      Object.keys(patch).forEach((k) => {
        const c = hs.indexOf(k);
        if (c < 0) return;
        const v = toCell_(patch[k]);
        sh.getRange(row._row, c + 1).setNumberFormat(format_(v)).setValue(v);
      });
      return Object.assign(row, patch);
    });
  }
  const updateBy = (name, keyCol, key, patch) => updateMany(name, keyCol, [{ key, patch }])[0];
  return { headers, readAll, append, updateBy, updateMany };
})();
