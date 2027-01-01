// ✂️ Polymath Online — the lesson video editor's rules (online/video-edit-core.js,
// v1.34.0), the portal's 🎥 Video recordings list (portal-core.js) and the
// player's edited lengths (watch-core.js).
//
// Zhi Kai, 19 Dec 2026: "add a built-in editor under Video Recording so I can
// edit recordings. Give the editor useful video-editing functions. Once I
// click Save, automatically update the edited recording for all students."
//
//   node --test tools/video-editor-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const E = require('../online/video-edit-core.js');
globalThis.window = globalThis.window || globalThis;
await import('../online/portal-core.js');
await import('../online/watch-core.js');
const Core = globalThis.PolymathOnlineCore;
const W = globalThis.PolymathWatchCore;

const BUCKET = 'mathgen--app.firebasestorage.app';
const link = (name, token = 'tok') => 'https://firebasestorage.googleapis.com/v0/b/' + BUCKET + '/o/' + encodeURIComponent(name) + '?alt=media&token=' + token;
const LIVE = link('pdf-annotator/lesson-liveclass-e1766052000000abc.webm');
const plain = v => JSON.parse(JSON.stringify(v));

test('only Ans Key lesson files can be edited, named the same way the server names them', () => {
  assert.deepEqual(E.lessonFile(LIVE), { name: 'pdf-annotator/lesson-liveclass-e1766052000000abc.webm', key: 'lesson-liveclass-e1766052000000abc', ext: 'webm', audioOnly: false });
  assert.equal(E.lessonFile(link('pdf-annotator/lesson-ws1-r1.m4a')).audioOnly, true);
  ['https://youtu.be/abc', 'https://www.dropbox.com/s/x/l.mp4', link('pdf-annotator/ws1.pdf'), link('pdf-annotator/lesson-a-b.webm.part-0001'),
    link('pdf-annotator/lesson-edits/lesson-a-b.original.webm'), LIVE.replace(BUCKET, 'other'), LIVE.replace('https:', 'http:'), 'not a link'].forEach(u => {
    assert.equal(E.lessonFile(u), null, u);
  });
  assert.ok(E.sameFile(LIVE, LIVE.replace('token=tok', 'token=other')), 'the same file whatever token the link carries');
  assert.ok(!E.sameFile(LIVE, link('pdf-annotator/lesson-liveclass-other.webm')));
  // The portal list agrees about which rows get ✂️ Edit video.
  assert.equal(Core.isEditableUrl(LIVE), true);
  assert.equal(Core.isEditableUrl('https://youtu.be/abc'), false);
  assert.equal(Core.isEditableUrl(link('pdf-annotator/lesson-a-b.webm.part-0001')), false);
});

test('ranges: tidied, joined, subtracted', () => {
  assert.deepEqual(E.cleanRanges([[5000, 8000], [1000, 2000], [7000, 9000], [-50, 400], [9500, 99999], { s: 3000, e: 3500 }, [8, 'x']], 10000),
    [[0, 400], [1000, 2000], [3000, 3500], [5000, 9000], [9500, 10000]]);
  assert.deepEqual(E.cleanRanges([[6000, 2000]], 10000), [[2000, 6000]], 'a range dragged backwards');
  assert.deepEqual(E.subtractRange([[0, 10000]], 2000, 3000), [[0, 2000], [3000, 10000]]);
  assert.deepEqual(E.subtractRange([[0, 1000], [2000, 3000]], 500, 2500), [[0, 500], [2500, 3000]]);
  assert.deepEqual(E.inRanges([[1000, 2000]], 1500), [1000, 2000]);
  assert.equal(E.inRanges([[1000, 2000]], 2000), null, 'the end is not in it');
});

