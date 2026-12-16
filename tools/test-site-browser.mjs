// 🩺 The /test diagnostic test site, end to end in a real browser, with the real
// diagnosticTest / diagnosticTestAdmin service behind it (an in-memory store, a
// stand-in Chung GPT and a stand-in Google sign-in):
//   node tools/test-site-browser.mjs        (TEST_SITE_SHOTS=dir keeps screenshots)
//
// 1. The teacher signs in at /test/#admin, sees what the bank has, sets up a P5
//    Maths test for a /diagnostic booking and gets a code.
// 2. The student types the code at /test, starts, taps options, types answers,
//    writes working with the pen (Study Buddy's ink), hands in, and sees the report
//    (summary table of marks by topic, learning objectives, every question).
// 3. The teacher opens the marked test: changes a mark, sees the handwriting,
//    emails the parent and fills the /diagnostic booking.
// 4. The parent's link /test/?r=CODE.KEY shows the same report on a phone.
// 5. A science test on a phone, with a time limit.
// 6. v1.1.0: the teacher chooses questions from the bank (replace, add, move), prints
//    the test as an A4 worksheet with the cover, and marks the printed worksheet from
//    a scan (the printed pages themselves, photographed) into the same report.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const D = require('../shop-function/functions/diagnostic-test.js');
const { createHttp, hash, ShopError } = require('../shop-function/functions/service.js');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = process.env.TEST_SITE_SHOTS || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const FUNCTIONS = 'https://us-central1-mathgen--app.cloudfunctions.net/';
const PICS = 'https://pics.polymath.test/';
const ADMIN_TOKEN = 'admin-token-'.padEnd(40, 'x');

