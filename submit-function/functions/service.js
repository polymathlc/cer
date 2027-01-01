// 📤 Submit for marking — what each request does. `store` is store.js (Firestore) in the
// function and an in-memory stand-in in tools/submit-work-tests.mjs.
import {
  LIMITS, SELF_TEST_COURSE, SELF_TEST_RECORD, SubmitError, REFUSALS, parseRequest, isAdmin, isGuest, isSelfTest, senderFrom, pickChild,
  viewForSender, viewForAdmin, mayOpen, pageLine,
} from './core.js';
import { buildPdf } from './pdf.js';
import Marks from './marks.cjs';
import { MARKING, queued, isStale } from './marker.js';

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
    const at = now(), sent = { state: 'sent', pages: d.expected, sentAt: at, marked: false };
    // Chung GPT marks it first. Writing 'queued' is what starts it (index.js onlineSubmissionMark).
    // A flood from one account still arrives; only the marking waits for the teacher to ask.
    const lately = (await store.byUid(token.uid)).filter((x) => x.data.ai && x.data.ai.run && x.data.sentAt > at - 24 * HOUR).reduce((n, x) => n + (x.data.pages || 0), 0);
    sent.ai = lately + d.expected > MARKING.accountPages ? { state: 'failed', code: 'account-limit', run: 0, turn: 0, at } : queued(null, at);
    await store.update(r.id, sent);
    return { submission: viewForSender(r.id, { ...d, ...sent }) };
  }

  async function pdf(token, r) {
    const d = await store.get(r.id);
    if (!mayOpen(token, d)) throw MISSING();                        // the same answer as an id that does not exist
    const pages = await store.pages(r.id);
    if (pages.length !== d.pages) throw new SubmitError(500, 'pages-lost', 'This file could not be put together. Please try again.');
    pages.forEach((p, i) => { p.line = pageLine(d, i + 1, pages.length); });
    // The marks are on it for the centre as soon as there are any; for the family only once it is given back.
    if (isAdmin(token) || d.released === true) {
      const marking = await store.marking(r.id);
      for (const m of marking) {
        const p = pages[m.n - 1];
        if (!p) continue;
        const { W, H } = Marks.sizeOf(p.w, p.h), marks = Marks.cleanMarks(m.marks, W, H);
        p.marks = Marks.placed(marks) ? marks : Marks.place(marks, W, H, null);
      }
      if (marking.length) pages[0].line.score = Marks.scoreWords(Marks.score(marking.map((m) => m.marks)));
    }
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
    // A marking that died (the machine was taken away) starts again when the list is next read.
    const at = now();
    for (const x of waiting.concat(recent)) if (isStale(x.data.ai, at)) { x.data.ai = { ...x.data.ai, state: 'queued', at }; await store.requeue(x.id, x.data.ai.run); }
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

  /* ---- The teacher's marking screen ---- */
  async function sentWork(token, id) {
    needAdmin(token);
    const d = await store.get(id);
    if (!d || d.state !== 'sent') throw MISSING();
    return d;
  }
  async function marking(token, r) {
    const d = await sentWork(token, r.id);
    if (isStale(d.ai, now())) { await store.requeue(r.id, d.ai.run); d.ai = { ...d.ai, state: 'queued' }; }
    const busy = !!d.ai && (d.ai.state === 'queued' || d.ai.state === 'marking');
    const [sizes, kept] = await Promise.all([store.pageSizes(r.id), store.marking(r.id)]);
    const of = new Map(kept.filter((p) => !busy || p.run === d.ai.run).map((p) => [p.n, p]));
    return { submission: viewForAdmin(r.id, d), rev: d.rev || 0, pages: sizes.map(({ n, w, h }) => {
      const p = of.get(n), { W, H } = Marks.sizeOf(w, h);
      return { n, w, h, done: !!p, note: (p && p.note) || '', marks: p ? Marks.cleanMarks(p.marks, W, H) : [] };
    }) };
  }
  async function picture(token, r) {
    await sentWork(token, r.id);
    const p = await store.page(r.id, r.n);
    if (!p) throw MISSING();
    return { jpeg: p.jpeg };
  }
  async function save(token, r) {
    const d = await sentWork(token, r.id);
    if (d.ai && (d.ai.state === 'queued' || d.ai.state === 'marking')) throw new SubmitError(409, 'still-marking', 'Chung GPT is still marking this. Please wait a moment.');
    const [sizes, kept] = await Promise.all([store.pageSizes(r.id), store.marking(r.id)]);
    const size = new Map(sizes.map((p) => [p.n, p])), before = new Map(kept.map((p) => [p.n, p]));
    const run = (d.ai && d.ai.run) || 0;
    const pages = r.pages.map((p) => {
      const s = size.get(p.n);
      if (!s) throw new SubmitError(400, 'bad-request', 'That change could not be read.');
      const { W, H } = Marks.sizeOf(s.w, s.h), was = before.get(p.n);
      return { run, n: p.n, marks: Marks.cleanMarks(p.marks, W, H), note: (was && was.note) || '', placed: true };
    });
    // Until his first real change, what is there is still Chung GPT's own.
    const firsts = d.edited ? [] : pages.map((p) => before.get(p.n)).filter((p) => p && p.run && p.marks.length && p.marks.every((m) => m.by === 'ai'));
    for (const p of pages) before.set(p.n, p);
    const score = Marks.score([...before.values()].map((p) => p.marks));
    const change = { score, ...(r.quiet ? {} : { edited: true, editedAt: now() }) };
    if (!await store.saveMarking(r.id, r.rev, pages, change, firsts)) throw new SubmitError(409, 'changed', 'This worksheet was changed on another screen.');
    return { rev: r.rev + 1, submission: viewForAdmin(r.id, { ...d, ...change }) };
  }
  async function remark(token, r) {
    const d = await sentWork(token, r.id), at = now();
    if (d.released) throw new SubmitError(409, 'returned', 'Take it back from the student first, then mark it again.');
    if (d.ai && (d.ai.state === 'queued' || d.ai.state === 'marking') && !isStale(d.ai, at)) return { submission: viewForAdmin(r.id, d) };
    if (d.edited) { const his = await store.marking(r.id); if (his.length) await store.keepFinal(r.id, his); }
    const ai = queued(d.ai, at);
    await store.update(r.id, { ai });
    return { submission: viewForAdmin(r.id, { ...d, ai }) };
  }
  async function release(token, r) {
    const d = await sentWork(token, r.id), at = now();
    if (r.released) {
      if (d.ai && (d.ai.state === 'queued' || d.ai.state === 'marking')) throw new SubmitError(409, 'still-marking', 'Chung GPT is still marking this. Please wait a moment.');
      if (!(await store.marking(r.id)).some((p) => p.marks.length)) throw new SubmitError(409, 'nothing-marked', 'There are no marks on this worksheet yet.');
    }
    const change = r.released ? { released: true, releasedAt: d.released ? d.releasedAt : at, marked: true, markedAt: d.marked ? d.markedAt : at, markedBy: String(token.email || '') }
      : { released: false, releasedAt: 0, marked: false, markedAt: 0, markedBy: '' };
    await store.update(r.id, change);
    return { submission: viewForAdmin(r.id, { ...d, ...change }) };
  }

  async function clean(token) {
    if (!isSelfTest(token)) throw new SubmitError(400, 'bad-action', 'That request could not be read.');
    const all = await store.byUid(token.uid);
    for (const x of all) await store.remove(x.id);
    await store.removeSelfTestKey();
    return { removed: all.length };
  }

  const actions = { start, page, finish, mine, pdf, list, mark, marking, picture, save, remark, release, clean };
  return async function run(token, body) {
    if (isGuest(token)) throw new SubmitError(401, 'signed-out', REFUSALS['signed-out']);
    const request = parseRequest(body);
    return actions[request.action](token, request);
  };
}
