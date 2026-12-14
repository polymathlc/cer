// Regression tests for ⇄ KEEP ONE — "✅ Keep this one" in the side-by-side
// duplicate comparison.
// Run with:
//     node tools/duplicate-keep-tests.mjs            all cases
//     node tools/duplicate-keep-tests.mjs <name>     cases whose name contains <name>
//
// It cuts the REAL code out of app.js — the pure half and the glue — and runs
// the glue against an in-memory bank, vetting list and set of papers, so the
// promises below are checked on the code that ships:
//
//  • BOTH DIRECTIONS. Keeping the one being written and keeping the one
//    already filed each leave exactly one question, with the chosen content.
//  • THE KEPT QUESTION SITS IN THE MORE FILED PLACE. A vetting draft kept over
//    a bank question is written INTO the bank question's document (its id, its
//    number, its release state), so every paper already pointing there now
//    shows the kept content.
//  • EVERY PAPER that used the removed question uses the kept one in the SAME
//    place, and one that held both keeps it once.
//  • NOTHING IS DELETED unless the safety copy and the kept question both
//    landed, and ↩ Undo puts everything back.
import fs from 'fs';

const APP = new URL('../app.js', import.meta.url).pathname;
const src = fs.readFileSync(APP, 'utf8');
const cut = (from, to, what) => {
  const a = src.indexOf(from);
  if (a < 0) throw new Error(what + ': "' + from + '" not found in app.js');
  const b = src.indexOf(to, a + from.length);
  if (b < 0) throw new Error(what + ': end marker not found');
  return src.slice(a, b);
};
const pure = cut('const DUP_KEEP_RANK', '// ── ⇄ KEEP ONE: end of the pure half', 'pure half');
const glue = cut('let _dupCompareMineId', '// ── ⇄ KEEP ONE: end of the glue', 'glue');