test('the tools: cut, keep only, trim, mute, hide, put back, split', () => {
  const T = 60000;
  let p = E.emptyPlan();
  p = E.applyTool(p, 'cut', 10000, 20000, T);
  assert.deepEqual(p.cuts, [[10000, 20000]]);
  assert.equal(E.editedLength(p, T), 50000);
  p = E.applyTool(p, 'cut', 15000, 25000, T);
  assert.deepEqual(p.cuts, [[10000, 25000]], 'overlapping cuts join');
  p = E.applyTool(p, 'uncut', 12000, 13000, T);
  assert.deepEqual(p.cuts, [[10000, 12000], [13000, 25000]], 'put back a bit of a cut');
  p = E.applyTool(p, 'mute', 30000, 35000, T);
  p = E.applyTool(p, 'blank', 40000, 41000, T);
  assert.deepEqual([p.mutes, p.blanks], [[[30000, 35000]], [[40000, 41000]]]);
  p = E.applyTool(p, 'restore', 0, T, T);
  assert.ok(E.isEmptyPlan(p), 'Put back on the whole video undoes everything');
  const keep = E.applyTool(E.emptyPlan(), 'keep', 5000, 50000, T);
  assert.deepEqual(keep.cuts, [[0, 5000], [50000, 60000]]);
  assert.deepEqual(E.trimStart(E.emptyPlan(), 3000, T).cuts, [[0, 3000]]);
  assert.deepEqual(E.trimEnd(E.emptyPlan(), 57000, T).cuts, [[57000, 60000]]);
  const s = E.split(E.split(E.emptyPlan(), 20000, T), 10000, T);
  assert.deepEqual(s.splits, [10000, 20000]);
  assert.deepEqual(E.pieces(s, T).map(x => [x.s, x.e, x.cut]), [[0, 10000, false], [10000, 20000, false], [20000, 60000, false]]);
  const cutMiddle = E.applyTool(s, 'cut', 10000, 20000, T);
  assert.deepEqual(E.pieces(cutMiddle, T).map(x => x.cut), [false, true, false]);
  assert.deepEqual(plain(E.pieceAt(cutMiddle, T, 15000)), { s: 10000, e: 20000, cut: true });
  assert.deepEqual(E.unsplit(s, 10002).splits, [20000]);
  assert.deepEqual(E.split(E.emptyPlan(), 0, T).splits, [], 'never at the very start');
  assert.deepEqual(E.removeChange(E.applyTool(E.emptyPlan(), 'mute', 1, 2000, T), 'mute', 0).mutes, []);
  assert.equal(E.setValue(E.emptyPlan(), 'volume', 9).volume, 3);
  assert.equal(E.setValue(E.emptyPlan(), 'fadeOut', 99999).fadeOut, 3000);
});

test('two clocks: what students see, and preview skipping the cuts', () => {
  const T = 20000;
  const p = E.applyTool(E.emptyPlan(), 'cut', 2000, 8000, T);
  assert.deepEqual(E.keepRanges(p, T), [[0, 2000], [8000, 20000]]);
  assert.equal(E.toEdited(p, T, 1000), 1000);
  assert.equal(E.toEdited(p, T, 5000), -1);
  assert.equal(E.toEdited(p, T, 9000), 3000);
  assert.equal(E.toOriginal(p, T, 3000), 9000);
  assert.equal(E.toOriginal(p, T, 2000), 2000);
  assert.equal(E.playFrom(p, T, 5000), 8000, 'in a cut, play on from its end');
  assert.equal(E.playFrom(p, T, 1000), 1000);
  assert.equal(E.playFrom(E.applyTool(E.emptyPlan(), 'cut', 15000, 20000, T), T, 16000), null, 'a cut to the end stops');
});

test('what Save sends, and what it refuses', () => {
  const T = 20000;
  const p = E.split(E.applyTool(E.emptyPlan(), 'cut', 2000, 8000, T), 1000, T);
  assert.deepEqual(E.planForRequest(p, T), { cuts: [[2000, 8000]], mutes: [], blanks: [], volume: 1, fadeIn: 0, fadeOut: 0 }, 'splits are the editor\u2019s own');
  assert.ok(E.samePlan(p, E.applyTool(E.emptyPlan(), 'cut', 2000, 8000, T)), 'splits do not make it a different video');
  assert.equal(E.problem(E.applyTool(E.emptyPlan(), 'cut', 0, 19500, T), T), 'The edit cuts the whole video. Keep at least one second.');
  assert.match(E.problem(p, T, { timed: true }), /replays your writing/);
  assert.equal(E.problem(E.applyTool(E.emptyPlan(), 'mute', 0, 1000, T), T, { timed: true }), '', 'a writing replay can still have its sound changed');
  assert.match(E.problem(E.applyTool(E.emptyPlan(), 'blank', 0, 1000, T), T, { audioOnly: true }), /no picture/);
  assert.match(E.problem(p, 0), /still being read/);
  // The server's stored plan ({s, e}) back into the editor.
  assert.deepEqual(E.planFromStored({ cuts: [{ s: 2000, e: 8000 }], mutes: [], blanks: [{ s: 1, e: 2 }], volume: 1.5, fadeIn: 0, fadeOut: 1000 }, T),
    { cuts: [[2000, 8000]], mutes: [], blanks: [[1, 2]], volume: 1.5, fadeIn: 0, fadeOut: 1000, splits: [] });
});

