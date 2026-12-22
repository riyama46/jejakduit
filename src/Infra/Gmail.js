/**
 * Gmail for EmailIngest. Bank mails of the same subject get threaded by Gmail, and labels are
 * per thread, so "already processed" is tracked per message id in Script Properties (EMAIL_SEEN,
 * pruned after 10 days); labels stay as a visible trail (DECISIONS B-004).
 * Labels are jejakduit/* on production and jejakduit-dev/* when the Sheet name contains "Dev".
 */
const Gmail = (() => {
  const QUERY = 'from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:7d';
  const FROM = /bca@bca\.co\.id|wondr@bni\.co\.id/i;
  const SEEN_KEY = 'EMAIL_SEEN';
  const KEEP_DAYS = 10;
  const threads_ = {};

  function prefix() { return /\bdev\b/i.test(SpreadsheetApp.getActiveSpreadsheet().getName()) ? 'jejakduit-dev' : 'jejakduit'; }
  function label_(name) {
    const n = prefix() + '/' + name;
    return GmailApp.getUserLabelByName(n) || GmailApp.createLabel(n);
  }
  /** Create the labels (setup). */
  function ensureLabels() { label_('processed'); label_('unparsed'); }

  const today_ = () => Math.floor(Date.now() / 86400000);
  function seen_() {
    let s = {};
    try { s = JSON.parse(Props.get(SEEN_KEY) || '{}'); } catch (e) { s = {}; }
    const min = today_() - KEEP_DAYS;
    Object.keys(s).forEach((k) => { if (s[k] < min) delete s[k]; });
    return s;
  }

  /** Unprocessed bank messages, oldest first. @return {{id, from, subject, body}[]} */
  function fetch() {
    const seen = seen_();
    const out = [];
    GmailApp.search(QUERY, 0, 100).forEach((t) => t.getMessages().forEach((m) => {
      const id = m.getId();
      if (seen[id] || !FROM.test(m.getFrom())) return;
      threads_[id] = t;
      out.push({ id, from: m.getFrom(), subject: m.getSubject(), body: m.getBody(), at: m.getDate().getTime() });
    }));
    return out.sort((a, b) => a.at - b.at);
  }

  /** Remember the message as handled and label its thread. kind = 'processed' | 'unparsed'. */
  function mark(id, kind) {
    const seen = seen_();
    seen[id] = today_();
    Props.set(SEEN_KEY, JSON.stringify(seen));
    try { if (threads_[id]) threads_[id].addLabel(label_(kind)); } catch (e) { /* label is only a trail */ }
  }

  /** Pal's name as the banks write it, from the greeting of a recent bank mail; '' when none. */
  function ownerName() {
    const threads = GmailApp.search('from:(bca@bca.co.id OR wondr@bni.co.id) newer_than:90d', 0, 5);
    for (let i = 0; i < threads.length; i++) {
      const name = EmailParse.greetingName(threads[i].getMessages()[0].getBody());
      if (name) return name;
    }
    return '';
  }

  return { fetch, mark, ownerName, ensureLabels, prefix };
})();
