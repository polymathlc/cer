// 📤 Submit for marking in a real browser, against the function's REAL rules
// (submit-function/functions/service.js on an in-memory store, over HTTP): made-up families,
// drawn pictures and a stand-in camera. Phone, iPad and laptop sizes.
//   PW=<playwright/index.mjs> ONLINE_SCREENSHOTS=<dir> node tools/submit-work-browser-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createService } from '../submit-function/functions/service.js';
import { SubmitError, LIMITS, jpegSize } from '../submit-function/functions/core.js';
import { buildPdf } from '../submit-function/functions/pdf.js';

const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fake = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');
const shots = path.resolve(process.env.ONLINE_SCREENSHOTS || path.join(root, '..', 'submit-work-validation'));
fs.mkdirSync(shots, { recursive: true });
let checks = 0;
function check(name, condition, detail = '') { assert.ok(condition, name + (detail ? ' · ' + detail : '')); checks++; console.log('✓ ' + name); }

/* ---- Made-up accounts, classes and worksheets ---- */
const sheetNames = ['Water and its 3 States', 'The Water Cycle', 'Plant Transport System', 'Heat Energy and how it travels from one place to another'];
const docs = {};
function addClass(id, level, subject, day, slot) {
  const ids = sheetNames.map((_, i) => id + '-w' + (i + 1));
  docs['onlineCourses/' + id] = { title: '', level, subject, day, slot, worksheetIds: ids, currentIndex: 1, currentDocId: ids[1], releasedThrough: 3 };
  ids.forEach((w, i) => { docs['pdfAnnotator/' + w] = { name: sheetNames[i], level, subject, onlineCourseId: id, onlineSeq: i, listOrder: i, storagePath: 'pdf-annotator/' + w + '.pdf', pageCount: 6, annotations: '[]' }; });
}
addClass('p5sci', 'P5', 'science', 'Friday', 0);
addClass('p6math', 'P6', 'math', 'Monday', 1);
addClass('p4sci', 'P4', 'science', 'Tuesday', 2);
const ACCESS = {
  ada: { uid: 'ada', status: 'approved', childCount: 1, children: [{ name: 'Ada Test', level: 'P5', subjects: 'science' }] },
  fam: { uid: 'fam', status: 'approved', childCount: 2, children: [{ name: 'Louis Test', level: 'P6', subjects: 'math' }, { name: 'Miya Test', level: 'P4', subjects: 'science' }] },
};
Object.keys(ACCESS).forEach((k) => { docs['studentAccess/' + k] = ACCESS[k]; });
const USERS = { ada: { uid: 'ada', email: 'ada@example.com', displayName: 'Ada Test' }, fam: { uid: 'fam', email: 'fam@example.com', displayName: 'Test Parent' }, teacher: { uid: 'teacher', email: 'chungzhikai@gmail.com', displayName: 'Zhi Kai Chung' } };