// ── The banks ──
const pic = (name, svg) => ({ name, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="260" viewBox="0 0 520 260"><rect width="520" height="260" fill="#fff"/>' + svg + '</svg>' });
const PICTURES = [
  pic('bar.png', '<rect x="40" y="60" width="300" height="50" fill="#c8e6c9" stroke="#333"/><rect x="40" y="140" width="180" height="50" fill="#bbdefb" stroke="#333"/><text x="350" y="92" font-size="20">Ali</text><text x="230" y="172" font-size="20">Ben</text><text x="40" y="40" font-size="18">$240 altogether</text>'),
  pic('spoon.png', '<rect x="150" y="90" width="220" height="140" rx="10" fill="#e3f2fd" stroke="#333"/><line x1="200" y1="40" x2="300" y2="200" stroke="#777" stroke-width="10"/><text x="170" y="250" font-size="18">hot water</text>'),
  pic('shadow.png', '<circle cx="80" cy="70" r="30" fill="#ffe082"/><rect x="230" y="100" width="40" height="100" fill="#8d6e63"/><polygon points="270,200 470,200 270,120" fill="#bbb"/><text x="60" y="130" font-size="16">torch</text>')
];
const mathQ = (id, los, text, extra) => Object.assign({ id, level: 'P5', los, title: text.slice(0, 40), blocks: [{ id: id + 'b', type: 'text', content: text }] }, extra);
const MATH = [
  mathQ('m1', ['P5.FR.2.6'], 'Mrs Lee had 3/4 kg of flour. She used 1/3 of it to bake a cake. How much flour did she use?', { options: ['1/4 kg', '1/3 kg', '5/12 kg', '1/2 kg'] }),
  mathQ('m2', ['P5.FR.2.1'], 'Find the value of 2/3 + 5/6. Give your answer as a mixed number.', { marks: 2 }),
  mathQ('m3', ['P5.DEC.1.1'], 'What is 4.07 × 1000?', { options: ['40.7', '407', '4070', '40 700'] }),
  mathQ('m4', ['P5.DEC.1.3'], 'A pen costs $1.35. Sam buys 6 pens. How much does he pay?', { marks: 2 }),
  mathQ('m5', ['P5.PCT.1.2'], 'What is 15% of 80?', { options: ['8', '12', '15', '20'] }),
  mathQ('m6', ['P5.PCT.1.3'], 'A shirt costs $40. It is sold at a 25% discount. What is the selling price?', { marks: 2 }),
  mathQ('m7', ['P5.RAT.1.4'], 'Ali and Ben share $240 in the ratio 5 : 3. How much more money does Ali get than Ben?', { marks: 3,
    blocks: [{ type: 'text', content: 'Ali and Ben share $240 in the ratio 5 : 3, as shown in the model below.' }, { type: 'image', url: PICS + 'bar.png' }, { type: 'text', content: 'How much more money does Ali get than Ben?' }] }),
  mathQ('m8', ['P5.RAT.1.1'], 'Which ratio is in its simplest form?', { options: ['4 : 6', '6 : 9', '2 : 3', '10 : 15'] }),
  mathQ('m9', ['P5.AV.1.1'], 'Find the area of a triangle with base 12 cm and height 7 cm.', { marks: 2 }),
  mathQ('m10', ['P5.AV.2.2'], 'A cuboid is 5 cm by 4 cm by 3 cm. What is its volume?', { options: ['12 cm³', '47 cm³', '60 cm³', '94 cm³'] })
];
const MATH_KEYS = { m1: { correctOption: 0 }, m2: { expected: '1 1/2', markingGuide: 'M1 common denominator 4/6 + 5/6 = 9/6' }, m3: { correctOption: 2 },
  m4: { expected: '$8.10' }, m5: { correctOption: 1 }, m6: { expected: '$30', markingGuide: 'M1 25% of 40 = 10' }, m7: { expected: '$60', markingGuide: '8 units = 240, 1 unit = 30, 2 units = 60' },
  m8: { correctOption: 2 }, m9: { expected: '42 cm²', markingGuide: '1/2 x 12 x 7' }, m10: { correctOption: 2 } };
const CER = [
  { id: 'c1', topic: 'Heat', los: ['heat-conductor'], blocks: [{ type: 'text', content: 'Which material is the best conductor of heat?' },
    { type: 'mcq', options: [{ id: 'a', text: 'Wood' }, { id: 'b', text: 'Steel' }, { id: 'c', text: 'Plastic' }, { id: 'd', text: 'Rubber' }], correctId: 'b' }] },
  { id: 'c2', topic: 'Heat', blocks: [{ type: 'text', content: 'Ali put a metal spoon into a cup of hot water, as shown.' }, { type: 'image', url: PICS + 'spoon.png' },
    { type: 'text', part: 'a', content: 'After a while, the handle of the spoon became hot. Explain why.' },
    { type: 'answer', part: 'a', marks: 2, claim: 'The spoon gained heat from the hot water.', evidence: 'The spoon was placed in hot water.', reasoning: 'Metal is a good conductor of heat, so heat travelled quickly to the handle.' },
    { type: 'text', part: 'b', content: 'Suggest a material for the handle so that it does not become hot.' },
    { type: 'answer', part: 'b', marks: 1, claim: 'Plastic or wood, because it is a poor conductor of heat.' }] },
  { id: 'c3', topic: 'Light', blocks: [{ type: 'text', content: 'Which object allows most light to pass through it?' },
    { type: 'mcq', options: [{ id: 'a', text: 'Clear glass' }, { id: 'b', text: 'Tracing paper' }, { id: 'c', text: 'Wooden board' }, { id: 'd', text: 'Metal tray' }], correctId: 'a' }] },
  { id: 'c4', topic: 'Light', blocks: [{ type: 'text', content: 'Siti shone a torch at a block of wood. A shadow formed on the screen.' }, { type: 'image', url: PICS + 'shadow.png' },
    { type: 'text', content: 'Explain how the shadow was formed.' }, { type: 'plainanswer', marks: 2, content: 'The wood is opaque and blocks the light from the torch, so an area behind it does not receive light.' }] },
  { id: 'c5', topic: 'Heat', blocks: [{ type: 'text', content: 'What is the temperature of boiling water at sea level?' },
    { type: 'mcq', options: [{ id: 'a', text: '0°C' }, { id: 'b', text: '37°C' }, { id: 'c', text: '100°C' }, { id: 'd', text: '120°C' }], correctId: 'c' }] },
  { id: 'c6', topic: 'Light', blocks: [{ type: 'text', content: 'Name one source of light.' }, { type: 'plainanswer', marks: 1, content: 'The Sun (or a lit torch, a candle flame).' }] }
];
const BOOKINGS = { DGX7Q2: { kind: 'diagnostic', childName: 'Ava Tan', parentName: 'Mdm Lim', email: 'parent@example.test', subject: 'Math', level: 'Primary 6', diagnosticDate: '2026-12-12', sessionLabel: 'Sat 12 Dec', status: 'confirmed' } };

function memoryStore() {
  const tests = new Map(), answers = new Map(), limits = new Map(), mail = new Map(), scans = new Map(), students = new Map(), bookings = JSON.parse(JSON.stringify(BOOKINGS));
  const clone = v => JSON.parse(JSON.stringify(v));
  return {
    tests, answers, mail, scans, students, bookings,
    async loadMathBank() { return { questions: clone(MATH), keys: clone(MATH_KEYS) }; },
    async loadCerBank() { return { questions: clone(CER), topicLevels: {}, objectives: null }; },
    async getTest(code) { const t = tests.get(code); return t ? clone(t) : null; },
    async updateTest(code, data) { Object.assign(tests.get(code), clone(data)); },
    async listTests() { return [...tests.values()].map(clone); },
    async createTest(generate, build) { for (let i = 0; i < 8; i++) { const c = generate(); if (tests.has(c)) continue; const r = build(c); tests.set(c, clone(r)); return r; } throw new ShopError(503, 'code-clash'); },
    async deleteTest(code) { tests.delete(code); answers.delete(code); scans.delete(code); },
    async claimMarking(code, at, staleMs) {
      const t = tests.get(code);
      if (!t || (t.status === 'marking' && at - (t.markingAt || 0) < staleMs) || (t.status !== 'started' && t.status !== 'marking')) return false;
      Object.assign(t, { status: 'marking', markingAt: at, submittedAt: at }); return true;
    },
    async getAnswers(code) { return clone(answers.get(code) || {}); },
    async saveAnswer(code, n, data) { const a = answers.get(code) || {}; a[String(n)] = clone(data); answers.set(code, a); },
    async sendMail(id, message, code, fields) { mail.set(id, message); Object.assign(tests.get(code), fields); },
    async saveScan(code, page, data) { const m = scans.get(code) || {}; m[String(page)] = { page, image: data.image, at: data.at }; scans.set(code, m); },
    async getScans(code, only = null) { const m = clone(scans.get(code) || {}); if (!only) return m; const o = {}; for (const p of only) if (m[p]) o[p] = m[p]; return o; },
    images: new Map(),
    async saveImage(path, bytes) { this.images.set(path, bytes); return 'data:image/jpeg;base64,' + bytes.toString('base64'); },
    async scanPages(code) { return Object.keys(scans.get(code) || {}).map(Number); },
    async clearScans(code) { scans.delete(code); },
    // ☁️ The cloud run, with the Firestore trigger played by onJob (index.js diagnosticScanStep).
    jobs: new Map(), onJob: null,
    async getScanJob(code) { const j = this.jobs.get(code); return j ? JSON.parse(JSON.stringify(j)) : null; },
    async saveScanJob(code, job) { this.jobs.set(code, JSON.parse(JSON.stringify(job))); if (this.onJob && job.state === 'queued') this.onJob(code, job.seq); },
    async claimScanJob(code, seq, at, staleMs) {
      const d = this.jobs.get(code);
      if (!d || d.seq !== seq) return null;
      if (d.state === 'running' && at - (Number(d.atMs) || 0) <= staleMs) return { busy: true };
      if (d.state !== 'queued' && d.state !== 'running') return null;
      Object.assign(d, { state: 'running', atMs: at, tries: d.state === 'running' ? (Number(d.tries) || 0) + 1 : Number(d.tries) || 0 });
      return JSON.parse(JSON.stringify(d));
    },
    async advanceScanJob(code, seq, next) {
      const d = this.jobs.get(code);
      if (!d || d.seq !== seq) return false;
      this.jobs.set(code, JSON.parse(JSON.stringify(next)));
      if (this.onJob && next.state === 'queued') this.onJob(code, next.seq);
      return true;
    },
    async getStudent(id) { const x = students.get(id); return x ? clone(Object.assign({ id }, x)) : null; },
    async updateStudent(id, data) {
      const x = students.get(id);
      if (!x) throw new Error('missing');
      for (const [k, v] of Object.entries(clone(data))) { if (k.includes('.')) { const [a, b] = k.split('.'); x[a] = Object.assign({}, x[a], { [b]: v }); } else x[k] = v; }
    },
    async listStudents() { return [...students.entries()].map(([id, x]) => clone(Object.assign({ id }, x))); },
    async deleteStudent(id) { students.delete(id); },
    async createStudent(generate, build) { for (let i = 0; i < 24; i++) { const id = generate(); if (students.has(id)) continue; const r = build(id); students.set(id, clone(r)); return Object.assign({ id }, r); } throw new ShopError(503, 'code-clash'); },
    async listTestsByStudent(id) { return [...tests.values()].filter(t => t.studentId === id).map(clone); },
    rapid: [],
    async findFromTest(code) { return clone(this.rapid.filter(f => f.data.fromTest && f.data.fromTest.code === code)); },
    async listDiagnosticBookings() { return Object.entries(bookings).map(([code, b]) => Object.assign({ code }, b)); },
    async getBooking(code) { return bookings[code] ? clone(bookings[code]) : null; },
    async saveBookingDraft(code, draft, link) { Object.assign(bookings[code], { diagnosticReport: clone(draft), diagnosticTest: link }); },
    async countAttempts(quotas, errorCode) {
      const counts = quotas.map(q => limits.get(q.id) || 0);
      if (counts.some((c, i) => c >= quotas[i].maximum)) throw new ShopError(429, errorCode);
      quotas.forEach((q, i) => limits.set(q.id, counts[i] + 1));
    }
  };
}
// A stand-in Chung GPT: full marks when the typed answer holds the key's number or
// words, one mark short otherwise; handwriting counts as an attempt.
const aiCalls = [];
const ai = {
  async ask(prompt, options) {
    aiCalls.push({ prompt, images: (options.images || []).length });
    if (options.system === D.PAGE_SYSTEM) {
      const page = Number(/Scanned page (\d+)/.exec(prompt)[1]);
      if (page === 1) return { kind: 'cover', subject: 'math', student: { name: 'Name: Ethan Koh', school: 'Nanyang Primary School', className: '5 Kindness', title: 'Term 4 Weighted Assessment' }, questions: [] };
      if (page === 2) return { kind: 'questions', subject: 'math', questions: [
        { label: 'Q1', text: 'Which of the following is equal to 0.35?', options: ['35/10', '7/20', '3/5', '35/1000'], marks: 1, choice: 2, topic: 'Decimals' },
        { label: 'Q2', text: 'Express 3/8 as a percentage.', marks: 2, answer: '37.5%', working: '3 ÷ 8 = 0.375', topic: 'Percentage' },
        { label: 'Q3', text: 'A car travels 180 km in 2 h 30 min. Find its average speed in km/h.', marks: 2, answer: '90 km/h', working: '180 ÷ 2 = 90', topic: 'Rate and Speed' }] };
      return { kind: 'questions', subject: 'math', questions: [
        { label: 'Q4(a)', text: 'The ratio of boys to girls is 4 : 5. There are 36 girls. How many boys are there?', marks: 2, answer: '28', working: '36 ÷ 5 … 7 × 4 = 28', topic: 'Ratio' },
        { label: 'Q4(b)', text: 'What fraction of the pupils are boys?', marks: 1, answer: '4/9', topic: 'Ratio' },
        { label: 'Q5', text: 'Find the area of the shaded triangle. [Triangle with base 10 cm and height 6 cm in a rectangle]', marks: 2, answer: '', topic: 'Area and Volume', hasFigure: true, box: [430, 60, 900, 960], figure: [520, 200, 860, 800] }] };
    }
    // ✂️ The second, close look at a cut picture: the drawing sits in its middle.
    if (options.system === D.FIGURE_SYSTEM) return { found: true, box: [120, 80, 900, 920] };
    if (options.system === D.SCAN_ANY_SYSTEM) {
      const marks = Number(/Marks available: (\d+)/.exec(prompt)[1]);
      const list = (prompt.split('SYLLABUS LIST (id — objective):\n')[1] || '').split('\n')[0].split(' — ')[0];
      const label = /question (\S+) on scanned/.exec(prompt)[1];
      const table = { Q1: ['Option 2: 7/20', 2, marks, 'correct', 'none', 'Option 2'], Q2: ['37.5%', 0, marks, 'correct', 'none', '37.5%'],
        Q3: ['72 km/h (2 h 30 min = 2.5 h, 180 ÷ 2.5 = 72)', 0, 0, 'wrong', 'concept', '90 km/h'], 'Q4(a)': ['32', 0, 1, 'partial', 'careless', '28'],
        'Q4(b)': ['4/9', 0, marks, 'correct', 'none', '4/9'], Q5: ['30 cm²', 0, 0, 'blank', 'blank', ''] }[label];
      return { found: true, answer: table[0], solution: table[0], choice: table[1], score: table[2], outOf: marks, verdict: table[3], error: table[4], read: table[5], lo: list,
        feedback: table[3] === 'correct' ? 'Well done, clear working.' : 'Have another look at this one with your teacher.',
        mistake: { concept: 'Treated 2 h 30 min as 2 h', careless: 'Divided 36 by 5 instead of 4 units per 9', blank: 'Not attempted' }[table[4]] || '' };
    }
    if (options.system === D.ANALYSIS_SYSTEM) {
      const topics = [...(/By topic: ([^\n]+)/.exec(prompt) || ['', ''])[1].matchAll(/([A-Za-z][A-Za-z ]+?) \d/g)].map(m => m[1].trim());
      const objectives = [...prompt.matchAll(/(P\d\.[A-Z]+\.\d+\.\d+) — [^:]+: (\d+(?:\.\d+)?)\/(\d+)/g)].filter(m => Number(m[2]) < Number(m[3])).map(m => m[1]);
      return { headline: 'Strong number sense with fractions, decimals and percentage; speed and ratio questions show gaps in setting up the units.',
        summary: 'The work shows confident conversions between fractions, decimals and percentages. Marks were lost when time had to be converted before finding speed, and when the ratio units were set up from the wrong total.',
        readiness: 'Mostly at Primary 5 expectations; speed and ratio need to be secure before Primary 6.',
        topics: topics.map(t => ({ topic: t, note: /Speed|Ratio|Area/.test(t) ? 'Knows the idea but sets up the working wrongly; practise the first step.' : 'Secure: accurate and quick.' })),
        objectives: objectives.map(id => ({ id, note: 'Not yet secure: redo with a model drawing.' })),
        patterns: ['Converts units only when reminded (hours and minutes)', 'Stops checking once an answer looks reasonable', 'Leaves diagram questions blank'],
        plan: [{ weeks: 'Week 1', focus: 'Rate and Speed', how: 'Convert time to hours first; 8 speed questions with a time line.' },
          { weeks: 'Week 2', focus: 'Ratio', how: 'Draw the model with units for every question; check against the total.' },
          { weeks: 'Week 3-4', focus: 'Area of triangles', how: 'Identify base and height in 10 diagram questions, then mixed review.' }],
        next: ['Convert time units before finding speed', 'Draw a ratio model for every ratio question', 'Attempt every diagram question'] };
    }
    if (options.system && options.system.includes('writing to a parent')) {
      return { summary: 'Ava worked steadily and is confident with fractions, decimals and percentage, picking up full marks on most of those questions. Marks were lost on ratio, where the units were not set up from the model, and on area of triangles, where the half was left out.',
        next: ['Practise ratio questions with the units method, drawing the model first', 'Revise area of triangles: always multiply by one half', 'Check each answer against the question before moving on'] };
    }
    const marks = Number(/Marks available: (\d+)/.exec(prompt)[1]);
    if (options.system === D.SCAN_SYSTEM) {
      const key = /Answer key: option (\d)/.exec(prompt);
      return key ? { found: true, choice: Number(key[1]) } : { found: true, choice: 0, score: marks, outOf: marks, verdict: 'correct', read: 'Ans: 42 (from the scan)',
        feedback: 'Clear working, well done.', mistake: '', lo: '' };
    }
    const typed = (/The pupil typed:\n"([\s\S]*?)"\n/.exec(prompt) || [])[1] || '';
    const key = (/(?:Answer key|Model answer[^:]*): ([^\n]+)/.exec(prompt) || [])[1] || '';
    const num = (key.match(/\d+(?:\.\d+)?/) || [])[0];
    const right = (num && typed.includes(num)) || /good conductor|opaque|blocks/i.test(typed);
    const list = prompt.split('SYLLABUS LIST (id — objective):\n')[1] || '';
    return { score: right ? marks : Math.max(0, marks - 1), outOf: marks, verdict: right ? 'correct' : marks > 1 ? 'partial' : 'wrong',
      read: typed.replace(/\\n/g, ' ').slice(0, 60) || 'working on the paper',
      feedback: right ? 'Well explained, with the right steps.' : 'Good start. Check the last step: work out what one unit stands for before you subtract.',
      mistake: right ? '' : 'Stopped after finding one unit', lo: (list.split('\n')[0] || '').split(' — ')[0] };
  }
};
const store = memoryStore();
let seq = 1;
const service = D.createDiagnosticTestService({ store, http: createHttp(() => {}), hashIp: hash, ai, random: max => (seq = (seq * 48271) % 2147483647) % max,
  verifyIdToken: async token => { if (token === ADMIN_TOKEN) return { email: 'chungzhikai@gmail.com', email_verified: true }; throw new Error('bad'); } });
// ☁️ The Firestore trigger (index.js diagnosticScanStep): each queued write of a scan job
// runs the next step here in node, whether or not a browser page is still open.
store.onJob = (code, jobSeq) => setTimeout(() => service.scanStep(code, jobSeq).catch(() => {}), 15);

async function answerFunction(route) {
  const request = route.request();
  const name = request.url().slice(FUNCTIONS.length).split('?')[0];
  const handler = name === 'diagnosticTest' ? service.diagnosticTest : name === 'diagnosticTestAdmin' ? service.diagnosticTestAdmin : null;
  if (!handler) return route.fulfill({ status: 404, body: 'no' });
  const headers = Object.assign({}, request.headers(), { origin: 'https://polymathlc.com.sg' });
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST' } });
  const raw = request.postData() || '';
  const req = { method: 'POST', body: JSON.parse(raw || 'null'), rawBody: Buffer.from(raw), ip: '198.51.100.7', get: k => headers[k.toLowerCase()] };
  const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(c) { this.statusCode = c; return this; },
    json(v) { this.body = JSON.stringify(v); return this; }, send(v) { this.body = String(v); return this; } };
  await handler(req, res);
  return route.fulfill({ status: res.statusCode, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: res.body || '' });
}
const FAKE_FIREBASE = `window.firebase = (function(){
  let user = null; const listeners = [];
  const authObj = { get currentUser() { return user; },
    onAuthStateChanged(fn) { listeners.push(fn); setTimeout(() => fn(user), 0); return () => {}; },
    async signInWithPopup() { user = { email: 'chungzhikai@gmail.com', getIdToken: async () => '${ADMIN_TOKEN}' }; listeners.forEach(f => f(user)); return { user }; },
    async signOut() { user = null; } };
  const fb = { apps: [], initializeApp() { fb.apps.push({}); }, auth: Object.assign(() => authObj, { GoogleAuthProvider: function(){} }) };
  return fb; })();`;

// A stand-in for qrcodejs: a square pattern drawn from the text, enough to see where it goes.
const FAKE_QR = `window.QRCode = function (el, o) { const c = document.createElement('canvas'); c.width = o.width; c.height = o.height; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000'; let h = 0; for (const ch of o.text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const n = 21, s = c.width / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { h = (h * 1103515245 + 12345) >>> 0; const finder = (i < 7 && j < 7) || (i > 13 && j < 7) || (i < 7 && j > 13);
  if (finder ? (i % 6 === 0 || j % 6 === 0 || (i % 14 > 1 && i % 14 < 5 && j % 14 > 1 && j % 14 < 5)) : (h >> 16) & 1) x.fillRect(i * s, j * s, s, s); } el.appendChild(c); };
window.QRCode.CorrectLevel = { L: 1, M: 0, Q: 3, H: 2 };`;

const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port + '/test/';
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const LAUNCH_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const browser = await chromium.launch(Object.assign({ args: LAUNCH_ARGS }, process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}));
const errors = [];
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('ok - ' + name); }
async function newPage(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 600 });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route(FUNCTIONS + '**', answerFunction);
  await page.route('https://www.gstatic.com/**', route => route.fulfill({ contentType: 'text/javascript', body: route.request().url().includes('app-compat') ? FAKE_FIREBASE : '' }));
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/**', route => route.fulfill({ contentType: 'text/javascript', body: FAKE_QR }));
  // 🎨 Pictures are redrawn by the Science app in a frame: off, except in the check for it.
  await page.addInitScript(() => { window.__polymathNoPrint = true; window.__polymathCloudEveryMs = 250; window.__polymathRedrawOff = true; });
  await page.route(PICS + '**', route => { const p = PICTURES.find(x => route.request().url().endsWith(x.name)); return route.fulfill({ contentType: 'image/svg+xml', body: p ? p.svg : '' }); });
  await page.route('https://dl.dropboxusercontent.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="#056C76"/><text x="32" y="42" font-size="30" fill="#fff" text-anchor="middle" font-family="Arial">P</text></svg>' }));
  return page;
}
const shot = async (page, name, full = true) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: full }); };
async function drawOn(page, selector, path) {
  const box = await page.locator(selector).boundingBox();
  await page.mouse.move(box.x + box.width * path[0][0], box.y + box.height * path[0][1]);
  await page.mouse.down();
  for (const [x, y] of path.slice(1)) await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 4 });
  await page.mouse.up();
}

let code = '';
await check('the teacher sets up a P5 maths test for a /diagnostic booking', async () => {
  const page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.waitForSelector('#new-form');
  await page.waitForSelector('#pool-card table');
  await page.selectOption('#f-booking', 'DGX7Q2');
  await page.waitForFunction(() => document.querySelector('#f-name').value === 'Ava Tan');
  assert.equal(await page.inputValue('#f-email'), 'parent@example.test');
  assert.match(await page.textContent('#f-level .on'), /P5/, 'going into P6 → a P5 test');
  await page.waitForSelector('#pool-card table');
  assert.match(await page.textContent('#pool-card'), /Fractions/);
  await page.selectOption('#f-count', '10');
  await shot(page, '01-admin-new-test', false);
  await page.click('#f-go');
  await page.waitForSelector('.code-big');
  code = (await page.textContent('.code-big')).trim();
  assert.match(code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.equal(await page.locator('.admin-q').count(), 10);
  assert.ok(await page.locator('.admin-q .key').first().isVisible(), 'the teacher sees the answers');
  await shot(page, '02-admin-test-ready');
  await page.context().close();
});

await check('the student sits the test with options, typing and the pen', async () => {
  const page = await newPage({ width: 1180, height: 860 });
  await page.goto(BASE);
  await page.fill('#code-in', code.toLowerCase().replace('-', ''));
  await shot(page, '03-student-code', false);
  await page.click('#code-go');
  await page.waitForSelector('#start-btn');
  assert.match(await page.textContent('h1'), /Hi Ava/);
  await shot(page, '04-student-lobby');
  await page.click('#start-btn');
  await page.waitForSelector('.q-head');
  const test = store.tests.get(code.replace('-', ''));
  const total = test.questions.length;
  for (let n = 1; n <= total; n++) {
    const item = test.questions[n - 1];
    await page.waitForFunction(k => document.querySelector('#q-title') && document.querySelector('#q-title').textContent.startsWith('Question ' + k + ' '), n);
    if (item.kind === 'mcq') {
      // One wrong option on purpose.
      const choice = item.id === 'm8' ? 1 : item.key.option;
      await page.click('[data-choice="' + choice + '"]');
      if (n === 1) await shot(page, '05-student-option', false);
    } else {
      const answers = { m2: '1 1/2', m4: '8.10', m6: '$30', m7: '', m9: '84' };
      if (answers[item.id]) await page.fill('textarea[data-box="0"]', answers[item.id]);
      if (item.id === 'm7') {
        await page.locator('#pad').scrollIntoViewIfNeeded();
        await drawOn(page, '#pad', [[.08, .2], [.2, .2], [.2, .32], [.08, .32], [.08, .2]]);
        await drawOn(page, '#pad', [[.25, .26], [.45, .26]]);
        await drawOn(page, '#pad', [[.5, .2], [.52, .3], [.56, .2], [.6, .3]]);
        await drawOn(page, '#pad', [[.1, .5], [.3, .5]]);
        await drawOn(page, '#pad', [[.1, .6], [.35, .62], [.12, .7]]);
        await page.fill('textarea[data-box="0"]', '8 units = $240, 1 unit = $30');
        await page.waitForSelector('#saved.ok', { timeout: 8000 });
        await shot(page, '06-student-written-with-working', false);
      }
    }
    await page.waitForTimeout(150);
    await page.click('#next');
  }
  await page.waitForSelector('#finish');
  await shot(page, '07-student-review', false);
  const saved = store.answers.get(code.replace('-', ''));
  const m7 = test.questions.findIndex(q => q.id === 'm7') + 1;
  assert.ok(saved[m7].inks.pad && saved[m7].inks.pad.length > 1000, 'the working went up as a picture');
  assert.ok(saved[m7].strokes.pad, 'and as strokes, for coming back');
  await page.click('#finish');
  await page.click('#fin-yes');
  await page.waitForSelector('#report', { timeout: 30000 });
  await page.waitForTimeout(1300);
  assert.equal(await page.locator('.scan-cover').count(), 0, 'screen tests keep their own layout');
  const reportText = await page.textContent('#report');
  assert.match(reportText, /Summary of marks by topic/);
  assert.match(reportText, /Learning objectives/);
  assert.match(reportText, /Fractions/);
  assert.match(reportText, /Ratio/);
  assert.ok(!/For the teacher/.test(reportText), 'the teacher\'s notes stay off the student\'s screen');
  await shot(page, '08-student-report-desktop');
  const t = store.tests.get(code.replace('-', ''));
  assert.equal(t.status, 'done');
  assert.ok(aiCalls.some(c => c.images >= 2), 'the ratio answer went to the marker with the model and the handwriting');
  await page.context().close();
});

await check('the teacher reads the marks, changes one, sees the handwriting, emails and fills /diagnostic', async () => {
  const page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="tests"]');
  await page.click('.test-row');
  await page.waitForSelector('#report');
  const t = store.tests.get(code.replace('-', ''));
  const n9 = t.questions.findIndex(q => q.id === 'm9') + 1;
  if (n9 > 0) {
    await page.fill('[data-score="' + n9 + '"]', '1');
    await page.fill('[data-feedback="' + n9 + '"]', 'Good method: you only forgot the half.');
    await page.click('[data-set="' + n9 + '"]');
    await page.waitForFunction(() => /Mark saved/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  }
  const m7 = t.questions.findIndex(q => q.id === 'm7') + 1;
  await page.click('button[data-ink="' + m7 + '"]');
  await page.waitForSelector('#ink-' + m7 + ' img');
  await page.click('#mail-go');
  await page.waitForFunction(() => /emailed/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  await page.selectOption('#diag-booking', 'DGX7Q2');
  await page.click('#diag-go');
  await page.waitForFunction(() => /diagnostic/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(store.mail.size, 1);
  assert.ok(store.bookings.DGX7Q2.diagnosticReport.topics.length >= 3);
  await page.locator('#qr-' + m7).scrollIntoViewIfNeeded();
  await shot(page, '09-admin-marked-test');
  await page.context().close();
});

await check('the parent opens the report link on a phone', async () => {
  const page = await newPage({ width: 390, height: 844 });
  const t = store.tests.get(code.replace('-', ''));
  await page.goto(BASE + '?r=' + t.code + '.' + t.reportKey);
  await page.waitForSelector('#report');
  await page.waitForTimeout(1300);
  assert.match(await page.textContent('#report'), /Good method: you only forgot the half|Summary of marks/);
  await shot(page, '10-parent-report-phone');
  const html = [...store.mail.values()][0].message.html;
  await page.setContent(html);
  await shot(page, '11-parent-email-phone');
  await page.context().close();
});

await check('a P4 science test on a phone, with a time limit and the pen on a picture', async () => {
  const admin = await newPage({ width: 1280, height: 900 });
  await admin.goto(BASE + '#admin');
  await admin.click('#g-in');
  await admin.waitForSelector('#new-form');
  await admin.fill('#f-name', 'Marcus Lim');
  await admin.click('#f-subject [data-v="science"]');
  await admin.click('#f-level [data-v="P4"]');
  await admin.selectOption('#f-count', '5');
  await admin.selectOption('#f-minutes', '30');
  await admin.click('#f-go');
  await admin.waitForSelector('.code-big');
  const scode = (await admin.textContent('.code-big')).trim();
  await admin.context().close();
  const page = await newPage({ width: 390, height: 844 });
  await page.goto(BASE + '?c=' + scode);
  await page.click('#start-btn');
  await page.waitForSelector('.q-head');
  assert.match(await page.textContent('#timer'), /⏱ (29|30):/);
  const test = store.tests.get(scode.replace('-', ''));
  for (let n = 1; n <= test.questions.length; n++) {
    const item = test.questions[n - 1];
    await page.waitForFunction(k => document.querySelector('#q-title') && document.querySelector('#q-title').textContent.startsWith('Question ' + k + ' '), n);
    if (item.kind === 'mcq') await page.click('[data-choice="' + item.key.option + '"]');
    else {
      const boxes = await page.locator('textarea[data-box]').count();
      for (let i = 0; i < boxes; i++) await page.fill('textarea[data-box="' + i + '"]', i === 0 ? 'The spoon gained heat because metal is a good conductor of heat.' : 'Wood');
      if (item.id === 'c2' || item.id === 'c4') {
        const img = page.locator('img[data-ink="img0"]');
        await img.scrollIntoViewIfNeeded();
        await drawOn(page, 'img[data-ink="img0"]', [[.4, .3], [.55, .55], [.7, .3]]);
        await page.waitForSelector('#saved.ok', { timeout: 8000 });
        await page.locator('.q-head').scrollIntoViewIfNeeded();
        await shot(page, '12-science-phone-question', false);
      }
    }
    await page.waitForTimeout(150);
    await page.click('#next');
  }
  await page.click('#finish');
  await page.click('#fin-yes');
  await page.waitForSelector('#report', { timeout: 30000 });
  await page.waitForTimeout(1300);
  await shot(page, '13-science-report-phone');
  assert.match(await page.textContent('#report'), /Heat|Light/);
  await page.context().close();
});

let paperCode = '';
await check('the teacher chooses questions from the /math bank: replace, add, move', async () => {
  const page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.waitForSelector('#new-form');
  await page.fill('#f-name', 'Chloe Ng');
  await page.selectOption('#f-count', '5');
  await page.click('#f-go');
  await page.waitForSelector('.code-big');
  paperCode = (await page.textContent('.code-big')).trim();
  const raw = paperCode.replace('-', '');
  const ids = () => store.tests.get(raw).questions.map(q => q.id);
  // Replace question 2 with the ratio model question, found by searching.
  const PHRASES = { m7: 'share $240', m2: 'mixed number', m9: 'base 12 cm', m4: 'pen costs', m6: 'shirt costs', m10: 'cuboid' };
  const want = Object.keys(PHRASES).find(id => !ids().includes(id));
  await page.click('[data-pick="2"]');
  await page.waitForSelector('#pick-list .pick-row');
  assert.match(await page.textContent('#pick-title'), /\/math question bank/);
  assert.ok(await page.locator('.pick-row.used').count() >= 1, 'the question being replaced is flagged');
  await page.selectOption('#pick-topic', '');
  await page.waitForFunction(() => document.querySelectorAll('#pick-list .pick-row.used').length >= 5);
  await page.fill('#pick-q', PHRASES[want]);
  await page.waitForFunction(() => document.querySelectorAll('#pick-list .pick-row').length === 1);
  await page.click('[data-look="0"]');
  await page.waitForSelector('#pick-full-0 .key');
  await shot(page, '14-bank-picker-desktop', false);
  await page.click('[data-use="0"]');
  await page.waitForFunction(() => /replaced/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(ids()[1], want);
  // Add one from P5, filtered to options, then move it up to question 1.
  await page.click('#add-q');
  await page.waitForSelector('#pick-list .pick-row');
  await page.click('#pick-kind [data-v="mcq"]');
  await page.waitForFunction(() => [...document.querySelectorAll('#pick-list .pick-row .chip')].filter(c => /Written/.test(c.textContent)).length === 0);
  const free = await page.locator('#pick-list .pick-row:not(.used) [data-use]').first();
  await free.click();
  await page.waitForFunction(() => /Added as Question 6/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(ids().length, 6);
  const added = ids()[5];
  await page.click('[data-up="6"]');
  await page.waitForFunction(() => /Moved up/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(ids()[4], added);
  await page.locator('#aq-2').scrollIntoViewIfNeeded();
  await shot(page, '15-admin-question-tools', false);
  await page.context().close();
  const phone = await newPage({ width: 390, height: 844 });
  await phone.goto(BASE + '#admin');
  await phone.click('#g-in');
  await phone.click('[data-tab="tests"]');
  await phone.click('.test-row[data-code="' + raw + '"]');
  await phone.waitForSelector('[data-pick="1"]');
  await phone.click('[data-pick="1"]');
  await phone.waitForSelector('#pick-list .pick-row');
  await shot(phone, '16-bank-picker-phone', false);
  await phone.context().close();
});

await check('the test prints as an A4 worksheet with the cover, and is marked from a scan', async () => {
  const page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="tests"]');
  const raw = paperCode.replace('-', '');
  await page.click('.test-row[data-code="' + raw + '"]');
  await page.waitForSelector('#print-paper');
  assert.match(await page.textContent('#scan-card'), /Print the worksheet first/);
  await page.click('#print-paper');
  await page.waitForSelector('#po-go');
  await shot(page, '17-print-options', false);
  await page.click('#po-key');
  await page.click('#po-go');
  await page.waitForFunction(() => /Worksheet ready/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''), null, { timeout: 30000 });
  const paper = await page.evaluate(() => window.__polymathLastPaper);
  const t = store.tests.get(raw);
  assert.ok(t.paper, 'the layout went to the server');
  assert.deepEqual(paper.layout[0], [], 'page 1 is the cover');
  assert.deepEqual([...new Set(paper.layout.flat())].sort((a, b) => a - b), t.questions.map((_, i) => i + 1), 'every question is on a page');
  assert.match(paper.html, /wc-cover/, 'the CER cover');
  assert.match(paper.html, new RegExp(paperCode), 'the test code is printed');
  assert.match(paper.html, /Answer key/, 'the teacher\'s answer key at the back');
  assert.match(paper.html, /Ans: <span class="pq-br">\(/, 'brackets for the options');
  await page.waitForSelector('#scan-files', { state: 'attached' });
  assert.match(await page.textContent('#scan-card'), /No pages scanned yet/);

  // The printed pages, as a scan app would give them back.
  const sheetPage = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1 });
  await sheetPage.route('https://dl.dropboxusercontent.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="#056C76"/></svg>' }));
  await sheetPage.route(PICS + '**', route => { const p = PICTURES.find(x => route.request().url().endsWith(x.name)); return route.fulfill({ contentType: 'image/svg+xml', body: p ? p.svg : '' }); });
  await sheetPage.goto(BASE);
  await sheetPage.setContent(paper.html.replace(/<html[^>]*>/, '<html><base href="' + BASE + '">'), { waitUntil: 'load' });
  await sheetPage.waitForTimeout(400);
  const sheets = await sheetPage.locator('.sheet').count();
  const studentPages = paper.layout.length;
  assert.ok(sheets > studentPages, 'the answer key pages come after the worksheet');
  const scanFiles = [];
  for (let i = 0; i < sheets; i++) {
    const buffer = await sheetPage.locator('.sheet').nth(i).screenshot({ type: 'jpeg', quality: 80 });
    if (SHOTS) await (await import('node:fs/promises')).writeFile(join(SHOTS, (i === 0 ? '18-worksheet-cover' : i < studentPages ? '19-worksheet-page-' + (i + 1) : '20-answer-key-' + (i + 1 - studentPages)) + '.jpg'), buffer);
    if (i < studentPages) scanFiles.push({ name: 'scan-' + String(i + 1).padStart(2, '0') + '.jpg', mimeType: 'image/jpeg', buffer });
  }
  await sheetPage.close();

  // Upload the scan: marked as soon as it is up.
  await page.setInputFiles('#scan-files', scanFiles);
  await page.waitForFunction(() => /Marked from the scan|could not be read/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''), null, { timeout: 60000 });
  await page.waitForSelector('#report');
  const done = store.tests.get(raw);
  assert.equal(done.status, 'done');
  assert.equal(done.mode, 'paper');
  assert.equal(Object.keys(store.scans.get(raw)).length, studentPages);
  assert.ok(Object.values(done.results).every(r => r.by === 'scan'));
  assert.equal(await page.locator('#report > .scan-cover:first-child').count(), 1);
  assert.match(await page.textContent('#report'), /Done on paper/);
  assert.match(await page.textContent('#scan-card'), /Marked from the scan/);
  const firstPageButton = page.locator('[data-scan-page]').first();
  await firstPageButton.click();
  await page.waitForSelector('.ink-shots img[alt^="Scanned page"]');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '21-marked-from-scan-desktop');
  await page.context().close();

  // The QR code on a printed page opens this test's scan panel.
  const phone = await newPage({ width: 390, height: 844 });
  await phone.goto(BASE + '#scan=' + paperCode + '&p=2');
  await phone.waitForSelector('#g-in');
  await phone.click('#g-in');
  await phone.waitForSelector('#scan-card');
  assert.match(await phone.textContent('.code-big'), new RegExp(paperCode));
  await shot(phone, '22-scan-panel-phone', false);
  await phone.context().close();
});

await check('📷 any scanned work: the cover gives the name and level, then marks and the analysis', async () => {
  // Three "scanned" pages: a cover and two pages of work, photographed.
  const maker = await browser.newPage({ viewport: { width: 620, height: 877 }, deviceScaleFactor: 1 });
  const pages = [];
  const sheet = body => '<html><body style="margin:0;padding:40px;font:18px Arial;background:#fbfaf6">' + body + '</body></html>';
  for (const body of ['<h1>Nanyang Primary School</h1><h2>Term 4 Weighted Assessment · Mathematics</h2><p>Name: <i style="font:28px cursive">Ethan Koh</i></p><p>Class: 5 Kindness</p>',
    '<p>1. Which is equal to 0.35? (1) 35/10 (2) 7/20 (3) 3/5 (4) 35/1000 &nbsp; ( <i style="font:26px cursive">2</i> )</p><p>2. Express 3/8 as a percentage. <i style="font:24px cursive">37.5%</i></p><p>3. A car travels 180 km in 2 h 30 min… <i style="font:24px cursive">180÷2 = 90 km/h</i></p>',
    '<p>4(a) Boys : girls = 4 : 5, 36 girls. Boys? <i style="font:24px cursive">28</i></p><p>4(b) Fraction of boys? <i style="font:24px cursive">4/9</i></p><p>5. Area of the shaded triangle.</p>']) {
    await maker.setContent(sheet(body));
    pages.push(await maker.screenshot({ type: 'jpeg', quality: 80 }));
  }
  await maker.close();
  const page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.waitForSelector('[data-tab="scan"]');
  await page.click('[data-tab="scan"]');
  await page.waitForSelector('#any-files', { state: 'attached' });
  await shot(page, '23-scan-any-start', false);
  // Many photos from the gallery at once, through the page tray.
  await page.click('#any-tray');
  await page.waitForSelector('.tray');
  await page.setInputFiles('#tray-gallery', pages.map((buffer, i) => ({ name: 'IMG_' + (100 + i) + '.jpg', mimeType: 'image/jpeg', buffer })));
  await page.waitForFunction(n => document.querySelectorAll('.tray-page').length === n, pages.length);
  await shot(page, '22b-tray-gallery', false);
  await page.click('#tray-go');
  await page.waitForSelector('#report', { timeout: 60000 });
  await page.waitForTimeout(1300);
  const t = [...store.tests.values()].find(x => x.mode === 'scan');
  assert.equal(store.jobs.get(t.code).state, 'done', 'read and marked in the cloud');
  // ✂️ The diagram is cut out of the page when the finished test opens.
  for (let i = 0; i < 40 && store.images.size < 1; i++) await new Promise(r => setTimeout(r, 250));
  assert.equal(t.student.name, 'Ethan Koh', 'the name from the cover');
  assert.equal(t.level, 'P5', 'the level from the class');
  assert.equal(t.questions.length, 6);
  assert.equal(t.status, 'done');
  const text = await page.textContent('#report');
  assert.match(text, /Ethan Koh/);
  assert.match(text, /Marked from scanned work/);
  assert.match(text, /Nanyang Primary School/);
  assert.match(text, /Learning objectives, topic by topic/);
  assert.match(text, /Where the marks went/);
  assert.match(text, /Study plan/);
  assert.match(text, /Q4\(a\) on the paper/);
  // ✂️ Q5's diagram was cut out of page 3 and is the question's picture.
  assert.equal(store.images.size, 1);
  const q6 = store.tests.get(t.code).questions.find(q => q.label === 'Q5');
  assert.ok(q6.view.blocks.some(b => b.t === 'image' && b.crop));
  const cover = page.locator('#report > .scan-cover:first-child');
  assert.equal(await cover.count(), 1);
  assert.equal(await cover.locator('h1').innerText(), 'Ethan Koh');
  assert.match(await cover.innerText(), /5 of 6/);
  assert.equal(await cover.locator('h3').count(), 2);
  await page.click('#scan-mistakes');
  assert.match(await page.textContent('#scan-bank'), /Q3, Q4\(a\), Q5/);
  await page.click('#scan-email');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'mail-to');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.code-big').isVisible(), false);
  assert.equal(await page.locator('#mail-to').isVisible(), false);
  assert.equal(await cover.evaluate(el => getComputedStyle(el).breakAfter), 'page');
  if (SHOTS) await page.pdf({ path: join(SHOTS, '24-scan-admin.pdf'), preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '24-scan-any-report-desktop');
  const n6 = store.tests.get(t.code).questions.indexOf(q6) + 1;
  await page.click('[data-crop="' + n6 + '"]');
  await page.waitForSelector('#crop-box');
  await page.waitForTimeout(300);
  const box = await page.locator('#crop-box').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2 - 20, { steps: 4 });
  await page.mouse.up();
  const h = await page.locator('.crop-h.se').boundingBox();
  await page.mouse.move(h.x + 10, h.y + 10);
  await page.mouse.down();
  await page.mouse.move(h.x + 60, h.y + 40, { steps: 4 });
  await page.mouse.up();
  await shot(page, '24b-crop-editor', false);
  await page.click('#crop-save');
  await page.waitForFunction(() => /Picture saved/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(store.images.size, 2);
  const box2 = store.tests.get(t.code).crops[q6.id].box;
  assert.ok(box2[0] < 520 && box2[2] > 860, 'moved up and made taller: ' + box2);
  // The teacher fixes the name.
  await page.click('#edit-student');
  await page.fill('#stu-name', 'Ethan Koh Jun Wei');
  await page.click('#stu-form button[type=submit]');
  await page.waitForFunction(() => /Student details saved/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(store.tests.get(t.code).student.name, 'Ethan Koh Jun Wei');
  await page.context().close();
  const phone = await newPage({ width: 390, height: 844 });
  await phone.goto(BASE + '?r=' + t.code + '.' + t.reportKey);
  await phone.waitForSelector('#report');
  await phone.waitForTimeout(1300);
  await shot(phone, '25-scan-any-parent-phone');
  assert.equal(await phone.locator('.scan-cover h1').innerText(), 'Ethan Koh Jun Wei');
  assert.equal(await phone.locator('#mail-to').count(), 0);
  assert.ok(await phone.locator('.scan-cover').evaluate(el => el.scrollWidth <= el.clientWidth));
  // Stress the print layout with two complete columns of long technique notes.
  await phone.evaluate(() => {
    const report = structuredClone(window.PolymathTest._state.report);
    report.subject = 'science';
    report.subjectName = 'Science';
    const mcq = report.questions[0], open = report.questions[1];
    const rows = ['Heat', 'Light', 'Forces', 'Electrical System'].map((topic, i) => ({
      ...mcq, topic, result: { ...mcq.result, score: i < 2 ? 2 : 0, outOf: 2, verdict: i < 2 ? 'correct' : 'wrong' }
    }));
    for (const [i, skill] of ['comparison', 'specificity', 'evidence'].entries()) {
      for (const type of ['strength', 'improve']) {
        rows.push({ ...open, result: { ...open.result, score: 1, outOf: 2, verdict: 'partial',
          concept: 'You explained that feathers trap air. Add that air is a poor conductor of heat, so the bird loses heat to its surroundings more slowly.',
          techniques: [{ type, skill, note: 'Use the temperature readings of both samples to show which material transferred heat to the water faster.' }] } });
      }
    }
    report.questions = rows.map((q, i) => ({ ...q, n: i + 1, label: 'Q' + (i + 1) }));
    report.numbers = { ...report.numbers, got: 10, total: 20, pct: 50 };
    document.getElementById('app').innerHTML = window.PolymathTest._reportHtml(report);
  });
  const first = phone.locator('.scan-cover');
  assert.equal(await first.locator('h3').count(), 4);
  assert.match(await first.innerText(), /MCQ/);
  assert.match(await first.innerText(), /OEQ/);
  assert.match(await first.innerText(), /Quoting evidence/);
  assert.match(await first.innerText(), /Concepts to revisit/);
  assert.match(await first.innerText(), /air is a poor conductor of heat/);
  assert.equal(await first.locator('.scan-concepts li').count(), 3);
  assert.equal(await phone.locator('.scan-concept-detail').count(), 6);
  assert.ok(await first.evaluate(el => el.scrollWidth <= el.clientWidth));
  await phone.setViewportSize({ width: 673, height: 1016 });
  await phone.emulateMedia({ media: 'print' });
  assert.ok(await first.evaluate(el => el.offsetHeight < 1016), 'cover fits the printable A4 height');
  await phone.addStyleTag({ content: '#report > :not(.scan-cover) { display: none !important }' });
  const pdf = await phone.pdf({ preferCSSPageSize: true, printBackground: true,
    ...(SHOTS ? { path: join(SHOTS, '25-science-cover.pdf') } : {}) });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1, 'one A4 cover');

  await phone.context().close();
});

// The service called straight from here (no page), for set-up steps.
async function direct(handlerName, body) {
  const headers = { origin: 'https://polymathlc.com.sg', authorization: 'Bearer ' + ADMIN_TOKEN, 'content-type': 'application/json' };
  const req = { method: 'POST', body, rawBody: Buffer.from(JSON.stringify(body)), ip: '198.51.100.8', get: k => headers[k.toLowerCase()] };
  const res = { statusCode: 200, set() { return this; }, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } };
  await service[handlerName](req, res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return res.body;
}
async function sitDirect(code, rightEvery = 2) {
  const started = await direct('diagnosticTest', { action: 'start', code });
  const t = store.tests.get(code.replace('-', ''));
  for (const q of started.questions) {
    const item = t.questions[q.n - 1];
    const answer = q.kind === 'mcq' ? { choice: q.n % rightEvery === 0 ? item.key.option : (item.key.option % item.view.options.length) + 1 } : { texts: ['12'] };
    await direct('diagnosticTest', { action: 'save', code, n: q.n, answer });
  }
  await direct('diagnosticTest', { action: 'submit', code });
  return store.tests.get(code.replace('-', ''));
}

let master = null;
await check('☁️ an interrupted upload keeps the saved pages, and the cloud finishes with the browser closed', async () => {
  const maker = await browser.newPage({ viewport: { width: 620, height: 877 }, deviceScaleFactor: 1 });
  const pages = [];
  for (const body of ['<h1>Rosyth School</h1><p>Name: <i style="font:28px cursive">Ava Lim</i></p><p>Class: 5E2</p>', '<p>1. 3/4 of 20? <i>15</i></p><p>2. 25% of 40? <i>12</i></p>', '<p>3(a) Share 30 in 2:3. <i>12 and 18</i></p><p>4. Speed?</p>']) {
    await maker.setContent('<html><body style="margin:0;padding:40px;font:18px Arial;background:#fff">' + body + '</body></html>');
    pages.push(await maker.screenshot({ type: 'jpeg', quality: 80 }));
  }
  await maker.close();
  const before = new Set(store.tests.keys());
  let page = await newPage({ width: 1280, height: 900 });
  // The line drops while the third page goes up.
  await page.route(FUNCTIONS + '**', route => {
    let body = null; try { body = JSON.parse(route.request().postData() || 'null'); } catch (e) { body = null; }
    if (body && body.action === 'scanPage' && body.page === 3) return route.abort();
    return route.fallback();
  });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.waitForSelector('[data-tab="scan"]');
  await page.click('[data-tab="scan"]');
  await page.waitForSelector('#any-files', { state: 'attached' });
  await page.setInputFiles('#any-files', pages.map((buffer, i) => ({ name: 'p' + (i + 1) + '.jpg', mimeType: 'image/jpeg', buffer })));
  await page.waitForFunction(() => /were saved and stay saved/.test(document.querySelector('#any-status') ? document.querySelector('#any-status').textContent : ''), null, { timeout: 20000 });
  const code = [...store.tests.keys()].find(k => !before.has(k));
  assert.ok(code, 'the test was made before the first page went up');
  assert.deepEqual(Object.keys(store.scans.get(code)).map(Number).sort(), [1, 2], 'the pages saved before the drop stay');
  assert.equal(store.jobs.get(code), undefined, 'nothing to read until the teacher says');
  assert.equal(await page.locator('#anyp-1 figcaption').innerText().then(x => /saved ✓/.test(x)), true);
  await shot(page, '25a-upload-interrupted', false);
  await page.context().close();

  // Later, on another device: the card shows what is saved and offers to carry on.
  page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#scan=' + code);
  await page.waitForSelector('#g-in');
  await page.click('#g-in');
  await page.waitForSelector('#any-card');
  assert.match(await page.textContent('#any-card'), /2 pages saved · 0 pages read · 0 questions found/);
  assert.match(await page.textContent('#any-mark'), /Read and mark the saved pages/);
  // The last page is added after the saved ones, then the browser is closed at once.
  await page.setInputFiles('#any-more', [{ name: 'p3.jpg', mimeType: 'image/jpeg', buffer: pages[2] }]);
  await page.waitForFunction(() => /carry on in the cloud/.test(document.body.textContent), null, { timeout: 20000 });
  assert.deepEqual(Object.keys(store.scans.get(code)).map(Number).sort(), [1, 2, 3], 'page 3 went after the saved pages, nothing written over');
  await shot(page, '25b-cloud-working', false);
  await page.context().close();
  for (let i = 0; i < 200 && !['done', 'failed'].includes((store.jobs.get(code) || {}).state); i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(store.jobs.get(code).state, 'done', 'finished with no browser open: ' + JSON.stringify(store.jobs.get(code)));
  assert.equal(store.tests.get(code).status, 'done');
  // The stand-in reader gives every cover the same name.
  assert.equal(store.tests.get(code).student.name, 'Ethan Koh', 'the cover was read in the cloud too');

  // Opening it again shows the finished report.
  page = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '#scan=' + code);
  await page.waitForSelector('#g-in');
  await page.click('#g-in');
  await page.waitForSelector('#report');
  assert.match(await page.textContent('#report'), /Ethan Koh/);
  await page.context().close();
});

await check('🎨 every cut picture is redrawn as a worksheet diagram, with Redrawn and Original buttons; 📐 a slanted photo comes out flat', async () => {
  // Zhi Kai, 16 Dec 2026: "whenever a question image is cropped, automatically process it
  // using the /cer system … In the student practice view, provide two buttons for each
  // cropped image to toggle between the original and processed versions."
  const t = [...store.tests.values()].find(x => x.mode === 'scan' && x.crops && Object.values(x.crops).some(c => c.cut === 'manual'));
  assert.ok(t, 'a scanned test with a picture the teacher cut');
  const id = Object.keys(t.crops).find(k => t.crops[k].cut === 'manual');
  assert.ok(!t.crops[id].redrawn, 'not redrawn yet');
  const asked = [];
  let page = await newPage({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    window.__polymathRedrawOff = false;
    window.__polymathRapidFrameUrl = location.origin + '/rapid-frame-stub.html#rapid-from-test';
  });
  await page.context().exposeFunction('__redrawAsked', (item) => { asked.push(item); });
  const origin = new URL(BASE).origin;
  await page.route(origin + '/rapid-frame-stub.html', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>cer</title><body>Rapid add<script>
    addEventListener('message', async e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-redraw') return;
      const d = e.data;
      top.postMessage({ type: 'redraw-seen', id: d.id, wording: d.wording, jpeg: /^data:image\\/jpeg;base64,/.test(d.dataUrl), size: d.dataUrl.length }, location.origin);
      const c = document.createElement('canvas'); c.width = 400; c.height = 300;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300); x.strokeStyle = '#000'; x.lineWidth = 3;
      x.beginPath(); x.moveTo(40, 260); x.lineTo(360, 260); x.lineTo(200, 40); x.closePath(); x.stroke();
      e.source.postMessage({ type: 'polymath-test-redraw-done', id: d.id, dataUrl: c.toDataURL('image/png'), engine: 'gemini' }, e.origin);
    });
    setInterval(() => parent.postMessage({ type: 'polymath-test-rapid-ready', embedded: true }, '*'), 300);
  <\/script>` }));
  await page.addInitScript(() => { addEventListener('message', e => { if (e.data && e.data.type === 'redraw-seen') window.__redrawAsked(e.data); }); });
  await page.goto(BASE + '#scan=' + t.code);
  await page.waitForSelector('#g-in');
  await page.click('#g-in');
  await page.waitForSelector('#report');
  await page.waitForSelector('#report .pic-pair', { state: 'attached', timeout: 30000 });
  // The picture is under the question's "See the question".
  await page.locator('#report details:has(.pic-pair) > summary').first().click();
  assert.equal(asked.length, 1, 'one picture, asked once: ' + JSON.stringify(asked));
  assert.ok(asked[0].jpeg && asked[0].size > 1000, 'the cut picture went to the Science app');
  assert.ok(!/There is a diagram/.test(asked[0].wording) && asked[0].wording.length > 5, 'with the question wording to leave out: ' + asked[0].wording);
  const saved = store.tests.get(t.code).crops[id];
  assert.ok(saved.redrawn && saved.redrawn !== saved.url, 'the redrawn picture is kept beside the original');
  assert.equal(saved.cut, 'manual', 'the teacher\'s own box was not cut again');
  const img = page.locator('#report .pic-pair img.q-img').first();
  assert.equal(await img.getAttribute('src'), saved.redrawn, 'Redrawn is shown first');
  await page.locator('#report .pic-pair [data-pic="original"]').first().click();
  assert.equal(await img.getAttribute('src'), saved.url, '📷 Original shows the scan');
  assert.equal(await page.locator('#report .pic-pair [data-pic="original"]').first().getAttribute('aria-pressed'), 'true');
  await shot(page, '25c-picture-original', false);
  await page.locator('#report .pic-pair [data-pic="redrawn"]').first().click();
  assert.equal(await img.getAttribute('src'), saved.redrawn);
  await shot(page, '25d-picture-redrawn', false);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('#report .pic-tabs').first().isVisible(), false, 'the buttons do not print');
  await page.context().close();
  // The student's own view has the same two buttons.
  page = await newPage({ width: 390, height: 844 });
  await page.goto(BASE + '?r=' + t.code + '.' + t.reportKey);
  await page.waitForSelector('#report .pic-pair', { state: 'attached' });
  await page.locator('#report details:has(.pic-pair) > summary').first().click();
  const simg = page.locator('#report .pic-pair img.q-img').first();
  assert.equal(await simg.getAttribute('src'), saved.redrawn);
  await page.locator('#report .pic-pair [data-pic="original"]').first().click();
  assert.equal(await simg.getAttribute('src'), saved.url);
  await shot(page, '25e-picture-buttons-phone', false);
  await page.context().close();

  // 📐 A phone photo of a sheet lying slanted on a table is flattened and levelled before it goes up.
  const maker = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1 });
  await maker.setContent('<html><body style="margin:0;background:#7a5230;height:1200px;overflow:hidden">'
    + '<div style="position:absolute;left:130px;top:120px;width:640px;height:900px;background:#fbfbf8;padding:50px;box-sizing:border-box;font:22px Arial;transform:perspective(1400px) rotateX(8deg) rotate(9deg)">'
    + '<p>1. John placed a pack of sausages on the scale.</p>'.repeat(3) + '<div style="border:3px solid #000;height:220px;margin:20px 0"></div>' + '<p>2. What is the mass of one sausage?</p>'.repeat(4) + '</div></body></html>');
  const slanted = await maker.screenshot({ type: 'jpeg', quality: 85 });
  await maker.close();
  page = await newPage({ width: 1280, height: 900 });
  await page.route(FUNCTIONS + '**', route => {
    let body = null; try { body = JSON.parse(route.request().postData() || 'null'); } catch (e) { body = null; }
    if (body && body.action === 'scanPage') return route.abort();
    return route.fallback();
  });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.waitForSelector('[data-tab="scan"]');
  await page.click('[data-tab="scan"]');
  await page.waitForSelector('#any-files', { state: 'attached' });
  await page.setInputFiles('#any-files', [{ name: 'slanted.jpg', mimeType: 'image/jpeg', buffer: slanted }]);
  await page.waitForFunction(() => (window.__polymathPageFix || []).length >= 1, null, { timeout: 20000 });
  const fix = await page.evaluate(() => window.__polymathPageFix[0]);
  assert.ok(fix.flattened, 'the table round the sheet is cut away: ' + JSON.stringify(fix));
  assert.ok(fix.h > fix.w * 1.2, 'the sheet comes out upright, about A4: ' + JSON.stringify(fix));
  await page.context().close();
});

await check('👥 the teacher makes a Master Class account and a test for the student', async () => {
  const page = await newPage({ width: 1240, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.waitForSelector('#ns-form');
  await page.waitForSelector('#st-list');
  await page.fill('#ns-name', 'Chloe Ng');
  await page.selectOption('#ns-level', 'P5');
  await page.uncheck('[data-subj="science"]');
  await page.fill('#ns-email', 'chloe.parent@example.test');
  await page.fill('#ns-school', 'Tao Nan School');
  await shot(page, '30-students-new', false);
  await page.click('#ns-go');
  await page.waitForSelector('.login-card');
  const id = (await page.textContent('#pc-id')).trim();
  const pin = (await page.textContent('#pc-pin')).trim();
  assert.match(id, /^chloe\d{3}$/);
  assert.match(pin, /^\d{6}$/);
  await shot(page, '31-students-pin-card', false);
  await page.click('#pc-print');
  await page.waitForFunction(() => !!window.__polymathLastCard);
  assert.match(await page.evaluate(() => window.__polymathLastCard), new RegExp(pin));
  await page.click('#pc-done');
  await page.waitForSelector('[data-sid="' + id + '"]');
  master = { id, pin };
  // The student's page → ＋ New test, already filled in.
  await page.click('[data-sid="' + id + '"]');
  await page.waitForSelector('#st-new');
  await page.click('#st-new');
  await page.waitForSelector('#new-form');
  assert.equal(await page.inputValue('#f-name'), 'Chloe Ng');
  assert.equal(await page.inputValue('#f-student'), id);
  await page.selectOption('#f-count', '10');
  await page.click('#f-go');
  await page.waitForSelector('.code-big');
  assert.equal(await page.inputValue('#t-student'), id, 'the test is on her record');
  master.code1 = (await page.textContent('.code-big')).trim();
  // A second test, made and then linked from the test page.
  await page.click('[data-tab="new"]').catch(() => {});
  await page.context().close();
  const second = await direct('diagnosticTestAdmin', { action: 'create', name: 'Chloe', subject: 'math', level: 'P5', count: 10, minutes: 0, showReport: true });
  master.code2 = second.test.show;
  const page2 = await newPage({ width: 1240, height: 900 });
  await page2.goto(BASE + '#admin');
  await page2.click('#g-in');
  await page2.click('[data-tab="tests"]');
  await page2.click('[data-code="' + second.test.code + '"]');
  await page2.waitForSelector('#t-student');
  await page2.selectOption('#t-student', id);
  await page2.waitForFunction(() => /Linked to Chloe/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  assert.equal(store.tests.get(second.test.code).studentId, id);
  await page2.context().close();
  // Both tests sat and marked: each result emailed to admin@ once.
  const before = [...store.mail.keys()].filter(k => k.startsWith(D.MAIL_PREFIX + 'admin-')).length;
  await sitDirect(master.code2, 3);
  await sitDirect(master.code1, 2);
  const sent = [...store.mail.entries()].filter(([k]) => k.startsWith(D.MAIL_PREFIX + 'admin-'));
  assert.equal(sent.length - before, 2);
  assert.ok(sent.every(([, m]) => m.to[0] === 'admin@polymathlc.com.sg' && /^\[Master Class\] Chloe/.test(m.message.subject)));
});

await check('👥 the student signs in and sees tests, progress and the mistake bank, and fixes a mistake', async () => {
  const page = await newPage({ width: 1240, height: 900 });
  await page.goto(BASE + '?s=' + master.id);
  await page.waitForSelector('#stu-in');
  assert.equal(await page.inputValue('#stu-id'), master.id);
  await page.fill('#stu-pin', '000000' === master.pin ? '111111' : '000000');
  await page.click('#stu-go');
  await page.waitForFunction(() => /do not match/.test(document.querySelector('.toast') ? document.querySelector('.toast').textContent : ''));
  await page.fill('#stu-pin', master.pin);
  await shot(page, '32-student-sign-in', false);
  await page.click('#stu-go');
  await page.waitForSelector('.student-hero');
  await page.waitForTimeout(3600);
  assert.match(await page.textContent('h1'), /Hi Chloe/);
  assert.equal(await page.locator('.stu-test').count(), 2);
  assert.match(await page.textContent('#stu-body'), /See the report/);
  await shot(page, '33-student-my-tests');
  await page.goto(BASE + '?s=' + master.id + '&practice=1');
  await page.waitForSelector('#mb-list');
  assert.match(await page.textContent('#stu-body'), /My mistake bank/);
  await page.click('[data-stab="progress"]');
  await page.waitForSelector('.score-chart');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.score-chart circle').count(), 2);
  assert.match(await page.textContent('#stu-body'), /by topic and learning objective/);
  await shot(page, '34-student-progress');
  await page.click('[data-stab="mistakes"]');
  await page.waitForSelector('.mistake');
  const open = await page.locator('.mistake').count();
  assert.ok(open > 0);
  await page.waitForTimeout(900);
  await shot(page, '35-student-mistake-bank');
  // Fix an option question.
  const home = (await direct('diagnosticTest', { action: 'login', id: master.id, pin: master.pin }));
  const bank = (await direct('diagnosticTest', { action: 'home', id: master.id, session: home.session })).mistakes;
  const m = bank.find(x => x.kind === 'mcq');
  await page.click('[data-redo="' + m.key + '"]');
  await page.waitForSelector('.redo');
  await page.click('.redo [data-choice="' + m.right.option + '"]');
  await shot(page, '36-student-redo', false);
  await page.click('#redo-check');
  await page.waitForSelector('.redo-result.good');
  assert.match(await page.textContent('.redo-result'), /Fixed once/);
  await shot(page, '37-student-redo-right', false);
  await page.click('#redo-check');
  await page.waitForSelector('.mistake');
  assert.equal(await page.locator('.mistake').count(), open - 1, 'it leaves the To fix list');
  assert.equal(store.students.get(master.id).mistakes[m.key].status, 'fixed');
  // 📝 A practice sheet from the mistakes, printed with its cover.
  await page.click('#mb-practice');
  await page.waitForSelector('#pm-go');
  await page.selectOption('#pm-count', '8');
  await page.waitForTimeout(500);
  await shot(page, '42-practice-maker', false);
  await page.click('#pm-go');
  await page.waitForSelector('#pr-print');
  await page.waitForTimeout(500);
  await shot(page, '43-practice-ready', false);
  const sheet = [...store.tests.values()].find(x => x.practice);
  assert.equal(sheet.questions.length, 8);
  await page.click('#pr-print');
  await page.waitForFunction(() => window.__polymathLastPaper && /Mistake practice/.test(window.__polymathLastPaper.html), null, { timeout: 30000 });
  assert.ok(store.tests.get(sheet.code).paper, 'the layout is kept for scanning');
  if (SHOTS) {
    const html = await page.evaluate(() => window.__polymathLastPaper.html);
    const paper = await browser.newPage({ viewport: { width: 900, height: 1270 } });
    await paper.setContent(html, { waitUntil: 'load' });
    await paper.waitForTimeout(600);
    await paper.screenshot({ path: join(SHOTS, '45-practice-paper.png'), fullPage: false });
    await paper.evaluate(() => { const s = document.querySelectorAll('.sheet'); if (s[1]) s[1].scrollIntoView(); });
    await paper.screenshot({ path: join(SHOTS, '46-practice-paper-p2.png'), fullPage: false });
    await paper.close();
  }
  await page.waitForSelector('.stu-test');
  await page.waitForTimeout(800);
  await shot(page, '44-practice-in-my-tests');
  await page.context().close();
  // On a phone, the dashboard is remembered.
  const phone = await newPage({ width: 390, height: 844 });
  await phone.goto(BASE + '?s=' + master.id);
  await phone.fill('#stu-pin', master.pin);
  await phone.click('#stu-go');
  await phone.waitForSelector('.student-hero');
  await phone.waitForTimeout(900);
  await shot(phone, '38-student-phone-tests');
  await phone.click('[data-stab="mistakes"]');
  await phone.waitForSelector('.mistake');
  await phone.waitForTimeout(900);
  await shot(phone, '39-student-phone-mistakes');
  await phone.reload();
  await phone.waitForSelector('.student-hero');
  await phone.click('#stu-out');
  await phone.waitForSelector('#code-form');
  await phone.context().close();
});

await check('👥 the teacher sees the student\'s progress', async () => {
  const page = await newPage({ width: 1240, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.waitForSelector('[data-sid="' + master.id + '"]');
  await shot(page, '40-students-list', false);
  await page.click('[data-sid="' + master.id + '"]');
  await page.waitForSelector('.score-chart');
  await page.waitForTimeout(1500);
  const text = await page.textContent('#app');
  assert.match(text, /Mistake bank/);
  assert.match(text, /emailed to admin@polymathlc.com.sg/);
  await shot(page, '41-student-detail');
  page.on('dialog', d => d.accept());
  await page.click('#st-pin');
  await page.waitForSelector('.login-card');
  assert.notEqual((await page.textContent('#pc-pin')).trim(), master.pin);
  await page.context().close();
});

await check('📕 the teacher opens every mistake in the bank and makes a practice to do online', async () => {
  const page = await newPage({ width: 1240, height: 900 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.click('[data-sid="' + master.id + '"]');
  await page.waitForSelector('#st-bank');
  // A tile opens the bank on its own tab; the button opens the ones to fix.
  await page.click('[data-bank=""]');
  await page.waitForSelector('#bank-list');
  const all = await page.$$eval('.bank-row', rows => rows.length);
  assert.ok(all >= 2, 'every mistake is listed: ' + all);
  assert.equal(await page.$eval('#bank-status .on', b => b.getAttribute('data-v')), '');
  assert.ok(await page.$$eval('.bank-row .bank-q', qs => qs.every(q => q.textContent.trim().length > 0)), 'each mistake shows its question');
  await shot(page, '41b-mistake-bank');
  await page.click('#bank-x');
  assert.equal(await page.$('.bank-modal'), null);
  await page.click('#st-bank');
  await page.waitForSelector('#bank-list');
  const open = await page.$$eval('.bank-row', rows => rows.map(r => r.getAttribute('data-key')));
  assert.ok(open.length >= 1, 'there is a mistake to fix');
  assert.ok(await page.$$eval('.bank-row', rows => rows.every(r => r.classList.contains('open'))), 'the first tab is the ones to fix');
  await page.check('[data-tick="' + open[0] + '"]');
  assert.match(await page.textContent('#bank-count'), /1 question ticked/);
  await page.click('#bank-go');
  await page.waitForSelector('#bank-open-now');
  const href = await page.getAttribute('#bank-open-now', 'href');
  assert.match(href, /^\.\/\?c=/);
  assert.match(await page.textContent('.bank-modal'), /Practice ready: 1 question/);
  await shot(page, '41c-mistake-bank-practice');
  // ▶ Open it on this device: the student's page with the mistake, ready to do.
  const [sheet] = await Promise.all([page.context().waitForEvent('page'), page.click('#bank-open-now')]);
  sheet.on('pageerror', e => errors.push(e.message));
  await sheet.waitForLoadState();
  await sheet.waitForSelector('#app button, #app input', { timeout: 15000 });
  assert.doesNotMatch(await sheet.textContent('#app'), /not found|no such test/i);
  await page.context().close();
});

await check('📋 the question record: every question in a table, mistake types, the question, the original, printing', async () => {
  // The scanned work from earlier goes on Chloe's record too, so the record has a scan.
  const scanned = [...store.tests.values()].find(x => x.mode === 'scan' && x.status === 'done');
  assert.ok(scanned, 'a marked scan from the earlier check');
  await direct('diagnosticTestAdmin', { action: 'studentLink', code: scanned.code, id: master.id });
  const expected = D.questionRecord([...store.tests.values()].filter(t => t.studentId === master.id), store.students.get(master.id).mistakes || {});
  assert.ok(expected.length >= 20 && expected.some(r => r.original.kind === 'scan'));
  const page = await newPage({ width: 1360, height: 940 });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.click('[data-sid="' + master.id + '"]');
  await page.waitForSelector('#record-card table.rec-table');
  const heads = await page.locator('.rec-table thead th').allTextContents();
  assert.deepEqual(heads.slice(1).map(h => h.trim()), ['S/n', 'Date', 'Topic', 'Concept', 'Mistake type', 'Marks obtained', 'Full marks', 'Question', 'Original']);
  assert.equal(await page.locator('.rec-table tbody tr[data-rec]').count(), expected.length);
  assert.equal((await page.locator('.rec-table tbody tr[data-rec] td:nth-child(2)').first().textContent()).trim(), '1');
  const href = await page.getAttribute('.rec-table tbody tr[data-rec] [data-rec-open]', 'href');
  assert.equal(href, expected[0].link);
  assert.match(href, /^https:\/\/polymathlc\.com\.sg\/test\/#q=[A-Z2-9]{3}-[A-Z2-9]{3}\.1$/);
  await page.locator('#record-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.locator('#record-card').screenshot({ path: SHOTS ? join(SHOTS, '47-question-record.png') : undefined });
  // Mistakes only, then a mistake type chosen by the teacher.
  await page.selectOption('#rf-show', 'mistakes');
  await page.waitForFunction(() => [...document.querySelectorAll('.rec-table tbody tr[data-rec]')].every(tr => tr.classList.contains('wrong')));
  const wrongCount = expected.filter(r => r.marked && r.score < r.outOf).length;
  assert.equal(await page.locator('.rec-table tbody tr[data-rec]').count(), wrongCount);
  const unsorted = page.locator('select.rec-error.unsorted').first();
  const key = await unsorted.getAttribute('data-rec-error');
  await unsorted.selectOption('careless');
  await page.waitForFunction(k => { const s = document.querySelector('select[data-rec-error="' + k + '"]'); return s && s.value === 'careless' && !s.disabled; }, key);
  const [code, n] = key.split('_');
  assert.equal(store.tests.get(code).results[n].error, 'careless');
  assert.equal(store.tests.get(code).results[n].errorBy, 'teacher');
  await page.click('[data-rec-type="careless"]');
  await page.waitForFunction(() => document.querySelectorAll('.rec-table tbody tr[data-rec]').length >= 1 && [...document.querySelectorAll('select.rec-error')].every(s => s.value === 'careless'));
  await page.click('[data-rec-type="careless"]');
  await page.selectOption('#rf-show', 'all');
  // The question link opens the question in place.
  const scanRow = expected.find(r => r.original.kind === 'scan' && r.original.box);
  await page.click('[data-rec-open="' + expected[0].key + '"]');
  await page.waitForSelector('.rec-modal .rec-q');
  assert.match(await page.textContent('.rec-modal'), /Chloe's answer/);
  assert.match(await page.textContent('.rec-modal'), /Answer/);
  await page.click('#rq-orig-go');
  await page.waitForFunction(() => !document.querySelector('#rq-orig-go'));
  await page.waitForTimeout(400);
  await shot(page, '48-record-question', false);
  await page.click('.rec-modal [data-close]');
  // 📄 Original: the scanned page cut to the question, then the whole page.
  await page.click('[data-rec-orig="' + scanRow.key + '"]');
  await page.waitForSelector('.orig-pics figure.cut img');
  assert.ok(await page.locator('.orig-pics figure.page img').count() >= 1, 'the whole page follows the cut');
  await page.waitForTimeout(400);
  await shot(page, '49-record-original-scan', false);
  await page.click('.rec-modal [data-close]');
  // Tick three (one scanned) and print them as a worksheet, a review sheet and a table.
  const pick = [expected[0], expected[1], scanRow];
  for (const r of pick) await page.check('[data-rec-tick="' + r.key + '"]');
  await page.waitForSelector('#rec-worksheet');
  assert.match(await page.textContent('#rec-ticked'), /3 questions ticked/);
  await page.locator('#record-card').scrollIntoViewIfNeeded();
  await shot(page, '50-record-ticked', false);
  await page.click('#rec-worksheet');
  await page.waitForSelector('#rw-go');
  await page.check('#rw-key');
  await page.evaluate(() => { window.__polymathLastPaper = null; });
  await page.click('#rw-go');
  await page.waitForFunction(() => window.__polymathLastPaper && /Question practice/.test(window.__polymathLastPaper.html), null, { timeout: 30000 });
  const paper = await page.evaluate(() => window.__polymathLastPaper);
  assert.equal(paper.layout.flat().length, 3, 'the three ticked questions');
  assert.match(paper.html, /Answer key/);
  assert.ok(!/#scan=/.test(paper.html), 'no scan QR on a record sheet');
  await page.click('#rec-review');
  await page.waitForSelector('#rv-go');
  await page.evaluate(() => { window.__polymathLastPrint = null; });
  await page.click('#rv-go');
  await page.waitForFunction(() => window.__polymathLastPrint && /review sheet/.test(window.__polymathLastPrint.title), null, { timeout: 30000 });
  const review = await page.evaluate(() => window.__polymathLastPrint.html);
  const reviewFit = await page.evaluate(() => window.__polymathLastPrint);
  assert.equal(reviewFit.width, '184mm', 'the review sheet is laid out at A4 portrait width');
  assert.ok(reviewFit.overflow <= 1, 'nothing runs off the right edge (' + reviewFit.overflow + 'px)');
  assert.equal((review.match(/class="rq"/g) || []).length, 3);
  assert.match(review, /data:image\/jpeg;base64/, 'the cut scan is on the review sheet');
  await page.click('#rec-print-ticked');
  await page.waitForSelector('#rp-go');
  await page.evaluate(() => { window.__polymathLastPrint = null; });
  await page.click('#rp-go');
  await page.waitForFunction(() => window.__polymathLastPrint && /question record/.test(window.__polymathLastPrint.title), null, { timeout: 30000 });
  const table = await page.evaluate(() => window.__polymathLastPrint.html);
  assert.equal((table.match(/<tr><td class="num">/g) || []).length, 3);
  assert.match(table, /S\/n<\/th><th>Date<\/th><th>Topic<\/th><th>Concept<\/th><th>Mistake type<\/th><th class="num">Marks obtained<\/th><th class="num">Full marks<\/th><th>Question<\/th><th>Original<\/th>/);
  assert.match(table, /href="https:\/\/polymathlc\.com\.sg\/test\/#q=/);
  // The whole table too.
  await page.click('#rec-print');
  await page.waitForSelector('#rp-go');
  await page.evaluate(() => { window.__polymathLastPrint = null; });
  await page.click('#rp-go');
  await page.waitForFunction(() => window.__polymathLastPrint && /question record/.test(window.__polymathLastPrint.title), null, { timeout: 60000 });
  const whole = await page.evaluate(() => window.__polymathLastPrint.html);
  assert.equal(await page.evaluate(() => window.__polymathLastPrint.width), '277mm', 'the table is laid out landscape');
  assert.equal((whole.match(/<tr><td class="num">/g) || []).length, expected.length);
  if (SHOTS) {
    for (const [name, html, vp] of [['51-record-table-print', whole, { width: 1123, height: 794 }], ['52-record-review-print', review, { width: 794, height: 1123 }], ['53-record-worksheet', paper.html, { width: 900, height: 1270 }]]) {
      const p = await browser.newPage({ viewport: vp });
      await p.setContent(html, { waitUntil: 'load' });
      await p.waitForTimeout(500);
      if (name === '53-record-worksheet') await p.evaluate(() => { const s = document.querySelectorAll('.sheet'); if (s[1]) s[1].scrollIntoView(); });
      await p.screenshot({ path: join(SHOTS, name + '.png'), fullPage: false });
      await p.close();
    }
  }
  // CSV.
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#rec-csv')]);
  const csv = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
  assert.match(csv, /^﻿S\/n,Date,Subject,Level,Topic,Concept,Mistake type,Marks obtained,Full marks/);
  assert.equal(csv.trim().split(/\r\n/).length, expected.length + 1);
  await page.context().close();
  // The link on its own (a new tab, or from the PDF): sign in, the question opens.
  const tab = await newPage({ width: 1280, height: 900 });
  await tab.goto(BASE + '#q=' + D.showCode(scanRow.code) + '.' + scanRow.n);
  await tab.click('#g-in');
  await tab.waitForSelector('.rec-modal .rec-q');
  assert.match(await tab.textContent('.rec-modal h2'), new RegExp('Question ' + scanRow.n));
  assert.equal(await tab.evaluate(() => location.hash), '#admin');
  await tab.click('#rq-test');
  await tab.waitForSelector('#report');
  await tab.context().close();
  // On a phone the table scrolls sideways.
  const phone = await newPage({ width: 390, height: 844 });
  await phone.goto(BASE + '#admin');
  await phone.click('#g-in');
  await phone.click('[data-tab="students"]');
  await phone.click('[data-sid="' + master.id + '"]');
  await phone.waitForSelector('#record-card table.rec-table');
  await phone.locator('#record-card').scrollIntoViewIfNeeded();
  await phone.waitForTimeout(600);
  await shot(phone, '54-record-phone', false);
  await phone.context().close();
});

await check('🧩 Science: Rapid add runs inside /test (no /cer window) and the app\'s questions come back', async () => {
  // Zhi Kai, 16 Dec 2026: no redirect to /cer. The Science app is loaded in a hidden frame
  // from /test's own origin at #rapid-from-test; a stand-in speaks the same hand-off as
  // app.js rapidFromTest() (ready → batch → signing-in → queued → progress → done).
  const scanned = [...store.tests.values()].find(x => x.mode === 'scan' && x.status === 'done' && x.studentId === master.id);
  assert.ok(scanned);
  const keep = JSON.parse(JSON.stringify(scanned));
  scanned.subject = 'science';
  const before = D.questionRecord([scanned], {}).filter(r => r.scanned).length;
  assert.ok(before >= 2);
  const page = await newPage({ width: 1360, height: 940 });
  await page.addInitScript(() => {
    window.__polymathRapidPollMs = 500;
    window.__polymathRapidFrameUrl = location.origin + '/rapid-frame-stub.html#rapid-from-test';
  });
  const got = [], batches = [];
  let popups = 0;
  page.on('popup', () => { popups++; });
  const plusFlags = [];
  await page.context().exposeFunction('__rapidGotSci', (batch, items, plus) => {
    batches.push(batch);
    plusFlags.push(plus);
    for (const it of items) {
      got.push(it);
      store.rapid.push({ bank: 'cer', where: 'vetting', id: 'sv' + it.n, key: null, data: { id: 'sv' + it.n, topic: 'Heat', fromTest: { code: it.code, n: it.n, at: Date.now() },
        blocks: [{ type: 'text', content: 'Rebuilt in /test by Rapid add: which material is the best conductor of heat?' }, { type: 'image', url: PICS + 'spoon.png' },
          { type: 'mcq', options: [{ id: 'a', text: 'Wood' }, { id: 'b', text: 'Steel' }, { id: 'c', text: 'Plastic' }, { id: 'd', text: 'Rubber' }], correctId: 'b' }] } });
    }
  });
  const origin = new URL(BASE).origin;
  await page.route(origin + '/rapid-frame-stub.html', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>cer</title><body>Rapid add<script>
    if (!/rapid-from-test/.test(location.hash) || parent === window) document.body.textContent = 'wrong';
    addEventListener('message', async e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-rapid') return;
      const batch = e.data.batch, say = m => e.source.postMessage(Object.assign({ type: 'polymath-test-rapid-status', batch }, m), e.origin);
      say({ state: 'signing-in' });
      const items = e.data.items.map(i => ({ code: i.code, n: i.n, level: i.level, jpeg: /^data:image\\/jpeg;base64,/.test(i.dataUrl), size: i.dataUrl.length }));
      say({ state: 'queued', count: items.length, items: items.map(i => ({ code: i.code, n: i.n })) });
      for (const i of items) say({ state: 'progress', code: i.code, n: i.n, said: 'Cropping the figures…' });
      await new Promise(r => setTimeout(r, 400));
      await window.__rapidGotSci(batch, items, 'plus' in e.data ? e.data.plus : 'none');
      for (const i of items) say({ state: 'done', code: i.code, n: i.n, added: 1, plus: e.data.plus === true, read: e.data.plus === true ? { engine: 'openai', model: 'gpt-6.3-astra' } : null, ids: ['sv' + i.n] });
    });
    setInterval(() => parent.postMessage({ type: 'polymath-test-rapid-ready', embedded: true }, '*'), 300);
  <\/script>` }));
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.click('[data-sid="' + master.id + '"]');
  await page.waitForSelector('#rec-rapid-all');
  await page.click('#rec-rapid-all');
  await page.waitForSelector('#rapid-dock');
  assert.match(await page.textContent('#rapid-dock'), /Science Rapid add/);
  await page.waitForFunction(n => document.querySelectorAll('.rapid-chip.done').length >= n, before, { timeout: 30000 });
  await page.waitForFunction(() => /All done/.test(document.querySelector('#rapid-dock')?.textContent || ''), null, { timeout: 30000 });
  assert.equal(popups, 0, 'no /cer window opens');
  assert.equal(await page.locator('iframe#rapid-frame').count(), 1, 'the Science app runs in a frame inside /test');
  assert.ok((await page.getAttribute('iframe#rapid-frame', 'src')).startsWith(origin + '/'), 'from /test\'s own origin');
  assert.equal(got.length, before, 'every scanned question was handed over');
  assert.ok(got.every(g => g.jpeg && g.size > 1000 && g.code === scanned.code), 'each as a picture cut from the scan');
  assert.equal(new Set(batches).size, 1, 'one batch');
  assert.deepEqual(plusFlags, [true], '⚡ from /test asks for Rapid add Plus by default (v1.9.0)');
  assert.match(await page.textContent('#rapid-dock'), /✨ Plus/);
  assert.match(await page.textContent('#rapid-dock'), /Made by Rapid add Plus|In the test now/);
  const t = store.tests.get(scanned.code);
  assert.ok(t.questions.filter(q => q.src === 'scan').every(q => q.rebuilt && q.rebuilt.bank === 'cer' && q.kind === 'mcq'), 'the app\'s Science questions replace the scanned words');
  assert.equal((await page.textContent('#rapid-dock')).match(/In the test now/g).length, before);
  await shot(page, '55a-rapid-in-test', false);
  await page.context().close();
  // Back as it was, for the maths check that follows.
  store.tests.set(scanned.code, Object.assign(scanned, keep));
  for (const k of Object.keys(scanned)) if (!(k in keep)) delete scanned[k];
  store.rapid.length = 0;
});

await check('✨ Science mistakes become e-questions by themselves after marking, with Plus; Normal still works', async () => {
  // Zhi Kai, 16 Dec 2026: "upgrade the /test Rapid Add e-question conversion to Plus,
  // including automatic conversion of mistakes after marking … Keep … the existing Normal
  // workflow usable." Linking a marked Science scan to a student sends only its incorrect,
  // partial and blank answers, as Plus, with no click on ⚡. The ✨ Plus | ⚡ Normal switch
  // then sends the next batch as Normal Rapid add (no Plus flag at all, exactly as before).
  const scanned = [...store.tests.values()].find(x => x.mode === 'scan' && x.status === 'done' && x.studentId === master.id);
  assert.ok(scanned);
  const keep = JSON.parse(JSON.stringify(scanned));
  scanned.subject = 'science';
  const scanNs = scanned.questions.map((q, i) => q.src === 'scan' ? i + 1 : 0).filter(Boolean);
  assert.ok(scanNs.length >= 2);
  // One answer right, the others wrong, partial or blank.
  scanned.results = Object.assign({}, scanned.results);
  scanNs.forEach((n, k) => {
    const outOf = (scanned.results[n] && scanned.results[n].outOf) || scanned.questions[n - 1].marks || 1;
    scanned.results[n] = Object.assign({}, scanned.results[n] || {}, { outOf, score: k === 0 ? outOf : k === 1 && outOf > 1 ? 1 : 0, verdict: k === 0 ? 'correct' : 'wrong' });
  });
  scanned.report = null;
  const right = scanNs[0], mistakes = scanNs.slice(1);
  await direct('diagnosticTestAdmin', { action: 'studentLink', code: scanned.code, id: '' });
  const page = await newPage({ width: 1360, height: 940 });
  await page.addInitScript(() => {
    window.__polymathRapidPollMs = 500;
    window.__polymathRapidFrameUrl = location.origin + '/rapid-frame-stub.html#rapid-from-test';
    try { localStorage.removeItem('polymath-test-rapid-mode'); localStorage.removeItem('polymath-test-rapid-auto'); } catch (e) { /* fresh */ }
  });
  const sent = [];
  await page.context().exposeFunction('__rapidAuto', (batch, items, plus) => {
    sent.push({ batch, plus, ns: items.map(i => i.n) });
    for (const it of items) store.rapid.push({ bank: 'cer', where: 'vetting', id: 'av' + it.n, key: null, data: { id: 'av' + it.n, topic: 'Heat', fromTest: { code: it.code, n: it.n, at: Date.now() },
      blocks: [{ type: 'text', content: 'Made from a mistake by Rapid add: which material is the best conductor of heat?' }, { type: 'image', url: PICS + 'spoon.png' },
        { type: 'mcq', options: [{ id: 'a', text: 'Wood' }, { id: 'b', text: 'Steel' }, { id: 'c', text: 'Plastic' }, { id: 'd', text: 'Rubber' }], correctId: 'b' }] } });
  });
  const origin = new URL(BASE).origin;
  await page.route(origin + '/rapid-frame-stub.html', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>cer</title><body>Rapid add<script>
    addEventListener('message', async e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-rapid') return;
      const batch = e.data.batch, plus = 'plus' in e.data ? e.data.plus : 'none', say = m => e.source.postMessage(Object.assign({ type: 'polymath-test-rapid-status', batch }, m), e.origin);
      say({ state: 'signing-in' });
      const items = e.data.items.map(i => ({ code: i.code, n: i.n }));
      say({ state: 'queued', count: items.length, plus: plus === true, items });
      await new Promise(r => setTimeout(r, 300));
      await window.__rapidAuto(batch, items, plus);
      // The first Plus question "fell back" to Gemini: /test must say so, never "Astra".
      items.forEach((i, k) => say({ state: 'done', code: i.code, n: i.n, added: 1, plus: plus === true,
        read: plus === true ? (k === 0 ? { engine: 'gemini', model: 'gemini-4-hydrogen' } : { engine: 'openai', model: 'gpt-6.3-astra' }) : null, ids: ['av' + i.n] }));
    });
    setInterval(() => parent.postMessage({ type: 'polymath-test-rapid-ready', embedded: true }, '*'), 300);
  <\/script>` }));
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="tests"]');
  await page.click('[data-code="' + scanned.code + '"]');
  await page.waitForSelector('#t-student');
  // The ✨ Plus | ⚡ Normal switch is on the report, Plus on.
  assert.equal(await page.getAttribute('.rapid-mode [data-rapid-mode="plus"]', 'aria-pressed'), 'true');
  assert.equal(sent.length, 0, 'opening a test sends nothing by itself');
  await page.selectOption('#t-student', master.id);
  await page.waitForSelector('#rapid-dock');
  await page.waitForFunction(() => /All done/.test(document.querySelector('#rapid-dock')?.textContent || ''), null, { timeout: 30000 });
  assert.equal(sent.length, 1, 'one automatic batch');
  assert.equal(sent[0].plus, true, 'sent as Rapid add Plus');
  assert.deepEqual(sent[0].ns.sort((a, b) => a - b), mistakes, 'only the incorrect, partial and blank answers');
  assert.ok(!sent[0].ns.includes(right), 'the right answer is not sent');
  const dock = await page.textContent('#rapid-dock');
  assert.match(dock, /✨ Plus · auto/);
  assert.match(dock, /read by Gemini/, 'a fallback says which AI read it');
  // The server keeps what was asked until it comes back: here every one already has, so
  // each mistake is now the app's question, the asked list is empty and the right one stays.
  const after = store.tests.get(scanned.code);
  assert.deepEqual(mistakes.filter(n => !(after.questions[n - 1] && after.questions[n - 1].rebuilt)), [], 'every mistake came back as the app\'s question');
  assert.ok(!(after.questions[right - 1] && after.questions[right - 1].rebuilt), 'the right answer stays as it was');
  assert.ok(!after.rebuildAsk || !(after.rebuildAsk.ns || []).length, 'nothing is left waiting');
  await shot(page, '55b-rapid-auto-plus', false);
  // Linking again sends nothing twice.
  await page.selectOption('#t-student', '');
  await page.waitForTimeout(600);
  await page.selectOption('#t-student', master.id);
  await page.waitForTimeout(1500);
  assert.equal(sent.length, 1, 'a mistake already sent is never sent again');
  // ⚡ Normal: the right answer, rebuilt by hand, with no Plus flag (the Normal workflow as it was).
  await page.click('.rapid-mode [data-rapid-mode="normal"]');
  assert.equal(await page.evaluate(() => localStorage.getItem('polymath-test-rapid-mode')), 'normal');
  await page.waitForSelector('#rapid-all');
  await page.click('#rapid-all');
  await page.waitForFunction(() => document.querySelectorAll('#rapid-dock li').length >= 1 && /All done/.test(document.querySelector('#rapid-dock')?.textContent || ''), null, { timeout: 30000 });
  await page.waitForTimeout(800);
  assert.equal(sent.length, 2, 'the hand-pressed batch went too');
  assert.equal(sent[1].plus, 'none', 'Normal sends no Plus flag at all');
  assert.deepEqual(sent[1].ns, [right]);
  assert.match(await page.textContent('#rapid-dock'), /Normal/);
  // Automatic off: nothing goes by itself.
  await page.evaluate(() => localStorage.setItem('polymath-test-rapid-auto', '0'));
  const off = await page.evaluate(() => window.__polymathRapidTest.rapidAutoOn());
  assert.equal(off, false);
  await page.context().close();
  store.tests.set(scanned.code, Object.assign(scanned, keep));
  for (const k of Object.keys(scanned)) if (!(k in keep)) delete scanned[k];
  store.rapid.length = 0;
});

await check('⚡ scanned questions go to the app\'s Rapid add and come back as the app\'s questions', async () => {
  const scanned = [...store.tests.values()].find(x => x.mode === 'scan' && x.status === 'done' && x.studentId === master.id);
  assert.ok(scanned);
  const before = D.questionRecord([scanned], {}).filter(r => r.scanned).length;
  assert.ok(before >= 2);
  const page = await newPage({ width: 1360, height: 940 });
  await page.addInitScript(() => { window.__polymathRapidPollMs = 500; });
  const got = [];
  // The app's window: a stand-in for /cer at #rapid-from-test that speaks the same
  // hand-off, then "makes" each question in vetting (what Rapid add does there).
  await page.context().exposeFunction('__rapidGot', items => {
    for (const it of items) {
      got.push(it);
      store.rapid.push({ bank: 'math', where: 'vetting', id: 'rv' + it.n, key: null, data: { id: 'rv' + it.n, level: 'P5', los: ['P5.RAT.1.4'], fromTest: { code: it.code, n: it.n, at: Date.now() },
        blocks: [{ type: 'text', content: 'Rebuilt by Rapid add: Ali and Ben share $240 in the ratio 5 : 3, as shown in the model.' }, { type: 'image', url: PICS + 'bar.png' }],
        options: ['$30', '$60', '$90', '$150'], correctOption: 1 } });
    }
  });
  await page.context().route('https://polymathlc.github.io/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>cer</title><body>Rapid add<script>
    if (!/rapid-from-test/.test(location.hash)) document.body.textContent = 'wrong';
    let taken = false;
    addEventListener('message', async e => { if (!e.data || e.data.type !== 'polymath-test-rapid' || taken) return; taken = true;
      e.source.postMessage({ type: 'polymath-test-rapid-status', state: 'signing-in' }, '*');
      await window.__rapidGot(e.data.items.map(i => ({ code: i.code, n: i.n, level: i.level, jpeg: /^data:image\\/jpeg;base64,/.test(i.dataUrl), size: i.dataUrl.length })));
      e.source.postMessage({ type: 'polymath-test-rapid-status', state: 'queued', count: e.data.items.length }, '*'); });
    const t = setInterval(() => { if (taken) clearInterval(t); else opener && opener.postMessage({ type: 'polymath-test-rapid-ready' }, '*'); }, 200);
  <\/script>` }));
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="students"]');
  await page.click('[data-sid="' + master.id + '"]');
  await page.waitForSelector('#rec-rapid-all');
  assert.match(await page.textContent('.rapid-note'), /came from scans as words only/);
  assert.ok(await page.locator('.rapid-chip.scan').count() >= before);
  await page.locator('#record-card').scrollIntoViewIfNeeded();
  await shot(page, '55-rapid-before', false);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#rec-rapid-all')]);
  assert.match(popup.url(), /^https:\/\/polymathlc\.github\.io\/math\/#rapid-from-test$/, 'maths goes to /math');
  await page.waitForFunction(n => document.querySelectorAll('.rapid-chip.done').length >= n, before, { timeout: 30000 });
  assert.equal(got.length, before, 'every scanned question was handed over');
  assert.ok(got.every(g => g.jpeg && g.size > 1000 && g.code === scanned.code), 'each as a picture cut from the scan');
  const t = store.tests.get(scanned.code);
  assert.ok(t.questions.filter(q => q.src === 'scan').every(q => q.rebuilt && q.rebuilt.bank === 'math' && q.kind === 'mcq'));
  assert.ok(t.questions.every(q => !q.scanView || q.scanView.view), 'the words read off the scan are kept');
  assert.equal(await page.locator('#rec-rapid-all').count(), 0, 'nothing left to rebuild');
  await page.locator('#record-card').scrollIntoViewIfNeeded();
  await shot(page, '56-rapid-after', false);
  // The question link now shows the app's question, picture and options.
  const row = D.questionRecord([t], {}).find(r => r.rebuilt);
  await page.click('[data-rec-open="' + row.key + '"]');
  await page.waitForSelector('.rec-modal .rec-q .q-img');
  assert.match(await page.textContent('.rec-modal'), /Rebuilt by Rapid add: Ali and Ben/);
  assert.match(await page.textContent('.rec-modal'), /Rebuilt by \/math Rapid add, waiting in vetting/);
  await page.waitForTimeout(400);
  await shot(page, '57-rapid-question', false);
  await page.click('.rec-modal [data-close]');
  // The review sheet prints the app's question too.
  await page.check('[data-rec-tick="' + row.key + '"]');
  await page.click('#rec-review');
  await page.waitForSelector('#rv-go');
  await page.evaluate(() => { window.__polymathLastPrint = null; });
  await page.click('#rv-go');
  await page.waitForFunction(() => window.__polymathLastPrint && /review sheet/.test(window.__polymathLastPrint.title), null, { timeout: 30000 });
  const review = await page.evaluate(() => window.__polymathLastPrint.html);
  assert.match(review, /Rebuilt by Rapid add: Ali and Ben/);
  assert.ok(!/\[Diagram|\[There is a diagram/.test(review), 'no transcribed diagram words');
  if (SHOTS) {
    const p = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await p.setContent(review, { waitUntil: 'load' });
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(SHOTS, '58-rapid-review-print.png') });
    await p.close();
  }
  await page.context().close();
});

