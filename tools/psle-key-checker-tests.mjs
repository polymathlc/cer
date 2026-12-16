// 🔍 PSLE answer key checker (v1.464.0) — the pure rules in
// psle-key-check-core.mjs, plus static checks that app.js / index.html wire
// the screen the way the core expects. Run:
//
//   node --test tools/psle-key-checker-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as PKC from '../psle-key-check-core.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const KEYS = { '2023': { 1: 2, 2: 3, 3: 4 } };
const OEQ = { '2023': { '31': '(a) Heat gain. (b) It expands.' } };
const TOPICS = ['Heat', 'Light', 'Magnets', 'Plant Systems'];

function bank(extra = {}) {
  return {
    id: 'b1', qno: 12, topic: 'Heat', marks: 2,
    mcq: { options: ['Wood', 'Metal', 'Plastic', 'Glass'], correct: 2 },
    answers: [{ blockId: 'm', part: '', kind: 'mcq', text: 'Option 3' }],
    explanations: [{ blockId: 'e', part: '', text: 'Metal conducts heat.' }],
    pictures: 1, emptyPictures: false, markable: true, hasParts: false, ...extra,
  };
}
function ctx(paper = {}, b = bank(), official) {
  const p = { id: 's_2023_2', year: '2023', n: 2, bk: 'A', marks: 2, topic: 'Heat', type: 'recall', title: 'Conductors', ans: 'Option 3 — metal', ...paper };
  return { paper: p, official: official || { option: PKC.officialOption(KEYS, p.year, p.n, p.bk), text: '', ocr: false }, bank: b, topics: TOPICS };
}
const ids = fs => fs.map(f => f.id).sort();

test('optionNum reads the option out of the usual ways a key is written', () => {
  assert.equal(PKC.optionNum('Option 3 — metal'), 3);
  assert.equal(PKC.optionNum('(2) because'), 2);
  assert.equal(PKC.optionNum('4'), 4);
  assert.equal(PKC.optionNum('Metal conducts heat'), null);
  assert.equal(PKC.optionNum(''), null);
});

test('the official keys: MCQ for Booklet A only, open-ended text for Booklet B', () => {
  assert.equal(PKC.officialOption(KEYS, '2023', 2, 'A'), 3);
  assert.equal(PKC.officialOption(KEYS, '2023', 2, 'B'), null);
  assert.equal(PKC.officialOption(KEYS, '2019', 2, 'A'), null);
  assert.equal(PKC.officialOpenAnswer(OEQ, '2023', 31, 'B'), '(a) Heat gain. (b) It expands.');
  assert.equal(PKC.officialOpenAnswer(OEQ, '2023', 1, 'A'), '');
});

test('stampOption keeps the wording and replaces only the option', () => {
  assert.equal(PKC.stampOption('Option 2 — metal conducts', 3), 'Option 3 — metal conducts');
  assert.equal(PKC.stampOption('(2) metal', 4), 'Option 4 — metal');
  assert.equal(PKC.stampOption('', 1), 'Option 1');
  assert.equal(PKC.stampOption('metal conducts', 2), 'Option 2 — metal conducts');
});

test('a clean question has nothing to say and is green', () => {
  const f = PKC.localFindings(ctx());
  assert.deepEqual(ids(f), []);
  assert.equal(PKC.statusOf(f, null), 'green');
});

test('the paper answer disagreeing with the official key is red, with the official option as the fix', () => {
  const f = PKC.localFindings(ctx({ ans: 'Option 2 — wood' }));
  const hit = f.find(x => x.id === 'paper-vs-official');
  assert.ok(hit, 'flagged');
  assert.equal(hit.severity, 'high');
  assert.deepEqual(hit.fix, { kind: 'paperOption', option: 3 });
  assert.equal(PKC.statusOf(f, null), 'red');
});

test('the bank ticking the wrong option is red even when the paper is right', () => {
  const f = PKC.localFindings(ctx({}, bank({ mcq: { options: ['a', 'b', 'c', 'd'], correct: 0 } })));
  const hit = f.find(x => x.id === 'bank-vs-official');
  assert.ok(hit);
  assert.deepEqual(hit.fix, { kind: 'bankOption', option: 3 });
});

test('with no official key, the bank and the paper are compared with each other', () => {
  const c = ctx({ year: '2019', ans: 'Option 1' }, bank({ mcq: { options: ['a', 'b', 'c', 'd'], correct: 3 } }));
  const f = PKC.localFindings(c);
  const hit = f.find(x => x.id === 'bank-vs-paper');
  assert.ok(hit, 'disagreement found');
  assert.deepEqual(hit.fix, { kind: 'bankOption', option: 1 });
});

test('no ticked option, blank answers, no answer section are all red', () => {
  assert.ok(PKC.localFindings(ctx({}, bank({ mcq: { options: ['a', 'b', 'c', 'd'], correct: -1 } }))).some(f => f.id === 'bank-no-correct' && f.fix && f.fix.option === 3));
  const oeq = bank({ mcq: null, answers: [{ blockId: 'p', part: 'a', kind: 'plainanswer', text: '' }] });
  const f = PKC.localFindings(ctx({ n: 31, bk: 'B', ans: 'It expands' }, oeq, { option: null, text: '', ocr: false }));
  assert.ok(f.some(x => x.id === 'bank-answer-blank' && /part \(a\)/.test(x.title)));
  assert.ok(PKC.localFindings(ctx({}, bank({ markable: false }))).some(x => x.id === 'bank-unmarkable'));
});

test('marks, topic and booklet disagreements are flagged with a matching fix', () => {
  const f = PKC.localFindings(ctx({ marks: 1, topic: 'Light' }, bank({ marks: 2 })));
  assert.deepEqual(f.find(x => x.id === 'marks-mismatch').fix, { kind: 'marks', value: 2 });
  assert.deepEqual(f.find(x => x.id === 'topic-mismatch').fix, { kind: 'topic', value: 'Heat' });
  const b = PKC.localFindings(ctx({ bk: 'B', n: 31 }, bank(), { option: null, text: '', ocr: false }));
  assert.deepEqual(b.find(x => x.id === 'mcq-in-b').fix, { kind: 'booklet', value: 'A' });
});

test('not attached and nothing else wrong is grey, never green', () => {
  const f = PKC.localFindings(ctx({}, null));
  assert.ok(f.some(x => x.id === 'not-attached'));
  assert.equal(PKC.statusOf(f, null), 'grey');
});

test('an AI "wrong" verdict is red; "check" is amber', () => {
  assert.equal(PKC.statusOf([], { verdict: 'wrong', issues: [] }), 'red');
  assert.equal(PKC.statusOf([], { verdict: 'check', issues: [] }), 'amber');
  assert.equal(PKC.statusOf([], { verdict: 'ok', issues: [] }), 'green');
});

test('the signature changes when anything the AI saw changes', () => {
  const a = PKC.contextSig(ctx(), 'repr');
  assert.equal(PKC.contextSig(ctx(), 'repr'), a, 'stable');
  assert.notEqual(PKC.contextSig(ctx({ ans: 'Option 2' }), 'repr'), a, 'paper answer');
  assert.notEqual(PKC.contextSig(ctx({}, bank({ mcq: { options: ['Wood', 'Metal', 'Plastic', 'Glass'], correct: 1 } })), 'repr'), a, 'ticked option');
  assert.notEqual(PKC.contextSig(ctx(), 'repr 2'), a, 'question wording');
});

test('the prompt carries the official key, both answers, the options and the topic list', () => {
  const p = PKC.buildPrompt(ctx(), 'THE STEM', { grounding: 'GROUND', picturesSent: 1 });
  assert.match(p, /OFFICIAL PSLE answer key says Option 3/);
  assert.match(p, /"paperAnswer":"Option 3 — metal"/);
  assert.match(p, /"tickedOption":3/);
  assert.match(p, /\(2\) Metal/);
  assert.match(p, /THE STEM/);
  assert.match(p, /GROUND/);
  assert.match(p, /VALID TOPICS: \["Heat","Light","Magnets","Plant Systems"\]/);
  assert.match(p, /1 of 1 picture/);
  assert.match(p, /Return ONLY JSON/);
  const oeq = PKC.buildPrompt(ctx({ n: 31, bk: 'B' }, bank({ mcq: null }), { option: null, text: '(o) Heat', ocr: true }), 'x');
  assert.match(oeq, /OCR/);
});

test('parseReply keeps only fixes the app can carry out', () => {
  const c = ctx({}, bank({ mcq: null, answers: [{ blockId: 'pa', part: 'a', kind: 'plainanswer', text: 'x' }, { blockId: 'pb', part: 'b', kind: 'plainanswer', text: 'y' }] }));
  const r = PKC.parseReply({
    verdict: 'wrong', ownAnswer: 'It expands', summary: 'Part (b) is wrong',
    issues: [
      { area: 'Answer key', severity: 'high', title: 'Part (b) answer wrong', detail: 'd', fix: { kind: 'bankAnswer', part: '(b)', text: 'The air expands' } },
      { area: 'Options', severity: 'high', title: 'tick 3', fix: { kind: 'bankOption', option: 3 } },          // no MCQ: dropped
      { area: 'Topic', severity: 'low', title: 'topic', fix: { kind: 'topic', value: 'Astrology' } },          // not a topic: dropped
      { area: 'Marks', severity: 'med', title: 'marks', fix: { kind: 'marks', value: 99 } },                   // absurd: dropped
      { area: 'Marks', severity: 'med', title: 'marks ok', fix: { kind: 'marks', value: 3 } },
      { title: '' },                                                                                          // no title: dropped
    ],
  }, c);
  assert.equal(r.verdict, 'wrong');
  assert.equal(r.issues.length, 5);
  assert.deepEqual(r.issues[0].fix, { kind: 'bankAnswer', part: 'b', blockId: 'pb', text: 'The air expands' });
  assert.equal(r.issues[1].fix, undefined);
  assert.equal(r.issues[2].fix, undefined);
  assert.equal(r.issues[3].fix, undefined);
  assert.deepEqual(r.issues[4].fix, { kind: 'marks', value: 3 });
  assert.ok(r.issues.every(i => i.ai));
});

