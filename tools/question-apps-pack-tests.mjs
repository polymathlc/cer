// 🧩 All apps of a worksheet on one page + ↔ resizable app windows (v1.487.0).
// The pure rules in question-apps.js, the strip both print builders carry,
// the publishing glue in app.js and the static shape of apps/index.html.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
globalThis.qrcode = require('../vendor/qrcode-generator.js');
const apps = require('../question-apps.js');
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = read('app.js');

const ID = n => String(n).repeat(64).slice(0, 64);
const TOKEN = 'c33f87fa-93cb-4447-9b21-ed35f103ec3a';
const items = [
  { n: '3', id: ID('a'), token: TOKEN, title: 'Grasshopper lab', height: 500 },
  { n: '7', id: ID('b'), token: TOKEN, title: 'Shadows', height: 640 },
];

test('the code is short, stable and made from the apps, not the title', () => {
  const code = apps.packCode(items);
  assert.match(code, /^[0-9a-z]{10}$/);
  assert.equal(apps.packCode(JSON.parse(JSON.stringify(items))), code, 'same apps, same code');
  assert.equal(apps.packCode(items.map(i => ({ ...i, title: 'Renamed' }))), code, 'a title is not part of the code');
  assert.notEqual(apps.packCode([items[1], items[0]]), code, 'order counts');
  assert.notEqual(apps.packCode([{ ...items[0], n: '4' }, items[1]]), code, 'a renumbered question is another sheet');
  assert.notEqual(apps.packCode([items[0]]), code);
  assert.equal(apps.packCode([]), '');
  assert.equal(apps.packCode([{ n: '1', id: 'nope', token: TOKEN }]), '', 'an app that is not a published id is dropped');
  assert.equal(apps.packUrl(code), 'https://polymathlc.com.sg/apps#' + code);
  assert.equal(apps.packShortText(code), 'polymathlc.com.sg/apps#' + code);
  assert.equal(apps.packUrl('../x'), '');
});

test('the page only trusts a pack whose apps hash back to its code', () => {
  const code = apps.packCode(items);
  const pack = apps.verifiedPack(code, { title: 'Heat worksheet', items });
  assert.equal(pack.items.length, 2);
  assert.equal(pack.title, 'Heat worksheet');
  assert.equal(apps.verifiedPack(code, { items: [items[0]] }), null, 'an app taken away');
  assert.equal(apps.verifiedPack(code, { items: [items[0], { ...items[1], id: ID('c') }] }), null, 'an app swapped');
  assert.equal(apps.verifiedPack('zzzzzzzzzz', { items }), null);
  assert.equal(apps.verifiedPack(code, null), null);
  assert.equal(apps.parsePackHash('#' + code.toUpperCase()), code);
  assert.equal(apps.parsePackHash('#id=1&token=2'), '');
  assert.equal(apps.packFirestoreUrl(code), 'https://firestore.googleapis.com/v1/projects/mathgen--app/databases/(default)/documents/questionAppPacks/' + code);
});

test('a Firestore REST document reads back as the pack it was written as', () => {
  const s = v => ({ stringValue: v });
  const rest = { fields: {
    title: s('Heat'),
    items: { arrayValue: { values: items.map(i => ({ mapValue: { fields: { n: s(i.n), id: s(i.id), token: s(i.token), title: s(i.title), height: { integerValue: String(i.height) } } } })) } },
    createdAt: { timestampValue: '2026-12-08T00:00:00Z' },
  } };
  const plain = apps.packFromFirestore(rest);
  assert.deepEqual(plain.items, items);
  assert.ok(apps.verifiedPack(apps.packCode(items), plain));
  assert.deepEqual(apps.packFromFirestore(null), {});
});

test('the printed strip carries the short link, a QR code and the question numbers', () => {
  const code = apps.packCode(items);
  const html = apps.packPrintBlock({ code, items });
  assert.match(html, /class="question-app-pack-print print-apps-link"/);
  assert.match(html, new RegExp('href="https://polymathlc.com.sg/apps#' + code + '"'));
  assert.match(html, new RegExp('>polymathlc.com.sg/apps#' + code + '</a>'));
  assert.match(html, /<svg role="img" aria-label="Scan to open every app of this worksheet"/);
  assert.match(html, /All 2 interactive apps on one page \(questions 3, 7\)/);
  assert.match(html, /break-inside:avoid/);
  assert.equal(apps.packPrintBlock({ items: [] }), '');
  assert.match(apps.packPrintBlock({ items: [items[0]] }), /All 1 interactive app on one page \(question 3\)/);
});

