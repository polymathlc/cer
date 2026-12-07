// 📏 PSLE marks reader — rules and wiring (v1.475.0).
// Run with: node --test tools/psle-marks-reader-tests.mjs
//
// The owner uploads one year's PSLE paper; the AI reads the "[n]" printed for
// every part and the marks go onto the open-ended questions after a review.
// What these hold:
//   • the reply reader keeps (b)(i) and (b)(ii) apart and copes with a label
//     written in one string;
//   • a question continued over a page break (q = 0) joins the question
//     before it, and two different numbers for one part are a conflict;
//   • WHERE marks go on a bank question — with the app's REAL qPartMap cut out
//     of app.js, so a (b)(i)/(b)(ii) typed into the wording (no subPart field)
//     is matched exactly as the answer key reads it;
//   • the review flags: unmatched, unread, sum vs printed total, folded,
//     whole-question, no bank question;
//   • the edit writes the leaf parts, clears stray marks, keeps a part left
//     without a number;
//   • the screen never writes without a before-copy, and has its doors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as PMR from '../psle-marks-core.mjs';

const APP = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cut = (from, to, what) => {
  const a = APP.indexOf(from);
  if (a < 0) throw new Error(what + ': "' + from + '" not found in app.js');
  const b = APP.indexOf(to, a + from.length);
  if (b < 0) throw new Error(what + ': end marker not found');
  return APP.slice(a, b);
};
// The app's own part vocabulary (same cut as tools/sub-part-tests.mjs).
const Q = new Function(
  'const stripHtml = s => String(s || "").replace(/<[^>]*>/g, "");\n' +
  cut('const QPART_LETTERS', 'function qPartsUsed', 'part core') +
  cut('function qPartOf(map, block)', '\n// The next unused letter', 'partOf') +
  cut('const QPART_OPENER_TYPES', '\n', 'openers') + `
return { map: qPartMap, partOf: qPartOf, unfiled: qPartUnfiled, NOT_ANSWERS: QPART_TYPED_SUB_NOT_ANSWERS, OPENERS: QPART_OPENER_TYPES };`)();
const marksOf = b => { const n = parseInt(b && b.marks, 10); return n > 0 ? n : 0; };
// What _pmrSlots in app.js hands the core.
const slots = blocks => PMR.slotsFor(blocks, {
  map: Q.map(blocks), partOf: Q.partOf,
  isText: b => !!b && Q.OPENERS.includes(b.type) && !Q.unfiled(b),
  // ✍️ v1.484.0: a picture students annotate is the part's answer (qIsAnnotPad, simplified)
  isAnswer: b => !!b && !Q.unfiled(b) && (!Q.NOT_ANSWERS.includes(b.type) || (b.type === 'image' && b.annotate !== false && !!(b.answerImg || b.annotate))),
  marksOf,
});
const T = (content, extra) => Object.assign({ type: 'text', content }, extra || {});
const A = (extra) => Object.assign({ type: 'answer', modelAnswer: 'x' }, extra || {});

test('the reply keeps sub-parts apart and reads a label in one string', () => {
  const r = PMR.parseReply({
    pages: [{ page: 1, booklet: 'B' }],
    rows: [
      { page: 1, q: 35, part: 'a', sub: '', marks: 1 },
      { page: 1, q: 35, part: 'b', sub: 'i', marks: 1 },
      { page: 2, q: 35, part: '(b)', sub: '(ii)', marks: '[2]' },
      { page: 2, label: '36(c)(iii)', marks: 1 },
      { page: 2, q: 'x' },
    ],
    totals: [{ q: 35, total: 4 }],
  }, 11);
  assert.deepEqual(r.rows.map(x => [x.page, x.q, x.key, x.marks]), [[11, 35, 'a', 1], [11, 35, 'b.i', 1], [12, 35, 'b.ii', 2], [12, 36, 'c.iii', 1]]);
  assert.equal(r.rows[0].booklet, 'B');
  assert.deepEqual(r.totals, [{ q: 35, total: 4 }]);
});

