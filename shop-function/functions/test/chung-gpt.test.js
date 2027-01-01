'use strict';
// Chung GPT's two routes (daily-question-ai.js): what an OpenAI refusal means, the Gemini
// backup, and the error that names both when both fail. From 8 December 2026 every OpenAI
// call came back 429 and /psle Study Buddy told every child "busy".
const test = require('node:test');
const assert = require('node:assert/strict');
const { createChungGpt, openAiFault, geminiFault, retryAfterMs, geminiText, OPENAI_REST_MS } = require('../daily-question-ai');

const OPENAI = 'https://api.openai.com/v1/chat/completions';
function reply(status, body, headers = {}) {
  return { ok: status >= 200 && status < 300, status, headers: { get: k => headers[k.toLowerCase()] || null },
    json: async () => body, arrayBuffer: async () => Buffer.from('PICTURE').buffer };
}
const openAiOk = text => reply(200, { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 4 } });
const geminiOk = text => reply(200, { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6 } });
const quota = () => reply(429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', code: 'insufficient_quota' } });
const rateLimit = (retry) => reply(429, { error: { message: 'Rate limit reached for requests', type: 'requests', code: 'rate_limit_exceeded' } }, retry ? { 'retry-after': retry } : {});

function fakeFetch(script) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null });
    const next = script.shift();
    if (!next) throw new Error('unexpected call to ' + url);
    return typeof next === 'function' ? next(url, init) : next;
  };
  fn.calls = calls;
  return fn;
}

test('openAiFault tells running out of credit apart from a rate limit', () => {
  assert.equal(openAiFault(429, { code: 'insufficient_quota', type: 'insufficient_quota', message: 'You exceeded your current quota' }), 'quota');
  assert.equal(openAiFault(429, { code: 'rate_limit_exceeded', message: 'Rate limit reached' }), 'busy');
  assert.equal(openAiFault(429, null), 'busy');
  assert.equal(openAiFault(401, {}), 'bad-key');
  assert.equal(openAiFault(403, {}), 'bad-key');
  assert.equal(openAiFault(503, {}), 'down');
  assert.equal(openAiFault(400, { message: 'bad image' }), 'refused');
  assert.equal(geminiFault(429, { status: 'RESOURCE_EXHAUSTED', message: 'Resource has been exhausted' }), 'busy');
  assert.equal(geminiFault(400, { message: 'API key not valid. Please pass a valid API key.' }), 'bad-key');
  assert.equal(retryAfterMs('2'), 2000);
  assert.equal(retryAfterMs(''), 0);
  assert.deepEqual(geminiText({ candidates: [{ content: { parts: [{ text: 'a', thought: true }, { text: ' b ' }] }, finishReason: 'STOP' }] }), { text: 'b', finish: 'STOP' });
});

test('an OpenAI account out of credit goes to the Gemini backup with the same question, and rests', async () => {
  let clock = 1000;
  const fetchImpl = fakeFetch([quota(), geminiOk('Look at row 2 again.'), geminiOk('Second answer.')]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl, now: () => clock });
  const out = await ai.ask('Check my working', { system: 'Be kind.', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }], maxTokens: 3000 });
  assert.equal(out, 'Look at row 2 again.');
  assert.equal(fetchImpl.calls[0].url, OPENAI);
  assert.match(fetchImpl.calls[1].url, /generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:generateContent$/);
  assert.equal(fetchImpl.calls[1].init.headers['x-goog-api-key'], 'gk');
  const g = fetchImpl.calls[1].body;
  assert.equal(g.systemInstruction.parts[0].text, 'Be kind.');
  assert.equal(g.contents[0].parts[0].text, 'Check my working');
  assert.deepEqual(g.contents[0].parts[1], { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
  assert.ok(g.generationConfig.maxOutputTokens >= 3000);
  // Resting: the next call goes straight to Gemini, no OpenAI round trip.
  clock += 1000;
  assert.equal(await ai.ask('again'), 'Second answer.');
  assert.equal(fetchImpl.calls.length, 3);
  assert.notEqual(fetchImpl.calls[2].url, OPENAI);
  assert.equal(ai.usage.faults['openai:quota'], 1);
  assert.equal(ai.usage.gemini, 2);
  assert.equal(ai.usage.lastEngine, 'gemini');
});

test('after the rest OpenAI is tried again', async () => {
  let clock = 0;
  const fetchImpl = fakeFetch([quota(), geminiOk('one'), openAiOk('back on ChatGPT')]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl, now: () => clock });
  await ai.ask('q');
  clock += OPENAI_REST_MS + 1;
  assert.equal(await ai.ask('q'), 'back on ChatGPT');
  assert.equal(fetchImpl.calls[2].url, OPENAI);
});