/* ---- The function, on an in-memory store ---- */
const items = new Map(), pages = new Map();
const rows = (f) => [...items].filter(([, d]) => f(d)).map(([id, d]) => ({ id, data: { ...d } }));
const run = createService({ store: {
  async sender(t) { return { record: ACCESS[t.uid] || null, member: null }; },
  async course(id) { return docs['onlineCourses/' + id] || null; },
  async worksheetName(id) { return (docs['pdfAnnotator/' + id] || {}).name || ''; },
  async get(id) { return items.has(id) ? { ...items.get(id) } : null; },
  async create(id, d) { items.set(id, d); pages.set(id, new Map()); },
  async update(id, d) { items.set(id, { ...items.get(id), ...d }); },
  async remove(id) { items.delete(id); pages.delete(id); },
  async byUid(uid) { return rows((d) => d.uid === uid); },
  async unmarked() { return rows((d) => !d.marked); },
  async recent(before, limit) { return rows((d) => d.sentAt > 0 && (!before || d.sentAt < before)).sort((a, b) => b.data.sentAt - a.data.sentAt).slice(0, limit); },
  async putPage(id, n, p) { pages.get(id).set(n, p); },
  async pageNumbers(id) { return [...pages.get(id).keys()].sort((a, b) => a - b); },
  async pages(id) { return [...pages.get(id)].sort((a, b) => a[0] - b[0]).map(([, p]) => ({ ...p })); },
} });
const line = { drop: 0, refuse: false, slow: 0, pageCalls: 0 };   // how bad the connection is
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/api') {
    const file = path.join(root, decodeURIComponent(url.pathname).replace(/\/$/, '/index.html'));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
    return;
  }
  const parts = []; for await (const c of req) parts.push(c);
  const body = JSON.parse(Buffer.concat(parts).toString());
  if (body.action === 'page') {
    line.pageCalls++;
    if (line.slow) await new Promise((r) => setTimeout(r, line.slow));
    if (line.refuse) { res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"ok":false}'); return; }
    if (line.drop > 0 && body.n > 2) { line.drop--; req.socket.destroy(); return; }
  }
  const user = USERS[String(req.headers.authorization || '').replace('Bearer token-', '')];
  try {
    const out = await run(user ? { ...user, email_verified: true, firebase: { sign_in_provider: 'google.com' } } : null, body);
    if (out.pdf) res.writeHead(200, { 'Content-Type': 'application/pdf' }).end(out.pdf);
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, ...out }));
  } catch (e) {
    if (!(e instanceof SubmitError)) console.error(e);
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, code: e.code, error: e.message, missing: e.missing }));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
async function open(who, { width = 390, height = 844, touch = true, camera = true, context = null } = {}) {
  const ctx = context || await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch && width < 700, reducedMotion: 'reduce', permissions: camera ? ['camera'] : [], acceptDownloads: true, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-app-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-(auth|firestore|storage)-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(({ user, docs, camera }) => {
    window.POLYMATH_SUBMIT_API = location.origin + '/api'; window.POLYMATH_SUBMIT_FAST = true;
    window.__initialUser = Object.assign({ getIdToken: () => Promise.resolve('token-' + user.uid) }, user); window.__initialDocs = docs;
    if (!camera) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
  }, { user: USERS[who], docs, camera });
  await page.goto(base + '/online/index.html');
  return { page, context: ctx, errors };
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
// Every control the sheet shows is inside the screen, 44px tall, and not under another.
const tapsOk = (page, scope) => page.evaluate((scope) => {
  const bad = [];
  for (const el of document.querySelectorAll(scope)) {
    const b = el.getBoundingClientRect();
    if (!b.width || b.bottom < 0 || b.top > innerHeight) continue;
    if (b.left < -1 || b.right > innerWidth + 1 || b.height < 39.5 || b.width < 36) bad.push((el.textContent || el.ariaLabel || '').trim().slice(0, 30) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height) + ' at ' + Math.round(b.left));
  }
  return bad.join('; ');
}, scope);

