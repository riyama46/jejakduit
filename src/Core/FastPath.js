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
  // "kopi 18rb gopay", "kopi 18rb pakai dana" (bare "dana" also means fund, so it needs the verb)
  const EWALLET_SUFFIX = /\s+(?:(?:pakai|pake|pkai|via|lewat|bayar)\s+(gopay|shopee ?pay|ovo|dana)|(gopay|shopee ?pay|ovo))$/i;
  const EWALLET_NAME = { gopay: 'GoPay', shopeepay: 'ShopeePay', ovo: 'OVO', dana: 'DANA' };
  const TOP_UP = /\b(top ?up|isi|saldo)\b/i;
  const AMOUNT_SUFFIX = /\s+((?:rp\.?|idr)?\s*\d[\d.,]*\s*(?:rb|ribu|k|jt|juta)?)$/i;

  const PREFIX_AMOUNT = /^((?:rp\.?|idr)?\s*\d[\d.,]*\s*(?:rb|ribu|k|jt|juta)?)\s+(.+)$/i;
  const NUMBER_WORD = /\d|ribu|rebu|juta|ratus|puluh|belas|perak|goceng|seceng|ceceng|noceng|cepe|gope|ceban|noban|goban|gocap|jigo|pego|\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sebelas)\b/i;

  /** False when the text has no number in digits or words: no amount to find, so no AI call needed. */
  function mentionsNumber(text) { return NUMBER_WORD.test(String(text || '')); }

  /** Account name mentioned anywhere in the text, or null. */
  function detectAccount(text) {
    const hit = ACCOUNTS.find(([re]) => re.test(String(text || '')));
    return hit ? hit[1] : null;
  }

  /** 'gopay' -> 'GoPay'; '' when it is not a known e-wallet. */
  const ewalletName = (s) => EWALLET_NAME[String(s || '').toLowerCase().replace(/ /g, '')] || '';

  function segment_(seg) {
    let s = seg.trim().replace(/\s+/g, ' ');
    let account = null;
    let ewallet = '';
    const ew = !TOP_UP.test(s) && s.match(EWALLET_SUFFIX);
    if (ew) { ewallet = ewalletName(ew[1] || ew[2]); s = s.slice(0, ew.index); }
    const am = !ew && s.match(ACCOUNT_SUFFIX);
    if (am) { account = detectAccount(am[1]); s = s.slice(0, am.index); }
    let m = s.match(AMOUNT_SUFFIX);
    let desc = m && s.slice(0, m.index).trim();
    if (!m) { // "18rb kopi": only when the number is clearly money ("2 kopi" is a count)
      m = s.match(PREFIX_AMOUNT);
      const p = m && amount_().parse(m[1]);
      if (!p || p.suspicious || /\d/.test(m[2])) return null;
      desc = m[2].trim();
    }
    const parsed = amount_().parse(m[1]);
    if (!parsed || !/[a-z]/i.test(desc) || desc.split(' ').length > 5) return null;
    if (NOT_EXPENSE.test(desc)) return null;
    if (detectAccount(desc)) return null; // account in the middle: not simple
    return Object.assign({ desc, amount: parsed.amount, suspicious: parsed.suspicious, account }, ewallet ? { ewallet } : {});
  }

  /**
   * Dates are read per item: a date phrase counts for its own item and the ones after it; a phrase at
   * the very end of the message counts for all items. dateText = the phrase ('' = none).
   * @param {string} text
   * @return {{items:{desc:string, amount:number, suspicious:boolean, account:string|null, dateText:string}[], truncated:boolean}|null}
   */
  function parse(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 1000) return null;
    const segs = t.split(/,(?!\d)|;|\n|\s+(?:dan|sama|&)\s+/i).map((x) => x.trim()).filter(Boolean);
    if (!segs.length) return null;
    const items = [];
    let dateText = '';
    let trailing = false;
    for (let seg of segs) {
      const rel = date_().relative(seg, new Date());
      if (rel) {
        const at = seg.toLowerCase().indexOf(rel.matched);
        trailing = !dateText && items.length > 0 && at + rel.matched.length === seg.length;
        dateText = rel.matched;
        seg = (seg.slice(0, at) + ' ' + seg.slice(at + rel.matched.length)).trim();
        if (!seg) continue;
      } else trailing = false;
      const it = segment_(seg);
      if (!it) return null;
      items.push(Object.assign(it, { dateText }));
    }
    if (!items.length) return null;
    if (trailing) items.forEach((it) => { it.dateText = dateText; });
    return { items: items.slice(0, MAX_ITEMS), truncated: items.length > MAX_ITEMS };
  }

  return { parse, detectAccount, mentionsNumber, ewalletName, MAX_ITEMS };
})();

if (typeof module !== 'undefined') module.exports = { FastPath };
