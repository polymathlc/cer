// 🔍 PSLE answer key checker in a real browser: index.html's real styles and
// overlay markup, the SHIPPED `pkc*` block from app.js and the real cores
// (psle-key-check-core.mjs, ai-cost-core.mjs), over a small fake of the
// past papers and the bank. Desktop, tablet and phone. Nothing here signs in,
// writes to Firestore or calls a real AI.
//
//   PW=/path/to/playwright node tools/psle-key-checker-browser.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const playwright = require(process.env.PW || process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const out = process.env.PKC_QA_DIR || fileURLToPath(new URL('../test-results/answer-key-checker/', import.meta.url));
fs.mkdirSync(out, { recursive: true });

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const core = fs.readFileSync(new URL('../psle-key-check-core.mjs', import.meta.url), 'utf8');
const cost = fs.readFileSync(new URL('../ai-cost-core.mjs', import.meta.url), 'utf8');
// 📏 The marks rules (v1.480.0): the checker's per-part marks boxes use the
// SAME slots as Read marks, so the core and _pmrSlots are the shipped ones.
const pmrCore = fs.readFileSync(new URL('../psle-marks-core.mjs', import.meta.url), 'utf8');
// 🧩 the app's OWN sandboxed frame renderer (question-apps.js), so the app
// the checker runs is drawn exactly as students and the QR viewer see it.
const qapps = fs.readFileSync(new URL('../question-apps.js', import.meta.url), 'utf8');
const css = [...html.slice(0, html.indexOf('</head>')).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, 'found ' + from.slice(0, 40)); return src.slice(a, b); };
const overlay = cut(html, '<div class="pkc-overlay" id="pkcOverlay"', '<!-- ==================== PAST PAPER — EDIT A QUESTION');
const block = cut(app, '// 🔍 PSLE ANSWER KEY CHECKER', '// End PSLE answer key checker');
// 🔑 The app's OWN keyword walker and word list (v1.465.0), cut from app.js like
// the checker block, so the strip is tested against the code the exported
// answer key really prints from, never against a stand-in.
const kwBlock = cut(app, 'const KW_WORD_RE = ', '// ---- rendering: the blanks a student fills in');
// 📸 The question-screenshot kit (v1.479.0): the app's OWN print-preview CSS,
// readiness wait, on-demand script loader and picture inliner, cut from app.js,
// so the picture is laid out and photographed exactly as the app does it. Only
// buildWorksheetHtml is a stand-in (below). html2canvas is the real 1.4.1 from
// npm, served at the app's own CDN address (HTML2CANVAS=path to the .min.js).
const shotKit = [
  cut(app, 'const WS_PREVIEW_CSS = `', '// Copy the app stylesheet but unwrap'),
  cut(app, 'function _wsAppCssForPreview() {', '// The preview normally shows'),
  cut(app, 'function _wsPreviewWhenReady(doc, cb) {', 'function _wsPreviewPack(doc, opts) {'),
  cut(app, 'const TSEND_LIBS = {', 'let _tsend = null;'),
  cut(app, 'function _tsendLoadScript(win, urls, globalName) {', '// The level the sheet is filed at'),
  cut(app, 'async function _urlToDataUrl(url) {', '// Get the source image (as base64 inlineData)'),
].join('\n');
const h2cPath = process.env.HTML2CANVAS || '';
const h2c = h2cPath ? fs.readFileSync(h2cPath, 'utf8') : '';
const priceOverlay = '<div class="tl-overlay aip-overlay" id="aiPriceOverlay"></div>';
const shell = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css
  + '</style></head><body>' + overlay + priceOverlay + '<div id="toasts"></div></body></html>';

// The fake world, as source so it runs in the page.
const world = String.raw`
const clone = v => JSON.parse(JSON.stringify(v));
const S = { saves: [], qsaves: [], history: [], toasts: [], aiCalls: 0, aiReply: null, paperSaves: 0 };
window.S = S;
var currentUser = { uid: 'admin1', email: 'teacher@example.com', role: 'admin' };
var db = {};
var RLF_HISTORY_COL = 'questionRepairs';
var AI_MODEL = 'gemini-4-hydrogen';
var _ppDataLoaded = true, _ppMapLoaded = true;
var _ppTopicOrder = ['Heat', 'Light'];
var _ppPePrevCache = {};
var PP_ANSWER_KEYS = { '2023': { 1: 2, 2: 3, 3: 4 } };
var PP_OEQ_KEYS = { '2023': { '31': '(a) The metal expands when heated. (b) Heat flows from the hot water to the cold ring.' } };
var PP_OEQ_OCR_YEARS = new Set(['2014']);
var PP_SKILL = { recall: 'Recall', apply: 'Application', open: 'Open-ended' };
const mcq = (id, topic, correct, opts) => ({ id, qno: Number(id.replace(/\D/g, '')) || 1, title: 'Bank ' + id, topic, blocks: [
  { id: id + '_t', type: 'text', content: '<p>Which material is the best conductor of heat? ' + id + '</p>' },
  { id: id + '_i', type: 'image', url: 'https://img.test/' + id + '.png' },
  { id: id + '_m', type: 'mcq', marks: 2, correctId: correct, options: (opts || ['Wood', 'Metal', 'Plastic', 'Glass']).map((t, i) => ({ id: id + '_o' + (i + 1), text: t })) },
  { id: id + '_e', type: 'explanation', content: 'Metal conducts heat well.' } ] });
var questionBank = [
  mcq('b1', 'Heat', 'b1_o2'),          // 2023 Q1: official 2, paper says 2, bank 2 → green
  mcq('b2', 'Heat', 'b2_o1'),          // 2023 Q2: official 3, bank ticks 1 → red
  mcq('b3', 'Light', 'b3_o4'),         // 2023 Q3: paper answer says 2 → red (paper vs official)
  { id: 'b31', qno: 31, title: 'Ring and ball', topic: 'Heat', blocks: [
    { id: 'b31_t', type: 'text', content: '<p>Study the ring and ball.</p>' },
    { id: 'b31_pa', type: 'text', part: 'a', content: '<p>(a) Why does the ball not pass?</p>' },
    { id: 'b31_aa', type: 'plainanswer', part: 'a', marks: 1, content: 'The ball expands.' },
    { id: 'b31_pb', type: 'text', part: 'b', content: '<p>(b) Explain.</p>' },
    { id: 'b31_ab', type: 'plainanswer', part: 'b', marks: 1, content: '' } ],
    answerKeywords: { b31_aa: { 2: true } } },      // "expands" is the keyword the teacher marked
];
var ppData = { questions: [
  { id: 's_2023_1', year: '2023', n: 1, bk: 'A', marks: 2, topic: 'Heat', type: 'recall', title: 'Conductors', ans: 'Option 2 — metal' },
  { id: 's_2023_2', year: '2023', n: 2, bk: 'A', marks: 2, topic: 'Heat', type: 'recall', title: 'Insulators', ans: 'Option 3 — plastic' },
  { id: 's_2023_3', year: '2023', n: 3, bk: 'A', marks: 2, topic: 'Light', type: 'apply', title: 'Shadows', ans: 'Option 2' },
  { id: 's_2023_31', year: '2023', n: 31, bk: 'B', marks: 2, topic: 'Heat', type: 'open', title: 'Ring and ball', ans: 'The ball expands' },
  { id: 's_2022_5', year: '2022', n: 5, bk: 'A', marks: 2, topic: 'Light', type: 'recall', title: 'Not attached yet', ans: 'Option 1' },
], recurring: [{ id: 'c1', concept: 'Conductors of heat', hits: ['s_2023_1', 's_2023_2'] }] };
var paperMap = { s_2023_1: 'b1', s_2023_2: 'b2', s_2023_3: 'b3', s_2023_31: 'b31' };
function ppQuestions() { return ppData.questions; }
function ppRecurring() { return ppData.recurring; }
function ppYears() { return [...new Set(ppData.questions.map(q => String(q.year)))].sort(); }
function ppFindQ(id) { return ppData.questions.find(q => q.id === id); }
function ppBankQ(id) { const b = paperMap[id]; return b ? questionBank.find(q => q.id === b) : null; }
function ppTopicOf(q) { const b = ppBankQ(q.id); return (b && b.topic) || q.topic || ''; }
function ppIsAdmin() { return true; }
function ppHoverHide() {}
function ppTopicClose() {}
function ppRenderBody() {}
async function loadPaperData() {} async function loadPaperMap() {}
async function savePaperData() { S.paperSaves++; S.saves.push(clone(ppData.questions)); }
async function saveQuestion(q) { S.qsaves.push(clone(q)); return true; }
async function setDoc(ref, data) { S.history.push({ ref, data: clone(data), afterQsaves: S.qsaves.length }); }
function doc(c) { return { c }; } function collection(...a) { return a.join('/'); }
function _bankOwnerUid() { return 'admin1'; }
function editQuestionFromPapers(bid, pid) { S.edited = [bid, pid]; }
function aiPriceDialogOpen() { S.prices = true; }
function akcStart(qs, title) { S.cross = [qs.map(q => q.id), title]; }
function showToast(m, t) { S.toasts.push([m, t]); }
function escapeHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function stripHtml(c) { return c ? String(c).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : ''; }
function tlRepairClone(v) { return clone(v); }
function rlfFirestoreCopy(q) { return clone(q); }
function tlSig(q) { return JSON.stringify(q.blocks).length + ':' + (q.topic || ''); }
function tlStateOf(q) { return q.id === 'b3' ? { state: 'amber', stale: false, findings: [{ severity: 'med', title: 'Option 4 is hard to read' }] } : { state: 'idle', findings: [] }; }
function currentTopics() { return ['Heat', 'Light', 'Magnets']; }
function ppPeTopicOptions(cur) { const t = currentTopics().slice(); if (cur && t.indexOf(cur) < 0) t.unshift(cur); return t.map(x => '<option ' + (x === cur ? 'selected' : '') + '>' + escapeHtml(x) + '</option>').join(''); }
function ppPeSkillOptions(cur) { return Object.keys(PP_SKILL).map(k => '<option value="' + k + '" ' + (k === cur ? 'selected' : '') + '>' + PP_SKILL[k] + '</option>').join(''); }
function ppPeDiffOptions(cur) { return '<option value="">◻ No difficulty</option><option value="easy" ' + (cur === 'easy' ? 'selected' : '') + '>Easy</option><option value="hard">Hard</option>'; }
function qNoLabel(q) { return q && q.qno ? '#' + q.qno : ''; }
function questionStats(id) { return id === 'b1' ? { attempts: 10, correct: 7, percent: 70 } : { attempts: 0, correct: 0, percent: null }; }
function qHasParts(bl) { return bl.some(b => b.part); }
function qPartMap(bl) { const m = new Map(); let cur = ''; bl.forEach(b => { if (b.part === '-') { m.set(b, ''); return; } if (b.part) cur = b.part; m.set(b, cur); }); return m; }   // a block with no part inherits the one above, like the app's
function qPartKeyIn(key, want) { const k = String(key || ''), w = String(want || ''); if (!w) return !k; return w.includes('.') ? k === w : k.split('.')[0] === w; }

function qPartOf(m, b) { return (m && m.get(b)) || ''; }
function qPartLabel(p) { return '(' + p + ')'; }
function qMarksOf(b) { const n = parseInt(b && b.marks, 10); return n > 0 ? n : 0; }
function qMarksBracket(n) { return '[' + n + ']'; }
function cpbQuestionMarks(q) { return (q.blocks || []).reduce((s, b) => s + qMarksOf(b), 0); }
function questionHasMarkableAnswer(q) { return (q.blocks || []).some(b => ['mcq', 'plainanswer', 'answer'].includes(b.type)); }
function _cqOptText(o) { return stripHtml((o && o.text) || ''); }
// Like question-repair-core's catalog: block:<id>:url, then block:<id>:answerImg (v1.485.0)
function _cqImageTargets(q) { const out = []; (q.blocks || []).forEach(b => { const p = 'block:' + encodeURIComponent(b.id) + ':'; if (b.type === 'image' && b.url) out.push({ id: p + 'url', value: b.url, label: 'Diagram', kind: 'image' }); if ((b.type === 'image' || b.type === 'workingSpace') && b.answerImg) out.push({ id: p + 'answerImg', value: b.answerImg, label: 'Annotated answer diagram', kind: 'image' }); }); return out; }
function _cqRepr(q) { return (q.blocks || []).map(b => stripHtml(b.content || '') || (b.options || []).map(o => o.text).join(' / ')).join('\n'); }
function mcqLabelStyle() { return 'numbers'; }
function mcqLabelOf(i) { return String(i + 1); }
function transformImageUrl(u) { return u; }
function aiGrounding() { return ''; }
async function _urlToDataUrlRobust() { return 'data:image/png;base64,iVBORw0KGgo='; }
function _parseImageDataUrl(d) { return { mime: 'image/png' }; }
function _parseAIJson(raw) { return JSON.parse(raw); }
function aiEngineOrder() { return ['gemini']; }
function getKimiModel() { return 'kimi-k3'; } function getOpenAiModel() { return 'gpt-6.1-sol'; }
const _meters = new Set();
function aiMeterOpen(fn) { const m = { fn }; _meters.add(m); return { close() { _meters.delete(m); } }; }
let _prices = null;
function aiPrices() { return _prices || (_prices = COST.mergePrices({})); }
function aiMoney(usd) { return COST.formatMoney(usd, { currency: 'USD', rate: 1 }); }
const { createTally, tallyAdd, estimateCheckCost } = COST;
async function _fakeAsk(prompt, media) {
  S.aiCalls++; S.lastPrompt = prompt; S.lastMedia = (media || []).length;
  await new Promise(r => setTimeout(r, 30));
  _meters.forEach(m => m.fn({ kind: 'text', route: 'gemini', model: 'gemini-4-hydrogen', usage: { inTok: 3000, imgInTok: 1000, outTok: 600, images: 1, reported: true }, at: Date.now() }));
  const pick = typeof S.aiReply === 'function' ? S.aiReply(prompt) : S.aiReply;
  if (typeof pick === 'string') return pick;       // a box button gets plain text back, not JSON
  return JSON.stringify(pick || { verdict: 'ok', ownAnswer: 'Option 2', summary: 'Key is right', issues: [] });
}
async function askGemini(p, o) { return _fakeAsk(p, null); }
async function askGeminiVision(p, m, o) { return _fakeAsk(p, m); }
// Like the app's: answer boxes are empty "Type or speak" boxes, explanations
// draw nothing, and ONLY a caller passing keyAnchors (the checker) gets the
// empty markers around each answer / explanation block (QKEY_ANCHOR_TYPES).
const _FAKE_ANCHOR = ['mcq', 'answer', 'plainanswer', 'openLines', 'workingSpace', 'answerLine', 'answerKey', 'explanation'];
function buildOpenBody(q, sel, cfg) {
  S.openCfgs = (S.openCfgs || []).concat([cfg || {}]);
  const anchors = !!(cfg && cfg.keyAnchors);
  return '<div class="qp-fake"><div class="qp-part">' + (q.blocks || []).map(b => {
    const body = b.type === 'image' ? '<img alt="figure" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="320" height="180">'
      : b.type === 'mcq' ? '<div class="mcq-block"><ol>' + b.options.map(o => '<li><input type="radio" name="s_' + b.id + '">' + escapeHtml(o.text) + '</li>').join('') + '</ol></div>'
      : b.type === 'explanation' ? ''
      : b.type === 'plainanswer' ? '<div class="open-answer-section"><textarea class="open-answer" placeholder="Type or speak your answer..."></textarea></div>'
      : '<p>' + stripHtml(b.content || '') + '</p>';
    const a = anchors && (_FAKE_ANCHOR.includes(b.type) || (b.type === 'image' && q.annotation && b.annotate !== false));
    if (b.type === 'image' && q.annotation && b.annotate !== false) {
      const pad = '<div class="dgn-pad"><img alt="diagram to annotate" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="320" height="180"></div>';
      return (a ? '<span class="qkey-anchor" data-key-from="' + escapeHtml(b.id) + '" hidden></span>' : '') + pad + (a ? '<span class="qkey-anchor" data-key-to="' + escapeHtml(b.id) + '" hidden></span>' : '');
    }
    return (a ? '<span class="qkey-anchor" data-key-from="' + escapeHtml(b.id) + '" hidden></span>' : '') + body + (a ? '<span class="qkey-anchor" data-key-to="' + escapeHtml(b.id) + '" hidden></span>' : '');
  }).join('') + '</div></div>';
}
`;

