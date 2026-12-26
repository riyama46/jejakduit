// Simulated Google services for end-to-end tests of the real bundle (src/ in one global scope).
// Copies the Sheets behaviours that bite: "2026-12-22" / "18:40" strings turn into Date cells unless
// the cell is plain text, "=..." becomes a formula, and ranges outside the grid throw.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WIB = 7 * 3600000;
const LMT = WIB + 432000; // Asia/Jakarta before 1924 is +07:07:12, which is what time-only cells use.

function parseInput(v, fmt, ctx) {
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (v[0] === '=') return '#FORMULA!';
  if (fmt === '@') return v;
  const D = vm.runInContext('Date', ctx);
  let m = v.match(/^(\d{4})-(\d\d)-(\d\d)$/);
  if (m) return new D(Date.UTC(+m[1], m[2] - 1, +m[3]) - WIB);
  m = v.match(/^(\d\d?):(\d\d)$/);
  if (m) return new D(Date.UTC(1899, 11, 30, +m[1], +m[2]) - LMT);
  if (/^[+-]?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  return v;
}

function makeSheet(name, rows, ctx, max) {
  const cells = rows.map((r) => r.slice());
  const fmts = {};
  const grid = { rows: max || Math.max(rows.length, 1) + 3, cols: 26 };
  const lastRow = () => { let n = cells.length; while (n && !(cells[n - 1] || []).some((v) => v !== '' && v !== undefined)) n--; return n; };
  const lastCol = () => cells.reduce((m, r) => { let n = (r || []).length; while (n && (r[n - 1] === '' || r[n - 1] === undefined)) n--; return Math.max(m, n); }, 0);
  return {
    getName: () => name, getLastRow: lastRow, getLastColumn: lastCol, getMaxRows: () => grid.rows, getMaxColumns: () => grid.cols,
    setFrozenRows() {}, insertColumnsAfter: (_, n) => { grid.cols += n; }, insertRowsAfter: (_, n) => { grid.rows += n; },
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || r + nr - 1 > grid.rows || c + nc - 1 > grid.cols) throw new Error(`${name}: The coordinates of the range are outside the dimensions of the sheet.`);
      const each = (f) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) f(i, j, r - 1 + i, c - 1 + j); };
      const range = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_x, j) => { const v = (cells[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })),
        setNumberFormat: (f) => { each((i, j, a, b) => { fmts[a + ',' + b] = f; }); return range; },
        setNumberFormats: (f) => { each((i, j, a, b) => { fmts[a + ',' + b] = f[i][j]; }); return range; },
        setValues: (v) => {
          if (v.length !== nr || v.some((x) => x.length !== nc)) throw new Error(name + ': data does not match range');
          each((i, j, a, b) => { while (cells.length <= a) cells.push([]); cells[a][b] = parseInput(v[i][j], fmts[a + ',' + b], ctx); });
          return range;
        },
        setValue: (v) => range.setValues([[v]]),
      };
      return range;
    },
    getDataRange() { return this.getRange(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)); },
    objects() { const h = cells[0]; return cells.slice(1).map((r) => Object.fromEntries(h.map((k, j) => [k, r[j] === undefined ? '' : r[j]]))); },
  };
}

