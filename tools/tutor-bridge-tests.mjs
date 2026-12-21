// 📖 The Study Buddy bridge and 🧭 the apps under one roof (v1.410.0).
//
// Every failure here is silent. The export writes into ANOTHER repository's
// collections in that repository's document shape: a field name that drifts
// on either side throws nothing — the worksheet opens in Study Buddy with its
// answer key showing to the student, or the class never sees the sheet the
// teacher set, or the PDF is uploaded to a folder nothing reads. So this
// harness reads BOTH repositories when the sibling checkout is beside this
// one, and pins the names against Study Buddy's own constants.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.error('✗ ' + name); } }
function cut(from, to, what) {
  const a = js.indexOf(from); if (a < 0) throw new Error('cannot find ' + what);
  const b = js.indexOf(to, a + from.length); if (b < 0) throw new Error('cannot find the end of ' + what);
  return js.slice(a, b);
}
const constOf = (src, name) => { const m = src.match(new RegExp('(?:const|var)\\s+' + name + '\\s*=\\s*[\'"]([^\'"]+)[\'"]')); return m ? m[1] : null; };

// ---- 🧭 one table, all apps -------------------------------------------------
const tools = cut('const POLYMATH_TOOLS = [', '];', 'POLYMATH_TOOLS');
ok('the tools table names Ans Key and Study Buddy', /key: 'anskey'/.test(tools) && /key: 'tutor'/.test(tools));
ok('every tool url is a RELATIVE sibling-folder hop ending in /', [...tools.matchAll(/url: '([^']+)'/g)].every(m => /^\.\.\/[a-z]+\/$/.test(m[1])));
ok('the tool folders are the REPO names', /url: '\.\.\/anskey\/'/.test(tools) && /url: '\.\.\/tutor\/'/.test(tools));
ok('the subject table still holds exactly the four subjects', (cut('const SUBJECT_APPS = [', '];', 'SUBJECT_APPS').match(/key: '/g) || []).length === 4);
const menu = cut('function subjectRenderMenu() {', '\nfunction subjectToggle', 'subjectRenderMenu');
ok('the switcher menu lists the tools under the subjects', /Your tools/.test(menu) && /POLYMATH_TOOLS\.map/.test(menu));
ok('a tool row is a real link (the href is the standalone app)', /href="\$\{escapeHtml\(t\.url\)\}"/.test(menu));
ok('a plain click opens the embedded page; a modified click is left to the browser',
  /e\.button !== 0 \|\| e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey\) return;/.test(js));

// ---- the sidebar and the embedded pages ---------------------------------------
const navStart = html.indexOf('<nav class="sidebar-nav">');
const nav = html.slice(navStart, html.indexOf('</nav>', navStart));
const apps = (nav.match(/<details class="nav-group" data-group="apps"[\s\S]*?<\/details>/) || [''])[0];
ok('the 🧭 Polymath Apps group exists and is open to every role', apps.length > 0);
ok('Study Buddy and Ans Key are pages of this portal', /data-page="tutor"/.test(apps) && /data-page="anskey"/.test(apps));
ok('both embedded pages exist', /id="page-tutor"/.test(html) && /id="page-anskey"/.test(html));
ok('the frames carry NO src at first paint — they load on first open', !/id="appEmbedFrame-tutor"[^>]*\ssrc=/.test(html) && !/id="appEmbedFrame-anskey"[^>]*\ssrc=/.test(html));
// v1.451.2: the embedded app must end AT the bottom of the window. The old
// "min-height: calc(100vh - 92px)" under a header taller than 92px pushed
// Study Buddy's bottom off screen (worse in the installed taskbar app).
ok('an embedded page is exactly the window tall (100dvh) and the frame flexes into what the header leaves',
  /\.app-embed-page\.active \{[^}]*height: 100dvh/.test(html) && /\.app-embed-frame \{[^}]*flex: 1 1 auto[^}]*min-height: 0/.test(html));
ok('no embed frame is sized from 100vh minus a guessed header height', !/\.app-embed-frame \{[^}]*calc\(100vh/.test(html));
ok('navigateTo points the frame on every navigation', /appEmbedOnNavigate\(page\)/.test(cut('function navigateTo(page) {', '\n}', 'navigateTo')));
ok('the embed url is derived from the tools table, never typed twice', /function _appEmbedUrl\(page, params\)[\s\S]{0,200}polymathToolFor\(/.test(js));

// ---- 📖 the export ----------------------------------------------------------------
const send = cut('async function tsendSend() {', '\n// A fresh Firestore document id', 'tsendSend');
ok('the sheet is built through the ONE preview builder', /_wsPreviewBuildHtml\(ctx, \{ noTags: true \}\)/.test(js));
ok('the A4 preview builds through the same builder', /const html = _wsPreviewBuildHtml\(ctx\);/.test(cut('async function renderWsPreview() {', '\nfunction _wsWritePreview(', 'renderWsPreview')));
ok('the hidden frame is packed with noTools — nothing is hung on a page about to be photographed', /noTools: true,/.test(cut('function _tsendRenderPages(ctx) {', '\nasync function tsendSend', '_tsendRenderPages')));
const pack = cut('function _wsPreviewPack(doc, opts) {', '\n// WORKSHEET QUICK EDIT', '_wsPreviewPack');
ok('the packer draws tools only when neither readOnly nor noTools', /const drawTools = !readOnly && !noTools;/.test(pack) && !/if \(!readOnly && idx !== 0\)/.test(pack));
ok('the packer marks the key sheets', /sh\.dataset\.kind = 'key'/.test(pack));
ok('the pills and bars are not hung on a noTools frame', /if \(!noTools\) pvsDecorateDoc\(doc\);/.test(pack) && /if \(!noTools\) pvoDecorateDoc\(doc\);/.test(pack));
ok('the live preview page count is not overwritten by the hidden frame', /\(readOnly \|\| noTools\) \? null : document\.getElementById\('wsPreviewPageCount'\)/.test(pack));
ok('a zoomed sheet is photographed through a transform on width 100%/zoom', /content\.style\.transform = 'scale\(' \+ z \+ '\)';/.test(js) && /content\.style\.width = \(100 \/ z\) \+ '%';/.test(js));
// html2canvas parks its working iframe under <body>, and the app's own print
// CSS (unwrapped into the frame) hides every child of body but #printOutput —
// a zero-size iframe, a 0×0 photograph of every page, and pdf-lib refusing the
// empty bytes with "Offset is outside the bounds of the DataView". The print
// rule is :not(#printOutput), which is id-level specificity, so the lift needs
// two :not(#…) of its own to win.
const pvCss = cut('const WS_PREVIEW_CSS = `', '`;', 'WS_PREVIEW_CSS');
ok('the preview CSS lifts html2canvas\'s working iframe out of the print CSS\'s body-wide hide',
  /body > \.html2canvas-container:not\(#[\w-]+\):not\(#[\w-]+\)\{ display:block !important/.test(pvCss));
ok('the print CSS still hides everything but #printOutput (the rule the lift exists for)', /body > \*:not\(#printOutput\) \{\s*display: none !important;/.test(html));
const jpg = cut('function _tsendCanvasToJpegBytes(', '\n}', '_tsendCanvasToJpegBytes');
ok('a blank photograph is refused IN WORDS before pdf-lib sees it', /!canvas\.width \|\| !canvas\.height\) throw new Error/.test(jpg));
ok('the bytes are checked for a JPEG SOI marker', /out\[0\] !== 0xff \|\| out\[1\] !== 0xd8\) throw new Error/.test(jpg));
ok('a sheet is pinned to ONE A4 with overflow hidden', /sheet\.style\.height = '297mm'/.test(js) && /sheet\.style\.overflow = 'hidden'/.test(js));
ok('the key pages travel by page number and the rows off the rendered key', /keyPages\.push\(i \+ 1\)/.test(send) && /_tsendKeyRows\(rdoc\)/.test(send));
ok('the frame document never shadows Firestore\'s doc()', !/const doc = frame\.contentDocument/.test(send) && /setDoc\(doc\(db, TSEND_COLLECTION/.test(send));
ok('with the key unticked, the key sheets are left out of the photograph', /if \(!includeKey\) sheets = sheets\.filter\(sh => sh\.dataset\.kind !== 'key'\);/.test(send));
ok('the class tick is honoured for an ADMIN only, in the handler', /const setForClass = _isAdmin\(\) && !!document\.getElementById\('tsendSet'\)/.test(send));
ok('the assignment is written only when set for the class', /if \(setForClass\) \{\s*await setDoc\(doc\(db, TSEND_ASSIGN_COLLECTION, docId\)/.test(send));
ok('the PDF goes up BEFORE the documents are written', send.indexOf('uploadBytes(') < send.indexOf('setDoc(doc(db, TSEND_COLLECTION'));
ok('the body carries an already-read key', /scanned: true/.test(send));
ok('a denied write is NAMED', /rules for ' \+ TSEND_COLLECTION/.test(send));
ok('the libraries are loaded on demand from two CDNs, never at first paint',
  !/<script[^>]*html2canvas/.test(html) && !/<script[^>]*pdf-lib/.test(html) && /TSEND_LIBS = \{[\s\S]*?jsdelivr[\s\S]*?cdnjs[\s\S]*?\}/.test(js));
ok('the three doors and the dialog are on window', ['tsendFromPreview', 'tsendFromBuilder', 'tsendFromSaved', 'tsendSend', 'tsendClose', 'appEmbedOpen'].every(f => js.includes('window.' + f + ' = ' + f + ';')));
ok('the three doors are wired in the markup', /onclick="tsendFromPreview\(\)"/.test(html) && /onclick="tsendFromBuilder\(\)"/.test(html) && /tsendFromSaved\('\$\{ws\.id\}'\)/.test(js));
ok('the dialog exists', /id="tsendOverlay"/.test(html) && /id="tsendGrades"/.test(html) && /id="tsendKey"/.test(html));

// ---- against Study Buddy ITSELF, when it is checked out beside this repo ---------
const tutorFile = path.join(path.dirname(root), 'tutor', 'index.html');
if (fs.existsSync(tutorFile)) {
  const t = fs.readFileSync(tutorFile, 'utf8');
  const pairs = [['TSEND_COLLECTION', 'COLLECTION'], ['TSEND_ASSIGN_COLLECTION', 'ASSIGN_COLLECTION'], ['TSEND_STORAGE_DIR', 'STORAGE_DIR'], ['TSEND_GRADE_DEFAULT', 'HINT_DEFAULT'], ['TSEND_TEACHER_NAME', 'ADMIN_DISPLAY_NAME']];
  for (const [mine, theirs] of pairs) ok(mine + ' matches Study Buddy\'s ' + theirs, constOf(js, mine) !== null && constOf(js, mine) === constOf(t, theirs));
  const grades = [...cut('const TSEND_GRADES = [', '];', 'TSEND_GRADES').matchAll(/key: '([a-z]+)'/g)].map(m => m[1]);
  const theirs = [...(t.match(/var GUIDANCE_GRADES = \[[\s\S]*?\];/) || [''])[0].matchAll(/key: '([a-z]+)'/g)].map(m => m[1]);
  ok('the help levels are Study Buddy\'s own keys, in order', grades.join() === theirs.join());
  // CER keeps the full vocabulary for old data and offers only live levels
  // on a new export. Exercise the declarations the picker actually uses.
  const levelCode = ['TOPIC_LEVELS', 'SEC1_RETIRED', 'LIVE_LEVELS', 'TSEND_LEVELS']
    .map(name => js.match(new RegExp('^const ' + name + ' = [^;]+;', 'm'))[0]).join('\n');
  const levels = vm.runInNewContext(levelCode + '\n({ all: TOPIC_LEVELS, retired: SEC1_RETIRED, sent: TSEND_LEVELS })');
  const accepted = vm.runInNewContext(t.match(/^var LEVELS = \[[^\]]+\];/m)[0] + '\nLEVELS');
  ok('both apps understand the same stored levels in order', accepted.length > 0 && levels.all.join() === accepted.join());
  ok('exports offer exactly the levels still taught in CER',
    levels.sent.join() === accepted.filter(lv => !levels.retired || lv !== 'S1').join());
  // Parse the query and invoke the same lookup a signed-in student uses.
  const opened = [], link = {
    URLSearchParams, location: { search: '?ws=thermometers', pathname: '/tutor/', hash: '' },
    history: { replaceState() {} }, currentUser: { uid: 'sample' }, wsEpoch: 0,
    worksheets: [{ id: 'thermometers' }], assignments: [], openWorksheet(id) { opened.push(id); }
  };
  const start = t.indexOf('var OPEN_LINK_ID ='), end = t.indexOf("document.getElementById('versionTag')", start);
  if (start < 0 || end <= start) throw new Error('Could not find the worksheet link handler');
  vm.runInNewContext(t.slice(start, end), link);
  await link.openFromLink();
  await link.openFromLink();
  ok('Study Buddy opens the worksheet named on its URL exactly once', opened.join() === 'thermometers');
  ok('Study Buddy reads the body fields this export writes', ['annotations', 'hints', 'marking', 'chat', 'key'].every(k => new RegExp('body\\.' + k + '\\b').test(t)));
  ok('Study Buddy\'s assignment card reads the fields the assignment carries', ['guidanceLocked', 'keyPages', 'keyRows', 'storagePath', 'pageCount', 'cover', 'active'].every(k => t.includes(k)));
  ok('Study Buddy carries the same tools table', /key: 'anskey'/.test(t) && /url: '\.\.\/anskey\/'/.test(t) && /key: 'tutor'/.test(t));
} else {
  console.log('  (tutor checkout not beside this repo — the cross-repo checks were skipped)');
}

console.log((fail ? '❌ ' : '✓ ') + pass + '/' + (pass + fail) + ' Study Buddy bridge checks passed');
process.exit(fail ? 1 : 0);
