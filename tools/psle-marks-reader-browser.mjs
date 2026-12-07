// 📏 PSLE marks reader in a real browser: index.html's real styles and
// overlay markup, the SHIPPED `pmr*` block from app.js, the app's own part
// vocabulary (qPartMap and friends, cut from app.js) and the real cores, over
// a fake 2023 paper. The AI and pdf.js are fakes; nothing signs in or writes.
//
//   PW=/path/to/playwright node tools/psle-marks-reader-browser.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const playwright = require(process.env.PW || process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const out = process.env.PMR_QA_DIR || fileURLToPath(new URL('../test-results/marks-reader/', import.meta.url));
fs.mkdirSync(out, { recursive: true });

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const core = fs.readFileSync(new URL('../psle-marks-core.mjs', import.meta.url), 'utf8');
const cost = fs.readFileSync(new URL('../ai-cost-core.mjs', import.meta.url), 'utf8');
const css = [...html.slice(0, html.indexOf('</head>')).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, 'found ' + from.slice(0, 40)); return src.slice(a, b); };
const overlay = cut(html, '<div class="pmr-overlay" id="pmrOverlay"', '<!-- ==================== PAST PAPER — EDIT A QUESTION');
const block = cut(app, '// 📏 PSLE MARKS READER', '// End PSLE marks reader');
const parts = cut(app, 'const QPART_LETTERS', 'function qPartsUsed') + cut(app, 'function qPartOf(map, block)', '\n// The next unused letter')
  + cut(app, 'const QPART_OPENER_TYPES', '\n') + '\n'   // qMarksOf and qIsMcqOnly sit inside the first cut
  + cut(app, 'function qAnnotKeyed(block) {', "// An annotation pad's own answer") + '\n';   // ✍️ _pmrSlots asks qIsAnnotPad (v1.484.0)
const shell = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css
  + '</style></head><body>' + overlay + '<div id="toasts"></div></body></html>';

const world = String.raw`
const clone = v => JSON.parse(JSON.stringify(v));
const S = { qsaves: [], history: [], order: [], toasts: [], aiCalls: 0, paperSaves: 0, prompts: [] };
window.S = S;
var currentUser = { uid: 'admin1', email: 'teacher@example.com', role: 'admin' };
var db = {};
var RLF_HISTORY_COL = 'questionRepairs';
var AI_MODEL = 'gemini-4-hydrogen';
var _ppPePrevCache = {};
const T = (id, content, x) => Object.assign({ id, type: 'text', content }, x || {});
const A = (id, x) => Object.assign({ id, type: 'plainanswer', content: 'x' }, x || {});
var questionBank = [
  { id: 'b1', qno: 1, blocks: [T('b1t', 'Which?'), { id: 'b1m', type: 'mcq', options: [], correctId: '' }] },
  { id: 'b35', qno: 135, blocks: [
    T('t0', 'A phone was dropped.'),
    T('ta', '(a) Name the force.', { part: 'a', marks: 2 }), A('aa'),
    T('tb', '(b) The screen cracked.', { part: 'b' }),
    T('tbi', '(i) Explain why.'), A('abi'),
    T('tbii', '(ii) Suggest a change.'), A('abii') ] },
  { id: 'b36', qno: 136, blocks: [T('u', 'Look at the set-up.'), T('u2', 'Explain what happens.'), A('ua')] },
  { id: 'b37', qno: 137, blocks: [T('v', '(a) one', { part: 'a' }), A('va'), T('w', '(b) two', { part: 'b' }), A('wa')] },
];
var ppData = { questions: [
  { id: 'p1', year: '2023', n: 1, bk: 'A', marks: 2 },
  { id: 'p35', year: '2023', n: 35, bk: 'B', marks: 3 },
  { id: 'p36', year: '2023', n: 36, bk: 'B', marks: 2 },
  { id: 'p37', year: '2023', n: 37, bk: 'B', marks: 4 },
  { id: 'p38', year: '2023', n: 38, bk: 'B', marks: 3 },
  { id: 'p40', year: '2022', n: 40, bk: 'B', marks: 3 },
] };
var paperMap = { p1: 'b1', p35: 'b35', p36: 'b36', p37: 'b37' };
function ppQuestions() { return ppData.questions; }
function ppYears() { return [...new Set(ppQuestions().map(q => String(q.year)))].sort(); }
function ppBankQ(id) { const b = paperMap[id]; return b ? questionBank.find(q => q.id === b) : null; }
function ppIsAdmin() { return true; }
function ppRenderBody() {}
function _pkcForget() {}
function qNoLabel(q) { return q && q.qno ? '#' + q.qno : ''; }
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function stripHtml(s) { return String(s || '').replace(/<[^>]*>/g, ''); }
function showToast(m, t) { S.toasts.push(m); }
function tlRepairClone(v) { return clone(v); }
function rlfFirestoreCopy(q) { return clone(q); }
function tlSig(q) { return 'sig'; }
function collection() { return {}; }
function doc() { return {}; }
async function setDoc(ref, data) { S.history.push(data); S.order.push('history:' + data.qid); }
async function saveQuestion(q) { S.qsaves.push(clone(q)); S.order.push('save:' + q.id); return true; }
async function savePaperData() { S.paperSaves++; }
function _bankOwnerUid() { return 'admin1'; }
const _meters = new Set();
function aiMeterOpen(fn) { const m = { fn }; _meters.add(m); return { close() { _meters.delete(m); } }; }
function aiPrices() { return COST.mergePrices({}); }
function aiMoney(usd) { return COST.formatMoney(usd, { currency: 'USD', rate: 1 }); }
const { createTally, tallyAdd, costOf, estimateUsage } = COST;
function _parseAIJson(raw) { return JSON.parse(raw); }
// pdf.js: a 4-page paper; page images are tiny stand-ins.
async function _loadPdfJs() { return { getDocument: () => ({ promise: Promise.resolve({ numPages: 4, getPage: async p => ({ p, cleanup() {} }), destroy() {} }) }) }; }
async function _pdfRenderPage(page) { return { mimeType: 'image/jpeg', data: 'PAGE' + page.p }; }
async function _rapidPrepFile(f) { return f; }
async function _fileToBase64() { return 'IMG'; }
// The AI: pages 1-2 hold Q35, pages 3-4 continue Q35(b)(ii) then Q36 and Q37.
async function askGeminiVision(prompt, media, o) {
  S.aiCalls++; S.prompts.push(prompt);
  _meters.forEach(m => m.fn({ kind: 'text', route: 'gemini', model: 'gemini-4-hydrogen', usage: { inTok: 3000, imgInTok: 1000, outTok: 600, images: 2, reported: true }, at: Date.now() }));
  if (media[0].data === 'PAGE1') return JSON.stringify({ pages: [{ page: 1, booklet: 'B' }], rows: [
    { page: 1, q: 35, part: 'a', sub: '', marks: 1 }, { page: 2, q: 35, part: 'b', sub: 'i', marks: 1 } ], totals: [{ q: 35, total: 4 }] });
  return JSON.stringify({ rows: [
    { page: 1, q: 0, part: 'b', sub: 'ii', marks: 2 },
    { page: 1, q: 36, part: '', sub: '', marks: 2 },
    { page: 2, q: 37, part: 'a', sub: '', marks: 2 }, { page: 2, q: 37, part: 'c', sub: '', marks: 1 },
    { page: 2, q: 41, part: 'a', sub: '', marks: 2 } ] });
}
`;

