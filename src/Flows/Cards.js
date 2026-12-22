/**
 * Cards: rebuild a ConfirmCard after Kategori/Akun/Undo, editing the same message
 * (APP_FLOW navigation: "ConfirmCard versi update (edit pesan yang sama)").
 * What the card was comes from its keyboard and text; it is remembered while a picker replaces it.
 */
const Cards = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);

  /** T-ids referenced by an inline keyboard, in order, unique. */
  function idsFromKeyboard(keyboard) {
    const ids = [];
    (keyboard || []).forEach((row) => row.forEach((b) => {
      const id = String(b.callback_data || '').split('|')[1];
      if (/^T\d+$/.test(id || '') && ids.indexOf(id) < 0) ids.push(id);
    }));
    return ids;
  }

  function opts(ctx, deps) {
    const names = {};
    ctx.categories.forEach((c) => { names[c.id] = c.name; });
    return { today: D().ymd(deps.now()), categoryName: (id) => names[id] || id };
  }

  /**
   * What a card is, read from its buttons: e email batch, l /last, s mutasi, r /review row, d merged, c confirm.
   * '' = a picker or question, whose text and rows must not be taken for a card.
   */
  function kindOf_(keyboard) {
    const data = [];
    (keyboard || []).forEach((row) => row.forEach((b) => data.push(String(b.callback_data || '').split('|'))));
    const has = (op) => data.find((d) => d[0] === op);
    if (!data.length || ['x', 'cg', 'cs', 'as'].some(has)) return '';
    if (has('rv')) return 'r';
    if (has('m')) return has('m')[2] || 'e';
    if (has('p')) return !(has('c') || has('a')) ? '' : has('p')[2] === '1' ? 'c' : 'd'; // option 1 = [Balikin seperti semula] on an edited card
    return 'c';
  }

  /** Lines above the rows (voice transcript, receipt or mutasi summary), so an edit does not lose them. */
  function headingOf_(text) {
    const lines = String(text || '').split('\n');
    const i = lines.findIndex((l) => /^(Dicatat|Diubah|Dibatalkan|Sudah ada|\d+ transaksi |\d+\. |[−+⇄] )/.test(l));
    return i > 0 ? lines.slice(0, i).join('\n') : '';
  }

  /** Card of the tapped message: {kind, heading (plain text), ids} or null when it cannot be told. */
  function read_(cb, deps) {
    const stored = deps.store.cardIds(cb.message_id);
    if (stored && /^@/.test(stored[0])) return { kind: stored[0].charAt(1), heading: decodeURIComponent(stored[0].slice(2)), ids: stored.slice(1) };
    const kind = kindOf_(cb.keyboard);
    const ids = idsFromKeyboard(cb.keyboard);
    return kind && ids.length ? { kind, heading: headingOf_(cb.text), ids } : null;
  }

  /** Before this message changes, remember what the card was and which rows it holds. */
  function remember(cb, deps) {
    if (deps.store.cardIds(cb.message_id)) return;
    const card = read_(cb, deps);
    if (card) deps.store.rememberCard(cb.message_id, ['@' + card.kind + encodeURIComponent(card.heading)].concat(card.ids));
  }

  /** Edit the message back to the card it was, with current row values. */
  function restore(cb, fallbackId, deps, note) {
    const card = read_(cb, deps) || { kind: 'c', heading: '', ids: [] };
    const list = card.ids.slice();
    if (list.indexOf(fallbackId) < 0) list.push(fallbackId);
    const rows = list.map((id) => deps.store.getTransaction(id)).filter(Boolean);
    const o = opts(deps.store.context(), deps);
    const M = MSG();
    let out;
    if (card.kind === 'e') out = M.emailBatchCard(rows, o, note);
    else if (card.kind === 'l') out = M.lastList(rows, o, note);
    else if (card.kind === 's') out = M.mutasiRows(rows, o, note);
    else if (card.kind === 'd') out = M.mergedCard(rows[0], o, '', note);
    else if (card.kind === 'r' && rows[0].flag && rows[0].status === 'ok') out = M.reviewFlagged(rows[0], o);
    else out = M.confirmCard(rows, o, note);
    const heading = card.kind === 'r' ? '' : typeof Fmt !== 'undefined' ? Fmt.esc(card.heading) : require('../Fmt.js').Fmt.esc(card.heading);
    deps.tg.edit(cb.chat_id, cb.message_id, M.withHeading(heading, out));
  }

  /** [Ubah #n] on a list card: show the row menu on the same message. */
  function menu(parts, cb, deps) {
    const row = deps.store.getTransaction(parts[1]);
    if (!row || row.status !== 'ok') { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
    remember(cb, deps);
    deps.tg.edit(cb.chat_id, cb.message_id, MSG().rowMenu(row, opts(deps.store.context(), deps)));
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }

  return { idsFromKeyboard, opts, remember, restore, menu };
})();

if (typeof module !== 'undefined') module.exports = { Cards };
