// 🏢 Polymath Office — the whole month, end to end, in a real browser.
//
//   PW=/path/to/playwright/index.mjs OFFICE_LIBS=/path/to/node_modules node tools/office-browser.mjs
//
// OFFICE_LIBS must hold qrcodejs@1.0.0, jsqr@1.4.0, pdfjs-dist@3.11.174, xlsx@0.18.5,
// pdf-lib and pngjs (the CDN files the pages load are served from there).
// It serves the SHIPPED office/ and pay/ pages with Firebase replaced by
// tools/office-fake-firebase.js and every other outside request answered locally
// or refused, so nothing is emailed, stored or charged. Then, as the admin:
//   import a sheet of families → fix a class → prepare November invoices → email
//   them (QR inline + attached) → WhatsApp the family without email → upload a PDF
//   bank statement (read by a stand-in ChatGPT) → apply → upload it AGAIN (all
//   skipped) → a CSV statement → reminders → a custom invoice written by hand
//   (generic QR, edited, no QR, copied, marked paid) → the parent's /pay page.
// Every PayNow QR it meets is decoded with jsQR and held against the payload.
// Screenshots go to OFFICE_SHOTS (default artifacts/office).
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as C from '../office/office-core.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LIBS = process.env.OFFICE_LIBS;
const OUT = process.env.OFFICE_SHOTS || join(ROOT, 'artifacts', 'office');
if (!process.env.PW || !LIBS) throw new Error('Set PW (playwright index.mjs) and OFFICE_LIBS (node_modules with the page libraries).');
mkdirSync(OUT, { recursive: true });
const { chromium } = await import(process.env.PW);
const { PDFDocument, StandardFonts } = await import(join(LIBS, 'pdf-lib', 'cjs', 'index.js'));
const { PNG } = await import(join(LIBS, 'pngjs', 'lib', 'png.js'));
const jsQR = (await import(join(LIBS, 'jsqr', 'dist', 'jsQR.js'))).default;
const NOW = new Date('2026-11-03T02:00:00Z');   // Tuesday 3 Nov 2026, 10:00 in Singapore

/* ─── a static server for the repo ─── */
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end('missing'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;

/* ─── the outside world, answered locally ─── */
const LIB = {
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js': join(LIBS, 'qrcodejs', 'qrcode.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': join(LIBS, 'pdfjs-dist', 'build', 'pdf.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': join(LIBS, 'pdfjs-dist', 'build', 'pdf.worker.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js': join(LIBS, 'xlsx', 'dist', 'xlsx.full.min.js'),
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js': join(LIBS, 'jsqr', 'dist', 'jsQR.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js': join(LIBS, 'pdf-lib', 'dist', 'pdf-lib.min.js')
};
const FAKE_FB = readFileSync(join(ROOT, 'tools', 'office-fake-firebase.js'), 'utf8');
let linkDocs = {};   // token → data, for the parent's page
let lockStatus = 403;
const outside = [];
function toFs(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'object') { const f = {}; Object.keys(v).forEach(k => { f[k] = toFs(v[k]); }); return { mapValue: { fields: f } }; }
  return { nullValue: null };
}
async function routeOutside(context) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const url = route.request().url();
    if (url.startsWith('https://www.gstatic.com/firebasejs/')) return route.fulfill({ contentType: 'text/javascript', body: url.includes('app-compat') ? FAKE_FB : '' });
    if (url.startsWith('https://fonts.googleapis.com/')) return route.fulfill({ contentType: 'text/css', body: '' });
    // The logo in email previews is the centre's own site's copy: served from this checkout.
    if (url === C.EMAIL_LOGO_URL) return route.fulfill({ contentType: 'image/png', body: readFileSync(new URL('../assets/branding/polymath-logo-email.png', import.meta.url)) });
    if (LIB[url]) return route.fulfill({ contentType: 'text/javascript', body: readFileSync(LIB[url]) });
    if (url.startsWith('https://web.whatsapp.com/') || url.startsWith('https://wa.me/')) return route.fulfill({ contentType: 'text/html', body: '<title>WhatsApp stand-in</title>' });
    if (url.startsWith('https://firestore.googleapis.com/')) {
      const m = url.match(/officeLinks\/([A-Za-z0-9]+)/);
      if (m) {
        const d = linkDocs[m[1]];
        return d ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: toFs(d).mapValue.fields }) }) : route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      }
      if (url.includes('officeSettings/config')) return route.fulfill({ status: lockStatus, contentType: 'application/json', body: '{}' });
    }
    outside.push(url);
    return route.abort();
  });
}

/* ─── the stand-in ChatGPT ─── */
const AI_SCRIPT = `
window.__fakeAi = function (prompt) {
  if (/Reply with JSON \\{"ok":true/.test(prompt)) return JSON.stringify({ ok: true, engine: 'gpt-fake' });
  if (/List EVERY money-IN transaction/.test(prompt)) return JSON.stringify({ credits: window.__fakeStatementCredits || [], from: '2026-11-01', to: '2026-11-30', bank: 'POSB' });
  if (/which family each one is from/.test(prompt)) {
    const roster = JSON.parse(prompt.split('\\n')[2]);
    const credits = JSON.parse(prompt.split('\\n')[4]);
    const matches = [];
    credits.forEach(c => {
      const sur = String(c.payer || '').split(/\\s+/).pop().toLowerCase();
      const fam = roster.find(f => sur.length > 2 && (f.students || []).some(s => s.toLowerCase().split(' ').includes(sur)));
      if (fam) matches.push({ tx: c.id, family: fam.id, confidence: 0.9, why: 'same surname as a student' });
    });
    return JSON.stringify({ matches });
  }
  return '{}';
};`;

