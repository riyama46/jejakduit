import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const { makeDeps } = require('./helpers/fakes.js');

// Apps Script loads every .js in src/ into ONE global scope (no require/module).
// Load them the same way to catch name clashes and require() leaks.
function loadBundle() {
  const root = path.join(__dirname, '../src');
  const files = [];
  (function walk(d) { fs.readdirSync(d).forEach((f) => { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); }); })(root);
  const code = files.sort().map((f) => fs.readFileSync(f, 'utf8')).join('\n;\n') +
    '\n;globalThis.__x = { Router, TextEntry, Messages, DateWib };';
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.__x;
}

describe('Apps Script bundle', () => {
  it('loads all files in one scope and runs TextEntry without require()', () => {
    const g = loadBundle();
    const h = makeDeps();
    const r = g.TextEntry.handle({ update_id: 1, chat_id: 42, message_id: 1, date: 1796994000, text: 'kopi 18rb' }, h.deps);
    expect(r.status).toBe('done');
    expect(h.sent[0].text).toBe('Dicatat: − Rp18.000 Kopi · BCA · Food · want');
  });
});

describe('dist/JejakDuit.gs', () => {
  it('is up to date with src/ (run `npm run bundle`)', async () => {
    const { build } = await import('../scripts/bundle.mjs');
    expect(fs.readFileSync(path.join(__dirname, '../dist/JejakDuit.gs'), 'utf8')).toBe(build());
  });
  it('runs as a single Apps Script file', () => {
    const ctx = { console };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/JejakDuit.gs'), 'utf8') + '\n;globalThis.__ok = typeof doPost === "function" && typeof setup === "function" && typeof Router === "object" && typeof weeklyRecap === "function" && typeof healthCheck === "function" && typeof nudgeCash === "function";', ctx);
    expect(ctx.__ok).toBe(true);
  });
});
