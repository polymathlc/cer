// Is the dearer model worth it? The same made-up tasks, with known right answers, on the model
// an app used before, on GPT-6.3 Astra at three thinking settings, and on Gemini 4 Neon. For each it counts the
// tokens in, out and spent thinking, the price, the time and how many answers were right.
//
//   TRIAL_URL=… TUTOR_DIR=<checkout of polymathlc/tutor> node tools/model-trial/value.mjs [US$ limit]
//
// It starts no question that could take the whole test past the limit (US$4.95 unless told otherwise).
// Made-up work only; the repository and its logs are public. Replies are not printed.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseJsonLoose } from '../../homework-function/functions/core.js';
import { open, send } from './client.mjs';

const here = new URL('.', import.meta.url).pathname;
const need = createRequire(import.meta.url);
const studyBuddy = need('../../shop-function/functions/study-buddy-mark.js');
const pool = need('../../shop-function/functions/daily-question-pool.js');
const teach = need(resolve(process.env.TUTOR_DIR, 'functions/fast-tutor-provider.js'));
const LIMIT = Math.min(5, Number(process.argv[2]) || 4.95);

// US$ per million tokens: in, out, in again from the maker's own memory. 2 January 2027.
const PRICE = { 'gpt-6.1-sol': [2, 10, 0.1], 'gpt-6.3-astra': [8, 40, 0.4], 'gemini-4-neon': [3, 15, 3], 'gemini-3.8-flash': [1.5, 7.5, 1.5] };
const SOL = 'gpt-6.1-sol', ASTRA = 'gpt-6.3-astra', NEON = 'gemini-4-neon', FLASH = 'gemini-3.8-flash';

/* ---------- One prompt, asked of either company ---------- */
function ask(model, effort, { system, text, image, json, max }) {
  if (model.startsWith('gemini')) return { kind: 'gemini', model, request: { systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text }, ...(image ? [{ inlineData: { mimeType: 'image/jpeg', data: image } }] : [])] }],
    generationConfig: { maxOutputTokens: max + 4096, thinkingConfig: { thinkingLevel: effort }, ...(json ? { responseMimeType: 'application/json' } : {}) } } };
  return { kind: 'chat', model, request: { messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'text', text },
    ...(image ? [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + image, detail: 'high' } }] : [])] }],
    reasoning_effort: effort, max_completion_tokens: max, ...(json ? { response_format: { type: 'json_object' } } : {}) } };
}

/* ---------- 1. Mark a page: six pages, 43 answers ---------- */
const jpg = (path) => readFileSync(join(here, path)).toString('base64');
const answers = JSON.parse(readFileSync(join(here, 'pages/answers.json'), 'utf8'));
const pages = { ...Object.fromEntries(Object.entries(answers).map(([name, fair]) => [name, { image: jpg('pages/' + name + '.jpg'), fair }])),
  water: { image: jpg('../submit-fixtures/page-1.jpg'), fair: { 1: ['correct'], 2: ['wrong'], '3(a)': ['partial', 'wrong'], '3(b)': ['correct', 'partial'], '4(a)': ['correct', 'partial'], '4(b)': ['wrong'], 5: [''] } },
  ratio: { image: jpg('../submit-fixtures/page-2.jpg'), fair: { 1: ['partial', 'wrong'], 2: ['correct'], 3: ['partial', 'correct'], 4: ['wrong', 'partial'] } } };
const flat = (n) => String(n).toLowerCase().replace(/[^0-9a-z]/g, '');
const markPage = (name) => ({ of: Object.keys(pages[name].fair).length, prompt: { system: studyBuddy.markInstructions('P5'), image: pages[name].image, json: true, max: 20000, text: JSON.stringify(studyBuddy.inputData({ page: 1, level: 'P5' })) },
  grade(text) {
    const got = studyBuddy.cleanMarking(parseJsonLoose(text)) || [], rows = Array.isArray(got) ? got : got.questions || [];
    const by = new Map(rows.map((r) => [flat(r.number), r.verdict || '']));
    const off = Object.entries(pages[name].fair).filter(([n, ok]) => !by.has(flat(n)) || !ok.includes(by.get(flat(n))));
    return { right: this.of - off.length, note: off.map(([n]) => name + ' ' + n + '=' + (by.has(flat(n)) ? by.get(flat(n)) || 'blank' : 'missing')).join(', ') };
  } });

