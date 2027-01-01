// 🧠 What Mr Chung taught ChungGPT, as the Science portal asks for it (v1.506.0): the page says what a call is for
// and never holds a lesson. The servers' half: tools/trainer-tests.mjs, polymathlc/math and polymathlc/tutor.
//   node tools/taught-tests.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import Taught from '../trainer-function/functions/taught.cjs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), app = read('app.js');
const cut = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, from); return app.slice(a, b); };
function page({ reply = { text: '', untaught: true }, fail = [], notes = '' } = {}) {
  const sent = [], direct = [], order = ['openai', 'gemini'];
  const c = vm.createContext({ console: { warn() {}, error() {} }, notes, app: {}, getFunctions: () => ({}), _aiFns: null, _aiWhy: {}, aiLastCall: null, _aiMarkUp() {}, _aiMarkDown() {}, AI_ROUTE_LABEL: {}, getOpenAiModel: () => 'sol', getKimiModel: () => 'kimi-k3', OPENAI_REASONING_RE: /./, _openAiSameModel: () => true,
    httpsCallable: (_, name) => async (data) => { sent.push({ name, data }); if (data.engine) return { data: reply }; if (fail.includes(name)) throw new Error('credit'); return { data: { text: name + ' answer', model: 'sol' } }; },
    askGeminiDirect: async (p) => { direct.push(p); return 'own gemini'; }, askOpenAI: async () => 'key', askKimiDirect: async () => 'key' });
  vm.runInContext('function _aiGroundingNotes() { return notes; }\n' + cut('const TAUGHT_USE = ', 'function _aiGroundingNotes(') + cut('async function askOpenAiServer(', '/* ── 🌙 KIMI') + cut('async function askKimiServer(', '/* What the account itself') + cut('function _aiRun(', '/* ChatGPT by whichever route'), c);
  return { c, sent, direct, order };
}
test('a model answer and a new answer key ask for writing lessons, help for the same as help, marking for marking lessons, a check for nothing', async () => {
  const want = { answer: ['answer', false], gen: ['answer', true], teach: ['help', false], mark: ['mark', false] };
  for (const [kind, [use, alone]] of Object.entries(want)) {
    const h = page(), g = h.c.aiGrounding(kind, 'Heat', '<b>Why did it dry?</b>'); await h.c._aiAsk('PROMPT' + g, null, {}, ['openai']);
    const { prompt, taught } = h.sent[0].data; assert.equal(prompt, 'PROMPT'); assert.deepEqual([taught.app, taught.use, taught.subject, taught.topic, taught.text.trim(), taught.alone === true], ['cer', use, 'science', 'Heat', 'Why did it dry?', alone]); assert.ok(Taught.cleanAsk(taught));
  }
  const h = page(); assert.equal(h.c.aiGrounding('check', 'Heat', 'x'), ''); await h.c._aiAsk('PROMPT', null, {}, ['openai']); assert.ok(!('taught' in h.sent[0].data), 'a call with nothing to ask for is the call it always was');
  const k = page(); await k.c._aiAsk('P' + k.c.aiGrounding('mark', 'Heat'), null, {}, ['kimi']); assert.equal(k.sent[0].data.taught.use, 'mark');
});
test('the mark is never taken for the teacher\'s own notes', () => {
  const h = page(); assert.equal(h.c.groundWords(h.c.aiGrounding('answer', 'Heat', 'x')), ''); const n = page({ notes: 'NOTES' }); assert.equal(n.c.groundWords(n.c.aiGrounding('answer', 'Heat', 'x')), 'NOTES');
  assert.equal((app.match(/groundWords\(notesDb\) \? notesDb \+/g) || []).length, 4); assert.ok(!/\(notesDb \?/.test(app));
});
test('the Gemini backup goes through the server, and falls to the page\'s own as always', async () => {
  const a = page({ fail: ['askOpenAi'], reply: { text: 'taught gemini' } }); assert.equal(await a.c._aiAsk('P' + a.c.aiGrounding('answer', 'Heat'), null, { json: true }, a.order), 'taught gemini'); assert.equal(a.sent[1].data.engine, 'gemini'); assert.equal(a.sent[1].data.prompt, 'P'); assert.equal(a.direct.length, 0);
  const b = page({ fail: ['askOpenAi'] }); for (let i = 0; i < 2; i++) assert.equal(await b.c._aiAsk('P' + b.c.aiGrounding('answer', 'Heat'), null, {}, b.order), 'own gemini'); assert.equal(b.sent.filter((x) => x.data.engine).length, 1); assert.deepEqual(b.direct, ['P', 'P']);
});
test('no page holds a lesson, and every server reads them with the same file', () => {
  for (const f of ['app.js', 'index.html']) assert.ok(!/onlineSettings\/trainer|FROM MR CHUNG, THE TEACHER/.test(read(f)), f);
  const mine = read('trainer-function/functions/taught.cjs'); for (const f of ['submit-function', 'rapid-import']) assert.equal(read(f + '/functions/taught.cjs'), mine, f);
  for (const f of ['../../math/functions/taught.cjs', '../../polymathlc/tutor/functions/taught.cjs']) { const u = new URL(f, import.meta.url); if (fs.existsSync(u)) assert.equal(fs.readFileSync(u, 'utf8'), mine, f); }
  const w = read('rapid-import/functions/index.js'); assert.match(w, /Taught\.take\(job\.prompt\)/); assert.match(w, /Taught\.scrub\(read\.text,his,words\.text\)/);
});
