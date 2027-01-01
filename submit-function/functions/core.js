// 📤 Submit for marking — the pure rules of the onlineSubmissions function (v1.4.0).
//
// No Firebase and no network here, so tools/submit-work-tests.mjs tests it directly:
//   • who may send work, for which child and which class
//   • who may open it (the account that sent it, and the centre's admins)
//   • what a request may hold
//   • what a browser is told about a submission
//
// The level / subject / family rules are the ones Polymath Online shows classes by
// (online/portal-core.js accessPairs, memberForChild, studentAccessStatus and
// student/family-child.js familyChildren). They are written out again because the
// function is deployed on its own; the tests run both side by side.

export const VERSION = '1.4.0';

// Keep equal to ONLINE_ADMINS in online/portal.js (a test compares them).
export const ADMINS = Object.freeze(['chungzhikai@gmail.com', 'elsielcr@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg']);

// The deploy workflow's live check signs in with a custom token only the service
// account can mint (claim submissionSelfTest: true). It sends to a class that does not
// exist, is never listed for the teacher, and clears what it sent.
export const SELF_TEST_UID = 'online-submissions-selftest';
export const SELF_TEST_COURSE = Object.freeze({ id: 'selftest-class', level: 'P5', subject: 'science', title: 'Self test', worksheetIds: ['selftest-worksheet'] });
export const SELF_TEST_RECORD = Object.freeze({ status: 'approved', children: [{ name: 'Test One', level: 'P5', subjects: 'science' }, { name: 'Test Two', level: 'P4', subjects: 'math' }] });

export const ORIGINS = Object.freeze(['https://polymathlc.com.sg', 'https://www.polymathlc.com.sg', 'https://polymathlc.github.io']);
export const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export function originAllowed(origin) {
  const o = String(origin || '');
  return ORIGINS.includes(o) || DEV_ORIGIN.test(o);
}

// A page is one JPEG. 40 pages of 600 KB stay under the 32 MB a function may answer with.
export const LIMITS = Object.freeze({
  pages: 40,
  pageBytes: 600 * 1024,
  bodyBytes: 1024 * 1024,
  perDay: 40,                              // submissions an account may start in 24 hours
  draftHours: 48,                          // an unfinished submission is cleared after this
  list: 200,
});

export class SubmitError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const LEVELS = ['P3', 'P4', 'P5', 'P6'];
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SUBMISSION_ID = /^[A-Za-z0-9]{20,40}$/;
const clip = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);

/* ---------------- who ---------------- */
export function bearerToken(header) {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(String(header || '').trim());
  return m ? m[1] : '';
}
export function isAdmin(token) {
  return !!token && token.email_verified === true && ADMINS.includes(String(token.email || '').trim().toLowerCase());
}
export function isSelfTest(token) { return !!token && token.uid === SELF_TEST_UID && token.submissionSelfTest === true; }
export function isGuest(token) { return !token || !token.uid || !!(token.firebase && token.firebase.sign_in_provider === 'anonymous'); }

