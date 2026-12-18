'use strict';
/*
  POLYMATH FREE TRIAL LINKS  (polymath-password-reset codebase, trial v1.0.0, December 2026)
  ==========================================================================================
  Zhi Kai (18 Dec 2026): "allow /student admin to have a button to generate trial link. we
  choose the level and subject and generate link. parent click the link to register and they
  get a 10 day access to /student which automatically expires"

  The same public HTTPS endpoint as the password service (polymathPasswordReset) answers
  these actions too, and one scheduled job (polymathTrialExpiry) ends trials on time:

    { action: 'trial-create', idToken, level, subject, note }    an ACCESS ADMIN only
        → a new one-family link  https://polymathlc.com.sg/student/#trial=<secret>
          The link can be started once, within LINK_LIFE_DAYS; the trial then lasts
          TRIAL_DAYS from the moment the parent starts it.
    { action: 'trial-list', idToken }                             an ACCESS ADMIN only
        → the newest links, each with what happened to it (not used / in trial / ended /
          made a full student / cancelled).
    { action: 'trial-cancel', idToken, id }                        an ACCESS ADMIN only
        → an unused link stops working; a started trial ends NOW (same as expiry).
    { action: 'trial-check', token }                               anybody with the link
        → level and subject, so the page can say what the trial opens.
    { action: 'trial-start', token, idToken, parentName, childName }   the signed-in parent
        → studentAccess/{uid} becomes APPROVED with trial fields and trialEndsAt = now + 10 days.
          Written with the Admin SDK: the browser can never write "approved" itself (the
          live polymath-student-access-v1 rules refuse it), so NO rules change is needed.
    { action: 'trial-expire', idToken }                            the signed-in parent
        → the page saw the trial is over: the server ends it at once (status "revoked"),
          without waiting for the scheduled sweep.

  WHERE EXPIRY IS ENFORCED (server-side, not only in the page)
    1. polymathTrialExpiry runs every 30 minutes and turns every approved trial whose
       trialEndsAt has passed into status "revoked" (trialEnded: true) and closes its
       Polymath Online row (onlineMembers/{uid}). Every app reads that status.
    2. trial-expire does the same the moment any Polymath page notices the end.
    3. The access rules let a student write only "pending" to their own record, so an
       ended trial cannot reopen itself; only an admin's Approve (which removes the trial
       fields) makes it a full student.
    4. Every page (access-gate.js, the /online portal, the admin list) also treats an
       approved record whose trialEndsAt has passed as ended, so the gap between the
       10th day and the sweep is closed in the browser as well.

  Data (all closed to browsers except the access admins by the live Polymath Online rules):
    onlineSettings/trialAccess/links/{sha256 of the secret}
    onlineSettings/passwordReset/limits/{quota}  (shared rate limits)
*/

const TRIAL_DAYS = 10;
const LINK_LIFE_DAYS = 30;
const DAY = 24 * 3600000;
const HOUR = 3600000;
const TRIAL_PAGE = 'https://polymathlc.com.sg/student/';
const TRIAL_HASH = '#trial=';
const LIST_MAX = 100;
const SWEEP_MAX = 200;
// Keep equal to ACCESS_ADMINS in student/access-gate.js, student/student-account.js and
// tools/student-access-rules.mjs (a test checks).
const ACCESS_ADMINS = Object.freeze(['chungzhikai@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg', 'vanessachan@polymathlc.com.sg']);
// Staff are never students: they cannot start a trial on their own account.
const STAFF = Object.freeze(ACCESS_ADMINS.concat(['elsielcr@gmail.com', 'abigail.yew@stanfordmanpower.com', 'pkeertana21@gmail.com']));
// Keep equal to LEVELS / SUBJECTS in student/access-gate.js (a test checks).
const LEVELS = Object.freeze([
  ['P1', 'Primary 1'], ['P2', 'Primary 2'], ['P3', 'Primary 3'], ['P4', 'Primary 4'],
  ['P5', 'Primary 5'], ['P6', 'Primary 6'], ['S1', 'Secondary 1'], ['S2', 'Secondary 2'],
  ['S3', 'Secondary 3'], ['S4', 'Secondary 4'], ['S5', 'Secondary 5'], ['Other', 'Other']
]);
const SUBJECTS = Object.freeze([['math', 'Math only'], ['science', 'Science only'], ['both', 'Both Math and Science']]);
const SUBJECT_WORDS = Object.freeze({ math: 'Math', science: 'Science', both: 'Math and Science' });
const LIMITS = Object.freeze({ createDay: 200, checkIpHour: 120, startIpHour: 30, expireUidHour: 30, adminHour: 600 });
const LINK_ID = /^[a-f0-9]{64}$/;
// Marks a field the repository removes (FieldValue.delete()).
const DELETE = '__polymath_delete__';
const SECRET = /^[A-Za-z0-9_-]{40,64}$/;

