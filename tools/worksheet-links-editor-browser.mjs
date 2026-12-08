// ✨ The worksheet-links editor (app.js, v1.488.0) in a real browser: the
// SHIPPED block cut out of app.js and run on fakes of Firebase, the bank and
// the app's publisher. Lists the packs, opens one, adds a pasted YouTube video,
// a link, an app from the bank, an uploaded file and a camera recording
// (Chromium's fake camera), files one under a question, reorders, removes, and
// saves with ONE updateDoc. Also: the yellow band while the protection is off,
// and a non-admin is turned away.
// Run: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tools/worksheet-links-editor-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const require = createRequire(import.meta.url);
const apps = require('../question-apps.js');
const root = fileURLToPath(new URL('../', import.meta.url));
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const start = app.indexOf('// ✨ WORKSHEET LINKS');
const blockStart = app.lastIndexOf('// =====', start);
const blockEnd = app.indexOf('// Build the worksheet print HTML', start);
assert.ok(blockStart > 0 && blockEnd > start, 'find the worksheet-links block');
const block = app.slice(blockStart, blockEnd);

const TOKEN = 'c33f87fa-93cb-4447-9b21-ed35f103ec3a';
const ID = c => c.repeat(64);
const items = [{ n: '3', id: ID('a'), token: TOKEN, title: 'Grasshopper lab', height: 500 }, { n: '7', id: ID('b'), token: TOKEN, title: 'Shadows', height: 560 }];
const code = apps.packCode(items);

const fakes = `
  window.__log = { toasts: [], updates: [], uploads: [], published: [] };
  const escapeHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const showToast = (m, k) => window.__log.toasts.push([k, m]);
  const auth = { currentUser: window.__user };
  const _isAdmin = () => true;
  const currentUser = { uid: 'admin-uid' };
  const db = {}, storage = {};
  const PACK = ${JSON.stringify({ v: 1, code, title: 'Heat worksheet', items, extras: [] })};
  const doc = (d, c, id) => ({ c, id });
  const collection = (d, c) => ({ c });
  const orderBy = (f, d) => ({ f, d }), limit = n => ({ n }), query = (...a) => ({ a });
  const getDoc = async ref => ({ exists: () => ref.id === PACK.code, data: () => JSON.parse(JSON.stringify(PACK)) });
  const getDocs = async () => ({ docs: [{ id: PACK.code, data: () => JSON.parse(JSON.stringify(PACK)) }, { id: 'zzzzzzzzzz', data: () => ({ title: 'Broken', items: [] }) }] });
  const serverTimestamp = () => 'TS';
  const updateDoc = async (ref, data) => { window.__log.updates.push({ ref, data: JSON.parse(JSON.stringify(data)) }); };
  const storageRef = (s, p) => ({ path: p });
  const uploadBytesResumable = (ref, file, meta) => {
    window.__log.uploads.push({ path: ref.path, size: file.size, type: meta.contentType, name: file.name });
    return { on(evt, progress, fail, done) {
      let sent = 0;
      const step = () => { sent = Math.min(file.size, sent + Math.ceil(file.size / 3)); progress({ bytesTransferred: sent, totalBytes: file.size }); if (sent < file.size) setTimeout(step, 40); else done(); };
      setTimeout(step, 20);
    } };
  };
  const getDownloadURL = async ref => 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/' + encodeURIComponent(ref.path) + '?alt=media&token=t';
  const questionBank = [{ id: 'q9', qno: 412, title: 'Pendulum', topic: 'Energy', blocks: [{ id: 'w1', type: 'widget', title: 'Pendulum lab', html: '<p>swing</p>', height: 520 }] },
                        { id: 'q10', title: 'No app', topic: 'Heat', blocks: [{ id: 't', type: 'text', content: 'x' }] }];
  async function _widgetPublishBlock(b) {
    window.__log.published.push(b.title);
    b.appUrl = window.QuestionApps.viewerUrl('${ID('c')}', '${TOKEN}');
    b.appSourceHash = window.QuestionApps.sourceHash(b);
  }
`;

