// 📤 Submit for marking: the page's rules (online/submit-core.js) and the server's
// (submit-function/functions), run together on an in-memory store with made-up families.
// node --test tools/submit-work-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const SC = require('../online/submit-core.js');
const Family = require('../student/family-child.js');
const Online = (() => { const w = {}; const ctx = vm.createContext({ window: w, console, Date }); vm.runInContext(read('online/lesson-clock.js'), ctx); vm.runInContext(read('online/portal-core.js'), ctx); return w.PolymathOnlineCore; })();
const C = await import('../submit-function/functions/core.js');
const { buildPdf, pdfText } = await import('../submit-function/functions/pdf.js');
const { createService } = await import('../submit-function/functions/service.js');
const plain = (v) => JSON.parse(JSON.stringify(v));

/* A JPEG header with real size fields: enough for jpegSize and for the PDF's structure. */
function jpeg(w, h, { channels = 3, bytes = 2000, fill = 7 } = {}) {
  const sof = Buffer.from([0xff, 0xc0, 0, 8 + channels * 3, 8, h >> 8, h & 255, w >> 8, w & 255, channels, ...Array(channels * 3).fill(1)]);
  const app = Buffer.from([0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app, sof, Buffer.from([0xff, 0xda]), Buffer.alloc(bytes, fill), Buffer.from([0xff, 0xd9])]);
}

/* ---- Made-up accounts ---- */
const tok = (uid, email, extra = {}) => ({ uid, email, email_verified: true, name: 'Account ' + uid, firebase: { sign_in_provider: 'google.com' }, ...extra });
const ONE = tok('u-one', 'one@example.com'), FAMILY = tok('u-family', 'family@example.com'), OTHER = tok('u-other', 'other@example.com');
const TEACHER = tok('u-teacher', 'chungzhikai@gmail.com');
const ACCESS = {
  'u-one': { status: 'approved', children: [{ name: 'Ada Test', level: 'P5', subjects: 'both' }] },
  'u-family': { status: 'approved', children: [{ name: 'Louis Test', level: 'P6', subjects: 'math' }, { name: 'Miya Test', level: 'P4', subjects: 'science' }] },
  'u-other': { status: 'approved', children: [{ name: 'Ben Test', level: 'P5', subjects: 'science' }] },
  'u-wait': { status: 'pending', children: [{ name: 'Wait Test', level: 'P5', subjects: 'both' }] },
  'u-gone': { status: 'revoked', children: [{ name: 'Gone Test', level: 'P5', subjects: 'both' }] },
  'u-trial': { status: 'approved', trial: true, trialEndsAt: 5000, children: [{ name: 'Trial Test', level: 'P5', subjects: 'both' }] },
};
const COURSES = {
  p5sci: { level: 'P5', subject: 'science', title: 'P5 Science · Friday', worksheetIds: ['ws1', 'ws2'] },
  p6math: { level: 'P6', subject: 'math', worksheetIds: ['ws3'] },
  p4sci: { level: 'P4', subject: 'science', worksheetIds: ['ws4'] },
  closed: { level: 'P5', subject: 'science', archived: true, worksheetIds: ['ws1'] },
};
function world(at = 1_767_000_000_000) {
  const items = new Map(), pages = new Map(), log = [];
  const clock = { t: at };
  const rows = (f) => [...items].filter(([, d]) => f(d)).map(([id, d]) => ({ id, data: { ...d } }));
  const store = {
    async sender(t) { return { record: ACCESS[t.uid] || null, member: t.uid === 'u-member' ? { level: 'P5', subjects: ['science'], name: 'Mem Test', role: 'parent' } : null }; },
    async course(id) { return COURSES[id] || null; },
    async worksheetName(id) { return id === 'ws2' ? '' : 'Name of ' + id; },
    async get(id) { return items.has(id) ? { ...items.get(id) } : null; },
    async create(id, d) { assert.ok(!items.has(id)); items.set(id, { ...d }); pages.set(id, new Map()); },
    async update(id, d) { items.set(id, { ...items.get(id), ...d }); },
    async remove(id) { items.delete(id); pages.delete(id); log.push('removed ' + id); },
    async byUid(uid) { return rows((d) => d.uid === uid); },
    async unmarked() { return rows((d) => d.marked === false); },
    async recent(before, limit) { return rows((d) => d.sentAt > 0 && (!before || d.sentAt < before)).sort((a, b) => b.data.sentAt - a.data.sentAt).slice(0, limit); },
    async putPage(id, n, p) { pages.get(id).set(n, p); log.push('page ' + n); },
    async pageNumbers(id) { return [...(pages.get(id) || new Map()).keys()].sort((a, b) => a - b); },
    async pages(id) { return [...pages.get(id)].sort((a, b) => a[0] - b[0]).map(([, p]) => ({ ...p })); },
  };
  return { run: createService({ store, now: () => clock.t }), items, pages, log, clock };
}
const ID = (c) => c.repeat(24);
const start = (id, extra = {}) => ({ action: 'start', id, courseId: 'p5sci', worksheetId: 'ws1', child: '', pages: 2, ...extra });
const page = (id, n, buf = jpeg(1400, 2000)) => ({ action: 'page', id, n, jpeg: buf.toString('base64') });
async function sendAll(w, who, id, extra = {}) {
  const s = start(id, extra);
  await w.run(who, s);
  for (let n = 1; n <= s.pages; n++) await w.run(who, page(id, n));
  return (await w.run(who, { action: 'finish', id, pages: s.pages })).submission;
}
const refused = (p, code) => assert.rejects(p, (e) => { assert.equal(e.code, code); return true; });

