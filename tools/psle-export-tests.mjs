// 🎓 PSLE export choices (v1.492.0): psle-export.js's pure rules, its topic levels
// against CER's own map, and the wiring in app.js, index.html, export-options.js and
// the /psle portal. The browser checks are tools/psle-export-browser.mjs (CER's
// printer, preview and pop-up) and tools/psle-portal-browser.mjs (the portal).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PE = require('../psle-export.js');
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const APP = read('app.js');
const INDEX = read('index.html');
const XO = read('export-options.js');
const PORTAL = read('psle/index.html');

const E = (id, year, kind) => ({ id, year, kind });
const LIST = [E('a18', '2018', 'mcq'), E('b18', '2018', 'open'), E('c18', '2018', 'mcq'), E('b19', '2019', 'open'), E('a19', '2019', 'mcq')];
const ids = (l) => l.map((e) => e.id);

test('clean: the one door — defaults, unknown values, never both booklets off, answer not allowed', () => {
  assert.deepEqual(PE.clean(null), { question: true, answer: true, kinds: 'all', order: 'kind' });
  assert.deepEqual(PE.clean({ question: 'yes', kinds: 'x', order: 'z' }), PE.DEFAULTS);
  assert.deepEqual(PE.clean({ question: false, answer: false }), { question: true, answer: false, kinds: 'all', order: 'kind' });
  assert.deepEqual(PE.clean({ question: false, answer: true }), { question: false, answer: true, kinds: 'all', order: 'kind' });
  assert.deepEqual(PE.clean({ question: false, answer: true }, { answerAllowed: false }), { question: true, answer: false, kinds: 'all', order: 'kind' });
  assert.equal(PE.clean({ kinds: 'oeq', order: 'year' }).kinds, 'oeq');
});

test('plan: Questions filter, MCQ first, each half in the order given', () => {
  assert.deepEqual(ids(PE.plan(LIST, {}).list), ['a18', 'c18', 'a19', 'b18', 'b19']);
  assert.deepEqual(ids(PE.plan(LIST, { kinds: 'mcq' }).list), ['a18', 'c18', 'a19']);
  assert.deepEqual(ids(PE.plan(LIST, { kinds: 'oeq' }).list), ['b18', 'b19']);
  const p = PE.plan(LIST, {});
  assert.deepEqual(p.counts, { mcq: 3, oeq: 2 });
  assert.equal(p.multiYear, true);
});

test('plan: year by year, years in the order they first appear, MCQs first in each', () => {
  const p = PE.plan(LIST, { order: 'year' });
  assert.equal(p.order, 'year');
  assert.deepEqual(p.groups.map((g) => [g.year, ids(g.list), g.mcq, g.oeq]), [['2018', ['a18', 'c18', 'b18'], 2, 1], ['2019', ['a19', 'b19'], 1, 1]]);
  // Newest first in, newest first out (the portal's order).
  const rev = PE.plan(LIST.slice().reverse(), { order: 'year' });
  assert.deepEqual(rev.groups.map((g) => g.year), ['2019', '2018']);
});

test('plan: one year is never "year by year"; an empty filter is empty', () => {
  const one = LIST.filter((e) => e.year === '2018');
  const p = PE.plan(one, { order: 'year' });
  assert.equal(p.order, 'kind');
  assert.equal(p.multiYear, false);
  assert.equal(p.groups.length, 1);
  assert.equal(PE.plan(LIST.filter((e) => e.kind === 'mcq'), { kinds: 'oeq' }).list.length, 0);
  assert.equal(PE.showOrder(one), false);
  assert.equal(PE.showOrder(LIST), true);
});

test('plan is idempotent, with kindOf / yearOf supplied by the caller', () => {
  const items = LIST.map((e) => ({ bq: { kind: e.kind }, y: e.year, id: e.id }));
  const fns = { kindOf: (it) => it.bq.kind, yearOf: (it) => it.y };
  for (const c of [{}, { order: 'year' }, { kinds: 'mcq', order: 'year' }]) {
    const a = PE.plan(items, c, fns).list;
    assert.deepEqual(PE.plan(a, c, fns).list, a);
  }
});

test('titles, descriptions and cover lines', () => {
  assert.equal(PE.titleSuffix({ kinds: 'mcq' }), ' — Multiple choice');
  assert.equal(PE.titleSuffix({ kinds: 'oeq' }), ' — Open-ended');
  assert.equal(PE.titleSuffix({}), '');
  assert.equal(PE.describe({ question: false, answer: true, kinds: 'mcq' }), 'Answer booklet · MCQ only');
  assert.equal(PE.describe({ order: 'year' }, true), 'Question booklet and answer booklet · year by year');
  assert.equal(PE.coverFoot('question'), 'Question booklet');
  assert.equal(PE.coverFoot('answer', 'teacher'), "Answer booklet · Teacher's copy");
  assert.equal(PE.coverFoot('answer', 'parent'), "Answer booklet · Parent's copy");
});

