'use strict';
// The /test diagnostic test site (diagnostic-test.js): picking questions from the /math
// and /cer banks, the student's test (no answers ever sent), saving answers with
// handwriting, marking (options and exact answers by code, the rest by a fake Chung
// GPT), the report by topic and learning objective, the parent's report link, and the
// teacher's panel (marks by hand, email, filling a /diagnostic booking), against an
// in-memory store with the same contract as diagnostic-test-store.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../diagnostic-test');
const { createHttp, hash, ShopError } = require('../service');

const ORIGIN = 'https://polymathlc.com.sg';
const NOW = Date.UTC(2026, 11, 9, 2, 0, 0);
const ADMIN_TOKEN = 'admin-token-'.padEnd(40, 'x');
const STRANGER_TOKEN = 'stranger-token-'.padEnd(40, 'x');
async function verifyIdToken(token) {
  if (token === ADMIN_TOKEN) return { email: 'chungzhikai@gmail.com', email_verified: true };
  if (token === STRANGER_TOKEN) return { email: 'someone@example.com', email_verified: true };
  throw new Error('bad token');
}
const IMG = 'https://firebasestorage.googleapis.com/v0/b/x/o/pic.png?alt=media&token=t';

// ── A small /math bank: P5 fractions, decimals, percentage, ratio; one P6; one hidden ──
function mathQ(id, extra) { return Object.assign({ id, level: 'P5', title: 'Q ' + id, blocks: [{ id: 'b1', type: 'text', content: '<p>Question ' + id + ' about $\\frac{3}{4}$ of something.</p>' }] }, extra); }
const MATH_QUESTIONS = [
  mathQ('m1', { los: ['P5.FR.2.6'], options: ['1/2', '3/4', '1', '2'] }),
  mathQ('m2', { los: ['P5.FR.2.6'], marks: 2 }),
  mathQ('m3', { los: ['P5.DEC.1.1'], options: ['0.5', '0.25', '0.75', '1.5'] }),
  mathQ('m4', { los: ['P5.DEC.1.1'], marks: 3, blocks: [{ type: 'text', content: 'Find the total cost.' }, { type: 'image', url: IMG }] }),
  mathQ('m5', { los: ['P5.PCT.1.1'], marks: 2 }),
  mathQ('m6', { los: ['P5.PCT.1.1'], options: ['10%', '20%', '30%', '40%'] }),
  mathQ('m7', { topic: 'Ratio', marks: 2 }),
  mathQ('m8', { topic: 'Ratio', options: ['1:2', '2:3', '3:4', '4:5'] }),
  mathQ('m9', { level: 'P6', topic: 'Algebra', marks: 2 }),
  mathQ('m10', { holdBack: true, marks: 2 }),
  mathQ('m11', { marks: 2, blocks: [{ type: 'image', url: 'data:image/png;base64,AAAA' }] }),
  mathQ('m12', { marks: 2 })                                            // no key at all: never served
];
const MATH_KEYS = {
  m1: { correctOption: 1 }, m2: { expected: '3/4' }, m3: { correctOption: 2 }, m4: { expected: '$12.50', markingGuide: 'M1 for 5 x 2.50' },
  m5: { expected: '25%' }, m6: { correctOption: 1 }, m7: { expected: '2 : 3', markingGuide: 'Units method' }, m8: { correctOption: 1 },
  m9: { expected: '4n' }, m10: { expected: '1' }, m11: { expected: '2' }
};
// ── A small /cer bank: P4 heat and light ──
const CER_QUESTIONS = [
  { id: 'c1', topic: 'Heat', los: ['heat-gain'], blocks: [{ type: 'text', content: 'Which is a good conductor of heat?' },
    { type: 'mcq', options: [{ id: 'a', text: 'Wood' }, { id: 'b', text: 'Metal' }, { id: 'c', text: 'Plastic' }, { id: 'd', text: 'Air' }], correctId: 'b' }] },
  { id: 'c2', topic: 'Heat', blocks: [{ type: 'text', content: 'Ali put a metal spoon in hot water.' }, { type: 'image', url: IMG },
    { type: 'text', part: 'a', content: 'Why did the spoon become hot?' },
    { type: 'answer', part: 'a', marks: 2, claim: 'The spoon gained heat', evidence: 'It was in hot water', reasoning: 'Metal is a good conductor of heat' }] },
  { id: 'c3', topic: 'Light', blocks: [{ type: 'text', content: 'Which object is opaque?' },
    { type: 'mcq', options: [{ id: 'a', text: 'Glass' }, { id: 'b', text: 'Clear plastic' }, { id: 'c', text: 'Wood' }, { id: 'd', text: 'Water' }], correctId: 'c' }] },
  { id: 'c4', topic: 'Light', blocks: [{ type: 'text', content: 'Explain how a shadow is formed.' }, { type: 'plainanswer', marks: 2, content: 'An opaque object blocks light.' }] },
  { id: 'c5', topic: 'Light', blocks: [{ type: 'text', content: 'Name a source of light.' }, { type: 'plainanswer', content: 'The Sun' }] },
  { id: 'c6', topic: 'Heat', blocks: [{ type: 'text', content: 'What is temperature?' }, { type: 'plainanswer', content: 'How hot or cold something is' }] },
  { id: 'c7', topic: 'Forces', blocks: [{ type: 'text', content: 'P6 forces' }, { type: 'plainanswer', content: 'x' }] },
  { id: 'c8', topic: 'Heat', holdBack: true, blocks: [{ type: 'text', content: 'held' }, { type: 'plainanswer', content: 'x' }] }
];
const BOOKINGS = { DG1234: { kind: 'diagnostic', childName: 'Ryan Tan', parentName: 'Mrs Tan', email: 'mum@example.com', subject: 'Math', level: 'Primary 5', diagnosticDate: '2026-12-12', sessionLabel: 'Sat 12 Dec', status: 'confirmed' } };

