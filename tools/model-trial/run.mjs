// Runs the model trial: the same made-up work through the model an app uses now and the one it
// would move to, with the apps' own prompts, and prints speed, tokens, price and marks.
//
//   TRIAL_URL=… TUTOR_DIR=<checkout of polymathlc/tutor> node tools/model-trial/run.mjs [repeats]
//
// The repository and its logs are public, so only made-up work is sent and replies are not
// printed, apart from the first words of the live tutor's hint.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { buildStartBody, buildReplyBody, parseJsonLoose } from '../../homework-function/functions/core.js';
import { buildWebappChatBody } from '../../visualise-function/functions/prompt.js';

const here = new URL('.', import.meta.url).pathname;
const need = createRequire(import.meta.url);
const deps = createRequire(join(here, 'functions/index.js'));
const { initializeApp } = deps('firebase-admin/app');
const { getAuth } = deps('firebase-admin/auth');
const studyBuddy = need('../../shop-function/functions/study-buddy-mark.js');
const pool = need('../../shop-function/functions/daily-question-pool.js');
const teach = need(resolve(process.env.TUTOR_DIR, 'functions/fast-tutor-provider.js'));

const URL_ = process.env.TRIAL_URL, repeats = Math.max(1, Math.min(5, Number(process.argv[2]) || 3));
// US$ per million tokens in and out, standard rate, 2 January 2027.
const PRICE = { 'gpt-6.1-sol': [2, 10], 'gpt-6.3-astra': [8, 40], 'gpt-6-luna': [0.1, 0.5],
  'gemini-4-neon': [3, 15], 'gemini-4-hydrogen': [1.5, 7.5], 'gemini-3.8-flash': [1.5, 7.5], 'gemini-3.7-flash': [1.5, 7.5] };

const picture = (n) => readFileSync(join(here, '../submit-fixtures/page-' + n + '.jpg')).toString('base64');
const pages = { science: picture(1), maths: picture(2) };
const dataUrl = (b64) => 'data:image/jpeg;base64,' + b64;

/* ---------- The made-up marking, and what a fair teacher would give ---------- */
const FAIR = {
  science: { 1: ['correct'], 2: ['wrong'], '3a': ['partial', 'wrong'], '3b': ['correct', 'partial'], '4a': ['correct', 'partial'], '4b': ['wrong'], 5: [''] },
  maths: { 1: ['partial'], 2: ['correct'], 3: ['partial', 'correct'], 4: ['wrong', 'partial'] },
};
function gradePage(page) {
  return (text) => {
    const got = studyBuddy.cleanMarking(parseJsonLoose(text)) || [];
    const rows = Array.isArray(got) ? got : got.questions || [];
    const by = new Map(rows.map((r) => [String(r.number).toLowerCase().replace(/[^0-9a-z]/g, ''), r.verdict]));
    const wanted = Object.entries(FAIR[page]);
    const fair = wanted.filter(([n, ok]) => by.has(n) && ok.includes(by.get(n) || ''));
    const off = wanted.filter((w) => !fair.includes(w)).map(([n]) => n + '=' + (by.has(n) ? by.get(n) || 'blank' : 'missing'));
    return fair.length + '/' + wanted.length + ' fair' + (off.length ? ' (' + off.join(', ') + ')' : '');
  };
}
const item = { level: 'P5', subject: 'science', topic: 'Water', images: [], q: 'Mei hung a wet towel in the sun. After two hours it was dry. Explain why.',
  answer: 'The water in the towel gained heat from the sun and evaporated.', accepted: [], keywords: ['gained heat', 'evaporated'],
  model: 'The water in the towel gained heat from the surroundings and evaporated into water vapour.', steps: ['Water gains heat.', 'Water evaporates into water vapour.'] };
const typed = [['The water gained heat from the sun and evaporated.', ['correct']], ['The water evaporated.', ['partial']], ['The towel drank the water.', ['wrong']]];

/* ---------- One prompt, asked of either company ---------- */
const chat = ({ system, text, image, json, effort, max }) => ({ kind: 'chat', request: {
  messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'text', text }, ...(image ? [{ type: 'image_url', image_url: { url: dataUrl(image), detail: 'high' } }] : [])] }],
  reasoning_effort: effort, max_completion_tokens: max, ...(json ? { response_format: { type: 'json_object' } } : {}) } });