function millis(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return Date.parse(v);
}
export function accessStatus(record, now = Date.now()) {
  if (!record) return 'none';
  const s = String(record.status || '').toLowerCase();
  if (s === 'approved' && record.trial === true) {
    const end = millis(record.trialEndsAt);
    if (record.trialEnded === true || (Number.isFinite(end) && end <= now)) return 'revoked';
  }
  return s === 'approved' || s === 'revoked' ? s : 'pending';
}
export function cleanSubjects(level, subjects) {
  const allowed = level === 'P3' ? ['science'] : ['math', 'science'];
  const out = new Set();
  for (const s of Array.isArray(subjects) ? subjects : [subjects]) {
    if (s === 'both') allowed.forEach((a) => out.add(a));
    else if (allowed.includes(s)) out.add(s);
  }
  return [...out].sort();
}
function pairOf(level, subjects) {
  if (!LEVELS.includes(level)) return null;
  const clean = cleanSubjects(level, subjects);
  return clean.length ? { level, subjects: clean } : null;
}
export function childKey(name) {
  const s = clip(name, 400).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
/** The approved record's named children, keyed the way the "Viewing" switcher keys them. */
export function childrenOf(record) {
  const seen = {}, out = [];
  for (const child of Array.isArray(record && record.children) ? record.children : []) {
    if (!child) continue;
    const key = childKey(child.name);
    if (!key) continue;
    let k = key, n = 1;
    while (seen[k]) { n += 1; k = key + '-' + n; }
    seen[k] = true;
    let subjects = clip(child.subjects, 20).toLowerCase();
    if (subjects === 'maths' || subjects === 'mathematics') subjects = 'math';
    out.push({ key: k, name: clip(child.name, 80), level: clip(child.level, 8).toUpperCase().replace(/\s+/g, ''), subjects });
  }
  return out;
}

/**
 * Who is sending: { allowed, reason, role, children:[{ key, name, pairs }], pairs }.
 * `record` is studentAccess/{uid}, `member` is onlineMembers/{uid} (an invitation from
 * before the approvals), used only when there is no approval record at all.
 */
export function senderFrom(token, record, member, now = Date.now()) {
  const no = (reason) => ({ allowed: false, reason, role: '', children: [], pairs: [] });
  if (isGuest(token)) return no('signed-out');
  const status = accessStatus(record, now);
  if (status === 'pending' || status === 'revoked') return no(status);
  if (status === 'approved') {
    const raw = Array.isArray(record.children) ? record.children.filter(Boolean) : [];
    const pairs = raw.map((c) => pairOf(c.level, c.subjects)).filter(Boolean);
    const children = childrenOf(record).map((c) => ({ key: c.key, name: c.name, pairs: [pairOf(c.level, c.subjects)].filter(Boolean) }));
    return { allowed: true, reason: 'approved', role: member && member.role === 'parent' ? 'parent' : 'student', children, pairs };
  }
  if (!member || member.revoked) return no(member ? 'revoked' : 'not-enrolled');
  const pair = pairOf(member.level, member.subjects);
  const name = clip(member.name || token.name, 80);
  return { allowed: true, reason: 'member', role: member.role === 'parent' ? 'parent' : 'student',
    children: name ? [{ key: childKey(name), name, pairs: pair ? [pair] : [] }] : [], pairs: pair ? [pair] : [] };
}
export const REFUSALS = Object.freeze({
  'signed-out': 'Please sign in with your Polymath account first.',
  pending: 'Your account is waiting for approval from Polymath. You can send worksheets as soon as you are approved.',
  revoked: 'Your Polymath access is paused. Please contact the centre.',
  'not-enrolled': 'Only approved Polymath students can send worksheets. Please contact the centre.',
});
const sees = (pairs, course) => pairs.some((p) => p.level === course.level && p.subjects.includes(course.subject));

/**
 * Which child this work belongs to. With two or more children the page must say which
 * one, and that child must really be in this class: work is never filed under a sibling.
 */
export function pickChild(sender, wanted, course, fallbackName = '') {
  const key = clip(wanted, 60).toLowerCase();
  let child = null;
  if (sender.children.length >= 2) {
    child = sender.children.find((c) => c.key === key);
    if (!child) throw new SubmitError(400, 'which-child', 'Please choose whose worksheet this is, then send it again.');
    if (!sees(child.pairs, course)) throw new SubmitError(403, 'not-your-class', 'This worksheet belongs to another class.');
  } else {
    if (!sees(sender.pairs, course)) throw new SubmitError(403, 'not-your-class', 'This worksheet belongs to another class.');
    // One named child, and a brother or sister the record lists without a name: only put
    // the name on work of that child's own class.
    child = sender.children.find((c) => sees(c.pairs, course)) || null;
  }
  return { key: child ? child.key : '', name: child ? child.name : clip(fallbackName, 80) || 'Student' };
}

/* ---------------- requests ---------------- */
export function parseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SubmitError(400, 'bad-request', 'That request could not be read.');
  const action = String(body.action || '');
  const needId = () => {
    if (!SUBMISSION_ID.test(String(body.id || ''))) throw new SubmitError(400, 'bad-id', 'That submission could not be found.');
    return String(body.id);
  };
  const count = (value) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new SubmitError(400, 'no-pages', 'Add at least one page first.');
    if (n > LIMITS.pages) throw new SubmitError(400, 'too-many-pages', 'One submission can hold up to ' + LIMITS.pages + ' pages. Send the rest as a second one.');
    return n;
  };
  switch (action) {
    case 'start':
      if (!ID.test(String(body.courseId || '')) || !ID.test(String(body.worksheetId || ''))) throw new SubmitError(400, 'bad-worksheet', 'Please choose the worksheet again.');
      return { action, id: needId(), courseId: String(body.courseId), worksheetId: String(body.worksheetId), child: clip(body.child, 60), pages: count(body.pages) };
    case 'page': {
      const id = needId(), n = count(body.n);
      if (typeof body.jpeg !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.jpeg)) throw new SubmitError(400, 'bad-page', 'Page ' + n + ' could not be read. Please take it again.');
      const jpeg = Buffer.from(body.jpeg, 'base64');
      if (jpeg.length > LIMITS.pageBytes) throw new SubmitError(413, 'page-too-big', 'Page ' + n + ' is too large. Please take it again.');
      const size = jpegSize(jpeg);
      if (!size) throw new SubmitError(400, 'bad-page', 'Page ' + n + ' could not be read. Please take it again.');
      return { action, id, n, jpeg, ...size };
    }
    case 'finish': return { action, id: needId(), pages: count(body.pages) };
    case 'mine': return { action };
    case 'pdf': return { action, id: needId() };
    case 'list': return { action, before: Number(body.before) > 0 ? Number(body.before) : 0 };
    case 'clean': return { action };                                // the deploy check tidies up after itself
    case 'mark': return { action, id: needId(), marked: body.marked === true };
    // The teacher's marking screen.
    case 'marking': return { action, id: needId() };
    case 'picture': return { action, id: needId(), n: count(body.n) };
    case 'save': {
      const id = needId(), rev = Number(body.rev);
      if (!Number.isInteger(rev) || rev < 0 || !Array.isArray(body.pages) || !body.pages.length || body.pages.length > LIMITS.pages) throw new SubmitError(400, 'bad-request', 'That change could not be read.');
      const pages = body.pages.map((p) => ({ n: count(p && p.n), marks: Array.isArray(p.marks) ? p.marks : [] }));
      if (new Set(pages.map((p) => p.n)).size !== pages.length) throw new SubmitError(400, 'bad-request', 'That change could not be read.');
      return { action, id, rev, pages, quiet: body.quiet === true };
    }
    case 'remark': return { action, id: needId() };
    case 'release': return { action, id: needId(), released: body.released === true };
    default: throw new SubmitError(400, 'bad-action', 'That request could not be read.');
  }
}

