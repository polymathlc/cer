// modelTrial: times one AI request on the centre's own server keys, so a new model can be
// compared with the one an app uses now BEFORE any app is moved to it.
//
// It exists only while .github/workflows/model-trial.yml is running: that workflow deploys it,
// runs tools/model-trial/run.mjs with made-up work, and deletes it again.
//
// Nobody else can use it in the meantime. The caller must hold a token for one fixed account
// with the claim modelTrial: true, which only the deploy service account can mint. The model
// must be on the list below, the reply is capped, and nothing is stored or logged.
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const openaiKey = defineSecret('OPENAI_API_KEY');
const geminiKey = defineSecret('GEMINI_API_KEY');
initializeApp();

const TRIAL_UID = 'model-trial-runner';
const MODELS = {
  chat: ['gpt-6.1-sol', 'gpt-6.3-astra', 'gpt-6-luna'],
  responses: ['gpt-6.1-sol', 'gpt-6.3-astra', 'gpt-6-luna'],
  gemini: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash'],
};
const MAX_OUTPUT = 32000;

// What a refusal says, without anything that could name the project or the key.
const safe = (s) => String(s || '').replace(/[A-Za-z0-9_-]{24,}/g, '…').replace(/\d{6,}/g, '…').slice(0, 200);

// One server-sent event → { text, usage, finish, error } for each of the three request shapes.
function readEvent(kind, item) {
  if (kind === 'chat') {
    const c = item.choices?.[0];
    return { text: c?.delta?.content || '', finish: c?.finish_reason || '', error: item.error?.message,
      usage: item.usage && { in: item.usage.prompt_tokens, out: item.usage.completion_tokens, think: item.usage.completion_tokens_details?.reasoning_tokens || 0, cached: item.usage.prompt_tokens_details?.cached_tokens || 0 } };
  }
  if (kind === 'responses') {
    const u = item.response?.usage;
    return { text: item.type === 'response.output_text.delta' ? item.delta : '',
      finish: item.type === 'response.completed' ? 'stop' : item.type === 'response.incomplete' ? 'length' : '',
      error: item.type === 'error' || item.type === 'response.failed' ? item.message || item.response?.error?.message || 'failed' : '',
      usage: u && { in: u.input_tokens, out: u.output_tokens, think: u.output_tokens_details?.reasoning_tokens || 0 } };
  }
  const c = item.candidates?.[0], u = item.usageMetadata;
  return { text: (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(''), finish: c?.finishReason || '', error: item.error?.message,
    usage: u && { in: u.promptTokenCount || 0, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), think: u.thoughtsTokenCount || 0 } };
}

export const modelTrial = onRequest({ region: 'us-central1', secrets: [openaiKey, geminiKey], timeoutSeconds: 300, memory: '512MiB', maxInstances: 4, concurrency: 8, invoker: 'public' }, async (req, res) => {
  const bearer = /^Bearer ([^\s]+)$/.exec(req.get('authorization') || '');
  const user = bearer && await getAuth().verifyIdToken(bearer[1]).catch(() => null);
  if (req.method !== 'POST' || user?.uid !== TRIAL_UID || user.modelTrial !== true) return void res.status(403).json({ error: 'not allowed' });
  const { kind, model, request } = req.body || {};
  if (!MODELS[kind]?.includes(model) || !request || typeof request !== 'object') return void res.status(400).json({ error: 'bad request' });

  let url, headers = { 'Content-Type': 'application/json' }, body;
  if (kind === 'gemini') {
    url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':streamGenerateContent?alt=sse';
    headers['x-goog-api-key'] = geminiKey.value().trim();
    body = { ...request, generationConfig: { ...request.generationConfig, maxOutputTokens: Math.min(MAX_OUTPUT, request.generationConfig?.maxOutputTokens || 2000) } };
  } else {
    url = 'https://api.openai.com/v1/' + (kind === 'chat' ? 'chat/completions' : 'responses');
    headers.Authorization = 'Bearer ' + openaiKey.value().trim();
    const cap = kind === 'chat' ? 'max_completion_tokens' : 'max_output_tokens';
    body = { ...request, model, store: false, stream: true, [cap]: Math.min(MAX_OUTPUT, request[cap] || 2000) };
    if (kind === 'chat') body.stream_options = { include_usage: true };
  }

  const started = Date.now();
  const out = { status: 0, firstMs: 0, totalMs: 0, text: '', finish: '', usage: null, error: '' };
  try {
    const reply = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(280000) });
    out.status = reply.status;
    if (!reply.ok) {
      const e = (await reply.json().catch(() => null))?.error || {};
      out.error = safe([e.code, e.type || e.status, e.message].filter(Boolean).join(' | '));
    } else {
      const decoder = new TextDecoder();
      let pending = '';
      const read = (block) => {
        const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
        if (!data || data === '[DONE]') return;
        const e = readEvent(kind, JSON.parse(data));
        if (e.text) { out.firstMs ||= Date.now() - started; out.text += e.text; }
        if (e.finish) out.finish = e.finish;
        if (e.usage) out.usage = e.usage;
        if (e.error) out.error = safe(e.error);
      };
      for await (const chunk of reply.body) {
        pending += decoder.decode(chunk, { stream: true });
        const blocks = pending.split(/\r?\n\r?\n/); pending = blocks.pop();
        blocks.forEach(read);
      }
      if (pending.trim()) read(pending);
    }
  } catch (e) { out.error = e.name === 'TimeoutError' ? 'took over 280 seconds' : safe(e.message); }
  out.totalMs = Date.now() - started;
  res.json(out);
});