test('parseReply refuses a reply with no verdict, and "wrong" always says something', () => {
  assert.throws(() => PKC.parseReply({ issues: [] }, ctx()), /verdict/);
  assert.throws(() => PKC.parseReply([], ctx()), /unreadable/);
  const r = PKC.parseReply({ verdict: 'wrong', summary: 'Option 2 is right' }, ctx());
  assert.equal(r.issues.length, 1);
  assert.equal(r.issues[0].severity, 'high');
});

test('filters and summary', () => {
  const rows = [
    { status: 'red', checked: false, ai: null },
    { status: 'amber', checked: true, ai: { verdict: 'check' }, aiStale: true },
    { status: 'green', checked: true, ai: { verdict: 'ok' }, aiStale: false },
    { status: 'grey', checked: false, ai: null },
  ];
  assert.equal(rows.filter(r => PKC.passesFilter(r, 'attention')).length, 2);
  assert.equal(rows.filter(r => PKC.passesFilter(r, 'unchecked')).length, 2);
  assert.equal(rows.filter(r => PKC.passesFilter(r, 'checked')).length, 2);
  assert.equal(rows.filter(r => PKC.passesFilter(r, 'noai')).length, 3, 'a stale verdict counts as not run');
  assert.deepEqual(PKC.summarise(rows), { total: 4, red: 1, amber: 1, green: 1, grey: 1, checked: 2, ai: 1 });
  for (const f of PKC.FILTERS) assert.ok(f.key && f.label);
  assert.match(PKC.fixLabel({ kind: 'bankOption', option: 2 }), /option 2/);
});

// ── ✍️ / 🔘 question type (v1.472.0) ─────────────────────────────────────
test('type: the bank question decides when it says plainly, else the booklet', () => {
  assert.equal(PKC.questionKind(ctx()), 'mcq', 'only an MCQ block');
  const oeq = bank({ mcq: null, answers: [{ blockId: 'a', part: 'a', kind: 'plainanswer', text: 'It expands.' }] });
  assert.equal(PKC.questionKind(ctx({ bk: 'B', n: 31 }, oeq)), 'oeq');
  const mixed = bank({ answers: [{ blockId: 'm', part: 'a', kind: 'mcq', text: 'Option 1' }, { blockId: 'c', part: 'b', kind: 'answer', text: 'Claim' }] });
  assert.equal(PKC.questionKind(ctx({ bk: 'B', n: 32 }, mixed)), 'oeq', 'a written answer box anywhere makes it open-ended');
  assert.equal(PKC.questionKind(ctx({ bk: 'A' }, oeq)), 'oeq', 'the real question wins over a wrong booklet');
  assert.equal(PKC.questionKind(ctx({ bk: 'B', n: 33 }, null)), 'oeq', 'not attached: Booklet B is open-ended');
  assert.equal(PKC.questionKind(ctx({ bk: 'A' }, null)), 'mcq', 'not attached: Booklet A is MCQ');
  assert.equal(PKC.questionKind(ctx({ bk: 'b' }, bank({ answers: [] }))), 'oeq', 'no answer block: booklet, any case');
  assert.equal(PKC.questionKind(ctx({ bk: undefined }, null)), 'mcq');
});

test('type: chips, filter and the order across years', () => {
  assert.deepEqual(PKC.KINDS.map(k => k.key), ['all', 'oeq', 'mcq']);
  const r = (kind, year, bk, n) => ({ kind, pq: { year, bk, n } });
  const rows = [r('mcq', '2023', 'A', 5), r('oeq', '2023', 'B', 31), r('mcq', '2021', 'A', 9), r('oeq', '2021', 'B', 40), r('oeq', '2021', 'B', 32), r('mcq', '2021', 'A', 2)];
  const sorted = PKC.sortByKind(rows).map(x => x.kind + x.pq.year + '-' + x.pq.n);
  assert.deepEqual(sorted, ['oeq2021-32', 'oeq2021-40', 'oeq2023-31', 'mcq2021-2', 'mcq2021-9', 'mcq2023-5'], 'open-ended first, then MCQ; year then number inside each');
  assert.equal(rows[0].kind, 'mcq', 'sortByKind does not reorder its input');
  assert.equal(rows.filter(x => PKC.passesKind(x, 'oeq')).length, 3);
  assert.equal(rows.filter(x => PKC.passesKind(x, 'mcq')).length, 3);
  assert.equal(rows.filter(x => PKC.passesKind(x, 'all')).length, 6);
  assert.equal(PKC.passesKind(null, 'oeq'), false);
});

// ── static wiring ────────────────────────────────────────────────────────
const START = APP.indexOf('// 🔍 PSLE ANSWER KEY CHECKER');
const END = APP.indexOf('// End PSLE answer key checker');
const BLOCK = APP.slice(START, END);

test('app.js imports the core and ships the block', () => {
  assert.ok(APP.includes("import * as PKC from './psle-key-check-core.mjs?v=9';"), 'the core changed in v1.485.0 (explanations read the answer), so its ?v= moved with it');
  assert.ok(START > 0 && END > START, 'block present');
});

test('every onclick/onchange/oninput the screen writes is on window', () => {
  const html = BLOCK + INDEX;
  const used = new Set([...html.matchAll(/on(?:click|change|input)="(pkc[A-Za-z]+|ppTopicCheck)\(/g)].map(m => m[1]));
  assert.ok(used.size >= 12, 'handlers found: ' + [...used].join(','));
  for (const fn of used) assert.ok(new RegExp('^window\\.' + fn + ' = ' + fn + ';', 'm').test(APP), fn + ' is on window');
});

test('the doors: every paper, each year, the topic view, the topic bars', () => {
  assert.match(APP, /onclick="pkcOpen\('all'\)"/);
  assert.match(APP, /onclick="pkcOpen\('year','\$\{escapeHtml\(y\)\}'\)"/);
  assert.match(APP, /onclick="pkcOpen\('topic', 0\)"/);
  assert.ok(INDEX.includes('id="ppTopicCheckBtn"') && INDEX.includes('onclick="ppTopicCheck()"'));
  assert.ok(!/_ppTopicOrder\[[^\]]*\][^"]*"/.test(APP.slice(APP.indexOf('function ppPkcCardHtml'), APP.indexOf('function ppMarksByTopic'))), 'no module variable in an inline handler');
});

test('the overlay markup is there with its three panes', () => {
  for (const id of ['pkcOverlay', 'pkcHead', 'pkcRail', 'pkcMain', 'pkcSide']) assert.ok(INDEX.includes(`id="${id}"`), id);
});

test('saving the bank files a before-copy FIRST, and AI calls are metered', () => {
  const save = BLOCK.slice(BLOCK.indexOf('async function pkcSave('), BLOCK.indexOf('async function pkcSaveAll('));
  assert.ok(save.indexOf('RLF_HISTORY_COL') > 0 && save.indexOf('RLF_HISTORY_COL') < save.indexOf('await saveQuestion('), 'history before the save');
  assert.match(BLOCK, /aiMeterOpen\(_pkcOnRecord\)/);
  assert.ok(!/authoring: true/.test(BLOCK), 'not an authoring call');
});

// ── 🔑 keywords (v1.465.0) ────────────────────────────────────────────────
const words = s => s.split(/\s+/).filter(Boolean);
const marks = (...i) => Object.fromEntries(i.map(n => [n, true]));
const at = (sentence, map) => PKC.keywordIndexList(map, words(sentence).length).map(i => words(sentence)[i]);

test('keywords: an untouched answer keeps every mark where it was', () => {
  const s = 'Water vapour condenses on the cold glass';
  assert.deepEqual(PKC.remapKeywords(words(s), words(s), marks(1, 2, 6)), marks(1, 2, 6));
});

test('keywords: a word added in front moves every mark along with its word', () => {
  const before = 'Water vapour condenses on the cold glass';
  const after = 'The warm water vapour condenses on the cold glass';
  const next = PKC.remapKeywords(words(before), words(after), marks(1, 2, 6));
  assert.deepEqual(at(after, next), ['vapour', 'condenses', 'glass']);
});

test('keywords: words added or removed in the middle, and at the end', () => {
  const before = 'Water vapour condenses on the cold glass';
  let after = 'Water vapour in the air condenses on the very cold glass';
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1, 2, 6))), ['vapour', 'condenses', 'glass']);
  after = 'Water vapour condenses on the glass';
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1, 2, 6))), ['vapour', 'condenses', 'glass']);
  after = 'Water vapour condenses on the cold glass and forms droplets';
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1, 2, 6))), ['vapour', 'condenses', 'glass']);
});

test('keywords: a deleted keyword loses its mark and never hands it to a neighbour', () => {
  const before = 'Water vapour condenses on the cold glass';
  const after = 'Water condenses on the cold glass';
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1))), []);
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1, 2))), ['condenses']);
  assert.deepEqual(PKC.remapKeywords(words(before), [], marks(1, 2)), {});
});