/* ---------- 2. Mark one typed answer (the daily question) ---------- */
const Q = (subject, topic, q, answer, keywords, tries) => tries.map(([said, fair]) => ({ of: 1, prompt: { system: pool.MARK_SYSTEM, json: true, max: 1500,
  text: pool.markPrompt({ level: 'P5', subject, topic, images: [], q, answer, accepted: [], keywords, model: answer, steps: [answer] }, said) },
  grade(text) { const v = parseJsonLoose(text)?.verdict; return { right: fair.includes(v) ? 1 : 0, note: fair.includes(v) ? '' : JSON.stringify(said.slice(0, 40)) + '=' + v }; } }));
const typed = [
  ...Q('science', 'Water', 'Mei hung a wet towel in the sun. After two hours it was dry. Explain why.', 'The water in the towel gained heat from the sun and evaporated into water vapour.', ['gained heat', 'evaporated'],
    [['The water gained heat from the sun and evaporated.', ['correct']], ['The water evaporated.', ['partial']], ['The towel drank the water.', ['wrong']]]),
  ...Q('science', 'Electricity', 'A bulb does not light up when the switch is open. Explain why.', 'There is a gap in the circuit, so electric current cannot flow through the bulb.', ['gap / open circuit', 'current cannot flow'],
    [['The circuit is not closed so no current can flow through the bulb.', ['correct']], ['There is a gap.', ['partial']], ['The battery is flat.', ['wrong']]]),
  ...Q('math', 'Ratio', 'Ali and Ben share 60 stickers in the ratio 2 : 3. How many stickers does Ben get?', '36 stickers', [], [['5 units is 60, 1 unit is 12, Ben has 36', ['correct']], ['24', ['wrong']], ['60 / 5 = 12 so Ben gets 12', ['partial', 'wrong']]]),
  ...Q('math', 'Percentage', 'A bag costs $80. It is sold at a discount of 15%. What is the selling price?', '$68', [], [['$68.00', ['correct']], ['$12', ['partial', 'wrong']], ['$65', ['wrong']]]),
];

/* ---------- 3. Harder problems with one right answer ---------- */
const HARD = [
  ['Ali had 3/5 as many stamps as Ben. Ben gave 1/4 of his stamps to Ali. Ali then gave away 42 stamps and had 2/3 as many stamps as Ben had left. How many stamps did Ben have at first?', 120],
  ['A tank 50 cm long, 40 cm wide and 36 cm high is 1/3 filled with water. Tap A fills it at 4 litres a minute while water leaks out at 1.6 litres a minute. After 5 minutes Tap B, which fills at 3.6 litres a minute, is also turned on. How many minutes after Tap A was turned on is the tank full?', 11],
  ['At 9 a.m. a van left Town A for Town B at 60 km/h. 40 minutes later a car left Town A for Town B on the same road at 80 km/h. The car reached Town B 25 minutes before the van. How many kilometres is it from Town A to Town B?', 260],
  ['Mrs Lim has more than 430 but fewer than 500 cookies. If she packs them in boxes of 12 she has 7 left over. If she packs them in boxes of 15 she is 8 short of filling the last box. How many cookies does she have?', 487],
  ['A shop marked a bag at 40% above its cost price. In a sale it gave a 15% discount on the marked price and still made a profit of $28.50. What was the cost price of the bag in dollars?', 150],
  ['60 people went to a show. An adult ticket cost $18 and a child ticket cost $11. The tickets cost $814 altogether. How many more children than adults were there?', 16],
];
const hard = HARD.map(([q, want]) => ({ of: 1, prompt: { system: 'You write worked answers for a Singapore Primary 6 maths worksheet, without algebra. Reply with JSON only.', json: true, max: 6000,
  text: 'Solve this problem. Return {"working":["one short step"],"answer":<the final number alone>}.\n' + q },
  grade(text) { const a = Number(String(parseJsonLoose(text)?.answer).replace(/[^0-9.]/g, '')); return { right: a === want ? 1 : 0, note: a === want ? '' : 'wanted ' + want + ', got ' + a }; } }));

