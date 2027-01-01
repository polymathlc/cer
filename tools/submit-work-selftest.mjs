// 📤 Submit for marking: LIVE check of the deployed onlineSubmissions function, run by
// .github/workflows/deploy-submissions.yml after each deploy. Made-up work only.
//   1. nobody gets in without a sign-in, or as a guest with no class
//   2. no browser can read or write where the work is kept, signed in or not
//   3. the self-test account (a custom token only the service account can mint) sends two
//      made-up pages to a class that does not exist, one page twice, and gets ONE PDF back
//   4. it cannot use the teacher's list; the teacher's list queries run (counts only)
//   5. Chung GPT really marks two drawn pages against a made-up answer key (about US$0.08 a
//      deploy), the sender is told nothing of it, and the teacher's screens stay shut to them
//   6. that marking follows a made-up rule like the ones Mr Chung teaches on /trainer, on its own topic
//      only, and his own rules are not read for it
//   7. everything it sent is removed again
//   SUBMIT_DEPS=<dir with firebase-admin> node tools/submit-work-selftest.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SELF_TEST_UID, SELF_TEST_COURSE } from '../submit-function/functions/core.js';
import { createStore } from '../submit-function/functions/store.js';
import Taught from '../submit-function/functions/taught.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(path.resolve(process.env.SUBMIT_DEPS || path.join(root, 'submit-function', 'functions')), 'package.json'));
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const PROJECT = 'mathgen--app', API_KEY = 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo', ORIGIN = 'https://polymathlc.com.sg';
const URL_ = process.env.SUBMIT_URL || 'https://us-central1-mathgen--app.cloudfunctions.net/onlineSubmissions';
// A 60 x 80 JPEG made for this check.
const PAGE = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCABQADwDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDs6KKKACiiigAooooAKKKKACiiqs2oWsEpjll2uvUbSf6UAWqKpf2tZf8APb/xxv8ACj+1rL/nt/443+FAF2iqX9rWX/Pb/wAcb/Cj+1rL/nt/443+FAF2iore4iuULwtuUHGcEc/jUtABXM6v/wAhKb/gP/oIrpq5nV/+QlN/wH/0EUAUqKKKACiiigDoNB/48n/66H+QrTrM0H/jyf8A66H+QrToAKo3OlQXM7Su8gZsZAIx0x6VeooAzP7Dtv7835j/AAo/sO2/vzfmP8K06KAMz+w7b+/N+Y/wo/sO2/vzfmP8K06KAILS0SziMcZYgtu+Y/59KnoooAKKKKACiiigAooooAKKKKAP/9k=';

