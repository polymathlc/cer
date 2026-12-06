// ✂ KEEP WHOLE (v1.473.0) — a printed worksheet never cuts an answer box,
// an MCQ option list or a table row in half across two pages.
//
// Owner report (2026-12-06): part (d) of a long question printed two ruled
// lines of its answer box at the foot of one page and the other four at the
// top of the next. Cause: a question taller than a sheet is "tall" and flows,
// and the print CSS then released `break-inside: avoid` on EVERY box inside
// it. Now only a box the planner measured bigger than a whole sheet is
// released (`.print-may-split`), and a box asks to stay with the question
// words just above it (`break-before: avoid`).
//
// This check prints for real. It takes index.html's own stylesheets, lays out
// a tall flowing question the way doScaleAndPrint builds one (page → content →
// chunk, both flagged tall), has Chromium print it to PDF, and reads the PDF's
// text back page by page. Every box carries an invisible marker on its first
// and last line, so "this box is whole" is literally "both markers are on the
// same printed page". It also runs the shipped `_printSplittableIdx` /
// `_printMarkSplittable` in the page, and prints a box bigger than a sheet to
// prove that one is still allowed to flow instead of leaving a blank sheet.
//
// Run: PW=/path/to/playwright/index.mjs PDFJS=/path/to/pdfjs-dist node tools/print-keep-whole-browser.mjs
// (PDFJS: a pdfjs-dist 3.x package folder; default node_modules/pdfjs-dist).
// OLD_CSS=/path/to/old/index.html prints with an older stylesheet, to see the
// bug this guards against reproduce.
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import assert from 'assert/strict';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const require = createRequire(import.meta.url);

const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const { chromium } = modulePath ? await import(pathToFileURL(modulePath).href) : await import('playwright');

const pdfjsDir = process.env.PDFJS || path.join(root, 'node_modules/pdfjs-dist');
const pdfjs = require(path.join(pdfjsDir, 'legacy/build/pdf.js'));

const INDEX = process.env.OLD_CSS ? fs.readFileSync(process.env.OLD_CSS, 'utf8') : read('index.html');
const APP = read('app.js');
// The planner's iframe is a SCREEN medium with the @media print rules lifted
// out of their wrapper; do the same here (brace-matched, top-level only).
function unwrapPrint(css) {
  let out = '', i = 0;
  for (;;) {
    const at = css.indexOf('@media print', i);
    if (at < 0) { out += css.slice(i); break; }
    out += css.slice(i, at);
    const open = css.indexOf('{', at);
    let depth = 1, j = open + 1;
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    out += css.slice(open + 1, j - 1);
    i = j;
  }
  return out;
}
const styleOf = (html) => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');

function topFn(source, name) {
  const at = source.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `Missing shipped function ${name}`);
  let end = source.indexOf('\n}', at);
  while (end > 0) {
    const candidate = source.slice(at, end + 2);
    try { new vm.Script(candidate); return candidate.trim(); } catch { end = source.indexOf('\n}', end + 2); }
  }
  throw new Error(`Unterminated function ${name}`);
}
function topConst(source, name) {
  const m = new RegExp(`\\nconst ${name} = [^\\n]*;`).exec(source);
  assert.ok(m, `Missing shipped const ${name}`);
  return m[0].trim();
}
const kitJs = [
  topConst(APP, 'PRINT_KEEP_WHOLE_SEL'),
  topFn(APP, '_printSplittableIdx'),
  topFn(APP, '_printMarkSplittable'),
  topConst(APP, 'PRINT_PAGE_PX'),
  topFn(APP, '_printFlowSheetsIn'),
  'Object.assign(window, { PRINT_KEEP_WHOLE_SEL, _printSplittableIdx, _printMarkSplittable, _printFlowSheetsIn, PRINT_PAGE_PX });'
].join('\n');

// ---- the sheet ------------------------------------------------------------
// Markers are white 1pt text: invisible on paper, still in the PDF's text.
const mk = (s) => `<span style="font-size:1pt;color:#fff;">[[${s}]]</span>`;
const lines = (n, id) => Array.from({ length: n }, (_, i) =>
  `<div class="print-open-line">${i === 0 ? mk(id + '-top') : ''}${i === n - 1 ? mk(id + '-end') : ''}</div>`).join('');
const words = 'Muthu changed all the spring P to spring Q and put back all the plates on the metal disc. Based on the results in Table 1, describe one difference he will observe. Explain your answer.';
const partText = (id, letter, reps) => `<div class="print-text-block print-has-part" style="padding-left:18pt;">` +
  `<span class="print-part-label" style="width:18pt;">(${letter})</span>${mk(id + '-q')}${Array(reps).fill(words).join(' ')}</div>`;