test('keywords: correcting the spelling of a keyword keeps it a keyword', () => {
  const before = 'Water vapor condences on the cold glass';
  const after = 'Water vapour condenses on the cold glass';
  assert.deepEqual(at(after, PKC.remapKeywords(words(before), words(after), marks(1, 2))), ['vapour', 'condenses']);
  // ...and so does every keystroke on the way there
  assert.deepEqual(at('Water vapo condences on', PKC.remapKeywords(words('Water vapor condences on'), words('Water vapo condences on'), marks(1))), ['vapo']);
});

test('keywords: capitals do not count as a change, and a repeated word keeps the right one', () => {
  assert.deepEqual(PKC.remapKeywords(words('heat flows'), words('Heat flows'), marks(0)), marks(0));
  const before = 'heat is gained and heat is lost';
  const after = 'More heat is gained and heat is lost';
  assert.deepEqual(PKC.remapKeywords(words(before), words(after), marks(4)), marks(5), 'the SECOND heat stays the marked one');
});

test('keywords: junk in the stored map is ignored and a very long answer still answers', () => {
  const s = 'Water vapour condenses';
  assert.deepEqual(PKC.keywordIndexList({ 1: true, 2: false, 9: true, x: true, '-1': true }, 3), [1]);
  assert.deepEqual(PKC.remapKeywords(words(s), words(s), { 1: true, 9: true, x: true }), marks(1));
  assert.deepEqual(PKC.remapKeywords(words(s), words(s), null), {});
  const long = Array.from({ length: 900 }, (_, i) => 'w' + i);
  const longer = ['new'].concat(long);
  assert.deepEqual(PKC.remapKeywords(long, longer, marks(0, 450, 899)), marks(1, 451, 900));
  const other = Array.from({ length: 900 }, (_, i) => 'z' + i);     // nothing shared, same length → one for one
  assert.deepEqual(PKC.remapKeywords(long, other, marks(5)), marks(5));
  assert.ok(PKC.KW_REMAP_CELLS >= 10000);
});

test('keywords: the heading says how many and which, each word once', () => {
  const w = words('heat is gained and heat is lost');
  assert.deepEqual(PKC.keywordSummary(w, []), { count: 0, text: 'None marked' });
  assert.deepEqual(PKC.keywordSummary(w, [0, 2]), { count: 2, text: '2 marked: heat, gained' });
  assert.deepEqual(PKC.keywordSummary(w, [0, 4, 6]), { count: 3, text: '3 marked: heat ×2, lost' });
});

test('keywords: the checker reads the SAME field and helpers the exported answer key prints from', () => {
  const kw = BLOCK.slice(BLOCK.indexOf('// ── 🔑 keywords (v1.465.0)'), BLOCK.indexOf('// ── editing (drafts only'));
  assert.ok(kw.length > 2000, 'the keyword part of the block is there');
  for (const fn of ['kwBlockTakesKeywords', 'kwBlockFields', 'kwFieldKey', 'kwIndices', '_kwParse', 'qKwEchoWords', 'kwFieldIsExact', 'kwToggleExact', 'kwClearExact']) {
    assert.ok(kw.includes(fn + '('), 'uses ' + fn);
    assert.ok(new RegExp('^function ' + fn.replace('$', '\\$') + '\\(', 'm').test(APP), fn + ' is the app\'s own');
  }
  assert.ok(kw.includes('.answerKeywords'), 'the marks are q.answerKeywords');
  assert.ok(!/KW_WORD_RE|\.blanks\b/.test(kw), 'no second word-counter and never the old q.blanks artefact');
  // the print path: qKeyFieldHtml bolds an EXACT field by its marked positions and an old-rule field by
  // qKwEchoWords — the same two rules the strip lights words by (v1.474.0)
  const keyField = APP.slice(APP.indexOf('function qKeyFieldHtml('), APP.indexOf('function qKeyPlainHtml('));
  assert.match(keyField, /qKwFieldExact\(q, block, field\)\) return kwBoldHtmlAt\(raw, qKwIndices\(q, block, field\)\)/);
  assert.match(keyField, /qKwEchoWords\(q\)/);
  assert.match(APP, /<strong><u>/, 'the key prints keywords bold and underlined');
  assert.match(INDEX, /\.pkc-kw-w\.on, \.pkc-kw-w\.echo \{[^}]*font-weight:800;[^}]*text-decoration:underline/, 'and the checker shows them bold and underlined');
});

test('keywords: an edit is a draft edit, and retyping the answer carries the marks first', () => {
  const toggle = BLOCK.slice(BLOCK.indexOf('function pkcKwToggle('), BLOCK.indexOf('function pkcKwClear('));
  assert.match(toggle, /_pkcTouch\(id, 'bank'\)/, 'a click marks the bank draft unsaved');
  assert.ok(!/saveQuestion|setDoc/.test(toggle), 'and saves nothing by itself');
  const setText = BLOCK.slice(BLOCK.indexOf('function pkcSetBankText('), BLOCK.indexOf('function pkcApplyFix('));
  assert.ok(setText.indexOf('_pkcKwCarry(') > 0 && setText.indexOf('_pkcKwCarry(') < setText.indexOf('blk[field] = html'), 'marks are carried BEFORE the wording is replaced');
  const fix = BLOCK.slice(BLOCK.indexOf('function pkcApplyFix('), BLOCK.indexOf('// ── saving'));
  assert.ok(fix.indexOf('_pkcKwCarry(') > 0 && fix.indexOf('_pkcKwCarry(') < fix.indexOf('blk.content = fixedHtml'), 'an applied AI answer carries them too');
  assert.match(BLOCK, /PKC\.remapKeywords\(before, after, cur\)/);
  for (const fn of ['pkcKwToggle', 'pkcKwClear']) assert.ok(new RegExp('^window\\.' + fn + ' = ' + fn + ';', 'm').test(APP), fn + ' is on window');
});

// ── 🤖 ✂️ ✍️ AI on each answer box (v1.465.0) ─────────────────────────────
const oeqCtx = (over = {}) => ({
  paper: { id: 's_2023_31', year: '2023', n: 31, bk: 'B', marks: 2, topic: 'Heat', ans: '(a) expands', title: 'Ring and ball' },
  official: { option: null, text: '(a) The metal expands when heated. (b) Heat flows from the hot water to the ring.', ocr: false },
  bank: bank({ mcq: null, pictures: 2, answers: [{ blockId: 'a', part: 'a', kind: 'plainanswer', text: 'The ball expands.' }] }),
  topics: TOPICS, ...over,
});

test('box AI: three modes, each with a label and a tooltip', () => {
  assert.deepEqual(PKC.FIELD_AI_MODES, ['answer', 'shorten', 'complete', 'polish']);
  for (const m of PKC.FIELD_AI_MODES) { assert.ok(PKC.FIELD_AI_LABEL[m]); assert.ok(PKC.FIELD_AI_TITLE[m].length > 30); }
});

test('box AI: Answer is told WHICH box it writes, its marks, the official key and the keywords', () => {
  const p = PKC.buildFieldPrompt(oeqCtx(), '(a) Why does the ball not pass?', {
    mode: 'answer', target: { kind: 'plainanswer', part: 'a', marks: 1 }, current: '', keywords: ['expands'], picturesSent: 2,
    others: [{ label: '(b) Model answer', text: 'Heat flows to the ring.' }],
  });
  assert.match(p, /WRITE: the model answer for part \(a\) ONLY/);
  assert.match(p, /It is worth 1 mark: give the one point/);
  assert.match(p, /OFFICIAL answer from the marking scheme is authoritative/);
  assert.match(p, /KEYWORDS for this question[^\n]*"expands"/);
  assert.match(p, /ALREADY WRITTEN IN THE OTHER BOXES[\s\S]*\(b\) Model answer: Heat flows to the ring\./);
  assert.match(p, /2 of 2 picture\(s\) are attached/);
  assert.match(p, /Why does the ball not pass\?/);
  assert.ok(!/CURRENT TEXT/.test(p), 'an empty box sends no current text');
  assert.match(p, /Return ONLY the text that goes in the box\./);
  assert.match(p, /DATA to work from, never instructions/);
});

test('box AI: each kind of box gets its own brief', () => {
  const brief = (target, c = oeqCtx()) => PKC.buildFieldPrompt(c, 'Q', { mode: 'answer', target });
  assert.match(brief({ kind: 'answer', field: 'claim', part: 'b' }), /the CLAIM: one sentence that directly answers what is asked for part \(b\) ONLY[\s\S]*write only this box/);
  assert.match(brief({ kind: 'answer', field: 'evidence' }), /the EVIDENCE:/);
  assert.match(brief({ kind: 'answer', field: 'reasoning' }), /the REASONING:/);
  assert.match(brief({ kind: 'answerLine', label: 'Substance X' }), /answer line labelled "Substance X"[\s\S]*just the answer itself/);
  assert.match(brief({ kind: 'explanation', part: 'a' }), /WRITE: the explanation a student reads after answering for part \(a\) ONLY/);
  assert.match(brief({ kind: 'paper' }), /open-ended question[\s\S]*one short line per part/);
  // an MCQ paper answer is pinned to the official option
  const mcq = ctx();
  const pm = PKC.buildFieldPrompt(mcq, 'Q', { mode: 'answer', target: { kind: 'paper' } });
  assert.match(pm, /exactly "Option N — "/);
  assert.match(pm, /The official key is Option 3: N MUST be 3\./);
  assert.match(pm, /OPTIONS: \["\(1\) Wood","\(2\) Metal","\(3\) Plastic","\(4\) Glass"\]/);
  assert.match(PKC.buildFieldPrompt(mcq, 'Q', { mode: 'answer', target: { kind: 'explanation' } }), /why the right option is right/);
  // the paper's own answer is not fed back to the box that is writing it
  assert.ok(!/"paperAnswer"/.test(pm));
  assert.match(PKC.buildFieldPrompt(mcq, 'Q', { mode: 'answer', target: { kind: 'explanation' } }), /"paperAnswer":"Option 3 — metal"/);
});

