// Offline tests for the AI's question timestamps (tools/online-video-marks-core.mjs)
// and how the video page and the Videos tab read them (online/watch-core.js
// aiMarksOf + marksOf, online/portal-core.js aiJumpsOf + videoJumps).
//   node --test tools/online-video-marks-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as M from './online-video-marks-core.mjs';

const require = createRequire(import.meta.url);
function loadBrowser(file, name) {
  const ctx = { window: {}, console, URL, URLSearchParams };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../online/' + file, import.meta.url), 'utf8'), ctx);
  return ctx[name] || ctx.window[name];
}
const W = loadBrowser('watch-core.js', 'PolymathWatchCore');
const plain = v => JSON.parse(JSON.stringify(v));

const URL_OK = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/pdf-annotator%2Flesson-abc.webm?alt=media&token=x';
const MANIFEST_OK = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/pdf-annotator%2Flesson-abc.json?alt=media';

test('only our own bucket, under pdf-annotator/', () => {
  assert.equal(M.storagePathOf(URL_OK), 'pdf-annotator/lesson-abc.webm');
  assert.equal(M.bucketOf(URL_OK), 'mathgen--app.firebasestorage.app');
  assert.equal(M.storagePathOf('https://example.com/v0/b/mathgen--app.firebasestorage.app/o/pdf-annotator%2Fx'), '');
  assert.equal(M.storagePathOf('https://firebasestorage.googleapis.com/v0/b/other/o/pdf-annotator%2Fx'), '');
  assert.equal(M.storagePathOf('https://firebasestorage.googleapis.com/v0/b/mathgen--app.appspot.com/o/users%2Fx'), '');
  assert.equal(M.storagePathOf('https://firebasestorage.googleapis.com/v0/b/mathgen--app.appspot.com/o/pdf-annotator%2F..%2Fx'), '');
  assert.equal(M.storagePathOf('not a url'), '');
});

test('every lesson video on a worksheet: recordings and live class videos', () => {
  const list = M.lessonsIn(JSON.stringify([
    { id: 'rec1', type: 'video', url: URL_OK, ts: 1000, page: 2, lessonRecording: { video: true, screen: true, duration: 60000, manifestUrl: MANIFEST_OK } },
    { id: 'rec2', type: 'video', url: URL_OK, ts: 2000, lessonRecording: { video: true, duration: 5000 } },
    { id: 'rec3', type: 'video', url: URL_OK, ts: 3000, lessonRecording: { video: false, duration: 5000 } },
    { id: 'live1', type: 'video', url: URL_OK, ts: 4000, liveClassVideo: 'lc:job_1', durationMs: 5400000 },
    { id: 'rec1', type: 'video', url: URL_OK, lessonRecording: {} },                  // twice: once
    { id: 'pic', type: 'image', url: URL_OK },
    { id: 'bad url', type: 'video', url: URL_OK, lessonRecording: {} },
    { id: 'other', type: 'video', url: 'https://evil.example/x.mp4', lessonRecording: {} },
    { id: 'plain', type: 'video', url: URL_OK }                                        // a video that is no lesson
  ]));
  assert.deepEqual(list.map(l => [l.id, l.kind]), [['rec1', 'screen'], ['rec2', 'camera'], ['rec3', 'voice'], ['live1', 'live']]);
  assert.equal(list[0].manifestPath, 'pdf-annotator/lesson-abc.json');
  assert.equal(list[0].durationMs, 60000);
  assert.equal(list[3].durationMs, 5400000);
  assert.equal(list[0].page, 2);
  assert.ok(M.picturesHelp('live') && M.picturesHelp('screen') && !M.picturesHelp('camera') && !M.picturesHelp('voice'));
  assert.deepEqual(M.lessonsIn('not json'), []);
});

