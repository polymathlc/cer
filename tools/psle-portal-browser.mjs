// 🎓 polymathlc.com.sg/psle (the buyers' portal, psle/index.html) in a REAL browser,
// v1.4.0: "should look exactly like https://polymathlc.github.io/cer/#psle but just
// without the usual register and log in" + the Booklets / Questions / Order export.
//   • a signed-in buyer (the access-code session; Zhi Kai chose to keep the code)
//     lands on CER's #psle page: 📅 By year (square buttons, newest first) and
//     🧪 By topic grouped by level (Primary 3 → Primary 6, CER's colours), no CER
//     sign-in, no registration;
//   • a button opens CER's sheet: year chips for a topic, ▶ Practice, 📖 Practice in
//     Study Buddy, 📄 Export PDF;
//   • 📄 Export PDF shows psle-export.js's rows (Order only for more than one year)
//     and lays the pages out as chosen: question cover, a year cover before each
//     year, the answer booklet's own cover ("Parent's copy") before the key, page
//     numbers from 1 again after it; an answer booklet alone makes no Study Buddy copy;
//   • 📖 Practice in Study Buddy makes the pages, uploads them and opens Study Buddy;
//   • ▶ Practice opens the question list.
// The pslePortal function is answered by a fake here (route interception), seeded
// with the real papers (shop-function/functions/psle-seed.json); html2canvas and
// pdf-lib are small fakes, so nothing leaves the machine.
// Run: node tools/psle-portal-browser.mjs   (PLAYWRIGHT_MODULE / PW as for the other checks)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.PSLE_PORTAL_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const modulePath = process.env.WORKSHEET_PLAYWRIGHT_MODULE || process.env.PLAYWRIGHT_MODULE || process.env.PW;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const SEED = JSON.parse(fs.readFileSync(path.join(root, 'shop-function/functions/psle-seed.json'), 'utf8'));
const YEARS = ['2025', '2024', '2023'];
const QUESTIONS = SEED.filter((q) => YEARS.includes(q.year)).map((q) => ({
  id: q.id, year: q.year, n: q.n, bk: q.bk, marks: q.marks, topic: q.topic, type: q.type, title: q.title,
  kind: q.bk === 'A' ? 'mcq' : 'open', linked: false, videos: 0, vids: [], apps: [],
}));

const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.html': 'text/html', '.webmanifest': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.join(root, decodeURIComponent(url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.WORKSHEET_BROWSER_EXECUTABLE || process.env.CHROME_PATH;
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); }
  catch (e) { failures++; console.log(`not ok - ${name}`); console.log('  ' + String(e && e.stack || e).split('\n').join('\n  ')); }
}

const calls = [];
let lastTitle = '';
function portal(body) {
  calls.push(body.action);
  if (body.action === 'home') return { ok: true, buyer: { email: 'buyer@example.com', name: 'Mrs Tan' }, questions: QUESTIONS, years: YEARS, concepts: [], videos: [], links: [], left: { mark: 5, buddy: 20 }, ai: true, intro: '' };
  if (body.action === 'sheetList') return { ok: true, sheets: [] };
  if (body.action === 'printSet') {
    return { ok: true, items: body.ids.map((id) => { const q = QUESTIONS.find((x) => x.id === id); return Object.assign({}, q, { blocks: [{ t: 'text', text: 'Question ' + q.n + ' of ' + q.year + '. '.repeat(3) }, q.kind === 'mcq' ? { t: 'mcq', options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }] } : { t: 'lines', n: 4 }], key: [{ label: 'Answer', text: 'Answer ' + q.id, part: '' }] }); }) };
  }
  if (body.action === 'sheetNew') { lastTitle = body.title; return { ok: true, sheet: { id: 'S'.repeat(22), title: body.title } }; }
  if (body.action === 'sheetUpload') return { ok: true, sheet: { id: 'S'.repeat(22), title: lastTitle, pages: body.pages, keyPages: body.keyPages, createdAt: Date.now() } };
  return { ok: false, error: 'unknown' };
}