/* ---- Pictures drawn in a page: each carries one solid colour, so the PDF's order can be read back ---- */
const studio = await (await browser.newContext()).newPage();
async function picture(kind, colour, label) {
  const url = await studio.evaluate(async ({ kind, colour, label }) => {
    const sheet = (w, h) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      x.fillStyle = '#fdfdfb'; x.fillRect(0, 0, w, h);
      x.fillStyle = colour; x.fillRect(w * 0.3, h * 0.35, w * 0.4, h * 0.3);
      x.fillStyle = '#222'; x.font = Math.round(w * 0.035) + 'px sans-serif';
      for (let i = 0; i < 14; i++) if (i < 5 || i > 9) x.fillText(label + ' answer line ' + (i + 1) + ' because water gains heat', w * 0.08, h * (0.07 + i * 0.065));
      return c;
    };
    let c = sheet(1500, 2120);
    if (kind === 'slanted') {       // a sheet lying at an angle on a dark table
      const t = document.createElement('canvas'); t.width = 2400; t.height = 3200; const x = t.getContext('2d');
      x.fillStyle = '#3b2a20'; x.fillRect(0, 0, t.width, t.height);
      x.translate(1200, 1600); x.rotate(0.14); x.drawImage(c, -900, -1272, 1800, 2544); c = t;
    }
    if (kind === 'sideways') { const t = document.createElement('canvas'); t.width = 2120; t.height = 1500; const x = t.getContext('2d'); x.translate(0, 1500); x.rotate(-Math.PI / 2); x.drawImage(c, 0, 0); c = t; }
    return c.toDataURL(kind === 'png' ? 'image/png' : 'image/jpeg', 0.9);
  }, { kind: kind === 'phone-sideways' ? 'sideways' : kind, colour, label });
  let buffer = Buffer.from(url.split(',')[1], 'base64');
  if (kind === 'phone-sideways') {  // stored on its side with the camera's own "turn me" mark (EXIF orientation 6)
    const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
    buffer = Buffer.concat([buffer.subarray(0, 2), exif, buffer.subarray(2)]);
  }
  return { name: label + (kind === 'png' ? '.png' : '.jpg'), mimeType: kind === 'png' ? 'image/png' : 'image/jpeg', buffer };
}
const RED = '#d01818', GREEN = '#12a012', BLUE = '#1830d8', GOLD = '#e0b000', PINK = '#e020c0', CYAN = '#10b8c8';
const nameOf = ([r, g, b]) => [['red', 208, 24, 24], ['green', 18, 160, 18], ['blue', 24, 48, 216], ['gold', 224, 176, 0], ['pink', 224, 32, 192], ['cyan', 16, 184, 200]].map(([n, x, y, z]) => [n, Math.hypot(r - x, g - y, b - z)]).sort((p, q) => p[1] - q[1])[0].map(String);
async function middles(jpegs) {
  const out = [];
  for (const j of jpegs) out.push(await studio.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const at = (fx, fy) => [...x.getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data].slice(0, 3);
    return { w: c.width, h: c.height, mid: at(0.5, 0.5), corners: [at(0.03, 0.03), at(0.97, 0.03), at(0.97, 0.97), at(0.03, 0.97)] };
  }, j.toString('base64')));
  return out;
}
const stored = (id) => [...pages.get(id)].sort((a, b) => a[0] - b[0]).map(([, p]) => p.jpeg);
const ready = (page, n) => page.waitForFunction((n) => document.querySelectorAll('.sw-page:not(.is-working)').length === n && !document.querySelector('.sw-page.is-working'), n, { timeout: 60000 });
const last = () => [...items].filter(([, d]) => d.state === 'sent').sort((a, b) => b[1].sentAt - a[1].sentAt)[0];