test('words on the screen: times, typed times, the summary, ruler ticks, Save time, save status', () => {
  assert.equal(E.formatTime(0), '0:00');
  assert.equal(E.formatTime(724300, true), '12:04.3');
  assert.equal(E.formatTime(3729000), '1:02:09');
  assert.equal(E.parseTime('1:02:09.5'), 3729500);
  assert.equal(E.parseTime('75'), 75000);
  assert.ok(Number.isNaN(E.parseTime('1:75')));
  assert.ok(Number.isNaN(E.parseTime('abc')));
  const T = 3600000;
  let p = E.applyTool(E.emptyPlan(), 'cut', 0, 252000, T);
  p = E.applyTool(p, 'mute', 600000, 610000, T);
  p = E.setValue(p, 'volume', 1.5);
  const sum = E.summary(p, T);
  assert.equal(sum.words, 'Cut 1 part (4:12) · Muted 1 · Louder (150%)');
  assert.equal(sum.editedMs, T - 252000);
  assert.equal(E.summary(E.emptyPlan(), T).words, 'No changes yet');
  assert.deepEqual(E.changeRows(p, T).map(r => r.kind), ['cut', 'mute']);
  const tk = E.ticks(0, 60000, 700);
  assert.ok(tk.list.length >= 5 && tk.list.length <= 12, 'about one label every 70 px or more');
  assert.equal(tk.list[0].label, '0:00');
  assert.ok(E.estimateMinutes(E.applyTool(E.emptyPlan(), 'cut', 0, 1000, T), T, 900 * 1024 * 1024) >= 15, 'an hour re-made takes a while');
  assert.ok(E.estimateMinutes(E.setValue(E.emptyPlan(), 'volume', 2), T, 900 * 1024 * 1024) <= 3, 'a sound-only save is quick');
  assert.equal(E.saveStatus({ state: 'working', stage: 'render', pct: 42, startedAt: 1000 }, 2000).words, 'Making the edited video · 42%');
  assert.equal(E.saveStatus({ state: 'working', startedAt: 0 }, 70 * 60000).state, 'failed', 'a save that died part-way');
  assert.equal(E.saveStatus({ state: 'failed', error: 'x' }).words, 'x');
  assert.equal(E.saveStatus(null).state, 'idle');
});

test('the AI question marks on the ORIGINAL clock, from the copy kept before the first edit', () => {
  const live = { r1: { marks: [{ t: 1000, q: 1 }, { t: 3000, q: 3, part: '(a)' }] } };
  assert.deepEqual(E.marksForTimeline(live, null, ['r1'], 20000).map(m => [m.label, m.t]), [['Q1', 1000], ['Q3(a)', 3000]]);
  const editDoc = { marksOriginal: { r1: { marks: [{ t: 1000, q: 1 }, { t: 9000, q: 3, part: 'a' }] } } };
  assert.deepEqual(E.marksForTimeline(live, editDoc, ['r1'], 20000).map(m => [m.label, m.t]), [['Q1', 1000], ['Q3(a)', 9000]]);
});

test('undo and redo, and the draft kept on this device', () => {
  const hist = E.createHistory(E.emptyPlan());
  assert.equal(hist.canUndo(), false);
  hist.push(E.applyTool(hist.get(), 'cut', 0, 1000, 5000));
  hist.push(E.applyTool(hist.get(), 'mute', 2000, 3000, 5000));
  assert.equal(hist.push(hist.get()), false, 'no step for no change');
  assert.ok(hist.undo());
  assert.deepEqual(hist.get().mutes, []);
  assert.ok(hist.redo());
  assert.deepEqual(hist.get().mutes, [[2000, 3000]]);
  hist.undo(); hist.push(E.setValue(hist.get(), 'volume', 2));
  assert.equal(hist.canRedo(), false, 'a new change drops the redo');
  assert.equal(E.draftKey('lesson-x'), 'polymathOnline.videoEdit.lesson-x');
  const d = E.readDraft(JSON.stringify({ plan: { cuts: [[1, 2000]] }, at: 5 }), 5000);
  assert.deepEqual(d.plan.cuts, [[1, 2000]]);
  assert.equal(E.readDraft('nonsense', 5000), null);
});

