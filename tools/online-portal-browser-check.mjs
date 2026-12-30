// Polymath Online (online/) in a real browser, on an in-memory Firebase
// (tools/online-portal-fake-firebase.js): an admin creates a class, uploads
// its worksheets, invites a student; the student joins through the link and
// sees only what is released; the release moving shows up live.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fake = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');
const shots = path.resolve(process.env.ONLINE_SCREENSHOTS || path.join(root, '..', 'online-portal-validation'));
fs.mkdirSync(shots, { recursive: true });
const pageUrl = pathToFileURL(path.join(root, 'online/index.html')).href;

const browser = await chromium.launch(process.env.PLAYWRIGHT_BROWSER_CHANNEL ? { channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL } : {});
let checks = 0;
function check(name, condition) { assert.ok(condition, name); checks++; console.log('✓ ' + name); }

async function open({ user, docs, query = '', width = 1280, hasTouch = false }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-app-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await page.route(/gstatic\.com\/firebasejs\/.*\/firebase-(auth|firestore|storage)-compat\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(/cdnjs\.cloudflare\.com\/.*pdf\.min\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.pdfjsLib={GlobalWorkerOptions:{},getDocument:function(){return{promise:Promise.resolve({numPages:3,destroy:function(){}})}}};' }));
  await page.route(/dropboxusercontent\.com/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="56"><rect width="120" height="56" rx="10" fill="#FFE0B2"/></svg>' }));
  await page.addInitScript(({ user, docs }) => { window.__initialUser = user; window.__initialDocs = docs; }, { user, docs });
  await page.goto(pageUrl + query);
  await page.waitForTimeout(300);
  return { page, context, errors };
}
const admin = { uid: 'admin-1', email: 'chungzhikai@gmail.com', displayName: 'Zhi Kai Chung' };
const pdf = Buffer.from('%PDF-1.4\n%fake\n');

async function wayBack(page) {
  return page.evaluate(() => {
    const a = document.getElementById('homeLink'), b = a.getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const out = { href: a.href, l: b.left, r: b.right, t: b.top, h: b.height, wide: document.documentElement.scrollWidth };
    out.ok = out.href === 'https://polymathlc.com.sg/student/' && out.l >= 0 && out.r <= innerWidth && out.t >= 0 && b.bottom <= innerHeight && out.h >= 44 && !!at && a.contains(at) && out.wide <= innerWidth + 1;
    return out;
  });
}

/* ---- Signed out ---- */
{
  const { page, context, errors } = await open({ user: null });
  await page.waitForSelector('.hero');
  check('signed out: the Google sign-in screen shows', await page.locator('[data-action="sign-in"]').isVisible());
  check('signed out: nothing tells families to wait for an invitation', !/invit/i.test(await page.locator('.hero').innerText()));
  check('signed out: no Live lesson or Zoom buttons for a visitor', (await page.locator('#liveBtn').isHidden()) && (await page.locator('#zoomBtn').isHidden()) && (await page.locator('.join-card').count()) === 0);
  // ⬅ v1.37.0: a parent opened Worksheets from My Polymath and could not get back, not even by signing out.
  for (const width of [320, 390, 820, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const back = await wayBack(page);
    check('signed out: Back to Dashboard is on the first screen at ' + width, back.ok, JSON.stringify(back));
    if (width === 390) await page.screenshot({ path: path.join(shots, '01b-phone-signed-out.png') });
  }
  await page.screenshot({ path: path.join(shots, '01-sign-in.png') });
  check('signed out: no script errors', errors.length === 0);
  await context.close();
}

/* ---- Admin: a class, its worksheets, an invitation ---- */
let db;
{
  const { page, context, errors } = await open({ user: admin });
  await page.waitForSelector('.tabs');
  check('admin: the admin view opens for an admin email', await page.locator('text=Upload each class').isVisible());
  await page.click('[data-action="new-course"] >> nth=0');
  await page.waitForSelector('.modal');
  await page.click('.modal [data-m="level"][data-v="P5"]');
  await page.click('.modal [data-m="subject"][data-v="math"]');
  await page.click('.modal [data-m="day"][data-v="Monday"]');
  await page.click('.modal [data-m="slot"][data-v="1"]');
  check('admin: the class name is built from level, subject, day and session', (await page.inputValue('#courseTitle')) === 'P5 Mathematics · Monday 5:00pm');
  await page.click('.modal [data-m="save"]');
  await page.waitForSelector('#dropzone');
  const files = Array.from({ length: 10 }, (_, i) => ({ name: `Worksheet ${10 - i}.pdf`, mimeType: 'application/pdf', buffer: pdf }));
  // A real file picker leaves the input focused when it closes. Re-rendering
  // used to try to put the file name back into it, which browsers refuse, and
  // the upload stopped at "waiting" before its first file.
  await page.focus('#fileInput');
  await page.setInputFiles('#fileInput', files);
  await page.waitForSelector('.upload-total', { timeout: 5000 });
  check('admin: the batch shows one line and one bar for all the files', /Uploading \d+ of 10|All 10 uploaded/.test(await page.textContent('.upload-total')));
  await page.waitForFunction(() => document.querySelectorAll('.seq-row').length === 10, null, { timeout: 15000 });
  check('admin: a focused file picker does not stop the upload', true);
  await page.waitForFunction(() => /All 10 uploaded/.test((document.querySelector('.upload-total') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  check('admin: the batch line says when all are uploaded', /All 10 uploaded/.test((await page.textContent('.upload-total').catch(() => '')) || '') || !(await page.$('.upload-total')));
  const names = await page.$$eval('.seq-row .name-edit', (els) => els.map((e) => e.value));
  check('admin: ten PDFs become ten worksheets in natural name order', names.join('|') === Array.from({ length: 10 }, (_, i) => `Worksheet ${i + 1}`).join('|'));
  db = await page.evaluate(() => window.__fake.db);
  const course = Object.entries(db).find(([p]) => p.startsWith('onlineCourses/'))[1];
  const sheets = course.worksheetIds.map((id) => db['pdfAnnotator/' + id]);
  check('admin: every worksheet carries its class and place', sheets.every((d, i) => d.onlineSeq === i && d.listOrder === i && d.onlineCourseId));
  check('admin: worksheets are filed for Ans Key (level, subject, day, session, PDF path, page count)', sheets.every((d) => d.level === 'P5' && d.subject === 'math' && d.wsDay === 'Monday' && d.wsSlot === 1 && /^pdf-annotator\/.+\.pdf$/.test(d.storagePath) && d.pageCount === 3 && d.ownerUid === 'admin-1'));
  check('admin: a new class starts with nothing released', course.currentIndex === -1 && course.releasedThrough === -1);
  await page.screenshot({ path: path.join(shots, '02-class.png'), fullPage: true });

  // Move worksheet 2 down, then back: the order and every onlineSeq follow.
  await page.click('.seq-row:nth-child(2) [data-action="move"][data-delta="1"]');
  await page.waitForFunction(() => document.querySelector('.seq-row:nth-child(2) .name-edit').value === 'Worksheet 3');
  db = await page.evaluate(() => window.__fake.db);
  const moved = Object.entries(db).find(([p]) => p.startsWith('onlineCourses/'))[1];
  check('admin: a reorder rewrites the places', db['pdfAnnotator/' + moved.worksheetIds[2]].onlineSeq === 2 && db['pdfAnnotator/' + moved.worksheetIds[2]].name === 'Worksheet 2');
  await page.click('.seq-row:nth-child(3) [data-action="move"][data-delta="-1"]');
  await page.waitForFunction(() => document.querySelector('.seq-row:nth-child(2) .name-edit').value === 'Worksheet 2');

  // Class is on worksheet 3 → always 3 ahead: up to 6 released (v1.12.0).
  await page.fill('#currentInput', '3');
  await page.click('[data-action="set-current"]');
  await page.waitForFunction(() => /Up to 6/.test(document.querySelector('.control-strip').textContent));
  check('admin: putting the class on worksheet 3 releases up to 6 (the next one and the two after it)', true);

  // 📌 What Ans Key shows: worksheet 3 is current, 4 is loaded as next, the rest queued.
  const chips = () => page.$$eval('.seq-row .seq-status', (els) => els.map((e) => e.textContent.trim()));
  let labels = await chips();
  check('admin: worksheets 1 and 2 are done', labels[0] === '✓ Done' && labels[1] === '✓ Done');
  check('admin: worksheet 3 is the Current worksheet', labels[2] === '▶ Current worksheet');
  check('admin: worksheet 4 is the Next worksheet', labels[3] === '⏭ Next worksheet');
  check('admin: released ones after it are queued, the rest wait', labels[4] === 'Released · queued' && labels[9] === 'Queued');
  check('admin: the Finished button names the worksheet', /Worksheet 3 finished · load the next/.test(await page.textContent('[data-action="finish-current"]')));
  await page.screenshot({ path: path.join(shots, '02b-current-next.png'), fullPage: true });
  await page.click('[data-action="finish-current"]');
  await page.waitForFunction(() => /Worksheet 4/.test(document.querySelector('.control-strip .big').textContent), null, { timeout: 10000 });
  labels = await chips();
  check('admin: after Finished, 4 is current and 5 is loaded as next', labels[2] === '✓ Done' && labels[3] === '▶ Current worksheet' && labels[4] === '⏭ Next worksheet');
  db = await page.evaluate(() => window.__fake.db);
  const classAfterFinish = Object.entries(db).find(([p]) => p.startsWith('onlineCourses/'))[1];
  check('admin: Finished saves the move and what was finished', classAfterFinish.currentIndex === 3 && classAfterFinish.releasedThrough === 6 && classAfterFinish.lastFinishedIndex === 2);
  // Back to worksheet 3, released up to 8, for the student checks below.
  await page.fill('#currentInput', '3');
  await page.click('[data-action="set-current"]');
  await page.waitForFunction(() => /Worksheet 3/.test(document.querySelector('.control-strip .big').textContent));
  await page.fill('#releaseInput', '8');
  await page.click('[data-action="set-release"]');
  await page.waitForFunction(() => /Up to 8/.test(document.querySelector('.control-strip').textContent));
  check('admin: the class can be put back by hand', true);

  // Invite a student.
  await page.click('[data-action="close-course"]');
  await page.click('[data-action="tab"][data-tab="people"]');
  await page.fill('#inviteEmails', 'ethan.parent@example.com');
  await page.fill('#inviteName', 'Ethan Tan');
  await page.click('[data-action="draft-level"][data-level="P5"]');
  await page.click('#inviteSend');
  await page.waitForSelector('[data-action="copy-link"]');
  db = await page.evaluate(() => window.__fake.db);
  const invite = Object.entries(db).find(([p]) => p.startsWith('onlineInvites/'));
  const mail = Object.entries(db).find(([p]) => p.startsWith('mail/'));
  check('admin: an invitation is saved with level and subjects', invite && invite[1].emailLower === 'ethan.parent@example.com' && invite[1].level === 'P5' && invite[1].subjects.join() === 'math,science' && invite[1].status === 'pending');
  check('admin: the invitation email is queued for the Trigger Email extension', mail && /^mail\/polymath-online-invite-/.test(mail[0]) && mail[1].to[0] === 'ethan.parent@example.com' && mail[1].message.html.includes('https://polymathlc.com.sg/online/?invite=' + invite[0].split('/')[1]));
  check('admin: the queued mail never uses the enquiry service\'s protected ids', !/polymath-enquiry-/.test(mail[0]));
  check('admin: the invitation is sent as admin@polymathlc.com.sg', mail && mail[1].from === 'Polymath Learning Centre <admin@polymathlc.com.sg>' && mail[1].replyTo === 'admin@polymathlc.com.sg');
  await page.screenshot({ path: path.join(shots, '03-people.png'), fullPage: true });
  check('admin: no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
  await context.close();
}

let studentDb = null;
/* ---- 🧭 The admin's own tutorial (v1.1.0: the button used to be hidden for admins) ---- */
{
  const { page, context, errors } = await open({ user: admin, docs: db });
  await page.waitForSelector('.course-tile');
  const seen = await (await import('./tour-check.mjs')).tourCheck(page, { id: 'online', label: 'online-admin', minTargets: 10, shots: process.env.TOUR_SHOTS || '', tapThrough: true,
    expect: ['New class', 'Open a class', 'Where the class is', 'Upload worksheets', 'Back to all classes', 'Invite a family', 'Preview the student view'] });
  check('admin tutorial: every step is from the admin tour', seen.every((s) => s.admin));
  check('admin tutorial: it never shows the student steps', !seen.some((s) => /Five tabs|Tick your own class/.test(s.title)));
  check('admin tutorial: tapping the glowing class opens it, and the back button closes it', seen.some((s) => s.title === 'Open a class' && s.tapped) && seen.some((s) => s.title === 'Back to all classes' && s.tapped));
  check('admin tutorial: it ends back on the overview', (await page.locator('[data-action="tab"][data-tab="overview"][aria-selected="true"]').count()) === 1 && !(await page.$('[data-action="close-course"]')));
  db = await page.evaluate(() => window.__fake.db);
  check('admin tutorial: no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
  await context.close();
}

/* ---- The student joins through the link ---- */
{
  const inviteId = Object.keys(db).find((p) => p.startsWith('onlineInvites/')).split('/')[1];
  const student = { uid: 'stu-1', email: 'ethan.t@gmail.com', displayName: 'Ethan Tan', photoURL: '' };
  // The teacher has written on worksheet 3 in Ans Key and recorded two lessons on it.
  const ws3 = Object.keys(db).find((p) => p.startsWith('pdfAnnotator/') && db[p].onlineSeq === 2);
  const ws3Id = ws3.split('/')[1];
  const edited = Date.UTC(2026, 9, 12, 8, 5);   // Mon 12 Oct 2026, 4:05 pm in Singapore
  db[ws3].updatedAt = { seconds: Math.floor(edited / 1000), nanoseconds: 0 };
  db[ws3].annotations = JSON.stringify([
    { id: 'pen-1', type: 'pen', page: 1 },
    { id: 'rec-old', type: 'video', page: 1, url: 'https://firebasestorage.googleapis.com/v0/b/mathgen--app/o/pdf-annotator%2Flesson-a.m4a', ts: edited - 86400000, label: 'Play lesson · 41:00', lessonRecording: { version: 1, duration: 2460000 } },
    { id: 'rec-new', type: 'video', page: 2, url: 'https://firebasestorage.googleapis.com/v0/b/mathgen--app/o/pdf-annotator%2Flesson-b.webm', ts: edited, label: 'Q5 · video lesson · 12:04', lessonRecording: { version: 1, duration: 724000, video: true, title: 'Q5' } }
  ]);
  const { page, context, errors } = await open({ user: student, docs: db, query: '?invite=' + inviteId + '#timeline', width: 1100 });
  await page.waitForSelector('.class-card', { timeout: 10000 });
  check('student tabs: Worksheets, Answer keys, Videos, Summary and Timeline', (await page.$$eval('.st-tab .st-tab-label', (els) => els.map((e) => e.textContent))).join('|') === 'Worksheets|Answer keys|Videos|Summary|Timeline');
  check('student tabs: #timeline in the address opens the Timeline tab', (await page.getAttribute('#st-tab-timeline', 'aria-selected')) === 'true');
  const after = await page.evaluate(() => window.__fake.db);
  check('student: joining with a different Google address works through the link', after['onlineMembers/stu-1'] && after['onlineMembers/stu-1'].level === 'P5');
  check('student: the invitation is marked joined', after['onlineInvites/' + inviteId].status === 'joined' && after['onlineInvites/' + inviteId].joinedUid === 'stu-1');
  check('student: Ans Key gets their profile (level + both subjects)', after['studentProfiles/stu-1'].level === 'P5' && after['studentProfiles/stu-1'].subject === 'both');
  check('student: the invite token is taken out of the address', !(await page.evaluate(() => location.search)).includes('invite'));
  await page.waitForFunction(() => document.querySelectorAll('.tl-item').length === 8);
  const rows = await page.$$eval('.tl-item .tl-name', (els) => els.map((e) => e.textContent));
  check('student: a vertical timeline of worksheets 1 to 8, in teaching order, nothing past the release', rows.join('|') === 'Worksheet 1|Worksheet 2|Worksheet 3|Worksheet 4|Worksheet 5|Worksheet 6|Worksheet 7|Worksheet 8');
  check('student: the worksheet the class is on is highlighted as the current worksheet',
    (await page.locator('.tl-item.is-current').count()) === 1 && (await page.textContent('.tl-item.is-current .tl-name')) === 'Worksheet 3' &&
    /Current worksheet/.test(await page.textContent('.tl-item.is-current')) && (await page.getAttribute('.tl-item.is-current', 'aria-current')) === 'step');
  check('student: worksheets before it are marked done, the two after it up next', (await page.locator('.tl-item.is-done').count()) === 2 && (await page.locator('.tl-item.is-next').count()) === 2);
  await page.waitForFunction(() => /Oct/.test((document.querySelector('.tl-item.is-current .tl-date') || {}).textContent || ''));
  const dateText = await page.textContent('.tl-item.is-current .tl-date');
  check('student: each worksheet shows the date it was last edited in Ans Key', /12 Oct/.test(dateText) && /\d:\d\d (am|pm)/.test(dateText));
  check('student: the current worksheet says it was edited; one never written on says when it was uploaded',
    /^Edited/.test((await page.textContent('.tl-item.is-current .tl-date')).trim()) && /^Uploaded/.test((await page.textContent('.tl-item:nth-child(1) .tl-date')).trim()));
  check('student: every worksheet has View and Print for the worksheet, and its answer key never opens the Ans Key app',
    (await page.locator('.tl-item [data-action="view"]').count()) === 8 && (await page.locator('.tl-item [data-action="print"]').count()) === 8 &&
    (await page.locator('.tl-item [data-action="answer-key"], .tl-item [data-action="print-key"]').count()) === 0 &&
    (await page.locator('.tl-item .tl-key-wait').count()) === 8);
  check('student: the video button shows only where a lesson was recorded, with how many', (await page.locator('.tl-item [data-action="video"]').count()) === 1 && /2 videos/.test(await page.textContent('.tl-item.is-current [data-action="video"]')));
  const next = await page.$$eval('.next-tile .name', (els) => els.map((e) => e.textContent));
  check('student: the next two are worksheets 4 and 5', next.join('|') === 'Worksheet 4|Worksheet 5');
  check('student: each of the next two has Download and Print', (await page.locator('.next-tile [data-action="download"]').count()) === 2 && (await page.locator('.next-tile [data-action="print"]').count()) === 2);
  check('student: two locked worksheets are counted, not named', /2 more worksheets/.test(await page.textContent('.locked-row')) && !(await page.textContent('body')).includes('Worksheet 9'));

  // ▶ Video: a page of its own (watch.html), never the Ans Key app.
  const videoHref = await page.getAttribute('.tl-item.is-current [data-action="video"]', 'href');
  check('student: ▶ Videos is a link to the lesson video page, never the Ans Key app',
    /^watch\.html\?ws=[A-Za-z0-9_-]+&c=[A-Za-z0-9_-]+$/.test(videoHref) && videoHref.includes('ws=' + encodeURIComponent(ws3Id)) &&
    (await page.locator('.tl-item.is-current [data-action="video"]').evaluate((el) => el.tagName)) === 'A', videoHref);
  await page.click('.tl-item.is-current [data-action="video"]', { modifiers: [], trial: true });
  check('student: no Ans Key window opens over the portal for a video', (await page.locator('iframe.anskey-frame').count()) === 0);
  // The teacher records again: the timeline follows without a reload.
  await page.evaluate(([p, at]) => {
    const d = Object.assign({}, window.__fake.db[p]);
    const list = JSON.parse(d.annotations);
    list.push({ id: 'rec-3', type: 'video', page: 1, url: 'https://firebasestorage.googleapis.com/x', ts: at + 3600000, lessonRecording: { version: 1, duration: 60000 } });
    d.annotations = JSON.stringify(list);
    d.updatedAt = { seconds: Math.floor((at + 3600000) / 1000), nanoseconds: 0 };
    window.__fake.seed(p, d);
  }, [ws3, edited]);
  await page.waitForFunction(() => /3 videos/.test((document.querySelector('.tl-item.is-current [data-action="video"]') || {}).textContent || ''));
  check('student: a new recording and edit date appear live', true);
  await page.screenshot({ path: path.join(shots, '04-student.png'), fullPage: true });
  await (await import('./tour-check.mjs')).tourCheck(page, { id: 'online', label: 'online', minTargets: 3, shots: process.env.TOUR_SHOTS || '' });

  // 🎬📅 The recordings beside the worksheet, by the day of the class.
  const dayChips = await page.$$eval('.tl-item.is-current .tl-day', (els) => els.map((e) => ({ day: e.dataset.day, text: e.textContent })));
  const wantDays = await page.evaluate((at) => [at, at - 86400000].map((ms) => window.PolymathOnlineCore.lessonDayKey(ms)), edited);
  const dayDates = await page.$$eval('.tl-item.is-current .tl-cday-date', (els) => els.map((e) => e.textContent));
  check('student: the lessons are listed beside the worksheet by the day of the class, newest day first',
    dayChips.length === 2 && dayChips[0].day === wantDays[0] && dayChips[1].day === wantDays[1] &&
    /Mon 12 Oct/.test(dayDates[0]) && /Latest/.test(dayDates[0]) && /2 videos/.test(dayChips[0].text) &&
    /Sun 11 Oct/.test(dayDates[1]) && /Video/.test(dayChips[1].text) && /41:00/.test(dayChips[1].text), JSON.stringify([dayChips, dayDates]));
  check('student: a day with no key filed yet says it comes after the lesson', (await page.locator('.tl-item.is-current .tl-cday .tl-cday-none').count()) === 2);
  // Each class day's button opens the same player, starting at that day.
  const dayHrefs = await page.$$eval('.tl-item.is-current .tl-day', (els) => els.map((e) => e.getAttribute('href')));
  check('student: a lesson day opens the video page at that day',
    dayHrefs.length === 2 && dayHrefs[0].includes('&day=' + wantDays[0]) && dayHrefs[1].includes('&day=' + wantDays[1]) && dayHrefs.every((u) => u.startsWith('watch.html?ws=')), JSON.stringify(dayHrefs));
  const dateLinks = await page.locator('.tl-item.is-current .tl-cday-date a.video-day').evaluateAll(els => els.map(a => a.getAttribute('href')));
  check('timeline: selecting the date plays the same lesson as its video button', dateLinks.join('|') === dayHrefs.join('|'));
  // Ans Key's filed video page (the printed QR code's) no longer decides what ▶ opens.
  const VP_HASH = 'vp1-812-9a3b4c5d', VP_TOKEN = '7e1d0a3c-1b2c-4d5e-8f90-000000000001';
  await page.evaluate(([p, at, hash, token]) => {
    window.__fake.seed(p, Object.assign({}, window.__fake.db[p], { videoPlaylist: { hash, token, n: 4, at: at + 3700000 } }));
  }, [ws3, edited, VP_HASH, VP_TOKEN]);
  await page.waitForFunction(() => /videos updated/.test((document.querySelector('.tl-item.is-current .tl-sub') || {}).textContent || ''));
  await page.locator('.tl-item.is-current').screenshot({ path: path.join(shots, '04f-student-lesson-days.png') });
  check('student: the worksheet says when its videos were last updated', /videos updated Mon 12 Oct/.test(await page.textContent('.tl-item.is-current .tl-sub')));
  check('student: ▶ still counts the lessons recorded and opens the player', /3 videos/.test(await page.textContent('.tl-item.is-current [data-action="video"]')) &&
    (await page.getAttribute('.tl-item.is-current [data-action="video"]', 'href')).startsWith('watch.html?ws='));

  // 📄 Ans Key files the answer key PDF after each lesson, under the day of the class.
  const keyUrl = (day, token) => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' +
    encodeURIComponent('pdf-annotator/lesson-key-' + ws3Id + '-' + day + '.pdf') + '?alt=media&token=' + token;
  const KEY_OLD = keyUrl(wantDays[1], '11111111-2222-4333-8444-555555555555');
  const KEY_NEW = keyUrl(wantDays[0], '66666666-7777-4888-9999-aaaaaaaaaaaa');
  await page.evaluate(([p, keys]) => {
    window.__fake.seed(p, Object.assign({}, window.__fake.db[p], { answerKeys: keys }));
  }, [ws3, {
    [wantDays[1]]: { url: KEY_OLD, at: edited - 86400000, pages: 4, videos: 1 },
    [wantDays[0]]: { url: KEY_NEW, at: edited, pages: 4, videos: 3 },
    '2020-02-30': { url: KEY_NEW },
    '2026-01-05': { url: 'https://evil.example/key.pdf' }
  }]);
  await page.waitForFunction(() => document.querySelectorAll('.tl-item.is-current .tl-key').length === 2);
  const keyLinks = await page.$$eval('.tl-item.is-current .tl-key', (els) => els.map((e) => ({ href: e.href, target: e.target, text: e.textContent })));
  check('student: each class day has its own answer key PDF, newest first, and junk keys are not shown',
    keyLinks.length === 2 && keyLinks[0].href === KEY_NEW && keyLinks[1].href === KEY_OLD && keyLinks.every((k) => k.target === '_blank' && /Answer key/.test(k.text) && /4 pages/.test(k.text)), JSON.stringify(keyLinks));
  const latestBtn = await page.$eval('.tl-item.is-current .tl-actions a.btn-primary', (a) => ({ href: a.href, text: a.textContent }));
  check('student: the Answer key button opens the newest PDF, not the Ans Key app', latestBtn.href === KEY_NEW && /View · Mon 12 Oct/.test(latestBtn.text), JSON.stringify(latestBtn));
  check('student: the class card\'s answer key is the newest PDF', (await page.getAttribute('.class-cta a', 'href')) === KEY_NEW);
  check('student: no answer key link anywhere points into the Ans Key app',
    (await page.$$eval('.tl-item a, .class-cta a', (els) => els.filter((a) => /\/anskey\/\?ws=/.test(a.getAttribute('href') || '')).length)) === 0);
  await page.locator('.tl-item.is-current').screenshot({ path: path.join(shots, '04g-student-answer-keys.png') });

  /* 🗂 v1.12.0: the three plain tabs for students. */
  await page.click('#st-tab-worksheets');
  await page.waitForSelector('.st-card .st-row');
  const wsRows = await page.$$eval('.st-row .st-name', (els) => els.map((e) => e.textContent));
  check('worksheets tab: this lesson and the ones out ahead first, then the earlier ones, latest first',
    wsRows.join('|') === 'Worksheet 3|Worksheet 4|Worksheet 5|Worksheet 6|Worksheet 7|Worksheet 8|Worksheet 2|Worksheet 1', wsRows.join('|'));
  check('worksheets tab: every row has Download and Print', (await page.locator('.st-row [data-action="download"]').count()) === 8 && (await page.locator('.st-row [data-action="print"]').count()) === 8);
  check('worksheets tab: only worksheets, no videos or answer keys in it',
    (await page.$$eval('#studentPanel a', (els) => els.filter((a) => /watch\.html|lesson-key-/.test(a.getAttribute('href') || '')).length)) === 0 && (await page.locator('.tl-item').count()) === 0);
  check('worksheets tab: this lesson is marked, and the next one says so',
    (await page.textContent('.st-row.is-now .st-name')) === 'Worksheet 3' && /This lesson/.test(await page.textContent('.st-row.is-now')) &&
    /Next lesson/.test(await page.textContent('.st-rows .st-row:nth-child(2)')));
  check('worksheets tab: the locked ones are counted, not named', /2 more worksheets/.test(await page.textContent('.st-foot')) && !(await page.textContent('body')).includes('Worksheet 9'));
  check('worksheets tab: the address goes back to plain /online', (await page.evaluate(() => location.hash)) === '');
  // 🖨 v1.32.0: each class has Print current / Print next / Print current with answers so far.
  const bar = await page.$$eval('#studentPanel .print-bar', (els) => els.map((e) => [...e.querySelectorAll('button')].map((b) => ({ act: b.dataset.action, id: b.dataset.id, text: b.textContent.replace(/\s+/g, ' ').trim() }))));
  const pbNow = await page.$eval('.st-row.is-now [data-action="print"]', (b) => b.dataset.id);
  const pbNext = await page.$eval('.st-row.is-next [data-action="print"]', (b) => b.dataset.id);
  check('print bar: one per class, with the three buttons in order', bar.length >= 1 && bar[0].map((b) => b.act).join('|') === 'print-now|print-next|print-now-answers', JSON.stringify(bar));
  check('print bar: current is this lesson\'s worksheet and next is the next one', bar[0][0].id === pbNow && bar[0][1].id === pbNext && bar[0][2].id === pbNow && /Print current worksheet\s*Worksheet 3/.test(bar[0][0].text) && /Print next worksheet\s*Worksheet 4/.test(bar[0][1].text) && /with answers so far/.test(bar[0][2].text), JSON.stringify(bar[0]));
  check('print bar: it sits right under the day band', await page.evaluate(() => { const b = document.querySelector('#studentPanel .print-bar'); return !!b && b.previousElementSibling && b.previousElementSibling.classList.contains('day-band'); }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(shots, '04p-print-bar-desktop.png') });
  // Print current: the worksheet PDF goes to a hidden print frame, as the row's own Print does.
  const framesBefore = await page.locator('iframe[aria-hidden="true"]').count();
  await page.click('#studentPanel .print-bar [data-action="print-now"]');
  await page.waitForFunction((n) => document.querySelectorAll('iframe[aria-hidden="true"]').length > n, framesBefore, { timeout: 5000 }).catch(() => {});
  check('print bar: Print current worksheet opens the print frame', (await page.locator('iframe[aria-hidden="true"]').count()) > framesBefore);
  // With answers so far: Ans Key opens the worksheet and prints it with the writing on it.
  await page.click('#studentPanel .print-bar [data-action="print-now-answers"]');
  await page.waitForSelector('.anskey-frame');
  const akSrc = await page.getAttribute('.anskey-frame', 'src');
  check('print bar: with answers so far asks Ans Key to print the current worksheet\'s answers', akSrc.includes('ws=' + encodeURIComponent(pbNow)) && akSrc.includes('do=print-answers'), akSrc);
  check('print bar: the window says what it is printing', /answers so far/.test(await page.textContent('.anskey-head h2')));
  await page.click('.anskey-head [data-modal-close]');
  await page.waitForSelector('.anskey-frame', { state: 'detached' });
  // 📅 v1.16.0: the class day, big, at the top left of the segment, in every tab.
  const bandOf = () => page.$$eval('#studentPanel .day-band', (els) => els.map((e) => ({ day: (e.querySelector('.day-name') || {}).textContent || '', left: Math.round(e.querySelector('.day-badge').getBoundingClientRect().left - e.closest('.card').getBoundingClientRect().left), big: parseFloat(getComputedStyle(e.querySelector('.day-name')).fontSize) })));
  const studentDayUpper = (await page.evaluate(() => { const c = Object.values(window.__fake.db).find((d) => d && Array.isArray(d.worksheetIds)); return String((c && c.day) || '').toUpperCase(); }));
  const wsBand = await bandOf();
  check('day band: the Worksheets tab opens the class with its day, big, at the top left',
    wsBand.length === 1 && (studentDayUpper ? wsBand[0].day === studentDayUpper : wsBand[0].day === 'CLASS') && wsBand[0].left < 40 && wsBand[0].big >= 20, JSON.stringify(wsBand) + ' ' + studentDayUpper);
  await page.screenshot({ path: path.join(shots, '04h-tab-worksheets.png'), fullPage: true });

  await page.click('#st-tab-answers');
  await page.waitForFunction(() => document.querySelector('#st-tab-answers[aria-selected="true"]') && document.querySelector('.st-row'));
  const akRows = await page.$$eval('.st-row', (els) => els.map((e) => ({ name: e.querySelector('.st-name').textContent, main: (e.querySelector('a.st-btn-main') || {}).href || '', more: [...e.querySelectorAll('.st-more a')].map((a) => a.href) })));
  check('answer keys tab: one row per worksheet with a key, opening the newest PDF, earlier days under it',
    akRows.length === 1 && akRows[0].name === 'Worksheet 3' && akRows[0].main === KEY_NEW && akRows[0].more.join() === KEY_OLD, JSON.stringify(akRows));
  check('answer keys tab: the key opens in a new tab, never the Ans Key app',
    (await page.getAttribute('a.st-btn-main', 'target')) === '_blank' && (await page.$$eval('#studentPanel a', (els) => els.filter((a) => /\/anskey\//.test(a.getAttribute('href') || '')).length)) === 0);
  check('answer keys tab: no Download or Print buttons for worksheets here', (await page.locator('#studentPanel [data-action="download"], #studentPanel [data-action="print"]').count()) === 0);
  check('answer keys tab: kept in the address', (await page.evaluate(() => location.hash)) === '#answers');
  check('day band: the Answer keys tab shows the same day band', JSON.stringify(await bandOf()) === JSON.stringify(wsBand));
  await page.screenshot({ path: path.join(shots, '04i-tab-answer-keys.png'), fullPage: true });
  await (await import('./tour-check.mjs')).tourCheck(page, { id: 'online', label: 'online-keys', minTargets: 2, shots: process.env.TOUR_SHOTS || '' });

  // 🤖 v1.26.0: the AI has read the newest lesson video (onlineVideoMarks/rec-new).
  await page.evaluate(() => window.__fake.seed('onlineVideoMarks/rec-new', { status: 'done', v: 1,
    marks: [{ t: 65000, q: 1, page: 1, topic: 'Ratio of marbles' }, { t: 312000, q: 2, part: 'b', page: 2, topic: 'Area of shaded part' }], pages: [],
    summary: { overview: 'We compared quantities with ratios and found shaded areas.', points: [{ t: 65000, q: 1, text: 'Draw a model with equal units first.' }, { t: 312000, q: 2, text: 'Shaded area is the big square minus the circle.' }], takeaways: ['Units first'] } }));
  await page.click('#st-tab-videos');
  await page.waitForFunction(() => document.querySelector('#st-tab-videos[aria-selected="true"]') && document.querySelector('.st-row'));
  await page.waitForFunction(() => document.querySelectorAll('.st-jump').length === 2, null, { timeout: 5000 });
  const jumps = await page.$$eval('.st-jump', (els) => els.map((a) => ({ text: a.textContent, href: a.getAttribute('href'), tip: a.getAttribute('data-tooltip') })));
  check('videos tab: the AI\'s questions are listed, each opening the video right at that question',
    jumps.length === 2 && /^Q1p1Ratioofmarbles1:05$/.test(jumps[0].text.replace(/\s/g, '')) && /Q2\(b\)/.test(jumps[1].text) && /&rec=rec-new&t=312&/.test(jumps[1].href) && /Area of shaded part/.test(jumps[1].tip), JSON.stringify(jumps));
  const vRows = await page.$$eval('.st-row', (els) => els.map((e) => ({ name: e.querySelector('.st-name').textContent, sub: e.querySelector('.st-sub').textContent, watch: e.querySelector('a.st-btn-play').getAttribute('href'), days: e.querySelectorAll('.st-more a').length })));
  check('videos tab: one row per worksheet with videos, Watch opens the lesson video page',
    vRows.length === 1 && vRows[0].name === 'Worksheet 3' && /3 videos/.test(vRows[0].sub) && vRows[0].watch.startsWith('watch.html?ws=' + encodeURIComponent(ws3Id)) && !/anskey/.test(vRows[0].watch), JSON.stringify(vRows));
  check('videos tab: each class day can be started from', vRows[0].days === 2);
  check('day band: the Videos tab shows the same day band', JSON.stringify(await bandOf()) === JSON.stringify(wsBand));
  await page.screenshot({ path: path.join(shots, '04j-tab-videos.png'), fullPage: true });
  // Sunday and Monday straddle a week boundary on the same worksheet.
  const allWeeks = page.getByRole('button', { name: 'All weeks' });
  const week = key => page.locator('.video-week[data-week="' + key + '"]');
  const dayLinks = () => page.locator('.video-days a.video-day').evaluateAll(els => els.map(a => a.getAttribute('href')));
  check('videos: All weeks starts with the same day links as the timeline',
    await allWeeks.getAttribute('aria-pressed') === 'true' && (await dayLinks()).join('|') === dayHrefs.join('|'));
  await week('2026-10-05').press('Enter');
  check('videos: keyboard picks Sunday’s week, keeps focus, and shows that lesson alone',
    await week('2026-10-05').evaluate(b => b === document.activeElement && b.getAttribute('aria-pressed') === 'true') &&
    /1 video · 41:00/.test(await page.textContent('.st-sub')) && (await dayLinks()).join() === dayHrefs[1] &&
    await page.getAttribute('.st-btn-play', 'href') === dayHrefs[1] && await page.locator('.st-jump').count() === 0);
  await week('2026-10-12').press('Space');
  check('videos: Monday’s two parts and both question links come back together',
    /2 videos · 13:04/.test(await page.textContent('.st-sub')) && (await dayLinks()).join() === dayHrefs[0] &&
    await page.getAttribute('.st-btn-play', 'href') === dayHrefs[0] && await page.locator('.st-jump').count() === 2);
  await allWeeks.click();
  check('videos: All weeks restores the original Watch link, day links and question timestamps',
    await page.getAttribute('.st-btn-play', 'href') === vRows[0].watch && (await dayLinks()).join('|') === dayHrefs.join('|') &&
    (await page.locator('.st-jump').evaluateAll(els => els.map(a => a.getAttribute('href')))).join('|') === jumps.map(j => j.href).join('|'));
  // 📝 v1.27.0: the Summary tab.
  await page.click('#st-tab-summary');
  await page.waitForFunction(() => document.querySelector('#st-tab-summary[aria-selected="true"]') && document.querySelector('.sum-lesson'));
  const sumLinks = await page.$$eval('.sum-lesson[open] .sum-time', (els) => els.map((a) => a.getAttribute('href')));
  check('summary tab: the lesson summary with every point a link to that moment of the video',
    /We compared quantities/.test(await page.textContent('.sum-lesson[open]')) && sumLinks.length === 2 && /&rec=rec-new&t=65&/.test(sumLinks[0]) && /&from=summary$/.test(sumLinks[1]), JSON.stringify(sumLinks));
  check('summary tab: counted on its tab', (await page.textContent('#st-tab-summary')).includes('1'));
  check('summary tab: kept in the address', (await page.evaluate(() => location.hash)) === '#summary');
  await page.screenshot({ path: path.join(shots, '04k-tab-summary.png'), fullPage: true });
  await page.click('#st-tab-timeline');
  await page.waitForFunction(() => document.querySelectorAll('.tl-item').length === 8);
  check('day band: the Timeline tab shows the same day band', JSON.stringify(await bandOf()) === JSON.stringify(wsBand));
  check('timeline tab: the full timeline is still there', true);

  // The teacher opens worksheet 5 in Ans Key: the class moves and 9, 10 come out live.
  await page.evaluate(() => {
    const course = Object.entries(window.__fake.db).find(([p]) => p.startsWith('onlineCourses/'));
    window.__fake.seed(course[0], Object.assign({}, course[1], { currentIndex: 4, releasedThrough: 9 }));
  });
  await page.waitForFunction(() => document.querySelectorAll('.tl-item').length === 10);
  check('student: a release made in Ans Key appears without a reload', (await page.$$eval('.next-tile .name', (els) => els.map((e) => e.textContent))).join('|') === 'Worksheet 6|Worksheet 7');
  check('student: the highlight moves to the new current worksheet', (await page.textContent('.tl-item.is-current .tl-name')) === 'Worksheet 5');
  studentDb = await page.evaluate(() => window.__fake.db);
  check('student: no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
  await context.close();
}

/* ---- 🧭 "After logging in the tutorial stops" (Zhi Kai, 30 Nov 2026): it now waits
   through the sign-in and carries on with the signed-in page (tour.js v1.1.0) ---- */
for (const width of [1280, 390]) {
  const label = width < 600 ? 'phone' : 'computer';
  const { page, context, errors } = await open({ user: null, docs: studentDb, width });
  await page.waitForSelector('[data-tour-button="online"]');
  check('sign-in tutorial (' + label + '): a new visitor gets the "New here?" tip', /New here/.test(await page.textContent('.pt-hint')));
  await page.click('[data-tour-button="online"]');
  await page.waitForSelector('.pt-layer .pt-card');
  await page.evaluate(() => window.PolymathTour.next());
  await page.waitForTimeout(700);
  let st = await page.evaluate(() => window.PolymathTour._state());
  check('sign-in tutorial (' + label + '): the second step glows around the sign-in and asks for a tap', st.title === 'Sign in' && st.tap && st.waits && (await page.locator('.pt-tapnote').isVisible()));
  if (process.env.TOUR_SHOTS) await page.screenshot({ path: path.join(process.env.TOUR_SHOTS, 'signin-' + label + '-1-tap.png') });
  await page.click('[data-action="sign-in"]');   // the real Google button, through the glow
  await page.waitForTimeout(150);
  check('sign-in tutorial (' + label + '): after the tap the tour steps aside and waits', await page.evaluate(() => window.PolymathTour.isWaiting()) && await page.locator('.pt-layer').isHidden());
  check('sign-in tutorial (' + label + '): a small bar says it carries on after signing in', /carries on by itself/.test(await page.textContent('.pt-wait')));
  const bar = await page.locator('.pt-wait').boundingBox();
  check('sign-in tutorial (' + label + '): the bar fits on the screen', bar && bar.x >= 0 && bar.x + bar.width <= width + 1);
  if (process.env.TOUR_SHOTS) await page.screenshot({ path: path.join(process.env.TOUR_SHOTS, 'signin-' + label + '-2-waiting.png') });
  // While it waits the page is the user's: the keyboard and the page's buttons work.
  await page.keyboard.press('ArrowRight');
  check('sign-in tutorial (' + label + '): the arrow keys do not move a waiting tour', (await page.evaluate(() => window.PolymathTour._state().index)) === st.index);
  // Google's window finishes: the student is in.
  await page.evaluate(() => window.__fake.signIn({ uid: 'stu-1', email: 'ethan.t@gmail.com', displayName: 'Ethan Tan', photoURL: '' }));
  await page.waitForFunction(() => { const s = window.PolymathTour._state(); return s && !s.waiting && /You are in/.test(s.title); }, null, { timeout: 8000 });
  check('sign-in tutorial (' + label + '): signed in, it comes back by itself with "You are in!"', await page.locator('.pt-layer').isVisible() && !(await page.$('.pt-wait')));
  if (process.env.TOUR_SHOTS) await page.screenshot({ path: path.join(process.env.TOUR_SHOTS, 'signin-' + label + '-3-back.png') });
  const titles = [];
  for (let guard = 0; guard < 30; guard += 1) {
    await page.waitForTimeout(120);
    st = await page.evaluate(() => window.PolymathTour._state());
    if (!st) break;
    titles.push(st.title);
    if (st.final) { check('sign-in tutorial (' + label + '): the last card is the normal one', /any time/.test(await page.textContent('.pt-text'))); await page.evaluate(() => window.PolymathTour.next()); break; }
    await page.evaluate(() => window.PolymathTour.next());
  }
  check('sign-in tutorial (' + label + '): it carries on through the signed-in page (' + titles.length + ' more steps)', titles.includes('Five tabs') && titles.includes('Your account') && titles.length >= 6);
  check('sign-in tutorial (' + label + '): nothing of it is left behind', (await page.locator('.pt-layer, .pt-wait').count()) === 0);
  check('sign-in tutorial (' + label + '): no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
  await context.close();
}

/* ---- 🧭 Saw the tutorial signed out, then signed in some other way: one more tip ---- */
{
  const { page, context, errors } = await open({ user: null, docs: studentDb, width: 390 });
  await page.waitForSelector('[data-tour-button="online"]');
  await page.evaluate(() => { window.PolymathTour.start('online'); window.PolymathTour.stop(); });
  await page.waitForTimeout(1400);
  check('signed-in tip: no tip while still signed out once the tour was seen', (await page.locator('.pt-hint').count()) === 0);
  await page.evaluate(() => window.__fake.signIn({ uid: 'stu-1', email: 'ethan.t@gmail.com', displayName: 'Ethan Tan', photoURL: '' }));
  await page.waitForSelector('.pt-hint', { timeout: 5000 });
  check('signed-in tip: after signing in it says the tutorial now shows the signed-in page', /You are signed in/.test(await page.textContent('.pt-hint')));
  await page.click('.pt-hint-close');
  await page.waitForTimeout(1400);
  check('signed-in tip: closed, it stays closed', (await page.locator('.pt-hint').count()) === 0);
  check('signed-in tip: no script errors', errors.length === 0);
  await context.close();
}

/* ---- The same student on a phone ---- */
{
  const { page, context, errors } = await open({ user: { uid: 'stu-1', email: 'ethan.t@gmail.com', displayName: 'Ethan Tan' }, docs: studentDb, width: 390 });
  // 🗂 A student lands on the Worksheets tab.
  await page.waitForSelector('.st-row.is-now');
  check('student phone: lands on the Worksheets tab', (await page.getAttribute('#st-tab-worksheets', 'aria-selected')) === 'true');
  // 🔴 v1.28.0 (Zhi Kai, 12 Dec 2026: "students can't find" how to join): red Live lesson + Zoom backup.
  const join = await page.evaluate(() => {
    const box = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null;  const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, h: b.height, href: e.getAttribute('href'), bg: getComputedStyle(e).backgroundColor }; };
    return { live: box('#liveBtn'), zoom: box('#zoomBtn'), cardLive: box('.join-card .btn-live'), cardZoom: box('.join-card .btn-zoom'), words: (document.querySelector('.join-card') || {}).textContent || '' };
  });
  check('student phone: a red Live lesson button in the header, on screen', join.live && join.live.href === 'https://polymathlc.com.sg/live/' && join.live.bg === 'rgb(188, 57, 54)' && join.live.l >= 0 && join.live.r <= 390, JSON.stringify(join.live));
  check('student phone: Zoom (backup) is in the join card, so the header keeps the logo', /^https:\/\/us02web\.zoom\.us\/j\//.test(join.cardZoom.href) && join.cardZoom.r <= 390 &&
    await page.evaluate(() => getComputedStyle(document.getElementById('zoomBtn')).display === 'none' && document.querySelector('.polymath-logo').getBoundingClientRect().width >= 60));
  check('student phone: the top of the page says how to join, with both buttons big enough to tap', /Joining your lesson\?/.test(join.words) && join.cardLive && join.cardLive.h >= 44 && join.cardZoom && join.cardLive.href === join.live.href && join.cardZoom.href === join.zoom.href);
  check('student phone: the header still fits with no sideways scroll', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  const back = await wayBack(page);
  check('student phone: Back to Dashboard is at the top, big enough to tap', back.ok, JSON.stringify(back));
  await page.screenshot({ path: path.join(shots, '04j-phone-join.png') });
  check('student phone: the five tabs fit across the screen', (await page.$$eval('.st-tab', (els) => els.every((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.height >= 44; }))));
  check('student phone: Download and Print are big and on the screen', (await page.$$eval('.st-row .st-btn', (els) => els.every((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 0.5 && b.height >= 44; }))));
  check('student phone: the worksheets fit with no sideways scroll', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  check('student phone: the three print buttons are stacked, big and on the screen', (await page.$$eval('#studentPanel .print-bar:first-of-type button, #studentPanel .st-card:first-child .print-bar button', (els) => els.length >= 3 && els.every((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 0.5 && b.height >= 44 && b.width >= innerWidth * 0.7; }))));
  await page.evaluate(() => window.scrollTo(0, document.querySelector('#studentPanel .print-bar').getBoundingClientRect().top + window.scrollY - 330));
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shots, '04q-print-bar-phone.png') });
  await page.screenshot({ path: path.join(shots, '04k-phone-worksheets.png'), fullPage: true });
  await (await import('./tour-check.mjs')).tourCheck(page, { id: 'online', label: 'online-phone', minTargets: 7, shots: process.env.TOUR_SHOTS || '', tapThrough: true, expect: ['Open an answer key', 'Back to worksheets'] });
  check('tutorial: tapping the glowing tabs walks Answer keys and Videos and ends back on Worksheets', (await page.getAttribute('#st-tab-worksheets', 'aria-selected')) === 'true');
  // 📅 Scrolled down a long list, the day band stays in view just under the tabs.
  await page.evaluate(() => window.scrollTo(0, document.querySelector('.st-rows .st-row:last-child').getBoundingClientRect().top + window.scrollY - 300));
  await page.waitForTimeout(150);
  const stuck = await page.evaluate(() => { const b = document.querySelector('.day-band').getBoundingClientRect(); const t = document.querySelector('.st-tabs').getBoundingClientRect(); return { band: Math.round(b.top), tabsBottom: Math.round(t.bottom), w: Math.round(b.right) }; });
  check('student phone: the day band stays just under the tabs while scrolling', Math.abs(stuck.band - stuck.tabsBottom) <= 2 && stuck.w <= 390, JSON.stringify(stuck));
  await page.screenshot({ path: path.join(shots, '04n-phone-day-band-stuck.png') });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#st-tab-answers');
  await page.waitForSelector('#st-tab-answers[aria-selected="true"]');
  check('student phone: answer keys fit with no sideways scroll', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.screenshot({ path: path.join(shots, '04l-phone-answer-keys.png'), fullPage: true });
  await page.click('#st-tab-videos');
  await page.waitForSelector('#st-tab-videos[aria-selected="true"]');
  check('student phone: videos fit with no sideways scroll', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.screenshot({ path: path.join(shots, '04m-phone-videos.png'), fullPage: true });
  for (const width of [320, 360, 430, 768, 1024, 390]) {
    await page.setViewportSize({ width, height: 870 });
    // Wait for the resize and the following layout, including sticky offsets.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.st-tab-label')];
      const dates = [...document.querySelectorAll('.video-week, .video-day')];
      const outside = (el) => {
        const b = el.getBoundingClientRect();
        return b.left < 0 || b.right > innerWidth + 1;
      };
      return {
        pageWidth: document.documentElement.scrollWidth,
        tabs: labels.length, dates: dates.length,
        clipped: labels.filter(el => el.scrollWidth > el.parentElement.clientWidth + 2).map(el => el.textContent),
        offscreen: [...document.querySelectorAll('#signOutBtn, #liveBtn, .st-jump')].filter(outside).map(el => el.id || el.className),
        smallDates: dates.filter(el => outside(el) || el.getBoundingClientRect().height < 44).map(el => el.textContent)
      };
    });
    check('student: tabs and lesson dates stay legible and accessible at ' + width + ' ' + JSON.stringify(layout),
      layout.pageWidth <= width + 1 && layout.tabs === 5 && layout.dates >= 5 &&
      !layout.clipped.length && !layout.offscreen.length && !layout.smallDates.length);
  }
  await page.click('#st-tab-timeline');
  await page.waitForSelector('.tl-item.is-current');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('student phone: the timeline fits with no sideways scroll', !overflow);
  await page.screenshot({ path: path.join(shots, '04d-student-phone.png'), fullPage: true });
  const keyBox = await page.locator('.tl-item .tl-key >> nth=0').boundingBox();
  check('student phone: the day\'s answer key fits on the screen', keyBox && keyBox.x >= 0 && keyBox.x + keyBox.width <= 390);
  check('student phone: no script errors', errors.length === 0);
  await context.close();
}

/* ---- A long term on a phone, including an undated recording ---- */
{
  const user = { uid: 'term', email: 'term@example.com' };
  const days = ['2025-12-29', '2026-01-04', '2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', ''];
  const annotations = days.map((day, i) => ({ id: 'term-' + i, type: 'video', url: 'https://a/' + i + '.webm',
    ts: day ? new Date(day + 'T12:00:00').getTime() : 0, lessonRecording: { version: 1, duration: 60000 } }));
  const docs = {
    'onlineMembers/term': { ...user, level: 'P6', subjects: ['science'], role: 'student' },
    'onlineCourses/term': { level: 'P6', subject: 'science', day: 'Monday', slot: 2, worksheetIds: ['revision'], currentIndex: 0, releasedThrough: 0 },
    'pdfAnnotator/revision': { name: 'Revision', storagePath: 'pdf-annotator/revision.pdf', annotations: JSON.stringify(annotations) }
  };
  const { page, context, errors } = await open({ user, docs, query: '#videos', width: 360, hasTouch: true });
  const old = page.locator('.video-week[data-week="2025-12-29"]');
  const all = page.getByRole('button', { name: 'All weeks' });
  await page.waitForSelector('.video-weeks');
  check('phone: older weeks start folded while All retains every recording',
    await old.isHidden() && await page.locator('.video-week').count() === 6 && /7 videos/.test(await page.textContent('.st-sub')));
  await page.locator('.video-older summary').tap();
  await old.focus();
  await page.evaluate(() => window.PolymathOnline.render());
  check('a live refresh keeps the older weeks open and the same date focused',
    await old.isVisible() && await old.evaluate(e => document.activeElement === e));
  check('phone: every week and day fits when older weeks are open', await old.isVisible() &&
    await page.locator('.video-week, .video-day').evaluateAll(els => els.every(e => {
      const b = e.getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth + 1 && b.height >= 44;
    })) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await old.tap();
  check('choosing an older week closes just that picker and keeps the choice visible',
    await page.locator('.video-older').evaluate(d => !d.open) && await old.isVisible());
  const visibleDates = await page.locator('.video-day time').evaluateAll(els => els.map(e => e.dateTime));
  check('phone: the selected older week stays visible and Watch starts on its earliest day',
    await old.isVisible() && await old.getAttribute('aria-pressed') === 'true' && visibleDates.join() === '2026-01-04,2025-12-29' &&
    /2 videos · 2:00/.test(await page.textContent('.st-sub')) &&
    (await page.getAttribute('.st-btn-play', 'href')) === 'watch.html?ws=revision&day=2025-12-29&c=term');
  await page.screenshot({ path: path.join(shots, '04p-phone-older-week.png'), fullPage: true });
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  check('phone: families can scroll the release note clear of Tutorial', await page.evaluate(() =>
    document.querySelector('.site-footer span:last-child').getBoundingClientRect().bottom <=
    document.querySelector('.pt-floating').getBoundingClientRect().top));
  await page.locator('#st-tab-worksheets').tap();
  await page.locator('#st-tab-videos').tap();
  check('phone: returning to Videos starts with All weeks including the undated lesson',
    await all.getAttribute('aria-pressed') === 'true' && /7 videos/.test(await page.textContent('.st-sub')) &&
    await page.locator('.video-days .video-day').count() === 6 && !(await page.getAttribute('.st-btn-play', 'href')).includes('day='));
  check('phone: no errors changing weeks', errors.length === 0);
  await context.close();
}

/* ---- Someone else, on a phone, with no invitation ---- */
{
  const { page, context, errors } = await open({ user: { uid: 'x', email: 'stranger@example.com', displayName: 'Stranger' }, docs: db, width: 390 });
  await page.waitForSelector('.state-card');
  check('stranger: told they have not been invited, nothing else', /not been invited/.test(await page.textContent('.state-card')) && (await page.locator('.class-card, .st-card').count()) === 0);
  check('stranger: no Live lesson or Zoom buttons', (await page.locator('#liveBtn').isHidden()) && (await page.locator('#zoomBtn').isHidden()));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('stranger: no sideways scroll at phone width', !overflow);
  await page.screenshot({ path: path.join(shots, '05-no-access-phone.png') });
  check('stranger: no script errors', errors.length === 0);
  await context.close();
}

/* ---- A P6 science student sees no P5 maths ---- */
{
  const docs = JSON.parse(JSON.stringify(db));
  docs['onlineMembers/p6'] = { level: 'P6', subjects: ['science'], role: 'student', name: 'Mei', email: 'mei@example.com' };
  const { page, context, errors } = await open({ user: { uid: 'p6', email: 'mei@example.com', displayName: 'Mei' }, docs, width: 390 });
  await page.waitForSelector('.empty');
  check('another level: no classes, and no worksheet names leak', (await page.locator('.class-card, .st-card').count()) === 0 && !(await page.textContent('body')).includes('Worksheet 1'));
  check('another level: no script errors', errors.length === 0);
  await context.close();
}

/* ---- polymathlc.com.sg/student decides: the approval wins over an older invitation ---- */
{
  const docs = JSON.parse(JSON.stringify(db));
  // An old invitation said P6 Science; the approval says P5 Maths (and a Secondary 1 sibling).
  docs['onlineMembers/fam'] = { level: 'P6', subjects: ['science'], role: 'student', name: 'Wei', email: 'fam@example.com' };
  docs['studentAccess/fam'] = { uid: 'fam', status: 'approved', parentName: 'Mdm Lim', parentEmail: 'lim@example.com', childCount: 2,
    children: [{ name: 'Lim Wei', level: 'P5', subjects: 'math' }, { name: 'Lim Jun', level: 'S1', subjects: 'both' }] };
  const { page, context, errors } = await open({ user: { uid: 'fam', email: 'fam@example.com', displayName: 'Wei' }, docs, width: 390 });
  await page.waitForSelector('.st-card');
  const text = await page.textContent('body');
  check('/student approval: P5 Maths opens although the old invitation said P6 Science', (await page.locator('.st-card').count()) >= 1 && /P5/.test(await page.textContent('.welcome .chips')));
  check('/student approval: no P6 Science chip from the old invitation', !/P6/.test(await page.textContent('.welcome .chips')));
  check('/student approval: no script errors', errors.length === 0 && text.length > 0);
  await context.close();
}
/* ---- 👨‍👩‍👧 v1.35.0: one parent login, two children (family-child.js) ---- */
{
  const docs = JSON.parse(JSON.stringify(db));
  docs['studentAccess/wenqi'] = { uid: 'wenqi', status: 'approved', parentName: 'Wen Qi', parentEmail: 'wenqi@example.com', childCount: 2,
    children: [{ name: 'Louis Tan', level: 'P5', subjects: 'math' }, { name: 'Miya Tan', level: 'P4', subjects: 'science' }] };
  const { page, context, errors } = await open({ user: { uid: 'wenqi', email: 'wenqi@example.com', displayName: 'Wen Qi' }, docs, width: 390 });
  await page.waitForSelector('.family-switch [data-pfc-child]');
  check('family: a Viewing switcher with one button per child', (await page.locator('.family-switch [data-pfc-child]').count()) === 2 && /Louis[\s\S]*Miya/.test(await page.textContent('.family-switch')));
  check('family: the first child (Louis) is shown first, with his P5 Maths class only', (await page.getAttribute('[data-pfc-child="louis-tan"]', 'aria-checked')) === 'true'
    && (await page.locator('.st-card').count()) >= 1 && /P5/.test(await page.textContent('.welcome .chips')) && !/P4/.test(await page.textContent('.welcome .chips')) && /Hello, Louis/.test(await page.textContent('.welcome')));
  await page.screenshot({ path: path.join(shots, '40-family-louis.png'), fullPage: true });
  await page.click('[data-pfc-child="miya-tan"]');
  await page.waitForSelector('[data-pfc-child="miya-tan"][aria-checked="true"]');
  check('family: tapping Miya shows Miya (P4 Science) and none of Louis\'s classes', /Hello, Miya/.test(await page.textContent('.welcome')) && /P4/.test(await page.textContent('.welcome .chips'))
    && !/P5/.test(await page.textContent('.welcome .chips')) && (await page.locator('.st-card').count()) === 0 && !(await page.textContent('body')).includes('Worksheet 1'));
  check('family: the switcher fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(shots, '41-family-miya.png'), fullPage: true });
  await page.reload();
  await page.waitForSelector('[data-pfc-child="miya-tan"][aria-checked="true"]');
  check('family: the pick is remembered on this device', /Hello, Miya/.test(await page.textContent('.welcome')));
  check('family: no script errors', errors.length === 0);
  await context.close();
}
{
  // The My Polymath tile brings the pick in the address (?child=), and the address is tidied.
  const docs = JSON.parse(JSON.stringify(db));
  docs['studentAccess/wenqi2'] = { uid: 'wenqi2', status: 'approved', childCount: 2,
    children: [{ name: 'Louis Tan', level: 'P5', subjects: 'math' }, { name: 'Miya Tan', level: 'P4', subjects: 'science' }] };
  const { page, context, errors } = await open({ user: { uid: 'wenqi2', email: 'wenqi2@example.com', displayName: 'Wen Qi' }, docs, query: '?child=miya-tan', width: 390 });
  await page.waitForSelector('[data-pfc-child="miya-tan"][aria-checked="true"]');
  check('family: ?child=miya-tan opens on Miya, and leaves the address clean', !/child=/.test(page.url()));
  check('family (?child=): no script errors', errors.length === 0);
  await context.close();
}
{
  // A one-child account never sees the switcher.
  const docs = JSON.parse(JSON.stringify(db));
  docs['studentAccess/solo'] = { uid: 'solo', status: 'approved', childCount: 1, children: [{ name: 'Ben Lee', level: 'P5', subjects: 'math' }] };
  const { page, context, errors } = await open({ user: { uid: 'solo', email: 'solo@example.com', displayName: 'Ben' }, docs, width: 390 });
  await page.waitForSelector('.st-card');
  check('one child: no switcher, the class as before', (await page.locator('.family-switch').count()) === 0);
  check('one child: no script errors', errors.length === 0);
  await context.close();
}
{
  const docs = JSON.parse(JSON.stringify(db));
  // Invited for P5 Maths long ago, but now approved for P5 Science only: the Maths class closes.
  docs['onlineMembers/sci'] = { level: 'P5', subjects: ['math'], role: 'student', name: 'Ana', email: 'sci@example.com' };
  docs['studentAccess/sci'] = { uid: 'sci', status: 'approved', childCount: 1, children: [{ name: 'Ana Goh', level: 'P5', subjects: 'science' }] };
  const { page, context, errors } = await open({ user: { uid: 'sci', email: 'sci@example.com', displayName: 'Ana' }, docs, width: 390 });
  await page.waitForSelector('.empty');
  check('/student approval: a Science-only account no longer sees the P5 Maths class', (await page.locator('.class-card, .st-card').count()) === 0);
  check('/student approval (science only): no script errors', errors.length === 0);
  await context.close();
}
{
  const docs = JSON.parse(JSON.stringify(db));
  docs['onlineMembers/wait'] = { level: 'P5', subjects: ['math'], role: 'student', name: 'Kai', email: 'wait@example.com' };
  docs['studentAccess/wait'] = { uid: 'wait', status: 'pending', childCount: 1, children: [{ name: 'Kai Ong', level: 'P5', subjects: 'math' }] };
  const { page, context, errors } = await open({ user: { uid: 'wait', email: 'wait@example.com', displayName: 'Kai' }, docs, width: 390 });
  await page.waitForSelector('.state-card');
  check('/student approval: an account still waiting sees no classes, and is told why', /Waiting for approval/.test(await page.textContent('.state-card')) && (await page.locator('.class-card, .st-card').count()) === 0);
  check('/student approval (waiting): no script errors', errors.length === 0);
  await context.close();
}

/* ---- Admin: duplicate a class for another time slot ---- */
{
  const docs = JSON.parse(JSON.stringify(db));
  const [coursePath, original] = Object.entries(docs).find(([p]) => p.startsWith('onlineCourses/'));
  const firstId = original.worksheetIds[0];
  docs['pdfAnnotator/' + firstId].annotations = JSON.stringify([
    { id: 'ink-1', type: 'pen', page: 1, points: [[1, 1], [2, 2]] },
    { id: 'rec-1', type: 'video', page: 1, url: 'https://example.invalid/lesson.m4a', lessonRecording: { version: 1, duration: 60000 } }
  ]);
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('.tabs');
  await page.click('[data-action="open-course"] >> nth=0');
  await page.waitForSelector('[data-action="duplicate-course"]');
  check('duplicate: a Duplicate class button sits beside Edit class', await page.locator('[data-action="duplicate-course"]').isVisible());
  await page.click('[data-action="duplicate-course"]');
  await page.waitForSelector('.modal [data-m="go"]');
  const ask = await page.textContent('.modal');
  check('duplicate: the window says what is kept and what is not', /all 10 worksheets/.test(ask) && /no day or time/.test(ask) && /nothing released/.test(ask) && /recordings and answer key PDFs stay/.test(ask) && /are its own/.test(ask));
  check('duplicate: bringing this class\'s writing is offered, and off', (await page.locator('.modal [data-m="answers"]').count()) === 1 && !(await page.isChecked('.modal [data-m="answers"]')));
  await page.screenshot({ path: path.join(shots, '10-duplicate-ask.png') });
  await page.click('.modal [data-m="go"]');
  await page.waitForSelector('.modal #courseTitle', { timeout: 20000 });
  check('duplicate: it goes straight on to choosing the time slot', /Edit class/.test(await page.textContent('.modal .eyebrow')));
  const after = await page.evaluate(() => window.__fake.db);
  const courses = Object.entries(after).filter(([p]) => p.startsWith('onlineCourses/'));
  const [copyPath, copy] = courses.find(([p]) => p !== coursePath);
  const copyId = copyPath.split('/')[1];
  check('duplicate: a second class with the same level and subject', courses.length === 2 && copy.level === original.level && copy.subject === original.subject);
  check('duplicate: the copy has no day or time, and its name is just level and subject', copy.day === '' && copy.slot === null && copy.title === 'P5 Mathematics');
  check('duplicate: the copy is not started and releases nothing', copy.currentIndex === -1 && copy.releasedThrough === -1);
  check('duplicate: the original class is untouched', JSON.stringify(after[coursePath].worksheetIds) === JSON.stringify(original.worksheetIds) && after[coursePath].releasedThrough === original.releasedThrough);
  const copies = copy.worksheetIds.map((id) => after['pdfAnnotator/' + id]);
  check('duplicate: all 10 worksheets are copied, in the same order, as new worksheets', copy.worksheetIds.length === 10 &&
    copy.worksheetIds.every((id) => original.worksheetIds.indexOf(id) < 0) &&
    copies.map((d) => d.name).join('|') === original.worksheetIds.map((id) => docs['pdfAnnotator/' + id].name).join('|'));
  check('duplicate: each copy belongs to the new class, in its place', copies.every((d, i) => d.onlineCourseId === copyId && d.onlineSeq === i));
  check('duplicate: each copy has its own PDF file', copy.worksheetIds.every((id) => after['pdfAnnotator/' + id].storagePath === 'pdf-annotator/' + id + '.pdf') &&
    await page.evaluate((ids) => ids.every((id) => !!window.__fake.files['pdf-annotator/' + id + '.pdf']), copy.worksheetIds));
  const copiedKey = JSON.parse(copies[0].annotations);
  check('duplicate: the copies start clean: no writing, no recording (their own answer key from the first lesson)', copiedKey.length === 0 && !copies[0].answerKeys);
  check('duplicate: the copies have no day or time yet', copies.every((d) => d.wsDay === '' && d.wsSlot === null && d.hidden === false));
  // Choosing the time slot names the class and refiles every copied worksheet.
  await page.click('.modal [data-m="day"][data-v="Thursday"]');
  await page.click('.modal [data-m="slot"][data-v="0"]');
  const title = await page.inputValue('#courseTitle');
  check('duplicate: choosing a day names the class after it', /^P5 Mathematics · Thursday/.test(title));
  await page.click('.modal [data-m="save"]');
  await page.waitForFunction((id) => { const d = window.__fake.db['onlineCourses/' + id]; return d && d.day === 'Thursday'; }, copyId);
  await page.waitForFunction((id) => { const c = window.__fake.db['onlineCourses/' + id]; return c.worksheetIds.every((w) => window.__fake.db['pdfAnnotator/' + w].wsDay === 'Thursday'); }, copyId);
  const final = await page.evaluate(() => window.__fake.db);
  check('duplicate: setting the time slot refiles all the copied worksheets at once', final['onlineCourses/' + copyId].worksheetIds.every((w) => final['pdfAnnotator/' + w].wsDay === 'Thursday' && final['pdfAnnotator/' + w].wsSlot === 0));
  check('duplicate: the original worksheets keep their own day', original.worksheetIds.every((w) => final['pdfAnnotator/' + w].wsDay === docs['pdfAnnotator/' + w].wsDay));
  await page.screenshot({ path: path.join(shots, '11-duplicate-done.png') });
  check('duplicate: no script errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

/* ---- Admin: replace one worksheet's PDF (fixing a mistake) ---- */
{
  const docs = JSON.parse(JSON.stringify(db));
  const [coursePath, original] = Object.entries(docs).find(([p]) => p.startsWith('onlineCourses/'));
  const courseId = coursePath.split('/')[1];
  const thirdId = original.worksheetIds[2];
  const key = JSON.stringify([{ id: 'ink-3', type: 'pen', page: 2, points: [[1, 1], [2, 2]] }]);
  docs['pdfAnnotator/' + thirdId].annotations = key;
  docs['pdfAnnotator/' + thirdId].pageCount = 4;
  // The same worksheet copied into a Saturday class by Duplicate class.
  docs['onlineCourses/sat'] = { title: 'P5 Mathematics · Saturday', level: 'P5', subject: 'math', day: 'Saturday', slot: 0, worksheetIds: ['copy3'], currentIndex: -1, releasedThrough: -1 };
  docs['pdfAnnotator/copy3'] = { name: 'Worksheet 3', level: 'P5', subject: 'math', storagePath: 'pdf-annotator/copy3.pdf', pageCount: 4, annotations: key, onlineCourseId: 'sat', onlineSeq: 0, onlineCopiedFrom: thirdId };
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('.tabs');
  await page.click(`[data-action="open-course"][data-id="${courseId}"]`);
  await page.waitForSelector(`[data-action="replace-pdf"][data-id="${thirdId}"]`);
  check('replace: every worksheet row has a Replace button', (await page.locator('.seq-row [data-action="replace-pdf"]').count()) === 10);
  await page.click(`[data-action="replace-pdf"][data-id="${thirdId}"]`);
  await page.waitForSelector('.modal #replaceInput', { state: 'attached' });
  const ask = await page.textContent('.modal');
  check('replace: the window says the answer key, name and place stay', /answer key, name and place in the class stay/.test(ask) && /worksheet 3 in this class/.test(ask));
  check('replace: nothing happens until a PDF is chosen', await page.locator('.modal [data-m="replace"]').isDisabled());
  await page.waitForSelector('.modal .replace-copy');
  check('replace: the copy in the Saturday class is found and ticked', /P5 Mathematics · Saturday · worksheet 1/.test(await page.textContent('.modal .replace-copies')) &&
    await page.locator('.modal [data-copy="copy3"]').isChecked());
  await page.setInputFiles('#replaceInput', { name: 'Worksheet 3 fixed.pdf', mimeType: 'application/pdf', buffer: pdf });
  await page.waitForSelector('.modal .replace-warn');
  check('replace: a different page count is pointed out', /new PDF has 3 pages and the old one 4 pages/.test(await page.textContent('.modal .replace-warn')));
  check('replace: the chosen file is named, and the button counts both worksheets', /Worksheet 3 fixed\.pdf/.test(await page.textContent('.modal .replace-drop')) &&
    (await page.textContent('.modal [data-m="replace"]')).trim() === 'Replace in 2 worksheets');
  await page.screenshot({ path: path.join(shots, '12-replace-ask.png') });
  await page.click('.modal [data-m="replace"]');
  await page.waitForSelector('.modal-back', { state: 'detached', timeout: 10000 });
  const after = await page.evaluate(() => ({ db: window.__fake.db, files: window.__fake.files }));
  const a = after.db['pdfAnnotator/' + thirdId], b = after.db['pdfAnnotator/copy3'];
  check('replace: the new file goes to the same place, in this class and the copy', after.files[a.storagePath].name === 'Worksheet 3 fixed.pdf' && a.storagePath === docs['pdfAnnotator/' + thirdId].storagePath &&
    after.files['pdf-annotator/copy3.pdf'].name === 'Worksheet 3 fixed.pdf' && b.storagePath === 'pdf-annotator/copy3.pdf');
  check('replace: both carry the same new pdfVersion, so Ans Key and students fetch the new file', a.pdfVersion > 0 && a.pdfVersion === b.pdfVersion);
  check('replace: the answer keys, names and classes are untouched', a.annotations === key && b.annotations === key && a.name === docs['pdfAnnotator/' + thirdId].name && a.onlineCourseId === courseId && b.onlineCourseId === 'sat');
  check('replace: the page count follows the new file', a.pageCount === 3 && b.pageCount === 3);
  check('replace: the class list and release are unchanged', JSON.stringify(after.db[coursePath].worksheetIds) === JSON.stringify(original.worksheetIds) && after.db[coursePath].releasedThrough === original.releasedThrough);
  check('replace: no other worksheet changes', original.worksheetIds.filter((w) => w !== thirdId).every((w) => !after.db['pdfAnnotator/' + w].pdfVersion));
  check('replace: a message says it is done', /PDF replaced in 2 worksheets/.test(await page.textContent('body')));
  // Again, this class only.
  await page.click(`[data-action="replace-pdf"][data-id="${thirdId}"]`);
  await page.waitForSelector('.modal [data-copy="copy3"]');
  await page.click('.modal [data-copy="copy3"]');
  await page.setInputFiles('#replaceInput', { name: 'Worksheet 3 v3.pdf', mimeType: 'application/pdf', buffer: pdf });
  await page.waitForFunction(() => { const b = document.querySelector('.modal [data-m="replace"]'); return b && !b.disabled; });
  check('replace: unticking the copy leaves one worksheet', (await page.textContent('.modal [data-m="replace"]')).trim() === 'Replace PDF');
  await page.click('.modal [data-m="replace"]');
  await page.waitForSelector('.modal-back', { state: 'detached', timeout: 10000 });
  const last = await page.evaluate(() => ({ db: window.__fake.db, files: window.__fake.files }));
  check('replace: only this class gets the newer file', last.files[a.storagePath].name === 'Worksheet 3 v3.pdf' && last.files['pdf-annotator/copy3.pdf'].name === 'Worksheet 3 fixed.pdf' &&
    last.db['pdfAnnotator/' + thirdId].pdfVersion > a.pdfVersion && last.db['pdfAnnotator/copy3'].pdfVersion === b.pdfVersion);
  check('replace: no script errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
  // On a phone the row's buttons wrap instead of running off the screen.
  const phone = await open({ user: admin, docs, width: 390 });
  await phone.page.waitForSelector('.tabs');
  await phone.page.click(`[data-action="open-course"][data-id="${courseId}"]`);
  await phone.page.waitForSelector(`[data-action="replace-pdf"][data-id="${thirdId}"]`);
  check('replace: on a phone the Replace button is on screen and the page does not scroll sideways', await phone.page.evaluate((id) => {
    const r = document.querySelector('[data-action="replace-pdf"][data-id="' + id + '"]').getBoundingClientRect();
    return r.right <= window.innerWidth && document.documentElement.scrollWidth <= window.innerWidth + 1;
  }, thirdId));
  await phone.page.locator('.seq-list').screenshot({ path: path.join(shots, '13-replace-phone.png') });
  await phone.context.close();
}

/* ---- Admin: 📂 Browse Ans Key app — previous and future worksheets, answer keys and videos ---- */
{
  const T = '0b5e4a5c-1f6c-4c1e-9a7e-2c1d3e4f5a6b';
  const keyUrl = (id, day) => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' +
    encodeURIComponent('pdf-annotator/lesson-key-' + id + '-' + day + '.pdf') + '?alt=media&token=' + T;
  const pen = (id) => ({ id, type: 'pen', page: 1, points: [[1, 1], [2, 2]] });
  const lesson = (id) => ({ id, type: 'video', url: 'https://a/' + id + '.m4a', ts: 1762000000000, lessonRecording: { version: 1, duration: 600000, title: 'Q' + id } });
  const ws = (id, name, extra) => Object.assign({ name, level: 'P5', subject: 'math', storagePath: 'pdf-annotator/seed-' + id + '.pdf', pageCount: 2, annotations: '' }, extra || {});
  const docs = {
    'onlineCourses/tue': { title: 'P5 Mathematics · Tuesday 5:00pm', level: 'P5', subject: 'math', day: 'Tuesday', slot: 1, worksheetIds: ['c1', 'c2', 'c3', 'c4'], currentIndex: 1, releasedThrough: 3 },
    'pdfAnnotator/c1': ws('c1', 'Term 4 · WS 1', { onlineCourseId: 'tue', onlineSeq: 0, wsDay: 'Tuesday', wsSlot: 1 }),
    'pdfAnnotator/c2': ws('c2', 'Term 4 · WS 2', { onlineCourseId: 'tue', onlineSeq: 1, wsDay: 'Tuesday', wsSlot: 1 }),
    'pdfAnnotator/c3': ws('c3', 'Term 4 · WS 3', { onlineCourseId: 'tue', onlineSeq: 2, wsDay: 'Tuesday', wsSlot: 1, annotations: JSON.stringify([pen('mine'), lesson('own')]) }),
    'pdfAnnotator/c4': ws('c4', 'Term 4 · WS 4', { onlineCourseId: 'tue', onlineSeq: 3, wsDay: 'Tuesday', wsSlot: 1 }),
    // The Ans Key library: a worksheet taught in THIS lesson time with answers, two lessons and a key PDF
    // (one taught in another lesson time is copied instead, since v1.25.0: online-portal-tests)…
    'pdfAnnotator/L1': ws('L1', 'Ratio warm-up', { wsDay: 'Tuesday', wsSlot: 1, wsDate: '2026-10-05', annotations: JSON.stringify([pen('a1'), pen('a2'), lesson('v1'), lesson('v2')]),
      answerKeys: { '2026-10-05': { url: keyUrl('L1', '2026-10-05'), pages: 2 } } }),
    // …one already in another class (so it is copied, never moved)…
    'onlineCourses/mon': { title: 'P5 Mathematics · Monday 3:00pm', level: 'P5', subject: 'math', day: 'Monday', slot: 0, worksheetIds: ['L2'], currentIndex: 0, releasedThrough: 0 },
    'pdfAnnotator/L2': ws('L2', 'Fractions review', { wsDay: 'Monday', wsDate: '2026-10-12', onlineCourseId: 'mon', onlineSeq: 0, annotations: JSON.stringify([pen('b1'), lesson('v3')]) }),
    // …a blank one, and one for another level.
    'pdfAnnotator/L3': ws('L3', 'Speed practice', { wsDay: 'Monday', wsDate: '2026-10-19' }),
    'pdfAnnotator/L4': ws('L4', 'P6 Algebra', { level: 'P6', wsDate: '2026-10-26' })
  };
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('.tabs');
  await page.click('[data-action="open-course"][data-id="tue"]');
  await page.waitForSelector('[data-action="browse-anskey"]');
  check('browse: the class has a Browse Ans Key app button', /Browse Ans Key app/.test(await page.textContent('[data-action="browse-anskey"]')));
  await page.click('[data-action="browse-anskey"]');
  await page.waitForSelector('.modal .lib-row');
  const rows = async () => page.$$eval('.modal .lib-row .lib-name', (els) => els.map((e) => e.textContent));
  let names = await rows();
  check('browse: it lists the class level and subject, newest first, not what the class already has', names.join('|') === 'Speed practice|Fractions review|Ratio warm-up');
  const l1 = await page.textContent('.modal .lib-row:has([data-pick="L1"])');
  check('browse: each worksheet says what it carries', /Answer key/.test(l1) && /2 videos/.test(l1) && /1 key PDF/.test(l1));
  check('browse: one in another class says so', /In P5 Mathematics · Monday 3:00pm/.test(await page.textContent('.modal .lib-row:has([data-pick="L2"])')));
  await page.fill('#libSearch', 'ratio');
  await page.waitForFunction(() => document.querySelectorAll('.modal .lib-row').length === 1);
  check('browse: the search narrows the list as it is typed, and keeps the caret', (await rows()).join() === 'Ratio warm-up' && await page.evaluate(() => document.activeElement && document.activeElement.id === 'libSearch'));
  await page.fill('#libSearch', '');
  await page.waitForFunction(() => document.querySelectorAll('.modal .lib-row').length === 3);
  await page.click('.modal [data-m="scope"][data-v="all"]');
  await page.waitForFunction(() => document.querySelectorAll('.modal .lib-row').length === 4);
  check('browse: All levels shows the rest of Ans Key too', (await rows()).includes('P6 Algebra'));
  await page.click('.modal [data-m="scope"][data-v="class"]');
  await page.waitForFunction(() => document.querySelectorAll('.modal .lib-row').length === 3);
  check('browse: nothing can be added before something is ticked', await page.locator('.modal [data-m="add"]').isDisabled());

  // Two lessons the class has already had: L1 (whole) and L2 (from the Monday class).
  await page.click('.modal [data-m="mode"][data-v="previous"]');
  await page.check('.modal [data-pick="L1"]');
  await page.check('.modal [data-pick="L2"]');
  check('browse: the ticks are numbered in order, as previous worksheets', /Previous #1/.test(await page.textContent('.modal .lib-row:has([data-pick="L1"])')) && /Previous #2/.test(await page.textContent('.modal .lib-row:has([data-pick="L2"])')));
  check('browse: it says where previous worksheets go', /Before worksheet 2 \(the current worksheet\), done and released/.test(await page.textContent('.modal .lib-where')));
  check('browse: the button says what will happen', (await page.textContent('.modal [data-m="add"]')).trim() === 'Add 2 as previous worksheets');
  await page.screenshot({ path: path.join(shots, '14-browse-anskey.png') });
  await page.click('.modal [data-m="add"]');
  await page.waitForSelector('.modal-back', { state: 'detached', timeout: 10000 });
  let fake = await page.evaluate(() => window.__fake.db);
  let cls = fake['onlineCourses/tue'];
  const copyId = cls.worksheetIds[2];
  check('browse: previous worksheets go before the current one, in the order ticked', cls.worksheetIds[0] === 'c1' && cls.worksheetIds[1] === 'L1' && copyId !== 'L2' && cls.worksheetIds[3] === 'c2' && cls.worksheetIds.length === 6);
  check('browse: the class stays on its worksheet, and they are done and released', cls.currentDocId === 'c2' && cls.currentIndex === 3 && cls.releasedThrough === 5);
  const L1 = fake['pdfAnnotator/L1'], copy = fake['pdfAnnotator/' + copyId];
  check('browse: a worksheet in no class joins as it is, filed under the class lesson', L1.onlineCourseId === 'tue' && L1.onlineSeq === 1 && L1.wsDay === 'Tuesday' && L1.wsSlot === 1 && JSON.parse(L1.annotations).length === 4);
  check('browse: one in another class is copied with its answer key and videos', copy.onlineCopiedFrom === 'L2' && copy.onlineCourseId === 'tue' && copy.wsDay === 'Tuesday' &&
    JSON.parse(copy.annotations).map((x) => x.id).join() === 'b1,v3');
  check('browse: the other class keeps its worksheet', fake['pdfAnnotator/L2'].onlineCourseId === 'mon' && JSON.stringify(fake['onlineCourses/mon'].worksheetIds) === '["L2"]');
  await page.waitForFunction(() => document.querySelectorAll('.seq-row').length === 6, null, { timeout: 5000 });
  const labels = await page.$$eval('.seq-row .seq-status', (els) => els.map((e) => e.textContent.trim()));
  check('browse: the teaching order shows them as done, before the current worksheet', labels[1] === '✓ Done' && labels[2] === '✓ Done' && labels[3] === '▶ Current worksheet');

  // A future one, without its videos: copied, answers only.
  await page.click('[data-action="browse-anskey"]');
  await page.waitForSelector('.modal .lib-row');
  check('browse: what was added (or copied) is gone from the list', (await rows()).join('|') === 'Speed practice');
  await page.click('.modal [data-m="scope"][data-v="all"]');
  await page.waitForFunction(() => document.querySelectorAll('.modal .lib-row').length === 2);
  await page.check('.modal [data-pick="L4"]');
  await page.uncheck('.modal [data-bring="videos"]');
  check('browse: it says where future worksheets go', /After worksheet 6, at the end/.test(await page.textContent('.modal .lib-where')));
  await page.click('.modal [data-m="add"]');
  await page.waitForSelector('.modal-back', { state: 'detached', timeout: 10000 });
  fake = await page.evaluate(() => window.__fake.db);
  cls = fake['onlineCourses/tue'];
  check('browse: a future worksheet goes at the end and the class does not move', cls.worksheetIds.length === 7 && cls.worksheetIds[6] === 'L4' && cls.currentDocId === 'c2' && cls.releasedThrough === 5);
  check('browse: a blank worksheet in no class joins as it is', fake['pdfAnnotator/L4'].onlineCourseId === 'tue' && fake['pdfAnnotator/L4'].onlineSeq === 6);

  // 📂 From Ans Key on a row: worksheet 5 (c3) takes L1's answer key and videos.
  await page.click('[data-action="link-anskey"][data-id="c3"]');
  await page.waitForSelector('.modal .lib-row');
  check('from Ans Key: only worksheets with answers or videos to give are listed', !(await rows()).includes('Speed practice') && (await rows()).includes('Ratio warm-up'));
  check('from Ans Key: nothing happens before one is chosen', await page.locator('.modal [data-m="use"]').isDisabled());
  await page.check('.modal [data-source="L1"]');
  check('from Ans Key: the button says what comes across', (await page.textContent('.modal [data-m="use"]')).trim() === 'Use answer key · 1 answer key PDF · 2 videos');
  await page.screenshot({ path: path.join(shots, '15-from-anskey.png') });
  await page.click('.modal [data-m="use"]');
  await page.waitForSelector('.modal-back', { state: 'detached', timeout: 10000 });
  fake = await page.evaluate(() => window.__fake.db);
  const c3 = fake['pdfAnnotator/c3'];
  check('from Ans Key: the answer key replaces its writing and the videos join its own', JSON.parse(c3.annotations).map((x) => x.id).join() === 'a1,a2,own,v1,v2');
  check('from Ans Key: the answer key PDFs come too, and it remembers where from', c3.answerKeys && c3.answerKeys['2026-10-05'] && c3.onlineAnswersFrom === 'L1' && c3.onlineVideosFrom === 'L1');
  check('from Ans Key: the source is untouched', JSON.parse(fake['pdfAnnotator/L1'].annotations).length === 4);
  check('from Ans Key: a message says what came across', /now uses its answer key and 2 videos from “Ratio warm-up”/.test(await page.textContent('body')));
  check('browse: no script errors', errors.length === 0 || (console.log(errors), false));
  await context.close();

  // On a phone the window fits.
  const phone = await open({ user: admin, docs, width: 390 });
  await phone.page.waitForSelector('.tabs');
  await phone.page.click('[data-action="open-course"][data-id="tue"]');
  await phone.page.click('[data-action="browse-anskey"]');
  await phone.page.waitForSelector('.modal .lib-row');
  check('browse: on a phone the window does not scroll sideways', await phone.page.evaluate(() => {
    const m = document.querySelector('.modal').getBoundingClientRect();
    return m.right <= window.innerWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1;
  }));
  await phone.page.screenshot({ path: path.join(shots, '16-browse-phone.png') });
  check('browse: no script errors on a phone', phone.errors.length === 0);
  await phone.context.close();
}

/* ---- 🗄 v1.13.0: archive items for students, restore with one tap ---- */
{
  const docs = JSON.parse(JSON.stringify(studentDb));
  const [coursePath, course0] = Object.entries(docs).find(([p]) => p.startsWith('onlineCourses/'));
  const ws2 = course0.worksheetIds[1], ws3 = course0.worksheetIds[2];
  const before = { cur: course0.currentIndex, rel: course0.releasedThrough, ids: course0.worksheetIds.join() };
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('.tabs');
  await page.click('[data-action="open-course"] >> nth=0');
  await page.waitForSelector('#archivedSection');
  check('archive: the class shows an empty Archived section to begin with', /Nothing archived in this class/.test(await page.textContent('#archivedSection')));
  await page.click('.seq-row:nth-child(2) [data-action="archive-item"]');
  await page.waitForSelector('.seq-row.is-archived');
  let now = await page.evaluate((p) => window.__fake.db[p], coursePath);
  check('archive: Archive on worksheet 2 stores it on the class, nothing else changes',
    JSON.stringify(now.archivedWorksheets) === JSON.stringify([ws2]) && now.currentIndex === before.cur && now.releasedThrough === before.rel && now.worksheetIds.join() === before.ids);
  check('archive: the row says Archived and offers Restore', /Archived/.test(await page.textContent('.seq-row.is-archived')) && (await page.locator('.seq-row.is-archived [data-action="restore-item"]').count()) === 1);
  check('archive: the Archived section lists it with Restore', /Worksheet 2/.test(await page.textContent('#archivedSection')) && (await page.locator('#archivedSection [data-action="restore-item"]').count()) === 1);
  check('archive: the worksheet itself is untouched (not deleted, not hidden in Ans Key)', !!(await page.evaluate((id) => window.__fake.db['pdfAnnotator/' + id], ws2)) && !(await page.evaluate((id) => window.__fake.db['pdfAnnotator/' + id].hidden, ws2)));
  await page.screenshot({ path: path.join(shots, '17-archive-class.png'), fullPage: true });

  // 👁 Preview as a student, Timeline tab: archive one class day there.
  await page.click('[data-action="preview-course"]');
  await page.click('#st-tab-timeline');
  await page.waitForSelector('.tl-item');
  check('archive: the preview timeline no longer shows worksheet 2', !(await page.$$eval('.tl-item .tl-name', (els) => els.map((e) => e.textContent))).includes('Worksheet 2'));
  const ws3Item = page.locator('.tl-item', { has: page.locator('.tl-name', { hasText: /^Worksheet 3$/ }) });
  check('archive: each worksheet and each class day has Archive for the admin', (await ws3Item.locator('[data-action="archive-item"][data-kind="worksheet"]').count()) === 1 && (await ws3Item.locator('[data-action="archive-item"][data-kind="day"]').count()) === 2);
  const oldDay = await ws3Item.locator('[data-action="archive-item"][data-kind="day"]').nth(1).getAttribute('data-day');
  await ws3Item.locator('[data-action="archive-item"][data-kind="day"]').nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-item .tl-cday').length === 1);
  now = await page.evaluate((p) => window.__fake.db[p], coursePath);
  check('archive: one class day is archived on its own', JSON.stringify(now.archivedDays) === JSON.stringify([ws3 + '|' + oldDay]));
  check('archive: the timeline keeps an admin-only Archived fold with both items', /Archived · 2 hidden/.test(await page.textContent('.arch-fold summary')));
  await page.click('.arch-fold summary');
  await page.locator('.class-card').screenshot({ path: path.join(shots, '18-archive-preview-timeline.png') });
  check('archive (admin): no script errors', errors.length === 0 || (console.log(errors), false));
  const archivedDb = await page.evaluate(() => window.__fake.db);
  await context.close();

  // The student: worksheet 2 and that day's video + answer key are gone everywhere.
  const stu = await open({ user: { uid: 'stu-1', email: 'ethan.t@gmail.com', displayName: 'Ethan Tan' }, docs: archivedDb, query: '#timeline', width: 1100 });
  await stu.page.waitForSelector('.tl-item');
  const names = await stu.page.$$eval('.tl-item .tl-name', (els) => els.map((e) => e.textContent));
  check('archive (student): the timeline skips the archived worksheet and keeps the numbers', !names.includes('Worksheet 2') && names[0] === 'Worksheet 1' && names[1] === 'Worksheet 3' &&
    (await stu.page.$$eval('.tl-item .tl-node', (els) => els.map((e) => e.textContent))).slice(0, 2).join() === '1,3');
  check('archive (student): the class is still on worksheet 5 with the same next two', (await stu.page.textContent('.tl-item.is-current .tl-name')) === 'Worksheet 5' &&
    (await stu.page.$$eval('.next-tile .name', (els) => els.map((e) => e.textContent))).join('|') === 'Worksheet 6|Worksheet 7');
  const s3 = stu.page.locator('.tl-item', { has: stu.page.locator('.tl-name', { hasText: /^Worksheet 3$/ }) });
  check('archive (student): the archived class day is gone, the other day stays', (await s3.locator('.tl-cday').count()) === 1 && !(await s3.locator('.tl-day').getAttribute('href')).includes(oldDay));
  check('archive (student): no Archive buttons or Archived list for a student', (await stu.page.locator('[data-action="archive-item"], [data-action="restore-item"], .arch-fold').count()) === 0);
  await stu.page.click('#st-tab-worksheets');
  await stu.page.waitForSelector('.st-row');
  check('archive (student): Worksheets tab leaves it out', !(await stu.page.$$eval('.st-row .st-name', (els) => els.map((e) => e.textContent))).includes('Worksheet 2'));
  await stu.page.click('#st-tab-answers');
  await stu.page.waitForFunction(() => document.querySelector('#st-tab-answers[aria-selected="true"]'));
  const ak = await stu.page.$$eval('.st-row', (els) => els.map((e) => ({ name: e.querySelector('.st-name').textContent, more: e.querySelectorAll('.st-more a').length })));
  const ak3 = ak.find((r) => r.name === 'Worksheet 3');
  check('archive (student): Answer keys tab drops the archived day\'s key', ak3 && ak3.more === 0, JSON.stringify(ak));
  await stu.page.click('#st-tab-videos');
  await stu.page.waitForFunction(() => document.querySelector('#st-tab-videos[aria-selected="true"]'));
  const v3 = await stu.page.$$eval('.st-row', (els) => els.map((e) => ({ name: e.querySelector('.st-name').textContent, sub: e.querySelector('.st-sub').textContent })).find((r) => r.name === 'Worksheet 3'));
  check('archive (student): Videos tab counts only the videos still shown', v3 && /2 videos/.test(v3.sub), JSON.stringify(v3));
  check('archive (student): the remaining day is linked directly with no empty week choices',
    await stu.page.locator('.video-week').count() === 0 && await stu.page.locator('.video-day').count() === 1 &&
    !(await stu.page.getAttribute('.video-day', 'href')).includes(oldDay));
  check('archive (student): no script errors', stu.errors.length === 0 || (console.log(stu.errors), false));
  await stu.context.close();

  // Restore: one tap in the class's Archived list puts it back as it was.
  const back = await open({ user: admin, docs: archivedDb });
  await back.page.waitForSelector('.tabs');
  await back.page.click('[data-action="open-course"] >> nth=0');
  await back.page.waitForSelector('#archivedSection [data-action="restore-item"]');
  await back.page.click('#archivedSection [data-action="restore-item"][data-kind="worksheet"]');
  await back.page.waitForFunction(() => !document.querySelector('.seq-row.is-archived'));
  await back.page.click('#archivedSection [data-action="restore-item"][data-kind="day"]');
  await back.page.waitForFunction(() => /Nothing archived/.test(document.querySelector('#archivedSection').textContent));
  now = await back.page.evaluate((p) => window.__fake.db[p], coursePath);
  check('restore: both lists are empty again and the class is where it was', now.archivedWorksheets.length === 0 && now.archivedDays.length === 0 && now.currentIndex === before.cur && now.releasedThrough === before.rel);
  check('restore: no script errors', back.errors.length === 0 || (console.log(back.errors), false));
  await back.context.close();
}

/* ---- 🔗 v1.17.0: one class's answer keys and videos for the other classes ----
   Zhi Kai, 16 Nov 2026: Monday 7pm P6 Science had the videos of the two P5
   Science revision worksheets; Tuesday and Saturday, doing the same
   worksheets, showed "No lesson videos yet". */
{
  const T = '0b5e4a5c-1f6c-4c1e-9a7e-2c1d3e4f5a6b';
  const keyUrl = (id, day) => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' +
    encodeURIComponent('pdf-annotator/lesson-key-' + id + '-' + day + '.pdf') + '?alt=media&token=' + T;
  const lesson = (id, iso) => ({ id, type: 'video', url: 'https://a/' + id + '.webm', ts: Date.parse(iso + '+08:00'), lessonRecording: { version: 1, video: true, duration: 2400000, title: 'Lesson' } });
  const ws = (id, name, extra) => Object.assign({ name, level: 'P6', subject: 'science', storagePath: 'pdf-annotator/seed-' + id + '.pdf', pageCount: 6, annotations: '' }, extra || {});
  const cls = (day, slot, ids, cur, extra) => Object.assign({ level: 'P6', subject: 'science', day, slot, worksheetIds: ids, currentIndex: cur, releasedThrough: ids.length - 1 }, extra || {});
  const docs = {
    'onlineCourses/mon': cls('Monday', 2, ['m1', 'm2', 'm3'], 2),
    'onlineCourses/tue': cls('Tuesday', 1, ['t1', 't2', 't3'], 2),
    'onlineCourses/sat': cls('Saturday', 0, ['s1'], 1, { releasedThrough: 0 }),
    'pdfAnnotator/m1': ws('m1', 'P5 Science November WS 1 - Revision', { onlineCourseId: 'mon', annotations: JSON.stringify([lesson('a1', '2026-11-02T19:30:00'), lesson('a2', '2026-11-09T19:30:00')]),
      answerKeys: { '2026-11-09': { url: keyUrl('m1', '2026-11-09'), pages: 6 } } }),
    'pdfAnnotator/m2': ws('m2', 'P5 Science November Worksheet 2 - Revision', { onlineCourseId: 'mon', annotations: JSON.stringify([lesson('b1', '2026-11-07T09:30:00'), lesson('b2', '2026-11-14T09:30:00'), lesson('b3', '2026-11-14T10:10:00')]) }),
    'pdfAnnotator/m3': ws('m3', 'P6 Science Worksheet 1', { onlineCourseId: 'mon' }),
    'pdfAnnotator/t1': ws('t1', 'P5 Science November WS 1 - Revision', { onlineCourseId: 'tue', onlineCopiedFrom: 'm1' }),
    'pdfAnnotator/t2': ws('t2', 'P5 Science November Worksheet 2 - Revision', { onlineCourseId: 'tue' }),
    'pdfAnnotator/t3': ws('t3', 'P6 Science Worksheet 1', { onlineCourseId: 'tue' }),
    'pdfAnnotator/s1': ws('s1', 'P6 Science Worksheet 1', { onlineCourseId: 'sat' }),
    'onlineMembers/p6s': { level: 'P6', subjects: ['science'], role: 'student', name: 'Mei', email: 'mei@example.com' }
  };
  // Before: Tuesday's student has no videos, as in Zhi Kai's screenshot.
  const student = { uid: 'p6s', email: 'mei@example.com', displayName: 'Mei' };
  let stu = await open({ user: student, docs, query: '#videos', width: 1100 });
  await stu.page.waitForSelector('.st-card');
  const tueCard = () => stu.page.locator('.st-card', { has: stu.page.locator('.day-band', { hasText: /TUESDAY/ }) });
  check('share (before): Tuesday has no lesson videos', /No lesson videos yet/.test(await tueCard().textContent()));
  await stu.context.close();

  // The admin turns it on in Tuesday's class page.
  const { page, context, errors } = await open({ user: admin, docs, width: 1180 });
  await page.waitForSelector('.tabs');
  await page.click('[data-action="open-course"][data-id="tue"]');
  await page.waitForSelector('#shareSection');
  check('share: the class page has a Shared answer keys and videos section', /Shared answer keys and videos/.test(await page.textContent('#shareSection')));
  check('share: the same level and subject classes are offered first', (await page.$$eval('#shareFromSelect option', (o) => o.map((x) => x.value)))[0] === 'mon');
  await page.selectOption('#shareFromSelect', 'mon');
  await page.click('[data-action="share-follow"]');
  await page.waitForFunction(() => /Using answer keys and videos from/.test(document.querySelector('#shareSection').textContent));
  let tue = await page.evaluate(() => window.__fake.db['onlineCourses/tue']);
  check('share: Tuesday now follows Monday, only where it has none of its own', tue.shareFrom === 'mon' && tue.shareMode === 'fill');
  await page.waitForFunction(() => document.querySelectorAll('.share-row.is-shared').length === 2);
  check('share: both revision worksheets match Monday\'s (a copy, and the same name)', (await page.locator('.share-row.is-shared').count()) === 2);
  check('share: the teaching order marks the shared worksheets', (await page.locator('.seq-row .chip-share.is-on').count()) === 2);
  await page.locator('#shareSection').screenshot({ path: path.join(shots, '30-share-admin.png') });
  // Keep own on worksheet 3, then back: one tap each, nothing else changes.
  await page.click('.share-row:nth-child(1) [data-action="share-own"]');
  await page.waitForFunction(() => { const c = window.__fake.db['onlineCourses/tue']; return c.sharedKeys && c.sharedKeys.t1 && c.sharedKeys.t1.own; });
  await page.click('.share-row:nth-child(1) [data-action="share-clear"]');
  await page.waitForFunction(() => { const c = window.__fake.db['onlineCourses/tue']; return c.sharedKeys && !c.sharedKeys.t1; });
  check('share: Keep own and back to the class setting', true);
  // Saturday lacks the two revision worksheets altogether: add them from Monday.
  await page.click('[data-action="close-course"]');
  await page.click('[data-action="open-course"][data-id="sat"]');
  await page.waitForSelector('#shareFromSelect');
  await page.selectOption('#shareFromSelect', 'mon');
  await page.click('[data-action="share-follow"]');
  await page.waitForSelector('[data-action="share-add-missing"][data-mode="previous"]');
  check('share: Saturday is told which of Monday\'s worksheets it lacks', /2 worksheets in .* are not in this class/.test(await page.textContent('.share-missing')));
  await page.locator('#shareSection').screenshot({ path: path.join(shots, '31-share-missing.png') });
  await page.click('[data-action="share-add-missing"][data-mode="previous"]');
  await page.waitForFunction(() => (window.__fake.db['onlineCourses/sat'].worksheetIds || []).length === 3, null, { timeout: 10000 });
  const sat = await page.evaluate(() => window.__fake.db['onlineCourses/sat']);
  check('share: the missing two join Saturday as done worksheets, before the one it is on', sat.currentIndex === 2 && sat.worksheetIds[2] === 's1');
  await page.waitForFunction(() => document.querySelectorAll('.share-row.is-shared').length === 2);
  check('share: and they take Monday\'s answer key and videos', (await page.locator('.share-row.is-shared').count()) === 2);
  check('share (admin): no script errors', errors.length === 0 || (console.log(errors), false));
  const after = await page.evaluate(() => window.__fake.db);
  await context.close();

  // After: Tuesday's and Saturday's students see Monday's videos and answer key.
  stu = await open({ user: student, docs: after, query: '#videos', width: 1100 });
  await stu.page.waitForFunction(() => document.querySelectorAll('.st-card .st-row').length >= 4, null, { timeout: 8000 });
  const tueRows = await tueCard().locator('.st-row').count();
  check('share (student): Tuesday now lists both worksheets\' videos', tueRows === 2);
  check('share (student): each says it comes from the Monday class', /From .*Monday/.test(await tueCard().locator('.st-shared').first().textContent()));
  const href = await tueCard().locator('.st-btn-play').first().getAttribute('href');
  check('share (student): Watch plays Monday\'s worksheet for Tuesday\'s class', /ws=t\d&c=tue&src=m\d/.test(href));
  const satCard = stu.page.locator('.st-card', { has: stu.page.locator('.day-band', { hasText: /SATURDAY/ }) });
  check('share (student): Saturday has them too', (await satCard.locator('.st-row').count()) === 2);
  await stu.page.screenshot({ path: path.join(shots, '32-share-student-videos.png'), fullPage: true });
  await tueCard().locator('.video-week[data-week="2026-11-09"]').click();
  const sharedLinks = await tueCard().locator('.video-day, .st-btn-play').evaluateAll(els => els.map(a => new URL(a.href).searchParams).map(p => [p.get('ws'), p.get('c'), p.get('src'), p.get('day')].join('/')));
  check('share (student): filtered dates and Watch keep Tuesday’s worksheet, Monday’s source and the correct day',
    sharedLinks.length === 4 && sharedLinks.filter(x => x === 't1/tue/m1/2026-11-09').length === 2 &&
    sharedLinks.filter(x => x === 't2/tue/m2/2026-11-14').length === 2);
  check('share (student): picking a week in Tuesday leaves Saturday on All weeks',
    await satCard.locator('.video-week[data-week=""]').getAttribute('aria-pressed') === 'true' && await satCard.locator('.video-day').count() === 4);
  await stu.page.click('#st-tab-timeline');
  const sharedDate = stu.page.locator('.tl-cday-date .video-day[href*="ws=t1&"][href*="day=2026-11-09"]');
  check('share (student): the timeline date also keeps the source and class',
    await sharedDate.getAttribute('href') === 'watch.html?ws=t1&day=2026-11-09&c=tue&src=m1');
  await stu.page.click('#st-tab-answers');
  await stu.page.waitForFunction(() => document.querySelector('#st-tab-answers[aria-selected="true"]'));
  check('share (student): Monday\'s answer key PDF shows for Tuesday', (await tueCard().locator('a.st-btn-main').count()) === 1);
  check('share (student): no script errors', stu.errors.length === 0 || (console.log(stu.errors), false));
  await stu.context.close();
}

/* ---- ⭐ v1.19.0: "This is my class" ----
   Zhi Kai, 16 Nov 2026: a student in P6 Science on Monday 7pm, Tuesday 5pm
   and Saturday 9am, plus P6 Maths on Monday 5pm, ticks the classes they
   attend (one maths, one science). Those go to the top; the rest go grey
   but still open. */
{
  const ws = (id, subject, extra) => Object.assign({ name: (subject === 'math' ? 'P6 Maths' : 'P6 Science') + ' Worksheet ' + id.slice(-1), level: 'P6', subject, storagePath: 'pdf-annotator/seed-' + id + '.pdf', pageCount: 4, annotations: '' }, extra || {});
  const cls = (subject, day, slot, ids) => ({ level: 'P6', subject, day, slot, worksheetIds: ids, currentIndex: 1, releasedThrough: ids.length - 1 });
  const docs = {
    'onlineCourses/mmon': cls('math', 'Monday', 1, ['mm1', 'mm2', 'mm3']),
    'onlineCourses/smon': cls('science', 'Monday', 2, ['sm1', 'sm2', 'sm3']),
    'onlineCourses/stue': cls('science', 'Tuesday', 1, ['st1', 'st2', 'st3']),
    'onlineCourses/ssat': cls('science', 'Saturday', 0, ['ss1', 'ss2', 'ss3']),
    'onlineMembers/p6x': { level: 'P6', subjects: ['math', 'science'], role: 'student', name: 'Ryan Tan', email: 'ryan@example.com' }
  };
  for (const [c, prefix, subject] of [['mmon', 'mm', 'math'], ['smon', 'sm', 'science'], ['stue', 'st', 'science'], ['ssat', 'ss', 'science']]) {
    for (let i = 1; i <= 3; i++) docs['pdfAnnotator/' + prefix + i] = ws(prefix + i, subject, { onlineCourseId: c });
  }
  const student = { uid: 'p6x', email: 'ryan@example.com', displayName: 'Ryan Tan' };
  const bandDays = (page) => page.$$eval('#studentPanel > .st-card .day-name, #studentPanel > .class-card .day-name', (els) => els.map((e) => e.textContent + ''));
  const cardIds = (page) => page.$$eval('#studentPanel [data-action="my-class"]', (els) => els.map((e) => e.dataset.id));

  let s = await open({ user: student, docs, width: 1180 });
  await s.page.waitForFunction(() => document.querySelectorAll('.st-card .my-class-box').length === 4, null, { timeout: 8000 });
  check('computer: the header has the red Live lesson and a labelled Zoom (backup) button', await s.page.evaluate(() => {
    const live = document.getElementById('liveBtn'), zoom = document.getElementById('zoomBtn');
    return !live.hidden && getComputedStyle(live).backgroundColor === 'rgb(188, 57, 54)' && !zoom.hidden && getComputedStyle(zoom).display !== 'none' && /Zoom \(backup\)/.test(zoom.textContent) && /Live lesson/.test(live.textContent);
  }));
  await s.page.screenshot({ path: path.join(shots, '07a-computer-join.png') });
  check('my class: every maths and science band has a tick box', (await s.page.locator('.day-band .my-class-box').count()) === 4);
  check('my class: before any tick, nothing is greyed and the usual order holds', (await s.page.locator('.is-other-class').count()) === 0 && (await cardIds(s.page)).join() === 'mmon,smon,stue,ssat');
  check('my class: a line tells the student what the box is for', /Tick/.test(await s.page.textContent('.my-class-hint')));
  await s.page.screenshot({ path: path.join(shots, '40-my-class-before.png'), fullPage: true });

  await s.page.click('[data-action="my-class"][data-id="stue"]');
  await s.page.waitForFunction(() => document.querySelectorAll('.is-other-class').length === 3);
  check('my class: ticking Tuesday science puts it first', (await cardIds(s.page))[0] === 'stue');
  check('my class: it gets the gold ring, the box shows ticked', (await s.page.locator('.st-card.is-my-class [data-action="my-class"][aria-checked="true"]').count()) === 1);
  check('my class: the others sit under "Other classes"', /Other classes/.test(await s.page.textContent('.other-classes-head')));
  let prof = await s.page.evaluate(() => window.__fake.db['studentProfiles/p6x']);
  check('my class: saved in the student profile', prof && prof.onlineMyClasses && prof.onlineMyClasses.science === 'stue');
  // Every other class's band, read once the re-render after the tick has settled (on a busy CI machine the
  // first read could land between two renders; it failed that way on main on 10 Dec 2026).
  const greyBands = await s.page.waitForFunction(() => {
    const bands = [...document.querySelectorAll('.is-other-class .day-band')].map((el) => getComputedStyle(el).backgroundColor);
    return bands.length === 3 && bands.every((c) => c === 'rgb(243, 245, 248)') && bands;
  }, null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(async () => s.page.$$eval('.is-other-class .day-band', (els) => els.map((el) => el.className + ' ' + getComputedStyle(el).backgroundColor)));
  if (!(greyBands.length === 3 && greyBands.every((c) => c === 'rgb(243, 245, 248)'))) console.log('grey bands:', JSON.stringify(greyBands));
  check('my class: other classes have a grey band', greyBands.length === 3 && greyBands.every((c) => c === 'rgb(243, 245, 248)'));

  await s.page.click('[data-action="my-class"][data-id="ssat"]');
  await s.page.waitForFunction(() => document.querySelector('#studentPanel [data-action="my-class"]').dataset.id === 'ssat');
  check('my class: ticking Saturday science MOVES the tick (one science class only)', (await s.page.locator('[data-action="my-class"][aria-checked="true"]').count()) === 1);
  await s.page.click('[data-action="my-class"][data-id="mmon"]');
  await s.page.waitForFunction(() => document.querySelectorAll('.is-my-class').length === 2);
  check('my class: one maths and one science, both at the top', (await cardIds(s.page)).slice(0, 2).join() === 'mmon,ssat');
  prof = await s.page.evaluate(() => window.__fake.db['studentProfiles/p6x']);
  check('my class: both saved', prof.onlineMyClasses.math === 'mmon' && prof.onlineMyClasses.science === 'ssat');
  // The other classes still work.
  check('my class: a greyed class still has its Download buttons', (await s.page.locator('.is-other-class [data-action="download"]').count()) > 0);
  await s.page.evaluate(() => window.scrollTo(0, 0));
  await s.page.screenshot({ path: path.join(shots, '41-my-class-desktop.png'), fullPage: true });
  for (const tab of ['answers', 'videos', 'timeline']) {
    await s.page.click('#st-tab-' + tab);
    await s.page.waitForFunction((t) => document.querySelector('#st-tab-' + t + '[aria-selected="true"]'), tab);
    check('my class: the ' + tab + ' tab lists the ticked classes first too', (await cardIds(s.page)).slice(0, 2).join() === 'mmon,ssat');
  }
  check('my class (desktop): no script errors', s.errors.length === 0 || (console.log(s.errors), false));
  const after = await s.page.evaluate(() => window.__fake.db);
  await s.context.close();

  // Another device (nothing on it yet): the profile brings the ticks along.
  s = await open({ user: student, docs: after, width: 390 });
  await s.page.waitForFunction(() => document.querySelectorAll('.is-my-class').length === 2, null, { timeout: 8000 });
  check('my class: another device shows the same ticks', (await cardIds(s.page)).slice(0, 2).join() === 'mmon,ssat');
  const box = await s.page.locator('[data-action="my-class"]').first().boundingBox();
  check('my class (phone): the tick box is big enough for a finger', box && box.height >= 44 && box.width >= 44);
  const bandFits = await s.page.$$eval('.day-band', (els) => els.every((b) => b.scrollWidth <= b.clientWidth + 1));
  check('my class (phone): the band still fits the screen', bandFits);
  await s.page.screenshot({ path: path.join(shots, '42-my-class-phone.png'), fullPage: true });
  await s.page.screenshot({ path: path.join(shots, '43-my-class-phone-top.png') });
  // Untick both: back to normal.
  await s.page.click('[data-action="my-class"][data-id="mmon"]');
  await s.page.waitForFunction(() => document.querySelectorAll('.is-my-class').length === 1);
  await s.page.click('[data-action="my-class"][data-id="ssat"]');
  await s.page.waitForFunction(() => document.querySelectorAll('.is-other-class').length === 0);
  check('my class: unticking everything brings the usual order and colours back', (await cardIds(s.page)).join() === 'mmon,smon,stue,ssat');
  check('my class (phone): no script errors', s.errors.length === 0 || (console.log(s.errors), false));
  await s.context.close();

  // An admin's preview: ticking works there but is never saved.
  const a = await open({ user: admin, docs, width: 1180 });
  await a.page.waitForSelector('.tabs');
  await a.page.click('[data-action="preview-start"]');
  await a.page.selectOption('#previewLevel', 'P6');
  await a.page.waitForSelector('[data-action="my-class"]');
  await a.page.click('[data-action="my-class"][data-id="stue"]');
  await a.page.waitForFunction(() => document.querySelectorAll('.is-my-class').length === 1);
  const adminProf = await a.page.evaluate(() => window.__fake.db['studentProfiles/admin-1']);
  check('my class (preview): ticks for the admin to see, saves nothing', !adminProf || !adminProf.onlineMyClasses);
  check('my class (preview): no script errors', a.errors.length === 0 || (console.log(a.errors), false));
  await a.context.close();
  void bandDays;
}

/* ---- 🗂 v1.21.0: the admin's classes by level, by subject and as a timetable ---- */
{
  const ids = (p, n) => Array.from({ length: n }, (_, i) => p + i);
  const docs = {
    'onlineCourses/p4thu': { title: 'P4 Science · Thursday 3:00pm', level: 'P4', subject: 'science', day: 'Thursday', slot: 0, worksheetIds: ids('a', 2), currentIndex: -1, releasedThrough: -1 },
    'onlineCourses/p6mon': { title: 'P6 Mathematics · Monday 5:00pm', level: 'P6', subject: 'math', day: 'Monday', slot: 1, worksheetIds: ids('b', 1), currentIndex: 0, releasedThrough: 0 },
    'onlineCourses/p6tue': { title: 'P6 Science · Tuesday 5:00pm', level: 'P6', subject: 'science', day: 'Tuesday', slot: 1, worksheetIds: ids('c', 7), currentIndex: 3, releasedThrough: 6 },
    'onlineCourses/p6sat': { title: 'P6 Science Saturday 9 a.m.', level: 'P6', subject: 'science', worksheetIds: ids('d', 7), currentIndex: 2, releasedThrough: 5 }
  };
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('.class-tools');
  const levels = await page.$$eval('.class-group h3', (els) => els.map((e) => e.textContent));
  check('classes: by level, a heading per level', levels.join('|') === 'Primary 4|Primary 6');
  const p6 = await page.$$eval('.group-P6 [data-action="open-course"]', (els) => els.map((e) => e.dataset.id));
  check('classes: inside a level, maths first, then by day and time', p6.join() === 'p6mon,p6tue,p6sat');
  await page.click('[data-action="class-view"][data-view="subject"]');
  const subjects = await page.$$eval('.class-group h3', (els) => els.map((e) => e.textContent));
  check('classes: by subject, a heading per subject', subjects.join('|') === 'Mathematics|Science');
  await page.click('[data-action="class-view"][data-view="timetable"]');
  const days = await page.$$eval('.tt-scroll .tt-day-name', (els) => els.map((e) => e.textContent));
  check('classes: the timetable has the days with classes', days.join() === 'Monday,Tuesday,Thursday,Saturday');
  check('classes: a hand-typed "Saturday 9 a.m." class sits on Saturday', (await page.$$('.tt-scroll .tt-cell.day-sat .tt-class[data-id="p6sat"]')).length === 1);
  await page.click('[data-action="class-filter"][data-kind="subject"][data-value="math"]');
  check('classes: the subject filter narrows the timetable', (await page.$$('.tt-scroll .tt-class')).length === 1);
  check('classes: the view and filter are kept on this device', await page.evaluate(() => localStorage.getItem('polymathOnline.adminClassView') === 'timetable' && JSON.parse(localStorage.getItem('polymathOnline.adminClassFilter')).subject === 'math'));
  await page.click('[data-action="class-filter-clear"]');
  check('classes: Show all clears the filter', (await page.$$('.tt-scroll .tt-class')).length === 4);
  await page.click('.tt-scroll .tt-class[data-id="p6tue"]');
  await page.waitForSelector('.course-head');
  check('classes: a timetable class opens its class page', /Tuesday 5:00pm/.test(await page.textContent('.course-head h1')));
  check('classes: no script errors', errors.length === 0);
  await context.close();
}

/* ---- 📚 v1.29.0: one worksheet set per level and subject ----
   Zhi Kai, 12 Dec 2026: "The worksheets for each level and subject will be the
   same accross all days so when I upload I don't have to upload multiple times
   just one set for each level and subject the only difference is the progress
   and videos and summaries". Upload on Monday's P5 Science: Wednesday's P5
   Science gets its own clean copy, P6 Science gets nothing. */
{
  const ws = (id, name, course, extra) => Object.assign({ name, level: course.startsWith('p6') ? 'P6' : 'P5', subject: 'science', storagePath: 'pdf-annotator/seed-' + id + '.pdf', pageCount: 4, annotations: '', onlineCourseId: course }, extra || {});
  const cls = (level, day, slot, ids, cur) => ({ title: level + ' Science · ' + day, level, subject: 'science', day, slot, worksheetIds: ids, currentIndex: cur, releasedThrough: cur });
  const docs = {
    'onlineCourses/p5mon': cls('P5', 'Monday', 1, ['a1', 'a2', 'a3'], 1),
    'onlineCourses/p5wed': cls('P5', 'Wednesday', 2, ['b1', 'b3'], 0),
    'onlineCourses/p6tue': cls('P6', 'Tuesday', 1, ['c1'], 0),
    'pdfAnnotator/a1': ws('a1', 'Heat WS 1', 'p5mon', { annotations: JSON.stringify([{ id: 'k1', type: 'pen', page: 0 }]) }),
    'pdfAnnotator/a2': ws('a2', 'Heat WS 2', 'p5mon'),
    'pdfAnnotator/a3': ws('a3', 'Heat WS 3', 'p5mon'),
    'pdfAnnotator/b1': ws('b1', 'Heat WS 1', 'p5wed'),
    'pdfAnnotator/b3': ws('b3', 'Heat WS 3', 'p5wed'),
    'pdfAnnotator/c1': ws('c1', 'Light WS 1', 'p6tue')
  };
  const { page, context, errors } = await open({ user: admin, docs, width: 1180 });
  await page.waitForSelector('.tabs');
  await page.click('[data-action="open-course"][data-id="p5mon"]');
  await page.waitForSelector('#dropzone');
  check('set: the upload box names the other P5 Science class, ticked', (await page.locator('.set-chip.is-on[data-id="p5wed"]').count()) === 1 && (await page.locator('.set-chip[data-id="p6tue"]').count()) === 0);
  check('set: the strip sits outside the drop box (a tap never opens the file picker)', await page.evaluate(() => !document.querySelector('.set-strip').closest('label')));
  check('set: the class page has the 📚 The P5 Science set section', /The P5 Science set/.test(await page.textContent('#setSection')));
  check('set: it says Wednesday is missing one worksheet', /1 missing/.test(await page.textContent('#setSection .set-list')) && /Heat WS 2/.test(await page.textContent('#setSection .set-list')));
  await page.locator('#setSection').screenshot({ path: path.join(shots, '60-set-section.png') });
  await page.locator('.set-strip').screenshot({ path: path.join(shots, '61-set-strip.png') });

  // 1. Copy the missing one there, in the same place in the teaching order.
  await page.click('[data-action="set-copy"][data-id="p5wed"][data-mode="order"]');
  await page.waitForFunction(() => (window.__fake.db['onlineCourses/p5wed'].worksheetIds || []).length === 3, null, { timeout: 10000 });
  let fdb = await page.evaluate(() => window.__fake.db);
  let wed = fdb['onlineCourses/p5wed'];
  const copy2 = fdb['pdfAnnotator/' + wed.worksheetIds[1]];
  check('set: Copy there puts Heat WS 2 between 1 and 3, as on Monday', wed.worksheetIds[0] === 'b1' && wed.worksheetIds[2] === 'b3' && copy2 && copy2.name === 'Heat WS 2');
  check('set: the copy is Wednesday\'s own, clean, in Monday\'s copy family', copy2.onlineCourseId === 'p5wed' && copy2.onlineCopiedFrom === 'a2' && (!copy2.annotations || copy2.annotations === '[]'));
  check('set: Wednesday\'s progress stays on the worksheet it was on', wed.worksheetIds[wed.currentIndex] === 'b1');
  await page.waitForFunction(() => /Has every worksheet/.test(document.querySelector('#setSection').textContent));
  check('set: then Wednesday has every worksheet', true);

  // 2. Upload two PDFs on Monday: Wednesday gets its own copies, P6 nothing.
  const before = Object.keys(fdb).filter((k) => k.startsWith('pdfAnnotator/')).length;
  await page.setInputFiles('#fileInput', [{ name: 'Heat WS 4.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'Heat WS 5.pdf', mimeType: 'application/pdf', buffer: pdf }]);
  await page.waitForFunction(() => (window.__fake.db['onlineCourses/p5wed'].worksheetIds || []).length === 5 && (window.__fake.db['onlineCourses/p5mon'].worksheetIds || []).length === 5, null, { timeout: 15000 });
  fdb = await page.evaluate(() => window.__fake.db);
  wed = fdb['onlineCourses/p5wed'];
  const mon = fdb['onlineCourses/p5mon'];
  const names = (c) => c.worksheetIds.map((id) => (fdb['pdfAnnotator/' + id] || {}).name).join('|');
  check('set: one upload lands on Monday and Wednesday, in the same order', names(mon) === 'Heat WS 1|Heat WS 2|Heat WS 3|Heat WS 4|Heat WS 5' && names(wed) === names(mon));
  check('set: each class has its OWN doc for the upload (separate answer keys and videos)', wed.worksheetIds.slice(3).every((id) => mon.worksheetIds.indexOf(id) < 0 && fdb['pdfAnnotator/' + id].onlineCourseId === 'p5wed'));
  check('set: each copy has its own PDF file and points back to Monday\'s', wed.worksheetIds.slice(3).every((id, i) => { const d = fdb['pdfAnnotator/' + id]; return d.onlineCopiedFrom === mon.worksheetIds[3 + i] && d.storagePath === 'pdf-annotator/' + id + '.pdf' && d.wsDay === 'Wednesday' && (!d.annotations || d.annotations === '[]'); }));
  check('set: P6 Science gets nothing', fdb['onlineCourses/p6tue'].worksheetIds.join() === 'c1');
  check('set: 2 uploads made 4 worksheets in all', Object.keys(fdb).filter((k) => k.startsWith('pdfAnnotator/')).length === before + 4);

  // 3. Untick Wednesday: the next upload is Monday's only, and the choice is remembered.
  await page.click('.set-chip[data-id="p5wed"]');
  await page.waitForSelector('.set-chip[data-id="p5wed"]:not(.is-on)');
  check('set: unticking is remembered on this device', await page.evaluate(() => /p5wed/.test(localStorage.getItem('polymathOnline.setOff.p5mon') || '')));
  await page.setInputFiles('#fileInput', [{ name: 'Monday only.pdf', mimeType: 'application/pdf', buffer: pdf }]);
  await page.waitForFunction(() => (window.__fake.db['onlineCourses/p5mon'].worksheetIds || []).length === 6, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  fdb = await page.evaluate(() => window.__fake.db);
  check('set: an unticked class gets nothing', fdb['onlineCourses/p5wed'].worksheetIds.length === 5);

  // 4. Wednesday's page: Bring them here puts Monday's extra worksheet in.
  await page.click('[data-action="close-course"]');
  await page.click('[data-action="open-course"][data-id="p5wed"]');
  await page.waitForSelector('#setSection .set-lacking');
  check('set: Wednesday is told it lacks Monday\'s extra worksheet', /Monday only/.test(await page.textContent('#setSection .set-lacking')));
  await page.click('[data-action="set-bring"][data-mode="order"]');
  await page.waitForFunction(() => (window.__fake.db['onlineCourses/p5wed'].worksheetIds || []).length === 6, null, { timeout: 10000 });
  fdb = await page.evaluate(() => window.__fake.db);
  check('set: Bring them here adds it at the same place (the end)', (fdb['pdfAnnotator/' + fdb['onlineCourses/p5wed'].worksheetIds[5]] || {}).name === 'Monday only');
  await page.screenshot({ path: path.join(shots, '62-set-wednesday.png'), fullPage: true });
  check('set: no script errors', errors.length === 0 || (console.log(errors), false));
  await context.close();
}

/* ---- ⏳ v1.31.0: a live class video of 30 min to 1 h waits for the admin's ✓ Approve ---- */
{
  const video = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/pdf-annotator%2Flive%2Fa.mp4?alt=media&token=t1';
  const docs = {
    'pdfAnnotator/wsHeld': { name: 'Fractions WS 3', annotations: JSON.stringify([{ id: 'v1', type: 'video', url: video, liveClassVideo: 'lc:job_1', liveClassHold: 'approve', ts: Date.now() - 3600000, durationMs: 45 * 60000 }]), liveClassApproved: { job_0: { at: 1, by: 'x' } } },
    'liveClassApprovals/job_1': { v: 1, job: 'job_1', url: video, durationMs: 45 * 60000, startedAt: Date.now() - 3600000, slotLabel: 'Sat 10:00am · P6 Math', docs: ['wsHeld'], state: 'waiting' },
    'liveClassApprovals/job_2': { v: 1, job: 'job_2', url: video, durationMs: 40 * 60000, startedAt: 1, slotLabel: 'Already done', docs: ['wsHeld'], state: 'approved' }
  };
  const { page, context, errors } = await open({ user: admin, docs });
  await page.waitForSelector('#approvalsCard');
  check('approve: the admin home lists the waiting video, not the approved one', /Sat 10:00am · P6 Math/.test(await page.textContent('#approvalsCard')) && !/Already done/.test(await page.textContent('#approvalsCard')));
  check('approve: it says how long it is and offers a preview', /45 min/.test(await page.textContent('#approvalsCard')) && (await page.locator('#approvalsCard a[href^="https://firebasestorage"]').count()) === 1);
  await page.locator('#approvalsCard').screenshot({ path: path.join(shots, '63-approvals.png') });
  await page.click('[data-action="approve-recording"][data-id="job_1"]');
  await page.waitForFunction(() => window.__fake.db['liveClassApprovals/job_1'].state === 'approved', null, { timeout: 5000 });
  const after = await page.evaluate(() => window.__fake.db);
  // (Firestore merges the map key by key, so earlier approvals stay; the fake merges only the top level.)
  check('approve: the worksheet is marked approved for that video',
    after['pdfAnnotator/wsHeld'].liveClassApproved.job_1 && after['pdfAnnotator/wsHeld'].liveClassApproved.job_1.by === 'chungzhikai@gmail.com');
  check('approve: the annotations are not touched', after['pdfAnnotator/wsHeld'].annotations === docs['pdfAnnotator/wsHeld'].annotations);
  await page.waitForFunction(() => !document.querySelector('#approvalsCard'), null, { timeout: 5000 });
  check('approve: the list is gone once nothing waits', (await page.locator('#approvalsCard').count()) === 0);
  check('approve: no script errors', errors.length === 0);
  await context.close();
}

await browser.close();
console.log(`Passed ${checks} Polymath Online browser checks.`);
