// 🔑 Forgot password, end to end in a real Chromium (My Polymath v1.15.0, 14 Dec 2026).
//
// The REAL server code (password-reset-function/functions/service.js) answers the page,
// on an in-memory stand-in of Firebase Auth + Firestore; a stand-in of the Firebase Auth
// REST API lets the page sign in with the password the service set. Nothing real is touched.
//
//   1. /student: "Forgot password?" on the sign-in card → a centre username → the link is
//      emailed (from admin@polymathlc.com.sg) to the parent's email on the enrolment record,
//      for the username's CURRENT sign-in (.r2 here).
//   2. The link opens reset-password.html: it says which username, refuses a mismatch,
//      saves the password, signs in, and takes the link out of the address bar.
//   3. The same link again → "This link has been used" with "Email me a new link".
//   4. A Google-only parent: typed email carried into the reset panel → link → the page says
//      the password is ADDED to the same account → signed in with the new password.
//   5. A link that never existed → "Ask for a reset link".
//
//   FIREBASE_SDK_DIR=/dir/with/firebase-10.12.2 [PW=/path/to/playwright/index.mjs] \
//   [SHOTS=dir] node tools/password-reset-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createService, ResetError } = require('../password-reset-function/functions/service.js');

const SITE = 'https://polymathlc.com.sg';
const ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
const D = 'students.sciencequest.app';
const shots = process.env.SHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const SDK = path.join(process.env.FIREBASE_SDK_DIR || '', 'firebase-10.12.2');
if (!fs.existsSync(path.join(SDK, 'firebase-auth-compat.js'))) throw new Error('Firebase SDK 10.12.2 not found — set FIREBASE_SDK_DIR');

async function loadPlaywright() {
  for (const candidate of [process.env.PW, 'playwright', '/opt/node-tools/node_modules/playwright/index.mjs', '/opt/node22/lib/node_modules/playwright/index.mjs'].filter(Boolean)) {
    try { return await import(candidate); } catch { /* next */ }
  }
  throw new Error('Playwright not found — set PW=/path/to/playwright/index.mjs');
}
const { chromium } = await loadPlaywright();

/* ───────────── one shared stand-in of Auth + Firestore ───────────── */
const users = new Map();      // uid → { uid, email, disabled, providers, password, emailVerified }
const access = new Map();     // uid → studentAccess
const tokens = new Map();
const limits = new Map();
const mails = [];
let seq = 0;
function addUser(email, providers = ['password'], password = null) {
  const user = { uid: 'uid' + (++seq), email: email.toLowerCase(), disabled: false, providers: providers.slice(), password, emailVerified: providers.includes('google.com'), displayName: '' };
  users.set(user.uid, user);
  return user;
}
const byEmail = email => [...users.values()].find(u => u.email === String(email || '').toLowerCase()) || null;
const service = createService({
  store: {
    async consume(quotas) {
      if (quotas.some(q => (limits.get(q.id) || 0) >= q.maximum)) throw new ResetError(429, 'too-many-requests');
      quotas.forEach(q => limits.set(q.id, (limits.get(q.id) || 0) + 1));
    },
    async studentAccessFor(uid) { return access.get(uid) || null; },
    async uidsWithParentEmail(email, max) { return [...access.entries()].filter(([, r]) => r.parentEmail === email).map(([uid]) => uid).slice(0, max); },
    async hasPendingInvite() { return false; },
    async saveRequest({ tokens: rows, mailId, mail }) { rows.forEach(r => tokens.set(r.hash, { ...r.data })); mails.push({ id: mailId, mail }); },
    async readToken(hash) { return tokens.get(hash) || null; },
    async useToken(hash, now, kind) {
      const row = tokens.get(hash);
      if (!row || (row.kind || 'reset') !== kind) return { ok: false, error: 'link-invalid' };
      if (row.usedAt) return { ok: false, error: 'link-used' };
      if (row.expiresAt <= now) return { ok: false, error: 'link-expired' };
      row.usedAt = now;
      return { ok: true, row };
    },
    async cleanup() { return 0; }
  },
  auth: {
    async userByEmail(email) { return byEmail(email); },
    async userByUid(uid) { return users.get(uid) || null; },
    async createUser(email) { return addUser(email, []); },
    async verifyIdToken(idToken) { const u = users.get(String(idToken).replace(/^test-id-/, '').replace(/-+$/, '')); if (!u) throw new Error('bad'); return { uid: u.uid, email: u.email }; },
    async setVerified(uid) { users.get(uid).emailVerified = true; },
    async setPassword(uid, password, verify) {
      const u = users.get(uid);
      u.password = password;
      if (!u.providers.includes('password')) u.providers.push('password');
      if (verify) u.emailVerified = true;
    }
  }
});