async function fixture(width, height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('**/*', route => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith('/pmr-core.mjs')) return route.fulfill({ contentType: 'text/javascript', body: core });
    if (p.endsWith('/cost-core.mjs')) return route.fulfill({ contentType: 'text/javascript', body: cost });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: shell });
  });
  await page.goto('https://pmr.test/');
  await page.evaluate(async ({ world, block, parts }) => {
    const PMR = await import('/pmr-core.mjs');
    const COST = await import('/cost-core.mjs');
    const names = ['pmrOpen', 'pmrClose', 'pmrSetYear', 'pmrAddFiles', 'pmrRemoveFile', 'pmrMoveFile', 'pmrDrop', 'pmrDragOver', 'pmrRead', 'pmrStop', 'pmrSetMark', 'pmrToggle', 'pmrTickAll', 'pmrSave', 'pmrBackToUpload'];
    const api = new Function('PMR', 'COST', world + parts + block + '\nreturn {' + names.map(n => n + ':' + n).join(',') + ', get state(){ return _pmr; }, world: { ppData, questionBank } };')(PMR, COST);
    Object.assign(window, api);
    window.api = api;
  }, { world, block, parts });
  return { page, errors, close: () => context.close() };
}
const noOverflow = async (page, what) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(o.sw <= o.w + 1, what + ': no sideways scroll (' + o.sw + ' > ' + o.w + ')');
};
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };

