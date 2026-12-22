// 🔐 Student access approval, in a real Chromium, on stand-ins for GitHub Pages, Firebase Auth and Firestore.
//
//   https://polymathlc.com.sg/student/…       this repository's student/ folder (the dashboard, the gate)
//   https://polymathlc.github.io/cer/…        this repository (Science, Worksheets …)
//   https://polymathlc.github.io/<app>/       a stand-in app page that signs in like that app does:
//                                              "compat" (window.firebase, like Answer Keys / Study Buddy / Rewards)
//                                              or "modular" (11.10.0 ES modules, like Math / English / Chinese)
//   https://www.gstatic.com/firebasejs/…      a fake Firebase SDK: auth from localStorage, Firestore from the
//                                              stand-in below (so the admin dashboard sees what the gate wrote)
//   https://firestore.googleapis.com/…        a stand-in Firestore REST API that applies the SAME permissions as
//                                              tools/student-access-rules.mjs (own record only; only "pending";
//                                              admins approve) — or, before the rules are "published", the open catch-all
//
// Then it does what a family and the centre do:
//   1. before the rules are published, a signed-in student sees NO pop-up (nothing collected, nothing blocked);
//   2. after: a new student in a compat app gets the pop-up; an empty form names every missing answer;
//      two children are filled in → "Waiting for approval"; the record and the centre's email are written;
//   3. taking the pop-up out of the page puts it straight back;
//   4. the same account in a MODULAR app (polymathlc.github.io/math/) is blocked too, with the same screen;
//   5. a staff account and a signed-out visitor see no pop-up;
//   6. an admin opens polymathlc.com.sg/student/#admin, sees the request, approves it;
//   7. the waiting student's app unlocks by itself; the approval is remembered on the device;
//   8. the admin pauses access → the student is blocked again and may update the details and ask again.
//
//   PW=/path/to/playwright/index.mjs node tools/student-access-browser.mjs
//   ACCESS_SCREENSHOTS=artifacts/student-access saves pictures of the pop-up and the admin dashboard.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.ACCESS_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });

async function loadPlaywright() {
  const candidates = [process.env.PW, 'playwright', '/opt/npm-tools/node_modules/playwright/index.mjs', '/opt/node22/lib/node_modules/playwright/index.mjs'].filter(Boolean);
  for (const candidate of candidates) {
    try { return await import(candidate); } catch (error) { /* try the next one */ }
  }
  throw new Error('Playwright not found — set PW=/path/to/playwright/index.mjs');
}
const { chromium } = await loadPlaywright();

const SITE = 'https://polymathlc.com.sg';
const APPS = 'https://polymathlc.github.io';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/mathgen--app/databases/(default)/documents';
const ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

/* ───────────── the stand-in database (shared by REST and the fake SDK) ───────────── */
const db = { studentAccess: new Map(), mail: new Map(), onlineMembers: new Map(), protectedRules: false,
  // The Ans Key app's roster: Wei Ming's own old pick there was P4 Maths (My Polymath v1.9.0 corrects it).
  studentProfiles: new Map([['stu1', { name: 'Wei Ming', level: 'P4', subject: 'math', lsChangesUsed: 1, days: ['Monday'] }]]) };
const USERS = {
  student: { uid: 'stu1', email: 'tan.kid@gmail.com', emailVerified: true, displayName: 'Tan Kid' },
  staff: { uid: 'staff1', email: 'elsielcr@gmail.com', emailVerified: true, displayName: 'Elsie' },
  admin: { uid: 'adm1', email: 'chungzhikai@gmail.com', emailVerified: true, displayName: 'Zhi Kai' },
  science: { uid: 'sci1', email: 'goh.family@gmail.com', emailVerified: true, displayName: 'Goh Family' }
};
const byUid = Object.fromEntries(Object.values(USERS).map(u => [u.uid, u]));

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