/* ─── the families sheet (the centre's own column layout) ─── */
const SHEET = [
  ['Online/Physical', 'Student Name', 'Parent', 'Contact number', 'Email address', 'Level', 'Math (Day)', 'Science (Day)', 'Fee', 'Expiry/ Remark', 'Category'],
  ['Physical', 'Tan Jun Wei', 'Tan Mei Ling', '9111 0001', 'tan@example.com', 'P5', 'Friday', 'Monday', '', '', 'Old Batch'],
  ['Online', 'Arjun Kumar', 'Rajesh Kumar', '91110002', 'rajesh@example.com', 'P6', '', 'Saturday 9am', '', '', ''],
  ['Physical', 'Aisyah Rahman', 'Siti Rahman', '91110003', '', 'P5', '', 'Monday', '', '', ''],
  ['Physical', 'Lim Kai', 'Lim Wei Ming', '91110004', 'lim@example.com', 'P6', 'Tuesday', '', '', '', ''],
  ['Online', 'Lim Xin', 'Lim Wei Ming', '91110004', 'lim@example.com', 'P4', 'Wednesday', '', '', '', ''],
  ['Physical', 'Wong Mei', 'Wong Ah Hock', '91110005', 'wong@example.com', 'P5', 'Friday', '', '', '', ''],
  ['Physical', 'Chen Hao', 'Chen Li', '91110006', 'chen@example.com', 'P6', '', 'Thursday', '', '', '']
];
const SCHEDULE = {
  monthlyFee: 220, monthlyFeeOnline: 180, masterMonthlyFee: 320, trialPrice: 30,
  slots: {
    'MON-2': { level: 'P5', subject: 'Science', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' },
    'TUE-3': { level: 'P6', subject: 'Math', mode: 'Physical', status: 'open', type: 'regular', fee: 240, feeOnline: '' },
    'WED-1': { level: 'P4', subject: 'Math', mode: 'Online', status: 'open', type: 'regular', fee: '', feeOnline: '' },
    'FRI-2': { level: 'P5', subject: 'Math', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' },
    'SAT-1': { level: 'P6', subject: 'Science', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' },
    'SAT-2': { level: 'P6', subject: 'Science', mode: 'Physical', status: 'full', type: 'master', fee: '', feeOnline: '' },
    'THU-1': { level: 'P3', subject: 'Science', mode: 'Physical', status: 'closed', type: 'regular', fee: '', feeOnline: '' }
  }
};

/* ─── helpers ─── */
const errors = [];
const shots = [];
// A dialog is photographed as the screen shows it; a page in full.
async function shot(page, name) { await page.waitForTimeout(350); await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); }); const f = join(OUT, name + '.png'); const modal = await page.evaluate(() => !!document.querySelector('#modal.show, #drawer.show')); await page.screenshot({ path: f, fullPage: !modal, animations: 'disabled' }); shots.push(f); }
const store = page => page.evaluate(() => Object.fromEntries([...window.__fakeStore.entries()]));
const docsIn = (all, col) => Object.entries(all).filter(([k]) => k.startsWith(col + '/')).map(([k, v]) => Object.assign({ _id: k.split('/')[1] }, v));
function decodePng(base64) {
  const png = PNG.sync.read(Buffer.from(base64, 'base64'));
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return res ? res.data : null;
}
function watch(page, label) {
  page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(label + ' console: ' + m.text()); });
  page.on('dialog', d => d.accept());
}
async function settle(page, ms = 250) { await page.waitForTimeout(ms); }

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  /* ════════ The office, on a computer ════════ */
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await routeOutside(ctx);
  const page = await ctx.newPage();
  watch(page, 'office');
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(({ schedule }) => {
    window.__fakeSeed = { docs: { 'schedule_config/main': schedule, 'officeSettings/config': { invoiceDay: 1, dueDays: 7, receipts: true, useAi: true } } };
  }, { schedule: SCHEDULE });
  await page.addInitScript(AI_SCRIPT);
  await page.goto(BASE + '/office/');
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForSelector('text=Next steps');
  assert.ok(await page.locator('text=Add your families').isVisible(), 'an empty office says what to do first');
  assert.equal(await page.locator('.banner.red').count(), 0, 'locked rules show no red banner');
  await shot(page, '01-home-empty');

  // Import the sheet by pasting it, as from Google Sheets.
  await page.click('[data-act="openImport"]');
  await page.fill('textarea[data-in="importPaste"]', SHEET.map(r => r.join('\t')).join('\n'));
  await page.click('[data-act="importPreview"]');
  await page.waitForSelector('text=Check the import');
  const statText = await page.locator('.modal .stats').innerText();
  assert.match(statText, /New families\s*6/i);
  assert.match(statText, /Students\s*7/i);
  assert.match(statText, /Need a class\s*1/i, 'Chen Hao\'s Thursday Science has no P6 class');
  await shot(page, '02-import-preview');
  await page.click('[data-act="importCommit"]');
  await page.waitForSelector('.fam-grid');
  let all = await store(page);
  let fams = docsIn(all, 'officeFamilies');
  assert.equal(fams.length, 6);
  assert.ok(fams.every(f => C.isCode(f.code)), 'every family has a reference code');
  assert.equal(new Set(fams.map(f => f.code)).size, 6, 'codes are unique');
  const lim = fams.find(f => f.parentName === 'Lim Wei Ming');
  assert.equal(lim.students.length, 2, 'one family, two children');
  assert.deepEqual(lim.students.map(s => s.classes.map(c => c.slotId + ':' + c.mode)), [['TUE-3:Physical'], ['WED-1:Online']]);
  await shot(page, '03-families');

  // Chen Hao needs a class: open the family, pick Saturday 11am, save.
  await page.click('text=Chen Li');
  await page.waitForSelector('.modal .student-card');
  await shot(page, '04-family-editor');
  // The slot drop-down: open it, tick the Master Class.
  await page.click('.modal [data-act="togglePicker"][data-s="0"]');
  await page.waitForSelector('.modal .ms-pop');
  assert.ok(await page.locator('.modal .ms-opt input[value="MON-1"]').count() === 0, 'a slot with no class is not offered');
  await page.check('.modal .ms-opt input[value="SAT-2"]');
  await page.waitForSelector('.modal .class-row .cls-name');
  await page.fill('.modal input[data-in="fam"][data-k="address"], .modal textarea[data-in="fam"][data-k="address"]', '1 Clementi Road, Singapore 129000');
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  all = await store(page);
  const chen = docsIn(all, 'officeFamilies').find(f => f.parentName === 'Chen Li');
  assert.deepEqual(chen.students[0].classes.map(c => c.slotId), ['SAT-2']);
  assert.equal(chen.address, '1 Clementi Road, Singapore 129000');


  // The timetable counts students per class.
  await page.click('#tabs [data-view="timetable"]');
  await page.waitForSelector('table.tt');
  const monCount = await page.locator('[data-act="openSlot"][data-id="MON-2"] .cnt').innerText();
  assert.match(monCount, /^2/, 'two P5 Science students on Monday 5pm');
  await shot(page, '05-timetable');
  await page.click('[data-act="openSlot"][data-id="MON-2"]');
  await page.waitForSelector('#drawer.show');
  assert.ok(await page.locator('#drawer >> text=Aisyah Rahman').isVisible());
  await shot(page, '06-timetable-class');

  // v1.15.0 — 👋 a student who has withdrawn leaves the class at once, moves to
  // the Withdrawn list under the timetable, and is restored from there.
  await page.click('#drawer tr:has-text("Aisyah Rahman") [data-act="withdrawStudent"]');
  await page.waitForFunction(() => /^1/.test((document.querySelector('[data-act="openSlot"][data-id="MON-2"] .cnt') || {}).textContent || ''));
  assert.equal(await page.locator('#drawer >> text=Aisyah Rahman').count(), 0, 'out of the class list');
  all = await store(page);
  const aisyahFam = docsIn(all, 'officeFamilies').find(f => (f.students || []).some(s => s.name === 'Aisyah Rahman'));
  const aisyahGone = aisyahFam.status === 'withdrawn' || aisyahFam.students.find(s => s.name === 'Aisyah Rahman').status === 'left';
  assert.ok(aisyahGone, 'saved as withdrawn');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#withdrawn-list');
  await page.click('#withdrawn-list [data-act="wdToggle"]');
  await page.waitForSelector('#withdrawn-list table.wd');
  assert.ok(await page.locator('#withdrawn-list >> text=Aisyah Rahman').isVisible(), 'on the Withdrawn list');
  await shot(page, '06b-timetable-withdrawn-list');
  // The Students tab hides her under Active, shows her under Withdrawn.
  await page.click('#tabs [data-view="students"]');
  await settle(page);
  assert.equal(await page.locator('#view table.t >> text=Aisyah Rahman').count(), 0, 'not an active student');
  await page.click('[data-act="stuFilter"][data-k="status"][data-v="left"]');
  await settle(page);
  assert.ok(await page.locator('#view table.t >> text=Aisyah Rahman').isVisible(), 'listed under Withdrawn');
  await shot(page, '06c-students-withdrawn');
  await page.click('[data-act="stuFilter"][data-k="status"][data-v="active"]');
  // Restore: back in Monday 5 pm, exactly as before.
  await page.click('#tabs [data-view="timetable"]');
  await page.waitForSelector('#withdrawn-list table.wd');
  await page.click('#withdrawn-list tr:has-text("Aisyah Rahman") [data-act="restoreStudent"]');
  await page.waitForFunction(() => /^2/.test((document.querySelector('[data-act="openSlot"][data-id="MON-2"] .cnt') || {}).textContent || ''));
  all = await store(page);
  const back = docsIn(all, 'officeFamilies').find(f => f._id === aisyahFam._id || f.parentName === aisyahFam.parentName);
  assert.equal(back.status, 'active');
  assert.equal(back.students.find(s => s.name === 'Aisyah Rahman').status, 'active');
  assert.equal(await page.locator('#withdrawn-list').count(), 0, 'nobody withdrawn any more');

  // The students table filters by level and subject.
  await page.click('#tabs [data-view="students"]');
  await settle(page);
  assert.equal(await page.locator('#view table.t tbody tr').count(), 7, 'every student is listed');
  await page.click('[data-act="stuFilter"][data-k="level"][data-v="P6"]');
  await settle(page);
  assert.equal(await page.locator('#view table.t tbody tr').count(), 3, 'three P6 students');
  await page.click('[data-act="stuFilter"][data-k="subject"][data-v="Science"]');
  await settle(page);
  const p6sci = await page.locator('#view table.t tbody tr').count();
  assert.equal(p6sci, 2, 'Arjun and Chen Hao are the P6 Science students');
  await shot(page, '07-students-filtered');
  await page.click('[data-act="stuFilter"][data-k="level"][data-v=""]');
  await page.click('[data-act="stuFilter"][data-k="subject"][data-v=""]');

  // Prepare November's invoices.
  await page.click('#tabs [data-view="invoices"]');
  await page.click('.bulkbar [data-act="openPrepare"]');
  await page.waitForSelector('text=Prepare November 2026 invoices');
  await shot(page, '08-prepare');
  await page.click('[data-act="prepareCommit"]');
  await page.waitForSelector('text=invoices prepared');
  all = await store(page);
  let invs = docsIn(all, 'officeInvoices');
  assert.equal(invs.length, 6);
  const totalOf = name => invs.find(i => i.parentName === name).total;
  assert.equal(totalOf('Tan Mei Ling'), 440, 'P5 Science + P5 Math, physical, schedule defaults');
  assert.equal(totalOf('Lim Wei Ming'), 420, 'P6 Math at its own $240 + P4 Math online $180');
  assert.equal(totalOf('Rajesh Kumar'), 180, 'online');
  assert.equal(totalOf('Chen Li'), 320, 'Master Class');
  assert.ok(invs.every(i => i.reference === 'PLC ' + i.code + ' NOV26' && i.dueDate === '2026-11-10' && i.linkToken));
  assert.equal(docsIn(all, 'officeLinks').length, 6);
  const linkFlat = JSON.stringify(docsIn(all, 'officeLinks'));
  assert.ok(!linkFlat.includes('@example.com') && !linkFlat.includes('9111000') && !linkFlat.includes('Clementi'), 'no contact details on a parent link');

  // Email them all (5 have email).
  await page.click('.modal [data-act="emailDrafts"]');
  await page.waitForSelector('text=emails queued');
  all = await store(page);
  const mails = docsIn(all, 'mail');
  assert.equal(mails.length, 5);
  for (const m of mails) {
    assert.match(m._id, /^polymath-office-invoice-/);
    assert.equal(m.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
    assert.ok(m.message.html.includes('cid:paynowqr'));
    assert.ok(m.message.html.includes('/pay/?i='));
    const att = m.message.attachments[0];
    assert.equal(att.cid, 'paynowqr');
    const inv = docsIn(all, 'officeInvoices').find(i => i._id === m.polymathOffice.invoiceId);
    assert.equal(decodePng(att.content), C.buildPayNow(inv.total, inv.reference), 'the emailed QR scans to the right amount and reference');
  }
  await page.click('.modal [data-act="closeModal"]');
  invs = docsIn(await store(page), 'officeInvoices');
  assert.equal(invs.filter(i => i.status === 'sent').length, 5);
  await shot(page, '09-invoices-sent');

  // Siti has no email: the WhatsApp queue copies the picture and opens her chat.
  await page.click('.bulkbar [data-act="waQueueDrafts"]');
  await page.waitForSelector('text=Invoices by WhatsApp');
  await page.waitForFunction(() => { const i = document.querySelector('.waq img.preview'); return i && i.complete && i.naturalWidth > 0; });
  await shot(page, '10-whatsapp-queue');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-act="waSend"]')]);
  const waUrl = popup.url();
  await popup.close();
  assert.match(waUrl, /^https:\/\/web\.whatsapp\.com\/send\?phone=6591110003&text=/);
  assert.match(decodeURIComponent(waUrl), /PLC [A-Z0-9]{6} NOV26/);
  const clip = await page.evaluate(async () => { const items = await navigator.clipboard.read(); return items[0].types; });
  assert.ok(clip.includes('image/png'), 'the invoice picture is on the clipboard');
  await page.waitForSelector('text=Picture copied, chat opened');
  await page.click('.modal [data-act="closeModal"]');
  invs = docsIn(await store(page), 'officeInvoices');
  assert.ok(invs.find(i => i.parentName === 'Siti Rahman').sends.some(s => s.via === 'whatsapp'));

  // One invoice, opened: the preview, its QR, and the history.
  await page.click('.inv >> text=Wong Ah Hock');
  await page.waitForSelector('.modal .qr-box img');
  await shot(page, '11-invoice');
  await page.click('.modal [data-act="closeModal"]');

  /* ════════ A PDF bank statement ════════ */
  all = await store(page);
  fams = docsIn(all, 'officeFamilies');
  invs = docsIn(all, 'officeInvoices');
  const famBy = n => fams.find(f => f.parentName === n);
  const invBy = n => invs.find(i => i.parentName === n);
  const rows = [
    ['03 Nov', 'PAYNOW TRANSFER', '', invBy('Tan Mei Ling').total, ['OTHR PLC ' + famBy('Tan Mei Ling').code + ' NOV26', 'TAN MEI LING']],
    ['04 Nov', 'NETS FAIRPRICE CLEMENTI', 12.5, '', []],
    ['05 Nov', 'FAST PAYMENT', '', invBy('Lim Wei Ming').total, ['FROM LIM WEI MING']],
    ['06 Nov', 'PAYNOW TRANSFER', '', invBy('Rajesh Kumar').total, ['PRIYA KUMAR']],
    ['07 Nov', 'PAYNOW TRANSFER', '', 100, ['OTHR PLC' + famBy('Wong Ah Hock').code + 'NOV26', 'WONG AH HOCK']],
    ['08 Nov', 'INTEREST EARNED', '', 0.12, []]
  ];
  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const txt = (s, x, y, size = 9) => pg.drawText(String(s), { x, y: 842 - y, size, font });
  const right = (s, xr, y) => txt(s, xr - font.widthOfTextAtSize(String(s), 9), y);
  txt('POSB eSavings Account  Statement of Account  01 Nov 2026 to 30 Nov 2026', 40, 50, 10);
  txt('Date', 40, 90); txt('Description', 100, 90); right('Withdrawal', 380, 90); right('Deposit', 460, 90); right('Balance', 550, 90);
  let y = 110, bal = 1000;
  txt('01 Nov', 40, y); txt('Balance Brought Forward', 100, y); right('1,000.00', 550, y); y += 16;
  rows.forEach(([d, desc, wd, dep, more]) => {
    bal = Math.round((bal - (wd || 0) + (dep || 0)) * 100) / 100;
    txt(d, 40, y); txt(desc, 100, y);
    if (wd) right(Number(wd).toFixed(2), 380, y);
    if (dep) right(Number(dep).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','), 460, y);
    right(bal.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','), 550, y);
    y += 14; more.forEach(l => { txt(l, 100, y); y += 14; }); y += 4;
  });
  const pdfPath = join(OUT, 'statement-nov.pdf');
  writeFileSync(pdfPath, await pdf.save());
  // What ChatGPT would read off it.
  const credits = rows.filter(r => r[3]).map(([d, desc, , dep, more]) => ({
    date: '2026-11-' + d.slice(0, 2), amount: dep, payer: (more[1] || (more[0] && !/OTHR/.test(more[0]) ? more[0].replace(/^FROM /, '') : '')) || '',
    reference: (more.find(l => /OTHR/.test(l)) || '').replace(/^OTHR /, ''), description: [desc, ...more].join(' · ')
  }));
  await page.evaluate(c => { window.__fakeStatementCredits = c; }, credits);
  await page.click('#tabs [data-view="payments"]');
  await shot(page, '12-payments-empty');
  await page.setInputFiles('#file-statement', pdfPath);
  await page.waitForFunction(() => { const r = window.PolymathOffice.S.review; return r && r.stage === 'review'; }, null, { timeout: 20000 });
  await page.waitForSelector('[data-act="rvApply"]');
  const calls = await page.evaluate(() => window.__fakeCalls.map(c => c.data.prompt.slice(0, 200)));
  assert.ok(calls.some(p => /bank statement/.test(p)), 'ChatGPT was asked to read the statement');
  assert.ok(calls.some(p => /needs to know which family/.test(p)), 'and to suggest the unmatched payer');
  const review = await page.evaluate(() => window.PolymathOffice.S.review.txs.map(t => ({ amt: t.amount, fam: t.familyId, how: t.match.how, tick: t.tick, dup: t.dup })));
  const famIdOf = n => famBy(n)._id;
  const rv = amt => review.find(r => r.amt === amt);
  assert.equal(review.length, 5, 'five money-in lines; the card spend is left out');
  assert.deepEqual([rv(invBy('Tan Mei Ling').total).fam, rv(invBy('Tan Mei Ling').total).how, rv(invBy('Tan Mei Ling').total).tick], [famIdOf('Tan Mei Ling'), 'reference', true]);
  assert.deepEqual([rv(100).fam, rv(100).how, rv(100).tick], [famIdOf('Wong Ah Hock'), 'reference', true], 'a squeezed reference still matches');
  assert.deepEqual([rv(invBy('Lim Wei Ming').total).fam, rv(invBy('Lim Wei Ming').total).how, rv(invBy('Lim Wei Ming').total).tick], [famIdOf('Lim Wei Ming'), 'name+amount', true]);
  assert.deepEqual([rv(invBy('Rajesh Kumar').total).fam, rv(invBy('Rajesh Kumar').total).how, rv(invBy('Rajesh Kumar').total).tick], [famIdOf('Rajesh Kumar'), 'ai', true], 'ChatGPT\'s sure match for the exact amount is ticked');
  assert.deepEqual([rv(0.12).fam, rv(0.12).tick], ['', false], 'interest is left alone');
  // v1.14.1: nothing is emailed unless asked for, and the screen says so.
  assert.match(await page.locator('[data-act="rvApply"]').innerText(), /Apply payments \(no emails\)/);
  assert.match(await page.locator('.applybar').innerText(), /Nothing is emailed to parents/);
  await page.check('[data-ch="rvReceipts"]');
  await page.waitForSelector('[data-act="rvApply"] >> text=/Apply and email/');
  assert.match(await page.locator('[data-act="rvApply"]').innerText(), /Apply and email 4 receipts/);
  assert.match(await page.locator('.applybar').innerText(), /A receipt will be emailed to .*Tan Mei Ling/);
  await shot(page, '13-statement-review');
  await page.click('[data-act="rvApply"]');
  await page.waitForSelector('text=/payments? recorded/');
  all = await store(page);
  invs = docsIn(all, 'officeInvoices');
  assert.equal(invBy('Tan Mei Ling') && invs.find(i => i.parentName === 'Tan Mei Ling').status, 'paid');
  assert.equal(invs.find(i => i.parentName === 'Lim Wei Ming').status, 'paid');
  assert.equal(invs.find(i => i.parentName === 'Rajesh Kumar').status, 'paid');
  const wong = invs.find(i => i.parentName === 'Wong Ah Hock');
  assert.deepEqual([wong.status, wong.paid], ['part', 100]);
  assert.equal(docsIn(all, 'officePayments').length, 4);
  assert.equal(docsIn(all, 'mail').filter(m => m._id.startsWith('polymath-office-receipt-')).length, 4, 'a receipt for each');
  assert.ok(docsIn(all, 'officeFamilies').find(f => f.parentName === 'Rajesh Kumar').payerNames.includes('priya kumar'), 'the new payer name is remembered');
  const wongLink = docsIn(all, 'officeLinks').find(l => l.invoiceId === wong._id);
  assert.deepEqual([wongLink.paid, wongLink.outstanding], [100, wong.total - 100], 'the parent\'s page follows the payment');
  await shot(page, '14-payments-applied');

  // The same statement again: nothing is counted twice.
  await page.setInputFiles('#file-statement', pdfPath);
  await page.waitForFunction(() => { const r = window.PolymathOffice.S.review; return r && r.stage === 'review'; }, null, { timeout: 20000 });
  await page.waitForSelector('text=Already recorded');
  const againTx = await page.evaluate(() => window.PolymathOffice.S.review.txs.map(t => ({ amt: t.amount, dup: t.dup, key: t.key })));
  const pays = docsIn(await store(page), 'officePayments').map(p => p._id);
  assert.equal(againTx.filter(t => !t.dup).length, 1, 'only the interest line is new: ' + JSON.stringify(againTx) + ' ' + JSON.stringify(pays));
  await page.click('[data-act="cancelReview"]');

  // A CSV export with Siti's reference — read with no ChatGPT at all.
  const siti = invs.find(i => i.parentName === 'Siti Rahman');
  const csvPath = join(OUT, 'statement-nov.csv');
  writeFileSync(csvPath, ['Account Details For:,POSB eSavings', '', 'Transaction Date,Reference,Debit Amount,Credit Amount,Transaction Ref1,Transaction Ref2,Transaction Ref3',
    '10 Nov 2026,ICT,,' + siti.total.toFixed(2) + ',PAYNOW TRANSFER,OTHR PLC ' + famBy('Siti Rahman').code + ' NOV26,SITI BTE RAHMAN', '11 Nov 2026,POS,5.00,,NTUC,,'].join('\n'));
  const before = (await page.evaluate(() => window.__fakeCalls.length));
  await page.setInputFiles('#file-statement', csvPath);
  await page.waitForFunction(() => { const r = window.PolymathOffice.S.review; return r && r.stage === 'review'; }, null, { timeout: 20000 });
  await page.waitForSelector('[data-act="rvApply"]');
  assert.equal(await page.evaluate(() => window.__fakeCalls.length), before, 'clear columns need no ChatGPT');
  await page.click('[data-act="rvApply"]');
  await page.waitForSelector('text=/payments? recorded/');
  assert.equal(docsIn(await store(page), 'officeInvoices').find(i => i.parentName === 'Siti Rahman').status, 'paid');
  assert.equal(docsIn(await store(page), 'mail').filter(m => m._id.startsWith('polymath-office-receipt-')).length, 4, 'left unticked, applying emails nobody');
  await page.waitForSelector('text=No emails were sent');

  // v1.14.0 — Siti pays January and February 2027 ahead in ONE transfer
  // (December is paid with November). Both months are marked paid with the
  // payment's id, the receipt lists both, and Undo takes both marks off.
  const sitiCode = famBy('Siti Rahman').code;
  const twoPath = join(OUT, 'statement-two-months.csv');
  writeFileSync(twoPath, ['Account Details For:,POSB eSavings', '', 'Transaction Date,Reference,Debit Amount,Credit Amount,Transaction Ref1,Transaction Ref2,Transaction Ref3',
    '12 Nov 2026,ICT,,' + (siti.total * 2).toFixed(2) + ',PAYNOW TRANSFER,OTHR PLC ' + sitiCode + ' JAN27 FEB27,SITI BTE RAHMAN'].join('\n'));
  await page.setInputFiles('#file-statement', twoPath);
  await page.waitForFunction(() => { const r = window.PolymathOffice.S.review; return r && r.stage === 'review'; }, null, { timeout: 20000 });
  await page.waitForSelector('[data-act="rvApply"]');
  const twoTx = await page.evaluate(() => window.PolymathOffice.S.review.txs.map(t => ({ tick: t.tick, how: t.match.how, periods: t.match.periods, plan: t.plan && { exact: t.plan.exact, how: t.plan.how, text: t.plan.text, periods: t.plan.periods } })));
  assert.equal(twoTx.length, 1);
  assert.deepEqual(twoTx[0].periods, ['2027-01', '2027-02'], 'both months are read from the reference');
  assert.deepEqual(twoTx[0].plan, { exact: true, how: 'named', text: 'Jan 2027 (ahead) + Feb 2027 (ahead)', periods: ['2027-01', '2027-02'] });
  assert.ok(twoTx[0].tick, 'a reference code is certain');
  await page.waitForSelector('.why.plan >> text=Pays 2 months');
  await shot(page, '15a-two-months-review');
  await page.click('[data-act="rvApply"]');
  await page.waitForSelector('text=/payments? recorded/');
  all = await store(page);
  const sitiFam = docsIn(all, 'officeFamilies').find(f => f.parentName === 'Siti Rahman');
  const twoPay = docsIn(all, 'officePayments').find(p => p.familyId === sitiFam._id && p.amount === C.round2(siti.total * 2));
  assert.ok(twoPay, 'the payment is recorded');
  assert.deepEqual(twoPay.marks.map(m => m.period), ['2027-01', '2027-02']);
  assert.deepEqual([twoPay.credit, twoPay.allocations.length], [0, 0], 'no credit: every dollar went to a month');
  assert.deepEqual(sitiFam.paidMonths.filter(x => x.paymentId === twoPay._id).map(x => x.period), ['2027-01', '2027-02']);
  assert.equal(sitiFam.credit || 0, 0);
  assert.ok(C.monthPrepaid(sitiFam, '2027-01', {}) && C.monthPrepaid(sitiFam, '2027-02', {}) && !C.monthPrepaid(sitiFam, '2027-03', {}), 'January and February will not be invoiced');
  const twoReceipt = docsIn(all, 'mail').find(m => m._id.startsWith('polymath-office-receipt-') && m.polymathOffice && m.polymathOffice.familyId === sitiFam._id && /January 2027/.test(m.message.text));
  assert.ok(!twoReceipt, 'no receipt unless ticked');
  // Undo it: both marks come off.
  await page.click('[data-act="undoPayment"][data-id="' + twoPay._id + '"]');
  await page.waitForFunction(id => !window.PolymathOffice.S.payments.some(p => p.id === id), twoPay._id, { timeout: 10000 });
  const sitiAfter = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Siti Rahman');
  assert.deepEqual((sitiAfter.paidMonths || []).filter(x => x.paymentId), [], 'undo takes the months off again');

  // Reminders: Wong (part paid) and Chen (unpaid) still owe.
  await page.click('[data-act="openReminders"]');
  await page.waitForSelector('text=Payment reminders');
  assert.equal(await page.locator('.modal tbody tr').count(), 2);
  await shot(page, '15-reminders');
  await page.click('[data-act="remindEmail"]');
  await page.waitForSelector('text=emails queued');
  all = await store(page);
  const reminders = docsIn(all, 'mail').filter(m => m._id.startsWith('polymath-office-reminder-'));
  assert.equal(reminders.length, 2);
  const wongRem = reminders.find(m => m.polymathOffice.invoiceId === wong._id);
  assert.match(wongRem.message.subject, new RegExp('\\$' + (wong.total - 100).toFixed(2).replace('.', '\\.') + ' outstanding'));
  assert.equal(decodePng(wongRem.message.attachments[0].content), C.buildPayNow(wong.total - 100, wong.reference), 'a reminder\'s QR asks only for what is left');
  await page.click('.modal [data-act="closeModal"]');

  // Home now tells the story of the month.
  await page.click('#tabs [data-view="home"]');
  await page.waitForSelector('text=at a glance');
  await shot(page, '16-home-month');

  // Settings: the QR self-test scans a real QR.
  await page.click('#tabs [data-view="settings"]');
  await page.click('[data-act="qrSelfTest"]');
  await page.waitForFunction(() => /It scans|did not/.test(document.getElementById('qr-test-out').textContent));
  assert.match(await page.locator('#qr-test-out').innerText(), /✓ It scans: \$123\.45 to T16LL2365E/);
  await page.click('[data-act="aiTest"]');
  await page.waitForFunction(() => /answered|✕/.test(document.getElementById('ai-test-out').textContent));
  await shot(page, '17-settings');

  // 🤖 v1.22.0: the fees autopilot card — reminders and WhatsApp, every switch off until chosen.
  const apCard = page.locator('#autopilot-card');
  assert.match(await apCard.innerText(), /Reminders when a payment is late/i);
  assert.match(await apCard.innerText(), /WhatsApp through the sender phone/i);
  assert.ok(await page.locator('input[name="autoRemind"][value="off"]').isChecked(), 'reminders start off');
  await page.locator('input[name="autoRemind"][value="send"]').check();
  await page.locator('input[name="autoWhatsapp"][value="all"]').check();
  await page.fill('#set-remindAfterDays', '2');
  await page.waitForSelector('#autopilot-card >> text=/Right now: \\d+ famil/');
  await shot(page, '17b-fees-autopilot');
  await page.click('[data-act="saveSettings"]');
  await page.waitForFunction(() => (window.__fakeStore.get('officeSettings/config') || {}).autoRemind === 'send');
  const savedCfg = (await store(page))['officeSettings/config'];
  assert.deepEqual([savedCfg.autoRemind, savedCfg.autoWhatsapp, savedCfg.remindAfterDays, savedCfg.maxReminders, savedCfg.statementFreshDays], ['send', 'all', 2, 3, 7]);
  // Back off, so the rest of the month runs as before.
  await page.locator('input[name="autoRemind"][value="off"]').check();
  await page.click('[data-act="saveSettings"]');
  await page.waitForFunction(() => (window.__fakeStore.get('officeSettings/config') || {}).autoRemind === 'off');

  /* ════════ A custom invoice, written by hand ════════ */
  await page.click('#tabs [data-view="invoices"]');
  await page.click('[data-act="newCustomInvoice"]');
  await page.waitForSelector('text=＋ Custom invoice');
  await page.fill('.modal [data-in="ed"][data-k="parentName"]', 'Mdm Goh Siew Lan');
  await page.fill('.modal [data-in="ed"][data-k="emails"]', 'goh@example.com');
  await page.fill('.modal [data-in="ed"][data-k="whatsapp"]', '9111 0009');
  await page.fill('.modal [data-in="ed"][data-k="title"]', 'December holiday programme');
  await page.fill('.modal [data-in="edLine"][data-i="0"][data-k="studentName"]', 'Goh Jia En');
  await page.fill('.modal [data-in="edLine"][data-i="0"][data-k="desc"]', 'Holiday Science camp');
  await page.fill('.modal [data-in="edLine"][data-i="0"][data-k="amount"]', '150');
  await page.click('.modal [data-act="edLineAdd"]:not([data-neg])');
  await page.fill('.modal [data-in="edLine"][data-i="1"][data-k="desc"]', 'Workbook');
  await page.fill('.modal [data-in="edLine"][data-i="1"][data-k="amount"]', '25.50');
  await page.click('.modal [data-act="edLineAdd"][data-neg]');
  await page.fill('.modal [data-in="edLine"][data-i="2"][data-k="amount"]', '-10');
  await page.check('.modal input[name="ed-qr"][value="generic"]');
  await settle(page);
  assert.equal(await page.locator('#ed-total').innerText(), '$165.50', 'the preview adds up the lines, discount included');
  await page.waitForSelector('.modal .ed-preview .qr-box img');
  await shot(page, '23-custom-invoice-editor');
  // A missing name is explained, not saved.
  await page.fill('.modal [data-in="ed"][data-k="parentName"]', '');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForSelector('.modal .banner.red >> text=Type the parent');
  await page.fill('.modal [data-in="ed"][data-k="parentName"]', 'Mdm Goh Siew Lan');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForSelector('.modal >> text=December holiday programme');
  await page.waitForSelector('.modal .qr-box img');
  all = await store(page);
  let custom = docsIn(all, 'officeInvoices').find(i => i.custom);
  assert.ok(custom && C.isCustomInvoiceId(custom._id), 'stored as custom_<tag>');
  assert.deepEqual([custom.parentName, custom.total, custom.qrMode, custom.period, custom.issueDate, custom.dueDate, custom.status, custom.familyId],
    ['Mdm Goh Siew Lan', 165.5, 'generic', '2026-11', '2026-11-03', '2026-11-10', 'draft', '']);
  assert.deepEqual(custom.emails, ['goh@example.com']);
  assert.equal(custom.whatsapp, '6591110009');
  assert.deepEqual(custom.lines.map(l => [l.desc, l.amount]), [['Holiday Science camp', 150], ['Workbook', 25.5], ['Discount', -10]]);
  let customLink = docsIn(all, 'officeLinks').find(l => l.invoiceId === custom._id);
  assert.deepEqual([customLink.title, customLink.qrMode, customLink.outstanding, customLink.custom], ['December holiday programme', 'generic', 165.5, true]);
  assert.ok(!JSON.stringify(customLink).includes('goh@example.com'), 'no contacts on the parent link');
  await shot(page, '24-custom-invoice');
  // A monthly invoice for the same family-less parent never blocks the month.
  assert.equal(await page.evaluate(() => window.PolymathOffice.S.invoices.filter(i => i.custom).length), 1);

  // Emailed: the generic QR pays the centre with the reference, and no amount.
  await page.click('.modal [data-act="emailInvoice"]');
  await page.waitForSelector('text=/Emailed to goh@example.com/');
  all = await store(page);
  let customMail = docsIn(all, 'mail').filter(m => m.polymathOffice.invoiceId === custom._id);
  assert.equal(customMail.length, 1);
  assert.match(customMail[0].message.subject, /^Polymath invoice — December holiday programme \(\$165\.50\)$/);
  assert.ok(customMail[0].message.html.includes('please type the amount') || customMail[0].message.html.includes('type the amount'), 'the email says to type the amount');
  const genericPayload = decodePng(customMail[0].message.attachments[0].content);
  assert.equal(genericPayload, C.buildPayNow(0, custom.reference, { editable: true }), 'the emailed generic QR scans');
  const readBack = C.readPayNow(genericPayload);
  assert.deepEqual([readBack.uen, readBack.editable, readBack.amount, readBack.reference, readBack.crcOk], ['T16LL2365E', true, 0, custom.reference, true]);

  // Every field can be changed afterwards.
  await page.click('.modal [data-act="editInvoice"]');
  await page.waitForSelector('text=Edit invoice');
  await page.fill('.modal [data-in="ed"][data-k="parentName"]', 'Mdm Goh S. L.');
  await page.fill('.modal [data-in="edLine"][data-i="1"][data-k="amount"]', '30');
  await page.fill('.modal [data-in="ed"][data-k="number"]', 'PLC-HOL-001');
  await page.fill('.modal [data-in="ed"][data-k="dueDate"]', '2026-11-20');
  await page.fill('.modal [data-in="ed"][data-k="note"]', 'Camp runs 1–5 December.');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForSelector('.modal >> text=Mdm Goh S. L.');
  all = await store(page);
  custom = docsIn(all, 'officeInvoices').find(i => i.custom);
  assert.deepEqual([custom.parentName, custom.total, custom.number, custom.dueDate, custom.note, custom.status], ['Mdm Goh S. L.', 170, 'PLC-HOL-001', '2026-11-20', 'Camp runs 1–5 December.', 'sent']);
  customLink = docsIn(all, 'officeLinks').find(l => l.invoiceId === custom._id);
  assert.deepEqual([customLink.parentName, customLink.total, customLink.number, customLink.note], ['Mdm Goh S. L.', 170, 'PLC-HOL-001', 'Camp runs 1–5 December.'], 'the parent\'s page follows the edit');

  // No QR: the email has no picture and no attachment.
  await page.check('.modal input[name="qr-' + custom._id + '"][value="none"]');
  await page.waitForFunction(id => (window.PolymathOffice.S.invoices.find(i => i.id === id) || {}).qrMode === 'none', custom._id);
  await page.waitForSelector('.modal .qr-box.none');
  await page.click('.modal [data-act="emailInvoice"]');
  // (The test clock stands still, so the second email reuses the first one's id.)
  await page.waitForFunction(id => [...window.__fakeStore.entries()].some(([k, v]) => k.startsWith('mail/') && v.polymathOffice.invoiceId === id && !v.message.attachments), custom._id);
  all = await store(page);
  customMail = docsIn(all, 'mail').filter(m => m.polymathOffice.invoiceId === custom._id);
  const noQr = customMail.find(m => !m.message.attachments);
  assert.ok(noQr && !noQr.message.html.includes('cid:'), 'no QR picture when the invoice says none');
  // …and back to the generic QR for the parent's page below.
  await page.check('.modal input[name="qr-' + custom._id + '"][value="generic"]');
  await page.waitForFunction(id => (window.PolymathOffice.S.invoices.find(i => i.id === id) || {}).qrMode === 'generic', custom._id);
  await page.waitForSelector('.modal .qr-box img');

  // Copied into a second custom invoice, which is then marked paid by hand.
  await page.click('.modal [data-act="duplicateInvoice"]');
  await page.waitForSelector('text=＋ Custom invoice');
  assert.equal(await page.inputValue('.modal [data-in="ed"][data-k="parentName"]'), 'Mdm Goh S. L.');
  await page.check('.modal input[name="ed-qr"][value="exact"]');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForFunction(() => window.PolymathOffice.S.invoices.filter(i => i.custom).length === 2);
  const second = await page.evaluate(() => window.PolymathOffice.S.modal.id);
  assert.notEqual(second, custom._id);
  await page.waitForSelector('.modal [data-act="markPaidDirect"]');
  await page.click('.modal [data-act="markPaidDirect"]');
  await page.waitForFunction(id => (window.PolymathOffice.S.invoices.find(i => i.id === id) || {}).status === 'paid', second);
  all = await store(page);
  const secondDoc = docsIn(all, 'officeInvoices').find(i => i._id === second);
  assert.deepEqual([secondDoc.total, secondDoc.paid, secondDoc.qrMode], [170, 170, 'exact']);
  await page.click('.modal [data-act="undoPaidDirect"]');
  await page.waitForFunction(id => (window.PolymathOffice.S.invoices.find(i => i.id === id) || {}).paid === 0, second);
  await page.click('.modal [data-act="deleteCustomInvoice"]');
  await page.waitForFunction(() => window.PolymathOffice.S.invoices.filter(i => i.custom).length === 1);
  await page.waitForSelector('.inv >> text=Custom');
  await shot(page, '25-invoices-with-custom');

  // The centre's generic QR, from the Invoices tab.
  await page.click('[data-act="openGenericQr"]');
  await page.waitForSelector('text=Generic PayNow QR');
  await page.waitForSelector('.modal .qr-box img');
  await page.keyboard.press('Escape');
  await page.click('#tabs [data-view="settings"]');

  // ── Family records: the Lim family, two children, one email ──
  await page.click('#tabs [data-view="families"]');
  await page.click('text=Lim Wei Ming');
  await page.waitForSelector('.modal .student-card');
  const limCard = n => page.locator('.modal .student-card').nth(n);
  await limCard(0).locator('input[data-k="school"]').fill('Nanyang Primary');
  assert.equal(await page.locator('.modal select[data-ch="stuType"]').count(), 0, 'no type of lesson per child (v1.9.0)');
  await page.click('.modal [data-act="togglePicker"][data-s="0"]');
  await page.waitForSelector('.modal .ms-pop');
  await page.check('.modal .ms-opt input[value="SAT-1"]');                 // Science as well as Math
  await page.waitForSelector('.modal .ms-opt.on input[value="SAT-1"]');
  await page.click('.modal .ms-foot [data-act="togglePicker"]');
  // Each class: physical, online or Master class — Science taken as a Master class.
  const sciMode = limCard(0).locator('.class-row', { hasText: 'Sat 9:00am' }).locator('select[data-k="mode"]');
  assert.deepEqual(await sciMode.locator('option').evaluateAll(os => os.map(o => o.value + (o.disabled ? '-' : ''))), ['Physical', 'Online', 'Master'], 'three options on a slot that runs both');
  await sciMode.selectOption('Master');
  await page.waitForSelector('.modal .class-row:has-text("Sat 9:00am") input[placeholder="Schedule $320.00"]');
  await limCard(0).locator('input[data-k="notes"]').fill('Weak in fractions');
  await limCard(1).locator('input[data-k="school"]').fill('Rosyth School');
  await page.click('.modal [data-act="addShot"]');
  await page.waitForSelector('.modal .shot-row');
  await page.click('.modal .mo[data-p="2026-10"]');                         // October paid in cash, by hand
  await page.waitForSelector('.modal .mo.hand[data-p="2026-10"]');
  assert.match(await page.locator('.modal .rec-sum').innerText(), /Oct/);
  assert.match(await page.locator('.modal .rec-sum').innerText(), /3 Nov 2026/);
  assert.ok(!(await page.locator('.modal .mo[data-p="2026-08"]').count()), 'the payment record starts at September 2026');
  assert.equal(await page.locator('.modal .mo').first().getAttribute('data-p'), '2026-09');
  // Hardcopy (needs an address), a package (needs dates), withdrawal (needs the last month).
  await page.selectOption('.modal select[data-ch="famOpt"][data-k="hardcopy"]', 'yes');
  await page.waitForSelector('.modal textarea[data-k="address"]');
  await page.selectOption('.modal select[data-ch="famOpt"][data-k="paymentType"]', 'package');
  await page.waitForSelector('.modal input[data-k="packageStart"]');
  await page.click('.modal [data-act="saveFamily"]');
  await settle(page, 300);
  assert.ok(await page.locator('#modal.show').count(), 'not saved while the address and package dates are missing');
  const blocks = await page.locator('.modal .fix.block').allInnerTexts();
  assert.ok(blocks.some(t => /postal address/.test(t)) && blocks.some(t => /start date and the end date/.test(t)), blocks.join(' | '));
  await page.fill('.modal textarea[data-k="address"]', 'Blk 1 Clementi Ave 2, #05-01, Singapore 120001');
  await page.fill('.modal input[data-k="packageStart"]', '2026-12-01');
  await page.locator('.modal input[data-k="packageStart"]').dispatchEvent('change');
  await page.fill('.modal input[data-k="packageEnd"]', '2027-02-28');
  await page.locator('.modal input[data-k="packageEnd"]').dispatchEvent('change');
  assert.deepEqual(await page.locator('.modal #fam-status option').evaluateAll(os => os.map(o => o.value)), ['active', 'paused', 'withdrawn'], 'three statuses');
  await page.selectOption('.modal #fam-status', 'withdrawn');
  await page.waitForSelector('.modal input[data-k="lastMonth"]');
  await page.fill('.modal input[data-k="lastMonth"]', '2027-03');
  await page.locator('.modal input[data-k="lastMonth"]').dispatchEvent('change');
  await settle(page);
  assert.equal(await page.locator('.modal .fix.block').count(), 0, 'every yes has its detail');
  await shot(page, '04b-family-record');
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  let all2 = await store(page);
  const limSaved = docsIn(all2, 'officeFamilies').find(f => f.parentName === 'Lim Wei Ming');
  assert.deepEqual(limSaved.students.map(s => [s.school, 'lessonType' in s]), [['Nanyang Primary', false], ['Rosyth School', false]]);
  assert.deepEqual(limSaved.students[0].classes.map(c => c.slotId + ':' + c.mode), ['TUE-3:Physical', 'SAT-1:Master'], 'two slots: Math physical, Science as a Master class');
  assert.equal(limSaved.students[0].notes, 'Weak in fractions');
  assert.deepEqual(limSaved.paidMonths.map(x => x.period + '@' + x.date), ['2026-10@2026-11-03']);
  assert.deepEqual(limSaved.screenshots.map(x => x.date + ':' + x.period), ['2026-11-03:2026-11']);
  assert.deepEqual([limSaved.hardcopy, limSaved.address, limSaved.paymentType, limSaved.packageStart, limSaved.packageEnd, limSaved.withdrawn, limSaved.lastMonth],
    [true, 'Blk 1 Clementi Ave 2, #05-01, Singapore 120001', 'package', '2026-12-01', '2027-02-28', true, '2027-03']);
  assert.equal(limSaved.status, 'withdrawn', 'withdrawn, still billed up to March 2027');

  // One email, one family: a new family with Lim's email is refused, with a way to the right family.
  await page.click('[data-act="newFamily"]');
  await page.fill('.modal input[data-k="parentName"]', 'Lim Again');
  await page.fill('.modal input[data-k="email"]', 'LIM@example.com');
  await page.locator('.modal input[data-k="email"]').blur();
  await page.waitForSelector('.modal .fix.block');
  assert.match(await page.locator('.modal .fix.block').innerText(), /already the account email of Lim Wei Ming/);
  await page.fill('.modal .student-card input[data-k="name"]', 'Lim Third');
  await page.click('.modal [data-act="saveFamily"]');
  await settle(page, 300);
  assert.equal(docsIn(await store(page), 'officeFamilies').length, 6, 'a second family with the same email is not saved');
  await shot(page, '04c-same-email');
  await page.click('.modal [data-act="openOwner"]');
  await page.waitForSelector('.modal-head h2:has-text("Lim Wei Ming")');
  assert.equal(await page.locator('.modal .student-card').count(), 2, 'the right family is open');
  // A click outside the dialog, or Esc, does not close it (typed work is kept).
  await page.fill('.modal input[data-k="parentName"]', 'Lim Wei Ming (typed)');
  await page.mouse.click(8, 450);
  await page.keyboard.press('Escape');
  await settle(page);
  assert.ok(await page.locator('#modal.show').count(), 'the family stays open after a click outside and Esc');
  assert.equal(await page.inputValue('.modal input[data-k="parentName"]'), 'Lim Wei Ming (typed)', 'and nothing typed is lost');
  // A whole year paid in advance.
  await page.click('.modal [data-act="markYear"][data-y="2027"]');
  await page.waitForSelector('.modal .mo.hand[data-p="2027-03"]');
  assert.equal(await page.locator('.modal .mo[data-p^="2027-"]').count(), 12, '2027 is listed to December');
  // Lim's package covers Jan–Feb 2027 and the last month is Mar 2027: only March needed marking.
  assert.equal(await page.locator('.modal .mo.hand[data-p^="2027-"]').count(), 1);
  assert.ok(await page.locator('.modal .mo.package[data-p="2027-01"]').count() && await page.locator('.modal .mo.gone[data-p="2027-12"]').count());
  await shot(page, '04e-year-and-safe-close');
  await page.click('#modal-box .modal-head [data-act="closeModal"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });

  // The records table: one row per child, every field; 📸 logs a screenshot at once; CSV.
  await page.click('[data-act="famView"][data-k="table"]');
  await page.waitForSelector('table.rec');
  const recText = await page.locator('table.rec').innerText();
  for (const want of ['Email (account ID)', 'Primary school', 'Months paid', 'Last screenshot', 'Nanyang Primary', 'lim@example.com', 'Payment type', 'Hardcopy', 'Withdrawal', 'Package', 'March 2027'])
    assert.ok(recText.toLowerCase().includes(want.toLowerCase()), 'the table shows ' + want);
  assert.equal(await page.locator('table.rec tbody tr.click').count(), 7, 'seven children');
  const rowLevels = await page.locator('table.rec tbody tr.click').evaluateAll(trs => trs.map(t => t.dataset.level));
  const rk = l => l ? C.levelRank(l) : 99;
  assert.ok(rowLevels.every((l, i) => i === 0 || rk(rowLevels[i - 1]) <= rk(l)), 'the table runs by level by default: ' + rowLevels.join(','));
  assert.ok(await page.locator('table.rec tr.lvrow').count() >= 2, 'a heading row per level');
  await shot(page, '04d-family-table');
  const tanRow = page.locator('table.rec tbody tr', { hasText: 'Tan Jun Wei' });
  await tanRow.locator('[data-act="quickShot"]').click();
  await settle(page, 300);
  const tanSaved = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Tan Mei Ling');
  assert.equal((tanSaved.screenshots || []).length, 1, '📸 saves straight away');
  assert.equal(tanSaved.screenshots[0].date, '2026-11-03');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="exportRecords"]')]);
  const recCsvPath = join(OUT, 'families.csv');
  await dl.saveAs(recCsvPath);
  const csvText = readFileSync(recCsvPath, 'utf8');
  assert.ok(csvText.startsWith(C.FAMILY_RECORD_HEADERS.join(',')), 'the CSV has the record headings');
  assert.ok(csvText.includes('Nanyang Primary') && csvText.includes('(Online)') && csvText.includes('P6 Science (Master class)'));
  assert.ok(csvText.includes('Package,2026-12-01,2027-02-28') && csvText.includes('Singapore 120001') && csvText.includes('March 2027'), 'the CSV carries hardcopy, package and withdrawal');
  assert.equal(await page.locator('[data-act="famType"]').count(), 0, 'no Type of lesson chips');
  // Filter by how a class is taken.
  await page.click('[data-act="famPanel"]');
  await page.waitForSelector('#ff-mode');
  assert.deepEqual(await page.locator('#ff-mode option').evaluateAll(os => os.map(o => o.value)), ['', 'Physical', 'Online', 'Master']);
  await page.selectOption('#ff-mode', 'Online');
  await settle(page);
  assert.ok(await page.locator('table.rec tbody tr.click').count() >= 2);
  assert.ok(!(await page.locator('table.rec').innerText()).includes('Lim Kai'), 'only children with an online class');
  await page.selectOption('#ff-mode', 'Master');
  await settle(page);
  assert.ok((await page.locator('table.rec').innerText()).includes('Lim Kai'), 'Lim Kai takes Science as a Master class');
  await page.click('.ffbar [data-act="famFReset"]');
  await page.click('[data-act="famPanel"]');
  await page.click('[data-act="famView"][data-k="cards"]');
  await page.waitForSelector('.fam-grid');

  // ── Sorted by level (the default), with a heading per level, and filters that add up ──
  const activeFams = () => store(page).then(st => docsIn(st, 'officeFamilies').map(f => C.normalizeFamily(f)).filter(f => C.familyStateIn(f, '2026-11') === 'active'));
  const cardNames = () => page.locator('.fam-grid .fam .fam-name').allInnerTexts();
  // ── 📊 Key statistics on top: students and fees by subject and type of lesson ──
  await page.waitForSelector('#fam-stats .kpi-row');
  const liveStats = async () => { const st = await store(page); return { fams: docsIn(st, 'officeFamilies').map(f => Object.assign({ id: f._id }, f)), sch: st['schedule_config/main'] || SCHEDULE, inv: docsIn(st, 'officeInvoices') }; };
  const statsNow = await liveStats();
  const expect = C.familyStats(statsNow.fams, { schedule: statsNow.sch, invoices: statsNow.inv, period: '2026-11', today: '2026-11-03' });
  assert.equal(await page.locator('#fam-stats .k-students .kpi-value').innerText(), String(expect.students), 'the student count');
  for (const k of ['math', 'science', 'online', 'physical', 'master']) {
    const t = await page.locator('#fam-stats .kpi.cat[data-cat="' + k + '"]').innerText();
    assert.ok(t.includes(expect.categories[k].students + ' student'), k + ' count: ' + t);
    assert.ok(t.includes(C.money(expect.categories[k].fees)), k + ' fees: ' + t);
    assert.ok(t.includes(C.money(expect.categories[k].collected)), k + ' collected: ' + t);
  }
  assert.ok((await page.locator('#fam-stats .k-fees').innerText()).includes(C.money(expect.net)));
  assert.ok((await page.locator('#fam-stats .k-collected').innerText()).includes(C.money(expect.collected)));
  assert.ok(expect.students > 0 && expect.fees > 0, 'the sample has fees to count');
  assert.match(await page.locator('#fam-stats .kpi-note').innerText(), /Monthly fees.*Collected/s, 'the basis is written under the tiles');
  assert.match(await page.locator('#fam-stats .kpi-title').innerText(), /All active families/);
  await shot(page, '04h-families-statistics');
  // Another month; then folded away (remembered) and back.
  await page.selectOption('#stat-month', '2026-12');
  await settle(page);
  assert.ok((await page.locator('#fam-stats .k-collected .kpi-label').innerText()).toLowerCase().includes('dec'));
  await page.selectOption('#stat-month', '2026-11');
  await page.click('[data-act="toggleStats"]');
  await page.waitForSelector('#fam-stats.folded');
  assert.match(await page.locator('#fam-stats .kpi-mini').innerText(), new RegExp(expect.students + ' students'));
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-office-stats')), 'closed');
  await page.click('[data-act="toggleStats"]');
  await page.waitForSelector('#fam-stats .kpi-row');
  assert.equal(await page.inputValue('#fam-sort'), 'level');
  assert.deepEqual(await cardNames(), C.sortFamilies(await activeFams(), 'level').map(f => f.parentName || 'Unnamed parent'), 'cards run by the youngest child\'s level');
  assert.ok(await page.locator('.lvgroup .lvhead').count() >= 2, 'a heading per level');
  assert.match(await page.locator('.lvhead').first().innerText(), /(Primary|Secondary) \d · \d+ famil/);
  assert.match(await page.locator('#fam-count').innerText(), /sorted by Level/);
  // Another sort is remembered on this computer.
  await page.selectOption('#fam-sort', 'parent');
  await settle(page);
  assert.equal(await page.locator('.lvgroup').count(), 0, 'no level headings when sorted by name');
  assert.deepEqual(await cardNames(), C.sortFamilies(await activeFams(), 'parent').map(f => f.parentName || 'Unnamed parent'));
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-office-famsort')), 'parent');
  await page.selectOption('#fam-sort', 'level-desc');
  await settle(page);
  assert.deepEqual(await cardNames(), C.sortFamilies(await activeFams(), 'level-desc').map(f => f.parentName || 'Unnamed parent'));
  await page.selectOption('#fam-sort', 'level');
  await settle(page);
  // The filter panel: a level filter shows a family when one of its children is at that level.
  await page.click('[data-act="famPanel"]');
  await page.waitForSelector('#fam-filter-panel');
  for (const k of ['level', 'subject', 'mode', 'day', 'slot', 'school', 'payment', 'hardcopy', 'withdrawn', 'paid', 'month'])
    assert.equal(await page.locator('#ff-' + k).count(), 1, 'a filter for ' + k);
  assert.ok(await page.locator('#ff-month').isDisabled(), 'the month waits for Paid / Not paid');
  await page.selectOption('#ff-level', 'P6');
  await settle(page);
  const p6 = (await activeFams()).filter(f => C.familyMatchesFilters(f, { level: 'P6' }, {}));
  assert.ok(p6.length >= 1);
  assert.deepEqual((await cardNames()).slice().sort(), p6.map(f => f.parentName || 'Unnamed parent').sort(), 'only families with a P6 child');
  assert.ok((await page.locator('.fam-grid .fam').evaluateAll(cs => cs.map(c => c.dataset.levels))).every(l => l.split(' ').includes('P6')));
  assert.equal(await page.locator('[data-act="famFClear"][data-k="level"]').count(), 1, 'the filter shows as a tag');
  assert.deepEqual(await page.locator('.lvgroup').evaluateAll(gs => gs.map(g => g.dataset.level)), ['P6'], 'every family sits under P6, even one with a younger child too');
  assert.match(await page.locator('.fftoggle').innerText(), /Filters\s*1/);
  assert.match(await page.locator('#fam-count').innerText(), new RegExp('^' + p6.length + ' of '));
  // The statistics follow the filters: only the P6 children count.
  assert.match(await page.locator('#fam-stats .kpi-title').innerText(), /filters on/);
  const p6kids = p6.reduce((n, f) => n + f.students.filter(s => s.status === 'active' && C.normalizeLevel(s.level) === 'P6').length, 0);
  assert.equal(await page.locator('#fam-stats .k-students .kpi-value').innerText(), String(p6kids), 'the statistics count the P6 children only');
  // Brothers and sisters at other levels are dimmed on the card; the table lists P6 children only.
  const dimmed = p6.some(f => f.students.some(s => s.status !== 'left' && C.normalizeLevel(s.level) !== 'P6'));
  if (dimmed) assert.ok(await page.locator('.fam-kid.dim').count() >= 1, 'other children dimmed');
  await shot(page, '04f-families-filter-p6');
  await page.click('[data-act="famView"][data-k="table"]');
  await page.waitForSelector('table.rec');
  assert.deepEqual([...new Set(await page.locator('table.rec tbody tr.click').evaluateAll(trs => trs.map(t => t.dataset.level)))], ['P6'], 'only the P6 children');
  // A second filter narrows further: P6 and a hardcopy.
  await page.selectOption('#ff-hardcopy', 'yes');
  await settle(page);
  const p6hc = p6.filter(f => f.hardcopy);
  assert.equal(await page.locator('table.rec tbody tr.click').count() > 0, p6hc.length > 0);
  // Paid / not paid for a month.
  await page.selectOption('#ff-hardcopy', '');
  await page.selectOption('#ff-paid', 'unpaid');
  await settle(page);
  assert.ok(!(await page.locator('#ff-month').isDisabled()), 'now a month can be chosen');
  await page.selectOption('#ff-month', '2027-03');
  await settle(page);
  assert.ok(await page.locator('[data-act="famFClear"][data-k="paid"]').innerText().then(t => t.includes('March 2027')));
  await page.click('[data-act="famView"][data-k="cards"]');
  await page.waitForSelector('#fam-count');
  await shot(page, '04g-families-filters-combined');
  // One tag removed, then everything cleared.
  await page.click('[data-act="famFClear"][data-k="paid"]');
  await settle(page);
  assert.equal(await page.locator('[data-act="famFClear"][data-k="paid"]').count(), 0);
  assert.equal(await page.inputValue('#ff-month'), '', 'the month goes with it');
  await page.click('.ffbar [data-act="famFReset"]');
  await settle(page);
  assert.deepEqual(await cardNames(), C.sortFamilies(await activeFams(), 'level').map(f => f.parentName || 'Unnamed parent'), 'everyone is back');
  await page.click('[data-act="famPanel"]');
  await page.waitForSelector('#fam-filter-panel', { state: 'detached' });
  await page.click('#tabs [data-view="settings"]');

  // ── v1.10.0: − / + zoom (remembered), Fit, and each statistics tile opens its students ──
  await page.click('#tabs [data-view="families"]');
  await page.waitForSelector('#fam-stats .kpi-row');
  await page.click('[data-act="famView"][data-k="table"]');
  await page.waitForSelector('table.rec');
  assert.equal(await page.locator('#fam-zoom').innerText(), '100%');
  await page.click('.zoom [data-act="famZoom"][data-d="-1"]');
  await page.waitForFunction(() => document.getElementById('fam-zoom').innerText === '90%');
  await page.click('.zoom [data-act="famZoom"][data-d="-1"]');
  await page.waitForFunction(() => document.getElementById('fam-zoom').innerText === '80%');
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-office-famzoom')), '0.8', 'the zoom is remembered on this computer');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('fam-body')).zoom), '0.8');
  await page.click('.zoom [data-act="famZoom"][data-d="1"]');
  await page.waitForFunction(() => document.getElementById('fam-zoom').innerText === '90%');
  await page.click('[data-act="famZoomReset"]');
  await page.waitForFunction(() => document.getElementById('fam-zoom').innerText === '100%');
  // Fit: the whole table fits the width at a smaller zoom, no sideways scroll.
  await page.click('[data-act="famZoomFit"]');
  await settle(page, 300);
  const fitZoom = await page.evaluate(() => Number(localStorage.getItem('polymath-office-famzoom')));
  assert.ok(fitZoom >= 0.5 && fitZoom <= 1, 'Fit picks a zoom: ' + fitZoom);
  const fitsNow = await page.evaluate(() => { const b = document.getElementById('fam-body'); const t = b.querySelector('table.rec'); return t.getBoundingClientRect().width <= b.parentElement.getBoundingClientRect().width + 2 || Number(localStorage.getItem('polymath-office-famzoom')) === 0.5; });
  assert.ok(fitsNow, 'after Fit the table fits the page width');
  await shot(page, '04j-families-zoom-fit');
  // Long notes and addresses stay two lines.
  assert.equal(await page.evaluate(() => { const n = document.querySelector('table.rec .addr'); return n ? getComputedStyle(n).webkitLineClamp : '2'; }), '2');
  await page.click('[data-act="famZoomReset"]');
  await page.waitForFunction(() => document.getElementById('fam-zoom').innerText === '100%');
  await page.click('[data-act="famView"][data-k="cards"]');
  await page.waitForSelector('.fam-grid');
  // The Master class tile lists exactly the Master class children, the same count and fees as the tile.
  const catNow = await liveStats();
  const masterRows = C.categoryStudents(catNow.fams, 'master', { schedule: catNow.sch, period: '2026-11', today: '2026-11-03' });
  assert.ok(masterRows.length >= 1 && masterRows.some(r => r.name === 'Lim Kai'), 'the sample has Master class children');
  await page.click('#fam-stats .kpi.cat[data-cat="master"]');
  await page.waitForSelector('.modal table.cat-list');
  assert.match(await page.locator('#modal .modal-head h2').innerText(), /Master class/);
  assert.equal(await page.locator('.modal table.cat-list tbody tr.click').count(), masterRows.length, 'one row per Master class child');
  const catText = await page.locator('.modal table.cat-list').innerText();
  assert.ok(catText.includes('Lim Kai') && catText.includes(C.money(masterRows.find(r => r.name === 'Lim Kai').fees)), 'Lim Kai and the Master class fee');
  await shot(page, '04k-category-master');
  // CSV of the list.
  const [catDl] = await Promise.all([page.waitForEvent('download'), page.click('.modal [data-act="catCsv"]')]);
  const catCsvPath = join(OUT, 'master.csv');
  await catDl.saveAs(catCsvPath);
  assert.ok(readFileSync(catCsvPath, 'utf8').startsWith('Student,Level,Primary school,Classes'), 'the category CSV');
  // A row opens that family; closing it returns to the Families page.
  await page.locator('.modal table.cat-list tbody tr.click', { hasText: 'Lim Kai' }).click();
  await page.waitForSelector('.modal .student-card');
  await page.click('#modal .modal-head [data-act="closeModal"]');
  await page.waitForFunction(() => !document.getElementById('modal').classList.contains('show'));
  await settle(page, 300);
  // Show these families: the Families filter is set to Master class.
  await page.click('#fam-stats .kpi.cat[data-cat="master"]');
  await page.waitForSelector('.modal table.cat-list');
  await page.click('.modal [data-act="catShow"]');
  await page.waitForSelector('#ff-mode');
  assert.equal(await page.inputValue('#ff-mode'), 'Master', 'Show these families sets the filter');
  await page.click('.ffbar [data-act="famFReset"]');
  await page.click('[data-act="famPanel"]');
  await page.waitForSelector('#fam-filter-panel', { state: 'detached' });
  // The Students tile lists everyone.
  await page.click('#fam-stats .kpi.open-cat[data-k="all"]');
  await page.waitForSelector('.modal table.cat-list');
  assert.equal(await page.locator('.modal table.cat-list tbody tr.click').count(), C.familyStats(catNow.fams, { schedule: catNow.sch, period: '2026-11', today: '2026-11-03' }).students);
  await page.click('#modal .modal-head [data-act="closeModal"]');
  await settle(page, 300);
  // Email their families: Announce opens with the Master class filter and only those families ticked. Nothing is sent.
  await page.click('#fam-stats .kpi.cat[data-cat="master"]');
  await page.waitForSelector('.modal table.cat-list');
  const mailsBefore = Object.keys(await store(page)).filter(k => k.startsWith('mail/')).length;
  await page.click('.modal [data-act="catEmail"]');
  await page.waitForSelector('.ann-compose');
  await page.waitForSelector('#af-mode');
  assert.equal(await page.inputValue('#af-mode'), 'Master', 'Announce carries the Master class filter');
  const masterFamIds = [...new Set(masterRows.map(r => r.familyId))];
  const ticked = await page.locator('.ann-row').evaluateAll(rs => rs.filter(r => r.querySelector('input') && r.querySelector('input').checked).map(r => r.dataset.fam));
  assert.deepEqual(ticked.slice().sort(), masterFamIds.slice().sort(), 'only the Master class families are ticked');
  await shot(page, '04l-category-email');
  assert.equal(Object.keys(await store(page)).filter(k => k.startsWith('mail/')).length, mailsBefore, 'nothing was sent');
  await page.click('[data-act="annTickAll"]');
  await page.click('[data-act="annFReset"]');
  await settle(page);
  await page.click('#tabs [data-view="settings"]');

  // ── v1.11.0: November–December 2026 billed as one, Settings, a filled-in custom invoice, October not yet paid ──
  await page.waitForSelector('#combined-card');
  assert.match(await page.locator('#combined-card').innerText(), /November – December 2026/, 'Settings lists the months billed together');
  await page.fill('#set-hardcopyFee', '12');
  await page.click('[data-act="saveSettings"]');
  await page.waitForFunction(() => window.PolymathOffice.S.settings.hardcopyFee === 12);
  await page.locator('#combined-card').scrollIntoViewIfNeeded();
  await shot(page, '17b-settings-combined-months');
  await page.click('#tabs [data-view="invoices"]');
  await page.waitForSelector('.monthnav');
  assert.equal(await page.locator('.monthnav b').innerText(), 'November – December 2026', 'the November invoices are for November and December');
  await page.click('.monthnav [data-act="period"][data-d="1"]');
  await page.waitForSelector('.joint-bar');
  assert.match(await page.locator('.joint-bar').innerText(), /December 2026 is paid with the November 2026 invoice/);
  assert.equal(await page.locator('[data-act="openPrepare"]').count(), 0, 'nothing to prepare for December');
  await shot(page, '15b-december-paid-with-november');
  await page.click('.joint-bar [data-act="period"]');
  await page.waitForFunction(() => window.PolymathOffice.S.period === '2026-11');
  // A custom invoice for Tan Mei Ling: the children's classes and fees are filled in.
  const tanFam = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Tan Mei Ling');
  await page.click('[data-act="newCustomInvoice"]');
  await page.waitForSelector('text=＋ Custom invoice');
  await page.selectOption('.modal select[data-ch="edFamily"]', tanFam._id);
  await page.waitForSelector('.modal .ed-line.pre');
  const preCount = await page.locator('.modal .ed-line.pre').count();
  assert.ok(preCount >= 2, 'one line per class: ' + preCount);
  const preDescs = await page.locator('.modal .ed-line.pre [data-k="desc"]').evaluateAll(xs => xs.map(x => x.value));
  assert.ok(preDescs.some(d => /P5 Math/.test(d)) && preDescs.some(d => /P5 Science/.test(d)), 'level and subject: ' + preDescs.join(' | '));
  assert.equal(await page.locator('#ed-total').innerText(), '$440.00', 'the total of the filled-in fees');
  assert.match(await page.locator('.modal .ed-preview').innerText(), /November – December 2026 tuition fees/);
  // Tan already has a November invoice: a warning, not a silent second charge.
  await page.waitForSelector('.modal .ed-double');
  // October 2026 is not paid: add it.
  await page.waitForSelector('.modal .arrears-box');
  assert.match(await page.locator('.modal .arrears-box').innerText(), /October 2026/);
  await page.click('.modal [data-act="edArrears"][data-p="2026-10"]');
  await page.waitForSelector('.modal .ed-line.arrears');
  assert.equal(await page.locator('#ed-total').innerText(), '$880.00', 'November–December and October together');
  await shot(page, '23b-custom-invoice-filled-in');
  // Take the children's fees off: only October is left (the warning goes too).
  await page.click('.modal [data-act="edUnfill"]');
  await page.waitForFunction(() => !document.querySelector('#modal .ed-line.pre'));
  assert.equal(await page.locator('.modal .ed-double').count(), 0);
  assert.equal(await page.locator('#ed-total').innerText(), '$440.00');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForFunction(() => window.PolymathOffice.S.modal && window.PolymathOffice.S.modal.type === 'invoice');
  const octInvId = await page.evaluate(() => window.PolymathOffice.S.modal.id);
  const octInv = docsIn(await store(page), 'officeInvoices').find(i => i._id === octInvId);
  assert.ok(octInv.lines.some(l => l.kind === 'arrears' && l.period === '2026-10' && l.amount === 440), 'October stored on the invoice');
  // The family's record: October now waits on this invoice.
  const octRec = C.familyPaymentRecord(Object.assign({ id: tanFam._id }, tanFam), docsIn(await store(page), 'officeInvoices').map(i => Object.assign({ id: i._id }, i)), [], { today: '2026-11-03', settings: {} });
  assert.equal(octRec.months.find(m => m.period === '2026-10').invoiceId, octInvId);
  assert.ok(octRec.paidPeriods.includes('2026-12'), 'December is paid with the paid November invoice');
  // Tidy up: the test invoice is deleted (never sent).
  await page.click('.modal [data-act="deleteCustomInvoice"]');
  await page.waitForFunction(id => !window.PolymathOffice.S.invoices.some(i => i.id === id), octInvId);
  await page.click('#tabs [data-view="settings"]');
  await page.fill('#set-hardcopyFee', '0');
  await page.click('[data-act="saveSettings"]');
  await page.waitForFunction(() => window.PolymathOffice.S.settings.hardcopyFee === 0);

  // ── v1.12.0: an Unpaid chip, Months unpaid instead of Last payment, sort by any column ──
  await page.click('#tabs [data-view="families"]');
  await page.click('[data-act="famView"][data-k="table"]');
  await page.waitForSelector('table.rec');
  const heads = (await page.locator('table.rec thead th').allInnerTexts()).map(h => h.toLowerCase());
  assert.ok(heads.some(h => h.startsWith('months unpaid')) && !heads.some(h => h.startsWith('last payment')), 'Months unpaid replaces Last payment: ' + heads.join(' | '));
  const liveRows = async () => { const st = await store(page); return C.familyRecordRows(docsIn(st, 'officeFamilies').map(f => Object.assign({ id: f._id }, f)), { schedule: st['schedule_config/main'] || SCHEDULE, invoices: docsIn(st, 'officeInvoices').map(i => Object.assign({ id: i._id }, i)), payments: docsIn(st, 'officePayments'), today: '2026-11-03', settings: {} }); };
  const owedFams = [...new Set((await liveRows()).filter(r => r.unpaidCount > 0).map(r => r.familyId))];
  assert.ok(owedFams.length >= 1, 'the sample has a family with an unpaid month');
  // The Unpaid chip, next to Withdrawn.
  const chipOrder = await page.locator('.chips [data-act="famFilter"]').evaluateAll(cs => cs.map(c => c.dataset.k));
  assert.equal(chipOrder[chipOrder.indexOf('withdrawn') + 1], 'owed', 'Unpaid sits next to Withdrawn');
  assert.match(await page.locator('[data-act="famFilter"][data-k="owed"]').innerText(), new RegExp('Unpaid\\s*' + owedFams.length));
  await page.click('[data-act="famFilter"][data-k="owed"]');
  await page.waitForSelector('[data-act="famFilter"][data-k="owed"].on');
  const shownFams = await page.locator('table.rec tbody tr.click').evaluateAll(trs => [...new Set(trs.map(t => t.dataset.id))]);
  assert.deepEqual(shownFams.slice().sort(), owedFams.slice().sort(), 'only families with an unpaid month');
  assert.ok((await page.locator('table.rec td.unpaid-cell .unpaid-list').allInnerTexts()).every(t => /\d{4}/.test(t)), 'each lists its months');
  // Sort by Months unpaid, most first; again for fewest; a third click goes back to the level headings.
  await page.click('[data-act="famFilter"][data-k="all"]');
  await page.waitForSelector('table.rec');
  await page.click('table.rec th[data-k="unpaid"]');
  await page.waitForSelector('table.rec th[data-k="unpaid"].on');
  assert.equal(await page.locator('table.rec tr.lvrow').count(), 0, 'a column sort replaces the level headings');
  assert.match(await page.locator('.rec-sortnote').innerText(), /Sorted by Months unpaid/);
  const unpaidCounts = async () => (await page.locator('table.rec tbody tr.click td.unpaid-cell').allInnerTexts()).map(t => /(\d+) month/.test(t) ? Number(RegExp.$1) : 0);
  let uc = (await unpaidCounts()).filter((n, i, a) => true);
  const nonzero = uc.filter(Boolean);
  assert.ok(nonzero.every((n, i) => i === 0 || nonzero[i - 1] <= n), 'smallest first: ' + uc.join(','));
  await page.click('table.rec th[data-k="unpaid"]');
  await page.waitForSelector('table.rec th[data-k="unpaid"][aria-sort="descending"]');
  uc = (await unpaidCounts()).filter(Boolean);
  assert.ok(uc.every((n, i) => i === 0 || uc[i - 1] >= n), 'largest first: ' + uc.join(','));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('polymath-office-recsort')).dir), 'desc', 'remembered');
  await shot(page, '04m-families-sort-unpaid');
  // Another column: student A→Z.
  await page.click('table.rec th[data-k="student"]');
  await page.waitForSelector('table.rec th[data-k="student"][aria-sort="ascending"]');
  const studs = (await page.locator('table.rec tbody tr.click td:nth-child(3) b').allInnerTexts()).filter(t => t !== '—');
  assert.deepEqual(studs, studs.slice().sort((a, b) => C.normText(a).localeCompare(C.normText(b))), 'students A→Z');
  // Back to the level order.
  await page.click('[data-act="recSortReset"]');
  await page.waitForSelector('table.rec tr.lvrow');
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-office-recsort')), null);
  await page.click('[data-act="famView"][data-k="cards"]');
  await page.waitForSelector('.fam-grid');

  // ── 📣 Announcements: write, choose with the filters, test to myself, confirm, send, log ──
  await page.click('#tabs [data-view="families"]');
  await page.click('[data-act="famPanel"]');
  await page.waitForSelector('#ff-mode');
  await page.selectOption('#ff-mode', 'Online');
  await settle(page);
  await page.click('[data-act="famAnnounce"]');
  await page.waitForSelector('.ann-compose');
  assert.equal(await page.inputValue('#af-mode'), 'Online', 'Email these families carries the filters over');
  await page.click('[data-act="annFReset"]');
  await page.click('#tabs [data-view="families"]');
  await page.click('.ffbar [data-act="famFReset"]');
  await page.click('[data-act="famPanel"]');
  await page.click('#tabs [data-view="announce"]');
  await page.waitForSelector('.ann-compose');
  assert.ok(await page.locator('#ann-send-btn').isDisabled(), 'nothing to send before a subject and a message');
  assert.ok((await page.locator('#ann-problems').innerText()).includes('Write a subject'));
  await page.fill('#ann-subject', 'Deepavali holiday for {children}');
  await page.fill('#ann-body', 'There are **no lessons** on Monday 9 November.\n\nMake-up classes: https://polymathlc.com.sg/schedule\n\nThank you, {parent}!');
  await settle(page);
  const annFams = () => store(page).then(st => docsIn(st, 'officeFamilies').map(f => Object.assign({ id: f._id }, f)));
  const allAud = C.announceAudience(await annFams(), {}, { schedule: SCHEDULE, today: '2026-11-03' });
  assert.ok(allAud.families >= 3, 'the sample has families with email');
  assert.equal(await page.locator('.ann-row').count(), allAud.rows.length, 'one row per active family');
  assert.match(await page.locator('#ann-send-btn').innerText(), new RegExp('Send to ' + allAud.families + ' famil'));
  const firstRow = allAud.sending[0];
  assert.ok((await page.locator('#ann-prev-subject').innerText()).startsWith('Deepavali holiday for '), 'the subject is filled in');
  const prevText = await page.locator('#ann-preview .ann-mail').innerText();
  assert.ok(prevText.includes('Dear ' + firstRow.parentName + ',') && prevText.includes('Thank you, ' + firstRow.parentName + '!'), 'the preview is personalised');
  assert.equal(await page.locator('#ann-preview .ann-mail b', { hasText: 'no lessons' }).count(), 1, '**bold**');
  assert.equal(await page.locator('#ann-preview .ann-mail a[href="https://polymathlc.com.sg/schedule"]').count(), 1, 'the link');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('polymath-office-announce')).subject), 'Deepavali holiday for {children}', 'the draft is kept');
  // The filters choose who gets it; a family can be unticked.
  await page.click('[data-act="annPanel"]');
  await page.selectOption('#af-level', 'P6');
  await settle(page);
  const p6Aud = C.announceAudience(await annFams(), { filters: { level: 'P6' } }, { schedule: SCHEDULE, today: '2026-11-03' });
  assert.equal(await page.locator('.ann-row').count(), p6Aud.rows.length, 'P6 families only');
  assert.ok(p6Aud.families >= 2);
  const dropped = p6Aud.sending[p6Aud.sending.length - 1];
  await page.locator('.ann-row[data-fam="' + dropped.familyId + '"] input').uncheck();
  await settle(page);
  assert.match(await page.locator('#ann-sum').innerText(), new RegExp('^' + (p6Aud.families - 1) + ' famil'));
  assert.match(await page.locator('#ann-sum').innerText(), /1 unticked/);
  await shot(page, '27-announce-compose');
  // A test goes to the signed-in admin only.
  await page.click('[data-act="annTest"]');
  await settle(page, 300);
  const tests = docsIn(await store(page), 'mail').filter(m => m._id.startsWith('polymath-office-announce-test-'));
  assert.equal(tests.length, 1);
  assert.deepEqual(tests[0].to, ['chungzhikai@gmail.com'], 'the test goes to me only');
  assert.ok(tests[0].message.subject.startsWith('[TEST] Deepavali holiday for '));
  assert.ok(!tests[0].bcc);
  // Send: a confirm step that needs a tick.
  await page.click('#ann-send-btn');
  await page.waitForSelector('.modal .ann-confirm');
  assert.ok(await page.locator('.modal [data-act="annGo"]').isDisabled(), 'Send waits for the tick');
  await page.mouse.click(5, 5);
  await settle(page);
  assert.ok(await page.locator('.modal .ann-confirm').count(), 'a click outside does not close it');
  await shot(page, '27b-announce-confirm');
  await page.locator('.modal [data-ch="annSure"]').check();
  await page.click('.modal [data-act="annGo"]');
  await page.waitForSelector('.modal h2:has-text("queued")');
  const sentStore = await store(page);
  const annMail = docsIn(sentStore, 'mail').filter(m => m._id.startsWith('polymath-office-announce-') && !m._id.startsWith('polymath-office-announce-test-'));
  assert.equal(annMail.length, p6Aud.families - 1, 'one email per ticked family');
  const famsNow = await annFams();
  for (const m of annMail) {
    const fam = famsNow.find(f => f._id === m.polymathOffice.familyId);
    assert.ok(fam, 'each email belongs to a family');
    assert.deepEqual(m.to, C.familyEmails(C.normalizeFamily(fam)), 'only that family\'s own address(es)');
    assert.ok(!m.bcc && !m.cc, 'no copies to anyone else');
    assert.ok(m.message.html.includes('Dear ' + fam.parentName + ','));
    assert.equal(m.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  }
  assert.ok(!annMail.some(m => m.polymathOffice.familyId === dropped.familyId), 'the unticked family gets nothing');
  const logs = docsIn(sentStore, 'officeSettings').filter(d => d.kind === 'announcement');
  assert.equal(logs.length, 1, 'the send is logged');
  assert.equal(logs[0].done, true);
  assert.equal(logs[0].families, p6Aud.families - 1);
  assert.deepEqual(logs[0].recipients.map(r => r.mailId).sort(), annMail.map(m => m._id).sort());
  assert.equal(logs[0].audience, 'Active families · P6');
  assert.equal(logs[0].sentBy, 'chungzhikai@gmail.com');
  await page.click('#modal-box .modal-foot [data-act="closeModal"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  assert.equal(await page.inputValue('#ann-subject'), '', 'the box is cleared after sending');
  await page.waitForSelector('table.ann-log tbody tr');
  assert.ok((await page.locator('table.ann-log').innerText()).includes('Deepavali holiday for {children}'));
  await page.click('table.ann-log tbody tr');
  await page.waitForSelector('.modal .ann-log-body');
  assert.equal(await page.locator('.modal table tbody tr').count(), p6Aud.families - 1);
  await shot(page, '27c-announce-log');
  await page.click('.modal [data-act="annReuse"]');
  await settle(page);
  assert.equal(await page.inputValue('#ann-subject'), 'Deepavali holiday for {children}', 'an old one can be sent again as a new draft');
  await page.click('[data-act="annClear"]');
  await page.click('[data-act="annFReset"]');
  await page.click('[data-act="annTickAll"]');
  await page.click('#tabs [data-view="settings"]');

  // ── Status: Active / Paused (for some months) / Withdrawn ──
  await page.click('#tabs [data-view="families"]');
  await page.click('text=Wong Ah Hock');
  await page.waitForSelector('.modal #fam-status');
  await page.selectOption('.modal #fam-status', 'paused');
  await page.waitForSelector('.modal #fam-pause-from');
  assert.equal(await page.inputValue('.modal #fam-pause-from'), '2026-11', 'paused from this month unless changed');
  await page.fill('.modal #fam-pause-until', '2026-10');
  await page.locator('.modal #fam-pause-until').dispatchEvent('change');
  await settle(page);
  assert.ok((await page.locator('.modal .fix.block').allInnerTexts()).some(t => /before the first/.test(t)), 'the end cannot be before the start');
  await page.fill('.modal #fam-pause-from', '2026-12');
  await page.locator('.modal #fam-pause-from').dispatchEvent('change');
  await page.fill('.modal #fam-pause-until', '2027-01');
  await page.locator('.modal #fam-pause-until').dispatchEvent('change');
  await settle(page);
  assert.equal(await page.locator('.modal .fix.block').count(), 0);
  assert.equal(await page.locator('.modal .mo.paused').count(), 2, 'December and January show as paused in the payment record');
  await shot(page, '04i-family-paused');
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  let wongRec = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Wong Ah Hock');
  assert.deepEqual([wongRec.status, wongRec.pauseFrom, wongRec.pauseUntil, wongRec.withdrawn], ['paused', '2026-12', '2027-01', false]);
  assert.ok(C.familyIsBillable(wongRec, '2026-11') && !C.familyIsBillable(wongRec, '2026-12') && !C.familyIsBillable(wongRec, '2027-01') && C.familyIsBillable(wongRec, '2027-02'), 'billed before and after the pause only');
  // The card re-draws when the saved record comes back from the database.
  await page.waitForSelector('.fam:has-text("Wong Ah Hock") .pill:has-text("Paused Dec 2026 – Jan 2027")', { timeout: 10000 });
  await page.click('[data-act="famFilter"][data-k="paused"]');
  await settle(page);
  assert.deepEqual(await page.locator('.fam-grid .fam .fam-name').allInnerTexts(), ['Wong Ah Hock'], 'the Paused chip');
  await page.click('[data-act="famFilter"][data-k="withdrawn"]');
  await settle(page);
  assert.deepEqual(await page.locator('.fam-grid .fam .fam-name').allInnerTexts(), ['Lim Wei Ming'], 'the Withdrawn chip');
  await page.click('[data-act="famFilter"][data-k="all"]');
  await settle(page);
  // Back to active: the pause months go.
  await page.click('text=Wong Ah Hock');
  await page.waitForSelector('.modal #fam-status');
  await page.selectOption('.modal #fam-status', 'active');
  await settle(page);
  assert.equal(await page.locator('.modal #fam-pause-from').count(), 0);
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  wongRec = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Wong Ah Hock');
  assert.deepEqual([wongRec.status, wongRec.pauseFrom, wongRec.pauseUntil], ['active', '', '']);
  await page.click('#tabs [data-view="settings"]');

  // ── v1.21.0: 📦 a package with 8% off → one package invoice → 📄 an A4 PDF with the logo ──
  await page.click('#tabs [data-view="families"]');
  await page.click('text=Chen Li');
  await page.waitForSelector('.modal select[data-k="paymentType"]');
  await page.selectOption('.modal select[data-k="paymentType"]', 'package');
  await page.waitForSelector('.modal #fam-package-perk');
  await page.fill('.modal input[data-k="packageStart"]', '2027-01-01');
  await page.locator('.modal input[data-k="packageStart"]').dispatchEvent('change');
  await page.fill('.modal input[data-k="packageEnd"]', '2027-06-30');
  await page.locator('.modal input[data-k="packageEnd"]').dispatchEvent('change');
  await settle(page);
  const perkOptions = await page.locator('.modal #fam-package-perk option').allInnerTexts();
  assert.ok(perkOptions.some(t => /Free printed PSLE papers/.test(t)) && perkOptions.some(t => /8% discount/.test(t)), 'both package offers: ' + perkOptions.join(' | '));
  await page.selectOption('.modal #fam-package-perk', 'discount');
  await settle(page);
  assert.match(await page.locator('.modal .help-cell .help').first().innerText(), /6 invoice months[\s\S]*8% off/);
  await shot(page, '04j-family-package-offer');
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  let chenRec = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Chen Li');
  assert.deepEqual([chenRec.paymentType, chenRec.packageStart, chenRec.packageEnd, chenRec.packagePerk], ['package', '2027-01-01', '2027-06-30', 'discount']);
  await page.waitForSelector('.fam:has-text("Chen Li") .pill:has-text("8% off")', { timeout: 10000 });
  await page.click('text=Chen Li');
  await page.waitForSelector('.modal [data-act="packageInvoice"]');
  await page.click('.modal [data-act="packageInvoice"]');
  await page.waitForSelector('.modal .ed-preview');
  // Chen Hao's Master Class, $320 a month × 6 = $1,920; 8% off = $153.60.
  assert.equal(await page.locator('#ed-total').innerText(), '$1,766.40', 'six months less 8%');
  const pkgPreview = await page.locator('.modal .ed-preview').innerText();
  assert.match(pkgPreview, /Package: January – June 2027 \(6 months\)/);
  assert.match(pkgPreview, /Package discount/);
  assert.match(pkgPreview, /6 months × \$320\.00/);
  await shot(page, '23c-package-invoice-editor');
  // Switch the offer to free PSLE papers in the editor: refill keeps the typed title.
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForFunction(() => window.PolymathOffice.S.modal && window.PolymathOffice.S.modal.type === 'invoice');
  const pkgInvId = await page.evaluate(() => window.PolymathOffice.S.modal.id);
  const pkgInv = docsIn(await store(page), 'officeInvoices').find(i => i._id === pkgInvId);
  assert.equal(pkgInv.total, 1766.4);
  assert.ok(pkgInv.custom && pkgInv.lines.some(l => l.kind === 'discount' && l.amount === -153.6));
  assert.ok(await page.locator('.modal .inv-paper .hd-logo').isVisible(), 'the logo is on the invoice');
  // 📄 The A4 PDF: a real PDF, one A4 page, named after the invoice.
  const [pdfDl] = await Promise.all([page.waitForEvent('download'), page.click('.modal [data-act="saveInvoicePdf"]')]);
  assert.equal(pdfDl.suggestedFilename(), 'Polymath-Invoice-' + pkgInv.number + '.pdf');
  const pdfBytes = readFileSync(await pdfDl.path());
  assert.equal(pdfBytes.slice(0, 5).toString(), '%PDF-');
  const pdfDoc = await PDFDocument.load(pdfBytes);
  assert.equal(pdfDoc.getPageCount(), 1);
  const { width: pw, height: ph } = pdfDoc.getPage(0).getSize();
  assert.ok(Math.abs(pw - 595.28) < 1 && Math.abs(ph - 841.89) < 1, 'A4: ' + pw + ' × ' + ph);
  assert.match(pdfDoc.getTitle() || '', new RegExp(pkgInv.number));
  // The page itself: the QR on it scans to the invoice's amount and reference.
  const pdfPage = await page.evaluate(async id => {
    const O = window.PolymathOffice;
    const inv = O.S.invoices.find(i => i.id === id);
    const [cv] = await O.PDF.invoicePages(O.invoicePdfPaper(inv), { qrCanvas: O.qrCanvas });
    const small = document.createElement('canvas'); small.width = 1191; small.height = 1684;
    small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height);
    return small.toDataURL('image/png').split(',')[1];
  }, pkgInvId);
  writeFileSync(join(OUT, '23d-package-invoice-pdf-page.png'), Buffer.from(pdfPage, 'base64'));
  assert.equal(decodePng(pdfPage), C.buildPayNow(1766.4, pkgInv.reference), 'the QR on the PDF scans');
  // Free printed PSLE papers instead: the FREE line, no discount.
  await page.click('.modal [data-act="editInvoice"]');
  await page.waitForSelector('.modal [data-act="edPackage"]');
  await page.evaluate(() => { const O = window.PolymathOffice; const f = O.S.families.find(x => x.parentName === 'Chen Li'); f.packagePerk = 'papers'; });
  await page.click('.modal [data-act="edPackage"]');
  await settle(page);
  assert.equal(await page.locator('#ed-total').innerText(), '$1,920.00');
  assert.match(await page.locator('.modal .ed-preview').innerText(), /Printed PSLE papers[\s\S]*FREE/);
  assert.match(await page.locator('.modal .ed-preview').innerText(), /comes with a free set of printed PSLE papers/, 'the note follows the offer');
  await shot(page, '23e-package-free-papers');
  await page.click('.modal [data-act="saveInvoiceEdit"]');
  await page.waitForFunction(() => window.PolymathOffice.S.modal && window.PolymathOffice.S.modal.type === 'invoice');
  await page.waitForFunction(id => window.PolymathOffice.S.invoices.find(i => i.id === id).total === 1920, pkgInvId);
  // Tidy up: the test invoice is deleted (never sent) and Chen goes back to monthly.
  await page.click('.modal [data-act="deleteCustomInvoice"]');
  await page.waitForFunction(id => !window.PolymathOffice.S.invoices.some(i => i.id === id), pkgInvId);
  await page.waitForSelector('#modal.show', { state: 'detached' }).catch(() => {});
  if (await page.locator('#modal.show').count()) { await page.click('#modal-box .modal-head [data-act="closeModal"]'); await page.waitForSelector('#modal.show', { state: 'detached' }); }
  await page.click('#tabs [data-view="families"]');
  await page.click('.fam-grid .fam-name:has-text("Chen Li")');
  await page.waitForSelector('.modal select[data-k="paymentType"]');
  await page.selectOption('.modal select[data-k="paymentType"]', 'monthly');
  await settle(page);
  await page.click('.modal [data-act="saveFamily"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  chenRec = docsIn(await store(page), 'officeFamilies').find(f => f.parentName === 'Chen Li');
  assert.equal(chenRec.paymentType, 'monthly');
  await page.click('#tabs [data-view="settings"]');

  // An office whose rules are NOT published refuses to save.
  lockStatus = 404;
  await page.click('[data-act="recheckLock"]');
  await page.waitForSelector('.banner.red');
  await page.click('#tabs [data-view="families"]');
  await page.click('[data-act="newFamily"]');
  await page.fill('.modal input[data-k="parentName"]', 'Should Not Save');
  await page.click('.modal [data-act="saveFamily"]');
  await settle(page, 300);
  assert.equal(docsIn(await store(page), 'officeFamilies').length, 6, 'nothing is written while parent data would be readable');
  await shot(page, '18-unlocked-refuses');
  await page.click('#modal-box .modal-head [data-act="closeModal"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  lockStatus = 403;

  /* ════════ The office on a phone ════════ */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-act="recheckLock"]');
  await page.click('#tabs [data-view="invoices"]');
  await settle(page);
  await shot(page, '19-phone-invoices');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll on a phone');
  await page.click('[data-act="newCustomInvoice"]');
  await page.waitForSelector('.modal .ed-line');
  assert.ok(await page.evaluate(() => { const b = document.getElementById('modal-box'); return b.scrollWidth <= b.clientWidth + 1; }), 'the invoice editor fits a phone');
  await shot(page, '19b-phone-custom-editor');
  await page.click('#modal-box .modal-head [data-act="closeModal"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  await page.click('#tabs [data-view="families"]');
  await page.click('text=Lim Wei Ming');
  await page.waitForSelector('.modal .student-card');
  await page.click('.modal [data-act="togglePicker"][data-s="0"]');
  await page.waitForSelector('.modal .ms-pop');
  assert.ok(await page.evaluate(() => { const b = document.getElementById('modal-box'); return b.scrollWidth <= b.clientWidth + 1; }), 'the family record fits a phone');
  await shot(page, '19c-phone-family');
  await page.click('#modal-box .modal-head [data-act="closeModal"]');
  await page.waitForSelector('#modal.show', { state: 'detached' });
  await page.click('[data-act="famView"][data-k="table"]');
  await settle(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the records table scrolls inside itself on a phone');
  await shot(page, '19d-phone-family-table');
  await page.click('[data-act="famView"][data-k="cards"]');
  await page.click('#tabs [data-view="home"]');
  await settle(page);
  await shot(page, '20-phone-home');

  /* ════════ The parent's page ════════ */
  linkDocs = Object.fromEntries(docsIn(await store(page), 'officeLinks').map(l => [l._id, l]));
  const wongToken = docsIn(await store(page), 'officeInvoices').find(i => i.parentName === 'Wong Ah Hock').linkToken;
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await routeOutside(phone);
  const pp = await phone.newPage();
  watch(pp, 'pay');
  await pp.clock.setFixedTime(NOW);
  await pp.goto(BASE + '/pay/?i=' + wongToken + '&save=1');
  await pp.waitForSelector('#qr img');
  const shown = await pp.locator('.amount').innerText();
  assert.equal(shown, C.money(wong.total - 100), 'the parent sees what is left to pay');
  assert.ok(await pp.locator('#save.pulse').isVisible(), 'the Save QR button is waiting for them');
  const qrPayload = await pp.evaluate(() => { const c = document.querySelector('#qr canvas'); return c.toDataURL('image/png').split(',')[1]; });
  assert.equal(decodePng(qrPayload), C.buildPayNow(wong.total - 100, wong.reference), 'the parent\'s QR scans');
  assert.ok(pp.url() && !(await pp.content()).includes('wong@example.com'));
  await shot(pp, '21-pay-phone');
  const tanToken = docsIn(await store(page), 'officeInvoices').find(i => i.parentName === 'Tan Mei Ling').linkToken;
  await pp.goto(BASE + '/pay/?i=' + tanToken);
  await pp.waitForSelector('text=Paid — thank you!');
  await shot(pp, '22-pay-paid');
  // 📄 The parent can download the invoice as an A4 PDF with the logo.
  const [payPdf] = await Promise.all([pp.waitForEvent('download'), pp.click('#pdf')]);
  assert.match(payPdf.suggestedFilename(), /^Polymath-Invoice-.+\.pdf$/);
  const payPdfDoc = await PDFDocument.load(readFileSync(await payPdf.path()));
  assert.equal(payPdfDoc.getPageCount(), 1);
  // A custom invoice with the generic QR: its title, and a QR with no amount.
  const customInv = docsIn(await store(page), 'officeInvoices').find(i => i.custom);
  await pp.goto(BASE + '/pay/?i=' + customInv.linkToken);
  await pp.waitForSelector('#qr img');
  assert.match(await pp.locator('.what').first().innerText(), /December holiday programme/i);
  assert.match(await pp.locator('.filled').innerText(), /Type the amount/);
  const customQr = await pp.evaluate(() => document.querySelector('#qr canvas').toDataURL('image/png').split(',')[1]);
  assert.equal(decodePng(customQr), C.buildPayNow(0, customInv.reference, { editable: true }), 'the parent\'s generic QR scans');
  await shot(pp, '26-pay-custom-generic');
  await pp.goto(BASE + '/pay/?i=NotARealTokenButLongEnough123');
  await pp.waitForSelector('text=Invoice not found');
  await pp.goto(BASE + '/pay/?i=short');
  await pp.waitForSelector('text=This link is not complete');

  const unexpected = outside.filter(u => !/fonts\.gstatic\.com/.test(u));
  assert.deepEqual(unexpected, [], 'no request left the machine');
  assert.deepEqual(errors, [], 'no errors on any page');
  console.log('✓ Polymath Office end to end: ' + shots.length + ' screenshots in ' + OUT);
} catch (e) {
  console.error(errors.join('\n'));
  for (const pg of browser.contexts().flatMap(c => c.pages())) { try { await pg.screenshot({ path: join(OUT, 'zz-failure-' + Math.random().toString(36).slice(2, 6) + '.png'), fullPage: true }); } catch (x) { /* closed */ } }
  throw e;
} finally {
  await browser.close();
  server.close();
}