function fakeStore() {
  const tests = new Map(), answers = new Map(), limits = new Map(), mail = new Map(), bookings = JSON.parse(JSON.stringify(BOOKINGS));
  const clone = v => JSON.parse(JSON.stringify(v));
  return {
    tests, answers, limits, mail, bookings, bankLoads: 0,
    async loadMathBank() { this.bankLoads++; return { questions: clone(MATH_QUESTIONS), keys: clone(MATH_KEYS) }; },
    async loadCerBank() { this.bankLoads++; return { questions: clone(CER_QUESTIONS), topicLevels: {}, objectives: null }; },
    async getTest(code) { const t = tests.get(code); return t ? clone(t) : null; },
    async updateTest(code, data) { if (!tests.has(code)) throw new Error('missing'); Object.assign(tests.get(code), clone(data)); },
    async listTests() { return [...tests.values()].map(clone); },
    async createTest(generate, build) {
      for (let i = 0; i < 8; i++) { const code = generate(); if (tests.has(code)) continue; const r = build(code); tests.set(code, clone(r)); return r; }
      throw new ShopError(503, 'code-clash');
    },
    async deleteTest(code) { tests.delete(code); answers.delete(code); },
    async claimMarking(code, at, staleMs) {
      const t = tests.get(code);
      if (!t) return false;
      if (t.status === 'marking' && at - (t.markingAt || 0) < staleMs) return false;
      if (t.status !== 'started' && t.status !== 'marking') return false;
      Object.assign(t, { status: 'marking', markingAt: at, submittedAt: at });
      return true;
    },
    async getAnswers(code) { return clone(answers.get(code) || {}); },
    async saveAnswer(code, n, data) { const a = answers.get(code) || {}; a[String(n)] = clone(data); answers.set(code, a); },
    async sendMail(id, message, code, fields) { mail.set(id, message); Object.assign(tests.get(code), fields); },
    async listDiagnosticBookings() { return Object.entries(bookings).map(([code, b]) => Object.assign({ code }, b)); },
    async getBooking(code) { return bookings[code] ? clone(bookings[code]) : null; },
    async saveBookingDraft(code, draft, link) { Object.assign(bookings[code], { diagnosticReport: clone(draft), diagnosticTest: link }); },
    async countAttempts(quotas, errorCode) {
      const counts = quotas.map(q => limits.get(q.id) || 0);
      if (counts.some((c, i) => c >= quotas[i].maximum)) throw new ShopError(429, errorCode);
      quotas.forEach((q, i) => limits.set(q.id, counts[i] + 1));
    }
  };
}

