// ✅ Marking a submitted worksheet: ChatGPT first, then the teacher. The marks' own rules
// (online/submit-marks.js), what ChatGPT is asked and how it is read, a run that breaks off,
// and who sees what. Made-up work and a stand-in for ChatGPT.
// node --test tools/submit-mark-tests.mjs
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
const M = require('../online/submit-marks.js');
const Online = (() => { const w = {}; const ctx = vm.createContext({ window: w, console, Date }); vm.runInContext(read('online/lesson-clock.js'), ctx); vm.runInContext(read('online/portal-core.js'), ctx); return w.PolymathOnlineCore; })();
const C = await import('../submit-function/functions/core.js');
const Ai = await import('../submit-function/functions/ai.js');
const { createMarker, MARKING, isStale, day } = await import('../submit-function/functions/marker.js');
const { createService } = await import('../submit-function/functions/service.js');
const { memoryStore } = await import('./submit-memory-store.mjs');

const W = 1000, H = 1414;
const mark = (o = {}) => ({ id: 'a1', k: 'q', q: '1', v: 'wrong', got: 0, of: 1, text: 'You divided by 4. There are 5 units.', b: { x: 100, y: 400, w: 200, h: 40 }, ...o });
const cross = (a, b) => M.overlap(a, b) > 0;

/* ================= Marks ================= */
test('the server and the page have the very same marks file', () => {
  assert.equal(read('online/submit-marks.js'), read('submit-function/functions/marks.cjs'));
});
test('a tick is large: about 15 mm across on A4, three times a line of print', () => {
  assert.ok(M.TICK * 210 / 1000 >= 14 && M.TICK * 210 / 1000 <= 18);
  const [m] = M.place([mark({ v: 'right', got: 1, text: '' })], W, H, null);
  const pts = M.shapes(m).filter((s) => s.part === 't' && s.type === 'line').flatMap((s) => s.pts);
  const wide = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
  assert.ok(wide >= 60, String(wide));
  assert.ok(m.t.x > 300 && Math.abs(m.t.y - 420) < 1, 'just right of its answer, level with it');
});
test('ticks and comments find room off the writing, off each other, and inside the page', () => {
  // A page of print with its right third and the gaps between questions clear.
  const cols = 200, rows = 283, dark = (x, y) => x > 14 && x < 130 && y % 30 < 9 && y % 3 < 2;
  const ink = M.makeInk((x, y) => (dark(x, y) ? 60 : 245 - y / 10), cols, rows, W);
  const list = Array.from({ length: 9 }, (_, i) => mark({ id: 'a' + i, q: String(i + 1), v: i % 3 ? 'wrong' : 'right', got: i % 3 ? 0 : 1, text: i % 3 ? 'You said the water dried up. Say why: it gained heat and evaporated into water vapour.' : '', b: { x: 90, y: 20 + i * 150, w: 500, h: 40 } }));
  const out = M.place(list, W, H, ink), rects = [];
  for (const m of out) {
    rects.push(M.tickRect(m.t, M.labelOf(m)));
    if (m.text) rects.push(M.noteBox(m));
  }
  rects.forEach((r, i) => {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 0.5 && r.y + r.h <= H + 0.5, JSON.stringify(r));
    assert.ok(M.inkIn(ink, r) < 0.06, 'on the writing: ' + JSON.stringify(r) + M.inkIn(ink, r));
    rects.slice(i + 1).forEach((q) => assert.ok(!cross(r, q), JSON.stringify([r, q])));
  });
  for (const m of out.filter((x) => x.text)) assert.ok(Math.abs(m.n.y - m.b.y) < 200, 'a comment stays near its answer');
  assert.deepEqual(M.place(out, W, H, ink), out, 'and nothing that has a place is moved again');
  assert.ok(M.placed(out) && !M.placed(list));
});
test('a shadow is not ink, and writing on a dark photo still is', () => {
  const ink = M.makeInk((x, y) => 230 - x / 2 - (y === 50 && x > 20 && x < 40 ? 60 : 0), 200, 280, W);
  assert.equal(M.inkIn(ink, { x: 300, y: 300, w: 400, h: 400 }), 0);
  assert.ok(M.inkIn(ink, { x: 100, y: 245, w: 100, h: 15 }) > 0.2);
});
test('right, partly, wrong and the marks always agree', () => {
  const two = mark({ of: 2 });
  assert.deepEqual(['right', 'part', 'wrong', 'blank'].map((v) => { const m = M.setVerdict(two, v); return m.v + m.got; }), ['right2', 'part1', 'wrong0', 'blank0']);
  assert.deepEqual([[2, 2], [1.5, 2], [0, 2], [9, 2], [1, 0]].map(([g, o]) => { const m = M.setMarks(two, g, o); return m.v + m.got + '/' + m.of; }), ['right2/2', 'part1.5/2', 'wrong0/2', 'right2/2', 'wrong0/0']);
  assert.equal(M.setVerdict(mark({ of: 1 }), 'part').got, 0.5);
  const s = M.score([[mark({ v: 'right', got: 1 }), mark({ of: 2 }), mark({ v: 'blank', of: 3 })], [mark({ v: 'part', got: 1.5, of: 2, doubt: 'x' }), { k: 'note', text: 'hi' }], undefined]);
  assert.deepEqual(s, { got: 2.5, of: 5, blank: 1, check: 1 });
  assert.equal(M.scoreWords(s), '2.5/5');
});
test('what comes in is made safe: sizes, numbers, ids, letters', () => {
  const [a, b, c] = M.cleanMarks([mark({ id: 'x"><svg', got: 9, of: 3, text: 'a\u0000b\n\n\n\nc' + 'z'.repeat(900), t: { x: -50, y: 1e9, s: 5000 }, n: { x: 'no', y: 5, w: 5 }, evil: 1 }), mark({ v: 'maybe' }), { k: 'note', v: 'right', got: 5, of: 5, text: 'Well set out', n: { x: 1, y: 2, w: 200 } }, null, 'x'], W, H);
  assert.match(a.id, /^m0$/);
  assert.ok(a.got === 3 && a.of === 3 && a.text.length === M.MAX.text && a.text.startsWith('a b\n\nc') && !('evil' in a));
  assert.deepEqual([a.t, a.n], [{ x: 0, y: H, s: 200 }, { x: 0, y: 5, w: 120 }]);
  assert.equal(b.v, 'wrong');
  assert.deepEqual([c.v, c.got, c.of, 't' in c], ['', 0, 0, false]);
  assert.equal(new Set(M.cleanMarks([mark(), mark(), mark()], W, H).map((m) => m.id)).size, 3);
  assert.equal(M.cleanMarks(Array(500).fill(mark()), W, H).length, M.MAX.marks);
  for (const m of [a, b, c]) for (const v of Object.values(m)) assert.notEqual(v, undefined, 'Firestore takes no undefined');
});
test('words break inside their box, and are written with letters the PDF has', () => {
  const lines = M.wrap('The water gained heat from the surroundings and evaporated to become water vapour. Supercalifragilisticexpialidociousandmore', M.FONT, 240);
  assert.ok(lines.length > 3 && lines.every((l) => M.textWidth(l, M.FONT) <= 240), lines.join('|'));
  assert.equal(M.printable('CO₂ → 3 ≥ 2 “ok” ½ × 4 = 2 cm² 😀中'), 'CO2 -> 3 >= 2 "ok" ½ × 4 = 2 cm² ');
  const arial = { a: 556, W: 944, i: 222 };
  for (const [c, w] of Object.entries(arial)) assert.equal(M.textWidth(c, 1000), w);
});

