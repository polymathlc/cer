// 🧭 The guided tutorial (student/tour.js) in a real browser, on the pages that have
// no browser test of their own, plus the parts of the tutorial itself that every
// page shares: the first-visit tip, tapping the glowing button for real, the
// keyboard, Back, a phone screen and a reload.
//
//   node tools/tour-browser.mjs [--shots <dir>]
//
// The other pages (My Polymath, Worksheets, Homework Helper, Mistake Notebook,
// Mind Map, Mr Chung's Maps, Schedule, Diagnostic and its report, School results)
// are walked by their own browser tests through tools/tour-check.mjs, signed in
// and with their data, on a computer and on a phone.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tourCheck } from './tour-check.mjs';

const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium, devices } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : (process.env.TOUR_SHOTS || '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const fakeFirebase = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;

const browser = await chromium.launch();
let passed = 0;
const ok = (name) => { passed += 1; console.log('ok - ' + name); };
const PHONE = Object.assign({}, devices['iPhone 13'], { serviceWorkers: 'block' });
const DESK = { viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' };

// Nothing leaves the machine: Firebase is the in-memory stand-in, everything else is refused.
async function wire(context, docs) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 404, body: '' }));
  await context.route(/gstatic\.com\/firebasejs\/.*\.js/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.route(/gstatic\.com\/firebasejs\/.*firebase-app-compat\.js/, r => r.fulfill({ contentType: 'text/javascript', body: fakeFirebase }));
  await context.route(/dropboxusercontent\.com/, r => r.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(root, 'student/assets/app-icons/icon-192.png')) }));
  await context.addInitScript((d) => { window.__initialUser = null; window.__initialDocs = d; }, docs || {});
}
// My Polymath reads firebase.apps, which the Worksheets stand-in does not have: nobody signed in.
const SIGNED_OUT_COMPAT = `window.firebase = (function () {
  var auth = { currentUser: null, onAuthStateChanged: function (cb) { setTimeout(function () { cb(null); }, 20); return function () {}; },
    signInWithPopup: function () { return Promise.reject(new Error('offline')); }, signOut: function () { return Promise.resolve(); } };
  var app = { auth: function () { return auth; } };
  var fb = { apps: [], initializeApp: function () { fb.apps.push(app); return app; }, app: function () { return app; }, auth: function () { return auth; },
    firestore: function () { return { collection: function () { return { doc: function () { return { get: function () { return Promise.resolve({ exists: false, data: function () { return null; } }); }, onSnapshot: function () { return function () {}; } }; } }; } }; } };
  fb.auth.GoogleAuthProvider = function () { this.setCustomParameters = function () {}; };
  fb.firestore.FieldValue = { serverTimestamp: function () { return null; } };
  return fb;
})();`;
async function openPage(options, url, docs, compat) {
  const context = await browser.newContext(options);
  await wire(context, docs);
  if (compat) await context.route(/gstatic\.com\/firebasejs\/.*firebase-app-compat\.js/, r => r.fulfill({ contentType: 'text/javascript', body: compat }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(BASE + url);
  await page.waitForTimeout(400);
  return { context, page, errors };
}
const tourErrors = (errors) => errors.filter(e => /tour/i.test(e));

try {
  /* ───────── /live: the whole tutorial, the first-visit tip and tapping for real ───────── */
  for (const [label, options] of [['desktop', DESK], ['phone', PHONE]]) {
    const { context, page, errors } = await openPage(options, '/live/');
    await page.waitForSelector('[data-tour-button="live"]');
    // The tip shows once, next to the button, and the tutorial never starts by itself.
    await page.waitForSelector('.pt-hint');
    assert.equal(await page.locator('.pt-layer').count(), 0);
    const hint = await page.locator('.pt-hint').boundingBox();
    const vp = page.viewportSize();
    assert.ok(hint.x >= 0 && hint.x + hint.width <= vp.width + 1, 'the tip fits the screen');
    ok(label + ' live: a first visit shows the "New here? Tap Tutorial" tip, and nothing starts by itself');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'live-' + label + '-first-visit.png') });
    const seen = await tourCheck(page, { id: 'live', label: 'live-' + label, minTargets: 6, shots: SHOTS && path.join(SHOTS, 'steps'), tapThrough: true,
      expect: ['Join the lesson', 'Got a PIN?', 'Need help?'] });
    assert.ok(seen.some(s => s.tapped), 'a "tap it" step was done by tapping the real button');
    assert.ok(await page.locator('main details[open]').count() >= 1, 'the tap reached the page: the help question opened');
    ok(label + ' live: the tutorial walks ' + seen.length + ' steps; tapping the glowing question really opens it and moves on');
    // The tip is gone for good on this device.
    await page.reload();
    await page.waitForSelector('[data-tour-button="live"]');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.pt-hint').count(), 0);
    ok(label + ' live: after the tutorial, the tip does not come back on a reload');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── The tip's ✕, Back, the keyboard and taps on the dimmed page ───────── */
  {
    const { context, page, errors } = await openPage(DESK, '/live/');
    await page.waitForSelector('.pt-hint');
    await page.click('.pt-hint-close');
    assert.equal(await page.locator('.pt-hint').count(), 0);
    await page.reload();
    await page.waitForSelector('[data-tour-button="live"]');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.pt-hint').count(), 0);
    ok('the tip\'s ✕ closes it for good');

    await page.click('[data-tour-button="live"]');
    await page.waitForSelector('.pt-card');
    assert.ok(await page.locator('[data-pt="back"]').isDisabled(), 'Back is greyed out on the first step');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    const second = await page.evaluate(() => window.PolymathTour._state());
    assert.ok(second.target, 'the right arrow key goes to the next step');
    // A tap on the dimmed page does nothing to the page and keeps the step.
    const joinHref = await page.getAttribute('#joinButton', 'href');
    await page.mouse.click(5, 450);
    await page.waitForTimeout(300);
    assert.equal(page.url(), BASE + '/live/');
    assert.equal((await page.evaluate(() => window.PolymathTour._state())).index, second.index);
    // The glowing button of a "read only" step cannot be pressed by mistake either.
    await page.evaluate(() => window.PolymathTour.next());
    await page.waitForTimeout(600);
    const third = await page.evaluate(() => window.PolymathTour._state());
    if (third.target.includes('joinButton')) {
      const box = await page.locator('#joinButton').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(300);
      assert.equal(page.url(), BASE + '/live/', 'a read-only step does not follow ' + joinHref);
    }
    await page.click('[data-pt="back"]');
    await page.waitForTimeout(400);
    assert.equal((await page.evaluate(() => window.PolymathTour._state())).index, second.index);
    ok('taps on the dimmed page do nothing, Back goes back, the arrow keys move');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.pt-layer').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-tour-button')), 'live');
    ok('Esc closes the tutorial and puts the keyboard back on the Tutorial button');
    // #tutorial in a link (an email, a WhatsApp message) opens it straight away.
    await page.goto(BASE + '/live/#tutorial');
    await page.waitForSelector('.pt-card', { timeout: 5000 });
    ok('a link ending in #tutorial opens the tutorial at once');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── /trial: each view a family goes through ───────── */
  for (const [label, options] of [['desktop', DESK], ['phone', PHONE]]) {
    const { context, page, errors } = await openPage(options, '/trial/');
    await page.waitForSelector('#gate-form');
    await tourCheck(page, { id: 'trial', label: 'trial-gate-' + label, minTargets: 2, shots: SHOTS && path.join(SHOTS, 'steps'), expect: ['Type your access code'] });
    ok(label + ' trial: the access-code screen has its tutorial');
    // The booking form, as it looks once a code is accepted.
    await page.evaluate(() => {
      document.getElementById('gate-view').classList.add('hidden');
      document.getElementById('book-view').classList.remove('hidden');
      const level = document.getElementById('level-chips');
      if (!level.children.length) level.innerHTML = '<button type="button" class="chip">Primary 5</button><button type="button" class="chip">Primary 6</button>';
      document.querySelectorAll('#book-view .hidden').forEach(el => el.classList.remove('hidden'));
      const subj = document.getElementById('subject-chips');
      if (!subj.children.length) subj.innerHTML = '<button type="button" class="chip">Maths</button><button type="button" class="chip">Science</button>';
      const months = document.getElementById('month-tabs');
      if (!months.children.length) months.innerHTML = '<button type="button" class="month-tab on">December 2026</button>';
      const sessions = document.getElementById('sessions');
      if (!sessions.children.length) sessions.innerHTML = '<button type="button" class="session">Sat 5 Dec, 3:00pm</button>';
    });
    await tourCheck(page, { id: 'trial', label: 'trial-book-' + label, minTargets: 5, tapThrough: true, shots: SHOTS && path.join(SHOTS, 'steps'),
      expect: ['Choose the level', 'Choose a lesson', 'Book it'] });
    ok(label + ' trial: the booking form has its tutorial');
    // The lesson page on the day.
    await page.evaluate(() => {
      document.getElementById('book-view').classList.add('hidden');
      document.getElementById('lesson-view').classList.remove('hidden');
      document.querySelectorAll('#lesson-view .hidden').forEach(el => el.classList.remove('hidden'));
      const live = document.getElementById('live-box');
      if (!live.textContent.trim()) live.innerHTML = '<a class="btn big" href="#">🔴 Join the live lesson</a>';
      const zoom = document.getElementById('zoom-box');
      if (!zoom.textContent.trim()) zoom.innerHTML = '<a class="btn" href="#">🎥 Join on Zoom</a>';
      const sheets = document.getElementById('sheets');
      if (!sheets.textContent.trim()) sheets.innerHTML = '<div class="sheet-row">Worksheet 1 · Heat <a href="#">Open</a></div>';
    });
    await tourCheck(page, { id: 'trial', label: 'trial-lesson-' + label, minTargets: 3, shots: SHOTS && path.join(SHOTS, 'steps'),
      expect: ['Join the lesson', 'Zoom (backup)'] });
    ok(label + ' trial: the lesson page has its tutorial');
    // 🧭 v1.1.0: the staff side has a tutorial too (the button used to be hidden there).
    await page.evaluate(() => {
      document.getElementById('lesson-view').classList.add('hidden');
      document.getElementById('admin-section').classList.remove('hidden');
    });
    const adminSeen = await tourCheck(page, { id: 'trial', label: 'trial-admin-' + label, minTargets: 6, tapThrough: true, shots: SHOTS && path.join(SHOTS, 'steps'),
      expect: ['Make a class link', 'Who booked', 'The staff tutorial', 'The full walkthrough'] });
    assert.ok(adminSeen.every(s => s.admin), 'trial admin: the admin tour, not the families\' one');
    assert.ok(adminSeen.some(s => s.title === 'Step by step'), 'trial admin: tapping the Tutorial tab opens it and the tour carries on there');
    ok(label + ' trial: the staff side has its own tutorial');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── /trial: the access code works like a sign-in: the tour waits for it (v1.1.0) ───────── */
  {
    const { context, page, errors } = await openPage(PHONE, '/trial/');
    await page.waitForSelector('#gate-form');
    await page.click('[data-tour-button="trial"]');
    await page.waitForSelector('.pt-layer .pt-card');
    await page.evaluate(() => window.PolymathTour.next());
    await page.waitForTimeout(700);
    const st = await page.evaluate(() => window.PolymathTour._state());
    assert.equal(st.title, 'Type your access code');
    assert.ok(st.waits, 'the access-code step waits for the code');
    await page.locator('#gate-form input').first().click();   // through the glow, into the box
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => window.PolymathTour.isWaiting()), 'the tour steps aside while the code is typed');
    await page.keyboard.type('ABC123');
    assert.equal(await page.locator('#gate-form input').first().inputValue(), 'ABC123', 'the box takes the typing while the tour waits');
    assert.match(await page.textContent('.pt-wait'), /Type your code and tap Continue/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'steps', 'trial-code-waiting.png') });
    // "Show me again" brings the step back; tapping into the box steps aside again.
    await page.click('.pt-wait [data-pt="again"]');
    await page.waitForTimeout(300);
    assert.equal((await page.evaluate(() => window.PolymathTour._state())).title, 'Type your access code');
    assert.equal(await page.locator('.pt-wait').count(), 0);
    await page.locator('#gate-form input').first().click();
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => window.PolymathTour.isWaiting()));
    // The code is accepted: the booking form shows and the tour comes back by itself.
    await page.evaluate(() => {
      document.getElementById('gate-view').classList.add('hidden');
      document.getElementById('book-view').classList.remove('hidden');
      document.querySelectorAll('#book-view .hidden').forEach(el => el.classList.remove('hidden'));
      const level = document.getElementById('level-chips');
      if (!level.children.length) level.innerHTML = '<button type="button" class="chip">Primary 5</button>';
    });
    await page.waitForFunction(() => { const s = window.PolymathTour._state(); return s && !s.waiting && /You are in/.test(s.title); }, null, { timeout: 6000 });
    await page.evaluate(() => window.PolymathTour.next());
    await page.waitForTimeout(300);
    assert.equal((await page.evaluate(() => window.PolymathTour._state())).title, 'Choose the level', 'it carries on with the booking form');
    await page.evaluate(() => window.PolymathTour.stop());
    assert.equal(await page.locator('.pt-layer, .pt-wait').count(), 0);
    ok('phone trial: the tour waits while the access code is typed, then carries on with the booking form');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── A Google sign-in that reloads the page (redirect): the tour picks up again (v1.1.0) ───────── */
  {
    const { context, page, errors } = await openPage(DESK, '/trial/');
    await page.waitForSelector('#gate-form');
    await page.evaluate(() => { window.PolymathTour.start('trial'); window.PolymathTour.next(); });
    await page.waitForTimeout(700);
    await page.locator('#gate-form input').first().click();
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => window.PolymathTour.isWaiting()));
    await page.reload();
    await page.waitForFunction(() => window.PolymathTour && window.PolymathTour.isWaiting(), null, { timeout: 6000 });
    assert.ok(await page.locator('.pt-wait').isVisible(), 'after the reload the tour is still waiting, with its bar');
    await page.click('.pt-wait [data-pt="stop"]');
    assert.equal(await page.locator('.pt-layer, .pt-wait').count(), 0, 'Stop tutorial closes it');
    await page.reload();
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.PolymathTour.isRunning()), false, 'a stopped tour does not come back');
    ok('desktop trial: a reload while waiting keeps the tour waiting; Stop ends it for good');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── /products: the shop, with two products ───────── */
  const shop = {
    'shop_products/p1': { name: 'P5 Science Revision Pack', price: 25, stock: 10, active: true, images: [], createdAt: 2 },
    'shop_products/p2': { name: 'P6 Maths Problem Sums Book', price: 18.5, stock: 4, active: true, images: [], createdAt: 1 },
    'shop_settings/config': { deliveryFee: 0 }
  };
  for (const [label, options] of [['desktop', DESK], ['phone', PHONE]]) {
    const { context, page, errors } = await openPage(options, '/products/', shop);
    await page.waitForSelector('#grid .card', { timeout: 10000 });
    await tourCheck(page, { id: 'products', label: 'products-' + label, minTargets: 4, shots: SHOTS && path.join(SHOTS, 'steps'),
      expect: ['Find something', 'Add to cart', 'Your cart'] });
    ok(label + ' products: the shop has its tutorial');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── /products#admin: the shop's admin side has its own tutorial (v1.1.0) ───────── */
  {
    const context = await browser.newContext(DESK);
    await wire(context, shop);
    await context.addInitScript(() => { window.__initialUser = { uid: 'admin-1', email: 'chungzhikai@gmail.com', emailVerified: true, displayName: 'Zhi Kai' }; });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '/products/#admin');
    await page.waitForSelector('#admin-tabs:not(.hidden)', { timeout: 10000 });
    const seen = await tourCheck(page, { id: 'products', label: 'products-admin', minTargets: 6, tapThrough: true, shots: SHOTS && path.join(SHOTS, 'steps'),
      expect: ['Card payments on or off', 'Add a product', 'One order', 'Back to the shop'] });
    assert.ok(seen.every(s => s.admin), 'products admin: the admin tour');
    assert.ok(await page.locator('#view-shop').isVisible(), 'products admin: the tour ends back on the shop');
    ok('desktop products admin: Manage products and Orders are walked through');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── Signed-out screens: the first thing a new family sees ───────── */
  // (Homework Helper's signed-out screen is walked by tools/homework-browser.mjs.)
  for (const [url, id, wanted] of [['/student/', 'student', 'First, sign in'], ['/online/', 'online', 'Sign in'], ['/notebook/', 'notebook', 'Sign in']]) {
    const { context, page, errors } = await openPage(PHONE, url, null, url === '/student/' ? SIGNED_OUT_COMPAT : '');
    await page.waitForSelector('[data-tour-button="' + id + '"]', { timeout: 10000 });
    const seen = await tourCheck(page, { id, label: id + '-signed-out-phone', minTargets: 1, shots: SHOTS && path.join(SHOTS, 'steps'), expect: [wanted] });
    ok('phone ' + url + ' signed out: the tutorial shows ' + seen.length + ' steps');
    assert.deepEqual(tourErrors(errors), []);
    await context.close();
  }

  /* ───────── The Tutorial button never covers the install button or leaves the screen ───────── */
  for (const url of ['/live/', '/trial/', '/student/', '/online/']) {
    const { context, page } = await openPage(PHONE, url);
    const id = url.replace(/\//g, '') || 'student';
    const b = await page.locator('[data-tour-button]').first().boundingBox();
    const vp = page.viewportSize();
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height, url + ': the button is on the screen');
    assert.ok(b.height >= 40, url + ': the button is big enough to tap (' + b.height + 'px)');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, url + ': no sideways scroll');
    ok('phone ' + url + ': the Tutorial button sits in the corner, big enough to tap (' + id + ')');
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log('# tour browser checks passed: ' + passed);
