/**
 * BcaStatement: text of a BCA e-statement PDF ("REKENING TAHAPAN") -> what PdfEntry otherwise gets from
 * the AI: {head, rows}. Nothing is guessed: the rows must reproduce the printed totals, counts and every
 * printed balance to the cent, otherwise the answer is null. Pure module.
 */
const BcaStatement = (() => {
  const MONTHS = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];
  /** Where each column starts (points from the left). */
  const COL = { type: 80, detail: 190, branch: 300, amount: 340, balance: 460 };
  const MONEY = /^\d{1,3}(,\d{3})*\.\d{2}$/;
  const BANK_CODE = { '009': 'BNI', 542: 'JAGO' };
  const SWITCHING_FEE = 650000;
  /** Lines that say nothing to Pal: codes, account, card and phone numbers, the amount again, the app's name. */
  const NOISE = [/^-*$/, /^QRC? ?\d+$/i, /^\d{4}\/FT[A-Z]+\/\w+$/, /^[\d.,-]+$/, /^\d{8,}\/\w$/, /^(?=.*\d)[\dA-F]{10,}$/, /^\/?MYBCA\b.*$/i];

  const cents_ = (s) => Number(s.replace(/[,.]/g, ''));
  const squash_ = (s) => s.toUpperCase().replace(/[^A-Z]/g, '');
  const rupiah_ = (c) => Math.round(c / 100);

  /** pages = text pieces {x, y, s} per page (PdfFile.text). */
  function parse(pages) {
    const top = pages[0] || [];
    const at = (label) => top.find((t) => t.s === label);
    const beside = (label) => { const l = at(label); const v = l && top.filter((t) => Math.abs(t.y - l.y) < 2 && t.x > l.x && t.s !== ':').sort((a, b) => a.x - b.x)[0]; return v ? v.s : ''; };
    const number = at('NO. REKENING');
    const period = beside('PERIODE').match(/^([A-Z]+) (\d{4})$/);
    const month = period ? MONTHS.indexOf(period[1]) + 1 : 0;
    if (!number || !month || beside('MATA UANG') !== 'IDR' || !top.some((t) => /^REKENING /.test(t.s))) return null;
    const holder = (top.filter((t) => t.x < number.x && t.y <= number.y + 5).sort((a, b) => b.y - a.y)[0] || { s: '' }).s;

    const entries = []; const totals = {};
    pages.forEach((page) => {
      const head = page.find((t) => t.s === 'KETERANGAN');
      if (!head) return;
      const lines = [];
      page.filter((t) => t.y < head.y - 2).sort((a, b) => b.y - a.y || a.x - b.x).forEach((t) => {
        const l = lines[lines.length - 1];
        if (l && l[0].y - t.y < 2) l.push(t); else lines.push([t]);
      });
      lines.forEach((line) => {
        line.sort((a, b) => a.x - b.x);
        const total = line[0].s.match(/^(SALDO AWAL|SALDO AKHIR|MUTASI CR|MUTASI DB)$/);
        if (total) { totals[total[1]] = line.slice(1).map((t) => t.s).filter((s) => s !== ':'); return; }
        const cell = (from, to) => line.filter((t) => t.x >= from && t.x < to).map((t) => t.s);
        const date = cell(0, COL.type).join('').match(/^(\d{2})\/(\d{2})$/);
        if (date) entries.push({ d: Number(date[1]), m: Number(date[2]), type: [], detail: [], money: [], balance: null });
        const e = entries[entries.length - 1];
        if (!e) return;
        e.type.push(...cell(COL.type, COL.detail)); e.detail.push(...cell(COL.detail, COL.branch));
        if (date) { e.money = cell(COL.amount, COL.balance); e.balance = cell(COL.balance, Infinity)[0] || null; }
      });
    });

    const opening = entries.shift();
    if (!opening || opening.type[0] !== 'SALDO AWAL' || !opening.balance || !adds_(entries, cents_(opening.balance), totals)) return null;
    const pad = (n) => String(n).padStart(2, '0');
    const year = Number(period[2]);
    const money = (k) => cents_(totals[k][0]) / 100;
    return {
      head: {
        doc_kind: 'statement', bank: 'BCA', currency: 'IDR', page_count: pages.length,
        period_from: `${year}-${pad(month)}-01`, period_to: `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`,
        opening: money('SALDO AWAL'), closing: money('SALDO AKHIR'), total_in: money('MUTASI CR'), total_out: money('MUTASI DB'),
      },
      rows: entries.map((e) => row_(e, holder)),
    };
  }

  function adds_(entries, opening, totals) {
    if (['SALDO AWAL', 'SALDO AKHIR', 'MUTASI CR', 'MUTASI DB'].some((k) => !totals[k] || !MONEY.test(totals[k][0]))) return false;
    const sum = { CR: 0, DB: 0 }; const count = { CR: 0, DB: 0 };
    let balance = opening;
    const ok = entries.every((e) => {
      if (!MONEY.test(e.money[0] || '') || (e.money[1] && e.money[1] !== 'DB')) return false;
      e.cents = cents_(e.money[0]); e.out = e.money[1] === 'DB';
      const k = e.out ? 'DB' : 'CR';
      sum[k] += e.cents; count[k]++;
      balance += e.out ? -e.cents : e.cents;
      return !e.balance || cents_(e.balance.replace('-', '')) === Math.abs(balance);
    });
    return ok && opening === cents_(totals['SALDO AWAL'][0]) && balance === cents_(totals['SALDO AKHIR'][0])
      && ['CR', 'DB'].every((k) => sum[k] === cents_(totals['MUTASI ' + k][0]) && count[k] === Number(totals['MUTASI ' + k][1]));
  }

  function row_(e, holder) {
    const all = e.detail.join(' ');
    // Weekend payments are posted on the next working day; the real day is printed in the text.
    const real = all.match(/\bTGL: ?(\d{2})\/(\d{2})/) || all.match(/(?:^| )(\d{2})(\d{2})\/FT[A-Z]+\//);
    const type = e.type.filter((s) => !/^TANGGAL ?:/.test(s)).join(' ').replace(/^BIAYA ADM$/, 'BIAYA ADMIN');
    const row = { d: real ? Number(real[1]) : e.d, m: real ? Number(real[2]) : e.m, y: null, t: null, a: rupiah_(e.cents), dir: e.out ? 'out' : 'in', desc: type, who: '', ok: true };
    const to = all.match(/\bKE (\d{3})\b/);
    const bank = to ? ' KE ' + (BANK_CODE[to[1]] || 'BANK ' + to[1]) : '';
    if (/BIAYA TXN/.test(all) || (/^SWITCHING/.test(type) && e.cents === SWITCHING_FEE)) return Object.assign(row, { desc: 'BIAYA TRANSFER' + bank });

    const shop = e.detail.map((s) => s.match(/^\d+\.\d{2}(\D.*)$/)).find(Boolean);
    const words = e.detail.filter((s) => !/^TGL:/.test(s) && !/\bKE( \d{3})?$/.test(s) && !NOISE.some((r) => r.test(s)))
      .map((s) => s.replace(/^\d+\.\d{2}(?=\D)/, '').replace(/^\d{5}\//, '').replace(/^KPPR$/, 'KPR').trim());
    if (shop) row.who = shop[1].trim();
    else if (!/^PEMBAYARAN/.test(type)) row.who = words[words.length - 1] || '';
    // BCA cuts names at 18 characters; the holder's own name is printed in full at the top.
    const cut = squash_(row.who);
    if (cut.length >= 10 && squash_(holder).startsWith(cut)) { words[words.length - 1] = holder; row.who = holder; }
    row.desc = [type + bank].concat(words).join(' ');
    return row;
  }

  return { parse };
})();

if (typeof module !== 'undefined') module.exports = { BcaStatement };