// Chung GPT: marks every written answer 1 mark short of full unless it says "perfect",
// files it under the first objective it was offered, and writes the summary.
function fakeAi({ failOn = null } = {}) {
  const calls = [];
  return {
    calls,
    async ask(prompt, options) {
      calls.push({ prompt, options });
      if (failOn && prompt.includes(failOn)) throw Object.assign(new Error('busy'), { code: 'busy' });
      if (options.system && options.system.includes('writing to a parent')) return { summary: 'Ryan did well in fractions. Ratio needs work.', next: ['Practise ratio', 'Redo Q7', 'Read questions carefully'] };
      const marks = Number(/Marks available: (\d+)/.exec(prompt)[1]);
      const list = prompt.split('SYLLABUS LIST (id — objective):\n')[1] || '';
      const firstId = (list.split('\n')[0] || '').split(' — ')[0];
      const perfect = /perfect/.test(prompt);
      return { score: perfect ? marks : Math.max(0, marks - 1), outOf: marks, verdict: perfect ? 'correct' : 'partial', read: 'the pupil wrote something',
        feedback: 'Good try!', mistake: perfect ? '' : 'Forgot the units', lo: firstId };
    }
  };
}

function harness({ store = fakeStore(), ai = fakeAi() } = {}) {
  let clock = NOW, seq = 0, keys = 0;
  const logs = [];
  const service = D.createDiagnosticTestService({ store, http: createHttp(c => logs.push(c)), hashIp: hash, ai, verifyIdToken,
    now: () => clock, random: max => (seq++ * 7 + 3) % max, randomKey: () => ('r' + (keys++)).padEnd(22, 'K'), report: c => logs.push(c) });
  const response = () => ({ headers: {}, statusCode: 200,
    set(k, v) { this.headers[k.toLowerCase()] = v; return this; }, status(c) { this.statusCode = c; return this; },
    json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } });
  async function post(handler, body, { headers = {}, ip = '192.0.2.60' } = {}) {
    const all = { origin: ORIGIN, 'content-type': 'application/json', ...headers };
    const req = { method: 'POST', body, ip, get: name => all[name.toLowerCase()] };
    const res = response();
    await service[handler](req, res);
    return res;
  }
  return {
    store, ai, logs,
    call: (body, opts) => post('diagnosticTest', body, opts),
    admin: (body, token = ADMIN_TOKEN) => post('diagnosticTestAdmin', body, { headers: { authorization: 'Bearer ' + token } }),
    advance: ms => { clock += ms; }
  };
}
async function newTest(h, extra = {}) {
  const r = await h.admin(Object.assign({ action: 'create', name: 'Ryan Tan', subject: 'math', level: 'P5', count: 8, minutes: 0, parentEmail: 'Mum@Example.com', bookingCode: 'DG1234' }, extra));
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r.body;
}

test('codes and number reading', () => {
  const code = D.newTestCode(() => 0);
  assert.equal(code, 'AAAAAA');
  assert.equal(D.normalCode('abc-def'), 'ABCDEF');
  assert.equal(D.normalCode('ab1-def'), '');           // 1 is not in the alphabet
  assert.equal(D.showCode('ABCDEF'), 'ABC-DEF');
  assert.equal(D.readNumber('3/4'), 0.75);
  assert.equal(D.readNumber('1 1/2'), 1.5);
  assert.equal(D.readNumber('$1,250'), 1250);
  assert.equal(D.readNumber('25%'), 0.25);
  assert.equal(D.readNumber('12 cm'), 12);
  assert.equal(D.readNumber('Ans: 40'), 40);
  assert.equal(D.readNumber('about 4'), null);
});