function labelOf(list, key) {
  for (let i = 0; i < list.length; i++) if (list[i][0] === key) return list[i][1];
  return '';
}
const levelLabel = key => labelOf(LEVELS, key) || String(key || '');
const subjectLabel = key => labelOf(SUBJECTS, key) || String(key || '');
const subjectWords = key => SUBJECT_WORDS[key] || String(key || '');
const lower = value => String(value == null ? '' : value).trim().toLowerCase();

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 120);
}

/** The link a parent opens. */
function trialLink(secret) { return TRIAL_PAGE + TRIAL_HASH + secret; }

/** "math" / "science" / "both" and a known level, or throws. */
function validateChoice(level, subject, fail) {
  if (!labelOf(LEVELS, level)) fail('invalid-level');
  if (!labelOf(SUBJECTS, subject)) fail('invalid-subject');
  return { level, subject };
}

/** Milliseconds from a number, an ISO string, a Date or a Firestore Timestamp (or NaN). */
function millis(value) {
  if (value == null || value === '') return NaN;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
  const parsed = Date.parse(value);
  return isNaN(parsed) ? NaN : parsed;
}

/** Is this studentAccess record a trial (started from a link)? */
function isTrial(record) {
  return !!(record && record.trial === true && isFinite(millis(record.trialEndsAt)));
}
/** A trial whose 10 days are over (whatever its status says yet). */
function trialOver(record, now) {
  return isTrial(record) && millis(record.trialEndsAt) <= now;
}

/** What the admin list says about a link, given the account it opened (or null). */
function linkState(row, account, now) {
  if (!row) return 'invalid';
  if (!row.usedBy) {
    if (row.cancelledAt) return 'cancelled';
    if (millis(row.expiresAt) <= now) return 'link-expired';
    return 'unused';
  }
  if (!account) return 'removed';
  if (account.trialLinkId !== row.id) return account.trial === true ? 'replaced' : 'converted';
  if (account.trial !== true) return 'converted';
  if (trialOver(account, now) || account.trialEnded === true || lower(account.status) === 'revoked') return 'ended';
  if (lower(account.status) !== 'approved') return 'ended';
  return 'active';
}

/** The record a started trial writes to studentAccess/{uid} (times in ms; the repository makes them Timestamps). */
function trialRecord({ uid, email, parentName, childName, row, now }) {
  const realEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !email.endsWith('@students.sciencequest.app') ? email : '';
  return {
    uid,
    email: email.slice(0, 200),
    status: 'approved',
    enrolled: false,
    parentName,
    parentEmail: realEmail,
    childCount: 1,
    children: [{ name: childName, level: row.level, subjects: row.subject }],
    submittedAt: now,
    app: 'trial-link',
    submissions: 0,
    decidedBy: 'free trial link',
    decidedAt: now,
    trial: true,
    trialLinkId: row.id,
    trialDays: row.days || TRIAL_DAYS,
    trialStartedAt: now,
    trialEndsAt: now + (row.days || TRIAL_DAYS) * DAY,
    // Only OPEN trials carry trialDueAt, so the sweep's query finds exactly those.
    trialDueAt: now + (row.days || TRIAL_DAYS) * DAY,
    trialCreatedBy: row.createdBy || '',
    trialNote: row.note || ''
  };
}

/** What ending a trial changes on its record. */
function endedPatch(now, by) {
  return { status: 'revoked', trialEnded: true, trialEndedAt: now, trialDueAt: DELETE, decidedBy: by || 'the end of the free trial', decidedAt: now };
}

/**
 * store (see repository.js):
 *   consume(quotas)
 *   trialCreateLink(id, row)            trialReadLink(id) → row | null
 *   trialListLinks(max) → rows (newest first, each with .id)
 *   trialAccountsFor(uids) → { uid: record | null }
 *   trialStart(id, uid, decide)         transaction: decide(row, account) → { error } | { link, access }
 *   trialEndAccount(uid, decide)        transaction: decide(account) → patch | null; closes the Online row
 *   trialUpdateLink(id, patch)
 *   trialDue(now, max) → uids whose trialEndsAt <= now
 * auth: verifyIdToken(idToken) → { uid, email, emailVerified }
 */
