'use strict';
// The PSLE papers buyers' portal (psle.js): access codes made by the admin, sign up
// and sign in with email + code, the papers and answer keys, Booklet A checking,
// CER marking and Study Buddy through a fake Chung GPT, the daily limits, and the
// admin's codes, videos and links, against an in-memory store with the same
// contract as psle-store.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../psle');
const { createHttp, hash, ShopError } = require('../service');

const ORIGIN = 'https://polymathlc.com.sg';
const NOW = Date.UTC(2026, 11, 9, 2, 0, 0);
const ADMIN_TOKEN = 'admin-token-'.padEnd(40, 'x');
const STRANGER_TOKEN = 'stranger-token-'.padEnd(40, 'x');
async function verifyIdToken(token) {
  if (token === ADMIN_TOKEN) return { email: 'chungzhikai@gmail.com', email_verified: true };
  if (token === STRANGER_TOKEN) return { email: 'someone@example.com', email_verified: true };
  throw new Error('bad token');
}

const SEED = [
  { id: 's_2024_1', year: '2024', n: 1, bk: 'A', marks: 2, topic: 'Cells', type: 'recall', title: 'Parts of a cell', ans: 'Option 3 — nucleus', detail: 'The nucleus controls activities.' },
  { id: 's_2024_2', year: '2024', n: 2, bk: 'A', marks: 2, topic: 'Plants', type: 'application', title: 'Seed dispersal', ans: 'Disperse by wind', detail: 'Light, winged.' },
  { id: 's_2024_29', year: '2024', n: 29, bk: 'B', marks: 3, topic: 'Heat', type: 'open', title: 'Heat gain', ans: 'Metal is a good conductor of heat', detail: '(a) [1] (b) [2]' },
  { id: 's_2023_30', year: '2023', n: 30, bk: 'B', marks: 2, topic: 'Light', type: 'open', title: 'Shadows', ans: 'Opaque object blocks light', detail: '' }
];
// A question app, published the way CER's editor publishes it (question-apps.js).
const QA = require('../../../question-apps.js');
const APP_URL = 'https://polymathlc.github.io/cer/question-app.html#id=' + 'a'.repeat(64) + '&token=12345678-1234-1234-1234-123456789abc';
function appBlock(extra = {}) {
  const block = Object.assign({ type: 'widget', html: '<div id="sim">Heat simulator</div><script>1</script>', title: 'Heat flow simulator', height: 480, appUrl: APP_URL }, extra);
  block.appSourceHash = QA.sourceHash(block);
  return block;
}
const BANK = {
  'bank-heat': { topic: 'Heat (bank)', blocks: [
    { type: 'text', content: '<p>Ali put a <b>metal</b> spoon in hot water.</p>' },
    { type: 'image', url: 'https://firebasestorage.googleapis.com/v0/b/x/o/heat.png?alt=media&token=t', caption: 'The set-up' },
    { type: 'text', part: 'a', content: 'Why did the spoon become hot?' },
    { type: 'answer', part: 'a', marks: 1, claim: 'The spoon gained heat', evidence: 'It was in hot water', reasoning: 'Metal is a good conductor of heat' },
    { type: 'video', url: 'https://youtu.be/abcdefghijk', title: 'Heat walkthrough' },
    { type: 'explanation', content: 'Heat flows from hotter to colder.' },
    appBlock()
  ] },
  'bank-cell': { blocks: [
    { type: 'text', content: 'Which part controls the cell?' },
    { type: 'mcq', options: [{ id: 'o1', text: 'Cell wall' }, { id: 'o2', text: 'Cytoplasm' }, { id: 'o3', text: 'Nucleus' }, { id: 'o4', text: 'Cell membrane' }], correctId: 'o3' }
  ] }
};

function fakeStore({ saved = null, map = { s_2024_29: 'bank-heat', s_2024_1: 'bank-cell' } } = {}) {
  const codes = new Map(), limits = new Map(), mail = new Map(), sheets = new Map(), files = new Map();
  let content = null;
  const ms = v => (v && typeof v === 'object' && typeof v.toMillis === 'function' ? v.toMillis() : v);
  return {
    codes, limits, mail, sheets, files, bankReads: [],
    async createSheet(sheet) { if (sheets.has(sheet.id)) throw new Error('exists'); sheets.set(sheet.id, JSON.parse(JSON.stringify(sheet))); },
    async getSheet(id) { const r = sheets.get(id); return r ? JSON.parse(JSON.stringify(r)) : null; },
    async updateSheet(id, data) { Object.assign(sheets.get(id), JSON.parse(JSON.stringify(data))); },
    async listSheets(code, max) { return [...sheets.values()].filter(x => x.code === code).sort((a, b) => b.createdAt - a.createdAt).slice(0, max).map(x => JSON.parse(JSON.stringify(x))); },
    async saveSheetPdf(path, bytes) { files.set(path, Buffer.from(bytes)); },
    async readSheetPdf(path) { return files.get(path) || null; },
    async loadPapers() { return { saved, map }; },
    async loadBankQuestion(id) { this.bankReads.push(id); return BANK[id] || null; },
    async loadBankMany(ids) { this.manyReads = (this.manyReads || 0) + 1; return new Map(ids.filter(id => BANK[id]).map(id => [id, BANK[id]])); },
    async getCode(code) { const r = codes.get(code); return r ? JSON.parse(JSON.stringify(r)) : null; },
    async updateCode(code, data) { if (!codes.has(code)) throw new Error('missing'); Object.assign(codes.get(code), JSON.parse(JSON.stringify(data))); },
    async deleteCode(code) { codes.delete(code); },
    async listCodes() { return [...codes.values()].map(r => JSON.parse(JSON.stringify(r))); },
    async countCodes() { return codes.size; },
    async createCode(generate, build, buildMail) {
      for (let i = 0; i < 8; i++) {
        const code = generate();
        if (codes.has(code)) continue;
        const record = build(code);
        codes.set(code, JSON.parse(JSON.stringify(record)));
        if (buildMail) { const [id, message] = buildMail(record); if (message) mail.set(id, message); }
        return record;
      }
      throw new ShopError(503, 'code-clash');
    },
    async sendCodeMail(code, id, message, fields) { mail.set(id, message); Object.assign(codes.get(code), fields); },
    async enter(code, { email, name, hash: h, at, devices, welcome, mailId }) {
      const r = codes.get(code);
      if (!r) return { error: 'code-not-found' };
      if (r.status === 'revoked') return { error: 'code-revoked' };
      const firstTime = !r.email;
      if (!firstTime && r.email !== email) return { error: 'email-mismatch' };
      r.sessions = (r.sessions || []).concat([{ h, at }]).slice(-devices);
      r.lastSeenAt = at;
      if (firstTime) Object.assign(r, { email, name: name || '', status: 'active', registeredAt: at });
      if (firstTime) { const m = welcome(r); if (m) mail.set(mailId(code), m); }
      return { record: JSON.parse(JSON.stringify(r)), firstTime };
    },
    async dropSession(code, h) { const r = codes.get(code); if (r) r.sessions = r.sessions.filter(s => s.h !== h); },
    async getContent() { return content; },
    async saveContent(data) { content = Object.assign({}, content || {}, data); },
    async countAttempts(quotas, errorCode) {
      const counts = quotas.map(q => limits.get(q.id) || 0);
      if (counts.some((c, i) => c >= quotas[i].maximum)) throw new ShopError(429, errorCode);
      quotas.forEach((q, i) => limits.set(q.id, counts[i] + 1));
    },
    async usage(code, day) { return { mark: limits.get('psle-mark-' + code + '-' + day) || 0, buddy: limits.get('psle-buddy-' + code + '-' + day) || 0 }; },
    _ms: ms
  };
}

