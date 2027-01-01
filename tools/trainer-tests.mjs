// 🧠 ChungGPT trainer: the function's rules and steps, with nothing real behind them.
//   node --test tools/trainer-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as Core from '../trainer-function/functions/core.js';
import { partsOf, partWords, plain, pictureType, pictureUrl } from '../trainer-function/functions/bank.js';
import * as Ai from '../trainer-function/functions/ai.js';
import { createService } from '../trainer-function/functions/service.js';
import { SELF_TEST_BANK } from '../trainer-function/functions/selftest-bank.js';
import { memoryStore, madeUpAi } from './trainer-memory-store.mjs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const DAY = 86400000;
function setup({ bank = SELF_TEST_BANK, at = Date.UTC(2027, 0, 5), random, ai = madeUpAi(), model, store = memoryStore(bank) } = {}) {
  const clock = { at };
  const run = createService({ store, makeAi: ai, ...(model ? { model } : {}), objectives: JSON.parse(read('trainer-function/functions/science-objectives.json')).objectives, now: () => clock.at++, random: random || (() => 0.3), wait: async () => {},
    fetchImpl: async () => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]), { headers: { 'content-type': 'application/octet-stream' } }) });
  return { store, run, clock, log: ai.log, go: (action, more = {}) => run({ action, ...more }) };
}
/** A whole round, marked with `his`. */
async function round(t, his = [2, 1, 0], { edit = 'The water in the towel gained heat and evaporated.', why = 'name the heat' } = {}) {
  let r = (await t.go('next')).round;
  if (r.stage === 'answer') r = (await t.go('answer', { id: r.id, text: edit, why })).round;
  if (r.stage === 'lesson') r = (await t.go('lesson', { id: r.id, lessons: r.proposed.lessons.map((l) => ({ i: l.i, keep: true })) })).round;
  r = (await t.go('marks', { id: r.id, marks: his })).round;
  if (r.stage === 'compare') r = (await t.go('why', { id: r.id, whys: ['', '', ''] })).round;
  if (r.stage === 'lesson2') r = (await t.go('lesson', { id: r.id, lessons: r.proposed.lessons.map((l) => ({ i: l.i, keep: true })) })).round;
  return r;
}

test('only his verified account comes in; the other admins do not', () => {
  const t = (email, email_verified = true, more = {}) => Core.whoIs({ uid: 'u', email, email_verified, ...more });
  assert.equal(t('chungzhikai@gmail.com'), 'owner'); assert.equal(t('ChungZhiKai@Gmail.com'), 'owner');
  for (const e of ['elsielcr@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg', 'vanessachan@polymathlc.com.sg', 'chungzhikai@gmail.com.sg', 'xchungzhikai@gmail.com', '']) assert.equal(t(e), '', e);
  assert.equal(t('chungzhikai@gmail.com', false), ''); assert.equal(Core.whoIs(null), '');
  assert.equal(Core.whoIs({ uid: Core.SELF_TEST_UID }), ''); assert.equal(Core.whoIs({ uid: 'u', chungTrainerSelfTest: true }), '');
  assert.equal(Core.whoIs({ uid: Core.SELF_TEST_UID, chungTrainerSelfTest: true }), 'selftest');
  assert.ok(Core.originAllowed('https://polymathlc.com.sg') && !Core.originAllowed('https://polymathlc.com.sg.evil.com'));
});

test('scores: the same mark, close, far, and full marks for an answer worth nothing', () => {
  assert.equal(Core.score(2, 2, 2), 1); assert.equal(Core.score(1.5, 2, 2), 0.5); assert.equal(Core.score(1, 2, 2), 0); assert.equal(Core.score(2, 0, 2), -1); assert.equal(Core.score(3, 4, 4), 0.5);
  assert.deepEqual(Core.tally([{ ai: 2, his: 2, max: 2 }, { ai: 2, his: 1, max: 2 }, { ai: 0, his: 1, max: 2 }, { ai: 1, his: 1, max: 2 }]), { n: 4, same: 50, points: 50, kind: 25, strict: 25 });
  assert.equal(Core.cleanMark('1.5', 2), 1.5); for (const v of [3, -1, 0.3, '', null, 'x', true]) assert.throws(() => Core.cleanMark(v, 2));
  assert.deepEqual(Core.settle([{ mark: 1, reason: 'a' }, { mark: 2, reason: 'b' }, { mark: 2, reason: 'c' }]), { mark: 2, reason: 'b', sure: false, reads: [1, 2, 2] });
  assert.equal(Core.settle([{ mark: 1, reason: '', sure: true }, { mark: 1, reason: '', sure: true }]).sure, true);
});