function createTrialService({ store, auth, now = Date.now, token, report = () => {}, ResetError, sha256 }) {
  const fail = code => { throw new ResetError(400, code || 'invalid-request'); };

  async function caller(idToken) {
    if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 4096) throw new ResetError(401, 'invalid-id-token');
    try { return await auth.verifyIdToken(idToken); } catch (error) { throw new ResetError(401, 'invalid-id-token'); }
  }
  async function adminCaller(idToken) {
    const who = await caller(idToken);
    if (who.emailVerified !== true || !ACCESS_ADMINS.includes(lower(who.email))) throw new ResetError(403, 'admins-only');
    return who;
  }
  function quota(id, maximum, t, span) {
    const slot = Math.floor(t / span);
    return { id: 'trial-' + id + '-' + slot, maximum, expiresAt: (slot + 2) * span };
  }
  function secretOf(raw) {
    if (typeof raw !== 'string' || !SECRET.test(raw)) fail('invalid-token');
    return raw;
  }

  function publicRow(row, account, t) {
    const state = linkState(row, account, t);
    return {
      id: row.id,
      link: row.secret ? trialLink(row.secret) : '',
      level: row.level, levelLabel: levelLabel(row.level),
      subject: row.subject, subjectLabel: subjectLabel(row.subject),
      days: row.days || TRIAL_DAYS,
      note: row.note || '',
      createdBy: row.createdBy || '',
      createdAt: millis(row.createdAt) || null,
      expiresAt: millis(row.expiresAt) || null,
      usedAt: millis(row.usedAt) || null,
      usedEmail: row.usedEmail || '',
      parentName: row.parentName || '',
      childName: row.childName || '',
      cancelledAt: millis(row.cancelledAt) || null,
      endsAt: account && isTrial(account) && account.trialLinkId === row.id ? millis(account.trialEndsAt) : (millis(row.endsAt) || null),
      state
    };
  }

  async function create(body) {
    const who = await adminCaller(body.idToken);
    const choice = validateChoice(body.level, body.subject, fail);
    const t = now();
    await store.consume([quota('create-day', LIMITS.createDay, t, DAY)]);
    const secret = token();
    const id = sha256(secret);
    const row = {
      id, secret, level: choice.level, subject: choice.subject, days: TRIAL_DAYS,
      note: cleanText(body.note, 120), createdBy: lower(who.email), createdAt: t,
      expiresAt: t + LINK_LIFE_DAYS * DAY, usedBy: null, usedAt: null, cancelledAt: null
    };
    await store.trialCreateLink(id, row);
    report('trial-created');
    return { ok: true, link: publicRow(row, null, t) };
  }

  async function list(body) {
    await adminCaller(body.idToken);
    const t = now();
    const rows = await store.trialListLinks(LIST_MAX);
    const used = rows.filter(r => r.usedBy).map(r => r.usedBy);
    const accounts = used.length ? await store.trialAccountsFor(used) : {};
    return { ok: true, now: t, trialDays: TRIAL_DAYS, linkDays: LINK_LIFE_DAYS,
      links: rows.map(r => publicRow(r, r.usedBy ? (accounts[r.usedBy] || null) : null, t)) };
  }

  async function cancel(body) {
    const who = await adminCaller(body.idToken);
    if (typeof body.id !== 'string' || !LINK_ID.test(body.id)) fail('invalid-id');
    const t = now();
    const row = await store.trialReadLink(body.id);
    if (!row) return { ok: false, error: 'link-invalid' };
    if (!row.usedBy) {
      if (!row.cancelledAt) await store.trialUpdateLink(body.id, { cancelledAt: t, cancelledBy: lower(who.email) });
      report('trial-link-cancelled');
      return { ok: true, state: 'cancelled' };
    }
    // A started trial ends now, exactly as the sweep would end it.
    const ended = await store.trialEndAccount(row.usedBy, account => {
      if (!account || account.trialLinkId !== row.id || account.trial !== true) return null;
      if (account.trialEnded === true && lower(account.status) === 'revoked') return null;
      return Object.assign(endedPatch(t, 'ended early by ' + lower(who.email)), { trialEndsAt: Math.min(t, millis(account.trialEndsAt)) });
    });
    await store.trialUpdateLink(body.id, { endedEarlyAt: t, endedEarlyBy: lower(who.email) });
    report('trial-ended-early');
    return { ok: true, state: 'ended', changed: !!ended };
  }

  async function check(body, ip) {
    const secret = secretOf(body.token);
    const t = now();
    await store.consume([quota('check-ip-' + sha256(ip), LIMITS.checkIpHour, t, HOUR)]);
    const row = await store.trialReadLink(sha256(secret));
    if (!row) return { ok: false, error: 'link-invalid' };
    if (row.cancelledAt) return { ok: false, error: 'link-cancelled' };
    if (row.usedBy) return { ok: false, error: 'link-used' };
    if (millis(row.expiresAt) <= t) return { ok: false, error: 'link-expired' };
    return { ok: true, level: row.level, levelLabel: levelLabel(row.level), subject: row.subject,
      subjectLabel: subjectLabel(row.subject), subjectWords: subjectWords(row.subject), days: row.days || TRIAL_DAYS,
      linkExpiresAt: millis(row.expiresAt) };
  }

  async function start(body, ip) {
    const secret = secretOf(body.token);
    const who = await caller(body.idToken);
    const parentName = cleanText(body.parentName, 120);
    const childName = cleanText(body.childName, 120);
    if (parentName.length < 2) fail('invalid-parent-name');
    if (childName.length < 2) fail('invalid-child-name');
    const t = now();
    await store.consume([quota('start-ip-' + sha256(ip), LIMITS.startIpHour, t, HOUR)]);
    const email = lower(who.email);
    if (STAFF.includes(email)) return { ok: false, error: 'staff-account' };
    const id = sha256(secret);
    let written = null;
    const out = await store.trialStart(id, who.uid, (row, account) => {
      if (!row) return { error: 'link-invalid' };
      if (row.cancelledAt) return { error: 'link-cancelled' };
      if (row.usedBy && row.usedBy === who.uid && account && account.trialLinkId === id) return { error: 'already-started', again: true };
      if (row.usedBy) return { error: 'link-used' };
      if (millis(row.expiresAt) <= t) return { error: 'link-expired' };
      if (account && lower(account.status) === 'approved' && account.trial !== true) return { error: 'already-enrolled' };
      if (account && (account.trial === true || account.trialLinkId)) return { error: 'trial-already-used' };
      written = trialRecord({ uid: who.uid, email, parentName, childName, row, now: t });
      return {
        access: written,
        link: { usedBy: who.uid, usedAt: t, usedEmail: email.slice(0, 200), parentName, childName, endsAt: written.trialEndsAt }
      };
    });
    if (out && out.error === 'already-started') {
      const account = (await store.trialAccountsFor([who.uid]))[who.uid];
      return { ok: true, again: true, endsAt: account ? millis(account.trialEndsAt) : null };
    }
    if (out && out.error) return { ok: false, error: out.error };
    report('trial-started');
    return { ok: true, endsAt: written.trialEndsAt, days: written.trialDays, level: written.children[0].level, subject: written.children[0].subjects };
  }

  /** The signed-in account's own trial is over: end it now. */
  async function expireOwn(body) {
    const who = await caller(body.idToken);
    const t = now();
    await store.consume([quota('expire-uid-' + sha256(who.uid), LIMITS.expireUidHour, t, HOUR)]);
    const changed = await store.trialEndAccount(who.uid, account => {
      if (!trialOver(account, t)) return null;
      if (lower(account.status) === 'revoked' && account.trialEnded === true) return null;
      if (lower(account.status) !== 'approved') return null;   // already waiting / paused: nothing to end
      return endedPatch(t);
    });
    return { ok: true, ended: !!changed };
  }

  /** The scheduled sweep: every approved trial past its end → revoked. */
  async function sweep() {
    const t = now();
    const uids = await store.trialDue(t, SWEEP_MAX);
    let ended = 0;
    for (const uid of uids) {
      try {
        const changed = await store.trialEndAccount(uid, account => {
          if (!account) return null;
          // Paused or made a full student by an admin meanwhile: just stop finding it.
          if (lower(account.status) !== 'approved' || !isTrial(account)) return { trialDueAt: DELETE };
          if (!trialOver(account, t)) return null;
          return endedPatch(t);
        });
        if (changed && changed.status === 'revoked') ended++;
      } catch (error) {
        report('trial-sweep-failed:' + String((error && error.code) || 'unknown').slice(0, 40));
      }
    }
    report('trial-sweep:' + ended + '/' + uids.length);
    return { checked: uids.length, ended };
  }

  /** Routes one request; answers { status, body } or null when the action is not a trial action. */
  async function route(body, ip) {
    switch (body.action) {
      case 'trial-create': return { status: 200, body: await create(body) };
      case 'trial-list': return { status: 200, body: await list(body) };
      case 'trial-cancel': { const out = await cancel(body); return { status: out.ok ? 200 : 410, body: out }; }
      case 'trial-check': { const out = await check(body, ip); return { status: out.ok ? 200 : 410, body: out }; }
      case 'trial-start': { const out = await start(body, ip); return { status: out.ok ? 200 : 409, body: out }; }
      case 'trial-expire': return { status: 200, body: await expireOwn(body) };
      default: return null;
    }
  }

  return { route, create, list, cancel, check, start, expireOwn, sweep };
}

module.exports = {
  DELETE, TRIAL_DAYS, LINK_LIFE_DAYS, TRIAL_PAGE, TRIAL_HASH, ACCESS_ADMINS, STAFF, LEVELS, SUBJECTS, LIMITS,
  levelLabel, subjectLabel, subjectWords, millis, isTrial, trialOver, linkState, trialRecord, endedPatch, trialLink,
  createTrialService
};
