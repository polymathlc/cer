'use strict';
/*
  POLYMATH PASSWORD RESET  (polymath-password-reset codebase, v1.0.0, December 2026)
  ==================================================================================
  Zhi Kai (14 Dec 2026): "Make it so that parents who did not sign up using this can
  reset their password themselves, even if they use Google account sign in they can
  click a forget password button and admin@polymathlc.com.sg will send them a password
  reset link. So they can set their own password."

  One public HTTPS endpoint with three actions:

    { action: 'request', id }              id = a username or an email address.
        Always answers the same { accepted: true } whether or not an account was
        found, so nobody can use it to find out who has an account. When one is
        found, an email goes out from "Polymath Learning Centre
        <admin@polymathlc.com.sg>" with a one-time link per account:
          • an email address → that address's own account (password, Google or
            both), plus every centre-username child account whose enrolment record
            (studentAccess) names this address as the parent's email, plus — when the
            address has a pending Polymath Online invitation and no account yet — a
            new account for it, so an invited parent can set a password at once;
          • a centre username (no inbox) → the username's CURRENT sign-in (the
            highest .rN the admin reset made, the one the login reaches first with a
            new password would otherwise be the retired one) and the link goes to the
            parent email on its enrolment record.
    { action: 'check', token }              → which account the link is for.
    { action: 'set', token, password }      → sets the password (once). For a Google
        account this ADDS a password to the same account, so Google still works.
        The address is marked verified: the person proved the inbox by opening it.
        Answers the sign-in address so the page can sign the person straight in.

  Links live 60 minutes, work once, and only their SHA-256 is stored. Mail documents
  are named mail/polymath-online-password-reset-*, a path the live Polymath Online
  rules already close to every browser (create by the admins only, no reads), and
  the tokens and counters live under onlineSettings/passwordReset/…, which the same
  rules close to browsers. No rules change is needed.

  CONFIRM YOUR EMAIL (v1.1.0, 14 Dec 2026)
  A parent on Yahoo never got the "Confirm your email address" link, which Firebase
  sends itself from noreply@mathgen--app.firebaseapp.com (a shared sender Yahoo and
  Outlook often drop). The same service now sends it from admin@polymathlc.com.sg:

    { action: 'verify-send', idToken }     the signed-in account asks for its own link
                                           (password accounts with an unconfirmed real
                                           address only; 3 an hour per account)
    { action: 'verify-confirm', token }    the link's page confirms the address

  The link opens polymathlc.com.sg/student/confirm-email.html#t=…; it lasts 24 hours
  and works once. A reset link can never confirm an address, nor the other way round.
*/

const { createHash, randomBytes } = require('node:crypto');