test('about one question in four is hidden, always the same ones', () => {
  const ids = Array.from({ length: 4000 }, (_, i) => 'q' + i), h = ids.filter(Core.isHidden).length;
  assert.ok(h > 880 && h < 1120, String(h)); assert.ok(ids.every((x) => Core.isHidden(x) === Core.isHidden(x)));
  const bank = ids.map((qid) => ({ qid, key: qid + '.0', topic: 'T' + (qid.length % 3) }));
  for (let i = 0; i < 50; i++) { assert.ok(!Core.isHidden(Core.pickPart(bank, 'learn').qid)); assert.ok(Core.isHidden(Core.pickPart(bank, 'test').qid)); }
  assert.deepEqual([0, 1, 2, 3, 4, 7].map((n) => Core.roundKind(n, bank)), ['learn', 'learn', 'learn', 'test', 'learn', 'test']);
});

test('the next question leans to what he has marked least and where the marks differ', () => {
  const bank = Array.from({ length: 400 }, (_, i) => ({ qid: 'z' + i, key: 'z' + i + '.0', topic: i % 2 ? 'Heat' : 'Light' })), got = { Heat: 0, Light: 0 };
  for (let i = 0; i < 600; i++) got[Core.pickPart(bank, 'learn', { byTopic: { Heat: { n: 30, same: 95 }, Light: { n: 30, same: 40 } } }).topic]++;
  assert.ok(got.Light > got.Heat * 2.5, JSON.stringify(got));
  const used = new Set(bank.slice(1).map((p) => p.key)); const last = bank.find((p) => !Core.isHidden(p.qid));
  assert.equal(Core.pickPart(bank, 'learn', { used: new Set(bank.filter((p) => p !== last).map((p) => p.key)) }), last); assert.ok(used.size);
});

test('the memory finds the most alike answers', () => {
  const items = [{ t: 'The bulb does not light because the circuit is open' }, { t: 'Water vapour lost heat and condensed on the cold glass' }, { t: 'The towel dried as water gained heat and evaporated' }];
  assert.equal(Core.nearest('droplets formed when warm vapour condenses on the cooler mirror', items, (x) => x.t, 2)[0].item, items[1]);
  assert.equal(Core.nearest('open circuit, no current, bulb', items, (x) => x.t, 1)[0].item, items[0]);
  assert.deepEqual(Core.nearest('xylophone', items, (x) => x.t, 3), []);
});

test('the bank: open-ended parts, as the CER app shows them', () => {
  const q = { topic: 'Heat', blocks: [
    { type: 'text', content: '<p>Ali poured hot water into a cup.&nbsp;</p>' }, { type: 'image', url: 'https://x.test/a.png', caption: 'The cup' },
    { type: 'table', rows: [{ c: ['Time', 'Temperature'] }, { c: ['0', { text: '90' }] }] },
    { type: 'text', part: 'a', content: 'What was the temperature at the start? [1]' }, { type: 'plainanswer', content: '90 °C' },
    { type: 'text', part: 'b', content: '<p>Explain why the water cooled. [2]</p>' }, { type: 'openLines', lines: 4 }, { type: 'answer', claim: 'It lost heat.', evidence: '', reasoning: 'The hot water lost heat to the cooler surroundings.' },
    { type: 'text', part: 'c', content: 'Draw an arrow to show the flow of heat.' }, { type: 'plainanswer', content: 'An arrow from the water to the surrounding air, pointing outwards.' },
    { type: 'text', part: 'd', content: 'Which is hotter at the end?' }, { type: 'mcq', options: [] },
    { type: 'text', part: 'e', content: 'Suggest one way to keep the water hot for longer.' }, { type: 'plainanswer', content: 'Wrap the cup in wool, which is a poor conductor of heat, so heat is lost more slowly to the surroundings.' }] };
  const parts = partsOf('q1', q);
  assert.deepEqual(parts.map((p) => [p.key, p.label, p.marks]), [['q1.0', '(b)', 2], ['q1.1', '(e)', 2]]);
  assert.equal(parts[0].ask, 'Explain why the water cooled.'); assert.match(parts[0].answer, /lost heat to the cooler/);
  assert.ok(!JSON.stringify(parts[0].shown).includes('lost heat'), 'the answer is never among what is shown');
  assert.match(partWords(parts[0]), /\[picture 1: The cup\][\s\S]*Time \| Temperature\n0 \| 90[\s\S]*THE PART TO ANSWER \(b\): Explain why the water cooled\. \[2\]/);
  assert.deepEqual(partsOf('q1', { ...q, notInSyllabus: true }), []); assert.deepEqual(partsOf('q1', null), []);
  assert.deepEqual(partsOf('q', { blocks: [{ type: 'image', url: 'data:image/png;base64,AA' }, { type: 'text', content: 'Explain why this happened.' }, { type: 'plainanswer', content: 'one two three four five six seven' }] }), [], 'a picture it cannot send');
  assert.equal(plain('<b>H<sub>2</sub>O</b> &amp; \\(5\\times 2\\)'), 'H 2 O & 5× 2');
  for (const [id, x] of Object.entries(SELF_TEST_BANK)) assert.equal(partsOf(id, x).length, 1, id);
});

