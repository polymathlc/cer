// ✅ The teacher's marking screen in a real browser, against the function's REAL rules and its
// real marker (submit-function/functions) on an in-memory store. Made-up work (the drawn pages
// of tools/submit-fixtures) and a stand-in for Chung GPT. Laptop, iPad and phone.
//   PW=<playwright/index.mjs> ONLINE_SCREENSHOTS=<dir> node tools/submit-mark-browser-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createService } from '../submit-function/functions/service.js';
import { SubmitError } from '../submit-function/functions/core.js';
import { AiError, marksFrom } from '../submit-function/functions/ai.js';
import { createMarker } from '../submit-function/functions/marker.js';
import { memoryStore } from './submit-memory-store.mjs';

const M = createRequire(import.meta.url)('../online/submit-marks.js');
const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fake = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');
const shots = path.resolve(process.env.ONLINE_SCREENSHOTS || path.join(root, '..', 'submit-mark-validation'));
fs.mkdirSync(shots, { recursive: true });
let checks = 0;
function check(name, c, d = '') { checks++; console.log((c ? '✓ ' : '✗ ') + name + (c ? '' : ' · ' + d)); }

/* ---- Made-up accounts and one class ---- */
const docs = { 'onlineCourses/p5sci': { title: '', level: 'P5', subject: 'science', day: 'Friday', slot: 0, worksheetIds: ['w1', 'w2'], currentIndex: 0, currentDocId: 'w1', releasedThrough: 1 } };
['Water and its 3 States', 'The Water Cycle'].forEach((name, i) => { docs['pdfAnnotator/w' + (i + 1)] = { name, level: 'P5', subject: 'science', onlineCourseId: 'p5sci', onlineSeq: i, listOrder: i, storagePath: 'pdf-annotator/w' + (i + 1) + '.pdf', pageCount: 2, annotations: '[]' }; });
docs['studentAccess/ada'] = { uid: 'ada', status: 'approved', childCount: 1, children: [{ name: 'Ada Test', level: 'P5', subjects: 'science' }] };
const USERS = { ada: { uid: 'ada', email: 'ada@example.com', displayName: 'Ada Test' }, teacher: { uid: 'teacher', email: 'chungzhikai@gmail.com', displayName: 'Zhi Kai Chung' } };

/* ---- The stand-in for Chung GPT: what it would say of the two drawn pages ---- */
const truth = JSON.parse(fs.readFileSync(path.join(root, 'tools/submit-fixtures/truth.json'), 'utf8'));
const say = (page, number, verdict, got, of, why = '', more = {}) => ({ number, verdict, marks_given: got, marks_total: of, why_lost: why, wrote: 'what was written', correct_answer: 'the answer in the key', from_key: true, sure: true, look_at: '',
  box: truth[page][number].map((v, i) => Math.round(v / (i % 2 ? 2000 : 1414) * 999)), ...more });
const ANSWERS = [
  [say('science', '1', 'correct', 1, 1), say('science', '2', 'wrong', 0, 1, 'Pure ice melts at 0 °C. Water boils at 100 °C.'),
    say('science', '3(a)', 'partial', 1, 2, 'You said the water dried up. Say why: it gained heat from the surroundings and evaporated.'),
    say('science', '3(b)', 'partial', 1.5, 2, 'Also say that the water gains heat more slowly in the shade.', { sure: false, look_at: 'The reason may be enough for both marks.' }),
    say('science', '4(a)', 'correct', 1, 1), say('science', '4(b)', 'wrong', 0, 1, 'The droplets come from water vapour in the surrounding air, not from inside the can.'), say('science', '5', 'blank', 0, 1)],
  [say('maths', '1', 'partial', 1, 3, '60 / 5 = 12, not 14. So Ben gets 3 x 12 = 36.'), say('maths', '2', 'correct', 2, 2), say('maths', '3', 'partial', 1.5, 2, 'The unit is missing: 30 000 cm3.'), say('maths', '4', 'wrong', 0, 1, '9 : 12 can still be divided by 3. The simplest form is 3 : 4.')],
];
const gpt = { hold: null, fail: '', calls: 0 };
const ai = { async readKey() { return [{ page: 1, number: '1', question: 'Q', answer: 'evaporation', marks: 1 }]; },
  async markPage(p) { gpt.calls++; if (p.n === 2) await gpt.hold; if (gpt.fail) throw new AiError(gpt.fail); return { marks: marksFrom({ answers: ANSWERS[(p.n - 1) % 2] }, p.w, p.h), note: '', kind: 'work' }; } };
