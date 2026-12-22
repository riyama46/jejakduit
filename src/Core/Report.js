/**
 * Report: numbers behind /summary, /balance and CashCheck (APP_FLOW Flow: Commands, CashCheck). Pure.
 */
const Report = (() => {
  const TOP = 8;
  const BIG_CASH_DIFF = 200000;
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  const num_ = (v) => Math.round(Number(v) || 0);

  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);

  /**
   * '' -> month of today; 'YYYY-MM' / 'YYYY-M' -> 'YYYY-MM'; 'nov', 'november 2025', 'bulan lalu' work too
   * (a name without a year = the latest such month). Anything else -> null.
   */
  function monthArg(arg, today) {
    const s = String(arg || '').trim();
    if (!s) return String(today).slice(0, 7);
    const y = Number(String(today).slice(0, 4)); const mo = Number(String(today).slice(5, 7));
    const ym_ = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
    if (/^(lalu|bulan (lalu|kemar[ei]n))$/i.test(s)) return mo === 1 ? ym_(y - 1, 12) : ym_(y, mo - 1);
    if (/^bulan ini$/i.test(s)) return ym_(y, mo);
    const named = s.match(/^([a-z]{3,9})(?:\s+(\d{4}))?$/i);
    const mi = named && D().monthIndex(named[1]);
    if (mi) return ym_(named[2] ? Number(named[2]) : mi > mo ? y - 1 : y, mi);
    const m = s.match(/^(\d{4})-(\d{1,2})$/);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
    return `${m[1]}-${m[2].padStart(2, '0')}`;
  }

  /**
   * Month summary: ok rows only, transfers excluded.
   * @return {{expense:number, income:number, byCategory:{category_id,amount}[], rest:{count,amount}, count:number}}
   */
  function summarize(rows, ym) {
    let expense = 0; let income = 0; let count = 0;
    const per = {};
    rows.forEach((r) => {
      if (r.status !== 'ok' || String(r.txn_date).slice(0, 7) !== ym) return;
      const amt = num_(r.amount);
      if (r.type === 'expense') {
        expense += amt; count++;
        const k = r.category_id || 'others';
        per[k] = (per[k] || 0) + amt;
      } else if (r.type === 'income') { income += amt; count++; }
    });
    const sorted = Object.keys(per).map((k) => ({ category_id: k, amount: per[k] })).sort((a, b) => b.amount - a.amount);
    const tail = sorted.slice(TOP);
    return { expense, income, byCategory: sorted.slice(0, TOP), rest: { count: tail.length, amount: tail.reduce((s, x) => s + x.amount, 0) }, count };
  }

  /** Accounts rows -> liquid / non-liquid lists with totals (balances come from the Sheet formula). */
  function balances(accounts) {
    const out = { liquid: [], nonLiquid: [], liquidTotal: 0, nonLiquidTotal: 0 };
    accounts.forEach((a) => {
      if (!a.account) return;
      const item = { account: String(a.account), balance: num_(a.balance) };
      if (truthy_(a.liquid)) { out.liquid.push(item); out.liquidTotal += item.balance; } else { out.nonLiquid.push(item); out.nonLiquidTotal += item.balance; }
    });
    return out;
  }

  /** diff = recorded − counted. > 0 -> expense, < 0 -> income; big when |diff| > Rp200.000. */
  function cashDiff(recorded, counted) {
    const diff = num_(recorded) - num_(counted);
    return { diff, type: diff > 0 ? 'expense' : diff < 0 ? 'income' : null, amount: Math.abs(diff), big: Math.abs(diff) > BIG_CASH_DIFF };
  }

  return { monthArg, summarize, balances, cashDiff, BIG_CASH_DIFF };
})();

if (typeof module !== 'undefined') module.exports = { Report };