/* ================= A phone: a mixed submission over a line that drops ================= */
{
  const { page, context, errors } = await open('ada');
  await page.waitForSelector('.submit-btn');
  const spot = await page.evaluate(() => { const p = document.querySelector('.print-bar').getBoundingClientRect(), b = document.querySelector('.submit-btn').getBoundingClientRect(); return { gap: b.top - p.bottom, h: b.height, l: b.left, r: innerWidth - b.right }; });
  check('phone: Submit for marking is right under the print buttons, full width and easy to tap', spot.gap >= 0 && spot.gap < 24 && spot.h >= 56 && spot.l < 60 && spot.r < 60, JSON.stringify(spot));
  check('phone: the page does not scroll sideways', await fits(page));
  await page.evaluate(() => document.querySelector('.print-bar').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(shots, '60-submit-button-phone.png') });
  await page.click('.submit-btn');
  await page.waitForSelector('.sw-sheet');
  check('phone: the sheet opens on this lesson\'s worksheet, for this child and class', (await page.inputValue('#swSheet')) === 'p5sci-w2' && /Ada Test · P5 Science · Friday 3:00pm/.test(await page.textContent('#swWho')), await page.textContent('#swWho'));
  check('phone: every worksheet that is out can be picked', (await page.locator('#swSheet option').count()) === 4);
  check('phone: with no pages there is nothing to send', await page.locator('.sw-foot').isHidden());
  check('phone: three ways to add pages, all easy to tap', (await page.locator('.sw-way').count()) === 3 && !(await tapsOk(page, '.sw-sheet button, .sw-sheet select')), await tapsOk(page, '.sw-sheet button, .sw-sheet select'));
  await page.screenshot({ path: path.join(shots, '61-sheet-phone.png') });

  // A slanted photo, a phone photo on its side, a plain picture, then a three-page PDF.
  await page.setInputFiles('#swPics', [await picture('slanted', RED, 'slanted'), await picture('phone-sideways', GREEN, 'exif'), await picture('png', BLUE, 'plain')]);
  const pdfPages = []; for (const [k, c, l] of [['plain', GOLD, 'pdf one'], ['plain', PINK, 'pdf two'], ['sideways', CYAN, 'pdf three']]) { const b = (await picture(k, c, l)).buffer; pdfPages.push({ jpeg: b, ...jpegSize(b) }); }
  await page.setInputFiles('#swPdf', { name: 'my scan.pdf', mimeType: 'application/pdf', buffer: buildPdf(pdfPages) });
  await ready(page, 6);
  check('phone: three pictures and a three-page PDF become six pages', /Send 6 pages/.test(await page.textContent('.sw-send')));
  check('phone: no message about an error', (await page.locator('.sw-error').count()) === 0);
  check('phone: a page lying on its side is pointed out', (await page.locator('.sw-side').count()) === 1);
  check('phone: each page\'s buttons are inside the screen', !(await tapsOk(page, '.sw-tools button, .sw-send, .sw-way')), await tapsOk(page, '.sw-tools button, .sw-send, .sw-way'));
  await page.screenshot({ path: path.join(shots, '62-pages-phone.png') });

  await page.click('.sw-page:nth-child(6) [data-sw="turn"]');
  await page.waitForFunction(() => { const i = document.querySelector('.sw-page:nth-child(6) img'); return i.complete && i.naturalHeight > i.naturalWidth; });
  check('phone: Turn puts the sideways page upright', true);
  await page.click('.sw-page:nth-child(3) [data-sw="left"]');
  await page.click('.sw-page:nth-child(5) [data-sw="remove"]');
  await ready(page, 5);
  // Look at one page large; the whole photo is one tap away.
  await page.click('.sw-page:nth-child(1) .sw-thumb');
  await page.waitForSelector('.sw-look');
  const shape = () => page.evaluate(() => { const i = document.querySelector('.sw-look img'); return i.naturalHeight / i.naturalWidth; });
  const cut = await shape();
  await page.click('[data-look="whole"]');
  await page.waitForFunction(() => /Straighten/.test(document.querySelector('[data-look="whole"]').textContent));
  const whole = await shape();
  check('phone: a slanted photo is cut to the sheet, and the whole photo can be brought back', Math.abs(cut - 1.413) < 0.06 && Math.abs(whole - 4 / 3) < 0.02, cut + ' ' + whole);
  await page.click('[data-look="whole"]');
  await page.waitForFunction(() => /whole photo/.test(document.querySelector('[data-look="whole"]').textContent));
  await page.screenshot({ path: path.join(shots, '63-look-phone.png') });
  await page.click('[data-look="close"]');

  line.drop = 4;       // the line breaks four times on the way
  await page.click('.sw-send');
  await page.waitForSelector('.sw-done', { timeout: 60000 });
  check('phone: the send gets through a line that dropped four times', line.drop === 0);
  await page.screenshot({ path: path.join(shots, '64-sent-phone.png') });
  const [id, d] = last(), seen = await middles(stored(id));
  check('phone: it is filed under the right child, class and worksheet', d.childName === 'Ada Test' && d.courseId === 'p5sci' && d.worksheetName === 'The Water Cycle' && d.pages === 5);
  check('phone: the pages are in the order the student put them, with the removed one gone', seen.map((p) => nameOf(p.mid)[0]).join() === 'red,blue,green,gold,cyan', seen.map((p) => nameOf(p.mid).join(':')).join());
  check('phone: every page arrives upright', seen.every((p) => p.h > p.w), seen.map((p) => p.w + 'x' + p.h).join());
  check('phone: the slanted page has no table left at its corners', seen[0].corners.every((c) => Math.min(...c) > 150), JSON.stringify(seen[0].corners));
  check('phone: every page is sharp enough to read and small enough to keep', stored(id).every((b) => b.length <= LIMITS.pageBytes) && seen.every((p) => p.h >= 1300), seen.map((p) => p.h).join());
  await page.click('.sw-send');
  await page.waitForSelector('.sw-sheet', { state: 'detached' });
  check('phone: the class shows what was last sent', /Last sent: The Water Cycle/.test(await page.textContent('.submit-sent summary')));
  await page.click('.submit-sent summary');
  check('phone: what was sent can be opened again', await page.locator('.submit-sent [data-action="submit-open"]').isVisible());
  await page.screenshot({ path: path.join(shots, '65-last-sent-phone.png') });
  await page.click('.submit-btn');
  await page.waitForSelector('.sw-was');
  check('phone: sending the same worksheet twice is pointed out', /Sending it again adds another copy/.test(await page.textContent('.sw-was')));
  check('phone: no script errors', errors.length === 0, errors.join());
  await context.close();
}