const { store, items, marking } = memoryStore({
  async sender(t) { return { record: docs['studentAccess/' + t.uid] || null, member: null }; },
  async course(id) { return docs['onlineCourses/' + id] || null; }, async worksheetName(id) { return (docs['pdfAnnotator/' + id] || {}).name || ''; },
  async keySource() { return { id: 'k', ws: 'w1', day: '2026-12-18', url: 'u', pages: 2, from: 'own' }; }, onQueued: (id) => marker.mark(id),
});
const marker = createMarker({ store, ai });
const run = createService({ store });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.svg': 'image/svg+xml' };
const line = { refuseSaves: 0 };
const as = (user) => ({ ...user, email_verified: true, firebase: { sign_in_provider: 'google.com' } });
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/api') {
    const file = path.join(root, decodeURIComponent(url.pathname).replace(/\/$/, '/index.html'));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
    return;
  }
  const parts = []; for await (const c of req) parts.push(c);
  const body = JSON.parse(Buffer.concat(parts).toString()), user = USERS[String(req.headers.authorization || '').replace('Bearer token-', '')];
  if (body.action === 'save' && line.refuseSaves > 0) { line.refuseSaves--; res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"ok":false}'); return; }
  try {
    const out = await run(user ? as(user) : null, body);
    if (out.pdf) res.writeHead(200, { 'Content-Type': 'application/pdf' }).end(out.pdf);
    else if (out.jpeg) res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(out.jpeg);
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, ...out }));
  } catch (e) {
    if (!(e instanceof SubmitError)) console.error(e);
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, code: e.code, error: e.message }));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
const jpegs = [1, 2].map((n) => fs.readFileSync(path.join(root, 'tools/submit-fixtures/page-' + n + '.jpg')));
async function send(id, sheet = 'w1', count = 2) {
  const who = as(USERS.ada);
  await run(who, { action: 'start', id, courseId: 'p5sci', worksheetId: sheet, child: '', pages: count });
  for (let n = 1; n <= count; n++) await run(who, { action: 'page', id, n, jpeg: jpegs[(n - 1) % 2].toString('base64') });
  await run(who, { action: 'finish', id, pages: count });
}
const settled = async (id) => { for (let i = 0; i < 200; i++) { const a = items.get(id).ai; if (a.state === 'ready' || a.state === 'failed') return a; await new Promise((r) => setTimeout(r, 25)); } throw new Error('never marked'); };
const ID = (c) => c.repeat(24);
const marksOf = (id, n) => marking.get(id).get(n).marks;
const pdfOf = async (who, id) => (await run(as(USERS[who]), { action: 'pdf', id })).pdf.toString('latin1');

