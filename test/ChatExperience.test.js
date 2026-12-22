// Chat flows as Pal meets them: every case here was a wrong record, a dead end or a misleading reply.
import { describe, it, expect, vi } from 'vitest';
const { Router } = require('../src/Router.js');
const { EmailIngest } = require('../src/Flows/EmailIngest.js');
const { Messages } = require('../src/Messages.js');
const { makeDeps } = require('./helpers/fakes.js');

const DATE = 1796994000; // 2026-12-11 20:00 WIB (Friday)
function chat(opts = {}) {
  const h = makeDeps(opts);
  const seen = new Set();
  Object.assign(h.deps.store, { inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; }, inboxStart: () => {} });
  let uid = 9000;
  h.message = (m) => Router.route({ update_id: ++uid, message: Object.assign({ message_id: 1, date: DATE, chat: { id: 42 } }, m) }, h.deps);
  h.say = (text) => h.message({ text });
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  // Tap a button by its label on the current state of a message, as Telegram would send it.
  h.shown = {};
  h.tap = (mid, label) => {
    const card = h.shown[mid] || h.sent[mid - 101];
    const btn = card.keyboard.flat().find((b) => b.text === label);
    if (!btn) throw new Error(`no button "${label}" in ${JSON.stringify(card.keyboard)}`);
    const n = h.edits.length;
    const r = Router.route({ update_id: ++uid, callback_query: { id: 'q' + uid, from: { id: 42 }, data: btn.callback_data,
      message: { message_id: mid, chat: { id: 42 }, text: strip(card.text), reply_markup: { inline_keyboard: card.keyboard } } } }, h.deps);
    if (h.edits.length > n) h.shown[mid] = h.edits[h.edits.length - 1].card;
    return r;
  };
  h.labels = (mid) => ((h.shown[mid] || h.sent[mid - 101]).keyboard || []).flat().map((b) => b.text);
  return h;
}
const row = (o) => Object.assign({ status: 'ok', type: 'expense', account: 'BCA', to_account: '', txn_date: '2026-12-11', source: 'text', inbox_update_id: '1',
  created_at: '2026-12-11T19:00:00+07:00', nature: '', flag: '', merchant: '', category_id: 'food', note: 'kopi', amount: 18000 }, o);
const item = (o) => Object.assign({ type: 'expense', account: null, note: 'bakso', day: null, month: null, year: null, time: null, date_text: null }, o);

describe('dates', () => {
  it('AI path: "kemarin" is not recorded as today', () => {
    const h = chat({ aiResult: { items: [item({ amount: 20000 })] } });
    h.say('kemarin makan bakso dua puluh ribu');
    expect(h.tx[0].txn_date).toBe('2026-12-10');
  });
  it('AI path: a date per item', () => {
    const h = chat({ aiResult: { items: [item({ amount: 20000, date_text: 'kemarin' }), item({ amount: 5000, note: 'parkir' })] } });
    h.say('kemarin bakso dua puluh ribu terus hari ini parkir lima ribu');
    expect(h.tx.map((r) => r.txn_date)).toEqual(['2026-12-10', '2026-12-11']);
  });
  it('AI path: an unclear phrase asks instead of guessing today', () => {
    const h = chat({ aiResult: { items: [item({ amount: 20000, date_text: 'waktu itu' })] } });
    h.say('waktu itu bakso dua puluh ribu');
    expect(h.tx).toHaveLength(0);
    expect(h.sent[0].text).toMatch(/^Tanggal untuk "bakso" nggak jelas/);
  });
  it.each([
    ['kopi 18rb, kemarin bensin 50rb', ['2026-12-11', '2026-12-10']],
    ['kemarin bensin 50rb, kopi 18rb', ['2026-12-10', '2026-12-10']],
    ['kemarin bensin 50rb, tadi kopi 18rb', ['2026-12-10', '2026-12-11']],
    ['bensin 50rb, kopi 18rb kemarin', ['2026-12-10', '2026-12-10']],
    ['kemarin\nbensin 50rb\nkopi 18rb', ['2026-12-10', '2026-12-10']],
  ])('fast path %j', (text, dates) => {
    const h = chat();
    h.say(text);
    expect(h.tx.map((r) => r.txn_date)).toEqual(dates);
    expect(h.aiCalls).toHaveLength(0);
  });
});

