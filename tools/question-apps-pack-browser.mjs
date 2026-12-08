// 🧩 apps/index.html in a real browser (v1.487.0): a pack read signed out from
// a faked Firestore REST answer, its apps fetched from a faked Storage and
// checked byte for byte, the size controls (A−/A+, drag, full screen), every
// way the page refuses a link, and the single-app viewer's own size controls.
// Run: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tools/question-apps-pack-browser.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const require = createRequire(import.meta.url);
const apps = require('../question-apps.js');
const root = fileURLToPath(new URL('../', import.meta.url));
const TOKEN = 'c33f87fa-93cb-4447-9b21-ed35f103ec3a';

const server = http.createServer((request, response) => {
  let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const target = path.join(root, pathname);
  if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', pathname.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
  response.end(fs.readFileSync(target));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

const appHtml = label => `<style>body{margin:0;font-family:system-ui}#w{font-size:20px}</style><div id="w">${label}</div><button id="b" onclick="this.textContent='Clicked'">Press</button><script>document.getElementById('w').dataset.width=String(innerWidth);addEventListener('resize',()=>document.getElementById('w').dataset.width=String(innerWidth))</script>`;
const payloads = {};
const addApp = (title, html, height) => {
  const body = JSON.stringify({ version: 1, title, html, height });
  const id = createHash('sha256').update(body).digest('hex');
  payloads[id] = body;
  return id;
};
const idA = addApp('Grasshopper <lab>', appHtml('App A'), 400);
const idB = addApp('Shadows', appHtml('App B'), 500);
const items = [
  { n: '3', id: idA, token: TOKEN, title: 'Grasshopper <lab>', height: 400 },
  { n: '7', id: idB, token: TOKEN, title: 'Shadows', height: 500 },
];
const code = apps.packCode(items);
const s = v => ({ stringValue: String(v) });
const restDoc = list => JSON.stringify({ name: 'x', fields: {
  title: s('Heat <worksheet>'),
  items: { arrayValue: { values: list.map(i => ({ mapValue: { fields: { n: s(i.n), id: s(i.id), token: s(i.token), title: s(i.title), height: { integerValue: String(i.height) } } } })) } },
} });
let docs = { [code]: restDoc(items) };
let lockStatus = 404;   // the open catch-all; 403 once tools/app-packs-rules.mjs is live
let firestoreReads = [];

const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const failures = [];
async function newPage(viewport) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => failures.push(String(e)));
  // Registered FIRST: Playwright tries the newest route first, so the fakes
  // below answer their own hosts and everything else outside is refused.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.abort());
  await page.route('https://firestore.googleapis.com/**', async route => {
    const url = route.request().url();
    firestoreReads.push(url);
    const id = url.split('/').pop();
    if (id === '_lock_probe') { await route.fulfill({ status: lockStatus, contentType: 'application/json', body: '{"error":{}}' }); return; }
    if (docs[id]) await route.fulfill({ status: 200, contentType: 'application/json', body: docs[id] });
    else await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":404}}' });
  });
  await page.route('https://firebasestorage.googleapis.com/**', async route => {
    const name = decodeURIComponent(route.request().url().split('/o/')[1].split('?')[0]);
    const id = name.replace('cer-images/question-app-', '').replace('.json', '');
    if (payloads[id]) await route.fulfill({ status: 200, contentType: 'application/json', body: payloads[id] });
    else await route.fulfill({ status: 404, body: '' });
  });
  await page.route('https://dl.dropboxusercontent.com/**', route => route.fulfill({ status: 404, body: '' }));
  return page;
}