const answerBox = (id, n, extra) => `<div class="print-open-answer-box${extra || ''}"><div class="print-open-lines">${lines(n, id)}</div></div>`;
const mcq = (id) => `<div class="mcq-block" style="margin:10px 0;">` + ['A', 'B', 'C', 'D'].map((L, i) =>
  `<label style="display:flex;gap:8px;padding:7px 10px;border:1px solid #ccc;border-radius:8px;margin-bottom:6px;">` +
  `<span>${i === 0 ? mk(id + '-top') : ''}${i === 3 ? mk(id + '-end') : ''}<b>(${i + 1})</b> ${words.slice(0, 60 + i * 9)}</span></label>`).join('') + `</div>`;
const table = (id, rows) => `<table class="print-table" style="width:100%;border-collapse:collapse;"><tbody>` +
  Array.from({ length: rows }, (_, r) => `<tr><td>${mk(id + '-r' + r + 'a')}Spring ${r}</td><td>${r * 3} cm<br>after ${r} plates${mk(id + '-r' + r + 'b')}</td></tr>`).join('') +
  `</tbody></table>`;
const footer = (id) => `<div class="print-page-footer"><div class="print-footer-text">© Polymath Learning Centre LLP.${mk(id + '-end')}</div></div>`;
const page = (inner, id) => `<div class="print-question-page print-page-tall" data-scn="${id}"><div class="print-page-content">` +
  `<div class="print-question-chunk print-chunk-tall" data-qid="q1"><div class="print-q-header"><h2>Dish rack</h2></div>${inner}</div>` +
  `</div>${footer(id)}</div>`;

