'use strict';

// Chung GPT for the Free Question of the Day: the one door to the AI, used by the
// dailyQuestion function (marking a child's typed answer), the /psle buyers' portal
// (CER marking and Study Buddy), the /test diagnostic test site, and the prepare run
// in GitHub Actions (reading worksheets, cleaning crops, the independent check).
//
// Chung GPT in Ans Key is window.askGemini: ChatGPT on the centre's OpenAI key first
// (GPT-6.1 Sol by default), then Gemini. On the server there is no browser and no
// Firebase AI, so this is that same chain on the server's keys: the existing Firebase
// secret OPENAI_API_KEY (the one the homework helper, Rapid add's Decisions and the
// visualiser already use) first, then the existing GEMINI_API_KEY secret (the one
// Rapid add already reads pages with) as the backup.
//
// WHY THERE IS A BACKUP (v2, December 2026). From 8 December every call to OpenAI came
// back 429 — the prepare run's log shows "Chung GPT calls: 20 (20 failed), 0 input and
// 0 output tokens" — and Study Buddy on /psle told every child "Study Buddy is busy just
// now … (busy)". A 429 is not always "busy": OpenAI also answers 429 with the code
// `insufficient_quota` when the account has run out of credit, and no amount of
// "try again in a moment" fixes that. So:
//   • an OpenAI refusal is read for what it is (`openAiFault`): `quota` (out of credit /
//     billing), `busy` (a real rate limit), `bad-key`, `down` (5xx), `refused`;
//   • a real rate limit with a short Retry-After is waited out once;
//   • every refusal that is not the question's own fault goes to Gemini with the SAME
//     request, and a fault that will not clear by itself (`quota`, `bad-key`) rests the
//     OpenAI route for OPENAI_REST_MS so each call is not paid for in latency;
//   • when both routes fail the error names both (`quota+gemini-busy`), so the reason
//     printed under the child's message says what actually happened.
//
// It never logs a prompt or an answer: the repository and its Actions logs are public.
const DEFAULT_MODEL = 'gpt-6.3-astra';
const ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const REASONING = /^(gpt-[5-9]|o[1-9])/;
// The Gemini backup: Rapid add's model on the same GEMINI_API_KEY (rapid-import/functions).
const GEMINI_DEFAULT_MODEL = 'gemini-4-neon';
// Neon's thinking is counted inside maxOutputTokens, so its budget gets this much more.
const GEMINI_THINK_ROOM = 4096;
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
// A fault that will not clear by itself rests the OpenAI route this long.
const OPENAI_REST_MS = 10 * 60 * 1000;
// A rate limit is waited out once, and only when the wait is this short.
const RETRY_AFTER_MAX_MS = 4000;
// Faults that are about the route, not about the question: the backup gets the question.
const FALL_BACK_ON = ['quota', 'busy', 'bad-key', 'not-configured', 'down', 'unreachable', 'refused', 'unreadable'];
// Faults that will not clear in a moment: rest the route.
const REST_ON = ['quota', 'bad-key'];
// A picture fetched for the backup (Gemini cannot fetch an https URL itself) is capped.
const PICTURE_MAX_BYTES = 8 * 1024 * 1024;

class AiError extends Error {
  constructor(code, message, status = 0) { super(message || code); this.code = code; this.status = status; }
}

// Pulls one JSON object out of a reply, with or without a ``` fence round it.
function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw new AiError('unreadable', 'the reply could not be read');
}

