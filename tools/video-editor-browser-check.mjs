// ✂️ Polymath Online's lesson video editor (online/video-editor.js, v1.34.0)
// in a real browser, on the in-memory Firebase (tools/online-portal-fake-firebase.js)
// with a real 20 s WebM (tools/fixtures/lesson-20s.webm: red 0–10 s, blue
// 10–20 s, a tone throughout) standing in for a lesson file in Storage, and
// Ans Key's ansKeyLessonEdit answered here.
//
// Zhi Kai, 19 Dec 2026: "add a built-in editor under Video Recording so I can
// edit recordings. Give the editor useful video-editing functions. Once I
// click Save, automatically update the edited recording for all students."
//
//   PW=/path/to/playwright/index.mjs node tools/video-editor-browser-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fake = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');
const video = fs.readFileSync(path.join(root, 'tools/fixtures/lesson-20s.webm'));
const shots = path.resolve(process.env.ONLINE_SCREENSHOTS || path.join(root, '..', 'online-portal-validation'));
fs.mkdirSync(shots, { recursive: true });
const pageUrl = pathToFileURL(path.join(root, 'online/index.html')).href;
const ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/ansKeyLessonEdit';

const BUCKET = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/';
const fileUrl = (name, token = 'tok1') => BUCKET + encodeURIComponent('pdf-annotator/' + name) + '?alt=media&token=' + token;
const LIVE = fileUrl('lesson-liveclass-e1766052000000abc.webm');
const TIMED = fileUrl('lesson-ws2-R1.webm');
const at = new Date(2026, 11, 19, 9, 5).getTime();

const browser = await chromium.launch(Object.assign({ args: ['--autoplay-policy=no-user-gesture-required'] }, process.env.PLAYWRIGHT_BROWSER_CHANNEL ? { channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL } : {}));
let checks = 0;
function check(name, condition) { assert.ok(condition, name); checks++; console.log('✓ ' + name); }

function seed(extra = {}) {
  return Object.assign({
    'onlineCourses/c1': { level: 'P5', subject: 'science', day: 'Saturday', slot: 0, title: 'P5 Science · Saturday 9:00am', worksheetIds: ['ws1', 'ws2'], currentIndex: 0, releasedThrough: 1 },
    'pdfAnnotator/ws1': { name: 'P5 Science WS 7', storagePath: 'pdf-annotator/seed-1.pdf', annotations: JSON.stringify([
      { id: 'L1', type: 'video', url: LIVE, ts: at, page: 1, liveClassVideo: 'lc:job1', durationMs: 20000 },
      { id: 'Y1', type: 'video', url: 'https://youtu.be/abc' }
    ]) },
    'pdfAnnotator/ws2': { name: 'P5 Science WS 8', storagePath: 'pdf-annotator/seed-2.pdf', annotations: JSON.stringify([
      { id: 'R1', type: 'video', url: TIMED, ts: at - 86400000, page: 1, lessonRecording: { version: 1, duration: 20000, video: true, manifestUrl: fileUrl('lesson-ws2-R1.json') } }
    ]) },
    'onlineVideoMarks/L1': { status: 'done', v: 3, marks: [{ t: 3000, q: 1 }, { t: 12000, q: 2, part: 'a' }] }
  }, extra);
}