test('a question continued over a page break joins the one before it', () => {
  const b1 = PMR.parseReply({ rows: [{ page: 2, q: 40, part: 'a', marks: 2 }] }, 1);
  const b2 = PMR.parseReply({ rows: [{ page: 1, q: 0, part: 'b', marks: 1 }, { page: 1, q: 41, part: '', marks: 3 }] }, 3);
  const m = PMR.mergeReads([b1, b2]);
  const q40 = m.questions.find(q => q.q === 40);
  assert.deepEqual(q40.parts, [{ key: 'a', marks: 2 }, { key: 'b', marks: 1 }]);
  assert.deepEqual(q40.pages, [2, 3]);
  assert.equal(m.questions.find(q => q.q === 41).parts[0].marks, 3);
});

test('a continuation with nothing before it is an orphan, and two readings disagree loudly', () => {
  const m = PMR.mergeReads([PMR.parseReply({ rows: [{ page: 1, q: 0, part: 'c', marks: 2 }, { page: 1, q: 30, part: 'a', marks: 1 }, { page: 2, q: 30, part: 'a', marks: 2 }] }, 1)]);
  assert.equal(m.orphans.length, 1);
  assert.deepEqual(m.questions[0].conflicts, [{ key: 'a', a: 1, b: 2 }]);
  const plan = PMR.planQuestion({ read: m.questions[0], paper: { marks: 1 }, slots: [{ key: 'a', target: 0, current: 0, why: '' }] });
  assert.ok(plan.flags.some(f => f.code === 'conflict' && f.stop));
  assert.equal(plan.defaultOn, false);
  const fixed = PMR.planQuestion({ read: m.questions[0], paper: { marks: 1 }, slots: [{ key: 'a', target: 0, current: 0, why: '' }], edits: { a: '2' } });
  assert.ok(!fixed.flags.some(f => f.code === 'conflict'));
  assert.equal(fixed.newTotal, 2);
});

test('slots: lettered parts, marks go on the wording before each answer', () => {
  const bl = [T('A ball was dropped.'), T('(a) Name the force.', { part: 'a' }), A(), T('(b) Explain.', { part: 'b' }), A(), { type: 'explanation', content: 'e' }];
  const s = slots(bl);
  assert.deepEqual(s.map(x => [x.key, x.target]), [['a', 1], ['b', 3]]);
});

test('slots: (b)(i) / (b)(ii) TYPED into the wording (no subPart field) are two slots', () => {
  const bl = [
    T('(a) Which is heavier?', { part: 'a' }), A(),
    T('(b) The phone was dropped.', { part: 'b' }),
    T('(i) Explain why it broke.'), A(),
    T('(ii) Suggest a change.'), A(),
  ];
  const s = slots(bl);
  assert.deepEqual(s.map(x => [x.key, x.target]), [['a', 0], ['b.i', 3], ['b.ii', 5]]);
});

test('slots: sub-parts set with the subPart field, and a roman on a later line of the (b) block', () => {
  const field = [T('(a) Q', { part: 'a' }), A(), T('(b) Stem', { part: 'b', subPart: 'i' }), A(), T('Then', { subPart: 'ii', marks: 2 }), A()];
  assert.deepEqual(slots(field).map(x => [x.key, x.target, x.current]), [['a', 0, 0], ['b.i', 2, 0], ['b.ii', 4, 2]]);
  const later = [T('(a) Q', { part: 'a' }), A(), T('(b) A phone fell.<br>(i) Explain why.', { part: 'b' }), A(), T('(ii) Suggest.'), A()];
  assert.deepEqual(slots(later).map(x => [x.key, x.target]), [['a', 0], ['b.i', 2], ['b.ii', 4]]);
});

test('slots: a question with no parts has one slot on its last wording', () => {
  const bl = [T('Look at the set-up.'), { type: 'image', url: 'u' }, T('Explain what happens.'), A()];
  assert.deepEqual(slots(bl).map(x => [x.key, x.target]), [['', 2]]);
});

