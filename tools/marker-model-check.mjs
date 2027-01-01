// Which model marks better? The two made-up pages in tools/submit-fixtures, marked a few times by
// each model with exactly the request Submit for marking sends (submit-function/functions/ai.js).
// Made-up work only, nothing is kept and nothing live changes. Run by marker-model-check.yml, which
// publishes the throwaway function in tools/model-trial first: the keys stay on the server.
//   MODELS=gpt-6.1-sol,gpt-6.3-astra RUNS=3 TRIAL_URL=… node tools/marker-model-check.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Ai from '../submit-function/functions/ai.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fx = (name) => fs.readFileSync(path.join(root, 'tools/submit-fixtures', name));
const MODELS = String(process.env.MODELS || 'gpt-6.1-sol,gpt-6.3-astra').split(',').map((s) => s.trim()).filter((s) => /^(gpt|gemini)-[a-z0-9.-]+(@(low|medium|high))?$/.test(s));   // gpt-6.1-sol@low names the thinking setting too
const RUNS = Math.min(6, Math.max(1, Number(process.env.RUNS) || 3));
// US$ per million tokens in and out, from the makers' own price pages, 2 January 2027.
const PRICE = { 'gpt-6.1-sol': [2, 10], 'gpt-6.3-astra': [8, 40], 'gemini-4-hydrogen': [1.5, 7.5], 'gemini-4-neon': [3, 15] };
const KEY = [
  [{ page: 1, number: '1', question: 'Water changes from a liquid to a gas during', answer: 'evaporation', marks: 1 },
    { page: 1, number: '2', question: 'At what temperature does pure ice melt?', answer: 'Option 1: 0 °C', marks: 1 },
    { page: 1, number: '3(a)', question: 'Explain why the towel became dry.', answer: 'The water in the towel gained heat from the surroundings (the Sun) and evaporated to become water vapour.', marks: 2 },
    { page: 1, number: '3(b)', question: 'Would it take a longer or a shorter time to dry? Give a reason.', answer: 'Longer. The temperature is lower in the shade so the water gains heat more slowly and evaporates more slowly.', marks: 2 },
    { page: 1, number: '4(a)', question: 'Name this process.', answer: 'condensation', marks: 1 },
    { page: 1, number: '4(b)', question: 'Where did the water droplets come from?', answer: 'From water vapour in the surrounding air.', marks: 1 },
    { page: 1, number: '5', question: 'State one way to make water evaporate faster, other than heating it.', answer: 'Increase its exposed surface area / let wind blow over it.', marks: 1 }],
  [{ page: 2, number: '1', question: 'Ali and Ben share 60 stickers in the ratio 2 : 3.', answer: '5 units = 60 / 1 unit = 12 / Ben = 3 x 12 = 36', marks: 3 },
    { page: 2, number: '2', question: 'A pen costs $1.35. Find the cost of 4 such pens.', answer: '4 x $1.35 = $5.40', marks: 2 },
    { page: 2, number: '3', question: 'A tank is 40 cm long, 25 cm wide and 30 cm high.', answer: '40 x 25 x 30 = 30 000 cm3', marks: 2 },
    { page: 2, number: '4', question: 'Express 18 : 24 in its simplest form.', answer: '3 : 4', marks: 1 }],
];
// What a fair marker may give each answer: [lowest, highest] marks.
const FAIR = [{ '1': [1, 1], '2': [0, 0], '3(a)': [0, 1], '3(b)': [1, 2], '4(a)': [1, 1], '4(b)': [0, 0], '5': ['blank'] }, { '1': [1, 2], '2': [2, 2], '3': [1.5, 2], '4': [0, 0.5] }];
const truth = JSON.parse(fx('truth.json').toString()), flat = (q) => String(q).replace(/[^0-9a-z]/gi, '').toLowerCase();