const ORIGINS = Object.freeze(['https://polymathlc.com.sg', 'https://www.polymathlc.com.sg', 'https://polymathlc.github.io']);
const LIMITS = Object.freeze({ bodyBytes: 4096, perIpHour: 12, perIdHour: 3, perIpSetHour: 30, globalDay: 400 });
const HOUR = 3600000;
const DAY = 24 * HOUR;
const TOKEN_LIFE_MS = 60 * 60000;
const TOKEN_KEEP_MS = 2 * DAY;          // a used / expired token row is kept this long, then removed
const MAX_ACCOUNTS_PER_EMAIL = 6;
const STUDENT_USERNAME_DOMAIN = 'students.sciencequest.app';
const RESET_SUFFIX_MAX = 9;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const SENDER_EMAIL = 'admin@polymathlc.com.sg';
const SENDER = 'Polymath Learning Centre <' + SENDER_EMAIL + '>';
const MAIL_PREFIX = 'polymath-online-password-reset-';
// Addresses on this reserved domain never get a real email: the deploy's live check
// uses them, and their message is kept where only the server (and that check) reads it.
const SMOKE_DOMAIN = 'polymath-smoke.invalid';
const RESET_PAGE = 'https://polymathlc.com.sg/student/reset-password.html';
const CONFIRM_PAGE = 'https://polymathlc.com.sg/student/confirm-email.html';
const VERIFY_LIFE_MS = 24 * HOUR;
const VERIFY_MAIL_PREFIX = 'polymath-online-verify-email-';
const SIGN_IN_PAGE = 'https://polymathlc.com.sg/student/';
const WHATSAPP_NUMBER = '+65 9645 0588';
const LOGO = 'https://dl.dropboxusercontent.com/scl/fi/h40yjlyg8ldefwfaa3dib/polymath-logo-sticker.png?rlkey=o1ra4taqy79gt9t8u096v82zj';
const EMAIL_PATTERN = /^[^\s@<>(),;:\\"]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

const sha256 = value => createHash('sha256').update(String(value)).digest('hex');

class ResetError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const fail = code => { throw new ResetError(400, code || 'invalid-request'); };

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ------------------------------ identifiers ------------------------------ */

/** A typed username or email → { kind: 'email'|'username', value } (or throws 400). */
function parseLoginId(raw) {
  if (typeof raw !== 'string' || /[\u0000-\u001f\u007f]/.test(raw)) fail('invalid-id');
  const s = raw.trim().toLowerCase();
  if (!s || s.length > 254) fail('invalid-id');
  if (s.includes('@')) {
    // The address a centre username hides behind is still that username.
    const synthetic = s.match(new RegExp('^([a-z0-9][a-z0-9._-]*?)(?:\\.r[2-9])?@' + STUDENT_USERNAME_DOMAIN.replace(/\./g, '\\.') + '$'));
    if (synthetic) return { kind: 'username', value: synthetic[1] };
    if (!EMAIL_PATTERN.test(s)) fail('invalid-id');
    return { kind: 'email', value: s };
  }
  if (!USERNAME_PATTERN.test(s)) fail('invalid-id');
  return { kind: 'username', value: s };
}

/** Every sign-in address a centre username may live at, oldest first (base, .r2 … .r9). */
function usernameCandidates(username) {
  const out = [username + '@' + STUDENT_USERNAME_DOMAIN];
  for (let n = 2; n <= RESET_SUFFIX_MAX; n++) out.push(username + '.r' + n + '@' + STUDENT_USERNAME_DOMAIN);
  return out;
}

function isUsernameEmail(email) {
  return String(email || '').toLowerCase().endsWith('@' + STUDENT_USERNAME_DOMAIN);
}
function usernameOf(email) {
  const e = String(email || '').toLowerCase();
  const at = e.lastIndexOf('@' + STUDENT_USERNAME_DOMAIN);
  return at > 0 ? e.slice(0, at).replace(/\.r[2-9]$/, '') : '';
}

/** How an account is named to a person: "username jon", or the email itself. */
function accountLabel(user) {
  const u = usernameOf(user && user.email);
  return u ? 'username ' + u : String((user && user.email) || '').toLowerCase();
}
function signsInWithGoogle(user) {
  return ((user && user.providers) || []).includes('google.com');
}
function hasPassword(user) {
  return ((user && user.providers) || []).includes('password');
}

function validatePassword(password) {
  if (typeof password !== 'string') fail('invalid-password');
  if (password.length < MIN_PASSWORD) fail('password-too-short');
  if (password.length > MAX_PASSWORD) fail('password-too-long');
  if (!password.trim()) fail('invalid-password');
  if (/[\u0000-\u001f\u007f]/.test(password)) fail('invalid-password');
  return password;
}

function validateToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) fail('invalid-token');
  return token;
}

/* ------------------------------ the email ------------------------------ */

function accountBlurb(target) {
  if (target.username) return 'Username: ' + target.username + (target.childName ? ' (' + target.childName + ')' : '');
  if (target.created) return target.email + ' (new account for your Polymath Online invitation)';
  if (target.google && !target.password) return target.email + ' (you sign in with Google now; this adds a password to the same account)';
  return target.email;
}