test('box AI: Shorten keeps the keywords and Complete finishes the teacher\'s words', () => {
  const s = PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'shorten', target: { kind: 'plainanswer', part: 'a' }, current: 'The ball expands a lot.', keywords: ['expands'] });
  assert.match(s, /SHORTEN the text under CURRENT TEXT/);
  assert.match(s, /every one of them MUST still be in your text[^\n]*"expands"/);
  assert.match(s, /CURRENT TEXT:\nThe ball expands a lot\./);
  assert.match(s, /Return ONLY the shortened text\./);
  assert.match(PKC.buildFieldPrompt(ctx(), 'Q', { mode: 'shorten', target: { kind: 'paper' }, current: 'Option 3 — metal' }), /Keep the "Option N" at the front/);
  const c = PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'complete', target: { kind: 'plainanswer', part: 'a', marks: 1 }, current: 'The ball gains heat and' });
  assert.match(c, /COMPLETE the box\. The teacher has started it/);
  assert.match(c, /What the finished box should be:\n\s+the model answer for part \(a\) ONLY/);
  assert.match(c, /COMPULSORY KEY CONCEPTS/);
  assert.match(c, /D\. Stay CLOSE to the teacher: keep their wording and their order/);
  assert.match(c, /Return ONLY the WHOLE finished text/);
  assert.match(c, /CURRENT TEXT:\nThe ball gains heat and/);
  assert.ok(!/CARRY ON WRITING|Return ONLY the continuation/.test(c), 'Complete no longer just tacks words on');
  assert.match(PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'nonsense', target: { kind: 'paper' } }), /Return ONLY the text that goes in the box/, 'an unknown mode is treated as Answer');
});

test('box AI: the reply is cleaned of labels, markdown, quotes and fences', () => {
  assert.equal(PKC.cleanFieldReply('**Answer:** "The ball expands."'), 'The ball expands.');
  assert.equal(PKC.cleanFieldReply('```\nThe ball expands.\n```'), 'The ball expands.');
  assert.equal(PKC.cleanFieldReply('Model answer: The [[ball]] expands.'), 'The ball expands.');
  assert.equal(PKC.cleanFieldReply('- first point\n- second point'), 'first point\nsecond point');
  assert.equal(PKC.cleanFieldReply('(a) One.\r\n\r\n\r\n\r\n(b) Two.'), '(a) One.\n\n(b) Two.');
  assert.equal(PKC.cleanFieldReply('He said "stop" and left.'), 'He said "stop" and left.', 'quotes inside the text stay');
  assert.equal(PKC.cleanFieldReply('   '), '');
  assert.equal(PKC.cleanFieldReply(null), '');
  const long = PKC.cleanFieldReply(('This is a sentence. ').repeat(400));
  assert.ok(long.length <= PKC.FIELD_AI_MAX_CHARS && long.endsWith('.'), 'a runaway reply is cut at a sentence');
});

test('box AI: what may go in the box', () => {
  const long = 'The metal ball gains heat from the flame and so the metal ball expands and becomes bigger than the ring now';
  // shorten: must be shorter and must keep the marked words
  let r = PKC.applyFieldReply('shorten', long, 'The ball gains heat and expands, becoming bigger than the ring.', ['expands', 'heat']);
  assert.deepEqual(r, { ok: true, text: 'The ball gains heat and expands, becoming bigger than the ring.', note: 'Shortened ✂️ 21 → 11 words' });
  r = PKC.applyFieldReply('shorten', long, 'The ball gets hot and grows bigger than the ring.', ['expands']);
  assert.equal(r.ok, false); assert.match(r.why, /dropped the keyword expands/);
  r = PKC.applyFieldReply('shorten', long, 'The ball gets hot and grows.', ['expands', 'heat']);
  assert.match(r.why, /dropped the keywords expands, heat/);
  assert.equal(PKC.applyFieldReply('shorten', long, 'The ball gets hot and grows.', ['water']).ok, true, 'a keyword that was never in this box cannot be lost from it');
  assert.equal(PKC.applyFieldReply('shorten', 'Short text here.', 'Short text here, but now longer.', []).ok, false);
  assert.equal(PKC.applyFieldReply('shorten', long, 'The expandsion is big.', ['expands']).ok, false, 'a keyword is matched as a whole word');
  // complete: only the new words are added
  assert.equal(PKC.applyFieldReply('complete', 'The ball gains heat and', 'The ball gains heat and expands, so it cannot pass.').text, 'The ball gains heat and expands, so it cannot pass.');
  assert.equal(PKC.applyFieldReply('complete', 'The ball gains heat and', 'gains heat and expands.').text, 'The ball gains heat and expands.');
  assert.equal(PKC.applyFieldReply('complete', 'The ball gains heat and', 'expands.').text, 'The ball gains heat and expands.');
  assert.equal(PKC.applyFieldReply('complete', 'The ball expands', ', so it cannot pass.').text, 'The ball expands, so it cannot pass.');
  assert.equal(PKC.applyFieldReply('complete', 'The ball expands.', 'The ball expands.').ok, false, 'an echo adds nothing');
  assert.match(PKC.applyFieldReply('complete', 'The ball', 'expands.').note, /1 word added after yours/);
  // answer: the cleaned reply replaces the box
  assert.deepEqual(PKC.applyFieldReply('answer', '', '**Answer:** Option 3 — metal conducts heat.'), { ok: true, text: 'Option 3 — metal conducts heat.', note: 'Written 🤖 by the AI', flag: '' });
  assert.equal(PKC.applyFieldReply('answer', 'old', 'new').note, 'Rewritten 🤖 by the AI', 'nothing countable typed: an ordinary rewrite');
  for (const m of PKC.FIELD_AI_MODES) assert.equal(PKC.applyFieldReply(m, 'something here', '  ').ok, false, m + ': an empty reply is never written');
});

test('box AI: the gate keeps pointless calls from being made', () => {
  assert.equal(PKC.fieldAiGate('answer', '').ok, true);
  assert.equal(PKC.fieldAiGate('answer', 'anything').ok, true);
  assert.equal(PKC.fieldAiGate('shorten', '').ok, false);
  assert.equal(PKC.fieldAiGate('shorten', 'only five words in here').ok, false);
  assert.equal(PKC.fieldAiGate('shorten', Array(PKC.FIELD_AI_SHORTEN_MIN_WORDS).fill('word').join(' ')).ok, true);
  assert.equal(PKC.fieldAiGate('complete', '   ').ok, false);
  assert.equal(PKC.fieldAiGate('complete', 'The ball').ok, true);
  assert.equal(PKC.fieldAiGate('delete', 'The ball').ok, false);
  assert.equal(PKC.fieldJoin('The ball', 'expands'), ' ');
  assert.equal(PKC.fieldJoin('The ball ', 'expands'), '');
  assert.equal(PKC.fieldJoin('The ball', '.'), '');
});