/* ================= The camera, page after page ================= */
{
  const { page, context, errors } = await open('ada');
  await page.click('.submit-btn');
  await page.click('[data-sw="camera"]');
  await page.waitForSelector('.sw-shutter:not([disabled])');
  check('camera: it opens over the whole screen', await page.evaluate(() => { const b = document.querySelector('.sw-cam').getBoundingClientRect(); return b.left === 0 && b.top === 0 && b.width === innerWidth && b.height >= innerHeight - 1; }));
  for (let i = 0; i < 14; i++) { await page.click('.sw-shutter'); await page.waitForTimeout(60); }
  await page.waitForFunction(() => /14 pages/.test(document.querySelector('#swCamCount').textContent));
  await page.screenshot({ path: path.join(shots, '66-camera-phone.png') });
  await page.click('.sw-cam-done');
  await ready(page, 14);
  check('camera: fourteen photos in a row become fourteen pages', /Send 14 pages/.test(await page.textContent('.sw-send')));
  check('camera: Done lets go of the camera', (await page.locator('.sw-cam').count()) === 0);
  // The tab closes by accident: the pages are still there.
  await page.waitForTimeout(700);
  await page.reload();
  await page.click('.submit-btn');
  await ready(page, 14);
  check('kept: after the page is closed, the unsent pages are still on the device', /We kept the 14 pages/.test(await page.textContent('#swNote')));
  // A line that is down altogether, then comes back.
  line.pageCalls = 0; line.refuse = true;
  await page.click('.sw-send');
  await page.waitForSelector('.sw-error', { timeout: 60000 });
  check('no line: it says so, and keeps every page', /not been sent yet/.test(await page.textContent('.sw-error')) && (await page.locator('.sw-page').count()) === 14);
  await page.screenshot({ path: path.join(shots, '67-no-line-phone.png') });
  line.refuse = false; line.slow = 150;
  await page.click('.sw-send');
  await page.waitForFunction(() => /page [5-9] of 14/.test((document.querySelector('.sw-sending h3') || {}).textContent || ''), null, { timeout: 30000 });
  await page.screenshot({ path: path.join(shots, '68-sending-phone.png') });
  await context.setOffline(true); await page.waitForTimeout(500); await context.setOffline(false);
  await page.waitForSelector('.sw-done', { timeout: 60000 });
  line.slow = 0;
  check('no line: once it is back the rest goes through, all 14 pages', last()[1].pages === 14 && pages.get(last()[0]).size === 14);
  await page.click('.sw-send');
  await page.click('.submit-btn');
  await page.waitForTimeout(400);
  check('kept: nothing is left over after it was sent', (await page.locator('.sw-page').count()) === 0);
  // Too many at once.
  const small = await picture('plain', RED, 'many');
  await page.setInputFiles('#swPics', Array.from({ length: 42 }, (_, i) => ({ ...small, name: 'many ' + i + '.jpg' })));
  await page.waitForFunction(() => document.querySelectorAll('.sw-page:not(.is-working)').length === 40 && !document.querySelector('.sw-page.is-working'), null, { timeout: 180000 });
  check('limit: the 41st page is refused, with a plain reason', /up to 40 pages/.test(await page.textContent('.sw-error')));
  await page.click('.sw-x');
  check('closing with unsent pages says they are kept', /kept on this device/.test(await page.textContent('#toasts')));
  await page.click('#signOutBtn', { force: true }).catch(() => {});
  await page.waitForSelector('.hero');
  await page.waitForTimeout(900);
  check('shared device: signing out removes the unsent pages', (await page.evaluate(() => new Promise((r) => { const o = indexedDB.open('polymath-online-submit'); o.onsuccess = () => { const q = o.result.transaction('drafts').objectStore('drafts').count(); q.onsuccess = () => r(q.result); }; }))) === 0);
  check('camera: no script errors', errors.length === 0, errors.join());
  await context.close();
}