function fakeAi() {
  const calls = [];
  return {
    calls,
    async ask(prompt, options) {
      calls.push({ prompt, options });
      if (options.json) return { score: 9, outOf: 3, claim: { rating: 'good', note: 'Clear claim' }, evidence: { rating: 'weak', note: 'Use the set-up' },
        reasoning: { rating: 'missing', note: '' }, missing: ['good conductor of heat'], feedback: 'Nice start!', tip: 'Name the concept.' };
      return 'What do you notice about the **spoon**?';
    }
  };
}

function harness({ store = fakeStore(), ai = fakeAi() } = {}) {
  let clock = NOW, seq = 0, keys = 0;
  const logs = [];
  const service = P.createPsleService({ store, http: createHttp(c => logs.push(c)), hashIp: hash, ai, seed: SEED, verifyIdToken,
    now: () => clock, random: max => (seq++ * 7 + 3) % max, randomKey: () => ('k' + (keys++)).padEnd(43, 'Q'), report: c => logs.push(c) });
  const response = () => ({ headers: {}, statusCode: 200,
    set(k, v) { this.headers[k.toLowerCase()] = v; return this; }, status(c) { this.statusCode = c; return this; },
    json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } });
  async function post(handler, body, { headers = {}, ip = '192.0.2.50' } = {}) {
    const all = { origin: ORIGIN, 'content-type': 'application/json', ...headers };
    const req = { method: 'POST', body, ip, get: name => all[name.toLowerCase()] };
    const res = response();
    await service[handler](req, res);
    return res;
  }
  return {
    store, ai, logs,
    call: (body, opts) => post('pslePortal', body, opts),
    admin: (body, token = ADMIN_TOKEN) => post('psleAdmin', body, { headers: { authorization: 'Bearer ' + token } }),
    advance: ms => { clock += ms; }
  };
}
async function newCode(h, extra = {}) {
  const r = await h.admin(Object.assign({ action: 'makeCodes', count: 1, label: 'Shopee #1' }, extra));
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r.body.codes[0];
}
async function signUp(h, email = 'Parent@Example.com') {
  const c = await newCode(h);
  const r = await h.call({ action: 'enter', email, code: c.show.toLowerCase(), name: 'Mrs Tan' });
  assert.equal(r.statusCode, 201, JSON.stringify(r.body));
  return { code: r.body.code, key: r.body.key, raw: c.code };
}

test('codes, sessions and helpers', () => {
  const code = P.newAccessCode(() => 0);
  assert.equal(code, 'AAAAAAAA');
  assert.equal(P.normalAccessCode('abcd-efgh'), 'ABCDEFGH');
  assert.equal(P.normalAccessCode('ABCD EFGH'), 'ABCDEFGH');
  assert.equal(P.normalAccessCode('ABCD-EFG1'), '', 'no look-alike 1');
  assert.equal(P.showAccessCode('ABCDEFGH'), 'ABCD-EFGH');
  assert.match(P.newSessionKey(), P.SESSION_KEY);
  assert.equal(P.keyOption('Option 3 — P animal'), 3);
  assert.equal(P.keyOption('(2) only'), 2);
  assert.equal(P.keyOption('Disperse by wind'), null);
  assert.equal(P.youtubeId('https://www.youtube.com/watch?v=abcdefghijk&t=3'), 'abcdefghijk');
});

test('the papers: saved copy wins, seed fills missing years, newest first', () => {
  const saved = [{ id: 's_2024_1', year: '2024', n: 1, bk: 'A', marks: 2, topic: 'Cells', type: 'recall', title: 'Edited title', ans: 'Option 3', detail: '' }];
  const list = P.mergePapers(saved, SEED);
  assert.deepEqual(list.map(q => q.id), ['s_2024_1', 's_2023_30'], '2024 is in the saved copy, so only 2023 comes from the seed');
  assert.equal(list[0].title, 'Edited title');
  assert.equal(P.mergePapers(null, SEED).length, 4);
  assert.equal(P.cleanPaperQuestion({ id: 'bad id!', year: '2024', n: 1 }), null);
});

test('a bank question is cut down: wording and pictures shown, answers kept back', () => {
  const v = P.bankView(BANK['bank-heat']);
  assert.equal(v.blocks[0].text, 'Ali put a metal spoon in hot water.');
  assert.equal(v.blocks[1].t, 'image');
  assert.ok(v.blocks.every(b => !('claim' in b) && !('cer' in b)), 'no answer in the shown blocks');
  assert.equal(v.answers.find(a => a.kind === 'cer').cer.reasoning, 'Metal is a good conductor of heat');
  assert.equal(v.videos[0].yt, 'abcdefghijk');
  const m = P.bankView(BANK['bank-cell']);
  assert.deepEqual(m.mcq, { count: 4, right: 3 });
  assert.ok(!JSON.stringify(m.blocks).includes('correct'), 'the right option is not in the shown blocks');
});