/* ───────────── the people ───────────── */
addUser('jon@' + D, ['password'], 'old-retired');
const jonNow = addUser('jon.r2@' + D, ['password'], 'comet1234');
access.set(jonNow.uid, { parentEmail: 'mum@gmail.com', children: [{ name: 'Jon Tan' }], status: 'approved' });
const googleDad = addUser('dad@gmail.com', ['google.com']);

/* ───────────── the routes ───────────── */
const json = (status, body, headers = {}) => ({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
const b64url = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function jwtFor(user) {
  const now = Math.floor(Date.now() / 1000);
  return [b64url({ alg: 'RS256', kid: 'test', typ: 'JWT' }), b64url({
    iss: 'https://securetoken.google.com/mathgen--app', aud: 'mathgen--app', auth_time: now, user_id: user.uid, sub: user.uid,
    iat: now, exp: now + 3600, email: user.email, email_verified: !!user.emailVerified,
    firebase: { identities: { email: [user.email] }, sign_in_provider: 'password' }
  }), 'c2ln'].join('.');
}
const signIns = [];
function identity(request) {
  if (request.method() === 'OPTIONS') return { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } };
  const url = new URL(request.url());
  let body = {};
  try { body = JSON.parse(request.postData() || '{}'); } catch { body = {}; }
  const op = url.pathname.split('accounts:')[1] || '';
  const fail = message => json(400, { error: { code: 400, message, errors: [{ message, domain: 'global', reason: 'invalid' }] } });
  if (op === 'signInWithPassword') {
    const user = byEmail(body.email);
    if (!user || !user.password || user.password !== body.password) return fail('INVALID_LOGIN_CREDENTIALS');
    signIns.push(user.email);
    return json(200, { kind: 'identitytoolkit#VerifyPasswordResponse', localId: user.uid, email: user.email, idToken: jwtFor(user), refreshToken: 'r-' + user.uid, expiresIn: '3600', registered: true });
  }
  if (op === 'lookup') {
    const payload = JSON.parse(Buffer.from(String(body.idToken).split('.')[1], 'base64url').toString('utf8'));
    const user = users.get(payload.user_id);
    if (!user) return fail('INVALID_ID_TOKEN');
    return json(200, { users: [{ localId: user.uid, email: user.email, emailVerified: !!user.emailVerified,
      providerUserInfo: user.providers.map(p => ({ providerId: p, email: user.email, federatedId: user.email, rawId: user.email })),
      validSince: String(Math.floor(Date.now() / 1000) - 10), lastLoginAt: String(Date.now()), createdAt: String(Date.now()) }] });
  }
  return fail('UNSUPPORTED');
}
function callService(request) {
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
    service.handler({ method: request.method(), body, ip: '203.0.113.9', rawBody: Buffer.from(request.postData() || ''), get: k => reqHeaders[k.toLowerCase()] }, res);
  });
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
function file(full) {
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return { status: 404, body: 'missing' };
  return { status: 200, headers: { 'content-type': TYPES[path.extname(full)] || 'application/octet-stream' }, body: fs.readFileSync(full) };
}
async function route(r) {
  const request = r.request();
  const url = new URL(request.url());
  if (url.href.split('?')[0] === ENDPOINT) return r.fulfill(await callService(request));
  if (url.hostname === 'identitytoolkit.googleapis.com') return r.fulfill(identity(request));
  if (url.hostname === 'www.gstatic.com') {
    const m = /^\/firebasejs\/10\.12\.2\/(firebase-[a-z-]+\.js)$/.exec(url.pathname);
    if (m) return r.fulfill(file(path.join(SDK, m[1])));
  }
  if (url.origin === SITE && url.pathname.startsWith('/student/')) {
    const rel = url.pathname.slice(1);
    return r.fulfill(file(path.join(repoRoot, rel.endsWith('/') ? rel + 'index.html' : rel)));
  }
  return r.abort();
}