/* ================= What ChatGPT is asked, and how it is read ================= */
const answer = (o = {}) => ({ number: '1', wrote: 'evaporation', correct_answer: 'evaporation', from_key: true, verdict: 'correct', marks_given: 1, marks_total: 1, why_lost: '', sure: true, look_at: '', box: [100, 200, 300, 230], ...o });
const reply = (data, more = {}) => ({ ok: true, status: 200, text: async () => JSON.stringify({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: typeof data === 'string' ? data : JSON.stringify(data) }] }], usage: { input_tokens: 10000, output_tokens: 2000 }, ...more }) });
test('the request holds the page, the key and the level, and never who the child is', () => {
  const body = Ai.pageRequest({ level: 'P5', subject: 'science', key: 'p1 | 1 | Water changes\n   ANSWER: evaporation', jpeg: Buffer.from('page'), before: Buffer.from('prev'), n: 2, total: 3 });
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-6.1-sol');
  const parts = body.input[0].content;
  assert.deepEqual(parts.map((p) => p.type), ['input_text', 'input_image', 'input_text', 'input_image']);
  assert.ok(parts[3].detail === 'original' && parts[3].image_url.endsWith(Buffer.from('page').toString('base64')));
  assert.match(parts[0].text, /REFERENCE ONLY/);
  assert.match(body.instructions, /P5 Science/); assert.match(body.instructions, /ANSWER: evaporation/); assert.match(body.instructions, /mark against the key/);
  assert.match(Ai.markSystem({ level: 'P6', subject: 'math', key: '' }), /There is no answer key/);
  const strict = (s) => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(strict); } if (s.items) strict(s.items); };
  strict(Ai.PAGE_SCHEMA); strict(Ai.KEY_SCHEMA);
  assert.match(body.instructions, /MOE syllabus for P5/); assert.match(body.instructions, /another sound method to the same answer, is still right/);
  for (const f of ['ai.js', 'marker.js']) assert.ok(!/childName|childKey|d\.email|d\.uid/.test(read('submit-function/functions/' + f)), f);
});
test('its answer becomes marks at the right place, and a doubt is passed on', () => {
  const out = Ai.marksFrom({ answers: [answer(), answer({ number: '3(a)', verdict: 'partial', marks_given: 1, marks_total: 2, why_lost: 'Say why: it gained heat.', sure: false, look_at: 'The last word is hard to read.', box: [500, 999, 0, 0] }),
    answer({ number: '4', verdict: 'correct', marks_given: 1, marks_total: 2, why_lost: 'x' }), answer({ number: '5', verdict: 'blank', marks_given: 1, why_lost: 'nothing' }), answer({ verdict: 'great' }), answer({ box: [1] }), null] }, 1414, 2000);
  assert.deepEqual(out.map((m) => [m.q, m.v, m.got, m.of, m.text]), [['1', 'right', 1, 1, ''], ['3(a)', 'part', 1, 2, 'Say why: it gained heat.'], ['4', 'right', 2, 2, ''], ['5', 'blank', 0, 1, '']]);
  assert.ok(Math.abs(out[0].b.x - 100.1) < 0.2 && Math.abs(out[0].b.y - 200 / 999 * 1414.4) < 1, JSON.stringify(out[0].b));
  assert.deepEqual(out.map((m) => !!m.doubt), [false, true, true, false], 'a verdict and marks that disagree are pointed out');
  assert.ok(out.every((m) => m.by === 'ai' && !m.t && !m.n));
});
test('a moment\'s trouble is tried again; no credit, a bad key and nonsense are not hidden', async () => {
  const ask = (answers) => { const calls = []; const ai = Ai.createAi({ apiKey: () => 'k', wait: async () => {}, fetchImpl: async (u, o) => { calls.push(JSON.parse(o.body)); const a = answers[Math.min(calls.length, answers.length) - 1]; if (a instanceof Error) throw a; return a; } }); return { ai, calls }; };
  const bad = (status, error) => ({ ok: false, status, text: async () => JSON.stringify({ error }) });
  const page = { level: 'P5', subject: 'science', key: '', jpeg: Buffer.from('x'), w: 1414, h: 2000, n: 1, total: 1 }, good = reply({ page: 'work', answers: [answer()] });
  let t = ask([bad(500, {}), bad(429, { message: 'Rate limit' }), good]);
  let paid = 0;
  assert.equal((await t.ai.markPage(page, { spent: (u) => { paid += Ai.costOf(u); } })).marks.length, 1);
  assert.equal(t.calls.length, 3); assert.ok(Math.abs(paid - 0.04) < 1e-9, String(paid));
  for (const [answers, code, calls] of [[[bad(429, { code: 'insufficient_quota', message: 'You exceeded your current quota' })], 'no-credit', 1], [[bad(401, {})], 'no-key', 1], [[bad(400, {})], 'refused-400', 1],
    [[Object.assign(new Error('x'), { name: 'TimeoutError' })], 'slow', 3], [[reply('{"page":')], 'unreadable', 3], [[reply({ page: 'work', answers: [] }, { status: 'incomplete' })], 'unreadable', 3]]) {
    t = ask(answers);
    await assert.rejects(t.ai.markPage(page), (e) => e.code === code, code);
    assert.equal(t.calls.length, calls, code);
  }
  await assert.rejects(Ai.createAi({ apiKey: () => '' }).markPage(page), (e) => e.code === 'no-key');
  t = ask([reply({ answers: [{ page: 1, number: '1', question: 'Q', answer: 'A', marks: 1 }, { answer: '' }] })]);
  assert.equal((await t.ai.readKey({ pdf: Buffer.from('%PDF-'), name: 'W', pages: 18 })).length, 3, 'a long key is read eight pages at a time');
  assert.match(t.calls[2].input[0].content[1].text, /pages 17 to 18 of 18/);
});