test('appRef only reads an app whose published link is current', () => {
  const block = { html: '<p>x</p>', title: 'Lab', height: 500, appUrl: apps.viewerUrl(ID('a'), TOKEN) };
  assert.equal(apps.appRef(block), null, 'no source hash: not published');
  block.appSourceHash = apps.sourceHash(block);
  assert.deepEqual(apps.appRef(block), { id: ID('a'), token: TOKEN });
  assert.equal(apps.appRef({ ...block, html: '<p>changed</p>' }), null);
});

test('resizable windows: zoom steps, height limits and the iframe geometry', () => {
  assert.equal(apps.clampZoom(1.12), 1.15);
  assert.equal(apps.clampZoom('x'), 1);
  assert.equal(apps.nextZoom(1, 1), 1.15);
  assert.equal(apps.nextZoom(1, -1), 0.9);
  assert.equal(apps.nextZoom(2.5, 1), 2.5);
  assert.equal(apps.nextZoom(0.6, -1), 0.6);
  assert.equal(apps.clampStageHeight(50), 200);
  assert.equal(apps.clampStageHeight(99999), 2400);
  const g = apps.frameGeometry(2, 1000);
  assert.deepEqual(g, { zoom: 2, stageHeight: 1000, frameWidth: '50%', frameHeight: 500 });
  const html = apps.resizableFrame({ title: 'Lab <1>', html: '<p>hi</p>', height: 500 }, { zoom: 1.5 });
  assert.match(html, /data-qa-shell data-qa-zoom="1.5" data-qa-height="750"/);
  assert.match(html, /sandbox="allow-scripts"/);
  assert.match(html, /transform:scale\(1.5\)/);
  assert.match(html, /height:750px/);
  assert.match(html, /title="Lab &lt;1&gt;"/);
  for (const act of ['in', 'out', 'full']) assert.match(html, new RegExp('data-qa-act="' + act + '"'));
  assert.match(html, /data-qa-grip role="slider"/);
  // The same trusted CSP head as the plain frame: no network for the app.
  assert.ok(html.includes(apps.escapeHtml(apps.sandboxDocument('<p>hi</p>'))));
});