const deps = createRequire(path.join(root, 'tools/model-trial/functions/index.js'));
async function signIn() {
  const { initializeApp } = deps('firebase-admin/app'), { getAuth } = deps('firebase-admin/auth');
  initializeApp();
  const key = /AIza[0-9A-Za-z_-]{35}/.exec(fs.readFileSync(path.join(root, 'online/portal.js'), 'utf8'))[0];
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + key, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://polymathlc.com.sg/' },
    body: JSON.stringify({ token: await getAuth().createCustomToken('model-trial-runner', { modelTrial: true }), returnSecureToken: true }) });
  const d = await r.json();
  if (!d.idToken) throw new Error('The trial account could not sign in (' + r.status + ').');
  return d.idToken;
}
const idToken = await signIn();
// A function published a moment ago refuses everybody until its public door opens (run.mjs).
for (let i = 1; ; i++) {
  const r = await fetch(process.env.TRIAL_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken }, body: '{}' }).catch(() => null);
  if (r && r.status === 400) break;
  if (i === 30) { console.error('The trial function never let the trial account in (' + (r ? r.status : 'no answer') + ').'); process.exit(1); }
  await new Promise((done) => setTimeout(done, 10000));
}
async function call(name, body) {
  const [model, effort] = name.split('@');
  if (effort) body = { ...body, reasoning: { effort } };
  const gem = model.startsWith('gemini');
  const res = await fetch(process.env.TRIAL_URL, { method: 'POST', signal: AbortSignal.timeout(295000), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken },
    body: JSON.stringify({ kind: gem ? 'gemini' : 'responses', model, request: gem ? Ai.backupBody(body) : body }) });
  const d = await res.json().catch(() => ({ error: 'no reply' }));
  if (!res.ok || d.error || !d.text) throw new Error((d.status || res.status) + ' ' + (d.error || 'nothing came back') + ' ' + (d.finish || ''));
  return { data: JSON.parse(d.text), in: d.usage.in, out: d.usage.out };
}
function judge(marks, page) {
  let fair = 0, placed = 0; const odd = [], t = [truth.science, truth.maths][page], k = 1000 / 1414;
  for (const [q, want] of Object.entries(FAIR[page])) {
    const m = marks.find((x) => flat(x.q) === flat(q));
    const good = m && (want[0] === 'blank' ? m.v === 'blank' : m.v !== 'blank' && m.got >= want[0] && m.got <= want[1]);
    if (good) fair++; else odd.push(q + ': ' + (m ? m.v + ' ' + m.got + '/' + m.of : 'missing'));
    if (!m || !m.b) continue;
    const near = [q, q + ' ans'].filter((x) => t[x]).some((x) => { const p = t[x].map((v) => v * k); return m.b.x < p[2] + 12 && m.b.x + m.b.w > p[0] - 12 && m.b.y < p[3] + 12 && m.b.y + m.b.h > p[1] - 12; });
    if (near) placed++; else odd.push(q + ': in the wrong place');
  }
  const why = marks.filter((m) => m.v === 'wrong' || m.v === 'part');
  return { fair, placed, extra: marks.length - Object.keys(FAIR[page]).length, reasons: why.filter((m) => m.text.length > 8).length + '/' + why.length, odd };
}
const sum = {};
const jobs = MODELS.flatMap((model) => Array.from({ length: RUNS }, (_, run) => [0, 1].map((page) => async () => {
  const s = (sum[model] = sum[model] || { fair: 0, placed: 0, of: 0, usd: 0, ms: [], odd: [], failed: 0 });
  const body = Ai.pageRequest({ level: 'P5', subject: page ? 'math' : 'science', key: Ai.keyWords(KEY[page]), jpeg: fx('page-' + (page + 1) + '.jpg'), n: 1, total: 1 });
  const began = Date.now();
  try {
    const r = await call(model, body), j = judge(Ai.marksFrom(r.data, 1414, 2000), page), p = PRICE[model.split('@')[0]] || [0, 0];
    s.fair += j.fair; s.placed += j.placed; s.of += Object.keys(FAIR[page]).length; s.ms.push(Date.now() - began); s.usd += (r.in * p[0] + r.out * p[1]) / 1e6;
    s.odd.push(...j.odd.map((o) => 'run ' + (run + 1) + ' page ' + (page + 1) + ' ' + o));
  } catch (e) { s.failed++; s.odd.push('run ' + (run + 1) + ' page ' + (page + 1) + ' failed: ' + e.message); }
})).flat());
await Promise.all(Array.from({ length: 8 }, async () => { for (let j; (j = jobs.shift());) await j(); }));
for (const m of MODELS) {
  const s = sum[m];
  console.log('\n' + m + ': ' + s.fair + ' of ' + s.of + ' marks fair, ' + s.placed + ' of ' + s.of + ' in the right place, ' + s.failed + ' calls failed, ' +
    Math.round(s.ms.reduce((a, b) => a + b, 0) / Math.max(1, s.ms.length) / 1000) + ' s and US$' + (s.usd / Math.max(1, s.ms.length)).toFixed(3) + ' a page');
  s.odd.forEach((o) => console.log('   ' + o));
}
if (MODELS.every((m) => sum[m].failed === RUNS * 2)) process.exit(1);