function firestoreAnswer(request) {
  const url = new URL(request.url());
  const method = request.method();
  if (method === 'OPTIONS') return { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH' } };
  const rest = decodeURIComponent(url.pathname.slice('/v1/projects/mathgen--app/databases/(default)/documents/'.length));
  const auth = (request.headers().authorization || '').replace(/^Bearer tok-/, '');
  const who = byUid[auth] || null;
  const isAdmin = !!(who && who.emailVerified && ADMINS.includes(who.email));
  const [collection, id] = rest.split('/');
  if (id && /^__.*__$/.test(id)) return json(400, { error: { status: 'INVALID_ARGUMENT', message: 'Resource id is reserved' } });   // like real Firestore
  if (collection === 'studentAccess') {
    if (!db.protectedRules) {   // the open catch-all: anybody reads anything
      return db.studentAccess.has(id) ? json(200, { fields: encode(db.studentAccess.get(id)).mapValue.fields }) : json(404, { error: { status: 'NOT_FOUND' } });
    }
    if (method === 'GET') {
      if (!who || (who.uid !== id && !isAdmin)) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      return db.studentAccess.has(id) ? json(200, { fields: encode(db.studentAccess.get(id)).mapValue.fields }) : json(404, { error: { status: 'NOT_FOUND' } });
    }
    if (method === 'PATCH') {
      const data = decode({ mapValue: JSON.parse(request.postData()) });
      const existing = db.studentAccess.get(id);
      const ok = isAdmin || (who && who.uid === id && isOwnForm(id, data) && (!existing || ['pending', 'revoked'].includes(existing.status)));
      if (!ok) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      db.studentAccess.set(id, data);
      return json(200, { fields: encode(data).mapValue.fields });
    }
  }
  if (rest === 'mail' && method === 'POST') {
    const id = url.searchParams.get('documentId');
    const data = decode({ mapValue: JSON.parse(request.postData()) });
    const ok = who && new RegExp('^polymath-access-' + who.uid + '-[1-9]$').test(id)
      && JSON.stringify(data.to) === '["admin@polymathlc.com.sg"]' && JSON.stringify(data.cc) === '["support@polymathlc.com.sg"]';
    if (!ok) return json(403, { error: { status: 'PERMISSION_DENIED' } });
    if (db.mail.has(id)) return json(409, { error: { status: 'ALREADY_EXISTS' } });
    db.mail.set(id, data);
    return json(200, {});
  }
  return json(404, { error: { status: 'NOT_FOUND' } });
}

/* ───────────── the fake Firebase SDKs ───────────── */
// Auth: the signed-in user is whatever the test put in localStorage['fake-user'].
const FAKE_AUTH_CORE = `
  function fakeUser() {
    try { var raw = localStorage.getItem('fake-user'); if (!raw) return null; var u = JSON.parse(raw);
      u.isAnonymous = false; u.getIdToken = function () { return Promise.resolve('tok-' + u.uid); }; return u; } catch (e) { return null; }
  }
  var authListeners = [];
  var authObject = {
    get currentUser() { return fakeUser(); },
    onAuthStateChanged: function (fn) { authListeners.push(fn); setTimeout(function () { fn(fakeUser()); }, 30); return function () {}; },
    signOut: function () { localStorage.removeItem('fake-user'); authListeners.forEach(function (fn) { fn(null); }); return Promise.resolve(); },
    signInWithPopup: function () { return Promise.resolve(); }, signInWithRedirect: function () { return Promise.resolve(); },
    signInWithEmailAndPassword: function () { return Promise.reject({ code: 'auth/invalid-credential' }); }
  };`;
const FAKE_COMPAT_APP = `(function () {
  ${FAKE_AUTH_CORE}
  var apps = [];
  function GoogleAuthProvider() {} GoogleAuthProvider.prototype.setCustomParameters = function () {};
  var auth = function () { return authObject; }; auth.GoogleAuthProvider = GoogleAuthProvider;
  // The admin dashboard's Firestore: reads/writes the test's database over a private channel.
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
const FAKE_MODULAR_APP = `var apps = [];
export function getApps() { return apps.slice(); }
export function initializeApp(c, name) { var a = { name: name || '[DEFAULT]', options: c }; apps.push(a); return a; }`;
const FAKE_MODULAR_AUTH = `${FAKE_AUTH_CORE}
export function getAuth() { return authObject; }
export function onAuthStateChanged(auth, fn) { return auth.onAuthStateChanged(fn); }
export function signOut(auth) { return auth.signOut(); }`;

function standInApp(name, kind) {
  // The Math app and the Science app (cer) belong to one subject each; the rest to none.
  const subject = name === 'math' ? 'math' : name === 'cer' ? 'science' : '';
  const gate = `<script defer src="${APPS}/cer/student/access-gate.js?v=1.3.0" data-app="${name}"${subject ? ` data-subject="${subject}"` : ''}></script>`;
  const signIn = kind === 'compat'
    ? `<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
       <script>firebase.initializeApp({ projectId: 'mathgen--app' }); firebase.auth().onAuthStateChanged(function (u) { document.getElementById('who').textContent = u ? u.email : 'signed out'; });</script>`
    : `<script type="module">
         import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
         import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
         const app = initializeApp({ projectId: 'mathgen--app' }); const auth = getAuth(app);
         onAuthStateChanged(auth, u => { document.getElementById('who').textContent = u ? u.email : 'signed out'; });
       </script>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title></head>
    <body><h1 id="appTitle">The ${name} app</h1><p id="who">…</p><button id="appButton" onclick="window.__clicked=(window.__clicked||0)+1">Practise</button>${signIn}${gate}</body></html>`;
}

function fileAnswer(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { status: 404, body: 'missing' };
  return { status: 200, headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }, body: fs.readFileSync(file) };
}

async function route(r) {
  const request = r.request();
  const url = new URL(request.url());
  if (url.origin === 'https://firestore.googleapis.com') return r.fulfill(firestoreAnswer(request));
  if (url.href.startsWith('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')) return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: FAKE_COMPAT_APP });
  if (url.href.startsWith('https://www.gstatic.com/firebasejs/10.12.2/')) return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: '/* part of the fake compat SDK */' });
  if (url.href === 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js') return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }, body: FAKE_MODULAR_APP });
  if (url.href === 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js') return r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }, body: FAKE_MODULAR_AUTH });
  if (url.origin === SITE && url.pathname.startsWith('/__db/')) {
    const op = url.pathname.slice(6), body = JSON.parse(request.postData() || '{}');
    const store = db[body.collection];
    const now = v => (v === '__now__' ? new Date().toISOString() : v);
    const clean = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, now(v)]));
    if (op === 'list') return r.fulfill(json(200, [...store.entries()].map(([id, data]) => ({ id, data }))));
    if (op === 'get') return r.fulfill(json(200, { exists: store.has(body.id), data: store.get(body.id) || null }));
    if (op === 'update') {
      const merged = { ...(store.get(body.id) || {}), ...clean(body.data) };
      for (const key of Object.keys(merged)) if (merged[key] === '__delete__') delete merged[key];
      store.set(body.id, merged);
    }
    if (op === 'set') store.set(body.id, clean(body.data));
    if (op === 'delete') store.delete(body.id);
    return r.fulfill(json(200, {}));
  }
  if (url.origin === SITE && (url.pathname.startsWith('/student/') || url.pathname.startsWith('/assets/branding/'))) return r.fulfill(fileAnswer(path.join(repoRoot, url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname)));
  if (url.origin === APPS && url.pathname.startsWith('/cer/student/')) return r.fulfill(fileAnswer(path.join(repoRoot, url.pathname.slice(4))));
  if (url.origin === APPS) {
    const name = url.pathname.split('/')[1];
    const kind = ['math', 'english', 'chinese'].includes(name) ? 'modular' : 'compat';
    return r.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: standInApp(name, kind) });
  }
  return r.abort();
}

/* ───────────── helpers ───────────── */
const browser = await chromium.launch();
let failures = 0;
async function step(name, fn) {
  try { await fn(); console.log('✓ ' + name); }
  catch (error) { failures++; console.log('✗ ' + name + '\n   ' + String(error && error.stack || error).split('\n').slice(0, 6).join('\n   ')); }
}
async function newPage(who, viewport = { width: 1280, height: 860 }) {
  // No service workers: My Polymath's offline worker would answer a reload outside the test's routes.
  const context = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: 'block' });
  await context.route('**/*', route);
  await context.addInitScript(user => { if (user) localStorage.setItem('fake-user', JSON.stringify(user)); }, who || null);
  const page = await context.newPage();
  page.on('pageerror', error => console.log('   [page error] ' + error.message));
  return page;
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
  await page.waitForFunction(() => {
    const host = document.getElementById('polymath-access-gate');
    return !(host && host.isConnected) && window.PolymathAccess && ['approved', 'staff', 'idle', 'inactive', 'guest', 'pass'].includes(window.PolymathAccess.state.phase);
  }, null, { timeout });
}
const inGate = (page, selector) => page.locator('#polymath-access-gate').locator(selector);

/* ───────────── 1. before the rules are published ───────────── */
await step('before the rules are published the gate stays off: no pop-up, nothing collected', async () => {
  db.protectedRules = false;
  const page = await newPage(USERS.student);
  await page.goto(APPS + '/tutor/');
  await page.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase === 'inactive', null, { timeout: 8000 });
  assert.equal(await page.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false);
  assert.equal(db.studentAccess.size, 0);
  await page.context().close();
});

db.protectedRules = true;

/* ───────────── 1b. a child who tapped their name (Ans Key 👋 Guest, PIN, personal link) ───────────── */
for (const uid of ['office-fam42-kid7', 'guest-20261210-0123456789ab']) {
  await step('a centre pass (' + uid + ') opens the app at once: no sign-up pop-up, no record, no email', async () => {
    const before = db.studentAccess.size;
    const mails = db.mail.size;
    const page = await newPage({ uid, email: null, emailVerified: false, providerData: [] }, { width: 390, height: 844 });
    await page.goto(APPS + '/tutor/');
    await page.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase === 'pass', null, { timeout: 8000 });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false, 'no pop-up, not even for a frame');
    assert.equal(await page.evaluate(() => document.body.hasAttribute('inert')), false, 'the app is usable');
    assert.equal(db.studentAccess.size, before);
    assert.equal(db.mail.size, mails);
    await page.context().close();
  });
}

/* ───────────── 2. a new student in a compat app ───────────── */
let studentPage;
await step('a new student in Study Buddy (compat sign-in) gets the enrolment pop-up and cannot reach the app', async () => {
  studentPage = await newPage(USERS.student, { width: 390, height: 844 });
  await studentPage.goto(APPS + '/tutor/');
  await waitGate(studentPage, 'Please confirm your enrolment');
  const text = await gateText(studentPage);
  assert.match(text, /tan\.kid@gmail\.com/);
  assert.match(text, /Math only/); assert.match(text, /Science only/); assert.match(text, /Both Math and Science/);
  assert.equal(await studentPage.evaluate(() => document.body.hasAttribute('inert')), true, 'the app behind is inert');
  await studentPage.locator('#appButton').click({ force: true, timeout: 1500 }).catch(() => {});
  assert.equal(await studentPage.evaluate(() => window.__clicked || 0), 0, 'the app\'s own buttons do nothing');
  if (shots) await studentPage.screenshot({ path: path.join(shots, 'popup-phone.png'), fullPage: false });
});

await step('an empty form names every missing answer and writes nothing', async () => {
  assert.equal(await inGate(studentPage, 'input[name="parentEmail"]').inputValue(), 'tan.kid@gmail.com', 'the account\'s own email is offered');
  await inGate(studentPage, 'input[name="parentName"]').fill('');
  await inGate(studentPage, 'input[name="parentEmail"]').fill('');
  await inGate(studentPage, 'button[type="submit"]').click();
  const text = await gateText(studentPage);
  assert.match(text, /still enrolled/);
  assert.match(text, /parent's full name/i);
  assert.match(text, /email address/);
  assert.match(text, /this child's full name/);
  assert.match(text, /choose a level/);
  assert.match(text, /choose the subjects/);
  assert.equal(db.studentAccess.size, 0);
});

await step('two children filled in → "Waiting for approval", the record and the centre\'s email are written', async () => {
  const g = sel => inGate(studentPage, sel);
  await g('input[name="enrolled"]').check();
  await g('input[name="parentName"]').fill('Mdm Tan Siew Ling');
  await g('input[name="parentEmail"]').fill('tan.sl@gmail.com');
  await g('select[name="childCount"]').selectOption('2');
  await g('input[name="child0name"]').fill('Tan Wei Ming');
  await g('select[name="child0level"]').selectOption('P5');
  await g('input[name="child0subjects"][value="both"]').check({ force: true });
  await g('input[name="child1name"]').fill('Tan Wei Ling');
  await g('select[name="child1level"]').selectOption('P3');
  await g('input[name="child1subjects"][value="math"]').check({ force: true });
  assert.equal(await g('input[name="parentName"]').inputValue(), 'Mdm Tan Siew Ling', 'typing survives the child rows being redrawn');
  if (shots) await studentPage.screenshot({ path: path.join(shots, 'popup-filled-phone.png'), fullPage: false });
  await g('button[type="submit"]').click();
  await waitGate(studentPage, 'Waiting for approval');
  const record = db.studentAccess.get('stu1');
  assert.ok(record, 'saved');
  assert.equal(record.status, 'pending');
  assert.equal(record.childCount, 2);
  assert.deepEqual(record.children, [{ name: 'Tan Wei Ming', level: 'P5', subjects: 'both' }, { name: 'Tan Wei Ling', level: 'P3', subjects: 'math' }]);
  assert.equal(record.app, 'tutor');
  for (let i = 0; i < 50 && !db.mail.has('polymath-access-stu1-1'); i++) await studentPage.waitForTimeout(100);
  const mail = db.mail.get('polymath-access-stu1-1');
  assert.ok(mail, 'the centre is emailed');
  assert.match(mail.message.subject, /Mdm Tan Siew Ling \(2 children\)/);
  if (shots) await studentPage.screenshot({ path: path.join(shots, 'waiting-phone.png'), fullPage: false });
});

await step('taking the pop-up out of the page puts it straight back', async () => {
  await studentPage.evaluate(() => { document.getElementById('polymath-access-gate').remove(); document.body.removeAttribute('inert'); });
  await studentPage.waitForTimeout(100);
  assert.equal(await studentPage.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), true);
  assert.equal(await studentPage.evaluate(() => document.body.hasAttribute('inert')), true);
});

/* ───────────── 4. the same account in a modular app ───────────── */
await step('the same account at polymathlc.github.io/math/ (modular sign-in) is blocked with the same screen', async () => {
  const page = await newPage(USERS.student);
  await page.goto(APPS + '/math/');
  await waitGate(page, 'Waiting for approval');
  assert.match(await gateText(page), /Tan Wei Ming/);
  await page.context().close();
});

/* ───────────── 5. staff and signed-out ───────────── */
await step('a teacher (staff) and a signed-out visitor never see the pop-up', async () => {
  for (const [who, phase] of [[USERS.staff, 'staff'], [null, 'idle']]) {
    const page = await newPage(who);
    await page.goto(APPS + '/anskey/');
    await page.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase !== 'checking');
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.PolymathAccess.state.phase), phase);
    assert.equal(await page.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false);
    await page.context().close();
  }
});

/* ───────────── 6. the admin approves ───────────── */
let adminPage;
await step('an admin opens /student/#admin, sees the request waiting and approves it', async () => {
  adminPage = await newPage(USERS.admin);
  await adminPage.goto(SITE + '/student/#admin');
  await adminPage.waitForSelector('#adminView:not([hidden]) .record');
  assert.equal(await adminPage.locator('#adminView #pfAdminLaunch').textContent(), 'Test Poly Fruits');
  assert.equal(await adminPage.locator('.pf-admin-game [data-action=publish]').count(), 0, 'publishing requires an authenticated owner preview');
  const card = adminPage.locator('.record', { hasText: 'Mdm Tan Siew Ling' });
  await assert.doesNotReject(card.waitFor());
  const text = await card.textContent();
  assert.match(text, /Tan Wei Ming/); assert.match(text, /Primary 5/); assert.match(text, /Both Math and Science/);
  assert.match(text, /Waiting/);
  assert.equal(await adminPage.locator('[data-apps-view]').first().isHidden(), true, 'the tiles step aside');
  assert.equal(await adminPage.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false, 'an admin is never locked out');
  if (shots) await adminPage.screenshot({ path: path.join(shots, 'admin-dashboard.png'), fullPage: true });
  // 🧭 v1.1.0: the approvals page has its own tutorial (the button used to be hidden for admins).
  const adminTour = await (await import('./tour-check.mjs')).tourCheck(adminPage, { id: 'student', label: 'student-admin', minTargets: 6, shots: process.env.TOUR_SHOTS || '',
    expect: ['Who is waiting', 'Find a family', 'Approve', 'Change subjects and classes'] });
  assert.ok(!adminTour.some(s => /Practice apps/.test(s.title)), 'the admin tour is not the student tour');
  await card.locator('[data-admin="approve"]').click();
  await adminPage.waitForFunction(() => document.querySelector('.filter-chip.is-active span')?.textContent === '0');
  assert.equal(db.studentAccess.get('stu1').status, 'approved');
  assert.equal(db.studentAccess.get('stu1').decidedBy, 'chungzhikai@gmail.com');
  // The Worksheets portal follows: P5 Both → P5 Maths + Science; the P3 child's "Math only" adds nothing (P3 is Science only there).
  for (let i = 0; i < 50 && !db.onlineMembers.has('stu1'); i++) await adminPage.waitForTimeout(100);
  const member = db.onlineMembers.get('stu1');
  assert.ok(member, 'an onlineMembers row is written on approval');
  assert.deepEqual(member.access, [{ level: 'P5', subjects: ['math', 'science'] }]);
  assert.equal(member.level, 'P5');
  assert.equal(member.source, 'student-access');
  assert.equal(member.role, 'student');
  // The Ans Key app follows too (v1.9.0): its own P4 Maths row becomes P5 Both; the name, days and one change stay.
  for (let i = 0; i < 50 && db.studentProfiles.get('stu1').level !== 'P5'; i++) await adminPage.waitForTimeout(100);
  const profile = db.studentProfiles.get('stu1');
  assert.equal(profile.level, 'P5');
  assert.equal(profile.subject, 'both');
  assert.equal(profile.levelSource, 'student-access');
  assert.equal(profile.name, 'Wei Ming');
  assert.deepEqual(profile.days, ['Monday']);
  assert.equal(profile.lsChangesUsed, 1);
  assert.equal(db.studentProfiles.has('sci1'), false, 'no Ans Key row is made for an account that never opened Ans Key');
});

/* ───────────── 7. the waiting student unlocks ───────────── */
await step('the waiting student\'s app unlocks (Check again), and opens at once next time', async () => {
  await inGate(studentPage, '[data-action="recheck"]').click();
  await waitNoGate(studentPage);
  assert.equal(await studentPage.evaluate(() => document.body.hasAttribute('inert')), false);
  await studentPage.locator('#appButton').click();
  assert.equal(await studentPage.evaluate(() => window.__clicked), 1, 'the app works');
  await studentPage.reload();
  await studentPage.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase === 'approved');
  assert.equal(await studentPage.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false);
});

/* ───────────── 7b. one login, two children (family-child.js, My Polymath v1.20.0) ───────────── */
await step('a two-child family\'s My Polymath: "Viewing" picks the child, the tiles follow, and the pick is remembered', async () => {
  const page = await newPage(USERS.student, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await page.waitForSelector('#childSwitch:not([hidden]) [data-pfc-child]');
  assert.equal(await page.locator('#childSwitch [data-pfc-child]').count(), 2, 'one button per child');
  assert.match(await page.textContent('#childSwitch'), /Tan Wei Ming[\s\S]*Tan Wei Ling/, 'siblings who share a family name are shown in full');
  // The first child (P5, Both) is shown first: nothing is locked, and the Ans Key / Worksheets tiles carry the child.
  assert.equal(await page.getAttribute('#childSwitch [data-pfc-child="tan-wei-ming"]', 'aria-checked'), 'true');
  assert.equal(await page.locator('.app-tile.is-subject-locked').count(), 0);
  assert.match(await page.getAttribute('.app-tile[data-app="anskey"]', 'href'), /\?child=tan-wei-ming$/);
  assert.match(await page.getAttribute('.app-tile[data-app="online"]', 'href'), /^https:\/\/polymathlc\.com\.sg\/online\/\?child=tan-wei-ming$/);
  // Wei Ling (P3, Maths only): Science and Science PSLE lock for her, and the note names her.
  await page.click('#childSwitch [data-pfc-child="tan-wei-ling"]');
  await page.waitForSelector('.app-tile[data-app="science"].is-subject-locked');
  assert.equal(await page.getAttribute('#childSwitch [data-pfc-child="tan-wei-ling"]', 'aria-checked'), 'true');
  assert.match(await page.textContent('#subjectsNote'), /Tan Wei Ling is enrolled for Math/);
  assert.match(await page.getAttribute('.app-tile[data-app="anskey"]', 'href'), /\?child=tan-wei-ling$/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the switcher fits a phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'student-family-switch-phone.png'), fullPage: false });
  await page.reload();
  await page.waitForSelector('#childSwitch:not([hidden]) [data-pfc-child="tan-wei-ling"][aria-checked="true"]');
  assert.ok(await page.locator('.app-tile[data-app="science"].is-subject-locked').count() === 1, 'the pick is remembered on this device');
  await page.context().close();
});

/* ───────────── 8. the admin pauses access ───────────── */
await step('the admin pauses access → the student is blocked again and may ask again', async () => {
  await adminPage.locator('.filter-chip[data-filter="approved"]').click();
  const card = adminPage.locator('.record', { hasText: 'Mdm Tan Siew Ling' });
  await card.locator('[data-admin="revoke"]').click();
  await card.locator('[data-admin="revoke"]', { hasText: 'Tap again' }).click();
  await adminPage.waitForFunction(() => document.querySelector('.filter-chip[data-filter="revoked"] span')?.textContent === '1');
  assert.equal(db.studentAccess.get('stu1').status, 'revoked');
  for (let i = 0; i < 50 && db.onlineMembers.get('stu1')?.revoked !== true; i++) await adminPage.waitForTimeout(100);
  assert.equal(db.onlineMembers.get('stu1').revoked, true, 'pausing closes the Worksheets portal too');
  await studentPage.reload();
  await waitGate(studentPage, 'Your access is paused');
  await inGate(studentPage, '[data-action="edit"]').click();
  await waitGate(studentPage, 'Update your details');
  assert.equal(await inGate(studentPage, 'input[name="child1name"]').inputValue(), 'Tan Wei Ling', 'the details come back filled in');
  await inGate(studentPage, 'input[name="enrolled"]').check();
  await inGate(studentPage, 'button[type="submit"]').click();
  await waitGate(studentPage, 'Waiting for approval');
  assert.equal(db.studentAccess.get('stu1').submissions, 2);
  for (let i = 0; i < 50 && !db.mail.has('polymath-access-stu1-2'); i++) await studentPage.waitForTimeout(100);   // the email is sent just after
  assert.ok(db.mail.has('polymath-access-stu1-2'));
});

/* ───────────── 9. subjects: the approval decides which apps open ───────────── */
await step('a Science-only family: Science and the shared apps open, Math is refused at its direct address', async () => {
  db.studentAccess.set('sci1', { uid: 'sci1', email: 'goh.family@gmail.com', status: 'approved', enrolled: true, parentName: 'Mr Goh Boon Huat',
    parentEmail: 'goh.bh@gmail.com', childCount: 1, children: [{ name: 'Goh Xin Yi', level: 'P6', subjects: 'science' }],
    submittedAt: new Date().toISOString(), app: 'cer', submissions: 1 });
  const page = await newPage(USERS.science, { width: 390, height: 844 });
  await page.goto(APPS + '/math/');
  await waitGate(page, 'Math is not part of your Polymath subjects');
  const text = await gateText(page);
  assert.match(text, /approved for Science/);
  assert.match(text, /Open My Polymath/);
  assert.equal(await page.evaluate(() => document.body.hasAttribute('inert')), true, 'the Math app behind is inert');
  await page.locator('#appButton').click({ force: true, timeout: 1500 }).catch(() => {});
  assert.equal(await page.evaluate(() => window.__clicked || 0), 0, 'the Math app\'s buttons do nothing');
  if (shots) await page.screenshot({ path: path.join(shots, 'not-your-subject-phone.png'), fullPage: false });
  for (const app of ['cer', 'tutor', 'english', 'chinese', 'anskey', 'rewards']) {
    await page.goto(APPS + '/' + app + '/');
    await page.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase === 'approved', null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false, app + ' opens');
  }
  await page.goto(APPS + '/math/');   // remembered as Science-only: refused again, with no flash of the app
  await waitGate(page, 'Math is not part of your Polymath subjects');
  await page.context().close();
});

await step('the Science-only family\'s My Polymath: the Math tile is locked and says why; Science opens', async () => {
  const page = await newPage(USERS.science, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await page.waitForSelector('.app-tile[data-app="math"].is-subject-locked');
  assert.equal(await page.getAttribute('.app-tile[data-app="math"]', 'href'), null, 'the Math tile has no address');
  assert.match(await page.textContent('.app-tile[data-app="math"]'), /Not in your subjects/);
  assert.ok(await page.getAttribute('.app-tile[data-app="science"]', 'href'), 'Science keeps its address');
  assert.ok(await page.getAttribute('.app-tile[data-app="psle"]', 'href'), 'Science PSLE keeps its address');
  assert.ok(await page.getAttribute('.app-tile[data-app="english"]', 'href'), 'English keeps its address');
  assert.match(await page.textContent('#subjectsNote'), /approved for Science/);
  assert.match(await page.textContent('#accountCard'), /Approved · Science/);
  assert.equal(await page.isHidden('#childSwitch'), true, 'no child switcher for a one-child family');
  assert.equal(await page.getAttribute('.app-tile[data-app="anskey"]', 'href'), 'https://polymathlc.github.io/anskey/', 'and no ?child= on its tiles');
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.polymath-logo, .tile-icon')].map(img => img.decode())));
  assert.equal(await page.locator('.tile-icon').count(), 13);   // Pagewise joined on 17 Dec 2026
  assert.ok(await page.locator('.tile-icon').evaluateAll(icons => icons.every(img => img.naturalWidth && img.currentSrc.endsWith('.svg'))), 'every dashboard illustration loads locally');
  assert.match(await page.locator('body').evaluate(b => getComputedStyle(b).fontFamily), /system-ui/);
  for (const width of [320, 521, 641, 768, 820, 1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('.brand-name').getBoundingClientRect().right <= document.querySelector('.header-actions').getBoundingClientRect().left &&
      [...document.querySelectorAll('#zoomButton, #liveButton')].every(el => el.getBoundingClientRect().right <= innerWidth)),
      'both ways into class fit at ' + width);
    assert.ok(await page.locator('.app-tile').evaluateAll(tiles => tiles.every(tile =>
      tile.scrollHeight <= tile.clientHeight + 1 && tile.scrollWidth <= tile.clientWidth + 1)),
      'the app names, descriptions and subject lock fit at ' + width);
    if (shots && (width === 390 || width === 1280)) {
      const tip = page.locator('.pt-hint-close');
      if (await tip.isVisible()) await tip.click();
      await page.screenshot({ path: path.join(shots, 'student-approved-' + width + '.png'), fullPage: true, animations: 'disabled' });
    }
  }
  assert.ok(await page.evaluate(() => {
    const text = document.createRange();
    text.selectNodeContents(document.querySelector('.site-footer'));
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    const badge = document.querySelector('.version-badge').getBoundingClientRect();
    const tutorial = document.querySelector('.pt-floating').getBoundingClientRect();
    return text.getBoundingClientRect().bottom <= badge.top && badge.bottom <= tutorial.top;
  }), 'the phone footer, version and Tutorial are all readable at the end of the page');
  await page.click('.app-tile[data-app="math"]', { force: true });   // aria-disabled: Playwright would wait for it forever
  await page.waitForSelector('.locked-note');
  assert.match(await page.textContent('.locked-note'), /Math is not one of your Polymath subjects/);
  assert.equal(new URL(page.url()).pathname, '/student/', 'tapping it goes nowhere');
  // 🎥 Join Zoom (v1.10.0): an approved family gets the class Zoom at the top, and it fits a phone.
  await page.waitForSelector('#zoomButton:not([hidden])');
  assert.match(await page.getAttribute('#zoomButton', 'href'), /^https:\/\/us02web\.zoom\.us\/j\/3179638363\?pwd=/);
  assert.equal(await page.getAttribute('#zoomButton', 'target'), '_blank', 'Zoom opens in a new tab');
  // 🔴 Live (v1.11.0) beside it, with the line that says either works.
  assert.equal(await page.getAttribute('#liveButton', 'href'), 'https://polymathlc.com.sg/live/');
  assert.equal(await page.isHidden('#liveButton'), false);
  assert.match(await page.textContent('#joinNote'), /main way to attend class/);
  assert.match(await page.textContent('#liveButton'), /Live lesson/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'the header still fits a phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'student-science-only-phone.png'), fullPage: false });
  await page.context().close();
});

await step('the admin changes the child to Both Math and Science → the Math tile and the Math app open, and Worksheets follow', async () => {
  await adminPage.locator('.filter-chip[data-filter="approved"]').click();
  const card = adminPage.locator('.record', { hasText: 'Mr Goh Boon Huat' });
  await card.waitFor();
  assert.match(await card.textContent(), /Science/);
  await card.locator('[data-admin="edit"]').click();
  await card.locator('select[name="childSubjects"]').selectOption('both');
  await adminPage.waitForTimeout(900);   // the list redraws live (every 300 ms here): the choice must survive it
  assert.equal(await card.locator('select[name="childSubjects"]').inputValue(), 'both', 'an unsaved edit survives the live redraw');
  await card.locator('button[type="submit"]').click();
  for (let i = 0; i < 50 && db.studentAccess.get('sci1').children[0].subjects !== 'both'; i++) await adminPage.waitForTimeout(100);
  assert.equal(db.studentAccess.get('sci1').children[0].subjects, 'both');
  for (let i = 0; i < 50 && !db.onlineMembers.has('sci1'); i++) await adminPage.waitForTimeout(100);
  assert.deepEqual(db.onlineMembers.get('sci1').access, [{ level: 'P6', subjects: ['math', 'science'] }]);
  const page = await newPage(USERS.science, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await page.waitForFunction(() => window.PolymathAccess && window.PolymathAccess.state.phase === 'approved' && window.PolymathAccess.state.subjects.length === 2);
  await page.waitForFunction(() => !document.querySelector('.app-tile.is-subject-locked'));
  assert.ok(await page.getAttribute('.app-tile[data-app="math"]', 'href'), 'the Math tile has its address back');
  assert.equal(await page.isHidden('#subjectsNote'), true);
  await page.goto(APPS + '/math/');
  await waitNoGate(page);
  await page.locator('#appButton').click();
  assert.equal(await page.evaluate(() => window.__clicked), 1, 'the Math app works');
  await page.context().close();
});

/* ───────────── 10. classify and filter the accounts (v1.6.0) ───────────── */
await step('admin: filter by level and subjects, tap the "Students by level" grid, group, sort and switch to the table', async () => {
  const seed = (id, parentName, children, status = 'approved', at = '2026-11-12T02:00:00Z') => db.studentAccess.set(id, {
    uid: id, email: id + '@gmail.com', status, enrolled: true, parentName, parentEmail: id + '.parent@gmail.com',
    childCount: children.length, children, submittedAt: at, app: 'science', submissions: 1 });
  seed('f1', 'Mdm Oh Thiam Leng', [{ name: 'Oh Xiu Zhe', level: 'P5', subjects: 'science' }]);
  seed('f2', 'Diana Toh', [{ name: 'Dan Toh', level: 'P5', subjects: 'science' }]);
  seed('f3', 'Mr Lee Kok Wai', [{ name: 'Lee Jia Hui', level: 'P6', subjects: 'math' }, { name: 'Lee Jia En', level: 'P3', subjects: 'science' }]);
  seed('f4', 'Mrs Ng Bee Lian', [{ name: 'Ng Kai Xuan', level: 'P4', subjects: 'both' }], 'pending');
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  await adminPage.locator('.filter-chip[data-filter="all"]').click();
  await adminPage.waitForSelector('.class-filters');
  await adminPage.waitForFunction(() => document.querySelectorAll('#adminList .record').length >= 6);
  // Level P5 → only the two P5 families.
  await adminPage.locator('.filter-chip[data-admin="level"][data-value="P5"]').click();
  let names = await adminPage.$$eval('#adminList .record h3', els => els.map(e => e.textContent));
  assert.ok(names.includes('Mdm Oh Thiam Leng') && names.includes('Diana Toh'), names.join(', '));
  assert.ok(!names.includes('Mr Lee Kok Wai'), 'no P6 or P3 family');
  // + Math only → the Science-only P5 families go.
  await adminPage.locator('.filter-chip[data-admin="subject"][data-value="math"]').click();
  names = await adminPage.$$eval('#adminList .record h3', els => els.map(e => e.textContent));
  assert.ok(!names.includes('Mdm Oh Thiam Leng') && !names.includes('Diana Toh'), names.join(', '));
  // P6 Math only → Mr Lee, whose P3 child is Science (one child must fit both).
  await adminPage.locator('.filter-chip[data-admin="level"][data-value="P6"]').click();
  names = await adminPage.$$eval('#adminList .record h3', els => els.map(e => e.textContent));
  assert.deepEqual(names, ['Mr Lee Kok Wai']);
  assert.match(await adminPage.textContent('#adminList .record .child-table tr.is-match'), /Lee Jia Hui/, 'the child that fits stands out');
  // The grid: P5 × Science only → the two P5 Science families; a second tap clears it.
  await adminPage.locator('.grid-cell[data-level="P5"][data-subject="science"]').click();
  names = await adminPage.$$eval('#adminList .record h3', els => els.map(e => e.textContent));
  assert.deepEqual(names.sort(), ['Diana Toh', 'Mdm Oh Thiam Leng']);
  assert.match(await adminPage.textContent('#adminResultLine'), /Showing 2 families · 2 children/);
  if (shots) await adminPage.screenshot({ path: path.join(shots, 'admin-filter-p5-science.png'), fullPage: false });
  await adminPage.locator('.grid-cell[data-level="P5"][data-subject="science"]').click();
  assert.equal(await adminPage.locator('.filter-chip[data-admin="level"][data-value="all"].is-active').count(), 1, 'a second tap clears the grid filter');
  // Group by level, table view: one row per child, headed by level.
  await adminPage.selectOption('select[data-admin-select="group"]', 'level');
  await adminPage.locator('.filter-chip[data-admin="view"][data-value="table"]').click();
  const heads = await adminPage.$$eval('.group-head', els => els.map(e => e.textContent));
  assert.ok(/^Primary 3/.test(heads[0]), 'school order: ' + heads.join(' | '));
  assert.ok(heads.some(h => /^Primary 5 · 3 children, 3 families/.test(h)), heads.join(' | '));
  assert.equal(await adminPage.locator('.record-group', { hasText: 'Primary 3' }).locator('tr', { hasText: 'Tan Wei Ming' }).count(), 0, 'a P5 child is never listed under Primary 3');
  assert.ok(await adminPage.locator('.account-table tbody tr').count() >= 5);
  if (shots) await adminPage.screenshot({ path: path.join(shots, 'admin-table-by-level.png'), fullPage: true });
  // Edit from the table opens that family's card with the form.
  await adminPage.locator('.account-table tr', { hasText: 'Ng Kai Xuan' }).locator('[data-admin="open-card"]').click();
  await adminPage.waitForSelector('[data-admin-form="f4"]');
  assert.equal(await adminPage.locator('.filter-chip[data-admin="view"][data-value="cards"].is-active').count(), 1);
  await adminPage.locator('[data-admin-form="f4"] [data-admin="cancel-edit"]').click();
  // Remembered after a reload.
  await adminPage.locator('.filter-chip[data-admin="subject"][data-value="has-math"]').click();
  await adminPage.reload();
  await adminPage.waitForSelector('.class-filters');
  assert.equal(await adminPage.locator('.filter-chip[data-admin="subject"][data-value="has-math"].is-active').count(), 1, 'filters remembered');
  assert.equal(await adminPage.$eval('select[data-admin-select="group"]', el => el.value), 'level');
  // A phone: nothing wider than the screen.
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await adminPage.locator('.filter-chip[data-admin="view"][data-value="table"]').click();
  const width = await adminPage.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= 390, 'no sideways scroll on a phone (' + width + ')');
  if (shots) await adminPage.screenshot({ path: path.join(shots, 'admin-table-phone.png'), fullPage: false });
  // Back to the defaults for the steps after this one.
  await adminPage.locator('[data-admin="clear-class"]').click();
  await adminPage.selectOption('select[data-admin-select="group"]', 'none');
  await adminPage.locator('.filter-chip[data-admin="view"][data-value="cards"]').click();
  await adminPage.setViewportSize({ width: 1280, height: 860 });
  for (const id of ['f1', 'f2', 'f3', 'f4']) db.studentAccess.delete(id);
});

/* ───────────── 11. staff are never students (v1.8.0) ───────────── */
await step('admin: an employee\'s old request (Keertana) is listed apart under Staff accounts and can be removed', async () => {
  db.studentAccess.set('emp1', { uid: 'emp1', email: 'pkeertana21@gmail.com', status: 'approved', enrolled: true, parentName: 'Polavarapu Keertana',
    parentEmail: 'pkeertana21@gmail.com', childCount: 1, children: [{ name: 'keertana', level: 'P3', subjects: 'both' }],
    submittedAt: '2026-11-14T07:15:00Z', app: 'english', submissions: 1 });
  await adminPage.locator('.filter-chip[data-filter="all"]').click();
  await adminPage.waitForSelector('#staffSection [data-staff="emp1"]');
  assert.match(await adminPage.textContent('#staffSection'), /Employee/);
  assert.match(await adminPage.textContent('#staffSection'), /Not an admin/);
  assert.equal(await adminPage.locator('#adminList [data-record="emp1"]').count(), 0, 'never in the student list');
  assert.doesNotMatch(await adminPage.textContent('#adminList'), /Polavarapu Keertana/);
  assert.equal(db.onlineMembers.has('emp1'), false, 'no Online classes for staff');
  if (shots) await adminPage.screenshot({ path: path.join(shots, 'admin-staff-section.png'), fullPage: true });
  await adminPage.locator('#staffSection [data-admin="delete"][data-id="emp1"]').click();
  await adminPage.locator('#staffSection [data-admin="delete"][data-id="emp1"]', { hasText: 'Tap again' }).click();
  for (let i = 0; i < 50 && db.studentAccess.has('emp1'); i++) await adminPage.waitForTimeout(100);
  assert.equal(db.studentAccess.has('emp1'), false, 'removed');
  await adminPage.waitForFunction(() => !document.getElementById('staffSection'));
});

await step('admins and staff never get a subject lock', async () => {
  for (const who of [USERS.admin, USERS.staff]) {
    const page = await newPage(who);
    await page.goto(APPS + '/math/');
    await page.waitForFunction(() => window.PolymathAccess && ['staff'].includes(window.PolymathAccess.state.phase));
    assert.equal(await page.evaluate(() => !!document.getElementById('polymath-access-gate')?.isConnected), false);
    await page.goto(SITE + '/student/');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.app-tile.is-subject-locked').count(), 0);
    await page.context().close();
  }
});

await step('a non-admin cannot open the Poly Fruits preview by navigating to the admin page', async () => {
  const page = await newPage(USERS.science);
  const assets = [];
  page.on('request', r => { if (new URL(r.url()).pathname.includes('/tidefall/')) assets.push(r.url()); });
  await page.goto(SITE + '/student/#admin');
  await page.getByRole('heading', { name: 'Admins only' }).waitFor({ timeout: 8000 });
  assert.equal(await page.locator('#pfAdminLaunch').count(), 0);
  assert.deepEqual(assets, []);
  await page.context().close();
});

await step('/student for a signed-in student shows who they are and their status; signed out shows the sign-in card', async () => {
  const page = await newPage(USERS.student, { width: 390, height: 844 });
  await page.goto(SITE + '/student/');
  await waitGate(page, 'Waiting for approval');
  assert.equal(await page.isVisible('#zoomButton'), false, 'no Join Zoom while waiting for approval');
  assert.equal(await page.getAttribute('#zoomButton', 'href'), '#', 'and no link in the page');
  await page.context().close();
  const out = await newPage(null, { width: 390, height: 844 });
  await out.goto(SITE + '/student/');
  await out.waitForSelector('#accountCard:not([hidden]) [data-account="google"]');
  assert.equal(await out.locator('.tile-grid .app-tile').count() > 5, true, 'the tiles are still there');
  assert.equal(await out.isVisible('#zoomButton'), false, 'no Join Zoom when signed out');
  if (shots) await out.screenshot({ path: path.join(shots, 'student-signed-out-phone.png'), fullPage: false });
  const width = await out.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= 390, 'nothing wider than a phone (' + width + ')');
  await out.context().close();
});

/* ───────────── 9. the Worksheets card nobody can miss (My Polymath v1.23.0) ───────────── */
// Every moving part is held at the same moment, so a picture or a measurement never depends on timing.
const holdAt = (page, ms) => page.evaluate(t => {
  document.getAnimations().forEach(a => { if (/^ws/.test(a.animationName || '')) { a.pause(); a.currentTime = t; } });
}, ms);
const wsNames = page => page.evaluate(() => [...new Set(document.getAnimations().map(a => a.animationName || '').filter(n => /^ws/.test(n)))].sort());
const luminance = rgb => { const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const CARD = '.app-tile[data-app="online"]';
for (const [size, viewport] of Object.entries({ 'small-phone': { width: 320, height: 640 }, phone: { width: 390, height: 844 }, 'split-screen': { width: 690, height: 900 }, ipad: { width: 820, height: 1180 }, 'ipad-wide': { width: 1180, height: 820 }, laptop: { width: 1366, height: 768 } })) {
  for (const [who, user] of [['signed-in', USERS.science], ['signed-out', null]]) {
    await step(`the Worksheets card moves, stays put and stays readable: ${size}, ${who}`, async () => {
      const page = await newPage(user, viewport);
      await page.goto(SITE + '/student/');
      await page.waitForSelector(user ? '#accountCard .account-who' : '#accountCard [data-account="google"]');
      await page.waitForFunction(() => document.getElementById('pfTheme') && document.querySelector('link[href^="poly-hub.css"]')?.sheet);
      if (user) await page.waitForSelector('#liveButton:not([hidden])', { state: 'visible', timeout: 8000 });   // the Live lesson button still shows (once the approval has been read)
      assert.deepEqual(await wsNames(page), ['wsNod', 'wsNudge', 'wsPing', 'wsRing', 'wsRun', 'wsSheen', 'wsSwell'], 'all the motion runs');
      for (const theme of ['default', 'poly']) {
        await page.evaluate(on => document.body.classList.toggle('pf-sailing', on), theme === 'poly');
        const boxes = [];
        for (const ms of [0, 400, 960, 1776, 2400]) {
          await holdAt(page, ms);
          boxes.push(await page.$eval(CARD, el => { const r = el.getBoundingClientRect(), up = el.closest('.app-section').getBoundingClientRect(); return [r.left - up.left, r.top - up.top, r.width, r.height].map(Math.round).join(); }));   // within its section: the header above may still be settling
          if (shots && (ms === 1776 || ms === 960)) {
            const box = await page.locator(CARD).boundingBox();
            const pad = Math.min(16, box.x);
            await page.screenshot({ path: path.join(shots, `worksheets-card-${size}-${who}-${theme}-${ms}.png`), fullPage: true, clip: { x: box.x - pad, y: box.y - 20, width: box.width + pad * 2, height: box.height + 40 } });
          }
        }
        assert.equal(new Set(boxes).size, 1, 'the card never moves under a finger: ' + boxes.join(' | '));
        const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= innerWidth ? [] : [...document.body.querySelectorAll('*')].filter(el => el.getClientRects().length && el.getBoundingClientRect().right > innerWidth + .5)
          .map(el => (el.closest('.is-top') ? 'WORKSHEETS ' : '') + el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className.baseVal ?? el.className).trim().replace(/\s+/g, '.') + ' to ' + Math.round(el.getBoundingClientRect().right))));
        // On a 320px phone the header's own buttons are a separate matter: here only the Worksheets card is judged.
        if (size === 'small-phone') { if (wide.length) console.log('   wider than 320px: ' + wide.join(', ')); assert.deepEqual(wide.filter(w => w.startsWith('WORKSHEETS')), [], 'the card fits'); }
        else assert.deepEqual(wide, [], 'nothing scrolls sideways');
        await holdAt(page, 1776);   // the button at its biggest
        const inside = await page.evaluate(card => {
          const c = document.querySelector(card).getBoundingClientRect();
          const parts = ['.tile-icon', '.ws-start', '.tile-name', '.tile-blurb', '.tile-cta'].map(q => [q, document.querySelector(card + ' ' + q)]).filter(([, el]) => el.getClientRects().length);
          const boxes = parts.map(([q, el]) => [q, el.getBoundingClientRect()]);
          const out = boxes.filter(([, r]) => r.left < c.left + 4 || r.right > c.right - 4 || r.top < c.top + 4 || r.bottom > c.bottom - 4).map(([q]) => q + ' leaves the card');
          boxes.forEach(([q, r], i) => boxes.slice(i + 1).forEach(([p, o]) => { if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) out.push(q + ' over ' + p); }));
          return out;
        }, CARD);
        assert.deepEqual(inside, [], 'nothing overlaps or leaves the card');
        const ink = await page.evaluate(card => {
          const css = q => getComputedStyle(document.querySelector(card + ' ' + q));
          return { name: css('.tile-name').color, blurb: css('.tile-blurb').color, start: css('.ws-start').color, startBack: css('.ws-start').backgroundColor, cta: css('.tile-cta').color };
        }, CARD);
        const back = theme === 'poly' ? 'rgb(255,243,204)' : 'rgb(57,120,111)';   // the face at its lightest (sheen) or its darkest (cream)
        for (const part of ['name', 'blurb']) assert.ok(contrast(ink[part], back) >= 4.5, `${part} is readable (${contrast(ink[part], back).toFixed(1)}:1)`);
        assert.ok(contrast(ink.start, ink.startBack) >= 4.5, 'Start here is readable');
        assert.ok(contrast(ink.cta, 'rgb(255,171,43)') >= 4.5, 'the gold button is readable');
        if (shots && (size !== 'small-phone')) {
          await holdAt(page, 1776);
          await page.screenshot({ path: path.join(shots, `worksheets-page-${size}-${who}-${theme}.png`), fullPage: false });
        }
      }
      await page.evaluate(() => document.body.classList.remove('pf-sailing'));
      // The lights really run: the top rim is drawn differently a moment later (offset-path follows the edge).
      const rim = async ms => { await holdAt(page, ms); const box = await page.locator(CARD).boundingBox(); return page.screenshot({ fullPage: true, clip: { x: box.x + 24, y: box.y, width: box.width - 48, height: 4 } }); };
      const looks = [];
      for (const ms of [0, 700, 1400, 2100]) looks.push((await rim(ms)).toString('base64'));
      // (Not on the 320px phone: the signed-in page is wider than the screen there, so a full-page picture is laid out differently.)
      if (size !== 'small-phone') assert.ok(new Set(looks).size >= 3, 'the light on the rim travels');
      // A device set to "reduce motion": nothing moves, and the gold rim, ring, tag and button are all still there.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      assert.deepEqual(await wsNames(page), [], 'no motion when the device asks for less');
      const still = await page.evaluate(card => ({ ring: getComputedStyle(document.querySelector(card).parentElement, '::before').boxShadow, rim: getComputedStyle(document.querySelector(card)).backgroundColor }), CARD);
      assert.match(still.ring, /6px/, 'a still gold ring');
      assert.equal(still.rim, 'rgb(240, 174, 27)', 'and the gold rim');
      if (shots && size === 'phone') await page.locator(CARD).screenshot({ path: path.join(shots, `worksheets-card-${size}-${who}-reduced.png`) });
      await page.context().close();
    });
  }
}

await browser.close();
if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
console.log('All student access checks passed.');
