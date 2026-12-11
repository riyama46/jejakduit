/**
 * Messages: every user-facing string (DESIGN_SPEC §2.1, §4). One function per template.
 * Returns {text, keyboard?}; keyboard = inline_keyboard rows of {text, callback_data}.
 */
const Messages = (() => {
  const fmt_ = () => (typeof Fmt !== 'undefined' ? Fmt : require('./Fmt.js').Fmt);
  const SIGN = { expense: '−', income: '+', transfer: '⇄' };
  const SOURCE_LABEL = { email: 'email', photo: 'foto', voice: 'suara', statement: 'mutasi' };
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';

  /**
   * One ConfirmCard line: "− Rp18.000 Kopi · Cash · Food[ · kemarin][ · 12:15][ · email][ ✓]".
   * @param {Object} row Transactions row; opts {today, categoryName(id), showTime}
   */
  function line(row, opts) {
    const F = fmt_();
    const parts = [];
    const what = row.type === 'transfer'
      ? `${F.esc(row.account)} → ${F.esc(row.to_account)}`
      : F.esc(F.cap(row.merchant && row.source !== 'text' ? row.merchant : row.note || row.merchant || ''));
    parts.push(`${SIGN[row.type] || '−'} ${F.rupiah(row.amount)} ${what}`.trim());
    if (row.type !== 'transfer') parts.push(F.esc(row.account));
    if (row.category_id) parts.push(F.esc(opts.categoryName(row.category_id)));
    if (row.txn_date && row.txn_date !== opts.today) parts.push(F.dateShort(row.txn_date, opts.today));
    if (opts.showTime && row.txn_time) parts.push(row.txn_time);
    if (SOURCE_LABEL[row.source]) parts.push(SOURCE_LABEL[row.source]);
    return parts.join(' · ') + (truthy_(row.verified) ? ' ✓' : '');
  }

  const isVoid_ = (r) => r.status === 'void';
  function rowButtons_(rows) {
    if (rows.length === 1) {
      const id = rows[0].id;
      if (isVoid_(rows[0])) return [[{ text: 'Balikin', callback_data: `ur|${id}` }]];
      return [[{ text: 'Ganti kategori', callback_data: `c|${id}` }, { text: 'Ganti akun', callback_data: `a|${id}` }, { text: 'Undo', callback_data: `u|${id}` }]];
    }
    if (rows.length > 3) return [];
    return rows.map((r, i) => (isVoid_(r)
      ? [{ text: `Balikin #${i + 1}`, callback_data: `ur|${r.id}` }]
      : [
        { text: `Kategori #${i + 1}`, callback_data: `c|${r.id}` },
        { text: `Akun #${i + 1}`, callback_data: `a|${r.id}` },
        { text: `Undo #${i + 1}`, callback_data: `u|${r.id}` },
      ]));
  }

  /** Line for a voided row: struck through + "Dibatalkan" (DESIGN_SPEC Undo). */
  function cardLine_(r, opts) {
    const l = line(r, opts);
    return isVoid_(r) ? `<s>${l}</s> · Dibatalkan` : l;
  }

  /** ConfirmCard for newly written rows (also rebuilt after Kategori/Akun/Undo). note = extra last line. */
  function confirmCard(rows, opts, note) {
    const lines = rows.map((r) => cardLine_(r, opts));
    let text = rows.length === 1 ? `Dicatat: ${lines[0]}` : `Dicatat ${rows.length} transaksi:\n${lines.join('\n')}`;
    if (note) text += `\n${note}`;
    const kb = rowButtons_(rows);
    return kb.length ? { text, keyboard: kb } : { text };
  }

  /** CategoryPicker step 1: groups. */
  function categoryGroups(row, groups, opts) {
    const btns = groups.map((g) => ({ text: g, callback_data: `cg|${row.id}|${g}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 2) kb.push(btns.slice(i, i + 2));
    kb.push([{ text: 'Batal', callback_data: `x|${row.id}` }]);
    return { text: `Ganti kategori:\n${line(row, opts)}\nPilih grup:`, keyboard: kb };
  }
  /** CategoryPicker step 2: active categories of a group, 2 columns. */
  function categoryList(row, group, cats, opts) {
    const btns = cats.map((c) => ({ text: c.name.slice(0, 20), callback_data: `cs|${row.id}|${c.id}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 2) kb.push(btns.slice(i, i + 2));
    kb.push([{ text: '← Grup', callback_data: `c|${row.id}` }, { text: 'Batal', callback_data: `x|${row.id}` }]);
    return { text: `Ganti kategori:\n${line(row, opts)}\n${fmt_().esc(group)}:`, keyboard: kb };
  }
  /** AccountPicker. */
  function accountList(row, accounts, opts) {
    const btns = accounts.map((a) => ({ text: a, callback_data: `as|${row.id}|${a}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 3) kb.push(btns.slice(i, i + 3));
    kb.push([{ text: 'Batal', callback_data: `x|${row.id}` }]);
    return { text: `Ganti akun:\n${line(row, opts)}`, keyboard: kb };
  }
  /** "Oke, Kopi Contoh → Food. Lain kali otomatis." */
  const ruleLearned = (merchant, categoryName) => `Oke, ${fmt_().esc(merchant)} → ${fmt_().esc(categoryName)}. Lain kali otomatis.`;

  /** /last: n rows with Undo per row. */
  function lastList(rows, opts) {
    if (!rows.length) return { text: 'Belum ada transaksi.' };
    return {
      text: `${rows.length} transaksi terakhir:\n` + rows.map((r, i) => `${i + 1}. ${cardLine_(r, opts)}`).join('\n'),
      keyboard: [rows.map((r, i) => ({ text: `Undo #${i + 1}`, callback_data: `u|${r.id}` }))].filter((x) => x.length),
    };
  }
  const nothingToUndo = () => ({ text: 'Nggak ada transaksi dari 24 jam terakhir yang bisa di-Undo.' });

  /** ConfirmCard when the entry merged into an existing row (e.g. from email). */
  function mergedCard(row, opts) {
    const from = row.verified_by === 'email' || row.email_msg_id ? `dari email ${fmt_().esc(row.account)}` : 'di catatan';
    return { text: `Sudah ada ${from}, jadi nggak aku catat dua kali.\n${line(row, Object.assign({}, opts, { showTime: true }))}` };
  }

  function amountSuspicious(pendingId, amount) {
    const F = fmt_();
    return {
      text: `${F.rupiah(amount)} kecil banget. Maksudnya ${F.rupiah(amount * 1000)}?`,
      keyboard: [[
        { text: F.rupiah(amount * 1000), callback_data: `p|${pendingId}|0` },
        { text: F.rupiah(amount), callback_data: `p|${pendingId}|1` },
        { text: 'Batal', callback_data: `p|${pendingId}|2` },
      ]],
    };
  }

  /** possible_duplicate: matches = rows; last option = new transaction. */
  function possibleDuplicate(pendingId, cand, matches, opts) {
    const F = fmt_();
    const when = cand.txn_date === opts.today ? 'hari ini' : `tanggal ${F.dateShort(cand.txn_date, opts.today)}`;
    const buttons = matches.slice(0, 3).map((m, i) => ({
      text: `${m.txn_time || F.dateShort(m.txn_date, opts.today)} ${F.cap(m.note || m.merchant || '')}`.slice(0, 20),
      callback_data: `p|${pendingId}|${i}`,
    }));
    buttons.push({ text: 'Transaksi baru', callback_data: `p|${pendingId}|${buttons.length}` });
    return {
      text: `Ada ${matches.length} transaksi ${F.rupiah(cand.amount)} di ${F.esc(cand.account)} ${when}. Yang ini sama dengan yang mana?`,
      keyboard: [buttons],
    };
  }

  /** EmailBatchCard (silent): new rows from one email run + [Ubah #n] per row (opens rowMenu). */
  function emailBatchCard(rows, opts, note) {
    const lines = rows.map((r) => {
      // source 'text' here = show note before merchant, no source label (the header already says email)
      const l = line(Object.assign({}, r, { source: 'text', verified: false }), Object.assign({}, opts, { showTime: true }));
      const extra = r.type === 'transfer' && r.to_account !== 'Cash' ? ' · transfer ke rekening sendiri' : '';
      return isVoid_(r) ? `<s>${l}</s> · Dibatalkan` : l + extra;
    });
    let text = `${rows.length} transaksi baru dari email:\n${lines.join('\n')}`;
    if (note) text += `\n${note}`;
    const btns = rows.map((r, i) => (isVoid_(r)
      ? { text: `Balikin #${i + 1}`, callback_data: `ur|${r.id}` }
      : { text: `Ubah #${i + 1}`, callback_data: `m|${r.id}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 4) kb.push(btns.slice(i, i + 4));
    return { text, keyboard: kb };
  }
  /** Row menu from [Ubah #n]: Kategori / Akun / Undo / Kembali. */
  function rowMenu(row, opts) {
    const first = [];
    if (row.type !== 'transfer') first.push({ text: 'Ganti kategori', callback_data: `c|${row.id}` });
    first.push({ text: 'Ganti akun', callback_data: `a|${row.id}` }, { text: 'Undo', callback_data: `u|${row.id}` });
    return { text: `Ubah:\n${line(row, Object.assign({}, opts, { showTime: true }))}`, keyboard: [first, [{ text: '← Kembali', callback_data: `x|${row.id}` }]] };
  }
  /** self_transfer_target / self_transfer_source QuestionCard. options = account names; last button = not mine. */
  function selfTransfer(pendingId, row, options, side) {
    const F = fmt_();
    const text = side === 'from'
      ? `${F.rupiah(row.amount)} masuk ke ${F.esc(row.to_account)} dari rekening atas nama kamu. Dari rekening yang mana?`
      : `${F.rupiah(row.amount)} dari ${F.esc(row.account)} ke rekening atas nama kamu. Masuk ke rekening yang mana?`;
    const btns = options.map((a, i) => ({ text: a, callback_data: `p|${pendingId}|${i}` }));
    btns.push({ text: 'Bukan punyaku', callback_data: `p|${pendingId}|${options.length}` });
    const kb = [];
    for (let i = 0; i < btns.length; i += 3) kb.push(btns.slice(i, i + 3));
    return { text, keyboard: kb };
  }

  const help = () => ({
    text: 'Ketik aja seperti chat:\n• kopi 18rb\n• parkir 5rb, makan siang 30rb bni\n• kemarin bensin 50rb cash\n' +
      'Kirim foto struk atau screenshot mutasi, atau voice note.\nTransaksi myBCA masuk sendiri dari email.',
  });
  /** /start = /help + setup status line. checks = [{label, ok, fix}] */
  function start(checks) {
    const status = 'Setup: ' + checks.map((c) => `${c.label} ${c.ok ? '✓' : '✗'}`).join(' · ');
    const todo = checks.filter((c) => !c.ok).map((c) => `• ${c.label}: ${c.fix}`);
    return { text: [help().text, '', status].concat(todo).join('\n') };
  }

  const noAmount = () => ({ text: 'Aku nggak nemu nominal di situ. Contoh: kopi 18rb atau makan 25rb cash.' });
  const llmFailed = () => ({ text: 'Gagal baca pesan ini (AI lagi error). Pesanmu aman di log, kirim ulang aja beberapa menit lagi.' });
  const quotaReached = () => ({ text: 'Kuota AI bulan ini habis, jadi aku cuma bisa baca format sederhana. Contoh: kopi 18rb atau makan 25rb cash.' });
  const editIgnored = () => ({ text: 'Edit pesan nggak aku proses. Pakai Undo lalu kirim ulang.' });
  const sheetBusy = () => ({ text: 'Sheet lagi sibuk, aku coba sekali lagi gagal. Kirim ulang ya.' });
  const tooManyItems = (n) => ({ text: `Aku catat ${n} item pertama aja. Sisanya kirim di pesan terpisah ya.` });
  const dateUnclear = (desc) => ({ text: `Tanggal untuk "${fmt_().esc(desc)}" nggak jelas, jadi belum aku catat. Kirim ulang dengan tanggalnya, misal "tgl 5 Des".` });
  const unknownCommand = () => ({ text: 'Perintah itu nggak ada. Coba /help.' });
  const buttonExpired = () => 'Tombol ini sudah nggak berlaku.';
  const alreadyProcessed = () => 'Sudah diproses';
  const notYet = () => 'Fitur ini belum aktif (versi Dev).';
  const cancelled = () => ({ text: 'Oke, nggak jadi dicatat.' });
  const mediaNotYet = () => ({ text: 'Foto dan voice note belum bisa aku baca di versi ini. Ketik aja dulu, misal: kopi 18rb.' });
  /** Setup checklist for /start (DESIGN_SPEC §3). s = {email, owner, jago} booleans. */
  function setupChecks(s) {
    return [
      { label: 'email BCA', ok: s.email, fix: 'belum ada email transaksi BCA yang masuk. Pastikan notifikasi email myBCA dikirim ke Gmail ini.' },
      { label: 'nama pemilik', ok: s.owner, fix: 'isi owner_name_patterns di tab State, misal ["BUDI CONTOH","BUDI C.*"].' },
      { label: 'akun Jago', ok: s.jago, fix: 'tambah baris Jago di tab Accounts (opening_balance dan opening_date dari aplikasi Jago).' },
    ];
  }

  return {
    line, confirmCard, mergedCard, amountSuspicious, possibleDuplicate, help, start, noAmount, llmFailed, quotaReached,
    editIgnored, sheetBusy, tooManyItems, dateUnclear, unknownCommand, buttonExpired, alreadyProcessed, notYet, cancelled, mediaNotYet, setupChecks,
    categoryGroups, categoryList, accountList, ruleLearned, lastList, nothingToUndo,
    emailBatchCard, rowMenu, selfTransfer,
  };
})();

if (typeof module !== 'undefined') module.exports = { Messages };