test('a picture is known by its bytes, whatever its label says', async () => {
  const b = (...x) => Buffer.from(x);
  assert.equal(pictureUrl('https://www.dropbox.com/scl/fi/a/b.png?rlkey=k&dl=0'), 'https://dl.dropboxusercontent.com/scl/fi/a/b.png?rlkey=k'); assert.equal(pictureUrl('https://x.test/a%20b.png?token=1'), 'https://x.test/a%20b.png?token=1');
  for (const x of ['', 'http://x.test/a', 'data:image/png;base64,AA', 'javascript:1', 'nothing']) assert.equal(pictureUrl(x), '');
  assert.equal(pictureType(b(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg'); assert.equal(pictureType(Buffer.from('RIFF1234WEBPVP8 ')), 'image/webp'); assert.equal(pictureType(Buffer.from('<svg xmlns=')), ''); assert.equal(pictureType(b()), '');
  const t = setup({ bank: { p: { topic: 'Water', blocks: [{ type: 'image', url: 'https://x.test/a' }, { type: 'text', content: 'Explain why the droplets were formed.' }, { type: 'plainanswer', content: 'Water vapour lost heat to the cooler surface and condensed.' }] } } });
  await t.go('next'); assert.match(t.log.find((x) => x.what === 'students').input.images[0], /^data:image\/png;base64,/);
});

test('a whole learning round: answer, his edit, lessons, marks unseen, compare, lessons', async () => {
  const t = setup();
  let r = (await t.go('next')).round;
  assert.equal(r.kind, 'learn'); assert.equal(r.stage, 'answer'); assert.equal(r.before, 'The water evaporated.'); assert.equal(r.key, '', 'the bank\'s own answer waits until he has edited'); assert.equal(r.students.length, 3);
  assert.deepEqual(Object.keys(r.students[0]), ['text'], 'what each was written to earn is never shown');
  assert.equal((await t.go('next')).round.id, r.id, 'asking again gives the same question');
  await assert.rejects(t.go('marks', { id: r.id, marks: [1, 1, 1] }), (e) => e.code === 'moved-on');
  r = (await t.go('answer', { id: r.id, text: 'The water in the towel gained heat from the sun and evaporated.', why: 'Say where the heat came from.' })).round;
  assert.equal(r.stage, 'lesson'); assert.equal(r.proposed.lessons.length, 2); assert.match(r.proposed.understood, /^You/);
  r = (await t.go('lesson', { id: r.id, lessons: [{ i: 0, keep: true, text: 'Always say what gained heat, then evaporation.' }, { i: 1, keep: false }] })).round;
  const kept = (await t.go('lessons')).lessons;
  assert.equal(kept.length, 1); assert.equal(kept[0].text, 'Always say what gained heat, then evaporation.'); assert.equal(kept[0].kind, 'answer'); assert.equal(kept[0].topic, r.part.topic);
  assert.equal(r.stage, 'mark'); assert.match(r.key, /gained heat from the sun/);
  assert.deepEqual(await t.go('think', { id: r.id }), { thought: true });
  const seen = (await t.go('state')).open;
  assert.ok(!JSON.stringify(seen).includes('"ai"') && !JSON.stringify(seen).includes('reason'), 'ChungGPT\'s marks are not told before his');
  await assert.rejects(t.go('marks', { id: r.id, marks: [1, 1] })); await assert.rejects(t.go('marks', { id: r.id, marks: [9, 1, 1] }));
  const asked = t.log.filter((x) => x.what === 'mark').length;
  r = (await t.go('marks', { id: r.id, marks: [2, 0, 0] })).round;
  assert.equal(t.log.filter((x) => x.what === 'mark').length, asked, 'it does not mark again once it has seen his');
  assert.equal(r.stage, 'compare'); assert.deepEqual(r.students.map((s) => s.his), [2, 0, 0]); assert.ok(r.students.every((s) => Number.isFinite(s.ai)));
  r = (await t.go('why', { id: r.id, whys: ['', 'No gain of heat, so nothing.', ''] })).round;
  assert.equal(r.stage, 'lesson2');
  r = (await t.go('lesson', { id: r.id, lessons: [{ i: 0, keep: true }] })).round;
  assert.equal(r.stage, 'done');
  const s = await t.go('state');
  assert.equal(s.marked, 3); assert.equal(s.rounds, 1); assert.equal(s.lessons, 2); assert.equal(s.open, null); assert.ok(s.spend.month > 0);
  assert.equal([...t.store.box.marks.values()][1].why, 'No gain of heat, so nothing.');
});

test('it really learns: what he taught is in the next request, and changes the next mark', async () => {
  const t = setup();
  await round(t, [2, 0, 0]);
  await round(t, [2, 0, 0]);
  const last = t.log.filter((x) => x.what === 'mark').at(-1).input;
  assert.ok(last.lessons.some((l) => /No gain of heat/.test(l.text))); assert.ok(last.examples.length >= 3 && last.examples.every((e) => Number.isFinite(e.his)));
  const wrote = t.log.filter((x) => x.what === 'answer').at(-1).input;
  assert.equal(wrote.pairs.length, 1); assert.match(wrote.pairs[0].after, /gained heat/); assert.ok(wrote.lessons.some((l) => l.text === 'Use the words of the question.'));
  assert.ok(!wrote.lessons.some((l) => /No gain of heat/.test(l.text)), 'a marking rule is not a writing rule');
  const s = (await t.go('scores')).scores, [one, two] = [s.all, s.line];
  assert.equal(one.n, 6); assert.ok(two.length === 1);
  const marks = await t.store.marks();
  assert.ok(Core.tally(marks.slice(3)).same > Core.tally(marks.slice(0, 3)).same, 'the second round is closer to him than the first');
});

test('a hidden question teaches it nothing, and is also marked as if it had learnt nothing', async () => {
  const t = setup();
  for (let i = 0; i < 3; i++) await round(t);
  const lessonsBefore = (await t.store.lessons()).length, log = t.log.length;
  const r = (await t.go('next')).round;
  assert.equal(r.kind, 'test'); assert.equal(r.stage, 'mark'); assert.equal(r.before, ''); assert.ok(Core.isHidden([...t.store.box.rounds.values()].at(-1).part.qid));
  await assert.rejects(t.go('answer', { id: r.id, text: 'x y z' }));
  const end = (await t.go('marks', { id: r.id, marks: [2, 1, 0] })).round;
  assert.equal(end.stage, 'done');
  const asked = t.log.slice(log);
  assert.ok(!asked.some((x) => /Lessons|answer/.test(x.what))); assert.equal(asked.filter((x) => x.what === 'mark').length, 6);
  assert.equal(asked.filter((x) => x.what === 'mark' && !x.input.lessons.length && !x.input.examples.length).length, 3, 'plain ChungGPT');
  assert.equal((await t.store.lessons()).length, lessonsBefore);
  await round(t);
  const ex = t.log.filter((x) => x.what === 'mark').slice(-3).flatMap((x) => x.input.examples);
  assert.ok(ex.length && ex.every((e) => e.kind === 'learn'), 'a hidden answer is never an example');
  const s = (await t.go('scores')).scores;
  assert.equal(s.hidden.n, 3); assert.equal(s.plain.n, 3); assert.equal(s.ready.ok, false);
  // The exam again, in steps, with all it knows now.
  let x = (await t.go('test')).test;
  while (!x.done) x = (await t.go('test', { id: x.id })).test;
  assert.equal(x.of, 3); assert.equal((await t.go('scores')).scores.tests.length, 1);
});

test('a change of model: what he taught stays, and no model is scored on another\'s marks', async () => {
  const a = setup({ model: 'gpt-6.3-astra' });
  for (let i = 0; i < 4; i++) await round(a);
  // The first evening's marks did not say whose they were: they were Astra's.
  for (const m of a.store.box.marks.values()) delete m.model;
  assert.equal((await a.go('scores')).scores.all.n, 12);
  const open = (await a.go('next')).round; await a.go('answer', { id: open.id, text: open.before, why: '' }); await a.go('think', { id: open.id });
  const b = setup({ store: a.store, at: a.clock.at, model: 'gpt-6.1-sol' });
  let s = (await b.go('scores')).scores;
  assert.deepEqual([s.marked, s.other, s.exam, s.all.n, s.hidden.n, s.plain.n, s.now.n, s.line.length], [12, 12, 3, 0, 0, 0, 0, 0]); assert.equal((await b.go('state')).score.n, 0);
  const r = (await b.go('marks', { id: open.id, marks: [2, 1, 0] })).round; assert.equal(r.stage, 'compare');
  assert.equal(b.store.box.rounds.get(open.id).model, 'gpt-6.1-sol', 'a mark the old model had ready is made afresh');
  assert.ok(b.log.filter((x) => x.what === 'mark').at(-1).input.examples.length, 'and it still learns from every mark he gave');
  let t = (await b.go('test')).test; while (!t.done) t = (await b.go('test', { id: t.id })).test;
  s = (await b.go('scores')).scores; assert.deepEqual([s.now.n, s.plain.n, s.tests.length], [3, 3, 1], 'both bars are the new model\'s');
  const back = setup({ store: a.store, at: b.clock.at, model: 'gpt-6.3-astra' }); s = (await back.go('scores')).scores; assert.deepEqual([s.hidden.n, s.tests.length, s.plain.n], [3, 0, 0]);
});

test('his edit that changes nothing teaches nothing and costs nothing', async () => {
  const t = setup(), r = (await t.go('next')).round, n = t.log.length;
  const after = (await t.go('answer', { id: r.id, text: ' the water evaporated ', why: '' })).round;
  assert.equal(after.stage, 'mark'); assert.equal(t.log.length, n);
});

test('a lesson that replaces an older one switches the old one off', async () => {
  const t = setup(); await round(t);
  const old = (await t.store.lessons())[0];
  const r = (await t.go('next')).round;
  await t.store.setRound(r.id, { stage: 'lesson', proposed: { understood: 'You…', lessons: [{ text: 'A sharper rule.', here: false, replaces: old.id, old: old.text }] } });
  await t.go('lesson', { id: r.id, lessons: [{ i: 0, keep: true }] });
  const list = (await t.go('lessons')).lessons;
  assert.ok(list.some((l) => l.text === 'A sharper rule.') && !list.some((l) => l.id === old.id)); assert.equal((await t.store.lessons()).find((l) => l.id === old.id).on, false);
});

test('two taps make one question; a skipped one does not come back', async () => {
  const t = setup();
  const [a, b] = await Promise.all([t.go('next'), t.go('prepare')]);
  assert.ok(a.round.id && b.ready); assert.equal(t.store.box.rounds.size, 1);
  const key = t.store.box.rounds.get(a.round.id).partKey;
  await t.go('skip', { id: a.round.id });
  for (let i = 0; i < 6; i++) { const r = (await t.go('next')).round; assert.notEqual(t.store.box.rounds.get(r.id).partKey, key); await t.go('skip', { id: r.id }); }
});

test('his older answers, marked again, show how steady he is', async () => {
  const t = setup(); await round(t, [2, 1, 0]);
  assert.equal((await t.go('old')).old, null);
  const id = [...t.store.box.marks.keys()][0];
  await assert.rejects(t.go('again', { id, mark: 2 }));
  t.clock.at += 15 * DAY;
  let o = await t.go('old'); assert.equal(o.left, 3); assert.ok(!JSON.stringify(o).includes('"his"'), 'he is not told what he gave');
  while (o.old) o = await t.go('again', { id: o.old.id, mark: t.store.box.marks.get(o.old.id).his });
  assert.deepEqual((await t.go('scores')).scores.you, { n: 3, same: 100, points: 100, kind: 0, strict: 0 });
  await assert.rejects(t.go('again', { id, mark: 2 }));
});

test('it says it can stand in only when the hidden questions say so', () => {
  const s = (n, same) => ({ n, same });
  assert.equal(Core.verdict(s(99, 100), s(40, 90)).ok, false); assert.equal(Core.verdict(s(100, 90), s(39, 90)).ok, false);
  assert.equal(Core.verdict(s(120, 88), s(40, 90)).ok, true); assert.equal(Core.verdict(s(120, 80), s(40, 90)).ok, false);
});

test('the monthly and daily limits stop the spending', async () => {
  const t = setup(), at = t.clock.at;
  t.store.box.spend.set(Core.month(at), 150);
  await assert.rejects(t.go('next'), (e) => e.code === 'month-limit' && e.status === 429);
  t.store.box.spend.set(Core.month(at), 30); t.store.box.spend.set(Core.day(at), 20);
  await assert.rejects(t.go('next'), (e) => e.code === 'day-limit');
  t.store.box.spend.set(Core.day(at), 0); assert.ok((await t.go('next')).round);
  assert.equal(Core.day(Date.UTC(2027, 0, 31, 17)), '2027-02-01', 'Singapore days');
});

test('his voice: the better of two is found over the first recordings, then kept', async () => {
  const t = setup(), audio = Buffer.from('sound').toString('base64');
  await assert.rejects(t.go('transcribe', { audio: '<>', mime: 'audio/webm' })); await assert.rejects(t.go('transcribe', { audio, mime: 'video/mp4' }));
  assert.deepEqual((await t.go('words', { words: ['xylem', ' Xylem ', '<b>', 'photosynthesis', ''] })).words, ['xylem', 'b', 'photosynthesis']);
  const x = await t.go('transcribe', { audio, mime: 'audio/webm;codecs=opus', seconds: 4, topic: 'Water' });
  assert.equal(x.choices.length, 2); assert.equal(x.text, '');
  const sent = t.log.filter((y) => y.what === 'transcribe')[0].input;
  assert.deepEqual(sent.expect.slice(0, 3), ['xylem', 'b', 'photosynthesis']); assert.ok(sent.expect.length > 10 && sent.expect.some((w) => /evaporation/i.test(w)), 'and the words of the topic'); assert.ok(!('answer' in sent) && !('key' in sent), 'the transcriber is never given the model answer');
  for (let i = 0; i < 30; i++) await t.go('heard', { which: i % 3 ? 'a' : 'b' });
  const y = await t.go('transcribe', { audio, mime: 'audio/mp4', seconds: 4 });
  assert.match(y.text, /towel/); assert.deepEqual(y.choices, []);
});

test('a word he puts right joins his list for the microphone', async () => {
  assert.deepEqual(Core.fixedWords(['The water in the tower gained heat and evaporates'], 'The water in the towel gained heat and evaporated from the surface.'), ['towel', 'evaporated']);
  assert.deepEqual(Core.fixedWords([], 'towel'), []); assert.deepEqual(Core.fixedWords('x', 'towel'), []);
  const t = setup(), r = (await t.go('next')).round;
  await t.go('answer', { id: r.id, text: 'The xylem carries water.', why: '', heard: ['The zylem carries water.'] });
  assert.deepEqual((await t.go('state')).words, ['xylem']);
});

test('what is sent to ChatGPT: the model, nothing kept, the long part first', () => {
  const part = partsOf('st-towel', SELF_TEST_BANK['st-towel'])[0], base = { part, key: part.answer, images: ['data:image/png;base64,AA'], objectives: [], lessons: [{ text: 'Say what gained heat.', topic: 'Water' }], examples: [{ ask: 'Why?', text: 'It dried', his: 0, ai: 1, max: 2, why: 'no heat' }], text: 'The water went away.' };
  const b = Ai.markRequest(base);
  assert.equal(b.model, 'gpt-6.1-sol'); assert.equal(b.store, false); assert.equal(b.text.format.strict, true);
  assert.match(b.instructions, /exactly as Mr Chung/); assert.match(b.instructions, /\[Water\] Say what gained heat\./); assert.match(b.instructions, /Mr Chung gave: 0\/2\nHis reason: no heat\n\(You had given 1\.\)/);
  assert.match(b.input[0].content.at(-1).text, /The water went away\./); assert.ok(!b.input[0].content[0].text.includes('went away'));
  assert.ok(!/Mr Chung/.test(Ai.markRequest({ ...base, lessons: [], examples: [] }).instructions), 'plain ChungGPT is told nothing of him');
  const schemas = [b, Ai.answerRequest({ ...base, pairs: [] }), Ai.studentsRequest({ ...base, wants: [2, 1, 0] }), Ai.editLessonsRequest({ part, before: 'a', after: 'b', why: '', lessons: [] }), Ai.markLessonsRequest({ part, key: 'k', rows: [], lessons: [] })];
  const strict = (s) => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(strict); } if (s.items) strict(s.items); };
  schemas.forEach((x) => strict(x.text.format.schema));
  for (let i = 0; i < 200; i++) for (const max of [1, 2, 3, 5]) { const w = Ai.targets(max); assert.equal(w.length, 3); assert.ok(w.every((v) => v >= 0 && v <= max && v * 2 % 1 === 0) && w.includes(max)); }
  const old = [{ id: 'L1', text: 'old one' }];
  assert.deepEqual(Ai.cleanLessons({ understood: 'You want\nmore', lessons: [{ text: 'New.', only_this_topic: true, replaces: 1 }, { text: '', only_this_topic: false, replaces: 0 }] }, old), { understood: 'You want more', lessons: [{ text: 'New.', here: true, replaces: 'L1', old: 'old one' }] });
});

test('asking ChatGPT: two reads agree, a third settles it, and trouble is said plainly', async () => {
  const part = partsOf('st-towel', SELF_TEST_BANK['st-towel'])[0], input = { part, key: 'k', images: [], objectives: [], lessons: [], examples: [], text: 'x' };
  const reply = (mark) => new Response(JSON.stringify({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ points: [], mark, reason: 'r', sure: true }) }] }], usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 500 } } }));
  const make = (list, more = {}) => { let usd = 0; const q = list.slice(); return { ai: Ai.createAi({ apiKey: () => 'k', fetchImpl: async () => q.shift(), wait: async () => {}, spent: async (x) => { usd += x; }, ...more }), usd: () => usd, left: q }; };
  const a = make([reply(1), reply(1), reply(2)]); assert.equal((await a.ai.mark(input)).mark, 1); assert.equal(a.left.length, 1); assert.ok(Math.abs(a.usd() - 2 * (500 * 2 + 500 * 0.1 + 100 * 10) / 1e6) < 1e-9);
  const b = await make([reply(1), reply(2), reply(2)]).ai.mark(input); assert.equal(b.mark, 2); assert.equal(b.sure, false);
  assert.equal((await make([reply(7), reply(7)]).ai.mark(input)).mark, 2, 'never above the marks there are');
  const no = (status, error) => new Response(JSON.stringify({ error }), { status });
  await assert.rejects(make([no(429, { code: 'insufficient_quota' }), no(429, { code: 'insufficient_quota' })]).ai.mark(input), (e) => e.code === 'no-credit');
  assert.equal((await make([no(500, {}), reply(1), reply(1)]).ai.mark(input)).mark, 1);
});

test('the website, the backup and the syllabus list keep step with the trainer', async () => {
  assert.equal(read('trainer-function/functions/science-objectives.json'), read('shop-function/functions/science-objectives.json'));
  assert.match(read('.github/workflows/sync-website.yml'), /--exclude='\/trainer-function\/'/);
  const page = read('trainer/index.html');
  assert.match(page, /<meta name="robots" content="noindex/);
  for (const f of ['student/index.html', 'online/index.html', 'index.html', 'homework/index.html']) assert.ok(!/["'/]trainer\//.test(read(f)), f + ' does not point at the private page');
  const B = await import('./firebase-backup-core.mjs');
  assert.equal(B.isPrivatePath('onlineSettings/trainer'), true); assert.equal(B.isPrivatePath('onlineSettings/trainer/marks'), true); assert.equal(B.isPrivatePath('onlineSettings/trainer-selftest/rounds'), true);
  assert.equal(B.isPrivatePath('onlineSettings/submissions/items'), false); assert.equal(B.isPrivatePath('onlineSettings'), false);
});
