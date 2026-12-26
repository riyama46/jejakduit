/**
 * PdfDoc: what the AI read from a PDF -> lines the Mutasi flow understands, plus the checks that
 * catch a misread (period, balance). Pure module.
 * head = OpenAI.parsePdfHead; rows = OpenAI.parsePdfPages rows {d, m, y, t, a, dir, desc, who, ok}.
 */
const PdfDoc = (() => {
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const MAX_BYTES = 8 * 1024 * 1024;
  const MAX_PAGES = 15;
  /** A row may be posted a few days after it happened (weekend), so it can fall just before the period. */
  const EARLY_DAYS = 7;
  const YMD = /^\d{4}-\d{2}-\d{2}$/;

  function find_(bytes, word, from, to) {
    const w = word.split('').map((c) => c.charCodeAt(0));
    const end = Math.min(to === undefined ? bytes.length : to, bytes.length) - w.length;
    for (let i = from || 0; i <= end; i++) {
      let j = 0;
      while (j < w.length && bytes[i + j] === w[j]) j++;
      if (j === w.length) return i;
    }
    return -1;
  }
  const isPdf = (bytes) => find_(bytes, '%PDF-', 0, 1024) >= 0;
  /** Password-protected PDFs name their encryption in the trailer, which is never compressed. */
  const isLocked = (bytes) => find_(bytes, '/Encrypt') >= 0;

  const pad_ = (n) => String(n).padStart(2, '0');
  /** Day + month -> the date inside [from - 7 days, to]; '' when it is not in the period. */
  function inPeriod_(d, m, from, to) {
    const lo = D().addDays(from, -EARLY_DAYS);
    for (let y = Number(to.slice(0, 4)); y >= Number(lo.slice(0, 4)); y--) {
      const s = `${y}-${pad_(m)}-${pad_(d)}`;
      if (s >= lo && s <= to && D().addDays(s, 0) === s) return s;
    }
    return '';
  }

  /** BCA posts weekend card/QR payments on the next working day and prints the real day: "TGL: 14/11", "1411/FTFVA/". */
  function printedDay_(desc) {
    const m = String(desc || '').match(/\bTGL\s*:?\s*(\d{2})\/?(\d{2})\b/i) || String(desc || '').match(/\b(\d{2})(\d{2})\/FT[A-Z]{2,}\b/);
    return m ? { d: Number(m[1]), m: Number(m[2]) } : null;
  }

  /** {from, to} when the PDF prints a usable period, else null. */
  function period(head) {
    const ok = head && YMD.test(head.period_from || '') && YMD.test(head.period_to || '') && head.period_from <= head.period_to
      && D().diffDays(head.period_to, head.period_from) <= 370;
    return ok ? { from: head.period_from, to: head.period_to } : null;
  }

  /** AI rows -> lines of a Mutasi doc. A row outside the printed period is a misread: marked unreadable. */
  function lines(head, rows) {
    const p = period(head);
    return (rows || []).map((r) => {
      let day = r.d; let month = r.m; let year = r.y; let readable = r.ok !== false && !!(r.d && r.m);
      if (p && readable) {
        const real = head.doc_kind === 'statement' && printedDay_(r.desc);
        const s = (real && inPeriod_(real.d, real.m, p.from, p.to)) || inPeriod_(r.d, r.m, p.from, p.to);
        if (s) [year, month, day] = s.split('-').map(Number); else readable = false;
      }
      return {
        day, month, year: year || null, time: r.t || '', amount: r.a, direction: r.dir === 'in' ? 'in' : 'out', description: r.desc || '',
        counterparty: r.who || '', ref_no: '', pending: false, readable, raw: [r.d && r.m ? `${r.d}/${r.m}` : '', r.desc, r.a].filter(Boolean).join(' ').slice(0, 80),
      };
    });
  }

  /**
   * Do the rows add up to what the statement prints? Totals or balances agreeing is enough: the AI sometimes
   * swaps total in and total out. Cents are rounded per row, so up to Rp1 per row may differ.
   * @return {{state:'ok'|'off'|'unknown', diff:number}}
   */
  function balance(head, rows) {
    const sum = { in: 0, out: 0 };
    (rows || []).forEach((r) => { if (Number.isInteger(r.a)) sum[r.dir === 'in' ? 'in' : 'out'] += r.a; });
    const num = (v) => typeof v === 'number' && isFinite(v);
    const diffs = [];
    if (num(head.total_in) && num(head.total_out)) diffs.push(Math.max(Math.abs(sum.in - head.total_in), Math.abs(sum.out - head.total_out)));
    if (num(head.opening) && num(head.closing)) diffs.push(Math.abs(head.opening + sum.in - sum.out - head.closing));
    if (!diffs.length) return { state: 'unknown', diff: 0 };
    const diff = Math.round(Math.min(...diffs));
    return { state: diff <= Math.max(1, (rows || []).length) ? 'ok' : 'off', diff };
  }

  /** Rows as short arrays: a month has to fit in one Pending cell (50.000 characters). */
  const pack = (rows) => (rows || []).map((r) => [r.d, r.m, r.y, r.t || '', r.a, r.dir === 'in' ? 1 : 0, String(r.desc || '').slice(0, 120), String(r.who || '').slice(0, 60), r.ok === false ? 0 : 1]);
  const unpack = (packed) => (packed || []).map((x) => ({ d: x[0], m: x[1], y: x[2], t: x[3], a: x[4], dir: x[5] ? 'in' : 'out', desc: x[6], who: x[7], ok: !!x[8] }));

  return { isPdf, isLocked, period, lines, balance, pack, unpack, MAX_BYTES, MAX_PAGES };
})();

if (typeof module !== 'undefined') module.exports = { PdfDoc };
