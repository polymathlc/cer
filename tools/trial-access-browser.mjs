// 🎁 Free trial links (My Polymath v1.13.0, access gate v1.4.0), end to end in a real Chromium.
//
// The REAL server code (password-reset-function/functions/service.js + trial.js) answers the
// pages, on an in-memory stand-in of Firestore that the page's REST calls, the admin
// dashboard's (fake) Firestore SDK and the server all share. The stand-in Firestore REST API
// applies the same permissions as the live polymath-student-access-v1 rules (a student may
// only write their own form as "pending", and only over a pending / revoked record).
// Nothing real is touched.
//
//   1. An admin opens polymathlc.com.sg/student/#admin, picks Primary 5 + Math only, types a
//      note, taps "Make trial link": the link shows with Copy / WhatsApp, and in the list.
//   2. A signed-out parent opens the link: the sign-in card says "10-day free trial · Primary 5 ·
//      Math", offers Google or a new email account; the address bar loses the secret.
//   3. The parent makes an account; the gate asks only for the two names; "Start my free trial"
//      opens every app at once; the card says "Free trial · 10 days left"; the record is
//      approved with trialEndsAt 10 days ahead, written by the SERVER.
//   4. The admin list shows the family with its trial chip and the link "In free trial".
//   5. A second family opening the same link is told it has been used.
//   6. EXPIRY: the 10 days pass → the dashboard AND a stand-in Polymath app show "Your free
//      trial has ended", and the server turned the record into "revoked" at once.
//   7. EXPIRY: a trial nobody opens is ended by the server's sweep alone.
//   8. The parent sends the enrolment form from the ended screen → "Waiting for approval".
//   9. The admin taps Approve → a full student: the trial fields are gone, every app opens.
//
//   [PW=/path/to/playwright/index.mjs] [SHOTS=dir] node tools/trial-access-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createService, ResetError } = require('../password-reset-function/functions/service.js');
const T = require('../password-reset-function/functions/trial.js');
const shots = process.env.SHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });

async function loadPlaywright() {
  for (const candidate of [process.env.PW, 'playwright', '/opt/node-tools/node_modules/playwright/index.mjs', '/opt/npm-tools/node_modules/playwright/index.mjs', '/opt/node22/lib/node_modules/playwright/index.mjs'].filter(Boolean)) {
    try { return await import(candidate); } catch { /* next */ }
  }
  throw new Error('Playwright not found — set PW=/path/to/playwright/index.mjs');
}
const { chromium } = await loadPlaywright();

const SITE = 'https://polymathlc.com.sg';
const APPS = 'https://polymathlc.github.io';
const ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
const ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const DAY = 24 * 3600000;

/* ───────────── the shared stand-in database and accounts ───────────── */
const db = { studentAccess: new Map(), mail: new Map(), onlineMembers: new Map(), studentProfiles: new Map(), trialLinks: new Map(), limits: new Map() };
const users = new Map([
  ['adm1', { uid: 'adm1', email: 'chungzhikai@gmail.com', emailVerified: true, displayName: 'Zhi Kai', providerData: [{ providerId: 'google.com' }] }]
]);
const ADMIN = users.get('adm1');

