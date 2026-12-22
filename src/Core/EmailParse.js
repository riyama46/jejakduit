/**
 * EmailParse: deterministic parser for bank e-mails (no AI, DEC-004).
 * BCA "Internet Transaction Journal" (QRIS, Virtual Account, transfer) and
 * BNI wondr "Transfer berhasil!". Account/card numbers are never returned. Pure module.
 */
const EmailParse = (() => {
  const amount_ = () => (typeof Amount !== 'undefined' ? Amount : require('./Amount.js').Amount);
  const date_ = () => (typeof DateWib !== 'undefined' ? DateWib : require('./DateWib.js').DateWib);
  const EWALLETS = /\b(GOPAY|SHOPEEPAY|OVO|DANA|LINKAJA)\b/i;

  function decode_(s) {
    return s
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&bull;/gi, '•')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  }

  /**
   * Turn an HTML (or Gmail plain-text "| a | b |") body into rows of non-empty cells.
   * @return {string[][]}
   */
  function htmlToLines(body) {
    let s = String(body || '');
    if (/<[a-z][\s\S]*>/i.test(s)) {
      s = s.replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, '')
        .replace(/\s+/g, ' ') // line breaks in the source mean nothing: BCA puts every cell on its own line
        .replace(/<\/?(tr|table|tbody|p|div|br)\b[^>]*>/gi, '\n')
        .replace(/<\/t[dh]>/gi, ' | ')
        .replace(/<[^>]+>/g, '');
      s = decode_(s);
    }
    return s.split(/\r?\n/)
      .map((line) => line.split('|').map((c) => c.replace(/\s+/g, ' ').trim()).filter((c) => c !== ''))
      .filter((cells) => cells.length);
  }

  /** label(lowercase, no trailing dot/colon) -> value, from "label | : | value" or "label | value" or "label : value". */
  function keyValues_(rows) {
    const kv = {};
    rows.forEach((cells) => {
      let label; let value;
      if (cells.length >= 2) {
        label = cells[0];
        value = cells.slice(1).filter((c) => c !== ':').join(' ').replace(/^:\s*/, '');
      } else {
        const m = cells[0].match(/^([^:]{2,40}?)\s*:\s*(.+)$/);
        if (!m) return;
        label = m[1]; value = m[2];
      }
      const key = label.toLowerCase().replace(/[.:]+$/, '').trim();
      if (value && !(key in kv)) kv[key] = value.trim();
    });
    return kv;
  }

  const fail_ = (bank, reason) => ({ ok: false, bank, reason });
  const money_ = (v) => { const r = v && amount_().parse(v); return r ? r.amount : 0; };
  function base_(bank, kind, when, extra) {
    return Object.assign({
      ok: true, bank, kind, txn_date: when.date, txn_time: when.time, amount: 0, fee: 0, ref_no: '',
      merchant: '', counterparty: '', counterparty_bank: '', company: '', remarks: '', ewallet: false,
    }, extra);
  }

  function parseBca_(rows) {
    const kv = keyValues_(rows);
    if (!kv.status) return fail_('BCA', 'unknown_format');
    if (!/^successful$/i.test(kv.status)) return fail_('BCA', 'not_successful');
    const when = date_().parseBank(kv['transaction date']);
    const ref = kv['reference no'] || '';
    if (!when || !ref) return fail_('BCA', 'unknown_format');
    const txType = kv['transaction type'] || '';
    const trType = kv['transfer type'] || '';
    let out = null;
    if (/qris/i.test(txType)) {
      out = base_('BCA', 'qris', when, { amount: money_(kv['total payment']), merchant: kv['payment to'] || '' });
      if (!out.merchant) return fail_('BCA', 'unknown_format');
    } else if (/^e-?wallet/i.test(txType)) {
      // "e-Wallet - SHOPEEPAY"; Name / Phone No. hold a phone number and are never returned.
      const company = txType.replace(/^e-?wallet\s*-?\s*/i, '');
      out = base_('BCA', 'va', when, { amount: money_(kv.amount || kv['total payment']), fee: money_(kv['admin fee']), company, merchant: company, ewallet: true });
    } else if (/withdraw/i.test(trType)) {
      out = base_('BCA', 'atm', when, { amount: money_(kv.amount) });
    } else if (/virtual account/i.test(trType)) {
      const company = kv['company/product name'] || '';
      out = base_('BCA', 'va', when, { amount: money_(kv['total payment'] || kv['bill total']), company, merchant: company, ewallet: EWALLETS.test(company) });
    } else if (/^transfer to/i.test(trType) && kv['beneficiary name']) {
      out = base_('BCA', 'transfer', when, {
        amount: money_(kv.amount || kv['transfer amount']), fee: money_(kv.fee), counterparty: kv['beneficiary name'],
        counterparty_bank: kv['beneficiary bank'] || trType.replace(/^transfer to\s*/i, ''), merchant: kv['beneficiary name'], remarks: kv.remarks || '',
      });
    }
    if (!out || !out.amount) return fail_('BCA', 'unknown_format');
    out.ref_no = ref;
    return out;
  }

  function parseBni_(rows) {
    const flat = rows.map((cells) => cells.join(' '));
    if (!flat.some((l) => /transfer berhasil/i.test(l))) return fail_('BNI', 'unknown_format');
    const kv = keyValues_(rows);
    const i = flat.findIndex((l) => /^penerima$/i.test(l));
    const name = i >= 0 ? flat[i + 1] || '' : '';
    const bankLine = i >= 0 ? flat[i + 2] || '' : '';
    const bank = (bankLine.split('•')[0] || '').trim();
    const when = date_().parseBank(kv.tanggal, kv.waktu);
    const amount = money_(kv.nominal);
    if (!when || !amount || !name || !kv['reference id']) return fail_('BNI', 'unknown_format');
    return base_('BNI', 'transfer', when, {
      amount, fee: money_(kv['biaya admin']), ref_no: kv['reference id'], merchant: name, counterparty: name, counterparty_bank: bank,
    });
  }

  /**
   * @param {{from:string, subject?:string, body:string}} msg body = HTML or plain text
   * @return {Object} {ok:true, bank, kind, txn_date, txn_time, amount, fee, ref_no, merchant, counterparty, counterparty_bank, company, remarks, ewallet}
   *                  or {ok:false, bank, reason:'not_successful'|'unknown_format'|'unknown_sender'}
   */
  function parse(msg) {
    const from = String(msg.from || '').toLowerCase();
    const rows = htmlToLines(msg.body);
    if (from.indexOf('bca@bca.co.id') >= 0) return parseBca_(rows);
    if (from.indexOf('wondr@bni.co.id') >= 0) return parseBni_(rows);
    return fail_('', 'unknown_sender');
  }

  /** Account holder from the greeting ("Hello BUDI CONTOH," / "Hai, BUDI CONTOH"), '' when absent. */
  function greetingName(body) {
    const flat = htmlToLines(body).map((cells) => cells.join(' '));
    for (let i = 0; i < flat.length; i++) {
      const m = flat[i].match(/^(?:Hello|Hi|Hai|Halo),?\s+([A-Z][A-Z.']*(?: [A-Z][A-Z.']*)+)\s*,?$/);
      if (m) return m[1];
    }
    return '';
  }

  return { parse, htmlToLines, greetingName };
})();

if (typeof module !== 'undefined') module.exports = { EmailParse };