const browser = await chromium.launch();
async function open(who, { width = 1366, height = 820, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch && width < 700, reducedMotion: 'reduce', acceptDownloads: true, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [], asks = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { asks.push(d.message()); d.accept(); });
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-app-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-(auth|firestore|storage)-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(({ user, docs }) => {
    window.POLYMATH_SUBMIT_API = location.origin + '/api'; window.POLYMATH_SUBMIT_FAST = true;
    window.__initialUser = Object.assign({ getIdToken: () => Promise.resolve('token-' + user.uid) }, user); window.__initialDocs = docs;
  }, { user: USERS[who], docs });
  await page.goto(base + '/online/index.html');
  return { page, context: ctx, errors, asks };
}
const shot = (page, name) => page.screenshot({ path: path.join(shots, name + '.png') });
const tapsOk = (page, scope, min = 43.5) => page.evaluate(({ scope, min }) => {
  const bad = [];
  for (const el of document.querySelectorAll(scope)) {
    const b = el.getBoundingClientRect();
    if (!b.width || b.bottom < 0 || b.top > innerHeight) continue;
    if (b.left < -1 || b.right > screen.width + 1 || b.height < min) bad.push((el.textContent || el.ariaLabel || '').trim().slice(0, 30) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height) + ' at ' + Math.round(b.left));
  }
  return bad.join('; ');
}, { scope, min });
async function desk(page) { await page.click('[data-action="tab"][data-tab="submitted"]'); await page.waitForSelector('.sub-row'); }
async function check1(page, id) { await page.click('[data-action="sub-check"][data-id="' + id + '"]'); await page.waitForSelector('.mk-sheet img'); await page.waitForFunction((n) => document.querySelectorAll('.mk-sheet img').length === n, 2); }
const saved = (page) => page.waitForFunction(() => document.querySelector('#mkSave').textContent === 'Saved');
const hit = (id, part) => '.mk-hit[data-id="' + id + '"][data-part="' + part + '"]';
const on = (n, sel) => '.mk-page[data-n="' + n + '"] ' + sel;
const scoreText = async (page) => (await page.textContent('#mkScore b')).trim();