test('maths bank questions: level, objectives, answers kept out of the view', () => {
  assert.equal(D.mathLevel({ level: 'P5' }), 5);
  assert.equal(D.mathLevel({ level: 'P4', los: ['P5.FR.2.6'] }), 5);
  assert.equal(D.mathLevel({ level: 'Secondary 1' }), 99);
  const mcq = D.mathItem(MATH_QUESTIONS[0], MATH_KEYS.m1);
  assert.equal(mcq.kind, 'mcq');
  assert.equal(mcq.key.option, 2);
  assert.equal(mcq.topic, 'Fractions');
  assert.equal(mcq.los[0].id, 'P5.FR.2.6');
  assert.match(mcq.los[0].text, /word problems/);
  assert.match(mcq.view.blocks[0].text, /3\/4/);
  assert.ok(!JSON.stringify(mcq.view).includes('correctOption'));
  const open = D.mathItem(MATH_QUESTIONS[3], MATH_KEYS.m4);
  assert.equal(open.kind, 'open');
  assert.equal(open.marks, 3);
  assert.equal(open.key.expected, '$12.50');
  assert.ok(!JSON.stringify(open.view).includes('12.50'));
  assert.equal(D.mathItem(MATH_QUESTIONS[10], MATH_KEYS.m11), null, 'a data: picture cannot be shown');
  assert.equal(D.mathItem(MATH_QUESTIONS[11], undefined), null, 'no key, nothing to mark against');
  assert.equal(D.mathServable(MATH_QUESTIONS[9], NOW), false);
});

test('science bank questions: MCQ and CER answers, answer boxes, objectives', () => {
  const list = D.scienceObjectiveList(null);
  assert.ok(list.length > 50);
  const mcq = D.cerItem(CER_QUESTIONS[0], list, {});
  assert.equal(mcq.kind, 'mcq');
  assert.equal(mcq.key.option, 2);
  assert.equal(mcq.view.options.length, 4);
  assert.equal(mcq.marks, 2);
  const open = D.cerItem(CER_QUESTIONS[1], list, {});
  assert.equal(open.kind, 'open');
  assert.deepEqual(open.view.boxes, [{ part: '(a)', marks: 2 }]);
  assert.ok(!JSON.stringify(open.view).includes('conductor'), 'the model answer stays out of the view');
  assert.match(D.keyText(open), /good conductor of heat/);
  assert.equal(D.cerLevel(CER_QUESTIONS[1], D.CER_TOPIC_LEVELS), 'P4');
});

test('questions are spread over every topic, options first', () => {
  const items = MATH_QUESTIONS.slice(0, 8).map(q => D.mathItem(q, MATH_KEYS[q.id]));
  let s = 0;
  const picked = D.pickQuestions(items, { count: 4, random: max => (s++ * 5 + 1) % max });
  assert.equal(picked.length, 4);
  assert.equal(new Set(picked.map(p => p.topic)).size, 4, 'four topics, one each');
  const kinds = picked.map(p => p.kind);
  assert.deepEqual(kinds, kinds.slice().sort((a, b) => (a === b ? 0 : a === 'mcq' ? -1 : 1)));
  assert.deepEqual(D.poolSummary(items).map(r => r.topic), ['Fractions', 'Decimals', 'Percentage', 'Ratio']);
});

test('only the teacher sets up tests', async () => {
  const h = harness();
  assert.equal((await h.admin({ action: 'load' }, STRANGER_TOKEN)).statusCode, 403);
  assert.equal((await h.admin({ action: 'load' }, 'nope'.padEnd(30, 'y'))).statusCode, 401);
  const load = await h.admin({ action: 'load' });
  assert.equal(load.statusCode, 200);
  assert.equal(load.body.bookings[0].code, 'DG1234');
  const pool = await h.admin({ action: 'pool', subject: 'math', level: 'P5' });
  assert.equal(pool.body.total, 8);
  const p6 = await h.admin({ action: 'pool', subject: 'math', level: 'P6', earlier: true });
  assert.equal(p6.body.total, 9, 'P6 and the level below');
  const bad = await h.admin({ action: 'create', name: 'X', subject: 'science', level: 'P1', count: 8 });
  assert.equal(bad.body.error, 'invalid-level');
  const few = await h.admin({ action: 'create', name: 'X', subject: 'math', level: 'P2', count: 8 });
  assert.equal(few.statusCode, 409);
  assert.equal(few.body.error, 'not-enough-questions');
});