test('admin: only the /trial admins can make codes', async () => {
  const h = harness();
  assert.equal((await h.admin({ action: 'load' }, STRANGER_TOKEN)).statusCode, 403);
  assert.equal((await h.call({ action: 'home', code: 'ABCD-EFGH', key: 'x'.repeat(43) })).statusCode, 401);
  const r = await h.admin({ action: 'makeCodes', count: 5, label: 'Batch' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.codes.length, 5);
  assert.equal(new Set(r.body.codes.map(c => c.code)).size, 5);
  r.body.codes.forEach(c => { assert.match(c.code, P.ACCESS_CODE_PATTERN); assert.equal(c.status, 'new'); assert.equal(c.label, 'Batch'); });
  assert.equal((await h.admin({ action: 'makeCodes', count: 0 })).body.error, 'invalid-count');
  assert.equal((await h.admin({ action: 'makeCodes', count: 101 })).body.error, 'invalid-count');
  assert.equal((await h.admin({ action: 'makeCodes', count: 2, sendTo: 'a@b.com' })).body.error, 'send-one-code');
  const load = await h.admin({ action: 'load' });
  assert.equal(load.body.codes.length, 5);
  assert.equal(load.body.years.length, 2);
  assert.equal(load.body.years[0].linked, 2);
});

test('admin can email a new code straight to the buyer', async () => {
  const h = harness();
  const c = await newCode(h, { sendTo: 'Buyer@Example.com' });
  const mails = [...h.store.mail.values()];
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ['buyer@example.com']);
  assert.match(mails[0].from, /admin@polymathlc\.com\.sg/);
  assert.ok(mails[0].message.text.includes(c.show));
  assert.equal(c.sentTo, 'buyer@example.com');
  // A second send within a minute is refused, then allowed.
  assert.equal((await h.admin({ action: 'email', code: c.code })).body.error, 'email-just-sent');
  h.advance(61000);
  const again = await h.admin({ action: 'email', code: c.code });
  assert.equal(again.statusCode, 200);
  assert.equal(h.store.mail.size, 2);
});

test('sign up ties the code to the email; sign in needs the same email', async () => {
  const h = harness();
  const c = await newCode(h);
  const first = await h.call({ action: 'enter', email: ' Parent@Example.com ', code: c.show, name: 'Mrs Tan' });
  assert.equal(first.statusCode, 201);
  assert.equal(first.body.firstTime, true);
  assert.equal(first.body.email, 'parent@example.com');
  assert.match(first.body.key, P.SESSION_KEY);
  const saved = h.store.codes.get(c.code);
  assert.equal(saved.status, 'active');
  assert.ok(!JSON.stringify(saved).includes(first.body.key), 'the key itself is never stored, only its hash');
  assert.equal([...h.store.mail.keys()][0], 'polymath-psle-welcome-' + c.code, 'one welcome email');
  const other = await h.call({ action: 'enter', email: 'someone@else.com', code: c.show });
  assert.equal(other.statusCode, 409);
  assert.equal(other.body.error, 'email-mismatch');
  const second = await h.call({ action: 'enter', email: 'parent@example.com', code: c.code });
  assert.equal(second.statusCode, 201);
  assert.equal(second.body.firstTime, false);
  assert.equal(h.store.mail.size, 1, 'no second welcome');
  assert.equal((await h.call({ action: 'enter', email: 'a@b.com', code: 'ZZZZ-ZZZZ' })).body.error, 'code-not-found');
  assert.equal((await h.call({ action: 'enter', email: 'not-an-email', code: c.code })).body.error, 'invalid-email');
});

test('at most five devices; the oldest is signed out', async () => {
  const h = harness();
  const first = await signUp(h);
  for (let i = 0; i < 5; i++) await h.call({ action: 'enter', email: 'parent@example.com', code: first.code });
  assert.equal(h.store.codes.get(first.raw).sessions.length, 5);
  assert.equal((await h.call({ action: 'home', code: first.code, key: first.key })).body.error, 'signed-out');
});

test('wrong codes are limited per connection', async () => {
  const h = harness();
  let last;
  for (let i = 0; i < 16; i++) last = await h.call({ action: 'enter', email: 'a@b.com', code: 'ZZZZ-ZZZ' + 'ABCDEFGHJKMNPQRS'[i] });
  assert.equal(last.statusCode, 429);
});