/** @param {{tabs, mails, ai}} o tabs = {name: rows[][]}; mails = [{id, from, subject, body}]; ai = {text, image, voice} replies */
function makeGas({ tabs, mails = [], ai = {}, now = '2026-12-22T05:00:00Z' }) {
  const root = path.join(__dirname, '../../src');
  const files = [];
  (function walk(d) { fs.readdirSync(d).sort().forEach((f) => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); }); })(root);
  const props = {}; const cache = {}; const tg = []; const triggers = []; const labels = {};
  let mid = 500; let uid = 1000;
  const ctx = { console: { log() {}, warn() {}, error(...a) { throw new Error('console.error: ' + a.join(' ')); } } };
  vm.createContext(ctx);
  vm.runInContext(`{ const R = Date; const t = ${Date.parse(now)}; globalThis.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(t); } static now() { return t; } }; }`, ctx);
  const sheets = {};
  Object.keys(tabs).forEach((n) => { sheets[n] = makeSheet(n, tabs[n], ctx); });
  const ss = {
    getName: () => 'JejakDuit - Dev', getSpreadsheetTimeZone: () => 'Asia/Jakarta',
    getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n, [], ctx, 5)),
  };
  const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)), getBlob: () => ({ getContentType: () => 'image/jpeg', getBytes: () => [1], copyBlob() { return this; }, setName() { return this; } }) });
  const threads = mails.map((m) => ({
    addLabel: (l) => { labels[m.id] = l; },
    getMessages: () => [{ getId: () => m.id, getFrom: () => m.from, getSubject: () => m.subject, getBody: () => m.body, getDate: () => new Date(m.at || now) }],
  }));
  const trigger = (fn) => { const b = { timeBased: () => b, everyMinutes: () => b, onWeekDay: () => b, onMonthDay: () => b, atHour: () => b, nearMinute: () => b, everyDays: () => b, create: () => triggers.push({ getHandlerFunction: () => fn }) }; return b; };
  Object.assign(ctx, {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { if (String(v).length > 9000) throw new Error('property too large'); props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = String(v); } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: { WeekDay: { SUNDAY: 0 }, getService: () => ({ getUrl: () => '' }), getProjectTriggers: () => triggers.slice(), deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1), newTrigger: trigger },
    GmailApp: { search: () => threads, getUserLabelByName: (n) => n, createLabel: (n) => n },
    ContentService: { createTextOutput: () => 'content' }, HtmlService: { createHtmlOutput: () => 'html' },
    Utilities: {
      getUuid: () => 'aaaa-bbbb', sleep() {}, base64Encode: (b) => Buffer.from(Int8Array.from(b)).toString('base64'),
      formatDate: (d, tz, f) => { if (f !== 'HH:mm') throw new Error('fmt'); return new Date(d.getTime() + (d.getUTCFullYear() < 1924 ? LMT : WIB)).toISOString().slice(11, 16); },
    },
    UrlFetchApp: {
      fetchAll(reqs) { return reqs.map((r) => this.fetch(r.url, r)); },
      fetch(url, o = {}) {
        if (url.includes('audio/transcriptions')) return res(200, { text: ai.voice });
        if (url.includes('openai.com/v1/models')) return res(200, {});
        if (url.includes('openai.com/v1/responses')) {
          const p = JSON.parse(o.payload); (ai.pdf.sent = ai.pdf.sent || []).push(p.input[1].content[0].file_data); const page = Number((p.input[0].content.match(/HALAMAN (\d+)/) || [])[1]);
          return res(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(page ? { rows: ai.pdf.pages[page - 1] } : ai.pdf.head) }] }] });
        }
        if (url.includes('openai.com')) {
          const img = String(o.payload).includes('image_url');
          return res(200, { choices: [{ message: { content: JSON.stringify(img ? ai.image : ai.text) } }] });
        }
        if (url.endsWith('/exec')) return res(200, 'ok');
        if (url.includes('/file/bot')) {
          const r = res(200, ''); const b = r.getBlob();
          return ai.pdf ? Object.assign(r, { getBlob: () => Object.assign(b, { getBytes: () => ai.pdf.bytes || Array.from(Buffer.from('%PDF-1.7')) }) }) : r;
        }
        const method = url.split('/').pop(); const p = JSON.parse(o.payload);
        tg.push(Object.assign({ method }, p));
        const result = { getMe: { username: 'dev_bot' }, getUpdates: [{ message: { chat: { id: 42, type: 'private' } } }], sendMessage: { message_id: ++mid }, getFile: { file_path: 'f' } }[method] || {};
        return res(200, { ok: true, result });
      },
    },
  });
  vm.runInContext(files.map((f) => fs.readFileSync(f, 'utf8')).join('\n;\n'), ctx);

  const post = (u) => { tg.length = 0; ctx.__e = { parameter: { k: props.WEBHOOK_KEY }, postData: { contents: JSON.stringify(Object.assign({ update_id: ++uid }, u)) } }; const via = ctx.doPost(ctx.__e); return { via, tg: tg.slice(), last: tg[tg.length - 1] }; };
  const at = Math.floor(Date.parse(now) / 1000);
  return {
    js: (code) => vm.runInContext(code, ctx), ctx, props, tg, sheets, labels, triggers,
    rows: (n) => sheets[n].objects(),
    say: (text) => post({ message: { message_id: ++mid, date: at, chat: { id: 42, type: 'private' }, text } }),
    photo: (caption) => post({ message: { message_id: ++mid, date: at, chat: { id: 42, type: 'private' }, photo: [{ file_id: 'F' + mid, file_unique_id: 'U' + mid }], caption } }),
    pdf: (caption) => post({ message: { message_id: ++mid, date: at, chat: { id: 42, type: 'private' }, caption, document: { file_id: 'D' + mid, file_unique_id: 'DU' + mid, mime_type: 'application/pdf', file_name: 'mutasi.pdf', file_size: 1000 } } }),
    voice: () => post({ message: { message_id: ++mid, date: at, chat: { id: 42, type: 'private' }, voice: { file_id: 'V' + mid, duration: 4 } } }),
    tap: (card, label) => {
      const b = card.reply_markup.inline_keyboard.flat().find((x) => x.text.includes(label));
      if (!b) throw new Error('no button ' + label + ' in ' + JSON.stringify(card.reply_markup.inline_keyboard));
      return post({ callback_query: { id: 'cb', from: { id: 42 }, data: b.callback_data, message: { message_id: card.message_id || mid, chat: { id: 42 }, reply_markup: card.reply_markup } } });
    },
    run: (fn) => { tg.length = 0; const r = ctx[fn](); return { r, tg: tg.slice() }; },
  };
}
module.exports = { makeGas };