// The world the glue reaches for. Firestore is a Map of paths; a write can be
// made to fail by path prefix.
const FIXTURE = `
let questionBank = [], vettingList = [], savedWorksheets = [], paperMap = {}, loData = { map: {} };
let wsSelectedIds = new Set(), wsManualBreaks = new Set(), wsMergeUp = new Set();
let _vetSelected = new Set(), _rapidJustAdded = new Set();
let _cpbQuestions = [];
let blocks = [], selectedBlanks = {}, editorKeywords = {}, currentEditingQuestion = null;
let _dupCompareOriginalId = null;
const currentUser = { uid: 'admin1', role: 'admin', name: 'Mr Chung' };
const db = {};
const STORE = new Map();
const FAIL = { prefixes: [] };
const LOG = [];
const failing = p => FAIL.prefixes.some(x => p.indexOf(x) === 0);
function doc(_db, ...parts) { return parts.join('/'); }
async function setDoc(path, data, opts) {
  LOG.push('set ' + path);
  if (failing(path)) throw new Error('denied ' + path);
  JSON.stringify(data, (k, v) => { if (Array.isArray(v) && v.some(Array.isArray)) throw new Error('nested arrays at ' + path); return v; });
  const prev = (opts && opts.merge) ? (STORE.get(path) || {}) : {};
  STORE.set(path, Object.assign({}, prev, JSON.parse(JSON.stringify(data))));
}
async function getDocs(col) {
  const out = [];
  STORE.forEach((v, k) => { if (k.indexOf(col + '/') === 0 && k.slice(col.length + 1).indexOf('/') < 0) out.push({ id: k.slice(col.length + 1), data: () => v }); });
  return { forEach: f => out.forEach(f) };
}
function _bankOwnerUid() { return 'admin1'; }
function _canAuthor() { return true; }
function ppIsAdmin() { return true; }
function loIsAdmin() { return true; }
function _wsRef(id) { return 'users/admin1/worksheets/' + id; }
function _cpbLibCol() { return 'users/admin1/customPapers'; }
function _cpbLibDoc(id) { return 'users/admin1/customPapers/' + id; }
async function loadSavedWorksheets() {
  const snap = await getDocs('users/admin1/worksheets');
  savedWorksheets = []; snap.forEach(d => savedWorksheets.push(Object.assign({ id: d.id }, d.data())));
}
async function loadPaperMap() { paperMap = Object.assign({}, (STORE.get('users/admin1/settings/paperMap') || {}).map || {}); }
async function savePaperMap() { await setDoc('users/admin1/settings/paperMap', { map: paperMap }); }
async function loadLOData() { loData = { map: JSON.parse(JSON.stringify((STORE.get('users/admin1/settings/learningObjectives') || {}).map || {})) }; }
async function saveLOData() { await setDoc('users/admin1/settings/learningObjectives', { map: loData.map }); }
// Like the real saves: a loaded table goes out Firestore-safe.
const _out = q => { const o = JSON.parse(JSON.stringify(q)); (o.blocks || []).forEach(b => { if (b && b.type === 'table' && Array.isArray(b.data)) b.data = tableDataToFirestore(b.data); if (b && Array.isArray(b.colWidths)) b.colWidths = Object.assign({}, b.colWidths); }); return o; };
async function saveQuestion(q) { try { await setDoc('users/admin1/questions/' + q.id, _out(q)); return true; } catch (e) { return false; } }
async function saveVettingQuestion(q) { try { await setDoc('users/admin1/vetting/' + q.id, _out(q)); return true; } catch (e) { return false; } }
async function deleteQuestionDocAwait(id) { const p = 'users/admin1/questions/' + id; LOG.push('del ' + p); if (failing(p)) return false; STORE.delete(p); return true; }
async function deleteVettingDocAwait(id) { const p = 'users/admin1/vetting/' + id; LOG.push('del ' + p); if (failing(p)) return false; STORE.delete(p); return true; }
function tableDataToFirestore(rows) { const o = {}; rows.forEach((r, i) => { o['r' + i] = r; }); return o; }
function normalizeLoadedQuestion(q) { (q.blocks || []).forEach(b => { if (b && b.type === 'table' && b.data && !Array.isArray(b.data)) b.data = Object.keys(b.data).sort().map(k => b.data[k]); }); return q; }
function _dupFindQuestion(id) {
  const b = questionBank.find(q => q && q.id === id); if (b) return { q: b, where: 'bank' };
  const v = vettingList.find(q => q && q.id === id); return v ? { q: v, where: 'vetting' } : null;
}
function collectQuestionData() { return JSON.parse(JSON.stringify(EDITOR.q)); }
function carryOverQuestionMeta() {}
function _cpbEditActive() { return false; }
const EDITOR = { q: null };
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
const TOASTS = [];
function showToast(m, t) { TOASTS.push([t, m]); }
const BODY = { innerHTML: '' };
const document = { getElementById: id => id === 'dupCompareBody' ? BODY : { style: {}, textContent: '' } };
function dupCompare() {} function dupCompareClose() {}
function setEditMode() {} function renderBlocks() {} function _hideDupBanner() {}
function updateCounts() {} function renderVettingList() {} function renderQuestionBank() {}
function updateWsCount() {} function renderSavedWorksheets() {} function cpbRender() {} function navigateTo() {}
`;

const W = new Function(FIXTURE + pure + glue + `
return {
  plan: dupKeepPlan, content: dupKeepContent, ids: dupKeepRepointIds, map: dupKeepRepointMap,
  copies: dupKeepRepointCopies, paperPlan: dupKeepPaperPlan,
  keep: dupKeep, go: dupKeepGo, undo: dupKeepUndo,
  get pending() { return _dupKeepPending; },
  get bank() { return questionBank; }, get vetting() { return vettingList; },
  get building() { return Array.from(wsSelectedIds); }, get cpbOpen() { return _cpbQuestions; },
  get editorId() { return currentEditingQuestion; }, get editorBlocks() { return blocks; },
  STORE, FAIL, LOG, TOASTS, BODY, EDITOR, get last() { return _dupKeepLast; },
  seed(o) {
    STORE.clear(); FAIL.prefixes = []; LOG.length = 0; TOASTS.length = 0;
    questionBank = JSON.parse(JSON.stringify(o.bank || []));
    vettingList = JSON.parse(JSON.stringify(o.vetting || []));
    questionBank.forEach(q => STORE.set('users/admin1/questions/' + q.id, JSON.parse(JSON.stringify(q))));
    vettingList.forEach(q => STORE.set('users/admin1/vetting/' + q.id, JSON.parse(JSON.stringify(q))));
    (o.worksheets || []).forEach(w => STORE.set('users/admin1/worksheets/' + w.id, JSON.parse(JSON.stringify(w))));
    (o.customPapers || []).forEach(c => STORE.set('users/admin1/customPapers/' + c.id, JSON.parse(JSON.stringify(c))));
    STORE.set('users/admin1/settings/paperMap', { map: o.paperMap || {} });
    STORE.set('users/admin1/settings/learningObjectives', { map: o.loMap || {} });
    wsSelectedIds = new Set(o.building || []);
    _cpbQuestions = JSON.parse(JSON.stringify(o.cpbOpen || []));
    _dupCompareOriginalId = o.theirs; _dupCompareMineId = o.mine || '';
    EDITOR.q = o.editor || null;
    blocks = o.editor ? (o.editor.blocks || []) : [];
    currentEditingQuestion = o.editorId || null;
    _dupKeepLast = null; _dupKeepPending = null; _dupKeepBusy = false;
  },
};`)();

