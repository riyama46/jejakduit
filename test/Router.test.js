import { describe, it, expect } from 'vitest';
const { Router } = require('../src/Router.js');
const { makeDeps } = require('./helpers/fakes.js');

function withInbox(h) {
  const seen = new Set(); const inbox = [];
  Object.assign(h.deps.store, {
    inboxSeen: (id) => { if (seen.has(id)) return true; seen.add(id); return false; },
    inboxStart: (r) => inbox.push(Object.assign({ status: 'processing' }, r)),
    inboxFinish: (id, status) => { inbox.find((r) => r.update_id === id).status = status; },
    getPending: (id) => h.pending.find((p) => p.id === id) || null,
  });
  h.deps.props = { allowedChatId: '42' };
  return inbox;
}
const upd = (id, text, chat = 42) => ({ update_id: id, message: { message_id: 1, date: 1796994000, chat: { id: chat }, text } });

describe('Router', () => {
  it('unauthorized chat: silent + ErrorLog, nothing processed', () => {
    const h = makeDeps(); withInbox(h);
    expect(Router.route(upd(1, 'kopi 18rb', 999), h.deps)).toBe('unauthorized');
    expect(h.sent).toHaveLength(0);
    expect(h.errors[0].kind).toBe('unauthorized');
  });
  it('duplicate update_id is processed once (DEC-002)', () => {
    const h = makeDeps(); const inbox = withInbox(h);
    Router.route(upd(5, 'kopi 18rb'), h.deps);
    expect(Router.route(upd(5, 'kopi 18rb'), h.deps)).toBe('duplicate');
    expect(h.tx).toHaveLength(1);
    expect(inbox[0].status).toBe('done');
  });
  it('regresi: two quick messages never merge', () => {
    const h = makeDeps(); withInbox(h);
    Router.route(upd(6, 'kopi'), h.deps);
    Router.route(upd(7, '18rb'), h.deps);
    expect(h.tx).toHaveLength(0);
  });
  it('edited_message -> one reply, not reprocessed', () => {
    const h = makeDeps(); const inbox = withInbox(h);
    Router.route({ update_id: 8, edited_message: { message_id: 1, date: 1796994000, chat: { id: 42 }, text: 'kopi 20rb' } }, h.deps);
    expect(h.sent[0].text).toBe('Edit pesan nggak aku proses. Pakai Undo lalu kirim ulang.');
    expect(inbox[0].status).toBe('ignored');
    expect(h.tx).toHaveLength(0);
  });
  it('/help and unknown command', () => {
    const h = makeDeps(); withInbox(h);
    Router.route(upd(9, '/help'), h.deps);
    Router.route(upd(10, '/foo'), h.deps);
    expect(h.sent[0].text).toMatch(/^Ketik aja seperti chat/);
    expect(h.sent[1].text).toBe('Perintah itu nggak ada. Coba /help.');
  });
  it('/start shows setup status', () => {
    const h = makeDeps(); withInbox(h);
    Router.route(upd(11, '/start'), h.deps);
    expect(h.sent[0].text).toContain('Setup: email BCA ✗ · nama pemilik ✗ · akun Jago ✓');
  });
  it('callback p| answers pending; from another chat is rejected', () => {
    const h = makeDeps(); withInbox(h);
    Router.route(upd(12, 'potong rambut 59'), h.deps);
    const cq = (id, from) => ({ update_id: id, callback_query: { id: 'c' + id, from: { id: from }, data: 'p|P0001|0', message: { message_id: 101, chat: { id: 42 } } } });
    expect(Router.route(cq(13, 999), h.deps)).toBe('unauthorized');
    Router.route(cq(14, 42), h.deps);
    expect(h.tx[0].amount).toBe(59000);
  });
  it('exception in a flow -> error status, ErrorLog, user told', () => {
    const h = makeDeps(); const inbox = withInbox(h);
    h.deps.store.appendTransactions = () => { const e = new Error('busy'); e.kind = 'lock_timeout'; throw e; };
    expect(Router.route(upd(15, 'kopi 18rb'), h.deps)).toBe('error');
    expect(h.sent[0].text).toBe('Sheet lagi sibuk, aku coba sekali lagi gagal. Kirim ulang ya.');
    expect(inbox[0].status).toBe('error');
  });
});