/* ================= Who may send ================= */
test('a student sends their own class\'s worksheet, and it is filed with the child, class and worksheet', async () => {
  const w = world();
  const sent = await sendAll(w, ONE, ID('a'));
  assert.equal(sent.childName, 'Ada Test');
  assert.equal(sent.worksheetName, 'Name of ws1');
  assert.equal(sent.pages, 2);
  const d = w.items.get(ID('a'));
  assert.deepEqual([d.uid, d.level, d.subject, d.courseTitle, d.worksheetSeq, d.state, d.marked], ['u-one', 'P5', 'science', 'P5 Science · Friday', 0, 'sent', false]);
  assert.equal((await sendAll(w, ONE, ID('b'), { worksheetId: 'ws2' })).worksheetName, 'Worksheet 2', 'a worksheet with no name still has one');
});
test('in a family the work is filed under the child being viewed, never under a sibling', async () => {
  const w = world();
  assert.equal((await sendAll(w, FAMILY, ID('a'), { courseId: 'p6math', worksheetId: 'ws3', child: 'louis-test' })).childName, 'Louis Test');
  assert.equal((await sendAll(w, FAMILY, ID('b'), { courseId: 'p4sci', worksheetId: 'ws4', child: 'miya-test' })).childName, 'Miya Test');
  await refused(w.run(FAMILY, start(ID('c'), { courseId: 'p6math', worksheetId: 'ws3', child: '' })), 'which-child');
  await refused(w.run(FAMILY, start(ID('c'), { courseId: 'p6math', worksheetId: 'ws3', child: 'someone' })), 'which-child');
  await refused(w.run(FAMILY, start(ID('c'), { courseId: 'p6math', worksheetId: 'ws3', child: 'miya-test' })), 'not-your-class');
});
test('guests, waiting, paused and ended accounts and strangers are refused', async () => {
  const w = world();
  for (const t of [null, {}, tok('u-one', '', { firebase: { sign_in_provider: 'anonymous' } })]) await refused(w.run(t, start(ID('a'))), 'signed-out');
  await refused(w.run(tok('u-wait', 'w@example.com'), start(ID('a'))), 'pending');
  await refused(w.run(tok('u-gone', 'g@example.com'), start(ID('a'))), 'revoked');
  await refused(w.run(tok('u-trial', 't@example.com'), start(ID('a'))), 'revoked');
  await refused(w.run(tok('u-nobody', 'n@example.com'), start(ID('a'))), 'not-enrolled');
  await refused(w.run(ONE, start(ID('a'), { courseId: 'p4sci', worksheetId: 'ws4' })), 'not-your-class');
  await refused(w.run(ONE, start(ID('a'), { courseId: 'closed' })), 'no-class');
  await refused(w.run(ONE, start(ID('a'), { worksheetId: 'ws4' })), 'no-worksheet');
  assert.equal(w.items.size, 0);
  assert.equal((await sendAll(w, tok('u-member', 'm@example.com'), ID('m'))).childName, 'Mem Test', 'a family invited before the approvals still can');
});