/** Width, height and colour channels from a JPEG's own header, or null when it is not one a PDF can hold. */
export function jpegSize(buf) {
  if (!buf || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = buf.readUInt16BE(i + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const bits = buf[i + 4], h = buf.readUInt16BE(i + 5), w = buf.readUInt16BE(i + 7), channels = buf[i + 9];
      if (bits !== 8 || (channels !== 1 && channels !== 3) || w < 50 || h < 50 || w > 6000 || h > 6000) return null;
      return { w, h, channels };
    }
    i += 2 + length;
  }
  return null;
}

/* ---------------- what a browser is told ---------------- */
const baseView = (id, d) => ({ id, childKey: d.childKey || '', childName: d.childName || '', courseId: d.courseId, worksheetId: d.worksheetId,
  worksheetName: d.worksheetName || 'Worksheet', pages: d.pages || 0, sentAt: d.sentAt || 0 });
const scoreView = (s) => (s ? { got: s.got || 0, of: s.of || 0, blank: s.blank || 0 } : null);
// The sender's own list: what was sent and when. Never the account ids, who marked it, or that
// any marking exists, until the teacher gives it back: then the marks too.
export function viewForSender(id, d) {
  return d.released === true ? { ...baseView(id, d), returned: true, returnedAt: d.releasedAt || 0, score: scoreView(d.score) } : baseView(id, d);
}
export function viewForAdmin(id, d) {
  const ai = d.ai || {};
  return { ...baseView(id, d), ai: { state: ai.state || 'none', code: ai.code || '', keyFrom: ai.keyFrom || '', keyDay: ai.keyDay || '', missed: ai.missed || [], backup: ai.backup === true },
    score: scoreView(d.score), check: (d.score && d.score.check) || 0, edited: d.edited === true, returned: d.released === true, returnedAt: d.releasedAt || 0, email: d.email || '', level: d.level || '', subject: d.subject || '', courseTitle: d.courseTitle || '',
    worksheetSeq: Number.isInteger(d.worksheetSeq) ? d.worksheetSeq : -1, marked: d.marked === true, markedAt: d.markedAt || 0 };
}
export function mayOpen(token, d) { return !!d && d.state === 'sent' && (isAdmin(token) || (!isGuest(token) && d.uid === token.uid)); }

