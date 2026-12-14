'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createService, parseLoginId, usernameCandidates, usernameOf, accountLabel, validatePassword, validateToken, buildMail,
  sha256, ORIGINS, SENDER, MAIL_PREFIX, RESET_PAGE, TOKEN_LIFE_MS, LIMITS, ResetError
} = require('../service');
const { toUser } = require('../repository');

const D = 'students.sciencequest.app';
const NOW = Date.UTC(2026, 11, 14, 5);

/* An in-memory stand-in for Firestore + Firebase Auth. */
function world() {
  const users = new Map();          // uid -> user
  const access = new Map();         // uid -> studentAccess
  const invites = [];
  const limits = new Map();
  const tokens = new Map();
  const mails = [];
  const smoke = [];
  const passwords = new Map();
  let nextUid = 1;
  const addUser = (email, providers = ['password'], extra = {}) => {
    const user = Object.assign({ uid: 'u' + nextUid++, email, disabled: false, providers: providers.slice(), displayName: '' }, extra);
    users.set(user.uid, user);
    return user;
  };
  const store = {
    async consume(quotas) {
      if (quotas.some(q => (limits.get(q.id) || 0) >= q.maximum)) throw new ResetError(429, 'too-many-requests');
      quotas.forEach(q => limits.set(q.id, (limits.get(q.id) || 0) + 1));
    },
    async studentAccessFor(uid) { return access.get(uid) || null; },
    async uidsWithParentEmail(email, max) { return [...access.entries()].filter(([, r]) => r.parentEmail === email).map(([uid]) => uid).slice(0, max); },
    async hasPendingInvite(email) { return invites.some(i => i.emailLower === email && !['joined', 'revoked'].includes(i.status || 'pending')); },
    async saveRequest({ tokens: rows, mailId, mail, smoke: isSmoke }) {
      rows.forEach(r => { assert.ok(!tokens.has(r.hash)); tokens.set(r.hash, Object.assign({}, r.data)); });
      (isSmoke ? smoke : mails).push({ id: mailId, mail });
    },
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
  };
  const auth = {
    async userByEmail(email) { for (const u of users.values()) if (u.email.toLowerCase() === email.toLowerCase()) return u; return null; },
    async userByUid(uid) { return users.get(uid) || null; },
    async createUser(email) { return addUser(email, []); },
    async verifyIdToken(idToken) {
      const m = /^id-token-for-(\S+?)-x+$/.exec(idToken);
      if (!m || !users.has(m[1])) throw new Error('bad token');
      return { uid: m[1], email: users.get(m[1]).email };
    },
    async setVerified(uid) { users.get(uid).emailVerified = true; },
    async setPassword(uid, password, verify) {
      const u = users.get(uid);
      passwords.set(uid, password);
      if (!u.providers.includes('password')) u.providers.push('password');
      if (verify) u.emailVerified = true;
    }
  };
  let clock = NOW;
  let tokenCount = 0;
  const reports = [];
  const service = createService({
    store, auth, now: () => clock,
    token: () => ('tok' + String(++tokenCount).padStart(4, '0')).padEnd(43, 'x'),
    mailId: () => 'm' + String(tokenCount).padStart(31, '0'),
    report: code => reports.push(code)
  });
  return { users, access, invites, limits, tokens, mails, smoke, passwords, addUser, service, reports,
    tick: ms => { clock += ms; }, get now() { return clock; } };
}
const tokenFrom = link => link.slice(link.indexOf('#t=') + 3);
const linksIn = mail => (mail.message.text.match(/https:\/\/polymathlc\.com\.sg\/student\/reset-password\.html#t=[A-Za-z0-9_-]+/g) || []);

/* ------------------------------ pure helpers ------------------------------ */

test('parseLoginId reads emails, usernames and the hidden username address', () => {
  assert.deepEqual(parseLoginId('  Parent@Gmail.com '), { kind: 'email', value: 'parent@gmail.com' });
  assert.deepEqual(parseLoginId('Jon.Tan'), { kind: 'username', value: 'jon.tan' });
  assert.deepEqual(parseLoginId('jon@' + D), { kind: 'username', value: 'jon' });
  assert.deepEqual(parseLoginId('jon.r3@' + D), { kind: 'username', value: 'jon' });
  for (const bad of ['', '   ', 'a', 'has space', 'x@y', 'bad\u0000@gmail.com', 42, null, 'a'.repeat(300)])
    assert.throws(() => parseLoginId(bad), e => e instanceof ResetError && e.status === 400);
});

test('usernameCandidates lists base then .r2 … .r9', () => {
  const list = usernameCandidates('jon');
  assert.equal(list.length, 9);
  assert.equal(list[0], 'jon@' + D);
  assert.equal(list[8], 'jon.r9@' + D);
  assert.equal(usernameOf('jon.r4@' + D), 'jon');
  assert.equal(usernameOf('parent@gmail.com'), '');
  assert.equal(accountLabel({ email: 'jon.r2@' + D }), 'username jon');
  assert.equal(accountLabel({ email: 'Mum@Gmail.com' }), 'mum@gmail.com');
});

test('passwords and tokens are checked', () => {
  assert.equal(validatePassword('comet1234'), 'comet1234');
  for (const bad of ['short', '        ', 'x'.repeat(129), 'tab\tinside1', 12345678])
    assert.throws(() => validatePassword(bad), ResetError);
  assert.ok(validateToken('a'.repeat(43)));
  assert.throws(() => validateToken('short'), ResetError);
  assert.throws(() => validateToken('a'.repeat(42) + '!'), ResetError);
});

test('the email comes from admin@polymathlc.com.sg with one button per account', () => {
  const mail = buildMail('mum@gmail.com', [
    { email: 'mum@gmail.com', google: true, password: false, link: RESET_PAGE + '#t=AAA' },
    { email: 'jon@' + D, username: 'jon', childName: 'Jon Tan', link: RESET_PAGE + '#t=BBB' }
  ]);
  assert.equal(mail.from, SENDER);
  assert.equal(mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.equal(mail.replyTo, 'admin@polymathlc.com.sg');
  assert.deepEqual(mail.to, ['mum@gmail.com']);
  assert.equal(mail.message.subject, 'Reset your Polymath passwords');
  assert.match(mail.message.text, /Username: jon \(Jon Tan\)/);
  assert.match(mail.message.text, /adds a password to the same account/);
  assert.equal((mail.message.html.match(/Choose a new password/g) || []).length, 2);
  assert.match(mail.message.html, /#t=AAA/);
  assert.match(mail.message.html, /#t=BBB/);
  const one = buildMail('a@b.co', [{ email: 'a@b.co', created: true, link: RESET_PAGE + '#t=C' }]);
  assert.equal(one.message.subject, 'Set your Polymath password');
  assert.match(one.message.html, /Set my password/);
  // Nothing a person typed is put into the HTML unescaped.
  const evil = buildMail('a@b.co', [{ email: 'a@b.co', username: 'x', childName: '<script>', link: RESET_PAGE + '#t=D' }]);
  assert.doesNotMatch(evil.message.html, /<script>/);
});

/* ------------------------------ requests ------------------------------ */

test('an email account (password) gets one link, mailed to itself', async () => {
  const w = world();
  w.addUser('dad@example.com', ['password']);
  const out = await w.service.request({ id: 'Dad@Example.com' }, '1.1.1.1');
  assert.deepEqual(out, { accepted: true, kind: 'email' });
  assert.equal(w.mails.length, 1);
  assert.deepEqual(w.mails[0].mail.to, ['dad@example.com']);
  assert.ok(w.mails[0].id.startsWith(MAIL_PREFIX));
  assert.equal(linksIn(w.mails[0].mail).length, 1);
  // Only the hash of the secret is stored.
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  assert.ok(w.tokens.has(sha256(secret)));
  assert.ok(![...w.tokens.keys()].includes(secret));
});

test('a Google-only parent gets a link that ADDS a password to the same account', async () => {
  const w = world();
  const mum = w.addUser('mum@gmail.com', ['google.com']);
  await w.service.request({ id: 'mum@gmail.com' }, '1.1.1.1');
  assert.match(w.mails[0].mail.message.text, /you sign in with Google now/);
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  const checked = await w.service.check({ token: secret });
  assert.equal(checked.ok, true);
  assert.equal(checked.google, true);
  assert.equal(checked.label, 'mum@gmail.com');
  const done = await w.service.set({ token: secret, password: 'NewPass2026' }, '1.1.1.1');
  assert.deepEqual(done, { ok: true, signInEmail: 'mum@gmail.com', label: 'mum@gmail.com', username: null });
  assert.equal(w.passwords.get(mum.uid), 'NewPass2026');
  assert.deepEqual(mum.providers.sort(), ['google.com', 'password']);
  assert.equal(mum.emailVerified, true);
  assert.equal(w.users.size, 1, 'no second account is made');
});

test('a username reaches its parent through the enrolment record, at its CURRENT .rN sign-in', async () => {
  const w = world();
  const base = w.addUser('jon@' + D);
  const r2 = w.addUser('jon.r2@' + D);
  const r3 = w.addUser('jon.r3@' + D);
  w.access.set(r3.uid, { parentEmail: 'mum@gmail.com', children: [{ name: 'Jon Tan' }] });
  await w.service.request({ id: 'JON' }, '1.1.1.1');
  assert.equal(w.mails.length, 1);
  assert.deepEqual(w.mails[0].mail.to, ['mum@gmail.com']);
  assert.match(w.mails[0].mail.message.text, /Username: jon \(Jon Tan\)/);
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  const done = await w.service.set({ token: secret, password: 'comet12345' }, '1.1.1.1');
  assert.equal(done.signInEmail, 'jon.r3@' + D);
  assert.equal(done.username, 'jon');
  assert.equal(w.passwords.get(r3.uid), 'comet12345');
  assert.ok(!w.passwords.has(base.uid) && !w.passwords.has(r2.uid));
  assert.equal(r3.emailVerified, undefined, 'a username has no inbox to verify');
});

test('a username whose record is on an older sign-in still finds the parent', async () => {
  const w = world();
  const base = w.addUser('amy@' + D);
  w.addUser('amy.r2@' + D);
  w.access.set(base.uid, { parentEmail: 'pa@example.com' });
  await w.service.request({ id: 'amy' }, '1.1.1.1');
  assert.deepEqual(w.mails[0].mail.to, ['pa@example.com']);
});

test('a disabled replacement is skipped', async () => {
  const w = world();
  const base = w.addUser('kim@' + D);
  w.addUser('kim.r2@' + D, ['password'], { disabled: true });
  w.access.set(base.uid, { parentEmail: 'pa@example.com' });
  await w.service.request({ id: 'kim' }, '1.1.1.1');
  const done = await w.service.set({ token: tokenFrom(linksIn(w.mails[0].mail)[0]), password: 'abcdefgh1' }, '1.1.1.1');
  assert.equal(done.signInEmail, 'kim@' + D);
});

test('a username with no parent email sends nothing but answers the same', async () => {
  const w = world();
  w.addUser('solo@' + D);
  const out = await w.service.request({ id: 'solo' }, '1.1.1.1');
  assert.deepEqual(out, { accepted: true, kind: 'username' });
  assert.equal(w.mails.length, 0);
  assert.ok(w.reports.includes('reset-not-sent:username-without-parent-email'));
});

test('an unknown address answers the same and sends nothing', async () => {
  const w = world();
  assert.deepEqual(await w.service.request({ id: 'nobody@example.com' }, '1.1.1.1'), { accepted: true, kind: 'email' });
  assert.deepEqual(await w.service.request({ id: 'nobody' }, '1.1.1.1'), { accepted: true, kind: 'username' });
  assert.equal(w.mails.length, 0);
});

test('a parent who never signed up gets links for the children the centre made', async () => {
  const w = world();
  const jon = w.addUser('jon@' + D);
  const amy = w.addUser('amy@' + D);
  const amy2 = w.addUser('amy.r2@' + D);
  w.access.set(jon.uid, { parentEmail: 'mum@gmail.com', children: [{ name: 'Jon' }] });
  w.access.set(amy.uid, { parentEmail: 'mum@gmail.com', children: [{ name: 'Amy' }] });
  await w.service.request({ id: 'mum@gmail.com' }, '1.1.1.1');
  assert.equal(w.mails.length, 1);
  const links = linksIn(w.mails[0].mail);
  assert.equal(links.length, 2);
  const rows = links.map(l => w.tokens.get(sha256(tokenFrom(l))));
  assert.deepEqual(rows.map(r => r.uid).sort(), [jon.uid, amy2.uid].sort());
});

test('a parent with their own account ALSO gets the children\'s links', async () => {
  const w = world();
  const mum = w.addUser('mum@gmail.com', ['google.com']);
  const jon = w.addUser('jon@' + D);
  w.access.set(mum.uid, { parentEmail: 'mum@gmail.com' });
  w.access.set(jon.uid, { parentEmail: 'mum@gmail.com' });
  await w.service.request({ id: 'mum@gmail.com' }, '1.1.1.1');
  const rows = linksIn(w.mails[0].mail).map(l => w.tokens.get(sha256(tokenFrom(l))));
  assert.deepEqual(rows.map(r => r.uid), [mum.uid, jon.uid]);
});

test('an invited parent with no account yet gets a "set your password" link', async () => {
  const w = world();
  w.invites.push({ emailLower: 'new@example.com', status: 'pending' });
  await w.service.request({ id: 'new@example.com' }, '1.1.1.1');
  assert.equal(w.users.size, 1);
  assert.equal(w.mails[0].mail.message.subject, 'Set your Polymath password');
  const done = await w.service.set({ token: tokenFrom(linksIn(w.mails[0].mail)[0]), password: 'welcome2026' }, '1.1.1.1');
  assert.equal(done.signInEmail, 'new@example.com');
  // A joined or revoked invitation does not make an account.
  const w2 = world();
  w2.invites.push({ emailLower: 'old@example.com', status: 'revoked' });
  await w2.service.request({ id: 'old@example.com' }, '1.1.1.1');
  assert.equal(w2.users.size, 0);
  assert.equal(w2.mails.length, 0);
});

test('a disabled account gets nothing', async () => {
  const w = world();
  w.addUser('gone@example.com', ['password'], { disabled: true });
  await w.service.request({ id: 'gone@example.com' }, '1.1.1.1');
  assert.equal(w.mails.length, 0);
});

test('the deploy check\'s reserved domain never reaches the real mail queue', async () => {
  const w = world();
  w.addUser('probe@polymath-smoke.invalid', ['google.com']);
  await w.service.request({ id: 'probe@polymath-smoke.invalid' }, '1.1.1.1');
  assert.equal(w.mails.length, 0);
  assert.equal(w.smoke.length, 1);
});

/* ------------------------------ links ------------------------------ */

test('a link works once', async () => {
  const w = world();
  w.addUser('dad@example.com');
  await w.service.request({ id: 'dad@example.com' }, '1.1.1.1');
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  assert.equal((await w.service.set({ token: secret, password: 'firstpass1' }, '1.1.1.1')).ok, true);
  assert.deepEqual(await w.service.set({ token: secret, password: 'secondpass2' }, '1.1.1.1'), { ok: false, error: 'link-used' });
  assert.deepEqual(await w.service.check({ token: secret }), { ok: false, error: 'link-used' });
});

test('a link expires after 60 minutes', async () => {
  const w = world();
  w.addUser('dad@example.com');
  await w.service.request({ id: 'dad@example.com' }, '1.1.1.1');
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  assert.equal((await w.service.check({ token: secret })).minutesLeft, 60);
  w.tick(TOKEN_LIFE_MS);
  assert.deepEqual(await w.service.check({ token: secret }), { ok: false, error: 'link-expired' });
  assert.deepEqual(await w.service.set({ token: secret, password: 'latepass12' }, '1.1.1.1'), { ok: false, error: 'link-expired' });
});

test('an unknown link is refused', async () => {
  const w = world();
  assert.deepEqual(await w.service.check({ token: 'z'.repeat(43) }), { ok: false, error: 'link-invalid' });
});

test('a too-short password is refused before the link is used up', async () => {
  const w = world();
  w.addUser('dad@example.com');
  await w.service.request({ id: 'dad@example.com' }, '1.1.1.1');
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  await assert.rejects(w.service.set({ token: secret, password: 'short' }, '1.1.1.1'), e => e.code === 'password-too-short');
  assert.equal((await w.service.check({ token: secret })).ok, true);
});

/* ------------------------------ limits ------------------------------ */

test('the same account can be asked for 3 times an hour', async () => {
  const w = world();
  w.addUser('dad@example.com');
  for (let i = 0; i < LIMITS.perIdHour; i++) await w.service.request({ id: 'dad@example.com' }, '1.1.1.' + i);
  await assert.rejects(w.service.request({ id: 'dad@example.com' }, '9.9.9.9'), e => e.status === 429);
  w.tick(2 * 3600000);
  await w.service.request({ id: 'dad@example.com' }, '9.9.9.9');
  assert.equal(w.mails.length, LIMITS.perIdHour + 1);
});

test('one address can ask 12 times an hour', async () => {
  const w = world();
  for (let i = 0; i < LIMITS.perIpHour; i++) await w.service.request({ id: 'user' + i + '@example.com' }, '5.5.5.5');
  await assert.rejects(w.service.request({ id: 'another@example.com' }, '5.5.5.5'), e => e.status === 429);
});

/* ------------------------------ HTTP ------------------------------ */

function call(service, { origin = ORIGINS[0], method = 'POST', type = 'application/json', body, ip = '2.2.2.2' } = {}) {
  const headers = { origin, 'content-type': type };
  return new Promise(resolve => {
    const res = {
      headers: {}, statusCode: 0,
      set(k, v) { this.headers[k] = v; return this; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload, headers: this.headers }); },
      send(payload) { resolve({ status: this.statusCode, body: payload, headers: this.headers }); }
    };
    service.handler({ method, body, ip, get: k => headers[k.toLowerCase()], rawBody: Buffer.from(JSON.stringify(body ?? null)) }, res);
  });
}

test('HTTP: only the Polymath sites may call it', async () => {
  const w = world();
  assert.equal((await call(w.service, { origin: 'https://evil.example' , body: { action: 'request', id: 'a@b.co' } })).status, 403);
  const pre = await call(w.service, { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['Access-Control-Allow-Origin'], ORIGINS[0]);
  for (const origin of ORIGINS) assert.equal((await call(w.service, { origin, body: { action: 'request', id: 'nobody@example.com' } })).status, 202);
});

test('HTTP: request → check → set, end to end', async () => {
  const w = world();
  w.addUser('mum@gmail.com', ['google.com']);
  const asked = await call(w.service, { body: { action: 'request', id: 'mum@gmail.com' } });
  assert.deepEqual([asked.status, asked.body], [202, { accepted: true, kind: 'email' }]);
  const secret = tokenFrom(linksIn(w.mails[0].mail)[0]);
  const checked = await call(w.service, { body: { action: 'check', token: secret } });
  assert.equal(checked.status, 200);
  const done = await call(w.service, { body: { action: 'set', token: secret, password: 'GoodPass99' } });
  assert.equal(done.status, 200);
  assert.equal(done.body.signInEmail, 'mum@gmail.com');
  const again = await call(w.service, { body: { action: 'set', token: secret, password: 'GoodPass99' } });
  assert.deepEqual([again.status, again.body.error], [410, 'link-used']);
});

test('HTTP: bad input is a 400, wrong method 405, not JSON 415, too big 413', async () => {
  const w = world();
  assert.equal((await call(w.service, { body: { action: 'request', id: '' } })).status, 400);
  assert.equal((await call(w.service, { body: { action: 'dance' } })).status, 400);
  assert.equal((await call(w.service, { body: [1] })).status, 400);
  assert.equal((await call(w.service, { method: 'GET' })).status, 405);
  assert.equal((await call(w.service, { type: 'text/plain', body: {} })).status, 415);
  assert.equal((await call(w.service, { body: { action: 'request', id: 'x'.repeat(5000) } })).status, 413);
  const short = await call(w.service, { body: { action: 'set', token: 'a'.repeat(43), password: 'abc' } });
  assert.deepEqual([short.status, short.body.error], [400, 'password-too-short']);
});

test('HTTP: a storage failure is a 503 that leaks nothing', async () => {
  const w = world();
  const broken = createService({
    store: { consume: async () => { throw new Error('secret provider text mum@gmail.com'); } },
    auth: {}, report: code => w.reports.push(code)
  });
  const out = await call(broken, { body: { action: 'request', id: 'mum@gmail.com' } });
  assert.deepEqual([out.status, out.body], [503, { ok: false, error: 'temporarily-unavailable' }]);
  assert.ok(!w.reports.some(r => r.includes('mum@')));
});

test('toUser reads the Admin SDK user record', () => {
  assert.deepEqual(toUser({ uid: 'a', email: 'x@y.co', disabled: false, emailVerified: true, providerData: [{ providerId: 'google.com' }] }),
    { uid: 'a', email: 'x@y.co', disabled: false, displayName: '', emailVerified: true, providers: ['google.com'] });
  assert.equal(toUser(null), null);
});

/* ------------------------------ confirm your email (v1.1.0) ------------------------------ */
const idTokenFor = user => ('id-token-for-' + user.uid + '-').padEnd(160, 'x');
const confirmLinksIn = mail => (mail.message.text.match(/https:\/\/polymathlc\.com\.sg\/student\/confirm-email\.html#t=[A-Za-z0-9_-]+/g) || []);
const { buildVerifyMail, CONFIRM_PAGE, VERIFY_LIFE_MS } = require('../service');

test('verify: a new Yahoo password account gets its confirmation link from admin@polymathlc.com.sg', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  const out = await w.service.verifySend({ idToken: idTokenFor(mum) }, '1.1.1.1');
  assert.deepEqual(out, { ok: true, sent: true, email: 'mum@yahoo.com' });
  const mail = w.mails[0].mail;
  assert.equal(mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.deepEqual(mail.to, ['mum@yahoo.com']);
  assert.equal(mail.message.subject, 'Confirm your email for Polymath');
  assert.ok(w.mails[0].id.startsWith('polymath-online-'), 'a path browsers cannot read');
  const link = confirmLinksIn(mail)[0];
  assert.ok(link && link.startsWith(CONFIRM_PAGE + '#t='));
  const done = await w.service.verifyConfirm({ token: tokenFrom(link) }, '1.1.1.1');
  assert.deepEqual(done, { ok: true, email: 'mum@yahoo.com' });
  assert.equal(mum.emailVerified, true);
  assert.deepEqual(await w.service.verifyConfirm({ token: tokenFrom(link) }, '1.1.1.1'), { ok: false, error: 'link-used' });
});

test('verify: already confirmed, a username, or a bad token sends nothing', async () => {
  const w = world();
  const done = w.addUser('dad@gmail.com', ['google.com'], { emailVerified: true });
  assert.deepEqual(await w.service.verifySend({ idToken: idTokenFor(done) }, '1.1.1.1'), { ok: true, sent: false, already: true });
  const kid = w.addUser('jon@' + D);
  await assert.rejects(w.service.verifySend({ idToken: idTokenFor(kid) }, '1.1.1.1'), e => e.code === 'nothing-to-confirm');
  await assert.rejects(w.service.verifySend({ idToken: 'x'.repeat(200) }, '1.1.1.1'), e => e.status === 401);
  await assert.rejects(w.service.verifySend({}, '1.1.1.1'), e => e.status === 400);
  assert.equal(w.mails.length, 0);
});

test('verify: 3 links an hour per account', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  for (let i = 0; i < 3; i++) await w.service.verifySend({ idToken: idTokenFor(mum) }, '1.1.1.' + i);
  await assert.rejects(w.service.verifySend({ idToken: idTokenFor(mum) }, '9.9.9.9'), e => e.status === 429);
});

test('verify: the link lasts 24 hours', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  await w.service.verifySend({ idToken: idTokenFor(mum) }, '1.1.1.1');
  w.tick(VERIFY_LIFE_MS);
  assert.deepEqual(await w.service.verifyConfirm({ token: tokenFrom(confirmLinksIn(w.mails[0].mail)[0]) }, '1.1.1.1'), { ok: false, error: 'link-expired' });
});

test('verify: a confirm link can never set a password, and a reset link can never confirm', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  await w.service.verifySend({ idToken: idTokenFor(mum) }, '1.1.1.1');
  const confirm = tokenFrom(confirmLinksIn(w.mails[0].mail)[0]);
  assert.deepEqual(await w.service.set({ token: confirm, password: 'hijack1234' }, '1.1.1.1'), { ok: false, error: 'link-invalid' });
  assert.deepEqual(await w.service.check({ token: confirm }), { ok: false, error: 'link-invalid' });
  await w.service.request({ id: 'mum@yahoo.com' }, '1.1.1.1');
  const reset = tokenFrom(linksIn(w.mails[1].mail)[0]);
  assert.deepEqual(await w.service.verifyConfirm({ token: reset }, '1.1.1.1'), { ok: false, error: 'link-invalid' });
  assert.notEqual(mum.emailVerified, true);
  assert.equal((await w.service.verifyConfirm({ token: confirm }, '1.1.1.1')).ok, true, 'the confirm link still works');
});

test('verify: a link for an address the account no longer has is refused', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  await w.service.verifySend({ idToken: idTokenFor(mum) }, '1.1.1.1');
  mum.email = 'other@yahoo.com';
  assert.deepEqual(await w.service.verifyConfirm({ token: tokenFrom(confirmLinksIn(w.mails[0].mail)[0]) }, '1.1.1.1'), { ok: false, error: 'link-invalid' });
  assert.notEqual(mum.emailVerified, true);
});

test('verify: HTTP actions', async () => {
  const w = world();
  const mum = w.addUser('mum@yahoo.com', ['password']);
  const sent = await call(w.service, { body: { action: 'verify-send', idToken: idTokenFor(mum) } });
  assert.deepEqual([sent.status, sent.body.sent], [200, true]);
  const bad = await call(w.service, { body: { action: 'verify-send', idToken: 'y'.repeat(200) } });
  assert.deepEqual([bad.status, bad.body.error], [401, 'invalid-id-token']);
  const ok = await call(w.service, { body: { action: 'verify-confirm', token: tokenFrom(confirmLinksIn(w.mails[0].mail)[0]) } });
  assert.deepEqual([ok.status, ok.body.ok], [200, true]);
  const again = await call(w.service, { body: { action: 'verify-confirm', token: tokenFrom(confirmLinksIn(w.mails[0].mail)[0]) } });
  assert.deepEqual([again.status, again.body.error], [410, 'link-used']);
  assert.doesNotMatch(buildVerifyMail('<b>@x.co', CONFIRM_PAGE + '#t=a').message.html, /<b>@x/);
});