const cases = [];
const test = (name, fn) => cases.push({ name, fn });
const ok = (cond, what) => { if (!cond) throw new Error(what); };
const eq = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error((what || 'value') + ': got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want));
};

const TABLE = { type: 'table', data: [['Time / min', 'Ali', 'Jason'], ['0', '31', '31'], ['2', '26', '27']], colWidths: [null, 120, null] };
const FILED = { id: 'bank1', title: 'Breathing rates after exercising', qno: 41, status: 'approved', holdBack: false,
  releaseOn: '2027-01-05', createdAt: '2026-01-01T00:00:00Z', topic: 'Human Respiration',
  blocks: [{ type: 'text', content: 'The table shows the breathing rates of Ali and Jason after exercising.' }, TABLE] };
const WRITING = { id: 'vet1', title: 'Comparing Breathing Rates After Exercising', qno: 88, status: 'pending', createdAt: '2026-12-14T00:00:00Z',
  topic: 'Human Respiration', _dupOf: { id: 'bank1', pct: 97 },
  blocks: [{ type: 'text', content: 'The table shows the breathing rates of Ali and Jason after exercising. [1]' }, TABLE] };
const OTHER = { id: 'bank2', title: 'Something else', blocks: [{ type: 'text', content: 'x' }] };

const PAPERS = {
  worksheets: [
    { id: 'ws1', title: 'P5 Respiration', questionIds: ['bank2', 'bank1', 'q9'] },
    { id: 'ws2', title: 'Unrelated', questionIds: ['q9'] },
  ],
  customPapers: [{ id: 'cp1', name: 'Prelim 2026', questions: [
    { id: 'p1', title: 'own', blocks: [] },
    { id: 'bank1', title: 'Breathing rates after exercising', _cpbFromBank: true, _cpbBook: 'B', blocks: [{ type: 'text', content: 'old' }] },
  ] }],
  paperMap: { s_2025_12: 'bank1', s_2025_13: 'bank2' },
  loMap: { lo_resp: ['bank1', 'bank2'] },
};

const run = async (keep) => { await W.keep(keep); ok(W.pending, "the confirm step did not open: " + JSON.stringify(W.TOASTS)); await W.go(); if (process.env.DBG) console.log(W.TOASTS, W.LOG, W.BODY.innerHTML.slice(0,400)); };

// ── the pure half ───────────────────────────────────────────────────────────

test('plan: the more filed place is the host, whichever is kept', () => {
  const p1 = W.plan({ id: 'v', where: 'vetting' }, { id: 'b', where: 'bank' }, 'mine');
  eq([p1.hostId, p1.otherId, p1.write], ['b', 'v', true], 'keep the vetting draft over a bank question');
  const p2 = W.plan({ id: 'v', where: 'vetting' }, { id: 'b', where: 'bank' }, 'theirs');
  eq([p2.hostId, p2.otherId, p2.write], ['b', 'v', false], 'keep the bank question');
  const p3 = W.plan({ id: 'v1', where: 'vetting' }, { id: 'v2', where: 'vetting' }, 'mine');
  eq([p3.hostId, p3.otherId, p3.write], ['v1', 'v2', false], 'two vetting cards: the kept one keeps its id');
  const p4 = W.plan({ id: null, where: 'draft', fromEditor: true }, { id: 'b', where: 'bank' }, 'theirs');
  eq([p4.hostId, p4.otherId, p4.write, p4.clearEditor], ['b', null, false, true], 'an unsaved draft is never a host');
  const p5 = W.plan({ id: 'b1', where: 'bank', fromEditor: true }, { id: 'b2', where: 'bank' }, 'mine');
  eq([p5.hostId, p5.otherId, p5.write], ['b1', 'b2', true], 'the editor content is always written when kept');
});