test('a maths test from set-up to report', async () => {
  const h = harness();
  const made = await newTest(h);
  const code = made.test.show;
  assert.match(code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.equal(made.test.count, 8);
  assert.equal(made.report.questions.length, 8);
  assert.ok(made.report.questions.every(q => q.key), 'the teacher sees the answers');
  assert.match(made.test.link, /\/test\/\?c=/);

  // The student opens it: questions, never answers.
  const opened = await h.call({ action: 'open', code: code.toLowerCase() });
  assert.equal(opened.statusCode, 200, JSON.stringify(opened.body));
  assert.equal(opened.body.test.student.name, 'Ryan Tan');
  assert.equal(opened.body.questions.length, 8);
  const text = JSON.stringify(opened.body);
  for (const word of ['correctOption', 'expected', 'markingGuide', '12.50', '"key"', 'reportKey']) assert.ok(!text.includes(word), word + ' leaked');
  assert.equal((await h.call({ action: 'save', code, n: 1, answer: { choice: 1 } })).body.error, 'not-started');

  const started = await h.call({ action: 'start', code });
  assert.equal(started.body.test.status, 'started');
  const qs = started.body.questions;
  const test = h.store.tests.get(D.normalCode(code));
  // Answer: every MCQ right, the exact-answer question exactly, the rest by hand.
  for (const q of qs) {
    const item = test.questions[q.n - 1];
    let answer;
    if (q.kind === 'mcq') answer = { choice: item.key.option };
    else if (item.id === 'm2') answer = { texts: ['0.75'] };
    else if (item.id === 'm5') answer = { texts: [''] };                       // left blank
    else answer = { texts: ['my answer'], strokes: { pad: '[{"t":"pen","p":[[0.1,0.1,0.5]]}]' }, inks: { pad: 'QUJD' } };
    const r = await h.call({ action: 'save', code, n: q.n, answer });
    assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  }
  // Saved work comes back (without the pictures) when the page is reopened.
  const again = await h.call({ action: 'open', code });
  const inked = Object.values(again.body.answers).find(a => a.strokes && a.strokes.pad);
  assert.ok(inked && !inked.inks);

  const done = await h.call({ action: 'submit', code });
  assert.equal(done.statusCode, 200, JSON.stringify(done.body));
  const rep = done.body.report;
  assert.ok(rep, 'shown to the student at the end');
  const nums = rep.numbers;
  assert.equal(nums.marked, 8);
  assert.equal(nums.pending.length, 0);
  // Topics in syllabus order, objectives named from Study Buddy's syllabus list.
  assert.deepEqual(nums.topics.map(t => t.topic).slice(0, 3), ['Fractions', 'Decimals', 'Percentage']);
  assert.ok(nums.objectives.some(o => o.id === 'P5.FR.2.6' && /word problems/.test(o.text)));
  const total = nums.topics.reduce((s, t) => s + t.total, 0);
  assert.equal(total, nums.total);
  assert.equal(rep.summary, 'Ryan did well in fractions. Ratio needs work.');
  assert.equal(rep.next.length, 3);
  const byId = id => rep.questions[test.questions.findIndex(q => q.id === id)];
  assert.equal(byId('m2').result.verdict, 'correct', '0.75 = 3/4 without asking the AI');
  assert.equal(byId('m2').result.by, 'key');
  assert.equal(byId('m5').result.verdict, 'blank');
  assert.equal(byId('m1').result.verdict, 'correct');
  assert.equal(byId('m7').result.verdict, 'partial');
  assert.equal(byId('m7').result.mistake, undefined, 'the teacher\'s note on the mistake is not shown to the student');
  // The ratio question had no objective of its own; the marker filed it.
  assert.ok(nums.objectives.some(o => /^P[45]\./.test(o.id) && o.questions.includes(test.questions.findIndex(q => q.id === 'm7') + 1)));
  // Handwriting went to the marker as a picture.
  const markCall = h.ai.calls.find(c => /Ratio/.test(c.prompt) && c.options.images);
  assert.ok(markCall.options.images.some(i => i.data === 'QUJD'));
  // No AI for options, blanks or exact answers: 2 written answers + the summary.
  assert.equal(h.ai.calls.length, 3);

  // Saving after the end is refused; opening again shows the report.
  assert.equal((await h.call({ action: 'save', code, n: 1, answer: { choice: 2 } })).body.error, 'test-finished');
  assert.ok((await h.call({ action: 'open', code })).body.report);

  // The parent's link.
  const t = h.store.tests.get(D.normalCode(code));
  const parent = await h.call({ action: 'report', code: t.code, key: t.reportKey });
  assert.equal(parent.statusCode, 200);
  assert.equal(parent.body.report.numbers.got, nums.got);
  assert.equal((await h.call({ action: 'report', code: t.code, key: 'x'.repeat(22) })).statusCode, 404);

  // The teacher: a mark by hand, a note, the email, and the /diagnostic booking.
  const n7 = test.questions.findIndex(q => q.id === 'm7') + 1;
  const fixed = await h.admin({ action: 'setMark', code, n: n7, score: 2, feedback: 'Checked by Mr Chung' });
  assert.equal(fixed.statusCode, 200, JSON.stringify(fixed.body));
  assert.equal(fixed.body.report.numbers.got, nums.got + 1);
  assert.equal(fixed.body.report.questions[n7 - 1].result.by, 'teacher');
  const noted = await h.admin({ action: 'note', code, note: 'Ryan worked carefully.', showReport: true });
  assert.equal(noted.body.report.note, 'Ryan worked carefully.');
  const sent = await h.admin({ action: 'email', code, to: '' });
  assert.equal(sent.statusCode, 200, JSON.stringify(sent.body));
  const message = [...h.store.mail.values()][0];
  assert.deepEqual(message.to, ['mum@example.com']);
  assert.match(message.from, /admin@polymathlc\.com\.sg/);
  assert.match(message.message.html, /Fractions/);
  assert.match(message.message.html, /\/test\/\?r=/);
  assert.equal((await h.admin({ action: 'email', code, to: '' })).statusCode, 429, 'not twice in a minute');
  const diag = await h.admin({ action: 'diagnostic', code, bookingCode: 'DG1234' });
  assert.equal(diag.statusCode, 200, JSON.stringify(diag.body));
  const draft = h.store.bookings.DG1234.diagnosticReport;
  assert.equal(draft.subject, 'Math');
  assert.equal(draft.level, 'Primary 5');
  assert.ok(draft.topics.length >= 3 && draft.topics.every(t => t.name && typeof t.score === 'number' && t.max > 0));
  // The teacher's view of the handwriting, one question at a time.
  const n3 = qs.find(q => q.kind === 'open' && test.questions[q.n - 1].id !== 'm2' && test.questions[q.n - 1].id !== 'm5').n;
  const ink = await h.admin({ action: 'ink', code, n: n3 });
  assert.equal(ink.body.inks.pad, 'QUJD');
  assert.ok(!JSON.stringify((await h.admin({ action: 'get', code })).body).includes('QUJD'), 'get never carries the pictures');
});

test('a science test, a time limit, and marking that fails', async () => {
  const h = harness({ ai: fakeAi({ failOn: 'Explain how a shadow' }) });
  const made = await newTest(h, { subject: 'science', level: 'P4', count: 6, minutes: 30, bookingCode: '', parentEmail: '' });
  const code = made.test.show;
  const s = await h.call({ action: 'start', code });
  assert.ok(s.body.timeLeftMs === 30 * 60000);
  const test = h.store.tests.get(D.normalCode(code));
  assert.equal(test.questions.length, 6);
  assert.ok(test.questions.every(q => ['Heat', 'Light'].includes(q.topic)), 'P4 only');
  for (const q of s.body.questions) {
    const item = test.questions[q.n - 1];
    const answer = q.kind === 'mcq' ? { choice: 1 } : { texts: item.view.boxes.map(() => 'perfect answer') };
    await h.call({ action: 'save', code, n: q.n, answer });
  }
  h.advance(34 * 60000);
  assert.equal((await h.call({ action: 'save', code, n: 1, answer: { choice: 2 } })).body.error, 'time-up');
  const done = await h.call({ action: 'submit', code });
  assert.equal(done.statusCode, 200, JSON.stringify(done.body));
  const nums = done.body.report.numbers;
  const shadow = done.body.report.questions.find(q => q.view.blocks.some(b => /shadow/.test(b.text || '')));
  assert.equal(shadow.result.verdict, 'unmarked');
  assert.deepEqual(nums.pending, [shadow.n]);
  // Heat objectives come from the CER 🎯 list (the seed when none is saved).
  assert.ok(nums.objectives.some(o => o.id === 'heat-gain' || /heat/i.test(o.text)));
  // The teacher marks it again once Chung GPT is back.
  h.ai.calls.length = 0;
  const h2 = h; // same store
  h2.ai.ask = fakeAi().ask.bind({ calls: h.ai.calls });
  const again = await h.admin({ action: 'remark', code, n: shadow.n });
  assert.equal(again.statusCode, 200, JSON.stringify(again.body));
  assert.equal(again.body.report.numbers.pending.length, 0);
});

test('wrong codes are limited, big bodies refused, nothing outside the site', async () => {
  const h = harness();
  for (let i = 0; i < D.LIMITS.wrongPerIpHour; i++) assert.equal((await h.call({ action: 'open', code: 'ZZZ-ZZZ' })).statusCode, 404);
  assert.equal((await h.call({ action: 'open', code: 'ZZZ-ZZZ' })).statusCode, 429);
  const other = await h.call({ action: 'open', code: 'abc' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(other.statusCode, 403);
  const big = await h.call({ action: 'save', code: 'ABCDEF', n: 1, answer: { texts: ['x'.repeat(D.LIMITS.bodyBytes)] } });
  assert.equal(big.statusCode, 413);
  const unknown = await h.call({ action: 'grade' });
  assert.equal(unknown.statusCode, 400);
});

test('answers are cleaned: oversize ink dropped, unknown options ignored', () => {
  const item = { kind: 'mcq', view: { options: [{}, {}, {}, {}] } };
  assert.equal(D.cleanAnswer({ choice: 9 }, item).choice, null);
  assert.equal(D.cleanAnswer({ choice: 3 }, item).choice, 3);
  const open = { kind: 'open', view: { boxes: [{ part: '(a)' }, { part: '(b)' }] } };
  const a = D.cleanAnswer({ texts: ['one', 'two', 'three'], inks: { pad: 'A'.repeat(D.LIMITS.inkChars + 4), img0: 'QUJD', evil: 'QUJD' }, strokes: { pad: '<b>' } }, open);
  assert.deepEqual(a.texts, ['one', 'two']);
  assert.deepEqual(Object.keys(a.inks), ['img0']);
  assert.deepEqual(a.strokes, {});
});

test('the report adds up by topic and objective', () => {
  const t = { subject: 'math', level: 'P5', student: { name: 'Ryan' }, questions: [
    { topic: 'Fractions', topicOrder: 1, marks: 2, los: [{ id: 'P5.FR.2.6', text: 'fraction word problems', topic: 'Fractions', order: 1 }] },
    { topic: 'Fractions', topicOrder: 1, marks: 2, los: [] },
    { topic: 'Ratio', topicOrder: 5, marks: 4, los: [] }] };
  const r = D.buildReport(t, { 1: { score: 2, outOf: 2, verdict: 'correct' }, 2: { score: 1, outOf: 2, verdict: 'partial' }, 3: { score: 1, outOf: 4, verdict: 'partial' } });
  assert.equal(r.got, 4); assert.equal(r.total, 8); assert.equal(r.pct, 50); assert.equal(r.band, 'developing');
  assert.deepEqual(r.topics.map(x => [x.topic, x.got, x.total, x.band]), [['Fractions', 3, 4, 'strong'], ['Ratio', 1, 4, 'needs']]);
  assert.deepEqual(r.strengths, ['Fractions']);
  assert.deepEqual(r.focus, ['Ratio']);
  assert.equal(r.objectives.length, 3);
  assert.match(D.fallbackSummary(t, r), /Ryan scored 4 out of 8/);
});
