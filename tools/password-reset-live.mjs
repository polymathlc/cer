// 🔑 The live check of the polymath-password-reset service, run by
// .github/workflows/password-reset.yml right after each deploy. It proves, against the
// REAL Firebase project, that:
//   • only the Polymath sites may call the endpoint, and an unknown username answers the
//     same as a known one;
//   • a Google-only account gets a link, the link sets a password, the password then signs
//     in through Firebase Auth, and the account still has Google (same account, verified);
//   • a centre username reaches the parent email on its enrolment record and the password
//     lands on its CURRENT .rN sign-in, not the retired one;
//   • a used link is refused.
// It uses throwaway accounts on the reserved domain polymath-smoke.invalid, whose "emails"
// the service keeps in onlineSettings/passwordReset/smokeMail instead of sending them,
// and removes every account and row it made, even when a check fails.
// Prints yes/no lines only: this log is public, so no token, password or address of a
// real person is ever printed.
//
//   GOOGLE_APPLICATION_CREDENTIALS=key.json node tools/password-reset-live.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';

const require = createRequire(new URL('../password-reset-function/functions/package.json', import.meta.url));
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PROJECT = 'mathgen--app';
const API_KEY = 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo';
const ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
const ORIGIN = 'https://polymathlc.com.sg';
const D = 'students.sciencequest.app';
const SMOKE = 'polymath-smoke.invalid';

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();
const root = db.collection('onlineSettings').doc('passwordReset');

const run = Date.now().toString(36) + randomBytes(3).toString('hex');
const made = { uids: [], access: [], emails: [] };
const results = [];
const say = (ok, line) => { results.push(ok); console.log((ok ? '✓ ' : '✗ ') + line); };

async function post(body, origin = ORIGIN) {
  const headers = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body) });
    // A brand-new deploy can answer 503/404 for a few seconds while it rolls out.
    if ((response.status === 503 || response.status === 404) && attempt < 6) { await new Promise(r => setTimeout(r, 10000)); continue; }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data, headers: response.headers };
  }
}

