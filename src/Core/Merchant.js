/**
 * Merchant: normalise merchant names so Rules match across sources. Pure module.
 * "MCDONALD'S DT12345" -> "MCDONALDS".
 */
const Merchant = (() => {
  /** @param {string} name @return {string} */
  function normalize(name) {
    let s = String(name || '').toUpperCase();
    s = s.replace(/['’`]/g, '');           // apostrophes join words: MCDONALD'S -> MCDONALDS
    s = s.replace(/[^A-Z0-9 ]+/g, ' ');      // other punctuation -> space
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/^QR /, '');
    const tokens = s.split(' ');
    // drop trailing terminal/branch codes (tokens containing digits), keep at least one token
    while (tokens.length > 1 && /\d/.test(tokens[tokens.length - 1])) tokens.pop();
    return tokens.join(' ');
  }
  return { normalize };
})();

if (typeof module !== 'undefined') module.exports = { Merchant };
