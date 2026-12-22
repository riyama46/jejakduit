import { describe, it, expect } from 'vitest';
import vm from 'node:vm';

// Runs the real bundle with stubbed Google services.
async function load({ props = {}, tg = {}, openai = 200, webapp = 'ok', chats = [7] } = {}) {
  const { build } = await import('../scripts/bundle.mjs');
  const p = Object.assign({}, props);
  const calls = [];
  const ctx = {
    console: { log() {}, warn() {} }, calls, p,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => p[k] || null, setProperty: (k, v) => { p[k] = v; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/x/dev' }) },
    ContentService: { createTextOutput: (t) => ({ via: 'content', t }) },
    HtmlService: { createHtmlOutput: (t) => ({ via: 'html', t }) },
    Utilities: { getUuid: () => 'a-b', sleep() {} },
    UrlFetchApp: {
      fetch(url, o) {
        const res = (code, text) => ({ getResponseCode: () => code, getContentText: () => text });
        if (url.includes('openai')) return res(openai, '{}');
        if (url.includes('/exec')) return res(200, webapp);
        const m = url.split('/').pop();
        calls.push([m, JSON.parse(o.payload)]);
        if (tg[m]) return res(tg[m], '{"ok":false}');
        const result = { getMe: { username: 'dev_bot' }, getUpdates: chats.map((id) => ({ message: { chat: { id, type: 'private' } } })) }[m] || {};
        return res(200, JSON.stringify({ ok: true, result }));
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(build() + `
;setupSheet_ = () => calls.push(['sheet']); setupOwner_ = () => calls.push(['owner']); installTriggers = () => calls.push(['triggers']);
Gmail.ensureLabels = () => {}; Log.error = () => {}; Router.route = () => 'done'; globalThis.T = Messages.setupUi;`, ctx);
  return ctx;
}
const form = { token: ' 1:abc ', key: 'k', url: 'https://script.google.com/macros/s/ID/exec' };

describe('setup dialog', () => {
  it('one submit does everything', async () => {
    const g = await load();
    expect(g.setupSubmit(form)).toEqual({ ok: true, text: g.T.done, link: 'https://t.me/dev_bot' });
    expect(g.p).toMatchObject({ TELEGRAM_BOT_TOKEN: '1:abc', OPENAI_API_KEY: 'k', ALLOWED_CHAT_ID: '7' });
    const names = g.calls.map((c) => c[0]);
    ['sheet', 'owner', 'triggers', 'setWebhook', 'sendMessage'].forEach((n) => expect(names).toContain(n));
    expect(g.calls.find((c) => c[0] === 'setWebhook')[1].url).toBe(form.url + '?k=' + g.p.WEBHOOK_KEY);
  });
  it('explains each fixable problem', async () => {
    let g = await load();
    expect(g.setupSubmit({}).text).toContain(g.T.tokenLabel);
    expect(g.setupSubmit(Object.assign({}, form, { url: 'https://script.google.com/x/dev' })).text).toBe(g.T.badUrl);
    g = await load({ tg: { getMe: 401 } });
    expect(g.setupSubmit(form).text).toBe(g.T.badToken);
    g = await load({ openai: 401 });
    expect(g.setupSubmit(form).text).toBe(g.T.badKey);
    g = await load({ webapp: '<html>Sign in' });
    expect(g.setupSubmit(form).text).toBe(g.T.notPublic);
    g = await load({ chats: [] });
    expect(g.setupSubmit(form)).toEqual({ ok: false, text: g.T.sayHi, link: 'https://t.me/dev_bot' });
  });
  it('never uses the auto-detected URL: Google can return another /exec that does not work', async () => {
    const g = await load();
    g.ScriptApp.getService = () => ({ getUrl: () => 'https://script.google.com/macros/s/WRONG/exec' });
    expect(vm.runInContext('setupHtml_()', g)).not.toContain(g.T.saved);
    expect(g.setupSubmit({ token: '1:abc', key: 'k' }).text).toBe(g.T.badUrl);
    expect(g.calls.map((c) => c[0])).not.toContain('setWebhook');
  });
  it('the page never contains saved secrets', async () => {
    const g = await load({ props: { TELEGRAM_BOT_TOKEN: 'SECRET1', OPENAI_API_KEY: 'SECRET2' } });
    const html = vm.runInContext('setupHtml_()', g);
    expect(html).toContain(g.T.saved);
    expect(html).not.toMatch(/SECRET/);
  });
});

describe('doPost response', () => {
  it('HtmlService (direct 200) only for a valid key', async () => {
    const g = await load({ props: { WEBHOOK_KEY: 'k1' } });
    expect(g.doPost({ parameter: { k: 'k1' }, postData: { contents: '{}' } }).via).toBe('html');
    expect(g.doPost({ parameter: { k: 'k1' }, postData: { contents: 'broken' } }).via).toBe('html');
    expect(g.doPost({ parameter: { k: 'bad' } }).via).toBe('content');
    expect(g.doPost({}).via).toBe('content');
  });
});
