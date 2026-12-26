/**
 * Messages: every user-facing string (DESIGN_SPEC §2.1, §4). One function per template.
 * Returns {text, keyboard?}; keyboard = inline_keyboard rows of {text, callback_data}.
 */
const Messages = (() => {
  const fmt_ = () => (typeof Fmt !== 'undefined' ? Fmt : require('./Fmt.js').Fmt);
  const SIGN = { expense: '−', income: '+', transfer: '⇄' };
  const SOURCE_LABEL = { email: 'email', photo: 'foto', voice: 'suara', statement: 'mutasi', recurring: 'rutin', pdf: 'pdf' };
  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';

  /**
   * One ConfirmCard line: "− Rp18.000 Kopi · Cash · Food[ · want][ · kemarin][ · 12:15][ · email][ ✓]".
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
    if (row.type === 'expense' && (row.nature === 'need' || row.nature === 'want')) parts.push(row.nature);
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
      const rest = [{ text: 'Ganti akun', callback_data: `a|${id}` }, { text: 'Undo', callback_data: `u|${id}` }];
      if (rows[0].type === 'transfer') return [rest]; // transfers have no category
      if (rows[0].flag === 'others_uncat') return [[{ text: 'Pilih kategori', callback_data: `c|${id}` }], rest];
      return [[{ text: 'Ganti kategori', callback_data: `c|${id}` }].concat(rest)];
    }
    if (rows.length > 3) return editButtons_(rows, 'c');
    return rows.map((r, i) => (isVoid_(r)
      ? [{ text: `Balikin #${i + 1}`, callback_data: `ur|${r.id}` }]
      : [
        { text: `Kategori #${i + 1}`, callback_data: `c|${r.id}` },
        { text: `Akun #${i + 1}`, callback_data: `a|${r.id}` },
        { text: `Undo #${i + 1}`, callback_data: `u|${r.id}` },
      ].slice(r.type === 'transfer' ? 1 : 0)));
  }
  /** [Ubah #n] per row, 4 per line. from = card kind for Cards.restore ('' email, c confirm, l /last, s mutasi). */
  function editButtons_(rows, from) {
    const btns = rows.map((r, i) => (isVoid_(r)
      ? { text: `Balikin #${i + 1}`, callback_data: `ur|${r.id}` }
      : { text: `Ubah #${i + 1}`, callback_data: `m|${r.id}${from ? '|' + from : ''}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 4) kb.push(btns.slice(i, i + 4));
    return kb;
  }

  /** Line for a voided row: struck through + "Dibatalkan" (DESIGN_SPEC Undo). */
  function cardLine_(r, opts) {
    const l = line(r, opts);
    return isVoid_(r) ? `<s>${l}</s> · Dibatalkan` : l;
  }

  /** ConfirmCard for newly written rows (also rebuilt after Kategori/Akun/Undo). note = extra last line. */
  function confirmCard(rows, opts, note) {
    const lines = rows.map((r) => cardLine_(r, opts));
    const n = rows.length > 3 ? (i) => `${i + 1}. ` : () => ''; // numbers match [Ubah #n]
    let text = `${rows.every(isVoid_) ? 'Dibatalkan' : 'Dicatat'} ${rows.length} transaksi:\n${lines.map((l, i) => n(i) + l).join('\n')}`;
    if (rows.length === 1) text = isVoid_(rows[0]) ? `Dibatalkan: <s>${line(rows[0], opts)}</s>` : `Dicatat: ${lines[0]}`;
    if (rows.length === 1 && !isVoid_(rows[0]) && rows[0].flag === 'others_uncat' && !note) text += '\nAku belum tahu ini kategori apa.';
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

  /** /last: n rows, [Ubah #n] opens Kategori / Akun / Undo for that row. */
  function lastList(rows, opts, note) {
    if (!rows.length) return { text: 'Belum ada transaksi.' };
    return {
      text: `${rows.length} transaksi terakhir:\n` + rows.map((r, i) => `${i + 1}. ${cardLine_(r, opts)}`).join('\n') + (note ? `\n${note}` : ''),
      keyboard: editButtons_(rows, 'l'),
    };
  }
  const nothingToUndo = () => ({ text: 'Nggak ada transaksi dari 24 jam terakhir yang bisa di-Undo.' });

  /**
   * ConfirmCard when the entry merged into an existing row (e.g. from email).
   * pendingId (optional) adds [Bukan, catat baru] for a second purchase of the same amount.
   */
  function mergedCard(row, opts, pendingId, note) {
    const first = row.type === 'transfer' ? [] : [{ text: 'Ganti kategori', callback_data: `c|${row.id}` }];
    const keyboard = [first.concat([{ text: 'Ganti akun', callback_data: `a|${row.id}` }])];
    if (pendingId) keyboard.push([{ text: 'Bukan, catat baru', callback_data: `p|${pendingId}|0` }]);
    const from = row.verified_by === 'email' || row.email_msg_id ? `dari email ${fmt_().esc(row.account)}` : 'di catatan';
    return { text: `Sudah ada ${from}, jadi nggak aku catat dua kali.\n${line(row, Object.assign({}, opts, { showTime: true }))}${note ? `\n${note}` : ''}`, keyboard };
  }

  /** desc: which item this is about, needed when the question stands away from Pal's message. */
  function amountSuspicious(pendingId, amount, desc) {
    const F = fmt_();
    return {
      text: `${F.rupiah(amount)}${desc ? ` untuk "${F.esc(desc)}"` : ''} kecil banget. Maksudnya ${F.rupiah(amount * 1000)}?`,
      keyboard: [[
        { text: F.rupiah(amount * 1000), callback_data: `p|${pendingId}|0` },
        { text: F.rupiah(amount), callback_data: `p|${pendingId}|1` },
        { text: 'Batal', callback_data: `p|${pendingId}|2` },
      ]],
    };
  }

  /**
   * possible_duplicate. matches = rows in the order of the Pending's match_ids; null = row no longer there.
   * The option in a button is the position in match_ids; DUP_NEW = new transaction, DUP_CANCEL = drop it.
   */
  const DUP_NEW = 99;
  const DUP_CANCEL = 98;
  function possibleDuplicate(pendingId, cand, matches, opts) {
    const F = fmt_();
    const when = cand.txn_date === opts.today ? 'hari ini' : `tanggal ${F.dateShort(cand.txn_date, opts.today)}`;
    const what = F.cap(cand.note || cand.merchant || '').slice(0, 40);
    const live = matches.filter(Boolean).length;
    const day = (m) => String(m.txn_date).slice(0, 10);
    const off = matches.some((m) => m && day(m) !== String(cand.txn_date).slice(0, 10));
    const newBtn = { text: 'Transaksi baru', callback_data: `p|${pendingId}|${DUP_NEW}` };
    if (!live) {
      return {
        text: `${what ? F.esc(what) + ' ' : ''}${F.rupiah(cand.amount)} di ${F.esc(cand.account)} ${when} belum dicatat. Catat sekarang?`,
        keyboard: [[newBtn, { text: 'Batal', callback_data: `p|${pendingId}|${DUP_CANCEL}` }]],
      };
    }
    // One button per line, so the time and name stay readable on a phone.
    const keyboard = matches.map((m, i) => m && [{
      text: `${(!off && m.txn_time) || F.dateShort(day(m), opts.today)} ${F.cap(m.note || m.merchant || '')}`.trim().slice(0, 40),
      callback_data: `p|${pendingId}|${i}`,
    }]).filter(Boolean).slice(0, 5);
    keyboard.push([newBtn]);
    if (off) {
      return { text: `${what ? F.esc(what) + ' ' : ''}${F.rupiah(cand.amount)} di ${F.esc(cand.account)} ${when} belum tercatat, tapi ada ${live} catatan dengan nominal sama di tanggal lain. Sama dengan yang ini?`, keyboard };
    }
    return {
      text: `Ada ${live} transaksi ${F.rupiah(cand.amount)} di ${F.esc(cand.account)} ${when}. Yang ini${what ? ` ("${F.esc(what)}")` : ''} sama dengan yang mana?`,
      keyboard,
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
    return { text, keyboard: editButtons_(rows, '') };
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

  /** VoiceEntry */
  const voiceHeading = (transcript) => ({ text: `🎙 "${fmt_().esc(String(transcript).slice(0, 300))}"` });
  const voiceTooLong = () => ({ text: 'Voice note maksimal 2 menit ya. Pecah jadi beberapa.' });
  const voiceEmpty = () => ({ text: 'Suaranya nggak kebaca, coba ulang atau ketik aja.' });

  /** PhotoEntry / Mutasi / SplitRefund */
  const photoSeen = () => ({ text: 'Foto ini sudah pernah aku catat.' });
  const notTransaction = () => ({ text: "Ini bukan struk atau mutasi kayaknya. Kalau iya, kirim ulang dengan caption, misal 'struk cash'." });
  const notRupiah = () => ({ text: 'Nominal di foto ini bukan Rupiah, jadi belum aku catat. Ketik nominal Rupiah-nya, misal: makan 85rb.' });
  /** "Struk Warung Contoh, 3 item, total Rp87.500." */
  function receiptHeading(merchant, items, total) {
    const parts = [`Struk${merchant ? ' ' + fmt_().esc(merchant) : ''}`];
    if (items > 0) parts.push(`${items} item`);
    if (total > 0) parts.push(`total ${fmt_().rupiah(total)}`);
    return { text: parts.join(', ') + '.' };
  }
  function ewalletReceipt(pendingId, wallet) {
    return {
      text: `Struk ini dibayar pakai ${fmt_().esc(wallet)} ya? Top up ${fmt_().esc(wallet)} sudah dihitung pengeluaran, jadi struk ini nggak aku catat lagi biar nggak dobel.`,
      keyboard: [[{ text: 'Oke, jangan dicatat', callback_data: `p|${pendingId}|0` }, { text: 'Bukan, catat', callback_data: `p|${pendingId}|1` }]],
    };
  }
  /** The same question for a typed or spoken entry: "kopi 18rb gopay". */
  function ewalletEntry(pendingId, wallet, what, amount) {
    const F = fmt_();
    const card = ewalletReceipt(pendingId, wallet);
    return { text: `${F.esc(F.cap(what))} ${F.rupiah(amount)} dibayar pakai ${F.esc(wallet)} ya? Top up ${F.esc(wallet)} sudah dihitung pengeluaran, jadi ini nggak aku catat lagi biar nggak dobel.`, keyboard: card.keyboard };
  }
  /** payment_method: options = account names (+ 'GoPay/ShopeePay'). */
  function paymentMethod(pendingId, amount, options, typed) {
    const btns = options.map((o, i) => ({ text: o, callback_data: `p|${pendingId}|${i}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 3) kb.push(btns.slice(i, i + 3));
    return { text: `${typed ? '' : 'Struk '}${fmt_().rupiah(amount)} ini bayarnya pakai apa?`, keyboard: kb };
  }
  const ewalletSkipped = (typed) => ({ text: typed ? 'Oke, nggak aku catat (sudah terhitung dari top up).' : 'Oke, struk ini nggak aku catat (sudah terhitung dari top up).' });
  function mutasiAccount(pendingId, options) {
    return { text: 'Ini mutasi rekening mana?', keyboard: [options.map((o, i) => ({ text: o, callback_data: `p|${pendingId}|${i}` }))] };
  }
  const mutasiAccountPicked = (account) => ({ text: `Oke, mutasi ${fmt_().esc(account)}.` });
  /**
   * Mutasi summary. info = {account, from, to, total, verified, fresh, ask, skipped, unreadable}
   * "Mutasi BCA 4–10 Des: 18 baris.\n14 sudah tercatat (✓ verified), 3 baru, 1 perlu kamu cek."
   */
  function mutasiSummary(info, rows, opts) {
    const counts = [`${info.verified} sudah tercatat${info.mode === 'list' ? '' : ' (✓ verified)'}`, `${info.fresh} baru`];
    if (info.ask) counts.push(`${info.ask} perlu kamu cek`);
    if (info.skipped) counts.push(`${info.skipped} dilewati (masih pending)`);
    if (info.unreadable) counts.push(`${info.unreadable} nggak kebaca`);
    const head = `${docTitle_(info, opts.today)}: ${info.total} baris.\n${counts.join(', ')}.${info.moved ? '\n' + moved_(info.moved, 'aku betulkan') : ''}`;
    return rows.length ? withHeading(head, mutasiRows(rows, opts)) : { text: head };
  }
  const moved_ = (n, verb) => `${n} catatan lama tanggalnya salah, ${verb} sesuai mutasi.`;
  /** "Mutasi BCA 4–10 Des" / "Transaksi PDF BCA 4–10 Des" */
  function docTitle_(info, today) {
    const F = fmt_();
    let range = '';
    if (info.from) {
      const b = F.dayMonth(info.to, today);
      const sameMonth = info.from.slice(0, 7) === info.to.slice(0, 7);
      range = ' ' + (info.from === info.to ? b : sameMonth ? `${Number(info.from.slice(8, 10))}–${b}` : `${F.dayMonth(info.from, today)}–${b}`);
    }
    return `${info.mode === 'list' ? 'Transaksi PDF' : 'Mutasi'} ${F.esc(info.account)}${range}`;
  }
  /** The new rows of a mutasi with [Ubah #n]; also rebuilt under its summary after an edit. */
  function mutasiRows(rows, opts, note) {
    const lines = rows.map((r) => cardLine_(Object.assign({}, r, { source: 'text' }), opts));
    return { text: lines.join('\n') + (note ? `\n${note}` : ''), keyboard: editButtons_(rows, 's') };
  }
  const moreInReview = (n) => ({ text: `Masih ada ${n} lagi yang perlu kamu cek. Buka /review kapan aja.` });

  /** PdfEntry */
  const pdfReading = () => ({ text: 'Lagi aku baca PDF-nya, biasanya kurang dari 2 menit.' });
  const pdfTooBig = () => ({ text: 'PDF-nya terlalu besar (maksimal 8 MB). Kirim yang lebih kecil, atau screenshot.' });
  const pdfTooLong = (max) => ({ text: `PDF-nya terlalu panjang (maksimal ${max} halaman). Kirim per bulan ya.` });
  const pdfLocked = () => ({ text: 'PDF ini dikunci password, jadi nggak bisa aku baca. Jangan kirim password-nya ke sini. Buka PDF-nya di Chrome, pilih Print → Save as PDF, lalu kirim salinannya. Atau kirim screenshot mutasinya.' });
  const pdfSeen = () => ({ text: 'PDF ini sudah pernah aku catat.' });
  const pdfNotTransaction = () => ({ text: "Aku nggak nemu transaksi di PDF ini. Kalau ada, kirim ulang dengan caption, misal 'mutasi BCA' atau 'belanja shopee'." });
  const pdfFailed = () => ({ text: 'PDF-nya gagal aku baca, jadi belum ada yang dicatat. Coba kirim ulang beberapa menit lagi, atau kirim screenshot.' });
  const pdfEwallet = () => ({ text: 'Oke, nggak aku catat. Top up e-wallet sudah dihitung pengeluaran, jadi kalau dicatat lagi malah dobel.' });
  const pdfWriting = () => ({ text: 'Oke, lagi aku catat.' });
  const pdfStopped = () => ({ text: 'Berhenti di tengah jalan, jadi mungkin baru sebagian yang tercatat. Kirim ulang PDF-nya: yang sudah masuk nggak akan dobel.' });
  const pdfCancelled = () => ({ text: 'Oke, PDF ini nggak aku catat.' });
  function pdfAccount(pendingId, kind, options) {
    const btns = options.map((o, i) => ({ text: o, callback_data: `p|${pendingId}|${i}` }));
    const kb = [];
    for (let i = 0; i < btns.length; i += 3) kb.push(btns.slice(i, i + 3));
    return { text: kind === 'purchase_list' ? 'Belanja di PDF ini dibayar pakai apa?' : 'PDF ini dari rekening mana?', keyboard: kb };
  }
  /** A statement that does not add up is never recorded. */
  const pdfMismatch = (diff, failed) => ({
    text: `Hasil bacaku selisih ${fmt_().rupiah(diff)} dari total di PDF, jadi nggak ada yang aku catat.${failed && failed.length ? ` Halaman ${failed.join(', ')} juga gagal dibaca.` : ''}`
      + '\nKirim file asli dari bank, bukan hasil Print → Save as PDF. Kalau itu sudah file asli, kirim screenshot mutasinya.',
  });
  /** Before anything is written. info = Mutasi.plan info; x = {check:{state, diff}, failed:number[], today} */
  function pdfPreview(pendingId, info, x) {
    const F = fmt_();
    const counts = [`${info.fresh} baru`, `${info.verified} sudah tercatat`];
    if (info.ask) counts.push(`${info.ask} perlu kamu cek`);
    if (info.unreadable) counts.push(`${info.unreadable} nggak kebaca`);
    const sums = [info.out ? `Keluar ${F.rupiah(info.out)}` : '', info.in ? `masuk ${F.rupiah(info.in)}` : ''].filter(Boolean).join(', ');
    const lines = [`${docTitle_(info, x.today)}: ${info.total} baris.`, sums ? F.cap(sums) + '.' : '', counts.join(', ') + '.', info.moved ? moved_(info.moved, 'nanti aku betulkan') : ''];
    if (x.failed && x.failed.length) lines.push(`Halaman ${x.failed.join(', ')} gagal dibaca. Kalau mau lengkap, batalkan lalu kirim ulang.`);
    else if (x.check.state === 'ok') lines.push('Jumlahnya cocok dengan total di PDF ✓');
    return { text: lines.filter(Boolean).join('\n'), keyboard: [[{ text: 'Catat', callback_data: `p|${pendingId}|0` }, { text: 'Batal', callback_data: `p|${pendingId}|1` }]] };
  }

  /** /email */
  const emailHow = () => ({ text: 'Mau tarik email bank dari tanggal berapa? Contoh: /email 30 nov' });
  const emailAuto = () => ({ text: 'Email 7 hari terakhir sudah masuk sendiri. Untuk yang lebih lama, contoh: /email 30 nov' });
  const emailTooOld = (days) => ({ text: `Aku bisa tarik email sampai ${days} hari ke belakang. Untuk yang lebih lama, kirim PDF mutasinya.` });
  const emailFailed = () => ({ text: 'Gmail-nya gagal aku buka. Coba lagi beberapa menit lagi.' });
  /** r = EmailIngest.run result */
  function emailDone(r, since, today) {
    const from = fmt_().dayMonth(since, today);
    const n = r.written + r.merged + r.asked + r.unparsed;
    if (!n) return { text: `Nggak ada email bank baru sejak ${from}.` };
    const counts = [`${r.written} baru`, `${r.merged} sudah tercatat`];
    if (r.asked) counts.push(`${r.asked} perlu kamu cek`);
    if (r.unparsed) counts.push(`${r.unparsed} nggak kebaca`);
    return { text: `Email bank sejak ${from}: ${counts.join(', ')}.` + (r.left ? `\nMasih ada ${r.left} email lagi. Kirim perintah yang sama sekali lagi.` : '') };
  }
  /** income_type (SplitRefund). */
  const INCOME_TYPES = ['Ganti patungan', 'Freelance', 'Jual barang', 'Lainnya'];
  function incomeType(pendingId, row) {
    const who = row.merchant ? ` dari ${fmt_().esc(row.merchant)}` : '';
    return {
      text: `${fmt_().rupiah(row.amount)} masuk${who}. Ini apa?`,
      keyboard: [INCOME_TYPES.slice(0, 2).map((t, i) => ({ text: t, callback_data: `p|${pendingId}|${i}` })),
        INCOME_TYPES.slice(2).map((t, i) => ({ text: t, callback_data: `p|${pendingId}|${i + 2}` }))],
    };
  }
  /** "Oke, dicatat sebagai ganti patungan: + Rp50.000 · BCA · Split refund" */
  function incomeTypeDone(row, option, opts) {
    const F = fmt_();
    return { text: `Oke, dicatat sebagai ${INCOME_TYPES[option].toLowerCase()}: + ${F.rupiah(row.amount)} · ${F.esc(row.account)} · ${F.esc(opts.categoryName(row.category_id))}` };
  }
  function unreadableRow(pendingId, raw, account) {
    return {
      text: `1 baris mutasi nggak kebaca: '${fmt_().esc(String(raw || '').slice(0, 60))}'. Ketik nominal dan keterangannya${account ? ` (misal: makan 25rb ${fmt_().esc(String(account).toLowerCase())})` : ''}, atau lewati.`,
      keyboard: [[{ text: 'Lewati', callback_data: `p|${pendingId}|0` }]],
    };
  }
  const skippedRow = () => ({ text: 'Oke, dilewati.' });

  const help = () => ({
    text: 'Ketik aja seperti chat:\n• kopi 18rb\n• parkir 5rb, makan siang 30rb bni\n• kemarin bensin 50rb cash\n' +
      'Kirim foto struk, screenshot mutasi, PDF mutasi, atau voice note.\nTransaksi BCA, BNI, dan kartu Jago masuk sendiri dari email. Yang lama: /email 30 nov\n' +
      'Salah catat? Bilang aja "yang tadi harusnya 25rb" atau tap tombol di kartunya.\n' +
      'Label need/want terisi sendiri. Kurang pas? Bilang "yang tadi want aja".\n' +
      'Mau tahu sesuatu? Tanya aja: "minggu ini habis berapa buat makan?"',
  });
  /** /start = /help + setup status line. checks = [{label, ok, fix}] */
  function start(checks) {
    const status = 'Setup: ' + checks.map((c) => `${c.label} ${c.ok ? '✓' : '✗'}`).join(' · ');
    const todo = checks.filter((c) => !c.ok).map((c) => `• ${c.label}: ${c.fix}`);
    return { text: [help().text, '', status].concat(todo).join('\n') };
  }

  const noAmount = () => ({ text: 'Aku nggak nemu nominal di situ. Contoh: kopi 18rb atau makan 25rb cash.' });
  const amountOnly = (amount) => ({ text: `${fmt_().rupiah(amount)} buat apa? Kirim dengan keterangannya, misal: kopi ${fmt_().rupiah(amount).slice(2)}.` });
  const unsupported = () => ({ text: 'Aku cuma bisa baca teks, voice note, foto, dan PDF. Kirim salah satunya ya.' });
  /** Anything unexpected that is not the AI: the row may already be written, so check before resending. */
  const failed = () => ({ text: 'Ada yang gagal di sisiku. Cek /last dulu: kalau belum tercatat, kirim ulang.' });
  const tapFailed = () => 'Gagal, coba tap lagi.';
  const llmFailed = () => ({ text: 'Gagal baca pesan ini (AI lagi error). Pesanmu aman di log, kirim ulang aja beberapa menit lagi.' });
  const quotaReached = () => ({ text: 'Kuota AI bulan ini habis, jadi aku cuma bisa baca format sederhana. Contoh: kopi 18rb atau makan 25rb cash.' });
  const editIgnored = () => ({ text: 'Edit pesan nggak aku proses. Pakai Undo lalu kirim ulang.' });
  const sheetBusy = () => ({ text: 'Sheet lagi sibuk, aku coba sekali lagi gagal. Kirim ulang ya.' });
  const tooManyItems = (n) => ({ text: `Aku catat ${n} item pertama aja. Sisanya kirim di pesan terpisah ya.` });
  const dateUnclear = (desc, edit) => ({ text: `Tanggal untuk "${fmt_().esc(desc)}" nggak jelas, jadi belum aku ${edit ? 'ubah' : 'catat'}. Kirim ulang dengan tanggalnya, misal "tgl 5 Des".` });
  const unknownCommand = () => ({ text: 'Perintah itu nggak ada. Coba /help.' });
  const buttonExpired = () => 'Tombol ini sudah nggak berlaku.';
  const alreadyProcessed = () => 'Sudah diproses';
  const cancelled = () => ({ text: 'Oke, nggak jadi dicatat.' });
    /** Setup checklist for /start (DESIGN_SPEC §3). s = {email, owner, jago} booleans. */
  function setupChecks(s) {
    return [
      { label: 'email BCA', ok: s.email, fix: 'belum ada email transaksi BCA yang masuk. Pastikan notifikasi email myBCA dikirim ke Gmail ini.' },
      { label: 'nama pemilik', ok: s.owner, fix: 'terisi sendiri dari email bank waktu setup. Kalau belum ada email bank, jalankan setup lagi nanti.' },
      { label: 'akun Jago', ok: s.jago, fix: 'tambah baris Jago di tab Accounts (opening_balance dan opening_date dari aplikasi Jago).' },
    ];
  }

  // ---- Scheduled jobs: WeeklyRecap, nudgeCash, healthCheck (DESIGN_SPEC §4) ----
  const MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  /** "4–10 Des" | "28 Nov–4 Des" | "29 Des 2025–4 Jan 2026" */
  function weekRange_(start, end) {
    const [ys, ms, ds] = start.split('-').map(Number);
    const [ye, me, de] = end.split('-').map(Number);
    if (ys !== ye) return `${ds} ${MON_[ms - 1]} ${ys}–${de} ${MON_[me - 1]} ${ye}`;
    if (ms !== me) return `${ds} ${MON_[ms - 1]}–${de} ${MON_[me - 1]}`;
    return `${ds}–${de} ${MON_[me - 1]}`;
  }
  const cashAsk = () => 'Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.';

  /**
   * WeeklyRecap. r = {week:{start,end}, stats, prevTotal, review:number,
   *   mutasi:[{account, since}] (since = YYYY-MM-DD or ''), today}; opts.categoryName(id).
   */
  function weeklyRecap(r, opts) {
    const F = fmt_();
    const lines = [`Rekap minggu ini (${weekRange_(r.week.start, r.week.end)})`];
    lines.push(`Keluar ${F.rupiah(r.stats.total)} (minggu lalu ${F.rupiah(r.prevTotal)})`);
    if (r.stats.top.length) lines.push(r.stats.top.map((t) => `${F.esc(opts.categoryName(t.category_id))} ${F.rupiah(t.amount)}`).join(' · '));
    if (r.stats.count) lines.push(`${r.stats.verified} dari ${r.stats.count} transaksi sudah cocok dengan bank ✓`);
    if (r.review) lines.push(`${r.review} hal perlu dicek, buka /review.`);
    if (r.mutasi.length) {
      lines.push('', 'Biar saldonya akurat, kirim screenshot mutasi:');
      lines.push(r.mutasi.map((m) => (m.since ? `${F.esc(m.account)} sejak ${F.dateShort(m.since, r.today)}` : `${F.esc(m.account)} belum pernah`)).join(' · '));
    }
    lines.push('', cashAsk());
    return { text: lines.join('\n') };
  }
  /** One reminder when the recap's cash question is still open (APP_FLOW WeeklyRecap step 5). */
  const recapReminder = () => ({ text: `Pengingat rekap: ${cashAsk().charAt(0).toLowerCase()}${cashAsk().slice(1)}` });

  /** nudgeCash QuestionCard (APP_FLOW AtmWithdrawal step 3). */
  function cashNudge(pendingId, w, today) {
    const F = fmt_();
    return {
      text: `Kamu tarik tunai ${F.rupiah(w.amount)} tanggal ${F.dateShort(w.txn_date, today)}, tapi belum ada catatan cash. Mau cek dompet sekarang?`,
      keyboard: [[{ text: 'Cek dompet', callback_data: `p|${pendingId}|0` }, { text: 'Nanti pas rekap', callback_data: `p|${pendingId}|1` }]],
    };
  }
  const cashAskCard = () => ({ text: cashAsk() });
  const nudgeLater = () => ({ text: 'Oke, nanti aku tanya pas rekap Minggu.' });

  /** AlertMessage per healthCheck alert. a = {kind, n?, errKind?, pct?} */
  function alert(a) {
    if (a.kind === 'bca_email') {
      return { text: 'Sudah 3 hari nggak ada email transaksi BCA. Mungkin forwarding dari Gmail yang terima email BCA putus. Cek Settings → Forwarding di akun itu. Sementara, transaksi BCA bisa lewat screenshot mutasi.' };
    }
    if (a.kind === 'llm_quota') return { text: `Pemakaian AI bulan ini sudah ${a.pct}% dari batas. Teks sederhana tetap jalan tanpa AI.` };
    if (a.kind === 'foreign_rows') {
      return { text: `Ada ${a.n} baris baru di Sheet yang bukan dari bot ini, mungkin bot lama masih nulis. Pastikan workflow lama sudah diarahkan ke salinan Sheet.` };
    }
    const k = String(a.errKind || '');
    const why = { openai_429: 'OpenAI gagal', openai_5xx: 'OpenAI gagal', telegram_429: 'Kirim ke Telegram gagal', telegram_5xx: 'Kirim ke Telegram gagal', parse_email: 'Email bank nggak kebaca', lock_timeout: 'Sheet sibuk' };
    const what = why[k] || (/^openai/.test(k) ? 'OpenAI gagal' : `Error ${fmt_().esc(k)}`);
    const note = k === 'openai_429' ? ' (rate limit)' : '';
    const tail = /^openai/.test(k) ? ' Pesan yang gagal belum tercatat, jadi perlu kamu kirim ulang.' : ' Detailnya ada di tab ErrorLog.';
    return { text: `${what} ${a.n} kali hari ini${note}.${tail}` };
  }

  // ---- /balance, /summary, /review, CashCheck ----
  const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const monthLabel_ = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  const signed_ = (n) => (n < 0 ? '−' : '') + fmt_().rupiah(n);

  /** /balance. b = Report.balances() */
  function balanceCard(b) {
    const F = fmt_();
    const lines = ['Saldo sekarang'];
    if (b.liquid.length) lines.push(`Liquid: ${signed_(b.liquidTotal)}`, ...b.liquid.map((a) => `• ${F.esc(a.account)} ${signed_(a.balance)}`));
    if (b.nonLiquid.length) lines.push(`Non-liquid: ${signed_(b.nonLiquidTotal)}`, ...b.nonLiquid.map((a) => `• ${F.esc(a.account)} ${signed_(a.balance)}`));
    return { text: lines.join('\n') };
  }
  /** /summary. s = Report.summarize(), opts.categoryName */
  function summaryCard(ym, s, opts) {
    const F = fmt_();
    if (!s.count) return { text: `Belum ada transaksi di ${monthLabel_(ym)}.` };
    const lines = [`Ringkasan ${monthLabel_(ym)}`, `Keluar ${F.rupiah(s.expense)} · Masuk ${F.rupiah(s.income)}`];
    s.byCategory.forEach((c) => lines.push(`• ${F.esc(opts.categoryName(c.category_id))} ${F.rupiah(c.amount)}`));
    if (s.rest.count) lines.push(`• Lainnya (${s.rest.count} kategori) ${F.rupiah(s.rest.amount)}`);
    return { text: lines.join('\n') };
  }
  /** /report and the job on the 1st. r = Report.monthly(), bills = RecurringBills.list() items due this month. */
  function monthlyReport(r, bills, opts) {
    const F = fmt_();
    const name = (id) => F.esc(opts.categoryName(id));
    if (!r.count) return { text: `Belum ada transaksi di ${monthLabel_(r.ym)}.` };
    const month = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
    const left = r.income - r.expense;
    const lines = [`Laporan ${monthLabel_(r.ym)}${r.until ? ` (sampai tanggal ${Number(r.until)})` : ''}`, `Keluar ${F.rupiah(r.expense)} · Masuk ${F.rupiah(r.income)}`];
    if (r.income) lines.push(left < 0 ? `Keluar ${F.rupiah(left)} lebih banyak dari yang masuk` : `Sisa ${F.rupiah(left)}`);
    if (r.prevCount) {
      const d = r.expense - r.prevExpense;
      const than = `${month(r.prev)}${r.until ? ' di tanggal yang sama' : ''}`;
      lines.push(d === 0 ? `Pengeluaran sama persis dengan ${than}` : `Pengeluaran ${F.rupiah(d)} lebih ${d > 0 ? 'banyak' : 'sedikit'} dari ${than}`);
    }
    if (r.top.length) {
      lines.push('', 'Terbesar per kategori:');
      r.top.forEach((c) => lines.push(`• ${name(c.category_id)} ${F.rupiah(c.amount)} (${Math.round((c.amount / r.expense) * 100)}%)`));
    }
    if (r.up) lines.push(`Paling naik: ${name(r.up.category_id)}, +${F.rupiah(r.up.diff)}`);
    if (r.down) lines.push(`Paling turun: ${name(r.down.category_id)}, −${F.rupiah(r.down.diff)}`);
    if (r.recurring) lines.push('', `Tagihan rutin ${F.rupiah(r.recurring)}, di luar itu ${F.rupiah(r.expense - r.recurring)}`);
    if (r.biggest.length) {
      lines.push('', r.recurring ? 'Pengeluaran terbesar di luar tagihan rutin:' : 'Pengeluaran terbesar:');
      r.biggest.forEach((x) => lines.push(line(x, opts)));
    }
    lines.push('', `${r.verified} dari ${r.count} transaksi sudah cocok dengan bank ✓`);
    if (bills.length) lines.push(`Tagihan yang akan datang bulan ini: ${bills.map((b) => `${F.esc(b.name)} ${F.rupiah(b.amount)} (${F.dayMonth(b.next, opts.today)})`).join(', ')}`);
    return { text: lines.join('\n') };
  }
  const reportBadMonth = () => ({ text: 'Bulannya nggak kebaca. Contoh: /report nov atau /report 2026-11.' });

  // ---- Recurring bills ----
  const BILL_FIX = {
    type: 'type harus expense, income, atau transfer', amount: 'amount harus angka lebih dari 0', account: 'account harus sama dengan nama di tab Accounts',
    to_account: 'to_account harus akun lain di tab Accounts', cycle: 'cycle harus daily, weekly, monthly, atau yearly', day: 'day harus 1 sampai 31',
    start_date: 'start_date harus diisi, misal 2026-12-05', end_date: 'end_date harus tanggal seperti 2026-12-05, atau kosong',
  };
  const billBroken = (b, problem) => ({ text: `Tagihan rutin "${fmt_().esc(b.name || b.id)}" belum bisa jalan: ${BILL_FIX[problem]}. Betulkan di tab Recurring.` });
  const billHeading = (rows, today) => (rows.every((r) => r.txn_date === today) ? 'Tagihan rutin hari ini' : 'Tagihan rutin');
  const billOut_ = (row) => (row.type === 'income' ? 'masuk ke' : 'keluar dari');
  /**
   * bill_match: a payment that looks like a bill. p.side 'bank' = the payment is new (candidate) and the bill row
   * exists (other); 'bill' = the other way round.
   */
  function billMatch(pendingId, p, today) {
    const F = fmt_();
    const [pay, bill] = p.side === 'bank' ? [p.candidate, p.other] : [p.other, p.candidate];
    const what = pay.merchant || pay.note;
    const usual = Number(pay.amount) === Number(bill.amount) ? '' : ` yang biasanya ${F.rupiah(bill.amount)}`;
    return {
      text: `${F.rupiah(pay.amount)} ${billOut_(pay)} ${F.esc(pay.account)} ${F.dateShort(pay.txn_date, today)}${what ? ` ("${F.esc(String(what).slice(0, 60))}")` : ''}. Ini tagihan ${F.esc(bill.note)}${usual}?`,
      keyboard: [[{ text: 'Ya, sama', callback_data: `p|${pendingId}|0` }, { text: 'Bukan', callback_data: `p|${pendingId}|1` }]],
    };
  }
  /** recurring_due: mode "ask", or a due date the bot missed. */
  function billDue(pendingId, row, today) {
    const F = fmt_();
    return {
      text: `${F.esc(row.note)} ${F.rupiah(row.amount)} jatuh tempo ${F.dateShort(row.txn_date, today)}. ${row.type === 'income' ? 'Sudah masuk?' : 'Sudah dibayar?'}`,
      keyboard: [[{ text: 'Sudah, catat', callback_data: `p|${pendingId}|0` }, { text: 'Lewati', callback_data: `p|${pendingId}|1` }]],
    };
  }
  const billSkipped = () => ({ text: 'Oke, nggak aku catat.' });
  const billSame = (newAmount) => `Oke, dihitung satu kali.${newAmount ? ` Berikutnya aku pakai ${fmt_().rupiah(newAmount)}.` : ''}`;
  /** /bills */
  function billList(list, today) {
    const F = fmt_();
    const how = 'Tambah atau ubah di tab Recurring di Sheet.';
    if (!list.length) return { text: `Belum ada tagihan rutin. ${how}` };
    const lines = ['Tagihan rutin'];
    list.forEach((b) => lines.push(b.problem
      ? `• ${F.esc(b.name)}: belum bisa jalan, ${BILL_FIX[b.problem]}`
      : `• ${F.esc(b.name)} ${F.rupiah(b.amount)} · ${F.esc(b.account)}${b.type === 'transfer' ? ` → ${F.esc(b.to_account)}` : ''} · ${F.dateShort(b.next, today)}`));
    lines.push(how);
    return { text: lines.join('\n') };
  }
  const summaryBadMonth = () => ({ text: 'Bulannya nggak kebaca. Contoh: /summary nov atau /summary 2026-11.' });

  /** CashCheck */
  const cashUsage = () => ({ text: 'Tulis uang di dompet sekarang, contoh /cash 150rb.' });
  const cashSmall = (amount) => ({ text: `${fmt_().rupiah(amount)} kecil banget. Kalau maksudnya ${fmt_().rupiah(amount * 1000)}, kirim ${amount}rb. Kalau memang segitu, kirim ${fmt_().rupiah(amount)}.` });
  const cashMatch = () => ({ text: 'Pas! Saldo cash sudah sesuai.' });
  const cashNoAccount = () => ({ text: 'Akun Cash nggak ada di tab Accounts, jadi belum bisa aku cek.' });
  const cashHeading = (recorded, counted) => `Cash tercatat ${signed_(recorded)}, di dompet ${fmt_().rupiah(counted)}.`;
  function cashBigDiff(pendingId, amount) {
    return {
      text: `Selisih cash ${fmt_().rupiah(amount)}, lumayan besar. Ada tarik tunai atau belanja besar yang belum dicatat?`,
      keyboard: [[{ text: 'Catat sebagai selisih', callback_data: `p|${pendingId}|0` }, { text: 'Aku catat dulu', callback_data: `p|${pendingId}|1` }]],
    };
  }
  const cashLater = () => ({ text: 'Oke, catat dulu yang lupa, nanti kirim /cash lagi.' });
  const cashAdjustmentNote = () => 'Cash count adjustment';

  // ---- Assistant: corrections and questions in plain language ----
  /** After a correction: new line, old line struck, one tap to put it back. */
  function editedCard(before, after, pendingId, opts, note) {
    const kb = [after.type === 'transfer' ? [] : [{ text: 'Ganti kategori', callback_data: `c|${after.id}` }]];
    kb[0].push({ text: 'Ganti akun', callback_data: `a|${after.id}` });
    kb.push([{ text: 'Balikin seperti semula', callback_data: `p|${pendingId}|1` }]);
    return { text: `Diubah: ${line(after, opts)}\n<s>${line(before, opts)}</s>${note ? `\n${note}` : ''}`, keyboard: kb };
  }
  const editNothing = (row, opts) => ({ text: `Itu sudah sesuai, nggak ada yang aku ubah:\n${line(row, opts)}` });
  const editNoLabel = (row, opts) => ({ text: `Label need/want cuma buat pengeluaran, jadi ini nggak aku ubah:\n${line(row, opts)}` });
  const editSmall = (amount) => ({ text: `${fmt_().rupiah(amount)} kecil banget, jadi belum aku ubah. Kalau maksudnya ${fmt_().rupiah(amount * 1000)}, bilang "jadi ${amount}rb".` });
  const editCancelled = () => ({ text: 'Oke, nggak ada yang diubah.' });
  const editUnclear = () => ({ text: 'Aku belum nangkep catatannya mau diapain, jadi nggak ada yang aku ubah. Contoh: "yang dari Maju Jaya itu gaji" atau "hapus yang parkir".' });
  /** Which row did Pal mean? One row per button. */
  function editTarget(pendingId, rows, opts) {
    const F = fmt_();
    const kb = rows.map((r, i) => [{
      text: `${F.cap((r.source === 'statement' && r.merchant) || r.note || r.merchant || (r.type === 'transfer' ? 'Pindah' : ''))} ${F.rupiah(r.amount)}, ${F.dateShort(r.txn_date, opts.today)}`.trim().slice(0, 40),
      callback_data: `p|${pendingId}|${i}`,
    }]);
    kb.push([{ text: 'Batal', callback_data: `p|${pendingId}|${rows.length}` }]);
    return { text: 'Yang mana maksudnya?', keyboard: kb };
  }
  const askUnclear = () => ({ text: 'Aku belum nangkep pertanyaannya. Contoh: "bulan ini habis berapa buat makan?" atau "saldo BCA berapa?"' });
  /** Small talk from the AI. Anything that looks like a figure is dropped: numbers only come from the Sheet. */
  function chatReply(text) {
    const s = String(text || '').trim().slice(0, 300);
    return s && !/\d{2,}|\d\s*(rb|ribu|jt|juta|k)\b|\brp/i.test(s) ? { text: fmt_().esc(s) } : null;
  }
  const PERIOD = {
    today: 'hari ini', yesterday: 'kemarin', this_week: 'minggu ini', last_week: 'minggu lalu', this_month: 'bulan ini', last_month: 'bulan lalu',
    this_year: 'tahun ini', last_7_days: '7 hari terakhir', last_30_days: '30 hari terakhir', all: 'sejak awal catatan',
  };
  /** "minggu ini (7–11 Des)"; a custom range is just its dates. */
  function periodLabel_(r) {
    const dates = r.period === 'all' ? '' : r.from === r.to ? fmt_().dayMonth(r.from, r.to) : weekRange_(r.from, r.to);
    if (r.period === 'custom') return dates;
    return PERIOD[r.period] + (r.from === r.to || !dates ? '' : ` (${dates})`);
  }
  const balanceOne = (a) => (a ? { text: `Saldo ${fmt_().esc(a.account)} sekarang ${signed_(Math.round(Number(a.balance) || 0))}.` } : askUnclear());
  /** q = Ask.normalize(), res = Ask.run(). */
  function askAnswer(q, res, opts, maxRows) {
    const F = fmt_();
    const about = (q.nature ? [q.nature] : []).concat(q.category_ids.map((id) => opts.categoryName(id)).concat(q.search ? [`"${q.search}"`] : [], q.account ? [`dari ${q.account}`] : [])).join(', ');
    const kind = q.metric === 'spent' ? 'Pengeluaran' : q.metric === 'earned' ? 'Pemasukan' : 'Transaksi';
    const subject = F.esc(about ? `${kind} ${about}` : kind);
    const when = periodLabel_(q.range);
    const lines = [];
    if (!res.count) lines.push(`${subject} ${when}: belum ada catatan.`);
    else if (q.metric === 'list') lines.push(`${subject} ${when}: ada ${res.count}.`);
    else lines.push(`${subject} ${when}: ${F.rupiah(res.total)} dari ${res.count} transaksi.`);
    if (q.compare && q.metric !== 'list') {
      const d = res.total - res.compareTotal;
      const diff = d === 0 ? 'sama persis' : `sekarang ${F.rupiah(d)} lebih ${d > 0 ? 'banyak' : 'sedikit'}`;
      lines.push(`${F.cap(periodLabel_(q.compare))}: ${F.rupiah(res.compareTotal)}, ${diff}.`);
    }
    if (res.unlabelled && res.unlabelled.count) lines.push(`Belum ada label: ${F.rupiah(res.unlabelled.total)} dari ${res.unlabelled.count} transaksi, nggak ikut dihitung.`);
    if (q.metric === 'list' && res.count) return withHeading(lines.join('\n'), lastList(res.rows.slice(0, maxRows), opts));
    if (res.byCategory.length > 1) res.byCategory.slice(0, 5).forEach((c) => lines.push(`• ${F.esc(opts.categoryName(c.category_id))} ${F.rupiah(c.amount)}`));
    else if (res.count > 1) {
      lines.push('Terbesar:');
      res.rows.slice().sort((a, b) => b.amount - a.amount).slice(0, 3).forEach((r) => lines.push(line(r, opts)));
    }
    return { text: lines.join('\n') };
  }

  /** /review */
  const reviewEmpty = () => ({ text: 'Nggak ada yang perlu dicek. Aman.' });
  /** total items, shown cards limit, unparsed = [{bank, subject, at}], today */
  function reviewHeader(total, shown, unparsed, today) {
    const F = fmt_();
    const lines = [`Ada ${total} hal perlu dicek:`];
    unparsed.forEach((u) => lines.push(`• Email ${F.esc(u.bank || 'bank')} format baru, belum bisa aku baca: "${F.esc(String(u.subject || '').slice(0, 60))}" (${F.dateShort(String(u.at).slice(0, 10), today)}). Catat manual kalau perlu.`));
    if (shown < total - unparsed.length) lines.push(`Aku tampilkan ${shown} dulu. Sisanya muncul lagi di /review setelah ini beres.`);
    return { text: lines.join('\n') };
  }
  /** Flagged row card: [Ganti kategori] [Sudah benar]. */
  function reviewFlagged(row, opts) {
    const head = row.flag === 'others_uncat' ? 'Kategorinya belum pasti:' : 'Perlu dicek:';
    const btns = [];
    if (row.type !== 'transfer') btns.push({ text: 'Ganti kategori', callback_data: `c|${row.id}` });
    btns.push({ text: 'Sudah benar', callback_data: `rv|${row.id}` });
    return { text: `${head}\n${line(row, opts)}`, keyboard: [btns] };
  }
  const reviewChecked = (row, opts) => ({ text: `Oke, sudah dicek: ${line(row, opts)}` });
  const reviewCashAsk = () => ({ text: 'Uang di dompet sekarang berapa? Balas angkanya aja, misal 150rb.' });
  const withHeading = (heading, card) => (heading ? Object.assign({}, card, { text: `${heading}\n${card.text}` }) : card);

  // ---- Setup dialog in the Sheet (menu JejakDuit), see src/SetupDialog.js ----
  const setupUi = {
    menu: 'JejakDuit', menuSetup: 'Setup bot', menuCheck: 'Cek koneksi',
    title: 'Setup JejakDuit',
    intro: 'Isi tiga ini, lalu klik Hubungkan. Token dan API key cuma disimpan di Script Properties project ini.',
    tokenLabel: 'Token bot Telegram', tokenHelp: 'Dari BotFather: kirim /newbot, lalu salin tokennya.',
    keyLabel: 'OpenAI API key', keyHelp: 'Dari platform.openai.com/api-keys.',
    urlLabel: 'URL Web app', urlHelp: 'Muncul setelah Deploy, berakhiran /exec.',
    saved: 'Sudah tersimpan, kosongkan kalau tidak berubah',
    submit: 'Hubungkan', working: 'Menghubungkan, sekitar satu menit…', openBot: 'Buka bot',
    missing: (names) => `Belum diisi: ${names.join(', ')}. Isi lewat menu JejakDuit → Setup bot di Sheet.`,
    badToken: 'Token Telegram ditolak. Salin ulang token dari BotFather.',
    badKey: 'API key OpenAI ditolak. Bikin key baru di platform.openai.com/api-keys.',
    badUrl: 'URL Web app harus berakhiran /exec. Salin dari Deploy → Manage deployments.',
    notPublic: 'URL Web app belum bisa dibuka Telegram. Di Deploy → Manage deployments → Edit, pilih Execute as "Me" dan Who has access "Anyone".',
    sayHi: 'Tinggal satu: buka bot barumu di Telegram, tekan Start, lalu klik Hubungkan lagi.',
    manyChats: 'Ada beberapa chat ke bot ini. Isi ALLOWED_CHAT_ID manual di Script Properties.',
    done: 'Selesai. Bot sudah kirim pesan ke Telegram kamu, coba balas: kopi 18rb',
    checkOk: 'Aman. Telegram terhubung dan tidak ada error.',
    checkNone: 'Bot belum terhubung. Buka menu JejakDuit → Setup bot.',
    checkError: (msg, pending) => `Telegram melaporkan error: ${msg}. Pesan yang belum terkirim: ${pending}.`,
  };

  return {
    editedCard, editNothing, editNoLabel, editSmall, editUnclear, editCancelled, editTarget, askUnclear, chatReply, balanceOne, askAnswer,
    DUP_NEW, DUP_CANCEL, mutasiRows, amountOnly, unsupported, failed, tapFailed, cashSmall,
    line, confirmCard, mergedCard, amountSuspicious, possibleDuplicate, help, start, noAmount, llmFailed, quotaReached,
    editIgnored, sheetBusy, tooManyItems, dateUnclear, unknownCommand, buttonExpired, alreadyProcessed, cancelled, setupChecks,
    categoryGroups, categoryList, accountList, ruleLearned, lastList, nothingToUndo,
    weeklyRecap, recapReminder, cashNudge, cashAskCard, nudgeLater, alert,
    emailBatchCard, rowMenu, selfTransfer, voiceHeading, voiceTooLong, voiceEmpty,
    photoSeen, notTransaction, notRupiah, receiptHeading, ewalletReceipt, ewalletEntry, paymentMethod, ewalletSkipped, mutasiAccount, mutasiAccountPicked,
    mutasiSummary, incomeType, incomeTypeDone, unreadableRow, skippedRow, INCOME_TYPES,
    monthlyReport, reportBadMonth, billBroken, billHeading, billMatch, billDue, billSkipped, billSame, billList,
    balanceCard, summaryCard, summaryBadMonth, cashUsage, cashMatch, cashNoAccount, cashHeading, cashBigDiff, cashLater,
    cashAdjustmentNote, reviewEmpty, reviewHeader, reviewFlagged, reviewChecked, reviewCashAsk, withHeading,
    moreInReview, pdfReading, pdfTooBig, pdfTooLong, pdfLocked, pdfSeen, pdfNotTransaction, pdfFailed, pdfEwallet, pdfWriting, pdfStopped, pdfCancelled, pdfAccount, pdfMismatch, pdfPreview,
    emailHow, emailAuto, emailTooOld, emailFailed, emailDone,
    setupUi,
  };
})();

if (typeof module !== 'undefined') module.exports = { Messages };
