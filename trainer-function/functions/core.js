// 🧠 ChungGPT trainer — the pure rules of the chungTrainer function (v1.1.0).
//
// Zhi Kai, 2 Jan 2027: a real learning system that takes questions from the CER bank,
// answers them, is corrected by him (typed or spoken), marks answers, is scored against
// his own marks, and gets closer to them. Only his account may open it.
//
// No Firebase and no network here, so tools/trainer-tests.mjs tests it directly:
//   • who may come in (one account)
//   • which questions are hidden (kept for testing, never learnt from)
//   • how a mark is scored against his
//   • which of his past marks are most like the answer in front of us (the memory)
//   • what the score page says
import { createHash } from 'node:crypto';

export const VERSION = '1.1.0';
export const OWNER = 'chungzhikai@gmail.com';
// The deploy workflow's live check signs in with a custom token only the service account
// can mint. It has its own made-up questions and its own store, and never sees his.
export const SELF_TEST_UID = 'chung-trainer-selftest';

export const ORIGINS = Object.freeze(['https://polymathlc.com.sg', 'https://www.polymathlc.com.sg', 'https://polymathlc.github.io']);
export const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export const originAllowed = (origin) => ORIGINS.includes(String(origin || '')) || DEV_ORIGIN.test(String(origin || ''));

export const LIMITS = Object.freeze({
  bodyBytes: 14 * 1024 * 1024,        // about five minutes of speech as base64
  audioBytes: 10 * 1024 * 1024,
  answer: 4000, why: 1500, lesson: 400, lessons: 200,
  words: 120, wordLength: 60,
  monthUsd: 150, dayUsd: 20,          // what this may spend on AI, for the whole trainer
  students: 3,                        // made-up answers a round
  examples: 10,                       // of his past marks shown to ChungGPT for one answer
  pairs: 4,                           // of his past edits shown when it writes an answer
  remarkAfterMs: 14 * 24 * 3600 * 1000, remark: 40,
  testStep: 6, testMost: 120,
  voiceTrial: 30,                     // recordings on which two transcribers are compared
  bankMs: 24 * 3600 * 1000,
  makingMs: 4 * 60 * 1000,
});

export class TrainerError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const bad = (code, message) => new TrainerError(400, code, message);

/* ================= Who ================= */
export function bearerToken(header) {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(String(header || '').trim());
  return m ? m[1] : '';
}
/** 'owner' | 'selftest' | '' — the other admins are strangers here too. */
export function whoIs(token) {
  if (!token || !token.uid) return '';
  if (token.uid === SELF_TEST_UID && token.chungTrainerSelfTest === true) return 'selftest';
  return token.email_verified === true && String(token.email || '').trim().toLowerCase() === OWNER ? 'owner' : '';
}

/* ================= Words ================= */
export const clean = (value, max) => String(value == null ? '' : value)
  .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
export const line = (value, max) => clean(value, max * 2).replace(/\s*\n\s*/g, ' ').slice(0, max);
const same = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === String(b).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** His edit changed something a reader would notice (not only spaces, capitals or full stops). */
export const changed = (before, after) => !same(before, after);
/** His own list of words the microphone should expect. */
export function cleanWords(list) {
  const out = [], seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const w = line(raw, LIMITS.wordLength).replace(/[<>]/g, '');
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase()); out.push(w);
    if (out.length >= LIMITS.words) break;
  }
  return out;
}

const apart = (a, b) => {                    // letters to change to get from one word to the other
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
};
/** Words he put right after the microphone got them wrong: "tower" became "towel". */
export function fixedWords(heard, final) {
  const list = (s) => [...new Set((String(s || '').toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []))], now = list(final), out = new Set();
  for (const text of Array.isArray(heard) ? heard.slice(0, 20) : []) {
    const was = list(line(text, LIMITS.answer)), gone = was.filter((w) => !now.includes(w));
    for (const w of now) if (!was.includes(w) && gone.some((g) => apart(g, w) <= Math.max(1, Math.floor(w.length / 3)))) out.add(w);
  }
  return [...out].slice(0, 8);
}

/* ================= Hidden questions ================= */
// By QUESTION, never by answer: two answers to one question are too alike to keep apart.
// The same question always falls on the same side, whatever is edited in the bank.
export const isHidden = (questionId) => createHash('sha256').update('chung-trainer|' + questionId).digest()[0] % 4 === 0;