// 📏 the app's own pieces the marks boxes stand on, cut from app.js
const marksKit = [
  'var CPB_MCQ_MARKS = 2;\n',
  cut(app, "const QPART_TYPED_SUB_NOT_ANSWERS = [", '\n') + '\n',
  cut(app, "const QPART_OPENER_TYPES = [", '\n') + '\n',
  "var QPART_NONE = '-';\nfunction qPartUnfiled(b) { return !!b && String(b.part == null ? '' : b.part).trim() === QPART_NONE; }\n",
  cut(app, 'function qIsMcqOnly(blocks) {', '// Take a printed marks marker back out'),
  cut(app, 'function _pmrSlots(bq) {', '\nfunction pmrOpen('),
  // 📏 v1.486.0: a "[2]" typed into the wording counts, and goes when the box is used
  cut(app, 'const QMARKS_TAIL_RE = ', '\n') + '\n',
  cut(app, '// Take a printed marks marker back out', '// …and put one back'),
  // ✍️ v1.483.0: the app's own annotation-pad rules
  'function qPartFind(bs, letter, want) { const m = qPartMap(bs); return bs.find(b => b && want(b) && qPartKeyIn(qPartOf(m, b), letter)) || null; }\nfunction _fbHasBlanks() { return false; }\nfunction handleImgError() {}\n',
  cut(app, 'function qAnnotKeyed(block) {', "// An annotation pad's own answer"),
].join('');

