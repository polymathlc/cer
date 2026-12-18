'use strict';
// 🎁 Free trial links (trial.js): the whole life of a link on an in-memory stand-in of
// Firestore and Firebase Auth, with a clock the tests move forward.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createService, ResetError, sha256 } = require('../service');
const T = require('../trial');

const NOW = Date.UTC(2026, 11, 18, 4);
const DAY = 24 * 3600000;
const ADMIN = 'chungzhikai@gmail.com';

function world() {
  const users = new Map();
  const access = new Map();       // uid -> studentAccess record (times in ms)
  const members = new Map();      // uid -> onlineMembers row
  const links = new Map();        // id -> row
  const limits = new Map();
  const reports = [];
  let clock = NOW;
  let n = 0;
  const addUser = (email, verified = true) => {
    const user = { uid: 'u' + (++n), email, emailVerified: verified, disabled: false, providers: ['password'] };
    users.set(user.uid, user);
    return user;
  };
  const idTokenOf = user => ('id-token-for-' + user.uid + '-').padEnd(140, 'x');
  const apply = (target, patch) => {
    Object.keys(patch).forEach(k => { if (patch[k] === T.DELETE) delete target[k]; else target[k] = patch[k]; });
    return target;
  };
  const store = {
    async consume(quotas) {
      if (quotas.some(q => (limits.get(q.id) || 0) >= q.maximum)) throw new ResetError(429, 'too-many-requests');
      quotas.forEach(q => limits.set(q.id, (limits.get(q.id) || 0) + 1));
    },
    async trialCreateLink(id, row) { assert.ok(!links.has(id)); links.set(id, Object.assign({}, row)); },
    async trialReadLink(id) { return links.has(id) ? Object.assign({}, links.get(id), { id }) : null; },
    async trialUpdateLink(id, patch) { apply(links.get(id), patch); },
    async trialListLinks(max) {
      return [...links.entries()].map(([id, r]) => Object.assign({}, r, { id })).sort((a, b) => b.createdAt - a.createdAt).slice(0, max);
    },
    async trialAccountsFor(uids) {
      const out = {};
      uids.forEach(uid => { out[uid] = access.has(uid) ? Object.assign({}, access.get(uid)) : null; });
      return out;
    },
    async trialStart(id, uid, decide) {
      const row = links.has(id) ? Object.assign({}, links.get(id), { id }) : null;
      const account = access.has(uid) ? Object.assign({}, access.get(uid)) : null;
      const out = decide(row, account);
      if (!out || out.error) return out || { error: 'link-invalid' };
      access.set(uid, Object.assign({}, out.access));
      apply(links.get(id), out.link);
      return { ok: true };
    },
    async trialEndAccount(uid, decide) {
      const account = access.has(uid) ? Object.assign({}, access.get(uid)) : null;
      const patch = decide(account);
      if (!patch) return null;
      apply(access.get(uid), patch);
      if (members.has(uid) && patch.status === 'revoked') Object.assign(members.get(uid), { access: [], revoked: true, source: 'student-access' });
      return patch;
    },
    async trialDue(now, max) {
      return [...access.entries()].filter(([, r]) => r.trialDueAt != null && r.trialDueAt <= now).map(([uid]) => uid).slice(0, max);
    },
    // the password service's own methods are not used here
    async cleanup() { return 0; }
  };
  const auth = {
    async verifyIdToken(idToken) {
      const m = /^id-token-for-(\S+?)-x+$/.exec(idToken);
      if (!m || !users.has(m[1])) throw new Error('bad token');
      const u = users.get(m[1]);
      return { uid: u.uid, email: u.email, emailVerified: u.emailVerified };
    }
  };
  let tokens = 0;
  const service = createService({ store, auth, now: () => clock, token: () => ('trial' + String(++tokens).padStart(4, '0')).padEnd(43, 'Q'), report: c => reports.push(c) });
  const admin = addUser(ADMIN);
  return { users, access, members, links, limits, reports, service, trial: service.trial, addUser, idTokenOf, admin,
    tick: ms => { clock += ms; }, get now() { return clock; } };
}
const secretOf = link => link.slice(link.indexOf('#trial=') + 7);

async function newLink(w, level = 'P5', subject = 'math', note = 'Mrs Tan (walk-in)') {
  const out = await w.trial.create({ idToken: w.idTokenOf(w.admin), level, subject, note });
  assert.equal(out.ok, true);
  return out.link;
}