test('slots: two parts whose wording is in one block cannot both print there', () => {
  const bl = [T('(a) one', { part: 'a' }), A({ part: 'b' }), A()];
  const s = slots(bl);
  const b = s.find(x => x.key === 'b');
  assert.equal(b.target, -1);
  assert.ok(['shared', 'no-text'].includes(b.why));
  const plan = PMR.planQuestion({ read: { q: 1, parts: [{ key: 'a', marks: 1 }, { key: 'b', marks: 1 }], total: 0, conflicts: [], unsure: [] }, paper: {}, slots: s });
  assert.ok(plan.flags.some(f => f.code === 'no-place' && f.stop));
  assert.equal(plan.writable, false);
});

test('plan: everything matches → ready, paper total becomes the sum', () => {
  const read = { q: 35, parts: [{ key: 'a', marks: 1 }, { key: 'b.i', marks: 1 }, { key: 'b.ii', marks: 2 }], total: 4, conflicts: [], unsure: [], pages: [12] };
  const s = [{ key: 'a', target: 0, current: 0 }, { key: 'b.i', target: 3, current: 0 }, { key: 'b.ii', target: 5, current: 0 }];
  const p = PMR.planQuestion({ read, paper: { marks: 3 }, slots: s });
  assert.equal(p.newTotal, 4);
  assert.equal(p.defaultOn, true);
  assert.deepEqual(p.rows.map(r => [r.label, r.value]), [['(a)', 1], ['(b)(i)', 1], ['(b)(ii)', 2]]);
  assert.ok(p.flags.some(f => f.code === 'paper-change' && !f.stop));
});

test('plan: parts that do not add up to the printed total are flagged until corrected', () => {
  const read = { q: 30, parts: [{ key: 'a', marks: 1 }, { key: 'b', marks: 1 }], total: 3, conflicts: [], unsure: [] };
  const s = [{ key: 'a', target: 0, current: 0 }, { key: 'b', target: 2, current: 0 }];
  const p = PMR.planQuestion({ read, paper: { marks: 3 }, slots: s });
  assert.ok(p.flags.some(f => f.code === 'sum-total' && f.stop));
  assert.equal(p.defaultOn, false);
  const fixed = PMR.planQuestion({ read, paper: { marks: 3 }, slots: s, edits: { b: 2 } });
  assert.ok(!fixed.flags.some(f => f.code === 'sum-total'));
  assert.equal(fixed.newTotal, 3);
});

test('plan: a part on the paper the bank question lacks, and a bank part never read', () => {
  const read = { q: 31, parts: [{ key: 'a', marks: 1 }, { key: 'c', marks: 2 }], total: 0, conflicts: [], unsure: [] };
  const s = [{ key: 'a', target: 0, current: 1 }, { key: 'b', target: 2, current: 0 }];
  const p = PMR.planQuestion({ read, paper: { marks: 3 }, slots: s });
  const codes = p.flags.map(f => f.code);
  assert.ok(codes.includes('unmatched'));
  assert.ok(codes.includes('unread'));
  assert.equal(p.defaultOn, false);
  assert.equal(p.rows.find(r => r.key === 'c').why, 'unmatched');
});

test('plan: (b)(i)+(b)(ii) read where the bank keeps one (b) are summed onto (b)', () => {
  const read = { q: 33, parts: [{ key: 'a', marks: 1 }, { key: 'b.i', marks: 1 }, { key: 'b.ii', marks: 2 }], total: 0, conflicts: [], unsure: [] };
  const s = [{ key: 'a', target: 0, current: 0 }, { key: 'b', target: 2, current: 0 }];
  const p = PMR.planQuestion({ read, paper: { marks: 0 }, slots: s });
  assert.equal(p.rows.find(r => r.key === 'b').value, 3);
  assert.ok(p.flags.some(f => f.code === 'folded' && !f.stop));
  assert.equal(p.defaultOn, true);
  assert.equal(p.newTotal, 4);
});

test('plan: a whole-question mark onto a bank question with one slot; only a printed total', () => {
  const s = [{ key: '', target: 1, current: 0 }];
  const p = PMR.planQuestion({ read: { q: 29, parts: [{ key: 'a', marks: 2 }], total: 0, conflicts: [], unsure: [] }, paper: {}, slots: s });
  assert.equal(p.rows[0].key, '');
  assert.equal(p.rows[0].value, 2);
  assert.ok(p.flags.some(f => f.code === 'whole'));
  const t = PMR.planQuestion({ read: { q: 29, parts: [], total: 3, conflicts: [], unsure: [] }, paper: { marks: 3 }, slots: s });
  assert.equal(t.rows[0].value, 3);
  assert.ok(!t.flags.some(f => f.code === 'sum-total'));
});