async function fixture(width, height = 900, opts = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500, acceptDownloads: true });
  if (opts.clipboard) await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://pkc.test' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    const p = u.pathname;
    if (opts.routes) { const hit = opts.routes(u, route); if (hit) return hit; }
    if (p.endsWith('/pkc-core.mjs')) return route.fulfill({ contentType: 'text/javascript', body: core });
    if (p.endsWith('/cost-core.mjs')) return route.fulfill({ contentType: 'text/javascript', body: cost });
    if (p.endsWith('/pmr-core.mjs')) return route.fulfill({ contentType: 'text/javascript', body: pmrCore });
    if (p.endsWith('/question-apps.js')) return route.fulfill({ contentType: 'text/javascript', body: qapps });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: shell });
  });
  await page.goto('https://pkc.test/');
  await page.evaluate(async ({ world, block, kwBlock }) => {
    const PKC = await import('/pkc-core.mjs');
    const COST = await import('/cost-core.mjs');
    const PMR = await import('/pmr-core.mjs');
    await import('/question-apps.js');
    const names = ['pkcOpen', 'pkcClose', 'pkcSetScope', 'pkcSetFilter', 'pkcSetKind', 'pkcSelect', 'pkcStep', 'pkcSetP', 'pkcSetBankTopic', 'pkcSetCorrect', 'pkcSetBankText', 'pkcKwToggle', 'pkcKwClear', 'pkcAiField', 'pkcAiUndo', 'pkcApplyFix', 'pkcSave', 'pkcSaveAll', 'pkcTick', 'pkcEditInBlockEditor', 'pkcAiCheckOne', 'pkcAiCheckAll', 'pkcAiStop', 'pkcCrossCheck', 'pkcAppSet', 'pkcAppPaste', 'pkcAppImport', 'pkcAppRestart', 'pkcAppRemove', 'pkcAddExplanation', 'pkcRemoveExplanation', 'pkcSetPartMarks', 'pkcPartsToPaper', 'pkcToggleStudentView', 'pkcCopyQuestionShot', 'pkcSetAnnotWords', '_pkcShotScale', '_pkcShotName', '_pkcRows', '_pkcOfficial', '_pkcBankSummary'];
    const api = new Function('PKC', 'COST', 'PMR', world + kwBlock + block + '\nreturn {' + names.map(n => n + ':' + n).join(',') + ', get state(){ return _pkc; }, world: { ppData, questionBank, paperMap } };')(PKC, COST, PMR);
    Object.assign(window, api);
    window.api = api;
  }, { world: world + marksKit + (opts.extra || ''), block, kwBlock });
  return { page, errors, close: () => context.close() };
}
const noOverflow = async (page, what) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(o.sw <= o.w + 1, what + ': no sideways scroll (' + o.sw + ' > ' + o.w + ')');
};
const dot = (page, id) => page.locator('#pkcRi_' + id + ' .pkc-ri-dot').innerText();

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };
try {
  // ───────── desktop ─────────
  {
    const f = await fixture(1360), page = f.page;
    await page.evaluate(() => pkcOpen('all'));
    await page.waitForSelector('#pkcOverlay.show #pkcRail .pkc-ri');
    // three panes side by side: list | question | keys
    const box = await page.evaluate(() => ['pkcRail', 'pkcMain', 'pkcSide'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, w: r.width, h: r.height }; }));
    ok(box[0].x < box[1].x && box[1].x < box[2].x, 'rail, question and keys are left to right');
    ok(box[1].w > box[0].w && box[2].w >= 320, 'question pane is the widest, side bar at least 320px');
    ok(box.every(b => b.h > 500), 'panes fill the height');
    // the free checks: lights on every question with no AI call
    ok((await page.evaluate(() => S.aiCalls)) === 0, 'opening costs nothing');
    ok((await dot(page, 's_2023_1')) === '🟢', 'clean question is green');
    ok((await dot(page, 's_2023_2')) === '🔴', 'bank ticking the wrong option is red');
    ok((await dot(page, 's_2023_3')) === '🔴', 'paper answer against the official key is red');
    ok((await dot(page, 's_2022_5')) === '⚪', 'not attached is grey');
    ok((await page.locator('#pkcRail .pkc-rail-y').count()) === 2, 'grouped by paper');
    // opens on the first red one
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) === 'pkcRi_s_2023_2', 'opens on the first question that needs fixing');
    // LEFT is the student view; RIGHT the keys
    ok(await page.locator('#pkcMain #pkcPrev .qp-fake img').count() === 1, 'the question preview is on the left with its picture');
    const side = await page.locator('#pkcSide').innerText();
    ok(/Official PSLE key\s*Option 3/i.test(side), 'official key shown');
    ok(/s_2023_2/.test(side) && /#2/.test(side) && /b2/.test(side), 'paper code, bank number and bank id are shown');
    ok(/Conductors of heat/.test(side), 'recurring concept shown');
    ok(/Students are marked against Option 1, the official key says Option 3/.test(side), 'the finding names both options');
    // apply the fix → draft only → save → before-copy first, then the bank save
    await page.locator('.pkc-apply', { hasText: 'Tick option 3' }).click();
    ok(await page.locator('#pkcPrev .pkc-inkey input[type=radio]:checked').evaluate(el => el.closest('.pkc-opt').innerText.includes('Plastic')), 'option 3 ticked in the draft');
    ok((await page.evaluate(() => S.qsaves.length)) === 0, 'nothing saved before Save');
    ok(/●/.test(await page.locator('#pkcRi_s_2023_2').innerText()), 'rail marks the unsaved question');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => S.qsaves.length === 1);
    const hist = await page.evaluate(() => S.history[0]);
    ok(hist && hist.afterQsaves === 0 && hist.data.before.blocks.find(b => b.type === 'mcq').correctId === 'b2_o1', 'before-copy filed first, holding the old tick');
    ok((await page.evaluate(() => S.qsaves[0].blocks.find(b => b.type === 'mcq').correctId)) === 'b2_o3', 'bank saved with option 3');
    ok((await page.evaluate(() => api.world.questionBank[1].blocks.find(b => b.type === 'mcq').correctId)) === 'b2_o3', 'in-memory bank replaced');
    ok((await dot(page, 's_2023_2')) === '🟢', 'light goes green after the fix');
    await page.screenshot({ path: out + 'desktop-fixed.png' });

    // paper answer edit for Q3 via the fix, then tick off & next
    await page.locator('#pkcRi_s_2023_3').click();
    ok(/Traffic light/i.test(await page.locator('#pkcVerdict').innerText()), 'standing traffic-light finding is shown');
    await page.locator('.pkc-apply', { hasText: 'Record Option 4' }).click();
    ok((await page.locator('#pkcSide textarea').first().inputValue()) === 'Option 4', 'paper answer restamped in the box');
    await page.locator('#pkcSide button', { hasText: 'Looks right — tick off & next' }).click();
    await page.waitForFunction(() => api.world.ppData.questions[2].keyChecked);
    ok((await page.evaluate(() => api.world.ppData.questions[2].ans)) === 'Option 4', 'paper answer saved');
    ok(/✓/.test(await page.locator('#pkcRi_s_2023_3').innerText()), 'ticked off in the rail');
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) !== 'pkcRi_s_2023_3', 'moved on to the next question');

    // typing in a box updates the light, never loses the caret
    await page.locator('#pkcRi_s_2023_1').click();
    const ta = page.locator('#pkcSide textarea').first();
    await ta.fill('Option 1 — wood');
    ok((await dot(page, 's_2023_1')) === '🔴', 'typing a wrong option turns it red live');
    ok(await ta.evaluate(el => el === document.activeElement), 'the box keeps focus while typing');
    await ta.fill('Option 2 — metal');
    ok((await dot(page, 's_2023_1')) === '🟢', 'and green again');

    // 🔁 the app's own two-engine cross-check, on this one bank question
    await page.locator('button', { hasText: 'Two-engine cross-check' }).click();
    ok(JSON.stringify(await page.evaluate(() => S.cross)) === '[["b1"],"PSLE 2023 Q1 — two-engine cross-check"]', 'two-engine cross-check reused for this question');
    // 🤖 one AI check: metered, cost shown, verdict + a fix it may apply
    await page.evaluate(() => { S.aiReply = { verdict: 'wrong', ownAnswer: 'Option 3', summary: 'Plastic is an insulator; the key should be metal', issues: [{ area: 'Topic', severity: 'low', title: 'Better under Heat', fix: { kind: 'topic', value: 'Heat' } }, { area: 'Answer key', severity: 'high', title: 'Wrong option', detail: 'd', fix: { kind: 'bankOption', option: 3 } }] }; });
    await page.locator('.pkc-ai-one').click();
    await page.waitForFunction(() => document.querySelector('#pkcVerdict .pkc-pill.bad'));
    ok((await page.evaluate(() => S.lastMedia)) === 1, 'the picture went with the question');
    ok(/OFFICIAL PSLE answer key says Option 2/.test(await page.evaluate(() => S.lastPrompt)), 'the official key is in the prompt');
    ok(/\$0\.\d+ · 1 call/.test(await page.locator('.pkc-cost').innerText()), 'the meter shows the cost of the call');
    ok((await dot(page, 's_2023_1')) === '🔴', 'an AI "wrong" turns the light red');
    ok(/The AI's own answer: Option 3/.test(await page.locator('#pkcVerdict').innerText()), 'the AI\'s own answer is shown');
    // editing after the check makes it stale
    await page.locator('#pkcSide textarea').first().fill('Option 2 — metal (checked)');
    ok(/changed since/.test(await page.locator('#pkcVerdict').innerText()), 'an edit after the check marks it stale');

    // 🤖 batch: asks first, checks every question without a fresh verdict, flags
    await page.evaluate(() => { S.aiReply = p => /Ring and ball/.test(p) ? { verdict: 'check', summary: 'Part (b) has no model answer', issues: [{ area: 'Answer key', severity: 'high', title: 'Part (b) blank', fix: { kind: 'bankAnswer', part: 'b', text: 'Heat flows from the hot water to the ring, so the ring expands.' } }] } : { verdict: 'ok', summary: 'fine', issues: [] }; });
    const before = await page.evaluate(() => S.aiCalls);
    await page.locator('.pkc-ai-all').click();
    await page.waitForFunction(() => !api.state.running && S.aiCalls > 1);
    const after = await page.evaluate(() => S.aiCalls);
    ok(after - before === 4, 'batch checked the 4 attached questions without a fresh verdict (got ' + (after - before) + ')');
    ok(/4 calls|5 calls/.test(await page.locator('.pkc-cost').innerText()), 'meter counted the batch');
    ok((await page.locator('.pkc-filter.on').innerText()).includes('Needs a look'), 'flags found → list narrows to what needs a look');
    // OEQ: official marking scheme, per-part model answers, apply the AI's text
    await page.locator('#pkcRi_s_2023_31').click();
    ok(/Official marking scheme/i.test(await page.locator('#pkcSide').innerText()), 'open-ended official answer shown');
    ok((await page.locator('#pkcPrev .pkc-inkey .pkc-part').count()) >= 2, 'model answers labelled by part');
    // 🔑 v1.482.0: each model answer sits UNDER its own part of the question, not in the side bar
    {
      const order = await page.evaluate(() => {
        const at = el => el ? el.getBoundingClientRect().top : -1;
        const word = t => [...document.querySelectorAll('#pkcPrev p')].find(p => p.textContent.includes(t));
        return { qa: at(word('(a) Why')), ka: at(document.getElementById('pkcBox_b31_aa_content')), qb: at(word('(b) Explain')), kb: at(document.getElementById('pkcBox_b31_ab_content')) };
      });
      ok(order.qa >= 0 && order.qa < order.ka && order.ka < order.qb && order.qb < order.kb, 'question (a), its model answer, question (b), its model answer, top to bottom: ' + JSON.stringify(order));
      ok(await page.locator('#pkcSide #pkcBox_b31_aa_content, #pkcSide .pkc-kw, #pkcSide .pkc-pm-in').count() === 0, 'the side bar no longer holds model answers, keywords or marks boxes');
      ok(await page.locator('#pkcPrev .open-answer').first().isHidden(), 'the student\'s empty "Type or speak" box gives way to the key');
      ok(await page.locator('#pkcPrev .qkey-anchor').first().isHidden(), 'the markers are invisible');
      ok((await page.evaluate(() => S.openCfgs.filter(c => c.keyAnchors).length)) > 0, 'the checker asks the renderer for its markers');
      // 👁 Student view and back: nothing is lost
      await page.locator('#pkcViewBtn').click();
      ok(await page.locator('#pkcPrev .open-answer').first().isVisible() && await page.locator('#pkcBox_b31_aa_content').isHidden(), '👁 Student view: the empty answer boxes, no keys');
      ok(await page.locator('#pkcKeyHead').isHidden(), '👁 Student view: the key note and marks strip go too');
      await page.locator('#pkcViewBtn').click();
      ok(await page.locator('#pkcBox_b31_aa_content').isVisible() && await page.locator('#pkcPrev .open-answer').first().isHidden(), '🔑 and back to the keys');
    }
    await page.locator('.pkc-apply', { hasText: 'model answer for (b)' }).click();
    ok(/Heat flows from the hot water/.test(await page.locator('#pkcBox_b31_ab_content').inputValue()), 'part (b) filled in the draft');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => S.qsaves.some(q => q.id === 'b31'));
    ok((await page.evaluate(() => S.qsaves.find(q => q.id === 'b31').blocks.find(b => b.id === 'b31_ab').content)).startsWith('Heat flows'), 'part (b) saved');

    // ───────── 🔑 keywords, as the exported answer key prints them ─────────
    {
      const kwA = page.locator('#pkcKw_b31_aa_content'), kwB = page.locator('#pkcKw_b31_ab_content');
      const onWords = loc => loc.locator('.pkc-kw-w.on').evaluateAll(els => els.map(e => e.textContent));
      ok(JSON.stringify(await onWords(kwA)) === '["expands"]', 'the marked keyword is shown under its model answer');
      const look = await kwA.locator('.pkc-kw-w.on').first().evaluate(el => { const c = getComputedStyle(el); return { w: Number(c.fontWeight), u: c.textDecorationLine }; });
      ok(look.w >= 700 && /underline/.test(look.u), 'bold and underlined, like the exported answer key (' + JSON.stringify(look) + ')');
      const plain = await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).evaluate(el => { const c = getComputedStyle(el); return { w: Number(c.fontWeight), u: c.textDecorationLine }; });
      ok(plain.w < 600 && !/underline/.test(plain.u), 'a word that is not a keyword stays plain');
      ok(/1 marked: expands/.test(await kwA.locator('.pkc-kw-h').innerText()), 'the heading names the keyword');
      ok(/1 keyword marked/.test(await page.locator('#pkcKwTotal').innerText()), 'the question\'s keyword count is shown');
      // the key bolds a keyword wherever it appears: part (b) says "expands" too
      ok(JSON.stringify(await kwB.locator('.pkc-kw-w.echo').evaluateAll(els => els.map(e => e.textContent))) === '["expands"]', 'the same word prints bold in the other part, as on the key');
      ok((await onWords(kwB)).length === 0, 'but it is not marked there');
      ok(await page.locator('.pkc-kw').count() === 2, 'one keyword strip per model answer box, none on the paper answer');
      // click = mark, in the draft only
      const savesBefore = await page.evaluate(() => S.qsaves.length);
      await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).click();
      ok(JSON.stringify(await onWords(kwA)) === '["ball","expands"]', 'clicking a word makes it a keyword');
      ok(/2 marked: ball, expands/.test(await kwA.locator('.pkc-kw-h').innerText()), 'heading follows');
      // v1.474.0: the first click switches the question to EXACT marking without changing what prints:
      // part (b)'s bold repeat of "expands" becomes its own mark there
      ok(JSON.stringify(await onWords(kwB)) === '["expands"]' && (await kwB.locator('.pkc-kw-w.echo').count()) === 0, 'the repeat in part (b) became its own mark');
      ok(/3 keywords marked/.test(await page.locator('#pkcKwTotal').innerText()), 'count follows');
      ok(/Exact marking/.test(await kwA.innerText()), 'the strip says only the tinted words print');
      ok((await page.evaluate(() => S.qsaves.length)) === savesBefore, 'nothing is saved by a click');
      ok(/●/.test(await page.locator('#pkcRi_s_2023_31').innerText()), 'the rail marks the question unsaved');
      ok(!(await page.locator('#pkcSaveBtn').isDisabled()), 'Save is offered');
      ok(await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).evaluate(el => el === document.activeElement), 'the clicked word keeps the focus');
      // click again = unmark; Clear = none
      await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).click();
      ok(JSON.stringify(await onWords(kwA)) === '["expands"]', 'clicking it again unmarks it');
      await kwA.locator('.pkc-kw-clear').click();
      ok((await onWords(kwA)).length === 0 && /None marked yet/.test(await kwA.locator('.pkc-kw-h').innerText()), 'Clear unmarks every keyword in that answer');
      ok(JSON.stringify(await onWords(kwB)) === '["expands"]', 'part (b) keeps its own mark: each spot is switched on its own');
      await kwB.locator('.pkc-kw-w.on', { hasText: 'expands' }).click();
      ok((await onWords(kwB)).length === 0 && (await kwB.locator('.pkc-kw-w.echo').count()) === 0, 'clicking the bold word in part (b) turns it off there only');
      await kwA.locator('.pkc-kw-w', { hasText: 'expands' }).click();
      await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).click();
      // retyping the answer carries the marks to where the words went
      const taA = page.locator('#pkcBox_b31_aa_content');
      await taA.fill('The heated metal ball expands.');
      ok(JSON.stringify(await onWords(kwA)) === '["ball","expands"]', 'two words typed in front: the SAME words stay marked');
      ok(await taA.evaluate(el => el === document.activeElement), 'and the box keeps the caret');
      await taA.fill('The heated metal ball expands a lot.');
      ok(JSON.stringify(await onWords(kwA)) === '["ball","expands"]', 'words typed after: still the same');
      await taA.fill('The heated metal expands a lot.');
      ok(JSON.stringify(await onWords(kwA)) === '["expands"]', 'a deleted keyword loses its mark and no neighbour inherits it');
      await taA.fill('The heated metal ball expands.');
      await kwA.locator('.pkc-kw-w', { hasText: 'ball' }).click();
      // save: before-copy first, then the bank question with its keywords
      const nSaves = await page.evaluate(() => S.qsaves.length), nHist = await page.evaluate(() => S.history.length);
      await page.locator('#pkcSaveBtn').click();
      await page.waitForFunction(n => S.qsaves.length === n + 1, nSaves);
      const saved = await page.evaluate(() => S.qsaves[S.qsaves.length - 1]);
      ok(saved.id === 'b31' && JSON.stringify(saved.answerKeywords) === '{"b31_aa":{"3":true,"4":true,"_exact":true},"b31_ab":{"_exact":true}}', 'saved with the keywords at their new positions: ' + JSON.stringify(saved.answerKeywords));
      const h = await page.evaluate(n => S.history[n], nHist);
      ok(h && h.afterQsaves === nSaves && JSON.stringify(h.data.before.answerKeywords) === '{"b31_aa":{"2":true}}', 'the before-copy holds the keywords as they were');
      ok(JSON.stringify(await onWords(page.locator('#pkcKw_b31_aa_content'))) === '["ball","expands"]', 'still shown after the save');
      await page.screenshot({ path: out + 'desktop-keywords.png' });
    }

    // ───────── 🤖 ✂️ ✍️ on every answer box ─────────
    {
      const boxes = (await page.locator('#pkcPrev .pkc-inkey textarea').count()) + (await page.locator('#pkcSide .pkc-card').first().locator('textarea').count());
      ok(boxes === 3 && (await page.locator('.pkc-aibar').count()) === boxes, 'every answer box has its own AI buttons');
      ok(JSON.stringify(await page.locator('#pkcAiBar_b31_ab_content .pkc-ai-btn').evaluateAll(els => els.map(e => e.dataset.mode))) === '["answer","shorten","complete","polish"]', 'Answer, Shorten, Complete and ✨ Polish');
      const calls = () => page.evaluate(() => S.aiCalls);
      const taB = page.locator('#pkcBox_b31_ab_content'), barB = page.locator('#pkcAiBar_b31_ab_content');
      const was = await taB.inputValue();
      // 🤖 Answer: writes THAT part, from the question and the official key
      await page.evaluate(() => { S.aiReply = p => /WRITE: the model answer for part \(b\) ONLY/.test(p) ? '**Answer:** "The ring gains heat from the hot water and expands."' : 'WRONG BOX'; });
      let n = await calls();
      await barB.locator('.pkc-ai-answer').click();
      await page.waitForFunction(() => document.getElementById('pkcBox_b31_ab_content').value.startsWith('The ring gains heat'));
      ok((await taB.inputValue()) === 'The ring gains heat from the hot water and expands.', 'the reply is cleaned of its label, bold and quotes and put in the box');
      ok((await calls()) === n + 1, 'one AI call');
      const prompt = await page.evaluate(() => S.lastPrompt);
      ok(/OFFICIAL answer from the marking scheme/.test(prompt) && /Heat flows from the hot water to the cold ring/.test(prompt), 'the official marking scheme went with it');
      ok(/KEYWORDS[^\n]*"ball"[^\n]*"expands"|KEYWORDS[^\n]*"expands"[^\n]*"ball"/.test(prompt), 'so did the teacher\'s keywords');
      ok(/\(a\) Model answer: The heated metal ball expands\./.test(prompt), 'and what the other boxes already say');
      ok(/It is worth 1 mark/.test(prompt) && /\(b\) Explain\./.test(prompt), 'and the marks and the question');
      ok(/●/.test(await page.locator('#pkcRi_s_2023_31').innerText()) && !(await page.locator('#pkcSaveBtn').isDisabled()), 'it is a draft edit: unsaved until Save');
      ok(/The ring gains heat/.test(await page.locator('#pkcKw_b31_ab_content .pkc-kw-line').innerText()) && (await page.locator('#pkcKw_b31_ab_content .pkc-kw-w.echo, #pkcKw_b31_ab_content .pkc-kw-w.on').count()) === 0, 'the keyword strip follows the new wording, and an exact part (b) borrows no bold from part (a)');
      // ↩ Undo: one step back
      ok(await barB.locator('.pkc-ai-undo').count() === 1, 'Undo appears on the box the AI changed');
      await barB.locator('.pkc-ai-undo').click();
      ok((await taB.inputValue()) === was, 'Undo puts back what was there');
      ok(await barB.locator('.pkc-ai-undo').count() === 0, 'and goes away');
      // ✂️ Shorten: shorter, same keywords
      await page.evaluate(() => { S.aiReply = () => 'Heat flows from the hot water, so the ring expands.'; });
      await barB.locator('.pkc-ai-shorten').click();
      await page.waitForFunction(() => document.getElementById('pkcBox_b31_ab_content').value === 'Heat flows from the hot water, so the ring expands.');
      ok(/SHORTEN the text/.test(await page.evaluate(() => S.lastPrompt)) && (await page.evaluate(() => S.lastMedia)) === 0, 'Shorten sends the text, not the pictures');
      ok(/Shortened ✂️ 13 → 10 words/.test(JSON.stringify(await page.evaluate(() => S.toasts.slice(-1)))), 'and says by how much');
      // too short to shorten: no call at all
      n = await calls();
      await barB.locator('.pkc-ai-shorten').click();
      ok((await calls()) === n && /already short/.test(JSON.stringify(await page.evaluate(() => S.toasts.slice(-1)))), 'a short answer is not sent to be shortened');
      // a shorter text that lost a keyword is refused
      await taB.fill('Heat flows from the hot water to the cold metal ring, and so the metal ring expands and gets bigger.');
      await page.evaluate(() => { S.aiReply = () => 'Heat flows from the hot water to the ring, so it gets bigger.'; });
      n = await calls();
      await barB.locator('.pkc-ai-shorten').click();
      await page.waitForFunction(k => S.aiCalls === k + 1 && !document.querySelector('#pkcAiBar_b31_ab_content .pkc-ai-btn:disabled'), n);
      ok((await taB.inputValue()).endsWith('expands and gets bigger.'), 'a shortening that dropped a keyword is not used');
      ok(/dropped the keyword expands/.test(JSON.stringify(await page.evaluate(() => S.toasts.slice(-1)))), 'and the teacher is told which one');
      // ✍️ Complete: adds, never rewrites — on the paper's own answer box
      const taP = page.locator('#pkcBox_paper_ans'), barP = page.locator('#pkcAiBar_paper_ans');
      await taP.fill('(a) The ball gains heat and');
      await page.evaluate(() => { S.aiReply = p => /COMPLETE the box/.test(p) ? '(a) The ball gains heat and expands, so it cannot pass through the ring.' : 'WRONG'; });
      await barP.locator('.pkc-ai-complete').click();
      await page.waitForFunction(() => /cannot pass through the ring\.$/.test(document.getElementById('pkcBox_paper_ans').value));
      ok((await taP.inputValue()) === '(a) The ball gains heat and expands, so it cannot pass through the ring.', 'the echoed opening is taken off and only the rest is added');
      ok((await page.evaluate(() => api.state.drafts['s_2023_31'].paper.ans)).endsWith('through the ring.'), 'the paper draft took it');
      // ✍️ Complete on rough notes: ONE polished answer built on them, a corrected concept named under the box, Undo gives the notes back
      {
        const rough = 'ball gain heat and expnads. ring stay cold so ball cannot pass';
        await taP.fill(rough);
        await page.evaluate(() => { S.aiReply = p => /COMPULSORY KEY CONCEPTS/.test(p) && /CURRENT TEXT:\nball gain heat and expnads/.test(p)
          ? 'The ball gains heat and expands, while the ring stays cold, so the ball cannot pass through the ring.\nNOTE FOR TEACHER: "expnads" was read as "expands".'
          : 'WRONG'; });
        await barP.locator('.pkc-ai-complete').click();
        await page.waitForFunction(() => document.getElementById('pkcBox_paper_ans').value.startsWith('The ball gains heat and expands, while'));
        ok((await taP.inputValue()) === 'The ball gains heat and expands, while the ring stays cold, so the ball cannot pass through the ring.', 'the typed notes became one polished answer, not notes plus a tacked-on sentence');
        ok(/"expnads" was read as "expands"/.test(await barP.locator('.pkc-ai-note').innerText()), 'the AI\'s note about a corrected concept shows under the box');
        ok(!/NOTE FOR TEACHER/.test(await taP.inputValue()), 'and never goes into the key');
        await barP.locator('.pkc-ai-undo').click();
        ok((await taP.inputValue()) === rough && (await barP.locator('.pkc-ai-note').count()) === 0, 'Undo puts back exactly what was typed, and clears the note');
      }
      // an empty box cannot be completed, and says to use Answer
      await taP.fill('');
      n = await calls();
      await barP.locator('.pkc-ai-complete').click();
      ok((await calls()) === n && /Answer writes it from nothing/.test(JSON.stringify(await page.evaluate(() => S.toasts.slice(-1)))), 'Complete on an empty box makes no call');
      // 🤖 Answer on the paper box of an open-ended question
      await page.evaluate(() => { S.aiReply = p => /answer recorded on the paper for this open-ended question/.test(p) ? '(a) The ball expands.\n(b) Heat flows from the hot water to the ring.' : 'WRONG'; });
      await barP.locator('.pkc-ai-answer').click();
      await page.waitForFunction(() => document.getElementById('pkcBox_paper_ans').value.includes('(b) Heat flows'));
      ok((await taP.inputValue()) === '(a) The ball expands.\n(b) Heat flows from the hot water to the ring.', 'the paper answer is written part by part');
      // the buttons are disabled while their box is being written
      await page.evaluate(() => { S.aiReply = () => 'Heat flows from the hot water to the ring, so the ring expands.'; });
      const pending = page.evaluate(() => pkcAiField('s_2023_31', 'b31_ab|content', 'answer'));
      await page.waitForSelector('#pkcAiBar_b31_ab_content .pkc-ai-answer:disabled');
      ok((await barB.locator('.pkc-ai-btn:disabled').count()) >= 3 && /…/.test(await barB.locator('.pkc-ai-answer').innerText()), 'a busy box disables its buttons and shows which one is working');
      ok((await barP.locator('.pkc-ai-btn:disabled').count()) === 0, 'the other boxes stay usable');
      await pending;
      ok((await taB.inputValue()) === 'Heat flows from the hot water to the ring, so the ring expands.', 'and the answer lands');
      ok(/\d+ calls/.test(await page.locator('.pkc-cost').innerText()), 'every box call is on the meter');
      // a failed call changes nothing
      await page.evaluate(() => { S.aiReply = () => '   '; });
      await barB.locator('.pkc-ai-answer').click();
      await page.waitForFunction(() => /returned nothing/.test(JSON.stringify(S.toasts.slice(-1))));
      ok((await taB.inputValue()) === 'Heat flows from the hot water to the ring, so the ring expands.', 'an empty reply leaves the box alone');
      // save it all: paper and bank
      await page.locator('#pkcSaveBtn').click();
      await page.waitForFunction(() => !document.getElementById('pkcSaveBtn') || document.getElementById('pkcSaveBtn').disabled);
      const last = await page.evaluate(() => S.qsaves[S.qsaves.length - 1]);
      ok(last.id === 'b31' && last.blocks.find(b => b.id === 'b31_ab').content.startsWith('Heat flows from the hot water to the ring') && JSON.stringify(last.answerKeywords) === '{"b31_aa":{"3":true,"4":true,"_exact":true},"b31_ab":{"_exact":true}}', 'the AI\'s text is saved like any other edit and the keywords are untouched');
      ok((await page.evaluate(() => api.world.ppData.questions[3].ans)).startsWith('(a) The ball expands.'), 'the paper answer too');
      // an MCQ: the paper box is told the official option, the explanation box explains
      await page.evaluate(() => pkcSetFilter('all'));
      await page.locator('#pkcRi_s_2023_1').click();
      ok(await page.locator('#pkcAiBar_b1_e_content .pkc-ai-btn').count() >= 3 && await page.locator('#pkcAiBar_paper_ans .pkc-ai-btn').count() >= 3, 'the explanation and the paper answer of an MCQ have the buttons too');
      ok(await page.locator('.pkc-kw').count() === 0, 'an MCQ has no keyword strip');
      await page.evaluate(() => { S.aiReply = p => /N MUST be 2/.test(p) ? 'Option 2 — metal is a good conductor of heat.' : 'WRONG'; });
      await page.locator('#pkcAiBar_paper_ans .pkc-ai-answer').click();
      await page.waitForFunction(() => document.getElementById('pkcBox_paper_ans').value.startsWith('Option 2 — metal is a good'));
      ok((await page.evaluate(() => S.lastMedia)) === 1, 'Answer sends the question\'s picture');
      await page.evaluate(() => { S.aiReply = p => /WRITE: the explanation a student reads/.test(p) ? 'Metal is a good conductor of heat, so heat travels through it fastest.' : 'WRONG'; });
      await page.locator('#pkcAiBar_b1_e_content .pkc-ai-answer').click();
      await page.waitForFunction(() => document.getElementById('pkcBox_b1_e_content').value.startsWith('Metal is a good conductor'));
      ok(true, 'the explanation box is written as an explanation');
      await page.locator('#pkcSaveBtn').click();
      await page.waitForFunction(() => S.qsaves.some(q => q.id === 'b1' && /travels through it fastest/.test(q.blocks.find(b => b.type === 'explanation').content)));
      await page.evaluate(() => { S.aiReply = null; });
      await page.screenshot({ path: out + 'desktop-ai-buttons.png' });
    }

    // ───────── ➕ add an explanation under a model answer, ✨ Polish (v1.478.0) ─────────
    {
      const calls = () => page.evaluate(() => S.aiCalls);
      const lastToast = () => page.evaluate(() => JSON.stringify(S.toasts.slice(-1)));
      // an MCQ that has its explanation offers no ➕
      await page.locator('#pkcRi_s_2023_1').click();
      ok((await page.locator('.pkc-addex-btn').count()) === 0, 'a question whose explanation is there gets no ➕ button');
      // the open-ended question: (a) and (b) have none
      await page.locator('#pkcRi_s_2023_31').click();
      const addTexts = await page.locator('.pkc-addex-btn').evaluateAll(els => els.map(e => e.textContent.trim()));
      ok(JSON.stringify(addTexts) === '["➕ Add explanation for (a)","➕ Add explanation for (b)"]', 'one ➕ under each part with no explanation: ' + JSON.stringify(addTexts));
      // add for (b), then take it away again
      await page.locator('.pkc-addex-btn').nth(1).click();
      ok((await page.locator('.pkc-ex-new textarea').count()) === 1 && (await page.locator('.pkc-addex-btn').count()) === 1, 'the box appears in place and (b)\'s ➕ goes');
      ok(/\(b\)/.test(await page.locator('.pkc-ex-new .pkc-keyblk-h').innerText()), 'it is filed under part (b)');
      const order = await page.evaluate(() => api.state.drafts['s_2023_31'].bank.blocks.map(b => b.type + (b.part ? ':' + b.part : '')));
      ok(order[order.length - 1] === 'explanation' && order[order.length - 2] === 'plainanswer:b', 'it sits right after the answer it explains, with no part field of its own: ' + order.join(' '));
      ok((await page.locator('.pkc-ex-new .pkc-ai-btn').count()) === 4, 'the new box has the same AI buttons');
      ok(await page.evaluate(() => document.activeElement && document.activeElement.closest('.pkc-ex-new') != null), 'and the cursor is in it');
      ok(await page.locator('#pkcSaveBtn').isDisabled(), 'an empty new box is not an unsaved change');
      await page.locator('.pkc-ex-rm').click();
      ok((await page.locator('.pkc-ex-new').count()) === 0 && (await page.locator('.pkc-addex-btn').count()) === 2, '🗑 Remove takes it away and the ➕ comes back');
      // add again and write it
      await page.locator('.pkc-addex-btn').nth(1).click();
      const exId = await page.locator('.pkc-ex-new textarea').getAttribute('id');
      const exTa = page.locator('#' + exId);
      const exKey = exId.replace(/^pkcBox_/, '').replace(/_content$/, '');
      const rough = 'when the ring is heated it gain heat and expand so the ball can passes through it';
      await exTa.fill(rough);
      ok(!(await page.locator('#pkcSaveBtn').isDisabled()), 'typing in it is an unsaved change');
      // ✨ Polish: grammar only
      const bar = page.locator('#' + exId.replace(/^pkcBox_/, 'pkcAiBar_'));
      const polished = 'When the ring is heated, it gains heat and expands, so the ball can pass through it.';
      await page.evaluate(p => { S.aiReply = q => /POLISH the text under CURRENT TEXT/.test(q) && /Do NOT add any new point/.test(q) ? p : 'WRONG'; }, polished);
      let n = await calls();
      await bar.locator('.pkc-ai-polish').click();
      await page.waitForFunction(id => document.getElementById(id).value.startsWith('When the ring is heated,'), exId);
      ok((await exTa.inputValue()) === polished && (await calls()) === n + 1, 'Polish fixes the grammar in one call');
      ok((await page.evaluate(() => S.lastMedia)) === 0, 'Polish sends no pictures');
      ok(/Polished ✨/.test(await lastToast()), 'and says so');
      await bar.locator('.pkc-ai-undo').click();
      ok((await exTa.inputValue()) === rough, 'Undo puts back exactly what was typed');
      // a polish that adds a point is refused
      await page.evaluate(() => { S.aiReply = () => 'When the ring is heated, it gains heat and expands because its particles vibrate faster and move further apart from one another, so the gap in the ring becomes larger and the ball can pass through it easily.'; });
      await bar.locator('.pkc-ai-polish').click();
      await page.waitForFunction(() => /much longer|new words/.test(JSON.stringify(S.toasts.slice(-1))));
      ok((await exTa.inputValue()) === rough, 'a polish that grew the answer is refused, and the box keeps what was typed');
      // the paper box and the model answer boxes have Polish too
      ok((await page.locator('#pkcAiBar_paper_ans .pkc-ai-polish').count()) === 1 && (await page.locator('#pkcAiBar_b31_aa_content .pkc-ai-polish').count()) === 1, 'Polish sits on the paper answer and every model answer too');
      // an empty box: no call, nothing harmful
      await page.locator('.pkc-addex-btn').first().click();
      const emptyBar = page.locator('.pkc-ex-new').first().locator('.pkc-aibar');
      n = await calls();
      await emptyBar.locator('.pkc-ai-polish').click();
      ok((await calls()) === n && /nothing to polish/.test(await lastToast()), 'Polish on an empty box makes no call');
      // polish again for real and save: the empty (a) box is dropped, (b)'s is saved in place
      await page.evaluate(p => { S.aiReply = () => p; }, polished);
      await bar.locator('.pkc-ai-polish').click();
      await page.waitForFunction(id => document.getElementById(id).value.startsWith('When the ring is heated,'), exId);
      const nHist = await page.evaluate(() => S.history.length);
      await page.locator('#pkcSaveBtn').click();
      await page.waitForFunction(() => !document.getElementById('pkcSaveBtn') || document.getElementById('pkcSaveBtn').disabled);
      const saved = await page.evaluate(() => S.qsaves[S.qsaves.length - 1]);
      const types = saved.blocks.map(b => b.type);
      const ex = saved.blocks.filter(b => b.type === 'explanation');
      ok(saved.id === 'b31' && ex.length === 1 && ex[0].content.includes('When the ring is heated, it gains heat and expands') && types[types.length - 1] === 'explanation' && saved.blocks[types.length - 2].id === 'b31_ab' && !ex[0].part, 'the explanation is saved right after (b)\'s answer, and the empty (a) box is not saved: ' + types.join(' '));
      ok((await page.evaluate(() => S.history.length)) === nHist + 1, 'with a before-copy filed first');
      ok((await page.locator('.pkc-ex-new').count()) === 0 && (await page.locator('.pkc-addex-btn').count()) === 1, 'after the save it is an ordinary explanation, and only (a) still offers ➕');
      ok(exKey.length > 0, 'box key ' + exKey);
      await page.evaluate(() => { S.aiReply = null; });
      await page.screenshot({ path: out + 'desktop-add-explanation.png' });
    }

    // the topic view: scope by topic
    await page.selectOption('.pkc-scope', { label: 'Light' });
    await page.evaluate(() => pkcSetFilter('all'));
    const lightIds = await page.locator('#pkcRail .pkc-ri').evaluateAll(els => els.map(e => e.id));
    ok(lightIds.length === 2 && lightIds.includes('pkcRi_s_2023_3') && lightIds.includes('pkcRi_s_2022_5'), 'topic scope lists exactly the topic\'s questions');
    // edit the bank topic from the topic view
    await page.locator('#pkcRi_s_2023_3').click();
    await page.locator('#pkcSide select').filter({ has: page.locator('option', { hasText: '— no topic —' }) }).nth(1).selectOption('Heat');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => S.qsaves.some(q => q.id === 'b3' && q.topic === 'Heat'));
    ok(true, 'bank topic edited from the topic view');

    // ✍️ / 🔘 by question type in a topic, whatever the year (v1.472.0)
    await page.evaluate(() => { pkcSetScope('all'); pkcOpen('topic', 'Heat'); pkcSetFilter('all'); });
    const heat = await page.locator('#pkcRail .pkc-ri').evaluateAll(els => els.map(e => e.id.replace('pkcRi_', '')));
    ok(heat[0] === 's_2023_31' && heat.length === 4, 'topic list: open-ended first, then the MCQs (' + heat.join(',') + ')');
    const heads = await page.locator('#pkcRail .pkc-rail-k').allInnerTexts();
    ok(heads.length === 2 && /Open-ended/.test(heads[0]) && /MCQ/.test(heads[1]), 'the rail has an Open-ended and an MCQ heading');
    const chips = await page.locator('.pkc-kind').allInnerTexts();
    ok(/All types\s*4/.test(chips[0]) && /Open-ended\s*1/.test(chips[1]) && /MCQ\s*3/.test(chips[2]), 'type chips carry their counts: ' + chips.join(' | '));
    await page.locator('.pkc-kind[data-kind="oeq"]').click();
    const oe = await page.locator('#pkcRail .pkc-ri').evaluateAll(els => els.map(e => e.id));
    ok(oe.length === 1 && oe[0] === 'pkcRi_s_2023_31', 'Open-ended shows only the open-ended questions');
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) === 'pkcRi_s_2023_31', 'choosing a type selects a question of that type');
    ok(/1 of 1/.test(await page.locator('.pkc-nav-pos').innerText()), 'Previous/Next count only the chosen type');
    ok(/Open-ended/.test(await page.locator('.pkc-qkind').innerText()), 'the question says its type');
    await page.locator('.pkc-kind[data-kind="mcq"]').click();
    const mc = await page.locator('#pkcRail .pkc-ri').evaluateAll(els => els.map(e => e.id.replace('pkcRi_', '')));
    ok(mc.length === 3 && !mc.includes('s_2023_31'), 'MCQ shows only the MCQs');
    await page.screenshot({ path: out + 'desktop-topic-by-type.png' });
    await page.evaluate(() => pkcSetKind('all'));

    // keyboard: → moves, but never while typing
    await page.evaluate(() => pkcSetScope('all'));
    const first = await page.locator('.pkc-ri.sel').getAttribute('id');
    await page.locator('#pkcMain').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ArrowRight');
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) !== first, '→ goes to the next question');
    await page.locator('#pkcSide textarea').first().focus();
    const sel2 = await page.locator('.pkc-ri.sel').getAttribute('id');
    await page.keyboard.press('ArrowRight');
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) === sel2, '→ inside a box moves the caret, not the question');

    // block editor round trip, and close
    await page.locator('#pkcRi_s_2023_1').click();
    await page.locator('button', { hasText: 'Edit the question itself' }).click();
    ok(JSON.stringify(await page.evaluate(() => S.edited)) === '["b1","s_2023_1"]', 'opens the bank question in the block editor');
    ok(!(await page.locator('#pkcOverlay.show').count()), 'checker closes for the editor');
    ok(!f.errors.length, 'no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── 🧩 the question's interactive app ─────────
  {
    const f = await fixture(1360), page = f.page;
    const APP = '<div id="app">Spring lab</div><script>document.getElementById("app").dataset.ran = "yes";</script>';
    await page.evaluate(html => {
      const b1 = api.world.questionBank.find(q => q.id === 'b1');
      b1.blocks.push({ id: 'b1_w', type: 'widget', html, title: 'Spring lab', height: 320 });
    }, APP);
    await page.evaluate(() => pkcOpen('all', '', 's_2023_1'));
    await page.waitForSelector('#pkcOverlay.show #pkcRi_s_2023_1.sel');
    ok(await page.locator('#pkcRi_s_2023_1 .pkc-ri-app').count() === 1, 'the list marks a question that has an app');
    ok(await page.locator('#pkcRi_s_2023_2 .pkc-ri-app').count() === 0, 'and not one without');
    // LEFT: the app runs under the question, in the sandboxed student frame
    const frame = page.locator('#pkcMain #pkcAppLive iframe.question-app-frame');
    ok(await frame.count() === 1, 'the app runs under the question');
    ok((await frame.getAttribute('sandbox')) === 'allow-scripts', 'in the same sandbox students get');
    ok((await frame.getAttribute('srcdoc')).includes('Content-Security-Policy'), 'with the network shut off');
    ok((await frame.evaluate(el => el.getBoundingClientRect().height)) > 300, 'at the app\'s own height');
    const box = await page.evaluate(() => ({ q: document.getElementById('pkcPrev').getBoundingClientRect().top, a: document.getElementById('pkcAppLive').getBoundingClientRect().top }));
    ok(box.q < box.a, 'the question stays first, the app comes under it');
    await page.waitForFunction(() => { const fr = document.querySelector('#pkcAppLive iframe'); try { return fr.contentDocument && fr.contentDocument.getElementById('app') && fr.contentDocument.getElementById('app').dataset.ran === 'yes'; } catch (e) { return false; } }).catch(() => {});
    // RIGHT: the code, editable, with its status
    const code = page.locator('#pkcAppCode_b1_w');
    ok((await code.inputValue()) === APP, 'the code box holds the app\'s code');
    ok(/No QR link yet/.test(await page.locator('#pkcAppState_b1_w').innerText()), 'says the QR link is made on save');
    const sideOrder = await page.evaluate(() => [...document.querySelectorAll('#pkcSide .pkc-card h3')].map(h => h.textContent.trim().slice(0, 24)));
    ok(sideOrder[0].includes('Answer keys') && sideOrder[1].includes('Interactive app'), 'app card comes straight after the keys: ' + sideOrder.join(' | '));
    await code.fill('<p id="v2">Version two</p>');
    ok(!(await page.locator('#pkcSaveBtn').isDisabled()), 'an edit can be saved');
    await page.waitForFunction(() => (document.querySelector('#pkcAppLive iframe')?.getAttribute('srcdoc') || '').includes('Version two'));
    ok(true, 'the live window follows the code');
    await page.locator('#pkcSide input[maxlength="120"]').fill('Spring lab 2');
    ok((await page.locator('.pkc-app-live-t').innerText()).includes('Spring lab 2'), 'the title follows too');
    await page.locator('#pkcSide input[type=number][min="240"]').fill('600');
    await page.locator('#pkcSide input[type=number][min="240"]').dispatchEvent('change');
    ok((await page.locator('#pkcAppLive iframe').evaluate(el => el.getBoundingClientRect().height)) > 590, 'and the window height');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => S.qsaves.some(q => q.id === 'b1'));
    const saved = await page.evaluate(() => { const q = S.qsaves.filter(q => q.id === 'b1').pop(); return { w: q.blocks.find(b => b.type === 'widget'), n: q.blocks.length, hist: S.history.length && S.history[S.history.length - 1].afterQsaves === S.qsaves.length - 1 }; });
    ok(saved.w.html === '<p id="v2">Version two</p>' && saved.w.title === 'Spring lab 2' && saved.w.height === 600, 'saved on the bank question\'s own app block');
    ok(saved.n === 5, 'nothing else added or lost');
    ok(saved.hist, 'the before-copy is filed first');
    // a question with NO app: paste one in
    await page.locator('#pkcRi_s_2023_2').click();
    ok((await page.locator('#pkcAppLive .pkc-app-none').count()) === 1, 'no app yet says so under the question');
    const empty = page.locator('#pkcAppCode_new');
    ok(await empty.count() === 1, 'and offers an empty code box');
    await empty.fill('<button id="go">Go</button>');
    await page.waitForSelector('#pkcAppLive iframe.question-app-frame');
    ok(true, 'pasted code runs at once');
    await page.waitForFunction(() => document.querySelector('#pkcRi_s_2023_2 .pkc-ri-app'));
    ok(true, 'the list picks up the new app');
    await empty.fill('');
    await page.waitForFunction(() => !document.querySelector('#pkcAppLive iframe'));
    ok((await page.evaluate(() => api.state.drafts.s_2023_2.bank.blocks.filter(b => b.type === 'widget').length)) === 0, 'emptied again, the added block goes away');
    await empty.fill('<button id="go">Go</button>');
    await page.waitForSelector('#pkcAppLive iframe.question-app-frame');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => S.qsaves.some(q => q.id === 'b2'));
    const made = await page.evaluate(() => S.qsaves.filter(q => q.id === 'b2').pop().blocks.filter(b => b.type === 'widget'));
    ok(made.length === 1 && made[0].html === '<button id="go">Go</button>' && made[0].title === 'Explore this question' && made[0].id, 'saved as a new app block, the editor\'s defaults');
    ok(await page.locator('#pkcSide .pkc-app-one').count() === 1, 'after saving it is edited like any app');
    // remove it again
    await page.locator('#pkcSide button', { hasText: 'Remove app' }).click();
    ok(await page.locator('#pkcAppLive iframe').count() === 0, 'remove takes it off the preview');
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(() => { const q = S.qsaves.filter(q => q.id === 'b2').pop(); return q && !q.blocks.some(b => b.type === 'widget'); });
    ok(true, 'and off the question on save');
    // import a file
    await page.locator('#pkcAppCode_new').waitFor();
    await page.setInputFiles('#pkcSide .pkc-app-file input', { name: 'lab.html', mimeType: 'text/html', buffer: Buffer.from('<!doctype html><html><body><canvas id="c"></canvas></body></html>') });
    await page.waitForFunction(() => (document.querySelector('#pkcAppLive iframe')?.getAttribute('srcdoc') || '').includes('canvas id="c"'));
    ok((await page.locator('#pkcAppCode_new').inputValue()).includes('<canvas id="c">'), 'an imported .html file goes into the box and runs');
    // the keyboard still walks the list from the app, and never while typing code
    await page.locator('#pkcAppCode_new').focus();
    const sel = await page.locator('.pkc-ri.sel').getAttribute('id');
    await page.keyboard.press('ArrowRight');
    ok((await page.locator('.pkc-ri.sel').getAttribute('id')) === sel, '→ in the code box moves the caret, not the question');
    await page.screenshot({ path: out + 'desktop-app.png' });
    ok(!f.errors.length, 'app: no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── 📸 copy exported question screenshot (v1.479.0) ─────────
  if (!h2c) console.warn('📸 question screenshot: skipped — set HTML2CANVAS to html2canvas@1.4.1/dist/html2canvas.min.js');
  else {
    // Solid-colour PNGs, made here so the test needs nothing else.
    const zlib = await import('node:zlib');
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
    const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const png = (w, h, rgb) => {
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
      const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
      return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
    };
    const blue = png(60, 40, [0, 0, 255]), green = png(60, 40, [0, 200, 0]);
    const routes = (u, route) => {
      if (u.hostname === 'cdn.jsdelivr.net' && /html2canvas/.test(u.pathname)) return route.fulfill({ contentType: 'text/javascript', body: h2c });
      // a question picture on another origin that sends NO CORS headers…
      if (u.hostname === 'pics.test') return route.fulfill({ contentType: 'image/png', body: blue });
      // …so it can only come in through the image proxy, which does
      if (u.hostname === 'wsrv.nl') return /dead\.test/.test(u.search)
        ? route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: 'gone' })
        : route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: blue });
      if (u.hostname === 'cors.test') return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: green });
      if (u.hostname === 'dead.test') return route.fulfill({ status: 404, body: 'gone' });
      return null;
    };
    // buildWorksheetHtml stands in for the exported paper: the question's text
    // and pictures, a results table far below the fold, then its answer key
    // (orange model answers, v1.481.0), plus the things the picture must leave
    // out (worksheet header, app QR, an explanation), all magenta so a single
    // pixel of them is caught.
    const extra = String.raw`
function _printFontLinksHtml() { return ''; }
function buildWorksheetHtml(sel, title, o) {
  S.shotCalls = (S.shotCalls || 0) + 1; S.shotQ = clone(sel); S.shotOpts = clone(o);
  const q = sel[0];
  const num = o && o.paper && o.paper.numbers ? o.paper.numbers[q.id] : '';
  const body = q.blocks.map(b => b.type === 'image' ? '<div class="print-text-block"><img src="' + b.url + '" style="display:block;width:300px;height:160px"></div>'
    : (b.type === 'widget' || b.type === 'explanation') ? '<div style="height:60px;background:#ff00ff">LEAK</div>'
    : '<p>' + stripHtml(b.content || '') + '</p>').join('');
  return '<div class="print-question-chunk" data-qid="' + q.id + '"><div class="print-worksheet-header" style="height:80px;background:#ff00ff">HEADER</div>'
    + (num ? '<p class="shot-num">Question ' + num + '</p>' : '') + body
    + '<div style="height:1700px"></div><table style="width:100%;border-collapse:collapse"><tr><td style="background:#d00000;height:60px;color:#fff">Mass 7.5 g</td></tr></table></div>'
    + '<div class="print-question-page print-answer-key-page"><h2>Answer Key</h2><div class="print-ak-question"><h4>Question ' + num + '</h4>'
    + q.blocks.filter(b => b.type === 'plainanswer' || b.type === 'mcq').map(b => '<div class="shot-ans" style="background:#ff8800;height:50px">' + escapeHtml(stripHtml(b.content || '') || 'Option') + '</div>').join('')
    + '</div></div>';
}
`;
    const f = await fixture(1360, 900, { clipboard: true, routes, extra: shotKit + extra });
    const page = f.page;
    await page.evaluate(() => {
      const b31 = api.world.questionBank.find(q => q.id === 'b31');
      b31.blocks.splice(1, 0,
        { id: 'b31_img1', type: 'image', url: 'https://pics.test/fig.png' },
        { id: 'b31_img2', type: 'image', url: 'https://cors.test/fig.png' });
      b31.blocks.push({ id: 'b31_w', type: 'widget', html: '<p>app</p>', title: 'Lab', height: 480 });
      api.world.questionBank.find(q => q.id === 'b2').blocks.find(b => b.type === 'image').url = 'https://dead.test/fig.png';
    });
    await page.evaluate(() => pkcOpen('year', '2023'));
    await page.locator('#pkcRi_s_2023_31').click();
    const btn = page.locator('#pkcAppCard #pkcShotBtn');
    ok(await btn.count() === 1, 'the 📸 button sits in the 🧩 Interactive app card on the right');
    ok(/Copy exported question screenshot/.test(await btn.innerText()), 'it says what it does');
    await btn.click();
    await page.waitForFunction(() => /Copied/.test(document.getElementById('pkcShotNote')?.textContent || ''), null, { timeout: 60000 });
    const sent = await page.evaluate(() => ({ q: S.shotQ, o: S.shotOpts, frame: !!document.getElementById('pkcShotFrame') }));
    ok(sent.q.length === 1 && sent.q[0].id === 'b31', 'one question, the one on screen');
    ok(!sent.q[0].blocks.some(b => b.type === 'widget' || b.type === 'explanation'), 'no app block and no explanation go into the picture');
    ok(sent.o.answerKeyExtras === false && sent.o.paper && sent.o.paper.numbers.b31 === '31', 'printed with the paper\'s own number, no key extras');
    ok(!sent.frame, 'the hidden frame is gone afterwards');
    const pic = await page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const blob = await items[0].getType('image/png');
      const bm = await createImageBitmap(blob);
      const cv = document.createElement('canvas'); cv.width = bm.width; cv.height = bm.height;
      const cx = cv.getContext('2d'); cx.drawImage(bm, 0, 0);
      const d = cx.getImageData(0, 0, cv.width, cv.height).data;
      let blue = 0, green = 0, magenta = 0, redLow = 0, redHigh = 0, orange = 0, orangeTop = cv.height, redTop = cv.height;
      for (let y = 0; y < cv.height; y += 3) for (let x = 0; x < cv.width; x += 3) {
        const i = (y * cv.width + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
        if (b > 200 && r < 40 && g < 40) blue++;
        if (g > 160 && r < 40 && b < 40) green++;
        if (r > 200 && b > 200 && g < 60) magenta++;
        if (r > 180 && g < 30 && b < 30) { if (y > cv.height * 0.7) redLow++; else redHigh++; redTop = Math.min(redTop, y); }
        if (r > 230 && g > 110 && g < 160 && b < 40) { orange++; orangeTop = Math.min(orangeTop, y); }
      }
      return { types: items[0].types, w: cv.width, h: cv.height, blue, green, magenta, redLow, redHigh, orange, orangeTop, redTop };
    });
    ok(pic.types.includes('image/png'), 'a PNG is on the clipboard');
    ok(pic.w >= 2000 && pic.w <= 2400, 'sharp: about 2,200 px across (' + pic.w + ')');
    ok(pic.h > 5400, 'the whole question top to bottom, far past the screen (' + pic.h + ' px tall)');
    ok(pic.blue > 500, 'the picture with no CORS headers is IN the copy (through the proxy)');
    ok(pic.green > 500, 'the picture with CORS headers is in the copy');
    ok(pic.redLow > 500 && pic.redHigh === 0, 'the results table far below the fold is in the copy');
    ok(pic.orange > 500 && pic.orangeTop > pic.redTop, 'the model answers are in the copy, under the question (v1.481.0)');
    ok(pic.magenta === 0, 'no worksheet header, explanation or app QR in the copy');
    const note = await page.locator('#pkcShotNote').innerText();
    ok(/Copied \(\d[\d,]* × \d[\d,]* px\)/.test(note) && /Ctrl\+V/.test(note), 'the note says it copied, how big, and how to paste');
    ok((await page.evaluate(() => S.toasts.at(-1)))[1] === 'success', 'a green toast too');
    await page.screenshot({ path: out + 'desktop-shot.png' });
    // pressing again copies the same picture at once
    await page.evaluate(() => navigator.clipboard.writeText('x'));
    await page.locator('#pkcShotBtn').click();
    await page.waitForFunction(async () => (await navigator.clipboard.read())[0].types.includes('image/png'));
    ok((await page.evaluate(() => S.shotCalls)) === 1, 'a second press reuses the picture, no new layout');
    // a browser that refuses the clipboard gets a download instead
    await page.evaluate(() => { window._realWrite = navigator.clipboard.write.bind(navigator.clipboard); navigator.clipboard.write = () => Promise.reject(new Error('Write permission denied.')); });
    await page.locator('#pkcRi_s_2023_1').click();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#pkcShotBtn').click()]);
    ok(dl.suggestedFilename() === 'PSLE-2023-BookletA-Q1.png', 'download fallback, named after the paper question (' + dl.suggestedFilename() + ')');
    await page.waitForFunction(() => /downloads/.test(document.getElementById('pkcShotNote')?.textContent || ''));
    ok(/would not put a picture on the clipboard/.test(await page.locator('#pkcShotNote').innerText()), 'and the note says why');
    // a picture nobody can read is SAID, not silently blank
    await page.evaluate(() => { navigator.clipboard.write = window._realWrite; });
    await page.locator('#pkcRi_s_2023_2').click();
    await page.locator('#pkcShotBtn').click();
    await page.waitForFunction(() => /Copied/.test(document.getElementById('pkcShotNote')?.textContent || ''), null, { timeout: 60000 });
    ok(/1 picture could not be read/.test(await page.locator('#pkcShotNote').innerText()), 'a picture that could not be read is named in the note');
    // limits: a very tall question scales down to stay a valid canvas
    const sc = await page.evaluate(() => [_pkcShotScale(740, 2000), _pkcShotScale(740, 12000), _pkcShotScale(740, 40000)]);
    ok(sc[0] === 3 && sc[1] < 3 && sc[1] * 12000 <= 16000 && sc[2] >= 0.4, 'canvas limits respected (' + sc.map(x => x.toFixed(2)).join(', ') + ')');
    ok(!f.errors.filter(e => !/Failed to load resource|CORS|Access-Control|net::ERR/.test(e)).length, 'shot: no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── 📏 each part's marks beside its model answer (v1.480.0) ─────────
  {
    const f = await fixture(1400, 1000), page = f.page;
    await page.evaluate(() => pkcOpen('year', '2023'));
    await page.waitForSelector('#pkcOverlay.show #pkcRail .pkc-ri');
    await page.locator('#pkcRi_s_2023_31').click();
    await page.waitForSelector('#pkcPmSum');
    const boxA = page.locator('#pkcPrev [data-pkc-pm="a"] input'), boxB = page.locator('#pkcPrev [data-pkc-pm="b"] input');
    ok(await boxA.count() === 1 && await boxB.count() === 1, 'marks: one box beside each part\'s model answer');
    ok(await page.locator('#pkcPrev .pkc-keyblk-h', { hasText: 'Model answer' }).first().locator('[data-pkc-pm="a"]').count() === 1, 'marks: the box is on the part\'s Model answer heading');
    ok(/marks not set/.test(await page.locator('#pkcPrev [data-pkc-pm="a"]').innerText()), 'marks: a part with none says not set');
    const sum = () => page.locator('#pkcPmSum').innerText();
    ok(/No part has marks yet/.test(await sum()), 'marks: the strip says no part has marks');
    ok(/2 more marks sit on a block/.test(await sum()), 'marks: stray marks on answer boxes are named');
    const savesBefore = await page.evaluate(() => S.qsaves.length);
    await boxA.fill('1');
    ok(/1 part still needs marks/.test(await sum()), 'marks: one part set, one to go');
    ok(await page.locator('#pkcPaperMarks').inputValue() === '2', 'marks: the paper total is not shrunk by the first part typed');
    await boxB.fill('2');
    ok(/parts add up to 3, but the paper says 2/.test(await sum()), 'marks: a total that disagrees is flagged, not overwritten');
    ok(await page.locator('#pkcPaperMarks').inputValue() === '2', 'marks: the hand-set paper total is left alone');
    await page.locator('#pkcPmSum button', { hasText: 'Make the paper 3' }).click();
    ok(await page.locator('#pkcPaperMarks').inputValue() === '3', 'marks: one press makes the paper agree');
    ok(/3 marks/.test(await page.locator('#pkcQMarks').innerText()), 'marks: the header total follows');
    ok(/✓ The parts add up to 3, the same as the paper/.test(await sum()), 'marks: then it says they agree');
    await boxB.fill('1');
    ok(await page.locator('#pkcPaperMarks').inputValue() === '2', 'marks: while they agreed, the paper follows the parts');
    ok(/✓ The parts add up to 2/.test(await sum()), 'marks: still agree');
    await boxB.fill('12');
    ok(await page.locator('#pkcPrev [data-pkc-pm="b"].bad').count() === 1, 'marks: 12 is refused (whole numbers 1 to 10)');
    ok(await page.locator('#pkcPaperMarks').inputValue() === '2', 'marks: a refused number changes nothing');
    await boxB.fill('1');
    ok(await page.locator('#pkcPrev [data-pkc-pm="b"].bad').count() === 0, 'marks: a good number clears the warning');
    ok((await page.evaluate(() => S.qsaves.length)) === savesBefore, 'marks: nothing is saved by typing');
    ok(!(await page.locator('#pkcSaveBtn').isDisabled()), 'marks: Save is offered');
    await page.screenshot({ path: out + 'part-marks.png', fullPage: false });
    await page.locator('#pkcSaveBtn').click();
    await page.waitForFunction(n => S.qsaves.length > n, savesBefore);
    const saved = await page.evaluate(() => { const q = S.qsaves[S.qsaves.length - 1]; const m = {}; q.blocks.forEach(b => { if (b.marks != null) m[b.id] = b.marks; }); return m; });
    ok(JSON.stringify(saved) === '{"b31_pa":1,"b31_pb":1}', 'marks: saved on each part\'s wording, strays taken off: ' + JSON.stringify(saved));
    const order = await page.evaluate(() => { const h = S.history[S.history.length - 1]; return h && h.afterQsaves === S.qsaves.length - 1 && h.data.actions[0].kind === 'answer-key-checker'; });
    ok(order, 'marks: the before-copy is filed before the bank question is saved');
    ok(await page.evaluate(() => api.world.ppData.questions.find(q => q.id === 's_2023_31').marks) === 2, 'marks: the paper record keeps the parts\' sum');
    ok(await boxA.inputValue() === '1' && await boxB.inputValue() === '1', 'marks: the boxes show the saved marks after Save');
    // an MCQ's marks are fixed: shown, not editable
    await page.locator('#pkcRi_s_2023_1').click();
    await page.waitForSelector('#pkcPrev .pkc-pm.fixed');
    { const t = await page.locator('#pkcPrev .pkc-pm.fixed').innerText(); ok(/2 marks\s*·\s*MCQ, fixed/i.test(t), 'marks: an MCQ shows its fixed marks: ' + t); }
    ok(await page.locator('#pkcPrev .pkc-pm-in').count() === 0 && await page.locator('#pkcPmSum').count() === 0, 'marks: no box and no strip on an MCQ');
    ok(!f.errors.length, 'marks: no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── 📏 a question with no (a)/(b): every shape gets its marks box (v1.486.0) ─────────
  {
    const stem = (p, x) => [
      Object.assign({ id: p + '_t1', type: 'text', content: '<p>Wenhao went for a swim. When he came out of the water, he felt cold.</p>' }, x || {}),
      Object.assign({ id: p + '_i1', type: 'image', url: 'https://img.test/a.png' }, x || {}),
      Object.assign({ id: p + '_t2', type: 'text', content: '<p>At that moment, a strong wind blew, and he felt even colder.</p>' }, x || {}),
      Object.assign({ id: p + '_i2', type: 'image', url: 'https://img.test/b.png' }, x || {}) ];
    const extra = `
      const stem = ${stem.toString()};
      // the "[2]" typed into the wording, as imported past-paper questions arrive
      questionBank.push({ id: 'b38', qno: 38, title: 'Wind', topic: 'Heat', blocks: stem('b38').concat([
        { id: 'b38_t3', type: 'text', content: '<p>Explain why he felt even colder when a strong wind blew. [2]</p>' },
        { id: 'b38_a', type: 'plainanswer', content: 'The wind increased the rate of evaporation.' } ]) });
      // every block ticked "not part of any part" on a question with no parts
      questionBank.push({ id: 'b39', qno: 39, title: 'Wind again', topic: 'Heat', blocks: stem('b39', { part: '-' }).concat([
        { id: 'b39_t3', type: 'text', part: '-', content: '<p>Explain why he felt even colder.</p>' },
        { id: 'b39_a', type: 'plainanswer', part: '-', content: 'Faster evaporation.' } ]) });
      ppData.questions.push({ id: 's_2023_38', year: '2023', n: 38, bk: 'B', marks: 2, topic: 'Heat', type: 'recall', title: 'Wind', ans: '' });
      ppData.questions.push({ id: 's_2023_39', year: '2023', n: 39, bk: 'B', marks: 0, topic: 'Heat', type: 'recall', title: 'Wind again', ans: '' });
      paperMap.s_2023_38 = 'b38'; paperMap.s_2023_39 = 'b39';
      window.handleImgError = function () {};
    `;
    const f = await fixture(1360, 900, { extra }), page = f.page;
    await page.evaluate(() => pkcOpen('all'));
    await page.waitForSelector('#pkcOverlay.show #pkcRail .pkc-ri');
    await page.locator('#pkcRi_s_2023_38').click();
    await page.waitForSelector('#pkcPrev .pkc-pm-in');
    ok(await page.locator('#pkcPrev .pkc-pm-in').inputValue() === '2', 'no parts: a [2] typed in the wording shows in the box');
    ok(/add up to 2, the same as the paper/.test(await page.locator('#pkcPmSum').innerText()), 'no parts: the typed [2] counts in the total');
    await page.locator('#pkcPrev .pkc-pm-in').fill('3');
    { const t = await page.evaluate(() => api.state.drafts.s_2023_38.bank.blocks.find(b => b.id === 'b38_t3')); ok(t.marks === 3 && !/\[2\]/.test(t.content), 'no parts: the box sets the field and the typed [2] goes: ' + JSON.stringify(t)); }
    await page.locator('#pkcRi_s_2023_39').click();
    await page.waitForSelector('#pkcPrev .pkc-keyblk');
    ok(await page.locator('#pkcPrev .pkc-pm-in').count() === 1, 'no parts, all unfiled: the model answer still has a marks box');
    await page.locator('#pkcPrev .pkc-pm-in').fill('2');
    ok(await page.evaluate(() => api.state.drafts.s_2023_39.bank.blocks.find(b => b.id === 'b39_t3').marks) === 2, 'no parts, all unfiled: marks go on the wording before the answer');
    await page.screenshot({ path: out + 'desktop-no-parts-marks.png' });
    ok(!f.errors.length, 'no parts: no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── ✍️ annotation questions: the answer screenshot IS the key (v1.483.0) ─────────
  {
    const extra = `
      questionBank.push({ id: 'b32', qno: 32, title: 'Seed dispersal', topic: 'Plant Systems', annotation: true, blocks: [
        { id: 'b32_t', type: 'text', content: '<p>Tick the box under the fruit dispersed by splitting.</p>' },
        { id: 'b32_i', type: 'image', url: 'https://img.test/seeds.png', answerImg: 'https://img.test/seeds-key.png', answerKey: '' } ] });
      questionBank.push({ id: 'b33', qno: 33, title: 'Label the bulb', topic: 'Light', annotation: true, blocks: [
        { id: 'b33_t', type: 'text', content: '<p>Label the bulb.</p>' },
        { id: 'b33_i', type: 'image', url: 'https://img.test/bulb.png' } ] });
      ppData.questions.push({ id: 's_2023_33', year: '2023', n: 33, bk: 'B', marks: 1, topic: 'Light', type: 'recall', title: 'Label the bulb', ans: '' });
      // ✍️📏 v1.484.0: (a) answered on a table picture, (b) in words
      questionBank.push({ id: 'b34', qno: 34, title: 'Evaporation', topic: 'Water', annotation: true, blocks: [
        { id: 'b34_ta', type: 'text', part: 'a', content: '<p>(a) Complete the table below with X, Y and Z.</p>' },
        { id: 'b34_i', type: 'image', url: 'https://img.test/table.png', answerImg: 'https://img.test/table-key.png' },
        { id: 'b34_tb', type: 'text', part: 'b', content: '<p>(b) Explain why Z evaporated fastest.</p>' },
        { id: 'b34_ab', type: 'plainanswer', content: 'Z had the largest exposed surface area.' } ] });
      ppData.questions.push({ id: 's_2023_32', year: '2023', n: 32, bk: 'B', marks: 1, topic: 'Plant Systems', type: 'recall', title: 'Seed dispersal', ans: '' });
      ppData.questions.push({ id: 's_2023_34', year: '2023', n: 34, bk: 'B', marks: 3, topic: 'Water', type: 'recall', title: 'Evaporation', ans: '' });
      paperMap.s_2023_32 = 'b32'; paperMap.s_2023_33 = 'b33'; paperMap.s_2023_34 = 'b34';
      window.handleImgError = function () {};   // the app's own is global; the pictures do not load here
    `;
    const f = await fixture(1360, 900, { extra }), page = f.page;
    await page.evaluate(() => pkcOpen('all'));
    await page.waitForSelector('#pkcOverlay.show #pkcRail .pkc-ri');
    await page.locator('#pkcRi_s_2023_32').click();
    await page.waitForSelector('#pkcPrev .pkc-annot');
    ok(await page.locator('#pkcPrev .pkc-annot .pkc-annot-img').getAttribute('src') === 'https://img.test/seeds-key.png', 'annotation: the answer screenshot is shown as the key');
    ok(await page.evaluate(() => { const pad = document.querySelector('#pkcPrev .dgn-pad'), key = document.querySelector('#pkcPrev .pkc-annot'); return !!pad && !!key && !!(pad.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'annotation: the key sits under its diagram');
    ok(await page.locator('#pkcPrev .dgn-pad').isVisible(), 'annotation: the diagram stays in view in the key view');
    // 💡 v1.485.0: an annotation answer may take an explanation (optional, never nagged)
    ok(await page.locator('#pkcPrev .pkc-annot ~ .pkc-addex .pkc-addex-btn, #pkcPrev .pkc-annot + .pkc-addex .pkc-addex-btn').count() === 1, 'annotation: ➕ Add explanation sits under the annotation card');
    ok(/explanation is optional/i.test(await page.locator('#pkcPrev .pkc-annot-ok').innerText()), 'annotation: the card says an explanation is optional');
    { const side = await page.locator('#pkcSide').innerText(); ok(!/No explanation|model answer.*blank|no answer screenshot/i.test(side), 'annotation: no missing-key or explanation finding: ' + side.slice(0, 300)); }
    // the words are optional and plain text on the block
    await page.locator('#pkcAnnotWords_b32_i').fill('A tick under the pea pod');
    // ➕ then 🤖 Answer on the new explanation: the AI is handed the answer screenshot, named, and the words
    await page.locator('#pkcPrev .pkc-addex-btn').first().click();
    await page.waitForSelector('#pkcPrev .pkc-ex-new textarea');
    ok(await page.evaluate(() => api.state.drafts.s_2023_32.bank.blocks.map(b => b.type).join(',')) === 'text,image,explanation', 'annotation: the explanation goes right after the diagram');
    ok(await page.locator('#pkcPrev .pkc-addex-btn').count() === 0, 'annotation: and its ➕ goes');
    await page.evaluate(() => { S.aiReply = 'The pea pod splits open when it dries, flinging its seeds away.'; });
    await page.locator('#pkcPrev .pkc-ex-new .pkc-ai-answer').click();
    await page.waitForFunction(() => /pea pod splits/.test((document.querySelector('#pkcPrev .pkc-ex-new textarea') || {}).value || ''));
    { const pr = await page.evaluate(() => S.lastPrompt), n = await page.evaluate(() => S.lastMedia);
      ok(/THE CORRECT ANSWER THIS EXPLANATION IS FOR/.test(pr) && /In words: A tick under the pea pod/.test(pr), 'annotation explanation: the prompt carries the annotation\'s answer and its words');
      ok(/Picture 2: ANSWER KEY: the teacher's marked-up diagram/.test(pr) && /Picture 1: The question's diagram, as students see it/.test(pr), 'annotation explanation: every picture is named, the answer screenshot as the ANSWER KEY');
      ok(n === 2, 'annotation explanation: the diagram AND its answer screenshot are sent: ' + n);
      ok(/answered by drawing, ticking, labelling or filling in ON the diagram/.test(pr), 'annotation explanation: told the part is answered on the diagram');
      ok(/Tick the box under the fruit dispersed by splitting/.test(pr), 'annotation explanation: the question wording is in it'); }
    await page.screenshot({ path: out + 'desktop-annotation-explanation.png' });
    // and a written answer's explanation is handed its model answer and its part's wording (b34 (b))
    await page.locator('#pkcRi_s_2023_34').click();
    await page.waitForSelector('#pkcPrev .pkc-annot');
    ok(await page.locator('#pkcPrev .pkc-addex-btn').count() === 2, 'annotation + written: (a) on the diagram and (b) in words each offer ➕');
    await page.locator('#pkcPrev .pkc-addex-btn').nth(1).click();
    await page.waitForSelector('#pkcPrev .pkc-ex-new textarea');
    await page.evaluate(() => { S.aiReply = 'Z spread out the most, so more of its particles escaped.'; });
    await page.locator('#pkcPrev .pkc-ex-new .pkc-ai-answer').click();
    await page.waitForFunction(() => /spread out the most/.test((document.querySelector('#pkcPrev .pkc-ex-new textarea') || {}).value || ''));
    { const pr = await page.evaluate(() => S.lastPrompt);
      ok(/- \(b\) Model answer: Z had the largest exposed surface area\./.test(pr), 'written explanation: its model answer is named as what it justifies');
      ok(/THE WORDING OF PART \(b\)[^\n]*\n[^\n]*Explain why Z evaporated fastest/.test(pr), 'written explanation: its part\'s wording is in it');
      ok(!/ON the diagram/.test(pr), 'written explanation: not told it is an annotation answer'); }
    await page.locator('#pkcPrev .pkc-ex-rm').click();
    await page.waitForFunction(() => !document.querySelector('#pkcPrev .pkc-ex-new'));
    await page.locator('#pkcRi_s_2023_32').click();
    await page.waitForSelector('#pkcPrev .pkc-annot');
    ok(await page.evaluate(() => api.state.drafts.s_2023_32.bank.blocks[1].answerKey) === 'A tick under the pea pod', 'annotation: the words go on the draft as typed');
    // a pad with no screenshot and no words is still missing its key
    await page.locator('#pkcRi_s_2023_33').click();
    await page.waitForSelector('#pkcPrev .pkc-annot-warn');
    { const side = await page.locator('#pkcSide').innerText(); ok(/no answer screenshot/i.test(side), 'annotation: a pad with no key is flagged'); ok(!/No explanation/.test(side), 'annotation: but not for an explanation'); }
    // 📏 v1.484.0: an annotation part gets the same marks box as a written one
    await page.locator('#pkcRi_s_2023_32').click();
    await page.waitForSelector('#pkcPrev .pkc-annot .pkc-keyblk-h .pkc-pm-in');
    await page.locator('#pkcPrev .pkc-annot .pkc-pm-in').fill('1');
    ok(await page.evaluate(() => api.state.drafts.s_2023_32.bank.blocks[0].marks) == 1, 'annotation marks: a whole-question annotation sets its marks on its wording');
    await page.locator('#pkcRi_s_2023_34').click();
    await page.waitForSelector('#pkcPrev .pkc-annot .pkc-pm-in');
    ok(await page.locator('#pkcPrev .pkc-pm-in').count() === 2, 'annotation marks: one box for (a) on the diagram key, one for (b) on its model answer');
    ok(await page.locator('#pkcPrev .pkc-annot [data-pkc-pm="a"] .pkc-pm-in').count() === 1, 'annotation marks: the diagram card\'s box is part (a)\'s');
    await page.locator('#pkcPrev .pkc-annot .pkc-pm-in').fill('1');
    await page.locator('#pkcPrev [data-pkc-pm="b"] .pkc-pm-in').fill('2');
    { const bl = await page.evaluate(() => api.state.drafts.s_2023_34.bank.blocks.map(b => Number(b.marks) || 0)); ok(bl.join(',') === '1,0,2,0', 'annotation marks: (a) on its wording, (b) on its wording: ' + bl.join(',')); }
    await page.waitForFunction(() => /add up to 3, the same as the paper/.test((document.getElementById('pkcPmSum') || {}).innerText || ''));
    ok(true, 'annotation marks: the annotation part counts in the parts-vs-paper total');
    await page.screenshot({ path: out + 'desktop-annotation-marks.png' });
    await page.locator('#pkcRi_s_2023_33').click();
    await page.waitForSelector('#pkcPrev .pkc-annot-warn');
    await page.screenshot({ path: out + 'desktop-annotation-key.png' });
    ok(!f.errors.length, 'annotation: no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  // ───────── tablet and phone ─────────
  for (const [w, h, tag] of [[1024, 800, 'tablet'], [390, 844, 'phone']]) {
    const f = await fixture(w, h), page = f.page;
    await page.evaluate(() => pkcOpen('year', '2023'));
    await page.waitForSelector('#pkcOverlay.show #pkcRail .pkc-ri');
    await noOverflow(page, tag);
    const inner = await page.evaluate(() => { const b = document.querySelector('.pkc-body'); return { sw: b.scrollWidth, cw: b.clientWidth }; });
    ok(inner.sw <= inner.cw + 1, tag + ': the checker itself never scrolls sideways');
    if (tag === 'phone') {
      const r = await page.evaluate(() => ['pkcRail', 'pkcMain', 'pkcSide'].map(id => document.getElementById(id).getBoundingClientRect().y));
      ok(r[0] < r[1] && r[1] < r[2], 'phone: list, then question, then keys, top to bottom');
    }
    await page.locator('#pkcRi_s_2023_3').click();
    await page.screenshot({ path: out + tag + '.png', fullPage: false });
    // 🔑 keywords and the AI buttons fit a narrow screen too
    await page.locator('#pkcRi_s_2023_31').click();
    await page.waitForSelector('#pkcKw_b31_aa_content .pkc-kw-w.on');
    await noOverflow(page, tag + ' with keywords');
    const fit = await page.evaluate(() => { const s = document.getElementById('pkcPrev').getBoundingClientRect(); return [...document.querySelectorAll('#pkcPrev .pkc-aibar, #pkcPrev .pkc-kw, #pkcPrev .pkc-addex, #pkcPrev .pkc-inkey textarea')].every(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= s.left - 1 && r.right <= s.right + 1; }); });
    ok(fit, tag + ': the model answers, keyword strips and AI buttons stay inside the question');
    // Save and tick off are always in reach under the question too
    ok(await page.locator('#pkcMain .pkc-actions-main .pkc-save-btn').isVisible(), tag + ': Save is under the question as well');
    await page.locator('#pkcBox_b31_aa_content').fill('The ball expands when heated.');
    ok(!(await page.locator('#pkcMain .pkc-save-btn').isDisabled()) && !(await page.locator('#pkcSaveBtn').isDisabled()), tag + ': both Save buttons wake on an edit');
    await page.locator('#pkcKw_b31_aa_content').scrollIntoViewIfNeeded();
    // 🧩 an app and its code box fit a narrow screen
    await page.locator('#pkcRi_s_2023_1').click();
    await page.locator('#pkcAppCode_new').fill('<div style="width:300px">Lab</div>');
    await page.waitForSelector('#pkcAppLive iframe');
    await noOverflow(page, tag + ' with an app');
    const appFit = await page.evaluate(() => { const m = document.getElementById('pkcMain').getBoundingClientRect(), s = document.getElementById('pkcSide').getBoundingClientRect(); const a = document.querySelector('#pkcAppLive iframe').getBoundingClientRect(), c = document.getElementById('pkcAppCard').getBoundingClientRect(); return a.left >= m.left - 1 && a.right <= m.right + 1 && c.left >= s.left - 1 && c.right <= s.right + 1; });
    ok(appFit, tag + ': the app stays in the question pane and its code in the keys pane');
    await page.screenshot({ path: out + tag + '-keywords.png', fullPage: false });
    ok(!f.errors.length, tag + ': no page errors: ' + f.errors.join(' | '));
    await f.close();
  }
  console.log(`answer key checker browser: ${passed} checks passed`);
} finally {
  await browser.close();
}