/* ================= Who may open it ================= */
test('another family can neither see, open, add to, finish nor mark it, and cannot even tell it exists', async () => {
  const w = world();
  await sendAll(w, ONE, ID('a'));
  await w.run(ONE, start(ID('d')));
  for (const id of [ID('a'), ID('d'), ID('z')]) {
    await refused(w.run(OTHER, { action: 'pdf', id }), 'not-found');
    await refused(w.run(OTHER, page(id, 1)), 'not-found');
    await refused(w.run(OTHER, { action: 'finish', id, pages: 2 }), 'not-found');
  }
  await refused(w.run(OTHER, start(ID('a'))), 'not-found');
  await refused(w.run(OTHER, { action: 'list' }), 'admins-only');
  await refused(w.run(ONE, { action: 'mark', id: ID('a'), marked: true }), 'admins-only');
  assert.deepEqual((await w.run(OTHER, { action: 'mine' })).items, []);
  const unproved = tok('u-fake', 'chungzhikai@gmail.com', { email_verified: false });
  await refused(w.run(unproved, { action: 'list' }), 'admins-only');
  await refused(w.run(unproved, { action: 'pdf', id: ID('a') }), 'not-found');
});
test('the sender and the centre open it as one PDF; an unfinished send opens for nobody', async () => {
  const w = world();
  await sendAll(w, ONE, ID('a'));
  for (const t of [ONE, TEACHER]) assert.equal((await w.run(t, { action: 'pdf', id: ID('a') })).pdf.subarray(0, 8).toString(), '%PDF-1.4');
  await w.run(ONE, start(ID('d')));
  await w.run(ONE, page(ID('d'), 1));
  for (const t of [ONE, TEACHER]) await refused(w.run(t, { action: 'pdf', id: ID('d') }), 'not-found');
  assert.equal((await w.run(TEACHER, { action: 'list' })).items.length, 1);
  assert.equal((await w.run(ONE, { action: 'mine' })).items.length, 1);
});
test('a sender is never told who marked it, or any account id', async () => {
  const w = world();
  await sendAll(w, ONE, ID('a'));
  await w.run(TEACHER, { action: 'mark', id: ID('a'), marked: true });
  assert.deepEqual(Object.keys((await w.run(ONE, { action: 'mine' })).items[0]).sort(), ['childKey', 'childName', 'courseId', 'id', 'pages', 'sentAt', 'worksheetId', 'worksheetName']);
  assert.ok(!('uid' in (await w.run(TEACHER, { action: 'list' })).items[0]));
});

/* ================= A dropped line ================= */
test('a send that broke off carries on: the pages already there are named, and Finish waits for the rest', async () => {
  const w = world(), id = ID('a');
  await w.run(ONE, start(id, { pages: 4 }));
  await w.run(ONE, page(id, 1)); await w.run(ONE, page(id, 3));
  await assert.rejects(w.run(ONE, { action: 'finish', id, pages: 4 }), (e) => e.code === 'pages-missing' && e.status === 409 && String(e.missing) === '2,4');
  const again = await w.run(ONE, start(id, { pages: 4 }));
  assert.deepEqual(again, { id, state: 'uploading', have: [1, 3] });
  await w.run(ONE, page(id, 2)); await w.run(ONE, page(id, 4));
  const first = await w.run(ONE, { action: 'finish', id, pages: 4 });
  w.clock.t += 60000;
  assert.deepEqual(await w.run(ONE, { action: 'finish', id, pages: 4 }), first, 'a second Finish changes nothing');
  assert.equal((await w.run(ONE, start(id, { pages: 4 }))).state, 'sent');
});
test('after Send no page can be changed', async () => {
  const w = world();
  await sendAll(w, ONE, ID('a'));
  const before = w.pages.get(ID('a')).get(1).jpeg;
  await w.run(ONE, page(ID('a'), 1, jpeg(900, 1200)));
  assert.equal(w.pages.get(ID('a')).get(1).jpeg, before);
});
test('sends given up half-way are cleared after two days; a flood in one day is stopped', async () => {
  const w = world();
  await w.run(ONE, start(ID('d')));
  w.clock.t += 49 * 3600 * 1000;
  await w.run(ONE, start(ID('e')));
  assert.deepEqual([...w.items.keys()], [ID('e')]);
  for (let i = 1; i < C.LIMITS.perDay; i++) await w.run(ONE, start(('n' + i).padEnd(24, 'x')));
  await refused(w.run(ONE, start(ID('f'))), 'daily-limit');
  await w.run(OTHER, start(ID('g')));
});

