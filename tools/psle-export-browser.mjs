// 🎓 PSLE export choices (v1.492.0) in a REAL browser:
//   • the SHIPPED printer (doScaleAndPrint) and live preview packer
//     (_wsPreviewPack), cut out of app.js with index.html's own print CSS, on a
//     sheet built the way ppDoPrint builds one (the shipped ppPsleApply covers,
//     ppPsleTrim, _ppPsleFrontAttrs):
//       – both booklets: question cover, the questions, then the ANSWER BOOKLET's
//         own cover right before the key, and the page numbers start again at 1
//         after it;
//       – answer booklet only: its cover leads, the key is still PAGINATED (not
//         the flow fallback), no question is printed;
//       – year by year: ONE question cover, no divider per year (v1.493.0), MCQs
//         first inside each year;
//       – the preview shows the same sheets in the same order;
//   • the 🖨️ Export options pop-up (export-options.js + psle-export.js): the three
//     rows on a PSLE export, the Order row only for more than one year, the two
//     booklet boxes never both unticked, the choice remembered, and a button that
//     already chose its half hides ❓ Questions;
//   • psle-export.js's rows inside the /psle buyers' portal modal classes.
// Run: node tools/psle-export-browser.mjs   (PLAYWRIGHT_MODULE / PW as for the other checks)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.PSLE_EXPORT_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const modulePath = process.env.WORKSHEET_PLAYWRIGHT_MODULE || process.env.PLAYWRIGHT_MODULE || process.env.PW;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');

const INDEX = read('index.html');
const APP = read('app.js');
const styleOf = (html) => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');

