/**
 * PdfFile: reads the structure of a PDF without a library: page list, printed text with positions,
 * and a copy that holds one page. Pure module; bytes may be signed (Apps Script blobs).
 * Encrypted files open only when they need no password (AES-256 revision 5, what BCA e-statements use).
 */
const PdfFile = (() => {
  const MAX_DEPTH = 40;

  // ---- bytes ----
  const u8_ = (bytes) => { const out = new Uint8Array(bytes.length); for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] & 255; return out; };
  function latin_(b) {
    const parts = [];
    for (let i = 0; i < b.length; i += 8192) parts.push(String.fromCharCode.apply(null, b.subarray(i, i + 8192)));
    return parts.join('');
  }
  const codes_ = (s) => { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255; return out; };

  // ---- inflate (RFC 1951, zlib header skipped) ----
  const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_X = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_X = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function inflate(b) {
    let pos = 2; let bit = 0;
    const out = [];
    const bits = (n) => {
      let v = 0;
      for (let i = 0; i < n; i++) {
        if (pos >= b.length) throw new Error('inflate: cut off');
        v |= ((b[pos] >> bit) & 1) << i;
        if (++bit === 8) { bit = 0; pos++; }
      }
      return v;
    };
    const table = (lens) => {
      const count = new Array(16).fill(0); const start = [0, 0]; const syms = [];
      lens.forEach((l) => { count[l]++; });
      count[0] = 0;
      for (let i = 1; i < 15; i++) start[i + 1] = start[i] + count[i];
      lens.forEach((l, s) => { if (l) syms[start[l]++] = s; });
      return { count, syms };
    };
    const read = (t) => {
      let code = 0; let first = 0; let index = 0;
      for (let l = 1; l < 16; l++) {
        code |= bits(1);
        const c = t.count[l];
        if (code - c < first) return t.syms[index + code - first];
        index += c; first = (first + c) << 1; code <<= 1;
      }
      throw new Error('inflate: bad code');
    };
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 3) throw new Error('inflate: bad block');
      if (type === 0) {
        if (bit) { bit = 0; pos++; }
        const n = b[pos] | (b[pos + 1] << 8);
        pos += 4;
        for (let i = 0; i < n; i++) out.push(b[pos++]);
        continue;
      }
      let lit; let dist;
      if (type === 1) {
        lit = table(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
        dist = table(new Array(30).fill(5));
      } else {
        const nl = bits(5) + 257; const nd = bits(5) + 1; const nc = bits(4) + 4;
        const cl = new Array(19).fill(0);
        for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
        const ct = table(cl); const lens = [];
        while (lens.length < nl + nd) {
          const s = read(ct);
          if (s < 16) { lens.push(s); continue; }
          const v = s === 16 ? lens[lens.length - 1] : 0;
          for (let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); n > 0; n--) lens.push(v);
        }
        lit = table(lens.slice(0, nl)); dist = table(lens.slice(nl));
      }
      for (;;) {
        const s = read(lit);
        if (s === 256) break;
        if (s < 256) { out.push(s); continue; }
        const n = LEN[s - 257] + bits(LEN_X[s - 257]);
        const ds = read(dist);
        const from = out.length - DIST[ds] - bits(DIST_X[ds]);
        for (let i = 0; i < n; i++) out.push(out[from + i]);
      }
    }
    return Uint8Array.from(out);
  }

  // ---- SHA-256 ----
  const PRIMES = (() => { const p = []; for (let n = 2; p.length < 64; n++) if (p.every((q) => n % q)) p.push(n); return p; })();
  const frac_ = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  const K = PRIMES.map((p) => frac_(Math.cbrt(p)));
  function sha256(msg) {
    const h = PRIMES.slice(0, 8).map((p) => frac_(Math.sqrt(p)));
    const size = ((msg.length + 72) >> 6) << 6;
    const m = new Uint8Array(size); m.set(msg); m[msg.length] = 128;
    for (let i = 0; i < 4; i++) m[size - 1 - i] = ((msg.length * 8) >>> (8 * i)) & 255;
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    const w = new Int32Array(64);
    for (let o = 0; o < size; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15]; const b = w[i - 2];
        w[i] = w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, z] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (z + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      [a, b, c, d, e, f, g, z].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
    }
    const out = new Uint8Array(32);
    h.forEach((v, i) => { for (let j = 0; j < 4; j++) out[i * 4 + j] = (v >>> (24 - 8 * j)) & 255; });
    return out;
  }

  // ---- AES-CBC decryption ----
  const xt_ = (x) => ((x << 1) ^ (x & 128 ? 0x11b : 0)) & 255;
  const mul_ = (a, b) => { let r = 0; for (let x = a, y = b; y; y >>= 1, x = xt_(x)) if (y & 1) r ^= x; return r; };
  let boxes = null;
  function boxes_() {
    if (boxes) return boxes;
    const s = new Uint8Array(256); const inv = new Uint8Array(256);
    let p = 1; let q = 1;
    do { // p runs through the field, q is its inverse
      p = p ^ xt_(p);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
      const x = q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4);
      s[p] = (x ^ 99) & 255;
    } while (p !== 1);
    s[0] = 99;
    s.forEach((v, i) => { inv[v] = i; });
    const m = [14, 11, 13, 9].map((k) => Uint8Array.from({ length: 256 }, (_, i) => mul_(i, k)));
    return (boxes = { s, inv, m });
  }
  function aesCbc(key, iv, data) {
    const { s, inv, m } = boxes_();
    const nk = key.length / 4; const rounds = nk + 6;
    const w = Array.from(key);
    for (let i = nk, rc = 1; i < 4 * (rounds + 1); i++) {
      let t = w.slice(4 * i - 4, 4 * i);
      if (i % nk === 0) { t = [s[t[1]] ^ rc, s[t[2]], s[t[3]], s[t[0]]]; rc = xt_(rc); } else if (nk > 6 && i % nk === 4) t = t.map((x) => s[x]);
      for (let j = 0; j < 4; j++) w.push(w[4 * (i - nk) + j] ^ t[j]);
    }
    const out = new Uint8Array(data.length - (data.length % 16));
    let prev = iv;
    for (let o = 0; o < out.length; o += 16) {
      const block = data.subarray(o, o + 16);
      let st = Array.from(block, (x, i) => x ^ w[16 * rounds + i]);
      for (let r = rounds - 1; r >= 0; r--) {
        const t = new Array(16);
        for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) t[4 * ((c + i) % 4) + i] = inv[st[4 * c + i]];
        for (let i = 0; i < 16; i++) t[i] ^= w[16 * r + i];
        if (r) {
          for (let c = 0; c < 16; c += 4) {
            const a = t.slice(c, c + 4);
            for (let i = 0; i < 4; i++) t[c + i] = m[0][a[i]] ^ m[1][a[(i + 1) % 4]] ^ m[2][a[(i + 2) % 4]] ^ m[3][a[(i + 3) % 4]];
          }
        }
        st = t;
      }
      for (let i = 0; i < 16; i++) out[o + i] = st[i] ^ prev[i];
      prev = block;
    }
    return out;
  }

  // ---- objects: name = {name}, reference = {ref}, string = {str}, dictionary = {dict}, operator = {op} ----
  const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
  function reader_(s, at) {
    let i = at || 0;
    const space = () => { for (;;) { while (i < s.length && /[\s\0]/.test(s[i])) i++; if (s[i] !== '%') return; while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; } };
    function string() {
      let out = ''; let depth = 1; i++;
      while (i < s.length) {
        const c = s[i++];
        if (c === '\\') {
          const e = s[i++];
          if (/[0-7]/.test(e)) { let o = e; while (o.length < 3 && /[0-7]/.test(s[i])) o += s[i++]; out += String.fromCharCode(parseInt(o, 8) & 255); } else if (e === '\r') { if (s[i] === '\n') i++; } else if (e !== '\n') out += ESC[e] || e;
          continue;
        }
        if (c === '(') depth++;
        if (c === ')' && --depth === 0) break;
        out += c;
      }
      return { str: out };
    }
    /** Next value; undefined at the end or at a closing bracket. */
    function value(depth) {
      if (depth > MAX_DEPTH) throw new Error('pdf: too deep');
      space();
      const c = s[i];
      if (c === undefined) return undefined;
      if (c === '(') return string();
      if (s.startsWith('<<', i)) {
        i += 2; const dict = {};
        for (;;) { const k = value(depth + 1); if (k === undefined) break; const v = value(depth + 1); if (v === undefined) break; dict[k.name] = v; }
        space(); if (s.startsWith('>>', i)) i += 2;
        return { dict };
      }
      if (c === '<') {
        const end = s.indexOf('>', i); const hex = s.slice(i + 1, end).replace(/\s/g, ''); i = end + 1;
        return { str: (hex.match(/..?/g) || []).map((h) => String.fromCharCode(parseInt(h.padEnd(2, '0'), 16))).join('') };
      }
      if (c === '[') {
        i++; const list = [];
        for (;;) { const v = value(depth + 1); if (v === undefined) break; list.push(v); }
        space(); if (s[i] === ']') i++;
        return list;
      }
      if (c === ']' || c === '>' || c === ')') return undefined;
      if (c === '/') { const m = /^[^\s\0()<>[\]{}/%]*/.exec(s.slice(i + 1, i + 200))[0]; i += 1 + m.length; return { name: m }; }
      const ref = /^(\d+)\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(i, i + 24));
      if (ref) { i += ref[0].length; return { ref: Number(ref[1]) }; }
      const word = /^[^\s\0()<>[\]{}/%]+/.exec(s.slice(i, i + 200));
      if (!word) { i++; return { op: c }; }
      i += word[0].length;
      return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word[0]) ? Number(word[0]) : { op: word[0] };
    }
    return { value: () => value(0), at: () => i, skip: (n) => { i += n; }, end: () => { space(); return i >= s.length; } };
  }

  /** Key of a file that opens without a password, else null. */
  function key_(enc) {
    const cf = enc.CF && enc.CF.dict.StdCF && enc.CF.dict.StdCF.dict;
    if (enc.V !== 5 || enc.R !== 5 || !cf || !cf.CFM || cf.CFM.name !== 'AESV3' || !enc.U || !enc.UE) return null;
    const u = codes_(enc.U.str);
    if (latin_(sha256(u.subarray(32, 40))) !== latin_(u.subarray(0, 32))) return null;
    return aesCbc(sha256(u.subarray(40, 48)), new Uint8Array(16), codes_(enc.UE.str));
  }

  /**
   * @return {null|{pages:number, encrypted:boolean, text:function(number):{x,y,s}[], onePage:function(number):number[]}}
   * null = not readable this way (broken, unusual, or it needs a password). Page numbers start at 1.
   */
  function open(bytes) {
    try { return open_(u8_(bytes)); } catch (e) { return null; }
  }

  function open_(b) {
    const s = latin_(b);
    const objects = {}; const streams = []; let trailer = null;
    const get = (v) => { for (let n = 0; v && v.ref !== undefined && n < 10; n++) v = objects[v.ref] && objects[v.ref].value; return v; };
    const dict = (v) => { const d = get(v); return (d && d.dict) || {}; };
    const re = /(\d+)\s+\d+\s+obj\b|\btrailer\b/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const r = reader_(s, re.lastIndex);
      const value = r.value();
      if (!m[1]) { if (value && value.dict && value.dict.Root) trailer = value.dict; continue; }
      const o = { value }; const head = value && value.dict && /^\s*stream(\r\n|\n|\r)/.exec(s.slice(r.at(), r.at() + 20));
      let end = r.at();
      if (head) {
        o.from = end + head[0].length;
        const n = value.dict.Length;
        end = typeof n === 'number' && /^\s*endstream/.test(s.slice(o.from + n, o.from + n + 14)) ? o.from + n : s.indexOf('endstream', o.from);
        if (end < 0) throw new Error('pdf: stream without end');
        o.to = end;
        const type = value.dict.Type && value.dict.Type.name;
        if (type === 'ObjStm') streams.push(o);
        if (type === 'XRef' && value.dict.Root) trailer = value.dict;
      }
      objects[Number(m[1])] = o;
      re.lastIndex = Math.max(end, re.lastIndex);
    }
    if (!trailer) return null;
    const encrypted = !!trailer.Encrypt;
    const key = encrypted ? key_(dict(trailer.Encrypt)) : null;
    if (encrypted && !key) return null;

    function data(o) {
      let d = b.subarray(o.from, o.to);
      if (key) { d = aesCbc(key, d.subarray(0, 16), d.subarray(16)); d = d.subarray(0, d.length - d[d.length - 1]); }
      [].concat(get(o.value.dict.Filter) || []).forEach((f) => {
        if (get(f).name !== 'FlateDecode') throw new Error('pdf: filter ' + get(f).name);
        d = inflate(d);
      });
      return latin_(d);
    }
    streams.forEach((o) => {
      const t = data(o); const first = get(o.value.dict.First);
      const heads = t.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 0; i + 1 < heads.length; i += 2) objects[heads[i]] = { value: reader_(t, first + heads[i + 1]).value() };
    });

    const root = dict(trailer.Root).Pages;
    const pages = [];
    (function walk(ref, depth) {
      if (depth > MAX_DEPTH) throw new Error('pdf: too deep');
      const d = dict(ref);
      if (d.Kids) get(d.Kids).forEach((k) => walk(k, depth + 1)); else pages.push(ref);
    })(root, 0);
    if (!root || root.ref === undefined || !pages.length || pages.some((p) => p.ref === undefined || dict(p).Type === undefined)) return null;

    /** Text pieces of a page with the position where each starts. Simple fonts only; forms are left out. */
    function text(n) {
      const c = get(dict(pages[n - 1]).Contents);
      const r = reader_([].concat(c && c.dict ? pages[n - 1] && dict(pages[n - 1]).Contents : c || []).map((x) => data(objects[x.ref])).join('\n'));
      const out = []; let args = []; let x = 0; let y = 0; let lead = 0; let line = null;
      const show = (t) => { if (line) line.s += t; else { line = { x, y, s: t }; out.push(line); } };
      const move = (dx, dy) => { x += dx; y += dy; line = null; };
      while (!r.end()) {
        const v = r.value();
        if (v === undefined) { r.skip(1); continue; }
        if (!v || !v.op) { args.push(v); continue; }
        const a = args; args = [];
        if (v.op === 'BT') { x = 0; y = 0; line = null; }
        if (v.op === 'Td') move(a[0], a[1]);
        if (v.op === 'TD') { lead = -a[1]; move(a[0], a[1]); }
        if (v.op === 'TL') lead = a[0];
        if (v.op === 'Tm') { x = a[4]; y = a[5]; line = null; }
        if (v.op === 'T*' || v.op === "'") move(0, -lead);
        if ((v.op === 'Tj' || v.op === "'") && a[0]) show(a[0].str);
        if (v.op === 'TJ' && a[0]) show(a[0].map((t) => (t.str !== undefined ? t.str : '')).join(''));
      }
      return out.map((t) => ({ x: t.x, y: t.y, s: t.s.trim() })).filter((t) => t.s);
    }

    /** The same file with only page n in its page list, added the way PDF editors save (an update at the end). */
    function onePage(n) {
      const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-200));
      if (!start) throw new Error('pdf: no startxref');
      const node = Object.assign({}, dict(root), { Kids: [pages[n - 1]], Count: 1 });
      const at = b.length + 1;
      const obj = `${root.ref} 0 obj\n${write_({ dict: node })}\nendobj\n`;
      const tail = { Root: trailer.Root, Prev: Number(start[1]) };
      ['Info', 'ID', 'Encrypt'].forEach((k) => { if (trailer[k]) tail[k] = trailer[k]; });
      const max = Object.keys(objects).reduce((hi, k) => Math.max(hi, Number(k)), 0);
      let end;
      if (trailer.Type && trailer.Type.name === 'XRef') { // a file with xref streams gets one too
        const id = max + 1; const here = at + obj.length;
        const entry = (off) => String.fromCharCode(1, (off >>> 24) & 255, (off >>> 16) & 255, (off >>> 8) & 255, off & 255, 0);
        const d = Object.assign(tail, { Type: { name: 'XRef' }, Size: id + 1, W: [1, 4, 1], Index: [root.ref, 1, id, 1], Length: 12 });
        end = `${id} 0 obj\n${write_({ dict: d })}\nstream\n${entry(at)}${entry(here)}\nendstream\nendobj\nstartxref\n${here}\n%%EOF\n`;
      } else {
        end = `xref\n${root.ref} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n${write_({ dict: Object.assign(tail, { Size: Math.max(max + 1, trailer.Size || 0) }) })}\nstartxref\n${at + obj.length}\n%%EOF\n`;
      }
      const add = codes_('\n' + obj + end);
      const out = new Array(b.length + add.length); // signed, as Apps Script wants them
      for (let i = 0; i < out.length; i++) { const v = i < b.length ? b[i] : add[i - b.length]; out[i] = v > 127 ? v - 256 : v; }
      return out;
    }
    return { pages: pages.length, encrypted, text, onePage };
  }

  function write_(v) {
    if (Array.isArray(v)) return '[' + v.map(write_).join(' ') + ']';
    if (typeof v === 'number') return String(v);
    if (v.name !== undefined) return '/' + v.name;
    if (v.ref !== undefined) return v.ref + ' 0 R';
    if (v.str !== undefined) return '<' + Array.from(codes_(v.str), (c) => c.toString(16).padStart(2, '0')).join('') + '>';
    if (v.dict) return '<<' + Object.keys(v.dict).map((k) => '/' + k + ' ' + write_(v.dict[k])).join(' ') + '>>';
    return v.op;
  }

  return { open, inflate, sha256, aesCbc };
})();

if (typeof module !== 'undefined') module.exports = { PdfFile };