test('the portal: recordings know their link and length kind; an edit shows its length; the admin list', () => {
  const anns = [
    { id: 'L1', type: 'video', url: LIVE, ts: 20, liveClassVideo: 'lc:job1', durationMs: 3600000 },
    { id: 'R1', type: 'video', url: link('pdf-annotator/lesson-ws1-R1.webm'), ts: 10, lessonRecording: { version: 1, duration: 600000, manifestUrl: link('pdf-annotator/lesson-ws1-R1.json') } },
    { id: 'Y', type: 'video', url: 'https://youtu.be/x' }
  ];
  const recs = plain(Core.lessonRecordings(JSON.stringify(anns)));
  assert.deepEqual(recs.map(r => [r.id, r.url === anns.find(a => a.id === r.id).url, r.live, r.timed]), [['L1', true, true, false], ['R1', true, false, true]]);
  const edited = Core.withEdits(recs, { L1: { at: 5, durationMs: 3000000, originalMs: 3600000, key: 'lesson-liveclass-e1766052000000abc', cuts: 2 } });
  assert.equal(edited[0].duration, 3000);
  assert.equal(edited[0].edited.cuts, 2);
  assert.equal(edited[1].edited, undefined);
  assert.equal(Core.recordingEdit({ L1: { durationMs: -1 } }, 'L1'), null);
  assert.equal(Core.recordingEdit({ L1: { durationMs: 5 } }, 'toString'), null, 'only its own keys');
  const course = { id: 'c1', worksheetIds: ['a', 'b'] };
  const rows = plain(Core.editorRows(course, { a: { name: 'Fractions 1' }, b: { name: 'Fractions 2' } }, { b: edited }));
  assert.deepEqual(rows.map(r => [r.id, r.seq, r.name, r.recordings.map(x => [x.id, x.editable])]), [['b', 1, 'Fractions 2', [['L1', true], ['R1', true]]]]);
});

test('the player plays the edit at its edited length', () => {
  const anns = JSON.stringify([{ id: 'L1', type: 'video', url: LIVE, ts: 20, liveClassVideo: 'lc:job1', durationMs: 3600000 }]);
  const lessons = W.lessonsOf(anns, [], null, null);
  W.applyEdits(lessons, { L1: { durationMs: 3000000 } });
  assert.equal(lessons[0].durationMs, 3000000);
  assert.equal(lessons[0].url, LIVE, 'the same link: it now holds the edited file');
  W.applyEdits(lessons, { L1: { durationMs: 'x' } });
  assert.equal(lessons[0].durationMs, 3000000, 'nonsense changes nothing');
});

test('the glue: the page loads the editor, the admin tab lists recordings, Save goes to Ans Key\u2019s editor', () => {
  const html = fs.readFileSync(new URL('../online/index.html', import.meta.url), 'utf8');
  const portal = fs.readFileSync(new URL('../online/portal.js', import.meta.url), 'utf8');
  const editor = fs.readFileSync(new URL('../online/video-editor.js', import.meta.url), 'utf8');
  assert.match(html, /<script src="video-edit-core\.js\?v=[\d.]+"><\/script>\n<script src="video-editor\.js\?v=[\d.]+"><\/script>\n<script src="portal\.js\?v=1\.(?:3[4-9]|[4-9]\d)\.\d+"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="video-editor\.css\?v=[\d.]+">/);
  assert.match(portal, /\['videos', '🎥 Video recordings', ''\]/);
  assert.match(portal, /case 'edit-video': openVideoEditor\(id, el\.dataset\.rec, el\); break;/);
  assert.match(portal, /html \+= videoRecordingsSectionHtml\(course, true\);/);
  assert.match(portal, /canSave: Core\.normalizeEmail\(state\.user && state\.user\.email\) === TEACHER_EMAIL/);
  assert.equal(E.ENDPOINT, 'https://us-central1-mathgen--app.cloudfunctions.net/ansKeyLessonEdit');
  assert.match(editor, /fetch\(Core\.ENDPOINT, \{/);
  assert.match(editor, /Authorization: 'Bearer ' \+ token/);
});
