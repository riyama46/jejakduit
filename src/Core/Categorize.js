/**
 * Categorize: Rules exact -> Rules contains (longest) -> Category aliases (token match,
 * longest wins, location words lose) -> LLM suggestion -> others + flag. Pure module.
 */
const Categorize = (() => {
  const merchant_ = () => (typeof Merchant !== 'undefined' ? Merchant : require('./Merchant.js').Merchant);

  const NT = () => (typeof Nature !== 'undefined' ? Nature : require('./Nature.js').Nature);

  const truthy_ = (v) => v === true || String(v).toUpperCase() === 'TRUE';
  function fits_(cat, type) {
    if (!truthy_(cat.active)) return false;
    if (cat.type === 'both') return true;
    return cat.type === (type === 'income' ? 'income' : 'expense');
  }
  const words_ = (s) => String(s || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  function byRule_(key, rules) {
    if (!key) return null;
    const exact = rules.find((r) => (r.match || 'exact') === 'exact' && r.pattern === key);
    if (exact) return exact;
    const contains = rules
      .filter((r) => r.match === 'contains' && r.pattern && key.indexOf(r.pattern) >= 0)
      .sort((a, b) => b.pattern.length - a.pattern.length);
    return contains[0] || null;
  }

  function byAlias_(text, cats, locationWords) {
    const hay = ` ${words_(text)} `;
    if (!hay.trim()) return null;
    const loc = new Set((locationWords || []).map((w) => words_(w)));
    let best = null;
    cats.forEach((cat) => {
      String(cat.aliases || '').split(',').map(words_).filter(Boolean).forEach((alias) => {
        if (hay.indexOf(` ${alias} `) < 0) return;
        const score = (loc.has(alias) ? 0 : 1000) + alias.length;
        if (!best || score > best.score) best = { cat, score };
      });
    });
    return best && best.cat;
  }

  /**
   * @param {{text?:string, merchant?:string, type:string, llmCategoryId?:string, nature?:string, natureGuess?:string}} item
   *   nature = the label Pal named himself, natureGuess = the AI's opinion (Core/Nature)
   * @param {{categories:Object[], rules:Object[], locationWords:string[]}} ctx
   * @return {{category_id:string, nature:string, source:string, flag:string, type_override?:string}}
   */
  function categorize(item, ctx) {
    if (item.type === 'transfer') return { category_id: '', nature: '', source: 'transfer', flag: '' };
    const cats = (ctx.categories || []).filter((c) => fits_(c, item.type));
    const byId = (id) => cats.find((c) => c.id === id);
    const text = [item.text, item.merchant].filter(Boolean).join(' ');
    const own = item.type === 'income' ? '' : NT().valid(item.nature);
    const nat = (cat) => own || NT().of(cat, text, item.natureGuess);

    const key = merchant_().normalize(item.merchant || item.text);
    const rule = byRule_(key, ctx.rules || []);
    if (rule) {
      const cat = byId(rule.category_id);
      const out = { category_id: rule.category_id || '', nature: own || rule.nature || nat(cat), source: 'rule', flag: '' };
      if (rule.type_override) out.type_override = rule.type_override;
      return out;
    }
    const alias = byAlias_(text, cats, ctx.locationWords);
    if (alias) return { category_id: alias.id, nature: nat(alias), source: 'alias', flag: '' };
    const llm = item.llmCategoryId && byId(item.llmCategoryId);
    if (llm) return { category_id: llm.id, nature: nat(llm), source: 'llm', flag: '' };
    const fb = item.type === 'income' ? 'income-others' : 'others';
    return { category_id: fb, nature: nat(byId(fb)), source: 'fallback', flag: 'others_uncat' };
  }

  return { categorize };
})();

if (typeof module !== 'undefined') module.exports = { Categorize };