/* ================= Marks and scores ================= */
export const halves = (v) => Math.round(Number(v) * 2) / 2;
export function cleanMark(value, max) {
  const n = Number(value);
  if (value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(n) || n < 0 || n > max || halves(n) !== n) throw bad('mark', 'Please give each answer a mark from 0 to ' + max + '.');
  return n;
}
/** One mark against his: 1 the same, 0.5 close, 0 far, −1 for full marks where he gave none. */
export function score(ai, his, max) {
  if (ai === his) return 1;
  if (ai === max && his === 0 && max > 0) return -1;
  const gap = Math.abs(ai - his);
  return gap <= 0.5 || (max >= 4 && gap <= 1) ? 0.5 : 0;
}
/** rows: [{ ai, his, max }] */
export function tally(rows) {
  const n = rows.length;
  if (!n) return { n: 0, same: 0, points: 0, kind: 0, strict: 0 };
  let same = 0, points = 0, kind = 0, strict = 0;
  for (const r of rows) {
    if (r.ai === r.his) same++; else if (r.ai > r.his) kind++; else strict++;
    points += score(r.ai, r.his, r.max);
  }
  return { n, same: Math.round(same / n * 100), points: Math.round(points / n * 100), kind: Math.round(kind / n * 100), strict: Math.round(strict / n * 100) };
}
/** Several reads of one answer → one mark, and whether they agreed. */
export function settle(reads) {
  const marks = reads.map((r) => r.mark).sort((a, b) => a - b);
  const mark = marks[Math.floor((marks.length - 1) / 2)];
  const spoke = reads.find((r) => r.mark === mark) || reads[0];
  return { mark, reason: spoke.reason, sure: marks[0] === marks[marks.length - 1] && reads.every((r) => r.sure !== false), reads: reads.map((r) => r.mark) };
}

/* ================= The memory: what is most like this? ================= */
const COMMON = new Set('a an the of to in on at is are was were be been it its this that these those and or but so as by for from with has have had can will not no he she they his her their there then than which what when where how why does do did because into more most same'.split(' '));
const stem = (w) => w.replace(/(ations?|ating|ated|ates|ing|ed|es|s)$/, (m, _, at) => (at >= 3 ? '' : m));
export const words = (text) => (String(text || '').toLowerCase().match(/[a-z]{2,}|\d+/g) || []).filter((w) => !COMMON.has(w)).map(stem);
/**
 * items nearest to `query` first (tf-idf, cosine). Two fields: the question counts as well
 * as the answer, so an answer to the same kind of question comes before a stray word.
 */
export function nearest(query, items, textOf, most, floor = 0.06) {
  if (!items.length) return [];
  const docs = items.map((x) => words(textOf(x))), seen = new Map();
  for (const d of docs) for (const w of new Set(d)) seen.set(w, (seen.get(w) || 0) + 1);
  const weigh = (list) => {
    const v = new Map();
    for (const w of list) v.set(w, (v.get(w) || 0) + 1);
    let len = 0;
    for (const [w, c] of v) { const x = (1 + Math.log(c)) * Math.log(1 + (items.length + 1) / (1 + (seen.get(w) || 0))); v.set(w, x); len += x * x; }
    return { v, len: Math.sqrt(len) || 1 };
  };
  const q = weigh(words(query));
  return items.map((item, i) => {
    const d = weigh(docs[i]);
    let dot = 0;
    for (const [w, x] of q.v) dot += x * (d.v.get(w) || 0);
    return { item, like: dot / (q.len * d.len) };
  }).filter((x) => x.like > floor).sort((a, b) => b.like - a.like).slice(0, most);
}
/** The lessons in force for a topic: general ones, and the topic's own. */
export const lessonsFor = (lessons, kind, topic) => lessons.filter((l) => l.on !== false && (l.kind === kind || l.kind === 'both') && (!l.topic || l.topic.toLowerCase() === String(topic || '').toLowerCase()));