// Scenario A: a long four-part question like the reported one, plus more
// parts, an MCQ list and a table so the flow crosses several sheet edges at
// different places. Box heights vary so the edges land in different spots.
const boxes = [];
let bodyA = '';
const letters = 'abcdefghijkl';
for (let i = 0; i < 12; i++) {
  const id = 'B' + i;
  bodyA += partText(id, letters[i], 1 + (i % 3));
  if (i === 4) { bodyA += mcq('M' + i); boxes.push({ id: 'M' + i, kind: 'mcq' }); continue; }
  if (i === 7) { bodyA += table('T' + i, 7); continue; }
  const n = 3 + ((i * 5) % 7);
  bodyA += answerBox(id, n);
  boxes.push({ id, kind: 'box', withQ: true });
}
// Scenario B: one box bigger than a sheet (the planner marks it). It must
// still flow, starting on the same sheet as its question.
const bodyB = partText('BIG', 'a', 1) + answerBox('BIG', 48, ' print-may-split-ph');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${styleOf(INDEX)}</style></head>` +
  `<body><div id="printOutput">${page(bodyA, 'FA')}${page(bodyB, 'FB')}</div><script>${kitJs}<\/script></body></html>`;

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const pg = await ctx.newPage();
  await pg.setContent(html, { waitUntil: 'load' });
  await pg.emulateMedia({ media: 'print' });

  // The shipped planner helpers, in a real layout: only the box taller than
  // the limit is marked, and marks land on the same nodes by position.
  const marks = await pg.evaluate(() => {
    const chunks = Array.from(document.querySelectorAll('.print-question-chunk'));
    const limit = 258 * 96 / 25.4 * 0.9;
    const idx = chunks.map((c) => window._printSplittableIdx(c, limit));
    chunks.forEach((c, i) => window._printMarkSplittable(c, idx[i]));
    // Swap the placeholder so scenario B prints exactly as the printer would.
    document.querySelectorAll('.print-may-split-ph').forEach((el) => el.classList.remove('print-may-split-ph'));
    return { idx, marked: Array.from(document.querySelectorAll('.print-may-split')).map((el) => el.querySelector('.print-open-line span')?.textContent || el.className) };
  });
  assert.deepEqual(marks.idx[0], [], 'no box in the long question is bigger than a sheet, so none may be cut');
  assert.equal(marks.idx[1].length, 1, 'the 48-line box is bigger than a sheet and is marked');
  assert.ok(marks.marked.length === 1 && /BIG-top/.test(marks.marked[0]), 'only the oversize box carries .print-may-split');
  console.log('PASS planner: only the box bigger than a sheet is marked splittable');

  // The planner's sheet count for each flowing page, from the shipped
  // _printFlowSheetsIn, run on a copy of each page in a screen-medium frame
  // with the print rules unwrapped — exactly where the planner runs it.
  await pg.emulateMedia({ media: 'screen' });   // the frame must not sit under the print rules' "hide the rest of <body>"
  const predicted = await pg.evaluate(async (css) => {
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:absolute;left:-10000px;top:0;width:900px;height:1200px;';
    document.body.appendChild(fr);
    const d = fr.contentDocument;
    d.open(); d.write('<!doctype html><html><head><style>' + css + '</style></head><body></body></html>'); d.close();
    const stage = d.createElement('div');
    stage.style.cssText = 'position:absolute;left:0;top:0;width:178mm;visibility:hidden;';
    const host = d.createElement('div');
    host.id = 'printOutput';            // the print rules hide every other child of <body>
    d.body.appendChild(host);
    host.appendChild(stage);
    const out = {};
    document.querySelectorAll('.print-question-page').forEach((p) => {
      const copy = d.importNode(p, true);
      out[p.dataset.scn] = window._printFlowSheetsIn(d, stage, copy, window.PRINT_PAGE_PX, 0);
    });
    fr.remove();
    return out;
  }, unwrapPrint(styleOf(INDEX)));
  await pg.emulateMedia({ media: 'print' });

  const pdf = await pg.pdf({ preferCSSPageSize: true, printBackground: true });
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), disableFontFace: true }).promise;
  const where = new Map();
  const pageText = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const t = tc.items.map((it) => it.str).join('');
    pageText.push(t);
    for (const m of t.matchAll(/([A-Z]+\d*-[a-z0-9]+)\]\]/g)) if (!where.has(m[1])) where.set(m[1], p);
  }
  if (process.env.DEBUG) pageText.forEach((t, i) => console.log(i + 1, t.slice(0, 300)));
  assert.ok(doc.numPages >= 4, `the tall question really flows across sheets (${doc.numPages} pages)`);

  const cut = [];
  for (const b of boxes) {
    const a = where.get(b.id + '-top'), e = where.get(b.id + '-end');
    assert.ok(a && e, `${b.id} printed`);
    if (a !== e) cut.push(`${b.id} (${b.kind}) starts on page ${a}, ends on page ${e}`);
  }
  assert.deepEqual(cut, [], 'every box that fits on a sheet prints whole:\n  ' + cut.join('\n  '));
  console.log(`PASS whole: ${boxes.length} answer boxes / option lists on a ${doc.numPages}-page flowing question, none cut`);

  const stranded = [];
  for (const b of boxes.filter((x) => x.withQ)) {
    const q = where.get(b.id + '-q'), a = where.get(b.id + '-top');
    if (q !== a) stranded.push(`${b.id}: question on page ${q}, its box on page ${a}`);
  }
  assert.deepEqual(stranded, [], 'a part\'s question stays on the page with its box:\n  ' + stranded.join('\n  '));
  console.log('PASS together: every part\'s question is on the same page as its answer box');

  const rowsCut = [];
  for (let r = 0; r < 7; r++) {
    const a = where.get(`T7-r${r}a`), b = where.get(`T7-r${r}b`);
    if (a !== b) rowsCut.push(`row ${r}: pages ${a}/${b}`);
  }
  assert.deepEqual(rowsCut, [], 'no table row is cut: ' + rowsCut.join(', '));
  console.log('PASS table: no row cut across pages');

  // The oversize box flows: it starts on the sheet its question is on (no
  // blank sheet left behind it) and ends on a later one.
  const bq = where.get('BIG-q'), bt = where.get('BIG-top'), be = where.get('BIG-end');
  assert.equal(bt, bq, 'the oversize box starts on the same sheet as its question (no blank sheet behind it)');
  assert.ok(be > bt, 'the oversize box is allowed to flow onto the next sheet');
  console.log(`PASS oversize: a 48-line box flows from page ${bt} to ${be}, no blank sheet`);

  const sheetsA = where.get('FA-end'), sheetsB = where.get('FB-end') - where.get('FA-end');
  assert.equal(predicted.FA, sheetsA, `planner predicts ${predicted.FA} sheets for the long question; it printed on ${sheetsA}`);
  assert.equal(predicted.FB, sheetsB, `planner predicts ${predicted.FB} sheets for the oversize box; it printed on ${sheetsB}`);
  console.log(`PASS page count: the planner's sheet counts (${predicted.FA}, ${predicted.FB}) match the PDF, so page numbers after a long question stay right`);

  const blank = pageText.map((t, i) => (t.replace(/\s+/g, '').length < 20 ? i + 1 : 0)).filter(Boolean);
  assert.deepEqual(blank, [], 'no blank sheet: ' + blank.join(', '));
  console.log('PASS no blank sheets');
} finally {
  await browser.close();
}
