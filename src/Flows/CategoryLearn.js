/**
 * Flow CategoryLearn (APP_FLOW): [Kategori] -> CategoryPicker (group, then category)
 * -> update row -> upsert Rule for the merchant -> ConfirmCard edited in place.
 */
const CategoryLearn = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const CARDS = () => (typeof Cards !== 'undefined' ? Cards : require('./Cards.js').Cards);
  const MER = () => (typeof Merchant !== 'undefined' ? Merchant : require('../Core/Merchant.js').Merchant);
  const FM = () => (typeof Fmt !== 'undefined' ? Fmt : require('../Fmt.js').Fmt);
  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('../Core/Nature.js').Nature);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const GROUP_ORDER = ['Living', 'Transport', 'Lifestyle', 'Personal', 'Growth', 'Other', 'System', 'Income'];

  function fits_(c, type) {
    return c.active && (c.type === 'both' || c.type === (type === 'income' ? 'income' : 'expense'));
  }

  /**
   * Remember the category for next time. Typed and spoken entries have no merchant: learn from the words
   * Pal used ("kopi tuku"). @return {string} the line to show, '' when there is nothing to learn from
   */
  function learn(row, cat, deps) {
    const name = row.merchant || (['text', 'voice'].indexOf(row.source) >= 0 ? FM().cap(row.note) : '');
    const pattern = name && MER().normalize(name);
    if (!pattern) return '';
    // Only a label Pal picked himself goes into the Rule; an automatic one stays free to follow the words.
    const nature = row.nature && row.nature !== NT().ofRow(row, [cat]) ? row.nature : '';
    deps.store.upsertRule({ pattern, match: 'exact', category_id: cat.id, nature, source: 'correction', now: D().iso(deps.now()) });
    return MSG().ruleLearned(name, cat.name);
  }

  /** parts = callback_data split by '|'. @return {boolean} handled */
  function handle(parts, cb, deps) {
    const [op, id, arg] = parts;
    const row = deps.store.getTransaction(id);
    if (!row || row.status !== 'ok' || row.type === 'transfer') { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
    const ctx = deps.store.context();
    const o = CARDS().opts(ctx, deps);
    const cats = ctx.categories.filter((c) => fits_(c, row.type));

    if (op === 'c') {
      CARDS().remember(cb, deps);
      const groups = GROUP_ORDER.filter((g) => cats.some((c) => c.group === g))
        .concat(Array.from(new Set(cats.map((c) => c.group))).filter((g) => GROUP_ORDER.indexOf(g) < 0));
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().categoryGroups(row, groups, o));
    } else if (op === 'cg') {
      deps.tg.edit(cb.chat_id, cb.message_id, MSG().categoryList(row, arg, cats.filter((c) => c.group === arg), o));
    } else if (op === 'cs') {
      const cat = cats.find((c) => c.id === arg);
      if (!cat) { deps.tg.answerCallback(cb.callback_id, MSG().buttonExpired()); return true; }
      const patch = { category_id: cat.id, flag: row.flag === 'others_uncat' ? '' : row.flag };
      patch.nature = NT().after(row, Object.assign({}, row, patch), ctx.categories);
      deps.store.updateTransaction(id, patch);
      const note = learn(Object.assign({}, row, patch), cat, deps);
      CARDS().restore(cb, id, deps, note);
    } else {
      return false;
    }
    deps.tg.answerCallback(cb.callback_id, '');
    return true;
  }
  return { handle, learn };
})();

if (typeof module !== 'undefined') module.exports = { CategoryLearn };