describe('duplicates', () => {
  it('second purchase of the same amount can still be recorded', () => {
    const h = chat({ rows: [row({ id: 'T0001', txn_time: '' })] });
    h.say('kopi 18rb');
    expect(h.tx).toHaveLength(1);
    expect(h.tx[0].txn_time).toBe('20:00'); // filled by the merge
    expect(h.labels(101)).toEqual(['Ganti kategori', 'Ganti akun', 'Bukan, catat baru']);
    h.tap(101, 'Bukan, catat baru');
    expect(h.tx).toHaveLength(2);
    expect(h.tx[0].txn_time).toBe('');
    expect(h.shown[101].text).toBe('Dicatat: − Rp18.000 Kopi · BCA · Food');
    expect(h.deps.store.openPending()).toHaveLength(0);
  });
  it('merged card: category can be changed and the message stays a merged card', () => {
    const h = chat({ rows: [row({ id: 'T0001' })] });
    h.say('kopi 18rb');
    h.tap(101, 'Ganti kategori'); h.tap(101, 'Other'); h.tap(101, 'Others');
    expect(h.tx[0].category_id).toBe('others');
    expect(h.shown[101].text).toMatch(/^Sudah ada di catatan, jadi nggak aku catat dua kali\.\n− Rp18\.000 Kopi · BCA · Others/);
  });
  it('/review: a button still means the row it names after another match was undone', () => {
    const h = chat({ rows: [row({ id: 'T0001', txn_time: '08:00' }), row({ id: 'T0002', txn_time: '12:00', note: 'es kopi' })] });
    h.say('kopi 18rb');
    h.tx[0].status = 'void';
    h.say('/review');
    expect(h.sent[2].text).toMatch(/^Ada 1 transaksi/);
    expect(h.sent[2].keyboard.flat()[0]).toEqual({ text: '12:00 Es kopi', callback_data: 'p|P0001|1' });
  });
  it('more matches than buttons: "Transaksi baru" never merges', () => {
    const h = chat({ rows: [1, 2, 3, 4, 5, 6].map((i) => row({ id: 'T000' + i })) });
    h.say('kopi 18rb');
    h.tap(101, 'Transaksi baru');
    expect(h.tx).toHaveLength(7);
  });
  it('a photo whose row was undone can be sent again', () => {
    const doc = { doc_kind: 'receipt', payment_method_hint: 'cash', currency: 'IDR', year_visible: false, merchant: 'Warung', total: 20000, items_count: 1, items_summary: 'bakso', transactions: [] };
    const h = chat({ aiResult: doc });
    const photo = { photo: [{ file_id: 'A', file_unique_id: 'U' }] };
    h.message(photo); h.tap(101, 'Undo'); h.message(photo);
    expect(h.tx).toHaveLength(2);
  });
});

describe('editing cards', () => {
  const four = 'parkir 5rb cash, kopi 18rb cash, roti 10rb cash, bakso 20rb cash';
  it('more than 3 items: each can be changed, and the card comes back complete', () => {
    const h = chat();
    h.say(four);
    h.tap(101, 'Ubah #3'); h.tap(101, 'Undo');
    expect(h.tx[2].status).toBe('void');
    expect(h.shown[101].text).toContain('3. <s>− Rp10.000 Roti · Cash');
    expect(h.labels(101)).toEqual(['Ubah #1', 'Ubah #2', 'Balikin #3', 'Ubah #4']);
    h.tap(101, 'Balikin #3');
    expect(h.tx[2].status).toBe('ok');
  });
  it('/last: change the category, the list stays a list', () => {
    const h = chat();
    h.say(four); h.say('/last');
    h.tap(102, 'Ubah #1'); h.tap(102, 'Ganti akun'); h.tap(102, 'BNI');
    expect(h.shown[102].text).toMatch(/^4 transaksi terakhir:\n1\. − Rp20\.000 Bakso · BNI/);
    expect(h.labels(102)).toHaveLength(4);
  });
  it('voice card keeps its transcript after an edit', () => {
    const h = chat({ aiResult: 'parkir 5rb cash & kopi 18rb cash' });
    h.message({ voice: { file_id: 'V', duration: 3 } });
    h.tap(101, 'Akun #1'); h.tap(101, 'BCA');
    expect(h.shown[101].text).toMatch(/^🎙 "parkir 5rb cash &amp; kopi 18rb cash"\nDicatat 2 transaksi:\n− Rp5\.000 Parkir · BCA/);
  });
  it('mutasi rows can be changed under their summary', () => {
    const t = (o) => Object.assign({ day: 8, month: 12, year: null, time: null, direction: 'out', counterparty: '', ref_no: '', pending: false, readable: true, raw: '' }, o);
    const h = chat({ aiResult: { doc_kind: 'mutasi', bank: 'BCA', currency: 'IDR', transactions: [t({ amount: 35000, description: 'DEBIT TOKO' }), t({ amount: 9000, description: 'DEBIT LAIN' })] } });
    h.message({ photo: [{ file_id: 'A', file_unique_id: 'U' }] });
    const head = h.sent[0].text.split('\n').slice(0, 2).join('\n');
    h.tap(101, 'Ubah #1'); h.tap(101, 'Ganti kategori'); h.tap(101, 'Living'); h.tap(101, 'Food');
    expect(h.shown[101].text.startsWith(head + '\n− Rp35.000')).toBe(true);
    expect(h.shown[101].text).toContain('· Food');
    expect(h.labels(101)).toEqual(['Ubah #1', 'Ubah #2']);
  });
  it('/review row: Batal brings back [Sudah benar]', () => {
    const h = chat({ rows: [row({ id: 'T0001', category_id: 'others', flag: 'others_uncat' })] });
    h.say('/review');
    h.tap(102, 'Ganti kategori'); h.tap(102, 'Batal');
    expect(h.labels(102)).toEqual(['Ganti kategori', 'Sudah benar']);
  });
  it('unknown category: the card says so and puts [Pilih kategori] first', () => {
    const h = chat();
    h.say('zzz 18rb');
    expect(h.sent[0].text).toBe('Dicatat: − Rp18.000 Zzz · BCA · Others\nAku belum tahu ini kategori apa.');
    expect(h.sent[0].keyboard[0]).toEqual([{ text: 'Pilih kategori', callback_data: 'c|T0001' }]);
  });
  it('a transfer has no category button that leads nowhere', () => {
    const c = Messages.confirmCard([row({ id: 'T0001', type: 'transfer', to_account: 'Cash', category_id: '' })], { today: '2026-12-11', categoryName: (x) => x });
    expect(c.keyboard.flat().map((b) => b.text)).toEqual(['Ganti akun', 'Undo']);
  });
});

