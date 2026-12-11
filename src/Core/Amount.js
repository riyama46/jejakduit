/**
 * Amount: parse Rupiah amounts from free text and bank emails into integer IDR.
 * Pure module (no Google APIs).
 */
const Amount = (() => {
  const MULT = { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6 };
  const RE = /^(?:rp\.?|idr)?\s*(\d[\d.,]*)\s*(rb|ribu|k|jt|juta)?$/i;

  /** Turn "18.000" / "32,000.00" / "18,5" into a JS number. */
  function toNumber_(s) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      const decSep = lastDot > lastComma ? '.' : ',';
      const thouSep = decSep === '.' ? ',' : '.';
      return Number(s.split(thouSep).join('').replace(decSep, '.'));
    }
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
    if (!sep) return Number(s);
    const parts = s.split(sep);
    const thousands = parts.length > 1 && parts[0].length >= 1 && parts[0].length <= 3 &&
      parts.slice(1).every((p) => p.length === 3);
    if (thousands) return Number(parts.join(''));
    if (parts.length === 2) return Number(parts[0] + '.' + parts[1]);
    return NaN;
  }

  /**
   * Parse one amount expression.
   * @param {string} input e.g. "18rb", "Rp 18.000,00", "IDR 32,000.00"
   * @return {{amount:number, suspicious:boolean}|null}
   */
  function parse(input) {
    if (input === null || input === undefined) return null;
    const m = String(input).trim().match(RE);
    if (!m) return null;
    const n = toNumber_(m[1].replace(/[.,]$/, ''));
    if (!isFinite(n)) return null;
    const amount = Math.round(n * (m[2] ? MULT[m[2].toLowerCase()] : 1));
    if (!(amount > 0)) return null;
    return { amount, suspicious: amount < 1000 };
  }

  /** True when a single token looks like an amount. */
  function isAmountToken(token) {
    return parse(token) !== null;
  }

  return { parse, isAmountToken };
})();

if (typeof module !== 'undefined') module.exports = { Amount };