/* ================= Laptop: from being marked to returned ================= */
{
  let letGo; gpt.hold = new Promise((r) => { letGo = r; });
  await send(ID('a'));
  const { page, context, errors, asks } = await open('teacher');
  await desk(page);
  check('list: a new one says that Chung GPT is marking it', /Chung GPT is marking/.test(await page.textContent('.sub-ai')));
  await page.click('[data-action="sub-check"]');
  await page.waitForSelector('.mk-banner.is-wait');
  check('while it is being marked the screen says how far it is, and nothing can be changed', /of 2 pages done/.test(await page.textContent('#mkBanner')) && await page.isDisabled('#mkReturn') && await page.isDisabled('.mk-tool[data-v="right"]'));
  letGo(); gpt.hold = null;
  await page.waitForFunction(() => /answer key/.test(document.querySelector('#mkBanner').textContent), null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('.mk-hit').length > 14);
  await saved(page);
  check('the marks appear by themselves once it has finished, with the key they were marked against', /Marked against your answer key of .*18 Dec/.test(await page.textContent('#mkBanner')), await page.textContent('#mkBanner'));
  check('the score is at the top, and what was left blank is counted apart', await scoreText(page) === '9/16' && /1 not done/.test(await page.textContent('#mkScore')), await page.textContent('#mkScore'));
  const sizes = await page.evaluate((sel) => { const s = document.querySelector('.mk-sheet').getBoundingClientRect().width; return [...document.querySelectorAll('.mk-page[data-n="1"] svg polyline')].map((p) => { const b = p.getBoundingClientRect(); return Math.max(b.width, b.height) / s; }).filter((w) => w > 0.03); });
  check('ticks and crosses are large: at least 5 percent of the page\'s width', sizes.filter((w) => w > 0.05).length >= 6, sizes.map((w) => w.toFixed(3)).join());
  const words = await page.evaluate(() => [...document.querySelectorAll('.mk-page[data-n="1"] svg text')].map((t) => t.textContent).join(' '));
  check('why marks were lost is written on the page', /Say why: it gained heat/.test(words) && /water vapour in the surrounding/.test(words), words);
  const clash = [];
  for (const n of [1, 2]) {
    const key = n === 1 ? 'science' : 'maths', rects = marksOf(ID('a'), n).flatMap((m) => [m.t && M.tickRect(m.t, M.labelOf(m)), m.text && M.noteBox(m)].filter(Boolean).map((r) => [m.q, r]));
    const ink = Object.entries(truth[key]).filter(([q]) => q !== '5').map(([q, t]) => [q, { x: t[0] / 1.414, y: t[1] / 1.414, w: (t[2] - t[0]) / 1.414, h: (t[3] - t[1]) / 1.414 }]);
    for (const [q, r] of rects) { for (const [w, t] of ink) if (M.overlap(r, t) > 0.02) clash.push(n + ':' + q + ' on writing ' + w); for (const [p, o] of rects) if (o !== r && M.overlap(r, o) > 0) clash.push(n + ':' + q + ' on ' + p); }
  }
  check('no tick or comment covers the student\'s writing or another mark', !clash.length, clash.join());
  check('the places found for them were kept, and that is not called an edit', marksOf(ID('a'), 2).every((m) => m.t) && items.get(ID('a')).edited === false);
  await shot(page, '80-marking-laptop');

  await page.click('.mk-check');
  check('"to check" goes to the one Chung GPT was not sure of, and says why', /Please check\..*may be enough/.test(await page.textContent('.mk-look')) && /3\(b\)/.test(await page.textContent('.mk-edit h3')));
  await shot(page, '81-to-check-laptop');
  await page.click('.mk-verdict [data-v="right"]');
  check('one tap makes it correct: full marks, and the reason goes', await scoreText(page) === '9.5/16' && (await page.inputValue('#mkText')) === '' && !(await page.$(on(1, hit('a4', 'n')))) && !(await page.$('.mk-check')), await scoreText(page));
  await page.click('.mk-verdict [data-v="part"]');
  check('tapped by mistake: the reason comes back', /gains heat more slowly/.test(await page.inputValue('#mkText')));
  await page.click('.mk-step [data-v="got"][data-by="0.5"]');
  await page.click('.mk-step [data-v="of"][data-by="0.5"]');
  check('marks go up and down by halves', /1\.5|2/.test(await page.textContent('.mk-step b')), await page.textContent('.mk-marks'));
  await page.keyboard.press('Escape');
  for (let i = 0; i < 4; i++) await page.click('[data-mk="undo"]');
  check('Undo takes each change back', await scoreText(page) === '9/16' && !!(await page.$('.mk-check')), await scoreText(page) + ' ' + await page.textContent('#mkTools') + await page.isDisabled('[data-mk="undo"]'));

  await page.click(on(1, hit('a3', 'n')));
  await page.fill('#mkText', 'Say that the water gained heat from the Sun and evaporated.');
  await saved(page);
  check('a comment can be rewritten, and it is saved by itself', marksOf(ID('a'), 1).find((m) => m.id === 'a3').text === 'Say that the water gained heat from the Sun and evaporated.');
  const was = marksOf(ID('a'), 1).find((m) => m.id === 'a3').n, from = await page.locator(on(1, hit('a3', 'n'))).boundingBox();
  await page.mouse.move(from.x + 20, from.y + 14); await page.mouse.down(); await page.mouse.move(from.x + 60, from.y + 50, { steps: 4 }); await page.mouse.move(from.x + 90, from.y + 74, { steps: 4 }); await page.mouse.up();
  await saved(page);
  const now = marksOf(ID('a'), 1).find((m) => m.id === 'a3').n, k = 1000 / (await page.locator('.mk-sheet').first().boundingBox()).width;
  check('a comment is dragged to where the teacher wants it', Math.abs(now.x - was.x - 70 * k) < 4 && Math.abs(now.y - was.y - 60 * k) < 4, JSON.stringify([was, now]));
  const tick = marksOf(ID('a'), 1).find((m) => m.id === 'a1').t;
  await page.click(on(1, hit('a1', 't'))); await page.focus(on(1, hit('a1', 't'))); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  await saved(page);
  check('and with the arrow keys', marksOf(ID('a'), 1).find((m) => m.id === 'a1').t.x === tick.x + 8);

  const put = async (tool, n, x, y) => { await page.keyboard.press('Escape'); await page.click('.mk-tool[data-v="' + tool + '"]'); const s = page.locator(on(n, '.mk-sheet')); await s.scrollIntoViewIfNeeded(); const b = await s.boundingBox(); await page.evaluate(([n, y]) => { const box = document.querySelector('#mkPages'), el = document.querySelector('.mk-page[data-n="' + n + '"] .mk-sheet'); box.scrollTop += el.getBoundingClientRect().top + el.clientHeight * y - innerHeight / 2; }, [n, y]); const c = await s.boundingBox(); await page.mouse.click(c.x + c.width * x, c.y + c.height * y); void b; };
  await put('right', 2, 0.5, 0.85);
  await put('wrong', 2, 0.7, 0.85);
  await put('note', 2, 0.3, 0.9);
  await page.keyboard.type('Well set out. See me about question 1.');
  await saved(page);
  const two = marksOf(ID('a'), 2);
  check('the teacher adds a tick, a cross and a comment of their own', two.length === 7 && two.filter((m) => m.by === 'me').length === 3 && two.some((m) => m.k === 'note' && m.text === 'Well set out. See me about question 1.') && await scoreText(page) === '10/18', await scoreText(page) + JSON.stringify(two.slice(4)));
  await page.keyboard.press('Escape');
  await page.click(on(2, '.mk-hit[data-id="t2"]')); await page.keyboard.press('Delete');
  await saved(page);
  check('and takes one away', marksOf(ID('a'), 2).length === 6 && await scoreText(page) === '10/17');
  await shot(page, '82-edited-laptop');

  // Until it is returned the family sees only that it was sent.
  const student = await open('ada', { width: 390, height: 844, touch: true });
  await student.page.waitForSelector('.submit-sent');
  check('before it is returned the student sees only that it was sent', !(await student.page.$('.submit-back')) && !/marked/.test(await student.page.textContent('.submit-bar')) && !/See me about/.test(await pdfOf('ada', ID('a'))));
  asks.length = 0;
  await page.click('#mkReturn');
  await page.waitForSelector('.mk-banner.is-good');
  check('returning with something still to check asks first', /1 mark still says Check/.test(asks.join()), asks.join());
  check('returned: it is marked, and can be taken back', items.get(ID('a')).released === true && items.get(ID('a')).marked === true && /Take back/.test(await page.textContent('#mkReturn')));
  await shot(page, '83-returned-laptop');
  await student.page.reload();
  await student.page.waitForSelector('.submit-back');
  check('the student is told it is marked, with the score', /Water and its 3 States is marked: 10 \/ 17/.test(await student.page.textContent('.submit-back')), await student.page.textContent('.submit-back'));
  await student.page.evaluate(() => document.querySelector('.submit-back').scrollIntoView({ block: 'center' }));
  await shot(student.page, '84-student-sees-it-phone');
  check('the button to see it is easy to tap', !(await tapsOk(student.page, '.submit-back .btn')));
  const [tab] = await Promise.all([student.page.waitForEvent('popup'), student.page.click('.submit-back .btn')]);
  await tab.close();
  const pdf = await pdfOf('ada', ID('a'));
  fs.writeFileSync(path.join(shots, 'returned.pdf'), (await run(as(USERS.ada), { action: 'pdf', id: ID('a') })).pdf);
  check('their PDF has the teacher\'s own words, the changes and the score', /See me about question 1/.test(pdf) && /gained heat from the/.test(pdf) && /\(10\/17\) Tj/.test(pdf));
  await page.click('#mkReturn');
  await page.waitForFunction(() => /Return to student/.test(document.querySelector('#mkReturn').textContent));
  check('taken back: the student no longer has the marks', !/See me about/.test(await pdfOf('ada', ID('a'))) && items.get(ID('a')).marked === false);

  // Two screens at once, and a line that drops.
  const other = await run(as(USERS.teacher), { action: 'marking', id: ID('a') });
  await run(as(USERS.teacher), { action: 'save', id: ID('a'), rev: other.rev, pages: [{ n: 2, marks: [] }] });
  await page.click(on(1, hit('a2', 't'))); await page.click('.mk-verdict [data-v="right"]');
  await page.waitForFunction(() => /changed on another screen/.test(document.querySelector('#toasts').textContent));
  await page.waitForFunction(() => !document.querySelector('.mk-page[data-n="2"] .mk-hit'));
  check('changed on another screen: the newest is shown, and nothing is written over it', marksOf(ID('a'), 2).length === 0 && marksOf(ID('a'), 1).find((m) => m.id === 'a2').v === 'wrong');
  line.refuseSaves = 3;
  await page.click(on(1, hit('a2', 't'))); await page.click('.mk-verdict [data-v="part"]');
  await saved(page);
  check('a dropped line: the change is sent again until it is in', line.refuseSaves === 0 && marksOf(ID('a'), 1).find((m) => m.id === 'a2').v === 'part');
  await page.click('.mk-step [data-v="of"][data-by="0.5"]');
  await page.click('.mk-head .mk-x');
  await page.waitForSelector('.mk', { state: 'detached' });
  check('closing at once still keeps the last change', marksOf(ID('a'), 1).find((m) => m.id === 'a2').of === 1.5);
  check('the list has the new score', /Changed by you|to check/.test(await page.textContent('.sub-ai')) && /\//.test(await page.textContent('.sub-ai')), await page.textContent('.sub-ai'));
  await shot(page, '85-list-laptop');
  check('laptop: no script errors', !errors.length && !student.errors.length, errors.concat(student.errors).join());
  await student.context.close(); await context.close();
}

/* ================= iPad and phone: fingers ================= */
for (const [label, width, height] of [['iPad upright', 820, 1180], ['iPad sideways', 1180, 820], ['phone', 390, 844]]) {
  const id = ID(label === 'phone' ? 'p' : label === 'iPad upright' ? 'i' : 'j');
  await send(id, 'w2'); await settled(id);
  const { page, context, errors } = await open('teacher', { width, height, touch: true });
  await desk(page);
  check(label + ': the list\'s buttons fit', !(await tapsOk(page, '.sub-acts .btn')), await tapsOk(page, '.sub-acts .btn'));
  if (label === 'phone') await shot(page, '90-list-phone');
  await check1(page, id); await saved(page);
  check(label + ': nothing runs off the screen', await page.evaluate(() => document.querySelector('.mk').scrollWidth <= innerWidth + 1) && await page.evaluate(() => innerWidth) === width && !(await tapsOk(page, '.mk-head button, .mk-tools button, .mk-banner button', 39)), await tapsOk(page, '.mk-head button, .mk-tools button, .mk-banner button', 39));
  console.log('✓ WIDE ' + label + ' ' + JSON.stringify(await page.evaluate(() => [innerWidth, visualViewport.width, document.documentElement.clientWidth, document.documentElement.scrollWidth, document.querySelector('#mkPages').clientWidth, document.querySelector('.mk-sheet').style.width, ...[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > screen.width + 1).slice(0, 12).map((e) => e.tagName + '.' + e.className + ':' + Math.round(e.getBoundingClientRect().right))])));
  await shot(page, '91-marking-' + label.replace(/ /g, '-'));
  check(label + ': every mark is big enough for a finger', !(await tapsOk(page, '.mk-hit')), await tapsOk(page, '.mk-hit'));
  const cdp = await context.newCDPSession(page);
  const swipe = async (x, y, dx, dy) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 8, y: y + dy * i / 8 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(250);
  };
  const spot = async (sel) => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const where = () => JSON.stringify(marksOf(id, 1).map((m) => [m.t, m.n]));
  const before = where(), top = await page.evaluate(() => document.querySelector('#mkPages').scrollTop);
  const [sx, sy] = await spot(on(1, hit('a3', 'n')));
  await swipe(sx, sy, 0, -160);
  const after = await page.evaluate(() => document.querySelector('#mkPages').scrollTop);
  check(label + ': scrolling with a finger on a comment scrolls, and moves no mark', after > top + 60 && where() === before, top + ' ' + after);
  await page.tap(on(1, hit('a3', 'n')));
  await page.waitForSelector('.mk-edit');
  await page.waitForTimeout(200);
  const seen = await page.evaluate((sel) => { const a = document.querySelector(sel).getBoundingClientRect(), p = document.querySelector('.mk-edit').getBoundingClientRect(), side = innerWidth >= 900; return { a: [a.top, a.bottom], p: [p.top, p.bottom], ok: side ? a.right <= p.left : a.bottom <= p.top + 2 && a.top > 50 }; }, on(1, hit('a3', 'n')));
  check(label + ': the chosen mark stays in view beside its panel', seen.ok, JSON.stringify(seen));
  check(label + ': the panel\'s buttons fit', !(await tapsOk(page, '.mk-edit button')), await tapsOk(page, '.mk-edit button'));
  await shot(page, '92-edit-' + label.replace(/ /g, '-'));
  const [dx, dy] = await spot(on(1, hit('a3', 'n'))), n0 = marksOf(id, 1).find((m) => m.id === 'a3').n;
  await swipe(dx, dy, 24, 40); await saved(page);
  const n1 = marksOf(id, 1).find((m) => m.id === 'a3').n;
  check(label + ': once chosen, it is dragged with a finger', n1.y > n0.y + 20, JSON.stringify([n0, n1]));
  await page.tap('.mk-verdict [data-v="wrong"]'); await saved(page);
  check(label + ': a tap changes right or wrong', marksOf(id, 1).find((m) => m.id === 'a3').v === 'wrong');
  await page.tap('[data-mk="unselect"]');
  if (width < 900) {
    await page.tap('.mk-tool[data-mk="list"]');
    await page.waitForSelector('.mk.has-list .mk-li');
    await shot(page, '93-list-' + label.replace(/ /g, '-'));
    await page.tap('.mk-li[data-n="2"][data-id="a4"]');
  } else await page.tap('.mk-li[data-n="2"][data-id="a4"]');
  await page.waitForTimeout(200);
  check(label + ': the list goes to a mark on another page', await page.evaluate((sel) => { const b = document.querySelector(sel).getBoundingClientRect(), p = document.querySelector('#mkPages').getBoundingClientRect(); return b.top >= p.top && b.bottom <= p.bottom; }, on(2, hit('a4', 't'))));
  await page.tap('[data-mk="unselect"]');
  const w0 = (await page.locator('.mk-sheet').first().boundingBox()).width;
  await page.tap('[data-mk="in"]'); await page.waitForTimeout(500);
  const w1 = (await page.locator('.mk-sheet').first().boundingBox()).width;
  check(label + ': + makes the page larger', w1 > w0 * 1.2, w0 + ' ' + w1);
  check(label + ': no script errors', !errors.length, errors.join());
  await context.close();
}

