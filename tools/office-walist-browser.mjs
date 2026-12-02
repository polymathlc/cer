// 📲 Polymath Office — WhatsApp lists, end to end, in a real browser.
//
//   PW=/path/to/playwright/index.mjs node tools/office-walist-browser.mjs
//
// Serves the SHIPPED office/ page with Firebase replaced by
// tools/office-fake-firebase.js and WhatsApp replaced by a stand-in page, so
// nothing is sent anywhere. It is Wednesday 2 Dec 2026, 3:30 PM in Singapore.
// As the admin: the empty tab → ＋ New message → the message with {parent} and
// {children} → who gets it (status, a level filter) → 💬 WhatsApp opens the
// chat with the text typed in and ticks the family with the time → ▶ Next →
// ✓ Mark sent → ↶ Undo → sent again (opened 2×) → take off / put back → own
// wording → someone not in Families → the record (Sent tab, spreadsheet,
// text) → a second computer sees the same ticks → send again as a new list →
// archive and delete → on a phone (the WhatsApp app link, wa.me).
// Screenshots go to OFFICE_SHOTS (default artifacts/office-walist).
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as PHONE from '../wasender-function/functions/core.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.env.OFFICE_SHOTS || join(ROOT, 'artifacts', 'office-walist');
if (!process.env.PW) throw new Error('Set PW (playwright index.mjs).');
mkdirSync(OUT, { recursive: true });
const { chromium, devices } = await import(process.env.PW);
const SG = 8 * 3600 * 1000;
const sg = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - SG;
const NOW = sg(2026, 12, 2, 15, 30);   // Wednesday 2 Dec 2026, 3:30 PM in Singapore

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
const FAKE_FB = readFileSync(join(ROOT, 'tools', 'office-fake-firebase.js'), 'utf8');
const QR_STUB = 'window.QRCode = function (el, o) { var c = document.createElement("canvas"); c.width = c.height = (o && o.width) || 200; (el.appendChild ? el : document.body).appendChild(c); this._el = c; }; window.QRCode.CorrectLevel = { L: 1, M: 0, Q: 3, H: 2 }; window.QRCode.prototype.clear = function () {}; window.QRCode.prototype.makeCode = function () {};';
const chats = [];   // every WhatsApp URL opened
async function routeOutside(context) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const url = route.request().url();
    if (url.startsWith('https://www.gstatic.com/firebasejs/')) return route.fulfill({ contentType: 'text/javascript', body: url.includes('app-compat') ? FAKE_FB : '' });
    if (url.startsWith('https://fonts.googleapis.com/')) return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.includes('qrcode')) return route.fulfill({ contentType: 'text/javascript', body: QR_STUB });
    if (url.includes('officeSettings/config')) return route.fulfill({ status: 403, contentType: 'application/json', body: '{}' });
    if (url.startsWith('https://web.whatsapp.com/') || url.startsWith('https://wa.me/') || url.startsWith('https://api.whatsapp.com/')) {
      chats.push(url);
      return route.fulfill({ contentType: 'text/html', body: '<title>WhatsApp stand-in</title><p>WhatsApp would open here.</p>' });
    }
    return route.abort();
  });
}