describe('learning from typed corrections (beyond spec v1.0)', () => {
  it('a corrected typed entry is right the next time', () => {
    const h = chat();
    h.say('tuku 18rb cash');
    h.tap(101, 'Pilih kategori'); h.tap(101, 'Living'); h.tap(101, 'Food');
    expect(h.shown[101].text).toMatch(/Oke, Tuku → Food\. Lain kali otomatis\.$/);
    h.say('tuku 25rb cash');
    expect(h.tx[1].category_id).toBe('food');
  });
});

describe('e-wallet in typed entries (beyond spec v1.0)', () => {
  it('"kopi 18rb gopay" is asked, not double counted', () => {
    const h = chat();
    h.say('kopi 18rb gopay');
    expect(h.tx).toHaveLength(0);
    expect(h.sent[0].text).toBe('Kopi Rp18.000 dibayar pakai GoPay ya? Top up GoPay sudah dihitung pengeluaran, jadi ini nggak aku catat lagi biar nggak dobel.');
    h.tap(101, 'Oke, jangan dicatat');
    expect(h.shown[101].text).toBe('Oke, nggak aku catat (sudah terhitung dari top up).');
    expect(h.tx).toHaveLength(0);
  });
  it('[Bukan, catat] asks the account and writes', () => {
    const h = chat();
    h.say('kopi 18rb pakai dana');
    h.tap(101, 'Bukan, catat');
    expect(h.shown[101].text).toBe('Rp18.000 ini bayarnya pakai apa?');
    h.tap(101, 'Cash');
    expect(h.tx[0]).toMatchObject({ account: 'Cash', amount: 18000, category_id: 'food' });
    expect(h.shown[101].text).toBe('Dicatat: − Rp18.000 Kopi · Cash · Food');
  });
  it('AI path, and other items in the message are still recorded', () => {
    const h = chat({ aiResult: { items: [item({ amount: 20000, paid_with: 'shopeepay' }), item({ amount: 5000, note: 'parkir', account: 'Cash' })] } });
    h.say('bakso dua puluh ribu pakai shopeepay terus parkir lima ribu cash');
    expect(h.tx.map((r) => r.note)).toEqual(['parkir']);
    expect(h.sent[0].text).toMatch(/^Bakso Rp20\.000 dibayar pakai ShopeePay ya\?/);
  });
  it('a top up is still a normal expense', () => {
    const h = chat({ aiResult: { items: [item({ amount: 50000, note: 'top up gopay', paid_with: null })] } });
    h.say('top up gopay 50rb');
    expect(h.tx[0]).toMatchObject({ amount: 50000, category_id: 'e-wallet-top-up' });
  });
});

describe('commands as plain words (beyond spec v1.0)', () => {
  it('"Saldo?" and "undo" work without a slash and without AI', () => {
    const h = chat({ balances: [{ account: 'Cash', balance: 5000, liquid: true }] });
    h.say('Saldo?');
    expect(h.sent[0].text).toMatch(/^Saldo sekarang/);
    h.say('kopi 18rb cash'); h.tx[0].created_at = '2026-12-11T20:00:00+07:00';
    h.say('batalin');
    expect(h.tx[0].status).toBe('void');
    expect(h.aiCalls).toHaveLength(0);
  });
  it('only as the whole message: "saldo ovo 50rb" is still an entry', () => {
    const h = chat({ aiResult: { items: [item({ amount: 50000, note: 'saldo ovo' })] } });
    h.say('saldo ovo 50rb');
    expect(h.tx[0].amount).toBe(50000);
  });
});

