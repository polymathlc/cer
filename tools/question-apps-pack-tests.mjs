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
  assert.match(app, /import '\.\/question-apps\.js\?v=4';/);
});

test('students see the app with the size controls in practice', () => {
  assert.match(app, /window\.QuestionApps\.resizableFrame\(b\) : window\.QuestionApps\.frame\(b\)/);
  const viewer = read('question-app-viewer.js');
  assert.match(viewer, /apps\.resizableFrame\(\{title, html:payload\.html, height:payload\.height\}\)/);
  assert.doesNotMatch(read('question-app.html'), /min-height:\s*(560|640)px/, 'a min-height would undo "smaller"');
});

test('apps/index.html reads one document signed out and never loads Firebase', () => {
  const page = read('apps/index.html');
  assert.match(page, /<script src="\.\.\/question-apps\.js\?v=4" defer><\/script>/);
  assert.match(page, /<script src="\.\.\/vendor\/qrcode-generator\.js" defer><\/script>/);
  assert.match(page, /apps\.packFirestoreUrl\(code\)/);
  assert.match(page, /apps\.verifiedPack\(code, apps\.packFromFirestore\(got\.json\)\)/);
  assert.match(page, /apps\.loadApp\(item/);
  assert.match(page, /apps\.resizableFrame\(/);
  assert.doesNotMatch(page, /firebase-app|gstatic\.com\/firebasejs|getFirestore/);
  // The only markup written is the shared renderer's (it escapes the title).
  // (and the page's own intro, put back as it was loaded).
  assert.deepEqual([...new Set(page.match(/innerHTML\s*=\s*[^;]+/g))].sort(), ['innerHTML = apps.resizableFrame({ title: payload.title || item.title, html: payload.html, height: payload.height || item.height })', 'innerHTML = packIntroHtml', 'innerHTML = window.QuestionApps.videoEmbed(item)']);
  assert.match(page, /var packIntroHtml = introEl\.innerHTML;/);
  // Additions are shown only when the protection answers.
  assert.match(page, /response\.status === 403/);
  assert.match(page, /apps\.packEntries\(pack, got\.live \? pack\.extras : \[\]\)/);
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


// ── ✨ v1.488.0: the page keeps growing after printing ──
test('video links: YouTube, Vimeo and our own uploads play in the page; anything else is a link; nothing unsafe', () => {
  assert.equal(apps.videoSource('https://youtu.be/dQw4w9WgXcQ?t=42').src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&start=42');
  assert.equal(apps.videoSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ').type, 'youtube');
  assert.equal(apps.videoSource('https://m.youtube.com/shorts/dQw4w9WgXcQ').type, 'youtube');
  assert.equal(apps.videoSource('https://vimeo.com/123456789').src, 'https://player.vimeo.com/video/123456789');
  const own = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/question-app-packs%2F1n6044k0d9%2Fv.mp4?alt=media&token=x';
  assert.equal(apps.videoSource(own).type, 'file');
  const other = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/cer-images%2Fx.mp4?alt=media&token=x';
  assert.equal(apps.videoSource(other).type, 'link', 'only our pack folder plays inside the page');
  assert.equal(apps.videoSource('https://example.com/v.mp4').type, 'link');
  for (const bad of ['http://youtu.be/dQw4w9WgXcQ', 'javascript:alert(1)', 'data:text/html,x', 'https://user:pw@x.com/', '', null]) assert.equal(apps.videoSource(bad), null, String(bad));
  const yt = apps.videoEmbed({ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Q3 <solution>' });
  assert.match(yt, /referrerpolicy="strict-origin-when-cross-origin"/, 'YouTube refuses to play with no referrer');
  assert.match(yt, /title="Q3 &lt;solution&gt;"/);
  assert.match(apps.videoEmbed({ url: own }), /<video src="[^"]+" controls playsinline/);
  assert.match(apps.videoEmbed({ url: 'https://example.com/v.mp4', title: 'X' }), /^<a class="pack-link" href="https:\/\/example.com\/v.mp4"/);
});

test('additions are cleaned: three kinds, safe links, published app ids, keys kept unique', () => {
  const list = apps.packExtras([
    { kind: 'video', url: 'https://youtu.be/dQw4w9WgXcQ', n: '3', title: '  Worked   solution ', key: 'eabc123' },
    { kind: 'app', id: ID('c'), token: TOKEN.toUpperCase(), title: '', height: 9999, key: 'eabc123' },
    { kind: 'link', url: 'https://polymathlc.com.sg/notes', note: 'Read before the test' },
    { kind: 'link', url: 'javascript:alert(1)' },
    { kind: 'app', id: 'nope', token: TOKEN },
    { kind: 'script', url: 'https://x.com' },
    null,
  ]);
  assert.equal(list.length, 3);
  assert.equal(list[0].title, 'Worked solution');
  assert.equal(list[0].n, '3');
  assert.equal(list[1].token, TOKEN);
  assert.equal(list[1].height, 900);
  assert.equal(list[1].title, 'Explore this question');
  assert.notEqual(list[1].key, list[0].key, 'a repeated key is replaced');
  assert.equal(list[2].note, 'Read before the test');
  assert.equal(apps.packExtras(Array.from({ length: 99 }, () => ({ kind: 'link', url: 'https://x.com' }))).length, apps.PACK_EXTRAS_MAX);
  assert.match(apps.newExtraKey(), /^[a-z0-9]{6,20}$/);
});

test('additions never change the printed code, and sit beside their question', () => {
  const code = apps.packCode(items);
  const extras = [
    { kind: 'video', url: 'https://youtu.be/dQw4w9WgXcQ', n: '3', title: 'Q3 video' },
    { kind: 'link', url: 'https://x.com/a', title: 'At the end' },
    { kind: 'video', url: 'https://youtu.be/dQw4w9WgXcQ', n: '99', title: 'Unknown question goes last' },
    { kind: 'app', id: ID('c'), token: TOKEN, n: '7', title: 'More for Q7' },
  ];
  const pack = apps.verifiedPack(code, { title: 'Heat', items, extras });
  assert.ok(pack, 'extras do not break the hash');
  assert.equal(pack.extras.length, 4);
  const order = apps.packEntries(pack, pack.extras).map(e => e.source + ':' + (e.item.title));
  assert.deepEqual(order, ['printed:Grasshopper lab', 'added:Q3 video', 'printed:Shadows', 'added:More for Q7', 'added:At the end', 'added:Unknown question goes last']);
  assert.deepEqual(apps.packEntries(pack, []).map(e => e.source), ['printed', 'printed']);
  assert.match(apps.PACK_LOCK_PROBE_URL, /\/questionAppPacks\/_lock_probe$/);
});

test('the editor in app.js: admins only, one save, the same folder the page plays from', () => {
  const cut = (from, to) => { const a = app.indexOf(from); const b = app.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
  const wl = cut('const APP_PACK_ADMINS = ', '// ── 📚 EVERY APP, EVERY TOPIC: the permanent page');
  assert.match(wl, /user\.emailVerified && APP_PACK_ADMINS\.indexOf\(email\) >= 0/);
  assert.match(wl, /updateDoc\(doc\(db, QA\.PACK_COLLECTION, _wl\.code\), \{\n\s+extras, title:/);
  assert.equal((wl.match(/updateDoc\(|setDoc\(|addDoc\(|deleteDoc\(/g) || []).length, 1, 'the editor writes in ONE place');
  assert.match(wl, /window\.QuestionApps\.PACK_VIDEO_FOLDER \+ code \+ '\/'/);
  assert.match(wl, /await _widgetPublishBlock\(block\)/, 'apps are published like a question\'s app');
  assert.match(wl, /orderBy\('createdAt', 'desc'\), limit\(WL_LIST_LIMIT\)/);
  assert.match(app, /const appsEdit = \/\^apps-edit=\(\[0-9a-z\]\{10\}\)\$\/\.exec\(hash\)/);
  assert.match(app, /if \(!selected && \/\^#apps-\(edit=\|library\$\)\/\.test\(window\.location\.hash\)\) return 'loginPage';/);
  assert.match(app, /uploadBytesResumable, getDownloadURL/);
  assert.match(read('index.html'), /<div class="nav-item admin-only" onclick="wlOpen\(\)"/);
  assert.match(read('apps/index.html'), /'https:\/\/polymathlc\.github\.io\/cer\/#apps-edit=' \+ code/);
});

// ── 📚 v1.489.0: every app, every topic, on one permanent page ──
const bankRow = (n, topic, extra = {}) => ({ topic, level: extra.level || 'P5', order: extra.order ?? 3, qid: 'q' + n, block: 'w' + n,
  title: 'App ' + n, q: 'Question ' + n, id: ID(n), token: TOKEN, height: 520, ...extra });

test('the every-app page: one fixed document that can never be a worksheet code', () => {
  assert.equal(apps.LIBRARY_ID, 'all-apps');
  assert.equal(apps.validPackCode(apps.LIBRARY_ID), false);
  assert.equal(apps.parsePackHash('#' + apps.LIBRARY_ID), '');
  assert.equal(apps.LIBRARY_URL, 'https://polymathlc.com.sg/apps');
  assert.equal(apps.libraryFirestoreUrl(), 'https://firestore.googleapis.com/v1/projects/mathgen--app/databases/(default)/documents/questionAppPacks/all-apps');
  assert.ok(Object.isFrozen(apps));
});

test('the bank comes in grouped by topic, in syllabus order, and stays in step', () => {
  const first = apps.mergeBankIntoLibrary(null, [bankRow(1, 'Heat'), bankRow(2, 'Water', { level: 'P4', order: 1 }), bankRow(3, 'Heat'), bankRow(4, '')]);
  assert.deepEqual(first.report, { added: 4, removed: 0, updated: 0 });
  assert.deepEqual(first.library.topics.map(t => t.name), ['Water', 'Heat', apps.LIBRARY_OTHER_TOPIC]);
  assert.deepEqual(first.library.topics[1].items.map(i => i.qid), ['q1', 'q3']);
  assert.ok(first.library.topics[1].items.every(i => i.src === 'bank' && i.kind === 'app'));
  // The admin renames, hides and adds; the bank changes; their edits stay.
  const lib = first.library;
  lib.topics[1].items[0].title = 'Hot and cold cups';
  lib.topics[1].items[0].note = 'Try the metal cup first';
  lib.topics[1].items[1].hidden = true;
  lib.topics[1].items.push({ kind: 'video', key: 'evideo0001', src: 'added', title: 'Heat lesson', url: 'https://youtu.be/dQw4w9WgXcQ' });
  const second = apps.mergeBankIntoLibrary(lib, [bankRow(1, 'Heat', { id: ID(7) }), bankRow(3, 'Heat'), bankRow(5, 'Water', { level: 'P4', order: 1 })]);
  assert.deepEqual(second.report, { added: 1, removed: 2, updated: 1 });
  const heat = second.library.topics.find(t => t.name === 'Heat');
  assert.deepEqual(heat.items.map(i => [i.title, i.hidden, i.src]), [['Hot and cold cups', false, 'bank'], ['App 3', true, 'bank'], ['Heat lesson', false, 'added']]);
  assert.equal(heat.items[0].id, ID(7), 'a changed app takes its new id');
  assert.equal(heat.items[0].note, 'Try the metal cup first');
  assert.ok(!second.library.topics.some(t => t.name === apps.LIBRARY_OTHER_TOPIC), 'an emptied topic goes');
  // Running it again changes nothing.
  assert.deepEqual(apps.mergeBankIntoLibrary(second.library, [bankRow(1, 'Heat', { id: ID(7) }), bankRow(3, 'Heat'), bankRow(5, 'Water', { level: 'P4', order: 1 })]).report, { added: 0, removed: 0, updated: 0 });
});

test('what students see: hidden items and empty topics out, search across titles, notes and topics', () => {
  const { library } = apps.mergeBankIntoLibrary(null, [bankRow(1, 'Heat'), bankRow(2, 'Water', { level: 'P4', order: 1 })]);
  library.topics[0].items[0].hidden = true;   // Water's only app
  library.topics[1].items.push({ kind: 'link', key: 'elink00001', src: 'added', title: 'Heat notes', note: 'conductors', url: 'https://example.com/notes' });
  const view = apps.libraryView(library);
  assert.deepEqual(view.topics.map(t => t.name), ['Heat']);
  assert.deepEqual(view.counts, { apps: 1, videos: 0, links: 1, topics: 1 });
  assert.equal(apps.libraryView(library, 'conductors').counts.links, 1);
  assert.equal(apps.libraryView(library, 'conductors').counts.apps, 0);
  assert.equal(apps.libraryView(library, 'heat').counts.apps, 1, 'the topic name matches');
  assert.equal(apps.libraryView(library, 'nothing here').topics.length, 0);
});

test('a stored library is cleaned: bad items out, unsafe links out, keys unique, caps held', () => {
  const lib = apps.cleanLibrary({ title: '  Every   app ', topics: [
    { name: 'Heat', level: 'p5', items: [
      { kind: 'app', id: ID(1), token: TOKEN, title: 'ok', src: 'bank', qid: 'q1', block: 'w1' },
      { kind: 'app', id: 'not-an-id', token: TOKEN },
      { kind: 'link', url: 'javascript:alert(1)' },
      { kind: 'video', url: 'http://youtu.be/dQw4w9WgXcQ' },
      { kind: 'link', url: 'https://example.com', key: 'same000001' },
      { kind: 'link', url: 'https://example.org', key: 'same000001' },
      { kind: 'app', id: ID(2), token: TOKEN, src: 'bank' }] },
    { name: '' }, null, { name: 'Heat', items: [{ kind: 'link', url: 'https://example.net' }] }] });
  assert.equal(lib.title, 'Every app');
  assert.equal(lib.topics.length, 1, 'the same topic twice is joined; nameless topics go');
  assert.equal(lib.topics[0].level, 'P5');
  const items = lib.topics[0].items;
  assert.deepEqual(items.map(i => i.url || i.id.slice(0, 1)), ['1', 'https://example.com/', 'https://example.org/', '2', 'https://example.net/']);
  assert.equal(new Set(items.map(i => i.key)).size, items.length);
  assert.equal(items[3].src, 'added', 'a bank item without its question is an addition');
  const many = apps.cleanLibrary({ topics: [{ name: 'Big', items: Array.from({ length: 500 }, (_, i) => ({ kind: 'link', url: 'https://example.com/' + i })) }] });
  assert.equal(many.topics[0].items.length, apps.LIBRARY_TOPIC_ITEMS_MAX);
});

test('apps/index.html: no code opens the every-app page, only while the protection is live', () => {
  const page = read('apps/index.html');
  assert.match(page, /startLibrary\(run\)/);
  assert.match(page, /location\.hash === '#all'/);
  assert.match(page, /apps\.libraryFirestoreUrl\(\)/);
  assert.match(page, /if \(!got\.live\) throw new Error\('missing'\);/);
  assert.match(page, /apps\.cleanLibrary\(apps\.packFromFirestore\(got\.json\)\)/);
  assert.match(page, /apps\.loadApp\(item/);
  assert.match(page, /#apps-library/);
  assert.ok(!/firebase-app|firebasejs/.test(page));
});

test('the editor: the bank comes in, the same add tabs, one setDoc, and saves keep it in step', () => {
  const block = app.slice(app.indexOf('// ── 📚 EVERY APP, EVERY TOPIC: the permanent page'), app.indexOf('// Build the worksheet print HTML'));
  assert.ok(block.length > 2000);
  assert.match(block, /mergeBankIntoLibrary\(/);
  assert.match(block, /await setDoc\(_wlLibRef\(\)/);
  assert.equal((block.match(/setDoc\(/g) || []).length, 2, 'the editor save and the after-save sync');
  assert.ok(!/updateDoc\(|deleteDoc\(|addDoc\(/.test(block));
  assert.match(block, /if \(_wl\.open && _wl\.view === 'library'\) return;/);
  assert.match(block, /if \(!snap\.exists\(\)\) return;/);
  assert.match(app, /if \(_wl\.view === 'library'\) return _wlTopicPicker/);
  assert.match(app, /if \(_wl\.view === 'library'\) \{ const ok = _wlLibPush\(extra\)/);
  assert.match(app, /if \(_wl\.view === 'library'\) return wlLibrarySave\(\);/);
  assert.match(app, /wlLibraryQuestionSaved\(q\)/);
  assert.match(app, /hash === 'apps-library' \? \[hash, 'library'\]/);
  assert.match(app, /if \(code === 'library'\) await wlLibraryOpen\(\);/);
});
