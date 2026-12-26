/**
 * Gmail for EmailIngest. Bank mails of the same subject get threaded by Gmail, and labels are
 * per thread, so "already processed" is tracked per message id in Script Properties (EMAIL_SEEN_2,
 * pruned after 10 days); labels stay as a visible trail (DECISIONS B-004).
 * Labels are jejakduit/* on production and jejakduit-dev/* when the Sheet name contains "Dev".
 */
const Gmail = (() => {
  const SENDERS = 'from:(bca@bca.co.id OR wondr@bni.co.id OR noreply@jago.com)';
  const QUERY = SENDERS + ' newer_than:7d';
  const FROM = /bca@bca\.co\.id|wondr@bni\.co\.id|noreply@jago\.com/i;
  const SEEN_KEY = 'EMAIL_SEEN_2'; // new name after the parser fix of 2026-12-22: mails it could not read are read again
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

  /**
   * Older bank messages for /email: received from `since` (YYYY-MM-DD, WIB) until the 7 days the job covers.
   * @return {{msgs:Object[], left:number}} oldest first, at most `limit`; left = how many wait for the next run
   */
  function fetchSince(since, limit) {
    const seen = seen_();
    const from = Date.parse(since + 'T00:00:00+07:00');
    const to = Date.now() - 7 * 86400000;
    const q = `${SENDERS} after:${Math.floor(from / 1000)} before:${Math.ceil(to / 1000)}`;
    const found = [];
    for (let start = 0; start < 500; start += 100) {
      const threads = GmailApp.search(q, start, 100);
      threads.forEach((t) => t.getMessages().forEach((m) => {
        const at = m.getDate().getTime();
        if (at < from || at > to || seen[m.getId()] || !FROM.test(m.getFrom())) return;
        threads_[m.getId()] = t;
        found.push({ m, at });
      }));
      if (threads.length < 100) break;
    }
    found.sort((a, b) => a.at - b.at);
    return {
      msgs: found.slice(0, limit).map(({ m, at }) => ({ id: m.getId(), from: m.getFrom(), subject: m.getSubject(), body: m.getBody(), at })),
      left: Math.max(0, found.length - limit),
    };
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

  return { fetch, fetchSince, mark, ownerName, ensureLabels, prefix };
})();
