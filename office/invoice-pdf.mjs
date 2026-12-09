/* ═══════════════════════════════════════════════════════════════════════
   📄 POLYMATH OFFICE — A4 PDF INVOICES (invoice-pdf.mjs, v1.0.0)

   One A4 invoice with the centre's logo at the top, made in the browser and
   saved as a real PDF file. Used by the office (the invoice dialog's
   "Download PDF invoice") and by the parent's /pay page, so both print the
   same paper.

   How it is made: every page is drawn on a canvas at about 290 dpi (A4 at
   4× its 595 × 842 point size), then each canvas goes into a pdf-lib A4 page
   as a JPEG. Drawing on a canvas keeps the fonts, the logo and the PayNow QR
   exactly as on screen, with no font files to embed.

   What is on it, top to bottom:
     · the logo, POLYMATH LEARNING CENTRE, the website, the email and the UEN;
       INVOICE, its number, date issued, date due and a PAID / CANCELLED stamp
     · Bill to (parent, email, WhatsApp) and the children it is for
     · the title (e.g. "Package: January – June 2027 (6 months)")
     · every line (child, what it is for, detail, amount; FREE for a package's
       free printed PSLE papers, discounts in green)
     · Total, Received, Balance due
     · How to pay: the PayNow QR (when the invoice carries one), pay to, UEN,
       amount, reference; or "please quote the number" with no QR
     · the note, and a thank-you footer with the page number

   Long invoices run on to a second page: the header repeats (smaller), the
   lines continue, and the totals and payment box move down as one block.

   The module is pure browser code with two things passed in:
     qrCanvas(payload, size) → Promise<canvas>   the page's own QR maker
     loadScript(src)          → Promise          loads pdf-lib once
   ═══════════════════════════════════════════════════════════════════════ */

export const INVOICE_PDF_VERSION = '1.0.0';
export const PDF_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
export const PDF_LOGO_URL = '../assets/branding/polymath-learning-centre.png';

// A4 in points, and the drawing scale (points → canvas pixels).
const PW = 595.28, PH = 841.89, K = 4;
const M = 44;                      // page margin (points)
const INK = '#10303a', MUTED = '#6b7f85', SOFT = '#e7eef0', TEAL = '#056c76', GREEN = '#15803d', PINK = '#ec008c';
const FONT = '"DM Sans","Plus Jakarta Sans","Helvetica Neue",Arial,sans-serif';