async function smokeLinks(recipient) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const snap = await root.collection('smokeMail').where('to', 'array-contains', recipient).get();
    if (!snap.empty) {
      const text = snap.docs.map(d => d.data().message.text).join('\n');
      return { ids: snap.docs.map(d => d.id), links: text.match(/(?:reset-password|confirm-email)\.html#t=[A-Za-z0-9_-]+/g) || [], mail: snap.docs[0].data() };
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  return { ids: [], links: [], mail: null };
}
const tokenOf = link => link.split('#t=')[1];

async function passwordSignIn(email, password) {
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + API_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: ORIGIN + '/' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok && !!data.idToken, uid: data.localId, idToken: data.idToken, error: data.error && data.error.message };
}

async function cleanup() {
  for (const uid of made.uids) { try { await auth.deleteUser(uid); } catch { /* already gone */ } }
  for (const uid of made.access) { try { await db.collection('studentAccess').doc(uid).delete(); } catch { /* ignore */ } }
  for (const email of made.emails) {
    try {
      const mails = await root.collection('smokeMail').where('to', 'array-contains', email).get();
      for (const d of mails.docs) await d.ref.delete();
    } catch { /* ignore */ }
  }
  for (const uid of made.uids) {
    try {
      const rows = await root.collection('tokens').where('uid', '==', uid).get();
      for (const d of rows.docs) await d.ref.delete();
    } catch { /* ignore */ }
  }
}

try {
  /* 1. Who may call it */
  const pre = await fetch(ENDPOINT, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  say(pre.status === 204 && pre.headers.get('access-control-allow-origin') === ORIGIN, 'the endpoint answers polymathlc.com.sg (HTTP ' + pre.status + ')');
  const evil = await post({ action: 'request', id: 'nobody' }, 'https://example.com');
  say(evil.status === 403, 'another site is refused (HTTP ' + evil.status + ')');
  const unknown = await post({ action: 'request', id: 'zz-no-such-user-' + run });
  say(unknown.status === 202 && unknown.data && unknown.data.accepted === true, 'an unknown username gets the same answer as a real one (HTTP ' + unknown.status + ')');

  /* 2. A Google-only account */
  const googleEmail = 'google-' + run + '@' + SMOKE;
  const googleUid = 'pw-reset-smoke-g-' + run;
  made.emails.push(googleEmail);
  const imported = await auth.importUsers([{ uid: googleUid, email: googleEmail, emailVerified: true,
    providerData: [{ providerId: 'google.com', uid: 'google-sub-' + run, email: googleEmail, displayName: 'Reset Smoke' }] }]);
  if (imported.failureCount) throw new Error('could not make the Google test account: ' + (imported.errors[0] && imported.errors[0].error && imported.errors[0].error.code));
  made.uids.push(googleUid);
  const before = await auth.getUser(googleUid);
  say(before.providerData.map(p => p.providerId).join(',') === 'google.com', 'a Google-only test account exists (no password)');

  const asked = await post({ action: 'request', id: googleEmail.toUpperCase() });
  say(asked.status === 202, 'Forgot password for it is accepted (HTTP ' + asked.status + (asked.data && asked.data.error ? ', ' + asked.data.error : '') + ')');
  const g = await smokeLinks(googleEmail);
  say(g.links.length === 1, 'one link was emailed to it');
  say(!!g.mail && g.mail.from === 'Polymath Learning Centre <admin@polymathlc.com.sg>' && g.mail.replyTo === 'admin@polymathlc.com.sg', 'the email is from Polymath Learning Centre <admin@polymathlc.com.sg>');
  const gToken = tokenOf(g.links[0] || '#t=');
  const checked = await post({ action: 'check', token: gToken });
  say(checked.status === 200 && checked.data.ok && checked.data.google === true, 'the link opens and knows it is a Google account');
  const newPassword = 'Smoke-' + randomBytes(9).toString('base64url');
  const set = await post({ action: 'set', token: gToken, password: newPassword });
  say(set.status === 200 && set.data.ok && set.data.signInEmail === googleEmail, 'the new password is saved');
  const signIn = await passwordSignIn(googleEmail, newPassword);
  say(signIn.ok && signIn.uid === googleUid, 'the new password signs in to the SAME account' + (signIn.error ? ' (' + signIn.error + ')' : ''));
  const after = await auth.getUser(googleUid);
  const providers = after.providerData.map(p => p.providerId).sort().join(',');
  say(providers === 'google.com,password', 'the account keeps Google and now also has a password (' + providers + ')');
  say(after.emailVerified === true, 'the address stays verified');
  const again = await post({ action: 'set', token: gToken, password: newPassword + 'x' });
  say(again.status === 410 && again.data.error === 'link-used', 'the same link cannot be used twice');

  /* 3. A centre username with an admin reset (.r2) and a parent on its enrolment */
  const user = 'pwsmoke' + run.replace(/[^a-z0-9]/g, '');
  const parentEmail = 'parent-' + run + '@' + SMOKE;
  made.emails.push(parentEmail);
  const oldPass = 'Old-' + randomBytes(6).toString('hex');
  const base = await auth.createUser({ email: user + '@' + D, password: oldPass });
  made.uids.push(base.uid);
  const r2 = await auth.createUser({ email: user + '.r2@' + D, password: oldPass });
  made.uids.push(r2.uid);
  await db.collection('studentAccess').doc(r2.uid).set({ parentEmail, parentName: 'Reset smoke test', status: 'revoked', children: [{ name: 'Smoke Test' }], smokeTest: true });
  made.access.push(r2.uid);
  const askedU = await post({ action: 'request', id: user });
  say(askedU.status === 202 && askedU.data.kind === 'username', 'Forgot password for a centre username is accepted');
  const u = await smokeLinks(parentEmail);
  // The enrolment row is no longer needed: remove it at once.
  await db.collection('studentAccess').doc(r2.uid).delete();
  say(u.links.length === 1, 'the link went to the parent email on the enrolment record');
  const uPassword = 'Smoke-' + randomBytes(9).toString('base64url');
  const setU = await post({ action: 'set', token: tokenOf(u.links[0] || '#t='), password: uPassword });
  say(setU.status === 200 && setU.data.ok && setU.data.signInEmail === user + '.r2@' + D && setU.data.username === user, 'the password is set on the CURRENT .r2 sign-in');
  say((await passwordSignIn(user + '.r2@' + D, uPassword)).ok, 'the username\'s new password signs in');
  say(!(await passwordSignIn(user + '@' + D, uPassword)).ok, 'the retired sign-in did not get the new password');

  /* 4. "Confirm your email" from admin@polymathlc.com.sg (v1.1.0) */
  const newEmail = 'new-' + run + '@' + SMOKE;
  made.emails.push(newEmail);
  const newPass = 'Smoke-' + randomBytes(9).toString('base64url');
  const fresh = await auth.createUser({ email: newEmail, password: newPass, emailVerified: false });
  made.uids.push(fresh.uid);
  const signedIn = await passwordSignIn(newEmail, newPass);
  say(signedIn.ok, 'a new, unconfirmed email account signs in');
  const sent = await post({ action: 'verify-send', idToken: signedIn.idToken });
  say(sent.status === 200 && sent.data.ok && sent.data.sent === true, 'it asks for its confirmation link and the service sends it (HTTP ' + sent.status + (sent.data && sent.data.error ? ', ' + sent.data.error : '') + ')');
  const v = await smokeLinks(newEmail);
  say(v.links.length === 1 && /^confirm-email\.html/.test(v.links[0]) && v.mail.from === 'Polymath Learning Centre <admin@polymathlc.com.sg>', 'the confirmation email is from admin@polymathlc.com.sg and opens confirm-email.html');
  const vToken = tokenOf(v.links[0] || '#t=');
  const notReset = await post({ action: 'set', token: vToken, password: 'Hijack-' + run });
  say(notReset.status === 410 && notReset.data.error === 'link-invalid', 'a confirmation link can never set a password');
  const confirmed = await post({ action: 'verify-confirm', token: vToken });
  say(confirmed.status === 200 && confirmed.data.ok, 'the link confirms the address');
  say((await auth.getUser(fresh.uid)).emailVerified === true, 'Firebase now shows the address as confirmed');
  const badToken = await post({ action: 'verify-send', idToken: 'x'.repeat(200) });
  say(badToken.status === 401, 'a made-up sign-in cannot ask for a link (HTTP ' + badToken.status + ')');
} catch (error) {
  say(false, 'the check stopped: ' + String(error && error.message || error).slice(0, 300));
} finally {
  await cleanup();
  console.log('Test accounts and rows removed.');
}

const failed = results.filter(ok => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} live checks FAILED.` : `\nAll ${results.length} live checks passed.`);
process.exit(failed ? 1 : 0);