test('plan: not read, and no bank question attached', () => {
  const n = PMR.planQuestion({ read: null, paper: { marks: 2 }, slots: [] });
  assert.equal(n.writable, false);
  const p = PMR.planQuestion({ read: { q: 40, parts: [{ key: 'a', marks: 2 }, { key: 'b', marks: 2 }], total: 0, conflicts: [], unsure: [] }, paper: { marks: 2 }, slots: null });
  assert.equal(p.newTotal, 4);
  assert.ok(p.flags.some(f => f.code === 'no-bank' && !f.stop));
  assert.equal(p.defaultOn, true);
});

test('plan: already right is not ticked (nothing to change)', () => {
  const p = PMR.planQuestion({ read: { q: 40, parts: [{ key: 'a', marks: 2 }], total: 0, conflicts: [], unsure: [] }, paper: { marks: 2 }, slots: [{ key: 'a', target: 0, current: 2 }] });
  assert.equal(p.changes, false);
  assert.equal(p.defaultOn, false);
  assert.equal(p.writable, true);
});

test('apply: writes leaf parts, clears stray marks, keeps a part left without a number', () => {
  const bl = [
    T('(a) Q', { part: 'a', marks: 3 }), A(),
    T('(b) stem', { part: 'b', marks: 4 }),
    T('(i) one'), A(),
    T('(ii) two'), A(),
    T('(c) keep', { part: 'c', marks: 2 }), A(),
  ];
  const s = slots(bl);
  const read = { q: 35, parts: [{ key: 'a', marks: 1 }, { key: 'b.i', marks: 1 }, { key: 'b.ii', marks: 2 }], total: 0, conflicts: [], unsure: [] };
  const plan = PMR.planQuestion({ read, paper: {}, slots: s });
  const res = PMR.applyMarks(bl, plan.rows);
  assert.equal(bl[0].marks, 1);
  assert.equal(bl[2].marks, undefined, 'the (b) stem loses its stray 4');
  assert.equal(bl[3].marks, 1);
  assert.equal(bl[5].marks, 2);
  assert.equal(bl[7].marks, 2, '(c) was not read, so it keeps its 2');
  assert.equal(res.cleared, 1);
  assert.equal(PMR.strayMarks(bl, s, marksOf), 0);
});

test('matchRecord: the number decides, the booklet breaks a tie', () => {
  const recs = [{ id: 'a', n: 30, bk: 'A' }, { id: 'b', n: 30, bk: 'B' }, { id: 'c', n: 31, bk: 'B' }];
  assert.equal(PMR.matchRecord({ q: 31 }, recs).id, 'c');
  assert.equal(PMR.matchRecord({ q: 30, booklet: 'B' }, recs).id, 'b');
  assert.equal(PMR.matchRecord({ q: 30 }, recs).id, 'b');
  assert.equal(PMR.matchRecord({ q: 99 }, recs), null);
});

test('the prompt asks for each sub-part on its own and forbids invented MCQ marks', () => {
  const p = PMR.buildPagePrompt({ year: '2023', first: 3, count: 2, total: 20 });
  assert.match(p, /pages 3–4 of 20/);
  assert.match(p, /\(b\)\(i\) \[1\] and 35\(b\)\(ii\) \[2\] are two rows/);
  assert.match(p, /Do NOT invent marks/);
  assert.match(p, /"q": 0/);
});