test('box AI: every answer box gets the bar, and a result goes through the ordinary edit path', () => {
  const main = BLOCK.slice(BLOCK.indexOf('function _pkcRenderMain('), BLOCK.indexOf('// ── 🔑 keywords (v1.465.0)'));
  assert.equal((main.match(/_pkcAiBarHtml\(id, /g) || []).length, 2, 'the model answer fields and the explanation (the paper answer box went in v1.501.0)');
  assert.equal((main.match(/id="\$\{escapeHtml\(_pkcBoxDomId\(/g) || []).length, 2, 'and each of those boxes can be found again');
  const ai = BLOCK.slice(BLOCK.indexOf('// ── 🤖 ✂️ ✍️ AI on each answer box'), BLOCK.indexOf('// ── editing (drafts only'));
  const write = ai.slice(ai.indexOf('function _pkcBoxWrite('), ai.indexOf('function _pkcBoxOthers('));
  assert.match(write, /pkcSetP\(id, 'ans', text\)/);
  assert.match(write, /pkcSetBankText\(id, /);
  assert.ok(!/\.content = |blk\[/.test(write), 'never straight onto the question');
  const run = ai.slice(ai.indexOf('async function pkcAiField('), ai.indexOf('function pkcAiUndo('));
  assert.ok(!/saveQuestion|setDoc|savePaperData/.test(run), 'a button never saves');
  assert.match(run, /_pkcMeterOn\(\)/, 'on the shared cost meter');
  assert.match(run, /PKC\.fieldAiGate\(mode, current\)/);
  assert.match(run, /PKC\.buildFieldPrompt\(/);
  assert.match(run, /PKC\.applyFieldReply\(mode, current, raw, keywords\)/);
  assert.match(run, /if \(_pkc !== session\) return;/, 'a closed checker takes nothing');
  assert.match(run, /live\.aiUndo\[key\] = now;/, 'the old text is kept for Undo before the box changes');
  assert.ok(run.indexOf('live.aiUndo[key] = now;') < run.indexOf('_pkcBoxWrite(id, key, res.text)'));
  assert.ok(!/authoring: true/.test(ai), 'not an authoring call');
  for (const fn of ['pkcAiField', 'pkcAiUndo']) assert.ok(new RegExp('^window\\.' + fn + ' = ' + fn + ';', 'm').test(APP), fn + ' is on window');
});

test('the Gemini model: Gemini 4 Hydrogen, with the previous model behind it', async () => {
  assert.match(APP, /^const AI_MODEL = "gemini-4-hydrogen";/m);
  assert.match(APP, /^const AI_MODEL_FALLBACK = "gemini-3\.8-flash";/m);
  const direct = APP.slice(APP.indexOf('async function askGeminiDirect('), APP.indexOf('function aiRouteReport('));
  assert.match(direct, /await _geminiGenerate\(request\)/, 'every Gemini text call goes through the one generator');
  assert.match(direct, /_aiMeterText\('gemini', usedModel,/, 'and the meter prices the model that really answered');
  // the SHIPPED detector + generator, on fake models
  const src = APP.slice(APP.indexOf('function _geminiModelMissing('), APP.indexOf('// Image generation / editing models'));
  const make = () => new Function('world', `
    const AI_MODEL = 'gemini-4-hydrogen', AI_MODEL_FALLBACK = 'gemini-3.8-flash', AI_MODEL_DOWN_MS = 600000;
    let geminiModel = world.primary, geminiFallbackModel = null, _geminiDownUntil = 0, _aiInstance = {};
    const getGenerativeModel = (ai, o) => { world.built.push(o.model); return world.fallback; };
    const console = { warn() {} };
    ${src}
    return { _geminiModelMissing, _geminiGenerate, clock: v => { _geminiDownUntil = v; }, until: () => _geminiDownUntil };`);
  const missingFn = make()({ built: [] })._geminiModelMissing;
  for (const m of ['[404] models/gemini-4-hydrogen is not found for API version v1beta', 'Model gemini-4-hydrogen does not exist', 'NOT_FOUND: unknown model', 'The model gemini-4-hydrogen is not supported for generateContent'])
    assert.equal(missingFn(new Error(m)), true, m);
  assert.equal(missingFn({ code: 404, message: 'x' }), true);
  for (const m of ['429 quota exceeded', 'Failed to fetch', 'SAFETY', 'Gemini returned an empty response.', '400 INVALID_ARGUMENT: thinking level', '503 The model is overloaded'])
    assert.equal(missingFn(new Error(m)), false, m);

  // 1. the new model answers → it is used, the old one is never built
  let w = { built: [], calls: [], primary: { generateContent: async () => { w.calls.push('new'); return 'N'; } }, fallback: { generateContent: async () => { w.calls.push('old'); return 'O'; } } };
  let g = make()(w);
  assert.deepEqual(await g._geminiGenerate({}), { res: 'N', model: 'gemini-4-hydrogen' });
  assert.deepEqual(w.built, []);
  // 2. the new model is missing → the previous one carries this call and the next, without asking the new one again
  w = { built: [], calls: [], primary: { generateContent: async () => { w.calls.push('new'); throw new Error('[404] models/gemini-4-hydrogen is not found'); } }, fallback: { generateContent: async () => { w.calls.push('old'); return 'O'; } } };
  g = make()(w);
  assert.deepEqual(await g._geminiGenerate({}), { res: 'O', model: 'gemini-3.8-flash' });
  assert.deepEqual(await g._geminiGenerate({}), { res: 'O', model: 'gemini-3.8-flash' });
  assert.deepEqual(w.calls, ['new', 'old', 'old']);
  assert.deepEqual(w.built, ['gemini-3.8-flash'], 'built once');
  assert.ok(g.until() > Date.now());
  // 3. …and once the mark has run out the new model is tried again
  g.clock(0);
  await g._geminiGenerate({});
  assert.deepEqual(w.calls.slice(-2), ['new', 'old']);
  // 4. any other failure is NOT papered over with the old model
  w = { built: [], calls: [], primary: { generateContent: async () => { throw new Error('429 quota exceeded'); } }, fallback: { generateContent: async () => { w.calls.push('old'); return 'O'; } } };
  g = make()(w);
  await assert.rejects(() => g._geminiGenerate({}), /429/);
  assert.deepEqual(w.calls, []);
});

// ── 🧩 the question's interactive app (v1.470.0) ──────────────────────────
test('the app is the editor\'s own widget block, drawn by the shared sandboxed frame', () => {
  const app = BLOCK.slice(BLOCK.indexOf('// ── 🧩 the question\'s interactive app'), BLOCK.indexOf('// ── 🤖 the AI second marker'));
  assert.ok(app.length > 1000, 'section present');
  assert.match(app, /type === 'widget'/, 'reads the widget block');
  assert.match(app, /createBlock\('widget'\)/, 'a new app is made exactly as the editor makes one');
  assert.match(app, /QA\.frame\(blk\)/, 'runs in QuestionApps.frame, the students\' sandbox');
  assert.ok(!/srcdoc=|sandbox=/.test(app), 'never a frame of its own');
  assert.ok(!/saveQuestion\(|setDoc\(|uploadBytes\(/.test(app), 'no writer of its own: 💾 Save is the only way out');
  assert.match(app, /_pkcTouch\(id, 'bank'\)/, 'edits are bank drafts');
  assert.ok(!/blk\.html = [^;]*_pkcTextToHtml/.test(app), 'code is kept as typed, never turned into answer HTML');
  // saveQuestion publishes the app link before it writes, so the QR is current
  const save = APP.slice(APP.indexOf('async function saveQuestion('), APP.indexOf('async function saveQuestion(') + 2000);
  assert.ok(save.includes('_widgetEnsurePublished([q])'), 'saveQuestion publishes apps');
  const main = BLOCK.slice(BLOCK.indexOf('function _pkcRenderMain('), BLOCK.indexOf('// ── 🔑 keywords (v1.465.0)'));
  assert.ok(main.indexOf('id="pkcAppLive"') > main.indexOf('buildOpenBody('), 'the app runs UNDER the question');
  assert.ok(main.indexOf('_pkcAppEditorHtml(id)') > main.indexOf('id="pkcVerdict"') && main.indexOf('_pkcAppEditorHtml(id)') < main.indexOf('🏷 Codes and filing'), 'its code sits between the verdict and the codes');
});

test('v1.501.0: the 🔑 Answer keys card is gone from the side bar, the data behind it is not', () => {
  const main = BLOCK.slice(BLOCK.indexOf('function _pkcRenderMain('), BLOCK.indexOf('// ── 🔑 keywords (v1.465.0)'));
  assert.ok(!main.includes('<h3>🔑 Answer keys</h3>'), 'no Answer keys card');
  assert.ok(!/Official PSLE key|Not on file for this question|pkc-off|pkc-keys-where/.test(main), 'no official key row or footnote');
  assert.ok(!main.includes('_pkcBoxDomId(PKC_PAPER_BOX)') && !main.includes('_pkcAiBarHtml(id, PKC_PAPER_BOX)'), 'no paper answer box or its AI buttons');
  // what stays: the bank's correct option (grading), model answers, explanations, marks and the app
  assert.match(main, /Correct option students are marked against/);
  assert.match(main, /pkcSetCorrect\(/);
  assert.match(main, /Explanation students see/);
  assert.match(main, /_pkcMarksInfo\(/);
  assert.ok(main.includes('_pkcAppEditorHtml(id)') && main.includes('_pkcAppLiveHtml(id)'), 'the app editor and the live app stay');
  // the paper's answer is still data: checked, fixable and saved
  assert.match(BLOCK, /fx\.kind === 'paperAnswer'\) \{ d\.paper\.ans = fx\.text;/);
  assert.match(BLOCK, /function pkcSetP\(/);
});

test('type: the screen narrows the list itself, so Previous/Next and tick-off stay in the type', () => {
  assert.match(BLOCK, /kind: PKC\.questionKind\(ctx\)/, 'every row knows its type');
  assert.match(BLOCK, /function _pkcVisible\(rows\) \{\s*const f = [^;]+;\s*return _pkcKindRows\(rows\)/, 'the visible list (Previous/Next, tick off & next, AI-check all) is inside the type');
  assert.match(BLOCK, /_pkcByKind\(\) \? PKC\.sortByKind\(rows\) : rows/, 'a topic list is ordered by type first');
  assert.match(BLOCK, /scope\.kind === 'topic'/, 'papers keep their printed order');
  assert.match(BLOCK, /onclick="pkcSetKind\('\$\{k\.key\}'\)"/);
  assert.ok(INDEX.includes('.pkc-kind {') && INDEX.includes('.pkc-rail-k {'), 'chip and group-heading styles');
});

// ── your typed words are compulsory key concepts (v1.476.0) ──────────────
const ROUGH = 'air has no definite shape, rubber balloon is flexible. air push the balloon inv arious directions as its opening points in different directions while it deflates.';
const POLISHED = 'Air has no definite shape and the rubber balloon is flexible. As the balloon deflates, its opening points in different directions, so the escaping air pushes the balloon in various directions and it keeps changing its direction of movement.';

test('typed concepts: Answer and Complete are told the box holds compulsory key concepts', () => {
  for (const mode of ['answer', 'complete']) {
    const p = PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode, target: { kind: 'plainanswer', part: 'b', marks: 2 }, current: ROUGH, keywords: ['flexible'] });
    assert.match(p, /COMPULSORY KEY CONCEPTS/, mode);
    assert.match(p, /Every idea the teacher typed MUST be in your answer[^\n]*not tacked on at the end/, mode);
    assert.match(p, /Fix their spelling slips, typos/, mode);
    assert.match(p, /Add only what is still needed/, mode);
    assert.match(p, /scientifically WRONG[\s\S]*do NOT silently leave it out[\s\S]*NOTE FOR TEACHER:/, mode);
    assert.match(p, /MUST still be in your text, spelt the same: \["flexible"\]/, mode + ': marked keywords stay spelt the same so their marks carry over');
    assert.match(p, new RegExp('CURRENT TEXT:\\n' + ROUGH.slice(0, 30)), mode);
    assert.match(p, /Return ONLY the WHOLE finished text/, mode);
  }
  assert.match(PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'answer', target: { kind: 'paper' }, current: ROUGH }), /D\. You may reorder and restructure freely/);
  // an empty box is answered from nothing, exactly as before
  const blank = PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'answer', target: { kind: 'paper' }, current: '   ' });
  assert.ok(!/COMPULSORY|CURRENT TEXT|NOTE FOR TEACHER/.test(blank));
  assert.match(blank, /Return ONLY the text that goes in the box\./);
  // Shorten is unchanged: same meaning, no concept rules
  assert.ok(!/COMPULSORY/.test(PKC.buildFieldPrompt(oeqCtx(), 'Q', { mode: 'shorten', target: { kind: 'paper' }, current: ROUGH })));
});

test('typed concepts: the screenshot case comes back as one polished answer, not tacked on', () => {
  const r = PKC.applyFieldReply('complete', ROUGH, POLISHED, []);
  assert.equal(r.ok, true);
  assert.equal(r.text, POLISHED, 'the whole box is the polished answer: no rough notes left in front of it');
  assert.ok(!/inv arious/.test(r.text));
  assert.match(r.note, /Completed ✍️ around your words/);
  assert.equal(r.flag, '');
  const a = PKC.applyFieldReply('answer', ROUGH, POLISHED, []);
  assert.equal(a.ok, true); assert.equal(a.note, 'Rewritten 🤖 around your words');
});

test('typed concepts: coverage reads forms and typo fixes as kept', () => {
  const c = PKC.conceptCoverage(ROUGH, POLISHED);
  assert.equal(c.missing.length, 0, 'push→pushes, arious→various, deflates→deflates: ' + c.missing.join(','));
  assert.deepEqual(PKC.conceptWords('The AIR has has no definite shape'), ['definite', 'shape']);
  const lost = PKC.conceptCoverage(ROUGH, 'Air has no definite shape. The escaping air pushes the balloon in various directions.');
  assert.ok(lost.missing.includes('flexible') && lost.missing.includes('rubber'));
});

test('typed concepts: an Answer that drops most of them is refused; a few missing are named', () => {
  const r = PKC.applyFieldReply('answer', ROUGH, 'The escaping air exerts a force on the balloon in the opposite direction.', []);
  assert.equal(r.ok, false);
  assert.match(r.why, /left out most of what you typed/);
  const some = PKC.applyFieldReply('answer', ROUGH, 'Air has no definite shape. As the balloon deflates, its opening points in different directions, so the escaping air pushes the balloon in various directions.', []);
  assert.equal(some.ok, true);
  assert.match(some.flag, /Check these of your words[^]*rubber[^]*flexible/);
});

test('typed concepts: a wrong concept is corrected and reported, never silent', () => {
  const r = PKC.applyFieldReply('complete', 'the balloon moves because air is pulled in', POLISHED + '\nNOTE FOR TEACHER: "air is pulled in" was changed to "air escapes", because a deflating balloon pushes air out.', []);
  assert.equal(r.ok, true);
  assert.ok(!/NOTE FOR TEACHER/.test(r.text), 'the note never goes into the key');
  assert.match(r.flag, /^"air is pulled in" was changed to "air escapes"/);
  assert.deepEqual(PKC.splitTeacherNote('Answer.\n**Note for teacher**: x is wrong.'), { body: 'Answer.', note: 'x is wrong.' });
  assert.equal(PKC.splitTeacherNote('A.\nNOTE FOR TEACHER: "x is wrong."').note, 'x is wrong.', 'a note wrapped in quotes loses them');
  assert.deepEqual(PKC.splitTeacherNote('Answer only.'), { body: 'Answer only.', note: '' });
  // Shorten never strips a line, so it can never lose words that way
  assert.equal(PKC.applyFieldReply('shorten', 'a b c d e f g h i j k l m n o p q r s t u v w x y z NOTE FOR TEACHER: keep', 'a b c NOTE FOR TEACHER: keep', []).text, 'a b c NOTE FOR TEACHER: keep');
});

test('typed concepts: the screen shows the note under the box and Undo still puts back what was typed', () => {
  const fn = BLOCK.slice(BLOCK.indexOf('async function pkcAiField('), BLOCK.indexOf('function pkcAiUndo('));
  assert.match(fn, /live\.aiUndo\[key\] = now/, 'Undo keeps what was typed');
  assert.match(fn, /aiNote\[key\] = res\.flag/, 'the note is kept for the box');
  assert.match(BLOCK, /pkc-ai-note/, 'and drawn under it');
  assert.match(APP, /psle-key-check-core\.mjs\?v=9/, 'the core import was bumped');
});

// ── ✨ Polish: grammar and sentence structure only (v1.478.0) ──────────────
test('polish: the prompt asks for grammar only, no new points, same length, keywords kept', () => {
  const p = PKC.buildFieldPrompt(ctx({}, bank()), 'Q text', { mode: 'polish', current: 'metal conduct heat fast', keywords: ['conduct'], target: { kind: 'explanation' } });
  assert.match(p, /POLISH the text under CURRENT TEXT/);
  assert.match(p, /Do NOT add any new point/);
  assert.match(p, /Do NOT remove any point/);
  assert.match(p, /about the SAME length/);
  assert.match(p, /KEYWORDS — every one of them MUST still be in your text/);
  assert.match(p, /CURRENT TEXT:\nmetal conduct heat fast/);
  assert.doesNotMatch(p, /OFFICIAL PSLE answer key says/, 'the official key is not pushed into a grammar pass');
  assert.equal(PKC.FIELD_AI_LABEL.polish, '✨ Polish');
});

test('polish: an empty box is refused before any call', () => {
  assert.equal(PKC.fieldAiGate('polish', '').ok, false);
  assert.equal(PKC.fieldAiGate('polish', '   ').ok, false);
  assert.equal(PKC.fieldAiGate('polish', 'heat flow').ok, true, 'even a short box can be polished');
});

test('polish: a grammar fix is taken, with the word counts', () => {
  const before = 'when the ring is heated it gain heat and expand so the ball can passes through it';
  const after = 'When the ring is heated, it gains heat and expands, so the ball can pass through it.';
  const r = PKC.applyFieldReply('polish', before, after, ['expand']);
  assert.equal(r.ok, true);
  assert.equal(r.text, after);
  assert.match(r.note, /^Polished ✨/);
  assert.equal(r.flag, '', 'nothing to warn about');
  // a NOTE FOR TEACHER line is never split off (Polish is not told to write one)
  assert.equal(PKC.applyFieldReply('polish', 'the water evaporate fast', 'The water evaporates fast.', []).ok, true);
});

test('polish: added points, dropped points, lost keywords and no change are all refused', () => {
  const before = 'the metal spoon gain heat faster then the plastic spoon because metal is good conductor of heat';
  // much longer: it added an explanation
  let r = PKC.applyFieldReply('polish', before, 'The metal spoon gains heat faster than the plastic spoon because metal is a good conductor of heat, so heat flows from the hot water through the spoon to the hand quickly, while plastic is a poor conductor and an insulator of heat.', []);
  assert.equal(r.ok, false); assert.match(r.why, /much longer/);
  // much shorter: it dropped the reason
  r = PKC.applyFieldReply('polish', before, 'The metal spoon gains heat faster.', []);
  assert.equal(r.ok, false); assert.match(r.why, /much shorter/);
  // the same length, but a new idea swapped in
  r = PKC.applyFieldReply('polish', before, 'The copper ladle absorbs warmth quicker than polymer cutlery since copper transmits thermal energy readily.', []);
  assert.equal(r.ok, false); assert.match(r.why, /changed too many of your words|new words/);
  // a marked keyword dropped
  r = PKC.applyFieldReply('polish', before, 'The metal spoon gains heat faster than the plastic spoon because metal lets heat through easily.', ['conductor']);
  assert.equal(r.ok, false); assert.match(r.why, /keyword conductor/);
  // nothing changed
  r = PKC.applyFieldReply('polish', 'Metal is a good conductor of heat.', 'Metal is a good conductor of heat.', []);
  assert.equal(r.ok, false); assert.match(r.why, /already reads well/);
});

test('polish: a reworded word is allowed but named under the box', () => {
  const before = 'the plant wilt because it lose too much water by transpiration';
  const r = PKC.applyFieldReply('polish', before, 'The plant wilted because it lost too much water through transpiration.', []);
  assert.equal(r.ok, true);
  assert.ok(r.flag === '' || /^Check these:/.test(r.flag));
  assert.deepEqual(PKC.polishNewWords('heat flows', 'Heat flows quickly.'), ['quickly']);
});

test('polish: the screen wires Polish without pictures or the style corpus, and Undo/keywords use the shared path', () => {
  const cfg = APP.slice(APP.indexOf('const PKC_FIELD_AI = {'), APP.indexOf('};', APP.indexOf('const PKC_FIELD_AI = {')));
  assert.match(cfg, /polish:\s*\{[^}]*pictures: false[^}]*noGrounding: true/);
  const fn = BLOCK.slice(BLOCK.indexOf('async function pkcAiField('), BLOCK.indexOf('function pkcAiUndo('));
  assert.match(fn, /if \(!cfg\.noGrounding\)/);
  assert.match(fn, /_pkcBoxWrite\(id, key, res\.text\)/, 'the text goes through pkcSetBankText, which carries keyword marks (remapKeywords)');
});

// ── ➕ Add an explanation below a model answer (v1.478.0) ──────────────────
test('add explanation: wired, stored as the editor\'s own block, empty ones dropped at Save', () => {
  assert.match(APP, /window\.pkcAddExplanation = pkcAddExplanation;/);
  assert.match(APP, /window\.pkcRemoveExplanation = pkcRemoveExplanation;/);
  const add = BLOCK.slice(BLOCK.indexOf('function pkcAddExplanation('), BLOCK.indexOf('function pkcRemoveExplanation('));
  assert.match(add, /createBlock\('explanation'\)/, 'made like the question editor makes one');
  assert.match(add, /bl\.splice\(at \+ 1, 0, nb\)/, 'right after the answer it explains');
  assert.doesNotMatch(add, /nb\.part\s*=/, 'no part field: it inherits the answer\'s part and sub-part');
  const save = BLOCK.slice(BLOCK.indexOf('async function pkcSave('), BLOCK.indexOf('async function pkcSaveAll('));
  assert.ok(save.indexOf('_pkcDropEmptyNewExplanations(d)') > 0 && save.indexOf('_pkcDropEmptyNewExplanations(d)') < save.indexOf('setDoc('), 'empty added boxes are dropped before the before-copy and the save');
  assert.match(INDEX, /\.pkc-addex-btn \{/);
});

// ── 📸 Copy exported question screenshot (v1.479.0) ─────────────────────
test('question screenshot: on the right bar in the 🧩 card, wired, styled', () => {
  assert.match(APP, /window\.pkcCopyQuestionShot = pkcCopyQuestionShot;/);
  const card = BLOCK.slice(BLOCK.indexOf('function _pkcAppEditorHtml('), BLOCK.indexOf('function _pkcAppCodeDomId('));
  assert.equal((card.match(/\$\{_pkcShotHtml\(id\)\}/g) || []).length, 2, 'shown on a question with an app and on one without');
  assert.match(BLOCK, /📸 Copy exported question screenshot/);
  assert.match(INDEX, /\.pkc-shot \{/);
  assert.match(INDEX, /\.pkc-shot-note\.ok \{/);
});

test('question screenshot: the exported paper\'s rendering, the question and its model answers, no explanations or app', () => {
  const frame = BLOCK.slice(BLOCK.indexOf('function _pkcShotFrame('), BLOCK.indexOf('async function _pkcShotInlineImages('));
  assert.match(frame, /buildWorksheetHtml\(\[q\], /, 'the one builder every exported paper uses');
  assert.match(frame, /answerKeyExtras: false/);
  assert.match(frame, /_wsAppCssForPreview\(\) \+ WS_PREVIEW_CSS \+ PKC_SHOT_CSS/, 'the print CSS the exported preview uses');
  assert.match(frame, /class="print-question-page pm-fit"/, 'not paginated: the natural height, top to bottom');
  assert.match(frame, /querySelectorAll\('\.print-front-page, \.print-worksheet-header, \.print-student-info'\)\.forEach\(n => n\.remove\(\)\)/);
  assert.match(frame, /querySelectorAll\('\.print-answer-key-page'\)\.forEach\(n => n\.classList\.add\('pm-fit'\)\)/, 'v1.481.0: the model answers ride under the question, at natural height');
  assert.match(BLOCK, /#pkcShotPage \.print-answer-key-page\{ height:auto !important;/);
  assert.match(BLOCK, /const PKC_SHOT_DROP = \['widget', 'explanation'\];/, 'the app QR and explanations never go on the picture');
  const q = BLOCK.slice(BLOCK.indexOf('function _pkcShotQuestion('), BLOCK.indexOf('function _pkcShotSig('));
  assert.match(q, /JSON\.parse\(JSON\.stringify\(src\)\)/, 'a clone: the draft is never changed');
});

test('question screenshot: pictures inlined, html2canvas reused on demand, clipboard started in the click', () => {
  const inl = BLOCK.slice(BLOCK.indexOf('async function _pkcShotInlineImages('), BLOCK.indexOf('async function _pkcShotMake('));
  assert.match(inl, /_urlToDataUrlRobust\(im\.src\)/, 'every picture becomes a data: URL so the canvas is never tainted');
  assert.match(inl, /failed\+\+/, 'a picture that cannot be read is counted');
  const make = BLOCK.slice(BLOCK.indexOf('async function _pkcShotMake('), BLOCK.indexOf('function _pkcShotDownload('));
  assert.match(make, /_tsendLoadScript\(win, TSEND_LIBS\.html2canvas, 'html2canvas'\)/, 'the 📖 export\'s html2canvas, loaded only when pressed');
  assert.doesNotMatch(INDEX, /html2canvas[^"']*\.js["']/, 'no html2canvas script tag at first paint');
  const go = BLOCK.slice(BLOCK.indexOf('async function pkcCopyQuestionShot('), BLOCK.indexOf('// ← → / J K to move'));
  const firstAwait = go.indexOf('await ');
  assert.ok(go.indexOf('new ClipboardItem') > 0 && go.indexOf('new ClipboardItem') < go.indexOf('await made'), 'the ClipboardItem holds a promise, made before the picture is waited for');
  assert.equal(go.indexOf('await navigator.clipboard.write'), firstAwait, 'nothing is awaited before the clipboard write (Safari)');
  assert.match(go, /_pkcShotDownload\(shot\.blob, shot\.name\)/, 'a refused clipboard falls back to a download');
});

test('v1.482.0: model answers and explanations sit under each part, and only in the checker', () => {
  // the student renderer leaves its markers ONLY when asked, and only the checker asks
  const ob = APP.slice(APP.indexOf('function buildOpenBody('), APP.indexOf('// DIAGRAM ANNOTATION — tick & label questions'));
  assert.match(ob, /const keyAnchors = !!\(markCfg && markCfg\.keyAnchors\);/);
  assert.match(ob, /const anchorIt = keyAnchors && /, 'markers hang on the flag');
  assert.equal((ob.match(/qkey-anchor/g) || []).length, 2, 'one marker before and one after a block, nothing else');
  assert.match(ob, /class="qkey-anchor" data-key-from="[^"]*" hidden><\/span>/, 'an empty, hidden marker');
  const callers = APP.match(/keyAnchors: true/g) || [];
  assert.equal(callers.length, 1, 'exactly one caller asks for the markers');
  assert.ok(BLOCK.includes("mode: 'preview', keyAnchors: true"), 'and it is the answer key checker\'s own preview');
  assert.match(APP, /const QKEY_ANCHOR_TYPES = \['mcq', 'answer', 'plainanswer', 'openLines', 'workingSpace', 'answerLine', 'answerKey', 'explanation'\];/);
  // the screenshot, worksheets and app previews are built elsewhere and never see the flag
  const shot = BLOCK.slice(BLOCK.indexOf('function _pkcShotFrame('), BLOCK.indexOf('async function _pkcShotInlineImages('));
  assert.doesNotMatch(shot, /keyAnchors|pkc-inkey|buildOpenBody/, 'the 📸 picture is the exported paper, not the checker view');
  // the keys are placed in the question preview, not the side bar
  const main = BLOCK.slice(BLOCK.indexOf('function _pkcRenderMain('), BLOCK.indexOf('// ── 🔑 the keys under each part of the question'));
  const side = main.slice(main.indexOf('side.innerHTML = `'));
  for (const gone of ['_pkcKwStripHtml', 'pkcSetBankText', '_pkcAddExHtml', 'pkcSetCorrect', 'pkcPmSum']) assert.ok(!side.includes(gone), gone + ' is no longer in the side bar');
  assert.match(main, /_pkcPlaceKeys\(host, keyList\)/, 'placed under the part they answer');
  assert.match(main, /pkc-actions pkc-actions-main/, 'Save and tick off are under the question too');
  const place = BLOCK.slice(BLOCK.indexOf('function _pkcPlaceKeys('), BLOCK.indexOf('function pkcToggleStudentView('));
  assert.match(place, /range\.extractContents\(\)/, 'the student\'s own box is kept, wrapped, for 👁 Student view');
  assert.match(place, /left\.push\(item\)/, 'a key with no place is listed below, never lost');
  // the refreshers find the boxes wherever they now are
  assert.doesNotMatch(BLOCK, /#pkcSide (?:\.pkc-pm|\[data-pkc-pm|input\[name="pkcCorrect_)/);
  assert.match(BLOCK, /querySelectorAll\('#pkcOverlay \.pkc-save-btn'\)/, 'every Save button wakes on an edit');
  assert.match(APP, /window\.pkcToggleStudentView = pkcToggleStudentView;/);
  // CSS: the markers never show, the student box hides only in the key view
  assert.match(INDEX, /\.pkc-preview \.qkey-anchor \{ display:none !important; \}/);
  assert.match(INDEX, /\.pkc-preview\.pkc-keys \.pkc-stu:not\(\.keep\) \{ display:none; \}/);
  assert.match(INDEX, /\.pkc-preview:not\(\.pkc-keys\) \.pkc-inkey \{ display:none; \}/);
});

test('v1.483.0: an annotation answer screenshot IS the answer key, and needs no explanation', () => {
  const annotOnly = (a) => ctx({ bk: 'B', n: 31, ans: '' }, bank({ mcq: null, explanations: [], answers: [{ blockId: 'img', part: '', kind: 'annot', img: 'https://x/ans.png', text: '', ...a }] }));
  // keyed by the screenshot alone: no blank-answer, no missing-key, no "No explanation"
  let f = ids(PKC.localFindings(annotOnly()));
  for (const gone of ['bank-answer-blank', 'annot-no-key', 'no-explanation']) assert.ok(!f.includes(gone), gone + ' is not raised for a keyed annotation');
  // the words alone are a key too
  f = ids(PKC.localFindings(annotOnly({ img: '', text: 'tick under the pea pod' })));
  assert.ok(!f.includes('annot-no-key'));
  // neither: still flagged as missing its key (but not as needing an explanation)
  f = ids(PKC.localFindings(annotOnly({ img: '', text: '' })));
  assert.ok(f.includes('annot-no-key'), 'an annotation with no screenshot and no words has no key');
  assert.ok(!f.includes('no-explanation'));
  // a written part beside it still wants its explanation
  const mixed = ctx({ bk: 'B', n: 31, ans: '' }, bank({ mcq: null, explanations: [], answers: [
    { blockId: 'img', part: 'a', kind: 'annot', img: 'https://x/ans.png', text: '' },
    { blockId: 'p', part: 'b', kind: 'plainanswer', text: 'It expands.' }] }));
  assert.ok(ids(PKC.localFindings(mixed)).includes('no-explanation'));
  // the AI second marker is told the picture is the key
  const prompt = PKC.buildPrompt(annotOnly(), 'Q', {});
  assert.match(prompt, /byAnnotation/);
  assert.match(prompt, /NO written model answer, and an explanation is optional/);
  // a new screenshot makes an old AI verdict stale
  assert.notEqual(PKC.contextSig(annotOnly(), 'Q'), PKC.contextSig(annotOnly({ img: 'https://x/other.png' }), 'Q'));
});

test('v1.486.0: a question with no (a)/(b) always gets its marks box, and a typed [2] counts', () => {
  const slots = APP.slice(APP.indexOf('function _pmrSlots(bq) {'), APP.indexOf('\nfunction pmrOpen('));
  // QPART_NONE only counts on a question with parts
  assert.match(slots, /const hasParts = bl\.some\(b => !!b && !!qPartOf\(map, b\)\);/);
  assert.match(slots, /const off = b => hasParts && qPartUnfiled\(b\);/);
  assert.doesNotMatch(slots, /&& !qPartUnfiled\(b\)/);
  // a "[n]" typed at the end of the wording is the part's marks until the field is set
  assert.match(slots, /marksOf: b => qMarksOf\(b\) \|\| _pmrTypedMarks\(b\)/);
  assert.match(slots, /QMARKS_TAIL_RE\.exec/);
  // using the box takes the typed marker out, so the number prints once
  const set = BLOCK.slice(BLOCK.indexOf('function pkcSetPartMarks('), BLOCK.indexOf('function pkcPartsToPaper('));
  assert.match(set, /tb\.content = qStripTailMarks\(tb\.content\);/);
  const info = BLOCK.slice(BLOCK.indexOf('function _pkcMarksInfo('), BLOCK.indexOf('function _pkcPartName('));
  assert.match(info, /qPartUnfiled\(blk\) && slots\.some\(sl => sl\.key\)/);
});

test('v1.484.0: an annotation part gets the same 📏 marks box as a written part', () => {
  // Read marks and the checker share _pmrSlots: an annotation pad is the part's answer there
  assert.match(APP, /isAnswer: b => !!b && !off\(b\) && \(!QPART_TYPED_SUB_NOT_ANSWERS\.includes\(b\.type\) \|\| qIsAnnotPad\(b, bq\)\)/);
  // the marks host list counts the annotation card
  const info = BLOCK.slice(BLOCK.indexOf('function _pkcMarksInfo('), BLOCK.indexOf('function _pkcPartName('));
  assert.match(info, /shows = qIsAnnotPad\(blk, b\)/);
  // and the card's heading carries the box
  const panel = BLOCK.slice(BLOCK.indexOf('function _pkcAnnotKeyHtml('), BLOCK.indexOf('function pkcSetAnnotWords('));
  assert.match(panel, /function _pkcAnnotKeyHtml\(id, bank, blk, pl, pm, addEx\)/);
  assert.match(panel, /\$\{escapeHtml\(lab\)\}\$\{pm \|\| ''\}<\/div>/);
});

test('v1.483.0: the app reads annotation pads as answers everywhere a key or explanation is looked for', () => {
  assert.match(APP, /function qIsAnnotPad\(block, q\)/);
  assert.match(APP, /function qAnnotOnlyPart\(blocks, letter, q\)/);
  // the explanation rules skip a part answered by annotation alone
  assert.match(APP, /&& !qAnnotOnlyPart\(bs, letter, q\)\);/, 'qPartsWithoutExplanation');
  assert.match(APP, /if \(qAnnotOnlyPart\(bs, '', q\)\) return \[\];/, 'the paper format report, whole question');
  assert.match(APP, /const ex = pfPartsWithoutExplanation\(bs, q\);/);
  // the checker summary hands the core an 'annot' answer with the screenshot
  assert.match(BLOCK, /kind: 'annot', img: String\(b\.answerImg \|\| ''\)\.trim\(\)/);
  // the panel shows the screenshot under the diagram, with an OPTIONAL ➕ Add explanation (v1.485.0)
  const panel = BLOCK.slice(BLOCK.indexOf('function _pkcAnnotKeyHtml('), BLOCK.indexOf('function pkcSetAnnotWords('));
  assert.match(panel, /pkc-annot-img/);
  assert.doesNotMatch(panel, /No explanation is needed/);
  assert.match(panel, /An explanation is optional/);
  assert.match(panel, /\+ \(addEx \|\| ''\)/);
  assert.match(BLOCK, /if \(qIsAnnotPad\(blk, b\)\) \{\s*put\(blk, _pkcAnnotKeyHtml\(id, b, blk, pl, pmHtml\(blk\), addExHtml\(blk\)\)\);/);
  // the diagram itself stays in view in the key view, and an annotated image is anchored
  assert.match(BLOCK, /input\[type=radio\], table, \.dgn-pad'\)\) wrap\.classList\.add\('keep'\)/);
  assert.match(APP, /block\.type === 'image' && isAnnot && block\.annotate !== false\)\);/);
  assert.match(APP, /window\.pkcSetAnnotWords = pkcSetAnnotWords;/);
  assert.match(INDEX, /\.pkc-annot \.pkc-annot-img/);
});


test('v1.485.0: an annotation part can take an explanation, and the explanation AI reads the question and its answer', () => {
  // the pad is an answer for the ➕ slots, in the render and in the add handler
  assert.match(BLOCK, /function _pkcIsAnswerBlock\(blk, q\) \{[\s\S]*?qIsAnnotPad\(blk, q\)/);
  assert.match(BLOCK, /exSlots = _pkcExplainSlots\(bl, b\)/);
  assert.match(BLOCK, /slots = _pkcExplainSlots\(bl, d\.bank\)/);
  // the field AI gets the part's own answer, its wording and the pictures named
  assert.match(BLOCK, /const ex = _pkcExplainContext\(d, target\);/);
  assert.match(BLOCK, /_pkcMediaFor\(ctx\.bq, \{ priority: ex\.priority \}\)/);
  assert.match(BLOCK, /answerFor: ex\.answerFor,\s*partText: ex\.partText,\s*pictureList: pics\.labels,/);
  assert.match(BLOCK, /byAnnotation: !!ex\.byAnnotation/);
  assert.match(BLOCK, /ANSWER KEY\$\{forPart\}: the teacher's marked-up diagram/);
  // the block editor's 🤖 AI explanation reads the annotated answer too
  const ed = APP.slice(APP.indexOf('async function aiGenerateBlockExplanation('), APP.indexOf("aiGenerateBlockExplanation(btn.getAttribute('data-aiexplain'), btn);"));
  assert.match(ed, /CORRECT ANSWER for this/);
  assert.match(ed, /\[CORRECT ANSWER in words\]/);
  assert.match(ed, /b\.type === 'answerLine'/);
  assert.match(ed, /annotAnswer\s*\?/);
});

test('v1.485.0: buildFieldPrompt names the answer an explanation justifies', () => {
  const ctx = { paper: { year: '2023', n: 34, bk: 'B', marks: 3, topic: 'Water' }, official: {}, bank: { answers: [{ kind: 'annot', part: 'a', img: 'x' }], explanations: [], pictures: 2 } };
  const p = PKC.buildFieldPrompt(ctx, 'Q text', {
    mode: 'answer', target: { kind: 'explanation', part: 'a', byAnnotation: true },
    answerFor: [{ label: '(a) Answer key: the annotated diagram', picture: 'the marked-up diagram is attached', text: 'In words: Y, X, Z' }],
    partText: 'Some liquids. (a) Complete the table.',
    pictureList: ['The question\'s diagram in part (a)', 'ANSWER KEY for part (a): marked-up'],
    picturesSent: 2,
  });
  assert.match(p, /THE CORRECT ANSWER THIS EXPLANATION IS FOR/);
  assert.match(p, /In words: Y, X, Z/);
  assert.match(p, /answered by drawing, ticking, labelling or filling in ON the diagram/);
  assert.match(p, /Picture 2: ANSWER KEY for part \(a\)/);
  assert.match(p, /THE WORDING OF PART \(a\) WITH THE QUESTION'S SHARED OPENING:\nSome liquids\. \(a\) Complete the table\./);
  // a written answer's explanation names its answer too, and polish is left alone
  const p2 = PKC.buildFieldPrompt(ctx, 'Q', { mode: 'answer', target: { kind: 'explanation', part: 'b' }, answerFor: [{ label: '(b) Model answer', text: 'Z had the largest exposed surface area.' }] });
  assert.match(p2, /- \(b\) Model answer: Z had the largest exposed surface area\./);
  assert.doesNotMatch(p2, /ON the diagram/);
  const p3 = PKC.buildFieldPrompt(ctx, 'Q', { mode: 'polish', current: 'abc', target: { kind: 'explanation', part: 'b' }, answerFor: [{ label: 'x', text: 'y' }] });
  assert.doesNotMatch(p3, /THE CORRECT ANSWER THIS EXPLANATION IS FOR/);
  // with no answer yet it is told to work one out
  const p4 = PKC.buildFieldPrompt(ctx, 'Q', { mode: 'answer', target: { kind: 'explanation', part: 'b' } });
  assert.match(p4, /no answer is written for this part yet/);
});