const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><head><meta charset="utf-8"></head><body><h1>CER</h1></body></html>'); return; }
  const target = path.join(root, p);
  if (!target.startsWith(root) || !fs.existsSync(target)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(target));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const errors = [];
async function open({ email = 'chungzhikai@gmail.com', verified = true, lock = 403, width = 1280, height = 900 } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await page.route('https://firestore.googleapis.com/**', r => r.fulfill({ status: lock, body: '{}', contentType: 'application/json' }));
  await page.goto(origin + '/');
  await page.addScriptTag({ url: '/vendor/qrcode-generator.js' });
  await page.addScriptTag({ url: '/question-apps.js' });
  await page.evaluate(u => { window.__user = u; }, { email, emailVerified: verified });
  await page.addScriptTag({ content: fakes + block });
  return page;
}

try {
  // ── a stranger is turned away ──
  {
    const page = await open({ email: 'student@example.com' });
    await page.evaluate(() => wlOpen());
    assert.equal(await page.locator('#wlOverlay').count(), 0);
    assert.match(JSON.stringify(await page.evaluate(() => window.__log.toasts)), /Only the centre/);
    await page.close();
    const unverified = await open({ verified: false });
    await unverified.evaluate(() => wlOpen());
    assert.equal(await unverified.locator('#wlOverlay').count(), 0);
    await unverified.close();
  }

  const page = await open();
  await page.evaluate(() => wlOpen());
  await page.locator('#wlOverlay .wl-row').first().waitFor();
  assert.equal(await page.locator('#wlListBody .wl-row').count(), 2);
  assert.match(await page.locator('#wlListBody').textContent(), /Heat worksheet/);
  assert.match(await page.locator('#wlListBody').textContent(), /does not match its code/);
  await page.fill('#wlOverlay input[aria-label="Search worksheet links"]', 'heat');
  assert.equal(await page.locator('#wlListBody .wl-row').count(), 1);
  await page.click('#wlListBody button:has-text("Add to it")');
  await page.locator('.wl-sec:has-text("Printed on the worksheet (2)")').waitFor();
  await page.locator('.wl-band.ok').waitFor();

  // 🎬 a pasted YouTube link, filed under Q3
  await page.selectOption('.wl-add select', '3');
  await page.fill('#wlAddTitle', 'Q3 worked solution');
  await page.fill('#wlVideoUrl', 'https://youtu.be/dQw4w9WgXcQ');
  await page.click('button:has-text("Add video")');
  await page.locator('[data-wl-extra]').first().waitFor();
  // a bad link is refused
  await page.fill('#wlVideoUrl', 'javascript:alert(1)');
  await page.click('button:has-text("Add video")');
  assert.equal(await page.locator('[data-wl-extra]').count(), 1);

  // 🔗 a link
  await page.click('.wl-tabs button:has-text("Link")');
  await page.fill('#wlLinkTitle', 'Revision notes');
  await page.fill('#wlLinkUrl', 'https://polymathlc.com.sg/notes');
  await page.click('button:has-text("Add link")');
  assert.equal(await page.locator('[data-wl-extra]').count(), 2);

  // 🧩 an app from the bank (only questions with apps are listed)
  await page.click('.wl-tabs button:has-text("App")');
  assert.equal(await page.locator('#wlBankList .wl-row').count(), 1);
  await page.fill('#wlOverlay input[aria-label="Search questions with apps"]', '#412');
  assert.equal(await page.locator('#wlBankList .wl-row').count(), 1);
  await page.click('#wlBankList button:has-text("Add")');
  await page.waitForFunction(() => document.querySelectorAll('[data-wl-extra]').length === 3);
  assert.deepEqual(await page.evaluate(() => window.__log.published), ['Pendulum lab']);

  // 🎬 an uploaded file goes to the pack's own folder
  await page.click('.wl-tabs button:has-text("Video")');
  await page.setInputFiles('#wlVideoFile', { name: 'Lesson 3.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(30000, 1) });
  await page.waitForFunction(() => document.querySelectorAll('[data-wl-extra]').length === 4);
  const up = (await page.evaluate(() => window.__log.uploads))[0];
  assert.ok(up.path.startsWith('question-app-packs/' + 'CODE'.replace('CODE', ''))); // folder
  assert.match(up.path, new RegExp('^question-app-packs/' + (await page.evaluate(() => _wl.code)) + '/[0-9a-z]+-lesson-3\\.mp4$'));
  assert.ok(await page.locator('[data-wl-extra] video').count() >= 1, 'an uploaded video plays in the preview');

  // ⏺ a camera recording (Chromium's fake camera)
  await page.click('button:has-text("Camera")');
  await page.locator('#wlRecPreview').waitFor();
  await page.waitForTimeout(1500);
  await page.click('button:has-text("Stop and add")');
  await page.waitForFunction(() => document.querySelectorAll('[data-wl-extra]').length === 5, null, { timeout: 15000 });
  const rec = (await page.evaluate(() => window.__log.uploads))[1];
  assert.ok(rec.size > 0 && /^video\//.test(rec.type), 'a real recording was uploaded: ' + JSON.stringify(rec));
  assert.equal(await page.evaluate(() => _wl.recorder), null);

  // reorder, rename, remove
  await page.click('[data-wl-extra]:nth-of-type(1) button[aria-label="Move down"]').catch(async () => {
    await page.locator('[data-wl-extra]').first().locator('button[aria-label="Move down"]').click();
  });
  const titles = await page.evaluate(() => _wl.extras.map(x => x.title));
  assert.equal(titles[1], 'Q3 worked solution', 'moved down one');
  await page.locator('[data-wl-extra]').nth(2).locator('button[aria-label="Remove"]').click();
  assert.equal(await page.locator('[data-wl-extra]').count(), 4);
  await page.locator('[data-wl-extra]').first().locator('input').first().fill('Revision notes for Heat');
  assert.match(await page.locator('#wlDirty').textContent(), /Unsaved/);

  // 💾 one save
  await page.click('.wl-foot button:has-text("Save")');
  await page.waitForFunction(() => window.__log.updates.length === 1);
  const saved = (await page.evaluate(() => window.__log.updates))[0];
  assert.equal(saved.ref.c, 'questionAppPacks');
  assert.equal(saved.data.extras.length, 4);
  assert.equal(saved.data.extrasBy, 'admin-uid');
  assert.equal(saved.data.extrasUpdatedAt, 'TS');
  assert.deepEqual(Object.keys(saved.data).sort(), ['extras', 'extrasBy', 'extrasUpdatedAt', 'title']);
  assert.equal(saved.data.extras[0].title, 'Revision notes for Heat');
  const q3 = saved.data.extras.find(x => x.title === 'Q3 worked solution');
  assert.equal(q3.n, '3');
  assert.equal(saved.data.extras.find(x => x.title === 'Revision notes for Heat').n, '', 'the question choice does not stick to the next addition');
  assert.ok(saved.data.extras.every(x => apps.cleanExtra(x)), 'every saved item is clean');
  assert.ok(!saved.data.items, 'the printed apps are never rewritten');
  assert.equal(await page.evaluate(() => _wl.dirty), false);
  await page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'worksheet-links-editor.png'), fullPage: false });
  await page.close();

  // ── the protection is off: a yellow band says students will not see additions ──
  const off = await open({ lock: 404, width: 390, height: 844 });
  await off.evaluate(c => wlOpen(c), code);
  await off.locator('.wl-band.warn').waitFor();
  assert.match(await off.locator('.wl-band.warn').textContent(), /Students will not see additions yet/);
  assert.ok(await off.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits a phone');
  await off.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'worksheet-links-editor-phone.png') });
  await off.close();

  assert.deepEqual(errors, []);
  console.log('worksheet-links-editor-browser: all checks passed');
} finally {
  await browser.close();
  server.close();
}
