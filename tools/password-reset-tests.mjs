// 🔑 Forgot password (My Polymath v1.15.0, 14 Dec 2026): the browser side, without a browser.
//   node --test tools/password-reset-tests.mjs
// The server has its own tests (password-reset-function/functions/test); the real
// Chromium walk-through is tools/password-reset-browser.mjs; the live check after a
// deploy is tools/password-reset-live.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const R = require('../student/password-reset.js');
const S = require('../password-reset-function/functions/service.js');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('the browser and the server agree on the endpoint, the page and the password length', () => {
  assert.equal(R.ENDPOINT, 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset');
  assert.equal(R.MIN_PASSWORD, S.MIN_PASSWORD);
  assert.equal(S.RESET_PAGE, 'https://polymathlc.com.sg/student/reset-password.html');
  assert.ok(fs.existsSync(path.join(root, 'student/reset-password.html')));
  assert.ok(read('student/email-sign-in.js').includes("var RESET_SERVICE = '" + R.ENDPOINT + "'"), 'the email dialog calls the same service');
  // Every site that serves the button may call the service.
  for (const origin of ['https://polymathlc.com.sg', 'https://www.polymathlc.com.sg', 'https://polymathlc.github.io']) assert.ok(S.ORIGINS.includes(origin));
});

test('tokenFrom reads #t= (and ?t=) and nothing shorter', () => {
  const t = 'A'.repeat(43);
  assert.equal(R.tokenFrom('https://polymathlc.com.sg/student/reset-password.html#t=' + t), t);
  assert.equal(R.tokenFrom('https://x/?t=' + t), t);
  assert.equal(R.tokenFrom('https://x/#t=short'), '');
  assert.equal(R.tokenFrom(''), '');
});

test('request posts the typed id and returns the answer', async () => {
  let sent = null;
  const out = await R.request('  jon ', async (url, options) => { sent = { url, options }; return { ok: true, status: 202, json: async () => ({ accepted: true, kind: 'username' }) }; });
  assert.deepEqual(out, { accepted: true, kind: 'username' });
  assert.equal(sent.url, R.ENDPOINT);
  assert.equal(sent.options.method, 'POST');
  assert.deepEqual(JSON.parse(sent.options.body), { action: 'request', id: 'jon' });
  assert.equal(sent.options.credentials, 'omit');
  await assert.rejects(R.request('   ', answer(202, {})), e => e.code === 'invalid-id');
});

test('a used / expired link is an answer (410), not a failure', async () => {
  assert.deepEqual(await R.check('x'.repeat(43), answer(410, { ok: false, error: 'link-used' })), { ok: false, error: 'link-used' });
  assert.deepEqual(await R.set('x'.repeat(43), 'longenough', answer(410, { ok: false, error: 'link-expired' })), { ok: false, error: 'link-expired' });
});

test('failures carry the server\'s code, or "network"', async () => {
  await assert.rejects(R.request('jon', answer(429, { error: 'too-many-requests' })), e => e.code === 'too-many-requests');
  await assert.rejects(R.request('jon', answer(429, {})), e => e.code === 'too-many-requests');
  await assert.rejects(R.request('jon', answer(503, {})), e => e.code === 'temporarily-unavailable');
  await assert.rejects(R.request('jon', async () => { throw new TypeError('Failed to fetch'); }), e => e.code === 'network');
  await assert.rejects(R.set('x'.repeat(43), 'short', answer(200, {})), e => e.code === 'password-too-short', 'checked before any call');
});

test('every code has plain words; the inbox words say who sends it', () => {
  for (const code of ['invalid-id', 'too-many-requests', 'password-too-short', 'link-used', 'link-expired', 'link-invalid', 'network', 'temporarily-unavailable'])
    assert.ok(R.message(code).length > 20 && !/undefined/.test(R.message(code)), code);
  assert.match(R.message('something-new'), /WhatsApp/);
  assert.match(R.sentText('username'), /parent's email on our records/);
  assert.match(R.sentText('email'), /admin@polymathlc\.com\.sg/);
});

test('/student loads the reset client before the sign-in card, and the card has "Forgot password?"', () => {
  const page = read('student/index.html');
  const at = text => page.indexOf(text);
  assert.ok(at('<script src="password-reset.js?v=1.1.0"></script>') > 0);
  assert.ok(at('<script src="password-reset.js') < at('<script src="student-account.js'));
  const account = read('student/student-account.js');
  assert.equal((account.match(/data-account="forgot">Forgot password\?<\/button>/g) || []).length, 2, 'on the Google buttons and on the password form');
  assert.ok(account.includes("data-account-form=\"reset\""));
  assert.ok(account.includes("else if (action === 'forgot') openReset();"));
});

test('the reset page takes the link out of the address bar and never sends a referrer', () => {
  const page = read('student/reset-password.html');
  assert.ok(page.includes('<meta name="referrer" content="no-referrer">'));
  assert.ok(page.includes("history.replaceState(null, '', location.pathname)"));
  assert.ok(page.includes('<meta name="robots" content="noindex">'));
  assert.ok(page.indexOf('<script src="password-reset.js') < page.indexOf('firebase-auth-compat.js'));
  assert.ok(page.includes('signInWithEmailAndPassword(out.signInEmail, pass)'), 'signs the person straight in');
});

test('the reset emails go only where browsers cannot read them', () => {
  // mail/polymath-online-* is closed to every browser by the live Polymath Online rules.
  assert.ok(S.MAIL_PREFIX.startsWith('polymath-online-'));
  const rules = read('tools/online-rules.mjs');
  assert.ok(rules.includes("request.path[4].matches('^polymath-online-.*$')"));
  assert.ok(rules.includes("'onlineSettings'"), 'and onlineSettings/** (tokens, counters) too');
});