test('content: the kept wording takes the host place fields', () => {
  const c = W.content(WRITING, FILED, 'bank');
  eq([c.id, c.qno, c.status, c.releaseOn, c.createdAt, c.title], ['bank1', 41, 'approved', '2027-01-05', '2026-01-01T00:00:00Z', WRITING.title]);
  ok(!('_dupOf' in c), 'the stale duplicate flag came along');
});

test('ids: replaced in place, kept once when both were there', () => {
  eq(W.ids(['a', 'gone', 'b'], 'gone', 'host'), { ids: ['a', 'host', 'b'], changed: true, doubled: false });
  eq(W.ids(['host', 'a', 'gone'], 'gone', 'host'), { ids: ['host', 'a'], changed: true, doubled: true });
  eq(W.ids(['gone', 'a', 'host'], 'gone', 'host'), { ids: ['host', 'a'], changed: true, doubled: true });
  eq(W.ids(['a'], 'gone', 'host').changed, false, 'untouched list');
});

test('copies: a custom paper keeps its own page notes and the first place', () => {
  const r = W.copies([{ id: 'x' }, { id: 'gone', _cpbBook: 'B' }, { id: 'host' }], 'gone', 'host', false, old => ({ id: 'host', kept: true, _cpbBook: old._cpbBook }));
  eq(r.questions, [{ id: 'x' }, { id: 'host', kept: true, _cpbBook: 'B' }], 'copies');
  eq(r.doubled, true, 'doubled');
});

// ── the glue, both directions ───────────────────────────────────────────────

test('keep the one being WRITTEN over a filed bank question', async () => {
  W.seed(Object.assign({ bank: [FILED, OTHER], vetting: [WRITING], theirs: 'bank1', mine: 'vet1' }, PAPERS));
  await W.keep('mine');
  eq(W.pending.paperPlan.count, 3, 'papers counted before confirm (worksheet, custom paper, PSLE slot)');
  await W.go();
  const kept = W.bank.find(q => q.id === 'bank1');
  eq([kept.title, kept.qno, kept.status], [WRITING.title, 41, 'approved'], 'the bank question now says what was written');
  ok(!W.vetting.some(q => q.id === 'vet1'), 'the vetting copy is still in the list');
  ok(!W.STORE.has('users/admin1/vetting/vet1'), 'the vetting document is still there');
  eq(W.STORE.get('users/admin1/questions/bank1').title, WRITING.title, 'stored bank question');
  eq(W.STORE.get('users/admin1/worksheets/ws1').questionIds, ['bank2', 'bank1', 'q9'], 'the worksheet keeps its order');
  const cp = W.STORE.get('users/admin1/customPapers/cp1').questions;
  eq([cp[1].id, cp[1].title, cp[1]._cpbBook, cp[1]._cpbFromBank], ['bank1', WRITING.title, 'B', true], 'the custom paper copy is the kept question');
  ok(!Array.isArray(cp[1].blocks[1].data), 'a table on a stored paper must be Firestore-safe');
  const bin = [...W.STORE.keys()].find(k => k.indexOf('users/admin1/questionBin/') === 0);
  ok(bin, 'no safety copy was kept');
  eq(W.STORE.get(bin).overwritten.question.title, FILED.title, 'the overwritten bank wording is in the safety copy');
  eq(W.STORE.get(bin).removed.question.title, WRITING.title, 'the removed vetting card is in the safety copy');
});