test('a short Retry-After is waited out once on OpenAI before the backup', async () => {
  const waits = [];
  const fetchImpl = fakeFetch([rateLimit('1'), openAiOk('fine now')]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl, wait: async ms => { waits.push(ms); } });
  assert.equal(await ai.ask('q'), 'fine now');
  assert.deepEqual(waits, [1000]);
  // A rate limit is not a reason to rest the route.
  const f2 = fakeFetch([rateLimit(''), geminiOk('backup'), openAiOk('chatgpt')]);
  const ai2 = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl: f2, wait: async () => {} });
  assert.equal(await ai2.ask('q'), 'backup');
  assert.equal(await ai2.ask('q'), 'chatgpt');
});

test('when both routes fail the error names both', async () => {
  const fetchImpl = fakeFetch([quota(), reply(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Resource has been exhausted (e.g. check quota).' } })]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl });
  await assert.rejects(ai.ask('q'), e => /^quota\+gemini-/.test(e.code) && e.codes[0] === 'quota');
  assert.equal(ai.usage.failures, 1);
});

test('with no backup key it behaves as before, but says quota instead of busy', async () => {
  const fetchImpl = fakeFetch([quota()]);
  const ai = createChungGpt({ apiKey: 'sk', fetchImpl });
  await assert.rejects(ai.ask('q'), e => e.code === 'quota' && e.status === 429);
  assert.equal(fetchImpl.calls.length, 1);
  const f2 = fakeFetch([rateLimit('')]);
  await assert.rejects(createChungGpt({ apiKey: 'sk', fetchImpl: f2 }).ask('q'), e => e.code === 'busy');
  await assert.rejects(createChungGpt({ apiKey: '', fetchImpl: fakeFetch([]) }).ask('q'), e => e.code === 'not-configured');
});

test('no OpenAI key at all still answers from the backup', async () => {
  const fetchImpl = fakeFetch([geminiOk('{"score": 2}')]);
  const ai = createChungGpt({ apiKey: '', geminiKey: 'gk', fetchImpl });
  assert.deepEqual(await ai.ask('mark it', { json: true }), { score: 2 });
  assert.equal(fetchImpl.calls[0].body.generationConfig.responseMimeType, 'application/json');
});

test('a timeout is not handed to the backup (the time is already spent)', async () => {
  const fetchImpl = fakeFetch([() => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl });
  await assert.rejects(ai.ask('q'), e => e.code === 'timeout');
  assert.equal(fetchImpl.calls.length, 1);
});

test('an https picture is fetched and sent inline to the backup; one that fails is left out', async () => {
  const fetchImpl = fakeFetch([quota(), reply(200, null, { 'content-type': 'image/png' }), reply(404, null), geminiOk('ok')]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl });
  assert.equal(await ai.ask('q', { images: [{ url: 'https://example.com/a.png' }, { url: 'https://example.com/b.png' }] }), 'ok');
  const parts = fetchImpl.calls[3].body.contents[0].parts;
  assert.equal(parts.length, 2);
  assert.equal(parts[1].inlineData.mimeType, 'image/png');
});

test('the OpenAI request itself is unchanged', async () => {
  const fetchImpl = fakeFetch([openAiOk('{"a":1}')]);
  const ai = createChungGpt({ apiKey: 'sk', geminiKey: 'gk', fetchImpl });
  assert.deepEqual(await ai.ask('q', { json: true, maxTokens: 100, images: [{ url: 'https://x/y.png' }], detail: 'low' }), { a: 1 });
  const b = fetchImpl.calls[0].body;
  assert.equal(b.model, 'gpt-6.3-astra');
  assert.equal(b.max_completion_tokens, 256);
  assert.equal(b.reasoning_effort, 'low');
  assert.deepEqual(b.response_format, { type: 'json_object' });
  assert.equal(b.messages[1].content[1].image_url.detail, 'low');
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer sk');
});

test('the deployed functions bind the backup key', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.js'), 'utf8');
  assert.match(src, /defineSecret\('GEMINI_API_KEY'\)/);
  assert.equal((src.match(/secrets: \[openaiKey, geminiKey\]/g) || []).length, 5, 'four web services and the cloud scan step (diagnosticScanStep)');
  assert.ok(!/createChungGpt\(\{ apiKey: \(\) => openaiKey\.value\(\) \}\)/.test(src), 'every service gets the backup');
});