test('Chung GPT has its backup: the same question goes to Gemini, and no credit is not asked about again and again', async () => {
  const page = { level: 'P5', subject: 'science', key: '', jpeg: Buffer.from('PAGE'), before: Buffer.from('PREV'), w: 1414, h: 2000, n: 2, total: 2 };
  const quota = { ok: false, status: 429, text: async () => JSON.stringify({ error: { code: 'insufficient_quota' } }) };
  const gemini = (text, finishReason = 'STOP') => ({ ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hm', thought: true }, { text }] }, finishReason }], usageMetadata: { promptTokenCount: 1e6, candidatesTokenCount: 0 } }) });
  const calls = [], clock = { t: 0 };
  let google = gemini(JSON.stringify({ page: 'work', answers: [answer()] })), openai = quota;
  const ai = Ai.createAi({ apiKey: () => 'k', backupKey: () => 'g', now: () => clock.t, wait: async () => {}, fetchImpl: async (u, o) => { calls.push([u, JSON.parse(o.body), o.headers]); return /google/.test(u) ? google : openai; } });
  let paid = 0;
  const out = await ai.markPage(page, { spent: (u) => { paid += Ai.costOf(u); } });
  assert.deepEqual([out.marks.length, out.backup, paid, calls.length], [1, true, 3, 2]);
  const body = calls[1][1];
  assert.match(calls[1][0], /models\/gemini-4-neon:generateContent$/);
  assert.equal(calls[1][2]['x-goog-api-key'], 'g');
  assert.deepEqual(body.contents[0].parts.filter((p) => p.inlineData).map((p) => [p.inlineData.mimeType, Buffer.from(p.inlineData.data, 'base64').toString()]), [['image/jpeg', 'PREV'], ['image/jpeg', 'PAGE']]);
  assert.equal(body.systemInstruction.parts[0].text, calls[0][1].instructions);
  assert.match(body.contents[0].parts.at(-1).text, /"marks_given"/);
  await ai.markPage(page);
  assert.equal(calls.length, 3, 'ChatGPT rests while it has no credit');
  clock.t = 11 * 60000; openai = reply({ page: 'work', answers: [answer()] });
  assert.equal((await ai.markPage(page)).backup, false, 'and is asked first again later');
  openai = quota; google = { ok: false, status: 500, text: async () => '{}' };
  await assert.rejects(ai.markPage(page), (e) => e.code === 'no-credit', 'both down: the one that can be put right is named');
  const key = Ai.backupBody(Ai.keyRequest({ pdf: Buffer.from('%PDF-'), name: 'W' }));
  assert.equal(key.contents[0].parts[0].inlineData.mimeType, 'application/pdf');
});

/* ================= A run ================= */
const tok = (uid, email) => ({ uid, email, email_verified: true, name: uid, firebase: { sign_in_provider: 'google.com' } });
const ONE = tok('one', 'one@example.com'), OTHER = tok('other', 'o@example.com'), TEACHER = tok('t', 'chungzhikai@gmail.com');
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 2000 >> 8, 2000 & 255, 1414 >> 8, 1414 & 255, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0xff, 0xda]), Buffer.alloc(500, 7)]);
const ID = (c) => c.repeat(24);
function world({ ai = {}, key = null, auto = true, taught } = {}) {
  const clock = { t: 1_767_000_000_000 }, asked = [], logs = [], runs = [];
  const mem = memoryStore({
    async sender(t) { return { record: { status: 'approved', children: [{ name: t.uid === 'one' ? 'Ada Test' : 'Ben Test', level: 'P5', subjects: 'science' }] }, member: null }; },
    async course() { return { level: 'P5', subject: 'science', worksheetIds: ['ws1'] }; }, async worksheetName() { return 'Water'; },
    async keySource() { return key; }, now: () => clock.t, onQueued: (id) => { if (auto) runs.push(marker.mark(id)); },
  });
  const fakeAi = {
    async readKey() { asked.push('key'); return [{ page: 1, number: '1', question: 'Q', answer: 'evaporation', marks: 1 }]; },
    async markPage(p, opts) { asked.push(p.n); await opts.spent({ in: 10000, out: 2000 }); return { marks: Ai.marksFrom({ answers: [answer(), answer({ number: p.n + 'b', verdict: 'wrong', marks_given: 0, why_lost: 'Water vapour, not steam.', box: [100, 400, 500, 430], sure: p.n !== 2, look_at: 'Hard to read.' })] }, p.w, p.h), note: '', kind: 'work' }; },
    ...ai,
  };
  const marker = createMarker({ store: mem.store, ai: fakeAi, ...(taught ? { taught } : {}), now: () => clock.t, clock: () => clock.t, log: (...a) => logs.push(a) });
  const run = createService({ store: mem.store, now: () => clock.t });
  const settle = async () => { await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < runs.length; i++) await runs[i]; await new Promise((r) => setTimeout(r, 0)); if (runs.some((r) => r.seen !== true)) { runs.forEach((r) => { r.seen = true; }); await settle(); } };
  async function send(who, id, pages = 2) {
    await run(who, { action: 'start', id, courseId: 'c', worksheetId: 'ws1', child: '', pages });
    for (let n = 1; n <= pages; n++) await run(who, { action: 'page', id, n, jpeg: jpeg.toString('base64') });
    return run(who, { action: 'finish', id, pages });
  }
  return { ...mem, run, marker, clock, asked, logs, send, settle };
}
const refused = (p, code) => assert.rejects(p, (e) => { assert.equal(e.code, code); return true; });
test('what Mr Chung taught ChungGPT goes into the marking, and is never written on the page', async () => {
  const Taught = (await import('../submit-function/functions/taught.cjs')).default;
  for (const f of ['submit-function']) assert.equal(read(f + '/functions/taught.cjs'), read('trainer-function/functions/taught.cjs'), f + ': the same file as the trainer\'s');
  const lesson = 'Give no mark for evaporation when the gain of heat is not written down.', doc = { apps: {}, subjects: { science: { topics: ['Water'], off: [], markOn: ['Water'], marking: [{ text: lesson, topic: '' }], marks: [], writing: [{ text: 'WORDING', topic: '' }], pairs: [] } } };
  const his = Taught.build(doc, Taught.cleanAsk({ app: 'online', use: 'mark', subject: 'science', text: 'evaporation' }));
  const page = { level: 'P5', subject: 'science', key: 'p1 | 1 | Water\n   ANSWER: evaporation', jpeg: Buffer.from('x'), n: 1, total: 1 };
  const plain = Ai.pageRequest(page).instructions, with_ = Ai.pageRequest({ ...page, taught: his }).instructions;
  assert.equal(with_, plain + '\n\n' + his.text); assert.ok(with_.includes(lesson) && !with_.includes('WORDING')); assert.equal(Ai.pageRequest({ ...page, taught: Taught.NOTHING }).instructions, plain, 'nothing taught: the same request as before');
  const sent = []; const gpt = Ai.createAi({ apiKey: () => 'k', fetchImpl: async (_, o) => { sent.push(JSON.parse(o.body)); return reply({ page: 'work', answers: [answer({ verdict: 'wrong', marks_given: 0, why_lost: 'He says: ' + lesson })] }); } });
  const out = await gpt.markPage({ ...page, taught: his, w: 1414, h: 2000 }, {}); assert.ok(!out.marks[0].text.includes('when the gain of heat is not') && out.marks[0].text.startsWith('He says:'));
  const seen = [], w = world({ taught: { notes: async (...a) => { seen.push(a); return his; } }, ai: {} }); await w.send(ONE, ID('t'), 1); await w.settle();
  assert.deepEqual([seen.length, seen[0][0].app, seen[0][0].use, seen[0][0].subject, seen[0][1]], [1, 'online', 'mark', 'science', {}]);
});
test('sending starts the marking; the teacher sees it, the family does not until it is returned', async () => {
  const w = world({ key: { id: 'k1', ws: 'ws1', day: '2026-12-18', url: 'u', pages: 4, from: 'own' } });
  const sent = await w.send(ONE, ID('a'));
  assert.ok(!('ai' in sent.submission), 'the sender is not even told that it is being marked');
  await w.settle();
  assert.deepEqual(w.asked.map(String).sort(), ['1', '2', 'key']);
  const row = (await w.run(TEACHER, { action: 'list' })).items[0];
  assert.deepEqual([row.ai.state, row.ai.keyFrom, row.ai.keyDay, row.score, row.check, row.returned, row.marked], ['ready', 'own', '2026-12-18', { got: 2, of: 4, blank: 0 }, 1, false, false]);
  const before = (await w.run(ONE, { action: 'mine' })).items[0];
  assert.deepEqual(Object.keys(before).sort(), ['childKey', 'childName', 'courseId', 'id', 'pages', 'sentAt', 'worksheetId', 'worksheetName']);
  const pdf = async (who) => (await w.run(who, { action: 'pdf', id: ID('a') })).pdf.toString('latin1');
  assert.ok(!/ RG /.test(await pdf(ONE)) && !/steam/.test(await pdf(ONE)), 'their PDF is clean');
  assert.ok(/steam/.test(await pdf(TEACHER)), 'the teacher\'s has the marks');
  for (const action of ['marking', 'remark']) for (const who of [ONE, OTHER]) await refused(w.run(who, { action, id: ID('a') }), 'admins-only');
  for (const who of [ONE, OTHER]) {
    await refused(w.run(who, { action: 'picture', id: ID('a'), n: 1 }), 'admins-only');
    await refused(w.run(who, { action: 'save', id: ID('a'), rev: 0, pages: [{ n: 1, marks: [] }] }), 'admins-only');
    await refused(w.run(who, { action: 'release', id: ID('a'), released: true }), 'admins-only');
  }
  await w.run(TEACHER, { action: 'release', id: ID('a'), released: true });
  const after = (await w.run(ONE, { action: 'mine' })).items[0];
  assert.deepEqual([after.returned, after.score, 'ai' in after, 'check' in after, 'email' in after], [true, { got: 2, of: 4, blank: 0 }, false, false, false]);
  assert.ok(/steam/.test(await pdf(ONE)) && /\(2\/4\)/.test(await pdf(ONE)), 'now it has the marks and the score');
  await refused(w.run(OTHER, { action: 'pdf', id: ID('a') }), 'not-found');
  await w.run(TEACHER, { action: 'release', id: ID('a'), released: false });
  assert.ok(!/steam/.test(await pdf(ONE)) && !('returned' in (await w.run(ONE, { action: 'mine' })).items[0]), 'and it can be taken back');
  assert.ok(Math.abs(w.spend.get(day(w.clock.t)) - 0.08) < 1e-9);
});
test('the teacher changes anything: saved marks are what the PDF and the score use', async () => {
  const w = world();
  await w.send(ONE, ID('a')); await w.settle();
  const open = await w.run(TEACHER, { action: 'marking', id: ID('a') });
  assert.deepEqual(open.pages.map((p) => [p.n, p.w, p.h, p.marks.length]), [[1, 1414, 2000, 2], [2, 1414, 2000, 2]]);
  assert.equal(open.submission.ai.keyFrom, 'none');
  const marks = M.place(open.pages[0].marks, 1000, 1414.4, null);
  marks[1] = { ...M.setVerdict(marks[1], 'right'), text: 'Good: you named it (steam)' , doubt: '' };
  marks.push({ id: 'n1', k: 'note', text: 'See me on Friday', n: { x: 20, y: 20, w: 300 }, by: 'me' });
  const quiet = await w.run(TEACHER, { action: 'save', id: ID('a'), rev: open.rev, pages: [{ n: 1, marks: open.pages[0].marks }], quiet: true });
  assert.ok(!quiet.submission.edited, 'finding room for the marks is not an edit');
  const saved = await w.run(TEACHER, { action: 'save', id: ID('a'), rev: quiet.rev, pages: [{ n: 1, marks }] });
  assert.deepEqual([saved.submission.score, saved.submission.edited, saved.rev], [{ got: 3, of: 4, blank: 0 }, true, open.rev + 2]);
  await refused(w.run(TEACHER, { action: 'save', id: ID('a'), rev: open.rev, pages: [{ n: 1, marks: [] }] }), 'changed');
  assert.match((await w.run(TEACHER, { action: 'pdf', id: ID('a') })).pdf.toString('latin1'), /See me on Friday/);
  for (const bad of [{ pages: [] }, { pages: [{ n: 9, marks: [] }] }, { pages: [{ n: 1 }, { n: 1 }] }, { rev: -1 }, { pages: 'x' }]) await refused(w.run(TEACHER, { action: 'save', id: ID('a'), rev: saved.rev, pages: [{ n: 1, marks: [] }], ...bad }), 'bad-request');
  await w.run(TEACHER, { action: 'save', id: ID('a'), rev: saved.rev, pages: [{ n: 1, marks: [] }, { n: 2, marks: [] }] });
  await refused(w.run(TEACHER, { action: 'release', id: ID('a'), released: true }), 'nothing-marked');
});
test('what Chung GPT gave first is kept beside his changes, through a fresh marking too, and no family is told', async () => {
  const w = world();
  await w.send(ONE, ID('a')); await w.settle();
  const open = await w.run(TEACHER, { action: 'marking', id: ID('a') }), theirs = structuredClone(w.marking.get(ID('a')).get(1).marks);
  const edit = async (rev, text) => w.run(TEACHER, { action: 'save', id: ID('a'), rev, pages: [{ n: 1, marks: M.place(open.pages[0].marks, 1000, 1414.4, null).map((m, i) => (i ? { ...M.setVerdict(m, 'right'), text } : m)) }] });
  const one = await edit(open.rev, 'first thought'), two = await edit(one.rev, 'second thought');
  let first = await w.store.firstMarking(ID('a'));
  assert.deepEqual(first.map((p) => [p.run, p.n]), [[1, 1], [1, 2]]);
  assert.deepEqual(first[0].marks, theirs, 'the first marks are word for word Chung GPT\'s');
  assert.ok(w.marking.get(ID('a')).get(1).marks.some((m) => m.text === 'second thought'));
  // Marked before the first marks were kept: the first save keeps them, a later one cannot.
  w.first.clear();
  await edit(two.rev, 'third');
  assert.equal(w.first.size, 0, 'his own marks are never filed as Chung GPT\'s');
  w.items.get(ID('a')).edited = false; w.marking.get(ID('a')).get(1).marks = theirs;
  await edit(two.rev + 1, 'fourth');
  first = await w.store.firstMarking(ID('a'));
  assert.deepEqual(first.map((p) => p.marks), [theirs]);
  // Mark again: his marks are put by, and the new run has its own first marks.
  await w.run(TEACHER, { action: 'remark', id: ID('a') }); await w.settle();
  assert.ok(w.final.get(ID('a') + '/1-1').marks.some((m) => m.text === 'fourth'));
  assert.deepEqual((await w.store.firstMarking(ID('a'))).map((p) => [p.run, p.n]), [[1, 1], [2, 1], [2, 2]]);
  await w.run(TEACHER, { action: 'release', id: ID('a'), released: true });
  for (const who of [ONE, TEACHER]) for (const action of ['mine', 'list']) if (who === TEACHER || action === 'mine') assert.ok(!/first|final/.test(Object.keys((await w.run(who, { action })).items[0] || {}).join()));
});
test('a failure never loses the work: it is in the list unmarked, says why, and can be tried again', async () => {
  let broken = true;
  const w = world({ ai: { async markPage(p) { if (broken) throw new Ai.AiError('no-credit'); return { marks: Ai.marksFrom({ answers: [answer()] }, p.w, p.h), note: '' }; } } });
  await w.send(ONE, ID('a')); await w.settle();
  const row = (await w.run(TEACHER, { action: 'list' })).items[0];
  assert.deepEqual([row.ai.state, row.ai.code, row.pages], ['failed', 'no-credit', 2]);
  assert.ok((await w.run(TEACHER, { action: 'pdf', id: ID('a') })).pdf.length > 1000);
  // It can be marked by hand all the same.
  await w.run(TEACHER, { action: 'save', id: ID('a'), rev: 0, pages: [{ n: 1, marks: [{ k: 'q', v: 'right', got: 1, of: 1, t: { x: 500, y: 500, s: 72 } }] }] });
  assert.deepEqual((await w.run(TEACHER, { action: 'list' })).items[0].score, { got: 1, of: 1, blank: 0 });
  broken = false;
  await w.run(TEACHER, { action: 'remark', id: ID('a') });
  await w.settle();
  const again = (await w.run(TEACHER, { action: 'list' })).items[0];
  assert.deepEqual([again.ai.state, again.score, again.edited], ['ready', { got: 2, of: 2, blank: 0 }, false]);
});
test('one page that fails is named, and the others are marked; a bad answer key is no reason to stop', async () => {
  const w = world({ key: { id: 'k', ws: 'ws1', day: '2026-12-18', url: 'u', pages: 1, from: 'own' }, ai: {
    async readKey() { throw new Ai.AiError('unreadable'); },
    async markPage(p) { if (p.n === 2) throw new Ai.AiError('slow'); return { marks: Ai.marksFrom({ answers: [answer()] }, p.w, p.h), note: '' }; } } });
  await w.send(ONE, ID('a'), 3); await w.settle();
  const row = (await w.run(TEACHER, { action: 'list' })).items[0];
  assert.deepEqual([row.ai.state, row.ai.missed, row.ai.keyFrom, row.score.of], ['ready', [2], 'unread', 2]);
});
test('a long one that runs out of time goes on where it stopped, and the key is read once for the class', async () => {
  const w = world({ key: { id: 'k', ws: 'ws1', day: '2026-12-18', url: 'u', pages: 1, from: 'own' } });
  const slow = w.marker; void slow;
  const real = w.store.putMarking;
  w.store.putMarking = async (...a) => { w.clock.t += 60000; return real(...a); };
  await w.send(ONE, ID('a'), 16); await w.settle();
  const pagesAsked = w.asked.filter((x) => x !== 'key');
  assert.deepEqual([...pagesAsked].sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i + 1), 'every page once');
  assert.ok(w.items.get(ID('a')).ai.runs > 1, 'in more than one go');
  await w.send(OTHER, ID('b')); await w.settle();
  assert.equal(w.asked.filter((x) => x === 'key').length, 1);
});
test('a run that died is started again when the list is read, a few times and no more', async () => {
  const w = world({ auto: false });
  await w.send(ONE, ID('a'));
  const ai = () => w.items.get(ID('a')).ai;
  for (let i = 1; i <= MARKING.runs; i++) {
    assert.ok(await w.store.claimMarking(ID('a'), w.clock.t), 'run ' + i);
    assert.equal(await w.store.claimMarking(ID('a'), w.clock.t), null, 'the same event twice marks it once');
    assert.equal((await w.run(TEACHER, { action: 'list' })).items[0].ai.state, 'marking');
    w.clock.t += MARKING.staleMs + 1000;
    assert.ok(isStale(ai(), w.clock.t));
    assert.equal((await w.run(TEACHER, { action: 'list' })).items[0].ai.state, 'queued');
  }
  assert.equal(await w.store.claimMarking(ID('a'), w.clock.t), null);
  assert.deepEqual([ai().state, ai().code], ['failed', 'stopped']);
});
test('while it is being marked nothing can be saved over it; a new marking replaces the old one only then', async () => {
  const w = world();
  await w.send(ONE, ID('a')); await w.settle();
  const r = (await w.run(TEACHER, { action: 'marking', id: ID('a') })).rev;
  const wait = w.run(TEACHER, { action: 'remark', id: ID('a') });
  await wait;
  await refused(w.run(TEACHER, { action: 'save', id: ID('a'), rev: r, pages: [{ n: 1, marks: [] }] }), 'still-marking');
  await refused(w.run(TEACHER, { action: 'release', id: ID('a'), released: true }), 'still-marking');
  await w.settle();
  await w.run(TEACHER, { action: 'release', id: ID('a'), released: true });
  await refused(w.run(TEACHER, { action: 'remark', id: ID('a') }), 'returned');
});
test('there is a ceiling on what it can cost, for one account and for everybody in a day', async () => {
  const w = world();
  for (const c of 'abc') await w.send(ONE, ID(c), 40);
  await w.settle();
  const before = w.asked.length;
  await w.send(ONE, ID('d'), 1); await w.settle();
  assert.equal(w.asked.length, before, 'the 121st page waits for the teacher');
  assert.equal((await w.run(TEACHER, { action: 'list' })).items.find((x) => x.id === ID('d')).ai.code, 'account-limit');
  await w.run(TEACHER, { action: 'remark', id: ID('d') }); await w.settle();
  assert.equal(w.items.get(ID('d')).ai.state, 'ready', 'who can have it marked all the same');
  w.spend.set(day(w.clock.t), MARKING.dayUsd);
  await w.send(OTHER, ID('e'), 1); await w.settle();
  assert.equal(w.items.get(ID('e')).ai.code, 'day-limit');
  w.clock.t += 24 * 3600 * 1000;
  await w.run(TEACHER, { action: 'remark', id: ID('e') }); await w.settle();
  assert.equal(w.items.get(ID('e')).ai.state, 'ready');
});