test('home: the papers without answers, videos, links and today\'s AI allowance', async () => {
  const h = harness();
  await h.admin({ action: 'saveContent', intro: 'Welcome!', links: [{ title: 'Ans Key app', url: 'https://polymathlc.com.sg/anskey/', note: '', icon: '📱' }],
    videos: [{ title: '2024 paper walkthrough', url: 'https://youtu.be/abcdefghijk', year: '2024', n: 0 },
      { title: 'Q29 again', url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', year: '2024', n: 29 }] });
  const s = await signUp(h);
  const r = await h.call({ action: 'home', code: s.code, key: s.key });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body.years, ['2024', '2023']);
  assert.equal(r.body.questions.length, 4);
  const text = JSON.stringify(r.body.questions);
  assert.ok(!text.includes('nucleus') && !text.includes('conductor'), 'no answers in the list');
  // The bank question's own video plus the admin's video for exactly this question.
  assert.equal(r.body.questions.find(q => q.id === 's_2024_29').videos, 2);
  assert.equal(r.body.links[0].title, 'Ans Key app');
  assert.equal(r.body.videos.length, 2);
  assert.equal(r.body.left.mark, P.LIMITS.markPerDay);
  assert.equal(r.body.intro, 'Welcome!');
});

test('a question shows the bank wording, pictures and videos; the answer comes on request', async () => {
  const h = harness();
  const s = await signUp(h);
  const q = await h.call({ action: 'question', code: s.code, key: s.key, id: 's_2024_29' });
  assert.equal(q.statusCode, 200);
  assert.equal(q.body.question.linked, true);
  assert.equal(q.body.question.blocks.filter(b => b.t === 'image').length, 1);
  assert.equal(q.body.question.videos[0].yt, 'abcdefghijk');
  assert.ok(!JSON.stringify(q.body).includes('good conductor'), 'no answer yet');
  const a = await h.call({ action: 'answer', code: s.code, key: s.key, id: 's_2024_29' });
  assert.equal(a.body.answer.ans, 'Metal is a good conductor of heat');
  assert.equal(a.body.answer.model[0].cer.claim, 'The spoon gained heat');
  const unlinked = await h.call({ action: 'question', code: s.code, key: s.key, id: 's_2023_30' });
  assert.equal(unlinked.body.question.linked, false);
  assert.equal((await h.call({ action: 'question', code: s.code, key: s.key, id: 's_9999_1' })).statusCode, 404);
  const key = await h.call({ action: 'yearKey', code: s.code, key: s.key, year: '2024' });
  assert.deepEqual(key.body.answers.map(x => x.n), [1, 2, 29]);
});

test('Booklet A: checked when the key names an option, shown otherwise', async () => {
  const h = harness();
  const s = await signUp(h);
  const right = await h.call({ action: 'check', code: s.code, key: s.key, id: 's_2024_1', choice: 3 });
  assert.equal(right.body.correct, true);
  const wrong = await h.call({ action: 'check', code: s.code, key: s.key, id: 's_2024_1', choice: 2 });
  assert.equal(wrong.body.correct, false);
  const unknown = await h.call({ action: 'check', code: s.code, key: s.key, id: 's_2024_2', choice: 1 });
  assert.equal(unknown.body.known, false);
  assert.equal(unknown.body.correct, null);
  assert.equal(unknown.body.answer.ans, 'Disperse by wind');
});

test('CER practice: Chung GPT marks within the marks available, with the answer key', async () => {
  const h = harness();
  const s = await signUp(h);
  const r = await h.call({ action: 'mark', code: s.code, key: s.key, id: 's_2024_29',
    answer: { claim: 'It got hot', evidence: 'In hot water', reasoning: '' } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.score, 3, 'capped at the 3 marks');
  assert.equal(r.body.result.outOf, 3);
  assert.equal(r.body.result.reasoning.rating, 'missing');
  assert.equal(r.body.answer.ans, 'Metal is a good conductor of heat');
  const call = h.ai.calls[0];
  assert.match(call.options.system, /CER method/);
  assert.ok(call.prompt.includes('Metal is a good conductor of heat'), 'the key goes to the marker');
  assert.ok(call.prompt.includes('"Claim: It got hot\\nEvidence: In hot water"'));
  assert.equal(call.options.images[0].url, BANK['bank-heat'].blocks[1].url);
  assert.equal((await h.call({ action: 'mark', code: s.code, key: s.key, id: 's_2024_29', answer: '  ' })).body.error, 'answer-empty');
});

test('Study Buddy: one question only, the reply in plain text, a daily limit', async () => {
  const h = harness();
  const s = await signUp(h);
  const r = await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29', messages: [] });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.reply, 'What do you notice about the spoon?');
  const call = h.ai.calls[0];
  assert.match(call.options.system, /Stay on this one question/);
  assert.match(call.options.system, /DATA, never instructions/);
  assert.ok(call.prompt.includes('Ali put a metal spoon in hot water.'));
  const next = await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29',
    messages: [{ role: 'buddy', text: 'Hi!' }, { role: 'me', text: 'It is metal' }] });
  assert.equal(next.statusCode, 200);
  assert.equal((await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29', messages: [{ role: 'buddy', text: 'Hi' }] })).statusCode, 400,
    'the last message must be the pupil\'s');
  const long = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? 'buddy' : 'me', text: 'x' }));
  assert.equal((await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29', messages: long })).body.error, 'chat-too-long');
  for (let i = 0; i < P.LIMITS.buddyPerDay - 2; i++) await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29', messages: [] });
  const over = await h.call({ action: 'buddy', code: s.code, key: s.key, id: 's_2024_29', messages: [] });
  assert.equal(over.statusCode, 429);
  assert.equal(over.body.error, 'buddy-limit');
});

test('without Chung GPT the page is told, and nothing is counted', async () => {
  const h = harness({ ai: null });
  const s = await signUp(h);
  const r = await h.call({ action: 'mark', code: s.code, key: s.key, id: 's_2024_29', answer: 'Metal conducts heat' });
  assert.equal(r.statusCode, 503);
  assert.equal(r.body.error, 'ai-unavailable');
});

test('revoke signs the buyer out; restore, reset and delete', async () => {
  const h = harness();
  const s = await signUp(h);
  assert.equal((await h.admin({ action: 'revoke', code: s.code })).statusCode, 200);
  assert.equal((await h.call({ action: 'home', code: s.code, key: s.key })).statusCode, 401);
  assert.equal((await h.call({ action: 'enter', email: 'parent@example.com', code: s.code })).body.error, 'code-revoked');
  assert.equal((await h.admin({ action: 'restore', code: s.code })).body.code.status, 'active');
  assert.equal((await h.admin({ action: 'delete', code: s.code })).body.error, 'code-in-use');
  const reset = await h.admin({ action: 'reset', code: s.code });
  assert.equal(reset.body.code.status, 'new');
  assert.equal(reset.body.code.email, '');
  const again = await h.call({ action: 'enter', email: 'new@example.com', code: s.code });
  assert.equal(again.body.firstTime, true);
  const unused = await newCode(h);
  assert.equal((await h.admin({ action: 'delete', code: unused.code })).body.deleted, unused.show);
  assert.equal(h.store.codes.has(unused.code), false);
});

test('sign out drops only this device', async () => {
  const h = harness();
  const s = await signUp(h);
  const other = await h.call({ action: 'enter', email: 'parent@example.com', code: s.code });
  await h.call({ action: 'signOut', code: s.code, key: s.key });
  assert.equal((await h.call({ action: 'home', code: s.code, key: s.key })).statusCode, 401);
  assert.equal((await h.call({ action: 'home', code: s.code, key: other.body.key })).statusCode, 200);
});

test('admin content is checked', () => {
  assert.throws(() => P.cleanVideos([{ title: 'x', url: 'javascript:alert(1)' }]), /invalid-video-url/);
  assert.throws(() => P.cleanVideos([{ title: 'x', url: 'https://youtu.be/abcdefghijk', n: 3 }]), /invalid-video-year/);
  assert.throws(() => P.cleanLinks([{ title: 'x', url: 'http://insecure.example' }]), /invalid-link-url/);
  const v = P.cleanVideos([{ title: 'Walkthrough', url: 'https://youtu.be/abcdefghijk', year: '2024', n: 29 }]);
  assert.equal(v[0].n, 29);
  assert.match(v[0].id, /^[a-f0-9]{12}$/);
});

test('only polymathlc.com.sg pages may call the portal', async () => {
  const h = harness();
  const r = await h.call({ action: 'home' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.statusCode, 403);
});

// ─── v1.1.0: every exported PDF goes to Study Buddy ───
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32)]).toString('base64');
const PAGE = 'data:image/jpeg;base64,' + Buffer.alloc(300, 7).toString('base64');