test('which videos a run reads: asked first, then new (newest lesson first), then failed ones due again', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const H = 3600 * 1000;
  const lessons = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => ({ id, at: i * 1000 }));
  const docs = {
    a: { status: 'done', v: M.VERSION },                                       // done
    b: { status: 'done', v: M.VERSION, redo: true, redoAt: { seconds: 5 } },   // asked again
    c: { status: 'failed', attempts: 1, triedAt: now - 6 * H },                 // due again
    d: { status: 'failed', attempts: 1, triedAt: now - 1 * H },                 // not yet
    e: { status: 'failed', attempts: M.ATTEMPTS_MAX, triedAt: now - 9 * H },    // given up
    f: { status: 'working', startedAt: now - 10 * 60 * 1000 },                  // another run has it
    g: { status: 'skipped' }
    // h: never read
  };
  assert.deepEqual(M.pickTodo(lessons, docs, now, { max: 10 }).map(l => l.id), ['b', 'h', 'c']);
  assert.deepEqual(M.pickTodo(lessons, docs, now, { max: 2 }).map(l => l.id), ['b', 'h']);
  // A "working" left by a run that died is taken again.
  docs.f.startedAt = now - 3 * H;
  assert.deepEqual(M.pickTodo(lessons, docs, now, { max: 10 }).map(l => l.id), ['b', 'h', 'f', 'c']);
  // --only reads that one, done or not.
  assert.deepEqual(M.pickTodo(lessons, docs, now, { only: 'a' }).map(l => l.id), ['a']);
  // A video read by an older version of the run is read again.
  docs.a.v = 0;
  assert.ok(M.pickTodo(lessons, docs, now, { max: 10 }).some(l => l.id === 'a'));
  assert.equal(M.backlog(lessons, docs, now), 5);
});

test('pictures: kept on a page turn, at least every 45 s, never closer than 10 s', () => {
  const blank = new Uint8Array(M.THUMB_W * M.THUMB_H).fill(250);
  const page2 = new Uint8Array(M.THUMB_W * M.THUMB_H).map((_, i) => (i % 3 ? 250 : 20));
  const writing = Uint8Array.from(blank); for (let i = 0; i < 20; i++) writing[i] = 0;   // a few strokes
  // every 5 s: 0 blank, 5 page2 (too soon), 10 page2, 15..60 same, 65 blank (turn back)
  const thumbs = [blank, page2, page2, page2, page2, page2, page2, page2, page2, page2, page2, page2, page2, blank];
  assert.deepEqual(M.keepFrames(thumbs, 5), [0, 2, 11, 13]);
  // A few strokes of writing is not a new view.
  assert.ok(M.changedShare(blank, writing) < M.CHANGED_SHARE);
  assert.equal(M.changedShare(blank, new Uint8Array(3)), 1);
  // A cap thins evenly and keeps the first.
  const many = Array.from({ length: 50 }, (_, i) => (i % 2 ? blank : page2));
  const kept = M.keepFrames(many, 10, { max: 5 });
  assert.equal(kept.length, 5);
  assert.equal(kept[0], 0);
  // One raw grey stream into pictures.
  assert.equal(M.splitThumbs(Buffer.alloc(M.THUMB_W * M.THUMB_H * 3 + 7)).length, 3);
});

test("the teacher's own record: pages that stayed, and the question steps", () => {
  const h = M.manifestHints({
    timeline: { initial: { view: { page: 1 } }, events: [
      { type: 'view', t: 60000, view: { page: 2 } },
      { type: 'view', t: 61000, view: { page: 3 } },     // scrolled past
      { type: 'view', t: 62000, view: { page: 2 } },
      { type: 'upsert', t: 63000 },
      { type: 'view', t: 300000, view: { page: 4 } }
    ] },
    steps: [{ t: 0, label: 'Start' }, { t: 65000, label: 'Q3', page: 2 }, { t: 70000, label: 'Page 2' }]
  });
  assert.deepEqual(h.pages.map(p => [p.t, p.page]), [[0, 1], [62000, 2], [300000, 4]]);
  assert.deepEqual(h.steps, [{ t: 65000, q: 3, page: 2 }]);
  assert.deepEqual(M.manifestHints(null), { pages: [], steps: [] });
});