/* ---------------- the centre's answer key ---------------- */
// A link is used only when it is Firebase Storage's own, for a key file Ans Key filed (online/portal-core.js answerKeyUrlOk).
export function keyUrlOk(url) {
  const m = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[A-Za-z0-9._-]+\/o\/([^?#]+)\?([A-Za-z0-9=&._-]+)$/.exec(String(url || ''));
  if (!m) return false;
  let name = '';
  try { name = decodeURIComponent(m[1]); } catch (_) { return false; }
  return /^pdf-annotator\/lesson-key-[A-Za-z0-9_-]{1,80}-\d{4}-\d{2}-\d{2}\.pdf$/.test(name) && /(^|&)alt=media(&|$)/.test(m[2]) && /(^|&)token=[0-9a-f-]{36}(&|$)/i.test(m[2]);
}
/** The newest answer key filed on a worksheet: { day, url, pages, at }, or null. */
export function newestKey(doc) {
  const map = doc && doc.answerKeys;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const day = Object.keys(map).filter((k) => /^20\d\d-\d\d-\d\d$/.test(k) && map[k] && keyUrlOk(map[k].url)).sort().pop();
  return day ? { day, url: String(map[day].url), pages: Math.max(0, Math.floor(Number(map[day].pages) || 0)), at: millis(map[day].at) || 0 } : null;
}
const nameKey = (name) => String(name || '').toLowerCase().replace(/\.pdf$/, '').replace(/\bworksheets?\b/g, 'ws').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
/** The same worksheet in the class this one takes its answer keys from, or '' (portal-core.js shareMatch, without its tie-breaks). */
export function sameSheet(ws, mine, ids, docs) {
  if (ids.includes(ws)) return ws;
  const root = (id) => { const seen = []; let at = id; while (at && !seen.includes(at)) { seen.push(at); const d = at === ws ? mine : docs[at]; if (!d || !d.onlineCopiedFrom) return at; at = d.onlineCopiedFrom; } return seen.sort()[0]; };
  const family = ids.find((id) => root(id) === root(ws));
  if (family) return family;
  const key = nameKey(mine && mine.name);
  return (key && ids.find((id) => docs[id] && nameKey(docs[id].name) === key)) || '';
}

const SUBJECT_WORDS = { math: 'Maths', science: 'Science' };
/** The small line printed at the top of every page of the PDF. */
export function pageLine(d, n, total) {
  const day = new Date((d.sentAt || 0) + 8 * 3600 * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = d.sentAt ? day.getUTCDate() + ' ' + months[day.getUTCMonth()] + ' ' + day.getUTCFullYear() : '';
  return { left: [d.childName, (d.level + ' ' + (SUBJECT_WORDS[d.subject] || '')).trim(), d.worksheetName].filter(Boolean).join('  |  '),
    right: [date, 'Page ' + n + ' of ' + total].filter(Boolean).join('  |  ') };
}