/* ─── The centre ─── */
const SCHEDULE = {
  monthlyFee: 220, monthlyFeeOnline: 180,
  slots: {
    'SAT-1': { level: 'P5', subject: 'Science', mode: 'Both', status: 'open', type: 'regular' },
    'SAT-2': { level: 'P6', subject: 'Math', mode: 'Both', status: 'open', type: 'regular' },
    'FRI-1': { level: 'P4', subject: 'Math', mode: 'Both', status: 'open', type: 'regular' }
  }
};
const kid = (id, name, level, slots) => ({ id, name, level, status: 'active', startDate: '2026-09-01', classes: slots.map(s => ({ slotId: s, mode: 'Physical' })) });
const FAMILIES = {
  'officeFamilies/tan': { code: 'TAN2AA', parentName: 'Mrs Tan', email: 'tan@example.com', whatsapp: '91110001', status: 'active', students: [kid('k1', 'Ethan Tan', 'P5', ['SAT-1']), kid('k2', 'Chloe Tan', 'P4', ['FRI-1'])] },
  'officeFamilies/lim': { code: 'LIM3BB', parentName: 'Mr Lim', email: '', whatsapp: '91110002', status: 'active', students: [kid('k3', 'Ryan Lim', 'P5', ['SAT-1'])] },
  'officeFamilies/goh': { code: 'GOH4CC', parentName: 'Ms Goh', email: 'goh@example.com', whatsapp: '', status: 'active', students: [kid('k4', 'Zoe Goh', 'P5', ['SAT-1'])] },
  'officeFamilies/raj': { code: 'RAJ5DD', parentName: 'Mr Rajesh Kumar', email: 'raj@example.com', whatsapp: '91110004', status: 'active', students: [kid('k5', 'Priya Kumar', 'P6', ['SAT-2'])] },
  'officeFamilies/ong': { code: 'ONG6EE', parentName: 'Mdm Ong', email: 'ong@example.com', whatsapp: '91110005', status: 'active', students: [kid('k7', 'Ivan Ong', 'P6', ['SAT-2'])] },
  'officeFamilies/left': { code: 'LEF7FF', parentName: 'Mr Left', email: 'left@example.com', whatsapp: '91110006', status: 'withdrawn', lastMonth: '2026-09', students: [kid('k8', 'Gone Kid', 'P5', ['SAT-1'])] }
};
const SEED = Object.assign({
  'schedule_config/main': SCHEDULE,
  'officeSettings/config': { invoiceDay: 1, dueDays: 7, combinedMonths: [] }
}, FAMILIES);