let failures = 0;
const ok = (cond, what) => { console.log((cond ? '✅ ' : '❌ ') + what); if (!cond) failures += 1; };
async function post(body, idToken) {
  const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(idToken ? { Authorization: 'Bearer ' + idToken } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  const bytes = Buffer.from(await res.arrayBuffer());
  let data = null; try { data = JSON.parse(bytes.toString()); } catch (_) { /* a PDF */ }
  return { status: res.status, type: res.headers.get('content-type') || '', bytes, data };
}
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const custom = await getAuth().createCustomToken(SELF_TEST_UID, { submissionSelfTest: true });
const signIn = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + API_KEY, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Referer: ORIGIN + '/online/' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
const idToken = (await signIn.json()).idToken;
ok(!!idToken, 'the self-test account signs in (' + signIn.status + ')');

// A made-up rule, silly on purpose so that it shows, kept where only this check's marking looks.
// It goes in before the first send: a server keeps what it read, and "nothing taught" too, for a minute.
const ruleHome = getFirestore().doc('onlineSettings/trainer-selftest-online'), TOPIC = 'Water and the water cycle';
const rule = 'On every question about water, begin the reason for a lost mark with the two words "Second look" and then a colon.';
await ruleHome.collection('private').doc('taught').set({ at: Date.now(), v: JSON.stringify({ at: Date.now(), apps: {}, subjects: { science: { topics: [TOPIC], off: [], writing: [], pairs: [], markOn: [TOPIC], marking: [{ text: rule, topic: TOPIC }], marks: [] } } }) });
ok(Taught.selfTestDoc('online') === ruleHome.path + '/private/taught', 'the made-up rule is where the marking looks');
ok((await post({ action: 'mine' })).status === 401, 'without a sign-in it refuses');
const id = 'selftest' + Date.now().toString(36).padStart(16, '0');
const kept = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/onlineSettings/submissions/items';
await post({ action: 'clean' }, idToken);
const started = await post({ action: 'start', id, courseId: SELF_TEST_COURSE.id, worksheetId: SELF_TEST_COURSE.worksheetIds[0], child: 'test-one', pages: 2 }, idToken);
ok(started.status === 200 && started.data.state === 'uploading', 'a send starts (' + started.status + ' ' + ((started.data && started.data.error) || '') + ')');
ok((await post({ action: 'start', id: id + 'x', courseId: SELF_TEST_COURSE.id, worksheetId: SELF_TEST_COURSE.worksheetIds[0], child: 'test-two', pages: 1 }, idToken)).status === 403, 'a brother or sister in another class is refused');
ok((await post({ action: 'page', id, n: 1, jpeg: PAGE }, idToken)).status === 200, 'page 1 goes up');
const early = await post({ action: 'finish', id, pages: 2 }, idToken);
ok(early.status === 409 && String(early.data.missing) === '2', 'Finish waits for page 2');
ok((await post({ action: 'page', id, n: 1, jpeg: PAGE }, idToken)).status === 200 && (await post({ action: 'page', id, n: 2, jpeg: PAGE }, idToken)).status === 200, 'page 1 again and page 2 go up');
const done = await post({ action: 'finish', id, pages: 2 }, idToken);
ok(done.status === 200 && done.data.submission.pages === 2 && done.data.submission.childName === 'Test One', 'it is sent, two pages, under the right child');
const pdf = await post({ action: 'pdf', id }, idToken);
ok(pdf.status === 200 && pdf.type.startsWith('application/pdf') && pdf.bytes.subarray(0, 5).toString() === '%PDF-' && (pdf.bytes.toString('latin1').match(/\/Type \/Page /g) || []).length === 2, 'it comes back as one PDF with two pages');
ok((await post({ action: 'mine' }, idToken)).data.items.some((x) => x.id === id), 'the sender sees it in their list');
ok((await post({ action: 'list' }, idToken)).status === 403 && (await post({ action: 'mark', id, marked: true }, idToken)).status === 403, 'the sender cannot use the teacher\'s list');

// Straight at the database, the way a stranger or a curious student would.
for (const [who, headers] of [['signed out', {}], ['signed in', { Authorization: 'Bearer ' + idToken }]]) {
  for (const [what, url, init] of [['read a submission', kept + '/' + id], ['read a page', kept + '/' + id + '/pages/1'], ['list them all', kept],
    ['write one', kept + '/' + id + '?updateMask.fieldPaths=childName', { method: 'PATCH', body: JSON.stringify({ fields: { childName: { stringValue: 'x' } } }) }], ['delete one', kept + '/' + id, { method: 'DELETE' }]]) {
    const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...headers } });
    ok(r.status === 403, who + ', a browser cannot ' + what + ' (' + r.status + ')');
  }
}
const store = createStore(getFirestore());
const [waiting, recent] = [await store.unmarked(), await store.recent(0, 5)];
ok(Array.isArray(waiting) && recent.length >= 1, 'the teacher\'s list can be read by the function');