test('sectionHtml: three rows, Order only for more than one year, answer locked when not allowed', () => {
  const one = PE.sectionHtml({}, { multiYear: false, counts: { mcq: 3, oeq: 0 } });
  assert.match(one, /data-pe-group="booklets"/);
  assert.match(one, /data-pe-group="kinds"/);
  assert.doesNotMatch(one, /data-pe-group="order"/);
  assert.match(one, /MCQ only \(3\)/);
  assert.match(one, /value="oeq" disabled/, 'a half with nothing in it cannot be chosen');
  const many = PE.sectionHtml({ order: 'year' }, { multiYear: true });
  assert.match(many, /data-pe-group="order"/);
  assert.match(many, /value="year" checked/);
  const locked = PE.sectionHtml({}, { answerAllowed: false, answerNote: 'Teachers only.' });
  assert.match(locked, /data-pe="answer"[^>]*disabled/);
  assert.match(locked, /Teachers only\./);
  assert.doesNotMatch(PE.sectionHtml({}, { answerNote: '<b>' }), /<b>/);
});

test('the topic levels are CER\'s own (app.js topicLevelMap, P3–P6)', () => {
  const at = APP.indexOf('const topicLevelMap = {');
  const body = APP.slice(at, APP.indexOf('};', at));
  const cer = {};
  for (const m of body.matchAll(/'([^']+)':\s*'(P[3-6])'/g)) cer[m[1]] = m[2];
  assert.ok(Object.keys(cer).length >= 20);
  assert.deepEqual(PE.TOPIC_LEVEL, cer);
  assert.deepEqual(PE.LEVELS, ['P3', 'P4', 'P5', 'P6']);
  // The colours are index.html's --accent-teal / blue / orange / purple (CER's levelColors).
  const varOf = (n) => new RegExp('--accent-' + n + ':\\s*(#[0-9a-f]{6})', 'i').exec(INDEX)[1].toLowerCase();
  assert.deepEqual(PE.LEVEL_COLOR, { P3: varOf('teal'), P4: varOf('blue'), P5: varOf('orange'), P6: varOf('purple') });
});

test('app.js: every PSLE print and preview goes through ppPsleApply; the half buttons keep their half', () => {
  const doPrint = APP.slice(APP.indexOf('async function ppDoPrint('), APP.indexOf('// Each of the three past-paper print buttons'));
  assert.match(doPrint, /const pe = ppPsleApply\(items, title, opts\);/);
  assert.match(doPrint, /ppPsleTrim\(built, pe\.choice\)/);
  const preview = APP.slice(APP.indexOf('function ppPreview('), APP.indexOf('// Preview a SAVED worksheet'));
  assert.match(preview, /ppPsleApply\(items, title, opts\)/);
  assert.match(APP, /if \(ctx\.psleChoice\) return ppPsleTrim\(/);
  assert.match(APP, /Object\.assign\(\{\}, ppPsleChoice\(\), \{ kinds: kind \}\)/);
  // The answer booklet's cover is placed before the key by the printer and the preview.
  assert.equal((APP.match(/_printFrontAnchor\(f\) === '__answer_key__'/g) || []).length, 2);
  // The simple view (#psle) prints through ppDoPrint, so it gets the choices too.
  assert.match(APP.slice(APP.indexOf('function psleRunPdf('), APP.indexOf('function psleRunPdf(') + 600), /ppDoPrint\(/);
  // Study Buddy's copy is never shaped by them (it marks from the whole key).
  const tutor = APP.slice(APP.indexOf('async function psleRunStudyBuddy('), APP.indexOf('// End Science PSLE simple view'));
  assert.doesNotMatch(tutor, /psleChoice|ppPsleApply/);
});

test('index.html loads psle-export.js before export-options.js; the pop-up asks app.js for the PSLE context', () => {
  const a = INDEX.indexOf('<script src="psle-export.js'), b = INDEX.indexOf('<script src="export-options.js');
  assert.ok(a > 0 && b > a);
  assert.match(XO, /root\.ppPsleExportContext\(handler\)/);
  assert.match(XO, /PE\.set\(PE\.read\(bg, psleOpts\)\)/);
  assert.match(APP, /window\.ppPsleExportContext = ppPsleExportContext/);
});

test('the /psle portal: CER\'s look, the shared rows, still behind the access code', () => {
  assert.match(PORTAL, /<script src="\.\.\/psle-export\.js/);
  assert.match(PORTAL, /PE\.sectionHtml\(choice, \{ multiYear: setYears\.length > 1, counts \}/);
  assert.match(PORTAL, /psle-pick psle-pick-year/);
  assert.match(PORTAL, /bookletLine\('answer'\)/);
  assert.match(PORTAL, /id="signin-form"/);
  assert.match(PORTAL, /const PSLE_PAGE_VERSION = 'v1\.4\.1';/);
});

test('year by year has ONE question cover, no divider per year (v1.493.0 / psle v1.4.1)', () => {
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const portal = fs.readFileSync(new URL('../psle/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /_ppPsleYearCoverHtml/, 'CER no longer makes a year cover');
  const apply = app.slice(app.indexOf('function ppPsleApply('), app.indexOf('function ppPsleTrim('));
  assert.ok(apply.length > 100, 'ppPsleApply found');
  assert.doesNotMatch(apply, /pageHtmlById/, 'ppPsleApply hands no year pages to the builder');
  assert.doesNotMatch(portal, /yearCoverBefore/, 'the portal makes no year cover');
});