/* ================= Requests ================= */
test('only a real picture of a sensible size is taken, and only so many pages', async () => {
  const w = world(), id = ID('a');
  await w.run(ONE, start(id));
  for (const bad of ['', 'not base64!', Buffer.from('%PDF-1.4 hello'.repeat(20)).toString('base64'), Buffer.from('<svg onload=alert(1)>'.repeat(20)).toString('base64')]) await refused(w.run(ONE, { action: 'page', id, n: 1, jpeg: bad }), 'bad-page');
  await refused(w.run(ONE, page(id, 1, jpeg(1400, 2000, { channels: 4 }))), 'bad-page');
  await refused(w.run(ONE, page(id, 1, jpeg(1400, 2000, { bytes: C.LIMITS.pageBytes }))), 'page-too-big');
  await refused(w.run(ONE, page(id, 3)), 'extra-page');
  await refused(w.run(ONE, start(ID('b'), { pages: 41 })), 'too-many-pages');
  await refused(w.run(ONE, start(ID('b'), { pages: 0 })), 'no-pages');
  for (const bad of ['', '../x', 'short', 'a/b'.repeat(8), 'a'.repeat(50)]) await refused(w.run(ONE, start(bad)), 'bad-id');
  await refused(w.run(ONE, { action: 'delete', id }), 'bad-action');
  await refused(w.run(ONE, { action: 'clean' }), 'bad-action');
  await refused(w.run(ONE, null), 'bad-request');
});
test('the page\'s limits are inside the server\'s, and its ids are ones the server takes', () => {
  assert.equal(SC.LIMITS.pages, C.LIMITS.pages);
  assert.ok(SC.LIMITS.pageBytes < C.LIMITS.pageBytes);
  assert.ok(C.LIMITS.pageBytes * 4 / 3 + 1000 < C.LIMITS.bodyBytes, 'a full page fits in one request');
  assert.ok(C.LIMITS.pageBytes < 1024 * 1024 - 2000, 'and in one Firestore document');
  assert.ok(C.LIMITS.pages * C.LIMITS.pageBytes < 31 * 1024 * 1024, 'and the whole PDF in one answer');
  for (let i = 0; i < 50; i++) assert.match(SC.newId(), /^[A-Za-z0-9]{24}$/);
});