test("the worksheet's question index: checked, merged, written out", () => {
  const a = M.cleanIndex({ questions: [
    { page: 1, q: 1, parts: ['(a)', 'b', 'zz'], topic: 'Ratio of marbles' },
    { page: 9, q: 2, topic: 'outside these pages' },
    { page: 2, q: 0 },
    'junk'
  ] }, 1, 4);
  assert.deepEqual(a, [{ page: 1, q: 1, parts: ['a', 'b'], topic: 'Ratio of marbles' }]);
  const b = M.cleanIndex({ questions: [{ page: 5, q: 2, topic: 'Area of shaded part' }, { page: 6, q: 1, topic: 'printed again' }] }, 5, 8);
  const idx = M.mergeIndex([a, b]);
  assert.deepEqual(idx.map(r => [r.page, r.q, r.topic]), [[1, 1, 'Ratio of marbles'], [5, 2, 'Area of shaded part']]);
  assert.equal(M.indexText(idx), 'Page 1: Q1 (a, b) — Ratio of marbles\nPage 5: Q2 — Area of shaded part');
  assert.match(M.indexText([]), /could not be read/);
  assert.match(M.indexPrompt('P5 Maths WS 3', 1, 4, 8), /pages 1 to 4 \(of 8\).*P5 Maths WS 3/);
});

test('ten minutes at a time, with the pictures and the words of each part', () => {
  const frames = Array.from({ length: 80 }, (_, i) => ({ t: i * 15 }));   // 20 minutes
  const words = [{ start: 5, end: 9, text: 'Question one' }, { start: 700, end: 704, text: 'Question two' }];
  const wins = M.windowsOf(1250, frames, words);
  assert.equal(wins.length, 3);
  assert.deepEqual(wins.map(w => [w.from, w.to]), [[0, 600], [600, 1200], [1200, 1250]]);
  assert.ok(wins[0].frames.length <= M.WINDOW_FRAMES_MAX);
  assert.equal(wins[0].frames[0].t, 0);
  assert.deepEqual(wins[1].words.map(w => w.text), ['Question two']);
  // No length known: the pictures say how long.
  assert.equal(M.windowsOf(0, [{ t: 0 }, { t: 30 }], []).length, 1);
  const p = M.chunkPrompt({ name: 'WS', index: [{ page: 2, q: 3, parts: [], topic: 'Speed' }], kind: 'live', win: wins[1], prev: { q: 2, page: 1 },
    hints: { pages: [{ t: 0, page: 1 }, { t: 650000, page: 2 }], steps: [{ t: 660000, q: 3 }] }, durationS: 1250 });
  assert.match(p, /Page 2: Q3 — Speed/);
  assert.match(p, /from 10:00 to 20:00/);
  assert.match(p, /10:50 page 2/);
  assert.match(p, /11:00 Q3/);
  assert.match(p, /teacher was on Q2 page 1/);
  assert.match(p, /11:40: Question two/);
  assert.match(p, /between 600 and 1200/);
  const voice = M.chunkPrompt({ name: '', index: [], kind: 'voice', win: wins[0], prev: null, hints: null, durationS: 0 });
  assert.match(voice, /voice lesson/);
  assert.doesNotMatch(voice, /screenshots/);
});

test("the AI's reply for one part is checked against the worksheet", () => {
  const win = { from: 600, to: 1200 };
  const index = [{ page: 2, q: 3, parts: ['a', 'b'], topic: 'Speed' }, { page: 3, q: 4, parts: [], topic: 'Average' }];
  const got = M.cleanChunk({
    questions: [
      { t: 650, q: 3, part: '(b)', page: 9, sure: 0.9 },   // page from the worksheet, part tidied
      { t: '12:30', q: 4 },                                  // a clock time
      { t: 700, q: 7 },                                      // not on the worksheet
      { t: 100, q: 3 },                                      // outside this part
      { t: 800, q: 4, sure: 0.2 },                           // a guess
      { t: 900, q: 4, part: 'zz' }
    ],
    pages: [{ t: 640, page: 2 }, { t: 640, page: 12 }, { t: 3000, page: 1 }]
  }, win, index, 4);
  assert.deepEqual(got.questions, [
    { t: 650, q: 3, part: 'b', page: 2 },
    { t: 750, q: 4, part: '', page: 3 },
    { t: 900, q: 4, part: '', page: 3 }
  ]);
  assert.deepEqual(got.pages, [{ t: 640, page: 2 }]);
  assert.deepEqual(M.cleanChunk(null, win, index, 4), { questions: [], pages: [] });
  // No worksheet index: any sensible number stands.
  assert.equal(M.cleanChunk({ questions: [{ t: 610, q: 12, page: 2 }] }, win, [], 0).questions.length, 1);
  assert.deepEqual(M.lastPlace(got, null), { q: 4, part: '', page: 2 });
  assert.deepEqual(M.lastPlace({ questions: [], pages: [] }, { q: 2, part: 'a', page: 1 }), { q: 2, part: 'a', page: 1 });
});