// What an OpenAI refusal MEANS, from its status and its error body. Pure.
//   429 + insufficient_quota / billing words → 'quota' (out of credit: only topping up fixes it)
//   429 otherwise                            → 'busy'  (a real rate limit: it clears)
//   401 / 403                                → 'bad-key'
//   5xx                                      → 'down'
//   anything else                            → 'refused'
function openAiFault(status, error) {
  const e = error && typeof error === 'object' ? error : {};
  const words = [e.code, e.type, e.message].map(v => String(v || '')).join(' ');
  if (status === 429) return /insufficient_quota|quota|billing|credit/i.test(words) ? 'quota' : 'busy';
  if (status === 401 || status === 403) return 'bad-key';
  if (status >= 500) return 'down';
  if (/insufficient_quota/i.test(words)) return 'quota';
  return 'refused';
}
// What a Gemini refusal means. Pure.
function geminiFault(status, error) {
  const e = error && typeof error === 'object' ? error : {};
  const words = [e.status, e.message].map(v => String(v || '')).join(' ');
  if (status === 429) return /quota|billing|limit: 0/i.test(words) && !/per minute|retry/i.test(words) ? 'quota' : 'busy';
  if (status === 401 || status === 403 || /API key/i.test(words)) return 'bad-key';
  if (status >= 500) return 'down';
  return 'refused';
}
// Retry-After (seconds or an HTTP date) → milliseconds, or 0 when absent. Pure.
function retryAfterMs(value, nowMs = Date.now()) {
  const v = String(value || '').trim();
  if (!v) return 0;
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * 1000);
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(0, t - nowMs) : 0;
}
// The text of a Gemini reply: every part that is not a thought.
function geminiText(data) {
  const c = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
  const parts = c && c.content && Array.isArray(c.content.parts) ? c.content.parts : [];
  return { text: parts.filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('').trim(), finish: c ? String(c.finishReason || '') : '' };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// createChungGpt({ apiKey, model, geminiKey, geminiModel, fetchImpl, now, wait })
//   → { ask(prompt, { system, images, json, effort, maxTokens, timeoutMs, detail }), usage, model }
// images: [{ mimeType, data }] with base64 data (no data: prefix), or [{ url }] for an https picture.
// geminiKey is optional: without it a refused OpenAI call fails exactly as it always did.
function createChungGpt({ apiKey, model = DEFAULT_MODEL, geminiKey, geminiModel = GEMINI_DEFAULT_MODEL,
  fetchImpl = globalThis.fetch, now = Date.now, wait = sleep } = {}) {
  const keyOf = typeof apiKey === 'function' ? apiKey : () => apiKey;
  const geminiKeyOf = typeof geminiKey === 'function' ? geminiKey : () => geminiKey;
  const usage = { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, ms: 0,
    openai: 0, gemini: 0, fellBack: 0, faults: {}, lastEngine: '' };
  let openAiRestUntil = 0, openAiRestWhy = '';

  function readKey(fn) {
    try { return String(fn() || '').trim(); } catch { return ''; }
  }
  function noteFault(engine, code) {
    const k = engine + ':' + code;
    usage.faults[k] = (usage.faults[k] || 0) + 1;
  }

  // ─── Route 1: ChatGPT on the OpenAI key ───
  async function askOpenAi(prompt, o, signal) {
    const key = readKey(keyOf);
    if (!key) throw new AiError('not-configured', 'Chung GPT has no key');
    const content = [{ type: 'text', text: String(prompt) }];
    for (const img of o.images || []) {
      // A picture already online (the PSLE portal's bank pictures) is passed by its https address.
      if (img && !img.data && typeof img.url === 'string' && /^https:\/\//.test(img.url)) {
        content.push({ type: 'image_url', image_url: { url: img.url, detail: o.detail } });
        continue;
      }
      if (!img || !img.data) continue;
      content.push({ type: 'image_url', image_url: { url: 'data:' + (img.mimeType || 'image/jpeg') + ';base64,' + img.data, detail: o.detail } });
    }
    let sys = String(o.system || '');
    // json_object mode is refused unless the word "json" appears somewhere.
    if (o.json && !/json/i.test(sys + ' ' + prompt)) sys += (sys ? '\n' : '') + 'Reply with JSON only.';
    const messages = [];
    if (sys) messages.push({ role: 'system', content: sys });
    messages.push({ role: 'user', content });
    const body = { model, messages, max_completion_tokens: Math.max(256, o.maxTokens) };
    if (o.json) body.response_format = { type: 'json_object' };
    if (REASONING.test(model)) body.reasoning_effort = o.effort === 'none' || o.effort === 'minimal' ? 'low' : o.effort;
    const post = () => fetchImpl(ENDPOINT, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body)
    });
    let waited = false, reasoningDropped = false;
    for (;;) {
      let res;
      try { res = await post(); } catch (error) {
        throw new AiError(error && error.name === 'AbortError' ? 'timeout' : 'unreachable', 'Chung GPT could not be reached');
      }
      if (res.ok) return readOpenAi(await res.json(), o.json);
      let err = null;
      try { const j = await res.json(); err = j && j.error ? j.error : null; } catch { /* not JSON */ }
      const detailText = err ? String(err.message || '') : '';
      // A model that will not take the reasoning setting still answers without it.
      if (res.status === 400 && body.reasoning_effort && !reasoningDropped && /reasoning|unsupported|unknown parameter/i.test(detailText)) {
        delete body.reasoning_effort;
        reasoningDropped = true;
        continue;
      }
      const code = openAiFault(res.status, err);
      // A real rate limit that asks for a short wait is waited out once.
      if (code === 'busy' && !waited) {
        const ms = retryAfterMs(res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : '', now());
        if (ms > 0 && ms <= RETRY_AFTER_MAX_MS) { waited = true; await wait(ms); continue; }
      }
      throw new AiError(code, 'Chung GPT said ' + res.status, res.status);
    }
  }
  function readOpenAi(data, json) {
    const choice = data && data.choices && data.choices[0];
    const text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
    if (data && data.usage) {
      usage.inputTokens += Number(data.usage.prompt_tokens) || 0;
      usage.outputTokens += Number(data.usage.completion_tokens) || 0;
    }
    if (!text.trim()) throw new AiError(choice && choice.finish_reason === 'length' ? 'too-long' : 'empty', 'Chung GPT sent back no answer');
    return json ? parseJson(text) : text.trim();
  }

  // ─── Route 2: Gemini on the GEMINI_API_KEY ───
  // Gemini cannot fetch an https picture itself, so a bank picture is fetched here
  // and sent inline. A picture that cannot be fetched is left out rather than failing
  // the whole question: the words still go.
  async function inlinePicture(url, signal) {
    try {
      const res = await fetchImpl(url, { signal });
      if (!res || !res.ok) return null;
      const type = String(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '').split(';')[0].trim();
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > PICTURE_MAX_BYTES) return null;
      return { mimeType: /^image\/(png|jpeg|webp|gif|heic|heif)$/.test(type) ? type : 'image/jpeg', data: buf.toString('base64') };
    } catch { return null; }
  }
  async function askGemini(prompt, o, signal) {
    const key = readKey(geminiKeyOf);
    if (!key) throw new AiError('not-configured', 'the backup has no key');
    const parts = [{ text: String(prompt) }];
    for (const img of o.images || []) {
      if (img && !img.data && typeof img.url === 'string' && /^https:\/\//.test(img.url)) {
        const got = await inlinePicture(img.url, signal);
        if (got) parts.push({ inlineData: got });
        continue;
      }
      if (img && img.data) parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.data } });
    }
    let sys = String(o.system || '');
    if (o.json && !/json/i.test(sys + ' ' + prompt)) sys += (sys ? '\n' : '') + 'Reply with JSON only.';
    // A thinking model spends output tokens thinking, so it gets the same room the
    // OpenAI route gives its reasoning and then some. Neon thinks hard unless told
    // otherwise, which would run past the caller's own time limit, so the effort asked
    // for is passed on.
    const body = { contents: [{ role: 'user', parts }], generationConfig: {
      maxOutputTokens: Math.max(2048, Math.round(o.maxTokens * 2)) + GEMINI_THINK_ROOM,
      thinkingConfig: { thinkingLevel: ['high', 'xhigh', 'max'].includes(o.effort) ? 'high' : o.effort === 'medium' ? 'medium' : 'low' }
    } };
    if (sys) body.systemInstruction = { parts: [{ text: sys }] };
    if (o.json) body.generationConfig.responseMimeType = 'application/json';
    let res;
    try {
      res = await fetchImpl(GEMINI_BASE + encodeURIComponent(geminiModel) + ':generateContent', {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body)
      });
    } catch (error) {
      throw new AiError(error && error.name === 'AbortError' ? 'timeout' : 'unreachable', 'the backup could not be reached');
    }
    if (!res.ok) {
      let err = null;
      try { const j = await res.json(); err = j && j.error ? j.error : null; } catch { /* not JSON */ }
      throw new AiError(geminiFault(res.status, err), 'the backup said ' + res.status, res.status);
    }
    const data = await res.json();
    if (data && data.usageMetadata) {
      usage.inputTokens += Number(data.usageMetadata.promptTokenCount) || 0;
      usage.outputTokens += (Number(data.usageMetadata.candidatesTokenCount) || 0) + (Number(data.usageMetadata.thoughtsTokenCount) || 0);
    }
    const { text, finish } = geminiText(data);
    if (!text) throw new AiError(finish === 'MAX_TOKENS' ? 'too-long' : 'empty', 'the backup sent back no answer');
    return o.json ? parseJson(text) : text;
  }

  async function ask(prompt, { system = '', images = [], json = false, effort = 'low', maxTokens = 4000, timeoutMs = 60000, detail = 'high' } = {}) {
    const o = { system, images, json, effort, maxTokens, timeoutMs, detail };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = now();
    usage.calls++;
    const hasBackup = !!readKey(geminiKeyOf);
    try {
      let first = null;
      const resting = hasBackup && now() < openAiRestUntil;
      if (!resting) {
        try {
          const out = await askOpenAi(prompt, o, controller.signal);
          usage.openai++;
          usage.lastEngine = 'openai';
          return out;
        } catch (error) {
          first = error instanceof AiError ? error : new AiError('failed', String(error && error.message || error));
          noteFault('openai', first.code);
          if (REST_ON.includes(first.code)) { openAiRestUntil = now() + OPENAI_REST_MS; openAiRestWhy = first.code; }
          if (!hasBackup || !FALL_BACK_ON.includes(first.code) || controller.signal.aborted) throw first;
        }
      } else first = new AiError(openAiRestWhy || 'quota', 'Chung GPT is resting');
      usage.fellBack++;
      try {
        const out = await askGemini(prompt, o, controller.signal);
        usage.gemini++;
        usage.lastEngine = 'gemini';
        return out;
      } catch (error) {
        const second = error instanceof AiError ? error : new AiError('failed', String(error && error.message || error));
        noteFault('gemini', second.code);
        // Both routes failed: the code names both, the route's own fault first.
        const both = new AiError(first.code + '+gemini-' + second.code, 'Chung GPT and its backup both failed', first.status || second.status);
        both.codes = [first.code, second.code];
        throw both;
      }
    } catch (error) {
      usage.failures++;
      throw error instanceof AiError ? error : new AiError('failed', String(error && error.message || error));
    } finally {
      clearTimeout(timer);
      usage.ms += now() - started;
    }
  }
  return { ask, usage, model, geminiModel };
}

module.exports = { createChungGpt, parseJson, openAiFault, geminiFault, retryAfterMs, geminiText, AiError,
  DEFAULT_MODEL, ENDPOINT, GEMINI_DEFAULT_MODEL, GEMINI_BASE, OPENAI_REST_MS, FALL_BACK_ON, REST_ON };