/* ================= Chung GPT cannot mark it ================= */
{
  gpt.fail = 'no-credit';
  await send(ID('x')); await settled(ID('x'));
  const { page, context, errors, asks } = await open('teacher');
  await desk(page);
  await page.waitForSelector('.sub-ai.is-bad');
  check('failed: the worksheet is in the list all the same, and says so', /could not mark it/.test(await page.textContent('.sub-ai.is-bad')));
  await check1(page, ID('x'));
  check('failed: it says in plain words what to do', /out of credit\. Top it up, then tap Try again/.test(await page.textContent('#mkBanner')));
  await shot(page, '95-no-credit-laptop');
  await page.click('.mk-tool[data-v="right"]');
  const b = await page.locator(on(1, '.mk-sheet')).boundingBox(); await page.mouse.click(b.x + b.width * 0.7, b.y + 90);
  await saved(page);
  check('failed: it can be marked by hand', await scoreText(page) === '1/1' && items.get(ID('x')).score.of === 1);
  gpt.fail = '';
  await page.click('[data-mk="remark"]');
  await page.waitForFunction(() => document.querySelectorAll('.mk-hit').length > 14);
  check('Try again: Chung GPT marks it, after asking about the marks already there', /will be replaced/.test(asks.join()) && await scoreText(page) === '9/16');
  await saved(page);
  await page.click('[data-mk="check"]'); await page.click('[data-mk="fine"]'); await saved(page);
  await page.click('#mkReturn'); await page.waitForSelector('[data-mk="next"]');
  await page.click('[data-mk="next"]');
  await page.waitForFunction(() => document.querySelectorAll('.mk').length === 1 && !document.querySelector('.mk-banner.is-good') && document.querySelectorAll('.mk-hit').length > 10);
  check('after returning one, Next worksheet opens the next to mark', true);
  check('failed: no script errors', !errors.length, errors.join());
  await context.close();
}
await browser.close(); server.close();
console.log(checks + ' marking checks passed.');