await check('📸 many photos in a row with the live camera, reordered and removed in the tray', async () => {
  const page = await newPage({ width: 390, height: 844 });
  await page.context().grantPermissions(['camera'], { origin: BASE.replace(/\/test\/$/, '') });
  await page.goto(BASE + '#admin');
  await page.click('#g-in');
  await page.click('[data-tab="scan"]');
  await page.click('#any-tray');
  await page.waitForSelector('.tray-empty');
  await page.click('#tray-cam');
  await page.waitForSelector('.cam');
  await page.waitForFunction(() => document.getElementById('cam-video').videoWidth > 0);
  for (let i = 0; i < 3; i++) { await page.click('#cam-shot'); await page.waitForFunction(n => /\d+ pages? so far/.test(document.getElementById('cam-count').textContent) && document.getElementById('cam-last').textContent === String(n), i + 1); }
  assert.match(await page.textContent('#cam-count'), /3 pages so far/);
  await shot(page, '26-live-camera-phone', false);
  await page.click('#cam-done');
  await page.waitForSelector('.cam', { state: 'detached' });
  assert.equal(await page.locator('.tray-page').count(), 3);
  // Plus two from the gallery, one moved earlier and one removed.
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
  await page.setInputFiles('#tray-gallery', [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: jpeg }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: jpeg }]);
  await page.waitForFunction(() => document.querySelectorAll('.tray-page').length === 5);
  await page.click('.tray-page[data-i="4"] [data-move="-1"]');
  await page.click('.tray-page[data-i="0"] [data-del]');
  assert.equal(await page.locator('.tray-page').count(), 4);
  assert.match(await page.textContent('#tray-count'), /4 photos ready/);
  await page.waitForTimeout(400);
  await shot(page, '27-tray-phone', false);
  page.on('dialog', d => d.accept());
  await page.click('#tray-cancel');
  await page.waitForSelector('.tray', { state: 'detached' });
  await page.context().close();
});

await check('a wrong code says so in words', async () => {
  const page = await newPage({ width: 390, height: 700 });
  await page.goto(BASE + '?c=ZZZ-ZZZ');
  await page.waitForSelector('#code-form');
  assert.match(await page.textContent('#code-form'), /could not find that test code/);
  await page.context().close();
});

await browser.close();
server.close();
assert.deepEqual(errors, [], 'no page errors');
console.log('# pass ' + passed);