/* ── Small helpers (kept here so the module has no imports) ── */
function money(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (v < 0 ? '−$' : '$') + s;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function prettyDate(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return '';
  const [y, m, d] = key.split('-').map(Number);
  return d + ' ' + MONTHS[m - 1] + ' ' + y;
}
// "6591234567" → "+65 9123 4567" (other numbers as they are).
function phoneText(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (/^65\d{8}$/.test(d)) return '+65 ' + d.slice(2, 6) + ' ' + d.slice(6);
  if (/^\d{8}$/.test(d)) return d.slice(0, 4) + ' ' + d.slice(4);
  return String(v || '');
}
function amountText(l) {
  if (l && l.kind === 'perk' && !(Number(l.amount) > 0)) return 'FREE';
  return money(l ? l.amount : 0);
}
// The file name a parent sees: "Polymath-Invoice-PLC-2612-AB3CD.pdf".
export function invoicePdfName(inv) {
  const n = String((inv && (inv.number || inv.reference)) || 'invoice').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return 'Polymath-Invoice-' + (n || 'invoice') + '.pdf';
}

/* ── The facts the paper needs, from an office invoice or a /pay page one ──
   `src` is either the office's stored invoice (with `paid`, `status`) or the
   parent's public copy (with `outstanding`, `status` 'paid'|'void'|'due').
   `extra` carries what only the caller knows: the QR payload, the title, the
   settings' UEN/merchant/email, the children. */
export function invoicePaper(src, extra) {
  const inv = src || {}, x = extra || {};
  const lines = (inv.lines || []).map(l => ({
    studentName: String(l.studentName || ''), desc: String(l.desc || ''), detail: String(l.detail || ''),
    amount: Math.round((Number(l.amount) || 0) * 100) / 100, kind: l.kind || ''
  }));
  const total = Math.round((Number(inv.total) || 0) * 100) / 100;
  const paid = Math.round((Number(inv.paid) || 0) * 100) / 100;
  const owe = x.owe != null ? Number(x.owe) : (inv.outstanding != null ? Number(inv.outstanding) : Math.max(0, total - paid));
  const status = inv.status === 'void' ? 'void' : (owe <= 0 && total > 0 ? 'paid' : 'due');
  const kids = (x.students || inv.students || lines.map(l => l.studentName)).filter(Boolean).filter((n, i, a) => a.indexOf(n) === i);
  return {
    number: String(inv.number || ''), reference: String(inv.reference || ''),
    issueDate: inv.issueDate || '', dueDate: inv.dueDate || '',
    parentName: String(inv.parentName || ''),
    emails: Array.isArray(inv.emails) ? inv.emails.filter(Boolean) : String(inv.emails || '').split(/[\s,;]+/).filter(Boolean),
    whatsapp: String(x.whatsapp || inv.whatsapp || ''),
    title: String(x.title || inv.title || 'Invoice'),
    lines, total, paid, owe: Math.max(0, Math.round(owe * 100) / 100), status, students: kids,
    qrPayload: status === 'due' ? String(x.qrPayload || '') : '',
    qrMode: x.qrMode || inv.qrMode || 'exact',
    merchant: String(x.merchant || inv.merchant || 'POLYMATH LEARNING'),
    uen: String(x.uen || inv.uen || ''),
    centreEmail: String(x.centreEmail || 'admin@polymathlc.com.sg'),
    centreWhatsapp: String(x.centreWhatsapp || inv.centreWhatsapp || ''),
    note: String(x.note != null ? x.note : (inv.note || '')).trim(),
    payUrl: String(x.payUrl || '')
  };
}

/* ── Drawing ── */
function newPage() {
  const cv = document.createElement('canvas');
  cv.width = Math.round(PW * K); cv.height = Math.round(PH * K);
  const ctx = cv.getContext('2d');
  ctx.scale(K, K);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
  ctx.textBaseline = 'alphabetic';
  return { cv, ctx };
}
function font(ctx, weight, size) { ctx.font = weight + ' ' + size + 'px ' + FONT; }
function fit(ctx, text, max) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= max) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
// Word-wrap into at most `maxLines` lines.
function wrap(ctx, text, max, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  words.forEach(w => {
    const tryLine = cur ? cur + ' ' + w : w;
    if (ctx.measureText(tryLine).width <= max || !cur) cur = tryLine;
    else { out.push(cur); cur = w; }
  });
  if (cur) out.push(cur);
  if (out.length > maxLines) { const keep = out.slice(0, maxLines); keep[maxLines - 1] = fit(ctx, keep[maxLines - 1] + ' …', max); return keep; }
  return out;
}
function rule(ctx, y, color, x1, x2) {
  ctx.strokeStyle = color || SOFT; ctx.lineWidth = 0.75;
  ctx.beginPath(); ctx.moveTo(x1 == null ? M : x1, y); ctx.lineTo(x2 == null ? PW - M : x2, y); ctx.stroke();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function brandBar(ctx, y, h) {
  const g = ctx.createLinearGradient(0, 0, PW, 0);
  g.addColorStop(0, '#2e9ca6'); g.addColorStop(0.5, '#56c4d0'); g.addColorStop(1, PINK);
  ctx.fillStyle = g; ctx.fillRect(0, y, PW, h);
}
function stamp(ctx, text, color, x, y) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-0.16);
  font(ctx, '800', 22);
  const w = ctx.measureText(text).width + 22;
  ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.85;
  roundRect(ctx, -w / 2, -18, w, 30, 5); ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text, 0, 5);
  ctx.restore();
}