test('wiring: import, doors, overlay, before-copy first, window exports', () => {
  assert.match(APP, /import \* as PMR from '\.\/psle-marks-core\.mjs\?v=2';/);
  assert.match(APP, /onclick="pmrOpen\('\$\{escapeHtml\(y\)\}'\)">📏 Read marks</);
  assert.match(APP, /onclick="pmrOpen\(\)">📏 Read marks from a PDF</);
  assert.match(HTML, /id="pmrOverlay"/);
  const save = cut('async function _pmrSaveOne(it) {', '\nasync function pmrSave()', 'save');
  const hist = save.indexOf('RLF_HISTORY_COL'), write = save.indexOf('saveQuestion(next)');
  assert.ok(hist > 0 && write > hist, 'the before-copy is filed before the bank question is saved');
  assert.match(save, /kind: 'psle-marks-reader'/);
  assert.match(save, /return out;\s*\}\s*const ok = await saveQuestion/);
  for (const fn of ['pmrOpen', 'pmrClose', 'pmrAddFiles', 'pmrRead', 'pmrSetMark', 'pmrToggle', 'pmrSave', 'pmrStop', 'pmrSetYear', 'pmrDrop', 'pmrDragOver', 'pmrRemoveFile', 'pmrMoveFile', 'pmrTickAll', 'pmrBackToUpload']) {
    assert.match(APP, new RegExp('Object\\.assign\\(window, \\{[^}]*\\b' + fn + '\\b'), fn + ' is on window');
  }
  // MCQ-only questions are never written.
  assert.match(APP, /recs\.filter\(pq => !_pmrIsMcqRecord\(pq\)\)/);
});

// ── v1.480.0: each part's marks beside its model answer in the 🔍 checker ──
test('checker marks: cleanPartMarks takes 1..10 whole numbers, blank/0 clears, refuses the rest', () => {
  assert.deepEqual(PMR.cleanPartMarks(''), { ok: true, value: 0 });
  assert.deepEqual(PMR.cleanPartMarks('0'), { ok: true, value: 0 });
  assert.deepEqual(PMR.cleanPartMarks(' 2 '), { ok: true, value: 2 });
  assert.equal(PMR.cleanPartMarks('10').value, 10);
  assert.equal(PMR.cleanPartMarks('11').ok, false);
  assert.equal(PMR.cleanPartMarks('2.5').ok, false);
  assert.equal(PMR.cleanPartMarks('-1').ok, false);
  assert.equal(PMR.cleanPartMarks('two').ok, false);
});

test('checker marks: setting (b)(ii) typed into the wording writes its own block and nothing else', () => {
  const bl = [
    T('(a) Which is heavier?', { part: 'a', marks: 1 }), A(),
    T('(b) The phone was dropped.', { part: 'b' }),
    T('(i) Explain why it broke.', { marks: 1 }), A(),
    T('(ii) Suggest a change.'), A(),
  ];
  const s = slots(bl);
  const before = PMR.partMarksView(s, 4, 2);
  assert.equal(before.state, 'partial');
  assert.equal(before.unset, 1);
  assert.equal(before.sum, 2);
  const r = PMR.setPartMarks(bl, s, 'b.ii', '2');
  assert.equal(r.ok, true);
  assert.equal(bl[5].marks, 2);
  assert.equal(bl[0].marks, 1);
  assert.equal(bl[3].marks, 1);
  assert.equal(bl[2].marks, undefined, 'the (b) stem never gets marks');
  const after = PMR.partMarksView(slots(bl), 4, 4);
  assert.equal(after.state, 'ok');
  assert.equal(after.sum, 4);
});

test('checker marks: blank clears one part, others keep theirs; a stray number is tidied away', () => {
  const bl = [T('(a) Q', { part: 'a', marks: 2 }), A({ marks: 3 }), T('(b) Q', { part: 'b', marks: 1 }), A()];
  const s = slots(bl);
  const v = PMR.partMarksView(s, 3, 6);
  assert.equal(v.stray, 3);
  const r = PMR.setPartMarks(bl, s, 'a', '');
  assert.equal(r.ok, true);
  assert.equal(bl[0].marks, undefined);
  assert.equal(bl[2].marks, 1);
  assert.equal(bl[1].marks, undefined, 'the stray mark on the answer box is taken off');
});

test('checker marks: a single unlabelled answer has one box for the whole question', () => {
  const bl = [T('Look at the set-up.'), { type: 'image', url: 'u' }, T('Explain what happens.'), A()];
  const s = slots(bl);
  assert.equal(PMR.partMarksView(s, 2, 0).state, 'unset');
  assert.equal(PMR.setPartMarks(bl, s, '', '2').ok, true);
  assert.equal(bl[2].marks, 2);
  assert.equal(PMR.partMarksView(slots(bl), 2, 2).state, 'ok');
});