const gemini = ({ system, text, image, json, effort, max }) => ({ kind: 'gemini', request: {
  systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text }, ...(image ? [{ inlineData: { mimeType: 'image/jpeg', data: image } }] : [])] }],
  generationConfig: { maxOutputTokens: max, thinkingConfig: { thinkingLevel: effort }, ...(json ? { responseMimeType: 'application/json' } : {}) } } });
const ask = (model, prompt) => ({ model, ...(model.startsWith('gemini') ? gemini : chat)(prompt) });

const context = { ceiling: 'method', authority: { level: 'P5', studentLevel: 'P5', subject: 'science', keyRows: [
  { number: '3(a)', answer: 'The water in the towel gained heat from the sun and evaporated.' }, { number: '4(b)', answer: 'Water vapour in the surrounding air.' }] } };
const live = { system: teach.teachingInstructions(context), image: pages.science, effort: 'low', max: 2200,
  text: JSON.stringify({ level: 'P5', subject: 'science', helpCeiling: 'method', serverAnswerKey: context.authority.keyRows, page: 1, studentRequest: 'I do not understand why question 3(a) is wrong. Can you help me?' }) };
const marking = (page) => ({ system: studyBuddy.markInstructions('P5'), image: pages[page], json: true, effort: 'high', max: 20000,
  text: JSON.stringify(studyBuddy.inputData({ page: 1, level: 'P5' })) });
const reading = { system: 'You turn a worksheet page into questions for a question bank. Reply with JSON only.', image: pages.maths, json: true, effort: 'medium', max: 24000,
  text: 'Read every question on this page. Return {"questions":[{"number":"","wording":"exactly as printed","marks":0,"answer":"worked out by you","working":["step"]}]}. Ignore the handwriting.' };
const rewrite = { system: 'Fix the grammar only. Keep the meaning. Return the corrected sentence and nothing else.', text: 'The water dryed up because of the sun have gave it heat.', effort: 'low', max: 4096 };
const session = { level: 'P5', subject: 'math', topic: 'Ratio', question: 'Ali and Ben share 60 stickers in the ratio 2 : 3. How many stickers does Ben get?', finalAnswer: '36 stickers',
  steps: [{ goal: 'Find the total number of units', hints: ['What does 2 : 3 tell you?', 'Add the units.'] }, { goal: 'Find one unit', hints: ['Divide the total by the units.'] }] };
const body = ({ model: _model, ...request }) => ({ kind: 'chat', request });

const isJson = (key) => (text) => { const v = parseJsonLoose(text); return v && v[key] ? 'ok' : 'NOT READABLE'; };
const readOk = (text) => { const q = parseJsonLoose(text)?.questions || []; const has = (i, s) => JSON.stringify(q[i] || '').replace(/\s/g, '').includes(s);
  return [has(0, '36'), has(1, '5.40'), has(2, '30000'), has(3, '3:4')].filter(Boolean).length + '/4 answers right'; };
const SOL = 'gpt-6.1-sol', ASTRA = 'gpt-6.3-astra', LUNA = 'gpt-6-luna';
const GEMINIS = ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash'];

const jobs = [];
const add = (job, models, make, grade, times = repeats) => { for (const model of models) for (let i = 0; i < times; i++) jobs.push({ job, model, ...make(model), grade }); };
add('live tutor hint', [SOL, ASTRA, ...GEMINIS], (m) => ask(m, live), (t) => JSON.stringify(t.replace(/\[\[.*?\]\]/g, '').trim().slice(0, 90)));
for (const page of ['science', 'maths']) add('mark a page (' + page + ')', [SOL, ASTRA, ...GEMINIS.slice(0, 3)], (m) => ask(m, marking(page)), gradePage(page), Math.min(2, repeats));
for (const [answer, ok] of typed) add('mark a typed answer', [SOL, ASTRA, ...GEMINIS.slice(0, 2)], (m) => ask(m, { system: pool.MARK_SYSTEM, text: pool.markPrompt(item, answer), json: true, effort: 'low', max: 1500 }),
  (t) => { const v = parseJsonLoose(t)?.verdict; return ok.includes(v) ? 'fair' : 'UNFAIR: ' + v; }, 1);
