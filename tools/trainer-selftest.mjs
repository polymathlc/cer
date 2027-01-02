// 🧠 ChungGPT trainer: LIVE check of the deployed chungTrainer function, run by
// .github/workflows/deploy-trainer.yml after each deploy. Made-up questions only, in a folder
// of its own that is cleared before and after. His own folder is never read.
//   1. nobody gets in without a sign-in, or with an account that is not his
//   2. no browser can read or write where it is kept, signed in or not
//   3. a whole learning round and a hidden round with the real ChungGPT
//   4. the CER bank can be read and cut into open-ended parts (counts only: logs are public)
//   TRAINER_DEPS=<dir with firebase-admin> node tools/trainer-selftest.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SELF_TEST_UID, isHidden } from '../trainer-function/functions/core.js';
import { partsOf, picturesOf, pictureType } from '../trainer-function/functions/bank.js';
import { createStore } from '../trainer-function/functions/store.js';
import Sec1 from '../trainer-function/functions/sec1.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(path.resolve(process.env.TRAINER_DEPS || path.join(root, 'trainer-function', 'functions')), 'package.json'));
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const PROJECT = 'mathgen--app', API_KEY = 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo', ORIGIN = 'https://polymathlc.com.sg';
const URL_ = 'https://us-central1-mathgen--app.cloudfunctions.net/chungTrainer';
let failures = 0;
const ok = (cond, what) => { console.log((cond ? '✅ ' : '❌ ') + what); if (!cond) failures++; return cond; };

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore(), store = createStore(db, { root: 'trainer-selftest' });
async function signIn(uid, claims) {
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + API_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: ORIGIN + '/trainer/' },
    body: JSON.stringify({ token: await getAuth().createCustomToken(uid, claims), returnSecureToken: true }) });
  return (await r.json()).idToken;
}
async function post(action, more = {}, idToken = me) {
  const began = Date.now(), r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(idToken ? { Authorization: 'Bearer ' + idToken } : {}) }, body: JSON.stringify({ action, ...more }), signal: AbortSignal.timeout(300000) });
  const d = await r.json().catch(() => ({}));
  return { ...d, status: r.status, seconds: Math.round((Date.now() - began) / 1000) };
}
const me = await signIn(SELF_TEST_UID, { chungTrainerSelfTest: true });
ok(!!me, 'the self-test account signs in');
await store.clear();
try {
  ok((await post('state', {}, '')).status === 401, 'without a sign-in it refuses');
  const plain = await signIn(SELF_TEST_UID), refused = await post('state', {}, plain);
  ok(refused.status === 403, 'an account that is not his is refused (' + refused.status + ')');

  const kept = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/onlineSettings/';
  for (const [who, headers] of [['signed out', {}], ['signed in', { Authorization: 'Bearer ' + plain }]]) {
    for (const [what, url, init] of [['read his state', 'trainer/private/state'], ['list his marks', 'trainer/marks'], ['list his lessons', 'trainer/lessons'], ['list the rounds', 'trainer/rounds'], ['read the spending', 'trainer/spend'],
      ['write a lesson', 'trainer/lessons/x?updateMask.fieldPaths=text', { method: 'PATCH', body: JSON.stringify({ fields: { text: { stringValue: 'x' } } }) }]]) {
      const r = await fetch(kept + url, { ...init, headers: { 'Content-Type': 'application/json', ...headers } });
      ok(r.status === 403, who + ', a browser cannot ' + what + ' (' + r.status + ')');
    }
  }

  // One learning round, as he would do it.
  let r = await post('next');
  if (!ok(r.status === 200 && r.round && r.round.stage === 'answer' && r.round.before.length > 20, 'ChungGPT answers a question first, in ' + r.seconds + ' s ' + (r.error || ''))) throw new Error('no round');
  console.log('   asked: ' + r.round.part.ask + '\n   ChungGPT: ' + r.round.before); r.round.students.forEach((s) => console.log('   made-up answer: ' + s.text));
  ok(r.round.students.length === 3 && new Set(r.round.students.map((s) => s.text)).size === 3, 'three different made-up answers');
  const id = r.round.id;
  r = await post('answer', { id, text: r.round.before + ' This is because of the change I have just described.', why: 'Always end by linking the cause back to what the question observed.' });
  ok(r.status === 200 && ['lesson', 'mark'].includes(r.round.stage), 'it thinks about his edit, in ' + r.seconds + ' s');
  if (r.round.stage === 'lesson') { console.log('   ' + r.round.proposed.understood); r.round.proposed.lessons.forEach((l) => console.log('   lesson: ' + l.text)); r = await post('lesson', { id, lessons: r.round.proposed.lessons.map((l) => ({ i: l.i, keep: true })) }); }
  ok(r.round.stage === 'mark' && (await post('lessons')).lessons.length >= 1, 'the lesson is learnt');
  const thought = await post('think', { id }); ok(thought.status === 200 && JSON.stringify(Object.keys(thought).filter((k) => !['ok', 'status', 'seconds'].includes(k))) === '["thought"]', 'it marks three answers, in ' + thought.seconds + ' s, and says nothing of them ' + [thought.code, thought.detail, thought.error].filter(Boolean).join(' | '));
  const wants = (await store.round(id)).students.map((s) => s.want), max = r.round.part.marks;
  // Against what each answer was written to earn, except one that he marks his own way.
  const his = wants.map((w, i) => (i === wants.indexOf(Math.max(...wants)) ? Math.max(0, max - 0.5) : w));
  r = await post('marks', { id, marks: his }); ok(r.status === 200 && r.round.stage === 'compare', 'his marks go in, then its marks show ' + [r.code, r.detail].filter(Boolean).join(' | ')); if (!r.round) throw new Error('no marks');
  const made = r.round.students.map((s, i) => [wants[i], s.ai]); console.log('   written to earn / ChungGPT gave, out of ' + max + ': ' + made.map((m) => m.join(' / ')).join(', '));
  ok(made.every(([w, a]) => Math.abs(w - a) <= Math.max(1, max / 2)) && made.some(([w, a]) => w === a), 'its marks are near what the answers were written to earn');
  r = await post('why', { id, whys: his.map((h, i) => (h === r.round.students[i].ai ? '' : 'It does not link the cause back to what the question observed.')) });
  ok(r.status === 200, 'it thinks about the marks, in ' + r.seconds + ' s');
  if (r.round.stage === 'lesson2') { r.round.proposed.lessons.forEach((l) => console.log('   lesson: ' + l.text)); r = await post('lesson', { id, lessons: r.round.proposed.lessons.map((l) => ({ i: l.i, keep: true })) }); }
  ok(r.round.stage === 'done', 'the round is done');

  // A hidden round: stand in for two more, so that the fourth comes up.
  for (const n of [1, 2]) await store.addRound({ kind: 'learn', stage: 'done', at: Date.now(), doneAt: Date.now(), partKey: 'x' + n, part: { topic: 'X', ask: 'x' }, before: 'x', after: 'x', why: '', students: [] });
  r = await post('next'); ok(r.status === 200 && r.round.kind === 'test' && r.round.stage === 'mark', 'a hidden question comes up, in ' + r.seconds + ' s ' + (r.error || ''));
  const lessons = (await post('lessons')).lessons.length, hid = r.round.id, w2 = (await store.round(hid)).students.map((s) => s.want);
  r = await post('marks', { id: hid, marks: w2 }); ok(r.status === 200 && r.round.stage === 'done', 'it is marked and done, in ' + r.seconds + ' s');
  ok((await post('lessons')).lessons.length === lessons, 'and taught it nothing');
  let t = (await post('test')).test; while (t && !t.done) t = (await post('test', { id: t.id })).test;
  const s = (await post('scores')).scores; ok(t && t.of === 3 && s.hidden.n === 3 && s.plain.n === 3 && s.tests.length === 1, 'the score page adds up: hidden ' + s.hidden.same + '%, nothing taught ' + s.plain.same + '%');
  // A second of silence: both transcribers answer, and nothing is made up.
  const wav = Buffer.alloc(44 + 32000); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 32000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
  const v = await post('transcribe', { audio: wav.toString('base64'), mime: 'audio/wav', seconds: 1 }); ok(v.status === 200, 'the microphone\'s way to words answers, in ' + v.seconds + ' s ' + (v.error || '')); console.log('   silence came back as ' + String(v.text || '').length + ' letters, ' + (v.choices || []).length + ' choices');
  const spend = (await post('state')).spend; ok(spend.month > 0 && spend.month < 5, 'this check cost US$' + spend.month.toFixed(2));
} finally { await store.clear(); }
ok(!Object.keys(await store.state()).length && !(await store.marks()).length, 'the made-up work is removed again');