test('both print builders print the strip once, under page 1\'s header', () => {
  const cut = (from, to) => { const a = app.indexOf(from); const b = app.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
  const build = cut('function buildWorksheetHtml(', '// One AI call per MCQ');
  assert.match(build, /const appsLinkHtml = typeof _qaPackStrip === 'function' \? _qaPackStrip\(selected, worksheetTitle, \{ numbers: paperNums \}\) : '';/);
  assert.match(build, /if \(qIndex === 0\) qHtml \+= appsLinkHtml;/);
  const open = cut('function doPrintWorksheetOpen(', '// ===== SHARED: Auto-scale pages');
  assert.match(open, /if \(typeof _qaPackStrip === 'function'\) qHtml \+= _qaPackStrip\(selected, 'CER Worksheet'\);/);
  const glue = cut('const _qaPackPublished = new Map();', '// Build the worksheet print HTML');
  assert.match(glue, /QA\.appRef\(b\)/, 'only published apps go in');
  assert.match(glue, /doc\(db, QA\.PACK_COLLECTION, code\)/);
  assert.match(glue, /QA\.verifiedPack\(code, snap\.data\(\)\)/, 'a sound existing pack is kept, a broken one rewritten');
  assert.doesNotMatch(glue, /title.*packCode|packCode\(.*title/, 'the title never changes the code');
  assert.match(app, /import '\.\/question-apps\.js\?v=2';/);
});

test('students see the app with the size controls in practice', () => {
  assert.match(app, /window\.QuestionApps\.resizableFrame\(b\) : window\.QuestionApps\.frame\(b\)/);
  const viewer = read('question-app-viewer.js');
  assert.match(viewer, /apps\.resizableFrame\(\{title, html:payload\.html, height:payload\.height\}\)/);
  assert.doesNotMatch(read('question-app.html'), /min-height:\s*(560|640)px/, 'a min-height would undo "smaller"');
});

test('apps/index.html reads one document signed out and never loads Firebase', () => {
  const page = read('apps/index.html');
  assert.match(page, /<script src="\.\.\/question-apps\.js\?v=2" defer><\/script>/);
  assert.match(page, /<script src="\.\.\/vendor\/qrcode-generator\.js" defer><\/script>/);
  assert.match(page, /apps\.packFirestoreUrl\(code\)/);
  assert.match(page, /apps\.verifiedPack\(code, apps\.packFromFirestore\(json\)\)/);
  assert.match(page, /apps\.loadApp\(item/);
  assert.match(page, /apps\.resizableFrame\(/);
  assert.doesNotMatch(page, /firebase-app|gstatic\.com\/firebasejs|getFirestore/);
  // The only markup written is the shared renderer's (it escapes the title).
  assert.deepEqual(page.match(/innerHTML\s*=\s*[^;]+/g), ['innerHTML = apps.resizableFrame({ title: payload.title || item.title, html: payload.html, height: payload.height || item.height })']);
  assert.match(page, /textContent = item\.title/, 'titles from the document go in as text');
});

test('a real build: one strip under the header with the sheet\'s own numbers, none without published apps', () => {
  const cut = (from, to) => { const a = app.indexOf(from); const b = app.indexOf(to, a + 1); return app.slice(a, b); };
  const functions = [
    cut('const _qaPackPublished = new Map();', '// Build the worksheet print HTML'),
    cut('function doPrintWorksheetOpen(', '// ===== SHARED: Auto-scale pages'),
    cut('function buildWorksheetHtml(', '// One AI call per MCQ'),
  ].join('\n');
  const published = (id, title) => {
    const block = { id: 'w' + id, type: 'widget', title, html: '<p>' + title + '</p>', height: 500, appUrl: apps.viewerUrl(ID(id), TOKEN) };
    block.appSourceHash = apps.sourceHash(block);
    return block;
  };
  const qs = [
    { id: 'q1', title: 'One', category: 'P5', topic: 'Heat', blocks: [{ id: 't', type: 'text', content: 'No app here' }] },
    { id: 'q2', title: 'Two', category: 'P5', topic: 'Heat', blocks: [published('a', 'Lab A')] },
    { id: 'q3', title: 'Three', category: 'P5', topic: 'Heat', blocks: [published('b', 'Lab B'), { id: 'u', type: 'widget', title: 'Draft', html: '<p>draft</p>' }] },
  ];
  const make = selected => {
    const output = { innerHTML: '' };
    const api = new Function('selected', 'output', 'QuestionApps', `
      const window = { QuestionApps };
      const questionBank = selected, printSelectedIds = new Set(selected.map(q => q.id));
      const document = { getElementById: () => output };
      const escapeHtml = s => String(s ?? ''), escapeHtmlKeepLines = s => String(s ?? '');
      const qIsMcqOnly = () => false, imgQuestionNeedsBig = () => false;
      const objBoxPrintOn = () => false, objBoxAutoHtml = () => '';
      const qPartMap = () => ({}), qPartOf = () => '', qBlockOpensKey = () => '', qPartBodyHtml = b => b.content || '', printPartBlockHtml = (l, t) => t;
      const _pushAnnotAnswerKey = () => {}, autoscaleAndPrint = () => {};
      const _qfPrintCtx = () => null, _qfQuestionMarks = () => 0;
      const _qAnswerKeyExtraSection = () => null, _qFallbackKeySection = () => null;
      const _wsHeaderHtml = () => '<header>Worksheet</header>', pvsPoolOf = s => s || '';
      const pvoWrapOpen = () => '<div class="preview-order-wrap">';
      const _wnyCachedNotes = () => null, wnyPrintOn = () => false, pvsAllowed = () => true;
      const currentUser = null, APP_VERSION = 'test', showToast = () => {};
      ${functions}
      return { doPrintWorksheetOpen, buildWorksheetHtml };
    `)(selected, output, apps);
    return { api, output };
  };
  const expected = apps.packCode([
    { n: '2', id: ID('a'), token: TOKEN }, { n: '3', id: ID('b'), token: TOKEN },
  ]);
  let h;
  try { h = make(qs); } catch (e) { assert.fail('harness: ' + e.message); }
  let html;
  html = h.api.buildWorksheetHtml(qs, 'Heat', {});
  assert.equal((html.match(/print-apps-link/g) || []).length, 1);
  assert.ok(html.indexOf('<header>Worksheet</header>') < html.indexOf('print-apps-link'), 'under the header');
  assert.ok(html.includes('polymathlc.com.sg/apps#' + expected));
  assert.match(html, /questions 2, 3/);
  const paper = h.api.buildWorksheetHtml(qs, 'Heat', { paper: { numbers: { q2: '29', q3: '30' } } });
  assert.match(paper, /questions 29, 30/);
  const none = h.api.buildWorksheetHtml([qs[0]], 'Heat', {});
  assert.doesNotMatch(none, /print-apps-link/);
});
