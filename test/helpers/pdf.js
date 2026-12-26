// Small PDFs for tests, compressed; `encrypt` = AES-256 revision 5 with an empty (or given) password, as BCA does.
const zlib = require('node:zlib');
const crypto = require('node:crypto');

/** pages = [{x, y, s}[]] */
function makePdf(pages, { encrypt = false, password = '' } = {}) {
  const key = crypto.randomBytes(32);
  const cbc = (k, iv, d, pad) => { const c = crypto.createCipheriv('aes-256-cbc', k, iv); c.setAutoPadding(pad); return Buffer.concat([c.update(d), c.final()]); };
  const sha = (...b) => crypto.createHash('sha256').update(Buffer.concat(b)).digest();
  const stream = (text) => { const z = zlib.deflateSync(Buffer.from(text, 'latin1')); if (!encrypt) return z; const iv = crypto.randomBytes(16); return Buffer.concat([iv, cbc(key, iv, z, true)]); };
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/MediaBox[0 0 595 842]/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  pages.forEach((p, i) => {
    objects.push(`<</Type/Page/Parent 2 0 R/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`);
    const d = stream(p.map((t) => `BT /F1 7 Tf ${t.x} ${t.y} Td (${t.s.replace(/([()\\])/g, '\\$1')})Tj ET`).join('\n'));
    objects.push([`<</Filter/FlateDecode/Length ${d.length}>>\nstream\n`, d, '\nendstream']);
  });
  if (encrypt) {
    const pw = Buffer.from(password); const vs = Buffer.from('12345678'); const ks = Buffer.from('abcdefgh');
    const u = Buffer.concat([sha(pw, vs), vs, ks]); const ue = cbc(sha(pw, ks), Buffer.alloc(16), key, false);
    objects.push(`<</Filter/Standard/V 5/R 5/Length 256/P -4/CF<</StdCF<</CFM/AESV3/Length 32>>>>/StmF/StdCF/StrF/StdCF/U <${u.toString('hex')}>/UE <${ue.toString('hex')}>>>`);
  }
  let out = Buffer.from('%PDF-1.7\n'); const at = [];
  objects.forEach((o, i) => { at.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), ...[].concat(o).map((x) => Buffer.from(x)), Buffer.from('\nendobj\n')]); });
  const xref = out.length;
  const tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Root 1 0 R/Size ${objects.length + 1}${encrypt ? `/Encrypt ${objects.length} 0 R` : ''}>>\nstartxref\n${xref}\n%%EOF\n`;
  return Array.from(new Int8Array(Buffer.concat([out, Buffer.from(tail)]))); // signed, like Apps Script
}

const row = (y, date, type, detail, amount, db, balance) => [{ x: 45, y, s: date }, { x: 88.7, y, s: type[0] }, ...type.slice(1).map((s, i) => ({ x: 88.7, y: y - 12 * (i + 1), s })),
  ...detail.map((s, i) => ({ x: 194.3, y: y - 12 * i, s })), ...(amount ? [{ x: 400, y, s: amount }] : []), ...(db ? [{ x: 442, y, s: 'DB' }] : []), ...(balance ? [{ x: 522, y, s: balance }] : [])];
const frame = (n, of) => [{ x: 202, y: 796, s: 'REKENING TAHAPAN' }, { x: 30, y: 774, s: 'KCP CONTOH' }, { x: 33, y: 755.4, s: 'BUDI CONTOH PRATAMA' }, { x: 33, y: 744, s: 'JALAN FIKTIF' },
  { x: 324, y: 755.4, s: 'NO. REKENING' }, { x: 416, y: 755.4, s: ':' }, { x: 435, y: 755.4, s: '0000000000' }, { x: 324, y: 739, s: 'HALAMAN' }, { x: 435, y: 739, s: `${n}/${of}` },
  { x: 324, y: 723, s: 'PERIODE' }, { x: 416, y: 723, s: ':' }, { x: 435, y: 723, s: 'NOVEMBER 2026' }, { x: 324, y: 707, s: 'MATA UANG' }, { x: 416, y: 707, s: ':' }, { x: 435, y: 707, s: 'IDR' },
  { x: 33, y: 597, s: 'TANGGAL' }, { x: 164, y: 597, s: 'KETERANGAN' }, { x: 308, y: 597, s: 'CBG' }, { x: 380, y: 597, s: 'MUTASI' }, { x: 500, y: 597, s: 'SALDO' }];

/** Text of a made-up two-page BCA e-statement: the layout is the real one, the content is not. */
function bcaPages() {
  return [
    [...frame(1, 2), ...row(576, '01/11', ['SALDO AWAL'], [], '', false, '1,000,000.55'),
      ...row(560, '01/11', ['BI-FAST DB'], ['BIF TRANSFER KE', '009', 'BUDI CONTOH PRATAM', 'MyBCA'], '300,000.00', true),
      ...row(500, '01/11', ['BI-FAST DB'], ['BIF BIAYA TXN KE', '009', 'BUDI CONTOH PRATAM', 'MyBCA'], '2,500.00', true, '697,500.55'),
      ...row(440, '16/11', ['TRANSAKSI DEBIT', 'TANGGAL :14/11'], ['TGL: 14/11', 'QRC014', '00000.00KOPI (CONTO'], '18,000.00', true, '679,500.55'),
      ...row(380, '16/11', ['TRSF E-BANKING DB'], ['1611/FTFVA/WS95271', '12208/SHOPEEPAY', '-', '-', '081234567890'], '50,000.51', true, '629,500.04'),
      { x: 400, y: 35, s: 'Bersambung ke halaman berikut' }],
    [...frame(2, 2), ...row(576, '17/11', ['TRSF E-BANKING CR'], ['1711/FTSCY/WS95031', '25000.00', 'patungan', 'SITI FIKTIF'], '25,000.00', false, '654,500.04'),
      ...[['SALDO AWAL', '1,000,000.55'], ['MUTASI CR', '25,000.00', '1'], ['MUTASI DB', '370,500.51', '4'], ['SALDO AKHIR', '654,500.04']]
        .flatMap(([k, v, n], i) => [{ x: 208, y: 300 - 12 * i, s: k }, { x: 265, y: 300 - 12 * i, s: ':' }, { x: 320, y: 300 - 12 * i, s: v }, ...(n ? [{ x: 410, y: 300 - 12 * i, s: n }] : [])])],
  ];
}
module.exports = { makePdf, bcaPages };