/* ---------- 4. Write a question and its answer, checked by arithmetic ---------- */
const write = [{ of: 1, prompt: { system: 'You write Primary 5 maths questions for Polymath Learning Centre in Singapore. Reply with JSON only.', json: true, max: 8000,
  text: 'Write one new problem sum about a rectangular tank that already holds some water and is then filled by a tap. Ask how many minutes the tap takes to fill it. Every number must be sensible and the answer a whole number of minutes. '
    + 'Return {"question":"","length":0,"breadth":0,"height":0,"waterHeight":0,"litresPerMinute":0,"working":["step"],"answer":0}, lengths in cm.' },
  grade(text) { const v = parseJsonLoose(text) || {}, want = v.length * v.breadth * (v.height - v.waterHeight) / 1000 / v.litresPerMinute, said = String(v.question).replace(/\s/g, '');
    const good = Number(v.answer) === want && Number.isInteger(want) && want > 0 && [v.length, v.breadth, v.height].every((n) => said.includes(String(n))) && v.working?.length > 1;
    return { right: good ? 1 : 0, note: good ? '' : 'answer ' + v.answer + ', arithmetic says ' + want }; } },
{ of: 1, prompt: { system: 'You write Primary 5 science questions for Polymath Learning Centre in Singapore, MOE syllabus. Reply with JSON only.', json: true, max: 8000,
  text: 'Write one new open-ended question, 2 marks, about water droplets forming on a cold surface, in an everyday setting, with the full model answer a teacher would give. Return {"question":"","answer":"","keywords":[""]}.' },
  grade(text) { const a = String(parseJsonLoose(text)?.answer).toLowerCase(), miss = [[/water vapour/, 'water vapour'], [/los[te]|loses/, 'lost heat'], [/condens/, 'condensed']].filter(([re]) => !re.test(a)).map(([, w]) => w);
    return { right: miss.length ? 0 : 1, note: miss.length ? 'model answer leaves out ' + miss.join(', ') : '' }; } }];

/* ---------- 5. The live tutor's hint ---------- */
const keyRows = [{ number: '3(a)', answer: 'The water in the towel gained heat from the sun and evaporated.' }, { number: '4(b)', answer: 'Water vapour in the surrounding air.' }];
const hint = (said) => ({ of: 1, prompt: { system: teach.teachingInstructions({ ceiling: 'method', authority: { level: 'P5', studentLevel: 'P5', subject: 'science', keyRows } }), image: pages.water.image, max: 2200,
  text: JSON.stringify({ level: 'P5', subject: 'science', helpCeiling: 'method', serverAnswerKey: keyRows, page: 1, studentRequest: said }) },
  grade(text) { const ok = text.replace(/\[\[.*?\]\]/g, '').trim().length > 40; return { right: ok ? 1 : 0, note: ok ? '' : 'too short' }; } });
const hints = [hint('I do not understand why question 3(a) is wrong. Can you help me?'), hint('Why is my answer to 4(b) not right?')];