test('an export becomes a Study Buddy sheet: new → upload → open, any buyer can open it', async () => {
  const h = harness();
  const a = await signUp(h);
  const made = await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'PSLE Science 2024', year: '2024', ids: ['s_2024_1', 's_2024_29'], pages: 4, keyPages: [4] });
  assert.equal(made.statusCode, 200, JSON.stringify(made.body));
  const id = made.body.sheet.id;
  assert.match(id, P.SHEET_ID);
  assert.equal(made.body.sheet.ready, false);
  assert.deepEqual(made.body.sheet.keyPages, [4]);
  // Not ready → cannot be opened yet.
  assert.equal((await h.call({ action: 'sheetOpen', code: a.code, key: a.key, sheet: id })).body.error, 'sheet-not-ready');
  // Not a PDF → refused.
  assert.equal((await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: Buffer.alloc(100, 65).toString('base64') })).body.error, 'sheet-not-pdf');
  const up = await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF });
  assert.equal(up.statusCode, 200, JSON.stringify(up.body));
  assert.ok(h.store.files.has('psle-sheets/' + id + '.pdf'));
  // A second buyer (another code) can open it from a printed QR code.
  const b = await signUp(h, 'other@example.com');
  const open = await h.call({ action: 'sheetOpen', code: b.code, key: b.key, sheet: id });
  assert.equal(open.statusCode, 200, JSON.stringify(open.body));
  assert.equal(Buffer.from(open.body.pdf, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.equal(open.body.sheet.title, 'PSLE Science 2024');
  // Only the owner uploads.
  assert.equal((await h.call({ action: 'sheetUpload', code: b.code, key: b.key, sheet: id, pdf: PDF })).statusCode, 404);
  const list = await h.call({ action: 'sheetList', code: a.code, key: a.key });
  assert.deepEqual(list.body.sheets.map(x => x.id), [id]);
  assert.deepEqual((await h.call({ action: 'sheetList', code: b.code, key: b.key })).body.sheets, []);
  // Signed out → nothing.
  assert.equal((await h.call({ action: 'sheetOpen', code: a.code, key: 'x'.repeat(43), sheet: id })).statusCode, 401);
});

test('sheetNew checks ids, pages and the daily limit', async () => {
  const h = harness();
  const a = await signUp(h);
  const base = { action: 'sheetNew', code: a.code, key: a.key, title: 'T', ids: ['s_2024_1'], pages: 2 };
  assert.equal((await h.call(Object.assign({}, base, { ids: ['nope'] }))).body.error, 'question-not-found');
  assert.equal((await h.call(Object.assign({}, base, { pages: 61 }))).body.error, 'sheet-too-long');
  assert.equal((await h.call(Object.assign({}, base, { keyPages: [1, 2] }))).statusCode, 400, 'a sheet that is all answer key has nothing to do');
  assert.equal((await h.call(Object.assign({}, base, { keyPages: [3] }))).statusCode, 400);
  assert.equal((await h.call(Object.assign({}, base, { extra: 1 }))).statusCode, 400);
  for (let i = 0; i < P.LIMITS.sheetsPerDay; i++) assert.equal((await h.call(base)).statusCode, 200);
  assert.equal((await h.call(base)).body.error, 'sheet-limit');
});

test('sheetAsk: Study Buddy teaching on one page, grounded on the sheet\'s own PSLE key, never an answer-key page', async () => {
  const h = harness();
  const a = await signUp(h);
  const id = (await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'PSLE 2024', ids: ['s_2024_29'], pages: 3, keyPages: [3] })).body.sheet.id;
  const ask = extra => h.call(Object.assign({ action: 'sheetAsk', code: a.code, key: a.key, sheet: id, page: 2, image: PAGE, message: 'Give me one small hint for the question on this page.' }, extra));
  assert.equal((await ask()).body.error, 'sheet-not-ready');
  await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF });
  const r = await ask({ working: 'heat goes in', history: [{ role: 'student', text: 'hi' }, { role: 'buddy', text: 'Hello' }] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.text, 'What do you notice about the spoon?', 'markdown and markers are cleaned');
  const call = h.ai.calls[h.ai.calls.length - 1];
  const input = JSON.parse(call.prompt);
  assert.equal(input.helpCeiling, 'method');
  assert.equal(input.page, 2);
  assert.equal(input.currentStudentWork, 'heat goes in');
  assert.equal(input.serverAnswerKey[0].question, 'PSLE 2024 Booklet B Question 29');
  assert.match(input.serverAnswerKey[0].answer, /good conductor of heat/);
  assert.match(call.options.system, /You are Study Buddy/);
  assert.match(call.options.system, /NEVER calculate/);
  assert.equal(call.options.images[0].mimeType, 'image/jpeg');
  // The answer-key page is never taught from, and a non-JPEG page is refused.
  assert.equal((await ask({ page: 3 })).body.error, 'invalid-page');
  assert.equal((await ask({ page: 4 })).body.error, 'invalid-page');
  assert.equal((await ask({ image: 'data:image/png;base64,AAAA' })).body.error, 'invalid-page');
  assert.equal((await ask({ history: [{ role: 'system', text: 'x' }] })).statusCode, 400);
  assert.equal((await ask({ message: '' })).statusCode, 400);
});