/** The email for one request: one button per account. */
function buildMail(recipient, targets) {
  const several = targets.length > 1;
  const subject = several ? 'Reset your Polymath passwords' : (targets[0].created ? 'Set your Polymath password' : 'Reset your Polymath password');
  const minutes = Math.round(TOKEN_LIFE_MS / 60000);
  const intro = several
    ? 'We received a request to reset the password of the Polymath accounts below. Tap the button for the account you want to set a new password for.'
    : 'We received a request to ' + (targets[0].created ? 'set a password for' : 'reset the password of') + ' this Polymath account. Tap the button to choose a new password.';
  const textLines = ['Hello,', '', intro, ''];
  targets.forEach(t => {
    textLines.push(accountBlurb(t));
    textLines.push('Choose a new password: ' + t.link);
    textLines.push('');
  });
  textLines.push('Each link works once and only for ' + minutes + ' minutes. After you choose the password, sign in on My Polymath (' + SIGN_IN_PAGE + ') with ' +
    (targets.some(t => t.username) ? 'the username and ' : 'this email and ') + 'the new password.');
  if (targets.some(t => t.google)) textLines.push('Accounts that sign in with Google keep working with Google too.');
  textLines.push('', 'Did not ask for this? You can ignore this email; nothing changes until a link is used.',
    'Need help? WhatsApp us on ' + WHATSAPP_NUMBER + '.', '', 'Polymath Learning Centre');

  const button = t => '<p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#5C5C5C">' + escapeHtml(accountBlurb(t)) + '</p>' +
    '<p style="margin:0 0 22px"><a href="' + escapeHtml(t.link) + '" style="display:inline-block;background:#0B6B4F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:12px">' +
    (t.created ? 'Set my password' : 'Choose a new password') + '</a></p>';
  const html =
    '<div style="font-family:\'Century Gothic\',CenturyGothic,AppleGothic,Arial,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#1A1A1A">' +
    '<img src="' + LOGO + '" alt="Polymath Learning Centre" height="56" style="height:56px;margin-bottom:24px">' +
    '<h1 style="font-size:22px;line-height:1.3;margin:0 0 12px">' + escapeHtml(subject) + '</h1>' +
    '<p style="font-size:16px;line-height:1.6;margin:0 0 22px">' + escapeHtml(intro) + '</p>' +
    targets.map(button).join('') +
    '<p style="font-size:14px;line-height:1.6;color:#5C5C5C;margin:0 0 8px">Each link works once and only for ' + minutes + ' minutes. Then sign in on <a href="' + SIGN_IN_PAGE + '" style="color:#0B6B4F">My Polymath</a> with ' +
    (targets.some(t => t.username) ? 'the username' : 'this email') + ' and your new password.' +
    (targets.some(t => t.google) ? ' Google sign-in keeps working too.' : '') + '</p>' +
    '<p style="font-size:14px;line-height:1.6;color:#5C5C5C;margin:0 0 8px">Did not ask for this? Ignore this email: nothing changes until a link is used.</p>' +
    '<p style="font-size:12px;line-height:1.6;color:#8A8A8A;margin:24px 0 0">Need help? WhatsApp us on ' + WHATSAPP_NUMBER + '.<br>If a button does not work, copy its link:<br>' +
    targets.map(t => '<a href="' + escapeHtml(t.link) + '" style="color:#0B6B4F;word-break:break-all">' + escapeHtml(t.link) + '</a>').join('<br>') + '</p>' +
    '</div>';
  return {
    to: [recipient],
    from: SENDER,
    replyTo: SENDER_EMAIL,
    message: { subject, text: textLines.join('\n'), html },
    polymathOnline: { sender: SENDER_EMAIL, kind: 'password-reset', accounts: targets.length }
  };
}

/** The "Confirm your email address" email. */
function buildVerifyMail(recipient, link) {
  const subject = 'Confirm your email for Polymath';
  const text = ['Hello,', '',
    'Welcome to Polymath Learning Centre! Please confirm that this is your email address, so we can let you into the Polymath apps.', '',
    'Confirm my email: ' + link, '',
    'The link works for 24 hours. Then go back to the Polymath page you were on: it carries on by itself.', '',
    'Did not sign up? You can ignore this email.', 'Need help? WhatsApp us on ' + WHATSAPP_NUMBER + '.', '', 'Polymath Learning Centre'].join('\n');
  const html =
    '<div style="font-family:\'Century Gothic\',CenturyGothic,AppleGothic,Arial,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#1A1A1A">' +
    '<img src="' + LOGO + '" alt="Polymath Learning Centre" height="56" style="height:56px;margin-bottom:24px">' +
    '<h1 style="font-size:22px;line-height:1.3;margin:0 0 12px">Confirm your email</h1>' +
    '<p style="font-size:16px;line-height:1.6;margin:0 0 22px">Welcome to Polymath Learning Centre! Please confirm that <b>' + escapeHtml(recipient) + '</b> is your email address, so we can let you into the Polymath apps.</p>' +
    '<p style="margin:0 0 22px"><a href="' + escapeHtml(link) + '" style="display:inline-block;background:#0B6B4F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:12px">Confirm my email</a></p>' +
    '<p style="font-size:14px;line-height:1.6;color:#5C5C5C;margin:0 0 8px">The link works for 24 hours. Then go back to the Polymath page you were on: it carries on by itself.</p>' +
    '<p style="font-size:14px;line-height:1.6;color:#5C5C5C;margin:0 0 8px">Did not sign up? You can ignore this email.</p>' +
    '<p style="font-size:12px;line-height:1.6;color:#8A8A8A;margin:24px 0 0">Need help? WhatsApp us on ' + WHATSAPP_NUMBER + '.<br>If the button does not work, copy this link:<br>' +
    '<a href="' + escapeHtml(link) + '" style="color:#0B6B4F;word-break:break-all">' + escapeHtml(link) + '</a></p></div>';
  return { to: [recipient], from: SENDER, replyTo: SENDER_EMAIL, message: { subject, text, html },
    polymathOnline: { sender: SENDER_EMAIL, kind: 'verify-email' } };
}