/* ───────────── the REAL trial service on that database ───────────── */
const apply = (target, patch) => {
  Object.keys(patch).forEach(k => { if (patch[k] === T.DELETE) delete target[k]; else target[k] = patch[k]; });
  return target;
};
const service = createService({
  store: {
    async consume(quotas) {
      if (quotas.some(q => (db.limits.get(q.id) || 0) >= q.maximum)) throw new ResetError(429, 'too-many-requests');
      quotas.forEach(q => db.limits.set(q.id, (db.limits.get(q.id) || 0) + 1));
    },
    async trialCreateLink(id, row) { db.trialLinks.set(id, { ...row }); },
    async trialReadLink(id) { return db.trialLinks.has(id) ? { ...db.trialLinks.get(id), id } : null; },
    async trialUpdateLink(id, patch) { apply(db.trialLinks.get(id), patch); },
    async trialListLinks(max) { return [...db.trialLinks.entries()].map(([id, r]) => ({ ...r, id })).sort((a, b) => b.createdAt - a.createdAt).slice(0, max); },
    async trialAccountsFor(uids) { return Object.fromEntries(uids.map(uid => [uid, db.studentAccess.has(uid) ? { ...db.studentAccess.get(uid) } : null])); },
    async trialStart(id, uid, decide) {
      const row = db.trialLinks.has(id) ? { ...db.trialLinks.get(id), id } : null;
      const account = db.studentAccess.has(uid) ? { ...db.studentAccess.get(uid) } : null;
      const out = decide(row, account);
      if (!out || out.error) return out || { error: 'link-invalid' };
      db.studentAccess.set(uid, { ...out.access });
      apply(db.trialLinks.get(id), out.link);
      return { ok: true };
    },
    async trialEndAccount(uid, decide) {
      const account = db.studentAccess.has(uid) ? { ...db.studentAccess.get(uid) } : null;
      const patch = decide(account);
      if (!patch) return null;
      apply(db.studentAccess.get(uid), patch);
      if (db.onlineMembers.has(uid) && patch.status === 'revoked') Object.assign(db.onlineMembers.get(uid), { access: [], revoked: true, source: 'student-access' });
      return patch;
    },
    async trialDue(now, max) { return [...db.studentAccess.entries()].filter(([, r]) => r.trialDueAt != null && r.trialDueAt <= now).map(([uid]) => uid).slice(0, max); },
    async cleanup() { return 0; }
  },
  auth: {
    async verifyIdToken(idToken) {
      const uid = String(idToken).replace(/^tok-/, '').replace(/-+$/, '');
      const u = users.get(uid);
      if (!u) throw new Error('bad token');
      return { uid: u.uid, email: u.email, emailVerified: !!u.emailVerified };
    }
  }
});