describe('quick and honest replies', () => {
  it('text without any number answers at once, without AI', () => {
    const h = chat();
    h.say('halo');
    expect(h.sent[0].text).toMatch(/^Aku nggak nemu nominal/);
    expect(h.aiCalls).toHaveLength(0);
  });
  it('only an amount: asks what it was for', () => {
    const h = chat();
    h.say('50rb');
    expect(h.sent[0].text).toBe('Rp50.000 buat apa? Kirim dengan keterangannya, misal: kopi 50.000.');
    expect(h.aiCalls).toHaveLength(0);
  });
  it('amount first works without AI, a count does not become money', () => {
    const h = chat({ aiResult: { items: [] } });
    h.say('18rb kopi cash');
    expect(h.tx[0]).toMatchObject({ amount: 18000, note: 'kopi', account: 'Cash' });
    expect(h.aiCalls).toHaveLength(0);
    h.say('2 kopi');
    expect(h.tx).toHaveLength(1);
  });
  it('small amount in a list says which item', () => {
    const h = chat();
    h.say('parkir 2, kopi 18rb');
    expect(h.sent[0].text).toBe('Rp2 untuk "parkir" kecil banget. Maksudnya Rp2.000?');
  });
  it('sticker -> says what it can read; image file is read as a photo', () => {
    const h = chat({ aiResult: { doc_kind: 'other' } });
    h.message({ sticker: { file_id: 'S' } });
    expect(h.sent[0].text).toMatch(/^Aku cuma bisa baca teks/);
    h.message({ document: { file_id: 'D', file_unique_id: 'DU', mime_type: 'image/png' } });
    expect(h.aiCalls[0].blob).toEqual({ fileId: 'D' });
  });
  it('a failure that is not the AI does not blame it or invite a double entry', () => {
    const h = chat();
    h.deps.store.appendTransactions = () => { throw new Error('boom'); };
    h.say('kopi 18rb');
    expect(h.sent[0].text).toBe('Ada yang gagal di sisiku. Cek /last dulu: kalau belum tercatat, kirim ulang.');
  });
  it('a failed tap answers on the button, no chat message', () => {
    const h = chat();
    h.say('kopi 18rb');
    h.deps.store.updateTransaction = () => { throw new Error('boom'); };
    h.tap(101, 'Undo');
    expect(h.sent).toHaveLength(1);
    expect(h.answers).toEqual(['Gagal, coba tap lagi.']);
  });
  it('busy Sheet at the very start still gets a reply', () => {
    const h = chat();
    h.deps.store.inboxStart = () => { throw Object.assign(new Error('lock'), { kind: 'lock_timeout' }); };
    h.say('kopi 18rb');
    expect(h.sent[0].text).toMatch(/^Sheet lagi sibuk/);
  });
});

describe('email noise', () => {
  it('a first run with many mails is split into readable cards, all silent', () => {
    const fs = require('node:fs'); const path = require('node:path');
    const html = fs.readFileSync(path.join(__dirname, 'fixtures/email/bca_qris.html'), 'utf8');
    const h = makeDeps();
    const mails = Array.from({ length: 23 }, (_, i) => ({ id: 'm' + i, from: 'bca@bca.co.id', subject: 'x', body: html.replace(/32,000/g, `${i + 10},000`).replace('REFQRIS0001', 'REF' + i) }));
    h.deps.gmail = { fetch: () => mails, mark: () => {} };
    EmailIngest.run(h.deps);
    expect(h.sent.map((c) => c.text.split('\n')[0])).toEqual(['10 transaksi baru dari email:', '10 transaksi baru dari email:', '3 transaksi baru dari email:']);
    expect(h.sentOpts.every((o) => o.disable_notification)).toBe(true);
  });
});

describe('Telegram.edit', () => {
  it('ignores "message is not modified", still throws on other errors', () => {
    const vm = require('node:vm'); const fs = require('node:fs'); const path = require('node:path');
    let reply = 'Bad Request: message is not modified';
    const ctx = { Props: { get: () => 'x' }, Utilities: { sleep: vi.fn() }, UrlFetchApp: { fetch: () => ({ getResponseCode: () => 400, getContentText: () => JSON.stringify({ ok: false, description: reply }) }) } };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/Infra/Telegram.js'), 'utf8') + ';globalThis.T = Telegram;', ctx);
    expect(ctx.T.edit(1, 2, { text: 'a' })).toBeNull();
    reply = 'Bad Request: chat not found';
    expect(() => ctx.T.edit(1, 2, { text: 'a' })).toThrow(/chat not found/);
  });
});
