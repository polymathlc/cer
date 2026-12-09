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
const BANK = {
  'bank-heat': { blocks: [
    { type: 'text', content: '<p>Ali put a <b>metal</b> spoon in hot water.</p>' },
    { type: 'image', url: 'https://firebasestorage.googleapis.com/v0/b/x/o/heat.png?alt=media&token=t', caption: 'The set-up' },
    { type: 'text', part: 'a', content: 'Why did the spoon become hot?' },
    { type: 'answer', part: 'a', marks: 1, claim: 'The spoon gained heat', evidence: 'It was in hot water', reasoning: 'Metal is a good conductor of heat' },
    { type: 'video', url: 'https://youtu.be/abcdefghijk', title: 'Heat walkthrough' },
    { type: 'explanation', content: 'Heat flows from hotter to colder.' }
  ] },
  'bank-cell': { blocks: [
    { type: 'text', content: 'Which part controls the cell?' },
    { type: 'mcq', options: [{ id: 'o1', text: 'Cell wall' }, { id: 'o2', text: 'Cytoplasm' }, { id: 'o3', text: 'Nucleus' }, { id: 'o4', text: 'Cell membrane' }], correctId: 'o3' }
  ] }
};

function fakeStore({ saved = null, map = { s_2024_29: 'bank-heat', s_2024_1: 'bank-cell' } } = {}) {
  const codes = new Map(), limits = new Map(), mail = new Map();
  let content = null;
  const ms = v => (v && typeof v === 'object' && typeof v.toMillis === 'function' ? v.toMillis() : v);
  return {
    codes, limits, mail, bankReads: [],
    async loadPapers() { return { saved, map }; },
    async loadBankQuestion(id) { this.bankReads.push(id); return BANK[id] || null; },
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
  assert.equal(r.body.questions.find(q => q.id === 's_2024_29').videos, 1);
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