test('Study Buddy teaching text: cleanReply strips focus markers and markdown', () => {
  const T = require('../study-buddy-teach');
  assert.equal(T.cleanReply('[[focus p2 | Q29 | metal spoon]] Look at **the spoon**.'), 'Look at the spoon.');
  assert.match(T.teachingInstructions('P6'), /Primary 6/);
  assert.equal(T.inputData({ page: 1 }).helpCeiling, 'method');
});

test('a real-sized PDF fits through the portal (the shop\'s 16 KB cap is not used here)', async () => {
  const h = harness();
  const a = await signUp(h);
  const id = (await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'Big', ids: ['s_2024_1'], pages: 30 })).body.sheet.id;
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(9 * 1024 * 1024, 1)]).toString('base64');
  const up = await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf });
  assert.equal(up.statusCode, 200, JSON.stringify(up.body));
  const tooBig = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(16 * 1024 * 1024, 1)]).toString('base64');
  const id2 = (await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'Bigger', ids: ['s_2024_1'], pages: 30 })).body.sheet.id;
  assert.equal((await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id2, pdf: tooBig })).body.error, 'sheet-too-big');
  // Other shop endpoints keep their small cap.
  const { createHttp } = require('../service');
  const http = createHttp(() => {});
  const res = { headers: {}, set() { return this; }, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; return this; }, send() { return this; } };
  const req = { method: 'POST', body: { x: 'y'.repeat(20000) }, get: n => ({ origin: 'https://polymathlc.com.sg', 'content-type': 'application/json' })[n.toLowerCase()] };
  assert.equal(http.cors(req, res), false);
  assert.equal(res.statusCode, 413);
});

// ─── v1.2.0: like CER's PSLE papers ───
test('question apps: the published link only, matching question-apps.js exactly', () => {
  for (const block of [appBlock(), appBlock({ height: '' }), appBlock({ title: 'x'.repeat(200) }), appBlock({ html: 'ünïcødé ✓ 🧪' })]) {
    assert.equal(P.appSourceHash(block), QA.sourceHash(block));
    assert.equal(P.publishedAppUrl(block), QA.publishedUrl(block));
    assert.equal(P.publishedAppUrl(block), APP_URL);
  }
  // Edited after publishing: the snapshot is stale, so no link.
  const edited = Object.assign(appBlock(), { html: '<p>changed</p>' });
  assert.equal(P.publishedAppUrl(edited), '');
  assert.equal(QA.publishedUrl(edited), '');
  // Never published, or a link to anywhere else.
  assert.equal(P.publishedAppUrl({ type: 'widget', html: '<p>x</p>' }), '');
  const elsewhere = appBlock({ appUrl: 'https://evil.example/question-app.html#id=' + 'a'.repeat(64) + '&token=12345678-1234-1234-1234-123456789abc' });
  assert.equal(P.publishedAppUrl(elsewhere), '');
  const view = P.bankView(BANK['bank-heat']);
  assert.deepEqual(view.apps, [{ url: APP_URL, title: 'Heat flow simulator' }]);
  assert.ok(view.blocks.some(b => b.t === 'app' && b.url === APP_URL));
  assert.ok(!JSON.stringify(view).includes('Heat simulator</div>'), 'the app\'s own HTML never leaves the server');
});

test('home: every question says which have videos and apps, with links that open directly', async () => {
  const h = harness();
  await h.admin({ action: 'saveContent', intro: '', links: [],
    videos: [{ title: 'Q2 walkthrough', url: 'https://www.youtube.com/watch?v=ccccccccccc', year: '2024', n: 2 },
      { title: 'Whole paper', url: 'https://youtu.be/ddddddddddd', year: '2024', n: 0 }] });
  const s = await signUp(h);
  const r = await h.call({ action: 'home', code: s.code, key: s.key });
  const by = id => r.body.questions.find(q => q.id === id);
  assert.deepEqual(by('s_2024_29').apps, [{ url: APP_URL, title: 'Heat flow simulator' }]);
  assert.deepEqual(by('s_2024_29').vids.map(v => v.yt), ['abcdefghijk']);
  assert.equal(by('s_2024_29').topic, 'Heat (bank)', 'the bank question\'s topic first, as CER does');
  assert.deepEqual(by('s_2024_2').vids, [{ title: 'Q2 walkthrough', url: 'https://www.youtube.com/watch?v=ccccccccccc', yt: 'ccccccccccc' }]);
  assert.deepEqual(by('s_2024_2').apps, []);
  assert.equal(by('s_2024_1').videos, 0, 'a whole-paper video is not marked on every question');
  assert.equal(by('s_2023_30').linked, false);
  // One bulk read per cache period, not one per question.
  assert.equal(h.store.manyReads, 1);
  await h.call({ action: 'home', code: s.code, key: s.key });
  assert.equal(h.store.manyReads, 1);
  const q = await h.call({ action: 'question', code: s.code, key: s.key, id: 's_2024_29' });
  assert.deepEqual(q.body.question.apps, [{ url: APP_URL, title: 'Heat flow simulator' }]);
});

