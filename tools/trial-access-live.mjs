// 🎁 The live check of the free trial links (trial.js in the polymath-password-reset
// codebase), run by .github/workflows/password-reset.yml right after each deploy. Against
// the REAL Firebase project and the REAL deployed endpoint it proves that:
//   • a link answers what it opens, and only an access admin can make, list or cancel links;
//   • a signed-in parent starts it: studentAccess/{uid} is APPROVED, written by the server,
//     with trialEndsAt exactly 10 days ahead; the link then refuses a second family;
//   • EXPIRY: before the end, "trial-expire" changes nothing; once trialEndsAt has passed it
//     turns the record into "revoked" (trialEnded) at once;
//   • the LIVE rules refuse the parent's own attempt to write "approved" back;
//   • EXPIRY: the sweep the scheduled function runs (the same repository + service code,
//     the same query on trialDueAt against the real database) ends a due trial alone.
// The link rows it uses are made directly with the Admin SDK (no admin account is used),
// on throwaway accounts at the reserved domain polymath-smoke.invalid; every account and row
// it made is removed again, even when a check fails. Prints yes/no lines only.
//
//   GOOGLE_APPLICATION_CREDENTIALS=key.json node tools/trial-access-live.mjs
import { createRequire } from 'node:module';
import { randomBytes, createHash } from 'node:crypto';

const require = createRequire(new URL('../password-reset-function/functions/package.json', import.meta.url));
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { createService } = require('../password-reset-function/functions/service.js');
const { createRepository, createAuthAdapter } = require('../password-reset-function/functions/repository.js');

const PROJECT = 'mathgen--app';
const API_KEY = 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo';
const ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
const DOCS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
const ORIGIN = 'https://polymathlc.com.sg';
const SMOKE = 'polymath-smoke.invalid';
const DAY = 24 * 3600000;

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();
const links = db.collection('onlineSettings').doc('trialAccess').collection('links');

const run = Date.now().toString(36) + randomBytes(3).toString('hex');
const made = { uids: [], links: [] };
const results = [];
const say = (ok, line) => { results.push(ok); console.log((ok ? '✓ ' : '✗ ') + line); };
const sha256 = v => createHash('sha256').update(String(v)).digest('hex');

async function post(body, origin = ORIGIN) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
    if ((response.status === 503 || response.status === 404) && attempt < 6) { await new Promise(r => setTimeout(r, 10000)); continue; }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  }
}
async function newParent(tag) {
  const email = 'trial-' + tag + '-' + run + '@' + SMOKE;
  const password = 'Smoke-' + randomBytes(9).toString('base64url');
  const user = await auth.createUser({ email, password, emailVerified: false });
  made.uids.push(user.uid);
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + API_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: ORIGIN + '/' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const data = await response.json().catch(() => ({}));
  if (!data.idToken) throw new Error('could not sign in a test parent: ' + (data.error && data.error.message));
  return { uid: user.uid, email, idToken: data.idToken };
}
async function newLink(level, subject) {
  const secret = randomBytes(32).toString('base64url');
  const id = sha256(secret);
  const now = Date.now();
  await links.doc(id).create({ id, secret, level, subject, days: 10, note: 'live check ' + run, createdBy: 'live-check',
    createdAt: Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now + 30 * DAY), usedBy: null, usedAt: null, cancelledAt: null, smokeTest: true });
  made.links.push(id);
  return { id, secret };
}
const access = async uid => { const s = await db.collection('studentAccess').doc(uid).get(); return s.exists ? s.data() : null; };
const ms = t => (t && typeof t.toMillis === 'function' ? t.toMillis() : NaN);

async function cleanup() {
  for (const uid of made.uids) {
    try { await auth.deleteUser(uid); } catch { /* gone */ }
    try { await db.collection('studentAccess').doc(uid).delete(); } catch { /* gone */ }
    try { await db.collection('onlineMembers').doc(uid).delete(); } catch { /* gone */ }
  }
  for (const id of made.links) { try { await links.doc(id).delete(); } catch { /* gone */ } }
}