/* ================= The answer key ================= */
test('only Ans Key\'s own key files are fetched, the newest first, as Polymath Online reads them', () => {
  const url = (ws, d, more = '') => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/pdf-annotator%2Flesson-key-' + ws + '-' + d + '.pdf?alt=media&token=01234567-89ab-cdef-0123-456789abcdef' + more;
  const doc = { answerKeys: { '2026-12-11': { url: url('w', '2026-12-11'), pages: 4, at: 5 }, '2026-12-18': { url: url('w', '2026-12-18'), pages: 6, at: { seconds: 9 } }, '2027-01-01': { url: 'https://evil.example/x.pdf?alt=media&token=01234567-89ab-cdef-0123-456789abcdef' }, bad: { url: url('w', '2026-12-18') } } };
  assert.deepEqual(C.newestKey(doc), { day: '2026-12-18', url: url('w', '2026-12-18'), pages: 6, at: 9000 });
  for (const u of [url('w', '2026-12-18'), url('w', '2026-12-18').replace('https', 'http'), url('w', '2026-12-18').replace('lesson-key-', 'secret-'), url('w', '2026-12-18').replace('firebasestorage.googleapis.com', 'firebasestorage.googleapis.com.evil.example'), url('../../w', '2026-12-18'), '', null]) {
    assert.equal(C.keyUrlOk(u), Online.answerKeysOf({ answerKeys: { '2026-12-18': { url: u } } }).length === 1, String(u));
  }
  assert.equal(C.newestKey(null), null);
});
test('the same worksheet in the class this one shares from is found as Polymath Online finds it', () => {
  const docs = { a1: { name: 'Water WS 1' }, a2: { name: 'Heat', onlineCopiedFrom: 'x2' }, b1: { name: 'water worksheet 1.pdf' }, b2: { name: 'Renamed', onlineCopiedFrom: 'a2' }, b3: { name: 'Light' } };
  const source = { id: 's', worksheetIds: ['a1', 'a2'] };
  for (const ws of ['b1', 'b2', 'b3', 'a2']) {
    const course = { id: 'c', worksheetIds: ['z', 'b1', 'b2', 'b3', 'a2'], shareFrom: 's' };
    const got = Online.shareSourceOf ? Online.shareSourceOf(course, ws, { s: source }, docs) : null;
    if (Online.shareSourceOf) assert.equal(C.sameSheet(ws, docs[ws], source.worksheetIds, docs), got ? got.ws : '', ws);
  }
  assert.equal(C.sameSheet('b2', docs.b2, ['a1', 'a2'], docs), 'a2');
});