/* ───────────── Firestore REST (what access-gate.js calls), with the live rules ───────────── */
function decode(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  throw new Error('value ' + JSON.stringify(v));
}
function encode(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'string') return { stringValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(encode) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, encode(v)])) } };
}
const FORM_FIELDS = ['uid', 'email', 'status', 'enrolled', 'parentName', 'parentEmail', 'childCount', 'children', 'submittedAt', 'app', 'submissions'];
function isOwnForm(uid, data) {
  const keys = Object.keys(data).sort();
  return keys.join() === [...FORM_FIELDS].sort().join() && data.uid === uid && data.status === 'pending' && data.enrolled === true
    && data.parentName.length >= 2 && /^[^@ ]+@[^@ ]+[.][^@ ]+$/.test(data.parentEmail)
    && data.childCount >= 1 && data.childCount <= 8 && data.children.length === data.childCount;
}
const json = (status, body) => ({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const refused = [];
function firestoreAnswer(request) {
  const url = new URL(request.url());
  const method = request.method();
  if (method === 'OPTIONS') return { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH' } };
  const rest = decodeURIComponent(url.pathname.slice('/v1/projects/mathgen--app/databases/(default)/documents/'.length));
  const who = users.get((request.headers().authorization || '').replace(/^Bearer tok-/, '').replace(/-+$/, '')) || null;
  const isAdmin = !!(who && who.emailVerified && ADMINS.includes(who.email));
  const [collection, id] = rest.split('/');
  if (collection === 'studentAccess') {
    if (method === 'GET') {
      if (id === 'protection-probe' && !who) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      if (!who || (who.uid !== id && !isAdmin)) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      return db.studentAccess.has(id) ? json(200, { fields: encode(db.studentAccess.get(id)).mapValue.fields }) : json(404, { error: { status: 'NOT_FOUND' } });
    }
    if (method === 'PATCH') {
      const data = decode({ mapValue: JSON.parse(request.postData()) });
      const existing = db.studentAccess.get(id);
      const ok = isAdmin || (who && who.uid === id && isOwnForm(id, data) && (!existing || ['pending', 'revoked'].includes(existing.status)));
      if (!ok) { refused.push({ id, status: data.status }); return json(403, { error: { status: 'PERMISSION_DENIED' } }); }
      db.studentAccess.set(id, data);
      return json(200, { fields: encode(data).mapValue.fields });
    }
  }
  if (rest === 'mail' && method === 'POST') {
    const mailId = url.searchParams.get('documentId');
    db.mail.set(mailId, decode({ mapValue: JSON.parse(request.postData()) }));
    return json(200, {});
  }
  return json(404, { error: { status: 'NOT_FOUND' } });
}

/* ───────────── the endpoint ───────────── */
function callService(request) {
  if (request.method() === 'OPTIONS') return Promise.resolve({ status: 204, headers: { 'access-control-allow-origin': request.headers().origin || '*', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'POST, OPTIONS' }, body: '' });
  const origin = request.headers().origin;
  return new Promise(resolve => {
    const headers = {};
    const res = {
      code: 200,
      set(k, v) { headers[k.toLowerCase()] = v; return this; },
      status(c) { this.code = c; return this; },
      json(payload) { resolve({ status: this.code, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(payload) }); },
      send(payload) { resolve({ status: this.code, headers, body: String(payload || '') }); }
    };
    let body = null;
    try { body = JSON.parse(request.postData() || 'null'); } catch { body = null; }
    const reqHeaders = { origin, 'content-type': request.headers()['content-type'] || '' };
    service.handler({ method: request.method(), body, ip: '203.0.113.' + (1 + (users.size % 200)), rawBody: Buffer.from(request.postData() || ''), get: k => reqHeaders[k.toLowerCase()] }, res);
  });
}

/* ───────────── the fake Firebase SDK (auth from localStorage; admin Firestore via /__db) ───────────── */
const FAKE_AUTH_CORE = `
  function fakeUser() {
    try { var raw = localStorage.getItem('fake-user'); if (!raw) return null; var u = JSON.parse(raw);
      u.isAnonymous = false; u.getIdToken = function () { return Promise.resolve(('tok-' + u.uid).padEnd(160, '-')); }; u.reload = function () { return Promise.resolve(); }; return u; } catch (e) { return null; }
  }
  var authListeners = [];
  function tell() { var u = fakeUser(); authListeners.forEach(function (fn) { fn(u); }); }
  var authObject = {
    get currentUser() { return fakeUser(); },
    onAuthStateChanged: function (fn) { authListeners.push(fn); setTimeout(function () { fn(fakeUser()); }, 30); return function () {}; },
    signOut: function () { localStorage.removeItem('fake-user'); tell(); return Promise.resolve(); },
    signInWithPopup: function () { return Promise.resolve(); }, signInWithRedirect: function () { return Promise.resolve(); },
    signInWithEmailAndPassword: function () { return Promise.reject({ code: 'auth/invalid-credential' }); },
    createUserWithEmailAndPassword: function (email, password) {
      return fetch('${SITE}/__auth/create', { method: 'POST', body: JSON.stringify({ email: email, password: password }) })
        .then(function (r) { return r.json(); })
        .then(function (out) {
          if (out.error) throw { code: out.error };
          localStorage.setItem('fake-user', JSON.stringify(out.user));
          setTimeout(tell, 10);
          return { user: fakeUser() };
        });
    }
  };`;
const FAKE_COMPAT_APP = `(function () {
  ${FAKE_AUTH_CORE}
  var apps = [];
  function GoogleAuthProvider() {} GoogleAuthProvider.prototype.setCustomParameters = function () {};
  var auth = function () { return authObject; }; auth.GoogleAuthProvider = GoogleAuthProvider;
  function call(op, body) { return fetch('${SITE}/__db/' + op, { method: 'POST', body: JSON.stringify(body || {}) }).then(function (r) { return r.json(); }); }
  function firestore() {
    return { collection: function (name) {
      return {
        onSnapshot: function (next) {
          var stop = false;
          (function tick() { if (stop) return; call('list', { collection: name }).then(function (docs) {
            next({ docs: docs.map(function (d) { return { id: d.id, data: function () { return d.data; } }; }) });
            setTimeout(tick, 300); }); })();
          return function () { stop = true; };
        },
        doc: function (id) { return {
          get: function () { return call('get', { collection: name, id: id }).then(function (d) { return { exists: d.exists, data: function () { return d.data; } }; }); },
          update: function (data) { return call('update', { collection: name, id: id, data: data }); },
          set: function (data, options) { return call(options && options.merge ? 'update' : 'set', { collection: name, id: id, data: data }); },
          delete: function () { return call('delete', { collection: name, id: id }); }
        }; }
      };
    } };
  }
  firestore.FieldValue = { serverTimestamp: function () { return '__now__'; }, delete: function () { return '__delete__'; } };
  window.firebase = { apps: apps, initializeApp: function (c) { apps.push({ name: '[DEFAULT]', options: c }); return apps[0]; }, auth: auth, firestore: firestore };
})();`;

function standInApp(name) {
  const subject = name === 'math' ? 'math' : name === 'cer' ? 'science' : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title></head>
    <body><h1 id="appTitle">The ${name} app</h1><p id="who">…</p>
    <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
    <script>firebase.initializeApp({ projectId: 'mathgen--app' }); firebase.auth().onAuthStateChanged(function (u) { document.getElementById('who').textContent = u ? u.email : 'signed out'; });</script>
    <script defer src="${APPS}/cer/student/access-gate.js?v=1.4.0" data-app="${name}"${subject ? ` data-subject="${subject}"` : ''}></script></body></html>`;
}
function fileAnswer(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { status: 404, body: 'missing' };
  return { status: 200, headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }, body: fs.readFileSync(file) };
}
let nextUid = 0;
async function route(r) {
  const request = r.request();
  const url = new URL(request.url());
  if (url.href.split('?')[0] === ENDPOINT) return r.fulfill(await callService(request));
  if (url.origin === 'https://firestore.googleapis.com') return r.fulfill(firestoreAnswer(request));
  if (url.href.startsWith('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')) return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: FAKE_COMPAT_APP });
  if (url.href.startsWith('https://www.gstatic.com/firebasejs/')) return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: '/* part of the fake compat SDK */' });
  if (url.origin === SITE && url.pathname === '/__auth/create') {
    const body = JSON.parse(request.postData() || '{}');
    const email = String(body.email || '').toLowerCase();
    if ([...users.values()].some(u => u.email === email)) return r.fulfill(json(200, { error: 'auth/email-already-in-use' }));
    const user = { uid: 'par' + (++nextUid), email, emailVerified: false, displayName: '', providerData: [{ providerId: 'password' }] };
    users.set(user.uid, user);
    return r.fulfill(json(200, { user }));
  }
  if (url.origin === SITE && url.pathname.startsWith('/__db/')) {
    const op = url.pathname.slice(6), body = JSON.parse(request.postData() || '{}');
    const store = db[body.collection] || (db[body.collection] = new Map());
    const now = v => (v === '__now__' ? new Date().toISOString() : v);
    const clean = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, now(v)]));
    if (op === 'list') return r.fulfill(json(200, [...store.entries()].map(([id, data]) => ({ id, data }))));
    if (op === 'get') return r.fulfill(json(200, { exists: store.has(body.id), data: store.get(body.id) || null }));
    if (op === 'update') {
      const merged = { ...(store.get(body.id) || {}), ...clean(body.data) };
      for (const key of Object.keys(merged)) if (merged[key] === '__delete__') delete merged[key];
      store.set(body.id, merged);
    }
    if (op === 'set') store.set(body.id, Object.fromEntries(Object.entries(clean(body.data)).filter(([, v]) => v !== '__delete__')));
    if (op === 'delete') store.delete(body.id);
    return r.fulfill(json(200, {}));
  }
  if (url.origin === SITE && (url.pathname.startsWith('/student/') || url.pathname.startsWith('/assets/'))) return r.fulfill(fileAnswer(path.join(repoRoot, url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname)));
  if (url.origin === APPS && url.pathname.startsWith('/cer/student/')) return r.fulfill(fileAnswer(path.join(repoRoot, url.pathname.slice(4))));
  if (url.origin === APPS) return r.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: standInApp(url.pathname.split('/')[1]) });
  return r.abort();
}

/* ───────────── helpers ───────────── */
const browser = await chromium.launch();
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log('✓ ' + name); }
async function newPage(who, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: 'block' });
  await context.route('**/*', route);
  await context.addInitScript(user => { if (user && !localStorage.getItem('fake-user')) localStorage.setItem('fake-user', JSON.stringify(user)); }, who || null);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, errors };
}
const gateText = page => page.evaluate(() => {
  const host = document.getElementById('polymath-access-gate');
  return host && host.isConnected && host.shadowRoot ? host.shadowRoot.textContent : '';
});
async function waitGate(page, text, timeout = 8000) {
  await page.waitForFunction(t => {
    const host = document.getElementById('polymath-access-gate');
    return !!(host && host.isConnected && host.shadowRoot && host.shadowRoot.textContent.includes(t));
  }, text, { timeout });
}
async function waitNoGate(page, timeout = 8000) {
  await page.waitForFunction(() => { const h = document.getElementById('polymath-access-gate'); return !h || !h.isConnected; }, null, { timeout });
}
const inGate = (page, selector) => page.locator('#polymath-access-gate').locator(selector);
async function shot(page, name) { if (!shots) return; await page.waitForTimeout(600); await page.screenshot({ path: path.join(shots, name + '.png') }); }

/* ───────────── the walk-through ───────────── */
let link = null;
let parent = null;

await step('1. an admin makes a Primary 5 Math trial link at /student/#admin', async () => {
  const { page, context, errors } = await newPage(ADMIN);
  await page.goto(SITE + '/student/#admin');
  const panel = page.locator('#trialPanel');
  await panel.getByText('Free trial links').waitFor();
  await panel.getByText("No trial links yet.").waitFor();
  await panel.getByRole('button', { name: '🎁 Make trial link' }).click();
  await panel.getByText('Please choose a level.').waitFor();
  await panel.locator('[name="trialLevel"]').selectOption('P5');
  await panel.locator('[name="trialSubject"]').selectOption('math');
  await panel.locator('[name="trialNote"]').fill('Mrs Lim, walk-in Saturday');
  await panel.getByRole('button', { name: '🎁 Make trial link' }).click();
  await panel.getByText('New link: Primary 5 · Math only').waitFor();
  link = await panel.locator('#trialFresh input').inputValue();
  assert.match(link, /^https:\/\/polymathlc\.com\.sg\/student\/#trial=[A-Za-z0-9_-]{43}$/);
  const wa = await panel.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href');
  assert.ok(wa.startsWith('https://wa.me/?text=') && decodeURIComponent(wa).includes(link) && decodeURIComponent(wa).includes('10-day free trial'));
  await panel.locator('.trial-links').getByText('Not used yet').waitFor();
  await panel.locator('.trial-links').getByText('Mrs Lim, walk-in Saturday').waitFor();
  assert.equal(db.trialLinks.size, 1);
  const row = [...db.trialLinks.values()][0];
  assert.equal(row.level, 'P5'); assert.equal(row.subject, 'math'); assert.equal(row.createdBy, 'chungzhikai@gmail.com');
  await shot(page, 'admin-trial-link');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('2. a signed-out parent opens the link: the card says what it opens, and the secret leaves the address bar', async () => {
  const { page, context, errors } = await newPage(null, { width: 390, height: 844 });
  await page.goto(link);
  const card = page.locator('#accountCard');
  await card.getByText('10-day free trial').waitFor();
  await card.getByText('Primary 5 · Math.').waitFor();
  await card.getByRole('button', { name: 'Continue with Google' }).waitFor();
  await page.waitForFunction(() => !location.hash.includes('trial='));
  await shot(page, 'parent-trial-card');
  // 3. A new email account, then the gate asks for the two names only.
  await card.getByRole('button', { name: 'Make an account with my email' }).click();
  await card.locator('[name="newEmail"]').fill('lim.family@yahoo.com');
  await card.locator('[name="newPass"]').fill('short');
  await card.getByRole('button', { name: 'Make my account' }).click();
  await card.getByText('at least 8 letters').waitFor();
  await card.locator('[name="newPass"]').fill('sunflower26');
  await card.getByRole('button', { name: 'Make my account' }).click();
  await waitGate(page, 'Start your free trial');
  await waitGate(page, 'Primary 5 · Math');
  assert.ok(!(await gateText(page)).includes('Confirm your email'), 'a trial needs no confirmation email');
  await shot(page, 'parent-trial-start');
  await inGate(page, '[name="trialParent"]').fill('Grace Lim');
  await inGate(page, '[name="trialChild"]').fill('Ethan Lim');
  await inGate(page, 'button[type="submit"]').click();
  await waitNoGate(page);
  await card.getByText('Free trial · 10 days left').waitFor();
  await card.getByText('Every app is open until').waitFor();
  parent = [...users.values()].find(u => u.email === 'lim.family@yahoo.com');
  const record = db.studentAccess.get(parent.uid);
  assert.equal(record.status, 'approved');
  assert.equal(record.trial, true);
  assert.ok(Math.abs(record.trialEndsAt - (Date.now() + 10 * DAY)) < 60000, 'ends 10 days from now');
  assert.deepEqual(record.children, [{ name: 'Ethan Lim', level: 'P5', subjects: 'math' }]);
  assert.equal(record.parentName, 'Grace Lim');
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-trial-link-v1')), null, 'the used link is forgotten on the device');
  await shot(page, 'parent-in-trial');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('3. the same parent in another Polymath app (Math) is let straight in', async () => {
  const { page, context } = await newPage(parent);
  await page.goto(APPS + '/math/');
  await page.locator('#who', { hasText: 'lim.family@yahoo.com' }).waitFor();
  await waitNoGate(page);
  await page.waitForTimeout(800);
  assert.equal(await gateText(page), '', 'no pop-up during the trial');
  await context.close();
});

await step('4. the admin list shows the family with its trial chip, and the link "In free trial"', async () => {
  const { page, context, errors } = await newPage(ADMIN);
  await page.goto(SITE + '/student/#admin');
  await page.locator('.filter-chip', { hasText: 'Approved' }).click();
  await page.getByText('🎁 Free trial · 10 days left').waitFor();
  await page.getByRole('button', { name: '✓ Make a full student' }).waitFor();
  await page.locator('#trialPanel .trial-links').getByText('In free trial').waitFor();
  await page.locator('#trialPanel .trial-links').getByText('Ethan Lim').waitFor();
  await shot(page, 'admin-in-trial');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('5. a second family opening the same link is told it has been used', async () => {
  const { page, context } = await newPage(null);
  await page.goto(link);
  await page.locator('#accountCard').getByText('This trial link cannot be used').waitFor();
  await page.locator('#accountCard').getByText('already been used').waitFor();
  await context.close();
});

await step('6. EXPIRY: after 10 days every app shows "Your free trial has ended" and the server ends it at once', async () => {
  // The clock: the trial's 10 days are over (the record says so).
  const record = db.studentAccess.get(parent.uid);
  record.trialEndsAt = Date.now() - 60000;
  record.trialDueAt = record.trialEndsAt;
  const { page, context, errors } = await newPage(parent, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await waitGate(page, 'Your free trial has ended');
  await waitGate(page, 'Ethan');
  await page.waitForFunction(() => true);
  for (let i = 0; i < 40 && db.studentAccess.get(parent.uid).status !== 'revoked'; i++) await page.waitForTimeout(100);
  assert.equal(db.studentAccess.get(parent.uid).status, 'revoked', 'the server ended it (trial-expire), not just the page');
  assert.equal(db.studentAccess.get(parent.uid).trialEnded, true);
  assert.equal('trialDueAt' in db.studentAccess.get(parent.uid), false);
  await page.locator('#accountCard').getByText('Free trial ended').waitFor();
  await shot(page, 'parent-trial-ended');
  // Another app is closed too.
  await page.goto(APPS + '/math/');
  await waitGate(page, 'Your free trial has ended');
  // The browser cannot reopen it itself: writing "approved" is refused by the rules.
  const answer = await page.evaluate(async uid => {
    const r = await fetch('https://firestore.googleapis.com/v1/projects/mathgen--app/databases/(default)/documents/studentAccess/' + uid, {
      method: 'PATCH', headers: { Authorization: 'Bearer ' + ('tok-' + uid).padEnd(160, '-'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { status: { stringValue: 'approved' } } }) });
    return r.status;
  }, parent.uid);
  assert.equal(answer, 403);
  assert.equal(db.studentAccess.get(parent.uid).status, 'revoked');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('7. EXPIRY: a trial nobody opens again is ended by the server\'s sweep alone', async () => {
  const quiet = { uid: 'quiet1', email: 'quiet.parent@gmail.com', emailVerified: true, providerData: [{ providerId: 'google.com' }] };
  users.set(quiet.uid, quiet);
  const made = await service.trial.create({ idToken: 'tok-adm1'.padEnd(160, '-'), level: 'P4', subject: 'science', note: 'quiet family' });
  const secret = made.link.link.split('#trial=')[1];
  assert.equal((await service.trial.start({ token: secret, idToken: 'tok-quiet1'.padEnd(160, '-'), parentName: 'Quiet Parent', childName: 'Quiet Kid' }, '198.51.100.7')).ok, true);
  db.onlineMembers.set('quiet1', { access: [{ level: 'P4', subjects: ['science'] }], source: 'student-access' });
  assert.deepEqual(await service.trial.sweep(), { checked: 0, ended: 0 }, 'not before its end');
  db.studentAccess.get('quiet1').trialDueAt = Date.now() - 1000;
  db.studentAccess.get('quiet1').trialEndsAt = Date.now() - 1000;
  assert.deepEqual(await service.trial.sweep(), { checked: 1, ended: 1 });
  assert.equal(db.studentAccess.get('quiet1').status, 'revoked');
  assert.equal(db.onlineMembers.get('quiet1').revoked, true, 'its worksheets portal row is closed too');
});

await step('8. from the ended screen the parent sends the enrolment form → waiting for approval', async () => {
  const { page, context, errors } = await newPage(parent, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await waitGate(page, 'Your free trial has ended');
  await inGate(page, '[data-action="trial-enrol"]').click();
  await waitGate(page, 'Enrol after your free trial');
  await inGate(page, '[name="enrolled"]').check();
  assert.equal(await inGate(page, '[name="parentName"]').inputValue(), 'Grace Lim', 'the names carry over');
  assert.equal(await inGate(page, '[name="child0name"]').inputValue(), 'Ethan Lim');
  await inGate(page, 'input[name="child0subjects"][value="both"]').check();
  await inGate(page, 'button[type="submit"]').click();
  await waitGate(page, 'Waiting for approval');
  assert.equal(db.studentAccess.get(parent.uid).status, 'pending');
  assert.equal(db.studentAccess.get(parent.uid).trial, undefined, 'the form replaced the trial record');
  assert.equal(db.mail.size, 1, 'the centre is told');
  await shot(page, 'parent-enrol-waiting');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('9. the admin approves: a full student, and the sweep leaves it alone', async () => {
  const { page, context, errors } = await newPage(ADMIN);
  await page.goto(SITE + '/student/#admin');
  await page.locator('.filter-chip', { hasText: 'Paused' }).click();
  // the quiet family (trial ended) → Approve makes it a full student
  const card = page.locator('[data-record="quiet1"]');
  await card.locator('.record-trial').getByText('Free trial ended').waitFor();
  await card.getByText('Paused by the end of the free trial').waitFor();
  await shot(page, 'admin-trial-ended');
  await card.getByRole('button', { name: '✓ Approve' }).click();
  for (let i = 0; i < 40 && db.studentAccess.get('quiet1').status !== 'approved'; i++) await page.waitForTimeout(100);
  const record = db.studentAccess.get('quiet1');
  assert.equal(record.status, 'approved');
  for (const k of ['trial', 'trialEndsAt', 'trialDueAt', 'trialEnded']) assert.equal(k in record, false, k + ' removed');
  assert.deepEqual(await service.trial.sweep(), { checked: 0, ended: 0 });
  await page.locator('#trialPanel .trial-links').getByText('Now a full student').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  const student = await newPage(users.get('quiet1'));
  await student.page.goto(SITE + '/student/');
  await student.page.locator('#accountCard').getByText('✓ Approved').waitFor();
  assert.equal(await gateText(student.page), '');
  await student.context.close();
});

await browser.close();
assert.deepEqual(refused, [{ id: parent.uid, status: 'approved' }], 'the only refused write was the self-approval attempt');
console.log(`\nAll ${passed} free trial browser checks passed.`);