function topFn(source, name) {
  const match = new RegExp(`\\n(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(source);
  assert.ok(match, `Missing shipped function ${name}`);
  const at = match.index + 1;
  let end = source.indexOf('}', at);
  while (end !== -1) {
    const candidate = source.slice(at, end + 1);
    try { new vm.Script(`(${candidate})`); return candidate; } catch { end = source.indexOf('}', end + 1); }
  }
  throw new Error(`Unterminated function ${name}`);
}
function topConst(source, name) {
  const m = new RegExp(`\\nconst ${name} = (?:\`[\\s\\S]*?\`|[^\\n]*);`).exec(source);
  assert.ok(m, `Missing shipped const ${name}`);
  return m[0].trim();
}
// The whole PSLE export block, as shipped (from its banner to ppDoPrint).
function psleBlock() {
  const from = APP.indexOf("const PP_AK_ANCHOR = '__answer_key__';");
  const to = APP.indexOf('async function ppDoPrint(', from);
  assert.ok(from > 0 && to > from, 'the PSLE export block is in app.js');
  return APP.slice(from, to);
}

const PRINT_PATH = ['doScaleAndPrint', '_printLearnImgDims', '_printStampImgDims', '_printFlowFallback', '_printPlanPages',
  '_printFontLinksHtml', '_wsAppCssForPreview', '_wsPreviewWhenReady', '_printPlanIn', '_printSplittableIdx', '_printMarkSplittable', '_printFlowSheetsIn', '_printPagePxFor', '_printSetContentZoom',
  '_printFooterHeightIn', '_printNumberHeightIn', '_printSeparatorHeightIn', '_classifyPrintChunks', 'packChunkIndices',
  '_printVerifiedZoom', '_printPlanAkPages', '_packAkRows', '_printAkPageEl', '_akPageTitle', '_printFrontPlacement', '_printFrontAnchor',
  '_printFrontRestarts', '_printLogoImg', '_createPrintPageFooter', '_printApplyZoom', '_printStampPlanHeight', '_printApplyPageNumbers',
  '_printPadTallPage', '_printWrapPageContent', '_wsWritePreview', '_wsPreviewPack'];
const PRINT_CONSTS = ['_printImgNatural', 'PRINT_LOGO_SRC', 'PRINT_LOGO_W', 'PRINT_LOGO_H', 'PRINT_ZOOM_FLOOR', 'PRINT_FIT_SAFETY', 'PRINT_GENTLE_ZOOM', 'PRINT_PAGE_RESERVE', 'A4_CONTENT_PX', 'PRINT_PAGE_PX', 'WS_PREVIEW_CSS', 'PRINT_KEEP_WHOLE_SEL'];
const kitJs = [
  ...PRINT_CONSTS.map((n) => topConst(APP, n)),
  ...PRINT_PATH.map((n) => topFn(APP, n)),
  'function _printProgressShow() {} function _printProgressUpdate() {} function _printProgressHide() {}',
  'function _printAndRestore(output) { window.__printed = (window.__printed || 0) + 1; }',
  'const wsManualBreaks = new Set(), wsMergeUp = new Set(); let _wsPreviewSaved = null;',
  'function _canAuthor() { return false; } function _wsPreviewIsDraft() { return false; } function pvsDecorateDoc() {} function pvoDecorateDoc() {}',
  // The covers: the real ones need the cover renderer; these carry what matters
  // here — the class, the title and the line under it — and keep the anchors.
  'function escapeHtml(v) { return String(v == null ? "" : v).replace(/[&<>"\']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&quot;", "\'": "&#39;" }[c])); }',
  'function _ppCoverHtml(t, extra) { return `<div class="print-front-page print-cover-page" data-cover="${escapeHtml(t)}" data-line="${escapeHtml((extra && extra.subtitle) || "")}"><h1>${escapeHtml(t)}</h1><p>${escapeHtml((extra && extra.subtitle) || "")}</p></div>`; }',
  'function _wsCoverHtml(t, sub, foot, noFields, s) { return `<div class="print-front-page print-cover-page" data-cover="${escapeHtml(t)}" data-line="${escapeHtml((s && s.subtitle) || "")}"><h1>${escapeHtml(t)}</h1><p>${escapeHtml((s && s.subtitle) || "")}</p></div>`; }',
  'function ppKindOf(bq) { return bq && bq.kind === "mcq" ? "mcq" : "oeq"; }',
  psleBlock(),
  'window.doScaleAndPrint = doScaleAndPrint; window._wsWritePreview = _wsWritePreview;',
  'window.ppPsleApply = ppPsleApply; window.ppPsleTrim = ppPsleTrim; window.ppPslePlan = ppPslePlan;'
].join('\n');

const portalFixture = `<!doctype html><html><head><meta charset="utf-8">
<style>${styleOf(INDEX)}</style>
<script src="/psle-export.js"></script></head>
<body><div id="printOutput"></div><iframe id="pv" style="width:900px;height:900px;border:0"></iframe><script src="/kit.js"></script></body></html>`;
const popupFixture = `<!doctype html><html><head><meta charset="utf-8">
<script src="/psle-export.js"></script><script src="/export-options.js"></script></head>
<body>
<button id="year" onclick="ppPrintYear('2019')">🖨 Print year</button>
<button id="all" onclick="ppPrintYear('')">🖨 Print every paper</button>
<button id="half" onclick="ppPrintYear('2019','','mcq')">🖨 Print</button>
<button id="plain" onclick="printWorksheet()">🖨 Worksheet</button>
<script>
  window.__clicks = [];
  window.ppPrintYear = (...a) => window.__clicks.push(['year', ...a]);
  window.printWorksheet = () => window.__clicks.push(['worksheet']);
  // What app.js's ppPsleExportContext answers, keyed by the button's own onclick.
  window.ppPsleExportContext = (h) => {
    if (!/ppPrintYear/.test(h)) return null;
    const multi = /ppPrintYear\\(''/.test(h);
    return { multiYear: multi, counts: { mcq: 28, oeq: 12 }, answerAllowed: true, hideKinds: /'mcq'/.test(h) };
  };
</script></body></html>`;

const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/portal') { res.setHeader('Content-Type', 'text/html'); res.end(portalFixture); return; }
  if (url.pathname === '/popup') { res.setHeader('Content-Type', 'text/html'); res.end(popupFixture); return; }
  if (url.pathname === '/kit.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(kitJs); return; }
  const file = path.join(root, decodeURIComponent(url.pathname));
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

// A sheet the way ppDoPrint builds one: question chunks (data-qid), then one
// answer key page with a row per question. Years 2018 and 2019, MCQ and open.
const ITEMS = [
  { year: '2018', refs: ['2018 Q1'], bq: { id: 'a18', kind: 'mcq' } },
  { year: '2018', refs: ['2018 Q29'], bq: { id: 'b18', kind: 'oeq' } },
  { year: '2018', refs: ['2018 Q2'], bq: { id: 'c18', kind: 'mcq' } },
  { year: '2019', refs: ['2019 Q30'], bq: { id: 'b19', kind: 'oeq' } },
  { year: '2019', refs: ['2019 Q3'], bq: { id: 'a19', kind: 'mcq' } },
];

async function printWith(page, choice) {
  return page.evaluate(async ({ items, choice }) => {
    const pe = window.ppPsleApply(items, 'PSLE Science — Forces', { coverTitle: 'Forces', psleChoice: choice });
    const chunk = (it, i) => `<div class="print-question-chunk" data-qid="${it.bq.id}"${it.bq.kind === 'mcq' ? ' data-mcq="1"' : ''}><div class="print-q-header print-q-header-plain"><h2>Question ${i + 1} — PSLE ${it.refs[0]}</h2></div><div class="print-text-block">${'Which of these is a force? '.repeat(6)}</div><div class="print-open-answer-box"><div class="print-open-lines">${'<div class="print-open-line"></div>'.repeat(it.bq.kind === 'mcq' ? 1 : 5)}</div></div></div>`;
    const pageHtml = (pe.buildOpts.paper && pe.buildOpts.paper.pageHtmlById) || {};
    let html = pe.frontHtml;
    pe.items.forEach((it, i) => { html += (pageHtml[it.bq.id] || '') + chunk(it, i); });
    html += '<div class="print-question-page print-answer-key-page"><h2>Answer Key</h2>'
      + pe.items.map((it, i) => `<div class="print-ak-question" data-qid="${it.bq.id}"><h4>Question ${i + 1} — PSLE ${it.refs[0]}</h4><div class="print-ak-fulltext">The answer to ${it.bq.id}. ${'Because the force acts on it. '.repeat(4)}</div></div>`).join('')
      + '</div>';
    html = window.ppPsleTrim(html, pe.choice);
    const output = document.getElementById('printOutput');
    output.innerHTML = html;
    window.__printed = 0;
    window.doScaleAndPrint(output, {});
    const t0 = Date.now();
    while (!window.__printed && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
    const sheets = [...output.children].filter((c) => !c.classList.contains('print-blank-sheet')).map((c) => {
      if (c.classList.contains('print-front-page')) return { k: 'cover', title: c.getAttribute('data-cover'), line: c.getAttribute('data-line'), anchor: c.getAttribute('data-front-before') || '' };
      const num = (c.querySelector(':scope > .print-page-number') || {}).textContent || '';
      if (c.classList.contains('print-answer-key-page')) return { k: 'key', num, rows: [...c.querySelectorAll('.print-ak-question')].map((r) => r.dataset.qid) };
      return { k: 'q', num, qids: [...c.querySelectorAll('.print-question-chunk')].map((x) => x.dataset.qid) };
    });
    return { printed: window.__printed, sheets, order: pe.items.map((it) => it.bq.id), title: pe.title, html, flowFallback: !!output.querySelector('.print-page-tall .print-answer-key-page') };
  }, { items: ITEMS, choice });
}

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(origin + '/portal');
  await page.waitForFunction(() => window.PsleExport && window.ppPsleApply);

  await check('both booklets: question cover, questions, the answer booklet cover, then the key numbered from 1', async () => {
    const r = await printWith(page, { question: true, answer: true, kinds: 'all', order: 'kind' });
    assert.equal(r.printed, 1, 'printed once');
    const kinds = r.sheets.map((s) => s.k);
    assert.equal(kinds[0], 'cover', 'the question booklet cover leads');
    assert.equal(r.sheets[0].line, 'Question booklet');
    const akCover = r.sheets.findIndex((s) => s.k === 'cover' && /Answer booklet/.test(s.line || ''));
    assert.ok(akCover > 0, 'the answer booklet has its own cover');
    assert.equal(r.sheets[akCover].line, "Answer booklet · Teacher's copy");
    assert.ok(r.sheets.slice(1, akCover).every((s) => s.k === 'q'), 'only question pages between the two covers');
    assert.ok(r.sheets.slice(akCover + 1).length >= 1 && r.sheets.slice(akCover + 1).every((s) => s.k === 'key'), 'only key pages after the answer cover');
    assert.equal(r.sheets[akCover + 1].num.replace(/\s/g, ''), '–1–', 'the answer booklet is numbered from 1');
    assert.deepEqual(r.order, ['a18', 'c18', 'a19', 'b18', 'b19'], 'MCQ first, then open-ended, each in the order given');
    assert.deepEqual(r.sheets.filter((s) => s.k === 'key').flatMap((s) => s.rows), r.order, 'the key follows the questions');
  });

  await check('answer booklet only: its cover leads, the key is paginated, no question printed', async () => {
    const r = await printWith(page, { question: false, answer: true, kinds: 'all', order: 'kind' });
    assert.equal(r.printed, 1);
    assert.equal(r.sheets[0].k, 'cover');
    assert.equal(r.sheets[0].line, "Answer booklet · Teacher's copy");
    assert.equal(r.sheets.filter((s) => s.k === 'q').length, 0, 'no question page');
    assert.equal(r.sheets.filter((s) => s.k === 'cover').length, 1, 'one cover only');
    assert.ok(r.sheets.filter((s) => s.k === 'key').length >= 1, 'the key prints');
    assert.ok(!r.flowFallback, 'the key went through the planner, not the flow fallback');
    assert.ok(!/print-question-chunk/.test(r.html), 'the questions were trimmed before printing');
  });

  await check('question booklet only: no answer key and no answer cover', async () => {
    const r = await printWith(page, { question: true, answer: false, kinds: 'all', order: 'kind' });
    assert.equal(r.sheets.filter((s) => s.k === 'key').length, 0);
    assert.equal(r.sheets.filter((s) => s.k === 'cover').length, 1);
  });

  await check('MCQ only and open-ended only filter the sheet and name it', async () => {
    const m = await printWith(page, { question: true, answer: true, kinds: 'mcq', order: 'kind' });
    assert.deepEqual(m.order, ['a18', 'c18', 'a19']);
    assert.match(m.title, /— Multiple choice$/);
    const o = await printWith(page, { question: true, answer: false, kinds: 'oeq', order: 'kind' });
    assert.deepEqual(o.order, ['b18', 'b19']);
    assert.match(o.title, /— Open-ended$/);
  });

  await check('year by year: ONE question cover, no divider per year, MCQs first inside each year', async () => {
    const r = await printWith(page, { question: true, answer: true, kinds: 'all', order: 'year' });
    assert.deepEqual(r.order, ['a18', 'c18', 'b18', 'a19', 'b19']);
    const seq = r.sheets.map((s) => s.k === 'cover' ? 'cover:' + s.title : s.k === 'q' ? 'q:' + s.qids.join(',') : 'key');
    assert.ok(!seq.some((x) => /^cover:PSLE 20\d\d/.test(x)), 'no year divider: ' + seq.join(' | '));
    const covers = r.sheets.filter((s) => s.k === 'cover');
    assert.equal(covers.length, 2, 'the question cover and the answer cover only: ' + seq.join(' | '));
    assert.equal(r.sheets[0].k, 'cover', 'the question cover leads');
    assert.ok(seq[1].startsWith('q:a18'), 'the first question follows the cover');
    const qs = r.sheets.filter((s) => s.k === 'q');
    assert.ok(qs.every((s, i) => i === 0 || r.sheets.indexOf(s) === r.sheets.indexOf(qs[i - 1]) + 1), 'the questions run on with nothing between them');
  });

  await check('one year: "year by year" is the same sheet as MCQ first, with no year cover', async () => {
    const one = ITEMS.filter((it) => it.year === '2018');
    const plan = await page.evaluate((items) => window.ppPslePlan(items, { order: 'year' }), one);
    assert.equal(plan.order, 'kind');
    assert.equal(plan.multiYear, false);
  });

  await check('the plan is idempotent (the preview hands its list to the printer)', async () => {
    const same = await page.evaluate((items) => {
      const c = { question: true, answer: true, kinds: 'all', order: 'year' };
      const a = window.ppPsleApply(items, 'T', { psleChoice: c });
      const b = window.ppPsleApply(a.items, a.title, { psleChoice: c });
      return [a.items.map((i) => i.bq.id).join(), b.items.map((i) => i.bq.id).join(), a.title, b.title, a.frontHtml === b.frontHtml];
    }, ITEMS);
    assert.equal(same[0], same[1]);
    assert.equal(same[2], same[3]);
    assert.ok(same[4]);
  });

  await check('the live preview places the answer cover before the key, like the printer', async () => {
    const seq = await page.evaluate(async (items) => {
      const pe = window.ppPsleApply(items, 'T', { coverTitle: 'Forces', psleChoice: { question: true, answer: true, kinds: 'all', order: 'kind' } });
      let html = pe.frontHtml + pe.items.map((it, i) => `<div class="print-question-chunk" data-qid="${it.bq.id}"><h2>Question ${i + 1}</h2><p>${'Text. '.repeat(30)}</p></div>`).join('')
        + '<div class="print-question-page print-answer-key-page"><h2>Answer Key</h2>' + pe.items.map((it) => `<div class="print-ak-question" data-qid="${it.bq.id}"><h4>${it.bq.id}</h4><div class="print-ak-fulltext">Answer.</div></div>`).join('') + '</div>';
      const frame = document.getElementById('pv');
      await new Promise((res, rej) => window._wsWritePreview(frame, html, { onReady: res, onError: () => rej(new Error('preview failed')) }));
      const doc = frame.contentDocument;
      return [...doc.querySelectorAll('.wspv-sheet')].map((s) => {
        const f = s.querySelector('.print-front-page');
        if (f) return 'cover:' + (f.getAttribute('data-line') || '');
        if (s.querySelector('.print-ak-question')) return 'key';
        return 'q';
      });
    }, ITEMS);
    assert.equal(seq[0], 'cover:Question booklet');
    const ak = seq.indexOf("cover:Answer booklet · Teacher's copy");
    assert.ok(ak > 1, 'answer cover after the questions: ' + seq.join(' | '));
    assert.ok(seq.slice(ak + 1).every((s) => s === 'key') && seq.length > ak + 1, 'only key sheets after it');
  });

  await check('the answer-only preview still shows its key', async () => {
    const seq = await page.evaluate(async (items) => {
      const pe = window.ppPsleApply(items, 'T', { coverTitle: 'Forces', psleChoice: { question: false, answer: true } });
      const html = pe.frontHtml + '<div class="print-question-page print-answer-key-page"><h2>Answer Key</h2>' + pe.items.map((it) => `<div class="print-ak-question" data-qid="${it.bq.id}"><h4>${it.bq.id}</h4><div class="print-ak-fulltext">Answer.</div></div>`).join('') + '</div>';
      const frame = document.getElementById('pv');
      await new Promise((res, rej) => window._wsWritePreview(frame, html, { onReady: res, onError: () => rej(new Error('preview failed')) }));
      return [...frame.contentDocument.querySelectorAll('.wspv-sheet')].map((s) => s.querySelector('.print-front-page') ? 'cover' : s.querySelector('.print-ak-question') ? 'key' : 'other');
    }, ITEMS);
    assert.deepEqual(seq.slice(0, 2), ['cover', 'key']);
  });

  assert.deepEqual(errs, [], 'no page errors on the print fixture');

  // ── The 🖨️ Export options pop-up ──
  const pop = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const perrs = [];
  pop.on('pageerror', (e) => perrs.push(e.message));
  await pop.goto(origin + '/popup');
  await pop.evaluate(() => localStorage.clear());
  await pop.reload();
  await pop.waitForFunction(() => window.PolymathExportOptions && window.PsleExport);

  await check('a one-year PSLE export: Booklets and Questions, no Order row', async () => {
    await pop.click('#year');
    await pop.waitForSelector('.xo-bg');
    assert.equal(await pop.locator('[data-pe-group="booklets"]').count(), 1);
    assert.equal(await pop.locator('[data-pe-group="kinds"]').count(), 1);
    assert.equal(await pop.locator('[data-pe-group="order"]').count(), 0, 'no Order row for one year');
    assert.match(await pop.locator('[data-pe-group="kinds"]').innerText(), /MCQ only \(28\)/);
    if (shots) await pop.screenshot({ path: path.join(shots, 'popup-one-year.png') });
    await pop.click('[data-xo-cancel]');
    assert.deepEqual(await pop.evaluate(() => window.__clicks), [], 'cancel exports nothing');
  });

  await check('every year: the Order row shows; the choice is remembered and the export runs', async () => {
    await pop.click('#all');
    await pop.waitForSelector('[data-pe-group="order"]');
    await pop.check('[data-pe="order"][value="year"]');
    await pop.check('[data-pe="kinds"][value="oeq"]');
    await pop.uncheck('[data-pe="answer"]');
    if (shots) await pop.screenshot({ path: path.join(shots, 'popup-every-year.png') });
    await pop.click('[data-xo-go]');
    assert.deepEqual(await pop.evaluate(() => window.__clicks), [['year', '']]);
    const saved = await pop.evaluate(() => window.PsleExport.get());
    assert.deepEqual(saved, { question: true, answer: false, kinds: 'oeq', order: 'year' });
  });

  await check('the two booklet boxes are never both unticked', async () => {
    await pop.click('#all');
    await pop.waitForSelector('.xo-bg');
    assert.equal(await pop.isChecked('[data-pe="answer"]'), false, 'remembered: no answer booklet');
    await pop.uncheck('[data-pe="question"]');
    assert.equal(await pop.isChecked('[data-pe="answer"]'), true, 'unticking the last booklet ticks the other');
    await pop.click('[data-xo-go]');
    assert.deepEqual(await pop.evaluate(() => window.PsleExport.get()), { question: false, answer: true, kinds: 'oeq', order: 'year' });
  });

  await check('a button that already chose its half hides ❓ Questions', async () => {
    await pop.click('#half');
    await pop.waitForSelector('.xo-bg');
    assert.equal(await pop.locator('[data-pe-group="kinds"]').count(), 0);
    assert.equal(await pop.locator('[data-pe-group="booklets"]').count(), 1);
    await pop.click('[data-xo-cancel]');
  });

  await check('an ordinary worksheet export shows no PSLE rows', async () => {
    await pop.click('#plain');
    await pop.waitForSelector('.xo-bg');
    assert.equal(await pop.locator('.pe-group').count(), 0);
    await pop.click('[data-xo-cancel]');
  });

  assert.deepEqual(perrs, [], 'no page errors on the pop-up fixture');
} finally {
  await browser.close();
  server.close();
}
if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll PSLE export browser checks passed');