/* ───────────── helpers ───────────── */
const browser = await chromium.launch();
async function newPage(viewport = { width: 1200, height: 900 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await context.route('**/*', route);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, errors };
}
async function shot(page, name) { if (!shots) return; await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: false }); }
const linkOf = (mail, i = 0) => (mail.message.text.match(/https:\/\/polymathlc\.com\.sg\/student\/reset-password\.html#t=[A-Za-z0-9_-]+/g) || [])[i];
let passed = 0;
async function step(name, fn) { await fn(); passed++; console.log('✓ ' + name); }

let jonLink = '';
await step('/student: "Forgot password?" with a centre username emails the PARENT a link for the current sign-in', async () => {
  const { page, context, errors } = await newPage();
  await page.goto(SITE + '/student/');
  const card = page.locator('#accountCard');
  await card.getByRole('button', { name: 'Forgot password?' }).click();
  await card.getByText('Forgot your password?').waitFor();
  await card.getByText('admin@polymathlc.com.sg').first().waitFor();
  await card.locator('[name="resetId"]').fill('Jon');
  await shot(page, 'student-forgot');
  await card.getByRole('button', { name: 'Email me a reset link' }).click();
  await card.getByText("parent's email on our records").waitFor();
  await shot(page, 'student-forgot-sent');
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].mail.to, ['mum@gmail.com']);
  assert.equal(mails[0].mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.match(mails[0].mail.message.text, /Username: jon \(Jon Tan\)/);
  jonLink = linkOf(mails[0].mail);
  assert.ok(jonLink);
  // Back to sign in keeps what was typed.
  await card.getByRole('button', { name: 'Back to sign in' }).click();
  assert.equal(await card.locator('[name="loginId"]').inputValue(), 'Jon');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('the link: names the username, refuses a mismatch, saves, signs in, and leaves the address bar', async () => {
  const { page, context, errors } = await newPage({ width: 390, height: 844 });
  await page.goto(jonLink);
  await page.getByRole('heading', { name: 'Choose a new password' }).waitFor();
  assert.equal(new URL(page.url()).hash, '', 'the secret is out of the address bar');
  await page.getByText('For username jon').waitFor();
  await page.locator('[name="password"]').fill('rocket2026');
  await page.locator('[name="confirm"]').fill('rocket2027');
  await page.getByRole('button', { name: 'Save my new password' }).click();
  await page.getByText('The two passwords are not the same').waitFor();
  await page.locator('[name="confirm"]').fill('rocket2026');
  assert.equal(await page.locator('.checks li.is-met').count(), 2, 'both checks light up');
  await page.getByRole('button', { name: 'Show password' }).first().click();
  assert.equal(await page.locator('[name="password"]').getAttribute('type'), 'text');
  assert.equal(await page.locator('[name="confirm"]').getAttribute('aria-invalid'), 'false', 'matching passwords are not marked wrong');
  await shot(page, 'reset-form');
  await page.getByRole('button', { name: 'Save my new password' }).click();
  await page.getByRole('heading', { name: 'Your new password is saved' }).waitFor();
  await page.getByText('You are signed in').waitFor();
  await shot(page, 'reset-done');
  assert.equal(jonNow.password, 'rocket2026', 'set on the CURRENT .r2 sign-in');
  assert.equal(byEmail('jon@' + D).password, 'old-retired', 'the retired sign-in is untouched');
  assert.deepEqual(signIns, ['jon.r2@' + D]);
  assert.equal(await page.locator('.login-box b').textContent(), 'jon');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('the same link again says it has been used, and offers a new one', async () => {
  const { page, context } = await newPage({ width: 390, height: 844 });
  await page.goto(jonLink);
  await page.getByRole('heading', { name: 'This link has been used' }).waitFor();
  await page.locator('[name="loginId"]').fill('jon');
  await page.getByRole('button', { name: 'Email me a new link' }).click();
  await page.getByText("parent's email on our records").waitFor();
  assert.equal(mails.length, 2);
  await shot(page, 'reset-used');
  await context.close();
});

await step('a Google-only parent: the typed email carries over, and the password is ADDED to the same account', async () => {
  const { page, context, errors } = await newPage();
  await page.goto(SITE + '/student/');
  const card = page.locator('#accountCard');
  await card.getByRole('button', { name: 'Username & password' }).click();
  await card.locator('[name="loginId"]').fill('dad@gmail.com');
  await card.getByRole('button', { name: 'Forgot password?' }).click();
  assert.equal(await card.locator('[name="resetId"]').inputValue(), 'dad@gmail.com');
  await card.getByRole('button', { name: 'Email me a reset link' }).click();
  await card.getByText('If that email has a Polymath account').waitFor();
  const mail = mails.at(-1).mail;
  assert.deepEqual(mail.to, ['dad@gmail.com']);
  assert.match(mail.message.text, /you sign in with Google now; this adds a password to the same account/);
  await page.goto(linkOf(mail));
  await page.getByText('This adds a password to the').waitFor();
  await shot(page, 'reset-google');
  await page.locator('[name="password"]').fill('family-pass-1');
  await page.locator('[name="confirm"]').fill('family-pass-1');
  await page.getByRole('button', { name: 'Save my new password' }).click();
  await page.getByText('You are signed in').waitFor();
  assert.deepEqual(googleDad.providers.sort(), ['google.com', 'password']);
  assert.equal(users.size, 3, 'no second account');
  assert.deepEqual(errors, []);
  await context.close();
});

await step('a made-up link asks for a reset link instead', async () => {
  const { page, context } = await newPage();
  await page.goto(SITE + '/student/reset-password.html#t=' + 'q'.repeat(43));
  await page.getByRole('heading', { name: 'Ask for a reset link' }).waitFor();
  await page.goto(SITE + '/student/reset-password.html');
  await page.getByRole('heading', { name: 'Ask for a reset link' }).waitFor();
  await context.close();
});

await step('confirm-email.html: the link from admin@polymathlc.com.sg confirms the address, once', async () => {
  const yahoo = addUser('lee.parent@yahoo.com', ['password'], 'whatever1');
  yahoo.emailVerified = false;
  const out = await service.verifySend({ idToken: ('test-id-' + yahoo.uid).padEnd(120, '-') }, '198.51.100.1');
  assert.equal(out.sent, true);
  const mail = mails.at(-1).mail;
  assert.equal(mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  const link = (mail.message.text.match(/https:\/\/polymathlc\.com\.sg\/student\/confirm-email\.html#t=[A-Za-z0-9_-]+/) || [])[0];
  assert.ok(link);
  const { page, context, errors } = await newPage({ width: 390, height: 844 });
  await page.goto(link);
  await page.getByRole('heading', { name: 'Your email is confirmed' }).waitFor();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(yahoo.emailVerified, true);
  await shot(page, 'confirm-done');
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByRole('heading', { name: 'This link has already been used' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

await browser.close();
console.log(`\nAll ${passed} password reset browser checks passed.`);