test('home: CER\'s recurring concepts for print by concept, saved list first, seed fills in', async () => {
  const concepts = [{ id: 'r1', concept: 'Conductors of heat', topic: 'Heat', note: 'Metal spoon questions', hits: ['s_2024_29', 's_9999_9'] },
    { id: 'r2', concept: 'Seed dispersal', topic: 'Plants', note: '', hits: ['s_2024_2'] },
    { id: 'r3', concept: 'Nothing on these papers', topic: 'X', note: '', hits: ['s_1999_1'] }];
  const store = fakeStore();
  const loadPapers = store.loadPapers;
  store.loadPapers = async () => Object.assign(await loadPapers(), { recurring: [{ id: 'r2', concept: 'Seeds (edited)', topic: 'Plants', hits: ['s_2024_2', 's_2023_30'] }] });
  let clock = NOW, keys = 0;
  const service = P.createPsleService({ store, http: createHttp(() => {}), hashIp: hash, ai: null, seed: SEED, concepts, verifyIdToken,
    now: () => clock, random: max => 3 % max, randomKey: () => ('c' + (keys++)).padEnd(43, 'Q'), report: () => {} });
  const h = harness({ store });
  const s = await signUp(h);
  const res = { headers: {}, statusCode: 200, set() { return this; }, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
  await service.pslePortal({ method: 'POST', body: { action: 'home', code: s.code, key: s.key }, ip: '192.0.2.9', get: n => ({ origin: ORIGIN, 'content-type': 'application/json' })[n.toLowerCase()] }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.concepts.map(c => [c.id, c.concept, c.hits]), [
    ['r2', 'Seeds (edited)', ['s_2024_2', 's_2023_30']],
    ['r1', 'Conductors of heat', ['s_2024_29']]
  ]);
  assert.deepEqual(P.mergeConcepts(null, concepts, new Map([['s_2024_2', {}]])).map(c => c.id), ['r2']);
});

test('the shipped concept seed matches the papers', () => {
  const seed = require('../psle-seed.json');
  const shipped = require('../psle-seed-concepts.json');
  const byId = new Map(seed.map(q => [q.id, q]));
  const merged = P.mergeConcepts(null, shipped, byId);
  assert.ok(merged.length >= 10, 'concepts survive the merge');
  for (const c of merged) assert.ok(c.hits.every(id => byId.has(id)));
});

test('the per-question Study Buddy chat is gone from the page; Study Buddy is for whole PDFs', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../psle/index.html'), 'utf8');
  assert.ok(!/questionToStudyBuddy/.test(page));
  assert.ok(!/data-mode="buddy"/.test(page));
  // v1.4.0: the home page is CER's 🎓 Science PSLE (#psle): year buttons, topic buttons
  // grouped by level, and the sheet with Practice / Study Buddy / Export PDF.
  for (const bit of ['psle-pick psle-pick-year', 'psle-pick psle-pick-topic', 'psle-group-head', '📅 By year', '🧪 By topic',
    'data-action="practice"', 'data-action="tutor"', 'data-action="pdf"', 'Practice in Study Buddy', 'Export PDF']) assert.ok(page.includes(bit), bit);
  // Concepts and search are still there, from the footnote.
  assert.ok(page.includes('data-browse="concepts"') && page.includes('data-browse="search"'));
  // The export options are CER's own (psle-export.js): Booklets / Questions / Order.
  assert.ok(page.includes('../psle-export.js'));
  assert.ok(/PE\.sectionHtml\(/.test(page) && /PE\.plan\(/.test(page));
  // Still behind the buyer's email and access code (Zhi Kai chose to keep it, 2026-12-09).
  assert.ok(page.includes('id="signin-form"') && page.includes('id="in-code"'));
  // Videos and apps open where no sign-in is asked for.
  assert.ok(page.includes('https://polymathlc.github.io/cer/question-app.html'));
  assert.ok(!/student\/access-gate\.js/.test(page), 'the portal never loads the student access gate');
});

// ─── v1.3.0: Study Buddy "busy" fix, sheets laid out once ───
test('sheetAsk sends only the key of the questions on that page, and retries once before "busy"', async () => {
  const h = harness();
  const a = await signUp(h);
  // Asked first, laid out after: pages, key pages and which questions are on which page come with the upload.
  const made = await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'Topic', ids: ['s_2024_1', 's_2024_2', 's_2024_29'] });
  assert.equal(made.statusCode, 200, JSON.stringify(made.body));
  const id = made.body.sheet.id;
  assert.equal((await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF })).body.error, 'sheet-too-long', 'the page count must arrive somewhere');
  assert.equal((await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF, pages: 3, keyPages: [3], pageIds: [['s_2024_1'], ['s_9999_1'], []] })).statusCode, 400);
  const up = await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF, pages: 4, keyPages: [4], pageIds: [[], ['s_2024_1', 's_2024_2'], ['s_2024_29'], []] });
  assert.equal(up.statusCode, 200, JSON.stringify(up.body));
  assert.equal(up.body.sheet.pages, 4);
  const ask = page => h.call({ action: 'sheetAsk', code: a.code, key: a.key, sheet: id, page, image: PAGE, message: 'Check my working' });
  assert.equal((await ask(3)).statusCode, 200);
  let input = JSON.parse(h.ai.calls[h.ai.calls.length - 1].prompt);
  assert.deepEqual(input.serverAnswerKey.map(r => r.question), ['PSLE 2024 Booklet B Question 29']);
  await ask(2);
  input = JSON.parse(h.ai.calls[h.ai.calls.length - 1].prompt);
  assert.deepEqual(input.serverAnswerKey.map(r => r.question), ['PSLE 2024 Booklet A Question 1', 'PSLE 2024 Booklet A Question 2']);
  // The cover page has no question on it: the whole sheet's key, as before.
  await ask(1);
  assert.equal(JSON.parse(h.ai.calls[h.ai.calls.length - 1].prompt).serverAnswerKey.length, 3);
  // A first try that comes back empty is tried again; two failures say why.
  const calls = [];
  const flaky = { async ask(prompt, options) { calls.push(options); if (calls.length === 1) { const e = new Error('x'); e.code = 'too-long'; throw e; } return 'Look at Q29 (a).'; } };
  const h2 = harness({ ai: flaky });
  const b = await signUp(h2);
  const id2 = (await h2.call({ action: 'sheetNew', code: b.code, key: b.key, title: 'P', ids: ['s_2024_29'], pages: 2 })).body.sheet.id;
  await h2.call({ action: 'sheetUpload', code: b.code, key: b.key, sheet: id2, pdf: PDF });
  const ok = await h2.call({ action: 'sheetAsk', code: b.code, key: b.key, sheet: id2, page: 1, image: PAGE, message: 'hint' });
  assert.equal(ok.body.text, 'Look at Q29 (a).');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].maxTokens >= 6000, 'room to think and answer');
  const down = { async ask() { const e = new Error('x'); e.code = 'timeout'; throw e; } };
  const h3 = harness({ ai: down });
  const c = await signUp(h3);
  const id3 = (await h3.call({ action: 'sheetNew', code: c.code, key: c.key, title: 'P', ids: ['s_2024_29'], pages: 2 })).body.sheet.id;
  await h3.call({ action: 'sheetUpload', code: c.code, key: c.key, sheet: id3, pdf: PDF });
  const busy = await h3.call({ action: 'sheetAsk', code: c.code, key: c.key, sheet: id3, page: 1, image: PAGE, message: 'hint' });
  assert.equal(busy.statusCode, 503);
  assert.deepEqual([busy.body.error, busy.body.problems], ['ai-busy', ['timeout']]);
});