test('keep the one already FILED: the draft goes, papers that used it move', async () => {
  // A vetting card that is ALREADY on a worksheet (a teacher put a draft on a
  // sheet) and in an objective: its place moves to the filed question.
  const ws = [{ id: 'ws1', title: 'Draft sheet', questionIds: ['q0', 'vet1', 'q2'] }, { id: 'ws3', title: 'Both', questionIds: ['bank1', 'vet1'] }];
  W.seed({ bank: [FILED], vetting: [WRITING], theirs: 'bank1', mine: 'vet1', worksheets: ws, loMap: { lo1: ['vet1'] }, building: ['vet1', 'bank9'] });
  await run('theirs');
  eq(W.bank.find(q => q.id === 'bank1').title, FILED.title, 'the filed question is unchanged');
  ok(!W.vetting.length, 'the vetting card was not removed');
  eq(W.STORE.get('users/admin1/worksheets/ws1').questionIds, ['q0', 'bank1', 'q2'], 'moved into the same place');
  eq(W.STORE.get('users/admin1/worksheets/ws3').questionIds, ['bank1'], 'a sheet with both keeps it once');
  eq(W.STORE.get('users/admin1/settings/learningObjectives').map.lo1, ['bank1'], 'objective');
  eq(W.building, ['bank1', 'bank9'], 'the worksheet being built');
  ok(/already had both/.test(W.BODY.innerHTML), 'the result does not say a sheet had both');
  ok(!W.LOG.some(l => l.indexOf('set users/admin1/questions/') === 0), 'the filed question was rewritten for no reason');
});

test('two bank questions: the kept one keeps its id, the other one\'s papers move onto it', async () => {
  const twin = Object.assign({}, FILED, { id: 'bank3', title: 'Breathing (copy)', qno: 77 });
  W.seed({ bank: [FILED, twin], vetting: [], theirs: 'bank3', editorId: 'bank1',
    editor: Object.assign({}, FILED, { title: 'Breathing rates — edited in the editor' }),
    worksheets: [{ id: 'ws1', title: 'S', questionIds: ['bank3'] }], paperMap: { s_1: 'bank3' },
    cpbOpen: [{ id: 'bank3', _cpbFromBank: true }] });
  await run('mine');
  eq(W.bank.map(q => q.id), ['bank1'], 'one question left');
  eq(W.bank[0].title, 'Breathing rates — edited in the editor', 'the editor wording was written');
  eq(W.STORE.get('users/admin1/worksheets/ws1').questionIds, ['bank1'], 'worksheet');
  eq(W.STORE.get('users/admin1/settings/paperMap').map.s_1, 'bank1', 'PSLE attachment');
  eq(W.cpbOpen.map(q => q.id), ['bank1'], 'the paper open on the page');
  eq([W.editorId, W.editorBlocks.length], [null, 0], 'the editor was not cleared after its draft was used');
});

test('an unsaved editor draft kept over a bank question is written INTO it', async () => {
  W.seed({ bank: [FILED], vetting: [], theirs: 'bank1', editor: Object.assign({}, WRITING, { id: 'q_new' }) });
  await run('mine');
  eq(W.bank.map(q => [q.id, q.title, q.qno]), [['bank1', WRITING.title, 41]], 'bank');
  ok(!W.STORE.has('users/admin1/questions/q_new'), 'a second question was made');
});

// ── safety ──────────────────────────────────────────────────────────────────

test('a failed SAFETY COPY changes nothing at all', async () => {
  W.seed(Object.assign({ bank: [FILED], vetting: [WRITING], theirs: 'bank1', mine: 'vet1' }, PAPERS));
  W.FAIL.prefixes = ['users/admin1/questionBin/'];
  await run('mine');
  eq(W.bank.find(q => q.id === 'bank1').title, FILED.title, 'bank changed');
  ok(W.vetting.some(q => q.id === 'vet1'), 'vetting card removed');
  ok(!W.LOG.some(l => /^(set users\/admin1\/(questions|worksheets|customPapers)|del )/.test(l)), 'something was written: ' + W.LOG.join(', '));
});

