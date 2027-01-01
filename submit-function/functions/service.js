// 📤 Submit for marking — what each request does. `store` is store.js (Firestore) in the
// function and an in-memory stand-in in tools/submit-work-tests.mjs.
import {
  LIMITS, SELF_TEST_COURSE, SELF_TEST_RECORD, SubmitError, REFUSALS, parseRequest, isAdmin, isGuest, isSelfTest, senderFrom, pickChild,
  viewForSender, viewForAdmin, mayOpen, pageLine,
} from './core.js';
import { buildPdf } from './pdf.js';

const HOUR = 3600 * 1000;
const MISSING = () => new SubmitError(404, 'not-found', 'That submission could not be found.');
const needAdmin = (token) => { if (!isAdmin(token)) throw new SubmitError(403, 'admins-only', 'Only the centre can do that.'); };

export function createService({ store, now = Date.now }) {
  async function ownDraft(token, id) {
    const d = await store.get(id);
    if (!d || d.uid !== token.uid) throw MISSING();
    return d;
  }

  async function start(token, r) {
    const at = now();
    const existing = await store.get(r.id);
    if (existing) {
      // The same send, tried again after a dropped line: carry on where it stopped.
      if (existing.uid !== token.uid) throw MISSING();
      return { id: r.id, state: existing.state, have: await store.pageNumbers(r.id) };
    }
    const selfTest = isSelfTest(token);
    const course = selfTest ? (r.courseId === SELF_TEST_COURSE.id ? SELF_TEST_COURSE : null) : await store.course(r.courseId);
    if (!course || course.archived) throw new SubmitError(404, 'no-class', 'This class is no longer open. Please reload the page.');
    const seq = (Array.isArray(course.worksheetIds) ? course.worksheetIds : []).indexOf(r.worksheetId);
    if (seq < 0) throw new SubmitError(404, 'no-worksheet', 'This worksheet is no longer in your class. Please reload the page.');
    const who = selfTest ? { record: SELF_TEST_RECORD, member: null } : await store.sender(token);
    const sender = senderFrom(token, who.record, who.member, at);
    if (!sender.allowed) throw new SubmitError(403, sender.reason, REFUSALS[sender.reason] || REFUSALS['not-enrolled']);
    const child = pickChild(sender, r.child, course, token.name);
    const mine = await store.byUid(token.uid);
    if (mine.filter((x) => (x.data.createdAt || 0) > at - 24 * HOUR).length >= LIMITS.perDay) {
      throw new SubmitError(429, 'daily-limit', 'You have sent a lot of worksheets today. Please send the rest tomorrow.');
    }
    // Sends that were given up half-way do not pile up.
    for (const x of mine) if (x.data.state !== 'sent' && (x.data.createdAt || 0) < at - LIMITS.draftHours * HOUR) await store.remove(x.id);
    await store.create(r.id, {
      uid: token.uid, email: String(token.email || ''), role: sender.role, childKey: child.key, childName: child.name,
      level: String(course.level || ''), subject: String(course.subject || ''), courseId: r.courseId, courseTitle: String(course.title || ''),
      worksheetId: r.worksheetId, worksheetSeq: seq, worksheetName: (selfTest ? '' : await store.worksheetName(r.worksheetId)) || 'Worksheet ' + (seq + 1),
      state: 'uploading', pages: 0, expected: r.pages, createdAt: at, sentAt: 0, marked: false, markedAt: 0, markedBy: '',
      ...(selfTest ? { selfTest: true } : {}),
    });
    return { id: r.id, state: 'uploading', have: [] };
  }

  async function page(token, r) {
    const d = await ownDraft(token, r.id);
    if (d.state === 'sent') return { n: r.n };                     // already in: nothing changes after Send
    if (r.n > d.expected) throw new SubmitError(400, 'extra-page', 'That page does not belong to this submission. Please send it again.');
    await store.putPage(r.id, r.n, { jpeg: r.jpeg, w: r.w, h: r.h, channels: r.channels });
    return { n: r.n };
  }

  async function finish(token, r) {
    const d = await ownDraft(token, r.id);
    if (d.state === 'sent') return { submission: viewForSender(r.id, d) };
    const have = new Set(await store.pageNumbers(r.id));
    const missing = [];
    for (let n = 1; n <= d.expected; n++) if (!have.has(n)) missing.push(n);
    if (r.pages !== d.expected || missing.length) {
      const e = new SubmitError(409, 'pages-missing', 'Some pages have not arrived yet. Tap Send again.');
      e.missing = missing;
      throw e;
    }
    const sent = { state: 'sent', pages: d.expected, sentAt: now(), marked: false };
    await store.update(r.id, sent);
    return { submission: viewForSender(r.id, { ...d, ...sent }) };
  }

  async function pdf(token, r) {
    const d = await store.get(r.id);
    if (!mayOpen(token, d)) throw MISSING();                        // the same answer as an id that does not exist
    const pages = await store.pages(r.id);
    if (pages.length !== d.pages) throw new SubmitError(500, 'pages-lost', 'This file could not be put together. Please try again.');
    pages.forEach((p, i) => { p.line = pageLine(d, i + 1, pages.length); });
    return { pdf: buildPdf(pages, { title: [d.childName, d.worksheetName].filter(Boolean).join(' - ') }) };
  }

  async function mine(token) {
    const list = (await store.byUid(token.uid)).filter((x) => x.data.state === 'sent');
    list.sort((a, b) => b.data.sentAt - a.data.sentAt);
    return { items: list.slice(0, LIMITS.list).map((x) => viewForSender(x.id, x.data)) };
  }

  // Everything still to mark (however old), and the newest of everything.
  async function list(token, r) {
    needAdmin(token);
    const recent = await store.recent(r.before, LIMITS.list);
    const waiting = r.before ? [] : await store.unmarked();
    const seen = new Map();
    for (const x of waiting.concat(recent)) if (x.data.state === 'sent' && !x.data.selfTest) seen.set(x.id, viewForAdmin(x.id, x.data));
    return { items: [...seen.values()].sort((a, b) => b.sentAt - a.sentAt), more: recent.length >= LIMITS.list ? recent[recent.length - 1].data.sentAt : 0 };
  }

  async function mark(token, r) {
    needAdmin(token);
    const d = await store.get(r.id);
    if (!d || d.state !== 'sent') throw MISSING();
    const change = { marked: r.marked, markedAt: r.marked ? now() : 0, markedBy: r.marked ? String(token.email || '') : '' };
    await store.update(r.id, change);
    return { submission: viewForAdmin(r.id, { ...d, ...change }) };
  }

  async function clean(token) {
    if (!isSelfTest(token)) throw new SubmitError(400, 'bad-action', 'That request could not be read.');
    const all = await store.byUid(token.uid);
    for (const x of all) await store.remove(x.id);
    return { removed: all.length };
  }

  const actions = { start, page, finish, mine, pdf, list, mark, clean };
  return async function run(token, body) {
    if (isGuest(token)) throw new SubmitError(401, 'signed-out', REFUSALS['signed-out']);
    const request = parseRequest(body);
    return actions[request.action](token, request);
  };
}