test('every part as one list, in milliseconds, with each question\'s topic', () => {
  const index = [{ page: 1, q: 1, parts: [], topic: 'Ratio' }, { page: 2, q: 2, parts: [], topic: 'Area' }];
  const out = M.mergeMarks([
    { questions: [{ t: 10, q: 1, part: '', page: 1 }, { t: 40, q: 1, part: '', page: 1 }], pages: [{ t: 0, page: 1 }] },
    { questions: [{ t: 600, q: 2, part: '', page: 2 }, { t: 601, q: 1, part: '', page: 1 }], pages: [] },
    { questions: [{ t: 9000, q: 2, part: '', page: 2 }], pages: [] }   // after the end
  ], index, 1200000);
  assert.deepEqual(out.marks, [
    { t: 10000, q: 1, part: '', page: 1, topic: 'Ratio' },
    { t: 601000, q: 1, part: '', page: 1, topic: 'Ratio' }            // within 2.5 s: the later stands
  ]);
  assert.deepEqual(out.pages, [{ t: 0, page: 1 }]);
  const two = M.mergeMarks([{ questions: [{ t: 10, q: 1, page: 1 }, { t: 300, q: 2, page: 2 }], pages: [] }], index, 0);
  assert.deepEqual(two.pages, [{ t: 10000, page: 1 }, { t: 300000, page: 2 }], 'a question\'s page is a page on screen');
});

test('the words: pieces under the size limit, on the whole video\'s clock', () => {
  assert.deepEqual(M.audioPieces(3000).map(p => [p.from, p.length]), [[0, 1200], [1200, 1200], [2400, 600]]);
  assert.deepEqual(M.audioPieces(0), [{ from: 0, length: 1 }]);
  assert.deepEqual(M.cleanTranscript({ segments: [{ start: 1, end: 3, text: ' Question 2, part b ' }, { start: -1, text: 'x' }, { start: 4, text: '' }] }, 1200),
    [{ start: 1201, end: 1203, text: 'Question 2, part b' }]);
  assert.deepEqual(M.cleanTranscript({ text: 'all of it' }, 0), [{ start: 0, end: 0, text: 'all of it' }]);
  assert.equal(M.secondsOf('1:02:09'), 3729);
  assert.equal(M.secondsOf('12:34'), 754);
  assert.equal(M.secondsOf(' 754 '), 754);
  assert.equal(M.secondsOf('soon'), -1);
  assert.equal(M.clock(3729), '1:02:09');
});

test('what is saved, and the error codes the log shows', () => {
  const d = M.doneDoc({ lesson: { kind: 'live' }, wss: ['ws1', 'ws1', 'bad id!'], marks: [], pages: [], model: 'gpt-6.3-astra', durationMs: 1234.4, frames: 3, words: 4, indexSize: 5 });
  assert.equal(d.status, 'done');
  assert.equal(d.v, M.VERSION);
  assert.deepEqual(d.wss, ['ws1']);
  assert.equal(d.durationMs, 1234);
  assert.equal(d.redo, false);
  assert.equal(M.errorCode({ code: 'quota' }), 'quota');
  assert.equal(M.errorCode(new Error('x')), 'Error');
  assert.equal(M.errorCode(null), 'failed');
});

