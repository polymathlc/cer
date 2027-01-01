// 📤 Submit for marking: LIVE check of the deployed onlineSubmissions function, run by
// .github/workflows/deploy-submissions.yml after each deploy. Made-up work only.
//   1. nobody gets in without a sign-in, or as a guest with no class
//   2. no browser can read or write where the work is kept, signed in or not
//   3. the self-test account (a custom token only the service account can mint) sends two
//      made-up pages to a class that does not exist, one page twice, and gets ONE PDF back
//   4. it cannot use the teacher's list; the teacher's list queries run (counts only)
//   5. everything it sent is removed again
//   SUBMIT_DEPS=<dir with firebase-admin> node tools/submit-work-selftest.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SELF_TEST_UID, SELF_TEST_COURSE } from '../submit-function/functions/core.js';
import { createStore } from '../submit-function/functions/store.js';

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
const cleaned = await post({ action: 'clean' }, idToken);
ok(cleaned.status === 200 && cleaned.data.removed === 1 && !(await store.get(id)) && !(await store.pageNumbers(id)).length, 'the made-up work is removed again');
if (failures) { console.error(failures + ' check(s) failed.'); process.exit(1); }
console.log('All live checks passed.');