/* ---- Chung GPT's marking, on drawn pages (tools/submit-fixtures) ---- */
const fx = (name) => fs.readFileSync(path.join(root, 'tools/submit-fixtures', name));
const home = getFirestore().collection('onlineSettings').doc('submissions');
await home.collection('keys').doc('selftest-read').delete();
await home.collection('keys').doc('selftest').set({ pdf: fx('key.pdf'), pages: 2 });
const mid = 'selfmark' + Date.now().toString(36).padStart(16, '0');
await post({ action: 'start', id: mid, courseId: SELF_TEST_COURSE.id, worksheetId: SELF_TEST_COURSE.worksheetIds[0], child: 'test-one', pages: 2 }, idToken);
for (const n of [1, 2]) await post({ action: 'page', id: mid, n, jpeg: fx('page-' + n + '.jpg').toString('base64') }, idToken);
ok((await post({ action: 'finish', id: mid, pages: 2 }, idToken)).status === 200, 'two drawn pages are sent');
for (const body of [{ action: 'marking', id: mid }, { action: 'picture', id: mid, n: 1 }, { action: 'save', id: mid, rev: 0, pages: [{ n: 1, marks: [] }] }, { action: 'remark', id: mid }, { action: 'release', id: mid, released: true }]) {
  ok((await post(body, idToken)).status === 403, 'the sender cannot use the marking screen (' + body.action + ')');
}
const from = Date.now();
let d = null;
while (Date.now() - from < 8 * 60000) {
  d = await store.get(mid);
  if (d && d.ai && (d.ai.state === 'ready' || d.ai.state === 'failed')) break;
  await new Promise((r) => setTimeout(r, 5000));
}
const ai = (d && d.ai) || {};
ok(ai.state === 'ready', 'Chung GPT marked them in ' + Math.round((Date.now() - from) / 1000) + ' s (' + ai.state + ' ' + (ai.code || '') + '), cost US$' + Number(ai.usd || 0).toFixed(3) + ', key ' + ai.keyFrom);
if (ai.state === 'ready') {
  const pages = await store.marking(mid), all = pages.flatMap((p) => p.marks.map((m) => ({ ...m, n: p.n })));
  for (const m of all) console.log('   p' + m.n + ' ' + JSON.stringify([m.q, m.v, m.got + '/' + m.of, m.text, m.said, m.doubt, [m.b.x, m.b.y, m.b.w, m.b.h].map(Math.round), m.keyed]));
  const first = await store.firstMarking(mid);
  ok(first.length === pages.length && JSON.stringify(first.map((p) => p.marks.length)) === JSON.stringify(pages.map((p) => p.marks.length)), 'what Chung GPT gave first is kept apart (' + first.length + ' pages)');
  const truth = JSON.parse(fx('truth.json').toString()), flat = (q) => String(q).replace(/[^0-9a-z]/gi, '').toLowerCase();
  const find = (n, q) => all.find((m) => m.n === n && flat(m.q) === flat(q)) || {};
  // What any fair marker gives these answers.
  for (const [n, q, want] of [[1, '1', ['right']], [1, '2', ['wrong']], [1, '3(a)', ['part', 'wrong']], [1, '4(b)', ['wrong']], [1, '5', ['blank']], [2, '1', ['part']], [2, '2', ['right']], [2, '4', ['wrong', 'part']]]) {
    ok(want.includes(find(n, q).v), 'page ' + n + ' question ' + q + ' is ' + want.join(' or ') + ' (' + find(n, q).v + ')');
  }
  ok(all.filter((m) => m.v === 'wrong' || m.v === 'part').every((m) => m.text.length > 8), 'every lost mark has its reason');
  const lost = all.filter((m) => m.v === 'wrong' || m.v === 'part'), follows = (m) => /^\W*second look/i.test(m.text);
  ok(ai.taught === 1 && follows(find(1, '3(a)')), 'the marking follows the made-up rule on water (' + ai.taught + ' rule, ' + lost.filter(follows).length + ' of ' + lost.length + ' reasons)');
  ok(!lost.some((m) => m.n === 2 && follows(m)), 'and not on the maths page');
  // Each box must touch the writing it speaks of, or its tick would stand beside another answer.
  let off = 0;
  for (const [n, t] of [[1, truth.science], [2, truth.maths]]) for (const q of Object.keys(t).filter((k) => !/ans/.test(k))) {
    const b = find(n, q).b; if (!b) { off++; continue; }
    const k = 1000 / 1414, [x0, y0, x1, y1] = t[q].map((v) => v * k), a = t[q + ' ans'] ? t[q + ' ans'].map((v) => v * k) : [x0, y0, x1, y1];
    const hit = (p) => b.x < p[2] + 12 && b.x + b.w > p[0] - 12 && b.y < p[3] + 12 && b.y + b.h > p[1] - 12;
    if (!hit([x0, y0, x1, y1]) && !hit(a)) { off++; console.log('   off: page ' + n + ' ' + q); }
  }
  ok(off <= 1, 'the marks stand on the right answers (' + off + ' off)');
  ok(d.score.of > 0 && d.score.blank >= 1, 'there is a score: ' + d.score.got + '/' + d.score.of + ', ' + d.score.blank + ' blank');
  const mineNow = (await post({ action: 'mine' }, idToken)).data.items.find((x) => x.id === mid);
  ok(mineNow && !('ai' in mineNow) && !('score' in mineNow) && !('returned' in mineNow), 'the sender is told nothing of the marking');
  const clear = await post({ action: 'pdf', id: mid }, idToken);
  ok(clear.status === 200 && !clear.bytes.toString('latin1').includes(' RG '), 'and their PDF has no marks on it');
}
for (const [what, url] of [['the marks', kept + '/' + mid + '/marking/1'], ['the first marks', kept + '/' + mid + '/first/1-1'], ['an answer key', kept.replace(/items$/, 'keys') + '/selftest'], ['the spending', kept.replace(/items$/, 'spend')]]) {
  for (const headers of [{}, { Authorization: 'Bearer ' + idToken }]) ok((await fetch(url, { headers })).status === 403, 'a browser cannot read ' + what);
}
await getFirestore().recursiveDelete(ruleHome);
ok(!(await ruleHome.collection('private').doc('taught').get()).exists, 'the made-up rule is removed again');
const cleaned = await post({ action: 'clean' }, idToken);
ok(cleaned.status === 200 && cleaned.data.removed === 2 && !(await store.get(mid)) && !(await store.marking(mid)).length && !(await store.get(id)) && !(await store.pageNumbers(id)).length, 'the made-up work is removed again');
if (failures) { console.error(failures + ' check(s) failed.'); process.exit(1); }
console.log('All live checks passed.');
