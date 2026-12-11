/**
 * Cards: rebuild a ConfirmCard after Kategori/Akun/Undo, editing the same message
 * (APP_FLOW navigation: "ConfirmCard versi update (edit pesan yang sama)").
 * The card's row ids come from its keyboard; they are remembered while a picker replaces it.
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

  /** Before showing a picker on this message, remember which rows the card holds. */
  function remember(cb, deps) {
    const ids = idsFromKeyboard(cb.keyboard);
    if (ids.length > 1 && !deps.store.cardIds(cb.message_id)) deps.store.rememberCard(cb.message_id, ids);
  }

  /** Edit the message back to the ConfirmCard of its rows. */
  function restore(cb, fallbackId, deps, note) {
    const ids = deps.store.cardIds(cb.message_id) || idsFromKeyboard(cb.keyboard);
    const list = ids.length ? ids : [fallbackId];
    if (list.indexOf(fallbackId) < 0) list.push(fallbackId);
    const rows = list.map((id) => deps.store.getTransaction(id)).filter(Boolean);
    deps.tg.edit(cb.chat_id, cb.message_id, MSG().confirmCard(rows, opts(deps.store.context(), deps), note));
  }

  return { idsFromKeyboard, opts, remember, restore };
})();

if (typeof module !== 'undefined') module.exports = { Cards };