/* --------------------------- admins only --------------------------- */

test('only a verified access admin can create, list or cancel links', async () => {
  const w = world();
  const parent = w.addUser('parent@gmail.com');
  const unverifiedAdmin = w.addUser('admin@polymathlc.com.sg', false);
  const teacher = w.addUser('elsielcr@gmail.com');
  for (const who of [parent, unverifiedAdmin, teacher]) {
    await assert.rejects(w.trial.create({ idToken: w.idTokenOf(who), level: 'P5', subject: 'math' }), e => e.status === 403 && e.code === 'admins-only');
    await assert.rejects(w.trial.list({ idToken: w.idTokenOf(who) }), e => e.status === 403);
    await assert.rejects(w.trial.cancel({ idToken: w.idTokenOf(who), id: 'a'.repeat(64) }), e => e.status === 403);
  }
  await assert.rejects(w.trial.create({ idToken: 'nope', level: 'P5', subject: 'math' }), e => e.status === 401);
  assert.equal(w.links.size, 0);
});

test('a new link carries the chosen level and subject, works for 30 days and stores only its hash as the id', async () => {
  const w = world();
  const link = await newLink(w, 'P6', 'both');
  assert.match(link.link, /^https:\/\/polymathlc\.com\.sg\/student\/#trial=[A-Za-z0-9_-]{43}$/);
  assert.equal(link.id, sha256(secretOf(link.link)));
  assert.equal(link.level, 'P6'); assert.equal(link.levelLabel, 'Primary 6');
  assert.equal(link.subject, 'both'); assert.equal(link.subjectLabel, 'Both Math and Science');
  assert.equal(link.days, 10);
  assert.equal(link.state, 'unused');
  assert.equal(link.expiresAt, NOW + 30 * DAY);
  assert.equal(link.createdBy, ADMIN);
  assert.equal(link.note, 'Mrs Tan (walk-in)');
  await assert.rejects(w.trial.create({ idToken: w.idTokenOf(w.admin), level: 'P9', subject: 'math' }), e => e.code === 'invalid-level');
  await assert.rejects(w.trial.create({ idToken: w.idTokenOf(w.admin), level: 'P5', subject: 'english' }), e => e.code === 'invalid-subject');
});

/* --------------------------- the parent --------------------------- */

test('check tells the page what the link opens, without signing in', async () => {
  const w = world();
  const link = await newLink(w, 'P4', 'science');
  const out = await w.trial.check({ token: secretOf(link.link) }, '1.2.3.4');
  assert.deepEqual(
    { ok: out.ok, level: out.level, levelLabel: out.levelLabel, subject: out.subject, subjectWords: out.subjectWords, days: out.days },
    { ok: true, level: 'P4', levelLabel: 'Primary 4', subject: 'science', subjectWords: 'Science', days: 10 });
  assert.deepEqual(await w.trial.check({ token: 'Z'.repeat(43) }, '1.2.3.4'), { ok: false, error: 'link-invalid' });
  await assert.rejects(w.trial.check({ token: 'short' }, '1.2.3.4'), e => e.code === 'invalid-token');
});

test('starting a trial approves the account for exactly 10 days with the link\'s level and subject', async () => {
  const w = world();
  const link = await newLink(w, 'P5', 'math');
  const parent = w.addUser('mum@yahoo.com', false);   // an unconfirmed email account may start a trial
  const out = await w.trial.start({ token: secretOf(link.link), idToken: w.idTokenOf(parent), parentName: ' Mary  Tan ', childName: 'Jon Tan' }, '1.2.3.4');
  assert.equal(out.ok, true);
  assert.equal(out.endsAt, NOW + 10 * DAY);
  const record = w.access.get(parent.uid);
  assert.equal(record.status, 'approved');
  assert.equal(record.trial, true);
  assert.equal(record.trialEndsAt, NOW + 10 * DAY);
  assert.equal(record.trialDueAt, NOW + 10 * DAY);
  assert.equal(record.trialStartedAt, NOW);
  assert.equal(record.trialLinkId, link.id);
  assert.equal(record.parentName, 'Mary Tan');
  assert.equal(record.parentEmail, 'mum@yahoo.com');
  assert.deepEqual(record.children, [{ name: 'Jon Tan', level: 'P5', subjects: 'math' }]);
  assert.equal(record.childCount, 1);
  assert.equal(record.app, 'trial-link');
  // The link is now used, and says by whom.
  const row = w.links.get(link.id);
  assert.equal(row.usedBy, parent.uid);
  assert.equal(row.usedEmail, 'mum@yahoo.com');
  assert.equal(row.childName, 'Jon Tan');
  const listed = (await w.trial.list({ idToken: w.idTokenOf(w.admin) })).links[0];
  assert.equal(listed.state, 'active');
  assert.equal(listed.endsAt, NOW + 10 * DAY);
});

test('a link works for ONE family: a second account is refused, the same account again is fine', async () => {
  const w = world();
  const link = await newLink(w);
  const a = w.addUser('a@gmail.com'), b = w.addUser('b@gmail.com');
  const body = who => ({ token: secretOf(link.link), idToken: w.idTokenOf(who), parentName: 'Parent', childName: 'Child' });
  assert.equal((await w.trial.start(body(a), 'ip')).ok, true);
  assert.deepEqual(await w.trial.start(body(b), 'ip'), { ok: false, error: 'link-used' });
  const again = await w.trial.start(body(a), 'ip');
  assert.equal(again.ok, true); assert.equal(again.again, true);
  assert.equal(w.access.has(b.uid), false);
  assert.deepEqual(await w.trial.check({ token: secretOf(link.link) }, 'ip'), { ok: false, error: 'link-used' });
});

test('an enrolled student, a staff account or a family that already had a trial cannot start one', async () => {
  const w = world();
  const enrolled = w.addUser('enrolled@gmail.com');
  w.access.set(enrolled.uid, { uid: enrolled.uid, status: 'approved', children: [{ name: 'X', level: 'P6', subjects: 'both' }] });
  const teacher = w.addUser('elsielcr@gmail.com');
  const before = w.addUser('before@gmail.com');
  const first = await newLink(w);
  await assert.rejects(w.trial.start({ token: secretOf(first.link), idToken: w.idTokenOf(before), parentName: 'P', childName: 'Kid' }, 'ip'), e => e.code === 'invalid-parent-name');
  assert.equal((await w.trial.start({ token: secretOf(first.link), idToken: w.idTokenOf(before), parentName: 'Pat', childName: 'Kid' }, 'ip')).ok, true);
  const second = await newLink(w);
  const body = who => ({ token: secretOf(second.link), idToken: w.idTokenOf(who), parentName: 'Pat', childName: 'Kid' });
  assert.deepEqual(await w.trial.start(body(enrolled), 'ip'), { ok: false, error: 'already-enrolled' });
  assert.deepEqual(await w.trial.start(body(teacher), 'ip'), { ok: false, error: 'staff-account' });
  assert.deepEqual(await w.trial.start(body(before), 'ip'), { ok: false, error: 'trial-already-used' });
  // Nothing about the enrolled family changed, and the second link is still unused.
  assert.equal(w.access.get(enrolled.uid).trial, undefined);
  assert.equal(w.links.get(second.id).usedBy, null);
});

test('a family that sent the enrolment form (waiting) can still start a trial', async () => {
  const w = world();
  const parent = w.addUser('waiting@gmail.com');
  w.access.set(parent.uid, { uid: parent.uid, status: 'pending', children: [] });
  const link = await newLink(w, 'P3', 'science');
  const out = await w.trial.start({ token: secretOf(link.link), idToken: w.idTokenOf(parent), parentName: 'Wai Ting', childName: 'Kid One' }, 'ip');
  assert.equal(out.ok, true);
  assert.equal(w.access.get(parent.uid).status, 'approved');
});

test('an unused link stops working after 30 days, or when an admin cancels it', async () => {
  const w = world();
  const old = await newLink(w);
  const cancelled = await newLink(w);
  const parent = w.addUser('late@gmail.com');
  assert.deepEqual(await w.trial.cancel({ idToken: w.idTokenOf(w.admin), id: cancelled.id }), { ok: true, state: 'cancelled' });
  assert.deepEqual(await w.trial.start({ token: secretOf(cancelled.link), idToken: w.idTokenOf(parent), parentName: 'Late Pa', childName: 'Late Kid' }, 'ip'), { ok: false, error: 'link-cancelled' });
  w.tick(30 * DAY);
  assert.deepEqual(await w.trial.check({ token: secretOf(old.link) }, 'ip'), { ok: false, error: 'link-expired' });
  assert.deepEqual(await w.trial.start({ token: secretOf(old.link), idToken: w.idTokenOf(parent), parentName: 'Late Pa', childName: 'Late Kid' }, 'ip'), { ok: false, error: 'link-expired' });
  const states = (await w.trial.list({ idToken: w.idTokenOf(w.admin) })).links.map(l => l.state).sort();
  assert.deepEqual(states, ['cancelled', 'link-expired']);
  assert.equal(w.access.has(parent.uid), false);
});

/* --------------------------- expiry --------------------------- */

test('EXPIRY: the sweep ends a trial after 10 days (not a minute before) and closes its Online row', async () => {
  const w = world();
  const link = await newLink(w, 'P5', 'both');
  const parent = w.addUser('trial@gmail.com');
  await w.trial.start({ token: secretOf(link.link), idToken: w.idTokenOf(parent), parentName: 'Trial Parent', childName: 'Trial Kid' }, 'ip');
  w.members.set(parent.uid, { access: [{ level: 'P5', subjects: ['math', 'science'] }], source: 'student-access' });

  w.tick(10 * DAY - 60000);                         // 9 days 23 h 59 min
  assert.deepEqual(await w.trial.sweep(), { checked: 0, ended: 0 });
  assert.equal(w.access.get(parent.uid).status, 'approved');

  w.tick(60000);                                    // exactly 10 days
  assert.deepEqual(await w.trial.sweep(), { checked: 1, ended: 1 });
  const record = w.access.get(parent.uid);
  assert.equal(record.status, 'revoked');
  assert.equal(record.trialEnded, true);
  assert.equal(record.trialEndedAt, NOW + 10 * DAY);
  assert.equal('trialDueAt' in record, false, 'an ended trial is no longer found by the sweep');
  assert.deepEqual(w.members.get(parent.uid).access, []);
  assert.equal(w.members.get(parent.uid).revoked, true);
  // Running again changes nothing.
  assert.deepEqual(await w.trial.sweep(), { checked: 0, ended: 0 });
  assert.equal((await w.trial.list({ idToken: w.idTokenOf(w.admin) })).links[0].state, 'ended');
});

test('EXPIRY: the page can end its own trial the moment it is over, never before', async () => {
  const w = world();
  const link = await newLink(w);
  const parent = w.addUser('own@gmail.com');
  await w.trial.start({ token: secretOf(link.link), idToken: w.idTokenOf(parent), parentName: 'Own Parent', childName: 'Own Kid' }, 'ip');
  assert.deepEqual(await w.trial.expireOwn({ idToken: w.idTokenOf(parent) }), { ok: true, ended: false });
  assert.equal(w.access.get(parent.uid).status, 'approved');
  w.tick(10 * DAY + 1);
  assert.deepEqual(await w.trial.expireOwn({ idToken: w.idTokenOf(parent) }), { ok: true, ended: true });
  assert.equal(w.access.get(parent.uid).status, 'revoked');
  assert.deepEqual(await w.trial.expireOwn({ idToken: w.idTokenOf(parent) }), { ok: true, ended: false });
  // A full student's record is never touched by trial-expire.
  const full = w.addUser('full@gmail.com');
  w.access.set(full.uid, { uid: full.uid, status: 'approved', children: [] });
  assert.deepEqual(await w.trial.expireOwn({ idToken: w.idTokenOf(full) }), { ok: true, ended: false });
  assert.equal(w.access.get(full.uid).status, 'approved');
});

test('EXPIRY: an admin can end a started trial early; Approve (trial fields removed) makes a full student the sweep leaves alone', async () => {
  const w = world();
  const a = await newLink(w), b = await newLink(w);
  const early = w.addUser('early@gmail.com'), kept = w.addUser('kept@gmail.com');
  await w.trial.start({ token: secretOf(a.link), idToken: w.idTokenOf(early), parentName: 'Early Pa', childName: 'Early Kid' }, 'ip');
  await w.trial.start({ token: secretOf(b.link), idToken: w.idTokenOf(kept), parentName: 'Kept Pa', childName: 'Kept Kid' }, 'ip');
  w.tick(3 * DAY);
  const out = await w.trial.cancel({ idToken: w.idTokenOf(w.admin), id: a.id });
  assert.equal(out.state, 'ended');
  assert.equal(w.access.get(early.uid).status, 'revoked');
  assert.equal(w.access.get(early.uid).trialEndsAt, NOW + 3 * DAY);
  // The admin approves the other family for good: the page removes every trial field.
  const record = w.access.get(kept.uid);
  ['trial', 'trialEndsAt', 'trialDueAt', 'trialStartedAt', 'trialDays', 'trialEnded', 'trialEndedAt'].forEach(k => delete record[k]);
  w.tick(30 * DAY);
  assert.deepEqual(await w.trial.sweep(), { checked: 0, ended: 0 });
  assert.equal(w.access.get(kept.uid).status, 'approved');
  const states = Object.fromEntries((await w.trial.list({ idToken: w.idTokenOf(w.admin) })).links.map(l => [l.id, l.state]));
  assert.equal(states[a.id], 'ended');
  assert.equal(states[b.id], 'converted');
});

test('EXPIRY: a trial an admin paused meanwhile is dropped from the sweep without changes', async () => {
  const w = world();
  const link = await newLink(w);
  const parent = w.addUser('paused@gmail.com');
  await w.trial.start({ token: secretOf(link.link), idToken: w.idTokenOf(parent), parentName: 'Paused Pa', childName: 'Paused Kid' }, 'ip');
  w.access.get(parent.uid).status = 'revoked';
  w.tick(11 * DAY);
  assert.deepEqual(await w.trial.sweep(), { checked: 1, ended: 0 });
  assert.equal('trialDueAt' in w.access.get(parent.uid), false);
  assert.equal(w.access.get(parent.uid).trialEnded, undefined);
});

/* --------------------------- the endpoint --------------------------- */

function call(w, body, origin = 'https://polymathlc.com.sg') {
  return new Promise(resolve => {
    const headers = {};
    const res = {
      set(k, v) { headers[k] = v; return res; },
      status(code) { res.code = code; return res; },
      json(data) { resolve({ status: res.code, data, headers }); return res; },
      send(data) { resolve({ status: res.code, data, headers }); return res; }
    };
    const req = { method: 'POST', body, ip: '9.9.9.9', get: h => ({ origin, 'content-type': 'application/json' }[h.toLowerCase()]) };
    w.service.handler(req, res);
  });
}

test('the endpoint answers the trial actions, from the Polymath sites only', async () => {
  const w = world();
  const created = await call(w, { action: 'trial-create', idToken: w.idTokenOf(w.admin), level: 'P5', subject: 'science' });
  assert.equal(created.status, 200);
  const secret = secretOf(created.data.link.link);
  assert.equal((await call(w, { action: 'trial-check', token: secret })).status, 200);
  assert.equal((await call(w, { action: 'trial-check', token: secret }, 'https://evil.example')).status, 403);
  const parent = w.addUser('end@gmail.com');
  assert.equal((await call(w, { action: 'trial-create', idToken: w.idTokenOf(parent), level: 'P5', subject: 'science' })).status, 403);
  const started = await call(w, { action: 'trial-start', token: secret, idToken: w.idTokenOf(parent), parentName: 'End Pa', childName: 'End Kid' });
  assert.equal(started.status, 200);
  const again = await call(w, { action: 'trial-start', token: secret, idToken: w.idTokenOf(w.addUser('x@gmail.com')), parentName: 'X Pa', childName: 'X Kid' });
  assert.equal(again.status, 409); assert.equal(again.data.error, 'link-used');
  assert.equal((await call(w, { action: 'trial-list', idToken: w.idTokenOf(w.admin) })).data.links.length, 1);
  assert.equal((await call(w, { action: 'trial-nothing' })).status, 400);
});

test('labels and lists agree with the browser\'s access gate', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const gate = fs.readFileSync(path.join(__dirname, '../../../student/access-gate.js'), 'utf8');
  assert.ok(gate.includes("var ACCESS_ADMINS = " + JSON.stringify(T.ACCESS_ADMINS).replace(/"/g, "'").replace(/,/g, ', ') + ';'));
  T.LEVELS.forEach(([k, v]) => assert.ok(gate.includes("['" + k + "', '" + v + "']"), k));
  T.SUBJECTS.forEach(([k, v]) => assert.ok(gate.includes("['" + k + "', '" + v + "']"), k));
});