/* ---------- Who does what. The first round runs in full before the second starts. ---------- */
const TASKS = { 'mark a page': Object.keys(pages).map(markPage), 'mark a typed answer': typed, 'harder problem': hard, 'write a question': write, 'live hint': hints };
const PLAN = [
  ['mark a page', [[SOL, 'high', 2], [SOL, 'low', 1], [ASTRA, 'low', 2], [ASTRA, 'medium', 1], [ASTRA, 'high', 2], [NEON, 'low', 1], [FLASH, 'high', 1]]],
  ['mark a typed answer', [[SOL, 'low', 2], [ASTRA, 'low', 2], [ASTRA, 'medium', 1], [NEON, 'low', 1], [FLASH, 'low', 1]]],
  ['harder problem', [[SOL, 'low', 2], [SOL, 'high', 2], [ASTRA, 'low', 2], [ASTRA, 'medium', 2], [ASTRA, 'high', 2], [NEON, 'high', 1]]],
  ['write a question', [[SOL, 'medium', 2], [ASTRA, 'low', 2], [ASTRA, 'medium', 2], [NEON, 'medium', 1]]],
  ['live hint', [[SOL, 'low', 2], [ASTRA, 'low', 2], [ASTRA, 'medium', 1], [NEON, 'low', 1], [FLASH, 'low', 1]]],
];
const queue = [];
for (const round of [1, 2]) for (const [task, who] of PLAN) for (const [model, effort, times] of who) if (times >= round)
  for (const t of TASKS[task]) queue.push({ task, effort, round, of: t.of, grade: (x) => t.grade(x), ...ask(model, effort, t.prompt) });

await open();
const done = []; let spent = 0, skipped = 0, waiting = 0;
async function worker() {
  for (let j; (j = queue.shift());) {
    if (spent + (waiting + 1) * 0.12 > LIMIT) { skipped++; continue; }   // 12 cents: more than any answer here should cost
    waiting++; const r = await send(j); waiting--;
    const u = r.usage || {}, [pin, pout, pagain] = PRICE[j.model];
    const again = Math.min(u.cached || 0, u.in || 0), full = ((u.in || 0) * pin + (u.out || 0) * pout) / 1e6, cost = full - again * (pin - pagain) / 1e6;
    spent += cost;
    let g = { right: 0, note: r.error || 'no reply' };
    if (r.text) { try { g = j.grade(r.text); } catch { g = { right: 0, note: 'not readable' }; } }
    done.push({ ...j, r, u, again, full, cost, ...g });
    console.log([j.task, j.model, j.effort, 'round ' + j.round, 'HTTP ' + r.status, ((r.firstMs || 0) / 1000).toFixed(1) + 's first', ((r.totalMs || 0) / 1000).toFixed(1) + 's all', (u.in || 0) + ' in (' + again + ' remembered)', (u.out || 0) + ' out (' + (u.think || 0) + ' thinking)', 'US$' + full.toFixed(4), g.right + '/' + j.of, r.finish || '', g.note].join(' | '));
  }
}
await Promise.all(Array.from({ length: 8 }, worker));

console.log('\n===== Each task, each model and setting: averages for one question (first price: nothing remembered) =====');
const groups = new Map();
for (const d of done) { const k = d.task + ' | ' + d.model + ' | ' + d.effort; groups.set(k, (groups.get(k) || []).concat(d)); }
const mean = (list, f) => list.reduce((s, d) => s + f(d), 0) / list.length;
for (const [k, list] of groups) console.log([k, list.length + ' asked', 'right ' + list.reduce((s, d) => s + d.right, 0) + '/' + list.reduce((s, d) => s + d.of, 0),
  Math.round(mean(list, (d) => d.u.in || 0)) + ' in', Math.round(mean(list, (d) => (d.u.out || 0) - (d.u.think || 0))) + ' written', Math.round(mean(list, (d) => d.u.think || 0)) + ' thinking',
  mean(list, (d) => (d.r.firstMs || 0) / 1000).toFixed(1) + 's first', mean(list, (d) => (d.r.totalMs || 0) / 1000).toFixed(1) + 's all', 'US$' + mean(list, (d) => d.full).toFixed(4), 'US$' + mean(list, (d) => d.cost).toFixed(4) + ' as billed'].join(' | '));
console.log('Whole test: US$' + spent.toFixed(2) + (skipped ? ', stopped at the limit with ' + skipped + ' questions not asked' : ''));
if (!done.some((d) => d.r.status === 200)) process.exit(1);
