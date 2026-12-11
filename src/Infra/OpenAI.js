/**
 * OpenAI wrapper (DEC-003). Structured outputs (strict JSON schema) so JSON is never broken.
 * Model comes from State.llm_model. Retry 429/5xx: 2x (1s, 3s).
 * Never send Telegram file URLs (they contain the bot token): images go as base64 data URLs.
 */
const OpenAI = (() => {
  const URL = 'https://api.openai.com/v1/chat/completions';
  const nullable = (t) => ({ type: [t, 'null'] });

  function textSchema_(accounts) {
    const acc = { type: ['string', 'null'], enum: accounts.concat([null]) };
    return {
      name: 'transactions', strict: true,
      schema: {
        type: 'object', additionalProperties: false, required: ['items'],
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false,
              required: ['amount', 'type', 'account', 'to_account', 'category_id', 'merchant', 'note', 'day', 'month', 'year', 'time'],
              properties: {
                amount: { type: 'integer', description: 'Nominal rupiah, integer. "18rb" = 18000, "dua puluh ribu" = 20000.' },
                type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
                account: acc, to_account: acc,
                category_id: nullable('string'), merchant: { type: 'string' }, note: { type: 'string', description: 'Deskripsi singkat item, kata-kata Pal.' },
                day: nullable('integer'), month: nullable('integer'),
                year: Object.assign(nullable('integer'), { description: 'Hanya kalau tahun ditulis eksplisit. Jangan menebak.' }),
                time: Object.assign(nullable('string'), { description: 'HH:mm kalau disebut' }),
              },
            },
          },
        },
      },
    };
  }

  function systemPrompt_(ctx) {
    const cats = ctx.categories.filter((c) => c.active).map((c) => `${c.id} (${c.type}): ${c.name}; ${String(c.aliases || '').slice(0, 80)}`).join('\n');
    const rules = ctx.rules.slice(0, 50).map((r) => `${r.pattern} -> ${r.category_id}`).join('\n');
    return [
      'Kamu parser transaksi keuangan pribadi (Rupiah). Keluarkan daftar item sesuai schema.',
      `Sekarang: ${ctx.now} (WIB). Hari ini ${ctx.today}.`,
      `Akun valid: ${ctx.accounts.join(', ')}. Kalau akun tidak disebut, isi null (default ${ctx.defaultAccount}). "cash"/"tunai" = Cash.`,
      'Tanggal: isi day/month hanya kalau disebut tanggal tertentu; "kemarin", "tadi" dll biarkan day/month null. year hanya kalau tahun tertulis.',
      'amount selalu integer rupiah > 0. Jangan mengarang item tanpa nominal. Transfer antar akun sendiri: type transfer + to_account. Tarik tunai = transfer ke Cash.',
      'Satu pesan bisa banyak item. Jangan gabungkan item.',
      'Kategori (id (type): name; alias):', cats,
      rules ? 'Rules merchant -> kategori:\n' + rules : '',
    ].filter(Boolean).join('\n');
  }

  function call_(body) {
    const waits = [1000, 3000];
    for (let attempt = 0; ; attempt++) {
      let code = 0; let text = '';
      try {
        const res = UrlFetchApp.fetch(URL, {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { Authorization: 'Bearer ' + Props.get('OPENAI_API_KEY') }, payload: JSON.stringify(body),
        });
        code = res.getResponseCode(); text = res.getContentText();
      } catch (e) { code = 599; text = 'fetch failed'; }
      if (code === 200) return JSON.parse(text);
      if (!(code === 429 || code >= 500) || attempt >= waits.length) {
        const err = new Error(`openai ${code}: ${String(text).slice(0, 200)}`);
        err.kind = code === 429 ? 'openai_429' : code >= 500 ? 'openai_5xx' : 'openai_4xx';
        throw err;
      }
      Utilities.sleep(waits[attempt]);
    }
  }

  /** @return {{items:Object[]}} */
  function parseText(text, ctx) {
    const res = call_({
      model: ctx.model || Store.context().state.llm_model || 'gpt-4o-mini',
      temperature: 0,
      messages: [{ role: 'system', content: systemPrompt_(ctx) }, { role: 'user', content: String(text).slice(0, 1000) }],
      response_format: { type: 'json_schema', json_schema: textSchema_(ctx.accounts) },
    });
    const msg = res.choices && res.choices[0] && res.choices[0].message;
    if (!msg || msg.refusal || !msg.content) { const e = new Error('openai empty/refusal'); e.kind = 'openai_refusal'; throw e; }
    return JSON.parse(msg.content);
  }

  return { parseText };
})();