/* ================= The same rules as the page ================= */
test('who sees which class is worked out exactly as Polymath Online does it', () => {
  const records = Object.values(ACCESS).concat([
    { status: 'approved', children: [{ name: 'Tan Wei Ming', level: 'P3', subjects: 'both' }, { name: 'Tan Wei Ling', level: 'P5', subjects: 'math' }, { name: 'Tan Wei Ming', level: 'S1', subjects: 'science' }] },
    { status: 'approved', children: [{ name: 'Zoë Ng', level: 'P6', subjects: 'science' }, { name: '', level: 'P4', subjects: 'both' }] },
    { status: 'approved', children: [] }, { status: 'Approved', children: [null, { name: '陈小明', level: 'P6', subjects: 'both' }, { name: 'Bo', level: 'P2', subjects: 'math' }] },
  ]);
  const classes = ['P3', 'P4', 'P5', 'P6'].flatMap((level) => ['math', 'science'].map((subject) => ({ level, subject })));
  for (const record of records) {
    const now = Date.now();
    assert.equal(C.accessStatus(record, now), Online.studentAccessStatus(record));
    const kids = Family.familyChildren(record);
    if (C.accessStatus(record, now) === 'approved') assert.deepEqual(C.childrenOf(record).map((c) => [c.key, c.name, c.level, c.subjects]), kids.map((c) => [c.key, c.name, c.level, c.subjects]));
    else continue;
    const sender = C.senderFrom(ONE, record, null, now), member = Online.memberFromStudentAccess(record, null, ONE);
    const may = (child, course) => { try { C.pickChild(sender, child, course, 'x'); return true; } catch { return false; } };
    for (const course of classes) {
      if (Family.isFamily(kids)) for (const kid of kids) assert.equal(may(kid.key, course), Online.memberSees(Online.memberForChild(member, kid), course), kid.key + ' ' + course.level + course.subject);
      else assert.equal(may('', course), Online.memberSees(member, course), JSON.stringify(record) + course.level + course.subject);
    }
  }
});
test('an unnamed brother or sister\'s work does not take the named child\'s name', async () => {
  const sender = C.senderFrom(ONE, { status: 'approved', children: [{ name: 'Zoe Ng', level: 'P6', subjects: 'science' }, { name: '', level: 'P4', subjects: 'both' }] }, null);
  assert.equal(C.pickChild(sender, '', { level: 'P6', subject: 'science' }, 'Parent').name, 'Zoe Ng');
  assert.equal(C.pickChild(sender, '', { level: 'P4', subject: 'math' }, 'Parent').name, 'Parent');
});
test('the admins are the ones in online/portal.js, and the page talks to the function that is deployed', () => {
  const list = /var ONLINE_ADMINS = (\[[^\]]+\])/.exec(read('online/portal.js'))[1];
  assert.deepEqual(JSON.parse(list.replace(/'/g, '"')), [...C.ADMINS]);
  assert.match(read('online/submit-work.js'), /cloudfunctions\.net\/onlineSubmissions'/);
  assert.match(read('submit-function/functions/index.js'), /export const onlineSubmissions = onRequest/);
  assert.equal(JSON.parse(read('submit-function/firebase.json')).functions[0].codebase, 'submissions');
});
test('the work is kept under onlineSettings, which the live rules close to every browser', async () => {
  const store = read('submit-function/functions/store.js');
  assert.match(store, /db\.collection\('onlineSettings'\)\.doc\('submissions'\)\.collection\('items'\)/);
  assert.ok(!/getStorage|bucket/.test(store + read('submit-function/functions/index.js')), 'never in the shared Storage folders');
  const { ONLINE_RULE, ONLINE_COLLECTIONS } = await import('./online-rules.mjs');
  assert.ok(ONLINE_COLLECTIONS.includes('onlineSettings'));
  assert.match(ONLINE_RULE, /match \/onlineSettings\/\{settingsId\} \{/);
  assert.ok(!/onlineSettings\/\{\w+(=\*\*)?\}\/|onlineSettings\/\{\w+=\*\*\}/.test(ONLINE_RULE), 'no rule opens anything nested under it');
  assert.ok(read('.github/workflows/sync-website.yml').includes("--exclude='/submit-function/'"));
});
test('the deploy check sends to its own class only, never shows for the teacher, and tidies up', async () => {
  const w = world(), self = { uid: C.SELF_TEST_UID, submissionSelfTest: true, firebase: { sign_in_provider: 'custom' } };
  const body = { courseId: C.SELF_TEST_COURSE.id, worksheetId: C.SELF_TEST_COURSE.worksheetIds[0], child: 'test-one' };
  await sendAll(w, self, ID('s'), body);
  assert.equal((await w.run(TEACHER, { action: 'list' })).items.length, 0);
  await refused(w.run(self, start(ID('t'))), 'no-class');
  await refused(w.run(self, { action: 'list' }), 'admins-only');
  await refused(w.run({ ...self, submissionSelfTest: false }, start(ID('t'), body)), 'no-class');
  assert.deepEqual(await w.run(self, { action: 'clean' }), { removed: 1 });
  assert.equal(w.items.size, 0);
});

/* ================= The teacher's list ================= */
test('the list holds everything still to mark, however old, and older ones come in parts', async () => {
  const w = world();
  for (let i = 0; i < C.LIMITS.list + 5; i++) {
    const id = String(i).padStart(24, 'q');
    w.items.set(id, { uid: 'u', state: 'sent', sentAt: 1000 + i, createdAt: 0, marked: i !== 0, childName: 'C' + i, courseId: 'p5sci', worksheetId: 'ws1', pages: 1 });
    w.pages.set(id, new Map());
  }
  const first = await w.run(TEACHER, { action: 'list' });
  assert.equal(first.items.length, C.LIMITS.list + 1);
  assert.equal(first.items.at(-1).childName, 'C0', 'the oldest one, still to mark');
  const rest = await w.run(TEACHER, { action: 'list', before: first.more });
  assert.deepEqual(rest.items.map((x) => x.childName), ['C4', 'C3', 'C2', 'C1', 'C0']);
  assert.equal(rest.more, 0);
  const marked = (await w.run(TEACHER, { action: 'mark', id: first.items.at(-1).id, marked: true })).submission;
  assert.ok(marked.marked && marked.markedAt);
  assert.equal((await w.run(TEACHER, { action: 'mark', id: marked.id, marked: false })).submission.marked, false);
});
test('the teacher sorts and narrows the list', () => {
  const X = (id, childName, level, subject, worksheetName, sentAt, marked = false) => ({ id, childName, level, subject, worksheetName, sentAt, marked, courseTitle: '', email: '' });
  const items = [X(1, 'Miya', 'P4', 'science', 'Heat 10', 30), X(2, 'ada', 'P5', 'math', 'Ratio 2', 20), X(3, 'Ben', 'P5', 'science', 'Heat 2', 10), X(4, 'Zed', 'P5', 'math', 'Ratio 1', 40, true)];
  const ids = (v) => SC.teacherRows(items, v).map((x) => x.id).join('');
  assert.equal(ids({}), '123');
  assert.equal(ids({ sort: 'old' }), '321');
  assert.equal(ids({ sort: 'child' }), '231');
  assert.equal(ids({ sort: 'class' }), '123');
  assert.equal(ids({ sort: 'worksheet' }), '312');
  assert.equal(ids({ show: 'done' }), '4');
  assert.equal(ids({ show: 'all', group: 'P5 Maths' }), '42');
  assert.equal(ids({ show: 'all', find: 'heat' }), '13');
  assert.deepEqual(SC.groups(items), [{ value: 'P4 Science', todo: 1 }, { value: 'P5 Maths', todo: 1 }, { value: 'P5 Science', todo: 1 }]);
  assert.equal(SC.toMark(items), 3);
  assert.deepEqual(SC.cleanView({ show: 'x', sort: 1, group: null, find: 4 }), { show: 'todo', sort: 'new', group: '', find: '' });
  assert.equal(SC.pdfName(X(1, 'Mi/ya', 'P4', 'science', 'Heat: "1"', new Date(2027, 0, 1).getTime())), 'Mi ya - P4 Science - Heat 1 - 1 Jan 2027.pdf');
});

/* ================= Pages ================= */
test('moving, room and file kinds', () => {
  assert.deepEqual(SC.move(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(SC.move(['a', 'b', 'c'], 0, -1), ['a', 'b', 'c']);
  assert.equal(SC.roomFor(38, 5), 2);
  assert.equal(SC.fileKind({ name: 'IMG_1.HEIC', type: '' }), 'image');
  assert.equal(SC.fileKind({ name: 'scan.PDF', type: '' }), 'pdf');
  assert.equal(SC.fileKind({ name: 'notes.docx', type: 'application/msword' }), '');
});
test('a photo is cut to the sheet only when a whole page was surely found', () => {
  const q = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const sheet = (quad, coverage, fullFrame = false) => ({ quad, coverage, fullFrame });
  assert.equal(SC.trustSheet(sheet(q(100, 100, 800, 1090), 0.6), 1000, 1300), true);
  assert.equal(SC.trustSheet(sheet(q(100, 100, 800, 595), 0.3), 1000, 1300), false, 'only the lit half of a page');
  assert.equal(SC.trustSheet(sheet(q(100, 100, 800, 700), 0.6), 1000, 1300), false, 'not the shape of a page');
  assert.equal(SC.trustSheet(sheet([[100, 100], [300, 100], [800, 1100], [100, 1100]], 0.6), 1000, 1300), false, 'running out of the picture');
  assert.equal(SC.trustSheet(sheet(q(0, 0, 1000, 1300), 1, true), 1000, 1300), false, 'the photo is already the page');
  assert.equal(SC.trustSheet(null, 1, 1), false);
});
test('a dropped line is tried again; a refusal is not', () => {
  for (const e of [{ status: 0 }, { status: 500 }, { status: 503 }, {}, { status: 429 }]) assert.equal(SC.retryable(e), true);
  for (const e of [{ status: 403 }, { status: 400 }, { status: 401 }, { status: 409 }, { status: 429, code: 'daily-limit' }, null]) assert.equal(SC.retryable(e), false);
});
test('unsent pages are kept three days, per account, child and class', () => {
  assert.notEqual(SC.draftKey('u', 'louis', 'c'), SC.draftKey('u', 'miya', 'c'));
  const now = 1e12, d = { at: now, pages: [1] };
  assert.equal(SC.draftFresh(d, now + 1000), true);
  assert.equal(SC.draftFresh(d, now + 4 * 24 * 3600e3), false);
  assert.equal(SC.draftFresh({ at: now, pages: [] }, now), false);
});

/* ================= The PDF ================= */
test('the PDF holds every picture untouched, in order, and every offset in it is right', () => {
  const pages = [jpeg(1400, 2000, { fill: 1 }), jpeg(2000, 1400, { fill: 2 }), jpeg(800, 1100, { fill: 3, channels: 1 })].map((b, i) => ({ jpeg: b, ...C.jpegSize(b), line: { left: 'Ada (P5) \\ 陈 | café – “x”', right: 'Page ' + (i + 1) + ' of 3' } }));
  const pdf = buildPdf(pages, { title: 'Ada' }), text = pdf.toString('latin1');
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 4 + 9);
  offsets.forEach((at, i) => assert.ok(text.startsWith((i + 1) + ' 0 obj\n', at), 'object ' + (i + 1)));
  let from = 0;
  for (const p of pages) { const at = pdf.indexOf(p.jpeg, from); assert.ok(at > from); from = at; }
  assert.equal((text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g) || []).length, 2);
  assert.equal((text.match(/\/MediaBox \[0 0 841\.89 595\.28\]/g) || []).length, 1, 'a wide page stays wide');
  assert.equal((text.match(/\/DeviceGray/g) || []).length, 1);
  assert.ok(text.includes('(Ada \\(P5\\) \\\\  | caf\\351 - "x") Tj'), text.match(/\(Ada.*Tj/)?.[0]);
  assert.equal(pdfText('a\n\u0007b'), 'ab');
});
test('the line on each page says whose it is, in Singapore time', () => {
  const line = C.pageLine({ childName: 'Ada', level: 'P5', subject: 'math', worksheetName: 'Ratio', sentAt: Date.UTC(2026, 11, 31, 17, 0) }, 2, 6);
  assert.deepEqual(line, { left: 'Ada  |  P5 Maths  |  Ratio', right: '1 Jan 2027  |  Page 2 of 6' });
});
test('jpegSize reads the picture\'s own header', () => {
  assert.deepEqual(C.jpegSize(jpeg(1400, 2000)), { w: 1400, h: 2000, channels: 3 });
  for (const b of [Buffer.alloc(10), Buffer.alloc(500), jpeg(20, 20), jpeg(7000, 10), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff]), Buffer.alloc(200)])]) assert.equal(C.jpegSize(b), null);
});

/* ================= In the page ================= */
test('the button sits under the print buttons of every class, and the files load in order', () => {
  const js = read('online/portal.js'), html = read('online/index.html');
  assert.match(js, /return dayBandHtml\(course\) \+ printBarHtml\(course\) \+ submitBarHtml\(course\);/);
  const at = ['../test/page-fix.js', 'submit-core.js', 'submit-work.js', 'portal.js'].map((f) => html.indexOf('<script src="' + f));
  assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])), String(at));
  assert.match(html, /href="submit-work\.css\?v=/);
});