try {
  // ── a phone: both apps, in order, the size controls ──
  const page = await newPage({ width: 390, height: 844 });
  await page.goto(origin + '/apps/#' + code);
  await page.locator('#app-1 [data-qa-shell] iframe').waitFor();
  await page.locator('#app-2 [data-qa-shell] iframe').waitFor();
  assert.equal(await page.locator('#pack-title').textContent(), 'Heat <worksheet>');
  assert.equal(await page.locator('#app-1 .qno').textContent(), 'Question 3');
  assert.equal(await page.locator('#app-1 .app-name').textContent(), 'Grasshopper <lab>');
  assert.equal(await page.locator('#pack-chips .chip').count(), 2);
  assert.match(await page.locator('#pack-status').textContent(), /2 interactive apps/);
  assert.equal(await page.locator('iframe').first().getAttribute('sandbox'), 'allow-scripts');
  assert.ok(firestoreReads.every(u => u.endsWith('/questionAppPacks/' + code) || u.endsWith('/questionAppPacks/_lock_probe')));
  const frameA = page.frameLocator('#app-1 iframe');
  await frameA.locator('#b').click();
  assert.equal(await frameA.locator('#b').textContent(), 'Clicked');
  const shell = page.locator('#app-1 [data-qa-shell]');
  const stageBox = async () => (await page.locator('#app-1 [data-qa-stage]').boundingBox());
  const widthBefore = Number(await frameA.locator('#w').getAttribute('data-width'));
  const before = await stageBox();
  assert.equal(Math.round(before.height), 400);
  await page.locator('#app-1 [data-qa-act="in"]').click();
  await page.locator('#app-1 [data-qa-act="in"]').click();
  assert.equal(await shell.getAttribute('data-qa-zoom'), '1.3');
  assert.equal(await page.locator('#app-1 [data-qa-zoom-label]').textContent(), '130%');
  const after = await stageBox();
  assert.equal(Math.round(after.height), 520, 'the window grows with the app');
  await page.waitForFunction(() => true);
  await frameA.locator('#w[data-width]').waitFor();
  await page.waitForTimeout(150);
  const widthAfter = Number(await frameA.locator('#w').getAttribute('data-width'));
  assert.ok(widthAfter < widthBefore * 0.85, 'zoomed in, the app lays out in fewer CSS pixels: ' + widthBefore + ' → ' + widthAfter);
  assert.equal(await frameA.locator('#b').textContent(), 'Clicked', 'zooming kept the app\'s state');
  const renderedFrame = await page.locator('#app-1 iframe').boundingBox();
  assert.ok(Math.abs(renderedFrame.width - after.width) < 4, 'the scaled app still fills the window width');
  // remembered on the device for the next app opened
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-question-app-zoom')), '1.3');
  // drag the bar: taller
  await page.locator('#app-1 [data-qa-grip]').scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, 200));
  const grip = await page.locator('#app-1 [data-qa-grip]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 150, { steps: 6 });
  await page.mouse.up();
  { const h = (await stageBox()).height; assert.ok(Math.abs(h - 670) <= 2, 'dragged 150px taller: ' + h); }
  // keyboard on the bar
  await page.locator('#app-1 [data-qa-grip]').focus();
  await page.keyboard.press('ArrowUp');
  assert.ok(Math.abs((await stageBox()).height - 630) <= 2);
  // full screen, then close
  await page.locator('#app-1 [data-qa-act="full"]').click();
  await page.waitForTimeout(400);   // the browser's own full screen settles
  assert.equal(await shell.getAttribute('data-qa-full'), '1');
  const fullBox = await shell.boundingBox();
  assert.ok(fullBox.width >= 389 && fullBox.height >= 840, 'covers the whole phone screen: ' + JSON.stringify(fullBox));
  assert.ok((await stageBox()).height > 700);
  await page.locator('#app-1 [data-qa-act="full"]').click();
  await page.waitForTimeout(400);
  assert.equal(await shell.getAttribute('data-qa-full'), null);
  assert.ok(Math.abs((await stageBox()).height - 630) <= 2, 'back to its own size');
  // "All apps" A− sets every app at once
  await page.locator('#all-smaller').click();
  assert.equal(await page.locator('#app-1 [data-qa-shell]').getAttribute('data-qa-zoom'), '1.15');
  assert.equal(await page.locator('#app-2 [data-qa-shell]').getAttribute('data-qa-zoom'), '1.15');
  assert.equal(await page.locator('#all-size').textContent(), '115%');
  // nothing sideways on a phone
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  await page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'apps-page-phone.png'), fullPage: true });

  // ── a link that was changed: refused ──
  docs = { [code]: restDoc([items[0], { ...items[1], n: '8' }]) };
  await page.goto(origin + '/apps/#' + code);
  await page.reload();
  await page.locator('#code-form:not([hidden])').waitFor();
  assert.match(await page.locator('#pack-status').textContent(), /does not match/);
  assert.equal(await page.locator('iframe').count(), 0);

  // ── an app whose bytes changed: that card says so, the other still loads ──
  const tampered = { ...items[1], id: 'f'.repeat(64) };
  payloads['f'.repeat(64)] = payloads[idB];
  const code2 = apps.packCode([items[0], tampered]);
  docs = { [code2]: restDoc([items[0], tampered]) };
  await page.goto(origin + '/apps/#' + code2);
  await page.reload();
  await page.locator('#app-1 iframe').waitFor();
  await page.locator('#app-2 .status.error').waitFor();
  assert.match(await page.locator('#app-2 .status').textContent(), /changed since/);

  // ── no code / unknown code / typed code ──
  await page.goto(origin + '/apps/');
  await page.locator('#code-form:not([hidden])').waitFor();
  await page.fill('#code-input', 'nope');
  await page.click('#code-form button');
  assert.match(await page.locator('#pack-status').textContent(), /not quite right/);
  docs = { [code]: restDoc(items) };
  await page.fill('#code-input', 'polymathlc.com.sg/apps#' + code.toUpperCase());
  await page.click('#code-form button');
  await page.locator('#app-2 iframe').waitFor();
  await page.goto(origin + '/apps/#0000000000');
  await page.reload();
  await page.locator('#code-form:not([hidden])').waitFor();
  assert.match(await page.locator('#pack-status').textContent(), /could not find/);
  await page.close();

  // ── ✨ additions since printing: only once the protection answers ──
  const ownVideo = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/question-app-packs%2F' + code + '%2Frec.mp4?alt=media&token=t';
  const extrasDoc = JSON.stringify({ name: 'x', fields: { ...JSON.parse(restDoc(items)).fields,
    extras: { arrayValue: { values: [
      { mapValue: { fields: { kind: s('video'), url: s('https://youtu.be/dQw4w9WgXcQ'), n: s('3'), title: s('Q3 worked <solution>'), note: s('Watch after trying it') } } },
      { mapValue: { fields: { kind: s('link'), url: s('https://polymathlc.com.sg/notes'), title: s('Revision notes') } } },
      { mapValue: { fields: { kind: s('video'), url: s(ownVideo), n: s('7'), title: s('Recorded lesson') } } },
      { mapValue: { fields: { kind: s('link'), url: s('javascript:alert(1)'), title: s('Bad') } } },
    ] } } } });
  docs = { [code]: extrasDoc };
  lockStatus = 404;
  { const page = await newPage({ width: 390, height: 844 });
  await page.goto(origin + '/apps/#' + code);
  await page.reload();
  await page.locator('#app-2 iframe').waitFor();
  assert.equal(await page.locator('.app-card').count(), 2, 'not protected yet: additions are left out');
  assert.equal(await page.locator('[data-source="added"]').count(), 0);
  lockStatus = 403;
  await page.reload();
  await page.locator('.app-card[data-source="added"]').first().waitFor();
  const cards = await page.locator('.app-card').evaluateAll(list => list.map(c => c.getAttribute('data-source') + ':' + c.getAttribute('data-kind') + ':' + c.querySelector('.app-name').textContent));
  assert.deepEqual(cards, ['printed:app:Grasshopper <lab>', 'added:video:Q3 worked <solution>', 'printed:app:Shadows', 'added:video:Recorded lesson', 'added:link:Revision notes']);
  assert.match(await page.locator('#pack-status').textContent(), /2 interactive apps from this worksheet, and 3 more added since it was printed/);
  assert.equal(await page.locator('#app-2 .note').textContent(), 'Watch after trying it');
  const yt = page.locator('#app-2 iframe');
  assert.match(await yt.getAttribute('src'), /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.equal(await yt.getAttribute('referrerpolicy'), 'strict-origin-when-cross-origin');
  assert.equal(await page.locator('#app-4 video').getAttribute('src'), ownVideo);
  assert.equal(await page.locator('#app-5 a.pack-link').getAttribute('href'), 'https://polymathlc.com.sg/notes');
  assert.equal(await page.locator('#pack-chips .chip').count(), 5);
  assert.equal(await page.locator('#teacher-edit-link').getAttribute('href'), 'https://polymathlc.github.io/cer/#apps-edit=' + code);
  assert.equal(await page.locator('#app-1 [data-qa-shell] iframe').count(), 1, 'printed apps still load');
  await page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'apps-page-extras.png'), fullPage: true });
  await page.close(); }
  docs = { [code]: restDoc(items) };
  lockStatus = 404;

  // ── 📚 polymathlc.com.sg/apps with no code: every app, every topic ──
  {
    const fsValue = v => Array.isArray(v) ? { arrayValue: { values: v.map(fsValue) } }
      : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsValue(x)])) } }
      : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) };
    const merged = apps.mergeBankIntoLibrary({ title: 'Every <app>' }, [
      { topic: 'Heat', level: 'P5', order: 4, qid: 'q1', block: 'w1', title: 'Grasshopper <lab>', q: 'Heat cups', id: idA, token: TOKEN, height: 400 },
      { topic: 'Light', level: 'P4', order: 2, qid: 'q2', block: 'w2', title: 'Shadows', q: 'Shadow length', id: idB, token: TOKEN, height: 500 },
      { topic: 'Light', level: 'P4', order: 2, qid: 'q3', block: 'w3', title: 'Hidden one', q: 'x', id: idB, token: TOKEN, height: 500 },
    ]).library;
    merged.topics[0].items[1].hidden = true;
    merged.topics[1].items.push({ kind: 'video', key: 'evideo0001', src: 'added', title: 'Heat lesson', note: 'Watch first', url: 'https://youtu.be/dQw4w9WgXcQ' });
    merged.topics[1].items.push({ kind: 'link', key: 'elink00001', src: 'added', title: 'Heat notes', url: 'https://polymathlc.com.sg/notes' });
    docs = { [apps.LIBRARY_ID]: JSON.stringify({ name: 'x', fields: fsValue(merged).mapValue.fields }) };
    lockStatus = 404;
    const page = await newPage({ width: 390, height: 844 });
    await page.goto(origin + '/apps/');
    await page.locator('#code-form:not([hidden])').waitFor();
    assert.equal(await page.locator('.topic').count(), 0, 'not protected: the library is left out, the code box shows');
    lockStatus = 403;
    await page.reload();
    await page.locator('.topic').first().waitFor();
    assert.equal(await page.locator('#pack-title').textContent(), 'Every <app>');
    const topics = await page.locator('.topic').evaluateAll(list => list.map(t => t.querySelector('h2').textContent));
    assert.deepEqual(topics, ['P4Light1 item', 'P5Heat3 items'], 'syllabus order; the hidden app is left out');
    assert.match(await page.locator('#pack-status').textContent(), /2 interactive apps, 1 video, 1 link across 2 topics/);
    assert.equal(await page.locator('.lib-card[data-kind="app"] iframe').count(), 0, 'apps wait to be opened');
    assert.equal(await page.locator('#code-form:not([hidden])').count(), 1, 'a worksheet code can still be typed');
    assert.equal(await page.locator('#teacher-edit-link').getAttribute('href'), 'https://polymathlc.github.io/cer/#apps-library');
    const light = page.locator('.lib-card[data-kind="app"]').first();
    assert.match(await light.locator('.q').textContent(), /Shadow length/);
    await light.locator('.open-app').click();
    await light.locator('[data-qa-shell] iframe').waitFor();
    assert.equal(await page.frameLocator('.lib-card[data-kind="app"] iframe').first().locator('#w').textContent(), 'App B');
    assert.match(await page.locator('.lib-card[data-kind="video"] iframe').getAttribute('src'), /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    await page.fill('#lib-search', 'notes');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.locator('.lib-card:not([hidden])').evaluateAll(l => l.map(c => c.getAttribute('data-kind'))), ['link']);
    assert.equal(await page.locator('.topic:not([hidden])').count(), 1);
    await page.fill('#lib-search', 'zzzz');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#lib-empty:not([hidden])').count(), 1);
    await page.fill('#lib-search', '');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.lib-card:not([hidden])').count(), 4);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll on a phone');
    await page.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'apps-library-phone.png'), fullPage: true });
    // A typed worksheet code still opens that worksheet, and #all comes back.
    docs[code] = restDoc(items);
    await page.fill('#code-input', code);
    await page.click('#code-form button');
    await page.locator('#app-2 iframe').waitFor();
    assert.equal(await page.locator('#lib-search').isHidden(), true);
    await page.evaluate(() => { location.hash = 'all'; });
    await page.locator('.topic').first().waitFor();
    assert.ok(firestoreReads.some(u => u.endsWith('/questionAppPacks/all-apps')));
    await page.close();
    docs = { [code]: restDoc(items) };
    lockStatus = 404;
  }

  // ── a tablet ──
  const tablet = await newPage({ width: 820, height: 1180 });
  await tablet.goto(origin + '/apps/#' + code);
  await tablet.locator('#app-2 iframe').waitFor();
  assert.ok(await tablet.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await tablet.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'apps-page-tablet.png') });
  await tablet.close();

  // ── the single-app viewer has the same controls ──
  const viewer = await newPage({ width: 390, height: 844 });
  await viewer.evaluate(() => 0);
  await viewer.goto(origin + '/question-app.html#id=' + idA + '&token=' + TOKEN);
  await viewer.locator('#app-content [data-qa-shell] iframe').waitFor();
  const z0 = await viewer.locator('[data-qa-shell]').getAttribute('data-qa-zoom');
  await viewer.locator('[data-qa-act="in"]').click();
  assert.notEqual(await viewer.locator('[data-qa-shell]').getAttribute('data-qa-zoom'), z0);
  await viewer.close();

  assert.deepEqual(failures, [], 'no page errors');
  console.log('question-apps-pack-browser: all checks passed');
} finally {
  await browser.close();
  server.close();
}