test('units are written as a teacher writes them', () => {
  const m = Ai.marksFrom({ answers: [answer({ verdict: 'wrong', marks_given: 0, why_lost: 'Write 30 000 cm3, and 5 m2.', correct_answer: '30 000 cm3' })] }, 1414, 2000)[0];
  assert.equal(m.text, 'Write 30 000 cm³, and 5 m².'); assert.equal(m.key, '30 000 cm³');
});

test('every screen calls it Chung GPT, as every Polymath app does', () => {
  for (const f of ['online/submit-core.js', 'online/submit-work.js', 'online/submit-mark.js', 'online/index.html']) {
    const said = read(f).replace(/\/\*[\s\S]*?\*\//g, '').match(/[^'"\n]*ChatGPT[^'"\n]*/g) || [];
    assert.ok(said.every((x) => /ChatGPT could not be reached, so the Gemini backup/.test(x)), f + ': ' + said.join(' | '));
  }
  assert.match(read('online/submit-mark.js'), /Chung GPT is marking/);
});

/* ================= The function ================= */
test('only the marking trigger holds the ChatGPT key, and it starts once for each new marking', () => {
  const js = read('submit-function/functions/index.js');
  assert.match(js, /onDocumentWritten\(\s*\{ document: 'onlineSettings\/submissions\/items\/\{id\}'[^}]*secrets: \[openaiKey, geminiKey\]/);
  const web = js.slice(js.indexOf('export const onlineSubmissions = onRequest'));
  assert.ok(!/secrets/.test(web.slice(0, 400)));
  assert.match(js, /before\.turn === after\.turn/);
  assert.ok(!/logger\.\w+\([^;]*(childName|email|worksheetName|marks)/.test(js));
});
