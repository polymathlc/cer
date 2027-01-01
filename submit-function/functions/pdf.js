// One PDF from a submission's page pictures: A4, one picture to a page, with a small
// line on top (whose work, which worksheet, which page). Each JPEG goes in exactly as it
// was sent (PDF readers decode JPEG themselves), so nothing is re-compressed and no
// PDF library is needed.
const A4 = [595.28, 841.89];
const MARGIN = 14, HEAD = 20;

// The built-in PDF font knows Latin letters only: anything else is left out.
export function pdfText(value) {
  const plain = String(value == null ? '' : value).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');
  let out = '';
  for (const ch of plain) {
    const c = ch.codePointAt(0);
    if (ch === '(' || ch === ')' || ch === '\\') out += '\\' + ch;
    else if (c >= 32 && c < 127) out += ch;
    else if (c >= 161 && c <= 255) out += '\\' + c.toString(8).padStart(3, '0');
  }
  return out.replace(/ {3,}/g, '  ').trim();
}
// Good enough to right-align and to cut a long name: Helvetica averages half its size.
const widthOf = (text, size) => text.replace(/\\(\d{3}|.)/g, 'x').length * size * 0.5;
function fit(text, size, room) {
  let t = text;
  while (t.length > 4 && widthOf(t, size) > room) t = t.slice(0, -1).replace(/\\\d{0,2}$/, '');
  return t;
}
const num = (n) => String(Math.round(n * 100) / 100);

/**
 * pages: [{ jpeg: Buffer, w, h, channels, line?: { left, right } }] → Buffer
 */
export function buildPdf(pages, { title = 'Worksheet' } = {}) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('No pages.');
  const chunks = [], offsets = [];
  let at = 0;
  const push = (part) => { const b = Buffer.isBuffer(part) ? part : Buffer.from(part, 'latin1'); chunks.push(b); at += b.length; };
  const object = (id, body, stream) => {
    offsets[id] = at;
    push(id + ' 0 obj\n' + body + '\n');
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const pageId = (i) => 5 + i * 3;
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => pageId(i) + ' 0 R').join(' ') + '] >>');
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4, '<< /Title (' + pdfText(title) + ') /Producer (Polymath Online) >>');
  pages.forEach((p, i) => {
    const [W, H] = p.w > p.h ? [A4[1], A4[0]] : A4;
    const roomW = W - MARGIN * 2, roomH = H - MARGIN - HEAD;
    const s = Math.min(roomW / p.w, roomH / p.h);
    const w = p.w * s, h = p.h * s, x = (W - w) / 2, y = MARGIN * 0.5 + (roomH - h) / 2;
    const line = p.line || {};
    const right = pdfText(line.right), rightW = widthOf(right, 8);
    const left = fit(pdfText(line.left), 8, roomW - rightW - 16);
    const text = (t, tx) => (t ? 'BT /F1 8 Tf 0.35 g ' + num(tx) + ' ' + num(H - 14) + ' Td (' + t + ') Tj ET\n' : '');
    const content = Buffer.from('q ' + num(w) + ' 0 0 ' + num(h) + ' ' + num(x) + ' ' + num(y) + ' cm /Im0 Do Q\n' + text(left, MARGIN) + text(right, W - MARGIN - rightW), 'latin1');
    const id = pageId(i);
    object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(W) + ' ' + num(H) + '] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 ' + (id + 2) + ' 0 R >> >> /Contents ' + (id + 1) + ' 0 R >>');
    object(id + 1, '<< /Length ' + content.length + ' >>', content);
    object(id + 2, '<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /' + (p.channels === 1 ? 'DeviceGray' : 'DeviceRGB') +
      ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>', p.jpeg);
  });
  const total = 4 + pages.length * 3, start = at;
  push('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
  for (let id = 1; id <= total; id++) push(String(offsets[id]).padStart(10, '0') + ' 00000 n \n');
  push('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R /Info 4 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
  return Buffer.concat(chunks);
}