// The full header on page 1: the logo big on the left, INVOICE on the right.
function drawHeader(ctx, p, logo) {
  brandBar(ctx, 0, 6);
  let lw = 0, lh = 0;
  if (logo) {
    lh = 78; lw = lh * logo.naturalWidth / logo.naturalHeight;
    if (lw > 120) { lw = 120; lh = lw * logo.naturalHeight / logo.naturalWidth; }
    ctx.drawImage(logo, M - 4, 26, lw, lh);
  }
  const tx = M + (logo ? lw + 10 : 0);
  ctx.textAlign = 'left';
  ctx.fillStyle = INK; font(ctx, '800', 15.5); ctx.fillText('POLYMATH LEARNING CENTRE', tx, 52);
  ctx.fillStyle = MUTED; font(ctx, '500', 8.6);
  ctx.fillText(fit(ctx, ['polymathlc.com.sg', p.centreEmail].filter(Boolean).join('  ·  '), 250), tx, 67);
  ctx.fillText(fit(ctx, [p.centreWhatsapp ? 'WhatsApp ' + phoneText(p.centreWhatsapp) : '', p.uen ? 'UEN ' + p.uen : ''].filter(Boolean).join('  ·  '), 250), tx, 79);

  ctx.textAlign = 'right';
  ctx.fillStyle = TEAL; font(ctx, '800', 26); ctx.fillText('INVOICE', PW - M, 52);
  ctx.fillStyle = INK; font(ctx, '700', 9.5); ctx.fillText(p.number, PW - M, 67);
  font(ctx, '500', 8.6); ctx.fillStyle = MUTED;
  const rows = [['Issued', prettyDate(p.issueDate)], ['Due', p.status === 'due' ? prettyDate(p.dueDate) : '']].filter(r => r[1]);
  rows.forEach((r, i) => { ctx.fillText(r[0] + ' ' + r[1], PW - M, 80 + i * 11.5); });
  ctx.textAlign = 'left';
  if (p.status === 'paid') stamp(ctx, 'PAID', GREEN, PW - M - 160, 70);
  if (p.status === 'void') stamp(ctx, 'CANCELLED', '#b91c1c', PW - M - 175, 70);
  rule(ctx, 120, SOFT);
  return 120;
}
// The short header on later pages.
function drawSmallHeader(ctx, p, logo, page) {
  brandBar(ctx, 0, 4);
  if (logo) { const h = 30, w = h * logo.naturalWidth / logo.naturalHeight; ctx.drawImage(logo, M - 2, 16, w, h); }
  ctx.fillStyle = INK; font(ctx, '700', 10); ctx.textAlign = 'right';
  ctx.fillText('Invoice ' + p.number + ' · continued (page ' + page + ')', PW - M, 36);
  ctx.textAlign = 'left';
  rule(ctx, 56, SOFT);
  return 56;
}
// Bill to + the children, and the title.
function drawBillTo(ctx, p, y) {
  y += 22;
  ctx.fillStyle = MUTED; font(ctx, '700', 7.6); ctx.fillText('BILL TO', M, y);
  if (p.students.length) ctx.fillText('FOR', PW / 2 + 10, y);
  y += 15;
  ctx.fillStyle = INK; font(ctx, '700', 11.5); ctx.fillText(fit(ctx, p.parentName || '—', PW / 2 - M - 10), M, y);
  font(ctx, '500', 10.5);
  if (p.students.length) {
    wrap(ctx, p.students.join(', '), PW / 2 - M - 10, 3).forEach((t, i) => ctx.fillText(t, PW / 2 + 10, y + i * 13));
  }
  ctx.fillStyle = MUTED; font(ctx, '500', 9);
  let yy = y;
  if (p.emails.length) { yy += 13; ctx.fillText(fit(ctx, p.emails.join(', '), PW / 2 - M - 10), M, yy); }
  if (p.whatsapp) { yy += 12; ctx.fillText('WhatsApp ' + phoneText(p.whatsapp), M, yy); }
  y = Math.max(yy, y + (p.students.length > 1 ? 26 : 0)) + 26;
  ctx.fillStyle = INK; font(ctx, '800', 14);
  wrap(ctx, p.title, PW - M * 2, 2).forEach((t, i) => { ctx.fillText(t, M, y + i * 17); if (i) y += 17; });
  return y + 14;
}
function drawTableHead(ctx, y) {
  ctx.fillStyle = '#f2f9fa'; ctx.fillRect(M, y, PW - M * 2, 20);
  ctx.fillStyle = MUTED; font(ctx, '700', 7.6);
  ctx.textAlign = 'left'; ctx.fillText('DESCRIPTION', M + 8, y + 13);
  ctx.textAlign = 'right'; ctx.fillText('AMOUNT', PW - M - 8, y + 13);
  ctx.textAlign = 'left';
  return y + 20;
}
// One line's height and drawing (measure first, then draw).
function lineLayout(ctx, l) {
  const max = PW - M * 2 - 110;
  font(ctx, '600', 10.2);
  const head = wrap(ctx, (l.studentName ? l.studentName + ' — ' : '') + l.desc, max, 2);
  font(ctx, '500', 8.6);
  const det = l.detail ? wrap(ctx, l.detail, max, 2) : [];
  return { head, det, h: 12 + head.length * 13 + det.length * 11 + 6 };
}
function drawLine(ctx, l, lay, y) {
  let yy = y + 16;
  ctx.textAlign = 'left'; ctx.fillStyle = INK; font(ctx, '600', 10.2);
  lay.head.forEach((t, i) => ctx.fillText(t, M + 8, yy + i * 13));
  ctx.textAlign = 'right';
  const free = l.kind === 'perk' && !(l.amount > 0);
  ctx.fillStyle = free ? PINK : (l.amount < 0 ? GREEN : INK); font(ctx, free ? '800' : '700', 10.5);
  ctx.fillText(amountText(l), PW - M - 8, yy);
  ctx.textAlign = 'left';
  yy += (lay.head.length - 1) * 13;
  ctx.fillStyle = MUTED; font(ctx, '500', 8.6);
  lay.det.forEach((t, i) => ctx.fillText(t, M + 8, yy + 12 + i * 11));
  rule(ctx, y + lay.h, SOFT);
  return y + lay.h;
}
// Totals block height + drawing.
function totalsHeight(p) { return 30 + (p.paid > 0 && p.status !== 'void' ? 34 : 0) + 10; }
function drawTotals(ctx, p, y) {
  y += 22;
  const lx = PW - M - 220;
  ctx.textAlign = 'left'; ctx.fillStyle = INK; font(ctx, '800', 12); ctx.fillText('Total', lx, y);
  ctx.textAlign = 'right'; ctx.fillStyle = TEAL; font(ctx, '800', 15); ctx.fillText(money(p.total), PW - M - 8, y);
  if (p.paid > 0 && p.status !== 'void') {
    y += 16; ctx.textAlign = 'left'; ctx.fillStyle = MUTED; font(ctx, '500', 10); ctx.fillText('Received', lx, y);
    ctx.textAlign = 'right'; ctx.fillStyle = GREEN; ctx.fillText('−' + money(p.paid).replace('−', ''), PW - M - 8, y);
    y += 18; ctx.textAlign = 'left'; ctx.fillStyle = INK; font(ctx, '800', 11.5); ctx.fillText('Balance due', lx, y);
    ctx.textAlign = 'right'; ctx.fillText(money(p.owe), PW - M - 8, y);
  }
  ctx.textAlign = 'left';
  return y + 10;
}
// The payment box: QR + PayNow details, or just how to pay.
function payHeight(p) {
  if (p.status !== 'due' || !(p.owe > 0)) return 46;
  return p.qrPayload ? 182 : 92;
}
async function drawPay(ctx, p, y, qrCanvas) {
  y += 14;
  if (p.status === 'paid') {
    ctx.fillStyle = '#ecfdf3'; roundRect(ctx, M, y, PW - M * 2, 30, 8); ctx.fill();
    ctx.fillStyle = GREEN; font(ctx, '700', 11); ctx.textAlign = 'center';
    ctx.fillText('Paid in full — thank you!', PW / 2, y + 19); ctx.textAlign = 'left';
    return y + 30;
  }
  if (p.status === 'void') {
    ctx.fillStyle = '#fef2f2'; roundRect(ctx, M, y, PW - M * 2, 30, 8); ctx.fill();
    ctx.fillStyle = '#b91c1c'; font(ctx, '700', 11); ctx.textAlign = 'center';
    ctx.fillText('This invoice was cancelled. Nothing needs to be paid on it.', PW / 2, y + 19); ctx.textAlign = 'left';
    return y + 30;
  }
  const h = payHeight(p) - 14;
  ctx.fillStyle = '#f2f9fa'; roundRect(ctx, M, y, PW - M * 2, h, 10); ctx.fill();
  ctx.strokeStyle = '#d1eaee'; ctx.lineWidth = 0.8; roundRect(ctx, M, y, PW - M * 2, h, 10); ctx.stroke();
  let tx = M + 16;
  if (p.qrPayload && qrCanvas) {
    const size = 136;
    try {
      const qr = await qrCanvas(p.qrPayload, 520);
      ctx.fillStyle = '#fff'; roundRect(ctx, M + 12, y + 12, size + 8, size + 8, 6); ctx.fill();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qr, M + 16, y + 16, size, size);
      ctx.imageSmoothingEnabled = true;
      tx = M + 12 + size + 8 + 18;
    } catch (e) { /* no QR: the details below still let the parent pay */ }
  }
  let yy = y + 26;
  ctx.fillStyle = TEAL; font(ctx, '800', 12); ctx.fillText(p.qrPayload ? 'Pay by PayNow' : 'How to pay', tx, yy);
  yy += 8;
  const rows = p.qrPayload
    ? [['Pay to', p.merchant], ['UEN', p.uen], ['Amount', money(p.owe) + (p.qrMode === 'generic' ? ' (type it in)' : '')], ['Reference', p.reference]]
    : [['Amount', money(p.owe)], ['Quote', p.number || p.reference]];
  rows.forEach(([k, v]) => {
    yy += 17;
    ctx.fillStyle = MUTED; font(ctx, '500', 9.5); ctx.textAlign = 'left'; ctx.fillText(k, tx, yy);
    ctx.fillStyle = INK; font(ctx, '700', 10.5); ctx.textAlign = 'right'; ctx.fillText(fit(ctx, v, PW - M - 16 - tx - 70), PW - M - 16, yy);
    ctx.textAlign = 'left';
    rule(ctx, yy + 5, '#dceff2', tx, PW - M - 16);
  });
  yy += 20;
  ctx.fillStyle = MUTED; font(ctx, '500', 8.4);
  const how = p.qrPayload
    ? 'Open your banking app → Scan QR. ' + (p.qrMode === 'generic' ? 'The reference is filled in; type the amount.' : 'The amount and the reference are filled in.')
    : 'Please quote the invoice number when you pay. WhatsApp us to arrange another way to pay.';
  wrap(ctx, how + (p.dueDate ? ' Please pay by ' + prettyDate(p.dueDate) + '.' : ''), PW - M - 16 - tx, 3).forEach((t, i) => ctx.fillText(t, tx, yy + i * 11));
  return y + h;
}
function noteHeight(ctx, p) {
  if (!p.note) return 0;
  font(ctx, '500', 9.5);
  return 18 + wrap(ctx, p.note.replace(/\n+/g, ' '), PW - M * 2, 6).length * 12;
}
function drawNote(ctx, p, y) {
  if (!p.note) return y;
  y += 20;
  ctx.fillStyle = '#3d5a61'; font(ctx, '500', 9.5);
  const ls = wrap(ctx, p.note.replace(/\n+/g, ' '), PW - M * 2, 6);
  ls.forEach((t, i) => ctx.fillText(t, M, y + i * 12));
  return y + ls.length * 12;
}
function drawFooter(ctx, page, pages) {
  rule(ctx, PH - 40, SOFT);
  ctx.fillStyle = MUTED; font(ctx, '500', 8);
  ctx.textAlign = 'left'; ctx.fillText('Thank you for learning with Polymath Learning Centre · polymathlc.com.sg', M, PH - 26);
  ctx.textAlign = 'right'; ctx.fillText('Page ' + page + ' of ' + pages, PW - M, PH - 26);
  ctx.textAlign = 'left';
  brandBar(ctx, PH - 5, 5);
}

