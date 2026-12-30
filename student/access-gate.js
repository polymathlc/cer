/*
  POLYMATH STUDENT ACCESS GATE  (v1.3.0, December 2026)
  ======================================================
  One script, loaded by every student app — Science (/cer), Math, Answer Keys,
  Study Buddy, Rewards, English, Chinese, Worksheets (/online) and the My
  Polymath dashboard (/student) — so the same pop-up appears the first time a
  student signs in ANYWHERE, including at the polymathlc.github.io/... addresses.

      <script defer src="https://polymathlc.github.io/cer/student/access-gate.js" data-app="math"></script>

  WHAT IT DOES
  • It waits for the page's own Firebase sign-in (the apps all share the one
    project, mathgen--app): the compat SDK (window.firebase) or the modular
    11.10.0 SDK (the very same module URL the page imports, so the same instance).
    It never signs anybody in or out by itself and never touches the page's
    Firestore: it talks to Firestore over REST with the student's own ID token.
  • Nobody signed in, an anonymous guest (share links / question QRs), a
    CENTRE PASS (v1.3.0: a child who signed in by tapping their name, their
    personal link or their PIN — see isCentrePass), or a staff account (the three access admins plus the teachers listed in STAFF,
    with a verified email) → nothing happens.
  • Anybody else → their record studentAccess/{uid} decides:
        none      the enrolment pop-up: still enrolled? parent's name and email,
                  how many children, each child's full name, level and subjects
                  (Math only / Science only / Both Math and Science)
        pending   "Waiting for approval" — checks again every 30 s and unlocks
                  by itself the moment an admin approves
        revoked   "Access paused" — may update the details and ask again
        approved  the app opens; the answer is remembered on the device so the
                  next visit opens at once, and checked again in the background
    The pop-up covers the whole app and the page behind it is made inert.
  • SUBJECTS (v1.1.0). A page that belongs to one subject says so on its tag:

      <script defer src="…/access-gate.js" data-app="math" data-subject="math"></script>

    An approved account only opens it when one of its children is approved for
    that subject (Math only / Science only / Both). Otherwise the "not in your
    subjects" screen shows, with a link back to My Polymath. Pages with no
    data-subject (Study Buddy, English, Chinese, Answer Keys, Rewards, the
    worksheets portal) open for every approved account. The admins change a
    child's subjects at polymathlc.com.sg/student/#admin and the app follows:
    the screen checks again whenever the student comes back to the tab.
  • The admins approve, revoke and edit at polymathlc.com.sg/student/#admin.
  • EMAIL ACCOUNTS (v1.2.0). The gate also loads email-sign-in.js (this folder),
    which puts "✉️ Sign in with email" next to the app's Google button: create
    an account with any email and a password, sign in, or reset a forgotten
    password by email. A new email-and-password account must open the
    verification link Firebase emails it before the enrolment form appears
    ("Confirm your email address", which carries on by itself once the link is
    opened), so the centre never approves a mistyped or made-up address.
    Never asked to verify: Google accounts (Google verified them), centre
    usernames (no inbox), and any account that already has a record (approved,
    waiting or paused) — nobody who could get in before loses access.

  WHY IT IS SAFE TO SHIP BEFORE THE RULES
  The record is protected by the Firestore rules block "polymath-student-access-v1"
  (tools/student-access-rules.mjs): a student may only ever write their own form
  as "pending"; only the admins can approve. Until that block is published the
  shared catch-all would leave parents' details open, so the gate first checks
  that a signed-out read of studentAccess is REFUSED and stays switched off
  (collects nothing, blocks nothing) until it is.

  FREE TRIAL LINKS (v1.4.0, Zhi Kai, 18 Dec 2026). An admin makes a link at
  polymathlc.com.sg/student/#admin for one level and subject; it opens
  polymathlc.com.sg/student/#trial=<secret>. The gate keeps the secret on the
  device, and once the parent is signed in (Google, or a new email account,
  no confirmation needed) it asks only for the parent's and the child's names:
  "Start my free trial" makes the centre's server (polymathPasswordReset,
  trial-start) approve the account for 10 days. The server, not this page,
  writes "approved": the rules never let a browser do that.
  When the 10 days are over the record says so (trialEndsAt), so EVERY app shows
  "Your free trial has ended" at once, asks the server to end it (trial-expire),
  and the server's 30-minute sweep ends any trial nobody opened. The parent can
  then send the ordinary enrolment form; an admin's Approve makes a full student.

  A PAGE PEOPLE CAN PAY FOR (v1.5.0, Zhi Kai, 31 Dec 2026: Polymath Papers, 7 days
  free and then a monthly plan, free for approved students). A page may set
  window.POLYMATH_ACCESS_PLAN before this script runs:
      { check(user) → Promise<'open' | 'choose' | ''>, draw(box, tools) }
  It is asked ONLY about an account that would otherwise meet the enrolment
  form, "waiting", "paused" or "trial ended", never about an approved student:
      'open'    this account has paid (the centre's server says so): phase 'member'
      'choose'  phase 'plan': the page draws its prices in this pop-up, with
                tools.askFree() for "my child is a student: ask for free access"
                A family waiting for approval keeps that screen, with a link to the prices.
      ''        or an error, or no answer in 12 s: exactly what happened before
  Only Papers sets it (polymathlc/tutor papers-plan.js). The answer decides what is
  shown; the servers behind Papers ask the same question again themselves.

  Tests: tools/student-access-tests.mjs (logic, rules, every app's script tag),
  tools/trial-access-tests.mjs (free trial links).
*/
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : this;
  if (root.PolymathAccess && root.PolymathAccess.version) return;   // loaded twice: the first one wins

  var VERSION = '1.5.0';
  var EMAIL_SIGN_IN = 'email-sign-in.js?v=1.3.0';
  var EMAIL_SIGN_IN_FALLBACK = 'https://polymathlc.github.io/cer/student/' + EMAIL_SIGN_IN;
  // Centre usernames are stored as username@this-domain (no inbox to verify).
  var USERNAME_DOMAINS = ['students.sciencequest.app'];
  var VERIFY_SENT_PREFIX = 'polymath-verify-sent-v1:';   // shared with email-sign-in.js
  // 📮 v1.3.0+ (Zhi Kai, 14 Dec 2026): a parent on Yahoo never got Firebase's own "Confirm your
  // email" message (sent from noreply@mathgen--app.firebaseapp.com). The link now comes from
  // admin@polymathlc.com.sg through the centre's account service (password-reset-function/),
  // with Firebase's email only as a fallback; and "Continue without confirming" lets a parent
  // whose email never comes go on to the enrolment form (the centre approves every request).
  var ACCOUNT_SERVICE = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
  var VERIFY_SKIP_PREFIX = 'polymath-verify-skip-v1:';   // shared with email-sign-in.js
  var VERIFY_RESEND_MS = 60 * 1000;
  var VERIFY_POLL_MS = 5000;
  // Where the verification link may send people back to (an authorised domain in Firebase).
  var RETURN_HOSTS = ['polymathlc.com.sg', 'www.polymathlc.com.sg', 'polymathlc.github.io', 'mathgen--app.web.app', 'mathgen--app.firebaseapp.com'];
  var PROJECT = 'mathgen--app';
  var API_KEY = 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo';
  var DOCS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
  var SDK = 'https://www.gstatic.com/firebasejs/11.10.0/';
  // Keep equal to ACCESS_ADMINS in tools/student-access-rules.mjs (a test checks).
  var ACCESS_ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg', 'vanessachan@polymathlc.com.sg'];
  // Never asked for the form: the admins and the centre's own teachers / staff.
  var STAFF = ACCESS_ADMINS.concat(['elsielcr@gmail.com', 'abigail.yew@stanfordmanpower.com', 'pkeertana21@gmail.com']);
  // Keep equal to ACCESS_MAIL in tools/student-access-rules.mjs (a test checks).
  var ACCESS_MAIL = {
    to: ['admin@polymathlc.com.sg'],
    cc: ['support@polymathlc.com.sg'],
    from: 'Polymath Learning Centre <admin@polymathlc.com.sg>'
  };
  var ADMIN_PAGE = 'https://polymathlc.com.sg/student/#admin';
  var WHATSAPP_NUMBER = '+65 9645 0588';
  var WHATSAPP_LINK = 'https://wa.me/6596450588';
  var MAX_CHILDREN = 8;
  var MAX_MAILS = 9;
  var RECHECK_PENDING_MS = 30000;
  var CACHE_PREFIX = 'polymath-access-v1:';
  var PROTECTED_KEY = 'polymath-access-protected-v1';

  var LEVELS = [
    ['P1', 'Primary 1'], ['P2', 'Primary 2'], ['P3', 'Primary 3'], ['P4', 'Primary 4'],
    ['P5', 'Primary 5'], ['P6', 'Primary 6'], ['S1', 'Secondary 1'], ['S2', 'Secondary 2'],
    ['S3', 'Secondary 3'], ['S4', 'Secondary 4'], ['S5', 'Secondary 5'], ['Other', 'Other']
  ];
  var SUBJECTS = [['math', 'Math only'], ['science', 'Science only'], ['both', 'Both Math and Science']];
  // The subjects a page can belong to (data-subject on its tag).
  var APP_SUBJECTS = [['math', 'Math'], ['science', 'Science']];
  var DASHBOARD = 'https://polymathlc.com.sg/student/';
  // 🎁 Free trial links (v1.4.0): the secret from #trial=…, kept on the device until used.
  var TRIAL_KEY = 'polymath-trial-link-v1';
  var TRIAL_KEEP_MS = 3 * 24 * 3600000;
  var TRIAL_SECRET = /^[A-Za-z0-9_-]{40,64}$/;

  /* ================================================================== */
  /*  Pure logic (no DOM, no network) — exported as PolymathAccess.core  */
  /* ================================================================== */

  function isDate(value) { return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime()); }

  function lower(value) { return String(value == null ? '' : value).trim().toLowerCase(); }

  function cleanText(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 120);
  }

  function isEmail(value) {
    var text = String(value == null ? '' : value).trim();
    return text.length <= 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);
  }

  function levelLabel(key) {
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i][0] === key) return LEVELS[i][1];
    return key ? String(key) : '';
  }

  function subjectsLabel(key) {
    for (var i = 0; i < SUBJECTS.length; i++) if (SUBJECTS[i][0] === key) return SUBJECTS[i][1];
    return key ? String(key) : '';
  }

  function isAccessAdmin(email, verified) {
    return verified === true && ACCESS_ADMINS.indexOf(lower(email)) >= 0;
  }

  function isStaff(email, verified) {
    return verified === true && STAFF.indexOf(lower(email)) >= 0;
  }

  /*
   * 🎟 CENTRE PASSES (v1.3.0) — a child who signed in by tapping their own name.
   * Zhi Kai, 10 Dec 2026: "after logging into ans key app by just using the
   * click my name options, it should grant immediate access and there should
   * be no asking for sign up." Ans Key's 👋 Guest sign-in (tap your name from
   * the class list, or type it for a walk-in), the live class's personal link
   * and PIN, and Study Buddy's office pass all sign the child in with a CUSTOM
   * TOKEN that only the centre's own server can mint (functions/live-class.js
   * in polymathlc/anskey: studyUid / guest temps). The server already checked
   * the child against the /office roster — or the teacher's guest password —
   * before minting it, so there is nobody to approve and no parent to ask for.
   * Asking for "parent's name and email" here was the sign-up form the child
   * kept meeting after tapping their name.
   *
   * Known by the uid ALONE, synchronously, so the form never shows even for a
   * frame (the token's claims arrive later): an ordinary Firebase account's uid
   * is 28 random letters and digits with no hyphen, so it can never look like
   * one of these, and nobody but the server's createCustomToken can choose a uid.
   *   office-<family>-<child>        a child on the /office roster (Study Buddy's account)
   *   guest-<yyyymmdd>-<12 hex>      a walk-in name the teacher let in for one day
   * Keep in step with guestUidLike in polymathlc/anskey index.html.
   */
  var CENTRE_PASS_RES = [/^office-[A-Za-z0-9-]{1,121}$/, /^guest-\d{8}-[a-f0-9]{12}$/];
  function isCentrePassUid(uid) {
    var text = String(uid == null ? '' : uid);
    for (var i = 0; i < CENTRE_PASS_RES.length; i++) if (CENTRE_PASS_RES[i].test(text)) return true;
    return false;
  }
  function isCentrePass(user) {
    return !!(user && user.uid && !user.isAnonymous && isCentrePassUid(user.uid));
  }

  /** Who the gate must ask: a real (non-anonymous) account that is not staff and not a centre pass. */
  function needsGate(user) {
    if (!user || !user.uid) return false;
    if (user.isAnonymous) return false;
    if (isCentrePass(user)) return false;
    if (isStaff(user.email, user.emailVerified)) return false;
    return true;
  }

  function isUsernameEmail(email) {
    var text = lower(email);
    for (var i = 0; i < USERNAME_DOMAINS.length; i++) {
      if (text.slice(-(USERNAME_DOMAINS[i].length + 1)) === '@' + USERNAME_DOMAINS[i]) return true;
    }
    return false;
  }

  /**
   * Must this account confirm its email before it may ask for access? Only an
   * email-and-password account whose address is not confirmed yet. Never a
   * guest, a Google account, a centre username, or an account of unknown kind.
   * (Keep equal to needsVerification in email-sign-in.js — a test checks.)
   */
  function needsVerification(user) {
    if (!user || !user.uid || user.isAnonymous) return false;
    if (user.emailVerified === true) return false;
    if (!user.email || isUsernameEmail(user.email)) return false;
    var data = Array.isArray(user.providerData) ? user.providerData : [];
    var providers = [];
    for (var i = 0; i < data.length; i++) if (data[i] && data[i].providerId) providers.push(data[i].providerId);
    if (!providers.length) return false;
    return providers.indexOf('password') >= 0;
  }

  /** The verify screen shows only to a NEW account (no record yet) that needs it. */
  function mustVerifyFirst(user, record) {
    return !record && needsVerification(user);
  }

  function verifyReturnUrl(location) {
    if (!location || location.protocol !== 'https:') return null;
    if (RETURN_HOSTS.indexOf(lower(location.hostname)) < 0) return null;
    return 'https://' + location.hostname + (location.pathname || '/');
  }

  function statusOf(record) {
    if (!record) return 'none';
    var status = lower(record.status);
    if (status === 'approved' || status === 'pending' || status === 'revoked') return status;
    return 'pending';
  }

  /* ---- 🎁 Free trials (v1.4.0) ---- */
  /** Milliseconds from an ISO string (Firestore REST), a number, a Date or a Timestamp; NaN if none. */
  function timeOf(value) {
    if (value == null || value === '') return NaN;
    if (typeof value === 'number') return value;
    if (isDate(value)) return value.getTime();
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    var parsed = Date.parse(value);
    return isNaN(parsed) ? NaN : parsed;
  }
  /** A record made by a free trial link (whatever its status now). */
  function isTrial(record) {
    return !!(record && record.trial === true && isFinite(timeOf(record.trialEndsAt)));
  }
  /** Its 10 days are over (or the server already ended it). */
  function trialOver(record, now) {
    if (!isTrial(record)) return false;
    if (record.trialEnded === true) return true;
    return timeOf(record.trialEndsAt) <= (typeof now === 'number' ? now : Date.now());
  }
  /** Whole days left, rounded up (0 once over). */
  function trialDaysLeft(record, now) {
    if (!isTrial(record) || trialOver(record, now)) return 0;
    return Math.max(1, Math.ceil((timeOf(record.trialEndsAt) - (typeof now === 'number' ? now : Date.now())) / 86400000));
  }
  /** "Mon 28 Dec, 2:15 pm" in Singapore time. */
  function trialEndText(record) {
    var t = timeOf(record && record.trialEndsAt);
    if (!isFinite(t)) return '';
    try {
      return new Date(t).toLocaleString('en-SG', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    } catch (error) { return new Date(t).toISOString().slice(0, 16).replace('T', ' '); }
  }
  /** The secret in a #trial=… (or ?trial=…) address, or ''. */
  function trialSecretFrom(href) {
    var m = /[#?&]trial=([A-Za-z0-9_-]+)/.exec(String(href || ''));
    return m && TRIAL_SECRET.test(m[1]) ? m[1] : '';
  }
  /** The gate's phase for a record: an approved trial that is over counts as ended. */
  function phaseOf(record, now) {
    var status = statusOf(record);
    if (isTrial(record) && trialOver(record, now) && (status === 'approved' || (status === 'revoked' && record.trialEnded === true))) return 'trialEnded';
    return status;
  }

  /** "math" / "science" for a page's data-subject; anything else means "any subject". */
  function cleanAppSubject(value) {
    var key = lower(value);
    return key === 'math' || key === 'science' ? key : '';
  }

  function appSubjectLabel(key) {
    for (var i = 0; i < APP_SUBJECTS.length; i++) if (APP_SUBJECTS[i][0] === key) return APP_SUBJECTS[i][1];
    return key ? String(key) : '';
  }

  /** One child's choice ("math" | "science" | "both") → the subjects it opens. */
  function subjectsOfChoice(choice) {
    var key = lower(choice);
    if (key === 'both') return ['math', 'science'];
    if (key === 'math' || key === 'science') return [key];
    return [];
  }

  /**
   * Every subject the record's children are approved for, sorted: ["math"],
   * ["science"], ["math", "science"] or [] (a record with no usable children).
   */
  function approvedSubjects(record) {
    var out = [];
    var children = record && Array.isArray(record.children) ? record.children : [];
    children.forEach(function (child) {
      subjectsOfChoice(child && child.subjects).forEach(function (subject) {
        if (out.indexOf(subject) < 0) out.push(subject);
      });
    });
    return out.sort();
  }

  /** Every level on the record, in the order of LEVELS, without repeats. */
  function approvedLevels(record) {
    var seen = {};
    var children = record && Array.isArray(record.children) ? record.children : [];
    children.forEach(function (child) { if (child && child.level) seen[child.level] = true; });
    var out = [];
    LEVELS.forEach(function (pair) { if (seen[pair[0]]) out.push(pair[0]); });
    Object.keys(seen).forEach(function (level) { if (out.indexOf(level) < 0) out.push(level); });
    return out;
  }

  /**
   * Each child as { level, subjects: [...] } — what the worksheets portal (/online)
   * uses to decide which classes an account sees (a P4 Science child and a P6 Math
   * child see P4 Science and P6 Math, never P6 Science).
   */
  function approvedPairs(record) {
    var children = record && Array.isArray(record.children) ? record.children : [];
    var out = [];
    children.forEach(function (child) {
      var subjects = subjectsOfChoice(child && child.subjects);
      if (!child || !child.level || !subjects.length) return;
      for (var i = 0; i < out.length; i++) {
        if (out[i].level === child.level) {
          subjects.forEach(function (s) { if (out[i].subjects.indexOf(s) < 0) out[i].subjects.push(s); });
          out[i].subjects.sort();
          return;
        }
      }
      out.push({ level: String(child.level), subjects: subjects.slice().sort() });
    });
    return out;
  }

  /** May an approved record open a page of this subject? (No subject → yes.) */
  function subjectAllowed(record, subject) {
    var key = cleanAppSubject(subject);
    if (!key) return true;
    return approvedSubjects(record).indexOf(key) >= 0;
  }

  /** A cached subject list (from localStorage) → a clean list, or null if unknown. */
  function cleanSubjectList(list) {
    if (!Array.isArray(list)) return null;
    var out = [];
    list.forEach(function (s) { var key = cleanAppSubject(s); if (key && out.indexOf(key) < 0) out.push(key); });
    return out.sort();
  }

  /**
   * Check the pop-up's answers and turn them into the record the rules accept.
   * input: { enrolled, parentName, parentEmail, childCount, children: [{name, level, subjects}] }
   * Returns { ok, errors: { field: message }, record }.
   */
  function validateForm(input, user, options) {
    input = input || {};
    options = options || {};
    var errors = {};
    var enrolled = input.enrolled === true;
    if (!enrolled) errors.enrolled = 'Please confirm that your child is still enrolled with us.';
    var parentName = cleanText(input.parentName, 120);
    if (parentName.length < 2) errors.parentName = "Please type the parent's full name.";
    var parentEmail = cleanText(input.parentEmail, 200).toLowerCase();
    if (!isEmail(parentEmail)) errors.parentEmail = "Please type the parent's email address, like name@gmail.com.";
    var count = parseInt(input.childCount, 10);
    if (!(count >= 1 && count <= MAX_CHILDREN)) { errors.childCount = 'Please choose how many children are enrolled.'; count = 0; }
    var given = Array.isArray(input.children) ? input.children : [];
    var children = [];
    for (var i = 0; i < count; i++) {
      var child = given[i] || {};
      var name = cleanText(child.name, 120);
      var level = String(child.level || '');
      var subjects = String(child.subjects || '');
      var validLevel = LEVELS.some(function (pair) { return pair[0] === level; });
      var validSubjects = SUBJECTS.some(function (pair) { return pair[0] === subjects; });
      if (name.length < 2) errors['child' + i + 'name'] = 'Please type this child\'s full name.';
      if (!validLevel) errors['child' + i + 'level'] = 'Please choose a level.';
      if (!validSubjects) errors['child' + i + 'subjects'] = 'Please choose the subjects.';
      children.push({ name: name, level: validLevel ? level : '', subjects: validSubjects ? subjects : '' });
    }
    var ok = Object.keys(errors).length === 0;
    var record = null;
    if (ok && user) {
      record = {
        uid: String(user.uid),
        email: lower(user.email).slice(0, 200),
        status: 'pending',
        enrolled: true,
        parentName: parentName,
        parentEmail: parentEmail,
        childCount: count,
        children: children,
        submittedAt: isDate(options.now) ? options.now : new Date(),
        app: cleanText(options.app || 'unknown', 40),
        submissions: Math.max(1, Math.min(50, (parseInt(options.previousSubmissions, 10) || 0) + 1))
      };
    }
    return { ok: ok, errors: errors, record: record };
  }

  /** The plain-text email the centre receives for a new (or repeated) request. */
  function buildMail(record, extra) {
    if (!record || !(record.submissions >= 1 && record.submissions <= MAX_MAILS)) return null;
    var lines = [
      (record.submissions > 1 ? 'An updated' : 'A new') + ' request for access to the Polymath apps is waiting for approval.',
      '',
      'Parent: ' + record.parentName,
      'Parent email: ' + record.parentEmail,
      'Signed in as: ' + (record.email || '(no email on the account)') +
        (extra && extra.emailUnconfirmed ? ' (NOT confirmed: our confirmation email did not reach them, so they continued without it. Check the address before approving.)' : ''),
      'Sent from: ' + record.app,
      'Children (' + record.childCount + '):'
    ];
    for (var i = 0; i < record.children.length; i++) {
      var child = record.children[i];
      lines.push('  ' + (i + 1) + '. ' + child.name + ' — ' + levelLabel(child.level) + ' — ' + subjectsLabel(child.subjects));
    }
    lines.push('', 'They confirmed that they are still enrolled at Polymath Learning Centre.', '',
      'Approve or decline: ' + ADMIN_PAGE);
    var subject = 'Student access request: ' + record.parentName + ' (' + record.childCount + (record.childCount === 1 ? ' child)' : ' children)');
    return {
      id: 'polymath-access-' + record.uid + '-' + record.submissions,
      data: {
        to: ACCESS_MAIL.to.slice(),
        cc: ACCESS_MAIL.cc.slice(),
        from: ACCESS_MAIL.from,
        replyTo: record.parentEmail,
        message: { subject: subject.slice(0, 200), text: lines.join('\n').slice(0, 6000) }
      }
    };
  }

  /* ---- Firestore REST values ---- */
  function encodeValue(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (isDate(value)) return { timestampValue: value.toISOString() };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    if (typeof value === 'string') return { stringValue: value };
    if (Array.isArray(value)) return { arrayValue: value.length ? { values: value.map(encodeValue) } : {} };
    if (typeof value === 'object') return { mapValue: { fields: encodeFields(value) } };
    return { stringValue: String(value) };
  }

  function encodeFields(object) {
    var fields = {};
    Object.keys(object || {}).forEach(function (key) {
      if (object[key] !== undefined) fields[key] = encodeValue(object[key]);
    });
    return fields;
  }

  function decodeValue(value) {
    if (!value || typeof value !== 'object') return null;
    if ('stringValue' in value) return value.stringValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return Number(value.doubleValue);
    if ('booleanValue' in value) return value.booleanValue === true;
    if ('timestampValue' in value) return value.timestampValue;
    if ('nullValue' in value) return null;
    if ('arrayValue' in value) return ((value.arrayValue && value.arrayValue.values) || []).map(decodeValue);
    if ('mapValue' in value) return decodeFields((value.mapValue && value.mapValue.fields) || {});
    if ('referenceValue' in value) return value.referenceValue;
    if ('geoPointValue' in value) return value.geoPointValue;
    return null;
  }

  function decodeFields(fields) {
    var object = {};
    Object.keys(fields || {}).forEach(function (key) { object[key] = decodeValue(fields[key]); });
    return object;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var core = {
    VERSION: VERSION, ACCESS_ADMINS: ACCESS_ADMINS, STAFF: STAFF, ACCESS_MAIL: ACCESS_MAIL,
    LEVELS: LEVELS, SUBJECTS: SUBJECTS, MAX_CHILDREN: MAX_CHILDREN, MAX_MAILS: MAX_MAILS,
    lower: lower, cleanText: cleanText, isEmail: isEmail, levelLabel: levelLabel, subjectsLabel: subjectsLabel,
    isAccessAdmin: isAccessAdmin, isStaff: isStaff, needsGate: needsGate,
    isCentrePass: isCentrePass, isCentrePassUid: isCentrePassUid, statusOf: statusOf,
    validateForm: validateForm, buildMail: buildMail,
    APP_SUBJECTS: APP_SUBJECTS, cleanAppSubject: cleanAppSubject, appSubjectLabel: appSubjectLabel,
    subjectsOfChoice: subjectsOfChoice, approvedSubjects: approvedSubjects, approvedLevels: approvedLevels,
    approvedPairs: approvedPairs, subjectAllowed: subjectAllowed, cleanSubjectList: cleanSubjectList,
    encodeValue: encodeValue, encodeFields: encodeFields, decodeValue: decodeValue, decodeFields: decodeFields,
    escapeHtml: escapeHtml,
    USERNAME_DOMAINS: USERNAME_DOMAINS, isUsernameEmail: isUsernameEmail, needsVerification: needsVerification,
    timeOf: timeOf, isTrial: isTrial, trialOver: trialOver, trialDaysLeft: trialDaysLeft, trialSecretFrom: trialSecretFrom,
    phaseOf: phaseOf, trialEndText: trialEndText, TRIAL_KEY: TRIAL_KEY, ACCOUNT_SERVICE: ACCOUNT_SERVICE,
    mustVerifyFirst: mustVerifyFirst, verifyReturnUrl: verifyReturnUrl
  };

  /* ================================================================== */
  /*  Storage (every access wrapped: private windows may refuse)          */
  /* ================================================================== */
  function readStore(store, key) {
    try { return root[store] ? root[store].getItem(key) : null; } catch (error) { return null; }
  }
  function writeStore(store, key, value) {
    try { if (root[store]) { if (value === null) root[store].removeItem(key); else root[store].setItem(key, value); } } catch (error) { /* fine */ }
  }
  /** { status, subjects } remembered on this device (subjects null when a v1.0 page saved it). */
  function cachedAccess(uid) {
    var raw = readStore('localStorage', CACHE_PREFIX + uid);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.status) return null;
      return { status: parsed.status, subjects: cleanSubjectList(parsed.subjects), trialEndsAt: typeof parsed.trialEndsAt === 'number' ? parsed.trialEndsAt : null };
    } catch (error) { return null; }
  }
  function cachedStatus(uid) {
    var cached = cachedAccess(uid);
    return cached ? cached.status : null;
  }
  function rememberStatus(uid, status, subjects, trialEndsAt) {
    var value = null;
    if (status) {
      value = { status: status, at: Date.now() };
      if (Array.isArray(subjects)) value.subjects = cleanSubjectList(subjects);
      if (typeof trialEndsAt === 'number' && isFinite(trialEndsAt)) value.trialEndsAt = trialEndsAt;
    }
    writeStore('localStorage', CACHE_PREFIX + uid, value ? JSON.stringify(value) : null);
  }

  /* ================================================================== */
  /*  State                                                               */
  /* ================================================================== */
  var APP = 'unknown';
  var APP_SUBJECT = '';      // data-subject on the tag: 'math', 'science' or '' (any)
  var state = { phase: 'idle', user: null, record: null, error: '', protected: null };
  var listeners = [];
  var adapter = null;
  var recheckTimer = null;
  var runToken = 0;
  var draft = null;          // what the student has typed so far (survives re-renders)
  var editing = false;       // pending / revoked student chose "Edit my details"
  var busy = false;
  // 🎁 Free trial links (v1.4.0)
  var trialPending = '';     // the secret of a #trial= link on this device, until used or refused
  var trialInfo = null;      // what the server says the link opens: { level, levelLabel, subjectWords, days } or { error }
  var trialBusy = false;
  var trialError = '';
  var trialNotice = '';      // a link that was not needed: 'already-enrolled' / 'trial-already-used'
  var trialDraft = { parentName: '', childName: '' };
  var trialTimer = null;
  // 💳 A page people can pay for (v1.5.0)
  var PLAN_ANSWER_MS = 12000;
  var wantsFree = '';        // the account that pressed "ask for free access" on the prices
  var wantsPlan = '';        // the account that is waiting for approval and pressed "See the prices"
  var planOffered = false;   // this page has prices to go back to

  function publicState() {
    return {
      phase: state.phase,
      email: state.user ? state.user.email || '' : '',
      uid: state.user ? state.user.uid : '',
      isAdmin: !!(state.user && isAccessAdmin(state.user.email, state.user.emailVerified)),
      record: state.record,
      protected: state.protected,
      appSubject: APP_SUBJECT,
      subjects: state.record && statusOf(state.record) === 'approved' ? approvedSubjects(state.record) : [],
      levels: state.record ? approvedLevels(state.record) : [],
      pairs: state.record && statusOf(state.record) === 'approved' ? approvedPairs(state.record) : [],
      // 🎁 v1.4.0: { endsAt, daysLeft, over } for a free-trial account, else null.
      trial: isTrial(state.record) ? { endsAt: timeOf(state.record.trialEndsAt), daysLeft: trialDaysLeft(state.record), over: trialOver(state.record), endText: trialEndText(state.record) } : null,
      trialLink: !!trialPending
    };
  }

  function setPhase(phase, extra) {
    state.phase = phase;
    if (extra) Object.keys(extra).forEach(function (key) { state[key] = extra[key]; });
    render();
    var snapshot = publicState();
    listeners.slice().forEach(function (fn) { try { fn(snapshot); } catch (error) { /* a listener's bug is its own */ } });
  }

  /* ================================================================== */
  /*  Network (Firestore REST, the student's own ID token)                */
  /* ================================================================== */
  function http(url, options) {
    return root.fetch(url, options).then(function (response) {
      return response.text().then(function (text) {
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (error) { body = null; }
        return { status: response.status, ok: response.ok, body: body };
      });
    });
  }

  function docUrl(path, extra) {
    return DOCS + '/' + path + '?key=' + encodeURIComponent(API_KEY) + (extra || '');
  }

  /** Is the student-access block published? A signed-out read must be refused. */
  function checkProtected() {
    if (readStore('localStorage', PROTECTED_KEY) === '1') return Promise.resolve(true);
    return http(docUrl('studentAccess/protection-probe'), { method: 'GET', cache: 'no-store' }).then(function (answer) {
      if (answer.status === 403 || answer.status === 401) { writeStore('localStorage', PROTECTED_KEY, '1'); return true; }
      if (answer.status === 200 || answer.status === 404) return false;
      throw new Error('probe ' + answer.status);
    });
  }

  function token(user, force) {
    return Promise.resolve(user.getIdToken(!!force));
  }

  function fetchRecord(user) {
    return token(user).then(function (idToken) {
      return http(docUrl('studentAccess/' + encodeURIComponent(user.uid)), {
        method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + idToken }
      });
    }).then(function (answer) {
      if (answer.status === 404) return null;
      if (answer.ok && answer.body) return decodeFields(answer.body.fields || {});
      var error = new Error('read ' + answer.status);
      error.status = answer.status;
      throw error;
    });
  }

  function saveRecord(user, record) {
    return token(user).then(function (idToken) {
      return http(docUrl('studentAccess/' + encodeURIComponent(user.uid)), {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: encodeFields(record) })
      });
    }).then(function (answer) {
      if (!answer.ok) {
        var error = new Error('save ' + answer.status);
        error.status = answer.status;
        throw error;
      }
      return decodeFields((answer.body && answer.body.fields) || {});
    });
  }

  function sendMail(user, record) {
    var mail = buildMail(record, { emailUnconfirmed: !!(user && needsVerification(user)) });
    if (!mail) return Promise.resolve(false);
    return token(user).then(function (idToken) {
      return http(DOCS + '/mail?documentId=' + encodeURIComponent(mail.id) + '&key=' + encodeURIComponent(API_KEY), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: encodeFields(mail.data) })
      });
    }).then(function (answer) { return answer.ok; }, function () { return false; });
  }

  /* ================================================================== */
  /*  The page's sign-in (compat or modular 11.10.0)                      */
  /* ================================================================== */
  function compatAdapter() {
    var fb = root.firebase;
    if (!fb || !fb.apps || !fb.apps.length || typeof fb.auth !== 'function') return null;
    var auth;
    try { auth = fb.auth(); } catch (error) { return null; }
    if (!auth || typeof auth.onAuthStateChanged !== 'function') return null;
    return {
      kind: 'compat',
      listen: function (fn) { return auth.onAuthStateChanged(fn); },
      signOut: function () { return auth.signOut(); },
      current: function () { return auth.currentUser; },
      reload: function (user) { return user.reload(); },
      verify: function (user, settings) { return settings ? user.sendEmailVerification(settings) : user.sendEmailVerification(); }
    };
  }

  var modular = { loading: null, app: null, auth: null };
  function loadModular() {
    if (modular.loading) return modular.loading;
    modular.loading = Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')])
      .then(function (modules) { modular.app = modules[0]; modular.auth = modules[1]; })
      .catch(function () { modular.app = null; modular.auth = null; });
    return modular.loading;
  }
  function modularAdapter() {
    if (!modular.app || !modular.auth) return null;
    var apps = [];
    try { apps = modular.app.getApps(); } catch (error) { return null; }
    var app = null;
    for (var i = 0; i < apps.length; i++) if (apps[i].name === '[DEFAULT]') app = apps[i];
    if (!app) return null;
    var auth;
    try { auth = modular.auth.getAuth(app); } catch (error) { return null; }
    var A = modular.auth;
    return {
      kind: 'modular',
      listen: function (fn) { return A.onAuthStateChanged(auth, fn); },
      signOut: function () { return A.signOut(auth); },
      current: function () { return auth.currentUser; },
      reload: function (user) { return A.reload(user); },
      verify: function (user, settings) { return settings ? A.sendEmailVerification(user, settings) : A.sendEmailVerification(user); }
    };
  }

  function findAuth(done) {
    var tries = 0;
    (function poll() {
      tries++;
      var found = compatAdapter() || modularAdapter();
      if (found) return done(found);
      // No compat SDK by now → the page is a modular one: load the same 11.10.0
      // modules it imports (the browser hands back the very same instances).
      if (tries === 2) loadModular();
      if (tries < 400) root.setTimeout(poll, tries < 40 ? 250 : 1000);
    })();
  }

  /* ================================================================== */
  /*  The check                                                           */
  /* ================================================================== */
  /* ================================================================== */
  /*  🎁 Free trial links (v1.4.0)                                        */
  /* ================================================================== */
  function rememberTrial(secret) {
    trialPending = secret;
    writeStore('localStorage', TRIAL_KEY, JSON.stringify({ secret: secret, at: Date.now() }));
  }
  function forgetTrial() {
    trialPending = '';
    trialInfo = null;
    writeStore('localStorage', TRIAL_KEY, null);
  }
  /** Reads #trial=… from the address (then hides it) or the one kept on this device. */
  function captureTrial() {
    var fromUrl = root.location ? trialSecretFrom(root.location.href) : '';
    if (fromUrl) {
      rememberTrial(fromUrl);
      try {
        if (root.history && root.history.replaceState) {
          var clean = root.location.href.replace(/([#?&])trial=[A-Za-z0-9_-]+&?/, '$1').replace(/[#?&]$/, '');
          root.history.replaceState(root.history.state, '', clean);
        }
      } catch (error) { /* the address keeps it: harmless */ }
      return;
    }
    var raw = readStore('localStorage', TRIAL_KEY);
    if (!raw) return;
    try {
      var kept = JSON.parse(raw);
      if (kept && TRIAL_SECRET.test(kept.secret) && Date.now() - Number(kept.at) < TRIAL_KEEP_MS) trialPending = kept.secret;
      else writeStore('localStorage', TRIAL_KEY, null);
    } catch (error) { writeStore('localStorage', TRIAL_KEY, null); }
  }
  function callService(body) {
    return root.fetch(ACCOUNT_SERVICE, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store'
    }).then(function (response) {
      return response.json().then(function (data) { return data || {}; }, function () { return { ok: false, error: 'temporarily-unavailable' }; });
    });
  }
  /** What the link opens (asked once per visit). */
  function loadTrialInfo() {
    if (trialInfo || !trialPending) return Promise.resolve(trialInfo);
    var secret = trialPending;
    return callService({ action: 'trial-check', token: secret }).then(function (out) {
      if (secret !== trialPending) return trialInfo;
      trialInfo = out && out.ok ? out : { error: (out && out.error) || 'temporarily-unavailable' };
      return trialInfo;
    }, function () { return { error: 'temporarily-unavailable' }; });
  }
  function openTrial(mine) {
    var user = state.user;
    if (!trialDraft.parentName && user && user.displayName) trialDraft.parentName = user.displayName;
    setPhase('trial');
    loadTrialInfo().then(function (info) {
      if (mine !== runToken) return;
      if (info && info.error && info.error !== 'temporarily-unavailable') {
        // Used, cancelled or out of date: say so once, then the ordinary flow.
        trialNotice = info.error;
      }
      render();
    });
  }
  function trialErrorText(code) {
    var map = {
      'link-used': 'This trial link has already been used. Each link is for one family. Please ask the centre for a new one.',
      'link-expired': 'This trial link is out of date. Please ask the centre for a new one.',
      'link-cancelled': 'This trial link was cancelled by the centre. Please ask the centre for a new one.',
      'link-invalid': 'This trial link is not right. Please open it again from the message the centre sent you.',
      'already-enrolled': 'This account is already a Polymath student, so it does not need a trial.',
      'trial-already-used': 'This account has already had its free trial.',
      'staff-account': 'This is a Polymath staff account. Please open the link while signed in as the parent.',
      'invalid-parent-name': 'Please type your full name.',
      'invalid-child-name': "Please type your child's full name.",
      'too-many-requests': 'Too many tries from here. Please wait a while and try again.',
      'invalid-id-token': 'Your sign-in could not be checked. Please sign out and sign in again.'
    };
    return map[code] || 'The trial could not be started just now. Please try again, or WhatsApp us on ' + WHATSAPP_NUMBER + '.';
  }
  function readTrialForm() {
    if (!shadow || state.phase !== 'trial') return;
    var p = shadow.querySelector('[name="trialParent"]'), c = shadow.querySelector('[name="trialChild"]');
    if (p) trialDraft.parentName = p.value;
    if (c) trialDraft.childName = c.value;
  }
  function startTrial() {
    if (trialBusy || !state.user || !trialPending) return;
    readTrialForm();
    var parentName = cleanText(trialDraft.parentName, 120), childName = cleanText(trialDraft.childName, 120);
    if (parentName.length < 2) { trialError = trialErrorText('invalid-parent-name'); return render(); }
    if (childName.length < 2) { trialError = trialErrorText('invalid-child-name'); return render(); }
    trialBusy = true; trialError = ''; render();
    var user = state.user, mine = runToken, secret = trialPending;
    token(user).then(function (idToken) {
      return callService({ action: 'trial-start', token: secret, idToken: idToken, parentName: parentName, childName: childName });
    }).then(function (out) {
      trialBusy = false;
      if (mine !== runToken) return;
      if (out && out.ok) {
        forgetTrial();
        trialNotice = '';
        setPhase('checking');
        return check(mine, false);
      }
      var code = (out && out.error) || 'temporarily-unavailable';
      if (code === 'link-used' || code === 'link-expired' || code === 'link-cancelled' || code === 'link-invalid' ||
          code === 'already-enrolled' || code === 'trial-already-used' || code === 'staff-account') {
        trialInfo = { error: code };
      }
      trialError = trialErrorText(code);
      render();
    }, function () {
      trialBusy = false;
      if (mine !== runToken) return;
      trialError = trialErrorText('temporarily-unavailable');
      render();
    });
  }
  /** The trial is over: the server turns it into "revoked" now. Quietly; its sweep does it anyway. */
  function endOwnTrial(user) {
    return token(user).then(function (idToken) {
      return callService({ action: 'trial-expire', idToken: idToken });
    }).then(function (out) { return !!(out && out.ok); }, function () { return false; });
  }
  /** An open app notices the end of the trial by itself (checked again at that moment). */
  function scheduleTrialEnd(mine, endsAt) {
    if (trialTimer) { root.clearTimeout(trialTimer); trialTimer = null; }
    var wait = endsAt - Date.now();
    if (!(wait > 0) || wait > 2147000000) return;
    trialTimer = root.setTimeout(function () {
      trialTimer = null;
      if (mine === runToken) check(mine, false);
    }, wait + 1000);
  }

  function onUser(user) {
    runToken++;
    var mine = runToken;
    stopRecheck();
    stopVerify();
    editing = false;
    state.record = null;
    state.error = '';
    if (!user || wantsFree !== user.uid) wantsFree = '';
    if (!user || wantsPlan !== user.uid) wantsPlan = '';
    planOffered = false;
    trialError = ''; trialBusy = false;
    if (trialTimer) { root.clearTimeout(trialTimer); trialTimer = null; }
    if (!user) { state.user = null; return setPhase('idle'); }
    state.user = user;
    if (!needsGate(user)) return setPhase(user.isAnonymous ? 'guest' : isCentrePass(user) ? 'pass' : 'staff');
    var remembered = cachedAccess(user.uid);
    // A student approved before opens at once (when this page's subject was one
    // of theirs last time); the check runs quietly behind and still decides.
    var opensAtOnce = !!(remembered && remembered.status === 'approved' &&
      (!APP_SUBJECT || !remembered.subjects || remembered.subjects.indexOf(APP_SUBJECT) >= 0) &&
      // 🎁 a free trial never opens at once after its end, even offline.
      !(remembered.trialEndsAt && remembered.trialEndsAt <= Date.now()) &&
      // a fresh trial link is looked at first.
      !trialPending);
    setPhase(opensAtOnce ? 'approved' : 'checking');
    check(mine, opensAtOnce);
  }

  function check(mine, quiet) {
    var user = state.user;
    if (!user) return;
    checkProtected().then(function (isProtected) {
      if (mine !== runToken) return;
      state.protected = isProtected;
      if (!isProtected) return setPhase('inactive');
      return fetchRecord(user).then(function (record) {
        if (mine !== runToken) return;
        var status = phaseOf(record);
        rememberStatus(user.uid, status === 'none' ? null : status, status === 'approved' ? approvedSubjects(record) : null,
          isTrial(record) ? timeOf(record.trialEndsAt) : null);
        state.record = record;
        // 🎁 v1.4.0: a free trial link waiting on this device.
        if (trialPending) {
          var raw = statusOf(record);
          if (!record || raw === 'pending' || (raw === 'revoked' && !isTrial(record))) return openTrial(mine);
          // Already a student, or this account had its trial: the link is not needed here.
          trialNotice = raw === 'approved' && !isTrial(record) ? 'already-enrolled' : (isTrial(record) && !trialOver(record) ? '' : 'trial-already-used');
          forgetTrial();
        }
        if (status === 'approved') return settle(user, record, status, mine);
        return askPlan(user).then(function (answer) {
          if (mine !== runToken) return;
          if (answer === 'open') return setPhase('member');
          planOffered = answer === 'choose';
          // A family waiting for approval keeps its own screen, with the prices one tap away.
          if (planOffered && wantsFree !== user.uid && (status !== 'pending' || wantsPlan === user.uid)) {
            if (status === 'trialEnded' && statusOf(record) === 'approved') endOwnTrial(user);
            return setPhase('plan');
          }
          return settle(user, record, status, mine);
        });
      });
    }).catch(function (error) {
      if (mine !== runToken) return;
      if (quiet) return;   // approved before: a network hiccup never locks them out
      setPhase('error', { error: describeError(error) });
    });
  }

  /** 💳 What the page's own plan says of an account that is not approved: 'open', 'choose' or ''. */
  function askPlan(user) {
    var plan = root.POLYMATH_ACCESS_PLAN;
    if (!plan || typeof plan.check !== 'function' || typeof plan.draw !== 'function') return Promise.resolve('');
    return new Promise(function (resolve) {
      var timer = root.setTimeout(function () { resolve(''); }, PLAN_ANSWER_MS);
      var done = function (answer) { root.clearTimeout(timer); resolve(answer === 'open' || answer === 'choose' ? answer : ''); };
      try { Promise.resolve(plan.check(user)).then(done, function () { done(''); }); } catch (error) { done(''); }
    });
  }

  /** The gate's own answer, from the record alone. */
  function settle(user, record, status, mine) {
    if (status === 'trialEnded') {
      if (statusOf(record) === 'approved') endOwnTrial(user);   // the server ends it now, not at its next sweep
      return setPhase('trialEnded');
    }
    if (status === 'approved') {
      if (isTrial(record)) scheduleTrialEnd(mine, timeOf(record.trialEndsAt));
      if (!subjectAllowed(record, APP_SUBJECT)) { setPhase('subject'); return scheduleRecheck(); }
      return setPhase('approved');
    }
    if (status === 'none' && mustVerifyFirst(user, record) && !skippedThisVisit[user.uid] && !verifySkipped(user.uid)) { setPhase('verify'); return startVerify(mine); }
    if (status === 'none') { if (!draft) draft = draftFrom(null, user); return setPhase('form'); }
    if (!editing) draft = draftFrom(record, user);
    setPhase(status);
    if (status === 'pending') scheduleRecheck();
  }

  function describeError(error) {
    var status = error && error.status;
    if (status === 401 || status === 403) return 'Your sign-in could not be checked. Please sign out and sign in again.';
    if (root.navigator && root.navigator.onLine === false) return 'You seem to be offline. Connect to the internet, then press Try again.';
    return 'We could not reach Polymath just now. Please press Try again in a moment.';
  }

  function scheduleRecheck() {
    stopRecheck();
    recheckTimer = root.setTimeout(function () {
      if ((state.phase === 'pending' || state.phase === 'subject') && !editing) check(runToken, true);
    }, RECHECK_PENDING_MS);
  }
  function stopRecheck() { if (recheckTimer) { root.clearTimeout(recheckTimer); recheckTimer = null; } }

  /* ---------------- "Confirm your email address" (v1.2.0) ---------------- */
  var verifyTimer = null;
  var verifyNote = null;      // { good, text } under the buttons
  var verifyBusy = false;

  function verifySentAt(uid) {
    try { return Number(root.localStorage.getItem(VERIFY_SENT_PREFIX + uid)) || 0; } catch (error) { return 0; }
  }
  function rememberVerifySent(uid) {
    try { root.localStorage.setItem(VERIFY_SENT_PREFIX + uid, String(Date.now())); } catch (error) { /* private mode */ }
  }

  function verifySkipped(uid) {
    try { return !!root.localStorage.getItem(VERIFY_SKIP_PREFIX + uid); } catch (error) { return false; }
  }
  function rememberVerifySkip(uid) {
    try { root.localStorage.setItem(VERIFY_SKIP_PREFIX + uid, String(Date.now())); } catch (error) { /* private mode: this visit only */ }
    skippedThisVisit[uid] = true;
  }
  var skippedThisVisit = {};

  /**
   * The centre's service sends the link from admin@polymathlc.com.sg. Resolves
   * { sent, already } when it took the request, null when it could not be reached
   * (then Firebase sends its own email), and rejects on "too many".
   */
  function serviceVerify(user) {
    if (typeof root.fetch !== 'function' || !user || typeof user.getIdToken !== 'function') return Promise.resolve(null);
    return Promise.resolve(user.getIdToken()).then(function (idToken) {
      return root.fetch(ACCOUNT_SERVICE, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify-send', idToken: idToken }), cache: 'no-store', credentials: 'omit' });
    }).then(function (response) {
      if (response.status === 429) throw { code: 'auth/too-many-requests' };
      if (!response.ok) return null;
      return response.json().then(function (data) { return data && data.ok ? data : null; }, function () { return null; });
    }, function () { return null; });
  }

  var verifySending = null;
  function sendVerify(force) {
    if (verifySending) return verifySending;   // one email at a time
    verifySending = sendVerifyNow(force);
    var clear = function () { verifySending = null; };
    verifySending.then(clear, clear);
    return verifySending;
  }
  function sendVerifyNow(force) {
    var user = state.user;
    if (!user || !adapter || typeof adapter.verify !== 'function') return Promise.reject({ code: 'auth/no-current-user' });
    if (!force && Date.now() - verifySentAt(user.uid) < VERIFY_RESEND_MS) return Promise.resolve(false);
    var url = verifyReturnUrl(root.location);
    var settings = url ? { url: url } : null;
    return serviceVerify(user).then(function (out) {
      if (out) { rememberVerifySent(user.uid); return true; }
      return Promise.resolve(adapter.verify(user, settings)).catch(function (error) {
        // Firebase refused the return address: send the plain email instead.
        if (settings && /continue-uri|unauthorized-domain|argument-error/.test(String(error && error.code || ''))) return adapter.verify(user, null);
        throw error;
      }).then(function () { rememberVerifySent(user.uid); return true; });
    });
  }

  function verifyErrorText(error) {
    var code = String(error && error.code || '');
    if (/too-many-requests/.test(code)) return 'We have just sent you one. Please wait a few minutes before asking for another, and look in Spam or Promotions.';
    if (/network/.test(code)) return 'We could not reach the internet. Check your connection, then try again.';
    return 'The email could not be sent just now' + (code ? ' (' + code.replace(/^auth\//, '') + ')' : '') + '. Please try again in a moment, or WhatsApp us on ' + WHATSAPP_NUMBER + '.';
  }

  function startVerify(mine) {
    verifyNote = null;
    // Send the link once (email-sign-in.js has usually just sent it already).
    sendVerify(false).then(function (sent) {
      if (mine !== runToken || state.phase !== 'verify') return;
      if (sent) { verifyNote = { good: true, text: 'Link sent. It can take a minute or two to arrive.' }; render(); }
    }, function (error) {
      if (mine !== runToken || state.phase !== 'verify') return;
      verifyNote = { good: false, text: verifyErrorText(error) };
      render();
    });
    stopVerify();
    verifyTimer = root.setInterval(function () {
      if (mine !== runToken || state.phase !== 'verify') return stopVerify();
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      checkVerified(mine, true);
    }, VERIFY_POLL_MS);
  }
  function stopVerify() { if (verifyTimer) { root.clearInterval(verifyTimer); verifyTimer = null; } }

  /** Re-reads the account; once the email is confirmed, carries on to the enrolment form. */
  function checkVerified(mine, quiet) {
    var user = state.user;
    if (!user || !adapter || typeof adapter.reload !== 'function' || verifyBusy) return;
    if (!quiet) { verifyBusy = true; render(); }
    Promise.resolve(adapter.reload(user)).then(function () {
      var fresh = (adapter.current && adapter.current()) || user;
      verifyBusy = false;
      if (mine !== runToken) return;
      if (fresh.emailVerified) {
        stopVerify();
        state.user = fresh;
        var refresh = typeof fresh.getIdToken === 'function' ? Promise.resolve(fresh.getIdToken(true)).catch(function () {}) : Promise.resolve();
        return refresh.then(function () {
          if (mine !== runToken) return;
          if (!draft) draft = draftFrom(null, fresh);
          setPhase('checking');
          check(mine, false);
        });
      }
      if (!quiet) { verifyNote = { good: false, text: 'We cannot see the confirmation yet. Open the link in the email first, then press this button again.' }; render(); }
    }, function (error) {
      verifyBusy = false;
      if (mine !== runToken || quiet) return;
      verifyNote = { good: false, text: verifyErrorText(error) };
      render();
    });
  }

  function draftFrom(record, user) {
    var children = record && Array.isArray(record.children) ? record.children.map(function (child) {
      return { name: child && child.name || '', level: child && child.level || '', subjects: child && child.subjects || '' };
    }) : [{ name: '', level: '', subjects: '' }];
    var email = record && record.parentEmail ? record.parentEmail
      : (user && isEmail(user.email) && !/@students\.sciencequest\.app$/i.test(user.email) ? lower(user.email) : '');
    return {
      enrolled: false,
      parentName: record && record.parentName || (user && user.displayName) || '',
      parentEmail: email,
      childCount: record && record.childCount ? record.childCount : 1,
      children: children
    };
  }

  function submit() {
    if (busy || !state.user) return;
    readForm();
    var previous = state.record && state.record.submissions ? state.record.submissions : 0;
    var result = validateForm(draft, state.user, { app: APP, previousSubmissions: previous });
    if (!result.ok) { render(result.errors); focusFirstError(); return; }
    busy = true;
    render();
    var user = state.user, mine = runToken;
    saveRecord(user, result.record).then(function (saved) {
      busy = false;
      if (mine !== runToken) return;
      state.record = Object.keys(saved).length ? saved : result.record;
      editing = false;
      rememberStatus(user.uid, 'pending');
      sendMail(user, result.record);
      setPhase('pending');
      scheduleRecheck();
    }).catch(function (error) {
      busy = false;
      if (mine !== runToken) return;
      render({ form: error && (error.status === 403)
        ? 'Your details could not be saved. Please check every answer, then try again — or WhatsApp us on ' + WHATSAPP_NUMBER + '.'
        : describeError(error) });
    });
  }

  function signOut() {
    if (!adapter) return Promise.resolve();
    try { return Promise.resolve(adapter.signOut()); } catch (error) { return Promise.resolve(); }
  }

  /* ================================================================== */
  /*  The pop-up (its own shadow root: no app's CSS can reach it)         */
  /* ================================================================== */
  var host = null, shadow = null, observer = null, madeInert = false, savedOverflow = null;
  var BLOCKING = { checking: true, form: true, pending: true, revoked: true, error: true, subject: true, verify: true, trial: true, trialEnded: true, plan: true };

  var STYLE = [
    ':host{all:initial}',
    '.veil{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;',
    '  padding:max(16px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom));box-sizing:border-box;',
    "  background:rgba(250,250,250,0.97);font-family:'Century Gothic',CenturyGothic,AppleGothic,'Segoe UI',Roboto,Arial,sans-serif;",
    '  color:#16212F;-webkit-font-smoothing:antialiased;line-height:1.5;font-size:16px}',
    '*{box-sizing:border-box}',
    '.card{width:100%;max-width:640px;margin:24px auto;background:#FFFFFF;border:1px solid #E5E9EE;border-radius:20px;',
    '  box-shadow:0 4px 6px rgba(0,0,0,0.05),0 10px 30px rgba(0,0,0,0.1);padding:28px 24px;animation:rise .35s cubic-bezier(.2,.8,.2,1)}',
    '@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){.card{animation:none}}',
    '.brand{display:flex;align-items:center;gap:10px;margin-bottom:18px}',
    '.mark{width:40px;height:40px;border-radius:12px;background:#135E53;color:#FFFFFF;display:grid;place-items:center;font-weight:700;font-size:20px;flex:none}',
    '.brand b{display:block;font-size:15px}.brand span{display:block;font-size:13px;color:#4A5768}',
    'h1{font-size:24px;line-height:1.25;margin:0 0 8px;letter-spacing:-0.01em}',
    'h2{font-size:17px;margin:22px 0 10px}',
    'p{margin:0 0 12px;color:#4A5768}',
    '.muted{color:#4A5768;font-size:14px}',
    '.who{display:inline-block;background:#ECF5F3;color:#135E53;border-radius:999px;padding:2px 10px;font-size:14px;word-break:break-all}',
    'label.field{display:block;margin:14px 0 0;font-weight:600;font-size:15px}',
    'input[type=text],input[type=email],select{display:block;width:100%;margin-top:6px;padding:11px 12px;border:1px solid #CFD6DE;',
    '  border-radius:10px;font:inherit;font-weight:400;color:#16212F;background:#FFFFFF;min-height:46px}',
    'input:focus,select:focus{outline:none;border-color:#135E53;box-shadow:0 0 0 3px #D3E7E2}',
    '.confirm{display:flex;gap:12px;align-items:flex-start;padding:14px;border-radius:14px;background:#ECF5F3;border:1px solid #D3E7E2;cursor:pointer;font-weight:600}',
    '.confirm input{width:22px;height:22px;margin:2px 0 0;accent-color:#135E53;flex:none}',
    '.child{border:1px solid #E5E9EE;border-radius:16px;padding:14px 14px 16px;margin-top:14px;background:#F7F8FA}',
    '.child-title{font-weight:700;font-size:15px;color:#135E53}',
    '.row{display:grid;grid-template-columns:1fr;gap:0 12px}',
    '@media (min-width:560px){.row{grid-template-columns:1fr 1fr}}',
    'fieldset{border:0;margin:14px 0 0;padding:0}',
    'legend{font-weight:600;font-size:15px;padding:0}',
    '.choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}',
    '.choice{position:relative}',
    '.choice input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}',
    '.choice span{display:inline-block;padding:9px 14px;border:1px solid #CFD6DE;border-radius:999px;background:#FFFFFF;font-size:15px}',
    '.choice input:checked + span{background:#135E53;border-color:#135E53;color:#FFFFFF}',
    '.choice input:focus-visible + span{box-shadow:0 0 0 3px #D3E7E2}',
    '.error{color:#B3322F;font-size:14px;margin-top:6px}',
    '.banner{background:#FCEEED;color:#8C2320;border-radius:12px;padding:10px 12px;margin-top:16px;font-size:14px}',
    '.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px;align-items:center}',
    'button,.button{font:inherit;font-weight:600;border-radius:12px;padding:12px 20px;border:1px solid transparent;cursor:pointer;',
    '  text-decoration:none;display:inline-flex;align-items:center;gap:8px;min-height:46px}',
    '.primary{background:#135E53;color:#FFFFFF}.primary:hover{background:#0D4A41}',
    '.primary[disabled]{opacity:.6;cursor:progress}',
    '.ghost{background:#FFFFFF;color:#16212F;border-color:#CFD6DE}.ghost:hover{border-color:#135E53}',
    '.link{background:none;border:0;padding:8px 4px;color:#4A5768;text-decoration:underline;font-weight:400;min-height:0}',
    '.summary{border:1px solid #E5E9EE;border-radius:16px;padding:12px 14px;margin-top:14px;background:#F7F8FA;font-size:15px}',
    '.summary div{margin:2px 0}',
    '.pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:13px;font-weight:700}',
    '.pill.pending{background:#FBF4E2;color:#8A5A00}.pill.revoked{background:#FCEEED;color:#8C2320}',
    '.pill.approved{background:#ECF5F3;color:#135E53}',
    '.spinner{width:36px;height:36px;border-radius:50%;border:4px solid #D3E7E2;border-top-color:#135E53;animation:spin 1s linear infinite;margin:8px auto 16px}',
    '@keyframes spin{to{transform:rotate(360deg)}}',
    '.center{text-align:center}',
    '.help{margin-top:18px;font-size:14px;color:#4A5768}',
    '.help a{color:#135E53}',
    '.steps{margin:6px 0 12px;padding-left:20px;color:#4A5768}',
    '.steps li{margin:4px 0}',
    '.gift{display:flex;gap:14px;align-items:center;padding:16px;border-radius:18px;background:#ECF5F3;border:1px solid #D3E7E2;margin:6px 0 16px}',
    '.gift-icon{font-size:34px;line-height:1;flex:none}',
    '.gift b{display:block;font-size:18px;color:#135E53}.gift span{display:block;font-size:14px;color:#4A5768}',
    '.pill.trial{background:#FFF7EC;color:#8A4B00}',
    '.days{display:inline-flex;align-items:baseline;gap:6px;font-weight:700;color:#135E53}'
  ].join('\n');

  function ensureHost() {
    if (host || typeof document === 'undefined' || !document.documentElement) return;
    host = document.createElement('div');
    host.id = 'polymath-access-gate';
    host.setAttribute('data-version', VERSION);
    shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    shadow.addEventListener('click', onClick);
    shadow.addEventListener('change', onChange);
    shadow.addEventListener('submit', function (event) {
      event.preventDefault();
      if (state.phase === 'trial' && !editing) startTrial(); else submit();
    });
    shadow.addEventListener('input', function () { if (state.phase === 'trial') readTrialForm(); else readForm(); });
  }

  function attach() {
    ensureHost();
    if (!host) return;
    if (host.parentNode !== document.documentElement) document.documentElement.appendChild(host);
    if (document.body && !madeInert && !document.body.hasAttribute('inert')) {
      try { document.body.setAttribute('inert', ''); madeInert = true; } catch (error) { /* older browsers: the veil still covers it */ }
    }
    if (savedOverflow === null) {
      savedOverflow = document.documentElement.style.overflow || '';
      document.documentElement.style.overflow = 'hidden';
    }
    if (!observer && root.MutationObserver) {
      // Taking the pop-up out of the page does not open the app.
      observer = new root.MutationObserver(function () {
        if (BLOCKING[state.phase] && host && host.parentNode !== document.documentElement) document.documentElement.appendChild(host);
        if (BLOCKING[state.phase] && document.body && madeInert && !document.body.hasAttribute('inert')) document.body.setAttribute('inert', '');
      });
      observer.observe(document.documentElement, { childList: true, subtree: false, attributes: false });
      if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['inert'] });
    }
  }

  function detach() {
    if (observer) { observer.disconnect(); observer = null; }
    if (host && host.parentNode) host.parentNode.removeChild(host);
    if (madeInert && document.body) { document.body.removeAttribute('inert'); }
    madeInert = false;
    if (savedOverflow !== null) { document.documentElement.style.overflow = savedOverflow; savedOverflow = null; }
  }

  function header() {
    return '<div class="brand"><div class="mark" aria-hidden="true">P</div><div><b>Polymath Learning Centre</b><span>Student access</span></div></div>';
  }

  function signedInAs() {
    var email = state.user && state.user.email ? state.user.email : 'this account';
    return '<p class="muted">Signed in as <span class="who">' + escapeHtml(email) + '</span></p>';
  }

  function helpLine() {
    return (planOffered && state.phase !== 'plan' ? '<p class="help"><button type="button" class="link" data-action="see-plan">See the prices</button></p>' : '') + '<p class="help">Questions? WhatsApp us on <a href="' + WHATSAPP_LINK + '" target="_blank" rel="noopener">' + WHATSAPP_NUMBER + '</a>.</p>';
  }

  function options(list, selected, placeholder) {
    var html = placeholder ? '<option value="">' + escapeHtml(placeholder) + '</option>' : '';
    for (var i = 0; i < list.length; i++) {
      html += '<option value="' + escapeHtml(list[i][0]) + '"' + (String(selected) === String(list[i][0]) ? ' selected' : '') + '>' + escapeHtml(list[i][1]) + '</option>';
    }
    return html;
  }

  function err(errors, key) {
    return errors && errors[key] ? '<div class="error" role="alert">' + escapeHtml(errors[key]) + '</div>' : '';
  }

  function formHtml(errors) {
    var d = draft || draftFrom(null, state.user);
    var count = Math.max(1, Math.min(MAX_CHILDREN, parseInt(d.childCount, 10) || 1));
    var counts = [];
    for (var n = 1; n <= MAX_CHILDREN; n++) counts.push([String(n), n === 1 ? '1 child' : n + ' children']);
    var revoked = statusOf(state.record) === 'revoked' || state.phase === 'trialEnded';
    var trialDone = isTrial(state.record);
    var html = header() +
      '<h1>' + (trialDone ? 'Enrol after your free trial' : state.record ? 'Update your details' : 'Welcome! Please confirm your enrolment') + '</h1>' +
      '<p>' + (trialDone
        ? 'Once your child is enrolled at Polymath Learning Centre, send these details and our staff will switch your account back on, usually within one working day.'
        : revoked
        ? 'Your access to the Polymath apps is paused. Check the details below and send them again, and our staff will take another look.'
        : 'Before you use the Polymath apps, a parent needs to confirm that your child is still enrolled at Polymath Learning Centre. Our staff will approve your account, usually within one working day. You only need to do this once — it works for every Polymath app.') + '</p>' +
      signedInAs() +
      '<form novalidate>' +
      '<label class="confirm"><input type="checkbox" name="enrolled"' + (d.enrolled ? ' checked' : '') + '>' +
      '<span>I confirm that my child(ren) are currently enrolled at Polymath Learning Centre.</span></label>' + err(errors, 'enrolled') +
      '<h2>Parent</h2>' +
      '<div class="row">' +
      '<label class="field">Parent\'s full name<input type="text" name="parentName" autocomplete="name" maxlength="120" value="' + escapeHtml(d.parentName) + '">' + err(errors, 'parentName') + '</label>' +
      '<label class="field">Parent\'s email<input type="email" name="parentEmail" autocomplete="email" inputmode="email" maxlength="200" value="' + escapeHtml(d.parentEmail) + '">' + err(errors, 'parentEmail') + '</label>' +
      '</div>' +
      '<h2>Children</h2>' +
      '<label class="field">How many of your children are enrolled with us?<select name="childCount">' + options(counts, String(count)) + '</select>' + err(errors, 'childCount') + '</label>';
    for (var i = 0; i < count; i++) {
      var child = (d.children && d.children[i]) || { name: '', level: '', subjects: '' };
      html += '<div class="child" data-child="' + i + '">' +
        '<div class="child-title">Child ' + (i + 1) + '</div>' +
        '<div class="row">' +
        '<label class="field">Full name<input type="text" name="child' + i + 'name" maxlength="120" autocomplete="off" value="' + escapeHtml(child.name) + '">' + err(errors, 'child' + i + 'name') + '</label>' +
        '<label class="field">Level<select name="child' + i + 'level">' + options(LEVELS, child.level, 'Choose a level') + '</select>' + err(errors, 'child' + i + 'level') + '</label>' +
        '</div>' +
        '<fieldset><legend>Subjects with Polymath</legend><div class="choices">';
      for (var s = 0; s < SUBJECTS.length; s++) {
        html += '<label class="choice"><input type="radio" name="child' + i + 'subjects" value="' + SUBJECTS[s][0] + '"' + (child.subjects === SUBJECTS[s][0] ? ' checked' : '') + '><span>' + escapeHtml(SUBJECTS[s][1]) + '</span></label>';
      }
      html += '</div>' + err(errors, 'child' + i + 'subjects') + '</fieldset></div>';
    }
    html += (errors && errors.form ? '<div class="banner" role="alert">' + escapeHtml(errors.form) + '</div>' : '') +
      '<div class="actions">' +
      '<button type="submit" class="primary"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Sending…' : 'Send for approval') + '</button>' +
      (state.record && !revoked ? '<button type="button" class="ghost" data-action="cancel-edit">Cancel</button>' : '') +
      '<button type="button" class="link" data-action="sign-out">Not you? Sign out</button>' +
      '</div></form>' + helpLine();
    return html;
  }

  function summaryHtml(record) {
    if (!record) return '';
    var html = '<div class="summary">' +
      '<div><b>Parent:</b> ' + escapeHtml(record.parentName) + ' · ' + escapeHtml(record.parentEmail) + '</div>';
    (record.children || []).forEach(function (child, index) {
      html += '<div><b>Child ' + (index + 1) + ':</b> ' + escapeHtml(child && child.name) + ' · ' + escapeHtml(levelLabel(child && child.level)) + ' · ' + escapeHtml(subjectsLabel(child && child.subjects)) + '</div>';
    });
    return html + '</div>';
  }

  function pendingHtml() {
    return header() +
      '<h1>Thank you! Waiting for approval</h1>' +
      '<p>We have your details. Our staff will check them and switch on your account, usually within one working day. This page opens by itself once you are approved — you can leave it open, or come back later.</p>' +
      signedInAs() +
      '<p><span class="pill pending">Waiting for approval</span></p>' +
      summaryHtml(state.record) +
      '<div class="actions">' +
      '<button type="button" class="primary" data-action="recheck">Check again</button>' +
      '<button type="button" class="ghost" data-action="edit">Edit my details</button>' +
      '<button type="button" class="link" data-action="sign-out">Sign out</button>' +
      '</div>' + helpLine();
  }

  function revokedHtml() {
    var note = state.record && state.record.adminNote ? '<div class="summary"><b>Note from the centre:</b> ' + escapeHtml(state.record.adminNote) + '</div>' : '';
    return header() +
      '<h1>Your access is paused</h1>' +
      '<p>This account cannot open the Polymath apps at the moment. If your child is still enrolled with us, check your details and send them again, or WhatsApp us.</p>' +
      signedInAs() +
      '<p><span class="pill revoked">Access paused</span></p>' + note +
      '<div class="actions">' +
      '<button type="button" class="primary" data-action="edit">Update my details and ask again</button>' +
      '<button type="button" class="link" data-action="sign-out">Sign out</button>' +
      '</div>' + helpLine();
  }

  function subjectHtml() {
    var wanted = appSubjectLabel(APP_SUBJECT) || 'this subject';
    var have = approvedSubjects(state.record).map(appSubjectLabel);
    var haveText = have.length ? have.join(' and ') : 'no subjects yet';
    return header() +
      '<h1>' + escapeHtml(wanted) + ' is not part of your Polymath subjects</h1>' +
      '<p>Your account is approved for <b>' + escapeHtml(haveText) + '</b>, so this ' + escapeHtml(wanted) +
      ' app is closed for you. Open My Polymath to see the apps that are yours. If your child now takes ' + escapeHtml(wanted) +
      ' with us too, WhatsApp us and we will add it — this page opens by itself once it is added.</p>' +
      signedInAs() +
      '<p><span class="pill approved">Approved: ' + escapeHtml(haveText) + '</span></p>' +
      summaryHtml(state.record) +
      '<div class="actions">' +
      '<a class="button primary" href="' + DASHBOARD + '">Open My Polymath</a>' +
      '<button type="button" class="ghost" data-action="recheck">Check again</button>' +
      '<button type="button" class="link" data-action="sign-out">Sign out</button>' +
      '</div>' + helpLine();
  }

  function verifyHtml() {
    var email = state.user && state.user.email ? state.user.email : 'your email';
    var note = verifyNote ? '<div class="' + (verifyNote.good ? 'summary' : 'banner') + '" role="' + (verifyNote.good ? 'status' : 'alert') + '">' + escapeHtml(verifyNote.text) + '</div>' : '';
    return header() +
      '<h1>Confirm your email address</h1>' +
      '<p>Welcome to Polymath! We have sent a link to <span class="who">' + escapeHtml(email) + '</span>. Please open it to confirm this is your email address. Then you can tell us about your child.</p>' +
      '<ol class="steps"><li>Open the email from Polymath Learning Centre, admin@polymathlc.com.sg (look in Spam, Junk or Promotions too).</li><li>Tap the button in it.</li><li>Come back to this page. It carries on by itself.</li></ol>' +
      note +
      '<div class="actions">' +
      '<button type="button" class="primary" data-action="verified"' + (verifyBusy ? ' disabled' : '') + '>' + (verifyBusy ? 'Checking…' : 'I have opened the link') + '</button>' +
      '<button type="button" class="ghost" data-action="resend">Send the email again</button>' +
      '<button type="button" class="link" data-action="sign-out">Wrong email? Sign out</button>' +
      '</div>' +
      '<div class="summary"><b>No email after a few minutes?</b> Some inboxes (Yahoo, Hotmail) hold our emails back. You can carry on now: the centre checks every request before letting anyone in.' +
      '<div class="actions"><button type="button" class="ghost" data-action="skip-verify">Continue without confirming</button></div></div>' +
      helpLine();
  }

  function checkingHtml() {
    return header() + '<div class="center"><div class="spinner" aria-hidden="true"></div><h1>Checking your access…</h1>' + signedInAs() + '</div>';
  }

  function errorHtml() {
    return header() + '<h1>We could not check your access</h1><p>' + escapeHtml(state.error || 'Please try again.') + '</p>' + signedInAs() +
      '<div class="actions"><button type="button" class="primary" data-action="retry">Try again</button>' +
      '<button type="button" class="link" data-action="sign-out">Sign out</button></div>' + helpLine();
  }

  /* 🎁 "Start your free trial" (v1.4.0) */
  function trialHtml() {
    var info = trialInfo;
    var refused = info && info.error && info.error !== 'temporarily-unavailable';
    if (refused) {
      return header() +
        '<h1>This trial link cannot be used</h1>' +
        '<p>' + escapeHtml(trialErrorText(info.error)) + '</p>' + signedInAs() +
        '<div class="actions">' +
        '<a class="button primary" href="' + WHATSAPP_LINK + '" target="_blank" rel="noopener">WhatsApp the centre</a>' +
        '<button type="button" class="ghost" data-action="trial-skip">Continue without the trial</button>' +
        '<button type="button" class="link" data-action="sign-out">Not you? Sign out</button>' +
        '</div>' + helpLine();
    }
    var what = info && info.ok
      ? '<div class="gift"><div class="gift-icon" aria-hidden="true">🎁</div><div><b>' + escapeHtml(String(info.days || 10)) + '-day free trial</b>' +
        '<span>' + escapeHtml(info.levelLabel || '') + ' · ' + escapeHtml(info.subjectWords || '') + '</span></div></div>'
      : '<div class="gift"><div class="gift-icon" aria-hidden="true">🎁</div><div><b>Free trial</b><span>Checking your link…</span></div></div>';
    return header() +
      '<h1>Start your free trial</h1>' + what +
      '<p>Welcome to Polymath Learning Centre! Tell us who you are and your child\'s name, and every Polymath app opens for ' +
        escapeHtml(String((info && info.days) || 10)) + ' days. It ends by itself; nothing to cancel and nothing to pay.</p>' +
      signedInAs() +
      '<form novalidate data-form="trial">' +
      '<div class="row">' +
      '<label class="field">Your full name (parent)<input type="text" name="trialParent" autocomplete="name" maxlength="120" value="' + escapeHtml(trialDraft.parentName) + '"></label>' +
      '<label class="field">Your child\'s full name<input type="text" name="trialChild" autocomplete="off" maxlength="120" value="' + escapeHtml(trialDraft.childName) + '"></label>' +
      '</div>' +
      (trialError ? '<div class="banner" role="alert">' + escapeHtml(trialError) + '</div>' : '') +
      '<div class="actions">' +
      '<button type="submit" class="primary"' + (trialBusy || !(info && info.ok) ? ' disabled' : '') + '>' + (trialBusy ? 'Starting…' : 'Start my free trial') + '</button>' +
      '<button type="button" class="link" data-action="sign-out">Not you? Sign out</button>' +
      '</div></form>' + helpLine();
  }

  /* 🎁 "Your free trial has ended" (v1.4.0) */
  function trialEndedHtml() {
    var child = state.record && state.record.children && state.record.children[0];
    return header() +
      '<h1>Your free trial has ended</h1>' +
      '<p>Thank you for trying Polymath' + (child && child.name ? ' with ' + escapeHtml(child.name) : '') + '! The ' +
        escapeHtml(String((state.record && state.record.trialDays) || 10)) + '-day trial finished on ' + escapeHtml(trialEndText(state.record)) +
        ', so the Polymath apps are closed for this account now.</p>' +
      '<p>To keep learning with us, enrol your child: WhatsApp the centre, or send your details and our staff will switch your account back on once you are enrolled.</p>' +
      signedInAs() +
      '<p><span class="pill trial">Free trial ended</span></p>' +
      '<div class="actions">' +
      '<a class="button primary" href="' + WHATSAPP_LINK + '" target="_blank" rel="noopener">WhatsApp us to enrol</a>' +
      '<button type="button" class="ghost" data-action="trial-enrol">I have enrolled: send my details</button>' +
      '<button type="button" class="link" data-action="sign-out">Sign out</button>' +
      '</div>' + helpLine();
  }

  function render(errors) {
    if (typeof document === 'undefined') return;
    if (!BLOCKING[state.phase]) { detach(); return; }
    attach();
    if (!shadow) return;
    var body;
    if (state.phase === 'checking') body = checkingHtml();
    else if (state.phase === 'error') body = errorHtml();
    else if (state.phase === 'form' || editing) body = formHtml(errors);
    else if (state.phase === 'pending') body = pendingHtml();
    else if (state.phase === 'revoked') body = revokedHtml();
    else if (state.phase === 'subject') body = subjectHtml();
    else if (state.phase === 'verify') body = verifyHtml();
    else if (state.phase === 'trial') body = trialHtml();
    else if (state.phase === 'trialEnded') body = trialEndedHtml();
    else if (state.phase === 'plan') body = header() + '<div data-plan></div>' + signedInAs() + '<div class="actions"><button type="button" class="link" data-action="sign-out">Sign out</button></div>' + helpLine();
    else body = checkingHtml();
    var focusName = null, active = shadow.activeElement;
    if (active && active.name) focusName = active.name;
    shadow.innerHTML = '<style>' + STYLE + '</style><div class="veil" role="dialog" aria-modal="true" aria-labelledby="pa-title"><div class="card">' + body.replace('<h1>', '<h1 id="pa-title">') + '</div></div>';
    if (state.phase === 'plan') {
      var box = shadow.querySelector('[data-plan]');
      try {
        root.POLYMATH_ACCESS_PLAN.draw(box, {
          user: state.user, status: phaseOf(state.record), signOut: signOut,
          recheck: function () { setPhase('checking'); check(runToken, false); },
          askFree: function () { if (state.user) { wantsFree = state.user.uid; wantsPlan = ''; setPhase('checking'); check(runToken, false); } }
        });
      } catch (error) { wantsFree = state.user ? state.user.uid : ''; root.setTimeout(function () { setPhase('checking'); check(runToken, false); }, 0); }
    }
    if (focusName && !errors) {
      var again = shadow.querySelector('[name="' + focusName + '"]');
      if (again && again.focus) { try { again.focus({ preventScroll: true }); } catch (error) { again.focus(); } }
    }
  }

  function focusFirstError() {
    if (!shadow) return;
    var first = shadow.querySelector('.error');
    if (!first) return;
    var field = first.parentNode && first.parentNode.querySelector('input,select');
    if (field && field.focus) field.focus();
    if (first.scrollIntoView) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function readForm() {
    if (!shadow || !(state.phase === 'form' || editing)) return;
    var form = shadow.querySelector('form');
    if (!form) return;
    var d = draft || draftFrom(state.record, state.user);
    var value = function (name) { var el = form.querySelector('[name="' + name + '"]'); return el ? el.value : ''; };
    var enrolled = form.querySelector('[name="enrolled"]');
    d.enrolled = !!(enrolled && enrolled.checked);
    d.parentName = value('parentName');
    d.parentEmail = value('parentEmail');
    d.childCount = parseInt(value('childCount'), 10) || 1;
    var children = d.children || [];
    for (var i = 0; i < d.childCount; i++) {
      var picked = form.querySelector('[name="child' + i + 'subjects"]:checked');
      var nameEl = form.querySelector('[name="child' + i + 'name"]');
      children[i] = {
        name: nameEl ? nameEl.value : (children[i] && children[i].name) || '',
        level: form.querySelector('[name="child' + i + 'level"]') ? value('child' + i + 'level') : (children[i] && children[i].level) || '',
        subjects: picked ? picked.value : (children[i] && children[i].subjects) || ''
      };
    }
    d.children = children;
    draft = d;
  }

  function onChange(event) {
    var target = event.target;
    if (target && target.name === 'childCount') { readForm(); render(); }
  }

  function onClick(event) {
    var target = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!target) return;
    var action = target.getAttribute('data-action');
    if (action === 'sign-out') { signOut(); }
    else if (action === 'see-plan') { wantsFree = ''; wantsPlan = state.user ? state.user.uid : ''; editing = false; stopRecheck(); stopVerify(); setPhase('checking'); check(runToken, false); }
    else if (action === 'trial-skip') {
      forgetTrial();
      trialNotice = '';
      setPhase('checking'); check(runToken, false);
    }
    else if (action === 'trial-enrol' && state.user) {
      var me = runToken, who = state.user;
      // Make sure the server has ended it (the rules let a student write only to an ended record).
      endOwnTrial(who).then(function () {
        if (me !== runToken) return;
        if (state.record && state.record.status === 'approved') state.record.status = 'revoked';
        editing = true;
        draft = draftFrom(state.record, state.user);
        draft.enrolled = false;
        render();
      });
    }
    else if (action === 'recheck' || action === 'retry') { setPhase('checking'); check(runToken, false); }
    else if (action === 'edit') { editing = true; stopRecheck(); draft = draftFrom(state.record, state.user); draft.enrolled = false; render(); }
    else if (action === 'cancel-edit') { editing = false; render(); if (state.phase === 'pending') scheduleRecheck(); }
    else if (action === 'verified') { checkVerified(runToken, false); }
    else if (action === 'skip-verify' && state.user) {
      rememberVerifySkip(state.user.uid);
      stopVerify();
      if (!draft) draft = draftFrom(null, state.user);
      setPhase('form');
    }
    else if (action === 'resend') {
      var mine = runToken;
      sendVerify(true).then(function () {
        if (mine !== runToken) return;
        verifyNote = { good: true, text: 'Sent again. It can take a minute or two to arrive. Look in Spam or Promotions too.' };
        render();
      }, function (error) {
        if (mine !== runToken) return;
        verifyNote = { good: false, text: verifyErrorText(error) };
        render();
      });
    }
  }

  /* ================================================================== */
  /*  Start                                                               */
  /* ================================================================== */
  function start() {
    var script = typeof document !== 'undefined' ? document.currentScript : null;
    APP = cleanText((script && script.getAttribute('data-app')) ||
      (root.location ? root.location.hostname + '/' + (root.location.pathname.split('/')[1] || '') : 'unknown'), 40) || 'unknown';
    APP_SUBJECT = cleanAppSubject(script && script.getAttribute('data-subject'));
    var waiting = function () { return (state.phase === 'pending' || state.phase === 'subject') && !editing; };
    if (typeof document !== 'undefined' && root.addEventListener) {
      root.addEventListener('focus', function () {
        if (waiting()) check(runToken, true);
        if (state.phase === 'verify') checkVerified(runToken, true);
      });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return;
        if (waiting()) check(runToken, true);
        if (state.phase === 'verify') checkVerified(runToken, true);
      });
    }
    loadEmailSignIn(script);
    captureTrial();
    findAuth(function (found) {
      adapter = found;
      try { found.listen(onUser); } catch (error) { /* nothing to listen to: the app has no sign-in here */ }
    });
  }

  /** Brings in "✉️ Sign in with email" (email-sign-in.js, next to this file). */
  function loadEmailSignIn(script) {
    if (typeof document === 'undefined' || root.PolymathEmailSignIn) return;
    if (script && /^(off|false|no)$/i.test(script.getAttribute('data-email') || '')) return;
    var src = EMAIL_SIGN_IN_FALLBACK;
    try { if (script && script.src) src = new URL(EMAIL_SIGN_IN, script.src).href; } catch (error) { /* keep the fallback */ }
    if (document.querySelector('script[src*="email-sign-in.js"]')) return;
    var tag = document.createElement('script');
    tag.src = src;
    tag.async = true;
    tag.setAttribute('data-from', 'access-gate');
    (document.head || document.documentElement).appendChild(tag);
  }

  root.PolymathAccess = {
    version: VERSION,
    core: core,
    get state() { return publicState(); },
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      try { fn(publicState()); } catch (error) { /* its own bug */ }
      return function () { listeners = listeners.filter(function (other) { return other !== fn; }); };
    },
    recheck: function () { if (state.user) { setPhase('checking'); check(runToken, false); } },
    // 🎁 v1.4.0: the trial link waiting on this device (for My Polymath's sign-in card).
    trial: {
      pending: function () { return trialPending; },
      info: loadTrialInfo,
      notice: function () { return trialNotice; },
      forget: function () { forgetTrial(); trialNotice = ''; }
    },
    forget: function (uid) { rememberStatus(uid, null); },
    signOut: signOut
  };

  if (typeof document !== 'undefined' && typeof root.fetch === 'function') start();
})();
