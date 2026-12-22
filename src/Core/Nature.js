/**
 * Nature: the need/want label of an expense (CHANGE v1.3.0). Food is split by its words; the other categories
 * follow default_nature in the Categories tab, then the defaults below. '' = no label. Pure module.
 */
const Nature = (() => {
  const VALUES = ['need', 'want'];
  /** For categories whose default_nature is empty in the Sheet. */
  const DEFAULTS = { food: 'need', 'barber-selfcare': 'need', sport: 'want' };
  // Main meals and groceries win over coffee and snacks: "makan siang sama kopi" is a meal.
  const MEAL = ['makan siang', 'makan malam', 'makan pagi', 'sarapan', 'lunch', 'dinner', 'breakfast', 'nasi',
    'belanja dapur', 'belanja bulanan', 'groceries', 'sembako', 'beras', 'sayur', 'telur', 'minyak goreng'];
  const TREAT = ['kopi', 'ngopi', 'kopsus', 'coffee', 'coffe', 'cafe', 'kafe', 'warkop', 'starbucks', 'tomoro', 'latte', 'americano', 'cappuccino', 'matcha',
    'jajan', 'jajanan', 'ngemil', 'cemilan', 'camilan', 'snack', 'snacks', 'snek', 'boba', 'es krim', 'ice cream', 'mixue', 'chatime', 'thai tea', 'milk tea',
    'kue', 'cake', 'donat', 'dessert', 'coklat', 'cokelat', 'permen', 'keripik', 'martabak', 'gorengan'];

  const words_ = (s) => ` ${String(s || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const has_ = (hay, list) => list.some((w) => hay.indexOf(` ${w} `) >= 0);
  const valid = (v) => (VALUES.indexOf(v) >= 0 ? v : '');

  /**
   * @param {Object|null|undefined} cat Categories row
   * @param {string} text note and merchant
   * @param {string} [guess] the AI's opinion, used only for food without a known word
   */
  function of(cat, text, guess) {
    if (!cat || cat.type === 'income') return '';
    if (cat.id === 'food') {
      const hay = words_(text);
      if (has_(hay, MEAL)) return 'need';
      if (has_(hay, TREAT)) return 'want';
      if (valid(guess)) return guess;
    }
    return valid(cat.default_nature) || DEFAULTS[cat.id] || '';
  }

  /** Label a Transactions row gets by itself. */
  function ofRow(row, categories) {
    if (row.type !== 'expense') return '';
    return of((categories || []).find((c) => c.id === row.category_id), [row.note, row.merchant].filter(Boolean).join(' '));
  }

  /** Label after a row changed: follows the new row, unless Pal had picked a label of his own. */
  function after(before, now, categories) {
    if (now.type !== 'expense') return '';
    const own = valid(before.nature);
    return own && own !== ofRow(before, categories) ? own : ofRow(now, categories);
  }

  /** True when Pal names a label in the message, so the AI's label is his and not a guess. */
  const stated = (text) => /\b(need|want|kebutuhan|keinginan|butuh|pengen)\b/i.test(String(text || ''));

  return { of, ofRow, after, stated, valid, VALUES };
})();

if (typeof module !== 'undefined') module.exports = { Nature };