/* ------------------------------ the service ------------------------------ */

/**
 * store: consume(quotas), studentAccessFor(uid), uidsWithParentEmail(email, max),
 *        hasPendingInvite(email), saveRequest({ tokens, mailId, mail, smoke }),
 *        readToken(hash), useToken(hash, now), cleanup(now)
 * auth:  userByEmail(email), userByUid(uid), createUser(email), setPassword(uid, password, verify)
 *        — a user is { uid, email, disabled, providers: ['password'|'google.com'…], displayName }
 */
function createService({ store, auth, now = Date.now, token = () => randomBytes(32).toString('base64url'), mailId = () => randomBytes(16).toString('hex'), report = () => {} }) {
  // 🎁 Free trial links (trial.js, 18 Dec 2026) answer on the same endpoint.
  const { createTrialService } = require('./trial');
  const trial = createTrialService({ store, auth, now, token, report, ResetError, sha256 });

  function quotasFor(kind, key, ip, t) {
    const hour = Math.floor(t / HOUR), day = Math.floor(t / DAY);
    const list = [
      { id: kind + '-ip-' + sha256(ip) + '-' + hour, maximum: kind === 'set' ? LIMITS.perIpSetHour : LIMITS.perIpHour, expiresAt: (hour + 2) * HOUR },
      { id: 'global-' + day, maximum: LIMITS.globalDay, expiresAt: (day + 2) * DAY }
    ];
    if (key) list.push({ id: kind + '-id-' + sha256(key) + '-' + hour, maximum: LIMITS.perIdHour, expiresAt: (hour + 2) * HOUR });
    return list;
  }

  /** The current sign-in of a centre username, or null. */
  async function currentUsernameAccount(username) {
    let best = null;
    for (const email of usernameCandidates(username)) {
      const user = await auth.userByEmail(email);
      if (user && !user.disabled) best = user;   // later .rN wins: it is the newest replacement
    }
    return best;
  }

  /** Where a username account's link goes: the parent email on its enrolment record. */
  async function parentEmailFor(username, current) {
    const uids = [current.uid];
    for (const email of usernameCandidates(username).reverse()) {
      if (email === current.email) continue;
      const user = await auth.userByEmail(email);
      if (user) uids.push(user.uid);
    }
    for (const uid of uids) {
      const record = await store.studentAccessFor(uid);
      const email = String((record && record.parentEmail) || '').trim().toLowerCase();
      if (email && EMAIL_PATTERN.test(email) && !isUsernameEmail(email)) return { email, childName: childNameOf(record) };
    }
    return null;
  }
  function childNameOf(record) {
    const names = ((record && record.children) || []).map(c => String((c && c.name) || '').trim()).filter(Boolean);
    return names.join(', ').slice(0, 80);
  }

  function targetFor(user, extra) {
    return Object.assign({
      uid: user.uid, email: String(user.email || '').toLowerCase(),
      username: usernameOf(user.email), google: signsInWithGoogle(user), password: hasPassword(user)
    }, extra || {});
  }

  async function resolve(parsed) {
    if (parsed.kind === 'username') {
      const current = await currentUsernameAccount(parsed.value);
      if (!current) return { recipient: null, targets: [], reason: 'no-account' };
      const parent = await parentEmailFor(parsed.value, current);
      if (!parent) return { recipient: null, targets: [], reason: 'username-without-parent-email' };
      return { recipient: parent.email, targets: [targetFor(current, { childName: parent.childName })] };
    }
    const email = parsed.value;
    const targets = [];
    const own = await auth.userByEmail(email);
    if (own && !own.disabled) targets.push(targetFor(own));
    // Centre-username children whose enrolment names this parent email.
    const uids = await store.uidsWithParentEmail(email, MAX_ACCOUNTS_PER_EMAIL * 2);
    const seenUsernames = new Set();
    for (const uid of uids) {
      if (targets.length >= MAX_ACCOUNTS_PER_EMAIL) break;
      if (own && uid === own.uid) continue;
      const linked = await auth.userByUid(uid);
      if (!linked || !isUsernameEmail(linked.email)) continue;      // a real-email child gets its own link by its own address
      const username = usernameOf(linked.email);
      if (seenUsernames.has(username)) continue;
      seenUsernames.add(username);
      const current = await currentUsernameAccount(username);
      if (!current || targets.some(t => t.uid === current.uid)) continue;
      const record = await store.studentAccessFor(current.uid) || await store.studentAccessFor(uid);
      targets.push(targetFor(current, { childName: childNameOf(record) }));
    }
    if (!targets.length && !own && await store.hasPendingInvite(email)) {
      const created = await auth.createUser(email);
      targets.push(targetFor(created, { created: true }));
    }
    if (!targets.length) return { recipient: null, targets: [], reason: own ? 'account-disabled' : 'no-account' };
    return { recipient: email, targets };
  }

  async function request(body, ip) {
    const parsed = parseLoginId(body.id);
    const t = now();
    await store.consume(quotasFor('request', parsed.kind + ':' + parsed.value, ip, t));
    const found = await resolve(parsed);
    if (!found.recipient) { report('reset-not-sent:' + found.reason); return { accepted: true, kind: parsed.kind }; }
    const id = mailId();
    const tokens = found.targets.map(target => {
      const secret = token();
      target.link = RESET_PAGE + '#t=' + secret;
      return {
        hash: sha256(secret),
        data: {
          uid: target.uid, email: target.email, username: target.username || null, label: accountLabel(target),
          kind: 'reset', google: !!target.google, created: !!target.created, mailId: MAIL_PREFIX + id,
          createdAt: t, expiresAt: t + TOKEN_LIFE_MS, removeAt: t + TOKEN_KEEP_MS, usedAt: null
        }
      };
    });
    const smoke = found.recipient.endsWith('@' + SMOKE_DOMAIN);
    await store.saveRequest({ tokens, mailId: MAIL_PREFIX + id, mail: buildMail(found.recipient, found.targets), smoke });
    report('reset-sent:' + found.targets.length);
    // Tidy as we go: no scheduled job needed.
    try { await store.cleanup(t); } catch (error) { report('cleanup-failed'); }
    return { accepted: true, kind: parsed.kind };
  }

  // A row made before kinds existed is a reset link.
  const kindOf = row => (row && row.kind) || 'reset';
  function linkState(row, t, kind) {
    if (!row || kindOf(row) !== kind) return 'link-invalid';
    if (row.usedAt) return 'link-used';
    if (Number(row.expiresAt) <= t) return 'link-expired';
    return 'ok';
  }

  async function check(body) {
    const hash = sha256(validateToken(body.token));
    const row = await store.readToken(hash);
    const state = linkState(row, now(), 'reset');
    if (state !== 'ok') return { ok: false, error: state };
    return { ok: true, label: row.label, username: row.username || null, google: !!row.google, created: !!row.created,
      minutesLeft: Math.max(1, Math.round((Number(row.expiresAt) - now()) / 60000)) };
  }

  async function set(body, ip) {
    const secret = validateToken(body.token);
    const password = validatePassword(body.password);
    const t = now();
    await store.consume(quotasFor('set', null, ip, t));
    const hash = sha256(secret);
    const used = await store.useToken(hash, t, 'reset');       // { ok, row } or { ok:false, error }
    if (!used.ok) return { ok: false, error: used.error };
    const row = used.row;
    const user = await auth.userByUid(row.uid);
    if (!user || user.disabled) return { ok: false, error: 'account-unavailable' };
    // A real inbox opened the link, so its address is proven; a username has no inbox to verify.
    await auth.setPassword(row.uid, password, !isUsernameEmail(user.email));
    return { ok: true, signInEmail: String(user.email || '').toLowerCase(), label: row.label, username: row.username || null };
  }

  /** The signed-in account asks for its own "Confirm your email" link. */
  async function verifySend(body, ip) {
    if (typeof body.idToken !== 'string' || body.idToken.length < 100 || body.idToken.length > 4096) fail('invalid-id-token');
    let decoded;
    try { decoded = await auth.verifyIdToken(body.idToken); } catch (error) { throw new ResetError(401, 'invalid-id-token'); }
    const t = now();
    await store.consume(quotasFor('verify', 'uid:' + decoded.uid, ip, t));
    const user = await auth.userByUid(decoded.uid);
    if (!user || user.disabled) throw new ResetError(401, 'invalid-id-token');
    const email = String(user.email || '').toLowerCase();
    if (user.emailVerified) return { ok: true, sent: false, already: true };
    if (!email || isUsernameEmail(email) || !EMAIL_PATTERN.test(email)) fail('nothing-to-confirm');
    const secret = token();
    const id = mailId();
    const link = CONFIRM_PAGE + '#t=' + secret;
    await store.saveRequest({
      tokens: [{ hash: sha256(secret), data: { kind: 'verify', uid: user.uid, email, username: null, label: email, google: false, created: false,
        mailId: VERIFY_MAIL_PREFIX + id, createdAt: t, expiresAt: t + VERIFY_LIFE_MS, removeAt: t + VERIFY_LIFE_MS + TOKEN_KEEP_MS, usedAt: null } }],
      mailId: VERIFY_MAIL_PREFIX + id, mail: buildVerifyMail(email, link), smoke: email.endsWith('@' + SMOKE_DOMAIN)
    });
    report('verify-sent');
    try { await store.cleanup(t); } catch (error) { report('cleanup-failed'); }
    return { ok: true, sent: true, email };
  }

  /** The link's page confirms the address. */
  async function verifyConfirm(body, ip) {
    const secret = validateToken(body.token);
    const t = now();
    await store.consume(quotasFor('set', null, ip, t));
    const used = await store.useToken(sha256(secret), t, 'verify');
    if (!used.ok) return { ok: false, error: used.error };
    const user = await auth.userByUid(used.row.uid);
    if (!user || user.disabled) return { ok: false, error: 'account-unavailable' };
    // The address must still be the one the link was sent to.
    if (String(user.email || '').toLowerCase() !== used.row.email) return { ok: false, error: 'link-invalid' };
    await auth.setVerified(user.uid);
    return { ok: true, email: used.row.email };
  }

  async function handler(req, res) {
    res.set('Cache-Control', 'no-store');
    res.set('Vary', 'Origin');
    const origin = req.get('origin');
    if (!ORIGINS.includes(origin)) return res.status(403).json({ ok: false, error: 'origin-not-allowed' });
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '3600');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method-not-allowed' });
    if (!/^application\/json(?:\s*;|$)/i.test(req.get('content-type') || '')) return res.status(415).json({ ok: false, error: 'json-required' });
    try {
      const size = req.rawBody ? req.rawBody.length : Buffer.byteLength(JSON.stringify(req.body ?? null));
      if (size > LIMITS.bodyBytes) throw new ResetError(413, 'request-too-large');
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail();
      const ip = String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
      if (body.action === 'request') return res.status(202).json(await request(body, ip));
      if (body.action === 'check') { const out = await check(body); return res.status(out.ok ? 200 : 410).json(out); }
      if (body.action === 'set') { const out = await set(body, ip); return res.status(out.ok ? 200 : 410).json(out); }
      if (body.action === 'verify-send') return res.status(200).json(await verifySend(body, ip));
      if (body.action === 'verify-confirm') { const out = await verifyConfirm(body, ip); return res.status(out.ok ? 200 : 410).json(out); }
      if (typeof body.action === 'string' && body.action.startsWith('trial-')) {
        const answer = await trial.route(body, ip);
        if (answer) return res.status(answer.status).json(answer.body);
      }
      fail('unknown-action');
    } catch (error) {
      if (error instanceof ResetError) {
        if (error.status === 429) res.set('Retry-After', '3600');
        return res.status(error.status).json({ ok: false, error: error.code });
      }
      // Never log addresses, tokens, passwords or provider text.
      report('reset-failed:' + String((error && error.code) || 'unknown').slice(0, 60));
      return res.status(503).json({ ok: false, error: 'temporarily-unavailable' });
    }
  }

  return { handler, request, check, set, resolve, verifySend, verifyConfirm, trial };
}

module.exports = {
  ORIGINS, LIMITS, TOKEN_LIFE_MS, TOKEN_KEEP_MS, STUDENT_USERNAME_DOMAIN, RESET_SUFFIX_MAX, MIN_PASSWORD, SENDER, SENDER_EMAIL,
  MAIL_PREFIX, VERIFY_MAIL_PREFIX, SMOKE_DOMAIN, RESET_PAGE, CONFIRM_PAGE, VERIFY_LIFE_MS, buildVerifyMail, ResetError, sha256, parseLoginId, usernameCandidates, usernameOf, accountLabel,
  validatePassword, validateToken, buildMail, createService
};