add('read a worksheet page', [SOL, ASTRA, ...GEMINIS.slice(0, 2)], (m) => ask(m, reading), readOk, Math.min(2, repeats));
add('homework helper, first photo', [LUNA, SOL, ASTRA], () => body(buildStartBody({ imageDataUrl: dataUrl(pages.maths), level: 'P5', note: 'Question 1 please' })), isJson('steps'), Math.min(2, repeats));
add('homework helper, a reply', [LUNA, SOL, ASTRA], () => body(buildReplyBody({ session, history: [], message: 'Is it 60 divided by 3?', hintsSeen: 1 })), isJson('message'), Math.min(2, repeats));
add('fix grammar', [LUNA, ASTRA], (m) => ask(m, rewrite), (t) => (/dried up/.test(t) ? 'ok' : 'CHECK'), Math.min(2, repeats));
add('build a visual app', [LUNA, SOL, ASTRA], () => body(buildWebappChatBody({ imageDataUrl: dataUrl(pages.maths), note: 'Question 1 only' })), (t) => (/<script/i.test(t) ? 'ok' : 'NO APP'), 1);

/* ---------- Run them ---------- */
initializeApp();
async function token() {
  const custom = await getAuth().createCustomToken('model-trial-runner', { modelTrial: true });
  const html = await (await fetch('https://polymathlc.com.sg/online/')).text();
  const key = process.env.FIREBASE_WEB_KEY || /AIza[0-9A-Za-z_-]{35}/.exec(html)?.[0] || /AIza[0-9A-Za-z_-]{35}/.exec(readFileSync(join(here, '../../app.js'), 'utf8'))?.[0];
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + key, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://polymathlc.com.sg/' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
  const data = await r.json();
  if (!data.idToken) throw new Error('The trial account could not sign in (' + r.status + ').');
  return data.idToken;
}
const idToken = process.env.TRIAL_TOKEN || await token();   // TRIAL_TOKEN: a stand-in server on this machine
// A function published a moment ago refuses everybody until its public door opens.
for (let i = 1; ; i++) {
  const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken }, body: '{}' }).catch(() => null);
  if (r && r.status === 400) { console.log('The trial function is ready.'); break; }
  if (i === 30) { console.error('The trial function never let the trial account in (' + (r ? r.status : 'no answer') + ').'); process.exit(1); }
  await new Promise((done) => setTimeout(done, 10000));
}
const queue = jobs.slice(), done = [];
async function worker() {
  for (let j; (j = queue.shift());) {
    let r;
    try {
      const reply = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken }, body: JSON.stringify({ kind: j.kind, model: j.model, request: j.request }), signal: AbortSignal.timeout(295000) });
      r = reply.ok ? await reply.json() : { status: reply.status, error: 'the trial function answered ' + reply.status };
    } catch (e) { r = { status: 0, error: e.name }; }
    let verdict = '';
    if (r.text) { try { verdict = j.grade(r.text); } catch (e) { verdict = 'NOT READABLE'; } }
    const [pi, po] = PRICE[j.model], u = r.usage || {};
    const cost = ((u.in || 0) * pi + (u.out || 0) * po) / 1e6;
    done.push({ ...j, ...r, verdict, cost });
    console.log([j.job, j.model, 'HTTP ' + r.status, 'first ' + ((r.firstMs || 0) / 1000).toFixed(1) + 's', 'all ' + ((r.totalMs || 0) / 1000).toFixed(1) + 's', (u.in || 0) + ' in', (u.out || 0) + ' out (' + (u.think || 0) + ' thinking)', 'US$' + cost.toFixed(4), r.finish || '', verdict, r.error || ''].join(' | '));
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

console.log('\n===== Summary (middle value of each) =====');
const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)] || 0;
const groups = new Map();
for (const d of done) { const k = d.job + ' | ' + d.model; groups.set(k, (groups.get(k) || []).concat(d)); }
for (const [k, list] of [...groups].sort()) {
  const ok = list.filter((d) => d.status === 200 && d.text && !d.error);
  console.log([k, ok.length + '/' + list.length + ' answered', 'first ' + (middle(ok.map((d) => d.firstMs)) / 1000).toFixed(1) + 's', 'all ' + (middle(ok.map((d) => d.totalMs)) / 1000).toFixed(1) + 's', 'slowest ' + (Math.max(0, ...ok.map((d) => d.totalMs)) / 1000).toFixed(1) + 's', 'US$' + middle(ok.map((d) => d.cost)).toFixed(4)].join(' | '));
}
console.log('Whole trial: US$' + done.reduce((s, d) => s + d.cost, 0).toFixed(2));
if (!done.some((d) => d.status === 200)) process.exit(1);
