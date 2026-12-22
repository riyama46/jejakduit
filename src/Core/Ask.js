/**
 * Ask: numbers behind questions in plain language ("minggu ini habis berapa buat makan?").
 * The AI only turns the question into a query; every figure is computed here from the rows. Pure module.
 */
const Ask = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const R = () => (typeof Recap !== 'undefined' ? Recap : require('./Recap.js').Recap);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('./Nature.js').Nature);
  const PERIODS = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'last_7_days', 'last_30_days', 'all', 'custom'];
  const METRICS = ['spent', 'earned', 'list', 'balance', 'review'];
  const ymd_ = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s));
  const words_ = (s) => String(s || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  /** @return {{period:string, from:string, to:string}|null} null = the period cannot be read. */
  function range(period, today, from, to) {
    const add = (n) => D().addDays(today, n);
    const month = today.slice(0, 8) + '01';
    const out = (f, t) => ({ period, from: f, to: t });
    switch (period) {
      case 'today': return out(today, today);
      case 'yesterday': return out(add(-1), add(-1));
      case 'this_week': return out(R().weekOf(today).start, today);
      case 'last_week': return out(R().weekOf(add(-7)).start, R().weekOf(add(-7)).end);
      case 'this_month': return out(month, today);
      case 'last_month': { const end = D().addDays(month, -1); return out(end.slice(0, 8) + '01', end); }
      case 'this_year': return out(today.slice(0, 4) + '-01-01', today);
      case 'last_7_days': return out(add(-6), today);
      case 'last_30_days': return out(add(-29), today);
      case 'all': return out('0000-00-00', today);
      case 'custom': return ymd_(from) && ymd_(to) && from <= to ? out(from, to) : null;
      default: return null;
    }
  }

  /**
   * Clean a query from the AI. Unknown accounts/categories make it unanswerable rather than silently broader.
   * @return {Object|null}
   */
  function normalize(q, ctx, today) {
    if (!q || METRICS.indexOf(q.metric) < 0) return null;
    const ids = q.category_ids || [];
    const known = ids.filter((id) => ctx.categories.some((c) => c.id === id));
    if (known.length !== ids.length) return null;
    if (q.account && ctx.accounts.indexOf(q.account) < 0) return null;
    if (q.nature && (!NT().valid(q.nature) || q.metric === 'earned')) return null; // only spending has a label
    const r = range(q.period || 'this_month', today, q.from, q.to);
    if (!r) return null;
    return {
      metric: q.metric, range: r, compare: q.compare_to ? range(q.compare_to, today, q.compare_from, q.compare_to_date) : null,
      category_ids: known, search: words_(q.search), account: q.account || '', nature: q.nature || '',
    };
  }

  // "bulan lalu want habis berapa?" is a whole question; "kalau bulan lalu?" leans on the one before.
  const MONTH = 'jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|jun[i]?|jul[i]?|agu(?:stus)?|sep(?:t|tember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?';
  const PERIOD = new RegExp(`\\b(?:hari|minggu|bulan|tahun|kemarin|semalam|${MONTH})\\b`);
  const ASKS = /\b(?:berapa|brp|total|habis|abis)\b/;
  const LEANS = /\b(?:kalau|kalo|klo|terus|trus)\b/;
  const FILLER = new RegExp(`\\b(?:hari|minggu|bulan|tahun|ini|lalu|kemarin|semalam|tadi|need|want|kebutuhan|keinginan|berapa|brp|total|totalnya|habis|abis|pengeluaran|keluar|uang|duit|aku|gue|saya|udah|sudah|yang|yg|buat|untuk|di|dan|sama|label|aja|sih|ya|dong|coba|tolong|cek|semua|\\d+|${MONTH})\\b`, 'g');

  /**
   * Hold the AI's query against the words Pal wrote: it tends to carry a category over from the previous question,
   * and to read "makan" as need.
   * @param {Object} q raw query  @param {string} text the message  @param {{queries:Object[]}|null} last previous question
   */
  function ground(q, text, last) {
    const t = words_(text);
    const whole = PERIOD.test(t) && ASKS.test(t) && !LEANS.test(t);
    const out = Object.assign({}, q);
    const carried = !whole && ((last && last.queries) || []).some((x) => x.nature === q.nature);
    if (q.nature && !NT().stated(text) && !carried) out.nature = null;
    if (whole && !t.replace(FILLER, '').trim()) Object.assign(out, { category_ids: [], search: null, account: null });
    return out;
  }

  /** Rows that answer q in a range. nature overrides q.nature; 'none' = spending without a label. Transfers only appear in lists. */
  function select(rows, q, r, nature) {
    const label = nature === undefined ? q.nature : nature;
    return rows.filter((x) => {
      const day = String(x.txn_date).slice(0, 10);
      if (x.status !== 'ok' || day < r.from || day > r.to) return false;
      if (q.metric === 'spent' && x.type !== 'expense') return false;
      if (q.metric === 'earned' && x.type !== 'income') return false;
      if (label && (x.type !== 'expense' || (label === 'none' ? NT().valid(x.nature) : x.nature !== label))) return false;
      if (q.category_ids.length && q.category_ids.indexOf(x.category_id || 'others') < 0) return false;
      if (q.account && x.account !== q.account && x.to_account !== q.account) return false;
      return !q.search || ` ${words_([x.note, x.merchant].join(' '))} `.indexOf(` ${q.search}`) >= 0;
    });
  }

  const sum_ = (rows) => rows.reduce((s, x) => s + Math.round(Number(x.amount) || 0), 0);

  /** @return {{total:number, count:number, rows:Object[], byCategory:{category_id,amount}[], compareTotal:number|null, unlabelled:{total:number, count:number}}} rows newest first */
  function run(rows, q) {
    const hit = select(rows, q, q.range);
    const bare = q.nature ? select(rows, q, q.range, 'none') : [];
    const per = {};
    hit.forEach((x) => { if (x.type !== 'transfer') { const k = x.category_id || 'others'; per[k] = (per[k] || 0) + Math.round(Number(x.amount) || 0); } });
    const key = (x) => String(x.txn_date).slice(0, 10) + (x.txn_time || '') + x.id;
    return {
      total: sum_(hit), count: hit.length, unlabelled: { total: sum_(bare), count: bare.length },
      rows: hit.slice().sort((a, b) => (key(a) < key(b) ? 1 : -1)),
      byCategory: Object.keys(per).map((k) => ({ category_id: k, amount: per[k] })).sort((a, b) => b.amount - a.amount),
      compareTotal: q.compare ? sum_(select(rows, q, q.compare)) : null,
    };
  }

  return { range, ground, normalize, run, PERIODS, METRICS };
})();

if (typeof module !== 'undefined') module.exports = { Ask };