/* ═════════ How the video page reads them (watch-core.js) ═════════ */
test("watch-core reads the AI's marks leniently", () => {
  const ai = W.aiMarksOf({ status: 'done', durationMs: 600000, marks: [
    { t: 5000, q: 1, page: 1, topic: 'Ratio of marbles' },
    { t: 9000, q: 1, page: 1 },                           // the same question
    { t: 60000, q: 2, part: '(a)', page: 2, topic: 'Area' },
    { t: 61000, q: 3, page: 2 },                          // a flick past: the later stands
    { t: 900000, q: 4 },                                  // after the end
    { t: 'x', q: 5 }, { t: 70000, q: 0 }, null
  ], pages: [{ t: 0, page: 1 }, { t: 1000, page: 1 }, { t: 60000, page: 2 }, { t: 5, page: 0 }] }, 0);
  assert.equal(ai.status, 'done');
  assert.deepEqual(plain(ai.questions.map(q => [q.t, q.label, q.page, q.topic])), [[5000, 'Q1', 1, 'Ratio of marbles'], [61000, 'Q3', 2, '']]);
  assert.deepEqual(plain(ai.pages), [{ t: 0, page: 1 }, { t: 60000, page: 2 }]);
  assert.deepEqual(plain(W.aiMarksOf(null, 0)), { questions: [], pages: [], status: '', durationMs: 0 });
  assert.equal(W.aiLabel(2, 'b'), 'Q2(b)');
});

test("a live class video gets the AI's question and page marks on its timeline", () => {
  const ai = W.aiMarksOf({ status: 'done', marks: [{ t: 30000, q: 1, page: 1, topic: 'Ratio' }, { t: 200000, q: 2, part: 'b', page: 2, topic: 'Area' }],
    pages: [{ t: 0, page: 1 }, { t: 190000, page: 2 }] }, 400000);
  const m = W.marksOf(null, 400000, ai);
  assert.equal(m.source, 'ai');
  assert.deepEqual(plain(m.questions.map(q => [q.t, q.label, q.page, q.topic, q.ai])), [[30000, 'Q1', 1, 'Ratio', true], [200000, 'Q2(b)', 2, 'Area', true]]);
  assert.deepEqual(plain(m.pages.map(p => [p.t, p.page])), [[0, 1], [190000, 2]]);
  assert.deepEqual(plain(m.chapters.map(c => [c.label, c.topic || ''])), [['Page 1', ''], ['Q1', 'Ratio'], ['Page 2', ''], ['Q2(b)', 'Area']]);
  assert.equal(W.nowText(m, 210000), 'Q2(b) · page 2');
  assert.equal(W.topicAt(m, 210000), 'Area');
  assert.equal(W.topicAt(m, 1000), '');
});

test("the teacher's own marks win; the AI only adds their topics", () => {
  const manifest = { steps: [{ t: 10000, label: 'Q1', page: 1 }, { t: 90000, label: 'Q2', page: 1 }], timeline: { initial: { view: { page: 1 } }, events: [] } };
  const ai = W.aiMarksOf({ status: 'done', marks: [{ t: 12000, q: 1, topic: 'Ratio' }, { t: 95000, q: 2, topic: 'Speed' }, { t: 300000, q: 7, topic: 'Not marked by the teacher' }],
    pages: [{ t: 0, page: 3 }] }, 0);
  const m = W.marksOf(manifest, 400000, ai);
  assert.equal(m.source, 'teacher');
  assert.deepEqual(plain(m.questions.map(q => [q.t, q.label, q.topic])), [[10000, 'Q1', 'Ratio'], [90000, 'Q2', 'Speed']]);
  assert.deepEqual(plain(m.pages.map(p => p.page)), [1], 'the recorded view wins over the AI');
  // No AI marks: exactly as before.
  assert.deepEqual(plain(W.marksOf(manifest, 400000)), plain(W.marksOf(manifest, 400000, null)));
});