test('a failed write of the kept question deletes NOTHING', async () => {
  W.seed(Object.assign({ bank: [FILED], vetting: [WRITING], theirs: 'bank1', mine: 'vet1' }, PAPERS));
  W.FAIL.prefixes = ['users/admin1/questions/bank1'];
  await run('mine');
  eq(W.bank.find(q => q.id === 'bank1').title, FILED.title, 'the in-memory bank kept the unsaved content');
  ok(W.STORE.has('users/admin1/vetting/vet1'), 'the vetting card was deleted after a failed save');
  ok(!W.LOG.some(l => l.indexOf('del ') === 0), 'a delete ran');
});

test('papers are repointed BEFORE the other one is deleted', async () => {
  W.seed({ bank: [FILED, Object.assign({}, FILED, { id: 'bank3' })], vetting: [], theirs: 'bank3', editorId: 'bank1',
    editor: FILED, worksheets: [{ id: 'ws1', title: 'S', questionIds: ['bank3'] }] });
  await run('mine');
  const iWs = W.LOG.indexOf('set users/admin1/worksheets/ws1'), iDel = W.LOG.indexOf('del users/admin1/questions/bank3');
  ok(iWs >= 0 && iDel > iWs, 'order: ' + W.LOG.join(', '));
});

test('↩ Undo puts both questions and every paper back', async () => {
  W.seed(Object.assign({ bank: [FILED, OTHER], vetting: [WRITING], theirs: 'bank1', mine: 'vet1' }, PAPERS));
  const before = JSON.stringify([...W.STORE.entries()].filter(([k]) => k.indexOf('questionBin') < 0).sort());
  await run('mine');
  await W.undo();
  const after = [...W.STORE.entries()].filter(([k]) => k.indexOf('questionBin') < 0).sort();
  eq(W.STORE.get('users/admin1/questions/bank1').title, FILED.title, 'bank wording');
  eq(W.STORE.get('users/admin1/vetting/vet1').title, WRITING.title, 'vetting card');
  eq(W.STORE.get('users/admin1/customPapers/cp1').questions[1].title, FILED.title, 'custom paper');
  ok(W.vetting.some(q => q.id === 'vet1') && W.bank.find(q => q.id === 'bank1').title === FILED.title, 'lists');
  eq(after.map(([k]) => k), JSON.parse(before).map(([k]) => k), 'documents');
});

test('↩ Undo after keeping the FILED one moves every paper back', async () => {
  const ws = [{ id: 'ws1', title: 'Draft sheet', questionIds: ['q0', 'vet1', 'q2'] }, { id: 'ws3', title: 'Both', questionIds: ['bank1', 'vet1'] }];
  W.seed({ bank: [FILED], vetting: [WRITING], theirs: 'bank1', mine: 'vet1', worksheets: ws, loMap: { lo1: ['vet1'] }, paperMap: { s9: 'vet1' } });
  await run('theirs');
  await W.undo();
  eq(W.STORE.get('users/admin1/worksheets/ws1').questionIds, ['q0', 'vet1', 'q2'], 'ws1');
  eq(W.STORE.get('users/admin1/worksheets/ws3').questionIds, ['bank1', 'vet1'], 'ws3');
  eq(W.STORE.get('users/admin1/settings/learningObjectives').map.lo1, ['vet1'], 'objective');
  eq(W.STORE.get('users/admin1/settings/paperMap').map.s9, 'vet1', 'PSLE slot');
  ok(W.STORE.has('users/admin1/vetting/vet1'), 'vetting card');
});

test('undo of a thrown-away editor draft puts it in the vetting list', async () => {
  W.seed({ bank: [FILED], vetting: [], theirs: 'bank1', editor: Object.assign({}, WRITING, { id: 'q_new' }) });
  await run('theirs');
  eq(W.bank.length, 1, 'bank');
  await W.undo();
  ok(W.vetting.some(q => q.title === WRITING.title && q.status === 'pending'), 'the draft did not come back to vetting');
});

// ── run ─────────────────────────────────────────────────────────────────────
const only = process.argv[2];
let failed = 0, ran = 0;
for (const c of cases) {
  if (only && c.name.indexOf(only) < 0) continue;
  ran++;
  try { await c.fn(); console.log('  ✓ ' + c.name); }
  catch (e) { failed++; console.log('  ✗ ' + c.name + '\n      ' + e.message); }
}
console.log((failed ? '✗ ' : '✓ ') + (ran - failed) + ' of ' + ran + ' passed');
if (failed) process.exit(1);
