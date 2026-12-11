/**
 * FastPath: parse simple expense messages without AI (DEC-008).
 * Pattern per item: "<kata-kata> <nominal>[ <akun>]", items split by comma / "dan" / "sama" / newline.
 * Returns null whenever anything is not simple, so the caller falls back to the LLM. Pure module.
 */
const FastPath = (() => {
  const amount_ = () => (typeof Amount !== 'undefined' ? Amount : require('./Amount.js').Amount);
  const date_ = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const MAX_ITEMS = 15;
  const ACCOUNTS = [
    [/\bkoperasi(?: ssr)?\b/i, 'Koperasi SSR'],
    [/\b(cash|tunai)\b/i, 'Cash'],
    [/\bbca\b/i, 'BCA'],
    [/\bbni\b/i, 'BNI'],
    [/\bjago\b/i, 'Jago'],
  ];
  const NOT_EXPENSE = /\b(gaji|salary|terima|diterima|dapat|dapet|masuk|refund|transfer|tf|trf|tarik|withdraw|pindah|kirim ke|bonus|thr)\b/i;
  const ACCOUNT_SUFFIX = /\s+(?:(?:pakai|pake|pkai|via|lewat|dari)\s+)?(koperasi ssr|koperasi|cash|tunai|bca|bni|jago)$/i;
  const AMOUNT_SUFFIX = /\s+((?:rp\.?|idr)?\s*\d[\d.,]*\s*(?:rb|ribu|k|jt|juta)?)$/i;

  /** Account name mentioned anywhere in the text, or null. */
  function detectAccount(text) {
    const hit = ACCOUNTS.find(([re]) => re.test(String(text || '')));
    return hit ? hit[1] : null;
  }

  function segment_(seg) {
    let s = seg.trim().replace(/\s+/g, ' ');
    let account = null;
    const am = s.match(ACCOUNT_SUFFIX);
    if (am) { account = detectAccount(am[1]); s = s.slice(0, am.index); }
    const m = s.match(AMOUNT_SUFFIX);
    if (!m) return null;
    const parsed = amount_().parse(m[1]);
    const desc = s.slice(0, m.index).trim();
    if (!parsed || !/[a-z]/i.test(desc) || desc.split(' ').length > 5) return null;
    if (NOT_EXPENSE.test(desc)) return null;
    if (detectAccount(desc)) return null; // account in the middle: not simple
    return { desc, amount: parsed.amount, suspicious: parsed.suspicious, account };
  }

  /**
   * @param {string} text
   * @return {{items:{desc:string, amount:number, suspicious:boolean, account:string|null}[], truncated:boolean}|null}
   */
  function parse(text) {
    let t = String(text || '').trim();
    if (!t || t.length > 1000) return null;
    const rel = date_().relative(t, new Date());
    if (rel && rel.matched) t = t.replace(new RegExp(rel.matched.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
    const segs = t.split(/,(?!\d)|;|\n|\s+(?:dan|sama|&)\s+/i).map((x) => x.trim()).filter(Boolean);
    if (!segs.length) return null;
    const items = [];
    for (const seg of segs) {
      const it = segment_(seg);
      if (!it) return null;
      items.push(it);
    }
    return { items: items.slice(0, MAX_ITEMS), truncated: items.length > MAX_ITEMS };
  }

  return { parse, detectAccount, MAX_ITEMS };
})();

if (typeof module !== 'undefined') module.exports = { FastPath };