/* ================= Which question next ================= */
// Every fourth round is a hidden one. Hidden questions are drawn at random (a fair exam).
// The others lean towards topics he has marked least and topics where the marks differ most.
export const roundKind = (roundsDone, bank) => (roundsDone % 4 === 3 && bank.some((p) => isHidden(p.qid)) ? 'test' : 'learn');
export function pickPart(bank, kind, { used = new Set(), skipped = new Set(), byTopic = {}, random = Math.random } = {}) {
  let pool = bank.filter((p) => isHidden(p.qid) === (kind === 'test') && !skipped.has(p.key));
  const fresh = pool.filter((p) => !used.has(p.key));
  if (fresh.length) pool = fresh;
  if (!pool.length) return null;
  if (kind === 'test') return pool[Math.floor(random() * pool.length)];
  const topics = [...new Set(pool.map((p) => p.topic))];
  const weight = topics.map((t) => { const s = byTopic[t] || { n: 0, same: 0 }; return 1 / (1 + s.n / 3) + (s.n ? (100 - s.same) / 100 : 0.5); });
  let at = random() * weight.reduce((a, b) => a + b, 0), topic = topics[topics.length - 1];
  for (let i = 0; i < topics.length; i++) { at -= weight[i]; if (at <= 0) { topic = topics[i]; break; } }
  const inTopic = pool.filter((p) => p.topic === topic);
  return inTopic[Math.floor(random() * inTopic.length)];
}

/* ================= The score page ================= */
/**
 * marks: every answer he has marked, [{ kind, his, ai, plain, max, topic, at, again }]
 *   ai     what ChungGPT gave, before it saw his mark, with what it had learnt by then
 *   plain  on hidden questions: what the same AI gives with nothing learnt
 *   again  his second mark, two weeks or more later
 */
// Which model gave a mark. The first evening's marks (2 Jan 2027) were Astra's and did not say so.
export const modelOf = (x) => (x && x.model) || 'gpt-6.3-astra';
/** Marks the model in use gave itself: another model's marks say nothing about this one. */
export const marksBy = (marks, model) => marks.filter((m) => Number.isFinite(m.his) && Number.isFinite(m.ai) && modelOf(m) === model);
export function scoreboard(marks, tests, model) {
  const all = marks.filter((m) => Number.isFinite(m.his) && Number.isFinite(m.ai)), done = marksBy(marks, model);
  tests = tests.filter((t) => modelOf(t) === model);
  const hidden = done.filter((m) => m.kind === 'test'), exam = all.filter((m) => m.kind === 'test');
  const plain = exam.filter((m) => Number.isFinite(m.plain) && (m.plainModel || modelOf(m)) === model).map((m) => ({ ai: m.plain, his: m.his, max: m.max }));
  const again = marks.filter((m) => Number.isFinite(m.again)).map((m) => ({ ai: m.again, his: m.his, max: m.max }));
  const topics = {};
  for (const m of done) (topics[m.topic || 'Other'] = topics[m.topic || 'Other'] || []).push(m);
  // In the order he marked them, in groups, so he can see it move.
  const ordered = done.slice().sort((a, b) => a.at - b.at), size = Math.max(6, Math.ceil(ordered.length / 12)), line_ = [];
  for (let i = 0; i < ordered.length; i += size) { const part = ordered.slice(i, i + size); if (part.length >= Math.min(size, 6)) line_.push({ to: i + part.length, ...tally(part) }); }
  const last = tests.length ? tests[tests.length - 1] : null;
  const now = last ? last.tally : tally(hidden), you = tally(again);
  return {
    marked: all.length, other: all.length - done.length, exam: exam.length, all: tally(done), hidden: tally(hidden), plain: tally(plain), you, now, line: line_,
    topics: Object.entries(topics).map(([topic, rows]) => ({ topic, ...tally(rows) })).sort((a, b) => b.n - a.n).slice(0, 30),
    tests: tests.slice(-12).map((t) => ({ at: t.at, lessons: t.lessons, examples: t.examples, ...t.tally })),
    ready: verdict(now, you),
  };
}
/** When may it stand in for him? Only the hidden questions say, and only beside his own second marking. */
export function verdict(now, you) {
  if (now.n < 100) return { ok: false, why: 'Too early to say: ' + now.n + ' of 100 test answers marked.' };
  if (you.n < 40) return { ok: false, why: 'Mark ' + (40 - you.n) + ' of your older answers again first, so there is something fair to compare with.' };
  return now.same >= you.same - 2
    ? { ok: true, why: 'On test questions it gives your mark ' + now.same + '% of the time. You give your own mark again ' + you.same + '% of the time.' }
    : { ok: false, why: 'Not yet: it gives your mark ' + now.same + '% of the time, and you give your own mark again ' + you.same + '% of the time.' };
}

const sg = (at) => new Date(at + 8 * 3600 * 1000).toISOString();
export const day = (at) => sg(at).slice(0, 10);
export const month = (at) => sg(at).slice(0, 7);
