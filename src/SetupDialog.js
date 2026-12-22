/**
 * Setup dialog inside the Sheet: menu JejakDuit > Setup bot. Replaces Script Properties, the State
 * edit and the "Run setup / installTriggers" steps. Secrets go in, never out: the dialog only
 * learns whether a value is already saved.
 */
function onOpen() {
  const T = Messages.setupUi;
  SpreadsheetApp.getUi().createMenu(T.menu).addItem(T.menuSetup, 'showSetup').addItem(T.menuCheck, 'showConnection').addToUi();
}

function showSetup() {
  const T = Messages.setupUi;
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(setupHtml_()).setWidth(460).setHeight(500), T.title);
}

/** Last webhook error as Telegram sees it. */
function showConnection() {
  const T = Messages.setupUi;
  let text = T.checkNone;
  if (Props.get('TELEGRAM_BOT_TOKEN')) {
    const i = Telegram.api('getWebhookInfo', {});
    if (i.url) text = i.last_error_message ? T.checkError(i.last_error_message, i.pending_update_count || 0) : T.checkOk;
  }
  SpreadsheetApp.getUi().alert(text);
}

/** Called by the dialog. f = {token, key, url}; empty = keep. @return {{ok, text, link?}} */
function setupSubmit(f) {
  const T = Messages.setupUi;
  const val = (k) => String((f && f[k]) || '').trim();
  let link = '';
  try {
    if (val('token')) Props.set('TELEGRAM_BOT_TOKEN', val('token'));
    if (val('key')) Props.set('OPENAI_API_KEY', val('key'));
    if (val('url')) {
      if (!/^https:\/\/script\.google\.com\/\S+\/exec$/.test(val('url'))) return { ok: false, text: T.badUrl };
      Props.set('WEBAPP_URL', val('url'));
    }
    const need = [['TELEGRAM_BOT_TOKEN', T.tokenLabel], ['OPENAI_API_KEY', T.keyLabel]].filter((p) => !Props.get(p[0])).map((p) => p[1]);
    if (need.length) return { ok: false, text: T.missing(need) };
    try { link = 'https://t.me/' + Telegram.api('getMe', {}).username; } catch (e) {
      if (e.kind === 'telegram_4xx') return { ok: false, text: T.badToken };
      throw e;
    }
    if (!openAiKeyOk_()) return { ok: false, text: T.badKey };
    const url = webAppUrl_();
    if (!url) return { ok: false, text: T.badUrl };
    if (!webAppPublic_(url)) return { ok: false, text: T.notPublic };
    setup();
    return { ok: true, text: T.done, link };
  } catch (e) {
    return { ok: false, text: e.message, link: e.message === T.sayHi ? link : '' };
  }
}

function openAiKeyOk_() {
  const res = UrlFetchApp.fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + Props.get('OPENAI_API_KEY') }, muteHttpExceptions: true });
  return res.getResponseCode() !== 401;
}

/** The /exec URL: pasted by Pal, or read from the deployment; '' when neither is usable. */
function webAppUrl_() {
  const url = Props.get('WEBAPP_URL') || ScriptApp.getService().getUrl() || '';
  return /\/exec$/.test(url) ? url : '';
}

/** Opened without a login, like Telegram does: doGet answers "ok" only when access is Anyone. */
function webAppPublic_(url) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  return res.getResponseCode() === 200 && res.getContentText().trim() === 'ok';
}

function setupHtml_() {
  const T = Messages.setupUi;
  const has = (k) => (Props.get(k) ? T.saved : '');
  const field = (id, type, label, help, ph) =>
    `<label for="${id}">${label}</label><input id="${id}" type="${type}" placeholder="${ph}" autocomplete="off"><p>${help}</p>`;
  return `<!DOCTYPE html><html><head><base target="_blank"><style>
body{font:14px/1.45 Roboto,Arial,sans-serif;color:#202124;margin:4px 8px}
label{display:block;font-weight:500;margin-top:14px}
input{box-sizing:border-box;width:100%;padding:9px 10px;margin-top:4px;border:1px solid #80868b;border-radius:4px;font:inherit}
input:focus{outline:2px solid #1a73e8;border-color:#1a73e8}
p{margin:4px 0 0;color:#5f6368;font-size:13px}
button{margin-top:20px;padding:9px 20px;border:0;border-radius:4px;background:#1a73e8;color:#fff;font:500 14px Roboto,Arial,sans-serif;cursor:pointer}
button:disabled{background:#9aa0a6;cursor:default}
#out{margin-top:14px;font-size:14px;color:#202124}#out.bad{color:#b3261e}#out.ok{color:#146c2e}
</style></head><body>
<p>${T.intro}</p>
<form id="f">
${field('token', 'password', T.tokenLabel, T.tokenHelp, has('TELEGRAM_BOT_TOKEN'))}
${field('key', 'password', T.keyLabel, T.keyHelp, has('OPENAI_API_KEY'))}
${field('url', 'text', T.urlLabel, T.urlHelp, webAppUrl_() ? T.saved : '')}
<button id="go">${T.submit}</button>
</form>
<div id="out" role="status"></div>
<script>
var out = document.getElementById('out'), go = document.getElementById('go');
function show(r) {
  go.disabled = false; out.className = r.ok ? 'ok' : 'bad'; out.textContent = r.text + ' ';
  if (r.link) { var a = document.createElement('a'); a.href = r.link; a.textContent = ${JSON.stringify(T.openBot)}; out.appendChild(a); }
}
document.getElementById('f').addEventListener('submit', function (e) {
  e.preventDefault(); go.disabled = true; out.className = ''; out.textContent = ${JSON.stringify(T.working)};
  var v = function (id) { return document.getElementById(id).value; };
  google.script.run.withSuccessHandler(show).withFailureHandler(function (err) { show({ ok: false, text: err.message }); })
    .setupSubmit({ token: v('token'), key: v('key'), url: v('url') });
});
</script></body></html>`;
}