const errors = [];
async function shot(page, name, opts) {
  await page.waitForTimeout(250);
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); });
  await page.screenshot(Object.assign({ path: join(OUT, name + '.png'), fullPage: true, animations: 'disabled' }, opts || {}));
}
const store = page => page.evaluate(() => Object.fromEntries([...window.__fakeStore.entries()]));
const lists = async page => Object.entries(await store(page)).filter(([k, v]) => k.startsWith('officeSettings/walist-') && v.kind === 'walist');
function watch(page, label) {
  page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(label + ' console: ' + m.text()); });
  page.on('dialog', d => d.accept());
}
let passed = 0;
const ok = name => { passed++; console.log('ok   ' + name); };
const row = (page, parent) => page.locator('.wl-row', { hasText: parent });
// 🤖 A stand-in for the sender phone and the waSender function: the real rules
// (wasender-function/functions/core.js) run here on the page's own data, and their
// writes go back through the page's Firestore, as the function's would.
async function writePatch(page, docId, patch) {
  const entries = Object.entries(patch).map(([k, v]) => [k, v === PHONE.DELETE ? null : v, v === PHONE.DELETE]);
  await page.evaluate(({ docId, entries }) => {
    const args = [];
    entries.forEach(([path, val, del]) => { args.push(new firebase.firestore.FieldPath(...path.split('.')), del ? firebase.firestore.FieldValue.delete() : val); });
    return firebase.firestore().collection('officeSettings').doc(docId).update(...args);
  }, { docId, entries });
}
async function phoneTurn(page, report, at) {
  const now = at || await page.evaluate(() => Date.now());
  const st = await store(page);
  const sender = st['officeSettings/waSender'];
  const lists = Object.entries(st).filter(([k, v]) => k.startsWith('officeSettings/walist-') && v.autoOn).map(([k, v]) => PHONE.normalizeQueueList(v, k.split('/')[1]));
  const d = PHONE.decideNext(sender, lists, now);
  if (d.action !== 'send') return d;
  await writePatch(page, 'waSender', PHONE.claimPatch(d, now));
  const st2 = await store(page);
  const r = PHONE.applyReport(st2['officeSettings/waSender'], st2['officeSettings/' + d.list], Object.assign({ list: d.list, key: d.key }, report || { ok: true }), now + 5000, 0.5);
  await writePatch(page, 'waSender', r.senderPatch);
  if (Object.keys(r.listPatch).length) await writePatch(page, d.list, r.listPatch);
  return Object.assign({}, d, { result: r.result, now });
}
const textOf = url => new URL(url).searchParams.get('text');
async function until(locator, re, gone) {
  for (let i = 0; i < 100; i++) {
    const t = await locator.innerText().catch(() => '');
    if (gone ? !re.test(t) : re.test(t)) return t;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Timed out waiting for ' + re + (gone ? ' to go' : '') + ' in: ' + (await locator.innerText().catch(() => '')).slice(0, 600));
}
// Opens a WhatsApp link: it goes to the "polymath_whatsapp" window, which is closed again.
async function openChat(page, locator) {
  const [popup] = await Promise.all([page.context().waitForEvent('page'), locator.click()]);
  await popup.waitForLoadState().catch(() => {});
  const url = popup.url();
  await popup.close();
  return url;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'], locale: 'en-SG', timezoneId: 'Asia/Singapore', acceptDownloads: true });
  await routeOutside(ctx);
  const page = await ctx.newPage();
  watch(page, 'office');
  await page.clock.install({ time: NOW });
  await page.addInitScript(seed => { window.__fakeSeed = { docs: seed }; }, SEED);
  await page.goto(BASE + '/office/#whatsapp');
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForFunction(() => /Send a message to many parents/.test(document.getElementById('view').textContent), null, { timeout: 10000 })
    .catch(async e => { console.log('VIEW:', (await page.textContent('#view').catch(() => '')).slice(0, 800), errors); throw e; });

  /* 1. The empty tab, then a new list. */
  assert.equal(await page.locator('.tab.active').getAttribute('data-view'), 'whatsapp');
  await shot(page, '01-empty');
  await page.locator('.wl-body, .card').locator('[data-wl="new"]').first().click();
  await page.waitForSelector('#wl-msg');
  let L = await lists(page);
  assert.equal(L.length, 1, 'one list is made');
  assert.equal(L[0][1].createdBy, 'chungzhikai@gmail.com');
  assert.equal(L[0][1].message, 'Hi {parent}, ');
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'wl-msg', null, { timeout: 3000 });
  ok('＋ New message starts a list with the cursor in the message');

  /* 2. The message, filled in per family, and saved after a pause. */
  await page.locator('#wl-msg').press('End');
  await page.keyboard.type('there are *no lessons* on Monday for the holiday. ');
  await page.locator('[data-wl="token"][data-t="{children}"]').click();
  await page.keyboard.type(' will have a make-up class on Saturday. Thank you!');
  await page.waitForTimeout(1200);
  L = await lists(page);
  assert.equal(L[0][1].message, 'Hi {parent}, there are *no lessons* on Monday for the holiday. {children} will have a make-up class on Saturday. Thank you!');
  await until(page.locator('#wl-saved'), /Saved/);
  await page.locator('#wl-title').fill('Holiday make-up');
  await page.locator('#wl-title').press('Tab');
  await page.waitForTimeout(300);
  L = await lists(page);
  assert.equal(L[0][1].title, 'Holiday make-up');
  await until(page.locator('.wl-li.on'), /Holiday make-up/);
  // Who: the 5 active families (not the withdrawn one), A–Z, Ms Goh without a number.
  const send = page.locator('.wl-send');
  await until(send, /0 of 5 sent · 4 to go · 1 without a number/);
  assert.equal(await page.locator('.wl-row', { hasText: 'Mr Left' }).count(), 0, 'withdrawn families are not on an Active list');
  const names = await page.locator('.wl-row .wl-who b').allInnerTexts();
  assert.deepEqual(names, ['Mdm Ong', 'Mr Lim', 'Mr Rajesh Kumar', 'Mrs Tan', 'Ms Goh'], 'to send A–Z, then those without a number');
  assert.match(await row(page, 'Ms Goh').innerText(), /No WhatsApp number/);
  assert.equal(await row(page, 'Ms Goh').locator('[data-act="openFamily"]').count(), 1, 'a button to add the number');
  assert.match(await page.locator('.wl-next').innerText(), /▶ Next: Mdm Ong/);
  // The preview is the first family still to send.
  assert.match(await page.locator('.wl-cards').innerText(), /How Mdm Ong sees it:\s*Hi Mdm Ong, there are \*no lessons\* on Monday for the holiday\. Ivan Ong will have a make-up class/);
  await shot(page, '02-new-list');
  ok('the message is filled in for each family and saved by itself; the list is A–Z with ▶ Next');

  /* 3. A level filter narrows it; P5 only names the P5 child. */
  await page.locator('[data-wl="panel"]').click();
  await page.locator('#wf-level').selectOption('P5');
  await until(send, /0 of 3 sent · 2 to go · 1 without a number/);
  await row(page, 'Mrs Tan').locator('[data-wl="toggle"]').click();
  assert.match(await row(page, 'Mrs Tan').locator('pre').innerText(), /Ethan Tan will have a make-up class/);
  assert.doesNotMatch(await row(page, 'Mrs Tan').locator('pre').innerText(), /Chloe/);
  await row(page, 'Mrs Tan').locator('[data-wl="toggle"]').click();
  await row(page, 'Mrs Tan').locator('pre').waitFor({ state: 'detached' });   // ▴ hides the message again
  L = await lists(page);
  assert.equal(L[0][1].who.filters.level, 'P5');
  await page.locator('[data-wl="filterReset"]').click();
  await until(send, /0 of 5 sent/);
  L = await lists(page);
  assert.equal(L[0][1].who.filters.level, '', 'clearing a filter is saved too');
  ok('filters choose who gets it, and only the matching children are named');

  /* 4. 💬 WhatsApp: the chat opens with the text typed in, and the row is ticked with the time. */
  chats.length = 0;
  const url1 = await openChat(page, row(page, 'Mr Lim').locator('[data-wl="send"]'));
  assert.match(url1, /^https:\/\/web\.whatsapp\.com\/send\?phone=6591110002&text=/, 'WhatsApp Web on a computer');
  assert.equal(textOf(url1), 'Hi Mr Lim, there are *no lessons* on Monday for the holiday. Ryan Lim will have a make-up class on Saturday. Thank you!');
  await until(row(page, 'Mr Lim'), /✓ Sent just now \(3:30 PM\) · Zhi Kai/);
  await until(send, /1 of 5 sent · 3 to go/);
  assert.match(await page.locator('.banner.green').innerText(), /Mr Lim: WhatsApp opened just now/);
  L = await lists(page);
  const s1 = L[0][1].sent.lim;
  assert.equal(s1.by, 'chungzhikai@gmail.com');
  assert.equal(s1.n, 1);
  assert.equal(s1.how, 'open');
  assert.equal(s1.phone, '6591110002');
  assert.ok(Math.abs(s1.at - NOW) < 5 * 60000, 'the time it was sent');
  // ▶ Next skips the one just sent and goes on A–Z after him.
  assert.match(await page.locator('.wl-next').innerText(), /▶ Next: Mr Rajesh Kumar/);
  await shot(page, '03-first-sent');
  ok('💬 WhatsApp opens WhatsApp Web with the message typed in and ticks the family with the time and who');

  /* 5. ▶ Next, a few minutes later. */
  await page.clock.runFor(4 * 60000);
  const url2 = await openChat(page, page.locator('.wl-next'));
  assert.match(url2, /phone=6591110004/);
  await until(row(page, 'Mr Rajesh Kumar'), /✓ Sent just now \(3:34 PM\)/);
  await until(row(page, 'Mr Lim'), /✓ Sent 4 min ago \(3:30 PM\)/);
  assert.match(await page.locator('.wl-next').innerText(), /▶ Next: Mrs Tan/);
  ok('▶ Next opens the next person still to send');

  /* 6. ✓ Mark sent (sent from the phone already), ↶ Undo. */
  await row(page, 'Mrs Tan').locator('[data-wl="mark"]').click();
  await until(row(page, 'Mrs Tan'), /✓ Marked sent just now/);
  await until(send, /3 of 5 sent · 1 to go/);
  L = await lists(page);
  assert.equal(L[0][1].sent.tan.how, 'mark');
  await row(page, 'Mrs Tan').locator('[data-wl="unsend"]').click();
  await until(send, /2 of 5 sent · 2 to go/);
  L = await lists(page);
  assert.equal(L[0][1].sent.tan, undefined, '↶ Undo takes the tick away');
  ok('✓ Mark sent and ↶ Undo');

  /* 7. Opened again: kept as one, with the first time and a count. */
  await page.locator('[data-wl="show"][data-k="sent"]').click();
  await page.clock.runFor(60000);
  await openChat(page, row(page, 'Mr Lim').locator('[data-wl="send"]'));
  await until(row(page, 'Mr Lim'), /✓ Sent just now \(3:35 PM\) · Zhi Kai · opened 2×, first 3:30 PM/);
  L = await lists(page);
  assert.equal(L[0][1].sent.lim.n, 2);
  assert.equal(L[0][1].sent.lim.firstAt, s1.at);
  const sentNames = await page.locator('.wl-row .wl-who b').allInnerTexts();
  assert.deepEqual(sentNames, ['Mr Lim', 'Mr Rajesh Kumar'], 'Sent: the latest at the top');
  await shot(page, '04-sent-tab');
  ok('the Sent view lists who got it, latest first; opening again counts, keeping the first time');

  /* 8. Take off, put back; own wording; someone not in Families. */
  await page.locator('[data-wl="show"][data-k="todo"]').click();
  await row(page, 'Mdm Ong').locator('[data-wl="toggle"]').click();
  await row(page, 'Mdm Ong').locator('[data-wl="remove"]').click();
  await until(send, /2 of 4 sent · 1 to go/);
  assert.equal(await row(page, 'Mdm Ong').count(), 0);
  await page.locator('[data-wl="show"][data-k="all"]').click();
  await until(row(page, 'Mdm Ong'), /Taken off this list/);
  await row(page, 'Mdm Ong').locator('[data-wl="restore"]').click();
  await until(send, /2 of 5 sent · 2 to go/);
  await row(page, 'Mrs Tan').locator('[data-wl="toggle"]').click();
  await row(page, 'Mrs Tan').locator('[data-wl="edit"]').click();
  await row(page, 'Mrs Tan').locator('textarea').fill('Hi Mrs Tan, no lessons on Monday. Ethan\'s make-up is on Saturday; Chloe\'s Friday class goes on as usual.');
  await row(page, 'Mrs Tan').locator('[data-wl="saveEdit"]').click();
  await until(row(page, 'Mrs Tan'), /own wording/);
  const url3 = await openChat(page, row(page, 'Mrs Tan').locator('[data-wl="send"]'));
  assert.equal(textOf(url3), 'Hi Mrs Tan, no lessons on Monday. Ethan\'s make-up is on Saturday; Chloe\'s Friday class goes on as usual.');
  await page.locator('[data-wl="addOpen"]').click();
  await page.locator('#wl-add-name').fill('Mrs Lee (trial)');
  await page.locator('#wl-add-phone').fill('9888 7777');
  await page.locator('[data-wl="addSave"]').click();
  await until(row(page, 'Mrs Lee (trial)'), /added by hand/);
  await until(send, /3 of 6 sent · 2 to go/);
  // A number that belongs to a family asks first.
  await page.locator('[data-wl="addOpen"]').click();
  await page.locator('#wl-add-phone').fill('91110005');
  await page.locator('[data-wl="addSave"]').click();
  await until(page.locator('.wl-add'), /This number belongs to Mdm Ong/);
  await page.locator('[data-wl="addClose"]').click();
  const url4 = await openChat(page, row(page, 'Mrs Lee (trial)').locator('[data-wl="send"]'));
  assert.equal(textOf(url4), 'Hi Mrs Lee (trial), there are *no lessons* on Monday for the holiday. your child will have a make-up class on Saturday. Thank you!');
  assert.match(url4, /phone=6598887777/);
  await until(send, /4 of 6 sent · 1 to go · 1 without a number/);
  await shot(page, '05-everyone');
  ok('take off and put back, a family\'s own wording, and someone not in Families');

  /* 9. A second computer sees the same ticks, live. */
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await routeOutside(ctx2);
  const p2 = await ctx2.newPage();
  watch(p2, 'second computer');
  await p2.clock.install({ time: NOW + 7 * 60000 });
  const now1 = await store(page);
  await p2.addInitScript(seed => { window.__fakeSeed = { docs: seed }; }, JSON.parse(JSON.stringify(now1, (k, v) => (v && typeof v === 'object' && typeof v.seconds === 'number' && typeof v.nanoseconds === 'number') ? v.seconds * 1000 : v)));
  await p2.goto(BASE + '/office/#whatsapp');
  await p2.waitForSelector('.wl-send');
  await until(p2.locator('.wl-send'), /4 of 6 sent · 1 to go · 1 without a number/);
  assert.match(await p2.locator('.wl-next').innerText(), /▶ Next: Mdm Ong/);
  await ctx2.close();
  ok('the record is shared: another computer shows the same who-was-sent');

  /* 10. The record: a spreadsheet and text. */
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-wl="csv"]').click()]);
  assert.match(dl.suggestedFilename(), /^whatsapp-holiday-make-up-2026-12-02\.csv$/);
  const csv = readFileSync(await dl.path(), 'utf8');
  assert.match(csv, /# Holiday make-up/);
  assert.match(csv, /Mr Lim,Ryan Lim,\+65 9111 0002,Sent,"Wed 2 Dec 2026, 3:3\d PM","Wed 2 Dec 2026, 3:30 PM",2,Zhi Kai,Opened WhatsApp/);
  assert.match(csv, /Mdm Ong,Ivan Ong,\+65 9111 0005,Not sent/);
  await page.locator('[data-wl="copyReport"]').click();
  const rep = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(rep, /^📲 Holiday make-up\n4 of 6 sent/);
  assert.match(rep, /○ Mdm Ong — not sent/);
  ok('⬇ a spreadsheet and 📋 text of who got it and when');

  /* 11. Send again as a new list; archive; delete. */
  await page.locator('[data-wl="again"]').click();
  await until(page.locator('.wl-li.on'), /Holiday make-up \(again\)/);
  await until(page.locator('.wl-send'), /0 of 6 sent/);
  L = await lists(page);
  assert.equal(L.length, 2);
  assert.match(await page.locator('.wl-side').innerText(), /Holiday make-up\n[^\n]*4\/6 sent/);
  await page.locator('[data-wl="archive"]').click();
  await until(page.locator('.wl-li.on'), /archived/);
  await page.locator('.wl-li:not(.on)', { hasText: 'Holiday make-up' }).click();
  await until(page.locator('.wl-send'), /4 of 6 sent/);
  assert.equal(await page.locator('.wl-li', { hasText: '(again)' }).count(), 0, 'an archived list is hidden');
  await page.locator('[data-wl="toggleArchived"]').click();
  await page.locator('.wl-li', { hasText: '(again)' }).click();
  await page.locator('[data-wl="delete"]').click();
  await page.locator('[data-wl="deleteYes"]').click();
  await page.waitForTimeout(300);
  L = await lists(page);
  assert.equal(L.length, 1, 'deleted');
  await until(page.locator('.wl-send'), /4 of 6 sent/);
  assert.equal((await page.textContent('[data-count="whatsapp"]')).trim(), '1', 'the tab shows how many are still to send');
  await shot(page, '06-desktop-final', { fullPage: false });
  ok('send again as a new list, archive, delete');

  /* 12. On a phone: wa.me opens the WhatsApp app; nothing runs off the side. */
  const phoneCtx = await browser.newContext(Object.assign({}, devices['iPhone 13'], { locale: 'en-SG', timezoneId: 'Asia/Singapore' }));
  await routeOutside(phoneCtx);
  const ph = await phoneCtx.newPage();
  watch(ph, 'phone');
  await ph.clock.install({ time: NOW + 10 * 60000 });
  const now2 = await store(page);
  await ph.addInitScript(seed => { window.__fakeSeed = { docs: seed }; }, JSON.parse(JSON.stringify(now2, (k, v) => (v && typeof v === 'object' && typeof v.seconds === 'number' && typeof v.nanoseconds === 'number') ? v.seconds * 1000 : v)));
  await ph.goto(BASE + '/office/#whatsapp');
  await ph.waitForSelector('.wl-send');
  const w = await ph.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(w <= 390 + 1, 'nothing runs off the side of a phone (' + w + 'px)');
  const href = await ph.locator('.wl-next').getAttribute('href');
  assert.match(href, /^https:\/\/wa\.me\/6591110005\?text=Hi%20Mdm%20Ong/);
  await shot(ph, '07-phone-top', { fullPage: false });
  await ph.locator('[data-wl="show"][data-k="sent"]').tap();
  await ph.evaluate(() => { const el = document.querySelector('.wl-send'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 10); });
  await shot(ph, '08-phone-sent', { fullPage: false });
  await phoneCtx.close();
  ok('on a phone: the WhatsApp app link and a list that fits');

  /* 13. 🤖 The sender phone: its link, a queue, a message it sends, one it cannot, and Stop. */
  await page.locator('[data-wl="senderOpen"]').first().click();
  await page.waitForSelector('#wl-sender');
  assert.match(await page.locator('#wl-sender').innerText(), /Not set up yet/);
  await page.locator('[data-wl="makeKey"]').click();
  const linkText = await (await page.waitForSelector('#wl-keylink')).innerText();
  assert.match(linkText, /^https:\/\/us-central1-mathgen--app\.cloudfunctions\.net\/waSender\?k=[A-Za-z0-9]{32}$/);
  const phoneKey = new URL(linkText).searchParams.get('k');
  let st = await store(page);
  assert.equal(st['officeSettings/waSender'].keyHash, PHONE.hashKey(phoneKey), 'only the hash of the key is stored');
  assert.ok(PHONE.keyMatches(phoneKey, st['officeSettings/waSender'].keyHash), 'the function accepts the key the Office made');
  assert.equal(st['officeSettings/waSender'].cap, 60);
  await page.locator('[data-wl="copyKey"]').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), linkText);
  await page.locator('#ws-cap').fill('40');
  await page.locator('[data-wl="senderSave"]').click();
  await page.waitForTimeout(300);
  st = await store(page);
  assert.equal(st['officeSettings/waSender'].cap, 40);
  await page.locator('[data-wl="hideKey"]').click();
  await shot(page, '09-sender-phone', { fullPage: false });
  // Queue the one still to send.
  await page.locator('[data-wl="queueAsk"]').click();
  await until(page.locator('.wl-auto'), /Queue 1 message for the sender phone\?[\s\S]*at most 40 a day/);
  await page.locator('[data-wl="queueAll"]').click();
  await until(row(page, 'Mdm Ong'), /Waiting for the sender phone/);
  await until(page.locator('.wl-send'), /4 of 6 sent · 1 queued for the phone/);
  st = await store(page);
  const qList = Object.entries(st).find(([k, v]) => k.startsWith('officeSettings/walist-') && v.autoOn);
  assert.ok(qList, 'the list is marked as having a queue');
  assert.equal(qList[1].queue.ong.text, 'Hi Mdm Ong, there are *no lessons* on Monday for the holiday. Ivan Ong will have a make-up class on Saturday. Thank you!');
  assert.equal(qList[1].queue.ong.phone, '6591110005');
  assert.match(await page.locator('.wl-auto').innerText(), /Waiting for the phone to check in for the first time/);
  await shot(page, '10-queued', { fullPage: false });
  // The phone's turn: it sends Mdm Ong's message and it is ticked here.
  const t1 = await phoneTurn(page);
  assert.equal(t1.action, 'send');
  assert.equal(t1.url, 'https://wa.me/6591110005?text=' + encodeURIComponent(qList[1].queue.ong.text));
  assert.equal(t1.pkg, 'com.whatsapp.w4b');
  assert.equal(t1.result, 'sent');
  await until(row(page, 'Mdm Ong'), /🤖 Sent by the sender phone/);
  await until(page.locator('.wl-send'), /5 of 6 sent · 1 without a number/);
  st = await store(page);
  assert.equal(st[qList[0]].autoOn, false, 'the queue is finished');
  assert.equal(st['officeSettings/waSender'].sentToday, 1);
  assert.equal(st[qList[0]].sent.ong.how, 'auto');
  assert.equal((await phoneTurn(page)).reason, 'empty', 'nothing more to send');
  // Someone added by hand, queued, and the phone cannot send it twice: set aside for the admin.
  await page.locator('[data-wl="addOpen"]').click();
  await page.locator('#wl-add-name').fill('Test phone');
  await page.locator('#wl-add-phone').fill('8123 4567');
  await page.locator('[data-wl="addSave"]').click();
  await until(row(page, 'Test phone'), /added by hand/);
  await page.locator('[data-wl="queueAsk"]').click();
  await page.locator('[data-wl="queueAll"]').click();
  await until(row(page, 'Test phone'), /Waiting for the sender phone/);
  let now0 = await page.evaluate(() => Date.now());
  const f1 = await phoneTurn(page, { ok: false, error: 'Send button not found' }, now0 + 120000);
  assert.equal(f1.result, 'retry');
  await until(row(page, 'Test phone'), /1 try failed, trying again/);
  const f2 = await phoneTurn(page, { ok: false, error: 'Send button not found' }, now0 + 240000);
  assert.equal(f2.result, 'failed');
  await until(row(page, 'Test phone'), /The sender phone could not send this[^\n]*Send button not found/);
  assert.equal(await row(page, 'Test phone').locator('[data-wl="send"]').count(), 1, 'back to a 💬 button for the admin');
  // Queued again, then Stop: the phone gets nothing.
  await page.locator('[data-wl="queueAsk"]').click();
  await page.locator('[data-wl="queueAll"]').click();
  await until(row(page, 'Test phone'), /Waiting for the sender phone/);
  await page.locator('[data-wl="stopQueue"]').click();
  await until(row(page, 'Test phone'), /Waiting for the sender phone/, true);
  assert.equal((await phoneTurn(page, null, now0 + 400000)).reason, 'empty');
  // Queued, then sent by hand: the phone skips it.
  await page.locator('[data-wl="queueAsk"]').click();
  await page.locator('[data-wl="queueAll"]').click();
  await until(row(page, 'Test phone'), /Waiting for the sender phone/);
  await openChat(page, row(page, 'Test phone').locator('[data-wl="send"]'));
  await until(row(page, 'Test phone'), /✓ Sent just now/);
  assert.equal((await phoneTurn(page, null, now0 + 500000)).reason, 'empty', 'sent by hand while queued: the phone does not send it again');
  // Pause and resume.
  await page.locator('[data-wl="senderPause"]').first().click();
  await until(page.locator('#wl-sender'), /Paused: Paused in the Office by Zhi Kai/);
  await page.locator('[data-wl="senderResume"]').first().click();
  await until(page.locator('#wl-sender'), /Paused/, true);
  await shot(page, '11-sender-done', { fullPage: false });
  ok('🤖 the sender phone: its link, a queue it sends and ticks, a failure set aside, Stop, sent by hand, pause');

  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await browser.close();
  server.close();
}
console.log('\n' + passed + ' WhatsApp list browser checks passed. Screenshots in ' + OUT);