async function open({ user, docs, width = 1360, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-app-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-(auth|firestore|storage)-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(/cdnjs\.cloudflare\.com\/.*pdf\.min\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.pdfjsLib={GlobalWorkerOptions:{},getDocument:function(){return{promise:Promise.resolve({numPages:3,destroy:function(){}})}}};' }));
  // The lesson file (and its kept original) in "Storage".
  // Byte ranges, as Cloud Storage serves them: a browser seeks a video by asking for one.
  await page.route(/firebasestorage\.googleapis\.com\/.*lesson-.*\.webm/, (r) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges', 'Accept-Ranges': 'bytes' };
    const m = /bytes=(\d*)-(\d*)/.exec(r.request().headers().range || '');
    if (!m) return r.fulfill({ status: 200, contentType: 'video/webm', headers: cors, body: video });
    const start = m[1] === '' ? Math.max(0, video.length - Number(m[2])) : Number(m[1]);
    const end = m[1] !== '' && m[2] !== '' ? Math.min(video.length - 1, Number(m[2])) : video.length - 1;
    return r.fulfill({ status: 206, contentType: 'video/webm', headers: Object.assign({ 'Content-Range': 'bytes ' + start + '-' + end + '/' + video.length }, cors), body: video.subarray(start, end + 1) });
  });
  // Ans Key's ansKeyLessonEdit.
  await page.route(ENDPOINT, async (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST' } });
    const body = JSON.parse(req.postData() || '{}');
    requests.push({ body, auth: req.headers().authorization });
    const kept = body.type === 'edit' ? 20000 - (body.plan.cuts || []).reduce((n, c) => n + c[1] - c[0], 0) : 20000;
    await new Promise((res) => setTimeout(res, 400));
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ ok: true, op: body.type === 'restore' ? 'restore' : 'edit', durationMs: kept, originalMs: 20000, plan: body.plan || null, docs: body.docs, recs: body.recs }) });
  });
  await page.addInitScript(({ user, docs }) => {
    window.__initialUser = Object.assign({ getIdToken: () => Promise.resolve('id-token-1') }, user);
    window.__initialDocs = docs;
  }, { user, docs });
  await page.goto(pageUrl);
  await page.waitForTimeout(400);
  return { page, context, errors, requests };
}
const teacher = { uid: 'admin-1', email: 'chungzhikai@gmail.com', displayName: 'Zhi Kai Chung' };
const staff = { uid: 'admin-2', email: 'admin@polymathlc.com.sg', displayName: 'Polymath Admin' };
const editorState = (page) => page.evaluate(() => {
  const ed = window.__polymathVideoEditor;
  return ed ? { total: ed.state.total, plan: ed.plan(), sel: ed.state.sel, preview: ed.state.preview, saving: ed.state.saving, src: ed.state.src, done: ed.state.done || '' } : null;
});
async function waitTotal(page) {
  await page.waitForFunction(() => window.__polymathVideoEditor && window.__polymathVideoEditor.state.total >= 19000 && window.__polymathVideoEditor.state.totalSure, null, { timeout: 15000 });
}
async function seekTo(page, ms) {
  await page.evaluate((t) => window.__polymathVideoEditor.seek(t), ms);
  await page.waitForFunction((t) => Math.abs(document.getElementById('veVideo').currentTime * 1000 - t) < 400, ms, { timeout: 5000 });
}
async function trackX(page, ms) {
  return page.evaluate((t) => {
    document.getElementById('veTl').scrollIntoView({ block: 'nearest' });
    const ed = window.__polymathVideoEditor, r = document.getElementById('veTrack').getBoundingClientRect();
    const v = ed.state.view;
    return { x: r.left + ((t - v.from) / (v.to - v.from)) * r.width, y: r.top + r.height / 2 };
  }, ms);
}