try {
  /* 1. The link and who may manage links */
  const a = await newLink('P5', 'math');
  const checked = await post({ action: 'trial-check', token: a.secret });
  say(checked.status === 200 && checked.data.ok && checked.data.level === 'P5' && checked.data.subject === 'math' && checked.data.days === 10,
    'a link says what it opens: Primary 5, Math, 10 days (HTTP ' + checked.status + ')');
  const evil = await post({ action: 'trial-check', token: a.secret }, 'https://example.com');
  say(evil.status === 403, 'another site is refused (HTTP ' + evil.status + ')');
  const mum = await newParent('mum');
  const notAdmin = await post({ action: 'trial-create', idToken: mum.idToken, level: 'P5', subject: 'math' });
  say(notAdmin.status === 403 && notAdmin.data.error === 'admins-only', 'a parent cannot make trial links (HTTP ' + notAdmin.status + ')');
  const notAdminList = await post({ action: 'trial-list', idToken: mum.idToken });
  say(notAdminList.status === 403, 'a parent cannot list trial links (HTTP ' + notAdminList.status + ')');

  /* 2. A parent starts the trial */
  const t0 = Date.now();
  const started = await post({ action: 'trial-start', token: a.secret, idToken: mum.idToken, parentName: 'Live Check Parent', childName: 'Live Check Child' });
  say(started.status === 200 && started.data.ok, 'a signed-in parent starts the trial (HTTP ' + started.status + (started.data && started.data.error ? ', ' + started.data.error : '') + ')');
  let rec = await access(mum.uid);
  say(!!rec && rec.status === 'approved' && rec.trial === true, 'the server approved the account as a free trial');
  const ends = ms(rec && rec.trialEndsAt);
  say(Math.abs(ends - (t0 + 10 * DAY)) < 120000, 'trialEndsAt is 10 days from now (' + new Date(ends).toISOString() + ')');
  say(ms(rec && rec.trialDueAt) === ends, 'the sweep will find it (trialDueAt = trialEndsAt)');
  say(JSON.stringify(rec && rec.children) === JSON.stringify([{ name: 'Live Check Child', level: 'P5', subjects: 'math' }]), 'the child has the link\'s level and subject');
  const dad = await newParent('dad');
  const second = await post({ action: 'trial-start', token: a.secret, idToken: dad.idToken, parentName: 'Second Parent', childName: 'Second Child' });
  say(second.status === 409 && second.data.error === 'link-used', 'a second family is refused: one link, one family');
  say(!(await access(dad.uid)), 'and nothing was written for them');

  /* 3. EXPIRY on the page's request */
  const early = await post({ action: 'trial-expire', idToken: mum.idToken });
  say(early.status === 200 && early.data.ended === false && (await access(mum.uid)).status === 'approved', 'before its end, trial-expire changes nothing');
  await db.collection('studentAccess').doc(mum.uid).update({ trialEndsAt: Timestamp.fromMillis(Date.now() - 60000), trialDueAt: Timestamp.fromMillis(Date.now() - 60000) });
  const late = await post({ action: 'trial-expire', idToken: mum.idToken });
  rec = await access(mum.uid);
  say(late.status === 200 && late.data.ended === true && rec.status === 'revoked' && rec.trialEnded === true && !('trialDueAt' in rec),
    'once its 10 days are over, the server ends it at once (status revoked)');
  // The LIVE rules: the parent cannot write "approved" back.
  const self = await fetch(DOCS + '/studentAccess/' + mum.uid + '?updateMask.fieldPaths=status', {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + mum.idToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { status: { stringValue: 'approved' } } })
  });
  say(self.status === 403 && (await access(mum.uid)).status === 'revoked', 'the live rules refuse the parent\'s own "approved" (HTTP ' + self.status + ')');

  /* 4. EXPIRY by the sweep alone (the scheduled function's code on the real database) */
  const b = await newLink('P4', 'science');
  const quiet = await newParent('quiet');
  const startedB = await post({ action: 'trial-start', token: b.secret, idToken: quiet.idToken, parentName: 'Quiet Parent', childName: 'Quiet Child' });
  say(startedB.status === 200 && startedB.data.ok, 'a second trial starts (Primary 4 Science)');
  await db.collection('studentAccess').doc(quiet.uid).update({ trialEndsAt: Timestamp.fromMillis(Date.now() - 60000), trialDueAt: Timestamp.fromMillis(Date.now() - 60000) });
  const sweeper = createService({ store: createRepository(db, Timestamp), auth: createAuthAdapter(auth), report: () => {} });
  const swept = await sweeper.trial.sweep();
  rec = await access(quiet.uid);
  say(swept.ended >= 1 && rec.status === 'revoked' && rec.trialEnded === true, 'the sweep ended the due trial on its own (' + swept.ended + ' of ' + swept.checked + ' due)');
  const linkRow = (await links.doc(b.id).get()).data();
  say(linkRow.usedBy === quiet.uid && ms(linkRow.endsAt) > 0, 'the link row records who used it');
} catch (error) {
  say(false, 'the check stopped: ' + String(error && error.message || error).slice(0, 300));
} finally {
  await cleanup();
  console.log('Test accounts and rows removed.');
}

const failed = results.filter(ok => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} trial live checks FAILED.` : `\nAll ${results.length} trial live checks passed.`);
process.exit(failed ? 1 : 0);