function loadImage(src) {
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
let logoPromise = null;
function loadLogo(src) {
  if (!logoPromise) logoPromise = loadImage(src || PDF_LOGO_URL);
  return logoPromise;
}

/* Draw every page of the paper; returns the canvases. */
export async function invoicePages(paper, deps) {
  const d = deps || {};
  const p = paper;
  const logo = await loadLogo(d.logoUrl);
  const pages = [];
  let { cv, ctx } = newPage();
  pages.push(cv);
  let y = drawHeader(ctx, p, logo);
  y = drawBillTo(ctx, p, y);
  y = drawTableHead(ctx, y);
  const bottom = PH - 52;
  for (const l of p.lines) {
    const lay = lineLayout(ctx, l);
    if (y + lay.h > bottom) {
      ({ cv, ctx } = newPage()); pages.push(cv);
      y = drawSmallHeader(ctx, p, logo, pages.length) + 12;
      y = drawTableHead(ctx, y);
    }
    y = drawLine(ctx, l, lay, y);
  }
  // Totals, the payment box and the note stay together.
  const tail = totalsHeight(p) + 22 + payHeight(p) + noteHeight(ctx, p);
  if (y + tail > bottom) {
    ({ cv, ctx } = newPage()); pages.push(cv);
    y = drawSmallHeader(ctx, p, logo, pages.length) + 4;
  }
  y = drawTotals(ctx, p, y);
  y = await drawPay(ctx, p, y + 8, d.qrCanvas);
  drawNote(ctx, p, y);
  pages.forEach((c, i) => drawFooter(c.getContext('2d'), i + 1, pages.length));
  return pages;
}

/* The PDF bytes (Uint8Array) of one invoice. */
export async function invoicePdfBytes(paper, deps) {
  const d = deps || {};
  if (!window.PDFLib) {
    if (!d.loadScript) throw new Error('pdf-lib is not loaded');
    await d.loadScript(d.pdfLibUrl || PDF_LIB_URL);
  }
  const { PDFDocument } = window.PDFLib;
  const pages = await invoicePages(paper, d);
  const doc = await PDFDocument.create();
  doc.setTitle('Invoice ' + paper.number + ' · Polymath Learning Centre');
  doc.setAuthor('Polymath Learning Centre');
  doc.setSubject(paper.title);
  doc.setCreator('Polymath Office ' + INVOICE_PDF_VERSION);
  for (const cv of pages) {
    const jpg = cv.toDataURL('image/jpeg', 0.9);
    const img = await doc.embedJpg(jpg);
    const page = doc.addPage([PW, PH]);
    page.drawImage(img, { x: 0, y: 0, width: PW, height: PH });
  }
  return doc.save();
}

/* Save it: the share sheet on a phone (so it can go straight to WhatsApp or
   Files), a download on a computer. Returns the file name. */
export async function saveInvoicePdf(paper, deps) {
  const d = deps || {};
  const bytes = await invoicePdfBytes(paper, d);
  const name = d.fileName || invoicePdfName(paper);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const file = typeof File === 'function' ? new File([blob], name, { type: 'application/pdf' }) : null;
  if (d.share && file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return name; } catch (e) { if (e && e.name === 'AbortError') return name; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return name;
}