try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.includes('cloudfunctions.net/pslePortal')) {
      const body = JSON.parse(route.request().postData() || '{}');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(portal(body)) });
    }
    return u.startsWith(origin) ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('polymath-psle:session', JSON.stringify({ code: 'ABCDEFGH', key: 'k'.repeat(32), email: 'buyer@example.com' }));
    window.__opened = [];
    window.open = (u) => { window.__opened.push(u); return {}; };
    // Small stand-ins for the two CDN libraries the Study Buddy PDF uses.
    window.html2canvas = async () => { const c = document.createElement('canvas'); c.width = 10; c.height = 14; return c; };
    window.PDFLib = { PDFDocument: { create: async () => ({ pages: 0, setTitle() {}, setAuthor() {}, setCreator() {}, embedJpg: async () => ({}),
      addPage() { this.pages++; return { drawImage() {} }; }, save: async () => new Uint8Array(1200) }) } };
  });
  await page.goto(origin + '/psle/');
  await page.waitForSelector('.psle-look');

  await check('the home page is CER\'s #psle: years newest first, topics grouped by level, no sign-up', async () => {
    const years = await page.locator('.psle-pick-year .psle-pick-title').allInnerTexts();
    assert.deepEqual(years, ['2025', '2024', '2023']);
    const heads = await page.locator('.psle-group-head').allInnerTexts();
    assert.deepEqual(heads.map((h) => h.trim().toUpperCase()).filter((h) => /PRIMARY/.test(h)), ['PRIMARY 3', 'PRIMARY 4', 'PRIMARY 5', 'PRIMARY 6']);
    assert.match(await page.locator('.psle-page-head h2').innerText(), /Science PSLE/);
    assert.equal(await page.locator('.browse').count(), 0, 'no browse tabs: the page is CER\'s');
    assert.equal(await page.locator('#view-signin').isVisible(), false);
    const accent = await page.locator('.psle-group[data-level="P3"] .psle-pick-topic').first().evaluate((b) => getComputedStyle(b).getPropertyValue('--psle-accent').trim());
    assert.equal(accent, '#2f7f7a', 'P3 wears CER\'s teal');
    if (shots) await page.screenshot({ path: path.join(shots, 'home.png'), fullPage: true });
  });

  await check('a year opens the sheet with the three actions', async () => {
    await page.click('.psle-pick-year >> nth=0');
    await page.waitForSelector('#psle-sheet .psle-action');
    assert.equal(await page.locator('#psle-sheet h2').innerText(), 'PSLE 2025');
    assert.deepEqual(await page.locator('#psle-sheet .psle-action-title').allInnerTexts(), ['Practice', 'Practice in Study Buddy', 'Export PDF']);
    assert.equal(await page.locator('#psle-sheet .psle-chips').count(), 0, 'no year chips for a year');
    if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, 'sheet-year.png') }); }
  });

  await check('📄 Export PDF on one year: Booklets and Questions, no Order', async () => {
    await page.click('#psle-sheet [data-action="pdf"]');
    await page.waitForSelector('[data-pe-group="booklets"]');
    assert.equal(await page.locator('[data-pe-group="order"]').count(), 0);
    assert.equal(await page.locator('[data-pe-group="kinds"]').count(), 1);
    await page.click('#export-cancel');
  });

  await check('a topic over several years: year chips, then Export with Order; year by year lays out the covers', async () => {
    await page.click('.psle-group[data-level="P6"] .psle-pick-topic >> nth=0');
    await page.waitForSelector('#psle-sheet .psle-chips');
    assert.ok((await page.locator('#psle-sheet .psle-chip').count()) >= 3, 'All years + each year');
    await page.click('#psle-sheet [data-action="pdf"]');
    await page.waitForSelector('[data-pe-group="order"]');
    if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, 'export-options.png') }); }
    await page.check('[data-pe="order"][value="year"]');
    await page.check('[data-pe="kinds"][value="all"]');
    await page.check('[data-pe="question"]');
    await page.check('[data-pe="answer"]');
    await page.click('#export-go');
    await page.waitForSelector('#ready-print', { timeout: 20000 });
    const seq = await page.evaluate(() => [...document.querySelectorAll('.a4-stage .cer-sheet')].map((s) => {
      if (s.classList.contains('cer-cover')) return 'cover:' + ((s.querySelector('.wc-title, h1') || {}).textContent || '').trim() + '|' + ((s.querySelector('.wc-subtitle, p') || {}).textContent || '').trim();
      const num = (s.querySelector('.print-page-number') || {}).textContent || '';
      return (s.querySelector('.print-answer-key-page') ? 'key' : 'q') + num.replace(/\s/g, '');
    }));
    assert.match(seq[0], /^cover:.*\|Question booklet$/, seq[0]);
    const yearCovers = seq.filter((x) => /^cover:PSLE 20\d\d\|Question booklet · /.test(x));
    assert.ok(yearCovers.length >= 2, 'a cover per year: ' + seq.join(' / '));
    assert.equal(yearCovers[0].slice(6, 15), 'PSLE 2025', 'years in the order the portal lists them (newest first)');
    const ak = seq.findIndex((x) => /Answer booklet · Parent's copy/.test(x));
    assert.ok(ak > 0, 'the answer booklet has its own cover');
    assert.ok(seq.slice(1, ak).every((x) => !x.startsWith('key')), 'no key before the answer cover');
    assert.equal(seq[ak + 1], 'key–1–', 'the answer booklet is numbered from 1');
    assert.ok(seq.slice(ak + 1).every((x) => x.startsWith('key')));
    assert.ok(calls.includes('sheetNew'), 'the question booklet goes to Study Buddy');
    await page.waitForFunction(() => !document.querySelector('#ready-sb') || !document.querySelector('#ready-sb').disabled, null, { timeout: 20000 });
    await page.click('#ready-close');
  });

  await check('an answer booklet alone: its cover first, the key, and no Study Buddy copy', async () => {
    calls.length = 0;
    await page.click('.psle-pick-year >> nth=1');
    await page.click('#psle-sheet [data-action="pdf"]');
    await page.waitForSelector('[data-pe-group="booklets"]');
    await page.check('[data-pe="answer"]');
    await page.uncheck('[data-pe="question"]');
    await page.check('[data-pe="kinds"][value="mcq"]');
    await page.click('#export-go');
    await page.waitForSelector('#ready-print', { timeout: 20000 });
    const seq = await page.evaluate(() => [...document.querySelectorAll('.a4-stage .cer-sheet')].map((s) => s.classList.contains('cer-cover') ? 'cover' : s.querySelector('.print-answer-key-page') ? 'key' : 'q'));
    assert.equal(seq[0], 'cover');
    assert.ok(!seq.includes('q'), 'no question pages');
    assert.ok(seq.includes('key'));
    assert.ok(!calls.includes('sheetNew'), 'no Study Buddy sheet for answers alone');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.a4-stage .print-ak-question h4')].map((h) => h.textContent));
    assert.ok(rows.length && rows.every((t) => /PSLE 2024 Q([1-9]|1\d|2[0-8])$/.test(t)), 'MCQ only: ' + rows.slice(0, 3).join(', '));
    assert.match(await page.locator('.modal .sub').innerText(), /Answer booklet · MCQ only/);
    await page.click('#ready-close');
  });

  await check('📖 Practice in Study Buddy makes the pages, saves them and opens Study Buddy', async () => {
    calls.length = 0;
    await page.click('.psle-pick-year >> nth=2');
    await page.click('#psle-sheet [data-action="tutor"]');
    await page.waitForFunction(() => window.__opened.length > 0, null, { timeout: 30000 });
    const opened = await page.evaluate(() => window.__opened[0]);
    assert.match(opened, /polymathlc\.github\.io\/tutor\/psle\.html#s=/);
    assert.deepEqual(calls.filter((c) => ['printSet', 'sheetNew', 'sheetUpload'].includes(c)).sort(), ['printSet', 'sheetNew', 'sheetUpload']);
    // A second press opens the same copy without making it again.
    calls.length = 0;
    await page.click('.psle-pick-year >> nth=2');
    await page.click('#psle-sheet [data-action="tutor"]');
    await page.waitForFunction(() => window.__opened.length > 1);
    assert.ok(!calls.includes('sheetNew'), 'the copy this device made is reused');
  });

  await check('▶ Practice opens the question list', async () => {
    await page.click('.psle-pick-year >> nth=0');
    await page.click('#psle-sheet [data-action="practice"]');
    await page.waitForFunction(() => location.hash === '#y=2025');
    await page.waitForSelector('.q-list');
  });

  await check('search and recurring concepts are still reachable from the footnote', async () => {
    await page.evaluate(() => { history.replaceState(null, '', location.pathname); });
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
    await page.click('#back-list').catch(() => {});
    await page.waitForSelector('.psle-look');
    await page.click('[data-browse="search"]');
    await page.fill('#q-search', 'magnet');
    await page.waitForSelector('.q-list .q-row');
    await page.click('[data-browse="home"]');
    await page.waitForSelector('.psle-look');
  });

  // A phone, as most buyers open it.
  await check('on a phone the years are three to a row, as on CER', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cols = await page.locator('.psle-grid-years').evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
    assert.equal(cols, 3);
    if (shots) await page.screenshot({ path: path.join(shots, 'home-phone.png'), fullPage: true });
  });

  assert.deepEqual(errs, [], 'no page errors');
} finally {
  await browser.close();
  server.close();
}
if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll /psle portal browser checks passed');