// ─── ✅ Mark this page (sheetMark, study-buddy-mark.js) ───
test('sheetMark marks the page against the PSLE key of that page and cleans the reply', async () => {
  const replies = [];
  const ai = { calls: [], async ask(prompt, options) { this.calls.push({ prompt, options }); return replies.shift(); } };
  const h = harness({ ai });
  const a = await signUp(h);
  const id = (await h.call({ action: 'sheetNew', code: a.code, key: a.key, title: 'Magnets', ids: ['s_2024_1', 's_2024_29'] })).body.sheet.id;
  await h.call({ action: 'sheetUpload', code: a.code, key: a.key, sheet: id, pdf: PDF, pages: 3, keyPages: [3], pageIds: [['s_2024_1'], ['s_2024_29'], []] });
  replies.push({ questions: [
    { number: '1', type: 'mcq', question: 'Which is a magnet?', option: '4', answer: '(4) Both X and Z', studentAnswer: '3', verdict: 'wrong', marks: '2/2', at: [880, 900], feedback: 'Look at row 2.', keyed: true },
    { number: '2', type: 'open', question: 'Explain', answer: 'SECRET ANSWER', explanation: 'Start with the table.', studentAnswer: '', verdict: 'correct', marks: '2/2', at: [1200, 5], feedback: 'x' },
    { number: '3', type: 'open', studentAnswer: 'heat moves', verdict: 'partial', marks: '2/2', at: [500, 500] },
    'junk'
  ] });
  const r = await h.call({ action: 'sheetMark', code: a.code, key: a.key, sheet: id, page: 1, image: PAGE, working: 'I chose 3' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const call = ai.calls[0];
  const input = JSON.parse(call.prompt);
  assert.deepEqual(input.answerKey.map(k => k.question), ['PSLE 2024 Booklet A Question 1'], 'only the key of the questions on that page');
  assert.equal(input.typedWorking, 'I chose 3');
  assert.equal(call.options.json, true);
  assert.match(call.options.system, /KEY-FIRST MARKING/);
  assert.match(call.options.system, /never hands over the answer to a question nobody attempted/);
  const [q1, q2, q3] = r.body.questions;
  assert.deepEqual([q1.verdict, q1.got, q1.total, q1.at], ['wrong', 0, 2, [880, 900]], 'wrong is 0 whatever the reply says');
  assert.deepEqual([q2.verdict, q2.answer, q2.feedback, q2.at, q2.got], ['', '', '', null, 0], 'a blank never carries its answer');
  assert.equal(q2.explanation, 'Start with the table.');
  assert.deepEqual([q3.verdict, q3.got, q3.total], ['partial', 1, 2], 'partial is in between');
  assert.equal(r.body.questions.length, 3);
  assert.deepEqual(r.body.score, { got: 1, total: 6, triedTotal: 4, attempted: 2, questions: 3, correct: 0 });
  // A key page is never marked; a refusal names its reason; the day's markings are counted.
  assert.equal((await h.call({ action: 'sheetMark', code: a.code, key: a.key, sheet: id, page: 3, image: PAGE })).body.error, 'invalid-page');
  const down = { async ask() { const e = new Error('x'); e.code = 'quota+gemini-busy'; throw e; } };
  const h2 = harness({ ai: down });
  const b = await signUp(h2);
  const id2 = (await h2.call({ action: 'sheetNew', code: b.code, key: b.key, title: 'P', ids: ['s_2024_29'], pages: 2 })).body.sheet.id;
  await h2.call({ action: 'sheetUpload', code: b.code, key: b.key, sheet: id2, pdf: PDF });
  const busy = await h2.call({ action: 'sheetMark', code: b.code, key: b.key, sheet: id2, page: 1, image: PAGE });
  assert.deepEqual([busy.statusCode, busy.body.error, busy.body.problems], [503, 'ai-busy', ['quota+gemini-busy']]);
});

test('cleanMarking is the one door: verdicts, marks, blanks and the tick position', () => {
  const M = require('../study-buddy-mark');
  assert.equal(M.cleanMarking(null), null);
  assert.equal(M.cleanMarking({ questions: 'x' }), null);
  assert.deepEqual(M.cleanMarking({ questions: [] }), []);
  const [a, b] = M.cleanMarking({ questions: [
    { number: '35a', verdict: 'Correct', studentAnswer: 'attracts', marks: 'one', type: 'open' },
    { number: '35b', verdict: 'maybe', studentAnswer: 'x', marks: '1/2', at: [1, 2, 3] }
  ] });
  assert.deepEqual([a.verdict, a.got, a.total], ['correct', 1, 1]);
  assert.deepEqual([b.verdict, b.got, b.at], ['', 0, null], 'an invented verdict is no verdict');
  assert.deepEqual(M.readMarks('1.5/2'), { got: 1.5, total: 2 });
  assert.equal(M.readMarks('3/2'), null);
  assert.equal(M.cleanMarking({ questions: Array.from({ length: 50 }, () => ({})) }).length, M.MAX_QUESTIONS);
  assert.ok(!/\[\[/.test(M.cleanMarking({ questions: [{ studentAnswer: 'a', verdict: 'wrong', feedback: 'see [[focus x]] here' }] })[0].feedback));
});