async function run(width, name) {
  const f = await fixture(width), page = f.page;
  await page.evaluate(() => pmrOpen('2023'));
  await page.waitForSelector('#pmrOverlay.show .pmr-drop');
  ok(/Read marks from a PSLE paper/.test(await page.locator('#pmrHeadBox').innerText()), name + ': title');
  await page.screenshot({ path: out + name + '-1-upload.png' });
  await page.evaluate(() => pmrAddFiles([new File(['%PDF'], 'psle-2023-booklet-b.pdf', { type: 'application/pdf' })]));
  await page.waitForSelector('.pmr-files li');
  ok(/4 pages/.test(await page.locator('.pmr-files').innerText()), name + ': page count shown');
  ok(/2 AI calls/.test(await page.locator('.pmr-est').innerText()), name + ': estimate before spending');
  ok((await page.evaluate(() => S.aiCalls)) === 0, name + ': nothing read yet');
  await page.evaluate(() => pmrRead());
  await page.waitForSelector('.pmr-items .pmr-item');
  ok((await page.evaluate(() => S.aiCalls)) === 2, name + ': two calls of two pages');
  ok((await page.evaluate(() => S.qsaves.length + S.history.length + S.paperSaves)) === 0, name + ': nothing saved before Save');
  const text = await page.locator('#pmrBody').innerText();
  ok(/1 MCQ question left alone/.test(text), name + ': MCQ left alone');
  ok(/Q41/.test(text) && /not on the 2023 paper record/.test(text), name + ': a read question with no record is named');
  // Q35: (a) [1], (b)(i) [1], (b)(ii) [2] from across the page break, matched to typed romans.
  const q35 = await page.locator('#pmrItem_p35').innerText();
  ok(/\(b\)\(i\)/.test(q35) && /\(b\)\(ii\)/.test(q35), name + ': sub-parts listed apart');
  ok(/Total 3 → 4/.test(q35.replace(/\s+/g, ' ')), name + ': paper total 3 → 4');
  ok(await page.locator('#pmrItem_p35 input[type=checkbox]').isChecked(), name + ': Q35 ready and ticked');
  // Q36: no parts — the whole-question mark goes onto its one slot (the wording before the answer).
  ok(await page.locator('#pmrItem_p36 input[type=checkbox]').isChecked(), name + ': Q36 ready and ticked');
  // Q37: (c) unmatched and (b) unread → not ticked, flagged.
  const q37 = await page.locator('#pmrItem_p37').innerText();
  ok(/not on the bank question: \(c\)/.test(q37) && /No marks for \(b\)/.test(q37), name + ': Q37 flags');
  ok(!(await page.locator('#pmrItem_p37 input[type=checkbox]').isChecked()), name + ': Q37 not ticked');
  ok(/No marks for this question were found/.test(await page.locator('#pmrItem_p38').innerText()), name + ': Q38 not in the PDF');
  // Correct Q37 (b) → it becomes savable, the user ticks it.
  await page.locator('#pmrItem_p37 input[aria-label="Marks for (b)"]').fill('2');
  ok(!/No marks for \(b\)/.test(await page.locator('#pmrFlags_p37').innerText()), name + ': typing clears the flag');
  await page.locator('#pmrItem_p37 input[type=checkbox]').check();
  await noOverflow(page, name);
  await page.screenshot({ path: out + name + '-2-review.png', fullPage: false });
  await page.evaluate(() => pmrSave());
  await page.waitForFunction(() => S.qsaves.length === 3);
  const order = await page.evaluate(() => S.order);
  ok(order.indexOf('history:b35') >= 0 && order.indexOf('history:b35') < order.indexOf('save:b35'), name + ': before-copy first');
  const b35 = await page.evaluate(() => S.qsaves.find(q => q.id === 'b35').blocks.map(b => [b.id, b.marks]));
  const m = Object.fromEntries(b35);
  ok(m.ta === 1 && m.tbi === 1 && m.tbii === 2 && m.tb === undefined && m.t0 === undefined, name + ': marks on (a), (b)(i), (b)(ii)');
  const b37 = Object.fromEntries(await page.evaluate(() => S.qsaves.find(q => q.id === 'b37').blocks.map(b => [b.id, b.marks])));
  ok(b37.v === 2 && b37.w === 2, name + ': Q37 (a) read + (b) typed');
  const b36 = Object.fromEntries(await page.evaluate(() => S.qsaves.find(q => q.id === 'b36').blocks.map(b => [b.id, b.marks])));
  ok(b36.u2 === 2 && b36.u === undefined, name + ': Q36 marks on the wording just before the answer');
  const pr = await page.evaluate(() => { const qs = api.world.ppData.questions; return { p35: qs.find(q => q.id === 'p35').marks, p37: qs.find(q => q.id === 'p37').marks, saves: S.paperSaves }; });
  ok(pr.p35 === 4 && pr.p37 === 4 && pr.saves === 1, name + ': paper records updated in one save');
  ok(/Saved on the bank question and on the paper record/.test(await page.locator('#pmrFlags_p35').innerText()) || /Already right/.test(await page.locator('#pmrHead_p35').innerText()), name + ': result shown');
  ok(/💲/.test(await page.locator('#pmrCost').innerText()) && !/\$0\.00\b/.test(await page.locator('#pmrCost').innerText()), name + ': cost meter moved');
  await page.screenshot({ path: out + name + '-3-saved.png' });
  ok(f.errors.length === 0, name + ': no page errors ' + f.errors.join(' | '));
  await page.evaluate(() => pmrClose());
  ok(!(await page.locator('#pmrOverlay').evaluate(el => el.classList.contains('show'))), name + ': closes');
  await f.close();
}
try {
  await run(1360, 'desktop');
  await run(390, 'phone');
  console.log('psle marks reader browser: ' + passed + ' checks passed');
} finally {
  await browser.close();
}