test('checker marks: a part with no place is refused and counted', () => {
  const bl = [T('(a) one', { part: 'a' }), A({ part: 'b' }), A()];
  const s = slots(bl);
  assert.equal(PMR.setPartMarks(bl, s, 'b', '1').ok, false);
  assert.equal(PMR.setPartMarks(bl, s, 'z', '1').why, 'no-part');
  assert.equal(PMR.partMarksView(s, 2, 0).noPlace, 1);
});

test('checker marks: mismatch only when every part is set; paper total follows only while it agreed', () => {
  const bl = [T('(a) Q', { part: 'a', marks: 1 }), A(), T('(b) Q', { part: 'b', marks: 1 }), A()];
  assert.equal(PMR.partMarksView(slots(bl), 3, 2).state, 'mismatch');
  assert.equal(PMR.partMarksView(slots(bl), 2, 2).state, 'ok');
  assert.equal(PMR.partMarksView(slots(bl), 0, 2).state, 'ok');
  assert.equal(PMR.partMarksView([], 2, 0).state, 'none');
  assert.equal(PMR.paperTotalAfter(2, 3, 2), 3, 'agreed before → follows');
  assert.equal(PMR.paperTotalAfter(0, 1, 0), 1, 'no paper marks → takes the parts');
  assert.equal(PMR.paperTotalAfter(2, 3, 5), null, 'a hand-set total that disagreed is left alone');
  assert.equal(PMR.paperTotalAfter(0, 1, 3), null, 'the first part typed does not shrink the paper');
  assert.equal(PMR.paperTotalAfter(2, 0, 2), null, 'clearing every part leaves the paper');
  assert.equal(PMR.paperTotalAfter(19, 25, 19), PMR.PMR_MAX_MARKS);
});

test('checker marks wiring: boxes on the part headings, totals strip, header, window exports, MCQ fixed', () => {
  const blk = cut('// ── 📏 each part\'s marks beside its model answer (v1.480.0)', '// ── 🔑 keywords (v1.465.0)', 'checker marks');
  assert.match(blk, /_pmrSlots\(b\)/, 'the same slots Read marks uses');
  assert.match(blk, /PMR\.setPartMarks\(/);
  assert.match(blk, /PMR\.paperTotalAfter\(/);
  assert.match(blk, /_pkcTouch\(id, 'bank'\)/);
  assert.match(blk, /qIsMcqOnly\(bl\)/);
  assert.match(blk, /MCQ, fixed/);
  assert.doesNotMatch(blk, /saveQuestion|setDoc\(|savePaperData/, 'nothing is written until 💾 Save');
  assert.match(APP, /'Model answer'\}\$\{qMarksOf\(blk\)[^\n]*\$\{pmHtml\(blk\)\}<\/div>/);
  assert.match(APP, /Correct option students are marked against\$\{pmHtml\(blk\)\}/);
  assert.match(APP, /id="pkcPmSum"/);
  assert.match(APP, /id="pkcQMarks"/);
  assert.match(APP, /id="pkcPaperMarks"/);
  assert.match(APP, /if \(field === 'marks'\) _pkcMarksRefresh\(id\);/);
  assert.match(APP, /window\.pkcSetPartMarks = pkcSetPartMarks;/);
  assert.match(APP, /window\.pkcPartsToPaper = pkcPartsToPaper;/);
  assert.match(HTML, /\.pkc-pm-in \{/);
});

test('v1.484.0: an annotation part has a slot, on the wording before its diagram', () => {
  const bl = [
    T('(a) Complete the table below with X, Y and Z.', { part: 'a' }),
    { type: 'image', url: 'u', answerImg: 'k' },
    T('Liquids X, Y and Z were left in the sun.'),
    T('(b) Explain why.', { part: 'b' }), A(),
  ];
  const s = slots(bl);
  assert.deepEqual(s.map(x => [x.key, x.target]), [['a', 0], ['b', 3]]);
  assert.match(APP, /\|\| qIsAnnotPad\(b, bq\)\)/, '_pmrSlots in app.js counts annotation pads as answers');
});