test('what the player says about the AI', () => {
  const none = W.aiMarksOf(null, 0);
  assert.match(W.aiStatusText(none, false), /still finding/);
  assert.match(W.aiStatusText(none, true), /next AI run/);
  assert.equal(W.aiStatusText(W.aiMarksOf({ status: 'done', marks: [] }, 0), false), '');
  assert.match(W.aiStatusText(W.aiMarksOf({ status: 'done', marks: [] }, 0), true), /no worksheet questions/);
  assert.match(W.aiStatusText(W.aiMarksOf({ status: 'failed' }, 0), true), /tries again/);
  assert.equal(W.aiStatusText(W.aiMarksOf({ status: 'failed' }, 0), false), '');
});

/* ═════════ How the Videos tab reads them (portal-core.js) ═════════ */
test("the Videos tab's question buttons: newest lesson first, each question once", () => {
  const lessonClock = loadBrowser('lesson-clock.js', 'PolymathLessonClock');
  const ctx = { console, URL, PolymathLessonClock: lessonClock };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../online/portal-core.js', import.meta.url), 'utf8'), ctx);
  const Core = ctx.PolymathOnlineCore || ctx.window.PolymathOnlineCore;
  assert.ok(Core && Core.videoJumps, 'portal-core exports videoJumps');
  const docs = {
    r1: { status: 'done', marks: [{ t: 5000, q: 1, page: 1, topic: 'Ratio' }, { t: 65000, q: 2, part: 'b', page: 2 }, { t: 400000, q: 1, page: 1 }] },
    r2: { status: 'done', marks: [{ t: 1000, q: 3, page: 3 }] },
    r3: { status: 'working', marks: [{ t: 1000, q: 9 }] }
  };
  const out = plain(Core.videoJumps([{ id: 'r1', at: Date.UTC(2026, 11, 7) }, { id: 'r2', at: Date.UTC(2026, 11, 8) }, { id: 'r3', at: Date.UTC(2026, 11, 9) }], docs));
  assert.deepEqual(out.map(l => l.rec), ['r2', 'r1']);
  assert.deepEqual(out[1].jumps.map(j => [j.label, j.page, j.seconds, j.topic]), [['Q1', 1, 5, 'Ratio'], ['Q2(b)', 2, 65, '']]);
  // The same reading as the video page.
  const fromWatch = plain(W.aiMarksOf(docs.r1, 0).questions.map(q => [q.t, q.label, q.page, q.topic]));
  const fromPortal = plain(Core.aiJumpsOf(docs.r1).map(q => [q.t, q.label, q.page, q.topic]));
  assert.deepEqual(fromPortal, fromWatch);
  assert.deepEqual(plain(Core.videoJumps([], docs)), []);
  // A watch link straight to the question.
  assert.equal(Core.watchLink('ws1', { rec: 'r1', t: 65, course: 'c1' }), 'watch.html?ws=ws1&rec=r1&t=65&c=c1');
});

/* ═════════ 📝 The lesson summary (v2) ═════════ */
test('a video read by v1 only gets its summary written', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const lessons = [{ id: 'a', at: 2 }, { id: 'b', at: 1 }, { id: 'c', at: 0 }];
  const docs = {
    a: { status: 'done', v: 1, marks: [{ t: 1000, q: 1 }] },                   // v1: summary only
    b: { status: 'done', v: M.VERSION, marks: [], summary: { overview: 'x' } }, // done
    c: { status: 'done', v: 1 }                                                  // no marks kept: the whole read
  };
  const todo = M.pickTodo(lessons, docs, now, { max: 10 });
  assert.deepEqual(todo.map(l => [l.id, l.mode || 'full']), [['a', 'summary'], ['c', 'full']]);
});