// The real bank, read only: how much of it can be used. Never a word of it.
const own = await store.ownerUid(), custom = await store.customTopics(own); let questions = 0, broken = 0; const parts = [];
for await (const d of db.collection('users').doc(own || 'none').collection('questions').select('blocks', 'notInSyllabus', 'level', 'levels', 'topic', 'topic2', 'topics', 'los').stream()) { questions++; try { parts.push(...partsOf(d.id, d.data(), custom)); } catch (_) { broken++; } }
ok(parts.length > 50 && !broken, 'the CER bank: ' + questions + ' questions, ' + parts.length + ' open-ended parts, ' + parts.filter((p) => isHidden(p.qid)).length + ' of them hidden, ' + new Set(parts.map((p) => p.topic)).size + ' topics, ' + broken + ' unreadable');
ok(!parts.some((p) => Sec1.levelIsSec1(p.level) || Sec1.topicIsSec1(p.topic, custom)), 'no Secondary 1 question is among them');
const urls = parts.flatMap(picturesOf), some = urls.filter((_, i) => i % Math.max(1, Math.floor(urls.length / 100)) === 0).slice(0, 100);
const tried = await Promise.all(some.map(async (u) => { try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); return r.ok ? pictureType(Buffer.from(await r.arrayBuffer())) || 'another kind, labelled ' + (r.headers.get('content-type') || 'nothing') : 'refused with ' + r.status; } catch (_) { return 'no answer'; } }));
const kinds = tried.reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
ok(!some.length || tried.filter((k) => k.startsWith('image/')).length >= some.length * 0.7, 'pictures, ' + some.length + ' tried: ' + Object.entries(kinds).map(([k, n]) => n + ' ' + k).join(', '));
console.log('   where pictures are kept: ' + Object.entries(urls.reduce((m, u) => { const h = new URL(u).hostname; return { ...m, [h]: (m[h] || 0) + 1 }; }, {})).map(([h, n]) => n + ' at ' + h).join(', '));
const size = parts.map((p) => p.answer.length).sort((a, b) => a - b); console.log('   marks ' + JSON.stringify(parts.reduce((m, p) => ({ ...m, [p.marks]: (m[p.marks] || 0) + 1 }), {})) + ', middle answer ' + size[Math.floor(size.length / 2)] + ' letters, with a picture ' + parts.filter((p) => picturesOf(p).length).length);
if (failures) { console.error(failures + ' check(s) failed.'); process.exit(1); }
console.log('All live checks passed.');
process.exit(0);