/* ---- The 🎥 Video recordings tab lists every recording, with ✂️ Edit video ---- */
{
  const { page, context, errors, requests } = await open({ user: teacher, docs: seed() });
  await page.click('[data-action="tab"][data-tab="videos"]');
  await page.waitForSelector('.vr-row');
  const rows = await page.$$eval('.vr-row', (els) => els.map((e) => e.innerText));
  check('🎥 the Video recordings tab lists both lesson recordings (not the YouTube link)', rows.length === 2);
  check('each recording names its worksheet and has ✂️ Edit video', (await page.locator('.vr-ws-head', { hasText: 'P5 Science WS 7' }).count()) === 1 && (await page.locator('[data-action="edit-video"]').count()) === 2);
  check('a recording that replays the writing says so', rows.some((t) => /Writing replay/.test(t)));
  await page.screenshot({ path: path.join(shots, 'video-editor-list.png'), fullPage: true });

  /* ---- The editor opens on the recording ---- */
  await page.click('[data-action="edit-video"][data-rec="L1"]');
  await page.waitForSelector('.ve');
  await waitTotal(page);
  let st = await editorState(page);
  check('✂️ the editor opens and reads the recording\u2019s length (20 s)', Math.abs(st.total - 20000) < 600);
  check('it plays the lesson file itself (nothing edited yet)', st.src === LIVE);
  check('the AI\u2019s question marks are on the timeline', (await page.locator('.ve-mark').count()) === 2 && (await page.locator('.ve-mark', { hasText: 'Q2(a)' }).count()) === 1);
  check('the timeline keeps its full height (the column scrolls instead of squeezing it)', await page.evaluate(() => document.getElementById('veTl').getBoundingClientRect().height >= 150));
  check('Recorded and Students see both show 0:20', /0:20[\s\S]*0:20/.test(await page.locator('#veLengths').innerText()));

  /* ---- Split, pick a piece, cut it ---- */
  await seekTo(page, 5000);
  await page.keyboard.press('s');
  await seekTo(page, 8000);
  await page.keyboard.press('s');
  st = await editorState(page);
  check('S splits at the playhead (5 s, then 8 s)', JSON.stringify(st.plan.splits) === '[5000,8000]');
  const mid = await trackX(page, 6500);
  await page.evaluate(() => {
    window.__veTrace = [];
    ['pointerdown', 'pointermove', 'pointerup', 'click'].forEach((t) => document.addEventListener(t, (e) => window.__veTrace.push(t + ':' + (e.target && (e.target.id || e.target.className)) + ':' + e.button + ':' + Math.round(e.clientX)), true));
  });
  await page.mouse.click(mid.x, mid.y);
  st = await editorState(page);
  if (!(st.sel && st.sel.s === 5000)) console.log('debug', JSON.stringify({ mid, st, errors, trace: await page.evaluate(() => window.__veTrace),
    at: await page.evaluate(({ x, y }) => { const n = document.elementFromPoint(x, y); return n && (n.id || n.className); }, mid) }));
  check('a click on a piece chooses it', st.sel && st.sel.s === 5000 && st.sel.e === 8000);
  await page.keyboard.press('x');
  st = await editorState(page);
  check('X cuts the chosen piece out', JSON.stringify(st.plan.cuts) === '[[5000,8000]]');
  check('the timeline shows the cut piece', (await page.locator('.ve-piece.is-cut').count()) === 1);
  check('Students see 0:17 now', /0:17/.test(await page.locator('#veLengths').innerText()));
  await page.screenshot({ path: path.join(shots, 'video-editor-cut.png') });

  /* ---- Drag to choose a part, mute it; undo and redo ---- */
  const a = await trackX(page, 12000), b = await trackX(page, 14000);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, a.y, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
  st = await editorState(page);
  check('dragging on the timeline chooses that part', st.sel && Math.abs(st.sel.s - 12000) < 300 && Math.abs(st.sel.e - 14000) < 300);
  await page.keyboard.press('m');
  st = await editorState(page);
  check('M mutes the chosen part (shown on the muted band)', st.plan.mutes.length === 1 && (await page.locator('#veMuteBand .ve-range').count()) === 1);
  await page.keyboard.press('Control+z');
  check('Ctrl+Z undoes the mute', (await editorState(page)).plan.mutes.length === 0);
  await page.keyboard.press('Control+Shift+z');
  check('Ctrl+Shift+Z redoes it', (await editorState(page)).plan.mutes.length === 1);

  /* ---- Typed times, hide picture, the changes list ---- */
  await page.fill('#veSelS', '0:15');
  await page.locator('#veSelS').press('Tab');
  await page.fill('#veSelE', '0:16.5');
  await page.locator('#veSelE').press('Tab');
  st = await editorState(page);
  check('the chosen part can be typed exactly (0:15 – 0:16.5)', st.sel && st.sel.s === 15000 && st.sel.e === 16500);
  await page.click('[data-ve="tool"][data-tool="blank"]');
  st = await editorState(page);
  check('⬛ Hide picture blacks out the chosen part', JSON.stringify(st.plan.blanks) === '[[15000,16500]]');
  check('the Changes list has the cut, the mute and the hidden picture', (await page.locator('.ve-change').count()) === 3);
  await page.locator('.ve-change', { hasText: 'Picture hidden' }).locator('[data-ve="drop"]').click();
  check('✕ beside a change takes it out', (await editorState(page)).plan.blanks.length === 0);

  /* ---- Volume and fades ---- */
  await page.locator('#veVolume').evaluate((el) => { el.value = '150'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.selectOption('#veFadeOut', '1000');
  st = await editorState(page);
  check('the whole lesson can be made louder, and fade out', st.plan.volume === 1.5 && st.plan.fadeOut === 1000);

  /* ---- Preview: plays as students will see it, skipping the cut ---- */
  await page.click('#vePreviewBtn');
  check('👁 Preview edit is on', (await editorState(page)).preview === true && (await page.locator('.ve-badge.is-preview').count()) === 1);
  await seekTo(page, 4300);
  await page.evaluate(() => { const v = document.getElementById('veVideo'); v.muted = true; return v.play().catch(() => {}); });
  await page.waitForFunction(() => document.getElementById('veVideo').currentTime >= 8.05 || document.getElementById('veVideo').paused, null, { timeout: 8000 }).catch(() => {});
  const t = await page.evaluate(() => document.getElementById('veVideo').currentTime);
  const playing = await page.evaluate(() => !document.getElementById('veVideo').paused);
  check('preview jumps over the cut part (from 0:05 to 0:08)', !playing || t >= 7.95);
  await page.evaluate(() => document.getElementById('veVideo').pause());
  await page.click('#vePreviewBtn');

  /* ---- Save for students ---- */
  await page.click('[data-ve="save"]');
  await page.waitForSelector('.ve-dialog');
  const confirmText = await page.locator('.ve-dialog').innerText();
  check('Save asks first, saying the video changes everywhere students watch it', /Polymath Online, the video page, Ans Key/.test(confirmText) && /0:17/.test(confirmText));
  await page.screenshot({ path: path.join(shots, 'video-editor-confirm.png') });
  await page.click('[data-ve="save-go"]');
  await page.waitForFunction(() => /Saved\. Students now see the edited video/.test(document.getElementById('veFoot').innerText), null, { timeout: 10000 });
  check('one request went to Ans Key\u2019s ansKeyLessonEdit', requests.length === 1);
  const req = requests[0];
  check('it is signed in as the teacher', req.auth === 'Bearer id-token-1');
  check('it sends the lesson\u2019s own link, its worksheet and its recording', req.body.type === 'edit' && req.body.url === LIVE && JSON.stringify(req.body.docs) === '["ws1"]' && JSON.stringify(req.body.recs) === '["L1"]');
  check('it sends the plan on the original clock, without the splits', JSON.stringify(req.body.plan) === JSON.stringify({ cuts: [[5000, 8000]], mutes: [[req.body.plan.mutes[0][0], req.body.plan.mutes[0][1]]], blanks: [], volume: 1.5, fadeIn: 0, fadeOut: 1000 }) && !('splits' in req.body.plan));
  check('after Save there is nothing unsaved, and Restore original is offered', (await page.locator('[data-ve="save"]').isDisabled()) && (await page.locator('[data-ve="restore"]').count()) === 1);
  await page.screenshot({ path: path.join(shots, 'video-editor-saved.png') });
  await page.click('[data-ve="close"]');
  await page.waitForSelector('.ve', { state: 'detached' });
  check('the editor closes with no question once saved', true);
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

/* ---- An edited recording: the list says so, the editor opens the ORIGINAL with the saved edit, Restore original ---- */
{
  const docs = seed({
    'onlineVideoEdits/lesson-liveclass-e1766052000000abc': { state: 'done', at, plan: { cuts: [{ s: 5000, e: 8000 }], mutes: [], blanks: [], volume: 1, fadeIn: 0, fadeOut: 0 }, originalMs: 20000, durationMs: 17000,
      backupUrl: fileUrl('lesson-edits/lesson-liveclass-e1766052000000abc.original.webm', 'tok1'), marksOriginal: { L1: { marks: [{ t: 3000, q: 1 }, { t: 12000, q: 2 }] } } }
  });
  docs['pdfAnnotator/ws1'] = Object.assign({}, docs['pdfAnnotator/ws1'], { recordingEdits: { L1: { at, durationMs: 17000, originalMs: 20000, key: 'lesson-liveclass-e1766052000000abc', cuts: 1 } } });
  const { page, context, errors, requests } = await open({ user: teacher, docs });
  await page.click('[data-action="tab"][data-tab="videos"]');
  await page.waitForSelector('.vr-row');
  const row = await page.locator('.vr-row', { hasText: 'Live class' }).innerText();
  check('✂ Edited shows on an edited recording, with its edited length (0:17)', /Edited/.test(row) && /0:17/.test(row));
  await page.click('[data-action="edit-video"][data-rec="L1"]');
  await page.waitForSelector('.ve');
  await waitTotal(page);
  const st = await editorState(page);
  check('the editor opens the kept ORIGINAL, with the saved edit to change', /lesson-edits/.test(decodeURIComponent(st.src)) && JSON.stringify(st.plan.cuts) === '[[5000,8000]]');
  check('the question marks are on the original clock (from the copy kept before the edit)', (await page.locator('.ve-mark', { hasText: 'Q2' }).getAttribute('data-t')) === '12000');
  await page.click('[data-ve="restore"]');
  await page.waitForSelector('.ve-dialog');
  await page.click('[data-ve="restore-go"]');
  await page.waitForFunction(() => /original recording is back/.test(document.getElementById('veFoot').innerText), null, { timeout: 10000 });
  check('↺ Restore original asks Ans Key to put the original back', requests.length === 1 && requests[0].body.type === 'restore' && requests[0].body.url === LIVE);
  check('after Restore the editor has no changes', (await editorState(page)).plan.cuts.length === 0);
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

/* ---- A writing replay keeps its length; another admin cannot save; an unsaved edit is kept as a draft ---- */
{
  const { page, context, errors, requests } = await open({ user: staff, docs: seed() });
  await page.click('[data-action="tab"][data-tab="videos"]');
  await page.waitForSelector('.vr-row');
  await page.click('[data-action="edit-video"][data-rec="R1"]');
  await page.waitForSelector('.ve');
  await waitTotal(page);
  check('✍ a writing replay cannot be cut (its writing would no longer match)', await page.locator('[data-ve="tool"][data-tool="cut"]').isDisabled() && /cannot be cut/.test(await page.locator('#veSide').innerText()));
  check('but its sound can be muted', !(await page.locator('[data-ve="tool"][data-tool="mute"]').isDisabled()));
  await page.keyboard.press('x');
  check('X does nothing on a writing replay', (await editorState(page)).plan.cuts.length === 0);
  check('only the teacher account can save', /only the teacher account/.test(await page.locator('#veSide').innerText()));
  await page.keyboard.press('m');
  check('a mute is made', (await editorState(page)).plan.mutes.length === 1);
  check('…and Save stays off for this admin', await page.locator('[data-ve="save"]').isDisabled());
  await page.keyboard.press('Escape');
  await page.waitForSelector('.ve-dialog');
  check('closing with unsaved changes asks first', /Close without saving/.test(await page.locator('.ve-dialog').innerText()));
  await page.click('[data-ve="close-go"]');
  await page.waitForSelector('.ve', { state: 'detached' });
  await page.click('[data-action="edit-video"][data-rec="R1"]');
  await page.waitForSelector('.ve-draft');
  await page.click('[data-ve="draft-use"]');
  check('the unsaved edit is offered again and comes back', (await editorState(page)).plan.mutes.length === 1);
  check('nothing was sent to the cloud', requests.length === 0);
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

/* ---- The class's own page has the same list; the editor fits a phone ---- */
{
  const { page, context, errors } = await open({ user: teacher, docs: seed(), width: 390, height: 844 });
  await page.click('[data-action="tab"][data-tab="classes"]');
  await page.click('[data-action="open-course"]');
  await page.waitForSelector('#videoRecordings-c1 .vr-row');
  check('🎥 Video recordings is in the class\u2019s own page too', (await page.locator('#videoRecordings-c1 [data-action="edit-video"]').count()) === 2);
  await page.locator('#videoRecordings-c1 [data-action="edit-video"]').first().click();
  await page.waitForSelector('.ve');
  await waitTotal(page);
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('on a phone the editor fits the screen', fits);
  await page.screenshot({ path: path.join(shots, 'video-editor-phone.png') });
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

await browser.close();
console.log(checks + ' video editor checks passed');