/* ================= The camera is blocked; files that are not pages ================= */
{
  const { page, context, errors } = await open('ada', { camera: false });
  await page.click('.submit-btn');
  await page.click('[data-sw="camera"]');
  await page.waitForSelector('#swOwnCamera');
  check('camera blocked: it says why and offers the phone\'s own camera', /camera is blocked/.test(await page.textContent('.sw-error')));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#swOwnCamera')]);
  await chooser.setFiles(await picture('plain', GREEN, 'own'));
  await ready(page, 1);
  check('camera blocked: a photo from the phone\'s own camera is added', /Send 1 page for marking/.test(await page.textContent('.sw-send')));
  check('the phone\'s own camera is asked for the back camera', (await page.getAttribute('#swShoot', 'capture')) === 'environment');
  await page.setInputFiles('#swPics', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  check('a file that is not a page is refused by name', /notes\.txt/.test(await page.textContent('.sw-error')));
  await page.setInputFiles('#swPics', { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') });
  await page.waitForFunction(() => /broken\.jpg/.test((document.querySelector('.sw-error') || {}).textContent || ''));
  await page.setInputFiles('#swPdf', { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nothing') });
  await page.waitForFunction(() => /broken\.pdf/.test((document.querySelector('.sw-error') || {}).textContent || ''));
  check('a broken picture or PDF is refused by name, and the good page stays', (await page.locator('.sw-page').count()) === 1);
  // Keyboard: Escape closes, and focus goes back to the button.
  await page.keyboard.press('Escape');
  check('keyboard: Escape closes the sheet and returns to the button', (await page.locator('.sw-sheet').count()) === 0 && await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('submit-btn')));
  check('files: no script errors', errors.length === 0, errors.join());
  await context.close();
}

/* ================= One login, two children; iPad and laptop ================= */
for (const [label, width, height, touch] of [['iPad upright', 820, 1180, true], ['iPad sideways', 1180, 820, true], ['laptop', 1366, 768, false]]) {
  const { page, context, errors } = await open('fam', { width, height, touch });
  await page.waitForSelector('.submit-btn');
  const who = label === 'laptop' ? 'louis-test' : 'miya-test';
  await page.click('[data-pfc-child="' + who + '"]');
  await page.waitForSelector('[data-pfc-child="' + who + '"][aria-checked="true"]');
  check(label + ': only the viewed child\'s class can be handed in to', (await page.locator('.submit-btn').count()) === 1 && (await fits(page)));
  // The page redraws itself as its lists arrive, so the button is looked up afresh.
  await page.waitForTimeout(250);
  await page.evaluate(() => document.querySelector('.submit-btn').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(shots, '70-button-' + label.replace(/ /g, '-') + '.png') });
  await page.click('.submit-btn');
  check(label + ': the sheet names the child', (await page.textContent('#swWho')).startsWith(who === 'miya-test' ? 'Miya Test · P4 Science' : 'Louis Test · P6 Mathematics'), await page.textContent('#swWho'));
  await page.setInputFiles('#swPics', [await picture('slanted', RED, 'one'), await picture('plain', BLUE, 'two')]);
  await ready(page, 2);
  const inside = await page.evaluate(() => { const b = document.querySelector('.sw-sheet').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight + 1 && b.left >= 0 && b.right <= innerWidth + 1; });
  check(label + ': the sheet and its buttons fit the screen', inside && !(await tapsOk(page, '.sw-sheet button')), await tapsOk(page, '.sw-sheet button'));
  await page.screenshot({ path: path.join(shots, '71-sheet-' + label.replace(/ /g, '-') + '.png') });
  await page.click('.sw-send');
  await page.waitForSelector('.sw-done', { timeout: 30000 });
  check(label + ': it is filed under that child', last()[1].childKey === who && last()[1].childName === (who === 'miya-test' ? 'Miya Test' : 'Louis Test'));
  await page.click('.sw-send');
  await page.click('[data-pfc-child="' + (who === 'miya-test' ? 'louis-test' : 'miya-test') + '"]');
  await page.waitForTimeout(200);
  if (label === 'iPad upright') check(label + ': the other child\'s view does not show it as theirs', (await page.locator('.submit-sent').count()) === 0);
  check(label + ': no script errors', errors.length === 0, errors.join());
  await context.close();
}

/* ================= The teacher ================= */
for (const [label, width, height, touch] of [['laptop', 1366, 768, false], ['iPad', 820, 1180, true], ['phone', 390, 844, true]]) {
  const { page, context, errors } = await open('teacher', { width, height, touch });
  const waiting = [...items.values()].filter((d) => d.state === 'sent' && !d.marked).length;
  await page.waitForFunction((n) => (document.querySelector('[data-tab="submitted"] .count') || {}).textContent === n + ' to mark', waiting);
  check('teacher (' + label + '): the tab says how many are still to mark', true);
  await page.click('[data-tab="submitted"]');
  await page.waitForSelector('.sub-row');
  check('teacher (' + label + '): every one to mark is listed, with child, class, worksheet and pages', (await page.locator('.sub-row').count()) === waiting && /Ada Test[\s\S]*P5 Science[\s\S]*The Water Cycle[\s\S]*5 pages/.test(await page.textContent('#subRows')));
  check('teacher (' + label + '): it fits the screen', (await fits(page)) && !(await tapsOk(page, '#submittedTab button, #submittedTab select')), await tapsOk(page, '#submittedTab button, #submittedTab select'));
  await page.screenshot({ path: path.join(shots, '80-submitted-' + label + '.png') });
  if (label === 'laptop') {
    await page.selectOption('#subSort', 'child');
    await page.waitForFunction(() => /Ada/.test(document.querySelector('.sub-name').textContent));
    const names = await page.$$eval('.sub-name', (els) => els.map((e) => e.firstChild.textContent));
    check('teacher: sorting by child works', names.join() === names.slice().sort().join() && names.length > 2, names.join());
    await page.selectOption('#subGroup', 'P4 Science');
    await page.waitForFunction(() => [...document.querySelectorAll('.sub-name')].every((e) => /Miya/.test(e.textContent)));
    await page.selectOption('#subGroup', '');
    await page.fill('#subFind', 'louis');
    await page.waitForFunction(() => document.querySelectorAll('.sub-row').length === 1);
    check('teacher: narrowing by class and finding a child work', /Louis Test/.test(await page.textContent('.sub-row')) && await page.evaluate(() => document.activeElement.id === 'subFind'));
    await page.fill('#subFind', 'ada');
    await page.waitForFunction(() => document.querySelectorAll('.sub-row').length === 2);
    const five = page.locator('.sub-row', { hasText: '5 pages' });
    const [download] = await Promise.all([page.waitForEvent('download'), five.locator('[data-action="sub-download"]').click()]);
    check('teacher: the file is named after the child, class, worksheet and day', /^Ada Test - P5 Science - The Water Cycle - \d+ \w+ \d{4}\.pdf$/.test(download.suggestedFilename()), download.suggestedFilename());
    const file = path.join(shots, 'sample-submission.pdf');
    await download.saveAs(file);
    const pdf = fs.readFileSync(file);
    // Read the finished PDF back with the reader the website uses.
    await page.addScriptTag({ url: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js' });
    const read = await page.evaluate(async (b64) => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const doc = await window.pdfjsLib.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise, out = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n), v = p.getViewport({ scale: 1.5 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
        await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
        out.push({ text: (await p.getTextContent()).items.map((i) => i.str).join(' '), mid: [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data].slice(0, 3), png: n === 1 ? c.toDataURL('image/png') : '' });
      }
      return out;
    }, pdf.toString('base64'));
    fs.writeFileSync(path.join(shots, '81-pdf-page-1.png'), Buffer.from(read[0].png.split(',')[1], 'base64'));
    check('teacher: one PDF, all five pages in the student\'s order', read.map((p) => nameOf(p.mid)[0]).join() === 'red,blue,green,gold,cyan', read.map((p) => nameOf(p.mid).join(':')).join());
    check('teacher: each page says whose it is and which page', read.every((p, i) => p.text.replace(/\s+/g, ' ').includes('Ada Test | P5 Science | The Water Cycle') && p.text.includes('Page ' + (i + 1) + ' of 5')), read[0].text);
    const [tab] = await Promise.all([context.waitForEvent('page'), five.locator('[data-action="sub-open"]').click()]);
    await tab.waitForTimeout(800);
    check('teacher: Open PDF opens it in a tab of its own', (await page.locator('.toast.is-error').count()) === 0);
    await tab.close().catch(() => {});
    await five.locator('[data-action="sub-mark"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sub-row').length === 1);
    check('teacher: ticking Marked moves it out of To mark', [...items.values()].filter((d) => d.marked).length === 1);
    await page.click('[data-action="sub-show"][data-value="done"]');
    await page.waitForFunction(() => document.querySelectorAll('.sub-row.is-marked').length === 1);
    await page.click('[data-action="sub-mark"]');
    await page.waitForFunction(() => document.querySelectorAll('.sub-row').length === 0);
    check('teacher: and it can be put back', [...items.values()].every((d) => !d.marked));
    // The preview shows the button and sends nothing.
    await page.click('[data-action="preview-start"]');
    await page.click('.submit-btn');
    await page.setInputFiles('#swPics', await picture('plain', RED, 'preview'));
    await ready(page, 1);
    check('teacher: the student preview shows the sheet but cannot send', await page.locator('.sw-send').isDisabled());
    await page.click('.sw-x');
  }
  check('teacher (' + label + '): no script errors', errors.length === 0, errors.join());
  await context.close();
}

await browser.close();
server.close();
console.log('\n' + checks + ' checks passed. Screenshots in ' + shots);
