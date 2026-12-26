/**
 * Classify: turn parsed bank data (email, mutasi line, receipt) into Transactions rows.
 * Owner detection (SelfTransfer), ATM, e-wallet, salary, incoming from others (SplitRefund).
 * Pure module: no Google APIs. Account/card numbers never enter a row.
 */
const Classify = (() => {
  const CAT = () => (typeof Categorize !== 'undefined' ? Categorize : require('./Categorize.js').Categorize);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('./Nature.js').Nature);
  const EWALLET = /\b(GOPAY|SHOPEEPAY|OVO|DANA|LINKAJA)\b/i;
  const EWALLET_NAME = { GOPAY: 'GoPay', SHOPEEPAY: 'ShopeePay', OVO: 'OVO', DANA: 'DANA', LINKAJA: 'LinkAja' };
  const ATM = /\b(tarik tunai|tartun|atm|cash withdrawal|penarikan tunai)\b/i;

  /** Every Transactions column with its empty value (TECH_SPEC §4). */
  function blankRow() {
    return {
      inbox_update_id: '', batch_id: '', created_at: '', txn_date: '', txn_time: '', type: 'expense', amount: 0,
      account: '', to_account: '', category_id: '', nature: '', merchant: '', note: '', items: 0, receipt_total: '',
      irregular: false, source: '', recurring_id: '', raw_input: '', tg_file_id: '', confidence: 1, status: 'ok',
      ref_no: '', verified: false, verified_at: '', verified_by: '', flag: '', email_msg_id: '',
    };
  }

  /** State.owner_name_patterns (JSON array of regex strings) -> array. */
  function ownerPatterns(stateValue) {
    try { const a = JSON.parse(stateValue || '[]'); return Array.isArray(a) ? a.filter(Boolean).map(String) : []; } catch (e) { return []; }
  }

  /**
   * Full name -> [name, masked name]. BCA masks and cuts names in mutasi: "BUDI CONTOH PRATAMA" shows up
   * as "BUDX CONXXX" or "R BUDX CONXXX P" (one-letter title in front, later words cut to an initial).
   */
  function patternsForName(name) {
    const words = String(name || '').toUpperCase().trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[^A-Z']/g, '.'));
    if (!words.length) return [];
    if (words.length === 1) return [words[0]];
    const masked = words.slice(0, 2).map((w) => (w.length > 3 ? w.slice(0, 3) + 'X+' : w)).join(' ');
    const rest = words.slice(2).reduceRight((tail, w) => `(?: ${w[0]}[A-Z]*${tail})?`, '');
    return [words.join(' '), `(?:[A-Z] )?${masked}${rest}`];
  }

  /** Banks sometimes drop a space in a name ("BUDICONTOH PRATAMA"): each space in a pattern is optional. */
  const loose_ = (p) => String(p).replace(/ (?![+*?{])/g, ' ?');

  /** True when name fully matches one of Pal's name patterns (case-insensitive, bank masking allowed by the pattern). */
  function isOwner(name, patterns) {
    const n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n) return false;
    return (patterns || []).some((p) => {
      try { return new RegExp('^(?:' + loose_(p) + ')$', 'i').test(n); } catch (e) { return false; }
    });
  }

  /** True when the pattern matches anywhere in a longer text (mutasi descriptions). */
  function mentionsOwner(text, patterns) {
    const t = String(text || '').replace(/\s+/g, ' ');
    return (patterns || []).some((p) => {
      try { return new RegExp('(?:^|[^A-Z])(?:' + loose_(p) + ')(?:$|[^A-Z])', 'i').test(t); } catch (e) { return false; }
    });
  }

  /** Bank text -> account name ('BCA' | 'BNI' | 'Jago' | ''). */
  function bankAccount(text) {
    const t = String(text || '').toUpperCase();
    if (/\bJAGO\b/.test(t)) return 'Jago';
    if (/\bBNI\b|NEGARA INDONESIA/.test(t)) return 'BNI';
    if (/\bBCA\b|CENTRAL ASIA/.test(t)) return 'BCA';
    return '';
  }

  /** Destination of a transfer to Pal's own account; '' when unclear (same bank, unknown bank). */
  function selfTarget(bankText, fromAccount) {
    const acc = bankAccount(bankText);
    return acc && acc !== fromAccount ? acc : '';
  }

  function ewalletName(text) {
    const m = String(text || '').match(EWALLET);
    return m ? EWALLET_NAME[m[1].toUpperCase()] : '';
  }

  function categorize_(text, merchant, type, ctx) {
    return CAT().categorize({ text, merchant, type }, { categories: ctx.categories, rules: ctx.rules, locationWords: ctx.locationWords });
  }
  function withCategory_(row, cat) {
    row.category_id = cat.category_id; row.nature = cat.nature; row.flag = cat.flag || '';
    if (cat.type_override === 'income' || cat.type_override === 'expense') row.type = cat.type_override;
    if (cat.type_override === 'transfer') row.category_id = '';
    return row;
  }
  function natureOf_(id, ctx) { return NT().of((ctx.categories || []).find((x) => x.id === id), ''); }

  /**
   * Parsed email (EmailParse ok result) -> rows.
   * ctx = {categories, rules, locationWords, ownerPatterns, nowIso, msgId, subject}
   * @return {{rows:Object[], ask:null|{kind:'self_transfer_target', row:Object}}}
   *   rows = rows to settle (main first, then fee); when ask is set the main row is held in Pending instead.
   */
  function fromEmail(p, ctx) {
    const base = Object.assign(blankRow(), {
      batch_id: 'E' + ctx.msgId, created_at: ctx.nowIso, txn_date: p.txn_date, txn_time: p.txn_time, amount: p.amount,
      account: p.bank, source: 'email', raw_input: ('email:' + (ctx.subject || '')).slice(0, 500), confidence: 1,
      ref_no: p.ref_no, verified: true, verified_at: ctx.nowIso, verified_by: 'email', email_msg_id: ctx.msgId, merchant: p.merchant,
    });
    let main = base;
    let ask = null;
    if (p.kind === 'va' && p.ewallet) {
      const name = ewalletName(p.company) || 'e-wallet';
      main = Object.assign(base, { note: 'Top up ' + name, category_id: 'e-wallet-top-up', nature: natureOf_('e-wallet-top-up', ctx) });
    } else if (p.kind === 'atm') {
      main = Object.assign(base, { type: 'transfer', to_account: 'Cash', merchant: '', note: 'Tarik tunai' });
    } else if (p.kind === 'fee') {
      main = Object.assign(base, { note: ['Biaya saldo kurang', p.remarks].filter(Boolean).join(' · '), category_id: 'bank-fee', nature: natureOf_('bank-fee', ctx) });
    } else if (p.kind === 'card') {
      withCategory_(Object.assign(base, { note: 'Kartu debit ' + p.bank }), categorize_('', '', 'expense', ctx)); // the mail does not name the shop
    } else if (p.kind === 'transfer' && isOwner(p.counterparty, ctx.ownerPatterns)) {
      const to = selfTarget(p.counterparty_bank, p.bank);
      main = Object.assign(base, { type: 'transfer', to_account: to, merchant: '', note: 'Transfer ke rekening sendiri' });
      if (!to) ask = { kind: 'self_transfer_target', row: main };
    } else {
      const note = p.kind === 'transfer' ? ['Transfer ke ' + p.counterparty, p.remarks].filter(Boolean).join(' · ') : '';
      withCategory_(Object.assign(base, { note }), categorize_([p.remarks, p.merchant].filter(Boolean).join(' '), p.merchant, 'expense', ctx));
    }
    const rows = ask ? [] : [main];
    if (p.fee > 0) {
      rows.push(Object.assign({}, base, {
        type: 'expense', to_account: '', amount: p.fee, merchant: '', note: 'Biaya transfer', category_id: 'bank-fee',
        nature: natureOf_('bank-fee', ctx), flag: '', ref_no: p.ref_no + '-FEE',
      }));
    }
    return { rows, ask };
  }

  /**
   * One mutasi line -> row (+ question).
   * line = {direction:'in'|'out', amount, txn_date, txn_time, description, counterparty, ref_no}
   * ctx as fromEmail plus {account, batchId, nowIso, fileId}
   * @return {{row:Object, ask:null|'self_transfer_target'|'self_transfer_source'|'income_type'}}
   */
  function fromMutasiLine(line, ctx) {
    const acc = ctx.account;
    const text = [line.description, line.counterparty].filter(Boolean).join(' ');
    const row = Object.assign(blankRow(), {
      batch_id: ctx.batchId, created_at: ctx.nowIso, txn_date: line.txn_date, txn_time: line.txn_time || '', amount: line.amount,
      account: acc, source: 'statement', raw_input: String(line.description || '').slice(0, 500), tg_file_id: ctx.fileId || '',
      confidence: 0.9, ref_no: line.ref_no || '', merchant: line.counterparty || '', note: line.description || '',
      type: line.direction === 'in' ? 'income' : 'expense',
    });
    const owner = isOwner(line.counterparty, ctx.ownerPatterns) || mentionsOwner(text, ctx.ownerPatterns);
    if (line.direction === 'out') {
      if (ATM.test(text)) return { row: Object.assign(row, { type: 'transfer', to_account: 'Cash', merchant: '', note: 'Tarik tunai' }), ask: null };
      if (owner && !ewalletName(text)) {
        const to = selfTarget(text, acc);
        Object.assign(row, { type: 'transfer', to_account: to, merchant: '', note: 'Transfer ke rekening sendiri' });
        return { row, ask: to ? null : 'self_transfer_target' };
      }
      return { row: withCategory_(row, categorize_(text, line.counterparty, 'expense', ctx)), ask: null };
    }
    // incoming
    if (owner && ewalletName(text)) {
      return { row: Object.assign(row, { category_id: 'income-ewallet-withdraw', note: 'Tarik saldo ' + ewalletName(text) }), ask: null };
    }
    if (owner) {
      const from = selfTarget(text, acc);
      Object.assign(row, { type: 'transfer', account: from, to_account: acc, merchant: '', note: 'Transfer dari rekening sendiri' });
      return { row, ask: from ? null : 'self_transfer_source' };
    }
    const cat = categorize_(text, line.counterparty, 'income', ctx);
    if (cat.category_id === 'income-salary') return { row: withCategory_(row, cat), ask: null };
    if (cat.source === 'rule') return { row: withCategory_(row, cat), ask: null };
    return { row: Object.assign(row, { category_id: 'income-others', flag: 'ask_income' }), ask: 'income_type' };
  }

  return { blankRow, ownerPatterns, patternsForName, isOwner, mentionsOwner, bankAccount, selfTarget, ewalletName, fromEmail, fromMutasiLine };
})();

if (typeof module !== 'undefined') module.exports = { Classify };