test('the words go to the summary in half-minute blocks, cut evenly when very long', () => {
  const words = [{ start: 0, text: 'Today' }, { start: 10, text: 'ratio.' }, { start: 31, text: 'Question 1.' }, { start: 95, text: 'Model.' }];
  assert.deepEqual(M.speechBlocks(words), ['[0:00] Today ratio.', '[0:31] Question 1.', '[1:35] Model.']);
  const long = Array.from({ length: 400 }, (_, i) => ({ start: i * 31, text: 'x'.repeat(2000) }));
  const blocks = M.speechBlocks(long);
  assert.equal(blocks.length, 400);
  assert.ok(blocks.reduce((n, l) => n + l.length + 1, 0) <= M.SUMMARY_CHARS_MAX + 400);
  assert.ok(blocks.every(l => /^\[\d+:\d{2}(:\d{2})?\] /.test(l)));
  const p = M.summaryPrompt({ name: 'P5 WS 3', index: [{ page: 1, q: 1, parts: [], topic: 'Ratio' }], words, marks: [{ t: 31000, q: 1, part: '' }], durationS: 600 });
  assert.match(p, /Page 1: Q1 — Ratio/);
  assert.match(p, /0:31 Q1/);
  assert.match(p, /\[1:35\] Model\./);
  assert.match(p, /"overview"/);
  assert.match(p, /10:00 long/);
});

test("the AI's summary is checked: times inside the video, real questions only", () => {
  const s = M.cleanSummary({
    overview: '  We learnt   ratio. ',
    points: [
      { t: 95, q: 1, text: 'Draw the model first.' },
      { t: '0:10', q: 7, text: 'Question 7 is not on this worksheet.' },
      { t: 9999, q: 1, text: 'after the end' },
      { t: 20, text: '' },
      'junk'
    ],
    takeaways: ['Units first', '', 'Check the total']
  }, 600, [{ q: 1 }]);
  assert.deepEqual(s, { overview: 'We learnt ratio.', points: [{ t: 10000, q: 0, text: 'Question 7 is not on this worksheet.' }, { t: 95000, q: 1, text: 'Draw the model first.' }], takeaways: ['Units first', 'Check the total'] });
  assert.equal(M.cleanSummary({ points: [] }, 600, []), null);
  assert.equal(M.cleanSummary(null, 600, []), null);
  assert.equal(M.doneDoc({ lesson: { kind: 'live' }, wss: [], marks: [], pages: [], summary: s }).summary, s);
});

test('the video page and the Summary tab read a summary the same way', () => {
  const lessonClock = loadBrowser('lesson-clock.js', 'PolymathLessonClock');
  const ctx = { console, URL, PolymathLessonClock: lessonClock };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../online/portal-core.js', import.meta.url), 'utf8'), ctx);
  const Core = ctx.PolymathOnlineCore;
  const doc = { status: 'done', summary: { overview: 'Ratio and models.', points: [{ t: 95000, q: 1, text: 'Draw the model.' }, { t: 5000, q: 0, text: 'What we do today.' }, { t: -1, text: 'x' }, { t: 7000, text: '   ' }], takeaways: ['Units first'] } };
  assert.deepEqual(plain(W.summaryOf(doc, 0)), plain(Core.summaryOf(doc, 0)));
  assert.deepEqual(plain(W.summaryOf(doc, 0).points.map(p => p.t)), [5000, 95000]);
  assert.equal(W.summaryOf({ status: 'working', summary: doc.summary }, 0), null);
  assert.equal(W.summaryOf({ status: 'done' }, 0), null);
  assert.equal(W.summaryPointAt(W.summaryOf(doc, 0), 6000), 0);
  assert.equal(W.summaryPointAt(W.summaryOf(doc, 0), 100000), 1);
  assert.equal(W.summaryPointAt(W.summaryOf(doc, 0), 1000), -1);
  // The Summary tab, and the way to the video and back.
  assert.deepEqual(plain(Core.STUDENT_TABS.map(t => t[0])), ['worksheets', 'answers', 'videos', 'summary', 'timeline']);
  assert.equal(Core.studentTab('#summary'), 'summary');
  assert.equal(Core.watchLink('ws1', { rec: 'r1', t: 95, course: 'c1', from: 'summary' }), 'watch.html?ws=ws1&rec=r1&t=95&c=c1&from=summary');
  assert.equal(W.watchLink('ws1', { rec: 'r1', t: 95, course: 'c1', from: 'summary' }), 'watch.html?ws=ws1&rec=r1&t=95&c=c1&from=summary');
  assert.equal(W.readQuery('?ws=ws1&from=summary').from, 'summary');
  assert.equal(W.readQuery('?ws=ws1&from=evil').from, '');
});
